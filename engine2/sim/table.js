'use strict';
// engine2/sim — a four-player table. Each seat is a full Game of its own deck with its own
// pilot (the same kernel and pilot the goldfish uses); the Table runs turn order and carries
// what crosses between seats:
//
//   • what a player does is seen by the others' cards (their spells, draws, creatures entering);
//   • life, poison, hand and library of an opponent are the real ones of that seat;
//   • attackers are declared at a player, that player declares blockers, and combat is fought;
//   • removal, sweepers, edicts, discard and mill hit real permanents and cards;
//   • taxes ("unless that player pays {1}") are paid from that player's real mana.
//
//   • spells can be countered, removal answered with protection, and instants (removal, combat
//     tricks, flash creatures) are played on other players' turns at fixed windows;
//   • rules one player's permanents set for the others (attack taxes, "can't cast spells during
//     my turn", "all creatures get…") apply to them.
//
// Not carried across seats (logged honestly in docs/27-goldfish-sim.md): theft, politics, and
// a general stack — responses happen only at the windows below.

const { Game } = require('./game');
const { makeOpponent } = require('./opponent');
const { planPayment } = require('./mana');

const FORWARDED = new Set(['cast_spell', 'etb', 'draw', 'landfall', 'dies', 'attack', 'discard', 'sacrifice',
  'upkeep', 'end_step', 'turn_begins', 'draw_step', 'begin_combat', 'lifegain']);
const UNBLOCKABLE = ['unblockable', 'shadow', 'horsemanship', 'fear', 'intimidate'];

