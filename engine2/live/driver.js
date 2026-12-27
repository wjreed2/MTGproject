'use strict';
// engine2/live — the live-play driver: one person and three AI seats, every seat run by the engine.
// See docs/29-playtest-live-driver.md.
//
// A live game is the ordinary `Table.play()` loop with:
//   • a LiveTable (a Table subclass) that publishes casts, attacks and blocks, wraps the person's
//     stack items (the manual-resolution hatch), asks the person what the table would ask a player
//     (taxes, "discard or lose life", attack taxes), and raises a few batch caps;
//   • the person's seat as a HumanGame (human.js): a real Game whose pilot is the person — their
//     intents on their turn, a prompt at every choice, priority at every window where they could act;
//   • a Stream (stream.js) that turns every state change into an operation.
//
// The driver talks to the outside through a *port* with blocking calls — `emit(op)`, `ask(prompt)`,
// `next(ctx)`, `poll()`, `lookup(name)`. `playDirect` gives it a port over a synchronous adapter
// (tests, scripts); `runLive` (worker.js) runs the same driver in a worker thread whose port
// blocks on Atomics.wait while the main thread does asynchronous I/O and pacing.

const RS = require('../sim/read/restriction');
const RA = require('../sim/read/activated');   // P11: an ability's cost and timing (a.rd)
const RMODAL = require('../sim/read/modal');   // P43: modal effects (escalate)
/** " (of: Elves)" — what a "tap N untapped X you control" cost taps, for the person's prompt. */
const tapWords = (rd, n) => { const p = rd.parts.find(x => x.k === 'tap_others'); return p ? ' ' + RA.fwords(p.f, n) : ''; };
const { Table } = require('../sim/table');
const { loadDeck, planLinks, mulberry32 } = require('../sim/run');
const { makePilot } = require('../sim/pilot');
const { parseCost, cloneCost, phyWay } = require('../sim/mana');
const { Stream, keyOf } = require('./stream');
const { HumanGame, makeHumanPilot, defResolver, nameMatches } = require('./human');
const DG = require('./dungeons');
const L = require('./legal');
const F = require('../sim/filter');
const WARD = require('../sim/ward');

const ZONES = ['battlefield', 'graveyard', 'exile', 'command', 'hand', 'library'];
const STEP_WINDOWS = ['upkeep', 'draw', 'combat', 'attackers', 'blockers', 'damage', 'end'];
/** Steps the person may ask to be stopped at, separately on their own turn and on opponents' turns. */
const STOP_STEPS = ['upkeep', 'draw', 'main1', 'combat', 'attackers', 'blockers', 'damage', 'main2', 'end'];
/** Every step and phase a turn is shown going through (a `step` op each). */
const STEPS = ['untap', 'upkeep', 'draw', 'main1', 'combat', 'attackers', 'blockers', 'damage', 'end_combat', 'main2', 'end', 'cleanup'];
const STEP_NAME = { untap: 'untap step', upkeep: 'upkeep', draw: 'draw step', main1: 'first main phase', combat: 'beginning of combat', attackers: 'declare-attackers step', blockers: 'declare-blockers step', damage: 'combat-damage step', end_combat: 'end of combat', main2: 'second main phase', end: 'end step', cleanup: 'cleanup step' };
const ESCAPE = new Set(['board', 'ai_card', 'card', 'set_life', 'settings']);
/** Batch caps raised for a live table (game.js / effects.js / table.js read `table.liveCaps`). Batch tables have none. */
const LIVE_CAPS = { permanents: 500, spellCopies: 100, tokenCopies: 100, actions: 300 };

/** The stack, telling the driver about everything put on it. */
class LiveStack extends Array {
  static get [Symbol.species]() { return Array; }
  push(...items) { const r = super.push(...items); if (this.onPush) for (const it of items) this.onPush(it); return r; }
}

class LiveTable extends Table {
  constructor(seats, opts, D) {
    super(seats, opts); this.D = D; this.liveCaps = Object.assign({}, LIVE_CAPS, D.opts.caps || {});
    // Spells (table.push) and triggers (table.collect) both land on the stack array: watch it.
    const stack = new LiveStack(); stack.onPush = it => D.onPush(it); this.stack = stack;
  }
  // Every step a turn goes through is an op (the table animates them). `step` and `fights` are written by game.js.
  get step() { return this._step; }
  set step(v) { this._step = v; if (this.D && v && v !== 'untap' && STEPS.includes(v)) this.D.stepOp(this.active, v); }   // untap: after the turn op (stream onTurn)
  get fights() { return this._fights; }
  set fights(v) { const was = this._fights; this._fights = v; if (this.D && was && !v) this.D.stepOp(this.active, 'damage'); }   // blockers done: damage is next
  /** A blocked attacker and its blockers fight: one op saying who dealt what to whom. */
  fight(ag, att, block, only) {
    const D = this.D;
    if (!D.S.live) return super.fight(ag, att, block, only);
    const before = [att].concat(block.blockers).map(o => [o, (o.damage || 0) + ((o.counters && o.counters['-1/-1']) || 0), o.zone]);   // wither/infect damage is -1/-1 counters
    D.S.sync();                                   // what happened before this fight is shown before it
    const through = super.fight(ag, att, block, only);
    D.fightOp(ag, att, block, before, through);
    return through;
  }
  declareBlocks(ag, assignments) {
    const D = this.D;
    if (!D.S.live) return super.declareBlocks(ag, assignments);
    D.attackUpdate(ag, assignments);
    D.stepOp(ag, 'blockers');
    const out = super.declareBlocks(ag, assignments);
    D.blocksOp(ag, assignments, out);
    return out;
  }
  eliminate(g, reason) {
    super.eliminate(g, reason);
    // Without playOn, the person being out ends the playtest; with it (the default) the AI seats play on.
    if (g.personSeat && g.eliminated && !this.over && !this.D.opts.playOn) { this.over = true; this.reason = 'you are out (' + reason + ')'; for (const x of this.games) x.over = true; }
  }
  payTax(viewer, opp, n, info) {
    if (opp && opp.game && opp.game.isHuman && this.D.S.live) return this.D.askPay(viewer, opp, n, info || {});
    return super.payTax(viewer, opp, n, info);
  }
  oppMaySacrifice(viewer, opp, what, src) {
    if (opp && opp.game && opp.game.isHuman && this.D.S.live) return this.D.askMaySacrifice(viewer, opp, what, src);
    return super.oppMaySacrifice(viewer, opp, what, src);
  }
  discardInstead(viewer, opp, cards, life) {
    if (opp && opp.game && opp.game.isHuman && this.D.S.live) return this.D.askDiscardOrLife(viewer, opp, cards, life);
    return super.discardInstead(viewer, opp, cards, life);
  }
  payAttackTax(g, attackers) {
    if (this.D.S.live) this.D.stepOp(g, 'attackers');            // attackers are declared (and tapped) in the declare-attackers step
    if (!g.isHuman || !this.D.S.live) return super.payAttackTax(g, attackers);
    return this.D.payAttackTax(g, attackers);
  }
}

/**
 * Play one live game to the end. Blocking; returns the result.
 *
 * @param {object} config
 *   human       the person's deck snapshot ({ name, commander, cards: [{ name, qty, row, ir, commander? }] })
 *   opponents   three deck snapshots for the AI seats (see `pickOpponents`)
 *   humanSeat   0–3, where the person sits in turn order (default 0: they go first)
 *   seed        rng seed (shuffles and AI choices)
 *   maxTurns    rounds before the game is called a draw (default 40)
 *   respond     'never' turns every priority window off (the person only acts on their own turn);
 *               'stops' (auto-pass) asks only at their stops: everywhere else it passes for them, and a play they
 *               make unasked (a card dragged, an ability clicked) is taken at the next window;
 *               anything else (default 'able') gives them priority at every window where they could act.
 *               Changed in play with the settings event { respond }.
 *   stops       steps to stop at even when the person has nothing obvious to do: { mine: [...], theirs: [...] }
 *               of 'upkeep','draw','main1','combat','attackers','blockers','damage','main2','end' (all off by
 *               default; a plain list means both). Without a stop, a step opens a window only if they could act.
 *   ownStack    ask about their own spells and abilities on the stack too (default true)
 *   autoPass    pass for them, unseen, on a trigger identical to one they passed this turn (default true)
 *   playOn      after the person is out, the AI seats play on to the end (default true)
 *   caps        overrides of the live caps (LIVE_CAPS)
 *   params      optional per-opponent pilot settings (as learned by sim-tune), index-aligned with `opponents`
 *   skill       AI pilot skill ('expert' default)
 *   onTable     optional (table, driver) => void, called once the table exists (tests)
 * @param {object} port  blocking: emit(op), ask(prompt) → answer, next(ctx) → event, poll() → event[], lookup(name) → entry|null
 */
// AI seats at the live table now and then leave mana up with nothing behind it (pilot.js P.bluff), and read the open mana of
// the other seats (P.wary: the key spell last into open blue, an Aura held into open removal mana). Both were neutral in
// simulation (21 Dec A/B over the verified pool: wary +0.2 pts), so they are on only here, where a person plays.
const LIVE_BLUFF = 0.1, LIVE_WARY = 0.3;
function playLive(config, port) {
  const c = Object.assign({ humanSeat: 0, seed: 1, maxTurns: 40, respond: 'able', stops: null, ownStack: true, autoPass: true, playOn: true }, config);
  if (!c.human || !c.opponents || c.opponents.length < 1) throw new Error('playLive: need a human deck and at least one opponent');
  const n = c.opponents.length + 1, hs = Math.max(0, Math.min(n - 1, c.humanSeat | 0));
  const D = makeDriver(c, port, hs);
  const humanDeck = loadDeck(c.human);
  D.defFor = defResolver(humanDeck, name => (port.lookup ? port.lookup(name) : null));
  const seats = [];
  let oi = 0;
  for (let i = 0; i < n; i++) {
    if (i === hs) { seats.push({ deck: humanDeck, name: c.human.commander || c.human.name || 'You', pilot: D.pilot }); continue; }
    const fx = c.opponents[oi], plan = planLinks(fx);
    seats.push({ deck: loadDeck(fx), name: fx.commander || fx.name, pilot: makePilot({ interaction: 'fire', planLinks: plan.links, combos: plan.combos, skill: c.skill, params: Object.assign({ bluff: LIVE_BLUFF, wary: LIVE_WARY }, (c.params && c.params[oi]) || {}) }) });
    oi++;
  }
  const T = new LiveTable(seats, { rng: mulberry32(c.seed), maxTurns: c.maxTurns, trace: true }, D);
  D.T = T; D.S = new Stream(T, port, { human: hs });
  const H = D.H = HumanGame.adopt(T.games[hs], D);
  // The engine's narration: every line is a checkpoint for the stream.
  const log = T.log;
  log.push = function (e) { const r = Array.prototype.push.call(this, e); D.S.onNote(e); return r; };
  D.S.onLine = (seat, raw) => { if (/^.+ hits .+ for \d+ \(loyalty \d+\)$/.test(raw)) return true;            // said by the combat_damage op
    if (/^attack with /.test(raw) && T.games[seat] && T.games[seat].combat) { D.stepOp(T.games[seat], 'attackers'); D.attackOp(T.games[seat]); return true; } return false; };
  D.S.onTurn = seat => D.stepOp(T.games[seat], 'untap');
  // What every deck's cards are, for the not-read list.
  for (const st of seats) for (const d of st.deck.unique.concat(st.deck.commander ? [st.deck.commander] : [])) if (!D.cards.has(d.name)) D.cards.set(d.name, { oracle_id: (d.ir && d.ir.oracle_id) || null, text: d.text || '' });
  for (const g of T.games) if (g !== H) D.aiLive(g);
  for (const g of T.games) {
    // Everything the engine skips, at any seat, goes on the not-read list; a cap that bites is said in an op line.
    const sk = g.skip;
    g.skip = function (name, reason) {
      sk.call(this, name, reason);
      if (this.quiet) return;
      D.unreadAdd('skip', this, name, reason);
      if (!this.personSeat && /\bcap\b|capped/.test(reason)) D.capNote(this, name, reason);
    };
    // A library shuffled during the game: an op, so the table shuffles that library where everyone sees it.
    const shuf = g.shuffle;
    g.shuffle = function (arr) { const r = shuf.call(this, arr); if (arr === this.you.library && D.S && D.S.live && !this.eliminated) { D.S.sync(); D.S.push({ type: 'shuffle', seat: this.seat, text: `${D.S.who(this.seat)} ${this.isHuman ? 'shuffle your' : 'shuffles their'} library`, weight: 1 }); } return r; };
    // End of combat and cleanup are steps too.
    const cp = g.combatPhase, yt = g.yourTurn;
    g.combatPhase = function () { const r = cp.apply(this, arguments); if (!this.over) D.stepOp(this, 'end_combat'); return r; };
    g.yourTurn = function () { const r = yt.apply(this, arguments); if (!this.over && !this.eliminated) D.stepOp(this, 'cleanup'); return r; };
    // An Aura whose creature left the battlefield goes to its owner's graveyard (rule 704.5m), so "when this is put
    // into a graveyard from the battlefield" (Rancor) triggers. Live tables only: batch simulation leaves it be.
    // A spell whose effect needs a target is not cast with none there (Pitfall Trap with no attacker): AI seats and the person alike.
    const castable = g.castable;
    g.castable = function (obj, mode) {
      const r = castable.apply(this, arguments);
      if (!r || !D.S || !D.S.live || !obj || !obj.def || obj.def.isPermanent || mode === 'facedown' || mode === 'back') return r;
      return L.noTargetReason(this, obj.def, obj) ? null : r;
    };
    const sba = g.sba;
    g.sba = function () {
      const r = sba.apply(this, arguments);
      if (!D.S || !D.S.live || this.over) return r;
      const loose = this.bf.filter(o => o.def.isAura && !o.pacifies && (o.attachedTo ? o.attachedTo.zone !== 'battlefield' : !!o.lastHost));
      if (!loose.length) return r;
      for (const o of loose) { o.attachedTo = null; this.move(o, 'graveyard'); }
      return sba.apply(this, arguments);
    };
    // Combat damage to a planeswalker (game.js takes it off its loyalty): a combat_damage op before the loyalty change.
    const md = g.modDamage;
    g.modDamage = function (n, src) {
      const r = md.apply(this, arguments);
      const walker = D.S && D.S.live && src && this.combat && this.combat.attackers.includes(src) && this.walkerPlan && this.walkerPlan.get(src);
      const ck = walker && walker.def.types.has('battle') ? 'defense' : 'loyalty';   // T113: a battle's defense
      if (walker && walker.zone === 'battlefield' && walker.home && walker.counters && walker.counters[ck] > 0) {
        D.S.sync();
        D.S.push({ type: 'combat_damage', seat: this.seat, attacker: D.ref(src), to: { kind: ck === 'defense' ? 'battle' : 'planeswalker', seat: walker.home.seat, card: D.ref(walker) }, amount: r,
          text: `${src.def.name} deals ${r} combat damage to ${walker.home === D.H ? 'your' : D.S.who(walker.home.seat) + "'s"} ${walker.def.name}`, weight: 0.5 });
      }
      return r;
    };
    // Combat damage to a player (or their planeswalker's controller): an op naming the attacker and the player.
    // (said from inside Game#damageOpp with the amount actually dealt, before the life it costs: not after the elimination)
    // A reveal (Chaos Warp's top card, explore, a dig, a hand reveal): an op naming the cards, so the table can show them face up.
    g.onReveal = function (cards, from) {
      if (!D.S.live) return;
      D.S.sync();
      const names = cards.map(o => o.def.name), own = this === D.H;
      D.S.push({ type: 'reveal', seat: this.seat, from, cards: cards.map(o => D.ref(o)),
        text: `${own ? 'You reveal' : D.S.who(this.seat) + ' reveals'} ${names.length > 6 ? names.length + ' cards' : names.join(', ')}${from === 'hand' ? ' from ' + (own ? 'your' : 'their') + ' hand' : ''}`, weight: 1 });
    };
    g.onCombatHit = function (opp, n, info) { if (D.S.live && opp && opp.game) { D.S.sync(); D.combatHitOp(this, info.src, opp.game, n); } };
  }
  // Start publishing before the first opening hand is drawn (the person's mulligan prompt comes after game_start).
  for (const g of T.games) {
    const setup = Object.getPrototypeOf(g).setup;
    g.setup = function () {
      if (!D.S.live) D.start();
      setup.call(this); delete this.setup;
      D.S.sync();
      D.S.push({ type: 'say', seat: this.seat, raw: 'keeps', text: `${D.S.who(this.seat)} ${this.personSeat ? 'keep' : 'keeps'} ${this.you.hand.length} cards${this.stats.mulligans ? ' (' + this.stats.mulligans + ' mulligan' + (this.stats.mulligans === 1 ? '' : 's') + ')' : ''}`, weight: 0 });
      D.S.flush();
    };
  }
  // A countered spell goes to the graveyard without resolving: the stream says so (not "resolves").
  const counter = T.counter;
  T.counter = function (item) { const r = counter.apply(this, arguments); if (r && item && item.obj) item.obj.countered = true; return r; };
  if (c.onTable) c.onTable(T, D);
  try { T.play(); }
  catch (e) { e.unread = D.unreadRows(); if (port.unread) try { port.unread(e.unread); } catch (_) { /* gone */ } throw e; }
  const S = D.S;
  S.deferTaps = false; S.sync();
  const w = T.winner;
  S.push({ type: 'game_over', seat: null, winner: w ? w.seat : null, reason: T.reason || '',
    text: w ? (w === H ? `You win (${T.reason})` : `${S.who(w.seat)} wins (${T.reason})`) : `Game over: ${T.reason || 'no winner'}` });
  S.flush();
  return { winner: w ? w.seat : null, winnerName: w ? w.name : null, humanSeat: hs, humanWon: w === H, humanOut: !!H.eliminated, humanOutReason: H.eliminated ? H.winReason : null,
    reason: T.reason || null, rounds: T.round, seats: T.games.map(g => g.name), ops: S.ops, prompts: D.promptCount, refused: D.refusals, gaps: [...D.gapNames.keys()],
    unread: D.unreadRows() };
}

