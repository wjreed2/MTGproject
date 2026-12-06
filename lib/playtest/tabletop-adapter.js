'use strict';
// The live driver's adapter (engine2/live/protocol.js) played out on the tabletop with three AI
// bot players (lib/playtest/table-client.js). See docs/30-playtest-vs-ai.md.
//
//   driver op  → the physical intents that show it on the table, then one `playtest.say` with the
//                op's text and the table objects to highlight, then a pause from the op's weight
//                and the table's pace (slower / normal / faster, pause, step).
//   prompt     → one `playtest.ask` to the person, answer back to the driver.
//   the person → read off the table: their battlefield, graveyard, exile, hand and library sizes and
//                life become `board` events; a card they put on the table becomes `play_land` /
//                `cast`; the panel's Attack and Done and the ordinary "pass turn" become `attack`,
//                `done` and `pass`; their changes to the AI players' cards and life become `ai_card` /
//                `set_life`.
//
// Never echo the bots' own doing back: after every action the bots settle (a round trip on each
// socket involved) and the adapter takes the table as it then is as "expected". Only a difference
// from that, seen while no bot is acting, is the person's doing.

const { emptyModel, applyOp } = require('../../engine2/live/protocol');

// shared/playtest.ts, as plain numbers
const PACE_FACTOR = { slower: 1.75, normal: 1, faster: 0.45 };
const PACE_BASE_MS = 2000;

/** Seconds of pause per op, in units of PACE_BASE_MS at normal speed (tuned by watching games). */
const PAUSE = {
  game_start: 1.2, turn: 1.1, say: 0.5, draw: 0.45, hidden: 0.35, move: 0.8, cast: 1.5, token: 0.8, tap: 0.4, counters: 0.45,
  attach: 0.6, transform: 0.7, control: 1.0, life: 0.5, poison: 0.5, cmd_damage: 0.35, attack: 1.6, blocks: 1.0, eliminated: 2.0, game_over: 2.0,
};
const TONE = { cast: 'cast', attack: 'attack', blocks: 'attack', eliminated: 'attack', game_over: 'attack', turn: 'info', game_start: 'info', say: 'info' };
// How long a question waits before the asker withdraws it (its default answer). A chance to respond waits for the
// person: it is shown only when they could respond, and the strip passes with one key.
const PROMPT_MS = { blockers: 120000, choose: 90000, yesno: 90000, respond: Infinity };

// Counter kinds the tabletop draws with their own token (shared/counters.ts, card scope); anything else is a labelled custom counter.
const COUNTER_IDS = new Set(('flying first-strike double-strike deathtouch lifelink trample vigilance haste hexproof indestructible menace reach shadow decayed exalted loyalty charge stun shield lore oil time fade age quest level verse finality bounty defense page blood brick storage spore ki divinity flood ice fate wish dream depletion mining luck study hatchling egg fuse burden incubation slime plague infection credit corpse doom echo gold silver gem growth hourglass supply death delay eon everything treasure coin invasion muster night day aim arrow blaze blessing blight bloodline book cage carrion contested corruption crystal curse despair devotion discovery dread ember eruption feeding fellowship fire flame foreshadow fungus fury glyph harmony hope hunger influence judgment knowledge memory omen pain petal phylactery plot pressure prey rally rust scroll soul strife tide training unity valor void vortex vow wind acorn').split(' '));
const PT_COUNTERS = { '+1/+1': 'p1p1', '-1/-1': 'm1m1', '+1/+0': 'p1p0', '+0/+1': 'p0p1', '+2/+2': 'p2p2', '-0/-1': 'm0m1', '-1/-0': 'm1m0', '-2/-2': 'm2m2' };
function counterType(kind) {
  const k = String(kind || '').trim();
  if (PT_COUNTERS[k]) return { type: PT_COUNTERS[k] };
  const id = k.toLowerCase().replace(/\s+/g, '-');
  if (COUNTER_IDS.has(id)) return { type: id };
  return { type: 'custom', label: k.slice(0, 16) || '?' };
}
/** The table's counters on a card as { kindKey: n }, kindKey = type, or "custom:label". */
function countersOn(view, cardId) {
  const out = {};
  for (const o of Object.values(view.objects)) if (o.kind === 'counter' && o.on === cardId) { const k = o.type === 'custom' ? 'custom:' + o.label : o.type; out[k] = (out[k] || 0) + o.value; }
  return out;
}
const TYPE_TO_KIND = Object.fromEntries(Object.entries(PT_COUNTERS).map(([k, v]) => [v, k]));
/** Table counters as the engine names them. */
function engineCounters(tc) {
  const out = {};
  for (const [k, n] of Object.entries(tc || {})) { const name = k.startsWith('custom:') ? k.slice(7) : TYPE_TO_KIND[k] || k.replace(/-/g, ' '); out[name] = (out[name] || 0) + n; }
  return out;
}

const norm = s => String(s || '').replace(/\s*\((back face|other half)\)\s*$/i, '').split(' // ')[0].trim().toLowerCase().replace(/\s+/g, ' ');
/** A table card's name ("A // B") against an engine name (a face, maybe "B (back face)"). */
const sameCard = (tableName, engineName) => {
  const f = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const w = f(String(engineName || '').replace(/\s*\((back face|other half)\)\s*$/i, ''));
  const t = f(tableName);
  return t === w || t.split(' // ').includes(w) || norm(tableName) === norm(engineName);
};
const sleep = ms => new Promise(r => { const t = setTimeout(r, Math.max(0, ms)); if (t.unref) t.unref(); });
const isLandType = tl => /\bLand\b/.test(tl || '');
const isCreatureType = tl => /\bCreature\b/.test(tl || '');
const isSpellType = tl => /\b(Instant|Sorcery)\b/.test(tl || '');
const rowFor = tl => (isLandType(tl) ? 'land' : isCreatureType(tl) ? 'creature' : 'other');
const shortName = n => String(n || '').split(',')[0].split(' // ')[0].trim();

/** Seat frames of the tabletop's long table (shared/layout.ts longLayout): { x, z, facing } per seat. */
function longSeats(n) {
  const SEAT_WIDTH = 0.95, SEAT_DEPTH = 0.55, CENTER_DEPTH = 0.5;
  const near = Math.ceil(n / 2), far = n - near, per = Math.max(near, far);
  const width = Math.max(per * SEAT_WIDTH, 1.4), depth = SEAT_DEPTH * 2 + CENTER_DEPTH;
  const seats = [];
  const row = (count, side, nums) => {
    for (let i = 0; i < count; i++) {
      const slot = width / count, idx = side === 1 ? i : count - 1 - i;
      seats[nums[i]] = { x: -width / 2 + slot * (idx + 0.5), z: (depth / 2) * side - (SEAT_DEPTH / 2) * side, facing: side === 1 ? 0 : Math.PI };
    }
  };
  const ns = [], fs = [];
  for (let s = 0; s < n; s++) (s < near ? ns : fs).push(s);
  row(near, 1, ns); row(far, -1, fs);
  return seats;
}
function seatLocal(seat, x, z) { const c = Math.cos(seat.facing), s = Math.sin(seat.facing), dx = x - seat.x, dz = z - seat.z; return { u: dx * c - dz * s, v: -dx * s - dz * c }; }
function seatPoint(seat, u, v) { const c = Math.cos(seat.facing), s = Math.sin(seat.facing); return { x: seat.x + u * c - v * s, z: seat.z - u * s - v * c }; }
/** SEAT_ZONES.command, padded: a card lying here is in the command zone. */
const inCommand = l => Math.abs(l.u - 0.319) < 0.07 && Math.abs(l.v - 0.199) < 0.075;
const onOwnSide = l => Math.abs(l.u) < 0.55 && l.v > -0.4 && l.v < 0.3;

