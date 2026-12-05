'use strict';
// engine2/live — the human's seat.
//
// The human seat is an ordinary `Game` built from the human's deck, so the AI seats see a real
// opponent: its life, creatures, graveyard, hand size, the spells it casts and the creatures that
// enter and die. But the engine never plays it:
//
//   • its own turn is the human's: the driver waits for inward events instead of running a pilot;
//   • its own triggered abilities never fire and its spells never resolve their effects — the
//     human does what their cards say at the table and reports the result;
//   • what is in its hand and library is unknown: those zones hold the right NUMBER of cards from
//     the deck, picked at random. They are never named in an operation (`known` is false) until
//     the human names one (casting it, discarding it, reporting it on the battlefield).
//
// What the AI seats do to it (destroy a creature, make it discard, deal damage) happens to this
// mirror and is published as operations for the human's seat.

const { Game } = require('../sim/game');
const { buildDef, tokenDef } = require('../sim/cards');
const { makePilot } = require('../sim/pilot');
const { parseCost } = require('../sim/mana');
const { keyOf } = require('./stream');

const PUBLIC = ['battlefield', 'graveyard', 'exile', 'command'];
const SEARCH = ['hand', 'battlefield', 'graveyard', 'exile', 'command', 'library'];
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const nameMatches = (o, name) => { const n = norm(name); return norm(o.def.name) === n || (o.frontDef && norm(o.frontDef.name) === n) || (o.def.backDef && norm(o.def.backDef.name) === n) || norm(o.def.name).split(' // ')[0] === n; };

class HumanGame extends Game {
  /** Turn an already-built seat into the human's seat. */
  static adopt(g, D) {
    Object.setPrototypeOf(g, HumanGame.prototype);
    g.live = D; g.isHuman = true; g.payForUntapped = false; g.combatIndex = 0; g.attackPlan = null;
    if (g.commander) g.commander.known = true;
    return g;
  }
  setup() {
    // The human shuffles and draws (and mulligans) at the table; the mirror holds seven unknown cards.
    this.shuffle(this.you.library);
    this.draw(7, { silent: true });
    this.stats.mulligans = 0;
  }
  /** The human's own triggered abilities are the human's to resolve: nothing queues here. Events still reach the other seats. */
  _emit() {}

