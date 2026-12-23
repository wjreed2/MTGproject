'use strict';
const RS = require('../sim/read/restriction');
const RMODAL = require('../sim/read/modal');
// engine2/live — the person's seat.
//
// The person's seat is an ordinary engine `Game` built from their deck. The engine runs it by the
// rules exactly as it runs an AI seat — its library order and hand, timing and legality, payment,
// targets, the stack, priority, resolution and its own triggers — except that every decision the
// engine would hand to a pilot is the person's. The pilot here never guesses for them: each method
// either asks (a prompt whose default is what the AI pilot would have done, so a prompt that times
// out or is withdrawn cannot hang the game), or is forced by the rules (one legal choice, nothing to
// choose from), or is the person's own intent (their turn: play a land, cast, activate, attack, pass).
//
// `HumanGame` is that Game with a few person-facing overrides: shock lands ask about the life,
// "target opponent" asks which one, the engine's "not modelled" notes become a plain op line
// ("Engine can't play Foo's ability — do it by hand"), and the escape hatch (`reconcile`) lets the
// table correct the person's own zones by hand.

const { Game } = require('../sim/game');
const { buildDef, tokenDef } = require('../sim/cards');
const { makePilot } = require('../sim/pilot');
const { keyOf } = require('./stream');
const { payPlan, landHosts } = require('./legal');

const PUBLIC = ['battlefield', 'graveyard', 'exile', 'command'];
const SEARCH = ['hand', 'battlefield', 'graveyard', 'exile', 'command', 'library'];
/** What a target is for, in words (the engine's op names are not shown to the person). */
const PURPOSE = { reattack: 'to change what it is attacking', pick_lesser: 'to gain the effect', search_name: 'whose name you search your library for', block_req: 'that must block it if able', switch: 'to switch its power and toughness', populate: 'to copy (populate)', animate: 'to become a creature', backup: 'to get the backup counters (another creature also gains its abilities until end of turn)', bite: 'to deal the damage', damage: 'to deal damage to', destroy: 'to destroy', exile: 'to exile', bounce: 'to return to hand', tap: 'to tap', untap: 'to untap', pump: 'to boost',
  grant_keyword: 'to give an ability to', grant_ability: 'to give an ability to', counters: 'to put counters on', add_counters: 'to put counters on', remove_counters: 'to take counters from',
  gain_control: 'to gain control of', exchange: 'to gain control of', copy: 'to copy', attach: 'to attach to', fight: 'to fight', protect: 'to protect', phase_out: 'to phase out', sacrifice: 'to sacrifice',
  set_pt: 'to change the power and toughness of', regenerate: 'to regenerate', blink: 'to flicker', flicker: 'to flicker', goad: 'to goad', transform: 'to transform', debuff: 'to shrink',
  cant_block: 'that can\'t block', cant_attack: 'that can\'t attack', return: 'to return', reanimate: 'to return to the battlefield', mill: 'to mill', loot: 'to loot',
  draw_watch: '(until your next turn, whenever one of them deals combat damage, you draw a card)' };
const purposeWord = op => (op ? PURPOSE[op] || 'for ' + String(op).replace(/_/g, ' ') : '');
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const nameMatches = (o, name) => { const n = norm(name); return !!n && (norm(o.def.name) === n || (o.frontDef && norm(o.frontDef.name) === n) || (o.def.backDef && norm(o.def.backDef.name) === n) || norm(o.def.name).split(' // ')[0] === n); };

class HumanGame extends Game {
  /** Turn an already-built seat into the person's seat. */
  static adopt(g, D) {
    Object.setPrototypeOf(g, HumanGame.prototype);
    g.live = D; g.isHuman = true; g.combatIndex = 0; g.attackPlan = null;
    g.xMin = 0;                       // the person may cast an X spell with X = 0 (a warp for {G}); the AI never does
    return g;
  }
  /** The engine's "not modelled" notes: collected while the legal-action list is computed, an op line otherwise. */
  skip(name, reason) {
    // (the live driver casts emerge and warp itself: legal.js / driver.js; the person's copy is not a gap)
    if (/^keyword: (emerge|warp)$/i.test(String(reason || ''))) return;
    super.skip(name, reason);
    if (this.quiet || !this.live) return;
    this.live.engineGap(name, reason);
  }
  /** An instant-speed activation the person chose at priority (table.js calls `cast` with what `respond` returned). */
  cast(obj, info, opts) {
    if (info && info.liveAct) return info.liveAct();
    const was = this.liveSrc; this.liveSrc = obj;
    try { return super.cast(obj, info, opts); } finally { this.liveSrc = was; }
  }
  /** Which card is asking (for prompt text): set as a trigger or ability is put on the stack and as it resolves. */
  _triggerCtx(q) {
    this.liveSrc = q.src;
    return super._triggerCtx(q);
  }
  /** The person said whether to exert as the creature attacked (driver exertStep): not the AI's choice (Game._exertGate). */
  _exertGate(q) { return this.isHuman ? exertGate(this, q) : super._exertGate(q); }   // (T42: an AI controls this turn: its choice)
  _ability(src, label, effs, ctx) { const was = this.liveSrc; this.liveSrc = src; try { return super._ability(src, label, effs, ctx); } finally { this.liveSrc = was; } }
  /**
   * A second legendary permanent of the same name may be cast (the legend rule then lets the person keep one); the
   * engine's AI never does it, so its castable() refuses: the twins are set aside while it looks.
   */
  castable(obj, mode) {
    const d = (mode === 'back' || mode === 'command_back' || mode === 'disturb' || mode === 'mtmte') && obj.def.backDef ? obj.def.backDef : obj.def;
    if (!this.live || !d.isPermanent || !d.isLegendary) return super.castable(obj, mode);
    const bf = this.you.battlefield, out = [];
    for (let i = bf.length - 1; i >= 0; i--) if (bf[i].def.name === d.name) out.push([i, bf.splice(i, 1)[0]]);
    try { return super.castable(obj, mode); } finally { for (const [i, o] of out.reverse()) bf.splice(i, 0, o); }
  }
  /** "Target opponent" / "target player": the person says which (once per spell or ability). */
  targetOpp() {
    if (!this.isHuman) return super.targetOpp();             // T42: another player controls this turn (CR 722): theirs to choose
    // T206: while a target is chosen (effects.chosenPlayer: tpTargeting) the event's player (thatOpp: the player whose creature
    // died, who cast the spell …) is no answer: "target opponent" is the person's choice among every legal opponent (115.1)
    if (this.thatOpp && !this.thatOpp.dead && !this.tpTargeting) return this.thatOpp;
    return this.live ? this.live.chooseOpponent(this) : super.targetOpp();
  }
  /** A payment plan that keeps the rest of the hand castable (effects.js may-pay hook). */
  livePlan(cost, plan, spendOn) { return payPlan(this, cost, spendOn || null) || plan; }   // (T342: spendOn, e.g. a cumulative upkeep payment)
  /**
   * The commander would go to a graveyard, exile, a hand or a library: the person says whether it goes to the command
   * zone instead (rule 903.9). The default is the command zone.
   */
  move(obj, to, opts) {
    const D = this.live;
    if (D && D.S && D.S.live && !opts?.commanderExile && !opts?.commanderChoice && obj && obj.isCommander && obj.zone !== 'command' && obj.zone !== 'limbo' && ['graveyard', 'exile', 'hand', 'library'].includes(to) && !this.eliminated) {
      const where = { graveyard: 'into your graveyard', exile: 'into exile', hand: 'into your hand', library: 'into your library' }[to];
      const yes = D.yesno({ what: 'commander_zone', card: obj, text: `${obj.def.name} would go ${where}. Put it into the command zone instead?`, dflt: true, yesWord: 'Command zone', noWord: to === 'exile' ? 'Exile' : to === 'hand' ? 'Hand' : to === 'library' ? 'Library' : 'Graveyard' });
      if (!yes) { obj.isCommander = false; try { return super.move(obj, to, opts); } finally { obj.isCommander = true; } }
    }
    return super.move(obj, to, opts);
  }
  returnExiledCommander(obj) {
    if (!this.live?.S?.live) return super.returnExiledCommander(obj);
    return this.live.yesno({ what: 'commander_zone', card: obj, text: `Put ${obj.def.name} into the command zone from ${obj.zone === 'graveyard' ? 'your graveyard' : 'exile'}?`, dflt: true, yesWord: 'Command zone', noWord: obj.zone === 'graveyard' ? 'Graveyard' : 'Exile' });
  }
  // Paying life so a land enters untapped (shock lands, Garden of Freyalise): Game#_entersTapped asks the pilot's
  // choosePayToUntap, which the person's pilot answers below.

  // ── the escape hatch: the table corrects the person's own zones ───────────
  allObjs() {
    const out = [];
    for (const z of SEARCH) for (const o of this.you[z]) out.push(o);
    for (const it of this.table.stack) if (it.kind === 'spell' && it.g === this && it.obj.zone === 'stack') out.push(it.obj);
    return out;
  }
  findCard(ref, used) {
    if (!ref) return null;
    const all = this.allObjs();
    if (ref.key) { const o = all.find(x => keyOf(x) === ref.key); if (o && !(used && used.has(o))) return o; }
    if (ref.id != null) { const o = all.find(x => x.extId === String(ref.id)); if (o && !(used && used.has(o))) return o; }
    return null;
  }
  findByName(name, zones, used) {
    for (const z of zones) {
      const arr = z === 'stack' ? this.allObjs().filter(o => o.zone === 'stack') : this.you[z];
      const o = arr.find(x => nameMatches(x, name) && !(used && used.has(x)));
      if (o) return o;
    }
    return null;
  }
  bind(o, ref) {
    if (ref && ref.id != null) { for (const x of this.allObjs()) if (x !== o && x.extId === String(ref.id)) x.extId = null; o.extId = String(ref.id); }
    return o;
  }
  quietMove(o, zone) {
    if (o.zone === zone) return;
    this._remove(o);
    if (o.zone === 'battlefield') { o.tapped = false; o.counters = null; o.attachedTo = null; o.damage = 0; o.mods = null; }
    o.zone = zone;
    if (zone === 'gone' || zone === 'limbo' || zone === 'stack') return;
    this.you[zone].push(o);
    this.dirty();
  }
  conjure(ref) {
    const def = ref.token ? tokenDef({ name: ref.name, types: ref.typeLine ? String(ref.typeLine).replace(/^Token\s+/i, '') : null, pt: ref.pt || null, abilities_text: ref.text || '' }) : this.live.defFor(ref.name, ref);
    const o = this.newObj(def, 'limbo');
    o.isToken = !!ref.token;
    return this.bind(o, ref);
  }
  /**
   * "The person's board is now …" (the `board` escape event): make the engine's zones match, firing the
   * events a real change would. Cards the engine has elsewhere move; cards it does not know are created.
   */
  reconcile(ev) {
    const quiet = !!ev.quiet, zones = PUBLIC.filter(z => Array.isArray(ev[z]));
    const used = new Set(), plan = [];
    for (const z of zones) for (const bc of ev[z]) { const o = this.findCard(bc, used); if (o) used.add(o); plan.push([o, z, bc]); }
    for (const p of plan) if (!p[0]) { const o = this.findByName(p[2].name, [p[1], 'battlefield', 'graveyard', 'exile', 'command', 'stack', 'hand', 'library'], used); if (o) { used.add(o); p[0] = o; } }
    for (const p of plan) if (!p[0]) { p[0] = this.conjure(Object.assign({}, p[2], { token: !!p[2].token })); used.add(p[0]); }
    for (const z of zones) for (const o of this.you[z].slice()) {
      if (used.has(o)) continue;
      if (o.isToken) { if (quiet) this.quietMove(o, 'gone'); else this.move(o, z === 'battlefield' ? 'graveyard' : 'exile'); continue; }
      if (quiet || o.zone !== 'battlefield') this.quietMove(o, 'hand'); else this.move(o, 'hand');
    }
    for (const [o, z, bc] of plan) {
      this.bind(o, bc);
      if (o.zone !== z) {
        if (o.zone === 'limbo') {
          if (z === 'battlefield') { this.you.battlefield.push(o); o.zone = 'battlefield'; this.dirty(); if (!quiet) this._entered(o, {}); else { o.sick = true; o.enteredTurn = this.turn; } }
          else this.quietMove(o, z);
        } else if (quiet || o.zone === 'stack') this.quietMove(o, z);
        else this.move(o, z);
      }
      if (o.zone === 'battlefield') {
        if (bc.tapped != null) o.tapped = !!bc.tapped;
        if (bc.counters) { const c = {}; for (const k in bc.counters) if (bc.counters[k]) c[k] = +bc.counters[k]; o.counters = Object.keys(c).length ? c : null; }
      }
    }
    for (const [o, , bc] of plan) if (o.zone === 'battlefield' && bc.attachedTo != null) { const h = this.findCard(typeof bc.attachedTo === 'object' ? bc.attachedTo : /:/.test(bc.attachedTo) ? { key: bc.attachedTo } : { id: bc.attachedTo }); o.attachedTo = h && h.zone === 'battlefield' ? h : null; }
    if (ev.life != null) this.you.life = +ev.life;
    if (ev.poison != null) this.you.poison = +ev.poison;
    this.dirty();
  }
}

/**
 * An attack trigger that is the "when you do" of "you may exert this creature as it attacks": it happens only when the
 * person exerted that creature in this combat (driver exertStep). Returns false (it does not trigger), a copy of the
 * trigger without its "you may exert …" / "if it hasn't been exerted" condition (that was settled as it attacked), or
 * null for any other trigger.
 */
function exertGate(g, q) {
  const rec = q && q.rec, src = q && q.src, tr = rec && rec.a && rec.a.trigger;
  const RKW = require('../sim/read/keyword');   // P55e: rdKw.exert (the card's exert line, read once)
  if (rec && src && src.def && RKW.exertUnreadRec(src.def, rec)) { g.skip(src.def.name, 'exert not read: ' + String(rec.a.text || '').slice(0, 80)); return false; }
  if (!tr || tr.event !== 'attack' || !src || !src.def) return null;
  if (!RKW.exertRec(src.def, rec)) return null;
  if (src.exertNow !== g.turnKey + ':' + (g.combat ? g.combat.index : 0)) return false;
  return Object.assign({}, q, { rec: Object.assign({}, rec, { a: Object.assign({}, rec.a, { trigger: Object.assign({}, tr, { condition: null }) }) }) });
}

/**
 * The person's pilot. Every method is a prompt (default: the AI pilot's pick), a rule-forced outcome,
 * or the person's own intent (see the driver: mainPhase, respond, attackers, blocks, ninjutsu).
 */