/**
 * @param {object} o
 *   bots        Map<engineSeat, TableClient> for the AI seats (seated, decks loaded)
 *   humanSeat   the person's engine seat;  humanTab: their table seat;  humanId: their player id
 *   tabOf(e) / engOf(t)  engine seat ↔ table seat
 *   seatCount   table seats (long table)
 *   humanCommander  the person's commander name
 *   tokenFace(name, pt, typeLine) → Promise<CardFace|null>   a picture for a token
 *   lookup(name) → Promise<entry|null>   snapshot entry for a card outside the person's deck
 *   log(line)   diagnostics
 *   paceScale   multiplies every pause (tests: 0)
 *   promptMs    override prompt time limits (tests)
 */
class TabletopAdapter {
  constructor(o) {
    this.o = Object.assign({ log: () => {}, paceScale: 1, seatCount: 4 }, o);
    this.bots = o.bots;
    this.obs = [...o.bots.values()][0];            // whose copy of the table is read
    this.model = emptyModel();
    this.frames = longSeats(this.o.seatCount);
    this.ids = new Map();                           // engine key → table object id (cards on the table)
    this.zoneOf = new Map();                        // engine key → { seat (table), zone } for cards in piles
    this.expect = new Map();                        // table id → { key, tapped, counters } of the AI players' cards
    this.expectLife = new Map();                    // AI table seat → life the bots last left on its dial
    this.pileCounts = {};
    this.queue = [];                                // the person's events not yet taken by the driver
    this.waiting = null;                            // next() is waiting: wake it
    this.ctx = null;
    this.myTurn = null;                             // the person's turn at the table: { reached, passed } (a pass may come before next() asks)
    this.busy = 0;
    this.stopped = false;
    this.pt = null; this.usedSteps = 0; this.gateWaiters = [];
    this.answers = new Map();
    this.lastSignal = 0;
    this.known = new Set();                         // the person's table cards already told to the driver
    this.lastBoardSig = '';
    this.lastHandCount = null;
    this.promptN = 0;
    this.passTurn = false;
    this.passedThisTurn = new Set();
    this.stats = { ops: 0, says: 0, prompts: 0, autoPassed: 0, inward: {}, unmapped: 0, errors: 0 };
    this.send = null;
    this.checkTimer = null;
    for (const b of this.bots.values()) b.listen(m => this.onMessage(m, b));
  }

  attach(send) { this.send = send; }
  stop() { this.stopped = true; for (const w of this.gateWaiters.splice(0)) w(); for (const a of this.answers.values()) a(null); if (this.waiting) { const w = this.waiting; this.waiting = null; w(); } }

  // ── table helpers ──────────────────────────────────────────────────────────
  get view() { return this.obs.view; }
  tab(e) { return this.o.tabOf(e); }
  eng(t) { return this.o.engOf(t); }
  isAiSeat(e) { return e != null && this.bots.has(e); }
  botFor(e) { if (this.isAiSeat(e)) return this.bots.get(e); const a = this.view && this.view.turn && this.view.turn.activeSeat; const ae = a == null ? null : this.eng(a); return this.isAiSeat(ae) ? this.bots.get(ae) : this.obs; }
  obj(id) { return id && this.view ? this.view.objects[id] : null; }
  card(id) { const o = this.obj(id); return o && o.kind === 'card' ? o : null; }
  local(tabSeat, o) { return seatLocal(this.frames[tabSeat], o.x, o.z); }
  /** The table seat whose side of the table an object lies on. */
  sideOf(o) {
    for (let s = 0; s < this.frames.length; s++) { const l = seatLocal(this.frames[s], o.x, o.z); if (Math.abs(l.u) < 0.475 + 0.02 && l.v > -0.33 && l.v < 0.525) return s; }
    return null;
  }
  idOf(ref, engSeat) {
    if (!ref) return null;
    if (ref.ext && this.card(ref.ext)) return ref.ext;
    const id = ref.key && this.ids.get(ref.key);
    if (id && this.card(id)) return id;
    // by name, among cards on the table on that seat's side and not tied to another key
    const tab = engSeat == null ? null : this.tab(engSeat);
    const taken = new Set(this.ids.values());
    const want = norm(ref.name);
    if (!want) return null;
    const cands = Object.values(this.view.objects).filter(o => o.kind === 'card' && o.faceUp && o.face && norm(o.face.name) === want && !o.peek);
    const pick = cands.find(o => !taken.has(o.id) && (tab == null || this.sideOf(o) === tab)) || cands.find(o => tab == null || this.sideOf(o) === tab) || null;
    if (pick && ref.key) this.ids.set(ref.key, pick.id);
    return pick ? pick.id : null;
  }
  keyOfId(id) { for (const [k, v] of this.ids) if (v === id) return k; return null; }

  // ── messages from the table ────────────────────────────────────────────────
  onMessage(m, bot) {
    if (m.t === 'playtest' && m.m) {
      const pm = m.m;
      if (pm.k === 'state') this.setPace(pm.state);
      if (pm.k === 'answer' && this.answers.has(pm.promptId)) { const r = this.answers.get(pm.promptId); this.answers.delete(pm.promptId); r(pm); }
      if (pm.k === 'signal' && bot === this.obs) this.onSignal(pm.event);
    }
    if (bot === this.obs && (m.t === 'patch' || m.t === '_reconnected')) this.scheduleCheck();
    if (m.t === '_over' || m.t === '_lost') { if (this.o.onGone) this.o.onGone(m, bot); }
  }
  setPace(st) {
    this.pt = st;
    if (!st.pace.paused) this.usedSteps = st.pace.steps;
    for (const w of this.gateWaiters.splice(0)) w();
  }
  /** Before each visible action: hold while paused, unless a step was granted (one action per press). */
  async gate() {
    for (;;) {
      if (this.stopped) return;
      const p = this.pt && this.pt.pace;
      if (!p || !p.paused) return;
      if (p.steps > this.usedSteps) { this.usedSteps++; return; }
      await new Promise(r => this.gateWaiters.push(r));
    }
  }
  pauseMs(op) {
    const f = PACE_FACTOR[(this.pt && this.pt.pace.speed) || 'normal'] || 1;
    if (!op.weight && op.type !== 'game_start') return 0;
    return PACE_BASE_MS * f * (PAUSE[op.type] || 0.5) * this.o.paceScale;
  }