  // ── finding the human's cards ──────────────────────────────────────────────
  allObjs() {
    const out = [];
    for (const z of SEARCH) for (const o of this.you[z]) out.push(o);
    for (const it of this.table.stack) if (it.kind === 'spell' && it.g === this && it.obj.zone === 'stack') out.push(it.obj);
    return out;
  }
  /** A card the table refers to: by the driver's key, then the table's id. */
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
      // A card the table has not given an id to first (an unbound mirror card), then any.
      const cand = arr.filter(o => nameMatches(o, name) && !(used && used.has(o)));
      const o = cand.find(x => x.extId == null) || cand[0];
      if (o) return o;
    }
    return null;
  }
  bind(o, ref) {
    if (ref && ref.id != null) {
      for (const x of this.allObjs()) if (x !== o && x.extId === String(ref.id)) x.extId = null;
      o.extId = String(ref.id);
    }
    o.known = true;
    return o;
  }
  /** Put a card in a zone with no events (corrections, hidden zones). */
  quietMove(o, zone) {
    if (o.zone === zone) return;
    this._remove(o);
    if (o.zone === 'battlefield') { o.tapped = false; o.counters = null; o.attachedTo = null; o.damage = 0; o.mods = null; }
    o.zone = zone;
    if (zone === 'gone' || zone === 'limbo' || zone === 'stack') return;
    this.you[zone].push(o);
    this.dirty();
  }
  /**
   * The table says this card is something else (the engine guessed which of the human's unseen
   * cards it was, and guessed wrong): it becomes the named card. Its identity is swapped with an
   * unseen card of that name, so the deck's contents stay the same.
   */
  rename(o, ref) {
    const other = ['library', 'hand'].map(z => this.you[z].find(x => x !== o && !x.known && nameMatches(x, ref.name))).find(Boolean);
    if (other) { const d = o.def; o.def = other.def; other.def = d; }
    else o.def = ref.token ? tokenDef({ name: ref.name, types: ref.typeLine ? String(ref.typeLine).replace(/^Token\s+/i, '') : null, pt: ref.pt || null }) : this.live.defFor(ref.name, ref);
    o.frontDef = null;
    this.dirty();
  }
  /** A card that is not in the mirror at all: a token, or a card from outside the deck. */
  conjure(ref) {
    let def = null;
    if (ref.token) def = tokenDef({ name: ref.name, types: ref.typeLine ? String(ref.typeLine).replace(/^Token\s+/i, '') : null, pt: ref.pt || null, abilities_text: ref.text || '' });
    else def = this.live.defFor(ref.name, ref);
    const o = this.newObj(def, 'limbo');
    o.isToken = !!ref.token;
    return this.bind(o, ref);
  }
  /**
   * The human names a card they are using from `zones` (hand first): find it in the mirror. A
   * card the mirror has in the library while the human holds it swaps places with an unknown
   * card in the mirror's hand, so the counts stay right.
   */
  materialize(ref, zones) {
    let o = this.findCard(ref);
    if (!o) o = this.findByName(ref.name, zones);
    if (!o) o = this.findByName(ref.name, SEARCH.filter(z => !zones.includes(z)));
    if (!o) { o = this.conjure(ref); this.quietMove(o, zones[0] === 'command' ? 'command' : zones[0]); }
    if (zones[0] === 'hand' && o.zone === 'library') {
      const swap = this.you.hand.filter(x => !x.known);
      const h = swap[Math.floor(this.rng() * swap.length)];
      const li = this.you.library.indexOf(o);
      if (h) { const hi = this.you.hand.indexOf(h); this.you.library[li] = h; h.zone = 'library'; this.you.hand[hi] = o; o.zone = 'hand'; }
      else this.quietMove(o, 'hand');
      this.dirty();
    }
    return this.bind(o, ref);
  }

  // ── the human's turn ───────────────────────────────────────────────────────
  yourTurn(extra) {
    const D = this.live;
    this.turnSeq = (this.turnSeq || 0) + 1; this.turnKey = 'y' + this.turnSeq;
    this.turnDamage = 0; this.turnCasts = 0; this.turnMana = 0; this.combatIndex = 0;
    this._phase('untap');
    this.note(`── Turn ${this.turn}${extra ? ' (extra turn)' : ''} ──`);
    this.you.landsPlayed = 0; this.you.spellsThisTurn = 0; this.you.creatureSpellsThisTurn = 0; this.extraCombats = 0;
    this.you.drawnThisTurn = 0; this.diedThisTurn = 0; this.attackedThisTurn = false; this.castNames = new Set();
    this.oppLossTurn = 0; this.tokensThisTurn = 0; this.lifeGainTurn = 0;
    for (const p of this.opps) if (!p.dead && p.game !== this) p.game._othersUntap();
    D.humanDid(() => {
      for (const o of this.bf) { if (o.frozen) o.frozen = false; else o.tapped = false; o.sick = false; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'next_turn'); }
      if (this.shielded) this.shielded = false;
      if (this.phased && this.phased.length) for (const o of this.phased.splice(0)) if (o.zone === 'phased') { o.zone = 'battlefield'; this.you.battlefield.push(o); }
      this.dirty();
    });
    this.emit('turn_begins'); this.flush();
    this._phase('upkeep'); this.emit('upkeep');
    if (this.table.nextUpkeep.length) for (const fn of this.table.nextUpkeep.splice(0)) fn();
    this.flush();
    this._phase('draw'); this.emit('draw_step');
    if (this.you.library.length) D.humanDid(() => this.draw(1, { drawStep: true }));
    this.flush();
    if (this.over) return this._endTurnStats();
    this._phase('main1'); this.emit('precombat_main'); this.flush();
    D.humanTurn(this);
    if (!this.over) {
      this._phase('end'); this.emit('end_step'); this.flush();
      for (const fn of this.endStep.splice(0)) fn();
      this.flush();
      for (const o of this.bf) { o.damage = 0; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); }
      this.dirty(); this.flush();
    }
    this.emptyPool();
    this._endTurnStats();
  }

  /** The table calls `cast` for a response the human pilot returned: that is the human's spell going on the stack. */
  cast(obj, info, opts) {
    if (info && info.live) return this.liveCast(info.live, obj);
    // Never the engine's to cast the human's cards (a miracle on a drawn card, madness on a discard…).
    this.live.unexpected['cast ' + ((info && info.mode) || '')] = (this.live.unexpected['cast ' + ((info && info.mode) || '')] || 0) + 1;
  }
  /** The human casts a spell: it goes on the stack (the AI seats see it and may respond) and, if it resolves, to its zone. */
  liveCast(ev, pre) {
    const D = this.live, ref = ev.card || {};
    const isCmd = this.commander && (ref.key === keyOf(this.commander) || (ref.name && nameMatches(this.commander, ref.name)));
    const from = ev.from || (isCmd && this.commander.zone === 'command' ? 'command' : 'hand');
    let obj = pre || null;
    // Targets the human named: AI permanents (by key) or spells on the stack.
    const targets = [];
    for (const t of ev.targets || []) { const o = D.findAny(t); if (o && o !== obj) targets.push(o); }
    D.humanDid(() => {
      if (!obj) obj = this.materialize(ref, from === 'command' ? ['command', 'hand'] : [from, 'hand', 'library', 'graveyard', 'exile']);
      if (obj.zone === 'battlefield' || obj.zone === 'stack') { obj = null; return; }      // already in play: not a cast
      this.move(obj, 'stack');
      this.you.spellsThisTurn++; this.turnCasts++; this.castNames.add(obj.def.name);
      if (obj.def.isCreature) this.you.creatureSpellsThisTurn = (this.you.creatureSpellsThisTurn || 0) + 1;
      if (from === 'command') this.you.commanderCasts++;
      const e = targetEffect(obj.def);
      const ctx = { src: obj, spell: true, x: ev.x || 0, picked: new Map(targets.length ? [[e, targets]] : []), announced: new Set(targets.length ? [e] : []) };
      this.emit('cast_spell', { obj, index: this.you.spellsThisTurn, from });
      const o = obj;
      this.table.push({ kind: 'spell', g: this, obj: o, info: { mode: from === 'command' ? 'command' : 'hand', cost: parseCost(''), x: ev.x || 0 }, effs: [], ctx, aim: null, live: true,
        resolve: () => { if (o.zone !== 'stack') return; this.move(o, o.def.isPermanent ? 'battlefield' : 'graveyard'); if (o.zone === 'battlefield') o.wasCast = true; } });
    });
    if (!obj) return;
    D.echoCast(this, obj, from, targets);
    this.flush();
  }
  /** The human attacks: the AI seats block, combat damage is dealt by the engine. */
  liveAttack(ev) {
    const D = this.live, plan = new Map();
    for (const a of ev.attackers || []) {
      const o = this.findCard(a.card) || this.findByName((a.card || {}).name, ['battlefield']);
      if (!o || o.zone !== 'battlefield' || !this.isCreature(o) || plan.has(o)) continue;
      this.bind(o, a.card);
      const opp = this.opps.find(p => p.game.seat === a.seat && !p.dead) || this.opps.find(p => !p.dead);
      if (opp) plan.set(o, opp);
    }
    if (!plan.size) return;
    D.humanDid(() => { for (const o of plan.keys()) if (!this.hasKw(o, 'vigilance')) o.tapped = true; this.dirty(); });
    this.attackPlan = plan; this.liveAttackers = [...plan.keys()];
    this.combatPhase(this.combatIndex++);
    this.attackPlan = null; this.liveAttackers = null;
    this._phase('main2');
  }
  /** "The human's board is now …": make the mirror match, firing the events a real change would. */
  reconcile(ev) {
    const quiet = !!ev.quiet, zones = PUBLIC.filter(z => Array.isArray(ev[z]));
    const used = new Set(), plan = [];
    for (const z of zones) for (const bc of ev[z]) { const o = this.findCard(bc, used); if (o) used.add(o); plan.push([o, z, bc]); }
    for (const p of plan) if (!p[0]) { const o = this.findByName(p[2].name, [p[1], 'battlefield', 'graveyard', 'exile', 'command', 'stack', 'hand', 'library'], used); if (o) { used.add(o); p[0] = o; } }
    for (const p of plan) if (!p[0]) { p[0] = this.conjure(Object.assign({}, p[2], { token: !!p[2].token })); used.add(p[0]); }
    // What the mirror has in those zones that the table does not: it left (a token ceases; a card goes back to hand, or library if the hand is full).
    for (const z of zones) for (const o of this.you[z].slice()) {
      if (used.has(o)) continue;
      if (o.isToken) { if (quiet) this.quietMove(o, 'gone'); else this.move(o, z === 'battlefield' ? 'graveyard' : 'exile'); continue; }
      const to = ev.hand != null && this.you.hand.length >= ev.hand ? 'library' : 'hand';
      if (quiet || o.zone !== 'battlefield') this.quietMove(o, to); else this.move(o, to);
      o.known = false;
    }
    for (const [o, z, bc] of plan) {
      if (bc.name && !nameMatches(o, bc.name)) this.rename(o, bc);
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
    if (ev.hand != null) {
      const n = Math.max(0, +ev.hand);
      while (this.you.hand.length > n) { const o = this.you.hand.find(x => !x.known) || this.you.hand[0]; o.known = false; this.quietMove(o, 'library'); }
      while (this.you.hand.length < n && this.you.library.length) { const o = this.you.library[0]; this.quietMove(o, 'hand'); }
    }
    if (ev.library != null) { const n = Math.max(0, +ev.library); while (this.you.library.length > n) this.quietMove(this.you.library[this.you.library.length - 1], 'gone'); }
    this.dirty();
  }
}