// T266: how many a target prompt allows, in words that match its real min and max ("Choose up to 2" only when none is allowed)
function howMany(min, max, one, many) {
  const w = k => (k === 1 ? one : many);
  if (min >= max) return max === 1 ? 'a ' + one : max + ' ' + many;
  if (min <= 0) return 'up to ' + max + ' ' + w(max);
  return min + (max === min + 1 ? ' or ' : ' to ') + max + ' ' + many;
}
function makeHumanPilot(D) {
  const ai = makePilot({ interaction: 'fire' });
  const forced = (cands, n) => cands.length <= n;
  // T280: the offered default of chooseOwnTargets when the list also holds other players' permanents: a harmful effect (info.harm,
  // or a removal op) defaults to the opponents' (the AI's enemy pick), anything else to the person's own (the AI's own-side pick)
  const HARM_OPS = new Set(['destroy', 'exile', 'tuck', 'bounce', 'sacrifice', 'tap', 'remove_combat']);
  const ownDefault = (g, cands, max, info, min) => {
    // T326 (info.avoid): the offered default leaves this one out when another fits (an exchange's own source: Puca's Mischief)
    if (info.avoid && cands.length > Math.max(1, max) && cands.includes(info.avoid)) cands = cands.filter(o => o !== info.avoid);
    const theirs = cands.filter(o => g.isForeign(o)), mine = cands.filter(o => !g.isForeign(o));
    if (!theirs.length || !mine.length) return ai.chooseOwnTargets(g, cands, max, info);
    const harm = info.harm != null ? !!info.harm : HARM_OPS.has(info.op);
    let d = harm ? (ai.chooseEnemyTargets(g, theirs, max, info.op) || []).filter(o => theirs.includes(o)) : (ai.chooseOwnTargets(g, mine, max, info) || []).filter(o => mine.includes(o));
    for (const o of harm ? theirs.concat(mine) : mine.concat(theirs)) { if (d.length >= min) break; if (!d.includes(o)) d.push(o); }
    return d.slice(0, max);
  };
  // "Relentless Dead: choose a card …": the card whose spell or ability is resolving, when the choice is its (driver.js onPush)
  const whoAsks = g => { const it = D.resolving, o = (g && g.announcingSrc) || (it && (it.src || it.obj)); return o && o.def ? `${o.def.name}: ` : ''; };          // nothing to choose: all of them
  const P = {
    ai,
    // ── the person's own turn and windows (driver.js) ─────────────────────────
    mainPhase(g) { D.mainPhase(g); },
    respond(g, v) { return D.priority(g, v); },
    chooseAttackers(g) { return D.declareAttackers(g); },
    chooseDefender(g, a) { return (g.attackPlan && g.attackPlan.get(a)) || null; },
    chooseBlocks(g, attackers, info) { return D.declareBlocks(g, attackers, info); },
    /**
     * T28: a cost to block (509.1d, Archangel of Tithes: {n} for each blocking creature): pay it for the declared blockers, or
     * none of them block. When the mana covers only some (driver declareBlocks refuses that declaration first), the offer is
     * the ones it covers, in the order declared (the AI's answer, pilot chooseBlockTax).
     */
    chooseBlockTax(g, blockers, n, info) {
      const can = ai.chooseBlockTax(g, blockers, n, info);
      if (!can.length) return [];
      const src = info && info.srcs && info.srcs.length ? info.srcs.map(o => o.def.name).filter((v, i, xs) => xs.indexOf(v) === i).join(', ') + ': p' : 'P';
      return D.yesno({ what: 'block_tax', kind: 'pay', amount: n * can.length, card: info && info.srcs && info.srcs[0], text: `${src}ay {${n * can.length}} to block with ${can.map(o => o.def.name).join(', ')}? (no: ${can.length > 1 ? 'they do' : 'it does'} not block)`, dflt: true }) ? can : [];
    },
    /**
     * T162: a blocker's own tax to block (Table#payBlockSelfTax; "This creature can't attack or block unless you pay {N}", Qal
     * Sisma Behemoth): asked per blocker like the attack tax (driver payAttackTax); no: it does not block.
     */
    payBlockSelfTax(g, b, n) {
      return !!D.yesno({ what: 'block_tax', kind: 'pay', amount: n, card: b, text: `${b.def.name} blocking: pay {${n}}? (no: it does not block)`, dflt: true });
    },
    /** The person's creature blocks several attackers: how much of its damage each gets (510.1d); the last gets the rest. */
    chooseBlockSplit(g, blocker, attackers, power, dflt) {
      const out = []; let left = power;
      attackers.forEach((a, i) => {
        if (i === attackers.length - 1) { out.push(left); return; }
        const n = D.askNumber({ what: 'block_split', card: blocker, text: `${blocker.def.name} blocks ${attackers.map(x => x.def.name).join(', ')}: how much of its ${power} damage goes to ${a.def.name}? (${left} left to divide)`, min: 0, max: left, dflt: Math.min(left, dflt[i]) });
        const k = Math.max(0, Math.min(left, (n == null ? dflt[i] : n) | 0)); out.push(k); left -= k;
      });
      return out;
    },
    ninjutsu(g) { D.ninjutsuStep(g); },
    crew() {},                                               // crewing is an activation in the legal list
    // ── mulligans ──────────────────────────────────────────────────────────
    keepHand(g, hand, mulligans) {
      if (mulligans >= 3) return true;
      return D.ask({ kind: 'mulligan', mulligans, hand: hand.map(o => D.opt(o)), private: true, default: { keep: true },
        text: `Your opening hand${mulligans ? ' after ' + mulligans + ' mulligan' + (mulligans === 1 ? '' : 's') : ''}: ${hand.map(o => o.def.name).join(', ')}. Keep it?` }, a => (a && a.keep === false ? false : true));
    },
    chooseMutateHost(g, cands, obj) { return D.choose({ what: 'mutate_host', card: obj, text: `${obj.def.name}: mutate onto which creature?`, cands, min: 1, max: 1, dflt: [ai.chooseMutateHost(g, cands, obj)].filter(Boolean) })[0] || cands[0]; },   // K6b (702.140a)
    chooseMutateOnTop(g, obj, host) { return D.yesno({ what: 'mutate_top', card: obj, text: `Put ${obj.def.name} on top of ${host.def.name}? (no: under it)`, dflt: ai.chooseMutateOnTop(g, obj, host) }); },   // K6b (702.140c)
    chooseBottom(g, n) { return D.choose({ what: 'bottom', text: `Put ${n} card${n === 1 ? '' : 's'} from your hand on the bottom of your library`, cands: g.you.hand.slice(), min: n, max: n, dflt: ai.chooseBottom(g, n), private: true }); },
    castCascade(g, obj) { return D.yesno({ what: 'may_cast', card: obj, text: `Cascade: cast ${obj.def.name} without paying its mana cost?`, dflt: true }); },
    castSuspended(g, obj) { return D.yesno({ what: 'may_cast', card: obj, text: `${obj.def.name}: the last time counter is gone. Cast it without paying its mana cost?`, dflt: true }); },
    chooseAsUnblocked(g, att, block) { return D.yesno({ what: 'as_unblocked', card: att, text: `${att.def.name} is blocked: assign its combat damage as though it weren't blocked (all of it to the player or planeswalker it attacks)?`, dflt: ai.chooseAsUnblocked(g, att, block), yesWord: 'Assign to the player', noWord: 'Assign to the blockers' }); },
    chooseUntapCapped(g, cands, n, src) { return D.choose({ what: 'untap_capped', text: `${src ? src.def.name + ': ' : ''}choose ${n === 1 ? 'the one permanent' : n + ' permanents'} to untap; the rest stay tapped`, cands, min: Math.min(n, cands.length), max: n, dflt: ai.chooseUntapCapped(g, cands, n) }); },
    chooseKeepTapped(g, obj) { return D.yesno({ what: 'keep_tapped', card: obj, text: `${obj.def.name}: you may choose not to untap it during your untap step. Keep it tapped?`, dflt: ai.chooseKeepTapped(g, obj), yesWord: 'Keep it tapped', noWord: 'Untap it' }); },
    wantsDredge(g, obj) { return D.yesno({ what: 'dredge', text: `Dredge ${obj.def.name} instead of drawing?`, card: obj, dflt: false }); },
    // ── cards the rules make the person choose ─────────────────────────────
    /** "Pay any amount of life. If you do, draw that many cards" (Necrodominance): the person names the amount. */
    /** T6: "You may repeat this process any number of times" (Ad Nauseam): the person says, each time. */
    chooseKeepExiled(g, c, ctx) { return D.yesno({ what: 'keep_exiled', card: c, text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}put ${c.def.name} into your hand? (If not, the process repeats.)`, dflt: ai.chooseKeepExiled(g, c, ctx) }); },
    chooseDiscardOrLife(g, n, src) { if (!g.you.hand.length) return null; const d = ai.chooseDiscardOrLife(g, n); const pick = D.choose({ what: 'discard_or_life', text: `${src ? src.def.name + ': d' : 'D'}iscard a card, or choose none to lose ${n} life (you have ${g.you.life})`, cands: g.you.hand.slice(), min: 0, max: 1, dflt: d ? [d] : [], private: true }); return (pick || [])[0] || null; },
    chooseRepeat(g, ctx, text) { return D.yesno({ what: 'repeat', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}repeat this process${text ? ' (' + text + ')' : ''}? You have ${g.you.life} life.`, dflt: ai.chooseRepeat(g, ctx) }); },
    chooseEndeavor(g, ctx, a, b) { return D.yesno({ what: 'endeavor', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}you rolled ${a} and ${b}. Deal ${a} damage to each creature and create ${b} Treasure${b === 1 ? '' : 's'}? (No: deal ${b}, create ${a})`, dflt: ai.chooseEndeavor(g, ctx, a, b) }); },
    chooseLifeToPay(g, ctx) {
      const dflt = ai.chooseLifeToPay(g, ctx);
      return D.askNumber({ what: 'life', card: ctx && ctx.src, min: 0, max: Math.max(0, g.you.life - 1), dflt,
        text: `${ctx && ctx.src ? ctx.src.def.name + ': p' : 'P'}ay any amount of life (you have ${g.you.life}), then draw that many cards` });
    },
    /** "You may begin the game with it on the battlefield" (Gemstone Caverns, a Leyline): the person says. */
    beginWithWanted(g, obj, exileOne) {
      return D.yesno({ what: 'begin_with', card: obj, dflt: true, yesWord: 'Begin with it', noWord: 'Keep it in hand',
        text: `${obj.def.name} is in your opening hand: begin the game with it on the battlefield${exileOne ? ' (then exile a card from your hand)' : ''}?` });
    },
    /** Amplify (702.38a): which cards sharing a creature type with it to reveal (any number; POOLA, Game#_entered). */
    chooseAmplify(g, obj, cands) {
      return D.choose({ what: 'amplify', text: `${obj.def.name}: amplify — reveal any number of cards that share a creature type with it`, cands, min: 0, max: cands.length, dflt: cands.slice(), private: true }) || [];
    },
    /** Behold (701.66a): which <quality> permanent you control or card in your hand (POOLA; Game#beholdPick). */
    chooseBehold(g, cands, obj, bc) {
      const r = D.choose({ what: 'behold', text: `${obj.def.name}: behold ${/^[aeiou]/.test(bc.sub) ? 'an' : 'a'} ${bc.sub} (one you control or a card from your hand)${bc.exile ? ': it is exiled' : ''}`, cands, min: 1, max: 1, dflt: [cands.find(o => o.zone === 'hand') || cands[0]] });
      return (r && r[0]) || null;
    },
    chooseDiscard(g, n, except, opts) {
      const only = opts && opts.only;
      const cands = g.you.hand.filter(o => o !== except && (!only || only(o)));
      if (n <= 0 || !cands.length) return [];
      if (forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: opts && opts.purpose === 'exile' ? 'exile' : opts && opts.purpose === 'library' ? 'library_cards' : 'discard', text: `${opts && opts.purpose === 'exile' ? 'Exile' : opts && opts.purpose === 'library' ? 'Put into your library' : only ? 'Choose' : 'Discard'} ${n === 1 ? 'a card' : n + ' cards'}${only || (opts && opts.purpose === 'library') ? ' from your hand' : ''}`, cands, min: n, max: n, dflt: ai.chooseDiscard(g, n, except, opts), private: true });
    },
    /** "Discard up to N cards" / "any number of cards": the person picks how many and which (min 0). */
    chooseDiscardUpTo(g, n, opts) {
      const only = opts && opts.only;
      const cands = g.you.hand.filter(o => !only || only(o));
      if (n <= 0 || !cands.length) return [];
      return D.choose({ what: 'discard', text: `${opts && opts.src ? opts.src.def.name + ': d' : 'D'}iscard ${opts && opts.any ? 'any number of cards' : 'up to ' + (n === 1 ? 'one card' : n + ' cards')}`, cands, min: 0, max: n, dflt: ai.chooseDiscardUpTo(g, n, opts), private: true });
    },
    /** "You choose a nonland card from it. That player discards that card": the person looks at the other player's hand (a
     * private prompt: the other seats do not see it) and picks. */
    chooseFromHand(g, owner, pool, n, opts) {
      if (n <= 0 || !pool.length) return [];
      const up = !!(opts && (opts.may || opts.upTo));
      if (!up && forced(pool, n)) return pool.slice(0, n);
      // T50: a card picked for its name ("Search that player's graveyard, hand, and library for all cards with the same name as that card")
      if (opts && opts.forName) return D.choose({ what: 'hand_pick', purpose: 'their_name', text: `${opts.src ? opts.src.def.name + ': c' : 'C'}hoose a card from ${owner === g ? 'your' : owner.name + "'s"} hand: cards with its name are searched for`, cands: pool, min: 1, max: 1, dflt: ai.chooseFromHand(g, owner, pool, n, opts), private: true });
      return D.choose({ what: 'discard_pick', purpose: 'their_discard', text: `${opts && opts.src ? opts.src.def.name + ': c' : 'C'}hoose ${up ? 'up to ' : ''}${n === 1 ? 'a card' : n + ' cards'} from ${owner === g ? 'your' : owner.name + "'s"} hand for ${owner === g ? 'you' : 'them'} to discard`, cands: pool, min: up ? 0 : n, max: n, dflt: ai.chooseFromHand(g, owner, pool, n, opts), private: true });
    },
    /** "Reveals three cards from their hand" (Blackmail): which ones the person shows. */
    chooseReveal(g, n, src) {
      const cands = g.you.hand.slice();
      if (n <= 0 || !cands.length) return [];
      if (forced(cands, n)) return cands;
      return D.choose({ what: 'reveal', text: `${src ? src.def.name + ': r' : 'R'}eveal ${n === 1 ? 'a card' : n + ' cards'} from your hand`, cands, min: n, max: n, dflt: ai.chooseReveal(g, n), private: true });
    },
    /** "Discard two cards unless you discard an artifact card": one such card, or none (then the n cards). */
    chooseUnlessDiscard(g, alt, n, src) {
      if (!alt.length) return null;
      const d = ai.chooseUnlessDiscard(g, alt, n);
      const pick = D.choose({ what: 'discard_unless', text: `${src ? src.def.name + ': d' : 'D'}iscard one of these instead of ${n === 1 ? 'a card' : n + ' cards'}? (choose none to discard ${n === 1 ? 'a card' : n + ' cards'})`, cands: alt, min: 0, max: 1, dflt: d ? [d] : [], private: true });
      return (pick || [])[0] || null;
    },
    chooseSacrifice(g, cands, n, src) {
      if (n <= 0 || !cands.length) return [];
      if (forced(cands, n)) return cands.slice(0, n);
      // Named by what is asked for ("a creature") and by the card asking, and nothing chosen in advance: the person
      // picks what to lose (the engine's pick is still a button, and the answer when none comes).
      const kind = cands.every(o => g.isCreature(o)) ? ['a creature', 'creatures'] : cands.every(o => o.def.isLand) ? ['a land', 'lands'] : cands.every(o => o.def.types.has('artifact')) ? ['an artifact', 'artifacts'] : ['a permanent', 'permanents'];
      const why = src && src.def ? `${src.def.name}${src.home && src.home !== g ? ` (${src.home.name}'s)` : ''}: ` : '';
      return D.choose({ what: 'sacrifice', text: `${why}sacrifice ${n === 1 ? kind[0] : n + ' ' + kind[1]}`.replace(/^s/, 'S'), cands, min: n, max: n, dflt: ai.chooseSacrifice(g, cands, n, src), suggest: false });
    },
    chooseCards(g, cands, n, to, ask) {
      if (n <= 0 || !cands.length) return [];
      const fromLibrary = cands.every(o => o.zone === 'library');
      if (!fromLibrary && forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: 'cards', text: ask || `${whoAsks(g)}Choose ${n === 1 ? 'a card' : 'up to ' + n + ' cards'}${to ? ' (to your ' + to + ')' : ''}`, cands, min: fromLibrary ? 0 : n, max: n, dflt: ai.chooseCards(g, cands, n, to), private: cands.some(o => o.zone === 'library' || o.zone === 'hand') });
    },
    chooseDrawnBack(g, cands, n, src) {   // T115 (Sylvan Library): the person chooses which cards drawn this turn
      if (n >= cands.length) return cands.slice();
      return D.choose({ what: 'drawn_back', text: `${src && src.def ? src.def.name + ': c' : 'C'}hoose ${n} card${n === 1 ? '' : 's'} in your hand drawn this turn (for each: pay life or put it on top of your library)`, cands, min: n, max: n, dflt: ai.chooseDrawnBack(g, cands, n, src), private: true });
    },
    choosePayLifeKeep(g, o, life, src, opts) {   // T115: pay the life to keep it, or put it on top of the library
      const gy = opts && opts.no === 'graveyard';   // T326 (Moonlight Bargain): the card goes to the graveyard instead
      return D.yesno({ what: 'pay_life_keep', card: o, text: `${src && src.def ? src.def.name + ': p' : 'P'}ay ${life} life to keep ${o.def.name}? (no: it goes ${gy ? 'into your graveyard' : 'on top of your library'})`, dflt: ai.choosePayLifeKeep(g, o, life, src), yesWord: 'Pay ' + life + ' life', noWord: gy ? 'Graveyard' : 'Top of library' });
    },
    chooseUpTo(g, cands, n, to) {
      if (n <= 0 || !cands.length) return [];
      return D.choose({ what: 'cards', text: `${whoAsks(g)}Choose any number of cards, up to ${n}${to ? ' (to your ' + to + ')' : ''}`, cands, min: 0, max: n, dflt: ai.chooseUpTo(g, cands, n, to), private: cands.some(o => o.zone === 'library' || o.zone === 'hand') });
    },
    chooseCreatures(g, cands, n, purpose, ctx, op, count) {
      if (n <= 0 || !cands.length) return [];
      const min = ctx && ctx.exactTargets ? Math.min(n, ctx.exactTargets) : count && count.min != null ? Math.min(count.min, n) : ((purpose === 'copy' && !(ctx && ctx.copyTarget)) || purpose === 'draw_watch' || purpose === 'permanent_optional' ? 0 : Math.min(n, 1));   // T280: strive copies: exactly as many as paid for; T266: count.min = the fewest the words allow (effects.js ownTargets: "up to N target" 0); Tamiyo's +1: "up to two" (none allowed); "you may have it enter as a copy": none is allowed; "a copy of target creature" is a target
      if (min && cands.length === 1 && n >= 1) return cands.slice();
      const noun = purpose && purpose.startsWith('permanent') ? 'permanent' : 'creature';
      return D.choose({ what: 'targets', purpose, text: `${ctx && ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose ${howMany(min, n, noun, noun + 's')}${purpose ? ' ' + purposeWord(purpose) : ''}`, cands, min, max: n, dflt: ai.chooseCreatures(g, cands, n, purpose, ctx), source: ctx && ctx.src });
    },
    chooseOwnTargets(g, cands, max, info) {
      if (!cands.length || max <= 0) return [];
      const min = info && info.exact ? Math.min(max, cands.length) : info && info.optional ? 0 : 1;   // T280: strive: exactly the targets paid for (601.2c)
      if (min && cands.length === 1) return cands.slice();
      // T277: callers also offer other players' permanents ("any number of target creatures", Solidarity of Heroes): say so
      // (train: T266's min/max wording kept for one's own permanents)
      const mineOnly = cands.every(o => !g.isForeign(o)), crs = cands.every(o => (o.home || g).isCreature(o));
      const noun = mineOnly ? `${min === max ? (max === 1 ? 'one' : max) : howMany(min, max, '', '').trim()} of your permanents` : max === 1 ? (crs ? 'a creature' : 'a permanent') : (min === max ? max : 'up to ' + max) + (crs ? ' creatures' : ' permanents');   // T280: strive (min === max): "Choose 2 creatures", not "up to 2"
      return D.choose({ what: 'targets', purpose: info && info.op, text: `${info && info.src ? info.src.def.name + ': c' : 'C'}hoose ${noun}${info && info.op ? ' ' + purposeWord(info.op) : ''}`, cands, min, max, dflt: ownDefault(g, cands, max, info || {}, min), source: info && info.src });
    },
    chooseSwapPair(g, perms, cardsOf, src) {   // T187 (Goblin Welder): the permanent first, then a card from its controller's graveyard
      if (!perms.length) return [];
      const p = this.chooseEnemyTargets(g, perms, 1, 'sacrifice')[0]; if (!p) return [];
      const cs = cardsOf(p); if (!cs.length) return [];
      const c = cs.length === 1 ? cs[0] : (D.choose({ what: 'swap_card', text: `${src ? src.def.name + ': c' : 'C'}hoose a card in ${(p.home || g).name}'s graveyard to return`, cands: cs, min: 1, max: 1, dflt: [cs[0]], source: src }) || [])[0];
      return c ? [p, c] : [];
    },
    chooseExchangeTwo(g, cands, src) {
      // any two of them, anyone's (701.12b: two under one controller exchange nothing)
      if (cands.length < 2) return [];
      const dflt = ai.chooseExchangeTwo(g, cands, src);
      return D.choose({ what: 'targets', purpose: 'gain_control', text: `${src ? src.def.name + ': c' : 'C'}hoose two targets to exchange control of`, cands, min: 2, max: 2, dflt: dflt.length === 2 ? dflt : cands.slice(0, 2), source: src || null });
    },
    chooseOkoExchange(g, own, opposing, src) {
      if (!own.length || !opposing.length) return [];
      const a = this.chooseOwnTargets(g, own, 1, { op: 'gain_control', src, avoid: src });
      const b = this.chooseEnemyTargets(g, opposing, 1, 'exchange');
      return a.length && b.length ? [a[0], b[0]] : [];
    },
    chooseEnemyTargets(g, cands, n, op, legal, exact = false, optional = false) {
      const all = legal ? legal() : cands;
      if (!all.length || n <= 0) return [];
      if (all.length === 1 && n >= 1 && !optional) return all.slice();
      const src = g.liveSrc || null;
      if (exact && all.length === n) return all.slice();
      if (exact) {
        const dflt = [...new Set(ai.chooseEnemyTargets(g, cands, n, op).concat(all))].slice(0, n);
        return D.choose({ what: 'targets', purpose: op, text: `Choose ${n} targets ${purposeWord(op)}`, cands: all, min: n, max: n, dflt, source: src });
      }
      return D.choose({ what: 'targets', purpose: op, text: `${src ? src.def.name + ': c' : 'C'}hoose ${howMany(optional ? 0 : 1, n, 'target', 'targets')} ${purposeWord(op)}`, cands: all, min: optional ? 0 : 1, max: n, dflt: ai.chooseEnemyTargets(g, cands, n, op), source: src });
    },
    /** Exile N cards from your own hand, the effect making you (Skullcap Snail's "target opponent exiles a card from their hand"; "exile a card from your hand"). */
    chooseExileFromHand(g, cands, n, src) {
      if (cands.length <= n) return cands.slice();
      return D.choose({ what: 'exile_hand', text: `${src ? src.def.name + ': e' : 'E'}xile ${n === 1 ? 'a card' : n + ' cards'} from your hand`, cands, min: n, max: n, dflt: ai.chooseExileFromHand(g, cands, n, src), private: true });
    },
    /**
     * T275: "exile a card from your hand … (imprint)" (Chrome Mox, Isochron Scepter): which card is the person's to choose
     * (406.1 / 702 imprint: the player exiling chooses); the engine's own pick (a coloured card, the lowest mana value) is the default.
     */
    chooseImprintCard(g, cands, src) {
      if (!cands.length) return [];
      const dflt = (cands.some(o => (o.def.colors || []).length) ? cands.filter(o => (o.def.colors || []).length) : cands).slice().sort((a, b) => a.def.mv - b.def.mv)[0];
      if (cands.length === 1) return cands.slice();
      return D.choose({ what: 'exile_hand', text: `${src && src.def ? src.def.name + ': e' : 'E'}xile which card from your hand (imprint)?`, cands, min: 1, max: 1, dflt: [dflt], private: true });
    },
    /** T275: "sacrifice it unless you pay {E}… / at end of turn sacrifice it unless you pay" energy: pay to keep it, the person's choice (118.12). */
    keepTokenForEnergy(g, o, need) {
      const have = ((g.you.pcounters || {}).energy) || 0;
      return D.yesno({ what: 'pay_energy', card: o, amount: need, text: `Pay ${need} energy (you have ${have}) to keep ${o.def.name}? (no: it is sacrificed)`, dflt: true, yesWord: `Pay ${need} energy`, noWord: 'Sacrifice it' });
    },
    /** T275: "copy any number of target spells" (601.2c): which spells on the stack the person targets; the default is their own spells. */
    chooseCopySpells(g, items, src) {
      if (!items.length) return [];
      const cands = items.map(it => it.obj), dflt = items.filter(x => x.g === g && !x.copy).map(it => it.obj);
      const picks = D.choose({ what: 'targets', text: `${src && src.def ? src.def.name + ': c' : 'C'}opy which spells? (any number)`, cands, min: 0, max: cands.length, dflt, source: src });
      return items.filter(it => (picks || []).includes(it.obj));
    },
    /** Venture into the dungeon: the person chooses the dungeon and the room at each fork (dungeons.js). */
    venture(g, which, ctx) { return require('./dungeons').ventureLive(g, which, ctx, D); },
    /** "Goad target creature": which (the AI's pick is the default; "you may" / "up to" allows none). */
    chooseGoad(g, cands, n, dflt, info) {
      const src = (info && info.src) || g.liveSrc || null;
      const min = info && info.may ? 0 : Math.min(1, n);
      if (min && cands.length <= n) return cands.slice(0, n);
      return D.choose({ what: 'targets', purpose: 'goad', text: `${src ? src.def.name + ': c' : 'C'}hoose ${howMany(min, n, 'creature', 'creatures')} to goad (it attacks each combat, and someone other than you if able)`, cands, min, max: n, dflt, source: src });
    },
    /** Moonbow Illusionist: "target land" — any land on the battlefield it can target; the AI's pick (an opponent's untapped land) is the default. */
    chooseLandToChange(g, ctx) {
      const cands = g.bf.concat(g.foreignBf()).filter(o => o.zone === 'battlefield' && (o.home || g).isLandObj(o) && !(g.isForeign(o) && ((o.home || g).hasKw(o, 'hexproof') || (o.home || g).hasKw(o, 'shroud'))));
      if (!cands.length) return null;
      const d = ai.chooseLandToChange(g, ctx);
      const r = D.choose({ what: 'targets', purpose: 'land_type', text: `${ctx && ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose the target land (it becomes the basic land type of your choice until end of turn)`, cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]] });
      return (r && r[0]) || null;
    },
    chooseUntap(g, cands, n, opts) {
      if (!cands.length || n <= 0) return [];
      if (forced(cands, n) && !(opts && opts.upTo)) return cands.slice();             // "up to N": the person may untap fewer
      const own = cands.filter(o => o.tapped && !g.isForeign(o));                     // the AI's pick: a tapped one of its own
      return D.choose({ what: 'untap', text: `Untap ${howMany(opts && opts.upTo === false ? 1 : 0, n, 'permanent', 'permanents')}`, cands, min: opts && opts.upTo === false ? 1 : 0, max: n, dflt: own.length ? ai.chooseUntap(g, own, n) : [] });   // T262: "untap one or two target" (upTo false): at least one
    },
    /** "Exile a card from a graveyard" (no target): the person picks among the cards it may be, whoever owns them. */
    chooseGraveyardExile(g, cands, n, dflt) {
      if (!cands.length || n <= 0) return [];
      if (forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: 'exile_graveyard', text: `Exile ${n === 1 ? 'a card' : n + ' cards'} from a graveyard`, cands, min: n, max: n, dflt });
    },
    /** T177: which of the spell's card types its "one spell of each card type" permission uses up (Aminatou's Augury). */
    chooseSlotType(g, obj, types, others, slots) {
      if (types.length < 2) return types[0];
      const d = ai.chooseSlotType(g, obj, types, others, slots);
      const i = D.pickOne({ what: 'slot_type', card: obj, text: `${obj.def.name}: cast it as your spell of which card type?`, options: types.map(t => t.charAt(0).toUpperCase() + t.slice(1)), dflt: Math.max(0, types.indexOf(d)) });
      return types[i] || d;
    },
    /** T10 forage (701.61a): exile three cards from your graveyard or sacrifice a Food (both possible). */
    chooseForage(g, foods, src) {
      const d = ai.chooseForage(g, foods, src);
      const i = D.pickOne({ what: 'forage', card: src, text: `${src ? src.def.name + ': ' : ''}forage how?`, options: ['Exile three cards from your graveyard', 'Sacrifice a Food'], dflt: d === 'food' ? 1 : 0 });
      return i === 1 ? 'food' : 'exile';
    },
    chooseExileFromGraveyard(g, cands, n) {
      if (!cands.length || n <= 0) return [];
      if (forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: 'exile_graveyard', text: `Exile ${n === 1 ? 'a card' : n + ' cards'} from your graveyard`, cands, min: n, max: n, dflt: ai.chooseExileFromGraveyard(g, cands, n) });
    },
    /**
     * The person chooses modes (effects.pickModes sets e.modes: legal, min, max, repeat, against): a menu of exactly the
     * modes that can be chosen, numbered as on the card (index = the mode's place on the card), at least `min` and at most
     * `max`. A mode that may be chosen more than once (700.2d) is asked one pick at a time. "An opponent chooses one" asks
     * the opponent's seat (against: for someone else's spell).
     */
    chooseModes(g, e, ctx) {
      const rd = e.rd || {}, M = e.modes || {};
      if ((rd.cost === 'spree' || rd.cost === 'tiered') && ctx && ctx.src && ctx.src.spreePicks) return ctx.src.spreePicks;   // chosen as it was cast (driver castIntent)
      const opts = M.options || [];
      const legal = M.legal || opts.map((_, i) => i);                    // the modes with a legal target: only these are shown
      const max = M.max != null ? M.max : Math.max(1, M.choose || 1), lo = M.min != null ? Math.min(M.min, max) : max;
      if (!M.repeat && legal.length <= lo && lo === max) return legal.slice();     // nothing to choose ("you may choose both instead" still asks: one or both)
      const dflt = ai.chooseModes(g, e, ctx);
      const texts = opts.map((o, i) => (RMODAL.wordsOf(e, i) || o.map(x => x.text || (x.op === 'create_token' && x.token && x.token.name ? `Create a ${x.token.name} token` : x.op)).join(' ').trim() || 'mode ' + (i + 1)).slice(0, 120));
      const menu = texts.map((text, index) => ({ index, text })).filter(o => legal.includes(o.index));
      const card = ctx && ctx.src ? D.opt(ctx.src) : null, name = ctx && ctx.src ? ctx.src.def.name : '';
      const whose = M.against && ctx && ctx.src ? ` (an opponent chooses for ${name})` : '';
      const many = n => (n === 1 ? 'one' : n === 2 ? 'two' : String(n));
      if (M.repeat) {
        // the same mode more than once: one pick at a time
        const picks = [];
        while (picks.length < max) {
          const left = picks.length >= lo ? 0 : 1;
          const one = D.ask({ kind: 'modes', card, min: left, max: 1, options: menu, default: { modes: dflt[picks.length] != null ? [dflt[picks.length]] : [] },
            text: `${name ? name + ': c' : 'C'}hoose mode ${picks.length + 1} of ${lo === max ? many(max) : 'up to ' + many(max)} (the same mode may be chosen again)${whose}` },
          a => { const i = Number([].concat((a && a.modes) || [])[0]); return legal.includes(i) ? [i] : left ? (dflt[picks.length] != null ? [dflt[picks.length]] : [legal[0]]) : []; });
          if (!one.length) break;
          picks.push(one[0]);
        }
        return picks;
      }
      const what = lo === max ? (max === 1 ? 'one mode' : many(max) + ' modes') : lo === 0 ? 'up to ' + many(max) + (max === 1 ? ' mode' : ' modes') : many(lo) + ' or ' + (max >= legal.length && max > 2 ? 'more' : many(max)) + ' modes';
      return D.ask({ kind: 'modes', card, min: lo, max, options: menu, default: { modes: dflt }, text: `${name ? name + ': c' : 'C'}hoose ${what}${whose}` }, a => {
        const picks = [...new Set([].concat((a && a.modes) || []).map(Number).filter(i => legal.includes(i)))];
        return picks.length >= lo && picks.length <= max ? picks : dflt;
      });
    },
    /** Awaken: which land of theirs gets the counters (a target, chosen as the spell is cast). */
    // K4: earthbend (701.66a): the target land, chosen as the ability goes on the stack
    chooseEarthbendLand(g, cands, src, n) {
      if (cands.length <= 1) return cands[0] || null;
      const d = ai.chooseEarthbendLand(g, cands);
      return D.choose({ what: 'targets', purpose: 'earthbend', text: `${src ? src.def.name : 'Earthbend'} (earthbend ${n}): which land of yours becomes a 0/0 creature with haste and gets ${n} +1/+1 counter${n === 1 ? '' : 's'}?`, cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]], source: src })[0] || d;
    },
    chooseAwakenLand(g, cands, src, n) {
      if (cands.length <= 1) return cands[0] || null;
      const d = ai.chooseAwakenLand(g, cands);
      return D.choose({ what: 'targets', purpose: 'awaken', text: `${src ? src.def.name : 'Awaken'} (awaken ${n}): which land of yours gets ${n} +1/+1 counter${n === 1 ? '' : 's'} and becomes a 0/0 Elemental creature with haste?`, cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]], source: src })[0] || d;
    },
    // Spree: the person picks the modes as the spell is cast (driver castIntent). Here — when the engine asks whether the
    // card can be cast at all — the AI's modes, else the cheapest one the spare mana pays, so the card is offered.
    chooseSpree(g, obj, e, spare, opt) {
      const r = ai.chooseSpree(g, obj, e, spare, opt);
      if (r && r.picks.length) return r;
      const cs = g.spreeCosts(obj.def, e);
      if (cs.some(c => !c)) return null;
      const i = cs.map((c, k) => k).filter(k => cs[k].generic + cs[k].pips.length <= spare).sort((x, y) => (cs[x].generic + cs[x].pips.length) - (cs[y].generic + cs[y].pips.length))[0];
      return i == null ? null : { picks: [i], cost: { generic: cs[i].generic, pips: cs[i].pips.slice() } };
    },
    chooseAuraHost(g, aura) {
      // A bestow Aura spell: any creature it can target, theirs or an opponent's (the creatures castable() counted).
      if (aura.def.bestowed) {
        const cands = g.bestowHosts(aura);
        if (cands.length <= 1) return cands[0] || null;
        const d = ai.chooseAuraHost(g, aura);
        return D.choose({ what: 'aura_host', text: `${aura.def.name} (bestow): enchant which creature?`, cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]], source: aura })[0] || null;
      }
      // P38c: every object its enchant line allows (read/keyword.js rdKw.enchant via Game#enchantHosts): targeted when the
      // Aura is cast, only chosen when it is put onto the battlefield otherwise (303.4f; g.auraUntargeted)
      const en = require('../sim/read/keyword').enchantOf(aura.def);
      if (!en) return null;
      const hs = g.enchantHosts(aura);
      if (!hs.length) return null;
      if (hs.length === 1) return hs[0];
      const harm = /enchanted creature [^.]*?(can'?t attack|can'?t block|loses all (other )?abilities|doesn'?t untap|is goaded)/i.test(aura.def.text || '');
      const mine = hs.filter(o => (o.home || g) === g), theirs = hs.filter(o => (o.home || g) !== g);
      const cands = harm ? theirs.concat(mine) : mine.concat(theirs);
      const d = ai.chooseAuraHost(g, aura);
      const what = en.card ? en.types.join(' or ') + ' card in a graveyard' : String(en.param || 'permanent').toLowerCase();
      return D.choose({ what: 'aura_host', text: `${aura.def.name}: enchant which ${what}?`, cands, min: 1, max: 1, dflt: d && cands.includes(d) ? [d] : [cands[0]], source: aura })[0] || null;
    },
    // ── splice / cipher costs and choices (K3) ──────────────────────────────
    /** K8b conspire (702.78a): the person is asked as the spell is cast (driver castIntent, what 'conspire', like casualty), not
     * while Game#castable lists what they can cast: nothing here. */
    chooseConspire() { return null; },
    /** Cipher (702.99a): "you may exile this spell card encoded on a creature you control" — which one, or none. */
    chooseCipherHost(g, card, cands) {
      if (!cands.length) return null;
      const d = ai.chooseCipherHost(g, card, cands);
      return D.choose({ what: 'cipher', text: `${card.def.name} (cipher): exile it encoded on a creature you control? Whenever that creature deals combat damage to a player, you may cast a copy of it without paying its mana cost. (Choose none to put it into your graveyard)`, cands, min: 0, max: 1, dflt: d ? [d] : [], source: card })[0] || null;
    },
    /** Trench Behemoth's landfall: which creature an opponent controls is made to attack. */
    chooseMustAttackTarget(g, cands, text) {
      if (forced(cands, 1)) return cands[0];
      const r = D.choose({ what: 'targets', purpose: 'must_attack', text: text || 'Choose a creature an opponent controls: it attacks during its controller\'s next combat phase if able', cands, min: 1, max: 1, dflt: [ai.chooseMustAttackTarget(g, cands)], source: g.liveSrc });
      return (r && r[0]) || ai.chooseMustAttackTarget(g, cands);
    },
    /** "Each opponent must attack with at least one creature each combat if able" (Seeker of Slaanesh): which creature attacks. */
    chooseForcedAttacker(g, cands, src) {
      const d = ai.chooseForcedAttacker(g, cands, src);
      return D.choose({ what: 'forced_attacker', text: `${src ? src.def.name + ': y' : 'Y'}ou must attack with at least one creature this combat if able. Which creature attacks?`, cands, min: 1, max: 1, dflt: [d], source: src })[0] || d;
    },
    /** A creature that must attack (Trench Behemoth's landfall): whom it attacks is its controller's choice. */
    chooseForcedDefender(g, o, cands, dflt) {
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, source: D.ref(o), options: cands.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + dflt.game.seat] },
        text: `${o.def.name} must attack this combat: whom does it attack?` }, a => { const k = a && [].concat(a.choose || [])[0]; return cands.find(p => k === 'player:' + p.game.seat || String(k) === String(p.game.seat)) || dflt; });
    },
    /** Fabricate N (702.123, K7c): counters on the permanent, or N Servo tokens. */
    chooseFabricate(g, src, n) {
      const yes = D.yesno({ what: 'fabricate', card: src, text: `${src.def.name} — fabricate ${n}: put ${n} +1/+1 counter${n === 1 ? '' : 's'} on it, or create ${n} 1/1 Servo artifact creature token${n === 1 ? '' : 's'}?`, dflt: ai.chooseFabricate(g, src, n) === 'counters', yesWord: `${n} +1/+1 counter${n === 1 ? '' : 's'}`, noWord: `${n} Servo${n === 1 ? '' : 's'}` });
      return yes ? 'counters' : 'tokens';
    },
    /** Partner with (702.124j): put the named card from the library into hand? */
    choosePartnerWith(g, name, card) { return D.yesno({ what: 'partner_with', card, text: `Partner with: put ${name} from your library into your hand (then shuffle)?`, dflt: true }); },
    /** A token put onto the battlefield attacking (mobilize, 508.4): which player it attacks. */
    chooseTokenDefender(g, tok, opps, dflt) {
      if (opps.length <= 1) return opps[0] || dflt;
      const d0 = opps.includes(dflt) ? dflt : opps[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, source: D.ref(tok), options: opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + d0.game.seat] },
        text: `${tok.def.name} token enters tapped and attacking: which player does it attack?` }, a => { const k = a && [].concat(a.choose || [])[0]; return opps.find(p => k === 'player:' + p.game.seat || String(k) === String(p.game.seat)) || d0; });
    },
    /** T315: what attacking creature `o` attacks now (Portal Mage): opts [{ p, w }]; no choice keeps it where it is. */
    chooseReattack(g, o, opts, src) {
      const key = x => x.w ? keyOf(x.w) : 'player:' + x.p.game.seat, dflt = ai.chooseReattack(g, o, opts, src);
      return D.ask({ kind: 'choose', what: 'reattack', min: 0, max: 1, source: src ? D.ref(src) : undefined, options: opts.map(x => x.w ? { key: key(x), kind: 'card', name: x.w.def.name, seat: x.p.game.seat } : { key: key(x), kind: 'player', seat: x.p.game.seat, name: x.p.game.name, life: x.p.game.you.life }), default: { choose: dflt ? [key(dflt)] : [] },
        text: `${src ? src.def.name + ': ' : ''}${o.def.name} is attacking. Choose another player or permanent for it to attack, or none to leave it` }, a => { const k = a && [].concat(a.choose || [])[0]; return k == null ? null : opts.find(x => key(x) === k || (!x.w && String(k) === String(x.p.game.seat))) || null; });
    },
    /** A splice cost "An opponent gains 5 life" (Roar of Jukai): which opponent. */
    /** T326 Reverse the Sands: which players, then which of their totals each one gets (one each). */
    chooseRedistribute(g, rows, label) {
      const dflt = ai.chooseRedistribute(g, rows), keyOf = k => 'player:' + rows[k].seat;
      const picked = D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 0, max: rows.length, options: rows.map((r, k) => ({ key: keyOf(k), kind: 'player', seat: r.seat, name: r.name, life: r.life })),
        default: { choose: rows.map((r, k) => k).filter(k => dflt[k] !== rows[k].life).map(keyOf) }, text: `${label}: redistribute the life totals of which players?` },
        a => { const ks = [].concat((a && a.choose) || []); return rows.map((r, k) => k).filter(k => ks.includes(keyOf(k)) || ks.map(String).includes(String(rows[k].seat))); });
      const out = rows.map(r => r.life); if (picked.length < 2) return out;
      const pool = picked.map(k => rows[k].life);
      for (const k of picked.slice(0, -1)) {
        const opts = [...new Set(pool)], d0 = pool.includes(dflt[k]) ? dflt[k] : pool[0];
        const i = D.pickOne({ what: 'life_total', text: `${label}: which life total does ${rows[k].name} get?`, options: opts.map(x => x + ' life'), dflt: Math.max(0, opts.indexOf(d0)) });
        const v = opts[i] != null ? opts[i] : d0;
        out[k] = v; pool.splice(pool.indexOf(v), 1);
      }
      out[picked[picked.length - 1]] = pool[0];
      return out;
    },
    chooseLifeGiftOpp(g, opps, n, label) {
      if (opps.length <= 1) return opps[0] || null;
      const dflt = ai.chooseLifeGiftOpp(g, opps) || opps[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + dflt.game.seat] },
        text: `${label}: which opponent gains ${n} life?` }, a => { const k = a && [].concat(a.choose || [])[0]; return opps.find(p => k === 'player:' + p.game.seat || String(k) === String(p.game.seat)) || dflt; });
    },
    /** "Choose an opponent." as a spell resolves (Intellectual Offering): not a target, any opponent. */
    chooseDamagedPlayer(g, seats, obj, c) {
      if (seats.length <= 1) return seats[0] || null;
      const keyOf = s => 'player:' + (s === g ? g.seat : s.game.seat), dflt = ai.chooseDamagedPlayer(g, seats, obj, c) || seats[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: seats.map(s => (s === g ? { key: keyOf(s), kind: 'player', seat: g.seat, name: g.name, life: g.you.life } : { key: keyOf(s), kind: 'player', seat: s.game.seat, name: s.game.name, life: s.game.you.life })), default: { choose: [keyOf(dflt)] },
        text: `${obj.def.name}: ${c && c.secret ? 'secretly choose an opponent (hidden from the other players until you reveal it)' : 'choose a player'}` }, a => { const k = a && [].concat(a.choose || [])[0]; return seats.find(s => keyOf(s) === k) || dflt; });
    },
    /** P25c: the target Equipment / Auras to attach (one, up to one, or any number). */
    chooseWearers(g, cands, n, info) {
      if (!cands.length || n <= 0) return [];
      const min = info && info.min != null ? info.min : 1, max = n === Infinity ? cands.length : n;
      if (min && cands.length === 1) return cands.slice();
      return D.choose({ what: 'targets', purpose: 'attach', text: `${info && info.src ? info.src.def.name + ': c' : 'C'}hoose ${max === 1 ? 'the Equipment or Aura' : 'any number of Equipment or Auras'} to attach`, cands, min, max, dflt: ai.chooseWearers(g, cands, n, info), source: info && info.src });
    },
    /** P25c: you choose one of the players tied for a rule (Loxodon Peacekeeper); that player gains control of obj. */
    chooseTiedPlayer(g, seats, obj) {
      if (seats.length <= 1) return seats[0] || null;
      const keyOf = s => 'player:' + (s === g ? g.seat : s.game.seat), dflt = ai.chooseTiedPlayer(g, seats, obj) || seats[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: seats.map(s => (s === g ? { key: keyOf(s), kind: 'player', seat: g.seat, name: g.name, life: g.you.life } : { key: keyOf(s), kind: 'player', seat: s.game.seat, name: s.game.name, life: s.game.you.life })), default: { choose: [keyOf(dflt)] },
        text: `${obj ? obj.def.name : 'Tie'}: players are tied, choose the one who gains control` }, a => { const k = a && [].concat(a.choose || [])[0]; return seats.find(s => keyOf(s) === k) || dflt; });
    },
    chooseNamedOpp(g, opps, label) {
      if (opps.length <= 1) return opps[0] || null;
      const dflt = ai.chooseNamedOpp(g, opps) || opps[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + dflt.game.seat] },
        text: `${label ? label + ': ' : ''}choose an opponent` }, a => { const k = a && [].concat(a.choose || [])[0]; return opps.find(p => k === 'player:' + p.game.seat || String(k) === String(p.game.seat)) || dflt; });
    },
    /** T113 (310.11a): the opponent who protects a Siege of the person's as it enters. */
    chooseProtector(g, obj, opps) {
      if (opps.length <= 1) return opps[0] || null;
      const dflt = ai.chooseProtector(g, obj, opps) || opps[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + dflt.game.seat] },
        text: `${obj.def.name}: choose an opponent to protect it (they can block creatures attacking it)` }, a => { const k = a && [].concat(a.choose || [])[0]; return opps.find(p => k === 'player:' + p.game.seat || String(k) === String(p.game.seat)) || dflt; });
    },
    /** Gift (702.174a): the opponent chosen as the spell is cast. */
    chooseGiftOpp(g, opps, obj) {
      if (opps.length <= 1) return opps[0] || null;
      const dflt = ai.chooseGiftOpp(g, opps) || opps[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + dflt.game.seat] },
        text: `${obj ? obj.def.name + ': ' : ''}which opponent do you promise the gift (${(obj && obj.def.giftWords) || 'a gift'}) to?` }, a => { const k = a && [].concat(a.choose || [])[0]; return opps.find(p => k === 'player:' + p.game.seat || String(k) === String(p.game.seat)) || dflt; });
    },
    /** A cost "Tap an untapped white creature you control" (splice): which. */
    /** T342 (Game#spentRiderOptions): activate this mana ability first and spend its mana on the spell / ability (its trigger)? */
    chooseSpendRider(g, opts, on, kind, cost) {
      for (const o of opts) if (D.yesno({ what: 'spend_rider', card: o.obj, text: `${o.obj.def.name}: activate "${o.alt.abilText}" first and spend that mana ${kind === 'cast' ? 'on ' + on.def.name : 'on this ability'}?`, dflt: false })) return o;
      return null;
    },
    chooseTapCost(g, cands, n, obj, label) {
      if (forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: 'tap', text: `${label}: tap ${n === 1 ? 'which creature' : n + ' creatures'}?`, cands, min: n, max: n, dflt: cands.slice(0, n), source: obj });
    },
    /** A cost "Return a blue creature you control to its owner's hand" (splice): which. */
    /** T326: "Put two cards from a single graveyard on the bottom of their owner's library" (Jötun Grunt): which cards, all of one graveyard. */
    chooseGraveyardCards(g, piles, n, ctx) {
      const dflt = ai.chooseGraveyardCards(g, piles, n, ctx), cands = piles.flat();
      const picks = D.choose({ what: 'gy_cards', text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}choose ${n} cards from a single graveyard`, cands, min: n, max: n, dflt, suggest: false }) || [];
      return picks.length === n && piles.some(gy => picks.every(o => gy.includes(o))) ? picks : dflt;
    },
    /** T326: a cost "Exile a land you control" (Lunar Hatchling's escape): which of the person's permanents is exiled. */
    chooseExileCost(g, cands, n, obj, label) {
      if (forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: 'exile_cost', text: `${label}: exile which ${n === 1 ? 'permanent' : n + ' permanents'} you control?`, cands, min: n, max: n, dflt: ai.chooseSacrifice(g, cands, n, obj), source: obj, suggest: false });
    },
    chooseBounceCost(g, cands, n, obj, label) {
      if (forced(cands, n)) return cands.slice(0, n);
      return D.choose({ what: 'return', text: `${label}: return which ${n === 1 ? 'creature' : n + ' creatures'} to its owner's hand?`, cands, min: n, max: n, dflt: cands.slice().sort((a, b) => (a.def.mv || 0) - (b.def.mv || 0)).slice(0, n), source: obj });
    },
    /** A cost "Return a land you control to its owner's hand" (Meloku, the Soratami): which land (a tapped one first by default). */
    /** "Return three creatures you control to their owner's hand" (Dust Elemental): the person picks which. */
    chooseReturnOwn(g, cands, n, src) {
      const d = ai.chooseReturnOwn(g, cands, n, src);
      const r = D.choose({ what: 'return', text: `${src ? src.def.name + ': ' : ''}return ${n} of these to their owner's hand`, cands, min: n, max: n, dflt: d, source: src });
      return r && r.length === n ? r : d;
    },
    chooseReturnLand(g, cands, obj) {
      if (forced(cands, 1)) return cands[0];
      const d = ai.chooseReturnLand(g, cands, obj);
      const r = D.choose({ what: 'return', text: `${obj.def.name}: return which ${cands.every(o => o.def.isLand) ? 'land' : 'permanent'} to its owner's hand?`, cands, min: 1, max: 1, dflt: [d], source: obj });
      return (r && r[0]) || d;
    },
    /** "…the basic land type of your choice" (Moonbow Illusionist): the person names it. */
    chooseBasicLandType(g, land, ctx) {
      const types = ['plains', 'island', 'swamp', 'mountain', 'forest'], d = ai.chooseBasicLandType(g, land, ctx);
      const i = D.pickOne({ card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}choose a basic land type${land ? ' for ' + land.def.name : ''}`, options: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'], dflt: Math.max(0, types.indexOf(d)) });
      return types[i] || d;
    },
    /** "…unless a player has this creature deal N damage to them" (Barbarian Bully): any player may, the person is asked. */
    chooseUnlessDamage(g, ctx, w) {
      return D.yesno({ what: 'unless', card: w.src, text: `${w.src.def.name}: have it deal ${w.n} damage to you to stop its effect?`, dflt: false });
    },
    chooseExploreGraveyard(g, explorer, card) { return D.yesno({ what: 'explore', card, text: `${explorer.def.name} explores: ${card.def.name} was revealed. Put it into your graveyard? (no: it stays on top of your library)`, dflt: ai.chooseExploreGraveyard(g, explorer, card), yesWord: 'Graveyard', noWord: 'Keep on top' }); },
    /**
     * Scry N / surveil N: which go away (to the bottom / into the graveyard), then the order of those kept on top (and, for
     * scry, of those put on the bottom) — ordered picks, as for the order of triggers.
     */
    chooseScry(g, cards, away) {
      const ai0 = ai.chooseScry(g, cards, away), word = away === 'graveyard' ? 'surveil' : 'scry', n = cards.length;
      const gone = D.choose({ what: 'scry', purpose: word, private: true, cands: cards, min: 0, max: n, dflt: ai0.away,
        text: `${word === 'scry' ? 'Scry' : 'Surveil'} ${n}: choose the cards to put ${away === 'graveyard' ? 'into your graveyard' : 'on the bottom of your library'} (the rest go back on top)` }) || [];
      let top = cards.filter(o => !gone.includes(o)), out = gone;
      if (top.length > 1) top = D.choose({ what: 'order', purpose: word + '_top', private: true, cands: top, min: top.length, max: top.length, dflt: ai0.top.filter(o => top.includes(o)).concat(top.filter(o => !ai0.top.includes(o))),
        text: 'Put them back on top of your library: pick them in order, the first you pick will be the top card' }) || top;
      if (away !== 'graveyard' && gone.length > 1) out = D.choose({ what: 'order', purpose: 'scry_bottom', private: true, cands: gone, min: gone.length, max: gone.length, dflt: gone,
        text: 'Put them on the bottom of your library: pick them in order, the last you pick will be the bottom card' }) || gone;
      return { top, away: out };
    },
    /**
     * A search (P17): the person sees the cards they may find only while searching (a private prompt), and picks; with a stated
     * quality they may find none (701.23b, min 0), for "a card" they must find as many as there are (701.23d, min = opts.must).
     */
    chooseSearch(g, cands, n, opts) {
      if (n <= 0 || !cands.length) return [];
      const o = opts || {}, must = Math.min(o.must || 0, n, cands.length);
      const where = o.to === 'battlefield' ? 'onto the battlefield' : o.to === 'graveyard' ? 'into the graveyard' : o.to === 'exile' ? 'into exile' : o.to === 'top' ? 'on top of the library' : o.to ? 'into your hand' : '';
      const whose = o.lib ? o.lib.name + "'s library" : o.looked ? 'the cards you looked at' : 'your library';
      return D.choose({ what: 'search', purpose: o.looked ? 'looked' : 'search', private: true, cands, min: must, max: n, dflt: ai.chooseSearch(g, cands, n, o),
        text: `${o.src ? o.src.def.name + ': ' : ''}search ${whose}: choose ${must === n ? n : (must ? must + ' to ' : 'up to ') + n} card${n === 1 ? '' : 's'}${where ? ' to put ' + where : ''}${o.reveal ? ' (revealed)' : ''}` }) || [];
    },
    /** "Put it into your hand or graveyard": the person picks. */
    chooseZone(g, card, choices, src) {
      const i = D.pickOne({ what: 'zone', text: `${src ? src.def.name + ': ' : ''}put ${card.def.name} where?`, options: choices.map(z => (z === 'hand' ? 'into your hand' : 'into your graveyard')), dflt: Math.max(0, choices.indexOf(ai.chooseZone(g, card, choices, src))) });
      return choices[i] || choices[0];
    },
    /** "… in any order": the person picks the order. */
    chooseOrder(g, cards, where) {
      if (cards.length < 2) return cards.slice();
      return D.choose({ what: 'order', purpose: where, private: true, cands: cards, min: cards.length, max: cards.length, dflt: ai.chooseOrder(g, cards, where),
        text: where === 'library_top' ? 'Put them on top of your library: pick them in order, the first you pick will be the top card' : 'Put them on the bottom of your library: pick them in order, the last you pick will be the bottom card' }) || cards.slice();
    },
    keepOnTop(g, obj) { return D.yesno({ what: 'scry', private: true, card: obj, text: `${obj.def.name} is on top of your library. Keep it there? (no: away)`, dflt: ai.keepOnTop(g, obj) }); },
    declineDraw(g, n) { return !D.yesno({ what: 'may_draw', text: `Draw ${n === 1 ? 'a card' : n + ' cards'}?`, dflt: !ai.declineDraw(g, n) }); },
    /** "Two target players each draw" / "any number of target players each draw": the person picks the players. */
    chooseTargetPlayers(g, legal, min, max, ctx, e) {
      const keyOf = p => 'player:' + (p.self ? g.seat : p.opp.game.seat);
      const options = legal.map(p => (p.self ? { key: keyOf(p), kind: 'player', seat: g.seat, name: g.name, life: g.you.life } : { key: keyOf(p), kind: 'player', seat: p.opp.game.seat, name: p.opp.game.name, life: p.opp.game.you.life }));
      const dflt = (ai.chooseTargetPlayers(g, legal, min, max, ctx, e) || []).map(keyOf);
      const src = ctx && ctx.src;
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min, max, source: src ? D.ref(src) : null, options, default: { choose: dflt },
        text: `${src ? src.def.name + ': ' : ''}choose ${min === max ? max : (min ? min + ' to ' : 'up to ') + max} target player${max === 1 ? '' : 's'} to ${e && e.op === 'gain_life' && e.rd && e.rd.form === 'exchange' ? 'exchange life totals' : e && e.op === 'gain_life' ? 'gain life' : e && e.op === 'lose_life' ? 'lose life' : e && (e.op === 'mill' || e.op === 'discard') ? e.op : e && e.op === 'copy_spell' ? 'copy that spell' : 'draw'}` },
        a => { const ks = [].concat((a && a.choose) || []); const got = legal.filter(p => ks.includes(keyOf(p))); return got.length >= min ? got.slice(0, max) : legal.filter(p => dflt.includes(keyOf(p))); });
    },
    /** "Choose a second player to draw a card" (Gluntch): any player, not a target. */
    choosePlayerFor(g, seats, why, ctx) {
      if (seats.length <= 1) return seats[0] || null;
      const keyOf = s => 'player:' + (s === g ? g.seat : s.game.seat);
      const dflt = ai.choosePlayerFor(g, seats, why, ctx) || seats[0];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, options: seats.map(s => (s === g ? { key: keyOf(s), kind: 'player', seat: g.seat, name: g.name, life: g.you.life } : { key: keyOf(s), kind: 'player', seat: s.game.seat, name: s.game.name, life: s.game.you.life })), default: { choose: [keyOf(dflt)] },
        text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}choose a player who ${why || 'draws a card'}` }, a => { const k = a && [].concat(a.choose || [])[0]; return seats.find(s => keyOf(s) === k) || dflt; });
    },
    /** "Draw up to N cards": how many. */
    chooseDamageAmount(g, ctx, w) { return D.askNumber({ what: 'damage_amount', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': h' : 'H'}ow much damage${w && w.targets && w.targets[0] ? ' (to you and ' + w.targets[0].def.name + ')' : ''}?`, min: 0, max: Math.max(0, 999), dflt: ai.chooseDamageAmount(g, ctx, w) }); },
    chooseLoyaltyX(g, obj, rec, max) { return D.askNumber({ what: 'loyalty_x', card: obj, text: `${obj.def.name}: remove how many loyalty counters (X, 0 to ${max})?`, min: 0, max, dflt: Math.min(max, ai.chooseLoyaltyX ? ai.chooseLoyaltyX(g, obj, rec, max) : 0) }); },   // T21: "−X"
    chooseEnergyX(g, obj, max, dflt) { return D.askNumber({ what: 'energy_x', card: obj, text: `${obj.def.name}: pay how much energy (X, 0 to ${max})?`, min: 0, max, dflt: Math.min(max, dflt) }); },
    chooseSpellCostX(g, obj, verb, max, dflt) { const w = { discard: 'discard how many cards', exile_gy: 'exile how many cards from your graveyard', return: 'return how many to hand', sacrifice: 'sacrifice how many', remove_loyalty: 'remove how many loyalty counters from among your planeswalkers' }[verb] || 'X'; return D.askNumber({ what: 'cost_x', card: obj, text: `${obj.def.name}: ${w} (X, 0 to ${max})?`, min: 0, max, dflt: Math.min(max, dflt) }); },
    chooseDiscardX(g, obj, max, dflt) { return D.askNumber({ what: 'discard_x', card: obj, text: `${obj.def.name}: discard how many cards (X, 0 to ${max})?`, min: 0, max, dflt: Math.min(max, dflt) }); },
    chooseRevealX(g, obj, max, dflt) { return D.askNumber({ what: 'reveal_x', card: obj, text: `${obj.def.name}: reveal how many cards from your hand (X, 0 to ${max})?`, min: 0, max, dflt: Math.min(max, dflt) }); },
    chooseDiscardMvX(g, obj, mvs, dflt) { const v = D.askNumber({ what: 'discard_mv_x', card: obj, text: `${obj.def.name}: X (the mana value of the card you discard: ${mvs.slice().sort((p, q) => p - q).join(', ')})?`, min: Math.min(...mvs), max: Math.max(...mvs), dflt }); return mvs.includes(v) ? v : dflt; },
    chooseCountersRemoved(g, obj, kind, have, a) { return D.askNumber({ what: 'counters_removed', card: obj, text: `${obj.def.name}: remove how many ${kind} counters (0 to ${have})?`, min: 0, max: have, dflt: ai.chooseCountersRemoved(g, obj, kind, have, a) }); },
    chooseEnergyPay(g, have, ctx, w) { return D.askNumber({ what: 'energy_pay', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': p' : 'P'}ay how much energy? ${w && w.says ? w.says : w && w.mvWipe ? 'Each permanent it names with mana value up to that is destroyed' : 'It deals that much damage' + (w && w.target ? ' to ' + w.target.def.name : '')} (you have ${have})`, min: 0, max: have, dflt: ai.chooseEnergyPay(g, have, ctx, w) }); },
    chooseDrawCount(g, max, ctx) { return D.askNumber({ what: 'draw_up_to', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': d' : 'D'}raw how many cards (0 to ${max})?`, min: 0, max, dflt: ai.chooseDrawCount(g, max, ctx) }); },
    /** "You may have <that player> draw" / "<that player> may have you draw": yes or no. */
    letOppDraw(g, seat, n, ctx) { const who = seat === g ? 'you' : (seat && seat.game ? seat.game.name : 'that player'); return D.yesno({ what: 'may_draw', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': h' : 'H'}ave ${who} draw ${n === 1 ? 'a card' : n + ' cards'}?`, dflt: ai.letOppDraw(g, seat, n, ctx) }); },
    wantsDiscard(g, n, opts) { return D.yesno({ what: 'may_discard', text: opts && opts.hand ? 'Discard your hand (to get what follows)?' : `Discard ${n === 1 ? 'a card' : n + ' cards'} (to get what follows)?`, dflt: ai.wantsDiscard(g, n, opts) }); },
    // ── "may" and "unless" (effects.js hooks: only a live pilot has them) ───
    chooseMay(g, ctx, text) { if (ctx && ctx.mayYesFor && ctx.mayYesSeat === g) return true;   // (P37: runList already asked this effect's "you may")
      return D.yesno({ what: 'may', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}${String(text || 'you may').replace(/^\s*you may /i, 'you may ').replace(/[.\s]+$/, '')}?`, dflt: true }); },
    mayCast(g, obj, why) { return D.yesno({ what: 'may_cast', card: obj, private: obj.zone === 'library' || obj.zone === 'hand', text: why === 'free' ? `Cast ${obj.def.name} without paying its mana cost?` : `Cast ${obj.def.name} for its ${why} cost?`, dflt: ai.priority(g, obj) > 0 }); },
    chooseMayPay(g, ctx, w) {
      const what = [w.mana, w.life ? w.life + ' life' : ''].filter(Boolean).join(' and ');
      return D.yesno({ what: 'may_pay', card: ctx && ctx.src, text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}pay ${what}?`, dflt: !w.life || g.you.life > w.life + 10 });
    },
    /**
     * Ward (702.21): the person's spell or ability targeted a permanent with ward and the ward trigger resolves. `payable`:
     * the ways to pay they can afford (ward.js concrete parts). One way: pay it or not; several ("discard a card or pay
     * {2}"): which, or none. The choices inside a payment (which card, which permanent) are asked by chooseDiscard /
     * chooseSacrifice / chooseEvidence / chooseBlight as it is paid.
     */
    payWard(g, payable, info) {
      const W = require('../sim/ward');
      const x = info.src, whose = info.by && info.by.name ? `${info.by.name}'s ` : '';
      const lost = info.uncounterable ? `${info.what} can't be countered, so nothing happens if you don't` : `otherwise ${info.what} is countered`;
      if (payable.length === 1) {
        const yes = D.yesno({ what: 'ward', card: x, text: `${whose}${x.def.name} has ward. Pay ${W.words(payable[0])}? (${lost})`, dflt: !info.uncounterable && ai.payWard(g, payable, info) !== null, yesWord: 'Pay', noWord: "Don't pay" });
        return yes ? payable[0] : null;
      }
      const opts = payable.map(a => 'Pay: ' + W.words(a)).concat(["Don't pay"]);
      const d = ai.payWard(g, payable, info), i = D.pickOne({ what: 'ward', card: x, text: `${whose}${x.def.name} has ward (${info.cost.text}): ${lost}`, options: opts, dflt: d ? payable.indexOf(d) : opts.length - 1 });
      return payable[i] || null;
    },
    /** Ward's mana: paid like any cost the person pays (what they tapped beforehand first). */
    planWardMana(g, cost) { return payPlan(g, cost, null); },
    /** Collect evidence N (ward): the graveyard cards to exile, mana values adding up to N or more (701.59a). */
    chooseEvidence(g, n) {
      const cands = g.you.graveyard.slice(), d = ai.chooseEvidence ? ai.chooseEvidence(g, n) : null;
      const sum = xs => xs.reduce((s, c) => s + (c.def.mv || 0), 0);
      const pick = D.choose({ what: 'exile', text: `Collect evidence ${n}: exile cards from your graveyard with total mana value ${n} or more`, cands, min: 1, max: cands.length, dflt: d || cands, private: false });
      return sum(pick) >= n ? pick : (d || cands);
    },
    /** Blight N (ward): the creature of yours that gets the -1/-1 counters. */
    chooseBlight(g, cands, n) {
      return D.choose({ what: 'blight', text: `Blight ${n}: put ${n} -1/-1 counter${n > 1 ? 's' : ''} on a creature you control`, cands, min: 1, max: 1, dflt: ai.chooseBlight ? ai.chooseBlight(g, cands, n) : [cands[0]] });
    },
    // T15: "loses N life unless they discard a card" (Painful Quandary, Court of Ambition): the person whose life it is chooses
    /** T27: "loses N life unless they sacrifice a nonland permanent of their choice or discard a card" (Table#punishInstead). */
    choosePunish(g, ways, w, dflt) {
      const hit = w.dmg ? `be dealt ${w.life} damage` : `lose ${w.life} life`;   // (T326: a damage punisher, read/damage.js unlessEither dmg)
      const say = k => k === 'life' ? hit[0].toUpperCase() + hit.slice(1) : k === 'sacrifice' ? `Sacrifice ${w.it ? w.sac : (w.other ? 'another ' : 'a ') + w.sac}` : `Discard ${w.discard === 1 ? 'a card' : w.discard + ' cards'}`;
      const i = D.pickOne({ card: w.src, what: 'punish', text: `${w.src ? w.src.def.name + ': ' : ''}${hit}, or a way out?`, options: ways.map(say), dflt: Math.max(0, ways.indexOf(dflt)) });
      return ways[i] || dflt;
    },
    chooseUnlessAct(g, act, info) { const sp = info && info.spell ? info.spell.def.name : 'your spell'; return D.yesno({ what: 'unless_act', card: info && info.src, text: `${info && info.src ? info.src.def.name + ': ' : ''}${act.act === 'discard' ? 'discard ' + (act.n === 1 ? 'a card' : act.n + ' cards') : act.act === 'discard_hand' ? 'discard your hand' : act.act === 'damage' ? 'take ' + act.n + ' damage' : 'exile all cards from your graveyard'} so ${sp} is not countered?`, dflt: true, yesWord: act.act === 'discard' || act.act === 'discard_hand' ? 'Discard' : act.act === 'damage' ? 'Take the damage' : 'Exile', noWord: 'Let it be countered' }); },
    chooseDiscardInstead(g, cards, life, dflt) { return D.yesno({ what: 'unless_discard', text: `Discard ${cards === 1 ? 'a card' : cards + ' cards'} so you don't lose ${life} life?`, dflt: !!dflt, yesWord: 'Discard', noWord: `Lose ${life} life` }); },
    chooseUnless(g, ctx, w) {
      const name = ctx && ctx.src ? ctx.src.def.name : 'It';
      if (w.discard) {
        if (g.you.hand.length < w.discard) return false;
        if (!D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: discard ${w.discard === 1 ? 'a card' : w.discard + ' cards'} (otherwise: ${w.text.replace(/^unless you [^,.]*[,.]?\s*/i, '') || 'it happens'})?`, dflt: true })) return false;
        for (const o of P.chooseDiscard(g, w.discard)) g.discard(o);
        return true;
      }
      if (w.energy) return D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: pay ${w.energy} energy? (otherwise the effect happens)`, dflt: true });
      if (w.mana) {
        const { parseCost } = require('../sim/mana');
        const cost = parseCost(w.mana);
        const plan = cost.x ? null : payPlan(g, cost, null);
        if (!plan || !D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: pay ${w.mana}? (otherwise the effect happens)`, dflt: true })) return false;
        g.pay(plan); g.note(`    pays ${w.mana}`);
        return true;
      }
      if (w.tap) {   // "unless you tap an untapped permanent you control" (Command Bridge)
        if (!w.tap.length || !D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: tap an untapped ${w.tapKind} you control? (otherwise it is sacrificed)`, dflt: true })) return false;
        const [o] = D.choose({ what: 'tap', text: `Tap an untapped ${w.tapKind}`, cands: w.tap, min: 1, max: 1, dflt: ai.chooseSacrifice(g, w.tap, 1, ctx && ctx.src), suggest: false }) || [];
        if (!o) return false;
        o.tapped = true; g.dirty(); if (g.tappedNow) g.tappedNow([o]); g.note(`    taps ${o.def.name}`);
        return true;
      }
      if (w.pick) {   // "unless you sacrifice two lands / return a land … / discard a land card / exile a card from your graveyard" (read/branch.js unlessPick)
        const verb = { sacrifice: 'sacrifice', return: 'return to hand', discard: 'discard', exile_gy: 'exile from your graveyard', remove_counter: 'remove a counter from' }[w.pick.act];
        // T326 (w.pick.powerSum, Phyrexian Dreadnought): any number, total power N or more
        if (w.pick.powerSum) {
          const pw = o => Math.max(0, g.chars(o).power || 0), sum = xs => xs.reduce((k, o) => k + pw(o), 0);
          if (sum(w.cands) < w.pick.powerSum || !D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: ${w.text.replace(/^unless you /i, '')}? (otherwise it happens)`, dflt: false })) return null;
          const picks = D.choose({ what: 'sacrifice', text: `Choose creatures with total power ${w.pick.powerSum} or greater to sacrifice`, cands: w.cands, min: 1, max: w.cands.length, dflt: [], suggest: false }) || [];
          return sum(picks) >= w.pick.powerSum ? picks : null;
        }
        if (w.cands.length < w.pick.n || !D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: ${w.text.replace(/^unless you /i, '')}? (otherwise it happens)`, dflt: true })) return null;
        const dflt = w.pick.act === 'sacrifice' || w.pick.act === 'return' ? ai.chooseSacrifice(g, w.cands, w.pick.n, ctx && ctx.src) : w.cands.slice(0, w.pick.n);
        const picks = D.choose({ what: w.pick.act === 'exile_gy' ? 'exile' : w.pick.act, text: `Choose ${w.pick.n === 1 ? 'one' : w.pick.n} to ${verb}`, cands: w.cands, min: w.pick.n, max: w.pick.n, dflt, suggest: false }) || [];
        return picks.length >= w.pick.n ? picks : null;
      }
      if (w.sacrifice) {
        if (!w.sacrifice.length || !D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: sacrifice ${/^[aeiou]/.test(w.sacKind) ? 'an' : 'a'} ${w.sacKind}? (otherwise: ${w.text.replace(/^unless you [^,.]*[,.]?\s*/i, '') || 'it happens'})`, dflt: true })) return false;
        const [o] = D.choose({ what: 'sacrifice', text: `Sacrifice ${/^[aeiou]/.test(w.sacKind) ? 'an' : 'a'} ${w.sacKind}`, cands: w.sacrifice, min: 1, max: 1, dflt: ai.chooseSacrifice(g, w.sacrifice, 1, ctx && ctx.src), suggest: false }) || [];
        if (!o) return false;
        g.note(`    sacrifices ${o.def.name}`); g.sacrifice(o);
        return true;
      }
      if (w.life) {
        if (g.you.life <= w.life || !D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: pay ${w.life} life? (otherwise the effect happens)`, dflt: g.you.life > w.life + 10 })) return false;
        g.loseLife(w.life);
        return true;
      }
      if (w.words) return D.yesno({ what: 'unless', card: ctx && ctx.src, text: `${name}: ${w.words}? (otherwise it is sacrificed)`, dflt: true });   // T192: cumulative upkeep's action (cards.js)
      return false;
    },
    chooseAnyTarget(g, ctx, w) { return D.chooseAnyTarget(g, ctx, w); },
    /** Several damage targets (Arc Lightning, Fireball): the person picks them (driver chooseDamageTargets). */
    chooseDamageTargets(g, ctx, spec) { return D.chooseDamageTargets(g, ctx, spec); },
    /**
     * 616.1: damage being dealt to the person (or a permanent of theirs) that several replacements change ("plus 2" and
     * "double"): the person chooses which applies first. `opts` = the two results.
     */
    chooseDamageOrder(g, opts, info) {
      if (opts[0] === opts[1]) return opts[0];
      const i = D.pickOne({ card: info && info.src && info.src.def ? info.src : null, text: `${info && info.src && info.src.def ? info.src.def.name + ': ' : ''}${info.n} damage is doubled and has ${info.add} added. In which order?`, options: [`double first (${opts[0]} damage)`, `add ${info.add} first (${opts[1]} damage)`], dflt: opts[0] <= opts[1] ? 0 : 1 });
      return opts[i] != null ? opts[i] : Math.min(...opts);
    },
    chooseTargetPlayer(g, ctx, e) { return D.chooseTargetPlayer(g, ctx, e); },
    // ── the legend rule, and the order of their own triggers (table.js / game.js hooks: live pilots only) ──
    chooseLegend(g, both) {
      const pick = D.choose({ what: 'legend', text: `The legend rule: you control ${both.length === 2 ? 'two' : both.length} ${both[0].def.name}. Keep which one? (the ${both.length === 2 ? 'other goes' : 'others go'} to the graveyard)`, cands: both, min: 1, max: 1, dflt: [both[0]] });
      return pick[0] || both[0];
    },
    orderTriggers(g, queue) { D.orderTriggers(g, queue); },
    // ── choices the newer rules ask for (game.js / effects.js hooks) ─────────
    /** Imprint a land (Extraplanar Lens): which land of theirs, or none ("you may"). */
    chooseImprint(g, src, lands, dflt) {
      if (!D.yesno({ what: 'may', card: src, text: `${src.def.name}: exile a land you control (its name is the one ${src.def.name} works for)?`, dflt: !!dflt })) return null;
      return D.choose({ what: 'imprint', text: `${src.def.name}: exile which land?`, cands: lands, min: 1, max: 1, dflt: [dflt || lands[0]], source: src })[0] || null;
    },
    /** "Remove up to N counters from target permanent" (Glissa Sunslayer): which permanent (the target, chosen on the stack). */
    chooseCounterRemoval(g, cands, src) {
      if (cands.length <= 1) return cands[0] || null;
      return D.choose({ what: 'targets', purpose: 'remove_counter', text: `${src ? src.def.name + ': c' : 'C'}hoose a permanent to remove counters from`, cands, min: 1, max: 1, dflt: [ai.chooseCounterRemoval(g, cands, src)], source: src })[0] || null;
    },
    /**
     * (P11b) A remove-counter cost from other permanents of yours ("Remove a counter from a creature you control", "…two +1/+1
     * counters from among artifacts you control"): which permanent, then how many of which kind, until the cost is paid.
     */
    chooseCostCounters(g, rc, obj) {
      const dflt = ai.chooseCostCounters(g, rc, obj), ok = k => rc.kinds ? rc.kinds.includes(k) : rc.kind === 'any' || k === rc.kind;
      const kindsOf = o => Object.entries(o.counters || {}).filter(([k, c]) => c > 0 && ok(k));
      if (rc.cands.length === 1 && kindsOf(rc.cands[0]).length === 1) return dflt;
      const out = []; let left = rc.n; const used = new Map();
      for (let guard = 0; left > 0 && guard < 50; guard++) {
        const pool = (rc.from.among || !out.length ? rc.cands : [out[0][0]]).filter(o => kindsOf(o).some(([k, c]) => c - (used.get(o.id + k) || 0) > 0) && (rc.from.among || kindsOf(o).reduce((s, [, c]) => s + c, 0) >= left));
        if (!pool.length) return dflt;
        const d0 = (dflt.find(p => pool.includes(p[0])) || [pool[0]])[0];
        const o = pool.length === 1 ? pool[0] : (D.choose({ what: 'counters', purpose: 'cost', source: obj, cands: pool, min: 1, max: 1, dflt: [d0], text: `${obj.def.name}: remove ${left === 1 ? 'a counter' : left + ' counters'} from which permanent?` }) || [])[0] || d0;
        for (const [k, c] of kindsOf(o)) {
          const have = c - (used.get(o.id + k) || 0); if (have <= 0 || left <= 0) continue;
          const max = Math.min(have, left), dk = (dflt.find(p => p[0] === o && p[1] === k) || [0, 0, 0])[2];
          const m = kindsOf(o).length === 1 ? max : D.askNumber({ what: 'remove_counters', card: obj, text: `${obj.def.name}: remove how many ${k} counters from ${o.def.name}? (it has ${have}; ${left} more to pay)`, min: 0, max, dflt: Math.min(max, dk) });
          if (m > 0) { out.push([o, k, m]); used.set(o.id + k, (used.get(o.id + k) || 0) + m); left -= m; }
        }
      }
      return left === 0 ? out : dflt;
    },
    /** (P11b) A cost that takes cards or permanents of the person's: 'exile' (a creature you control) or 'top' (a card from hand on top of the library). */
    chooseCostCards(g, cands, n, obj, verb, k) {
      const dflt = ai.chooseCostCards(g, cands, n, obj, verb, k);
      if (verb === 'blight') { if (cands.length <= 1) return cands.slice(0, 1); const r = D.choose({ what: 'blight', purpose: 'cost', source: obj, cands, min: 1, max: 1, dflt, text: `${obj.def.name}: blight ${k}: put ${k === 1 ? 'a -1/-1 counter' : k + ' -1/-1 counters'} on which creature you control?` }); return r && r.length === 1 ? r : dflt; }
      if (verb === 'process') { if (cands.length <= 1) return cands.slice(0, 1); const r = D.choose({ what: 'process', purpose: 'cost', source: obj, cands, min: 1, max: 1, dflt, text: `${obj.def.name}: put which card an opponent owns from exile into that player's graveyard?` }); return r && r.length === 1 ? r : dflt; }   // T54
      // T324: "Exile two creature cards from a single graveyard" (Night Soil); "Put a creature card exiled with this into its owner's graveyard" (Shelob)
      if (verb === 'gy_single' || verb === 'exiled_gy') { if (cands.length <= n) return cands.slice(0, n); const r = D.choose({ what: verb === 'gy_single' ? 'exile_graveyard' : 'exiled_card', purpose: 'cost', source: obj, cands, min: n, max: n, dflt, text: verb === 'gy_single' ? `${obj.def.name}: exile which ${n} cards from a single graveyard (all from one player's) to pay?` : `${obj.def.name}: put which card exiled with it into its owner's graveyard?` }); return r && r.length === n ? r : dflt; }
      if (cands.length <= n) return cands.slice(0, n);
      const r = D.choose({ what: verb === 'top' ? 'top' : 'exile', purpose: 'cost', source: obj, cands, min: n, max: n, dflt, private: verb === 'top',
        text: `${obj.def.name}: ${verb === 'top' ? `put which card${n === 1 ? '' : 's'} from your hand on top of your library` : `exile which ${n === 1 ? 'one' : n} of yours`} to pay?` });
      return r && r.length === n ? r : dflt;
    },
    /** …and how many of each kind it has (at most n in all; with "up to", none is allowed). */
    chooseCountersToRemove(g, o, n, upTo, src) {
      const dflt = ai.chooseCountersToRemove(g, o, n, upTo), out = []; let left = n;
      const kinds = Object.entries(o.counters || {}).filter(([, c]) => c > 0);
      for (const [k, c] of kinds) {
        if (left <= 0) break;
        const max = Math.min(c, left), d0 = (dflt.find(x => x[0] === k) || [k, 0])[1];
        const m = D.askNumber({ what: 'remove_counters', card: src || o, text: `${src ? src.def.name + ': r' : 'R'}emove how many ${k} counters from ${o.def.name}? (it has ${c}; ${left} more at most)`, min: upTo ? 0 : max, max, dflt: Math.min(max, upTo ? d0 : max) });
        if (m > 0) { out.push([k, m]); left -= m; }
      }
      return out;
    },
    /** "Move any number of +1/+1 counters from this creature onto other creatures": how many, then onto which (shared out in turn). */
    chooseMoveCounters(g, src, kind, have, cands) {
      const dflt = ai.chooseMoveCounters(g, src, kind, have, cands);
      const n = D.askNumber({ what: 'move_counters', card: src, text: `${src.def.name}: move how many ${kind} counters onto other creatures? (it has ${have})`, min: 0, max: have, dflt: dflt.reduce((s, x) => s + x[1], 0) });
      if (!n) return [];
      const to = D.choose({ what: 'targets', purpose: 'put_counter', text: `${src.def.name}: onto which creature${n > 1 ? 's (shared out in turn)' : ''}?`, cands, min: 1, max: Math.min(n, cands.length), dflt: dflt.length ? dflt.map(x => x[0]) : [cands[0]], source: src });
      const out = new Map(); (to.length ? to : [cands[0]]).forEach(o => out.set(o, 0));
      const ks = [...out.keys()]; for (let i = 0; i < n; i++) out.set(ks[i % ks.length], out.get(ks[i % ks.length]) + 1);
      return [...out];
    },
    /** Which ability on the stack to counter (Tishana's Tidebinder). */
    chooseCopyAbility(g, items, src) {
      const dflt = ai.chooseCopyAbility(g, items, src), list = items.map(it => ({ obj: it.src, g: it.g, it }));
      const pick = D.chooseStack(list, null, `${src ? src.def.name + ': c' : 'C'}opy which ability? (${items.map(it => it.label || it.src.def.name).join(', ')})`);
      return (pick && pick.it) || dflt;
    },
    chooseStackAbility(g, items, src) {
      const dflt = ai.chooseStackAbility(g, items), list = items.map(it => ({ obj: it.src, g: it.g, it }));
      const pick = D.chooseStack(list, null, `${src ? src.def.name + ': c' : 'C'}ounter which ability? (${items.map(it => it.label || it.src.def.name).join(', ')})`);
      return (pick && pick.it) || dflt;
    },
    /** "Choose target creature. When that creature dies this turn, …": which creature. */
    chooseDelayedDies(g, cands, src) {
      const dflt = ai.chooseDelayedDies(g, cands, src);
      return D.choose({ what: 'targets', purpose: 'delayed_dies', text: `${src ? src.def.name + ': c' : 'C'}hoose a creature. When it dies this turn, the rest happens.`, cands, min: 1, max: 1, dflt: [dflt], source: src })[0] || dflt;
    },
    /** Hinder: the countered card on top of its owner's library (yes) or the bottom (no). */
    chooseTapOrUntap(g, o, ctx) {
      const d = ai.chooseTapOrUntap(g, o, ctx);
      return D.yesno({ what: 'tap_or_untap', card: o, text: `${ctx && ctx.src ? ctx.src.def.name + ': t' : 'T'}ap or untap ${o.def.name}?`, dflt: d === 'tap', yesWord: 'Tap', noWord: 'Untap' }) ? 'tap' : 'untap';
    },
    tuckOnTop(g, obj, owner) { return D.yesno({ what: 'tuck', card: obj, text: `Put ${obj.def.name} on top of ${owner === g ? 'your' : owner.name + "'s"} library? (no: the bottom)`, dflt: ai.tuckOnTop(g, obj, owner) }); },
    /**
     * "Counter target spell unless its controller pays {3}" (and the other taxes another player's effect puts on the person,
     * Table#payTax): pay it, or not. Asked only when the person can pay; the default is the AI's answer.
     */
    payUnless(g, n, info) {
      if (!(n > 0)) return true;
      if (g.available() < n) return false;
      const i = info || {}, a = ai.payUnless ? ai.payUnless(g, n, i) : undefined;
      const what = i.kind === 'counter' && i.spell ? `otherwise ${i.spell.def.name} is countered` : 'otherwise the effect happens';
      return D.yesno({ what: 'pay_unless', card: i.src || i.spell, text: `${i.src ? i.src.def.name + ': p' : 'P'}ay {${n}}? (${what})`, dflt: a === undefined ? true : !!a });
    },
    /** "When this creature enters, counter target spell": which spell on the stack. */
    chooseStackSpell(g, items, src, verb) {   // (T59: verb, another target-spell question: "Prevent the damage of")
      const dflt = verb ? items.filter(x => x.g !== g).pop() || null : ai.chooseStackSpell(g, items), list = items.map(it => ({ obj: it.obj, g: it.g, it }));
      const pick = D.chooseStack(list, null, verb ? `${src ? src.def.name + ': ' : ''}${verb} which spell? (${items.map(it => it.label || it.obj.def.name).join(', ')})` : `${src ? src.def.name + ': c' : 'C'}ounter which spell? (${items.map(it => it.label || it.obj.def.name).join(', ')})`);
      return (pick && pick.it) || dflt;
    },
    /** A copy "may choose new targets" (707.10c): choose them (each prompt defaults to the original's), or keep them all. */
    chooseNewTargets(g, item, copy, ctx) {
      const ic = (item && item.ctx) || {}, names = [];
      for (const xs of (ic.picked ? ic.picked.values() : [])) for (const x of xs || []) names.push(x.kind ? (x.obj ? x.obj.def.name : x.label || 'an ability') : x.def ? x.def.name : '');
      const nm = (item && item.obj && item.obj.def.name) || (item && item.label) || 'it';
      if (ctx && ctx.stealing) return D.yesno({ what: 'new_targets', card: copy, text: `${nm}: choose new targets for it?${names.length ? ' (no: it keeps ' + names.filter(Boolean).join(', ') + ')' : ''}`, dflt: true });   // T72: a spell whose control you gained
      return D.yesno({ what: 'new_targets', card: copy, text: `Copy of ${nm}: choose new targets for the copy?${names.length ? ' (no: it keeps ' + names.filter(Boolean).join(', ') + ')' : ''}`, dflt: true });
    },
    /** "Copy target … spell you control" (Double Major, Twinning Staff): which spell on the stack is copied. */
    chooseCopySpell(g, items, src) {
      const dflt = ai.chooseCopySpell(g, items), list = items.map(it => ({ obj: it.obj, g: it.g, it }));
      const pick = D.chooseStack(list, null, `${src ? src.def.name + ': c' : 'C'}opy which spell? (${items.map(it => it.label || it.obj.def.name).join(', ')})`);
      return (pick && pick.it) || dflt;
    },
    /** Snapcaster Mage, Flashback: which instant or sorcery card in the graveyard gains flashback. */
    /** "Exile target … card from a graveyard" (Deathrite Shaman): which card, in any graveyard. */
    chooseGraveyardTargets(g, cands, n, src, opts) {
      const dflt = ai.chooseGraveyardTargets(g, cands, n, src);
      const upTo = !!(opts && opts.optional);
      return D.choose({ what: 'targets', purpose: 'exile', text: `${src ? src.def.name + ': w' : 'W'}hich card${n === 1 ? '' : 's'} in a graveyard to exile${upTo ? ' (up to ' + n + ')' : ''}?`, cands, min: upTo ? 0 : n, max: n, dflt, source: src });
    },
    chooseFlashbackGrant(g, cands, src, kw) {
      const dflt = ai.chooseFlashbackGrant(g, cands, src), k = kw || 'flashback';
      return D.choose({ what: 'targets', purpose: k, text: `${src ? src.def.name + ': w' : 'W'}hich card in your graveyard gains ${k} until end of turn?`, cands, min: 1, max: 1, dflt: [dflt], source: src })[0] || dflt;
    },
    /** Redirect Lightning, Deflecting Swat: which spell, and its new target. */
    /** As Redirect Lightning / Deflecting Swat is cast: which spell or ability it targets (the new target is asked as it resolves). */
    chooseRetargetItem(g, opts, src, aim) {
      const items = opts.map(o => o.it);
      if (aim && items.includes(aim)) return aim;
      const list = items.map(it => ({ obj: it.obj || it.src, g: it.g, it }));        // an ability's item carries its source
      const p = D.chooseStack(list, null, `${src ? src.def.name + ': w' : 'W'}hich spell or ability does it target?`);
      return p ? p.it : null;
    },
    /** As Hydroelectric Specimen's trigger goes on the stack: the spell it targets (whether to redirect it is asked on resolution). */
    chooseRedirectItem(g, items, src) { return D.chooseStack(items, null, `${src ? src.def.name + ': w' : 'W'}hich spell does it target?`); },
    chooseRetarget(g, opts, src, aim) {
      const dflt = ai.chooseRetarget(g, opts, src, aim);
      const may = /^you may\b/i.test(String((src && src.def.text) || '').split('\n').find(l => /new targets|change the target/i.test(l)) || '');
      if (may && !D.yesno({ what: 'may', card: src, text: `${src.def.name}: choose a new target for a spell on the stack?`, dflt: !!dflt })) return null;
      const items = opts.map(o => o.it);
      const it = (aim && items.includes(aim)) ? aim : ((D.chooseStack(items.map(x => ({ obj: x.obj || x.src, g: x.g, it: x })), null, `${src ? src.def.name + ': w' : 'W'}hich spell gets a new target?`) || {}).it || items[0]);
      const o = opts.find(x => x.it === it) || opts[0];
      const a = o.aims.length > 1 ? o.aims.find(x => dflt && x.k === dflt.k) || o.aims[0] : o.aims[0];
      const def0 = dflt && dflt.it === o.it && dflt.k === a.k ? dflt.to : a.cands[0];
      const nm = x => (x.player ? x.player.name : x.def.name);
      const text = `${src ? src.def.name + ': ' : ''}the new target of ${(o.it.obj || o.it.src).def.name} (now ${nm(a.was)})`;
      let to;
      if (a.cands.some(x => x.player) || a.was.player) {
        // players among the choices (a spell aimed at a player, or any target): one list of players and permanents
        const key = x => (x.player ? 'player:' + x.player.seat : D.opt(x).key);
        const options = a.cands.map(x => (x.player ? { key: key(x), kind: 'player', seat: x.player.seat, name: x.player.name, life: x.player.you.life } : D.opt(x)));
        if (a.cands.length === 1) to = a.cands[0];
        else to = D.ask({ kind: 'choose', what: 'targets', purpose: 'retarget', min: 1, max: 1, source: src ? D.ref(src) : null, options, default: { choose: [key(def0)] }, text }, ans => {
          const k = ans && [].concat(ans.choose || [])[0];
          return a.cands.find(x => key(x) === k || (typeof k === 'number' && x.player && x.player.seat === k)) || def0;
        });
      } else to = D.choose({ what: 'targets', purpose: 'retarget', text, cands: a.cands, min: 1, max: 1, dflt: [def0], source: src })[0] || def0;
      return { it: o.it, k: a.k, was: a.was, to };
    },
    /** Hydroelectric Specimen: which spell (if any) now targets it. */
    chooseRedirect(g, items, src) {
      const dflt = ai.chooseRedirect(g, items);
      if (!D.yesno({ what: 'may', card: src, text: `${src.def.name}: change the target of a spell on the stack to ${src.def.name}?`, dflt: !!dflt })) return null;
      const pick = D.chooseStack(items, null, `${src.def.name}: which spell?`);
      return pick || dflt;
    },
    /** "As this enchantment enters, choose Mardu or Jeskai" (the Sieges). */
    chooseNamedMode(g, obj, names) {
      const cap = s => s[0].toUpperCase() + s.slice(1), dflt = ai.chooseNamedMode(g, obj, names);
      const say = n => { const m = new RegExp('•\\s*' + n + ' —\\s*([^\\n]+)', 'i').exec(obj.def.text || ''); return cap(n) + (m ? ': ' + m[1] : ''); };
      const i = D.pickOne({ card: obj, what: 'named_mode', text: `${obj.def.name}: choose ${names.map(cap).join(' or ')}`, options: names.map(say), dflt: Math.max(0, names.indexOf(dflt)) });
      return names[i] || dflt;
    },
    /** Hideaway: which of the top cards is exiled face down (the rest go to the bottom). */
    chooseHideaway(g, top, src) {
      if (top.length <= 1) return top[0] || null;
      return D.choose({ what: 'hideaway', text: `${src ? src.def.name + ': h' : 'H'}ideaway — exile one face down (the rest go to the bottom)`, cands: top, min: 1, max: 1, dflt: [top.filter(o => !o.def.isLand)[0] || top[0]], private: true, source: src })[0] || null;
    },
    /** "Choose a number between 0 and 10" (Expel the Interlopers). */
    chooseSacX(g, src, ex) {
      const lo = ex.sacXMin === 0 ? 0 : 1;   // (T326: "up to three", Baba Lysaga)
      return D.askNumber({ what: 'sacrifice_x', card: src, text: `${src.def.name}: sacrifice how many ${ex.sacKind}s (${lo ? 'X, ' : ''}${lo} to ${ex.sacXMax})?`, min: lo, max: ex.sacXMax, dflt: ex.sacXDflt });
    },
    /** Exploit (702.110a): sacrifice one of these creatures, or none. */
    /** Devour (702.82a): sacrifice any number of these as it enters (none is allowed). */
    chooseDevour(g, cands, ctx) {
      if (!cands.length) return [];
      const rd = (ctx && ctx.rd) || {}, noun = rd.what === 'creature' ? 'creatures' : rd.what === 'food' ? 'Foods' : rd.what + 's';
      return D.choose({ what: 'sacrifice', purpose: 'devour', text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}devour: sacrifice any number of ${noun} (each gives ${rd.param === 'devoured' ? 'X' : rd.param} +1/+1 counter${rd.param === 1 ? '' : 's'})`, cands, min: 0, max: cands.length, dflt: ai.chooseDevour(g, cands, ctx), source: ctx && ctx.src });
    },
    /** T193: "you may sacrifice a <type> or discard a card. If you do, …": which way (or neither), then which permanent / card. */
    choosePayEither(g, ways, src, must) {
      const d = ai.choosePayEither(g, ways, src), can = ways.map((w, i) => i).filter(i => ways[i].cands.length);
      const say = w => (w.act === 'sacrifice' ? 'Sacrifice ' : 'Discard ') + (/^[aeiou]/.test(w.kind) ? 'an ' : 'a ') + w.kind;
      // (T326 must: "sacrifice a permanent unless you discard a card": one of them, no "Don't")
      const opts = can.map(i => say(ways[i])).concat(must ? [] : ["Don't"]);
      const j = D.pickOne({ what: 'pay_either', card: src, text: `${src ? src.def.name + ': ' : ''}${must ? '' : 'you may '}${ways.map(w => say(w).toLowerCase()).join(' or ')}`, options: opts, dflt: d && can.indexOf(d.way) >= 0 ? can.indexOf(d.way) : must ? 0 : opts.length - 1 });
      const k = can[j]; if (k == null) return null;
      const w = ways[k];
      const r = w.act === 'discard'
        ? D.choose({ what: 'discard', text: `${say(w)}`, cands: w.cands, min: 1, max: 1, dflt: [d && d.way === k ? d.obj : w.cands[0]], private: true })
        : D.choose({ what: 'sacrifice', text: `${say(w)}`, cands: w.cands, min: 1, max: 1, dflt: [d && d.way === k ? d.obj : ai.chooseSacrifice(g, w.cands, 1, src)[0]], suggest: false });
      const o = (r && r[0]) || null;
      return o ? { way: k, obj: o } : null;
    },
    chooseMaySacrifice(g, cands, src, info) {
      const dflt = ai.chooseMaySacrifice(g, cands, src, info);
      const text = info && info.why === 'braids_answer'
        ? `${src ? src.def.name + ': y' : 'Y'}ou may sacrifice a permanent that shares a card type with ${info.shares ? info.shares.def.name : 'it'}. If you don't, you lose 2 life and that player draws a card (or choose none)`
        : `${src ? src.def.name + ': y' : 'Y'}ou may sacrifice a permanent (or choose none)`;
      const r = D.choose({ what: 'sacrifice', text, cands, min: 0, max: 1, dflt: [dflt].filter(Boolean), source: src, suggest: false });
      return (r && r[0]) || null;
    },
    /** K5 tribute (702.104a): the person names the opponent who decides. */
    /** Champion (702.72a): which <quality> permanent to exile, or none (then it is sacrificed). POOLA. */
    chooseHaunt(g, card, cands) { const r = D.choose({ what: 'haunt', text: `${card.def.name}: haunt — exile it haunting target creature`, cands, min: 1, max: 1, dflt: [cands[0]] }); return (r && r[0]) || cands[0]; },
    chooseChampion(g, src, cands) { const r = D.choose({ what: 'champion', text: `${src.def.name}: champion — exile another one you control, or none and sacrifice ${src.def.name}`, cands, min: 0, max: 1, dflt: [cands.slice().sort((a, b) => (a.isToken ? 1 : 0) - (b.isToken ? 1 : 0) || (a.def.mv || 0) - (b.def.mv || 0))[0]] }); return (r && r[0]) || null; },
    chooseDemonstrateOpp(g, obj, opps) { const r = D.choose({ what: 'demonstrate_opponent', text: `${obj.def.name} (demonstrate): choose an opponent to also copy it`, cands: opps.map(p => p.game.name), min: 1, max: 1, dflt: [(ai.chooseDemonstrateOpp(g, obj, opps) || opps[0]).game.name], source: obj, suggest: false }); const nm = r && r[0]; return opps.find(p => p.game.name === nm) || ai.chooseDemonstrateOpp(g, obj, opps); },
    chooseTributeOpp(g, obj, opps) { const r = D.choose({ what: 'tribute_opponent', text: `${obj.def.name} (tribute): choose an opponent; they may put +1/+1 counters on it`, cands: opps.map(p => p.game.name), min: 1, max: 1, dflt: [(ai.chooseTributeOpp(g, obj, opps) || opps[0]).game.name], source: obj, suggest: false }); const nm = r && r[0]; return opps.find(p => p.game.name === nm) || ai.chooseTributeOpp(g, obj, opps); },
    /** K5 tribute (702.104a): the person, named, chooses whether to pay tribute. */
    chooseTribute(g, obj, n, og) { return D.yesno({ what: 'tribute', card: obj, text: `${obj.def.name} (tribute ${n}): put ${n} +1/+1 counter${n === 1 ? '' : 's'} on it? (if you don't, its "tribute wasn't paid" ability happens)`, dflt: ai.chooseTribute(g, obj, n, og), yesWord: 'Pay tribute', noWord: 'Decline' }); },
    /** K5 unleash (702.98a): the person chooses whether it enters with a +1/+1 counter. */
    chooseUnleash(g, obj) { return D.yesno({ what: 'unleash', card: obj, text: `${obj.def.name} (unleash): have it enter with a +1/+1 counter? (it can't block as long as it has one)`, dflt: ai.chooseUnleash(g, obj), yesWord: 'With a counter', noWord: 'Without' }); },
    /** K5 graft (702.58a): the person chooses whether to move a +1/+1 counter onto the creature that entered. */
    chooseGraft(g, src, onto) { return D.yesno({ what: 'graft', card: src, text: `${src.def.name} (graft): move a +1/+1 counter from it onto ${onto.def.name}?`, dflt: ai.chooseGraft(g, src, onto), yesWord: 'Move it', noWord: 'Keep it' }); },
    /** K5 soulbond (702.95a): the person chooses the creature to pair with, or none (may). */
    chooseSoulbond(g, src, cands) {
      const r = D.choose({ what: 'soulbond', text: `${src.def.name} (soulbond): you may pair it with ${cands.length === 1 ? cands[0].def.name : 'one of these creatures'} (or choose none)`, cands, min: 0, max: 1, dflt: [ai.chooseSoulbond(g, src, cands)].filter(Boolean), source: src, suggest: false });
      return (r && r[0]) || null;
    },
    chooseExploit(g, src, cands) {
      const r = D.choose({ what: 'exploit', text: `${src.def.name} (exploit): you may sacrifice a creature (or choose none)`, cands, min: 0, max: 1, dflt: [ai.chooseExploit(g, src, cands)].filter(Boolean), source: src, suggest: false });
      return (r && r[0]) || null;
    },
    /** Enlist: tap one of these to add its power to the attacker, or none. */
    chooseEnlist(g, attacker, cands) {
      const r = D.choose({ what: 'enlist', text: `${attacker.def.name} has enlist: tap a non-attacking creature to add its power until end of turn? (or choose none)`, cands, min: 0, max: 1, dflt: [ai.chooseEnlist(g, attacker, cands)].filter(Boolean), source: attacker });
      return (r && r[0]) || null;
    },
    /** Read ahead: which chapter the Saga starts at. */
    /** "As this land enters, you may pay N life. If you don't, it enters tapped." (shock lands, Garden of Freyalise) */
    choosePayToUntap(g, obj, n, dflt) {
      return D.yesno({ what: 'pay_life_untapped', card: obj, text: `${obj.def.name}: pay ${n} life so it enters untapped? (You have ${g.you.life}.) If you don't, it enters tapped.`, dflt: !!dflt });
    },
    chooseReadAhead(g, saga, last) {
      return D.askNumber({ what: 'read_ahead', card: saga, text: `${saga.def.name} (read ahead): start at which chapter (1 to ${last})? Lower chapters won't trigger.`, min: 1, max: last, dflt: ai.chooseReadAhead(g, saga, last) });
    },
    /** Counter replacements in an order (616.1): the person picks the order (shown as the number of counters it gives). */
    chooseCounterOrder(g, obj, kind, opts) {
      const dflt = ai.chooseCounterOrder(g, obj, kind, opts);
      const i = D.pickOne({ card: obj || null, text: `${obj ? obj.def.name + ': ' : 'You: '}several effects change how many ${kind} counters are put. In which order do they apply?`, options: opts.map(o => `${o.n} ${kind} counter${o.n === 1 ? '' : 's'} (${o.order.join(', then ')})`), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    /** "Distribute N counters among …" (601.2d): how many on each target, at least one each. */
    chooseDistribution(g, targets, n, src, unit) {
      if (targets.length < 2) return [n];
      const out = []; let left = n;
      const nm = t => (t && t.def ? t.def.name : t && t.name ? t.name : 'that target'), what = unit === 'damage' ? 'damage' : 'counters', prep = unit === 'damage' ? 'to' : 'on';
      for (let i = 0; i < targets.length - 1; i++) {
        const max = left - (targets.length - 1 - i);
        const v = D.askNumber({ what: 'distribute', card: src, text: `${src ? src.def.name + ': ' : ''}how much of the ${n} ${what} ${prep} ${nm(targets[i])}? (${left} left to divide)`, min: 1, max: Math.max(1, max), dflt: Math.max(1, Math.min(max, Math.round(left / (targets.length - i)))) });
        out.push(v); left -= v;
      }
      out.push(left);
      return out;
    },
    /** "Enters with your choice of a +1/+1, first strike, or vigilance counter on it". */
    chooseCounterKind(g, src, kinds, why) {
      const dflt = ai.chooseCounterKind(g, src, kinds, why);
      const name = src && src.def ? src.def.name : 'It';
      const text = why === 'move' ? `Move which kind of counter from ${name}?` : why === 'remove' ? `Remove which kind of counter from ${name}?` : why === 'another' ? `${name}: another counter of which kind?` : why === 'choice' ? `${name}: which counter to put on it?` : `${name} enters with your choice of counter: which one?`;
      const i = D.pickOne({ card: src && src.def ? src : null, text, options: kinds.map(k => `a ${k} counter`), dflt: Math.max(0, kinds.indexOf(dflt)) });
      return kinds[i] || dflt;
    },
    /** "Move any number of counters from A onto B": how many of each kind (0 to all). */
    chooseCountersToMove(g, from, to, have, src) {
      const dflt = new Map(ai.chooseCountersToMove(g, from, to, have, src));
      return have.map(([k, c]) => [k, D.askNumber({ what: 'move_counters', card: src, text: `${src ? src.def.name + ': ' : ''}move how many ${k} counters from ${from.def.name}${to ? ' onto ' + to.def.name : ''}? (0 to ${c})`, min: 0, max: c, dflt: dflt.get(k) || 0 })]).filter(([, n]) => n > 0);
    },
    /** "Choose a counter on target permanent or player": a permanent with a counter on it, or a player with one. */
    chooseCounterTarget(g, perms, players, src, orRemove) {
      const dflt = ai.chooseCounterTarget(g, perms, players, src, orRemove);
      const all = perms.concat(players);
      const i = D.pickOne({ card: src, text: `${src ? src.def.name + ': c' : 'C'}hoose a ${players.length ? 'permanent or player' : 'permanent'} with a counter on it`, options: all.map(x => (x.you ? x.name + (x === g ? ' (you)' : '') : x.def.name + ((x.home || g) !== g ? ` (${x.home.name})` : ''))), dflt: Math.max(0, all.indexOf(dflt)) });
      return all[i] || dflt;
    },
    /** "Put another counter of that kind on it or remove one from it". */
    chooseAddOrRemove(g, o, kind, src) {
      const dflt = ai.chooseAddOrRemove(g, o, kind, src);
      const i = D.pickOne({ card: src, text: `${o.def.name}: put another ${kind} counter on it, or remove one?`, options: [`put another ${kind} counter`, `remove a ${kind} counter`], dflt: dflt === 'remove' ? 1 : 0 });
      return i === 1 ? 'remove' : 'add';
    },
    /** Riot (702.136a): a +1/+1 counter, or haste. */
    chooseRiot(g, obj) {
      const yes = D.yesno({ what: 'riot', card: obj, text: `${obj.def.name} has riot: enter with a +1/+1 counter, or gain haste?`, dflt: ai.chooseRiot(g, obj) === 'counter', yesWord: '+1/+1 counter', noWord: 'Haste' });
      return yes ? 'counter' : 'haste';
    },
    /** Umbra armor: which Aura is destroyed instead, or regenerate (null) when a shield is there too. */
    chooseReplacement(g, info, options) {
      if (options.length < 2) return 0;
      const i = D.pickOne({ what: 'replacement', card: info && info.src && info.src.def ? info.src : null, text: (info && info.text) || 'Several effects apply: which first?', options: options.slice(), dflt: 0 });
      return i >= 0 && i < options.length ? i : 0;
    },
    chooseSource(g, cands, ctx) {
      if (cands.length < 2) return cands[0] || null;
      const dflt = ai.chooseSource(g, cands, ctx);
      const r = D.choose({ what: 'targets', purpose: 'source', text: `${ctx && ctx.src ? ctx.src.def.name + ': c' : 'C'}hoose a source of damage`, cands, min: 1, max: 1, dflt: dflt ? [dflt] : [cands[0]], source: ctx && ctx.src });
      return (r && r[0]) || dflt;
    },
    chooseUmbra(g, obj, auras, canRegen) {
      if (!canRegen && auras.length === 1) return auras[0];
      const r = D.choose({ what: 'umbra', text: `${obj.def.name} would be destroyed: destroy which Aura with umbra armor instead?${canRegen ? ' (or choose none to regenerate it)' : ''}`, cands: auras, min: canRegen ? 0 : 1, max: 1, dflt: [auras[0]], source: obj });
      return (r && r[0]) || null;
    },
    chooseJoinForces(g, src, max, caster) {
      return D.askNumber({ what: 'join_forces', card: src, text: `${src ? src.def.name + ': ' : ''}join forces — pay how much mana? (0 to ${max}; every player gets X = the total paid)`, min: 0, max, dflt: ai.chooseJoinForces(g, src, max, caster) });
    },
    chooseVote(g, src, v) {   // T69: a vote (701.38)
      const dflt = ai.chooseVote(g, src, v), name = (src ? src.def.name + ': ' : '') + (v.forVoter && v.forVoter !== g ? `${v.forVoter.name}'s vote (you choose it) — ` : '');   // T326: Illusion of Choice
      if (v.kind === 'object') return D.choose({ what: 'vote', card: src, text: `${name}vote for a permanent`, cands: v.cands, min: 1, max: 1, dflt: [dflt].filter(Boolean) })[0] || dflt;
      const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
      const i = D.pickOne({ card: src, text: `${name}${v.secret ? 'secretly ' : ''}${v.round ? 'choose' : 'vote for'} ${v.opts.join(' or ')}`, options: v.opts.map(cap), dflt: v.opts.indexOf(dflt) });
      return v.opts[i] || dflt;
    },
    chooseVoteExtra(g, obj) {   // T69: "While voting, you may vote an additional time" (701.38d)
      return D.yesno({ what: 'vote_extra', card: obj, text: `${obj.def.name}: vote an additional time?`, dflt: true });
    },
    chooseLandOrNonland(g, src) {   // T245: "choose land or nonland"
      const dflt = ai.chooseLandOrNonland(g, src), opts = ['land', 'nonland'];
      const i = D.pickOne({ card: src, text: `${src.def.name}: choose land or nonland`, options: ['Land', 'Nonland'], dflt: opts.indexOf(dflt) });
      return opts[i] || dflt;
    },
    chooseParity(g, src, c) {   // P48c: "choose odd or even"
      const dflt = ai.chooseParity(g, src, c), opts = ['odd', 'even'];
      const i = D.pickOne({ card: src, text: `${src.def.name}: choose odd or even`, options: ['Odd', 'Even'], dflt: opts.indexOf(dflt) });
      return opts[i] || dflt;
    },
    chooseBid(g, src) {   // T344: "Each player secretly chooses a number 0 or greater" (Wheel of Misfortune)
      return D.askNumber({ what: 'secret_number', card: src, text: `${src.def.name}: secretly choose a number 0 or greater (the others choose without seeing it)`, min: 0, max: 999, dflt: ai.chooseBid(g, src) });
    },
    chooseNumber(g, src, lo, hi) {
      return D.askNumber({ what: 'chosen_number', card: src, text: `${src.def.name}: choose a number between ${lo} and ${hi}`, min: lo, max: hi, dflt: ai.chooseNumber(g, src, lo, hi) });
    },
    /** "You may pay any amount of {R}" (Leyline Tyrant): how much. */
    chooseManaAmount(g, src, color, max) {
      if (!max) return 0;
      return D.askNumber({ what: 'mana_amount', card: src, text: `${src ? src.def.name + ': p' : 'P'}ay how much {${color}}? (up to ${max}; 0 for none)`, min: 0, max, dflt: max });
    },
    /** "You may pay {X}. When you do, …" (Rose Room Treasurer): how much X. */
    choosePayX(g, src, max, why) {
      if (!max) return 0;
      return D.askNumber({ what: 'pay_x', card: src, text: `${src ? src.def.name + ': y' : 'Y'}ou may pay {X} (up to ${max}; 0 for none). If you do, ${why || 'it happens'} (X = what you pay).`, min: 0, max, dflt: ai.choosePayX ? ai.choosePayX(g, src, max, why) : 0 });
    },
    /** T140: "You may pay {1}{W} any number of times" (Intrepid Adversary): how many times. */
    choosePayTimes(g, src, cost, max) {
      if (!max) return 0;
      return D.askNumber({ what: 'pay_times', card: src, text: `${src ? src.def.name + ': p' : 'P'}ay ${cost} how many times? (up to ${max}; 0 for none)`, min: 0, max, dflt: ai.choosePayTimes ? ai.choosePayTimes(g, src, cost, max) : 0 });
    },
    /** Restless Vinestalk: up to n creatures that have base power and toughness p/t this turn. */
    /** "Transform any number of …": which of them turn. */
    chooseTransforms(g, cands, src) {
      if (!cands.length) return [];
      return D.choose({ what: 'targets', purpose: 'transform', text: `${src ? src.def.name + ': t' : 'T'}ransform any number of these`, cands, min: 0, max: cands.length, dflt: ai.chooseTransforms(g, cands, src), source: src });
    },
    /** P23: the target(s) of an effect that changes what a permanent is: any legal permanent of any player. */
    chooseShapeTargets(g, cands, n, info) {
      if (!cands.length || n <= 0) return [];
      const min = info && info.upTo ? 0 : Math.min(1, cands.length);
      const src = info && info.src, purpose = info && info.animate ? 'animate' : 'set_pt';
      return D.choose({ what: 'targets', purpose, text: `${src ? src.def.name + ': c' : 'C'}hoose ${info && info.upTo ? 'up to ' : ''}${n === 1 ? 'one permanent' : n + ' permanents'} ${info && info.animate ? 'to become a creature' : 'to change'}`, cands, min, max: n, dflt: ai.chooseShapeTargets(g, cands, n, info || {}), source: src });
    },
    /** Unstable Glyphbridge: which creature of that player's survives. */
    /** "You may choose a creature. ... each creature not chosen this way" (Thunderwave): any one creature, or none. */
    chooseSparedAny(g, cands, src) {
      const d = ai.chooseSparedAny(g, cands, src);
      return D.choose({ what: 'keep', text: `${src ? src.def.name + ': y' : 'Y'}ou may choose a creature (it is spared)`, cands, min: 0, max: 1, dflt: d ? [d] : [], source: src })[0] || null;
    },
    chooseSpared(g, h, cands, src, kind) {   // (T179: kind = the permanent type chosen; Glyphbridge passes none: a creature with power 2 or less)
      const what = kind ? (/^[aeiou]/.test(kind) ? 'an ' : 'a ') + kind : 'creature';
      return D.choose({ what: 'keep', text: `${src ? src.def.name + ': c' : 'C'}hoose ${kind ? what + ' of ' + (h === g ? 'yours' : h.name + "'s") : (h === g ? 'your' : h.name + "'s") + ' creature'} that survives${kind ? '' : ' (power 2 or less)'}`, cands, min: 1, max: 1, dflt: [ai.chooseSpared(g, h, cands, src, kind)], source: src })[0] || ai.chooseSpared(g, h, cands, src, kind);
    },
    /** "Each player chooses a creature they control" (Divine Reckoning, Promise of Loyalty): the one you keep; the rest go. */
    /** Slaughter the Strong: the creatures the person keeps, total power at most `cap` (asked again if over; then the AI's pick). */
    chooseKeepPower(g, cs, cap, src) {
      const dflt = ai.chooseKeepPower(g, cs, cap);
      const total = xs => xs.reduce((n, o) => n + g.chars(o).power, 0);
      for (let i = 0; i < 3; i++) {
        const picks = D.choose({ what: 'keep', text: `${src ? src.def.name + ': c' : 'C'}hoose any number of your creatures with total power ${cap} or less to keep; you sacrifice all the others`, cands: cs, min: 0, max: cs.length, dflt, source: src }) || [];
        if (total(picks) <= cap) return picks;
        D.note && D.note(`Those creatures have total power ${total(picks)}, more than ${cap}`);
      }
      return dflt;
    },
    /** "Sacrifice three artifact tokens with different names": the person picks n, no two with the same name (asked again; then the AI's pick). */
    chooseSacDistinct(g, cands, n, src) {
      const dflt = ai.chooseSacDistinct(g, cands, n);
      if (new Set(cands.map(o => o.def.name)).size === cands.length && cands.length === n) return cands;
      for (let i = 0; i < 3; i++) {
        const picks = D.choose({ what: 'sacrifice', purpose: 'cost', text: `${src ? src.def.name + ': s' : 'S'}acrifice ${n} tokens with different names`, cands, min: n, max: n, dflt, source: src }) || [];
        if (picks.length === n && new Set(picks.map(o => o.def.name)).size === n) return picks;
      }
      return dflt;
    },
    /** Fabrication Foundry: the person picks one or more other artifacts to exile; X is their total mana value. */
    chooseExileArtX(g, cands, src) {
      const dflt = ai.chooseExileArtX(g, cands, src);
      // the target is chosen with X known (602.2b): a total that leaves no artifact card to return is asked again
      const ok = xs => { const x = xs.reduce((n, o) => n + (o.def.mv || 0), 0); return xs.length > 0 && g.you.graveyard.some(o => o.def.types.has('artifact') && (o.def.mv || 0) <= x); };
      for (let i = 0; i < 3; i++) {
        const picks = D.choose({ what: 'exile', purpose: 'cost', text: `${src ? src.def.name + ': e' : 'E'}xile one or more other artifacts you control; X is their total mana value (you then return an artifact card with mana value X or less from your graveyard)`, cands, min: 1, max: cands.length, dflt, source: src }) || [];
        if (ok(picks)) return picks;
      }
      return dflt;
    },
    /** Craft (702.167): the person picks the materials from their permanents and graveyard (asked again if not a legal set). */
    chooseCraft(g, obj, spec, cands, dflt) {
      const K7D = require('../sim/k7d');
      if (cands.length === dflt.length && !spec.orMore) return dflt;
      for (let i = 0; i < 3; i++) {
        const picks = D.choose({ what: 'craft', purpose: 'cost', text: `${obj.def.name}: craft with ${spec.text}: exile which (from your permanents and/or graveyard)?`, cands, min: spec.each ? spec.each.length : spec.n, max: spec.orMore ? cands.length : (spec.each ? spec.each.length : spec.n), dflt, source: obj }) || [];
        if (K7D.craftOk(g, spec, picks)) return picks;
      }
      return dflt;
    },
    /** "Sacrifice any number of …" as an effect (P16): the person picks any of them, or none. */
    chooseExileHandAny(g, cands, src) {   // T187: the March cycle's optional cost (Game#cast), each card cuts the cost
      if (!cands.length) return [];
      return D.choose({ what: 'exile', text: `${src ? src.def.name + ': e' : 'E'}xile any number of cards from your hand (or none)`, cands, min: 0, max: cands.length, dflt: ai.chooseExileHandAny(g, cands, src), source: src, suggest: false }) || [];
    },
    chooseTapAny(g, cands, src) {   // T214: Explosive Singularity's optional cost (Game#cast), each one tapped cuts the cost
      if (!cands.length) return [];
      return D.choose({ what: 'tap', text: `${src ? src.def.name + ': t' : 'T'}ap any number of untapped creatures you control (or none)`, cands, min: 0, max: cands.length, dflt: ai.chooseTapAny(g, cands, src), source: src, suggest: false }) || [];
    },
    chooseSacAny(g, cands, src, max) {
      if (!cands.length) return [];
      const mx = Math.min(cands.length, max || Infinity);   // (T217: "up to three")
      return D.choose({ what: 'sacrifice', text: `${src ? src.def.name + ': s' : 'S'}acrifice ${mx < cands.length ? 'up to ' + mx : 'any number'} (or none)`, cands, min: 0, max: mx, dflt: ai.chooseSacAny(g, cands, src, max), source: src, suggest: false }) || [];
    },
    /** Proliferate: the person chooses any number of permanents (anyone's) with counters, then says yes or no for each player. */
    chooseProliferate(g, perms, players, src) {
      const dflt = ai.chooseProliferate(g, perms, players, src);
      const ps = perms.length ? D.choose({ what: 'proliferate', text: `${src ? src.def.name + ': p' : 'P'}roliferate: choose any number of permanents to get another counter of each kind they have`, cands: perms, min: 0, max: perms.length, dflt: dflt.perms, source: src }) : [];
      const pl = players.filter(h => D.yesno({ what: 'proliferate_player', text: `Proliferate: give ${h === g ? 'yourself' : h.name} another ${[...Object.entries(h.you.pcounters || {}).filter(([, v]) => v > 0).map(([k]) => k), ...((h.you.poison || 0) > 0 ? ['poison'] : [])].join(' and ')} counter?`, dflt: dflt.players.includes(h) }));
      return { perms: ps, players: pl };
    },
    /** T103: "attach any number of Auras and Equipment you control to target permanent or player" (Ardenn): the person picks the target. */
    chooseAttachHost(g, perms, seats, src) {
      const opts = perms.concat(seats), dflt = ai.chooseAttachHost(g, perms, seats, src);
      if (!opts.length) return null;
      const name = x => (x.you ? (x === g ? 'yourself' : x.name) : x.def.name);
      const i = D.pickOne({ card: src, what: 'attach_host', text: `${src ? src.def.name + ': ' : ''}attach Auras and Equipment to which permanent or player?`, options: opts.map(name), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    /** "For each kind of counter on target permanent or player, another counter of that kind" (Powerful Broker): the person picks one. */
    chooseCounterBoost(g, perms, seats, src) {
      const opts = perms.concat(seats), dflt = ai.chooseCounterBoost(g, perms, seats, src);
      if (!opts.length) return null;
      const name = x => (x.you ? (x === g ? 'yourself' : x.name) : x.def.name);
      const i = D.pickOne({ card: src, what: 'counter_boost', text: `${src ? src.def.name + ': ' : ''}another counter of each kind on which permanent or player?`, options: opts.map(name), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    /** Time travel (701.55a): for each suspended card and each permanent with a time counter, add one, remove one, or leave it. */
    chooseTimeTravel(g, o, src) {
      const dflt = ai.chooseTimeTravel(g, o, src), opts = ['add', 'remove', null];
      const i = D.pickOne({ card: o, what: 'time_travel', text: `Time travel: ${o.def.name} (${(o.counters || {}).time || 0} time counter${((o.counters || {}).time || 0) === 1 ? '' : 's'}${o.zone === 'exile' ? ', suspended' : ''})`, options: ['Add a time counter', 'Remove a time counter', 'Leave it'], dflt: opts.indexOf(dflt) });
      return opts[i] === undefined ? dflt : opts[i];
    },
    chooseRevealHandTop(g, hand, top, src) {   // T190 (Eladamri, Korvecdal): a card in hand, or null for the top card of the library
      const r = D.choose({ what: 'reveal_hand_top', text: `${src ? src.def.name + ': ' : ''}reveal a card from your hand (none chosen: the top card of your library)`, cands: hand, min: 0, max: 1, private: true, dflt: [].concat((ai.chooseRevealHandTop && ai.chooseRevealHandTop(g, hand, top, src)) || []) });
      return [].concat(r || [])[0] || null;
    },
    chooseDrawKind(g, src) {   // T190 (Abundance)
      const d = ai.chooseDrawKind ? ai.chooseDrawKind(g, src) : null, opts = ['Draw the card', 'Land', 'Nonland'];
      const i = D.pickOne({ what: 'draw_kind', card: src, text: `${src ? src.def.name + ': ' : ''}instead of drawing, choose land or nonland and reveal until one?`, options: opts, dflt: d === 'land' ? 1 : d === 'nonland' ? 2 : 0 });
      return i === 1 ? 'land' : i === 2 ? 'nonland' : null;
    },
    chooseKeepN(g, cs, n, src, opts) {
      const up = !!(opts && opts.upTo), k = Math.min(n, cs.length);
      return D.choose({ what: 'keep', text: `${src ? src.def.name + ': c' : 'C'}hoose ${up ? 'up to ' : ''}${k} to keep (the rest are ${(opts && opts.verb) || 'destroyed'})`, cands: cs, min: up ? 0 : k, max: k, dflt: ai.chooseKeepN(g, cs, n, src, opts), source: src });
    },
    /** T19: "They put two +1/+1 counters on a creature they control" (Gluntch): the person picks one of their creatures. */
    /** T19: the person separates an opponent's revealed cards into two piles (Fact or Fiction): the cards of the first pile. */
    /** T172: the person, as the target opponent, chooses N of another player's found cards (Gifts Ungiven, Intuition). */
    chooseForOther(g, cards, n, forG, to, src) {
      return D.choose({ what: 'cards', text: `${src ? src.def.name + ': ' : ''}choose ${n} of ${forG.name}'s cards: they go to ${forG.name}'s ${to}, the rest to the other zone`, cands: cards, min: n, max: n, dflt: ai.chooseForOther(g, cards, n, forG, to, src), source: src }) || [];
    },
    chooseSeparatePiles(g, cards, forG, src, how) {
      return D.choose({ what: 'pile', text: `${src ? src.def.name + ': ' : ''}separate these cards into two piles for ${forG.name}: ${how === 'facedown' ? 'choose the cards of the face-down pile (the rest are the face-up pile)' : 'choose the cards of the first pile (the rest are the second)'}`, cands: cards, min: 0, max: cards.length, dflt: ai.chooseSeparatePiles(g, cards, forG, src), source: src }) || [];
    },
    /** T19: the person chooses the pile to put into their hand. */
    choosePile(g, a, b, src, purpose, forG) {
      const nm = p => p.map(o => o.def.name).join(', ') || 'nothing';
      const ask = purpose === 'other_hand' || purpose === 'other_hand_facedown' ? `which pile goes into ${forG ? forG.name + "'s" : 'their'} hand? (the other goes to their graveyard)` : purpose === 'sacrifice' ? 'sacrifice which pile?' : purpose === 'they_sacrifice' ? `which pile does ${forG ? forG.name : 'that player'} sacrifice?` : purpose === 'hand_facedown' ? 'put which pile into your hand? (the other goes to your graveyard)' : 'put which pile into your hand?';   // T40: Liliana of the Veil
      const nmA = purpose === 'hand_facedown' || purpose === 'other_hand_facedown' ? `${a.length} face-down card${a.length === 1 ? '' : 's'}` : nm(a);   // T344 (Sauron's Ransom): the face-down pile's cards are not shown
      return D.pickOne({ what: 'pile', card: src, text: `${src ? src.def.name + ': ' : ''}${ask}`, options: ['Pile 1: ' + nmA, 'Pile 2: ' + nm(b)], dflt: ai.choosePile(g, a, b, src, purpose, forG) });
    },
    chooseCounterHome(g, cs, n, kind, src) {
      if (cs.length <= 1) return cs[0] || null;
      return D.choose({ what: 'counter_home', text: `${src ? src.def.name + ': c' : 'C'}hoose a creature you control to put ${n} ${kind} counter${n === 1 ? '' : 's'} on`, cands: cs, min: 1, max: 1, dflt: [ai.chooseCounterHome(g, cs, n, kind, src)], source: src })[0] || ai.chooseCounterHome(g, cs, n, kind, src);
    },
    chooseKeep(g, cs, src) {
      return D.choose({ what: 'keep', text: `${src ? src.def.name + ': c' : 'C'}hoose the creature you keep (the rest are lost)`, cands: cs, min: 1, max: 1, dflt: [ai.chooseKeep(g, cs)], source: src })[0] || ai.chooseKeep(g, cs);
    },
    /** Gift: promise an opponent a gift as the spell is cast? The default is the AI's call (needed to counter that spell). */
    chooseGift(g, obj, opts) {
      const gi = (obj.def.additional || []).find(ac => /^gift\b/i.test(ac.text || '')), what = String((gi && gi.text) || 'Gift').replace(/\s*\(.*$/, '').replace(/^gift\s*/i, '');
      return D.yesno({ what: 'gift', card: obj, text: `${obj.def.name}: promise an opponent a gift (${what || 'a gift'})? If you do, the spell does more.`, dflt: ai.chooseGift(g, obj, opts) });
    },
    /** "Sacrifice a creature or discard a card" (Bone Shards): which one to pay. */
    chooseAdditionalCost(g, obj, list, dflt) {
      const word = ac => ({ sacrifice: 'Sacrifice', discard: 'Discard', pay_life: 'Pay life', tap_untapped: 'Tap' })[ac.kind] || ac.kind;
      const say = ac => { const n = ac.n || 1; return ac.kind === 'sacrifice' ? `Sacrifice ${n === 1 ? 'a' : n} ${(ac.what && ac.what.types && ac.what.types[0]) || 'permanent'}${n === 1 ? '' : 's'}` : ac.kind === 'discard' ? `Discard ${n === 1 ? 'a card' : n + ' cards'}` : ac.kind === 'pay_life' ? `Pay ${n} life` : ac.kind === 'pay_mana' ? `Pay ${ac.mana}` : word(ac); };
      const i = D.pickOne({ card: obj, what: 'additional_cost', text: `${obj.def.name}: pay which additional cost?`, options: list.map(say), dflt: Math.max(0, list.indexOf(dflt)) });
      return list[i] || dflt;
    },
    asksSpendColour: true,
    /** The colour a unit of mana that could be several is spent as, when the spell being cast cares (Game#settleSpent). */
    chooseSpendColour(g, obj, opts, needs, sofar, unit) {
      const dflt = ai.chooseSpendColour(g, obj, opts, needs, sofar), word = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green', C: 'colorless' };
      const i = D.pickOne({ what: 'spend_colour', card: obj, text: `${obj.def.name}: spend this {${[...unit.u].join('/')}} mana as which colour?`, options: opts.map(c => word[c] || c), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    /** "As this enters, choose a color." */
    /** "Add N mana of any one color" as it resolves: the person names the colour. */
    chooseManaColour(g, obj, opts, n) {
      const dflt = ai.chooseManaColour(g, obj, opts, n), list = [...opts].filter(c => c !== 'C'), word = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
      if (list.length <= 1) return list[0] || dflt;
      const i = D.pickOne({ card: obj, text: `${obj && obj.def ? obj.def.name + ': ' : ''}choose the colour of the ${n} mana`, options: list.map(c => word[c]), dflt: Math.max(0, list.indexOf(dflt)) });
      return list[i] || dflt;
    },
    /** "Protection from colorless or from the color of your choice": which one. */
    // 616.1: the person orders the replacements that change their life gain or loss (Rhox Faithmender and Tainted Remedy …)
    chooseLifeOrder(g, outs, best) {
      const opts = outs.map(o => `${o.path.join(', then ')}: ${o.on === 'gain' ? 'gain' : 'lose'} ${o.n} life`);
      const i = D.pickOne({ what: 'life_order', card: null, text: 'Your life changes: which replacement first?', options: opts, dflt: Math.max(0, outs.indexOf(best)) });
      return outs[i] || best;
    },
    chooseShapePick(g, src, labels, targets, dflt) {
      return D.pickOne({ card: src, text: `${src ? src.def.name : 'It'}: ${(targets || []).map(o => o.def.name).join(', ')} becomes which?`, options: labels.slice(), dflt });
    },
    chooseKeyword(g, src, opts, targets) {
      const dflt = ai.chooseKeyword(g, src, opts, targets);
      const i = D.pickOne({ card: src, text: `${src.def.name}: which keyword for ${(targets || []).map(o => o.def.name).join(', ')}?`, options: opts.slice(), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    chooseLabel(g, src, text, labels, dflt) {   // c5c34c (Rite of Ruin): one of these, by its label
      const i = D.pickOne({ card: src, text, options: labels.slice(), dflt: Math.max(0, dflt | 0) });
      return labels[i] != null ? i : dflt;
    },
    choosePwType(g, obj, opts) {   // c5c34c (Deification): a planeswalker type, the deck's own first
      if (opts.length < 2) return opts[0];
      const i = D.pickOne({ card: obj, text: `${obj.def.name}: choose a planeswalker type`, options: opts.map(t => t.charAt(0).toUpperCase() + t.slice(1)), dflt: 0 });
      return opts[i] || opts[0];
    },
    chooseCardType(g, src, opts, targets, how) {
      const dflt = ai.chooseCardType(g, src, opts, targets, how);
      const i = D.pickOne({ card: src, text: `${src.def.name}: choose a card type${targets && targets.length ? ' (protection for ' + targets.map(o => o.def.name).join(', ') + ')' : ''}`, options: opts.slice(), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    chooseProtectionQuality(g, src, opts, targets) {
      const dflt = ai.chooseProtectionQuality(g, src, opts, targets), word = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
      const i = D.pickOne({ card: src, text: `${src.def.name}: protection from what for ${(targets || []).map(o => o.def.name).join(', ')}?`, options: opts.map(o => word[o] || o.replace(/^from /, '')), dflt: Math.max(0, opts.indexOf(dflt)) });
      return opts[i] || dflt;
    },
    chooseColor(g, obj, ctx) {
      const not = ctx && ctx.choice && ctx.choice.not;   // P48: every colour the words allow ("other than blue")
      const dflt = ai.chooseColor(g, obj, ctx), list = ['W', 'U', 'B', 'R', 'G'].filter(c => c !== not), word = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
      const i = D.pickOne({ card: obj, text: `${obj.def.name}: choose a colour`, options: list.map(c => word[c]), dflt: Math.max(0, list.indexOf(dflt)) });
      return list[i] || dflt;
    },
    /** "As this enters, choose a creature type": the types in their deck first, most common first. */
    chooseNoteType(g, obj, types) {
      const cap = t => t.replace(/(^|[ -])([a-z])/g, (m, a, b) => a + b.toUpperCase());
      const i = D.pickOne({ card: obj, text: `${obj.def.name}: note which creature type?`, options: types.map(cap), dflt: 0 });
      return types[i] || types[0];
    },
    chooseReplacedType(g, obj, types, named) {
      const dflt = types.find(t => !named(t)) || types[0];
      if (types.length === 1) return types[0];
      const cap = t => t.replace(/(^|[ -])([a-z])/g, (m, a, b) => a + b.toUpperCase());
      const i = D.pickOne({ card: obj, text: `${obj.def.name}: which of its creature types is replaced?`, options: types.map(cap), dflt: Math.max(0, types.indexOf(dflt)) });
      return types[i] || dflt;
    },
    chooseCreatureType(g, obj, c) {
      const dflt = ai.chooseCreatureType(g, obj, c), not = c && c.not;
      const n = new Map();
      for (const o of g.you.library.concat(g.you.hand, g.bf, g.you.command, g.you.graveyard)) if (o.def.isCreature) for (const t of o.def.subLc) n.set(t, (n.get(t) || 0) + 1);
      // P48: every creature type (205.3m) is a legal choice: the deck's own first, most common first, then the rest A to Z
      const types = [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
      for (const t of require('../sim/data/creature-types.json')) if (!types.includes(t)) types.push(t);
      if (dflt && !types.includes(dflt)) types.unshift(dflt);
      if (not) { const i = types.indexOf(not); if (i >= 0) types.splice(i, 1); }
      if (c && c.opts) { const keep = types.filter(t => c.opts.includes(t)); types.length = 0; types.push(...keep); }
      const cap = t => t.replace(/(^|[ -])([a-z])/g, (m, a, b) => a + b.toUpperCase());
      const i = D.pickOne({ card: obj, text: `${obj.def.name}: ${c && c.secret ? 'secretly ' : ''}choose a creature type`, options: types.map(cap), dflt: Math.max(0, types.indexOf(dflt)) });
      return types[i] || dflt;
    },
    /**
     * P48: "Choose a card name" (read/choose.js rd). The person is offered every name of a card in the game that fits the
     * words (every seat's cards in every zone, their own library too), the AI's pick first. A name of a card that is not in
     * the game needs a typed name (no such prompt yet: QUEUE TAILS).
     */
    chooseCardName(g, src, rd, ctx) {
      const dflt = ai.chooseCardName(g, src, rd, ctx), CH = require('../sim/read/choose');
      const names = [];
      const seats = g.table ? g.table.games : [g];
      const pool = ctx && ctx.onlyFrom ? [ctx.onlyFrom] : null;   // T326 (Alhammarret): only the names of the cards revealed
      for (const cs of pool || seats.map(h => h.bf.concat(h.you.hand, h.you.library, h.you.graveyard, h.you.command, h.you.exile || []))) for (const o of cs) if (o && o.def && !o.isToken && CH.nameFits(rd || {}, o.def) && !names.includes(o.def.name)) names.push(o.def.name);
      names.sort();
      if (dflt) { const i = names.indexOf(dflt); if (i >= 0) names.splice(i, 1); names.unshift(dflt); }
      if (!names.length) return dflt;
      const i = D.pickOne({ what: 'card_name', card: src, text: `${src ? src.def.name + ': ' : ''}choose a card name`, options: names, dflt: 0 });
      return names[i] || dflt;
    },
    /** "Enchant player" (a curse): which player it enchants. */
    choosePlayerForAura(g, aura) {
      const dflt = ai.choosePlayerForAura(g, aura) || g;
      const opps = g.targetableOpps();                 // an Aura spell targets (303.4a): not an opponent with hexproof
      if (!opps.length) return g;
      const options = opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life, _: p.game }))
        .concat(/(^|\n)enchant opponent\b/i.test(aura.def.text || '') ? [] : [{ key: 'player:' + g.seat, kind: 'player', seat: g.seat, name: g.name, life: g.you.life, _: g }]);
      const strip = x => { const o = Object.assign({}, x); delete o._; return o; };
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'enchant_player', min: 1, max: 1, source: D.ref(aura), options: options.map(strip), default: { choose: ['player:' + dflt.seat] },
        text: `${aura.def.name}: enchant which player?` }, a => {
        const k = a && [].concat(a.choose || [])[0];
        const x = options.find(o => o.key === k || (typeof k === 'number' && o.seat === k));
        return x ? x._ : dflt;
      });
    },
    /** The Ring tempts you: which creature is the Ring-bearer. */
    chooseRingBearer(g, cands) {
      if (!cands.length) return null;
      if (cands.length === 1) return cands[0];
      const d = ai.chooseRingBearer(g, cands);
      return D.choose({ what: 'ring_bearer', text: 'The Ring tempts you: choose your Ring-bearer', cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]] })[0] || d || cands[0];
    },
    /** Manifest / cloak from several cards: which one goes onto the battlefield face down. */
    chooseManifest(g, cands, fromHand) {
      if (!cands.length) return null;
      if (cands.length === 1) return cands[0];
      const d = ai.chooseManifest(g, cands, fromHand);
      return D.choose({ what: 'manifest', text: `Choose a card to put onto the battlefield face down`, cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]], private: true })[0] || d || cands[0];
    },
    /** "Turn a face-down creature face up": which one. */
    chooseFlip(g, cands) {
      if (!cands.length) return null;
      if (cands.length === 1) return cands[0];
      const d = ai.chooseFlip(g, cands);
      return D.choose({ what: 'flip', text: 'Turn which face-down creature face up?', cands, min: 1, max: 1, dflt: d ? [d] : [cands[0]] })[0] || d || cands[0];
    },
    /** Their own triggers loop with no end, draining every opponent: shortcut it (the default), or keep resolving them one by one. */
    confirmLoop(g, names) {
      return D.yesno({ what: 'loop', text: `Infinite loop: your ${names.join(' and ')} trigger each other with no end, and every lap costs your opponents life. Repeat it until every opponent is out? (No: keep resolving the triggers one at a time)`, dflt: true, yesWord: 'Repeat to the end', noWord: 'One at a time' });
    },
    /** A "-1/-1 counter on this creature" cost that would kill it: theirs to pay (the rules allow it). */
    willDie() { return true; },
    chooseLifeX(g, obj, dflt) { return D.askNumber({ what: 'life_x', card: obj, text: `${obj.def.name}: pay how much life (X)?`, min: 0, max: Math.max(0, g.you.life - 1), dflt }); },
    // ── the AI's own response logic: never used for the person (they act through priority) ─
    chooseCounter() { return null; },
    chooseProtection() { return null; },
    instantAction() { return null; },
    chooseTrick() { return null; },
    priority(g, obj) { return ai.priority(g, obj); },
  };
  return P;
}

/** A card definition by name for the person's seat: their deck first, then the adapter's catalog, then a bare card. */
function defResolver(deck, lookup) {
  const byName = new Map();
  for (const d of deck.unique.concat(deck.commander ? [deck.commander] : [])) byName.set(norm(d.name), d);
  return (name, ref) => {
    const n = norm(name);
    if (byName.has(n)) return byName.get(n);
    for (const [k, d] of byName) if (k.split(' // ')[0] === n) return d;
    let entry = null;
    try { entry = lookup ? lookup(name) : null; } catch (_) { entry = null; }
    let def = null;
    if (entry && entry.ir) { try { def = buildDef(Object.assign({ qty: 1 }, entry)); } catch (_) { def = null; } }
    if (!def) def = Object.assign(Object.create(tokenDef({ name: String(name), types: (ref && ref.typeLine) || 'Artifact', pt: (ref && ref.pt) || null })), { isToken: false, layout: 'normal' });
    byName.set(n, def);
    return def;
  };
}

module.exports = { HumanGame, makeHumanPilot, defResolver, nameMatches, exertGate };