  onSignal(ev) {
    if (!ev || ev.seq <= this.lastSignal) return;
    this.lastSignal = ev.seq;
    const s = ev.signal;
    if (s.kind === 'done') { if (this.ctx && this.ctx.kind === 'respond') this.push({ type: 'done' }); return; }
    if (s.kind === 'attack') {
      if (!this.ctx || this.ctx.kind !== 'turn') { this.o.log('an attack outside the person\'s turn: ignored'); return; }
      const attackers = [];
      for (const a of s.attacks) { const c = this.card(a.id); const e = this.eng(a.seat); if (c && c.face && e != null) attackers.push({ card: { id: c.id, name: c.face.name }, seat: e }); }
      if (attackers.length) this.push({ type: 'attack', attackers, _ids: s.attacks.map(a => a.id) });
    }
  }
  /** One of the person's events: to the waiting driver, or (if the driver may take it any time) straight in. */
  push(ev) {
    this.stats.inward[ev.type] = (this.stats.inward[ev.type] || 0) + 1;
    if (ev.type !== 'board') this.o.log('the person: ' + JSON.stringify(clean(ev)).slice(0, 200));
    this.queue.push(ev);
    this.wake();
    if (!this.waiting && this.send && !['play_land', 'attack', 'pass', 'done', 'board'].includes(ev.type)) {
      const i = this.queue.indexOf(ev);
      if (i >= 0) { this.queue.splice(i, 1); this.send(clean(ev)); }
    }
  }
  wake() { if (this.waiting) { const w = this.waiting; this.waiting = null; w(); } }

  scheduleCheck() {
    if (this.checkTimer || this.stopped) return;
    this.checkTimer = setTimeout(() => { this.checkTimer = null; this.check(); }, 350);
    if (this.checkTimer.unref) this.checkTimer.unref();
  }
  /** The person's doing, seen as a difference from what the bots last left. */
  check() {
    if (this.stopped || !this.view) return;
    if (this.busy) { this.scheduleCheck(); return; }
    // the active seat moved off the person: they passed the turn (even while the engine is still busy with
    // something they did, e.g. their spell resolving: the pass waits for the driver's next question)
    const active = this.view.turn ? this.view.turn.activeSeat : null;
    const t = this.myTurn;
    if (t && !t.passed) {
      if (active === this.o.humanTab) t.reached = true;
      else if (t.reached) { t.passed = true; this.wake(); }
    }
    // AI players' cards and life changed by the person
    for (const [id, ex] of [...this.expect]) {
      const c = this.card(id);
      if (!c) {
        this.expect.delete(id);
        if (this.ids.get(ex.key) === id) this.ids.delete(ex.key);
        this.push({ type: 'ai_card', key: ex.key, to: this.whereDidItGo(ex) });
        continue;
      }
      if (!!c.tapped !== !!ex.tapped) { this.o.log(`tap differs: ${id} ${c.face && c.face.name} key ${ex.key} table ${c.tapped} expected ${ex.tapped}`); ex.tapped = !!c.tapped; this.push({ type: 'ai_card', key: ex.key, tapped: !!c.tapped }); }
      const tc = countersOn(this.view, id);
      if (sig(tc) !== sig(ex.counters)) { ex.counters = tc; this.push({ type: 'ai_card', key: ex.key, counters: engineCounters(tc) }); }
    }
    for (const [tab, life] of [...this.expectLife]) {
      const t = this.obj('trk-life-' + tab);
      const now = t && t.values ? t.values[0] : null;
      if (now != null && now !== life) { this.expectLife.set(tab, now); this.push({ type: 'set_life', seat: this.eng(tab), life: now }); }
    }
    this.snapshotPiles();
    // a spell the person put on the table outside their turn (a response): straight to the driver
    if (!this.waiting) for (const ev of this.newPlays(!!(this.ctx && this.ctx.kind === 'turn'))) this.push(ev);
    this.wake();
  }
  whereDidItGo(ex) {
    const before = this.pileCounts, now = this.countPiles();
    const owner = ex.ownerTab;
    for (const z of ['graveyard', 'exile', 'library']) if ((now[owner + ':' + z] || 0) > (before[owner + ':' + z] || 0)) return z;
    if ((now[owner + ':hand'] || 0) > (before[owner + ':hand'] || 0)) return 'hand';
    return ex.token ? 'gone' : 'graveyard';
  }
  countPiles() {
    const out = {};
    for (const o of Object.values(this.view.objects)) if (o.kind === 'pile' && o.owner != null && ['graveyard', 'exile', 'library'].includes(o.role)) out[o.owner + ':' + o.role] = (out[o.owner + ':' + o.role] || 0) + o.count;
    for (const s of Object.keys(this.view.hands || {})) out[s + ':hand'] = this.view.hands[s].count;
    return out;
  }
  snapshotPiles() { this.pileCounts = this.countPiles(); }

  /** After the bots act: what the table now shows of the AI players' things is what they meant. */
  settle() {
    const live = new Set();
    for (const [key, id] of this.ids) {
      const c = this.card(id);
      if (!c) { this.ids.delete(key); continue; }
      const seat = Number(String(key).split(':')[0]);
      const ctl = this.model.where.get(key);
      const aiSide = ctl ? this.isAiSeat(ctl.seat) && ctl.zone === 'battlefield' : this.isAiSeat(seat);
      if (aiSide) { this.expect.set(id, { key, tapped: !!c.tapped, counters: countersOn(this.view, id), ownerTab: c.owner, token: !!c.isToken }); live.add(id); }
    }
    for (const id of [...this.expect.keys()]) if (!live.has(id)) this.expect.delete(id);
    for (const e of this.bots.keys()) { const t = this.obj('trk-life-' + this.tab(e)); if (t && t.values) this.expectLife.set(this.tab(e), t.values[0]); }
    this.snapshotPiles();
  }
  async barrier(bots) {
    const list = [...new Set(bots.filter(Boolean))];
    for (const b of list) await b.sync();
    if (!list.includes(this.obs)) await this.obs.sync();
  }