/** The effect a human's targeted spell aims (for the AI deciding whether to protect what it targets). */
function targetEffect(def) {
  const walk = list => { for (const e of list || []) { if (e.target && e.target.object) return e; const s = walk(e.sub) || (e.modes && e.modes.options && e.modes.options.map(walk).find(Boolean)); if (s) return s; } return null; };
  for (const rec of def.statics || []) { const e = walk(rec.a.effects); if (e) return e; }
  return { op: /\bdestroy\b/i.test(def.text || '') ? 'destroy' : /\bexile\b/i.test(def.text || '') ? 'exile' : /damage/i.test(def.text || '') ? 'damage' : 'target', target: { object: {} } };
}

/**
 * The human seat's pilot. Each method is one of:
 *   (a) not the engine's to decide — the human does it at the table (their turn, their spells, their abilities);
 *   (b) a question for the human through the adapter;
 *   (c) a default, without asking (decisions about the human's own effects never reach here, since
 *       the engine does not resolve them; these exist so an unforeseen call cannot throw).
 * See docs/29-playtest-live-driver.md for the table.
 */
function makeHumanPilot(D) {
  const fallback = makePilot({ interaction: 'fire' });
  const seen = name => { D.unexpected[name] = (D.unexpected[name] || 0) + 1; };
  const pick = (cands, answer, n) => {
    const out = [];
    for (const a of [].concat(answer || [])) {
      const r = typeof a === 'string' ? (/:/.test(a) ? { key: a } : { name: a, id: a }) : a;
      const o = cands.find(x => !out.includes(x) && ((r.key && keyOf(x) === r.key) || (r.id != null && x.extId === String(r.id)) || (r.name && nameMatches(x, r.name))));
      if (o) out.push(o);
      if (out.length >= n) break;
    }
    return out;
  };
  const P = {
    // (a) the human's own turn and mulligans
    mainPhase() {},
    keepHand() { return true; },
    chooseBottom() { return []; },
    wantsDredge() { return false; },
    chooseAttackers(g) { return g.liveAttackers ? g.liveAttackers.slice() : []; },
    chooseDefender(g, a) { return (g.attackPlan && g.attackPlan.get(a)) || null; },

    // (b) questions
    chooseBlocks(g, attackers, info) { return D.askBlocks(g, attackers, info); },
    chooseSacrifice(g, cands, n, src) {
      if (!cands.length || n <= 0) return [];
      if (src && src.home === g) { seen('chooseSacrifice(own)'); return fallback.chooseSacrifice(g, cands, n, src); }
      const ans = D.ask({ kind: 'sacrifice', n, source: D.sourceSeat(), options: cands.map(o => D.cardInfo(o)),
        text: `${D.sourceName()}: sacrifice ${n === 1 ? 'a permanent' : n + ' permanents'} — choose ${n === 1 ? 'one' : n} of: ${cands.map(o => o.def.name).join(', ')}` });
      const chosen = pick(cands, ans && ans.choose, n);
      for (const o of fallback.chooseSacrifice(g, cands.filter(x => !chosen.includes(x)), n - chosen.length, src)) chosen.push(o);
      return chosen;
    },
    chooseDiscard(g, n, except) {
      if (n <= 0 || !g.you.hand.length) return [];
      const ans = D.ask({ kind: 'discard', n, source: D.sourceSeat(), text: `${D.sourceName()}: discard ${n === 1 ? 'a card' : n + ' cards'} (your choice)` });
      const out = [];
      D.humanDid(() => {
        for (const a of [].concat((ans && ans.cards) || []).slice(0, n)) {
          const r = typeof a === 'string' ? { name: a } : a;
          const o = g.materialize(r, ['hand']);
          if (o && o.zone === 'hand' && !out.includes(o) && o !== except) out.push(o);
        }
      });
      for (const o of g.you.hand) { if (out.length >= n) break; if (!out.includes(o) && o !== except && !o.known) out.push(o); }
      for (const o of g.you.hand) { if (out.length >= n) break; if (!out.includes(o) && o !== except) out.push(o); }
      return out;
    },
    respond(g, v) { return D.humanPriority(g, v); },

    // (c) defaults: decisions about the human's own effects, which the engine never resolves
    crew: undefined, ninjutsu: undefined,
  };
  for (const k of ['chooseCards', 'chooseCreatures', 'wantsDiscard', 'chooseExileFromGraveyard', 'chooseOwnTargets', 'chooseUntap', 'chooseModes', 'chooseAuraHost',
    'keepOnTop', 'declineDraw', 'chooseCounter', 'chooseProtection', 'chooseEnemyTargets', 'instantAction', 'chooseTrick', 'priority']) {
    if (!fallback[k]) continue;
    P[k] = (...args) => { if (k !== 'priority') seen(k); return fallback[k](...args); };
  }
  delete P.crew; delete P.ninjutsu;
  return P;
}

/** A card definition by name for the human's seat: their deck first, then the adapter's catalog, then a bare card. */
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

module.exports = { HumanGame, makeHumanPilot, defResolver, nameMatches };