function makeDriver(c, port, hs) {
  const D = {
    opts: c, port, human: hs, queue: [], promptN: 0, promptCount: {}, refusals: 0, T: null, S: null, H: null,
    passUntil: null, seenSteps: new Set(), passedTrig: new Map(), pendingAttack: null, pre: null, resolving: null,
    gapNames: new Map(), gaps: null, saidGaps: new Set(), oppChoice: new Map(), oppSub: new WeakMap(), declared: new Map(),
    cards: new Map(), unread: new Map(), lastStep: null, combatN: 0, stops: normStops(c.stops),
    start() {
      const S = D.S, T = D.T;
      S.absorb(); S.live = true;
      S.push({ type: 'game_start', seat: null, text: `Playtest: ${T.games.map(g => (g.personSeat ? 'you (' + g.name + ')' : g.name)).join(', ')}`,
        seats: T.games.map(g => ({ seat: g.seat, name: g.name, human: !!g.personSeat, life: g.you.life, hand: g.you.hand.length, library: g.you.library.length,
          commander: g.you.command.map(o => ({ key: keyOf(o), name: o.def.name })) })) });
      S.flush();
    },
    pilot: null,
    turnId() { const T = D.T, a = T.active; return T.round + ':' + (a ? a.seat + ':' + a.turnSeq : '-'); },
    passing() { return D.passUntil === D.turnId(); },

    // ── inward events ────────────────────────────────────────────────────────
    /** The next thing the person does (events the table sent unasked first). */
    next(ctx) {
      if (!D.queue.length && port.poll) for (const e of port.poll() || []) D.queue.push(e);
      if (D.queue.length) return D.queue.shift();
      D.S.deferTaps = false; D.S.sync(); D.S.flush();
      const ev = port.next ? port.next(ctx) : null;
      return ev || { type: ctx.kind === 'turn' ? 'pass' : 'done' };
    },
    /** Escape-hatch and settings events the table sent unasked: apply them now; leave intents queued. */
    drainEscapes() {
      if (port.poll) for (const e of port.poll() || []) D.queue.push(e);
      for (let i = 0; i < D.queue.length; i++) if (ESCAPE.has(D.queue[i].type)) { const [e] = D.queue.splice(i, 1); i--; D.apply(e); }
    },
    /** Board corrections and settings: the escape hatch. Returns true if the event was one of them. */
    apply(ev) {
      const S = D.S, g = D.H;
      switch (ev.type) {
        case 'board': D.unreadAdd('by_hand', g, D.manualFor || '(board)', 'the person corrected their board by hand' + (D.manualFor ? ' while resolving it' : '')); S.sync(); S.echoAll = true; try { g.reconcile(ev); S.sync(); } finally { S.echoAll = false; } D.T.run(); D.T.settle(); return true;
        case 'ai_card': case 'card': { const o = D.findAny(ev.key || (ev.card && ev.card.key)); D.unreadAdd('by_hand', g, D.manualFor || (o && o.def ? o.def.name : '(card)'), `the person changed ${o && o.def ? o.def.name : 'a card'} by hand${D.manualFor ? ' while resolving it' : ''}`); D.aiCard(ev, ev.type === 'card'); return true; }
        case 'set_life': D.unreadAdd('by_hand', g, D.manualFor || '(life)', 'the person set a life total by hand' + (D.manualFor ? ' while resolving it' : '')); D.setLife(ev); return true;
        case 'settings':
          if (ev.stops !== undefined) D.stops = normStops(ev.stops);
          if (ev.stop) { const w = ev.stop.whose === 'theirs' ? 'theirs' : 'mine', st = D.stops[w]; if (STOP_STEPS.includes(ev.stop.step)) { if (ev.stop.on === false) st.delete(ev.stop.step); else st.add(ev.stop.step); } }
          if (ev.ownStack !== undefined) c.ownStack = !!ev.ownStack;
          if (ev.autoPass !== undefined) c.autoPass = !!ev.autoPass;
          if (ev.respond === 'able' || ev.respond === 'stops') c.respond = ev.respond;
          // `main`: the person passed the turn itself (END TURN), so their own main phases go by too. A turn already
          // passed that way stays so: this event and the answer to the open question arrive in either order.
          if (ev.passUntil === 'end_of_turn') { const all = D.passing() && D.passMain; D.passUntil = D.turnId(); D.passMain = all || !!ev.main; }
          if (ev.passUntil === null) D.passUntil = null;
          return true;
        case 'concede': D.concede(); return true;
        default: return false;
      }
    },

    // ── the person's turn ────────────────────────────────────────────────────
    /** A main phase: the person's intents until they pass (to combat from main 1, to the end step from main 2) or attack. */
    mainPhase(g) {
      const T = D.T;
      D.drainEscapes();                                                  // (an END TURN still on its way in is read before the phase asks anything)
      if (D.passing() && D.passMain && !D.queue.length) return;          // "pass until end of turn" from a main phase covers the second one too
      for (let guard = 0; guard < 1000 && !g.over && !T.over && !g.eliminated; guard++) {
        const legal = L.legalActions(g);
        const ev = D.next(D.turnCtx(g, legal));
        if (!ev || ev.type === 'pass' || ev.type === 'done') { if (ev && (ev.until === 'end_of_turn' || ev.rest)) { D.passUntil = D.turnId(); D.passMain = true; } return; }
        if (ev.type === 'attack') {
          if (g.phase !== 'main1') { D.refuse('Combat is over this turn: attack from your first main phase', ev); continue; }
          D.pendingAttack = ev; return;
        }
        if (ev.type === 'concede') { D.concede(); return; }
        if (D.apply(ev)) continue;
        const r = D.intent(g, ev, legal);
        if (r && r.act) r.act.run();
      }
    },
    turnCtx(g, legal) {
      return { kind: 'turn', seat: D.human, round: D.T.round, phase: g.phase, legal: L.plain(legal), pool: g.you.pool.slice(), mana: g.available(),
        landsLeft: Math.max(0, g.landPlays() - g.you.landsPlayed), canAttack: g.phase === 'main1' && g.bf.some(o => !D.cantAttack(g, o)), manual: D.noteUnplayable(g), stops: D.stopsView() };
    },
    /**
     * One intent (play_land, cast, activate, tap_mana). Returns { act: { obj, info, run } } for a play that is legal now,
     * or null (refused with a reason, or applied in place: mana tapped).
     */
    intent(g, ev, legal) {
      const T = D.T;
      if (ev.type === 'tap_mana') {
        for (const r of [].concat(ev.cards || ev.card || [])) {
          // by name only: an untapped source of that name (the first one found may be tapped already)
          const byName = r && typeof r === 'object' && !r.key && !r.id && r.name ? g.sources().map(x => x.obj).find(x => x.zone === 'battlefield' && nameMatches(x, r.name)) : null;
          const o = byName || D.findOwn(g, r, ['battlefield']);
          const why = o ? L.tapForMana(g, o, ev.color, ev.ability) : `You don't control ${(r && r.name) || 'that'}`;
          if (why) D.refuse(why, ev);
        }
        T.run();
        return null;
      }
      const action = D.match(g, ev, legal);
      if (!action) { D.refuse(D.whyNot(g, ev), ev); return null; }
      const a = action._;
      if (action.type === 'play_land') return { act: { obj: a.obj, info: null, run: () => g.playLand(a.obj, a.back ? { back: true } : undefined) } };
      if (action.type === 'cast') return D.castIntent(g, ev, action);
      return D.activateIntent(g, ev, action);
    },
    /** The legal action an intent names: by id, else by card (key / table id / name) and mode or ability. */
    match(g, ev, legal) {
      const want = ev.type === 'play_land' ? 'play_land' : ev.type === 'cast' ? 'cast' : ev.type === 'activate' ? 'activate' : null;
      if (ev.id || ev.action) { const a = legal.find(x => x.id === (ev.id || ev.action)); if (a && (!want || a.type === want)) return a; if (ev.id && !ev.card) return null; }
      if (!want) return null;
      const r = ev.card || {};
      const same = x => (r.key && x.card.key === r.key) || (r.id != null && x._.obj && x._.obj.extId === String(r.id)) || (r.name && x._.obj && (nameMatches(x._.obj, r.name) || (x._.obj.def.backDef && nameMatches({ def: x._.obj.def.backDef }, r.name))));
      const cands = legal.filter(x => x.type === want && x._.obj && same(x));
      if (!cands.length) return null;
      if (want === 'cast') {
        if (ev.mode) return cands.find(x => x.mode === ev.mode) || null;
        // A named back face means that face; otherwise the plain cast first.
        const back = r.name && cands.find(x => (x.mode === 'back' || x.mode === 'command_back') && x._.obj.def.backDef && nameMatches({ def: x._.obj.def.backDef }, r.name) && !nameMatches({ def: x._.obj.def }, r.name));
        return back || cands.find(x => x.mode === 'hand' || x.mode === 'command') || cands[0];
      }
      if (want === 'activate') {
        if (ev.ability != null) return cands.find(x => String(x.ability) === String(ev.ability) || x.id.endsWith('#' + ev.ability)) || (ev.text ? cands.find(x => x.label.toLowerCase().includes(String(ev.text).toLowerCase())) : null) || null;
        if (ev.text) return cands.find(x => x.label.toLowerCase().includes(String(ev.text).toLowerCase())) || null;
        return cands[0];
      }
      if (want === 'play_land') return cands.find(x => !!x.back === !!ev.back) || cands[0];
      return cands[0];
    },
    /** The one-line reason a play is refused. */
    whyNot(g, ev) {
      const T = D.T, r = ev.card || {};
      const zones = ev.type === 'activate' ? ['battlefield', 'hand', 'graveyard'] : ['hand', 'command', 'graveyard', 'exile', 'library'];
      const o = D.findOwn(g, r, zones);
      const name = (o && o.def.name) || r.name || 'that card';
      if (!o || (o.zone === 'library' && !((g.rules().landsFromTop && g.you.library[0] === o) || g.topLand() === o))) return `You don't have ${name} where you could ${ev.type === 'play_land' ? 'play' : ev.type === 'activate' ? 'activate' : 'cast'} it`;
      if (ev.type === 'play_land') {
        if (!(o.def.isLand || (o.def.backDef && o.def.backDef.isLand))) return `${name} is not a land: cast it instead`;
        if (T.active !== g) return `You can play a land only on your own turn`;
        if (!L.sorceryTiming(g)) return `You can play a land only in a main phase with an empty stack`;
        if (g.landBanWhy && g.landBanWhy()) return g.landBanWhy();
        if (g.you.landsPlayed >= g.landPlays()) return `You have already played ${g.landPlays() === 1 ? 'a land' : g.landPlays() + ' lands'} this turn`;
        return `You can't play ${name} from your ${o.zone}`;
      }
      if (ev.type === 'cast') {
        const mode = ev.mode || (o.zone === 'command' ? 'command' : o.zone === 'graveyard' && g.hasFlashback(o) ? 'flashback' : o.zone === 'graveyard' && (o.def.alternative || []).some(a => a.name === 'escape') ? 'escape' : o.zone === 'graveyard' && o.def.harmonize ? 'harmonize' : o.zone === 'exile' ? 'exile' : 'hand');
        const why = L.whyNotCast(g, o, mode) || `${name} can't be cast right now`;
        // A card played without saying how: its other ways from hand (warp, emerge) are refused too, so say why for each.
        if (!ev.mode && o.zone === 'hand') {
          const alt = L.ALT_LIVE.filter(m => m !== 'alt' && L.altOf(o.def, m, g, o)).map(m => L.quietly(g, () => L.whyNotCast(g, o, m))).filter(Boolean);
          if (alt.length) return [why].concat(alt.map(t => t.replace(new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*'), ''))).join('; ');
        }
        return why;
      }
      if (ev.type === 'activate') {
        if (o.zone !== 'battlefield') return `${name} has no ability you can use from your ${o.zone} right now`;
        const recs = o.def.activated.concat(o.def.loyaltyAbilities);
        if (o.def.loyaltyAbilities.length && !L.sorceryTiming(g)) return `${name}'s loyalty abilities: only in your own main phase with an empty stack`;
        if (o.def.loyaltyAbilities.length && o.used && o.used.pw === g.turnKey) return `${name} has already used a loyalty ability this turn`;
        if (o.def.isVehicle) return o.crewedKey === g.turnKey ? `${name} is already crewed this turn` : `You don't have untapped creatures with power ${g.crewOf(o)} to crew ${name}`;
        const rec = ev.ability != null ? recs.find(x => String(x.idx) === String(ev.ability)) || recs[0] : recs[0];
        return rec ? L.whyNotAbility(g, o, rec) : `${name} has no activated ability`;
      }
      return `Unknown action "${ev.type}"`;
    },
    refuse(reason, ev) {
      D.refusals++;
      if (/^Engine can'?t|cannot be paid by the engine|not modelled/i.test(reason)) D.unreadAdd('unrepresentable', D.H, (ev && ev.card && ev.card.name) || reason.split(':')[0], reason);
      const S = D.S;
      S.sync();
      S.push({ type: 'refused', private: true, seat: D.human, intent: ev ? ev.type : null, card: ev && ev.card ? ev.card : null, weight: 0, text: reason });
      S.flush();
    },
    /** A cast intent, made ready: X, kicker, how to pay, and its pre-chosen targets / modes. */
    castIntent(g, ev, action) {
      const a = action._, obj = a.obj, def = (a.mode === 'back' || a.mode === 'command_back' || a.mode === 'disturb' || a.mode === 'mtmte') && obj.def.backDef ? obj.def.backDef : a.mode === 'bestow' && obj.def.bestowDef ? obj.def.bestowDef : a.mode === 'prototype' && obj.def.protoDef ? obj.def.protoDef
        : a.mode === 'fuse' && obj.def.fuseDef ? obj.def.fuseDef : a.mode === 'awaken' && obj.def.awakenDef ? obj.def.awakenDef : obj.def;
      let base = a.info;
      // Emerge: which creature is sacrificed (the cost is reduced by its mana value). Only those that leave it payable are offered.
      let sac = null;
      if (a.mode === 'offering') {   // c5 (702.48): which permanent of its quality is sacrificed (the cost less its mana cost)
        const fits = L.offerCands(g, obj).filter(o => L.quietly(g, () => L.altInfo(g, obj, 'offering', o)));
        if (!fits.length) { D.refuse(L.whyNotCast(g, obj, 'offering') || `${def.name}: nothing to sacrifice for its offering`, ev); return null; }
        const named = ev.sacrifice ? fits.find(o => D.refMatches(o, ev.sacrifice)) : null;
        sac = named || (fits.length === 1 ? fits[0] : D.choose({ what: 'sacrifice', purpose: 'offering', text: `${def.name}'s offering: sacrifice which? (its mana cost is reduced by that permanent's mana cost)`, cands: fits, min: 1, max: 1, dflt: base.sac && fits.includes(base.sac) ? [base.sac] : [fits[0]], source: obj })[0]) || fits[0];
        base = L.altInfo(g, obj, 'offering', sac);
        if (!base) { D.refuse(`${def.name}: an offering of ${sac.def.name} cannot be paid`, ev); return null; }
      }
      if (a.mode === 'emerge') {
        const fits = L.emergeCands(g, obj).filter(o => L.quietly(g, () => L.altInfo(g, obj, 'emerge', o)));
        if (!fits.length) { D.refuse(L.whyNotCast(g, obj, 'emerge') || `${def.name}: no creature to sacrifice for emerge`, ev); return null; }
        const named = ev.sacrifice ? fits.find(o => D.refMatches(o, ev.sacrifice)) : null;
        sac = named || (fits.length === 1 ? fits[0] : D.choose({ what: 'sacrifice', purpose: 'emerge', text: `Emerge ${def.name}: sacrifice which creature? (the emerge cost ${L.costText(L.altCost(L.altOf(obj.def, 'emerge')))} is reduced by its mana value)`, cands: fits, min: 1, max: 1, dflt: base.sac && fits.includes(base.sac) ? [base.sac] : [fits[0]], source: obj })[0]) || fits[0];
        base = L.altInfo(g, obj, 'emerge', sac);
        if (!base) { D.refuse(`${def.name}: emerge sacrificing ${sac.def.name} cannot be paid`, ev); return null; }
      }
      // A cost paid instead of the mana cost (the Flares, Force of Will, Daze): what pays each part, the person's pick
      // when there is a choice. Paid as the spell is cast (run), never skipped.
      let subst = null;
      if (a.mode === 'subst') {
        const sb = L.substOf(obj.def), used = new Set();
        subst = [];
        for (const part of sb.parts) {
          if (part.kind === 'life') continue;
          if (part.kind === 'reveal_hand') { subst.push({ part, objs: [obj] }); continue; }   // T326 (Land Grant: Game#cast shows the hand)
          const cands = L.substCands(g, obj, part).filter(o => !used.has(o));
          // T29: "have an opponent gain 3 life" (Invigorate): which opponent, the caster's choice
          if (part.kind === 'opp_gain' && part.each) { subst.push({ part, objs: cands }); continue; }
          if (part.kind === 'opp_gain' && cands.length) { const p = g.pilot.choosePlayerFor(g, cands, `gains ${part.life} life (${def.name}'s cost)`, { src: obj }); subst.push({ part, objs: [cands.includes(p) ? p : cands[0]] }); continue; }
          if (cands.length < part.n) { D.refuse(L.whyNotCast(g, obj, 'subst') || `${def.name}: you cannot ${part.text} now`, ev); return null; }
          // default: the least worth losing (tokens and lands aside, the smallest mana value)
          const dflt = cands.slice().sort((x, y) => (x.def.mv || 0) - (y.def.mv || 0)).slice(0, part.n);
          const what = { sacrifice: 'sacrifice', exile: 'exile', return: 'return', discard: 'discard', tap: 'tap' }[part.kind];
          const picks = cands.length === part.n ? cands : D.choose({ what, purpose: 'alternative_cost', text: `${def.name}: ${part.text} instead of its mana cost: which?`, cands, min: part.n, max: part.n, dflt, source: obj, private: part.kind === 'exile' || part.kind === 'discard' });
          const got = (picks || []).filter(o => cands.includes(o)).slice(0, part.n);
          for (const o of dflt) if (got.length < part.n && !got.includes(o)) got.push(o);
          for (const o of got) used.add(o);
          subst.push({ part, objs: got });
        }
      }
      const cost = cloneCost(base.cost);
      let x = base.x || 0;
      if (action.x) {
        const max = action.x.max;
        const min = action.x.min != null ? action.x.min : 1;
        const want = ev.x != null ? Math.max(min, Math.min(max, ev.x | 0)) : D.askNumber({ what: 'x', card: obj, text: `${def.name}: choose X (${min}–${max})`, min, max, dflt: max });
        cost.generic = Math.max(0, cost.generic - (max - want) * def.cost.x); x = want;
      }
      let kicked = false, kickedWith = null;
      const kcs = action.kicker && L.kickerCosts(def);
      if (kcs) {
        // two kicker costs (702.33b): each asked on its own, with the total it makes; castable's own kicks are taken off first
        for (const c of (base.kicks && base.kickedWith) || []) { const kc = parseCost(c); cost.generic -= kc.generic; for (const p of kc.pips) { const j = cost.pips.indexOf(p); if (j >= 0) cost.pips.splice(j, 1); } }
        kickedWith = [];
        const asks = Array.isArray(ev.kick) ? ev.kick : null;
        for (const c of kcs) {
          const kc = parseCost(c), with2 = cloneCost(cost);
          with2.generic += kc.generic; with2.pips.push(...kc.pips);
          obj.planKicks = 1;
          if (!L.payPlan(g, with2, obj)) continue;
          const yes = asks ? asks.includes(c) : ev.kick != null ? !!ev.kick : D.yesno({ what: 'kicker', card: obj, text: `Kick ${def.name} with its ${c} kicker?`, dflt: false });
          if (yes) { cost.generic = with2.generic; cost.pips = with2.pips; kickedWith.push(c); }
        }
        kicked = kickedWith.length > 0;
        obj.planKicks = kicked ? kickedWith.length : 0;
      } else if (action.kicker) {
        const kc = L.kickerCost(def);
        // castable already paid the kicker when the mana allowed (the AI's choice): start from the cost without it
        if (base.kicks && !base.kickX && kc) { cost.generic -= kc.generic; for (const p of kc.pips) { const j = cost.pips.indexOf(p); if (j >= 0) cost.pips.splice(j, 1); } }
        const with2 = cloneCost(cost);
        with2.generic += kc.generic; with2.pips.push(...kc.pips);
        obj.planKicks = 1;   // T157: mana spendable only on kicked spells pays for the kicked trial (Game spendOnly n.kicked)
        const kp = L.kickerParts(def);   // T326: a kicker of parts: only when they can be paid (Game#optPartsOk)
        if (L.payPlan(g, with2, obj) && (!kp || g.optPartsOk({ parts: kp.parts }, obj))) {
          kicked = ev.kick != null ? !!ev.kick : D.yesno({ what: 'kicker', card: obj, text: kp ? `Kick ${def.name}: ${kp.text}?` : `Kick ${def.name} for ${action.kicker} more?`, dflt: false });
          if (kicked) { cost.generic = with2.generic; cost.pips = with2.pips; }
        }
        obj.planKicks = kicked ? 1 : 0;
      }
      // Buyback, entwine, replicate (K2): optional costs, each asked with the total it makes (the person's seat starts from
      // the cost without them: castable leaves them to the person). The parts that are not mana are paid as it is cast
      // (Game#cast asks which permanents / cards).
      let optB = false, optE = false, optR = 0, optX = 0;
      if (a.mode !== 'free' && a.mode !== 'plot' && def.opt) {
        const partsText = sp => sp.parts.map(p => p.kind === 'life' ? `pay ${p.n} life` : p.kind === 'energy' ? `pay ${p.n} energy` : p.kind === 'sacrifice' ? `sacrifice ${p.n}` : p.kind === 'discard' ? `discard ${p.n}${p.random ? ' at random' : ''}` : p.kind === 'exile_perm' ? `exile ${p.n} you control` : `tap ${p.n}`).join(', ');
        const withOpt = (sp, k) => { const c = cloneCost(cost); for (let i = 0; i < k; i++) { c.generic += sp.mana.generic; c.pips.push(...sp.mana.pips); } return L.payPlan(g, c, obj) && g.optPartsOk(sp, obj, k) ? c : null; };
        const total = (c, sp, k) => `${L.costText(c)}${sp.parts.length ? ' and ' + partsText(sp) + (k > 1 ? ' ×' + k : '') : ''}`;
        const take = c => { cost.generic = c.generic; cost.pips = c.pips; };
        const bb = def.opt.buyback, c1 = bb && withOpt(bb, 1);
        if (c1) { optB = ev.buyback != null ? !!ev.buyback : D.yesno({ what: 'buyback', card: obj, text: `${def.name}: also pay its buyback cost (${bb.text})? It returns to your hand as it resolves. Total: ${total(c1, bb, 1)}`, dflt: false }); if (optB) take(c1); }
        const en = def.opt.entwine, c2 = en && g.entwineTargetsOk(obj) && withOpt(en, 1);
        if (c2) { optE = ev.entwine != null ? !!ev.entwine : D.yesno({ what: 'entwine', card: obj, text: `${def.name}: pay its entwine cost (${en.text}) to choose all modes? Total: ${total(c2, en, 1)}`, dflt: false }); if (optE) take(c2); }
        const rp = g.replicateSpec(obj);
        if (rp) {
          let max = 0; while (max < 20 && withOpt(rp, max + 1)) max++;
          if (max) {
            optR = ev.replicate != null ? Math.max(0, Math.min(max, ev.replicate | 0)) : D.askNumber({ what: 'replicate', card: obj, text: `${def.name}: pay its replicate cost (${rp.text}) how many times? Each time makes a copy of the spell (0–${max})`, min: 0, max, dflt: 0 });
            if (optR) take(withOpt(rp, optR));
          }
        }
        // Escalate (702.120a): how many modes beyond the first, each paying the escalate cost; which modes when they are chosen
        const es = def.opt.escalate, esE = es && RMODAL.escalates(def);
        if (es && esE) {
          let max = 0; while (max < esE.modes.options.length - 1 && withOpt(es, max + 1)) max++;
          if (max) {
            optX = ev.escalate != null ? Math.max(0, Math.min(max, ev.escalate | 0)) : D.askNumber({ what: 'escalate', card: obj, text: `${def.name}: how many modes beyond the first? Each one pays its escalate cost (${es.text}) (0–${max})`, min: 0, max, dflt: 0 });
            if (optX) take(withOpt(es, optX));
          }
        }
      }
      // Offspring (702.175a) and squad (702.157a), K7c: additional costs — asked also when it is cast without paying its mana
      // cost (601.2f). Offspring yes/no; squad how many times. Their parts other than mana are paid in Game#cast.
      let optO = false, optS = 0;
      const osp = g.optSpec({ def, zone: obj.zone, isCommander: obj.isCommander }, 'offspring');   // (T326: its own or a static's, Zinnia)
      if (osp || (def.opt && def.opt.squad)) {
        const withK = (sp, k) => { const c = cloneCost(cost); for (let i = 0; i < k; i++) { c.generic += sp.mana.generic; c.pips.push(...sp.mana.pips); } return L.payPlan(g, c, obj) && g.optPartsOk(sp, obj, k) ? c : null; };
        const os = osp, co = os && withK(os, 1);
        if (co) { optO = ev.offspring != null ? !!ev.offspring : D.yesno({ what: 'offspring', card: obj, text: `${def.name}: also pay its offspring cost (${os.text})? When it enters, you create a 1/1 token copy of it. Total: ${L.costText(co)}`, dflt: false }); if (optO) { cost.generic = co.generic; cost.pips = co.pips; } }
        const sq = def.opt && def.opt.squad;
        if (sq) {
          let max = 0; while (max < 20 && withK(sq, max + 1)) max++;
          if (max) {
            optS = ev.squad != null ? Math.max(0, Math.min(max, ev.squad | 0)) : D.askNumber({ what: 'squad', card: obj, text: `${def.name}: pay its squad cost (${sq.text}) how many times? Each time makes a token copy of it when it enters (0–${max})`, min: 0, max, dflt: 0 });
            if (optS) { const c = withK(sq, optS); cost.generic = c.generic; cost.pips = c.pips; }
          }
        }
      }
      // Bargain (702.166, K7): yes/no, then (Game#cast) which artifact, enchantment or token to sacrifice; "costs {N} less if
      // it's bargained" taken off the total shown.
      let optG = false, bargainPick = null;
      { const bgs = def.opt && def.opt.bargain;
        if (bgs && g.optPartsOk(bgs, obj)) {
          const c3 = cloneCost(cost); if (def.bargainCut) c3.generic = Math.max(0, c3.generic - def.bargainCut);
          optG = ev.bargain != null ? !!ev.bargain : D.yesno({ what: 'bargain', card: obj, text: `${def.name}: bargain — sacrifice an artifact, enchantment or token as you cast it?${def.bargainCut ? ` It then costs ${L.costText(c3)}.` : ''}`, dflt: false });
          if (optG) {
            const cands = F.select(g, bgs.parts[0].what, obj).filter(o => o !== obj);
            const pk = D.choose({ what: 'sacrifice', purpose: 'bargain', text: `${def.name} (bargain): sacrifice which artifact, enchantment or token?`, cands, min: 1, max: 1, dflt: cands.filter(o => o.isToken).slice(0, 1), source: obj });
            bargainPick = (pk || []).find(o => cands.includes(o)) || cands[0];
            cost.generic = c3.generic; cost.pips = c3.pips;
          }
        } }
      // Splice (702.47, K3): which cards in hand to reveal and splice onto it, each adding its splice cost (also when cast
      // without paying its mana cost). Only cards whose cost (with the others chosen) can be paid and whose targets are there.
      let splice = [];
      { const cands = g.spliceCands(obj, def);
        if (cands.length) {
          const fits = picks => { const c = cloneCost(cost); for (const o of picks) { c.generic += o.def.splice.cost.mana.generic; c.pips.push(...o.def.splice.cost.mana.pips); } return L.payPlan(g, c, obj) && g.optPartsOkAll(picks.map(o => o.def.splice.cost), obj) ? c : null; };
          const ok = cands.filter(o => fits([o]));
          if (ok.length) {
            let picks;
            if (ev.splice != null) {
              picks = [].concat(ev.splice).map(r => cands.find(o => D.refMatches(o, r))).filter(Boolean);
              if (picks.length !== [].concat(ev.splice).length) { D.refuse(`${def.name}: only cards in your hand with splice onto ${def.subLc.includes('arcane') ? 'Arcane or onto instant or sorcery' : 'instant or sorcery'} can be spliced onto it`, ev); return null; }
            } else picks = D.choose({ what: 'splice', text: `${def.name}: splice cards from your hand onto it? Each stays in your hand; its effects are added to the spell. ${ok.map(o => o.def.name + ' (' + o.def.splice.cost.text + ')').join(', ')}`, cands: ok, min: 0, max: ok.length, dflt: [], source: obj });
            picks = [...new Set(picks || [])];
            const c = fits(picks);
            if (picks.length && !c) { D.refuse(`${def.name}: the splice costs of ${picks.map(o => o.def.name).join(' and ')} cannot all be paid`, ev); return null; }
            if (c) { cost.generic = c.generic; cost.pips = c.pips; splice = picks; }
          }
        } }
      // Casualty N (702.153): sacrifice a creature with power N or greater as it is cast to copy it (or none).
      let casualty = null;
      const casu = g.casualtyOf(obj, def);   // printed or granted (T133)
      if (casu) {
        const cands = g.casualtyCands(obj, def);
        const n = casu.n;
        if (ev.casualty != null && ev.casualty !== false) {
          const named = g.bf.find(o => D.refMatches(o, ev.casualty));
          if (!named || !cands.includes(named)) { D.refuse(`${def.name}: casualty ${n} needs a creature you control with power ${n === 'X' ? '0' : n} or greater${named ? ` (${named.def.name} has power ${g.isCreature(named) ? g.chars(named).power : 'none'})` : ''}`, ev); return null; }
          casualty = named;
        } else if (ev.casualty == null && cands.length) {
          casualty = D.choose({ what: 'casualty', text: `${def.name}: casualty ${n} — sacrifice a creature with power ${n === 'X' ? 'X (the copy has starting loyalty X)' : n + ' or greater'} to copy this spell? (Choose none to cast it alone)`, cands, min: 0, max: 1, dflt: [], source: obj })[0] || null;
        }
      }
      // Conspire (702.78a, K8b): tap two untapped creatures you control sharing a color with it to copy it (or none). Intent
      // field `conspire`: [card, card], or false.
      let conspire = null;
      if (g.hasConspire(obj, def)) {   // printed or granted (T133)
        const cands = g.conspireCands(obj, def);
        if (Array.isArray(ev.conspire)) {
          const named = ev.conspire.map(r => cands.find(o => D.refMatches(o, r)) || null);
          if (named.length !== 2 || named.some(o => !o) || named[0] === named[1]) { D.refuse(`${def.name}: conspire taps two untapped creatures you control that share a color with it`, ev); return null; }
          conspire = named;
        } else if (ev.conspire == null && cands.length >= 2) {
          const pk = D.choose({ what: 'conspire', text: `${def.name} (conspire): tap two untapped creatures you control that share a color with it to copy it? (Choose none to cast it alone)`, cands, min: 0, max: 2, dflt: [], source: obj });
          conspire = pk && pk.length === 2 ? pk : null;
        }
      }
      // Spree: which modes, each adding its cost (the AI's picks are the default); at least one.
      let spree = base.spree || null;
      if (spree && a.mode !== 'free' && a.mode !== 'plot') {
        const m = def.abilities.flatMap(ab => ab.effects || []).find(e => e.op === 'modal' && e.modes && e.modes.options);
        const cs = m ? g.spreeCosts(def, m) : [];
        if (m && cs.every(Boolean)) {
          for (const i of spree.picks) { cost.generic -= cs[i].generic; for (const p of cs[i].pips) { const j = cost.pips.indexOf(p); if (j >= 0) cost.pips.splice(j, 1); } }
          const texts = m.modes.options.map((o, i) => `+ ${L.costText(cs[i])} — ${(o.map(z => z.text).filter(Boolean).join(' ') || o.map(z => z.op).join(' ')).trim()}`.slice(0, 140));
          const ok = picks => { const c = cloneCost(cost); for (const i of picks) { c.generic += cs[i].generic; c.pips.push(...cs[i].pips); } return L.payPlan(g, c, obj) ? c : null; };
          let picks = ev.modes ? [].concat(ev.modes).map(Number).filter(i => i >= 0 && i < cs.length) : null;
          const tier = def.keywords.has('tiered');   // tiered (702.183): exactly one mode
          if (tier && picks && picks.length !== 1) picks = null;
          if (!picks || !picks.length || !ok(picks)) picks = D.ask({ kind: 'modes', card: D.opt(obj), min: 1, max: tier ? 1 : cs.length, options: texts.map((text, index) => ({ index, text: tier ? text.replace(/^\+ /, '') : text })), default: { modes: spree.picks },
            text: tier ? `${def.name}: choose one mode (tiered: its cost is added)` : `${def.name}: choose one or more modes (each adds its cost)` }, ans => { const p = [...new Set([].concat((ans && ans.modes) || []).map(Number).filter(i => i >= 0 && i < cs.length))]; return p.length && (!tier || p.length === 1) && ok(p) ? p : spree.picks; });
          picks = [...new Set(picks)].sort((x, y) => x - y);
          const c2 = ok(picks) || ok(spree.picks);
          if (c2) { cost.generic = c2.generic; cost.pips = c2.pips; spree = { picks: ok(picks) ? picks : spree.picks, cost: null }; }
        }
      }
      // Strive: how many targets beyond the first (each costs more); the AI's count is the default.
      let strive = 0;
      { const sv = g.striveCost(def);
        if (sv && a.mode !== 'free' && a.mode !== 'plot') {
          for (let i = 0; i < (base.strive || 0); i++) { cost.generic -= sv.generic; for (const p of sv.pips) { const j = cost.pips.indexOf(p); if (j >= 0) cost.pips.splice(j, 1); } }
          const room = Math.max(0, g.striveCands(obj, true).length - 1);   // T277: every legal target, not the AI's own creatures only
          let m = 0; const trial = cloneCost(cost);
          while (m < room) { trial.generic += sv.generic; trial.pips.push(...sv.pips); if (!L.payPlan(g, trial, obj)) break; m++; }
          strive = !m ? 0 : ev.strive != null ? Math.max(0, Math.min(m, ev.strive | 0)) : D.askNumber({ what: 'strive', card: obj, text: `${def.name}: how many targets beyond the first? (${L.costText(sv)} more each, up to ${m})`, min: 0, max: m, dflt: Math.min(m, base.strive || 0) });
          for (let i = 0; i < strive; i++) { cost.generic += sv.generic; cost.pips.push(...sv.pips); }
        } }
      // Harmonize (702.180, K7b): tap up to one untapped creature you control; the total cost is reduced by generic mana equal
      // to its power (castable took off its own pick's: put back first). Intent field `harmonize`: a card, or false for none.
      let harmonizeTap = null, harmonizeCut = 0;
      if (a.mode === 'harmonize') {
        cost.generic += base.harmonizeCut || 0;
        const cands = g.harmonizeCands(obj);
        if (ev.harmonize != null && ev.harmonize !== false) {
          harmonizeTap = cands.find(o => D.refMatches(o, ev.harmonize)) || null;
          if (!harmonizeTap) { D.refuse(`${def.name}: harmonize taps an untapped creature you control`, ev); return null; }
        } else if (ev.harmonize == null && cands.length) {
          const best = cands.slice().sort((p, q) => g.chars(q).power - g.chars(p).power)[0];
          harmonizeTap = D.choose({ what: 'harmonize', text: `${def.name} (harmonize ${L.costText(cost)}): tap a creature you control to reduce the cost by its power? (Choose none to pay it all)`, cands, min: 0, max: 1, dflt: best && g.chars(best).power > 0 ? [best] : [], source: obj })[0] || null;
          if (harmonizeTap && !cands.includes(harmonizeTap)) harmonizeTap = null;
        }
        if (harmonizeTap) { harmonizeCut = Math.min(cost.generic, Math.max(0, g.chars(harmonizeTap).power)); cost.generic -= harmonizeCut; }
      }
      // Delve, improvise, convoke (702.66 / 702.126 / 702.51, P51b): the person picks the cards to exile and the artifacts and
      // creatures to tap (castable's picks are the default; put back first). Intent fields `delve` / `improvise` / `convoke`:
      // lists of cards. A convoking creature pays one coloured symbol of its colour when one is left, else {1}.
      let payDelve = base.delvePicks || null, payImp = base.improvised || [], payConv = (base.convoke || []).filter(o => !payImp.includes(o));
      const pk = base.payKw || {};
      if (pk.delve || pk.improvise || pk.convoke) {
        cost.generic += (base.delve || 0) + payImp.length + payConv.length - (base.convokePips || []).length;
        cost.pips = cost.pips.concat(base.convokePips || []);
        const pickList = (field, what, purpose, cands, max, dflt, text) => {
          if (!cands.length || max <= 0) return [];
          if (ev[field] != null) {
            const got = [].concat(ev[field]).map(r => cands.find(o => D.refMatches(o, r)));
            if (got.some(o => !o) || got.length > max) { D.refuse(`${def.name}: ${text.replace(/\?.*$/, '')} — not ${got.length > max ? 'that many' : 'those'}`, ev); return null; }
            return [...new Set(got)];
          }
          const r = D.choose({ what, purpose, text, cands, min: 0, max, dflt: dflt.filter(o => cands.includes(o)).slice(0, max), source: obj });
          return [...new Set((r || []).filter(o => cands.includes(o)))].slice(0, max);
        };
        if (pk.delve) {
          const cands = g.you.graveyard.filter(o => o !== obj);
          payDelve = pickList('delve', 'exile', 'delve', cands, Math.min(cost.generic, cands.length), payDelve || [], `${def.name} (delve): exile cards from your graveyard? Each pays {1} of ${L.costText(cost)}`);
          if (!payDelve) return null;
          cost.generic -= payDelve.length;
        }
        if (pk.improvise) {
          const cands = g.bf.filter(o => o.def.types.has('artifact') && !o.tapped && o !== harmonizeTap);
          payImp = pickList('improvise', 'tap', 'improvise', cands, Math.min(cost.generic, cands.length), payImp, `${def.name} (improvise): tap artifacts you control? Each pays {1} of ${L.costText(cost)}`);
          if (!payImp) return null;
          cost.generic -= payImp.length;
        }
        if (pk.convoke) {
          const cands = g.bf.filter(o => g.isCreature(o) && !o.tapped && !payImp.includes(o) && o !== harmonizeTap && o !== sac);
          payConv = pickList('convoke', 'tap', 'convoke', cands, Math.min(cands.length, cost.generic + cost.pips.length), payConv, `${def.name} (convoke): tap creatures you control? Each pays {1} or one mana of its colour of ${L.costText(cost)}`);
          if (!payConv) return null;
          for (const o of payConv) {
            const i = cost.pips.findIndex(p => String(p).split('').some(ch => (o.def.colors || []).includes(ch)));
            if (i >= 0) cost.pips.splice(i, 1);
            else if (cost.generic > 0) cost.generic--;
            else { D.refuse(`${def.name}: ${o.def.name} has nothing left to pay for convoke`, ev); return null; }
          }
        }
      }
      // "costs {N} less if it targets a tapped creature" (Game#spellCost targetIf): the cut is a choice; paid in full, any
      // creature may be its target
      let optFull = !!base.fullCost;
      if (!optFull && obj.targetIf && obj.targetIfCut && a.mode !== 'free') {
        const cf = cloneCost(cost); cf.generic += obj.targetIfCut.generic; cf.pips.push(...obj.targetIfCut.pips); if (obj.targetIfCut.life) cf.life = (cf.life || 0) + obj.targetIfCut.life;
        if (L.payPlan(g, cf, obj) && (!cf.life || g.you.life >= cf.life)) {
          const fullTxt = L.costText(cf) + (obj.targetIfCut.life ? ` and ${obj.targetIfCut.life} life` : '');
          const q = obj.targetIf && obj.targetIf.tax
            ? `${def.name}: pay the extra cost (${fullTxt}) so it may target what that cost protects? Otherwise it costs ${L.costText(cost)} and can't target it.`
            : `${def.name}: pay its full cost (${fullTxt}) so it may target any ${obj.targetIf && obj.targetIf.perm ? 'permanent' : 'creature'}? Otherwise it costs ${L.costText(cost)} and must target one that allows the reduction.`;
          optFull = ev.fullCost != null ? !!ev.fullCost : D.yesno({ what: 'full_cost', card: obj, text: q, dflt: false });
          if (optFull) { cost.generic = cf.generic; cost.pips = cf.pips; if (cf.life) cost.life = cf.life; }
        }
      }
      // T32: the Defilers' "you may pay 2 life" (Game#defilerOffers): castable took a cut only when the mana needed it; undo it, then
      // ask about each (ev.defiler: answers given up front)
      for (const of of base.defiler || []) { cost.pips.push(of.colour); cost.life = Math.max(0, (cost.life || 0) - of.life); if (!cost.life) delete cost.life; }
      if (a.mode !== 'free') for (const of of g.defilerOffers(obj)) {
        const i = g.constructor.pipFor(cost.pips, of.colour); if (i < 0) continue;
        const life = (cost.life || 0) + of.life;
        if (g.lifeFrozen() || g.you.life < life || (D.T && D.T.costBanWhy && D.T.costBanWhy(g, 'life'))) continue;
        const sym = '{' + of.colour + '}';
        const yes = ev.defiler != null ? !!ev.defiler : D.yesno({ what: 'defiler_life', card: obj, text: `${of.src.def.name}: pay ${of.life} life as an additional cost so ${def.name} costs ${sym} less?`, dflt: false });
        if (yes) { cost.pips.splice(i, 1); cost.life = life; }
      }
      const tappedForCost = new Set(payImp.concat(payConv));
      const exclude = sac || bargainPick || harmonizeTap || tappedForCost.size ? s => s.obj !== sac && s.obj !== bargainPick && s.obj !== harmonizeTap && !tappedForCost.has(s.obj) : null;
      const pm0 = obj.planMode; obj.planMode = a.mode || null;   // T342: the way it is cast, for spending restrictions that name it (Game spendOnly: disturb, foretelling)
      if ((cost.phy || []).length) { const c2 = D.askPhy(g, ev, obj, cost, exclude); if (!c2) { obj.planMode = pm0; return null; } Object.assign(cost, c2); }
      obj.planFaceDown = a.mode === 'facedown';   // T157: face-down-spell-only mana (Game spendOnly n.faceDown)
      const plan = D.planFrom(g, ev, cost, obj, exclude);
      obj.planFaceDown = false; obj.planMode = pm0;
      if (!plan) { D.refuse(`${def.name}: ${ev.tap ? 'the sources you named do not pay ' + L.costText(cost) : 'needs ' + L.costText(cost) + ' and that cannot be paid'}`, ev); return null; }
      { const mx = (subst || []).find(sp => sp.part && sp.part.mvX && sp.objs[0]); if (mx) x = mx.objs[0].def.mv || 0; }   // T326 (the Shoals): X is the exiled card's mana value
      const info = Object.assign({}, base, { cost, plan, x });
      delete info.sac; delete info.liveMode;
      if (a.mode === 'warp') info.liveMode = 'warp';   // K4: arms the end-step exile (Game#_resolve)
      if (action.kicker) { info.kicks = kicked ? (kickedWith ? kickedWith.length : 1) : 0; info.kickedWith = kickedWith && kickedWith.length ? kickedWith : undefined; }
      if (action.kicker) { const kp = L.kickerParts(def); info.kickParts = kicked && kp ? kp.parts : undefined; }   // T326: Game#cast pays a kicker of parts   // the sim's own kicker count ("for each time it was kicked")
      if (a.mode === 'harmonize') { info.harmonizeTap = harmonizeTap; info.harmonizeCut = harmonizeCut; }
      if (pk.delve || pk.improvise || pk.convoke) { info.delve = (payDelve || []).length; info.delvePicks = payDelve; info.improvised = payImp; info.convoke = payImp.concat(payConv); info.convokePips = []; }
      info.bargain = optG; info.bargainPick = bargainPick; info.buyback = optB; info.fullCost = optFull; info.entwine = optE; info.replicate = optR; info.escalate = optX; info.offspring = optO; info.squad = optS; info.splice = splice; info.casualty = casualty; info.conspire = conspire;
      if (spree) info.spree = spree;
      info.strive = strive;
      if (a.exileAfter) info.exileAfter = true;
      // A counterspell is aimed at a spell on the stack as it is cast.
      let aim = null;
      if (a.mode !== 'facedown' && a.mode !== 'foretell_exile' && a.mode !== 'plot_exile' && L.countersSpell(def)) {
        // (a counter's legal targets: its reading, spells and abilities it may counter — L.counterAims; a bounce: any spell)
        const legalAims = L.counterAims(def, D.T, g, obj);
        const spells = legalAims ? legalAims.map(it => (it.kind === 'spell' ? it : { obj: it.src, g: it.g, it, kind: 'ability' })) : D.T.stack.filter(it => it.kind === 'spell' && it.obj && it.obj.zone === 'stack');
        if (!spells.length) { D.refuse(`${def.name}: there is no ${legalAims ? 'spell or ability it can counter' : 'spell'} on the stack${legalAims ? '' : ' to ' + L.spellAimVerb(def)}`, ev); return null; }
        aim = D.chooseStack(spells, ev.targets, L.spellAimVerb(def) === 'counter' ? `${def.name}: counter which ${spells.some(x => x.kind === 'ability') ? 'spell or ability' : 'spell'}?` : `${def.name}: return which spell to its owner's hand?`);
        if (aim && aim.it && aim.kind === 'ability') aim = aim.it;
      } else if (a.mode !== 'facedown' && a.mode !== 'foretell_exile' && a.mode !== 'plot_exile' && L.countersAbility(def)) {
        const abil = L.stackAbilities(D.T, obj).map(it => ({ obj: it.src, g: it.g, it }));
        if (!abil.length) { D.refuse(`${def.name}: there is no ability on the stack to counter`, ev); return null; }
        const pick = D.chooseStack(abil, ev.targets, `${def.name}: counter which ability?`);
        aim = pick && pick.it;
      }
      const run = () => {
        if (a.mark) a.mark();
        obj.liveKicked = kicked; obj.liveKickedWith = kickedWith && kickedWith.length ? kickedWith.slice() : undefined;
        if (sac && sac.zone === 'battlefield' && a.mode === 'offering') { g.note(`offering: sacrifice ${sac.def.name} (${(sac.def.cost && sac.def.cost.raw) || 'no mana cost'})`); g.sacrifice(sac); }
        else if (sac && sac.zone === 'battlefield') { g.note(`emerge: sacrifice ${sac.def.name} (mana value ${sac.def.mv || 0})`); g.sacrifice(sac, { emerge: true }); obj.emergePending = sac; }   // (T326: Game#cast obj.emerged / sacrificedFor)
        // the cost paid instead of its mana cost (paid as it is cast: the cast resolves the priority round itself).
        // The spell is still in hand here, so the line names only what pays.
        for (const { part, objs } of subst || []) D.paySubst(g, obj, part, objs);
        if (a.mode === 'exile' && obj.warpedAt) obj.warpedAt = null;          // cast from exile after its warp: the permission is used
        D.pre = { targets: ev.targets || null, modes: ev.modes || null };
        try { HumanGame.prototype.cast.call(g, obj, info, { aim }); } finally { D.pre = null; }
        if (base.commanderBack) { g.you.commanderCasts++; obj.cmdCasts = (obj.cmdCasts || 0) + 1; if (g.stats.commanderTurn == null) g.stats.commanderTurn = g.turn; }
      };
      return { act: { obj, info: { liveAct: run }, run } };
    },
    /**
     * An AI seat at a live table also emerges, warps, exerts and picks its dungeon rooms (the batch sim does none of these),
     * each when its pilot says it is worth it (pilot.js emergeWanted / warpWanted / exertWanted / chooseDungeon / chooseRoom,
     * ablation keys emerge, warp, exert, venture). Everything is said on the table like any other play.
     */
    aiLive(g) {
      const pl = g.pilot;
      if (!pl || pl.aiLive) return;
      pl.aiLive = true;
      const mp = pl.mainPhase;
      pl.mainPhase = function (gg) { if (D.S && D.S.live && !gg.over && !gg.eliminated) D.aiAltCasts(gg); return mp.apply(this, arguments); };
      pl.venture = (gg, which, ctx) => DG.ventureLive(gg, which, ctx, { pickOne: spec => (spec.what === 'dungeon' ? pl.chooseDungeon(gg, spec.names, DG.MAPS) : pl.chooseRoom(gg, spec.rooms || [])) || 0 });
      // (exert: Game._exertGate asks the pilot, in the batch sim too)
    },
    /** The AI's emerge and warp casts, before its pilot plays the rest of its main phase. */
    aiAltCasts(g) {
      for (let guard = 0; guard < 4; guard++) {
        let did = false;
        for (const obj of g.you.hand.slice()) {
          if (g.over || obj.zone !== 'hand') continue;
          for (const mode of ['emerge', 'warp', 'offering']) {
            if (!L.altOf(obj.def, mode, g, obj) || !L.sorceryTiming(g)) continue;
            const info = L.quietly(g, () => L.altInfo(g, obj, mode));
            if (!info) continue;
            const want = mode === 'emerge' ? g.pilot.emergeWanted(g, obj, info.sac) : mode === 'offering' ? g.pilot.offeringWanted(g, obj, info.sac) : g.pilot.warpWanted(g, obj);
            if (!want) continue;
            const sac = info.sac;
            const cast = Object.assign({}, info); delete cast.sac; if (mode !== 'warp') delete cast.liveMode;   // (K4: warp's liveMode arms its end-step exile in Game#_resolve)
            if (sac && sac.zone === 'battlefield' && mode === 'offering') { g.note(`offering: sacrifice ${sac.def.name} (${(sac.def.cost && sac.def.cost.raw) || 'no mana cost'}) to cast ${obj.def.name}`); g.sacrifice(sac); }
            else if (sac && sac.zone === 'battlefield') { g.note(`emerge: sacrifice ${sac.def.name} (mana value ${sac.def.mv || 0}) to cast ${obj.def.name}`); g.sacrifice(sac, { emerge: true }); obj.emergePending = sac; }   // (T326: Game#cast obj.emerged / sacrificedFor)
            else if (mode === 'warp') g.note(`cast ${obj.def.name} for its warp cost`);
            g.cast(obj, cast); g.flush();
            did = true; break;
          }
          if (did) break;
        }
        if (!did) return;
      }
    },
    /** One part of a cost paid instead of the mana cost (life is in the cast's own cost). */
    paySubst(g, spell, part, objs) {
      if (part.kind === 'opp_gain') { for (const p of objs) if (p && p.game && !p.game.eliminated) { g.note(`${p.game.name} gains ${part.life} life instead of a mana cost being paid`); p.game.gainLife(part.life); } return; }
      for (const o of objs) {
        if (part.kind === 'sacrifice' && o.zone === 'battlefield') { g.note(`sacrifice ${o.def.name} instead of paying a mana cost`); g.sacrifice(o); }
        else if (part.kind === 'exile' && o.zone === 'hand') { g.note(`exile ${o.def.name} from hand instead of paying a mana cost`); g.move(o, 'exile'); }
      else if (part.kind === 'exile_gy' && o.zone === 'graveyard') { g.note(`exile ${o.def.name} from graveyard as part of a cost paid instead of the mana cost`); g.move(o, 'exile'); }   // T326 (Stalwart Valkyrie)
        else if (part.kind === 'return' && o.zone === 'battlefield') { g.note(`return ${o.def.name} to hand instead of paying a mana cost`); g.move(o, 'hand'); }
        else if (part.kind === 'discard' && o.zone === 'hand') { g.note(`discard ${o.def.name} instead of paying a mana cost`); g.discard(o); }
        else if (part.kind === 'tap' && o.zone === 'battlefield') { o.tapped = true; g.dirty(); if (g.tappedNow) g.tappedNow([o]); g.note(`tap ${o.def.name} instead of paying a mana cost`); }
      }
    },
    /** Warp: the permanent is exiled at the beginning of the next end step, and may be cast from exile on a later turn. */
    warp(g, obj) {
      const T = D.T, tok = (D.warpN = (D.warpN || 0) + 1);
      obj.warpTok = tok;
      g.note(`    ${obj.def.name} was cast for its warp cost: it is exiled at the beginning of the next end step`);
      (T.active || g).endStep.push(() => {
        if (obj.zone !== 'battlefield' || obj.warpTok !== tok || g.eliminated || !g.bf.includes(obj)) return;
        obj.warpTok = null;
        g.note(`${obj.def.name} is exiled (warp); it may be cast from exile on a later turn`);
        g.move(obj, 'exile');
        if (obj.zone === 'exile') obj.warpedAt = L.turnMark(g);      // (K4: no longer called: Game#_resolve arms warp for every seat)
      });
    },
    /**
     * Phyrexian mana (107.4f, 601.2h): the person pays each Phyrexian symbol with mana of its colour or 2 life. Asked when more
     * than one way pays (intent field `phyMana`: how many symbols are paid with mana). Returns the cost as paid, or null.
     */
    askPhy(g, ev, obj, cost, filter) {
      const n = (cost.phy || []).length;
      if (!n) return cost;
      const ways = [];
      for (let k = 0; k <= n; k++) { const c = phyWay(cost, k); if (c.life && c.life > g.you.life) continue; if (D.planFrom(g, ev, c, obj && (obj.zone === 'hand' || obj.zone === 'command' || obj.zone === 'graveyard' || obj.zone === 'exile') ? obj : { abilityOf: obj }, filter)) ways.push(k); }
      if (!ways.length) return null;
      const sym = cost.phy.map(p => '{' + p.split('').join('/') + '/P}').join('');
      let k;
      if (ev && ev.phyMana != null) k = ways.includes(ev.phyMana | 0) ? ev.phyMana | 0 : null;
      else if (ways.length === 1) k = ways[0];
      else if (n === 1) k = D.yesno({ what: 'phyrexian', card: obj, text: `${obj ? obj.def.name + ': p' : 'P'}ay ${sym} with {${cost.phy[0].split('').join('} or {')}} mana, or with 2 life (you have ${g.you.life})?`, dflt: false, yesWord: 'Mana', noWord: '2 life' }) ? 1 : 0;
      else k = D.askNumber({ what: 'phyrexian', card: obj, min: ways[0], max: ways[ways.length - 1], dflt: ways[0], text: `${obj ? obj.def.name + ': h' : 'H'}ow many of ${sym} do you pay with mana? (each other one costs 2 life; you have ${g.you.life})` });
      if (k == null || !ways.includes(k)) { D.refuse(`${obj ? obj.def.name : 'That'}: that way of paying ${sym} cannot be paid`, ev); return null; }
      return phyWay(cost, k);
    },
    /** How to pay: the sources the person named, else the plan that keeps their hand castable. Floating mana goes first either way. */
    planFrom(g, ev, cost, spendOn, filter) {
      if (ev && ev.tap && [].concat(ev.tap).length) {
        const ids = new Set([].concat(ev.tap).map(r => D.findOwn(g, typeof r === 'string' ? { key: r } : r, ['battlefield', 'hand'])).filter(Boolean).map(o => o.id));   // (P11b: a Spirit Guide in hand, named to pay)
        const named = s => ids.has(s.id) && (!filter || filter(s)); named.allowHand = true;
        return L.payPlan(g, cost, spendOn, named);
      }
      return L.payPlan(g, cost, spendOn, filter);
    },
    /** The creatures of the person's an Equipment's equip ability may target now (not the one it is already on). */
    equipHosts(g, obj, rec) {
      const att = (rec.a.effects || []).find(e => e.op === 'attach'), f = att && att.target && att.target.object;
      const RK = require('../sim/read/keyword'), q = RK.equipQualOf(obj.def, rec.a.text);   // P38c: its qualifier (rdKw.equip)
      return g.bf.filter(o => o !== obj && o !== obj.attachedTo && !!q && RK.equipHost(g, q, o)
        && L.quietly(g, () => { try { return !f || F.matches(g, Object.assign({}, f, { controller: null }), o, obj); } catch (_) { return true; } }));
    },
    activateIntent(g, ev, action) {
      const a = action._, obj = a.obj;
      let run;
      // (live 24 Dec, Ashnod's Altar): a mana ability that sacrifices a creature or artifact: mana now, no stack (605.3a)
      if (a.kind === 'sac_mana') { const why = L.tapForMana(g, obj, null, a.i); if (why) D.refuse(why, ev); D.T.run(); return null; }
      switch (a.kind) {
        case 'ability': {
          const rec = a.rec, info = Object.assign({}, a.info), c = rec.a.cost || {}, rd = RA.read(rec.a, obj.def);
          if (action.x) {
            const max = action.x.max;
            const lo = action.x.min != null ? action.x.min : 1;
            const want = ev.x != null ? Math.max(lo, Math.min(max, ev.x | 0)) : D.askNumber({ what: 'x', card: obj, text: `${obj.def.name}: choose X (${lo}–${max})${info.extra && info.extra.gyExile ? ', the number of cards exiled from your graveyard' : ''}`, min: lo, max, dflt: max });
            const xc = parseCost(c.mana).x || 0;
            info.cost = cloneCost(info.cost); info.x = want;
            // ("Spend only black mana on X": X is that colour's pips, read/activated.js rd.xColour)
            if (rd.xColour) { let k = (max - want) * xc; info.cost.pips = info.cost.pips.slice().reverse().filter(p => !(p === rd.xColour && k > 0 && k-- > 0)).reverse(); }
            else info.cost.generic -= (max - want) * xc;
            // (P11b) "Tap X untapped artifacts you control": X of them, the person picks which below
            if (info.extra && info.extra.tapX) { const all = info.extra.tapX.all; info.tapOther = want ? all.slice(0, want) : null; info.tapCands = want ? { n: want, cands: all } : null; }
            if (info.rc && rd.counter && rd.counter.x) info.rc = rd.counter.from ? g.counterPay(obj, rd.counter, want) || info.rc : { kind: info.rc.kind, n: want };   // "Remove X ki counters": X is what is removed
          }
          // Equip: the person chooses the creature as they activate it (its target), and pays that creature's cost
          // (Dragonfire Blade: {1} less for each of its colours).
          const ex = info.extra || {};
          if (rd.equip && (rec.a.effects || []).some(e => e.op === 'attach')) {
            const base = ex.equipBase || null, tapFilter = c.tap ? s => s.obj !== obj : null;
            const costFor = h => (base ? g.equipHostCost(base, rd, h, obj) : info.cost);
            const hosts = (ex.equipHosts || D.equipHosts(g, obj, rec)).filter(h => !!D.planFrom(g, ev, costFor(h), { abilityOf: obj, rec }, tapFilter));
            if (!hosts.length) { D.refuse(`${obj.def.name}: there is no creature of yours it can be attached to now`, ev); return null; }
            const named = ev.targets ? D.pickFrom(hosts, [].concat(ev.targets), 1)[0] : null;
            const dflt = ex.equipHost && hosts.includes(ex.equipHost) ? ex.equipHost : hosts[0];
            const host = named || (hosts.length === 1 ? hosts[0] : D.choose({ what: 'targets', purpose: 'attach', source: obj, cands: hosts, min: 1, max: 1, dflt: [dflt],
              text: `${obj.def.name}: equip which creature?${base ? (rd.cut && rd.cut.colours ? ' (it costs {1} less for each colour of that creature)' : ' (' + hosts.map(h => h.def.name + ' ' + L.costText(costFor(h))).join(', ') + ')') : ''}` })[0]) || dflt;
            info.cost = costFor(host);
            info.extra = Object.assign({}, ex, { equipHost: host });
          }
          // T188: an opponent's tax on what this ability targets (Kopala; Game#abilityTargetTax): pay it, or it may not target those
          if (info.extra && info.extra.abTax && info.extra.abTax.free) {
            const t = info.extra.abTax;
            const want = ev.fullCost != null ? !!ev.fullCost : D.yesno({ what: 'full_cost', card: obj, text: `${obj.def.name}: pay {${t.n}} more so its ability may target a permanent an opponent's card taxes? Otherwise it may not target one.`, dflt: false });
            if (want !== !!t.paid) { info.cost = cloneCost(info.cost); info.cost.generic += want ? t.n : -t.n; }
            info.extra = Object.assign({}, info.extra, { abTax: Object.assign({}, t, { paid: want }) });
          }
          // A creature tapped to pay ("Tap another creature you control": Station; "Tap two untapped Elves"): the person's pick.
          if (info.tapCands && info.tapCands.cands.length > info.tapCands.n) {
            const { n, cands } = info.tapCands, dflt = [].concat(info.tapOther || []);
            const named = ev.tapCreature ? D.pickFrom(cands, [].concat(ev.tapCreature), n) : [];
            const station = rd.station;
            const picks = named.length === n ? named : D.choose({ what: 'tap', purpose: 'cost', source: obj, cands, min: n, max: n, dflt,
              text: `${obj.def.name}: tap ${n === 1 ? 'which one' : 'which ' + n}${tapWords(rd, n)} to pay?${station ? ' (it gets charge counters equal to that creature\'s power)' : ''}` });
            info.tapOther = n === 1 ? picks[0] || dflt[0] : (picks.length === n ? picks : dflt);
            // T326 (Mossbridge Troll): a total-power cost: a pick short of that power keeps the default
            if (info.tapCands.power) { const pwr = [].concat(info.tapOther || []).reduce((t, o) => t + Math.max(0, (o.home || g).chars(o).power || 0), 0); if (pwr < info.tapCands.power) info.tapOther = dflt; }
          }
          // "Untap two tapped creatures you control" (Halo Fountain): the person picks which.
          if (info.extra && info.extra.untapCands && info.extra.untapCands.cands.length > info.extra.untapCands.n) {
            const { n, cands } = info.extra.untapCands, dflt = info.extra.untapOthers;
            const picks = D.choose({ what: 'untap', purpose: 'cost', source: obj, cands, min: n, max: n, dflt,
              text: `${obj.def.name}: untap ${n === 1 ? 'which tapped creature' : 'which ' + n + ' tapped creatures'} to pay?` });
            info.extra = Object.assign({}, info.extra, { untapOthers: picks.length === n ? picks : dflt });
          }
          if ((info.cost.phy || []).length) { const c2 = D.askPhy(g, ev, obj, info.cost, c.tap ? s => s.obj !== obj : null); if (!c2) return null; info.cost = c2; }
          const plan = D.planFrom(g, ev, info.cost, { abilityOf: obj, rec }, c.tap ? s => s.obj !== obj : null);
          if (!plan) { D.refuse(`${obj.def.name}: its ability needs ${L.costText(info.cost)}`, ev); return null; }
          info.plan = plan;
          run = () => { D.pre = { targets: ev.targets || null, modes: ev.modes || null }; try { g.activate(obj, rec, info); } finally { D.pre = null; } };
          break;
        }
        case 'loyalty': run = () => { D.pre = { targets: ev.targets || null, modes: ev.modes || null }; try { g.activateLoyalty(obj, a.rec); } finally { D.pre = null; } }; break;
        case 'crew': {
          const need = g.crewOf(obj);
          const cands = g.bf.filter(o => o !== obj && g.isCreature(o) && !o.tapped && g.chars(o).power > 0);
          const power = xs => xs.reduce((n, o) => n + Math.max(0, g.chars(o).power), 0);
          let crew = ev.crew ? [].concat(ev.crew).map(r => D.findOwn(g, typeof r === 'string' ? { key: r } : r, ['battlefield'])).filter(o => o && cands.includes(o)) : null;
          if (!crew || power(crew) < need) {
            const dflt = []; for (const o of cands.slice().sort((p, q) => g.chars(p).power - g.chars(q).power)) { if (power(dflt) >= need) break; dflt.push(o); }
            crew = D.choose({ what: 'crew', text: `Crew ${obj.def.name}: tap creatures with total power ${need} or more`, cands, min: 1, max: cands.length, dflt, source: obj });
            if (power(crew) < need) { D.refuse(`Crew ${need}: those creatures have power ${power(crew)}`, ev); return null; }
          }
          run = () => { if (g.crew(obj, crew)) g.flush(); };
          break;
        }
        case 'saddle': {   // K4: Saddle N (702.171a): the person picks the creatures to tap, as for crew
          const need = g.saddleOf(obj);
          const cands = g.bf.filter(o => o !== obj && g.isCreature(o) && !o.tapped && g.crewPower(o) > 0);
          const power = xs => xs.reduce((n, o) => n + g.crewPower(o), 0);
          let riders = ev.crew ? [].concat(ev.crew).map(r => D.findOwn(g, typeof r === 'string' ? { key: r } : r, ['battlefield'])).filter(o => o && cands.includes(o)) : null;
          if (!riders || power(riders) < need) {
            const dflt = []; for (const o of cands.slice().sort((p, q) => g.crewPower(p) - g.crewPower(q))) { if (power(dflt) >= need) break; dflt.push(o); }
            riders = D.choose({ what: 'saddle', text: `Saddle ${obj.def.name}: tap other creatures with total power ${need} or more`, cands, min: 1, max: cands.length, dflt, source: obj });
            if (power(riders) < need) { D.refuse(`Saddle ${need}: those creatures have power ${power(riders)}`, ev); return null; }
          }
          run = () => { if (g.saddle(obj, riders)) g.flush(); };
          break;
        }
        case 'prepared': run = () => g.castPrepared(obj, a.plan); break;
        case 'unlock': run = () => g.unlock(a.u); break;
        case 'hand': run = () => g.activateFromHand(obj, a.rec, a.info); break;
        case 'cycle': run = () => g.cycle(obj, a.cost, a.plan); break;
        case 'graveyard': run = () => g.activateFromGraveyard(obj, a.rec, a.info); break;
        case 'gykw': run = () => g.useGraveyardKeyword(a.opt); break;
        case 'faceup': {
          // turned face up (a special action: no stack); paid the way the person named, else the plan that keeps the hand castable
          const plan = D.planFrom(g, ev, a.opt.cost, { faceUpOf: a.opt.obj, kind: a.opt.kind });   // T157: face-up-only mana
          if (!plan) { D.refuse(`${a.opt.obj.faceDown ? a.opt.obj.faceDown.def.name : obj.def.name}: turning it face up needs ${L.costText(a.opt.cost)}`, ev); return null; }
          run = () => g.payFaceUp(Object.assign({}, a.opt, { plan }));
          break;
        }
        default: return null;
      }
      return { act: { obj, info: { liveAct: run }, run } };
    },

    // ── priority ─────────────────────────────────────────────────────────────
    /**
     * The person has priority (table.js `run`). They are asked only where they could act: a spell or ability on the
     * stack, or a step of any player's turn with an empty stack — and only if they hold something they could do now.
     * Returns an action for the table to put on the stack, or null to pass.
     */
    priority(g, v) {
      const T = D.T;
      D.drainEscapes();
      if (g.eliminated || T.over) return null;
      // An intent the table sent unasked (the person grabbed priority): take it now.
      const qi = D.queue.findIndex(e => e.type === 'cast' || e.type === 'activate' || e.type === 'tap_mana');
      if (qi >= 0) {
        const [ev] = D.queue.splice(qi, 1);
        const r = D.intent(g, ev, L.legalActions(g, { instantOnly: true }));
        if (r && r.act) return { obj: r.act.obj, info: r.act.info };
      }
      if (c.respond === 'never') return null;
      const top = v.top;
      let window;
      if (top) {
        if (top.liveOffered) return null;
        top.liveOffered = true;
        if (c.respond === 'stops') { D.count('priority_auto'); return null; }   // auto-pass: they act by doing it (the queue above)
        if (top.g === g && !c.ownStack) return null;
        if (D.passing()) return null;
        const sig = top.trigger ? (top.g.seat + ':' + (top.src && top.src.def ? top.src.def.name : top.label)) : null;
        if (sig && c.autoPass && D.passedTrig.get(sig) === D.turnId()) { D.count('priority_autopass'); return null; }
        window = { reason: 'stack', sig };
      } else {
        const step = v.step;
        if (!v.active) return null;
        const forced = D.stopOn(v.active, step);
        if (!STEP_WINDOWS.includes(step) && !forced) return null;
        if (c.respond === 'stops' && !forced) { D.count('priority_auto'); return null; }
        if ((step === 'main1' || step === 'main2') && v.active === g) return null;     // their own main phase: the turn prompt is the stop
        const key = D.turnId() + ':' + step + ':' + (v.active.combat ? v.active.combat.index : '');
        if (D.seenSteps.has(key)) return null;
        D.seenSteps.add(key);
        if (D.passing()) return null;
        if (step === 'attackers' && !(v.active.combat && v.active.combat.attackers.length) && !forced) return null;
        window = { reason: 'step', step, forced };
      }
      for (let guard = 0; guard < 50 && !T.over; guard++) {
        const legal = L.legalActions(g, { instantOnly: true });
        if (!legal.length && !window.forced) { D.count('priority_skip'); return null; }        // nothing they could do: passed for them, unseen
        // a land's own ability (a fetch land, a utility land) does not open a window by itself, or a deck with fetch
        // lands would stop at every step; it is there in any window that opens, and a stop opens one
        if (guard === 0 && !window.forced && legal.every(a => a.type === 'activate' && a._ && a._.obj && a._.obj.def.isLand)) { D.count('priority_skip'); return null; }
        const ans = D.ask(D.priorityPrompt(g, v, window, legal));
        const ev = D.normalizeAnswer(ans);
        if (!ev || ev.type === 'pass') {
          if (ev && (ev.until === 'end_of_turn' || ev.rest)) { const all = D.passing() && D.passMain; D.passUntil = D.turnId(); D.passMain = all; }   // from a window: their own main phases are still theirs (unless they ended the turn itself)
          if (window.sig) D.passedTrig.set(window.sig, D.turnId());
          return null;
        }
        if (ev.type === 'wait') {
          // The old "respond: true" answer: the table sends the intent next.
          for (let k = 0; k < 100 && !T.over; k++) {
            const e2 = D.next({ kind: 'priority', seat: D.human, round: T.round, step: v.step, legal: L.plain(legal) });
            if (!e2 || e2.type === 'done' || e2.type === 'pass') return null;
            if (D.apply(e2)) continue;
            const r = D.intent(g, e2, L.legalActions(g, { instantOnly: true }));
            if (r && r.act) return { obj: r.act.obj, info: r.act.info };
          }
          return null;
        }
        if (D.apply(ev)) continue;
        if (ev.type === 'concede') { D.concede(); return null; }
        if (ev.type === 'attack' || ev.type === 'play_land' && T.active !== g) { D.refuse(ev.type === 'attack' ? 'You declare attackers in your own combat (say "attack" in your first main phase)' : 'You can play a land only on your own turn', ev); continue; }
        const r = D.intent(g, ev, legal);
        if (r && r.act) return { obj: r.act.obj, info: r.act.info };
      }
      return null;
    },
    /** A priority answer as an intent: { type: 'pass' } | an intent | { type: 'wait' } (old "respond: true"). */
    normalizeAnswer(ans) {
      if (!ans || ans.default) return { type: 'pass' };
      if (ans.type) return ans;
      if (ans.action) return { type: ans.action.startsWith('land:') ? 'play_land' : ans.action.startsWith('cast:') ? 'cast' : 'activate', id: ans.action };
      if (ans.cast) return Object.assign({ type: 'cast' }, ans.cast);
      if (ans.respond === true) return { type: 'wait' };
      return { type: 'pass', rest: !!ans.rest };
    },
    priorityPrompt(g, v, window, legal) {
      const T = D.T, S = D.S, top = v.top;
      const stack = T.stack.slice().reverse().map(it => D.stackInfo(it));
      let text;
      if (window.reason === 'stack') {
        const si = D.stackInfo(top);
        const who = top.g === g ? 'Your' : S.whose(top.g.seat).replace(/^./, ch => ch.toUpperCase());
        text = `${who} ${si.label}${si.targets.length ? ' targeting ' + si.targets.map(t => t.label).join(', ') : ''} is on the stack. You have priority.`;
      } else {
        const a = v.active;
        text = `${a === g ? 'Your' : S.whose(a.seat).replace(/^./, ch => ch.toUpperCase())} ${STEP_NAME[window.step]}${window.step === 'attackers' && a.combat ? ': ' + D.attackSummary(a) : ''}. You have priority.`;
      }
      const p = { kind: 'priority', reason: window.reason, step: v.step, forced: !!window.forced, active: v.active ? v.active.seat : null, stack, legal: L.plain(legal), pool: g.you.pool.slice(), stops: D.stopsView(), default: { type: 'pass' }, text };
      if (window.reason === 'stack') { const si = stack[0]; p.item = si.kind; p.source = si.seat; p.card = si.card; p.targets = si.targets.map(t => ({ key: t.key, name: t.name })); }
      if (v.step === 'attackers' && v.active && v.active.combat) p.attackers = D.attackList(v.active);
      return p;
    },
    stackInfo(it) {
      const src = it.kind === 'spell' ? it.obj : it.src && it.src.def ? it.src : null;
      const targets = [];
      if (it.ctx && it.ctx.picked) for (const xs of it.ctx.picked.values()) for (const x of xs) {
        const o = x.kind ? x.obj : x;
        if (!o || !o.def || targets.some(t => t.key === keyOf(o))) continue;
        targets.push({ key: keyOf(o), name: o.def.name, label: (o.home === D.H ? 'your ' : o.home && o.home !== it.g ? D.S.whose(o.home.seat) + ' ' : '') + o.def.name });
      }
      if (it.ctx) for (const m of [it.ctx.anyPick, it.ctx.tpPick]) if (m) for (const p of m.values()) {
        const h = p && (p.opp ? p.opp.game : p.self ? it.g : null);
        if (h && !targets.some(t => t.key === 'player:' + h.seat)) targets.push({ key: 'player:' + h.seat, name: h.name, label: h === D.H ? 'you' : D.S.who(h.seat) });
      }
      const kind = it.kind === 'spell' ? 'spell' : it.trigger ? 'trigger' : 'ability';
      const name = src ? src.def.name : String(it.label || 'an ability');
      return { kind, seat: it.g.seat, card: src ? D.ref(src) : null, label: kind === 'spell' ? name : kind === 'trigger' ? name + ' trigger' : name + ' ability', targets };
    },

    // ── combat ───────────────────────────────────────────────────────────────
    cantAttack(g, o) { return g.cantAttackWhy(o); },   // the plain reason (Game#cantAttackWhy), or null
    defenders(g) {
      const out = [];
      for (const p of g.livingOpps()) {
        out.push({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life, tax: D.T.attackTax(g, p.game), _: { opp: p } });
        for (const w of p.game.bf) if (w.def.types.has('planeswalker') && p.game.attackable(w)) out.push({ key: keyOf(w), kind: 'planeswalker', seat: p.game.seat, name: w.def.name, loyalty: w.counters.loyalty, tax: D.T.attackTax(g, p.game), _: { opp: p, walker: w } });
      }
      // T113 (310.8b): a battle another player protects; its protector is the defending player (506.2) and may block
      if (g.battlesToAttack) for (const { b, p } of g.battlesToAttack()) out.push({ key: keyOf(b), kind: 'battle', seat: p.game.seat, controller: b.home ? b.home.seat : null, name: b.def.name, defense: b.counters.defense, tax: 0, _: { opp: p, walker: b } });
      return out;
    },
    /** Declare attackers (from an `attack` intent, else an `attackers` prompt). Sets the engine's attack plan. */
    declareAttackers(g) {
      g.attackPlan = new Map(); g.walkerPlan = new Map();
      let ev = D.pendingAttack; D.pendingAttack = null;
      if (ev && !ev.attacks && !ev.attackers) ev = null;              // "attack" with nothing named: ask whom with what
      const able = g.bf.filter(o => !D.cantAttack(g, o));
      if (!able.length || g.over) return [];
      if (!ev && D.passing() && D.passMain) return [];
      const defs = D.defenders(g);
      if (!defs.length) return [];
      const plainDefs = defs.map(d => { const o = Object.assign({}, d); delete o._; return o; });
      D.stepOp(g, 'attackers');                                       // the step is shown before the person is asked
      let error = null;
      for (let tries = 0; tries < 4; tries++) {
        if (!ev) {
          const sugg = D.suggestAttack(g);
          const ans = D.ask({ kind: 'attackers', attackers: able.map(o => D.opt(o)), defenders: plainDefs, suggested: sugg, error, default: { attacks: [] },
            text: `Declare attackers${error ? ' — ' + error : ''}. Attack whom with what? (default: no attack)` });
          ev = ans && !ans.default ? ans : { attacks: [] };
        }
        const list = ev.attacks || (ev.attackers || []).map(x => ({ card: x.card, target: x.target != null ? x.target : x.seat != null ? 'player:' + x.seat : null }));
        const picks = new Map(), errs = [];
        for (const x of list) {
          const o = D.findOwn(g, typeof x.card === 'string' ? { key: x.card } : x.card || {}, ['battlefield'], [...picks.keys()]);
          if (!o) { errs.push(`you don't control ${(x.card && x.card.name) || x.card}`); continue; }
          const why = D.cantAttack(g, o);
          if (why) { errs.push(`${o.def.name} can't attack (${why})`); continue; }
          const t = x.target, tk = typeof t === 'number' ? 'player:' + t : typeof t === 'string' ? (/^\d+$/.test(t) ? 'player:' + t : t) : t && t.key ? t.key : t && t.seat != null ? 'player:' + t.seat : null;
          const d = tk ? defs.find(y => y.key === tk || (y.kind === 'player' && tk === 'player:' + y.seat)) || defs.find(y => y.name.toLowerCase() === String(tk).toLowerCase()) : defs.length === 1 || defs.filter(y => y.kind === 'player').length === 1 ? defs.find(y => y.kind === 'player') : null;
          if (!d) { errs.push(`${o.def.name}: attack whom? (${tk || 'no target'} is not a player, planeswalker or battle you can attack)`); continue; }
          if (d._.opp && !g.mayAttackAt(o, d._.opp, d._.walker)) {
            const cw = g.cardAttackWhy(o, d._.opp) || (g.lockAttackWhy ? g.lockAttackWhy(o, d._.opp, d._.walker) : '');   // P44d: its printed rule (atkCard); P54h: a "can't attack you" lock
            errs.push(cw ? `${o.def.name} can't attack ${d._.opp.name || d.name || 'that player'} (${cw})` : o.vowAgainst ? `${o.def.name} can't attack ${d._.opp.name || 'that player'} while it has a ${o.vowAgainst.counter} counter` : `${o.def.name} can't attack ${d._.opp.name || d.name || 'that player'}`);
            continue;
          }
          picks.set(o, d);
        }
        if (picks.size > 1 && D.T.locked(g, 'one_attacker')) errs.push(`only one creature can attack each combat (${D.T.locked(g, 'one_attacker')[0].o.def.name})`);
        // P54g: "attacks that player / you this combat if able" (Game#attackAtNow): at that player, not another (508.1d)
        for (const [o, d] of picks) { const at = g.attackAtNow ? g.attackAtNow(o) : null; if (at && (!d._.opp || d._.opp.game !== at.game || d._.walker)) errs.push(`${o.def.name} must attack ${at.name || at.game.name} this ${o.attackAt.combat != null ? 'combat' : 'turn'} if able (${o.attackAt.by})`); }
        // P54g: "No more than N creatures can attack [you] each combat" (Table#attackCapWhy, the card's words)
        const capPlan = new Map([...picks].map(([o, d]) => [o, d._.opp])), capWk = new Map([...picks].filter(([o, d]) => d._.walker).map(([o, d]) => [o, d._.walker])), capW = D.T.attackCapWhy ? D.T.attackCapWhy(g, capPlan, capWk) : '';
        if (capW) errs.push(capW);
        // A creature that must attack this combat and can (goad, "attacks each combat if able"; 508.1d) must be in the declaration.
        for (const o of able) if (!picks.has(o) && g.mustAttackNow(o) && !(picks.size && D.T.locked(g, 'one_attacker')) && !(D.T.attackCapWhy && D.T.attackCapWhy(g, new Map([...capPlan, [o, null]]), capWk))) errs.push(`${o.def.name} must attack this combat if able`);
        // P44d: "can't attack alone", "unless at least two other creatures attack" … (Game#attackAllBad, 508.1c); Ekundu Cyclops
        { const bad = picks.size ? g.attackAllBad([...picks.keys()]) : null; if (bad) errs.push(bad.why); }
        if (picks.size) for (const o of able) if (!picks.has(o) && g.cardMust(o).some(x => x.ifOther) && !(D.T.locked(g, 'one_attacker'))) errs.push(`${o.def.name} must attack: a creature you control attacks`);
        if (errs.length && tries < 3) { error = errs.join('; '); D.refuse('Attack: ' + error, { type: 'attack' }); ev = null; continue; }
        for (const [o, d] of picks) { g.attackPlan.set(o, d._.opp); if (d._.walker) g.walkerPlan.set(o, d._.walker); }
        // "You may exert it as it attacks": named with the declaration (`exert: [card…]`), else asked once taxes are paid.
        D.exertWanted = ev.exert != null ? new Set([...picks.keys()].filter(o => [].concat(ev.exert).some(t => D.refMatches(o, typeof t === 'object' && t && t.card ? t.card : t)))) : null;
        return [...picks.keys()];
      }
      return [];
    },
    /** What the AI pilot would attack with (a suggestion shown with the prompt, never applied for them). */
    suggestAttack(g) {
      const ap = g.attackPlan, wp = g.walkerPlan;
      try {
        const atts = D.pilot.ai.chooseAttackers(g);
        return atts.filter(o => g.attackPlan && g.attackPlan.get(o)).map(o => ({ card: keyOf(o), target: g.walkerPlan && g.walkerPlan.get(o) ? keyOf(g.walkerPlan.get(o)) : 'player:' + g.attackPlan.get(o).game.seat }));
      } catch (_) { return []; } finally { g.attackPlan = ap; g.walkerPlan = wp; }
    },
    /** Attack taxes (Propaganda, Ghostly Prison): asked per attacker, paid only if the person says so. */
    payAttackTax(g, attackers) {
      const out = [], T = D.T;
      for (const a of attackers) {
        const bw = g.walkerPlan && g.walkerPlan.get(a), p = g.attackPlan && g.attackPlan.get(a), n = p && !(bw && bw.def.types.has('battle')) ? T.attackTax(g, p.game) : 0;   // T113: not at a battle
        // T155: the creature's own "can't attack unless you pay {N}" (read/restriction.js selfTaxOf): asked like a tax
        const self = p ? require('../sim/read/restriction').selfTaxOf(a.def, 'atk', a) : 0;
        if (!n && self) {
          const plan = L.payPlan(g, { generic: self, pips: [] }, null, s => s.obj !== a);
          const yes = plan && D.yesno({ what: 'attack_tax', card: a, kind: 'pay', amount: self, text: `${a.def.name} attacking: pay {${self}}? (no: it stays home)`, dflt: false });
          if (!yes) { g.note(`  ${a.def.name} does not attack: {${self}} not paid`); g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; }
          g.pay(plan); g.note(`  pay {${self}} for ${a.def.name} to attack`); out.push(a); continue;
        }
        if (!n) { out.push(a); continue; }
        // T34: a Phyrexian tax (Norn's Annex {W/P}): each pip {W} or 2 life, the person's choice (107.4f)
        const full = T.attackTaxCost(g, p.game); if (self) { full.generic = (full.generic || 0) + self; full.raw = '{' + self + '}' + (full.raw || ''); }
        const nP = (full.phy || []).length, phy = require('../sim/mana').phyWay;
        const ways = []; for (let k = 0; k <= nP; k++) { const c = phy(full, k); if (c.life && c.life >= g.you.life) continue; if (L.payPlan(g, c, null, s => s.obj !== a)) ways.push(k); }
        const who = D.S.who(p.game.seat), txt = full.raw.replace(/\{(\w)\/P\}/g, '{$1/P}');
        if (!ways.length) { g.note(`  can't pay ${txt} for ${a.def.name} to attack ${p.game.name}`); g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; }
        const yes = D.yesno({ what: 'attack_tax', card: a, kind: 'pay', amount: n, text: `${a.def.name} attacking ${who}: pay ${txt}? (no: it stays home)`, dflt: false });
        if (!yes) { g.attackPlan.delete(a); if (g.walkerPlan) g.walkerPlan.delete(a); continue; }
        const kMana = ways.length === 1 ? ways[0] : D.askNumber({ what: 'phyrexian', card: a, text: `${a.def.name}: how many Phyrexian symbols do you pay with mana (the rest 2 life each)?`, min: Math.min(...ways), max: Math.max(...ways), dflt: Math.max(...ways) });
        const cost = phy(full, ways.includes(kMana) ? kMana : ways[0]), plan = L.payPlan(g, cost, null, s => s.obj !== a);
        g.pay(plan);
        if (cost.life) g.loseLife(cost.life, { pay: true });
        g.note(`  pay ${cost.generic ? '{' + cost.generic + '}' : ''}${cost.pips.map(c => '{' + c + '}').join('')}${cost.life ? ' and ' + cost.life + ' life' : ''} for ${a.def.name} to attack ${p.game.name}`);
        out.push(a);
      }
      D.exertStep(g, out);
      return out;
    },
    /**
     * "You may exert this creature as it attacks. When you do, …" (rule 701.39): for each attacker that has it, the
     * person says whether to exert it (named with the declaration, else a yes / no each, default no). An exerted
     * creature won't untap during their next untap step; its "when you do" trigger fires (human.js exertGate).
     */
    exertStep(g, attackers) {
      const wanted = D.exertWanted; D.exertWanted = null;
      for (const a of attackers) {
        const opt = exertOption(g, a);
        if (!opt) continue;
        const yes = wanted ? wanted.has(a) : D.yesno({ what: 'exert', card: a, text: `Exert ${a.def.name} as it attacks?${opt.does ? ' When you do: ' + opt.does + '.' : ''} (It won't untap during your next untap step.)`, dflt: false, yesWord: 'Exert', noWord: "Don't exert" });
        if (!yes) continue;
        a.frozen = true; a.exerted = true; a.exertedKey = g.turnKey; a.exertNow = g.turnKey + ':' + (g.combat ? g.combat.index : 0);
        g.note(`    ${a.def.name} is exerted`);
        g.dirty();
      }
    },
    /** Blocks, as the defending player: a matrix of what may block what; an illegal declaration is refused and asked again. */
    declareBlocks(g, attackers, info) {
      const ag = info.attacker, T = info.table, out = new Map();
      const cands = g.bf.filter(o => g.isCreature(o) && g.blockReady(o));   // (T326: tapped ones too under Masako: Game#blockReady)
      const legal = {};
      for (const a of attackers) legal[keyOf(a)] = cands.filter(b => T.canBlock(g, b, ag, a)).map(keyOf);
      if (!Object.values(legal).some(xs => xs.length)) return out;                   // nothing can block: no question
      // why each creature that can't block an attacker can't (shown when the person picks it), and who has menace
      const why = {};
      for (const a of attackers) for (const b of cands) if (!legal[keyOf(a)].includes(keyOf(b))) (why[keyOf(a)] = why[keyOf(a)] || {})[keyOf(b)] = `${b.def.name} can't block ${a.def.name}${D.blockReason(g, b, ag, a) || ''}`;
      let suggested = [];
      try { suggested = [...D.pilot.ai.chooseBlocks(g, attackers, info)].map(([a, bs]) => ({ attacker: keyOf(a), blockers: bs.map(keyOf) })); } catch (_) { suggested = []; }
      const one = !!T.locked(g, 'one_blocker');
      let error = null;
      for (let tries = 0; tries < 4; tries++) {
        const ans = D.ask({ kind: 'blocks', source: ag.seat, attackers: attackers.map(a => Object.assign(D.opt(a), { from: ag.seat, target: D.attackTarget(ag, a), menace: ag.hasKw(a, 'menace') })),
          blockers: cands.map(o => D.opt(o)), legal, why, menace: attackers.filter(a => ag.hasKw(a, 'menace')).map(keyOf), suggested, error, default: { blocks: [] },
          blockTax: T.blockTax(g) || undefined,
          text: `${info.chooser ? 'You choose how ' + D.S.who(g.seat) + ' blocks (Odric). ' : ''}${D.S.who(ag.seat)} attacks ${info.chooser ? D.S.who(g.seat) : 'you'} with ${attackers.map(a => { const ch = ag.chars(a); return `${a.def.name} ${ch.power}/${ch.toughness}`; }).join(', ')}. Declare blockers${T.blockTax(g) ? ` (each blocker costs {${T.blockTax(g)}})` : ''}${error ? ' — ' + error : ''}.` });
        if (!ans || ans.default) return out;
        const errs = [], used = new Map(), plan = new Map();          // used: attackers each creature blocks (Table#blockCap)
        for (const b of ans.blocks || []) {
          const ak = typeof b.attacker === 'string' ? b.attacker : b.attacker && b.attacker.key;
          const a = attackers.find(x => keyOf(x) === ak || (b.attacker && (x.extId === String(b.attacker.id || b.attacker) || nameMatches(x, b.attacker.name || b.attacker))));
          if (!a) { errs.push(`no attacker ${ak || JSON.stringify(b.attacker)}`); continue; }
          const bl = [];
          for (const r of [].concat(b.blockers || b.blocker || [])) {
            const rr = typeof r === 'string' ? r : (r.key || r.id || r.name);
            const o = cands.find(x => (used.get(x) || 0) < T.blockCap(g, x) && (keyOf(x) === rr || x.extId === String(rr) || nameMatches(x, rr))) || g.bf.find(x => keyOf(x) === rr || nameMatches(x, rr));
            if (!o) { errs.push(`you have no untapped creature ${rr}`); continue; }
            const cap = T.blockCap(g, o);
            if (bl.includes(o)) continue;
            if ((used.get(o) || 0) >= cap) { errs.push(`${o.def.name} can block only ${cap === 1 ? 'one attacker' : cap + ' attackers'}`); continue; }
            if (!T.canBlock(g, o, ag, a)) { errs.push(`${o.def.name} can't block ${a.def.name}${D.blockReason(g, o, ag, a)}`); continue; }
            used.set(o, (used.get(o) || 0) + 1); bl.push(o);
          }
          { const w = T.blockSetWhy(ag, a, bl); if (w) { errs.push(w); continue; } }   // menace (Table#blockSetWhy)
          if (bl.length) plan.set(a, (plan.get(a) || []).concat(bl));
        }
        if (one && [...plan.values()].reduce((n, x) => n + x.length, 0) > 1) errs.push(`only one creature can block each combat`);
        // T28: a cost to block (509.1d, Archangel of Tithes; Table#blockTaxOf): a declaration the mana can't pay for is refused
        { const tx = T.blockTaxOf(g), bl = [...new Set([].concat(...[...plan.values()]))];
          if (tx.n && bl.length && !L.payPlan(g, { generic: tx.n * bl.length, pips: [] }, null, s => !bl.includes(s.obj))) errs.push(`blocking costs {${tx.n}} for each creature (${tx.srcs.map(o => o.def.name).filter((v, i, xs) => xs.indexOf(v) === i).join(', ')}): you can't pay {${tx.n * bl.length}} for ${bl.length}`); }
        { const w = T.blockAllWhy(g, ag, [...new Set([].concat(...[...plan.values()]))]); if (w) errs.push(w); }   // "can't block alone" … (Table#blockAllWhy)
        // "can't be blocked by more than N creatures" / "except by N or more creatures" (read/restriction.js 'blim:')
        for (const [a, bl] of plan) for (const k of ag.chars(a).keywords) if (k.startsWith('blim:')) { const { rule, n } = RS.blimOf(k); if (rule === 'max_n' && bl.length > n) errs.push(`${a.def.name} can't be blocked by more than ${n} creature${n > 1 ? 's' : ''}`); if (rule === 'min_n' && bl.length < n) errs.push(`${a.def.name} can't be blocked except by ${n} or more creatures`); }
        // A creature of yours that must block and can (509.1c) must block.
        { const blocking = new Set([].concat(...[...plan.values()])); for (const o of cands) if (!blocking.has(o) && T.mustBlockNow(g, o) && attackers.some(a => T.canBlock(g, o, ag, a)) && !(one && blocking.size)) errs.push(`${o.def.name} must block this combat if able`); }
        // P54e: a creature that must block one attacker (Table#blockReqs) blocks it if able
        for (const o of cands) { const rq = T.blockReqs(g, o).filter(r => attackers.includes(r.a) && T.canBlock(g, o, ag, r.a)); if (rq.length && !rq.some(r => (plan.get(r.a) || []).includes(o)) && !(one && [...plan.values()].some(v => v.length))) errs.push(`${o.def.name} must block ${rq[0].a.def.name} this turn if able (${rq[0].src})`); }
        // P44d lures (Table#lures): "all creatures able to block it do so", "must be blocked if able" (509.1c)
        if (!one) for (const a of attackers) for (const { x, text } of T.lures(a)) {
          const ableL = cands.filter(b => T.canBlock(g, b, ag, a) && (!x.spec || RS.fitsSpec(x.spec, g, b, ag, a))), on = plan.get(a) || [];
          if (x.lure === 'all') { for (const b of ableL) if (!on.includes(b) && ![...plan].some(([k, v]) => k !== a && v.includes(b) && T.lures(k).length)) errs.push(`${b.def.name} must block ${a.def.name} (${text})`); }
          else if (x.lure === 'one' && !on.length && ableL.length) errs.push(`${a.def.name} must be blocked if able (${text})`);
        }
        if (!errs.length) return plan;
        error = errs.join('; ');
        D.refuse('Blocks: ' + error, { type: 'blocks' });
      }
      return out;
    },
    blockReason(g, b, ag, a) { return D.T.cantBlockWhy(g, b, ag, a); },   // ' (the plain reason)' or '' (Table#cantBlockWhy)

    /** Ninjutsu, after blockers: an unblocked attacker back to hand for a ninja. */
    ninjutsuStep(g) {
      for (let guard = 0; guard < 8 && g.combat && !g.over; guard++) {
        const opts = g.ninjutsuOptions();
        const unblocked = g.combat.attackers.filter(o => o.zone === 'battlefield' && o.ninjutsuKey !== g.turnKey && !(g.combat.blocked && g.combat.blocked.has(o)));
        if (!opts.length || !unblocked.length) return;
        const ans = D.ask({ kind: 'ninjutsu', ninjas: opts.map(o => Object.assign(D.opt(o.obj), { cost: L.costText(o.cost) })), unblocked: unblocked.map(o => D.opt(o)), default: { ninja: null }, private: true,
          text: opts.every(o => o.sneak) ? `Sneak: return an unblocked attacker to cast ${opts.map(o => o.obj.def.name).join(' or ')} for its sneak cost, entering tapped and attacking?`
            : `${opts.some(o => o.sneak) ? 'Ninjutsu or sneak' : 'Ninjutsu'}: return an unblocked attacker to put ${opts.map(o => o.obj.def.name).join(' or ')} onto the battlefield attacking?` });
        if (!ans || ans.default || !ans.ninja) return;
        const opt = opts.find(o => keyOf(o.obj) === (ans.ninja.key || ans.ninja) || nameMatches(o.obj, ans.ninja.name || ans.ninja));
        const back = unblocked.find(o => keyOf(o) === (ans.returning && (ans.returning.key || ans.returning)) || (ans.returning && nameMatches(o, ans.returning.name || ans.returning))) || unblocked[0];
        if (!opt) return;
        if (!g.ninjutsu(opt.obj, back, opt)) return;
      }
    },
    attackTarget(ag, a, assigned) {
      const w = ag.walkerPlan && ag.walkerPlan.get(a);
      if (w && w.zone === 'battlefield' && w.def.types.has('battle')) return { key: keyOf(w), name: w.def.name, seat: w.protector ? w.protector.seat : null, controller: w.home ? w.home.seat : null, kind: 'battle' };   // T113: seat = its protector (the defender)
      if (w && w.zone === 'battlefield') return { key: keyOf(w), name: w.def.name, seat: w.home ? w.home.seat : null, kind: 'planeswalker' };
      const p = (ag.attackPlan && ag.attackPlan.get(a)) || (assigned && assigned.get(a));
      return p ? { key: 'player:' + p.game.seat, seat: p.game.seat, name: p.game.name, kind: 'player' } : null;
    },
    attackList(ag, assigned) {
      return (ag.combat ? ag.combat.attackers : []).filter(o => o.zone === 'battlefield').map(a => { const ch = ag.chars(a); const t = D.attackTarget(ag, a, assigned); return { card: D.ref(a), defender: t ? t.seat : null, target: t, power: ch.power, toughness: ch.toughness, keywords: [...ch.keywords].filter(k => KW_SHOWN.has(k)) }; });
    },
    attackSummary(ag, assigned) {
      const by = new Map();
      for (const x of D.attackList(ag, assigned)) { const t = x.target, k = t ? (t.kind === 'battle' ? t.name + ' (battle)' : t.kind === 'planeswalker' ? (t.seat === D.human ? 'your ' : D.S.whose(t.seat) + ' ') + t.name : t.seat === D.human ? 'you' : D.S.who(t.seat)) : 'undecided'; if (!by.has(k)) by.set(k, []); by.get(k).push(x.card.name + (x.card.token ? ' token' : '') + ` ${x.power}/${x.toughness}`); }
      return [...by].map(([k, ns]) => `${summ(ns)} → ${k}`).join('; ');
    },

    // ── combat as operations ─────────────────────────────────────────────────
    /** Attackers are declared: who attacks whom (player or planeswalker), before anyone gets priority. */
    attackOp(ag) {
      const S = D.S;
      S.sync();
      const list = D.attackList(ag);
      if (!list.length) return;
      D.declared.set(ag, new Map(list.map(x => [x.card.key, x.target ? x.target.key : null])));
      S.push({ type: 'attack', seat: ag.seat, attackers: list, text: `${S.who(ag.seat)} ${ag.personSeat ? 'attack' : 'attacks'}: ${D.attackSummary(ag)}` });
      S.flush();
    },
    /** At blocks: re-state the attack only if it changed since it was declared (an attacker added, or sent elsewhere). */
    attackUpdate(ag, assignments) {
      const S = D.S, was = D.declared.get(ag) || new Map();
      S.sync();
      const assigned = new Map(assignments.filter(([, p]) => p).map(([a, p]) => [a, p]));
      const list = D.attackList(ag, assigned).filter(x => assignments.some(([a]) => keyOf(a) === x.card.key));
      const changed = list.some(x => !was.has(x.card.key) || was.get(x.card.key) !== (x.target ? x.target.key : null));
      if (!changed || !list.length) return;
      D.declared.set(ag, new Map(list.map(x => [x.card.key, x.target ? x.target.key : null])));
      S.push({ type: 'attack', seat: ag.seat, attackers: list, update: true, text: `${S.who(ag.seat)} ${ag.personSeat ? 'attack' : 'attacks'}: ${D.attackSummary(ag, assigned)}` });
      S.flush();
    },
    blocksOp(ag, assignments, blocks) {
      const S = D.S;
      S.sync();
      const defenders = [...new Set(assignments.filter(([, p]) => p && !p.dead).map(([, p]) => p.game))];
      for (let i = S.buf.length - 1; i >= 0; i--) if (S.buf[i].type === 'say' && /^block /.test(S.buf[i].raw)) S.buf.splice(i, 1);
      for (const dg of defenders) {
        const bs = [...blocks].filter(([, b]) => b.dg === dg).map(([a, b]) => ({ attacker: D.ref(a), blockers: b.blockers.map(D.ref) }));
        S.push({ type: 'blocks', seat: dg.seat, attacker: ag.seat, blocks: bs, weight: bs.length ? 3 : 1,
          text: bs.length ? `${S.who(dg.seat)} ${dg.personSeat ? 'block' : 'blocks'}: ${bs.map(b => `${b.attacker.name} ← ${b.blockers.map(x => x.name).join(' + ')}`).join('; ')}` : `${S.who(dg.seat)} ${dg.personSeat ? 'do' : 'does'} not block` });
      }
      S.flush();
    },

    // ── the person's stack items: the manual-resolution hatch ──────────────────
    /**
     * The person's spell or ability resolves. If the engine already knows it cannot play this card (no rules data, or
     * a part it logged as not modelled before), the person may resolve it by hand; if a part turns out not to be
     * modelled as it resolves, they are told so in an op line and may fix it up by hand.
     */
    resolveHuman(item, orig) {
      const g = item.g, src = item.kind === 'spell' ? item.obj : item.src;
      const name = src && src.def ? (src.def.frontName || src.def.name) : String(item.label || 'it');
      const was = g.liveSrc; g.liveSrc = src || null; D.resolving = item;
      try {
        const known = src && src.def && (src.def.noIR || D.gapNames.has(name));
        if (known && !item.copy) {
          const reason = src.def.noIR ? 'the engine has no rules data for it' : [...D.gapNames.get(name)].slice(0, 2).join('; ');
          const ans = D.ask({ kind: 'manual', phase: 'before', card: D.ref(src), oracle: String(src.def.text || ''), reason, default: { mode: 'engine' },
            text: `Engine can't fully play ${name} (${reason}). Let the engine resolve what it can, or resolve it by hand?` });
          if (ans && ans.mode === 'manual') { D.unreadAdd('manual', g, name, 'resolved by hand: ' + reason, D.abilityText(item)); D.manualResolve(item); return; }
        }
        D.gaps = [];
        orig();
        const gaps = D.gaps; D.gaps = null;
        if (gaps.length && !g.eliminated && !D.T.over) {
          const ans = D.ask({ kind: 'manual', phase: 'after', card: src ? D.ref(src) : null, oracle: src && src.def ? String(src.def.text || '') : '', reason: gaps.join('; '), default: { fix: false },
            text: `Engine can't play all of ${name}: ${gaps.join('; ')} — do it by hand? (board / ai_card / set_life, then done)` });
          if (ans && ans.fix) { D.unreadAdd('manual', g, name, 'fixed up by hand: ' + gaps.join('; '), D.abilityText(item)); D.escapeWindow(`Fix up ${name} by hand`, name); }
        }
      } finally { g.liveSrc = was; D.resolving = null; D.gaps = null; }
    },
    manualResolve(item) {
      const g = item.g;
      if (item.kind === 'spell' && item.obj.zone === 'stack' && !item.copy) {
        const o = item.obj;
        if (o.frontDef) { o.def = o.frontDef; o.frontDef = null; }
        g.note(`${o.def.name} resolves (by hand)`);
        g.move(o, o.def.isPermanent ? 'battlefield' : 'graveyard');
      }
      const nm = (item.obj || item.src || {}).def ? (item.obj || item.src).def.name : null;
      D.escapeWindow(`Resolve ${nm || 'it'} by hand`, nm);
    },
    /** The escape hatch: the person changes the table by hand (board, ai_card, set_life) until `done`. */
    escapeWindow(text, name) {
      const T = D.T, was = D.manualFor;
      D.manualFor = name || was || null;
      try { return D.escapeLoop(text); } finally { D.manualFor = was; }
    },
    escapeLoop(text) {
      const T = D.T;
      for (let guard = 0; guard < 200 && !T.over; guard++) {
        const ev = D.next({ kind: 'manual', seat: D.human, round: T.round, text });
        if (!ev || ev.type === 'done' || ev.type === 'pass') return;
        if (!D.apply(ev)) D.refuse(`While resolving by hand, only board / ai_card / set_life / done (not "${ev.type}")`, ev);
      }
    },
    /** A part of a card the engine does not run: an op line, once per card and reason per turn. */
    engineGap(name, reason) {
      if (/^\(kernel\)$/.test(name)) return;
      let s = D.gapNames.get(name); if (!s) D.gapNames.set(name, (s = new Set())); s.add(reason);
      const k = D.turnId() + '|' + name + '|' + reason;
      if (D.gaps) D.gaps.push(reason);
      if (D.saidGaps.has(k) || !D.S || !D.S.live) return;
      D.saidGaps.add(k);
      D.S.sync();
      D.S.push({ type: 'say', seat: D.human, raw: 'gap', manual: true, private: true, card: { name }, weight: 1, text: /\bcap\b|capped/.test(reason) ? `${name}: ${reason} (a live-play limit)` : `Engine can't play ${name}: ${reason} — do it by hand` });
    },
    capNote(g, name, reason) {
      const k = D.turnId() + '|' + g.seat + '|' + name + '|' + reason;
      if (D.saidGaps.has(k) || !D.S || !D.S.live) return;
      D.saidGaps.add(k);
      D.S.sync();
      D.S.push({ type: 'say', seat: g.seat, raw: 'cap', cap: true, weight: 1, text: `${D.S.who(g.seat)}: ${name} — ${reason} (a live-play limit)` });
    },

    /**
     * Something went on the stack. A spell is shown (with its targets) before anyone gets priority; an ability or
     * trigger gets an op going on and one coming off. The person's items resolve through the manual-resolution hatch.
     */
    onPush(item) {
      const orig = item.resolve, S = D.S;
      item.resolve = () => {
        // what is resolving, so a plain card choice it asks for can say whose ability asks (human.js chooseCards)
        const was = D.resolving; D.resolving = item;
        let r; try { r = item.g && item.g.personSeat && S.live ? D.resolveHuman(item, orig) : orig(); } finally { D.resolving = was; }
        if (S.live && item.kind !== 'spell') D.abilityOp(item, 'resolve');
        return r;
      };
      if (!S || !S.live) return;
      if (item.kind === 'spell') { S.castItems.push(item); S.sync(); S.flush(); }
      else D.abilityOp(item, 'push');
    },
    // ── steps, stops and structural ops ──────────────────────────────────────
    /** A step or phase of `g`'s turn begins: one small op (each at most once per turn and combat). */
    stepOp(g, step) {
      const S = D.S;
      if (!g || !S || !S.live || D.T.over) return;
      if (step === 'combat') D.combatN = (D.lastTurn === D.turnId() ? D.combatN : 0) + 1;
      if (step === 'untap') D.combatN = 0;
      D.lastTurn = D.turnId();
      const key = D.turnId() + ':' + D.combatN + ':' + step;
      if (key === D.lastStep) return;
      D.lastStep = key;
      S.sync();
      S.push({ type: 'step', seat: g.seat, step, round: D.T.round, weight: 0.2, text: `${g === D.H ? 'Your' : S.whose(g.seat).replace(/^./, ch => ch.toUpperCase())} ${STEP_NAME[step]}` });
      S.flush();
    },
    /** Is there a stop on this step of `active`'s turn? */
    stopOn(active, step) { return !!active && D.stops[active === D.H ? 'mine' : 'theirs'].has(step); },
    stopsView() { return { mine: STOP_STEPS.filter(x => D.stops.mine.has(x)), theirs: STOP_STEPS.filter(x => D.stops.theirs.has(x)), steps: STOP_STEPS.slice() }; },
    /** A triggered or activated ability goes on the stack (`push`) or comes off it (`resolve`). */
    abilityOp(item, what) {
      const S = D.S, src = item.src && item.src.def ? item.src : null;
      const kind = item.trigger ? 'trigger' : 'ability';
      const card = src ? D.ref(src) : null;
      S.sync();
      if (what === 'push') {
        const si = D.stackInfo(item);
        const targets = si.targets.map(t => ({ key: t.key, name: t.name }));
        // (`ability`: the ability's own words, for a table that shows what is on the stack)
        const words = String((item.q && item.q.rec && item.q.rec.a && item.q.rec.a.text) || (item.ctx && (item.ctx.abilityText || (item.ctx.rec && item.ctx.rec.a && item.ctx.rec.a.text))) || '').trim();
        S.push({ type: kind, seat: item.g.seat, card, targets, ...(words ? { ability: words } : {}), text: `${S.who(item.g.seat)}: ${si.label}${si.targets.length ? ' targeting ' + si.targets.map(t => t.label).join(', ') : ''} goes on the stack`, weight: 1 });
      } else S.push({ type: 'resolve', seat: item.g.seat, item: kind, card, text: `${card ? card.name : item.label} ${kind} resolves`, weight: 0.5 });
      S.flush();
    },
    /** A blocked attacker and its blockers dealt damage to each other. */
    fightOp(ag, att, block, before, through) {
      const S = D.S, dg = block.dg;
      const lethal = o => o.zone === 'battlefield' && (o.home || ag).isCreature(o) && ((o.home || ag).chars(o).toughness <= 0 || (((o.damage || 0) >= (o.home || ag).chars(o).toughness || o.deathtouched) && !(o.home || ag).hasKw(o, 'indestructible')));
      const hurt = before.map(([o, d0, z0]) => ({ card: D.ref(o), seat: o === att ? ag.seat : dg.seat, damage: o.zone === z0 ? Math.max(0, (o.damage || 0) + ((o.counters && o.counters['-1/-1']) || 0) - d0) : null, dies: (o.zone !== z0 && o.zone !== 'battlefield') || lethal(o) }));
      // The fight first (who dealt what, who dies), then the damage marked on each creature (the next sync).
      S.push({ type: 'combat_damage', seat: ag.seat, attacker: D.ref(att), blockers: block.blockers.map(D.ref), dealt: hurt, through: through || 0,
        text: `${att.def.name} and ${block.blockers.map(b => b.def.name).join(' + ')} deal combat damage${hurt.some(h => h.dies) ? ' (' + hurt.filter(h => h.dies).map(h => h.card.name + ' dies').join(', ') + ')' : ''}${through > 0 ? '; ' + through + ' tramples over' : ''}`, weight: 1 });
      S.sync();
      S.flush();
    },
    /** Combat damage to a player. */
    combatHitOp(ag, src, dg, n) {
      const S = D.S;
      S.push({ type: 'combat_damage', seat: ag.seat, attacker: src && src.def ? D.ref(src) : null, to: { kind: 'player', seat: dg.seat }, amount: n,
        text: `${src && src.def ? src.def.name : 'An attacker'} deals ${n} combat damage to ${dg === D.H ? 'you' : S.who(dg.seat)}`, weight: 0.5 });
    },

    // ── the not-read list: everything the engine could not play, for later processing ──
    /** kind: 'skip' (the engine skipped part of a card), 'manual' (the person resolved it by hand), 'by_hand' (an escape-hatch change),
     *  'unrepresentable' (the engine could not offer the choice or pay the cost). */
    unreadAdd(kind, g, name, reason, text) {
      const card = D.cards.get(name) || D.cards.get(String(name).split(' // ')[0]) || null;
      const k = kind + '|' + name + '|' + reason;
      let row = D.unread.get(k);
      if (!row) D.unread.set(k, (row = { oracle_id: card ? card.oracle_id : null, name, text: text || (card ? card.text : ''), reason, count: 0, kind, seats: [] }));
      row.count++;
      if (g && !row.seats.includes(g.seat)) row.seats.push(g.seat);
      if (D.unread.size !== D.unreadSent && port.unread) { D.unreadSent = D.unread.size; try { port.unread(D.unreadRows()); } catch (_) { /* gone */ } }
    },
    unreadRows() { return [...D.unread.values()].map(r => Object.assign({}, r, { seats: r.seats.slice() })); },
    abilityText(item) { return item && item.kind !== 'spell' && item.label ? String(item.label) : ''; },
    /** Abilities on the person's board the engine cannot activate for them (once each per game on the not-read list). */
    noteUnplayable(g) {
      const xs = L.unplayable(g);
      for (const x of xs) { const k = 'u|' + x.card.name + '|' + x.text; if (!D.seenUnplayable) D.seenUnplayable = new Set(); if (!D.seenUnplayable.has(k)) { D.seenUnplayable.add(k); D.unreadAdd('unrepresentable', g, x.card.name, x.reason, x.text); } }
      return xs;
    },

    // ── questions ────────────────────────────────────────────────────────────
    count(k) { D.promptCount[k] = (D.promptCount[k] || 0) + 1; },
    /** Ask the person. `parse(answer)` turns the answer into a value; no answer (or `{ default: true }`) means the prompt's default. */
    ask(prompt, parse) {
      const S = D.S;
      S.deferTaps = false; S.sync(); S.flush();
      prompt.id = ++D.promptN; prompt.seat = D.human;
      if (prompt.default === undefined) prompt.default = null;
      D.count(prompt.kind);
      let ans = null;
      try { ans = port.ask(prompt); } catch (e) { ans = null; }
      if (ans == null || (typeof ans === 'object' && ans.default === true)) ans = prompt.default;
      return parse ? parse(ans) : ans;
    },
    /** Choose cards (or creatures, permanents, targets). Answer { choose: [key | name | table id] }; default the AI pilot's pick. */
    choose(spec) {
      const cands = spec.cands, min = Math.min(spec.min || 0, cands.length), max = Math.min(spec.max == null ? cands.length : spec.max, cands.length);
      const dflt = (spec.dflt || []).filter(o => cands.includes(o)).slice(0, max);
      while (dflt.length < min) { const o = cands.find(x => !dflt.includes(x)); if (!o) break; dflt.push(o); }
      // Targets the intent already named (cast … targeting …).
      if (D.pre && D.pre.targets && (spec.what === 'targets' || spec.what === 'aura_host')) {
        const got = D.pickFrom(cands, D.pre.targets, max);
        if (got.length >= min && got.length) { D.pre.targets = D.pre.targets.filter(t => !got.some(o => D.refMatches(o, t))); return got; }
      }
      // A target with ward (702.21) says what it will cost the person, before they choose it.
      const optOf = o => { const r = D.opt(o); if (spec.what === 'targets' && o && !o.kind && o.zone === 'battlefield' && o.home && o.home !== D.H) { const w = WARD.instances(o.home, o).map(x => x.cost ? x.cost.text : 'cost not read'); if (w.length) r.name = `${r.name} (ward: ${w.join(' + ')})`; } return r; };
      return D.ask({ kind: 'choose', what: spec.what, purpose: spec.purpose || null, source: spec.source ? D.ref(spec.source) : null, min, max, private: !!spec.private,
        options: cands.map(optOf), default: { choose: dflt.map(keyOf) }, ...(spec.suggest === false ? { suggest: false } : {}), text: spec.text }, a => {
        const got = D.pickFrom(cands, a && a.choose, max);
        return got.length >= min && got.length <= max ? got : dflt;
      });
    },
    /**
     * Several triggers of the person's at once: they say the order they go on the stack (the last one put on resolves
     * first). Identical triggers (the same card's, the same words: Shared Animosity once per attacker) are one group:
     * their order among themselves changes nothing, so the person orders the groups and each group goes on the stack
     * together, in the engine's order. Not asked when there is only one group. The default is the engine's order.
     */
    orderTriggers(g, queue) {
      if (!D.S || !D.S.live || queue.length < 2) return;
      const label = q => `${q.src && q.src.def ? q.src.def.name : 'a trigger'}${q.rec && q.rec.a && q.rec.a.text ? ': ' + String(q.rec.a.text).replace(/^(when|whenever|at)\b[^,]*,\s*/i, '').slice(0, 70) : ''}`;
      const groups = [];
      for (const q of queue) { const l = label(q), gr = groups.find(x => x.label === l); if (gr) gr.items.push(q); else groups.push({ label: l, items: [q] }); }
      if (groups.length < 2 || groups.length > 12) return;
      const options = groups.map((gr, i) => ({ key: 'trigger:' + i, name: gr.items.length > 1 ? `${gr.label} (×${gr.items.length})` : gr.label, seat: g.seat, zone: 'trigger' }));
      const order = D.ask({ kind: 'choose', what: 'order', purpose: 'trigger_order', min: groups.length, max: groups.length, options, default: { choose: options.map(o => o.key) },
        text: `Your ${queue.length} triggers go on the stack: pick them in order, first on first (the last one you pick resolves first)${groups.length < queue.length ? '. Identical triggers go on together' : ''}` }, a => {
        const ks = [...new Set([].concat((a && a.choose) || []))].filter(k => options.some(o => o.key === k));
        return ks.length === groups.length ? ks.map(k => +k.split(':')[1]) : options.map((_, i) => i);
      });
      queue.length = 0; for (const i of order) queue.push(...groups[i].items);
    },
    yesno(spec) {
      return D.ask({ kind: 'yesno', what: spec.what, card: spec.card ? D.ref(spec.card) : null, amount: spec.amount, private: !!spec.private, default: { yes: !!spec.dflt }, text: spec.text, yesWord: spec.yesWord, noWord: spec.noWord },
        a => (a && typeof a.yes === 'boolean' ? a.yes : a && typeof a.pay === 'boolean' ? a.pay : !!spec.dflt));
    },
    /** One of a few words (a colour, a creature type): the strip's list of options. Returns the index picked. */
    pickOne(spec) {
      const opts = spec.options.map(String);
      return D.ask({ kind: 'modes', what: spec.what || 'word', card: spec.card ? D.ref(spec.card) : null, min: 1, max: 1, options: opts.map((text, index) => ({ index, text })), default: { modes: [spec.dflt] }, text: spec.text },
        a => { const i = Number([].concat((a && a.modes) || [])[0]); return Number.isInteger(i) && i >= 0 && i < opts.length ? i : spec.dflt; });
    },
    askNumber(spec) {
      return D.ask({ kind: spec.what === 'x' ? 'x' : 'number', what: spec.what, card: spec.card ? D.ref(spec.card) : null, min: spec.min, max: spec.max, default: { value: spec.dflt }, text: spec.text },
        a => { const v = a && (a.value != null ? a.value : a.x); return Number.isFinite(+v) && v !== null ? Math.max(spec.min, Math.min(spec.max, Math.floor(+v))) : spec.dflt; });
    },
    /** Which spell on the stack (a counterspell's target). */
    chooseStack(items, pre, text) {
      const byKey = it => keyOf(it.obj);
      if (pre) for (const t of [].concat(pre)) { const k = typeof t === 'string' ? t : t && t.key; const it = items.find(x => byKey(x) === k || (t && t.name && nameMatches(x.obj, t.name))); if (it) return it; }
      if (items.length === 1) return items[0];
      const top = items[items.length - 1];
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'counter_spell', min: 1, max: 1, options: items.map(it => Object.assign(D.ref(it.obj), { seat: it.g.seat, zone: 'stack' })), default: { choose: [byKey(top)] }, text },
        a => D.pickFrom(items.map(it => it.obj), a && a.choose, 1).map(o => items.find(it => it.obj === o))[0] || top);
    },
    /**
     * T275: the key an opponent chosen as an item resolves is kept under: the item AND the card whose effects are running
     * (effects.run's runCtx). Another ability run on the spot inside that resolution (a replacement's rider, a mana ability's
     * damage, a next-draw replacement) is its own spell or ability and its own choice (603.3d), not the resolving item's answer.
     */
    oppKey(g) {
      const it = D.resolving; if (!it) return null;
      const h = g.table || g, rc = h.runCtx, src = (rc && rc.src) || null;
      const own = it.src || it.obj || null;
      if (!src || src === own) return it;
      let m = D.oppSub.get(it); if (!m) D.oppSub.set(it, (m = new Map()));
      if (!m.has(src)) m.set(src, { item: it, src });
      return m.get(src);
    },
    /** "Target opponent" / "target player": which one (once per spell or ability). */
    chooseOpponent(g) {
      // choosing a target (effects.chosenPlayer): an opponent with hexproof is not offered (702.11b)
      // T277: "Each mode must target a different player" (effects.chosenPlayer g.tpExclude): a player an earlier mode targets is not offered
      const ex = (g.tpTargeting && g.tpExclude) || [];
      const opps = (g.tpTargeting ? g.targetableOpps() : g.livingOpps()).filter(p => !ex.some(x => x && x.opp === p));
      if (!opps.length) return null;
      // (once per spell or ability as it resolves; T239: not while an item's targets are chosen as it goes on the stack — two copies
      // of a spell made by one resolution (Twincast with Twinning Staff) or two triggers are each their own choice, 707.10c / 603.3d)
      const key = g.announceDepth ? null : D.oppKey(g);
      if (key && D.oppChoice.has(key) && !D.oppChoice.get(key).dead && opps.includes(D.oppChoice.get(key))) return D.oppChoice.get(key);
      let pick = opps[0];
      if (opps.length > 1) {
        const dflt = opps.find(p => p === g.focusOpp()) || opps[0];      // a legal one (hexproof / shroud)
        const who = (g.announceDepth && g.announcingSrc) || g.liveSrc;   // T239: a copy's own target names the copy, not the spell that made it
        pick = D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, source: who ? D.ref(who) : null,
          options: opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })), default: { choose: ['player:' + dflt.game.seat] },
          text: `${who ? who.def.name + ': c' : 'C'}hoose an opponent` }, a => {
          const k = a && [].concat(a.choose || [])[0];
          return opps.find(p => k === 'player:' + p.game.seat || k === p.game.seat || String(k) === String(p.game.seat) || (typeof k === 'string' && p.game.name.toLowerCase().startsWith(k.toLowerCase()))) || dflt;
        });
      }
      if (key) D.oppChoice.set(key, pick);
      return pick;
    },
    /**
     * Damage aimed by the person: "any target", "target player or planeswalker", "target creature or player", "target
     * player", "target opponent" … Every legal one is offered: each living opponent, the person themselves where a
     * player may be targeted (not for "target opponent"), and each creature / planeswalker / battle the wording allows
     * (an opponent's with hexproof, shroud or protection excepted). Returns { opp } | { self: true } | { obj }.
     */
    chooseAnyTarget(g, ctx, w) {
      // the kinds read/damage.js read from the words (w.aim), else the words themselves
      const k = w.aim ? { players: w.aim.player || null, creatures: !!w.aim.creature, walkers: !!w.aim.planeswalker, battles: !!w.aim.battle, desc: aimDesc(w.aim) } : anyTargetKinds(w.text, w.who, w.playersOnly);
      const opps = g.targetableOpps();                 // an opponent with hexproof can't be targeted (702.11b)
      const players = k.players ? opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life, _: { opp: p } })) : [];
      if (k.players === 'all' && !g.eliminated && !g.playerShroud()) players.push({ key: 'player:' + g.seat, kind: 'player', seat: g.seat, name: g.name, life: g.you.life, _: { self: true } });
      const perms = [], txt = String(w.text || '');
      // "target creature an opponent controls" / "…you control", "target creature with flying": the wording's own filter
      const theirs = /\b(an opponent controls|you don'?t control)\b/i.test(txt) || (w.filter && w.filter.controller === 'opp'), mine = !theirs && (/\btarget [^.]*\byou control\b/i.test(txt) || (w.filter && w.filter.controller === 'you'));
      const fit = o => { if (!w.filter || k.players) return true; const any = Object.assign({}, w.filter, { controller: null }); try { return L.quietly(g, () => F.matches(g, any, o, ctx && ctx.src)); } catch (_) { return true; } };
      if (k.creatures || k.walkers || k.battles) for (const h of D.T.games) if (!h.eliminated) for (const o of h.bf) {
        const ok = (k.creatures && h.isCreature(o)) || (k.walkers && o.def.types.has('planeswalker')) || (k.battles && o.def.types.has('battle'));
        if (!ok || (theirs && h === g) || (mine && h !== g) || !fit(o) || (w.exclude && o === w.exclude)) continue;   // T106: "any other target": not the source
        if (w.cands && !w.cands.includes(o)) continue;   // e2: the engine's legal list (Mutiny: that player's other creatures only)
        if (w.creatureSub && !o.def.types.has('planeswalker') && !F.hasSub(h, o, w.creatureSub)) continue;   // T326: "or Sliver creature" (Cautery Sliver): a creature of that subtype only
        if (h !== g && ((h.hasKw(o, 'hexproof') && !(g.table && g.table.hexOk(g, o))) || h.hasKw(o, 'shroud') || h.hasKw(o, 'protection'))) continue;
        if (h === g && h.hasKw(o, 'shroud')) continue;
        perms.push(Object.assign(D.opt(o), { _: { obj: o } }));
      }
      const all = players.concat(perms);
      if (!all.length) return null;
      const pre = D.pre && D.pre.targets ? [].concat(D.pre.targets) : null;
      if (pre) for (const t of pre) { const key = typeof t === 'string' ? t : t && (t.key || (t.seat != null ? 'player:' + t.seat : null)); const x = all.find(y => y.key === key || (typeof t === 'number' && y.key === 'player:' + t)); if (x) { D.pre.targets = pre.filter(y => y !== t); return x._; } }
      // (the default is a legal one: the focus opponent only when it may be targeted — not with hexproof or shroud)
      const dfltOpp = (k.players === 'all' || k.players === 'opps') && opps.length ? (opps.find(p => p === g.focusOpp()) || opps[0]) : null;
      // without a player to aim at: the AI's kind of pick, the biggest of theirs this kills, else the biggest of theirs
      const foes = perms.filter(x => x._.obj.home !== g), pw = x => (x.power || 0) + (x.loyalty || 0);
      const kill = foes.filter(x => x.toughness != null && x.toughness - (x._.obj.damage || 0) <= w.n).sort((a, b) => pw(b) - pw(a))[0];
      const dflt = dfltOpp ? 'player:' + dfltOpp.game.seat : (kill || foes.sort((a, b) => pw(b) - pw(a))[0] || all[0]).key;
      if (all.length === 1) return all[0]._;
      const strip = x => { const o = Object.assign({}, x); delete o._; return o; };
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'damage', min: 1, max: 1, source: ctx && ctx.src ? D.ref(ctx.src) : null, options: all.map(strip), default: { choose: [dflt] },
        text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}${w.n != null ? w.n + ' damage' : 'damage'} to ${k.desc}?` }, a => {   // (e2: Mutiny's amount is the source's power, not a number yet)
        const key = a && [].concat(a.choose || [])[0];
        const x = all.find(y => y.key === key || (typeof key === 'number' && y.key === 'player:' + key) || (typeof key === 'string' && y.name.toLowerCase() === key.toLowerCase())) || all.find(y => y.key === dflt) || all[0];
        return x._;
      });
    },
    /**
     * Several damage targets (Arc Lightning's "one, two, or three targets", Fireball's "any number of targets", "X target
     * creatures"): the person picks them, each once (115.3), `min` to `n` of them. `spec.cands` are the legal ones as
     * { obj } / { opp } / { self }. Returns the picks.
     */
    chooseDamageTargets(g, ctx, spec) {
      const opt = p => p.obj ? Object.assign(D.opt(p.obj), { _: p }) : (() => { const h = p.self ? g : p.opp.game; return { key: 'player:' + h.seat, kind: 'player', seat: h.seat, name: h.name, life: h.you.life, _: p }; })();
      const all = (spec.cands || []).map(opt);
      if (!all.length) return [];
      const max = Math.min(spec.n, all.length), min = Math.min(spec.min != null ? spec.min : max, max);
      const pre = D.pre && D.pre.targets ? [].concat(D.pre.targets) : null;
      if (pre) { const out = []; for (const t of pre) { const key = typeof t === 'string' ? t : t && (t.key || (t.seat != null ? 'player:' + t.seat : null)); const x = all.find(y => y.key === key || (typeof t === 'number' && y.key === 'player:' + t)); if (x && !out.includes(x._) && out.length < max) out.push(x._); } if (out.length >= min) { D.pre.targets = []; return out; } }
      const dfltOpp = g.targetableOpps().find(p => p === g.focusOpp()) || g.targetableOpps()[0];
      const dflt = all.filter(x => dfltOpp && x.key === 'player:' + dfltOpp.game.seat).map(x => x.key).slice(0, Math.max(min, 1));
      const strip = x => { const o = Object.assign({}, x); delete o._; return o; };
      return D.ask({ kind: 'choose', what: 'targets', purpose: 'damage', min, max, source: ctx && ctx.src ? D.ref(ctx.src) : null, options: all.map(strip), default: { choose: dflt.length >= min ? dflt : all.slice(0, min).map(x => x.key) },
        text: `${ctx && ctx.src ? ctx.src.def.name + ': ' : ''}${spec.amount != null ? spec.amount + ' damage' : 'damage'}${spec.divided ? ' divided' : ''} to ${min === max ? max : min + ' to ' + (spec.n >= 99 ? 'any number of' : max)} ${aimDesc(spec.aim)}${max === 1 ? '' : 's'}?` }, a => {
        const keys = [].concat((a && a.choose) || []), out = [];
        for (const key of keys) { const x = all.find(y => y.key === key || (typeof key === 'number' && y.key === 'player:' + key)); if (x && !out.includes(x._)) out.push(x._); }
        return out.length >= min ? out.slice(0, max) : all.slice(0, min).map(x => x._);
      });
    },
    /**
     * "Target player draws / mills / loses life …": which player, the person included. The AI's reading is the default
     * (themselves for what helps — draw, gain life — an opponent for what hurts). Returns { self } | { opp }.
     */
    chooseTargetPlayer(g, ctx, e, hint) {
      const ex = (hint && hint.exclude) || [];         // "Each mode must target a different player": earlier modes' players
      const opps = g.targetableOpps().filter(p => !ex.some(x => x && x.opp === p));                 // an opponent with hexproof can't be targeted (702.11b)
      const shroud = g.playerShroud() || ex.some(x => x && x.self);                 // "You have shroud" (702.18): not even yourself
      if (shroud && !opps.length) return null;
      const good = !shroud && (hint ? !!hint.self : e.op === 'draw' || e.op === 'gain_life');
      const dflt = good || !opps.length ? 'player:' + g.seat : 'player:' + (opps.find(p => p === g.focusOpp()) || opps[0]).game.seat;
      const options = (shroud ? [] : [{ key: 'player:' + g.seat, kind: 'player', seat: g.seat, name: g.name, life: g.you.life }]).concat(opps.map(p => ({ key: 'player:' + p.game.seat, kind: 'player', seat: p.game.seat, name: p.game.name, life: p.game.you.life })));
      const src = (ctx && ctx.src) || g.liveSrc;
      const pickKey = D.ask({ kind: 'choose', what: 'targets', purpose: 'player', min: 1, max: 1, source: src ? D.ref(src) : null, options, default: { choose: [dflt] },
        text: `${src ? src.def.name + ': ' : ''}${String(e.text || 'target player').replace(/\.$/, '').slice(0, 80)}: which player?` }, a => {
        const k = a && [].concat(a.choose || [])[0];
        return options.find(o => o.key === k || (typeof k === 'number' && o.seat === k)) ? (options.find(o => o.key === k) || options.find(o => o.seat === k)).key : dflt;
      });
      if (pickKey === 'player:' + g.seat) return shroud ? null : { self: true };
      const opp = opps.find(p => 'player:' + p.game.seat === pickKey);
      if (!opp) return null;
      { const key = g.announceDepth ? null : D.oppKey(g); if (key) D.oppChoice.set(key, opp); }
      return { opp };
    },
    askPay(viewer, opp, n, info) {
      const g = opp.game, S = D.S;
      const plan = L.payPlan(g, { generic: n, pips: [] }, null);
      if (!plan) { viewer.note(`    you cannot pay {${n}}`); return false; }
      const yes = D.ask({ kind: 'pay', amount: n, reason: info.kind || 'tax', source: viewer.seat, default: { pay: false },
        text: `${S.who(viewer.seat)}${info.src && info.src.def ? "'s " + info.src.def.name : ''}: pay {${n}}${info.kind === 'counter' ? ' or your spell is countered' : info.kind === 'draw' ? ' or ' + S.who(viewer.seat) + ' draws a card' : ' to stop it'}?` }, a => !!(a && (a.pay === true || a.yes === true)));
      if (!yes) { viewer.note(`    you do not pay {${n}}`); return false; }
      g.pay(plan);
      viewer.note(`    you pay {${n}}`);
      return true;
    },
    /** "Any opponent may sacrifice a creature of their choice. If a player does, …": the person says yes and picks one, or no. */
    askMaySacrifice(viewer, opp, what, src) {
      const og = opp.game, S = D.S;
      const kind = String(what || 'creature').replace(/s$/, '');
      const cands = og.bf.filter(o => (kind === 'creature' ? og.isCreature(o) : o.def.types.has(kind) || o.def.subLc.includes(kind)) && !o.phasedOut);
      if (!cands.length) return false;
      const name = src ? src.def.name : S.who(viewer.seat);
      const what2 = src && /tap this creature, you gain 3 life, and you draw a card/i.test(src.def.text || '') ? `${S.who(viewer.seat)} taps it, gains 3 life and draws a card` : `${S.who(viewer.seat)} gets what ${name} says`;
      if (!D.yesno({ what: 'may_sacrifice', card: src || null, text: `${name}: sacrifice a ${kind} of your choice? If you do, ${what2}.`, yesWord: 'Sacrifice one', noWord: 'No', dflt: false })) return false;
      const pick = og.pilot.chooseSacrifice(og, cands, 1)[0];
      if (!pick) return false;
      og.sacrifice(pick); og.flush();
      viewer.note(`    ${og.name} sacrifices ${pick.def.name}${src ? ' to ' + src.def.name : ''}`);
      return true;
    },
    askDiscardOrLife(viewer, opp, cards, life) {
      const og = opp.game, S = D.S;
      if (og.you.hand.length < cards) return false;
      const yes = D.ask({ kind: 'discard_or_life', cards, life, source: viewer.seat, default: { discard: false }, text: `${S.who(viewer.seat)}: discard ${cards === 1 ? 'a card' : cards + ' cards'}, or lose ${life} life?` }, a => !!(a && (a.discard === true || a.yes === true)));
      if (!yes) return false;
      for (const o of og.pilot.chooseDiscard(og, cards)) og.discard(o);
      return true;
    },

    // ── the escape hatch: the person changes an AI seat's things by hand ───────
    /** The person moved, tapped or put counters on an AI seat's card. The table is the truth: the engine follows. */
    aiCard(ev, anyCard) {
      const S = D.S, o = D.findAny(ev.key || (ev.card && ev.card.key));
      if (!o || o.kind || (!anyCard && o.home && o.home.personSeat && !o.stolen)) return;
      const g = D.T.games.find(x => ZONES.some(z => x.you[z].includes(o))) || o.home;
      if (!g || g.eliminated) return;
      S.sync();
      S.echo = new Set([keyOf(o)]);
      if (ev.to && ev.to !== o.zone && ZONES.concat(['gone']).includes(ev.to)) {
        if (ev.quiet || ev.to === 'gone') { g._remove(o); if (o.zone === 'battlefield') { o.tapped = false; o.counters = null; o.attachedTo = null; } o.zone = ev.to === 'gone' ? 'gone' : ev.to; if (ev.to !== 'gone') g.you[ev.to].push(o); g.dirty(); }
        else g.move(o, ev.to);
      }
      if (o.zone === 'battlefield') {
        if (ev.tapped != null) o.tapped = !!ev.tapped;
        if (ev.counters) { const cs = {}; for (const k in ev.counters) if (ev.counters[k]) cs[k] = +ev.counters[k]; o.counters = Object.keys(cs).length ? cs : null; }
        g.dirty();
      }
      S.sync(); S.echo = null;
      D.T.run();
      D.T.settle();
    },
    setLife(ev) {
      const S = D.S, g = D.T.games[ev.seat];
      if (!g || g.eliminated || ev.life == null) return;
      S.sync(); S.echo = new Set(['life:' + g.seat]); g.you.life = +ev.life; S.sync(); S.echo = null;
      D.T.settle(); S.sync();
    },
    concede() { D.T.eliminate(D.H, 'conceded'); },

    // ── helpers ──────────────────────────────────────────────────────────────
    ref(o) { const r = { key: keyOf(o), name: o.def.name }; if (o.isToken) r.token = true; if (o.extId) r.ext = o.extId; return r; },
    /** A card as a prompt option: who controls it, where it is, and what a player would want to see. */
    opt(o) {
      const T = D.T, h = (T && T.games.find(x => x.you[o.zone] && x.you[o.zone].includes(o))) || o.home || D.H;
      const r = D.ref(o);
      r.seat = h.seat; r.zone = o.zone;
      if (o.zone === 'battlefield') {
        r.tapped = !!o.tapped;
        if (h.isCreature(o)) { const ch = h.chars(o); r.power = ch.power; r.toughness = ch.toughness; r.keywords = [...ch.keywords].filter(k => KW_SHOWN.has(k)); }
        if (o.counters && o.counters.loyalty != null) r.loyalty = o.counters.loyalty;
      } else if (o.def.cost && !o.def.isLand) r.cost = L.costText(o.def.cost);
      return r;
    },
    cardInfo(o) { return D.opt(o); },
    refMatches(o, t) { if (t == null) return false; if (typeof t === 'string') return keyOf(o) === t || o.extId === t || nameMatches(o, t); return (t.key && keyOf(o) === t.key) || (t.id != null && o.extId === String(t.id)) || (!t.key && t.id == null && t.name && nameMatches(o, t.name)); },
    pickFrom(cands, answer, max) {
      const out = [];
      for (const t of [].concat(answer || [])) {
        const o = cands.find(x => !out.includes(x) && D.refMatches(x, t));
        if (o) out.push(o);
        if (out.length >= max) break;
      }
      return out;
    },
    /** One of the person's own cards, by key / table id / name, in these zones (or on the stack). */
    findOwn(g, r, zones, except) {
      if (!r) return null;
      const all = [];
      for (const z of zones) for (const o of g.you[z]) if (!(except && except.includes(o))) all.push(o);
      return all.find(o => r.key && keyOf(o) === r.key) || all.find(o => r.id != null && o.extId === String(r.id)) || (r.name ? all.find(o => nameMatches(o, r.name)) : null) || null;
    },
    /** A card anywhere at the table by key (or a spell on the stack). */
    findAny(t) {
      const key = typeof t === 'string' ? t : t && t.key;
      if (!key && t && t.id != null) return D.H.findCard({ id: t.id });
      if (!key) return null;
      for (const it of D.T.stack) if (it.obj && keyOf(it.obj) === key) return it.kind === 'spell' ? it : it.obj;
      for (const g of D.T.games) for (const z of ZONES) for (const o of g.you[z]) if (keyOf(o) === key && !(o.stolen && z === 'exile' && o.stolen.held)) return o;
      return null;
    },
  };
  D.pilot = makeHumanPilot(D);
  return D;
}

/**
 * What a damage effect's wording lets it hit: { players: 'all' | 'opps' | null, creatures, walkers, battles, desc }.
 * "any target" is every player, creature, planeswalker and battle; "target player or planeswalker" names its kinds;
 * "target opponent" is the opponents only. `who` (the effect's target.who) decides when the text names none.
 */
/** "any target", "target creature or planeswalker", "which opponent" … for a damage aim read by read/damage.js. */
function aimDesc(a) {
  const ks = [a.creature && 'creature', a.player === 'all' && 'player', a.player === 'opps' && 'opponent', a.planeswalker && 'planeswalker', a.battle && 'battle'].filter(Boolean);
  if (a.player === 'all' && a.creature && a.planeswalker && a.battle) return 'any target';
  if (ks.length === 1 && a.player) return a.player === 'all' ? 'which player' : 'which opponent';
  return 'target ' + ks.join(' or ');
}
function anyTargetKinds(text, who, playersOnly) {
  const t = String(text || '').toLowerCase();
  if (/\bany (?:other )?target\b/.test(t)) return { players: 'all', creatures: true, walkers: true, battles: true, desc: 'any target' };
  const m = /\btarget ((?:creature|player|opponent|planeswalker|battle)(?:(?:,? or |, )(?:creature|player|opponent|planeswalker|battle))*)\b/.exec(t);
  if (m) {
    const ws = m[1];
    const k = { players: /\bplayer\b/.test(ws) ? 'all' : /\bopponent\b/.test(ws) ? 'opps' : null, creatures: /\bcreature\b/.test(ws), walkers: /\bplaneswalker\b/.test(ws), battles: /\bbattle\b/.test(ws) };
    k.desc = k.players && !k.creatures && !k.walkers && !k.battles ? (k.players === 'all' ? 'which player' : 'which opponent') : 'target ' + ws;
    return k;
  }
  if (who === 'target_opponent') return { players: 'opps', desc: 'which opponent' };
  if (who === 'target_player' || playersOnly) return { players: 'all', desc: 'which player' };
  return { players: 'all', creatures: true, walkers: true, battles: true, desc: 'any target' };
}

/** Stops as { mine: Set, theirs: Set } from { mine: [...], theirs: [...] } or a plain list (both). */
function normStops(x) {
  const pick = a => new Set([].concat(a || []).filter(s => STOP_STEPS.includes(s)));
  if (!x) return { mine: new Set(), theirs: new Set() };
  if (Array.isArray(x)) return { mine: pick(x), theirs: pick(x) };
  return { mine: pick(x.mine), theirs: pick(x.theirs) };
}
const KW_SHOWN = new Set(['flying', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'trample', 'vigilance', 'menace', 'reach', 'indestructible', 'hexproof', 'haste', 'infect', 'wither', 'unblockable', 'shadow', 'fear', 'intimidate', 'defender']);
/** Does this attacker have "you may exert it as it attacks" (and may it now)? { does: what "when you do" does } or null. */
function exertOption(g, o) {
  // P55e: "you may exert … as it attacks" read once by read/keyword.js (rdKw.exert: attack, once, does)
  const r = require('../sim/read/keyword').kw(o.def, 'exert');
  if (!r || !r.attack) return null;
  if (r.once && o.exertedKey === g.turnKey) return null;
  return { does: String(r.does || '').slice(0, 160) };
}
function summ(names) { const m = new Map(); for (const n of names) m.set(n, (m.get(n) || 0) + 1); return [...m].map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', '); }

/** A port over a synchronous adapter (no worker): tests and scripts. `send(event)` queues an event the person did unasked. */
function directPort(adapter) {
  const q = [];
  const sync = (v, what) => { if (v && typeof v.then === 'function') throw new Error(`adapter.${what} returned a promise: asynchronous adapters need runLive (worker.js)`); return v; };
  return {
    emit: op => sync(adapter.emit(op), 'emit'),
    ask: p => sync(adapter.ask ? adapter.ask(p) : null, 'ask'),
    next: ctx => (q.length ? q.shift() : sync(adapter.next ? adapter.next(ctx) : null, 'next')),
    poll: () => { const out = q.splice(0); if (adapter.poll) out.push(...(sync(adapter.poll(), 'poll') || [])); return out; },
    lookup: name => sync(adapter.lookup ? adapter.lookup(name) : null, 'lookup'),
    unread: rows => { if (adapter.unread) adapter.unread(rows); },
    send: ev => { q.push(ev); },
  };
}
/** Play a live game in this thread against a synchronous adapter. */
function playDirect(config, adapter) {
  const port = directPort(adapter);
  if (adapter.attach) adapter.attach(port.send);
  return playLive(config, port);
}

module.exports = { exertOption, playLive, playDirect, directPort, LiveTable, LIVE_CAPS, STEP_WINDOWS, STOP_STEPS, STEPS, anyTargetKinds };