  // ── the person's side, read off the table ──────────────────────────────────
  humanCards() {
    const tab = this.o.humanTab, fr = this.frames[tab], out = [];
    const theirs = new Set(this.ids.values());
    for (const o of Object.values(this.view.objects)) {
      if (o.kind !== 'card' || o.owner !== tab || o.peek || !o.faceUp || !o.face) continue;
      const l = seatLocal(fr, o.x, o.z);
      // a card of theirs an AI player controls lies on that player's side
      const side = this.sideOf(o);
      if (side != null && side !== tab && theirs.has(o.id)) continue;
      out.push({ o, l, command: inCommand(l) });
    }
    return out;
  }
  /**
   * Whether the person could respond to something right now, read off the table (their hand is only a count to the
   * bots): an untapped mana source with a card in hand, or a permanent with an activated ability they could use (one
   * that is not just mana; a {T} ability only while untapped). When unsure it says yes.
   */
  canRespond() {
    const hand = this.obs.handCount(this.o.humanTab);
    let mana = 0, ability = false;
    for (const { o, command } of this.humanCards()) {
      if (command) continue;
      const tl = o.face.typeLine || '', text = o.face.oracleText || '';
      if (/^(Instant|Sorcery)\b/.test(tl)) continue;            // a spell of theirs lying on the table, not a permanent
      const abilities = activatedAbilities(text);
      if (!o.tapped && (/\bLand\b/.test(tl) || abilities.some(a => a.mana && a.tap))) mana++;
      if (abilities.some(a => !a.mana && (!a.tap || !o.tapped))) ability = true;
    }
    return ability || (mana > 0 && hand > 0);
  }
  /** New cards of the person's on the table: lands played, spells cast. Marks them known. */
  newPlays(turn) {
    const out = [];
    const hand = this.view.hands && this.view.hands[String(this.o.humanTab)] ? this.view.hands[String(this.o.humanTab)].count : 0;
    const fromHand = this.lastHandCount != null && hand < this.lastHandCount;
    for (const { o, command } of this.humanCards()) {
      if (this.known.has(o.id)) continue;
      this.known.add(o.id);
      if (command || o.isToken) continue;
      const tl = o.face.typeLine || '';
      const wasCommander = norm(o.face.name) === norm(this.o.humanCommander);
      if (isLandType(tl)) { if (turn && fromHand) out.push({ type: 'play_land', card: { id: o.id, name: o.face.name } }); continue; }
      if (fromHand || wasCommander) out.push({ type: 'cast', card: { id: o.id, name: o.face.name }, from: wasCommander && !fromHand ? 'command' : 'hand' });
    }
    this.lastHandCount = hand;
    return out;
  }
  async board() {
    const tab = this.o.humanTab;
    const bf = [], command = [];
    for (const { o, command: inCmd } of this.humanCards()) {
      const c = { id: o.id, name: o.face.name };
      const key = this.keyOfId(o.id); if (key) c.key = key;
      if (inCmd) { command.push(c); continue; }
      if (isSpellType(o.face.typeLine)) continue;   // a spell lying on the table is being cast, not a permanent
      c.tapped = !!o.tapped; c.counters = engineCounters(countersOn(this.view, o.id));
      if (o.isToken) { c.token = true; if (o.face.power != null) c.pt = `${o.face.power}/${o.face.toughness}`; c.typeLine = o.face.typeLine || 'Token Creature'; }
      bf.push(c);
    }
    const piles = {};
    try {
      const r = await this.obs.request({ t: 'playtest.read' });
      for (const p of r.piles || []) if (p.owner === tab) piles[p.role] = (piles[p.role] || []).concat(p.cards.map(f => ({ name: f.name })));
    } catch { /* keep the last */ }
    const life = this.obj('trk-life-' + tab);
    const lib = this.obs.pile(tab, 'library');
    return { type: 'board', life: life && life.values ? life.values[0] : undefined, hand: this.obs.handCount(tab), library: lib ? lib.count : 0,
      battlefield: bf, graveyard: piles.graveyard || [], exile: piles.exile || [], command };
  }

  // ── the driver asks for the person's next move ─────────────────────────────
  async next(ctx) {
    this.ctx = Object.assign({}, ctx);
    // a "done" or an attack left over from before this question is not an answer to it
    this.queue = this.queue.filter(e => e.type !== 'done' && (ctx.kind === 'turn' || e.type !== 'attack'));
    if (ctx.kind === 'turn') {
      if (!this.myTurn) this.myTurn = { reached: false, passed: false };
      if (!this.myTurn.passed) await this.handTurnTo(this.o.humanTab);
      if (this.view.turn && this.view.turn.activeSeat === this.o.humanTab) this.myTurn.reached = true;
    }
    try {
      for (;;) {
        if (this.stopped) return { type: ctx.kind === 'turn' ? 'pass' : 'done' };
        // (1) events already seen, in order; play/cast before the board that shows them
        const plays = this.newPlays(ctx.kind === 'turn');
        for (const p of plays) this.queue.push(p);
        const i = this.queue.findIndex(e => ctx.kind === 'turn' || !['play_land', 'attack', 'pass'].includes(e.type));
        const head = i >= 0 ? this.queue[i] : null;
        if (head && head.type !== 'attack' && head.type !== 'done') { this.queue.splice(i, 1); return clean(head); }
        // (2) the board, whenever it changed (before an attack or a pass, so the driver sees what attacks)
        const b = await this.board();
        const s = sig(b);
        if (s !== this.lastBoardSig) {
          this.lastBoardSig = s;
          if (process.env.PLAYTEST_DEBUG_OPS) this.o.log('board ' + JSON.stringify({ life: b.life, hand: b.hand, bf: (b.battlefield || []).map(c => c.name + (c.tapped ? '(T)' : '')) }).slice(0, 400));
          return b;
        }
        if (head) { this.queue.splice(i, 1); return clean(head); }
        if (ctx.kind === 'turn' && this.myTurn && this.myTurn.passed) return { type: 'pass' };
        await new Promise(r => { this.waiting = r; });
      }
    } finally { this.waiting = null; }
  }

  // ── turns at the table ─────────────────────────────────────────────────────
  /** Make the table's turn marker show `tabSeat`: an AI player whose turn it is passes on. */
  async handTurnTo(tabSeat) {
    for (let guard = 0; guard < 6; guard++) {
      const a = this.view.turn ? this.view.turn.activeSeat : null;
      if (a === tabSeat) return;
      if (a == null) {
        const e = this.eng(tabSeat);
        if (!this.isAiSeat(e)) return;
        this.bots.get(e).send({ t: 'turn.pass' });
        await this.barrier([this.bots.get(e)]);
        continue;
      }
      const e = this.eng(a);
      if (!this.isAiSeat(e)) return;    // the person's turn: only they pass it
      this.bots.get(e).send({ t: 'turn.pass' });
      await this.barrier([this.bots.get(e)]);
    }
  }

