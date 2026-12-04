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
// Not carried across seats (logged honestly in docs/27-goldfish-sim.md): counterspells and
// anything at instant speed (there is no stack), static effects on opponents' permanents
// ("creatures your opponents control get -1/-1", attack taxes), theft, and politics.

const { Game } = require('./game');
const { makeOpponent } = require('./opponent');
const { planPayment } = require('./mana');

const FORWARDED = new Set(['cast_spell', 'etb', 'draw', 'landfall', 'dies', 'attack', 'discard', 'sacrifice',
  'upkeep', 'end_step', 'turn_begins', 'draw_step', 'begin_combat', 'lifegain']);
const UNBLOCKABLE = ['unblockable', 'shadow', 'horsemanship', 'fear', 'intimidate'];

class Table {
  /** seats: [{ deck, pilot, name }] in turn order. opts: { rng, maxTurns, trace }. */
  constructor(seats, opts) {
    this.opts = Object.assign({ maxTurns: 25, trace: false }, opts);
    this.rng = this.opts.rng;
    this.log = [];
    this.policy = makeOpponent();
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
  protect(from, target, op) {
    const og = target.home;
    if (!og || og === from || og.eliminated || this.over) return false;
    const pick = og.pilot.chooseProtection(og, target, op);
    if (!pick) return false;
    og.note(`responds to ${from.name}'s ${op}:`);
    og.forceTarget = target;
    og.cast(pick.obj, pick.info);
    og.forceTarget = null;
    if (target.zone !== 'battlefield') return true;
    if (og.hasKw(target, 'hexproof') || og.hasKw(target, 'shroud') || og.hasKw(target, 'protection')) return true;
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
    if (blocker.tapped || !dg.isCreature(blocker)) return false;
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
  /** A blocked attacker: damage both ways. Returns trample damage that reaches the player. */
  fight(ag, att, block) {
    const { dg, blockers } = block;
    const A = ag.chars(att), ak = A.keywords;
    const aFirst = ak.has('first strike') || ak.has('double strike');
    let power = Math.max(0, A.power) * (ak.has('double strike') ? 2 : 1), dealt = 0;
    const hitBack = [];
    for (const b of blockers) {
      const B = dg.chars(b), bk = B.keywords;
      const need = ak.has('deathtouch') ? 1 : Math.max(1, B.toughness - b.damage);
      const give = blockers.indexOf(b) === blockers.length - 1 && !ak.has('trample') ? power : Math.min(power, need);
      const bFirst = bk.has('first strike') || bk.has('double strike');
      const dies = give >= need && !bk.has('indestructible');
      if (!(aFirst && !bFirst && dies)) hitBack.push([b, Math.max(0, B.power) * (bk.has('double strike') ? 2 : 1), bk.has('deathtouch'), bFirst && !aFirst]);
      if (give > 0) { b.damage += give; dealt += give; power -= give; if (ak.has('deathtouch')) dg.destroy(b); }
    }
    let back = 0, dt = false;
    for (const [, p, d] of hitBack) { back += p; if (d && p > 0) dt = true; }
    if (back > 0) { att.damage += back; if (dt) ag.destroy(att); }
    if (ak.has('lifelink') && dealt > 0) ag.gainLife(dealt);
    for (const [b, p] of hitBack) if (p > 0 && dg.hasKw(b, 'lifelink')) dg.gainLife(p);
    ag.dirty(); dg.dirty();
    return ak.has('trample') ? power : 0;
  }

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
          v.you.drawnThisTurn = 0; v.diedThisTurn = 0; v.attackedThisTurn = false; v.oppLossTurn = 0; v.tokensThisTurn = 0; v.lifeGainTurn = 0;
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