// Rules a permanent sets for other players, read from its text once per card.
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const spellTypes = s => String(s || '').toLowerCase().split(/\s+|,/).filter(w => /^(non)?(creature|artifact|enchantment|instant|sorcery|planeswalker)$/.test(w));
const LOCKS = [
  [/your opponents can'?t cast spells during your turn|during your turn, your opponents can'?t cast spells/i, () => ({ kind: 'silence' })],
  [/each opponent can cast spells only any time they could cast a sorcery/i, () => ({ kind: 'sorcery_only' })],
  [/creatures can'?t attack you (?:or planeswalkers you control )?unless (?:its|their) controller pays \{(\d+)\}/i, (m, t) => ({ kind: 'attack_tax', n: +m[1], untapped: /as long as (this creature|[^.,]+) is untapped, creatures can'?t attack you/i.test(t) })],
  [/(?:^|\n)((?:[a-z]+(?:,? and [a-z]+)? )?)spells your opponents cast cost \{(\d+)\} more/i, m => ({ kind: 'spell_tax', n: +m[2], types: spellTypes(m[1]) })],
  [/(?:^|\n)((?:[a-z]+ )?)spells cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[2], types: spellTypes(m[1]), all: true })],
  [/your opponents can'?t gain life/i, () => ({ kind: 'no_lifegain' })],
  [/players can'?t gain life/i, () => ({ kind: 'no_lifegain', all: true })],
  [/each opponent can'?t draw more than one card each turn/i, () => ({ kind: 'one_draw' })],
  [/your opponents can'?t search libraries|your opponents control can'?t cause their controller to search/i, () => ({ kind: 'no_search' })],
  [/each opponent'?s maximum hand size is reduced by (\w+)/i, m => ({ kind: 'hand_minus', n: NUM[m[1].toLowerCase()] || +m[1] || 0 })],
  [/your opponents can'?t cast spells with even mana values/i, () => ({ kind: 'no_even' })],
  [/your opponents can'?t block with creatures with even mana values/i, () => ({ kind: 'no_even_block' })],
  [/permanents entering (?:the battlefield )?don'?t cause abilities of permanents your opponents control to trigger/i, () => ({ kind: 'no_etb_trig' })],
];
function locksOf(def) {
  if (def._locks) return def._locks;
  const out = [], text = def.isPermanent && !def.isToken ? String(def.text || def.statics.map(r => r.a.text || '').join('\n')) : '';
  if (text) for (const [re, fn] of LOCKS) { const m = re.exec(text); if (m) out.push(fn(m, text)); }
  return (def._locks = out);
}

class Table {
  /** seats: [{ deck, pilot, name }] in turn order. opts: { rng, maxTurns, trace }. */
  constructor(seats, opts) {
    this.opts = Object.assign({ maxTurns: 25, trace: false }, opts);
    this.rng = this.opts.rng;
    this.log = [];
    this.policy = makeOpponent();
    this.epoch = 0;                                          // bumped whenever any seat's board changes
    this.round = 0; this.active = null; this.winner = null; this.over = false; this.reason = null;
    this.order = [];                                         // seats in the order they were eliminated
    this.games = seats.map((s, i) => {
      const g = new Game(s.deck, { rng: this.rng, pilot: s.pilot, maxTurns: this.opts.maxTurns, interaction: 'fire', trace: this.opts.trace });
      g.table = this; g.seat = i; g.name = s.name || s.deck.name || ('seat ' + (i + 1));
      g.tag = `[${i + 1}] `; g.log = this.log; g.eliminated = false; g.you.poison = 0;
      return g;
    });
    for (const g of this.games) {
      g.opps = [];
      for (let k = 1; k < this.games.length; k++) g.opps.push(this.proxy(g, this.games[(g.seat + k) % this.games.length]));
    }
  }
  note(text) { if (this.opts.trace) this.log.push({ turn: this.round, phase: 'table', text }); }

  // An opponent as one seat sees another: the real numbers, read and written through.
  proxy(viewer, other) {
    const table = this;
    return {
      i: other.seat, game: other, cmdDmg: 0, lostTurn: 0, lostKey: null, drawnTurn: 0, spellsTurn: 0,
      get life() { return other.you.life; }, set life(v) { other.you.life = v; },
      get poison() { return other.you.poison || 0; }, set poison(v) { other.you.poison = v; },
      get library() { return other.you.library.length; },
      set library(v) { for (let k = other.you.library.length - v; k > 0 && other.you.library.length; k--) other.move(other.you.library[0], 'graveyard'); },
      get hand() { return other.you.hand.length; },
      set hand(v) { const k = other.you.hand.length - Math.max(0, v); if (k > 0) for (const o of other.pilot.chooseDiscard(other, k)) other.discard(o); },
      get dead() { return other.eliminated; }, set dead(v) { if (v) table.eliminate(other, 'by ' + viewer.name); },
      get creatures() { return other.bf.filter(o => other.isCreature(o)).length; },
      get lands() { return other.bf.filter(o => o.def.isLand).length; },
      get mana() { return other.available(); }, set mana(v) { /* paid through payTax */ },
    };
  }
  living() { return this.games.filter(g => !g.eliminated); }

  eliminate(g, reason) {
    if (g.eliminated || this.over) return;
    g.eliminated = true; g.over = true; g.won = false; g.winReason = reason; g.outTurn = this.round;
    this.order.push(g.seat);
    this.note(`✗ ${g.name} is out (${reason})`);
    const left = this.living();
    if (left.length === 1) this.declare(left[0], 'last player standing');
  }
  declare(g, reason) {
    if (this.over) return;
    this.over = true; this.winner = g; this.reason = reason;
    for (const x of this.games) { x.over = true; x.won = x === g; if (x === g) { x.winTurn = this.round; x.winReason = reason; } }
    this.note(`★ ${g.name} wins on turn ${this.round} (${reason})`);
  }

  /** One seat's event, shown to the others as an opponent's. */
  forward(from, name, evt) {
    if (this.over || !FORWARDED.has(name)) return;
    for (const v of this.games) {
      if (v === from || v.eliminated) continue;
      const opp = v.opps.find(p => p.game === from);
      v.emit(name, Object.assign({}, evt, { controller: 'opp', opp, fwd: true, index: name === 'cast_spell' ? from.you.spellsThisTurn : evt.index }));
    }
    for (const v of this.games) if (v !== from && !v.eliminated && v.queue.length) v.flush();
  }
  /** After something crossed seats: everyone checks state-based actions and resolves what triggered. */
  settle() {
    if (this.settling) return;
    this.settling = true; this.crossDirty = false;
    try { this._settle(); } finally { this.settling = false; }
  }
  _settle() {
    for (let i = 0; i < 4; i++) {
      let any = false;
      for (const g of this.games) { if (g.eliminated) continue; g.dirty(); g.sba(); if (g.queue.length) { any = true; g.flush(); } }
      if (!any) break;
    }
    for (const g of this.living()) if (g.you.life <= 0 || (g.you.poison || 0) >= 10) this.eliminate(g, g.you.life <= 0 ? 'life total reached 0' : 'ten poison counters');
  }

  /** "Unless that player pays {n}": the player decides with, and pays from, their real mana. */
  payTax(viewer, opp, n, info) {
    const og = opp.game;
    if (og.eliminated) return false;
    const have = og.available();
    const state = { mana: have, spellsTurn: og.you.spellsThisTurn, i: og.seat };
    const fake = { actingOpp: this.active === og ? state : null, rng: this.rng };
    if (!this.policy.payTax(fake, state, n, info || {})) { viewer.note(`    ${og.name} does not pay {${n}}`); return false; }
    const plan = planPayment({ generic: n, pips: [] }, og.you.pool, og.sources());
    if (!plan) { viewer.note(`    ${og.name} cannot pay {${n}}`); return false; }
    og.pay(plan); og.you.pool = plan.poolAfter;
    viewer.note(`    ${og.name} pays {${n}}`);
    return true;
  }
  discardInstead(viewer, opp, cards, life) {
    const og = opp.game;
    if (!this.policy.discardInstead(null, { hand: og.you.hand.length, life: og.you.life }, cards, life)) return false;
    for (const o of og.pilot.chooseDiscard(og, cards)) og.discard(o);
    return true;
  }

  // ── rules one player's permanents set for the others ───────────────────────
  /** Every such rule that binds seat `g` right now: [{ l, s (whose), o (which permanent) }]. */
  locksOn(g) {
    if (!this._lk || this._lk.epoch !== this.epoch) this._lk = { epoch: this.epoch, by: new Map() };
    let out = this._lk.by.get(g);
    if (out) return out;
    out = [];
    for (const s of this.games) {
      if (s.eliminated) continue;
      for (const o of s.bf) for (const l of locksOf(o.def)) { if (s === g && !l.all) continue; if (l.untapped && o.tapped) continue; out.push({ l, s, o }); }
    }
    this._lk.by.set(g, out);
    return out;
  }
  locked(g, kind) { const ls = this.locksOn(g); if (!ls.length) return null; const f = ls.filter(x => x.l.kind === kind); return f.length ? f : null; }
  /** Is seat `g` barred from casting this right now? (Grand Abolisher, Teferi, Void Winnower.) */
  cantCast(g, obj) {
    const ls = this.locksOn(g);
    for (const { l, s } of ls) {
      if (l.kind === 'silence' && this.active === s && s !== g) return true;
      if (l.kind === 'sorcery_only' && (this.active !== g || (this.depth || 0) > 0 || !!g.combat || g.phase === 'end')) return true;
      if (l.kind === 'no_even' && obj.def.mv % 2 === 0) return true;
    }
    return false;
  }
  /** Extra generic mana seat `g` pays for this spell (Aura of Silence, Thalia). */
  spellTax(g, obj) {
    const ls = this.locksOn(g); let n = 0;
    for (const { l } of ls) {
      if (l.kind !== 'spell_tax') continue;
      const d = obj.def, ts = l.types;
      if (ts.length && !ts.some(t => (t.startsWith('non') ? !d.types.has(t.slice(3)) : d.types.has(t)))) continue;
      n += l.n;
    }
    return n;
  }
  /** Mana per creature seat `ag` must pay to attack seat `dg` (Propaganda, Ghostly Prison). */
  attackTax(ag, dg) { let n = 0; for (const { l, s } of this.locksOn(ag)) if (l.kind === 'attack_tax' && s === dg) n += l.n; return n; }
  /** Pay the attack taxes, attacker by attacker; a creature whose tax cannot be paid stays home. */
  payAttackTax(g, attackers) {
    const out = [];
    for (const a of attackers) {
      const p = g.attackPlan && g.attackPlan.get(a), n = p ? this.attackTax(g, p.game) : 0;
      if (!n) { out.push(a); continue; }
      const plan = planPayment({ generic: n, pips: [] }, g.you.pool, g.sources().filter(x => x.obj !== a));
      if (!plan) { g.attackPlan.delete(a); continue; }
      g.pay(plan);
      g.note(`  pay {${n}} for ${a.def.name} to attack ${p.game.name}`);
      out.push(a);
    }
    return out;
  }
  /** Continuous effects of the other seats that reach `g`'s permanents ("all creatures have haste"). */
  crossEffects(g) {
    if (!this._cx || this._cx.epoch !== this.epoch) this._cx = { epoch: this.epoch, by: new Map() };
    let out = this._cx.by.get(g);
    if (out) return out;
    out = [];
    for (const s of this.games) { if (s === g || s.eliminated) continue; for (const ce of s.continuous()) if (ce.cross) out.push({ sg: s, ce }); }
    this._cx.by.set(g, out);
    return out;
  }

  // ── instant speed: fixed windows on another player's turn ───────────────────
  nextLiving(g) { const n = this.games.length; for (let k = 1; k < n; k++) { const v = this.games[(g.seat + k) % n]; if (!v.eliminated) return v; } return null; }
  /**
   * `kind` is 'attack' (attackers are declared, blockers are not) or 'end' (the active player's
   * end step). In turn order, each other player may cast up to two instants or flash spells.
   */
  window(kind, ag) {
    const n = this.games.length, next = this.nextLiving(ag);
    for (let k = 1; k < n && !this.over; k++) {
      const v = this.games[(ag.seat + k) % n];
      if (v.eliminated || !v.pilot.instantAction) continue;
      for (let i = 0; i < 2 && !this.over && !v.eliminated; i++) {
        const act = v.pilot.instantAction(v, { kind, active: ag, next: v === next });
        if (!act) break;
        v.note(kind === 'attack' ? `after ${ag.name} declares attackers:` : `at the end of ${ag.name}'s turn:`);
        v.wantTarget = act.target || null;
        v.cast(act.obj, act.info);
        v.wantTarget = null;
        this.settle();
      }
    }
  }
  /** Blockers are declared: the attacking player, then each defending player, may cast combat tricks. */
  tricks(ag, assign, blocks) {
    const pairs = () => [...blocks].filter(([a]) => a.zone === 'battlefield').map(([att, block]) => ({ att, block }));
    const unblocked = () => assign.filter(([a, p]) => a.zone === 'battlefield' && p && !p.dead && !blocks.has(a)).map(([att, opp]) => ({ att, opp }));
    const sides = [ag].concat([...new Set([...blocks.values()].map(b => b.dg))]);
    for (const g of sides) {
      for (let i = 0; i < 2 && !this.over && !g.eliminated; i++) {
        const pick = g.pilot.chooseTrick && g.pilot.chooseTrick(g, { role: g === ag ? 'attack' : 'block', ag, pairs: pairs(), unblocked: g === ag ? unblocked() : [] });
        if (!pick) break;
        g.note(`combat trick on ${pick.target.def.name}:`);
        g.forceTarget = pick.target; g.cast(pick.obj, pick.info); g.forceTarget = null;
      }
    }
  }

  // ── responses (a stack, as far as it goes) ─────────────────────────────────
  // A spell has been cast and is waiting to resolve. In turn order, each other player may
  // counter it; that counterspell is itself a spell the others (and the first caster) may
  // counter. Returns true if the spell ends up countered.
  respondToSpell(cg, spell) {
    if (this.over || (this.depth || 0) >= 3 || /can'?t be countered/i.test(spell.def.text || '')) return false;
    this.depth = (this.depth || 0) + 1;
    let countered = false;
    try {
      for (let k = 1; k < this.games.length && !countered && !this.over; k++) {
        const v = this.games[(cg.seat + k) % this.games.length];
        if (v.eliminated) continue;
        const pick = v.pilot.chooseCounter(v, spell, cg);
        if (!pick) continue;
        const pc = { spell, caster: cg, done: false };
        (this.aimed = this.aimed || new Map()).set(pick.obj, pc);
        v.note(`responds to ${cg.name}'s ${spell.def.name}:`);
        const before = v.pendingCounter; v.pendingCounter = pc;
        v.cast(pick.obj, pick.info);
        v.pendingCounter = before;
        countered = pc.done;
      }
    } finally { this.depth--; }
    return countered;
  }
  /** What a counterspell on the stack is aimed at, if it is one. */
  aimedAt(spell) { return (this.aimed && this.aimed.get(spell)) || null; }
  /**
   * Removal is about to hit `target`: its controller may answer with a protection spell.
   * Returns true if the removal no longer does anything to it.
   */
  protect(from, target, op, amount) {
    const og = target.home;
    if (!og || og === from || og.eliminated || this.over) return false;
    const pick = og.pilot.chooseProtection(og, target, op, amount);
    if (!pick) return false;
    og.note(`responds to ${from.name}'s ${op}:`);
    og.forceTarget = target;
    og.cast(pick.obj, pick.info);
    og.forceTarget = null;
    if (target.zone !== 'battlefield') return true;
    if (og.hasKw(target, 'hexproof') || og.hasKw(target, 'shroud') || og.hasKw(target, 'protection')) return true;
    if (op === 'damage') return false;                       // the damage is still dealt; a bigger or indestructible creature survives it
    return (op === 'destroy') && og.hasKw(target, 'indestructible');
  }
  /** A sweeper is about to resolve: each other player may protect their whole board. */
  protectAll(from, op) {
    for (const og of this.games) {
      if (og === from || og.eliminated || this.over) continue;
      const pick = og.pilot.chooseProtection(og, null, op);
      if (!pick) continue;
      og.note(`responds to ${from.name}'s sweeper:`);
      og.cast(pick.obj, pick.info);
    }
  }

  // ── combat ─────────────────────────────────────────────────────────────────
  canBlock(dg, blocker, ag, attacker) {
    if (blocker.tapped || !dg.isCreature(blocker) || blocker.zone !== 'battlefield') return false;
    if (blocker.def.mv % 2 === 0 && this.locked(dg, 'no_even_block')) return false;
    const a = ag.chars(attacker).keywords, b = dg.chars(blocker).keywords;
    if (UNBLOCKABLE.some(k => a.has(k))) return false;
    if (/can'?t block\b/i.test(blocker.def.text || '') && !/can'?t block (creatures|more)/i.test(blocker.def.text || '')) return false;
    if (/can'?t be blocked\.?(\n|$)/i.test(attacker.def.text || '')) return false;
    if (a.has('flying') && !b.has('flying') && !b.has('reach')) return false;
    return true;
  }
  /** Ask each defending player how they block. Returns Map(attacker → [blockers]). */
  declareBlocks(ag, assignments) {
    const out = new Map();
    const byDef = new Map();
    for (const [att, opp] of assignments) { if (!opp || opp.dead) continue; if (!byDef.has(opp.game)) byDef.set(opp.game, []); byDef.get(opp.game).push(att); }
    for (const [dg, atts] of byDef) {
      const cmd = new Map(atts.map(a => [a, a.isCommander ? (ag.opps.find(p => p.game === dg).cmdDmg || 0) : null]));
      const blocks = dg.pilot.chooseBlocks(dg, atts, { attacker: ag, table: this, cmdDmg: cmd });
      for (const [att, bl] of blocks) {
        const legal = bl.filter(b => this.canBlock(dg, b, ag, att));
        if (legal.length && !(ag.hasKw(att, 'menace') && legal.length < 2)) { out.set(att, { dg, blockers: legal }); dg.note(`  block ${att.def.name} with ${legal.map(b => b.def.name).join(', ')}`); }
      }
    }
    return out;
  }
  /**
   * A blocked attacker and its blockers deal combat damage: first strike, then regular damage,
   * with whatever died in the first step dealing none in the second. With `apply` false nothing
   * changes and the outcome is only predicted. Returns { attDies, killed, through } — `through`
   * is trample damage that reaches the defending player.
   */
  duel(ag, att, block, apply) {
    const dg = block.dg;
    const A = ag.chars(att), ak = A.keywords;
    const strikesFirst = k => k.has('first strike') || k.has('double strike');
    const a = { p: Math.max(0, A.power), t: A.toughness, dmg: att.damage, dt: false, dead: false, dealt: 0 };
    const bs = block.blockers.filter(b => b.zone === 'battlefield').map(b => { const B = dg.chars(b); return { b, p: Math.max(0, B.power), t: B.toughness, k: B.keywords, dmg: b.damage, dt: false, dead: false, dealt: 0 }; });
    let through = 0;
    const step = first => {
      const aHits = !a.dead && (first ? strikesFirst(ak) : (!strikesFirst(ak) || ak.has('double strike')));
      const hitters = bs.filter(x => !x.dead && (first ? strikesFirst(x.k) : (!strikesFirst(x.k) || x.k.has('double strike'))));
      let back = 0, dt = false;
      for (const x of hitters) { back += x.p; x.dealt += x.p; if (x.p > 0 && x.k.has('deathtouch')) dt = true; }
      if (aHits) {
        let power = a.p;
        const live = bs.filter(x => !x.dead);
        live.forEach((x, i) => {
          const need = ak.has('deathtouch') ? 1 : Math.max(1, x.t - x.dmg);
          const give = i === live.length - 1 && !ak.has('trample') ? power : Math.min(power, need);
          if (give > 0) { x.dmg += give; a.dealt += give; power -= give; if (ak.has('deathtouch')) x.dt = true; }
        });
        if (ak.has('trample') && power > 0) through += power;
      }
      if (back > 0) { a.dmg += back; if (dt) a.dt = true; }
      for (const x of bs) if (!x.dead && (x.dmg >= x.t || x.dt) && !x.k.has('indestructible')) x.dead = true;
      if (!a.dead && (a.dmg >= a.t || a.dt) && !ak.has('indestructible')) a.dead = true;
    };
    if (strikesFirst(ak) || bs.some(x => strikesFirst(x.k))) step(true);
    step(false);
    const out = { attDies: a.dead, killed: bs.filter(x => x.dead).map(x => x.b), through };
    if (!apply) return out;
    att.damage = a.dmg;
    for (const x of bs) x.b.damage = x.dmg;
    ag.dirty(); dg.dirty();
    for (const x of bs) if (x.dt) dg.destroy(x.b);
    if (a.dt) ag.destroy(att);
    if (ak.has('lifelink') && a.dealt > 0) ag.gainLife(a.dealt);
    for (const x of bs) if (x.dealt > 0 && x.k.has('lifelink')) dg.gainLife(x.dealt);
    ag.dirty(); dg.dirty();
    return out;
  }
  /** A blocked attacker: damage both ways. Returns trample damage that reaches the player. */
  fight(ag, att, block) { return this.duel(ag, att, block, true).through; }

  // ── the game ───────────────────────────────────────────────────────────────
  play() {
    for (const g of this.games) { g.turn = 0; g.setup(); }
    for (this.round = 1; this.round <= this.opts.maxTurns; this.round++) {
      for (const g of this.games) {
        if (this.over) break;
        if (g.eliminated) continue;
        this.active = g;
        for (const v of this.games) {
          v.turn = this.round;
          if (v === g || v.eliminated) continue;
          v.turnKey = 'o' + g.seat + ':' + this.round; v._phase('opp');
          v.actingOpp = v.opps.find(p => p.game === g);
          v.you.drawnThisTurn = 0; v.you.spellsThisTurn = 0; v.you.creatureSpellsThisTurn = 0; v.diedThisTurn = 0; v.attackedThisTurn = false; v.oppLossTurn = 0; v.tokensThisTurn = 0; v.lifeGainTurn = 0;
        }
        g.actingOpp = null;
        g.yourTurn(false);
        while (g.you.extraTurns > 0 && !this.over && !g.eliminated) { g.you.extraTurns--; g.yourTurn(true); }
        // Cleanup: damage and "until end of turn" effects wear off everywhere.
        for (const v of this.games) { for (const o of v.bf) { o.damage = 0; if (o.mods) o.mods = o.mods.filter(m => m.until !== 'eot'); } v.dirty(); }
        this.settle();
      }
      if (this.over) break;
      this.note(`   — after turn ${this.round}: ${this.games.map(x => `${x.name.split(',')[0]} ${x.eliminated ? 'out' : x.you.life}`).join(' · ')}`);
    }
    if (!this.over) { this.round = this.opts.maxTurns; this.reason = 'no winner by turn ' + this.opts.maxTurns; }
    return this;
  }
}

module.exports = { Table };