  // ── operations ─────────────────────────────────────────────────────────────
  async emit(op) {
    applyOp(this.model, op);
    if (process.env.PLAYTEST_DEBUG_OPS) this.o.log('op ' + JSON.stringify(op).slice(0, 300));
    if (this.stopped) return;
    this.stats.ops++;
    const wait = this.pauseMs(op);
    if (op.type === 'say' && !this.showSay(op)) return;
    if (op.type === 'turn') { this.passTurn = false; this.passedThisTurn.clear(); } // "Pass this turn" lasts until the next turn
    if (op.type === 'turn' && op.seat !== this.o.humanSeat) { this.ctx = null; this.myTurn = null; }
    if (op.type === 'turn' && op.seat === this.o.humanSeat) this.myTurn = { reached: false, passed: false };
    if (wait > 0) await this.gate();
    let hl = [];
    this.busy++;
    try {
      if (!op.echo) hl = (await this.perform(op)) || [];
      else hl = this.echoIds(op);
    } catch (e) {
      this.stats.errors++;
      this.o.log(`op ${op.seq} ${op.type}: ${(e && e.message) || e}`);
    } finally {
      try { this.settle(); } catch { /* table gone */ }
      this.busy--;
    }
    await this.announce(op, hl);
    if (wait > 0) await sleep(wait);
    this.scheduleCheck();
  }
  showSay(op) {
    // the engine's play-by-play: keep what no other op shows (triggers, abilities, removal), drop repeats of ops
    const t = op.text || '';
    if (!op.weight) return false;
    if (/: (create|draws?|discard|attach|untap|tap|cast|play|put .+ onto the battlefield|search: a card → hand)\b/.test(t)) return false;
    if (/^✗/.test(t)) return false;
    if (/: attack with /.test(t)) return false;        // the attack op says it, with whom each attacker goes at                  // "✗ X is out": the eliminated op says it
    if (/choosing mode \d+ of \d+/i.test(t)) return false; // the engine's bookkeeping, not a play
    return true;
  }
  async announce(op, ids) {
    const text = String(op.text || '').slice(0, 200);
    if (!text) return;
    const bot = this.isAiSeat(op.seat) ? this.bots.get(op.seat) : this.botFor(null);
    const tone = TONE[op.type] || 'action';
    const live = [...new Set(ids.filter(id => this.obj(id)))].slice(0, 12);
    // the table takes at most 8 lines per 4 s from one player: keep them apart
    const gap = this.o.minSayGapMs == null ? 520 : this.o.minSayGapMs;
    const wait = (bot._nextSayAt || 0) - Date.now();
    if (wait > 0) await sleep(wait);
    bot._nextSayAt = Date.now() + gap;
    bot.send({ t: 'playtest.say', text: this.wording(op, text), ids: live, tone });
    this.stats.says++;
  }
  /** The engine's lines, put the way a person at the table would say them. */
  wording(op, text) {
    if (op.type === 'turn' && op.seat === this.o.humanSeat) return `${text}. Untap, draw and play; press Pass turn when you are done.`;
    let m;
    if (op.type === 'cast' && (m = /^(.+?): cast (.+?)( from (?:command|graveyard|exile|library|hand))?(?: with [^]+?)? for \d+(?: — targeting .*)?$/.exec(text))) {
      const from = m[3] ? m[3].replace(' from command', ' from the command zone').replace(' from ', ' from their ') .replace('their the', 'the') : '';
      const tg = (op.targets || []).map(t => t.name).filter(Boolean);
      return `${m[1]} casts ${m[2]}${from}${tg.length ? ' targeting ' + tg.join(', ') : ''}`.slice(0, 200);
    }
    if (op.type === 'say' && (m = /^(.+?): activate (.+?): /.exec(text))) return `${m[1]} activates ${m[2]}`;
    if (op.type === 'say' && (m = /^(.+?): (.+?) triggers \((.+?)\)(.*)$/.exec(text))) return `${m[1]}: ${m[2]} triggers${m[4] || ''}`;
    if (op.type === 'say' && (m = /^(.+?): (destroy|exile|return|sacrifice|bounce|counter|mill) (.+)$/.exec(text))) {
      const what = m[3].replace(/^(.+?)'s \1$/, '$1');   // "Talrand's Talrand, Sky Summoner" → the commander by name
      return `${m[1]} ${m[2]}s ${what}`;
    }
    return text;
  }
  echoIds(op) {
    const out = [];
    for (const r of op.cards || (op.card ? [op.card] : [])) { const id = this.idOf(r, op.toSeat != null ? op.toSeat : op.seat); if (id) out.push(id); }
    if (op.type === 'move' && op.card && op.to && op.to !== 'battlefield' && op.to !== 'stack') { this.ids.delete(op.card.key); this.zoneOf.set(op.card.key, { seat: this.tab(op.toSeat), zone: op.to }); }
    return out;
  }

  async perform(op) {
    switch (op.type) {
      case 'game_start': return this.gameStart(op);
      case 'turn':
        await this.handTurnTo(this.tab(op.seat));
        if (op.seat === this.o.humanSeat && this.myTurn && this.view.turn && this.view.turn.activeSeat === this.o.humanTab) this.myTurn.reached = true;
        return [];
      case 'draw': return this.draw(op);
      case 'hidden': return this.hidden(op);
      case 'move': case 'cast': return this.move(op);
      case 'token': return this.tokens(op);
      case 'tap': return this.tap(op);
      case 'counters': return this.counters(op);
      case 'attach': return this.attachTo(op);
      case 'transform': return this.transform(op);
      case 'control': return this.control(op);
      case 'life': return this.life(op);
      case 'cmd_damage': return this.cmdDamage(op);
      case 'attack': return (op.attackers || []).map(a => this.idOf(a.card, op.seat)).filter(Boolean);
      case 'blocks': { const out = []; for (const b of op.blocks || []) { out.push(this.idOf(b.attacker, null)); for (const x of b.blockers) out.push(this.idOf(x, op.seat)); } return out.filter(Boolean); }
      // TODO(tabletop): the engine now runs the person's seat too (engine2/live/protocol.js has every shape).
      // Ops to show: step (every step of every turn: a phase strip / animation cue), trigger / ability (on the
      // stack, with targets) and resolve (off it), combat_damage (attacker → creature or player, with amounts
      // and deaths), pt and damage (a creature's current P/T and marked damage), player_counters (poison,
      // energy, experience: absolute values), refused (private: why an intent was refused), drawn / hand
      // (private: the person's own cards). Until then they are no-ops here; their state also arrives through
      // the ops this adapter does handle.
      default: return [];
    }
  }

  async gameStart(op) {
    for (const s of op.seats) {
      for (const c of s.commander || []) { const id = this.idOf(c, s.seat); if (!id) this.stats.unmapped++; }
      if (this.isAiSeat(s.seat)) {
        const b = this.bots.get(s.seat), lib = b.pile(b.seat, 'library');
        const have = b.hand().length;
        if (lib && s.hand > have) b.send({ t: 'pile.draw', pileId: lib.id, count: s.hand - have, to: 'hand' });
      }
    }
    await this.barrier([...this.bots.values()]);
    return [];
  }
  async draw(op) {
    if (!this.isAiSeat(op.seat)) return [];       // the person draws for themselves (the line says so)
    const b = this.bots.get(op.seat), lib = b.pile(b.seat, 'library');
    if (lib) { b.send({ t: 'pile.draw', pileId: lib.id, count: op.count, to: 'hand' }); await this.barrier([b]); }
    return lib ? [lib.id] : [];
  }
  async hidden(op) {
    if (!this.isAiSeat(op.seat)) return [];
    const b = this.bots.get(op.seat), lib = b.pile(b.seat, 'library');
    if (!lib) return [];
    if (op.from === 'hand' && op.to === 'library') {
      for (const c of b.hand().slice(-op.count)) b.send({ t: 'hand.toPile', cardId: c.id, pileId: lib.id, position: 'bottom' });
    } else if (op.from === 'library' && op.to === 'hand') b.send({ t: 'pile.draw', pileId: lib.id, count: op.count, to: 'hand' });
    await this.barrier([b]);
    return [lib.id];
  }

  /** A card changes zone (and maybe seat). */
  async move(op) {
    const out = [];
    for (const ref of op.cards || [op.card]) {
      const id = await this.moveOne(op, ref);
      if (id) out.push(id);
    }
    for (const t of op.targets || []) { const id = this.idOf(t, null); if (id) out.push(id); }
    return out;
  }
  async moveOne(op, ref) {
    const from = op.from, to = op.to, fromE = op.fromSeat, toE = op.toSeat;
    const toTab = this.tab(toE), ownerE = Number(String(ref.key).split(':')[0]);
    const ownerTab = this.tab(ownerE);
    const actor = this.isAiSeat(toE) ? this.bots.get(toE) : this.isAiSeat(fromE) ? this.bots.get(fromE) : this.botFor(null);
    const name = ref.name || ref.guess;
    // ── out of a hidden zone of an AI player ──
    if ((from === 'hand' || from === 'library') && this.isAiSeat(fromE)) {
      const b = this.bots.get(fromE), lib = b.pile(b.seat, 'library');
      if (to === 'hand' || to === 'library' || to === 'gone' || !name) { if (from === 'library' && to === 'hand' && lib) { b.send({ t: 'pile.draw', pileId: lib.id, count: 1, to: 'hand' }); await this.barrier([b]); } return null; }
      if (from === 'hand') {
        const r = await b.request({ t: 'playtest.arrange', want: [{ name, to: 'hand' }] });
        const h = (r.hand || []).find(c => sameCard(c.name, name));
        if (!h) { this.stats.unmapped++; this.o.log(`no ${name} in ${b.name}'s hand or library`); return null; }
        if (to === 'battlefield' || to === 'stack') {
          const face = (b.hand().find(c => c.id === h.id) || {}).face || {};
          const at = (await b.spots(to === 'stack' ? 'stack' : rowFor(face.typeLine), 1, to === 'battlefield' && isLandType(face.typeLine) ? name : undefined))[0];
          b.send({ t: 'hand.play', cardId: h.id, x: at.x, z: at.z, faceUp: true, rot: at.rot });
          if (op.tapped) b.send({ t: 'card.tap', ids: [h.id], tapped: true });
          this.ids.set(ref.key, h.id); this.zoneOf.delete(ref.key);
          await this.barrier([b]);
          return h.id;
        }
        // discarded, exiled from hand, put into the command zone
        b.send({ t: 'hand.toZone', cardId: h.id, seat: this.tab(toE), zone: to === 'command' ? 'command' : to });
        this.zoneOf.set(ref.key, { seat: toTab, zone: to });
        await this.barrier([b]);
        return this.pileId(toTab, to);
      }
      // from the library: bring it to the top, then off the top
      const r = await b.request({ t: 'playtest.arrange', want: [{ name, to: 'top' }] });
      const top = (r.top || [])[0];
      if (!top || !r.libraryId) { this.stats.unmapped++; return null; }
      if (to === 'graveyard' || to === 'exile') {
        b.send({ t: 'pile.moveTop', pileId: r.libraryId, count: 1, toZone: to, position: 'top' });
        this.zoneOf.set(ref.key, { seat: toTab, zone: to });
        await this.barrier([b]);
        return this.pileId(toTab, to);
      }
      const id = await this.takeToTable(b, r.libraryId, top.id, name, ownerTab);
      if (id) await this.place(actor, id, ref.key, to, toE, op.tapped);
      return id;
    }
    // ── the person's hidden cards: they move those themselves ──
    if ((from === 'hand' || from === 'library') && !this.isAiSeat(fromE)) return null;
    // ── out of a graveyard or exile ──
    if (from === 'graveyard' || from === 'exile') {
      const src = this.zoneOf.get(ref.key);
      const pileOwner = src ? src.seat : this.tab(fromE);
      const pile = this.pileObj(pileOwner, from);
      if (!pile || !name) return null;
      const r = await this.obs.request({ t: 'playtest.read', pileIds: [pile.id] });
      const p = (r.piles || [])[0];
      const k = p ? p.cards.findIndex(c => sameCard(c.name, name)) : -1;
      if (k < 0) { this.stats.unmapped++; return null; }
      const cardId = p.ids[k];
      if (to === 'hand' && this.isAiSeat(toE)) {
        this.bots.get(toE).send({ t: 'pile.take', pileId: pile.id, cardId, to: 'hand' });
        await this.barrier([this.bots.get(toE)]);
        this.zoneOf.delete(ref.key);
        return null;
      }
      const id = await this.takeToTable(actor, pile.id, cardId, name, pileOwner);
      if (!id) return null;
      if (to === 'hand') { actor.send({ t: 'card.toHand', ids: [id], seat: toTab }); this.ids.delete(ref.key); await this.barrier([actor]); return null; }
      if (to === 'graveyard' || to === 'exile' || to === 'library' || to === 'command') {
        actor.send({ t: 'card.toZone', ids: [id], seat: toTab, zone: to });
        this.ids.delete(ref.key); this.zoneOf.set(ref.key, { seat: toTab, zone: to });
        await this.barrier([actor]);
        return this.pileId(toTab, to);
      }
      await this.place(actor, id, ref.key, to, toE, op.tapped);
      return id;
    }
    // ── a card on the table (battlefield, stack, command zone) ──
    const id = this.idOf(ref, from === 'battlefield' ? fromE : from === 'command' ? ownerE : fromE);
    if (!id) { this.stats.unmapped++; this.o.log(`op ${op.seq}: cannot find ${name || ref.key} on the table`); return null; }
    if (to === 'battlefield' || to === 'stack') {
      // the person's spell resolving lies where they put it
      if (!this.isAiSeat(toE) && from === 'stack') return id;
      await this.place(actor, id, ref.key, to, toE, op.tapped);
      return id;
    }
    if (to === 'hand') {
      actor.send({ t: 'card.toHand', ids: [id], seat: ownerTab });
      this.ids.delete(ref.key); this.known.delete(id);
      await this.barrier([actor]);
      return null;
    }
    if (to === 'gone') { actor.send({ t: 'card.toZone', ids: [id], seat: ownerTab, zone: 'graveyard' }); this.ids.delete(ref.key); await this.barrier([actor]); return null; }
    actor.send({ t: 'card.toZone', ids: [id], seat: toTab, zone: to === 'phased' ? 'exile' : to });
    // (a commander going home stays a card on the table, in its command zone)
    if (to === 'command') this.ids.set(ref.key, id);
    else { this.ids.delete(ref.key); this.known.delete(id); this.zoneOf.set(ref.key, { seat: toTab, zone: to }); }
    await this.barrier([actor]);
    return to === 'command' ? id : this.pileId(toTab, to);
  }
  pileObj(tab, role) { return this.obs.pile(tab, role); }
  pileId(tab, role) { const p = this.pileObj(tab, role); return p ? p.id : null; }
  /** A card out of a pile onto the table (beside the pile); its new id. */
  async takeToTable(bot, pileId, cardId, name, ownerTab) {
    const before = new Set(Object.keys(this.view.objects));
    bot.send({ t: 'pile.take', pileId, cardId, to: 'table' });
    await this.barrier([bot]);
    const fresh = Object.values(this.view.objects).find(o => !before.has(o.id) && o.kind === 'card' && o.face && sameCard(o.face.name, name));
    return fresh ? fresh.id : null;
  }
  /** Move a table card to its place on seat `toE`'s side: a battlefield row, or the stack. */
  async place(bot, id, key, to, toE, tapped) {
    const c = this.card(id);
    if (!c) return;
    const pb = this.isAiSeat(toE) ? this.bots.get(toE) : bot;
    const tl = c.face ? c.face.typeLine : '';
    let at;
    if (this.isAiSeat(toE)) at = (await pb.spots(to === 'stack' ? 'stack' : rowFor(tl), 1, to === 'battlefield' && isLandType(tl) ? c.face.name : undefined))[0];
    else {
      // on the person's side: the middle of their creature row, a little apart from what is there
      const fr = this.frames[this.tab(toE)];
      at = Object.assign(seatPoint(fr, -0.3 + Math.random() * 0.6, to === 'stack' ? 0.4 : -0.075), { rot: fr.facing });
    }
    bot.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: at.rot }] });
    if (tapped != null && !!tapped !== !!c.tapped) bot.send({ t: 'card.tap', ids: [id], tapped: !!tapped });
    if (key) { this.ids.set(key, id); this.zoneOf.delete(key); }
    await this.barrier([bot]);
  }

  async tokens(op) {
    const b = this.isAiSeat(op.seat) ? this.bots.get(op.seat) : null;
    const out = [];
    if (!b) return out;   // tokens for the person: they make them (the line says so)
    const byFace = new Map();
    for (const t of op.cards) { const k = t.name + '|' + (t.pt || ''); if (!byFace.has(k)) byFace.set(k, []); byFace.get(k).push(t); }
    for (const list of byFace.values()) {
      const t0 = list[0];
      const face = await this.o.tokenFace(t0.name, t0.pt, t0.typeLine, t0.colors);
      if (!face) { this.stats.unmapped += list.length; continue; }
      const spots = await b.spots(isCreatureType(t0.typeLine) ? 'creature' : 'other', list.length);
      const before = new Set(Object.keys(this.view.objects));
      list.forEach((t, k) => { const at = spots[k] || spots[spots.length - 1]; b.send({ t: 'card.spawn', face, x: at.x, z: at.z, isToken: true }); });
      await this.barrier([b]);
      const fresh = Object.values(this.view.objects).filter(o => !before.has(o.id) && o.kind === 'card' && o.isToken && o.owner === b.seat).sort((x, y) => x.order - y.order);
      const tap = [];
      list.forEach((t, k) => { const o = fresh[k]; if (!o) return; this.ids.set(t.key, o.id); out.push(o.id); if (t.tapped) tap.push(o.id); });
      if (tap.length) { b.send({ t: 'card.tap', ids: tap, tapped: true }); await this.barrier([b]); }
    }
    return out;
  }
  async tap(op) {
    const ids = op.keys.map((k, i) => this.idOf({ key: k, name: op.names && op.names[i] }, op.seat)).filter(Boolean);
    const change = ids.filter(id => !!(this.card(id) || {}).tapped !== !!op.tapped);
    if (change.length) { const b = this.botFor(op.seat); b.send({ t: 'card.tap', ids: change, tapped: !!op.tapped }); await this.barrier([b]); }
    return ids;
  }
  async counters(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id) return [];
    const b = this.botFor(op.seat);
    const have = countersOn(this.view, id);
    const want = {};
    for (const [k, n] of Object.entries(op.counters || {})) { const ct = counterType(k); const kk = ct.type === 'custom' ? 'custom:' + ct.label : ct.type; want[kk] = { ct, n: (want[kk] ? want[kk].n : 0) + n }; }
    for (const [kk, w] of Object.entries(want)) { const d = w.n - (have[kk] || 0); if (d) b.send({ t: 'counter.add', cardId: id, type: w.ct.type, delta: d, ...(w.ct.label ? { label: w.ct.label } : {}) }); }
    for (const [kk, n] of Object.entries(have)) if (!want[kk] && n) { const custom = kk.startsWith('custom:'); b.send({ t: 'counter.add', cardId: id, type: custom ? 'custom' : kk, delta: -n, ...(custom ? { label: kk.slice(7) } : {}) }); }
    await this.barrier([b]);
    return [id];
  }
  /** An aura or equipment attached (the op 'attach'; not `attach(send)`, the driver's events port). */
  async attachTo(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id) return [];
    const b = this.botFor(op.seat);
    if (op.to) {
      const host = this.card(this.idOf(op.to, null));
      if (host) {
        // tucked under its host, its top edge showing
        const fr = this.frames[this.sideOf(host) != null ? this.sideOf(host) : b.seat];
        const l = seatLocal(fr, host.x, host.z), at = seatPoint(fr, l.u + 0.012, l.v + 0.03);
        b.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: host.rot }] });
        b.send({ t: 'obj.move', moves: [{ id: host.id, x: host.x, z: host.z, rot: host.rot }] });
        await this.barrier([b]);
        return [id, host.id];
      }
    } else if (this.isAiSeat(op.seat)) {
      const at = (await b.spots('other', 1))[0];
      b.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: at.rot }] });
      await this.barrier([b]);
    }
    return [id];
  }
  async transform(op) {
    const id = this.idOf(op.card, op.seat);
    const c = this.card(id);
    if (c && c.face && c.face.backImageUrl && norm(op.name) !== norm(c.face.name)) { const b = this.botFor(op.seat); b.send({ t: 'card.transform', id }); await this.barrier([b]); }
    return id ? [id] : [];
  }
  async control(op) {
    const id = this.idOf(op.card, op.fromSeat);
    if (!id) return [];
    const b = this.isAiSeat(op.toSeat) ? this.bots.get(op.toSeat) : this.botFor(op.fromSeat);
    await this.place(b, id, op.card.key, 'battlefield', op.toSeat, op.tapped);
    return [id];
  }
  async life(op) {
    const tab = this.tab(op.seat), id = 'trk-life-' + tab, t = this.obj(id);
    if (!t || !t.values) return [];
    const d = op.life - t.values[0];
    if (d) { const b = this.botFor(op.seat); b.send({ t: 'tracker.adjust', id, index: 0, delta: d }); await this.barrier([b]); }
    return [id];
  }
  async cmdDamage(op) {
    const id = 'trk-cmd-' + this.tab(op.seat), t = this.obj(id), src = this.tab(op.fromSeat);
    if (!t || !t.values) return [];
    const d = op.total - (t.values[src] || 0);
    if (d) { const b = this.botFor(op.fromSeat); b.send({ t: 'tracker.adjust', id, index: src, delta: d }); await this.barrier([b]); }
    return [id];
  }

  // ── questions ──────────────────────────────────────────────────────────────
  async ask(p) {
    if (this.stopped) return null;
    if (p.kind !== 'respond') this.stats.prompts++;
    await this.gate();
    const asker = this.isAiSeat(p.source) ? this.bots.get(p.source) : this.botFor(null);
    switch (p.kind) {
      case 'blocks': {
        const map = new Map();
        for (const a of p.attackers) { const id = this.idOf(a, a.from); if (id) map.set(id, a); }
        if (!map.size) return null;
        const r = await this.question(asker, { kind: 'blockers', text: p.text, attackers: [...map.keys()] });
        if (!r) return null;
        const out = new Map();
        for (const x of r.blocks || []) {
          const a = map.get(x.attacker); if (!a) continue;
          const bc = this.card(x.blocker);
          const opt = p.blockers.find(o => o.ext === x.blocker) || p.blockers.find(o => bc && bc.face && norm(o.name) === norm(bc.face.name) && !(out.get(a.key) || []).includes(o.key));
          if (!opt) continue;
          out.set(a.key, (out.get(a.key) || []).concat(opt.key));
        }
        return { blocks: [...out].map(([attacker, blockers]) => ({ attacker, blockers })) };
      }
      case 'sacrifice': {
        const opts = new Map();
        for (const x of p.options) { const id = this.idOf(x, this.o.humanSeat); if (id && !opts.has(id)) opts.set(id, x); }
        if (!opts.size) return null;
        const n = Math.min(p.n || 1, opts.size);
        const r = await this.question(asker, { kind: 'choose', text: p.text || `Choose ${n} to sacrifice`, options: [...opts.keys()], min: n, max: n });
        if (!r || !r.ids) return null;
        return { choose: r.ids.map(id => opts.get(id)).filter(Boolean).map(x => x.key) };
      }
      case 'discard': {
        const gy0 = await this.graveNames();
        const r = await this.question(asker, { kind: 'yesno', text: `${p.text || 'Discard'}: put ${p.n === 1 ? 'a card' : p.n + ' cards'} of your choice from your hand into your graveyard, then press Yes.` });
        const gy1 = await this.graveNames();
        const added = diffNames(gy0, gy1).slice(0, p.n || 1);
        return r && r.yes && added.length ? { cards: added.map(name => ({ name })) } : null;
      }
      case 'pay': {
        const r = await this.question(asker, { kind: 'yesno', text: `${p.text} (Yes: pay it, and tap the mana yourself. No: don't.)` });
        return { pay: !!(r && r.yes) };
      }
      case 'discard_or_life': {
        const r = await this.question(asker, { kind: 'yesno', text: `${p.text} Yes: discard (put the card${p.cards === 1 ? '' : 's'} in your graveyard yourself). No: lose ${p.life} life.` });
        return { discard: !!(r && r.yes) };
      }
      case 'respond': {
        // passed for them, unseen: "Pass this turn" is on, or nothing on their side could respond
        if (this.passTurn) { this.stats.autoPassed++; return { respond: false }; }
        // the same trigger or ability again this turn, after they passed on it (a Scute Swarm landfall chain): pass again
        const same = `${p.item}|${p.text}`;
        if (p.item !== 'spell' && p.item !== 'combat' && this.passedThisTurn.has(same)) { this.stats.autoPassed++; return { respond: false }; }
        const able = this.canRespond();
        if (!able) { this.stats.autoPassed++; return { respond: false }; }
        const ids = [p.card, ...(p.targets || []), ...(p.attackers || [])].filter(Boolean).map(c => this.idOf(c, c.from != null ? c.from : null)).filter(Boolean);
        this.stats.prompts++;
        const r = await this.question(asker, { kind: 'respond', item: p.item || 'spell', text: p.text, ids });
        if (r && r.rest) this.passTurn = true;
        if (!(r && r.respond)) this.passedThisTurn.add(same);
        return { respond: !!(r && r.respond) };
      }
      // TODO(tabletop): prompt kinds from the engine-run seat (protocol.js): priority (legal actions, stops,
      // pass-until-end-of-turn), choose (targets, cards, modes' picks), yesno, x / number, modes, attackers
      // (defenders incl. planeswalkers, attack tax), mulligan, manual (the by-hand hatch), ninjutsu. And the
      // inward intents (cast / play_land / activate / attack / settings { stops } …) from the table's buttons.
      // Until then each one takes its default (the AI pilot's pick, or pass), as answering null does.
      default: return null;
    }
  }
  async graveNames() {
    try { const r = await this.obs.request({ t: 'playtest.read' }); const p = (r.piles || []).find(x => x.owner === this.o.humanTab && x.role === 'graveyard'); return p ? p.cards.map(c => c.name) : []; } catch { return []; }
  }
  /** One playtest.ask; the answer, or null when it timed out (withdrawn: the fallback). */
  async question(bot, q) {
    const id = 'q' + (++this.promptN) + '-' + Date.now().toString(36);
    const got = new Promise(r => this.answers.set(id, r));
    const { ids, ...rest } = q;
    bot.send({ t: 'playtest.ask', id, to: this.o.humanId, ...rest, ...(ids && ids.length ? { focus: ids.slice(0, 40) } : {}), text: String(q.text).slice(0, 240) });
    const limit = (this.o.promptMs && this.o.promptMs[q.kind]) || PROMPT_MS[q.kind] || 60000;
    let timer, late;
    const arm = () => {
      timer = setTimeout(() => {
        if (this.pt && this.pt.pace.paused) { arm(); return; }
        bot.send({ t: 'playtest.withdraw', id });
        // the table never had it (refused) or the withdraw went astray: carry on with the default
        late = setTimeout(() => { if (this.answers.has(id)) { const r = this.answers.get(id); this.answers.delete(id); r(null); } }, 5000);
        if (late.unref) late.unref();
      }, limit);
      if (timer.unref) timer.unref();
    };
    if (Number.isFinite(limit)) arm();
    const ans = await got;
    clearTimeout(timer); clearTimeout(late);
    if (!ans || ans.withdrawn) return null;
    return ans.answer;
  }
}

/**
 * A card's activated abilities from its rules text: "cost: effect" lines (not quoted, not a keyword's reminder).
 * { tap: the cost has {T}, mana: the effect only adds mana }.
 */
function activatedAbilities(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/\([^)]*\)/g, '').trim();
    if (!line || line.startsWith('"')) continue;
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const cost = line.slice(0, i), effect = line.slice(i + 1).trim();
    if (cost.includes('"') || !/(\{[^}]+\}|^(Sacrifice|Pay|Discard|Exile|Remove|Tap|Return|Put|Mill|Reveal|Collect|Forage)\b)/i.test(cost)) continue;
    // sorcery-speed abilities are no answer to anything: loyalty abilities, equip, level up
    if (/^[+−-]?(\d+|X)$/.test(cost.trim()) || /^(Equip|Level up|Reconfigure|Outlast)\b/i.test(cost) || /activate only as a sorcery/i.test(effect)) continue;
    out.push({ tap: /\{T\}/.test(cost), mana: /^Add\b/i.test(effect) });
  }
  return out;
}

function sig(x) { return JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(kk => [kk, v[kk]])) : v)); }
function clean(ev) { const { _ids, ...rest } = ev; return rest; }
function diffNames(a, b) { const m = new Map(); for (const n of a) m.set(n, (m.get(n) || 0) + 1); const out = []; for (const n of b) { if (m.get(n)) m.set(n, m.get(n) - 1); else out.push(n); } return out; }

module.exports = { TabletopAdapter, activatedAbilities, longSeats, seatLocal, seatPoint, counterType, engineCounters, shortName, PAUSE, PACE_BASE_MS, PACE_FACTOR };
