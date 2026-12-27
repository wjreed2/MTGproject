'use strict';
// The live driver's adapter (engine2/live/protocol.js) played out on the tabletop. See docs/30-playtest-vs-ai.md.
//
// The engine runs every seat, the person's included. At the table it has one socket per seat:
//   • three AI bot players (lib/playtest/table-client.js), seated, each moving its own cards;
//   • the person's *controller* (the tabletop's playtest controller role, keyed per seat): it never sits, but plays
//     for the person's seat the way the person would — draws into their hand, puts their cards on the table, taps
//     them — so every engine-driven move uses the same table intents (and so the same animations) a person's own
//     move does. It sees the person's hand (as they do) and nothing else hidden.
//
//   driver op   → the physical intents that show it, by the seat's own socket, then one `playtest.say` with the op's
//                 text and the objects to ring, then a pause from the op's weight and the table's pace.
//                 Private ops (the person's hand, what they drew, a refusal) are never said: they reach the person
//                 over the controller's private engine channel.
//   prompt      → an engine wait (playtest.engine) the person answers in the strip or on the table (playtest.act).
//   the person  → read off the table by the controller: a card dragged out of their hand is a `play_land` / `cast`,
//                 their commander dragged out of the command zone or a card out of their graveyard a `cast`, a land
//                 they tap a `tap_mana`; anything else they change by hand (an AI player's card, a life dial, their
//                 own permanents) is an escape-hatch correction (`ai_card`, `card`, `set_life`). A play the rules
//                 refuse goes back where it came from, with the reason in one line.
//
// Never echo the adapter's own doing back: after each action it records what it left ("expected"), only for the
// objects it touched, and only a difference from that, seen while it is not acting, is the person's doing.

const { emptyModel, applyOp } = require('../../engine2/live/protocol');

// shared/playtest.ts, as plain numbers
const PACE_FACTOR = { slower: 1.75, normal: 1, faster: 0.45 };
const PACE_BASE_MS = 2000;

/** Seconds of pause per op, in units of PACE_BASE_MS at normal speed (tuned by watching games). */
const PAUSE = {
  game_start: 1.2, turn: 1.1, step: 0.05, say: 0.5, draw: 0.45, hidden: 0.35, shuffle: 0.6, move: 0.8, cast: 1.5, token: 0.8, tap: 0.4, counters: 0.45,
  attach: 0.6, transform: 0.7, control: 1.0, life: 0.5, poison: 0.5, player_counters: 0.4, designations: 0.5, cmd_damage: 0.35, attack: 1.6, blocks: 1.0,
  keywords: 0.5, trigger: 0.7, ability: 0.8, resolve: 0.15, combat_damage: 0.8, pt: 0, damage: 0, status: 0.5, eliminated: 2.0, game_over: 2.0, drawn: 0, hand: 0, refused: 0, reveal: 1.6,
};
/** The person's own doings are theirs: they need no time to take them in. */
const OWN_PACE = 0.35;
/**
 * A repeat of the trigger just shown (Shared Animosity once per attacker, Krenko's goblins each triggering): still one op
 * per trigger, in stack order, but this much of the usual pause and no line of its own. The run is summed up in one line.
 */
const REPEAT_PACE = 0.12;
/**
 * A permanent leaving the battlefield is marked where it lies first (a burst as it dies, a fade as it is exiled, a lift
 * as it returns to a hand), then moves: this much of PACE_BASE_MS between the mark and the move, so the mark is seen on
 * the card and not on the empty felt.
 */
const LEAVE_LEAD = 0.28;
const TONE = { cast: 'cast', trigger: 'cast', ability: 'cast', attack: 'attack', blocks: 'attack', combat_damage: 'attack', eliminated: 'attack', game_over: 'attack', turn: 'info', game_start: 'info', say: 'info' };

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
/** The engine's status words (the op 'status') as labelled counters on the table card: shown, never counted. */
const STATUS_LABEL = { 'chosen white': 'Chosen: white', 'chosen blue': 'Chosen: blue', 'chosen black': 'Chosen: black', 'chosen red': 'Chosen: red', 'chosen green': 'Chosen: green', goaded: 'Goaded', exerted: 'Exerted', "doesn't untap": "Doesn't untap", 'no abilities': 'No abilities', 'ring-bearer': 'Ring-bearer', 'damage prevented': 'Damage prevented' };
const STATUS_LABELS = new Set(Object.values(STATUS_LABEL));
/** The table's counters on a card as { kindKey: n }, kindKey = type, or "custom:label"; status labels only with `status`. */
function countersOn(view, cardId, status) {
  const out = {};
  for (const o of Object.values(view.objects)) {
    if (o.kind !== 'counter' || o.on !== cardId) continue;
    if (!!status !== (o.type === 'custom' && STATUS_LABELS.has(o.label))) continue;
    const k = o.type === 'custom' ? 'custom:' + o.label : o.type; out[k] = (out[k] || 0) + o.value;
  }
  return out;
}
/** Token stacks: this many plain copies of a token on one side lie as one card per state; fewer than UNSTACK_BELOW lie apart again. */
const STACK_AT = 5, UNSTACK_BELOW = 3;
const STACK_LABEL = 'Tokens', SICK_LABEL = 'Summoning sick';
/** What makes two tokens the same token (the token op's card). */
const tokenSig = t => [t.name, t.pt || '', t.text || '', t.from || '', t.copy ? 1 : 0].join('|');
const TYPE_TO_KIND =Object.fromEntries(Object.entries(PT_COUNTERS).map(([k, v]) => [v, k]));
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
const rowFor = tl => (isLandType(tl) ? 'land' : isCreatureType(tl) ? 'creature' : 'other');
const shortName = n => String(n || '').split(',')[0].split(' // ')[0].trim();
const cap = (s, n) => String(s == null ? '' : s).slice(0, n);
const STEP_TEXT = { untap: 'untap step', upkeep: 'upkeep', draw: 'draw step', main1: 'first main phase', combat: 'beginning of combat', attackers: 'declare attackers', blockers: 'declare blockers', damage: 'combat damage', end_combat: 'end of combat', main2: 'second main phase', end: 'end step', cleanup: 'cleanup' };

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
/** SEAT_ZONES.command, padded: a card lying here is in the command zone. A partner (a second commander) lies in the slot beside
 *  the first toward the battlefield (TableTopSim room.ts commandSlot: u − (63 + 12) mm), so both slots count. */
const CMD_U = 0.319, CMD_SLOT = 0.075;
const inCommand = l => l.u > CMD_U - CMD_SLOT - 0.045 && l.u < CMD_U + 0.07 && Math.abs(l.v - 0.199) < 0.075;

/**
 * @param {object} o
 *   bots        Map<engineSeat, TableClient> for the AI seats (seated, decks loaded)
 *   ctl         TableClient: the person's controller (joined with the room's ctlKey; not seated)
 *   humanSeat   the person's engine seat;  humanTab: their table seat;  humanId: their player id
 *   tabOf(e) / engOf(t)  engine seat ↔ table seat
 *   seatCount   table seats;  frames?: [{ x, z, facing }] per table seat (default: the long table's)
 *   humanCommander  the person's commander name
 *   tokenFace(name, pt, typeLine, colors, text, from, copy) → Promise<CardFace|null>   a picture for a token (from: the card that made it; copy: a copy of a card)
 *   log(line)   diagnostics
 *   paceScale   multiplies every pause (tests: 0)
 *   minSayGapMs gap between one socket's says (the table's burst limit)
 */
class TabletopAdapter {
  constructor(o) {
    this.o = Object.assign({ log: () => {}, paceScale: 1, seatCount: 4 }, o);
    this.bots = o.bots;
    this.ctl = o.ctl || null;
    this.obs = this.ctl || [...o.bots.values()][0];  // whose copy of the table is read (the controller also sees the person's hand)
    this.model = emptyModel();
    // where the seats are: told by the tabletop (any table shape), else its long table
    this.frames = Array.isArray(this.o.frames) && this.o.frames.length === this.o.seatCount ? this.o.frames : longSeats(this.o.seatCount);
    this.ids = new Map();                           // engine key → table object id (cards on the table)
    this.zoneOf = new Map();                        // engine key → { seat (table), zone } for cards in piles
    this.handIds = new Map();                       // the person's hand: engine key → table hand card id
    this.handSeen = new Set();                      // every id that has been in the person's hand
    this.selfPlaced = new Set();                    // hand ids the adapter itself put on the table
    this.gestured = new Set();                      // table ids already taken as one of the person's plays
    this.expect = new Map();                        // table id → what the adapter left: { key, tapped, counters, cmd, ownerTab, token }
    this.expectLife = new Map();                    // table seat → life the adapter last left on its dial
    this.touched = new Set();                       // ids changed by the action in progress (re-baselined after it)
    this.tucked = new Map();                        // host id → ids of the Auras/Equipment tucked under it, in order
    this.lastHand = null;                           // the engine's last word on the person's hand: [{ key, name }]
    this.pendingDraw = null;
    this.pileCounts = {};
    this.wait = null;                               // { pub, resolve, accepts } — what the person is asked now
    this.waitN = 0;
    this.actions = [];                              // the person's legal actions now (EngineAction[])
    this.pool = [];
    this.stops = { mine: [], theirs: [] };
    this.passing = false;
    this.priority = 'ask';                          // 'ask': priority wherever they could act; 'auto': only at their stops
    this.rep = {};                                  // the last trigger, resolve and "X triggers" line shown, by kind (repeats are quick)
    this.run = null;                                // a run of one trigger going on the stack again and again: { key, n, op, ids }
    this.gesture = null;                            // the person's play waiting for the rules: { id, key, from, name }
    this.how = null;                                // a card put down that can be played more than one way: { g, options } (the strip asks which)
    this.imgs = new Map();                          // card name → picture (for choices off the table)
    // token stacks: many plain copies of one token on one side lie as one card per state, with a count on it
    this.tokInfo = new Map();                       // token key → { sig, t (the token op's card), sick }
    this.tokStatus = new Set();                     // token keys with a status (goaded, exerted…): never stacked
    this.stacks = new Map();                        // stack card's table id → { gk, bucket, keys: [token keys] }
    this.stackOf = new Map();                       // token key → its stack card's table id
    this.grouped = new Set();                       // seat|sig of the tokens lying stacked now
    this.busy = 0;
    this.stopped = false;
    this.pt = null; this.usedSteps = 0; this.gateWaiters = [];
    this.ptMarks = new Map();   // table card id -> { p, t, dmg } sent as show.marks
    this.stats = { ops: 0, says: 0, prompts: 0, inward: {}, refused: 0, unmapped: 0, errors: 0 };
    this.send = null;
    this.checkTimer = null; this.pubTimer = null;
    for (const b of this.bots.values()) b.listen(m => this.onMessage(m, b));
    if (this.ctl) this.ctl.listen(m => this.onMessage(m, this.ctl));
  }

  attach(send) { this.send = send; }
  stop() {
    this.stopped = true;
    for (const w of this.gateWaiters.splice(0)) w();
    if (this.wait) { const w = this.wait; this.wait = null; w.resolve(null); }
    clearTimeout(this.checkTimer); clearTimeout(this.pubTimer);
  }

  // ── table helpers ──────────────────────────────────────────────────────────
  get view() { return this.obs.view; }
  tab(e) { return this.o.tabOf(e); }
  eng(t) { return this.o.engOf(t); }
  isAiSeat(e) { return e != null && this.bots.has(e); }
  isHuman(e) { return e === this.o.humanSeat; }
  /** The socket that acts for engine seat `e`: its bot, or the person's controller. */
  actor(e) {
    if (this.isAiSeat(e)) return this.bots.get(e);
    if (this.ctl && (e == null || this.isHuman(e))) return this.ctl;
    const a = this.view && this.view.turn && this.view.turn.activeSeat;
    const ae = a == null ? null : this.eng(a);
    return this.isAiSeat(ae) ? this.bots.get(ae) : this.ctl || [...this.bots.values()][0];
  }
  obj(id) { return id && this.view ? this.view.objects[id] : null; }
  card(id) { const o = this.obj(id); return o && o.kind === 'card' ? o : null; }
  /** The table seat whose side of the table an object lies on. */
  sideOf(o) {
    for (let s = 0; s < this.frames.length; s++) { const l = seatLocal(this.frames[s], o.x, o.z); if (Math.abs(l.u) < 0.475 + 0.02 && l.v > -0.33 && l.v < 0.525) return s; }
    return null;
  }
  idOf(ref, engSeat) {
    if (!ref) return null;
    if (ref.ext && this.card(ref.ext)) return ref.ext;
    const st = ref.key && this.stackOf.get(ref.key);
    if (st && this.card(st)) return st;
    const id = ref.key && this.ids.get(ref.key);
    if (id && this.card(id)) return id;
    // by name, among cards on the table on that seat's side and not tied to another key (never a token stack's card)
    const tab = engSeat == null ? null : this.tab(engSeat);
    const taken = new Set(this.ids.values());
    const want = norm(ref.name);
    if (!want) return null;
    const cands = Object.values(this.view.objects).filter(o => o.kind === 'card' && o.faceUp && o.face && norm(o.face.name) === want && !o.peek && !this.stacks.has(o.id));
    const pick = cands.find(o => !taken.has(o.id) && (tab == null || this.sideOf(o) === tab)) || cands.find(o => tab == null || this.sideOf(o) === tab) || null;
    if (pick && ref.key) this.ids.set(ref.key, pick.id);
    return pick ? pick.id : null;
  }
  keyOfId(id) { for (const [k, v] of this.ids) if (v === id) return k; for (const [k, v] of this.handIds) if (v === id) return k; const s = this.stacks.get(id); return s && s.keys.length ? s.keys[0] : null; }
  where(key) { return this.model.where.get(key) || null; }

  // ── messages from the table ────────────────────────────────────────────────
  onMessage(m, bot) {
    if (m.t === 'playtest' && m.m) {
      const pm = m.m;
      if (pm.k === 'state' && bot === this.obs) this.setPace(pm.state);
      if (pm.k === 'act' && bot === this.ctl) this.onAct(pm.a, pm.by);
    }
    if (bot === this.obs && (m.t === 'patch' || m.t === '_reconnected')) this.scheduleCheck();
    if (bot === this.ctl && m.t === '_reconnected') this.publish(true);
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
    const own = op.seat != null && this.isHuman(op.seat) && !['eliminated', 'game_over', 'turn'].includes(op.type) ? OWN_PACE : 1;
    return PACE_BASE_MS * f * (PAUSE[op.type] != null ? PAUSE[op.type] : 0.5) * own * this.o.paceScale;
  }

  // ── the engine channel: what the person is asked, and what they do ────────
  /** Send the person the engine's state (what it waits for, what they may do). `now`: no coalescing. */
  publish(now) {
    if (!this.ctl || this.stopped) return;
    const go = () => {
      this.pubTimer = null;
      const open = this.wait && ['turn', 'priority'].includes(this.wait.pub.kind);
      const state = { wait: this.wait ? this.wait.pub : null, actions: open ? this.actions.slice(0, 120) : [], pool: this.pool.slice(0, 12), stops: this.stops, passing: this.passing, priority: this.priority };
      if (open && this.how) state.how = { card: this.how.g.id, options: this.how.options };
      this.ctl.send({ t: 'playtest.engine', m: { k: 'state', state } });
    };
    clearTimeout(this.pubTimer);
    // a wait that just closed is said a moment later, so the next question does not flicker the strip
    if (now || this.wait) go();
    else { this.pubTimer = setTimeout(go, 250); if (this.pubTimer.unref) this.pubTimer.unref(); }
  }
  note(text, ids) { if (this.ctl && text) this.ctl.send({ t: 'playtest.engine', m: { k: 'note', text: cap(text, 240), ...(ids && ids.length ? { ids: ids.slice(0, 12) } : {}) } }); }
  refusedMsg(text, id) { this.stats.refused++; if (this.ctl) this.ctl.send({ t: 'playtest.engine', m: { k: 'refused', text: cap(text || 'Not now', 240), ...(id ? { id } : {}) } }); }

  /**
   * Ask the person: publish `pub` and resolve with { reply } (their answer in the strip), { intent } (a play, when
   * `accepts.intent`), or { event } (a by-hand correction, when `accepts.event`); null when stopped.
   */
  waitFor(pub, accepts = {}) {
    if (this.stopped) return Promise.resolve(null);
    this.stats.prompts++;
    pub.id = 'w' + (++this.waitN);
    pub.text = cap(pub.text, 300);
    return new Promise(resolve => {
      this.wait = { pub, accepts, resolve: r => { if (this.wait && this.wait.pub === pub) this.wait = null; this.publish(); resolve(r); } };
      this.publish(true);
      // something the person did before the question came (a card dropped in the meantime)
      this.scheduleCheck();
    });
  }
  /** One of the person's plays or corrections. Returns true when it was taken. */
  inward(ev) {
    this.stats.inward[ev.type] = (this.stats.inward[ev.type] || 0) + 1;
    this.o.log('the person: ' + JSON.stringify(ev).slice(0, 200));
    const w = this.wait;
    const isIntent = ['play_land', 'cast', 'activate', 'tap_mana', 'attack'].includes(ev.type);
    if (isIntent) {
      if (this.how && !(ev.card && ev.card.id === this.how.g.id)) this.dropHow();     // another play instead: the card put down goes back
      if (w && w.accepts.intent) { w.resolve({ intent: ev }); return true; }
      // auto-pass: nothing is asked, so a spell or ability they start goes to the engine, taken at its next window
      if (this.priority === 'auto' && this.send && ['cast', 'activate', 'tap_mana'].includes(ev.type)) { this.send(ev); return true; }
      return false;
    }
    if (ev.type === 'concede') { if (w && w.accepts.intent) w.resolve({ intent: ev }); else if (this.send) this.send(ev); return true; }
    // corrections: to the open question that can take them, else straight to the driver (applied at its next chance)
    if (w && w.accepts.event) { w.resolve({ event: ev }); return true; }
    if (this.send) this.send(ev);
    return true;
  }
  /** The person, through their strip (playtest.act; the table checked it came from someone at their seat). */
  onAct(a) {
    if (!a || this.stopped) return;
    const w = this.wait;
    switch (a.kind) {
      case 'reply':
        if (w && w.pub.id === a.id) { this.dropHow(); w.resolve({ reply: a.answer || {} }); }
        return;
      case 'intent': {
        const it = a.intent || {};
        const ev = this.intentFrom(it);
        if (!ev) return;
        // one of the ways to play the card just put down (the strip's choice): the card on the table is that play
        const how = this.how && it.card === this.how.g.id && this.how.options.some(o => o.action === it.action) ? this.how : null;
        if (how) { this.how = null; ev.card = Object.assign({}, ev.card || {}, how.g.key ? { key: how.g.key } : {}, { name: how.g.name }); }
        if (this.inward(ev)) { if (how) this.gesture = how.g; }
        else { this.refusedMsg(this.notNow(ev), it.card); if (how) this.snapBack(how.g); }
        return;
      }
      case 'unplay': this.dropHow(); this.publish(true); return;
      case 'stop': {
        const list = this.stops[a.whose === 'theirs' ? 'theirs' : 'mine'];
        const i = list.indexOf(a.step);
        if (a.on && i < 0) list.push(a.step); else if (!a.on && i >= 0) list.splice(i, 1);
        if (this.send) this.send({ type: 'settings', stop: { step: a.step, whose: a.whose === 'theirs' ? 'theirs' : 'mine', on: !!a.on } });
        this.publish(true);
        return;
      }
      case 'priority': {
        this.priority = a.on ? 'ask' : 'auto';
        if (this.send) this.send({ type: 'settings', respond: a.on ? 'able' : 'stops' });
        // switched off while asked: this question is passed too
        if (!a.on && w && w.pub.kind === 'priority') { this.dropHow(); w.resolve({ reply: { pass: true } }); }
        else this.publish(true);
        return;
      }
      case 'passing': {
        this.passing = !!a.on;
        if (this.send) this.send({ type: 'settings', passUntil: a.on ? 'end_of_turn' : null, ...(a.on ? { main: true } : {}) });
        if (a.on && w && ['turn', 'priority'].includes(w.pub.kind)) { this.dropHow(); w.resolve({ reply: { pass: true, eot: true } }); }
        else this.publish(true);
        return;
      }
      default: return;
    }
  }
  /** An intent from the strip as the driver's event. */
  intentFrom(it) {
    const ev = { type: it.type };
    if (it.type === 'concede' || it.type === 'attack') return ev;
    if (it.action) ev.id = it.action;
    if (it.card) { const key = this.keyOfId(it.card); const c = this.card(it.card); ev.card = Object.assign({ id: it.card }, key ? { key } : {}, c && c.face ? { name: c.face.name } : {}); }
    if (it.x != null) ev.x = it.x;
    if (it.type === 'tap_mana' && !ev.card) return null;
    return ev;
  }
  notNow(ev) {
    if (ev.type === 'play_land') return 'Play a land in your own main phase, when the engine is waiting for you';
    if (ev.type === 'tap_mana') return 'Tap mana when you have priority (the strip says so)';
    return 'You can do that when you have priority: the strip lights up when you can act';
  }

  // ── the person's doing, read off the table ─────────────────────────────────
  scheduleCheck() {
    if (this.checkTimer || this.stopped) return;
    this.checkTimer = setTimeout(() => { this.checkTimer = null; this.check(); }, 250);
    if (this.checkTimer.unref) this.checkTimer.unref();
  }
  /** Differences from what the adapter left, seen while it is not acting: the person's doing. */
  check() {
    if (this.stopped || !this.view) return;
    if (this.busy) { this.scheduleCheck(); return; }
    const H = this.o.humanTab;
    if (this.ctl) for (const h of this.ctl.hand()) this.handSeen.add(h.id);
    const fixing = this.wait && this.wait.pub.kind === 'fix';
    // (1) a card out of the person's hand onto the table
    for (const o of Object.values(this.view.objects)) {
      if (o.kind !== 'card' || !this.handSeen.has(o.id) || this.selfPlaced.has(o.id) || this.gestured.has(o.id) || o.heldBy) continue;
      this.gestured.add(o.id);
      let key = null;
      for (const [k, v] of this.handIds) if (v === o.id) key = k;
      if (key) this.handIds.delete(key);
      // (put down face down: its face is hidden even from them at the table; it is the hand card they had)
      const down = o.faceUp === false;
      const name = o.face ? o.face.name : ((key && (this.lastHand || []).find(h => h.key === key)) || {}).name || '';
      if (key) { this.ids.set(key, o.id); this.touched.add(o.id); }
      if (fixing) { if (key) this.inward({ type: 'card', key, to: 'battlefield' }); continue; }
      let ways = this.waysToPlay(o.id);
      // face down means a face-down way (morph, foretell) when there is one
      if (down && ways.some(a => a.faceDown)) ways = ways.filter(a => a.faceDown);
      if (ways.length > 1 && this.wait && this.wait.accepts.intent) { this.offerHow(o, key, name, ways); continue; }
      const { type, id: action } = down && ways.length === 1 ? { type: ways[0].type, id: ways[0].id } : this.gestureAction(o.id, o.face && isLandType(o.face.typeLine) && !/\/\//.test(name) ? 'play_land' : 'cast');
      this.play({ type, ...(action ? { id: action } : {}), card: Object.assign({ id: o.id, name }, key ? { key } : {}) }, { id: o.id, key, from: 'hand', name });
    }
    // (2) the person's commander out of the command zone; a card of theirs out of their graveyard
    const before = this.pileCounts, now = this.countPiles();
    for (const o of Object.values(this.view.objects)) {
      if (o.kind !== 'card' || o.owner !== H || o.heldBy || !o.face || this.stacks.has(o.id)) continue;
      const ex = this.expect.get(o.id);
      const l = seatLocal(this.frames[H], o.x, o.z);
      if (ex && ex.cmd && !inCommand(l)) {
        ex.cmd = false;
        if (fixing) { this.inward({ type: 'card', key: ex.key, to: 'battlefield' }); continue; }
        const ways = this.waysToPlay(o.id);
        if (ways.length > 1 && this.wait && this.wait.accepts.intent) { this.offerHow(o, ex.key, o.face.name, ways, 'command'); continue; }
        this.play({ type: 'cast', ...(ways[0] ? { id: ways[0].id } : {}), card: { key: ex.key, id: o.id, name: o.face.name } }, { id: o.id, key: ex.key, from: 'command', name: o.face.name });
        continue;
      }
      if (!ex && !this.handSeen.has(o.id) && !this.gestured.has(o.id) && !this.keyOfId(o.id) && (now[H + ':graveyard'] || 0) < (before[H + ':graveyard'] || 0)) {
        this.gestured.add(o.id);
        const key = this.modelKey(this.o.humanSeat, 'graveyard', o.face.name);
        if (key) { this.ids.set(key, o.id); this.zoneOf.delete(key); }
        if (fixing) { if (key) this.inward({ type: 'card', key, to: 'battlefield' }); continue; }
        this.play({ type: 'cast', card: Object.assign({ id: o.id, name: o.face.name }, key ? { key } : {}) }, { id: o.id, key, from: 'graveyard', name: o.face.name });
      }
    }
    // (3) cards the adapter left: tapped, given counters, or gone, by the person
    for (const [id, ex] of [...this.expect]) {
      const c = this.card(id);
      const human = ex.ownerTab === H && this.isHuman(this.ctlSeat(ex.key));
      if (!c) {
        this.expect.delete(id);
        if (this.ids.get(ex.key) !== id) continue;                // moved by the adapter (or a gesture): not the person's correction
        this.ids.delete(ex.key);
        this.inward({ type: human ? 'card' : 'ai_card', key: ex.key, to: this.whereDidItGo(ex) });
        continue;
      }
      if (c.heldBy) continue;
      if (!!c.tapped !== !!ex.tapped) {
        ex.tapped = !!c.tapped;
        if (human && c.tapped && this.isManaSource(c)) {
          if (!this.inward({ type: 'tap_mana', card: { key: ex.key, id, name: c.face && c.face.name } })) { this.refusedMsg(this.notNow({ type: 'tap_mana' }), id); this.untapLater(id); }
          else this.gesture = { id, key: ex.key, from: 'tap', name: c.face && c.face.name };
        } else this.inward({ type: human ? 'card' : 'ai_card', key: ex.key, tapped: !!c.tapped });
      }
      const tc = countersOn(this.view, id);
      if (sig(tc) !== sig(ex.counters)) { ex.counters = tc; this.inward({ type: human ? 'card' : 'ai_card', key: ex.key, counters: engineCounters(tc) }); }
    }
    // (4) life dials
    for (const [tab, life] of [...this.expectLife]) {
      const t = this.obj('trk-life-' + tab);
      const v = t && t.values ? t.values[0] : null;
      if (v != null && v !== life) { this.expectLife.set(tab, v); this.inward({ type: 'set_life', seat: this.eng(tab), life: v }); }
    }
    this.snapshotPiles();
  }
  /** The engine seat that controls a card now (the model), else its owner. */
  ctlSeat(key) { const w = this.where(key); return w ? w.seat : Number(String(key).split(':')[0]); }
  modelKey(e, zone, name) {
    const s = this.model.seats[e];
    if (!s || !s.zones[zone]) return null;
    for (const [k, c] of s.zones[zone]) if (sameCard(name, c.name) && !this.ids.has(k)) return k;
    return null;
  }
  isManaSource(c) {
    const tl = (c.face && c.face.typeLine) || '';
    return isLandType(tl) || activatedAbilities((c.face && c.face.oracleText) || '').some(a => a.mana && a.tap);
  }
  /** A play of the person's (a card they put down): to the engine; when it cannot be now, back where it came from. */
  /**
   * What a card dragged out of the hand means: the legal play for it (a land, or a spell, in whichever mode the engine
   * allows: a modal card whose only legal play is its land face is played as the land). With both legal, `dflt`.
   * Nothing legal: `dflt` (refused with the engine's reason).
   */
  /** Every legal play that starts from this card (a land drop, a cast in each mode the engine allows). */
  waysToPlay(cardId) {
    const seen = new Set();
    return this.actions.filter(a => a.card === cardId && (a.type === 'play_land' || a.type === 'cast') && !seen.has(a.id) && seen.add(a.id));
  }
  /**
   * A card put down that the rules let the person play more than one way (a modal card's land and spell sides, a
   * spell and its alternative cost, a commander's two faces): it stays where it was dropped and the strip offers the
   * ways, each with its face's picture and cost. Nothing is done until they pick one (or put it back).
   */
  offerHow(o, key, name, ways, from) {
    this.dropHow();
    const f = o.face || {};
    const options = ways.slice(0, 6).map(a => {
      const img = a.face === 'back' ? f.backImageUrl || f.imageUrl : f.imageUrl;
      return { action: a.id, type: a.type, label: a.label, cost: a.cost || '', ...(img && /^https:\/\//.test(img) ? { img } : {}) };
    });
    this.how = { g: { id: o.id, key, from: from || 'hand', name }, options };
    this.o.log(`the person put down ${name}: ${options.length} ways to play it`);
    this.publish(true);
  }
  /** The choice is gone unanswered (a pass, Put back, the wait closing): the card goes back where it came from. */
  dropHow() {
    const h = this.how;
    if (!h) return;
    this.how = null;
    this.snapBack(h.g);
  }
  gestureAction(cardId, dflt) {
    const acts = this.actions.filter(a => a.card === cardId && (a.type === 'play_land' || a.type === 'cast'));
    const a = acts.find(x => x.type === dflt) || acts[0];
    return a ? { type: a.type, id: a.id } : { type: dflt, id: null };
  }
  play(ev, g) {
    if (this.inward(ev)) { this.gesture = g; return; }
    this.refusedMsg(this.notNow(ev), g.id);
    this.snapBack(g);
  }
  untapLater(id) { const c = this.card(id); if (c && c.tapped && this.ctl) { this.ctl.send({ t: 'card.tap', ids: [id], tapped: false }); const ex = this.expect.get(id); if (ex) ex.tapped = false; } }
  /** Put a refused play back: into the hand, the command zone, the graveyard; a tapped land untapped. */
  async snapBack(g) {
    if (!g || !this.ctl || !this.card(g.id)) return;
    const H = this.o.humanTab;
    this.busy++;
    try {
      if (g.from === 'tap') { this.untapLater(g.id); await this.ctl.sync(); return; }
      if (g.from === 'hand') {
        this.ctl.send({ t: 'card.toHand', ids: [g.id] });
        if (g.key) this.ids.delete(g.key);
        await this.ctl.sync();
        // the card is in the hand again (a new id): bind it back to its key
        const h = this.ctl.hand().find(x => !this.selfPlaced.has(x.id) && ![...this.handIds.values()].includes(x.id) && sameCard(x.face.name, g.name));
        if (h && g.key) this.handIds.set(g.key, h.id);
        if (h) this.handSeen.add(h.id);
      } else if (g.from === 'command') {
        this.ctl.send({ t: 'card.toZone', ids: [g.id], seat: H, zone: 'command' });
        await this.ctl.sync();
        this.touched.add(g.id);
      } else if (g.from === 'graveyard') {
        this.ctl.send({ t: 'card.toZone', ids: [g.id], seat: H, zone: 'graveyard' });
        if (g.key) { this.ids.delete(g.key); this.zoneOf.set(g.key, { seat: H, zone: 'graveyard' }); }
        await this.ctl.sync();
      }
    } finally { this.settle(); this.busy--; }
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

  /** After an action: what the adapter touched is now as it meant it. Everything else keeps its old expectation. */
  settle() {
    if (!this.view) return;
    const H = this.o.humanTab;
    for (const [key, id] of this.ids) {
      const c = this.card(id);
      if (!c) { if (!this.expect.has(id)) this.ids.delete(key); continue; }
      const w = this.where(key);
      const onTable = !w || w.zone === 'battlefield' || w.zone === 'command';
      if (!onTable) continue;
      if (this.expect.has(id) && !this.touched.has(id)) continue;
      const l = seatLocal(this.frames[c.owner != null && this.frames[c.owner] ? c.owner : H], c.x, c.z);
      this.expect.set(id, { key, tapped: !!c.tapped, counters: countersOn(this.view, id), ownerTab: c.owner, token: !!c.isToken, cmd: w && w.zone === 'command' && inCommand(l) });
    }
    for (const id of [...this.expect.keys()]) { const ex = this.expect.get(id); if (this.ids.get(ex.key) !== id) this.expect.delete(id); }
    for (let t = 0; t < this.o.seatCount; t++) {
      const tr = this.obj('trk-life-' + t);
      if (tr && tr.values && (!this.expectLife.has(t) || this.touched.has(tr.id))) this.expectLife.set(t, tr.values[0]);
    }
    if (this.ctl) for (const h of this.ctl.hand()) this.handSeen.add(h.id);
    this.touched.clear();
    this.snapshotPiles();
  }
  async barrier(bots) {
    const list = [...new Set(bots.filter(Boolean))];
    for (const b of list) await b.sync();
    if (!list.includes(this.obs)) await this.obs.sync();
  }

  // ── the driver waits for the person ────────────────────────────────────────
  async next(ctx) {
    if (this.stopped) return { type: ctx.kind === 'turn' ? 'pass' : 'done' };
    if (ctx.kind === 'manual') {
      const r = await this.waitFor({ kind: 'fix', text: `${ctx.text || 'Do it by hand'}. Move the cards, change the life totals, then press Done.` }, { event: true });
      if (!r || r.reply) return { type: 'done' };
      return r.event;
    }
    // the person's main phase
    await this.handTurnTo(this.o.humanTab);
    this.actions = this.mapActions(ctx.legal || []);
    this.pool = (ctx.pool || []).map(String);
    this.stops = ctx.stops ? { mine: ctx.stops.mine || [], theirs: ctx.stops.theirs || [] } : this.stops;
    const main = ctx.phase === 'main2' ? 'second main phase' : 'first main phase';
    const hints = [ctx.landsLeft && this.actions.some(a => a.type === 'play_land') ? 'play a land' : null, this.actions.some(a => a.type === 'cast') ? 'cast a spell' : null, ctx.canAttack ? 'attack' : null].filter(Boolean);
    const r = await this.waitFor({ kind: 'turn', step: ctx.phase === 'main2' ? 'main2' : 'main1', active: this.o.humanTab, text: `Your ${main}${hints.length ? ': ' + hints.join(', ') + ', or pass' : ''}.`, canAttack: !!ctx.canAttack, landsLeft: ctx.landsLeft || 0 }, { intent: true, event: true });
    if (!r) return { type: 'pass' };
    if (r.reply) return r.reply.eot ? { type: 'pass', until: 'end_of_turn' } : { type: 'pass' };
    if (r.intent) return r.intent;
    return r.event;
  }
  /** The engine's legal actions as the table names them. */
  mapActions(legal) {
    const out = [], onStack = new Set();
    for (const a of legal) {
      const key = a.card && a.card.key;
      // a stack of tokens: each ability once on its card (the first token's; they are all the same)
      const st = key && this.stackOf.get(key);
      if (st) { const k = st + '|' + a.type + '|' + a.label; if (onStack.has(k)) continue; onStack.add(k); }
      const w = key ? this.where(key) : null;
      const handId = key ? this.handIds.get(key) : null;
      const tableId = key && !handId ? this.idOf(a.card, this.o.humanSeat) : null;
      const zone = handId ? 'hand' : w ? w.zone : tableId ? 'battlefield' : 'hand';
      out.push({ id: cap(a.id, 120), type: a.type, card: handId || tableId || null, name: cap(a.card && a.card.name, 120), label: cap(a.label, 160), cost: cap(a.cost, 60), speed: a.speed === 'instant' ? 'instant' : 'sorcery', zone, ...(a.face === 'back' ? { face: 'back' } : {}), ...(a.x ? { x: { min: a.x.min | 0, max: a.x.max | 0 } } : {}), ...(a.faceDown ? { faceDown: true } : {}) });
    }
    return out;
  }

  // ── turns at the table ─────────────────────────────────────────────────────
  /** Make the table's turn marker show `tabSeat`: whoever's turn it shows passes it on. */
  async handTurnTo(tabSeat) {
    for (let guard = 0; guard < 6; guard++) {
      const a = this.view.turn ? this.view.turn.activeSeat : null;
      if (a === tabSeat) return;
      const b = a == null ? this.actor(this.eng(tabSeat)) : this.actor(this.eng(a));
      if (!b) return;
      b.send({ t: 'turn.pass' });
      await this.barrier([b]);
    }
  }

  // ── operations ─────────────────────────────────────────────────────────────
  async emit(op) {
    applyOp(this.model, op);
    if (process.env.PLAYTEST_DEBUG_OPS) this.o.log('op ' + JSON.stringify(op).slice(0, 300));
    if (this.stopped) return;
    this.stats.ops++;
    if (op.private) { await this.privateOp(op); return; }
    if (op.type === 'say' && !this.showSay(op)) return;
    const repeat = this.repeatOf(op);
    await this.endRun(op);
    const wait = this.pauseMs(op) * (repeat ? REPEAT_PACE : 1);
    if (op.type === 'turn') this.passing = false;
    if (wait > 0) await this.gate();
    let hl = [];
    this.busy++;
    try {
      const st = await this.stackStep(op);
      if (op.echo) hl = this.echoIds(op);
      else if (st.skip) hl = st.ids;
      else { const r = await this.perform(st.op); hl = r === null ? null : (r || []).concat(st.ids); }
    } catch (e) {
      this.stats.errors++;
      this.o.log(`op ${op.seq} ${op.type}: ${(e && e.stack) || e}`);
    } finally {
      try { this.settle(); } catch { /* table gone */ }
      this.busy--;
    }
    try { this.trackShow(op); } catch (e) { this.o.log(`show ${op.type}: ${(e && e.message) || e}`); }
    if (hl === null) { op._wait = wait; return; }      // said and waited for with the op that shows it (the person's draw)
    if (op.type === 'trigger') {
      const key = this.repKey(op);
      if (this.run && this.run.key === key) { this.run.n++; for (const id of hl) if (!this.run.ids.includes(id)) this.run.ids.push(id); }
      else this.run = { key, n: 1, op, ids: hl.slice() };
    }
    if (!repeat) await this.announce(op, hl);
    if (wait > 0) await sleep(wait);
    if (op.type === 'reveal') await this.unreveal();
    this.scheduleCheck();
  }
  /** Which repeat family an op is in, and its key: the same trigger, its resolution, the engine's "X triggers" line. */
  repKey(op) {
    const who = op.seat + '|' + (op.card && op.card.name ? op.card.name : op.text || '');
    if (op.type === 'trigger') return 'T|' + who;
    if (op.type === 'resolve') return 'R|' + who;
    if (op.type === 'say' && / triggers \(/.test(op.text || '')) return 'S|' + op.text;
    return null;
  }
  /** Is this op the same as the last of its kind in this step? A new step or turn starts afresh. */
  repeatOf(op) {
    if (op.type === 'step' || op.type === 'turn') { this.rep = {}; return false; }
    const k = this.repKey(op);
    if (!k) return false;
    const same = this.rep[k[0]] === k;
    this.rep[k[0]] = k;
    return same;
  }
  /** A run of one trigger going on the stack ends (anything but the next of it): one line says how many. */
  async endRun(op) {
    const r = this.run;
    if (!r || (op.type === 'trigger' && this.repKey(op) === r.key)) return;
    this.run = null;
    if (r.n < 2) return;
    const text = /trigger goes on the stack$/.test(r.op.text || '') ? r.op.text.replace(/trigger goes on the stack$/, `trigger ×${r.n} on the stack`) : `${r.op.text} (×${r.n})`;
    await this.announce(Object.assign({}, r.op, { text }), r.ids);
  }
  /** The person's own: their hand, what they drew, a refusal, a line for them. Never said to the table. */
  async privateOp(op) {
    this.busy++;
    try {
      switch (op.type) {
        case 'hand': this.lastHand = op.cards || []; await this.converge(); break;
        case 'drawn': {
          await this.drawNamed((op.cards || []).map(c => ({ key: c.key, name: c.name })));
          const d = this.pendingDraw; this.pendingDraw = null;
          this.note(op.text, (op.cards || []).map(c => this.handIds.get(c.key)).filter(Boolean));
          if (d) { await this.announce(d, [this.pileId(this.o.humanTab, 'library')].filter(Boolean)); if (d._wait > 0) await sleep(d._wait); }
          break;
        }
        case 'refused': {
          const g = this.gesture;
          const key = op.card && op.card.key, id = op.card && op.card.id;
          const mine = g && ((key && g.key === key) || (id && g.id === id) || (!key && !id));
          this.refusedMsg(op.text, mine ? g.id : id);
          if (mine) { this.gesture = null; await this.snapBack(g); }
          break;
        }
        case 'facedown': { const id = op.card && this.ids.get(op.card.key); this.note(op.text + ' (only you see its face: hold Alt over the card)', id ? [id] : []); break; }
        default: this.note(op.text); break;
      }
    } catch (e) { this.stats.errors++; this.o.log(`private op ${op.type}: ${(e && e.stack) || e}`); }
    finally { try { this.settle(); } catch { /* gone */ } this.busy--; }
  }
  showSay(op) {
    // the engine's play-by-play: keep what no other op shows (removal, abilities with no target), drop repeats of ops
    const t = op.text || '';
    if (!op.weight) return false;
    if (/: (create|draws?|discard|attach|untap|tap|cast|play|put .+ onto the battlefield|search: a card → hand)\b/.test(t)) return false;
    if (/^✗/.test(t)) return false;
    // the engine's own line for a reveal the reveal op just showed
    if (this.revealSaid && / reveals /.test(t)) { const n = this.revealSaid; this.revealSaid = null; if (!n.length || n.some(x => t.includes(x)) || / reveals \d+ cards?/.test(t)) return false; }
    if (/: attack with /.test(t)) return false;
    if (/choosing mode \d+ of \d+/i.test(t)) return false;
    return true;
  }
  async announce(op, ids) {
    const text = cap(op.text, 200);
    if (!text || op.type === 'step' || op.type === 'resolve' || op.type === 'pt' || op.type === 'damage') return;
    const bot = this.actor(op.seat);
    const tone = TONE[op.type] || 'action';
    const live = [...new Set(ids.filter(id => this.obj(id)))].slice(0, 12);
    // the table takes at most 8 lines per 4 s from one player: keep them apart
    const gap = this.o.minSayGapMs == null ? 520 : this.o.minSayGapMs;
    const wait = (bot._nextSayAt || 0) - Date.now();
    if (wait > 0) await sleep(wait);
    bot._nextSayAt = Date.now() + gap;
    bot.send({ t: 'playtest.say', text: op.seat === this.o.humanSeat ? this.wording(op, text) : this.namedPerson(this.wording(op, text)), ids: live, tone });
    this.stats.says++;
  }
  /** The person's name at the table (what they chose as they sat down), or null. */
  personName() {
    const ps = this.view && this.view.players ? Object.values(this.view.players) : [];
    const p = ps.find(x => x.seat === this.o.humanTab && !/\(AI\)$/.test(x.name) && (!this.ctl || x.id !== this.ctl.me));
    return p && p.name ? String(p.name) : null;
  }
  /** An AI seat's line about the person names them ("Sonic attacks: Sonic 2/4 → Ana"), as the table shows their seat. */
  namedPerson(text) {
    const n = this.personName();
    if (!n) return text;
    return String(text).replace(/\byour\b/g, n + "'s").replace(/\byou\b/g, n).slice(0, 200);
  }
  /** The engine's lines, put the way a person at the table would say them. */
  wording(op, text) {
    let m;
    if (op.type === 'cast' && (m = /^(.+?): cast (.+?)( from (?:command|graveyard|exile|library|hand))?(?: with [^]+?)? for \d+(?: — targeting .*)?$/.exec(text))) {
      const from = m[3] ? m[3].replace(' from command', ' from the command zone').replace(' from ', ' from their ').replace('their the', 'the') : '';
      const tg = (op.targets || []).map(t => t.name).filter(Boolean);
      const you = /^you$/i.test(m[1]);
      return `${m[1]} ${you ? 'cast' : 'casts'} ${m[2]}${you ? from.replace('their', 'your') : from}${tg.length ? ' targeting ' + tg.join(', ') : ''}`.slice(0, 200);
    }
    if (op.type === 'say' && (m = /^(.+?): activate (.+?): /.exec(text))) return `${m[1]} ${/^you$/i.test(m[1]) ? 'activate' : 'activates'} ${m[2]}`;
    if (op.type === 'say' && (m = /^(.+?): (.+?) triggers \((.+?)\)(.*)$/.exec(text))) return `${m[1]}: ${m[2]} triggers${m[4] || ''}`;
    if (op.type === 'say' && (m = /^(.+?): (destroy|exile|return|sacrifice|bounce|counter|mill) (.+)$/.exec(text))) {
      const what = m[3].replace(/^(.+?)'s \1$/, '$1');   // "Talrand's Talrand, Sky Summoner" → the commander by name
      return `${m[1]} ${m[2]}${/^you$/i.test(m[1]) ? '' : 's'} ${what}`;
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
    // a play of the person's that the rules took: it is no longer theirs to snap back
    if (this.gesture && op.seat === this.o.humanSeat && ['cast', 'move', 'tap', 'ability'].includes(op.type)) {
      const keys = (op.cards || (op.card ? [op.card] : [])).map(c => c.key).concat(op.keys || []);
      if (!this.gesture.key || keys.includes(this.gesture.key)) this.gesture = null;
    }
    switch (op.type) {
      case 'game_start': return this.gameStart(op);
      case 'turn':
        await this.handTurnTo(this.tab(op.seat));
        this.show({ turn: { seat: this.tab(op.seat), step: 'untap', round: op.round | 0 } });
        return [];
      case 'step':
        this.show({ turn: { seat: this.tab(op.seat), step: op.step, round: op.round | 0 } });
        return [];
      case 'draw': return this.draw(op);
      case 'reveal': return this.reveal(op);
      case 'hidden': return this.hidden(op);
      case 'shuffle': return this.shuffle(op);
      case 'move': case 'cast': return this.move(op);
      case 'token': return this.tokens(op);
      case 'tap': return this.tap(op);
      case 'counters': return this.counters(op);
      case 'status': return this.status(op);
      case 'attach': return this.attachTo(op);
      case 'transform': return this.transform(op);
      case 'pt': return this.ptMark(op);
      case 'keywords': return this.kwMark(op);
      case 'control': return this.control(op);
      case 'life': return this.life(op);
      case 'poison': case 'player_counters': case 'designations': return this.playerShow(op);
      case 'cmd_damage': return this.cmdDamage(op);
      case 'attack': return (op.attackers || []).flatMap(a => [this.idOf(a.card, op.seat), a.target && a.target.kind === 'planeswalker' ? this.idOf(a.target, a.target.seat) : null]).filter(Boolean);
      case 'blocks': { const out = []; for (const b of op.blocks || []) { out.push(this.idOf(b.attacker, null)); for (const x of b.blockers) out.push(this.idOf(x, op.seat)); } return out.filter(Boolean); }
      case 'combat_damage': this.combatFlash(op); return [op.attacker, ...(op.blockers || []), ...((op.dealt || []).map(d => d.card))].filter(Boolean).map(r => this.idOf(r, null)).filter(Boolean)
        .concat(op.to && op.to.kind === 'player' ? ['trk-life-' + this.tab(op.to.seat)] : op.to && op.to.kind === 'planeswalker' && op.to.card ? [this.idOf(op.to.card, op.to.seat)].filter(Boolean) : []);
      case 'trigger': case 'ability': {
        const out = [];
        if (op.card) { const id = this.idOf(op.card, op.seat); if (id) out.push(id); }
        for (const t of op.targets || []) { const id = t.player != null || /^player:/.test(t.key || '') ? 'trk-life-' + this.tab(t.player != null ? t.player : +String(t.key).split(':')[1]) : this.idOf(t, null); if (id) out.push(id); }
        return out;
      }
      default: return [];
    }
  }
  /** What everyone sees of the game (the turn and step, poison and player counters): the controller says it. */
  show(upd) { const b = this.ctl || this.actor(null); if (b) b.send({ t: 'playtest.show', show: upd }); }
  /** Short marks on the table everyone sees: { id | seat (a table seat), text, tone }. */
  flash(list) {
    const fl = list.filter(f => f && (f.id || f.seat != null)).slice(0, 24);
    const b = this.ctl || this.actor(null);
    if (b && fl.length) b.send({ t: 'playtest.show', flash: fl });
  }

  /** One attacker's damage: a number on each creature and planeswalker it hit (a player's shows on their life dial). */
  combatFlash(op) {
    const fl = [];
    for (const d of op.dealt || []) {
      const id = d.damage > 0 ? this.idOf(d.card, d.seat) : null;
      if (id) fl.push({ id, text: `-${d.damage}`, tone: 'damage' });
    }
    if (op.to && op.to.kind === 'planeswalker' && op.amount > 0) { const id = this.idOf(op.to.card, op.to.seat); if (id) fl.push({ id, text: `-${op.amount}`, tone: 'damage' }); }
    this.flash(fl);
  }
  /**
   * A permanent leaving the battlefield: marked where it lies before it goes, by how it goes. To a graveyard, a
   * creature or planeswalker dies (other permanents go quietly: a Treasure cracked is no event); to exile, anything is
   * exiled; to a hand, it is returned. Waits a moment after the mark so it is seen on the card.
   */
  async leaveFlash(op) {
    if (op.from !== 'battlefield' || !['graveyard', 'exile', 'hand', 'gone', 'library'].includes(op.to)) return;
    const fl = [];
    for (const ref of op.cards || [op.card]) {
      if (!ref) continue;
      const id = this.idOf(ref, op.fromSeat), c = id && this.card(id);
      if (!c) continue;
      const tl = (c.face && c.face.typeLine) || '';
      const alive = /creature|planeswalker/i.test(tl) || !c.faceUp;
      if (op.to === 'exile') fl.push({ id, text: 'Exiled', tone: 'exile' });
      else if (op.to === 'hand') fl.push({ id, text: 'Returned', tone: 'bounce' });
      else if (op.to === 'library') fl.push({ id, text: 'To library', tone: 'bounce' });
      else if (alive) fl.push({ id, text: /planeswalker/i.test(tl) && !/creature/i.test(tl) ? 'Destroyed' : 'Dies', tone: 'dies' });
    }
    if (!fl.length) return;
    this.flash(fl);
    const f = PACE_FACTOR[(this.pt && this.pt.pace.speed) || 'normal'] || 1;
    const ms = PACE_BASE_MS * LEAVE_LEAD * f * this.o.paceScale;
    if (ms > 0) await sleep(ms);
  }

  /**
   * The stack and combat as everyone sees them (playtest.show `stack`, `combat`), kept from the ops: a spell, trigger or
   * ability goes on as it is cast or put there and comes off as it resolves (a spell: its move off the stack); combat
   * is the attack, then the blocks, until the combat steps are over. Kept by engine key and turned into table ids as it
   * is sent, so a card that reaches the table later still shows. A new step or turn clears what is left: the stack is
   * empty by then in the rules, so anything still listed was missed.
   */
  trackShow(op) {
    const S = this.stackItems || (this.stackItems = []);
    let st = false, cb = false;
    const sameKey = (a, b) => !!(a && b && a.key && a.key === b.key);
    switch (op.type) {
      case 'cast': S.unshift({ kind: 'spell', seat: op.seat, card: op.card, targets: op.targets || [] }); st = true; break;
      case 'trigger': case 'ability': {
        const what = String(op.text || '').replace(/^[^:]{1,60}: /, '').replace(/ goes on the stack$/, '').replace(/ targeting .*$/, '');
        // the ability's own words when the engine sends them (`ability`), else what the log line says of it
        S.unshift({ kind: op.type, seat: op.seat, card: op.card, targets: op.targets || [], text: op.ability || what });
        st = true;
        break;
      }
      case 'resolve': {
        let i = S.findIndex(x => x.kind === op.item && (!op.card || sameKey(x.card, op.card)));
        if (i < 0) i = S.findIndex(x => x.kind === op.item);
        if (i >= 0) { S.splice(i, 1); st = true; }
        break;
      }
      case 'move': {
        if (op.from === 'stack') { const i = S.findIndex(x => x.kind === 'spell' && sameKey(x.card, op.card)); if (i >= 0) { S.splice(i, 1); st = true; } }
        // an attacker or blocker gone from the battlefield is out of the combat
        if (this.combatNow && op.from === 'battlefield' && op.card) {
          const c = this.combatNow, n = c.attackers.length;
          c.attackers = c.attackers.filter(a => !sameKey(a.card, op.card));
          c.blocks = c.blocks.filter(b => !sameKey(b.attacker, op.card)).map(b => Object.assign({}, b, { blockers: b.blockers.filter(x => !sameKey(x, op.card)) }));
          cb = true;
          if (!c.attackers.length && n) this.combatNow = null;
        }
        break;
      }
      case 'attack':
        this.combatNow = { seat: op.seat, attackers: (op.attackers || []).map(a => ({ card: a.card, target: a.target || null, defender: a.defender })), blocks: op.update && this.combatNow ? this.combatNow.blocks : [] };
        cb = true;
        break;
      case 'blocks':
        if (this.combatNow) {
          for (const b of op.blocks || []) {
            this.combatNow.blocks = this.combatNow.blocks.filter(x => !sameKey(x.attacker, b.attacker));
            if ((b.blockers || []).length) this.combatNow.blocks.push({ attacker: b.attacker, blockers: b.blockers, seat: op.seat });
          }
          cb = true;
        }
        break;
      case 'step':
        if (S.length) { S.length = 0; st = true; }
        if (this.combatNow && !['attackers', 'blockers', 'damage'].includes(op.step)) { this.combatNow = null; cb = true; }
        break;
      case 'turn': case 'game_over':
        if (S.length) { S.length = 0; st = true; }
        if (this.combatNow) { this.combatNow = null; cb = true; }
        break;
      default: break;
    }
    if (st) this.show({ stack: this.stackWire() });
    if (cb) this.show({ combat: this.combatWire() });
  }
  /** One side of a pointer: a player (their seat) or a card on the table (its id). */
  pointWire(t, engSeat) {
    if (!t) return null;
    const p = t.player != null ? t.player : /^player:\d+$/.test(t.key || '') ? +t.key.split(':')[1] : null;
    if (p != null) return { seat: this.tab(p) };
    const id = this.idOf(t, t.seat != null ? t.seat : engSeat == null ? null : engSeat);
    return id ? { id } : this.idOf(t, null) ? { id: this.idOf(t, null) } : null;
  }
  stackWire() {
    return (this.stackItems || []).slice(0, 30).map(x => {
      const id = x.card ? this.idOf(x.card, x.seat) || this.idOf(x.card, null) : null;
      const it = { name: cap((x.card && x.card.name) || 'Ability', 60), kind: x.kind, seat: this.tab(x.seat), targets: x.targets.map(t => this.pointWire(t, null)).filter(Boolean).slice(0, 12) };
      if (id) it.id = id;
      if (x.text && x.kind !== 'spell') it.text = cap(x.text, 400);
      return it;
    });
  }
  combatWire() {
    const c = this.combatNow;
    if (!c) return null;
    const attackers = [], seen = new Set();
    for (const a of c.attackers) {
      const id = this.idOf(a.card, c.seat) || this.idOf(a.card, null);
      if (!id || seen.has(id)) continue;           // (a stack of tokens attacks as its one card)
      seen.add(id);
      const t = a.target || {};
      const pw = t.kind === 'planeswalker' ? this.idOf(t, t.seat) : null;
      const who = t.kind === 'player' && t.seat != null ? t.seat : a.defender;
      // a planeswalker: its id (its seat only when the card cannot be found, so the arrow still points the right way)
      attackers.push(pw ? { id, seat: null, target: pw } : { id, seat: who != null ? this.tab(who) : null });
    }
    const byAtt = new Map();
    for (const b of c.blocks) {
      const attacker = this.idOf(b.attacker, c.seat) || this.idOf(b.attacker, null);
      if (!attacker) continue;
      const list = byAtt.get(attacker) || [];
      for (const x of b.blockers) { const id = this.idOf(x, b.seat) || this.idOf(x, null); if (id && !list.includes(id)) list.push(id); }
      byAtt.set(attacker, list);
    }
    const blocks = [...byAtt].map(([attacker, blockers]) => ({ attacker, blockers })).filter(b => b.blockers.length);
    return { attackers, blocks };
  }
  playerShow(op) {
    const s = this.model.seats[op.seat];
    if (!s) return [];
    const des = this.des || (this.des = {});
    if (op.type === 'designations') des[op.seat] = { monarch: !!op.monarch, blessing: !!op.blessing, initiative: !!op.initiative, ring: Math.max(0, Math.min(4, op.ring | 0)) };
    const d = des[op.seat] || { monarch: false, blessing: false, initiative: false, ring: 0 };
    const counters = {};
    for (const [k, n] of Object.entries(s.counters || {})) if (typeof n === 'number' && n) counters[cap(k, 24)] = n;
    const upd = { players: { [this.tab(op.seat)]: { poison: s.poison | 0, counters, monarch: d.monarch, blessing: d.blessing, initiative: d.initiative, ring: d.ring } } };
    // day / night is the table's (sent on the person's seat)
    if (op.type === 'designations' && 'dayNight' in op) upd.dayNight = op.dayNight === 'day' || op.dayNight === 'night' ? op.dayNight : null;
    this.show(upd);
    return ['trk-life-' + this.tab(op.seat)];
  }

  async gameStart(op) {
    for (const s of op.seats) {
      for (const c of s.commander || []) { const id = this.idOf(c, s.seat); if (!id) this.stats.unmapped++; else this.touched.add(id); }
      if (this.isAiSeat(s.seat)) {
        const b = this.bots.get(s.seat), lib = b.pile(b.seat, 'library');
        const have = b.hand().length;
        if (lib && s.hand > have) b.send({ t: 'pile.draw', pileId: lib.id, count: s.hand - have, to: 'hand' });
      }
    }
    await this.barrier([...this.bots.values(), this.ctl]);
    return [];
  }
  async draw(op) {
    const b = this.actor(op.seat), lib = b && b.pile(this.tab(op.seat), 'library');
    if (this.isHuman(op.seat) && this.ctl) { this.pendingDraw = op; return null; }  // drawn by name with the private op that follows
    if (lib) { b.send({ t: 'pile.draw', pileId: lib.id, count: op.count, to: 'hand' }); await this.barrier([b]); }
    return lib ? [lib.id] : [];
  }
  async hidden(op) {
    if (this.isHuman(op.seat)) return [];          // the person's hand follows the private hand op
    if (!this.isAiSeat(op.seat)) return [];
    const b = this.bots.get(op.seat), lib = b.pile(b.seat, 'library');
    if (!lib) return [];
    if (op.from === 'hand' && op.to === 'library') {
      for (const c of b.hand().slice(-op.count)) b.send({ t: 'hand.toPile', cardId: c.id, pileId: lib.id, position: 'bottom' });
    } else if (op.from === 'library' && op.to === 'hand') b.send({ t: 'pile.draw', pileId: lib.id, count: op.count, to: 'hand' });
    await this.barrier([b]);
    return [lib.id];
  }
  async shuffle(op) {
    const b = this.actor(op.seat), lib = b && b.pile(this.tab(op.seat), 'library');
    if (!lib) return [];
    b.send({ t: 'pile.shuffle', pileId: lib.id });
    await this.barrier([b]);
    return [lib.id];
  }

  // ── the person's hand follows the engine ──────────────────────────────────
  /** The person draws these (by name): each put on top of their library, then drawn, so the table's cards are the engine's. */
  async drawNamed(cards) {
    const c = this.ctl;
    if (!c || !cards.length) return;
    const H = this.o.humanTab;
    const r = await c.request({ t: 'playtest.arrange', want: cards.map(x => ({ name: x.name, to: 'top' })) }).catch(() => null);
    const lib = c.pile(H, 'library');
    const n = r && r.ok ? r.ok.filter(Boolean).length : 0;
    if (!lib || !n) { this.stats.unmapped += cards.length; this.o.log(`could not find ${cards.map(x => x.name).join(', ')} in the person's library`); return; }
    const before = new Set(c.hand().map(h => h.id));
    c.send({ t: 'pile.draw', pileId: lib.id, count: n, to: 'hand' });
    await this.barrier([c]);
    this.bindHand(cards, c.hand().filter(h => !before.has(h.id)));
  }
  /** Bind engine keys to hand cards by name (cards not bound yet). */
  bindHand(cards, fresh) {
    const bound = new Set(this.handIds.values());
    for (const x of cards) {
      if (this.handIds.has(x.key) && this.ctl.hand().some(h => h.id === this.handIds.get(x.key))) continue;
      const h = fresh.find(f => !bound.has(f.id) && sameCard(f.face.name, x.name));
      if (h) { this.handIds.set(x.key, h.id); bound.add(h.id); this.handSeen.add(h.id); }
    }
  }
  /** Make the person's hand at the table the engine's: cards it no longer has go back to the library, cards it has come from there. */
  async converge() {
    const c = this.ctl, want = this.lastHand;
    if (!c || !want) return;
    const H = this.o.humanTab;
    const table = c.hand();
    const tableIds = new Set(table.map(h => h.id));
    const next = new Map(), used = new Set();
    for (const e of want) { const id = this.handIds.get(e.key); if (id && tableIds.has(id) && !used.has(id)) { next.set(e.key, id); used.add(id); } }
    for (const e of want) if (!next.has(e.key)) { const h = table.find(x => !used.has(x.id) && sameCard(x.face.name, e.name)); if (h) { next.set(e.key, h.id); used.add(h.id); } }
    const extra = table.filter(h => !used.has(h.id));
    const missing = want.filter(e => !next.has(e.key));
    this.handIds = next;
    if (!extra.length && !missing.length) return;
    const lib = c.pile(H, 'library');
    if (extra.length && lib) {
      for (const h of extra) c.send({ t: 'hand.toPile', cardId: h.id, pileId: lib.id, position: 'bottom' });
      await this.barrier([c]);
    }
    if (missing.length) await this.drawNamed(missing);
  }

  /** A card changes zone (and maybe seat). */
  /**
   * A permanent's power / toughness as the rules have it now (counters, lords, "+1/+1 for each other Rat", a back
   * face): the table's `marks` (shared/playtest.ts ShowMark), which it draws on the card and in the combat panel. The
   * picture on the card prints something else, so without this the table shows the printed numbers.
   */
  ptMark(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id || !Number.isFinite(op.power) || !Number.isFinite(op.toughness)) return [];
    const had = this.ptMarks.get(id);
    if (had && had.p === op.power && had.t === op.toughness) return [];
    const mk = { p: op.power, t: op.toughness, dmg: 0 };
    if (had && had.kw) mk.kw = had.kw; if (had && had.kwLost) mk.kwLost = had.kwLost;   // T239: keywords not printed / printed and lost (kwMark)
    this.ptMarks.set(id, mk);
    this.show({ marks: { [id]: mk } });
    return [];
  }
  /**
   * T239: a creature's keywords changed (a static effect's flying: Eldrazi Monument). The op's line is said to the table
   * (announce) with the card rung; its mark carries the keywords it has that are not printed (`kw`) and those printed it
   * lost (`kwLost`), for a table that draws them on the card (the TableTopSim's ShowMark has p / t / dmg only today and drops
   * the rest). Public only: the stream sends no keywords for a face-down creature.
   */
  kwMark(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id) return [];
    const had = this.ptMarks.get(id);
    if (had) {
      const mk = { p: had.p, t: had.t, dmg: had.dmg || 0 };
      if (op.granted && op.granted.length) mk.kw = op.granted.slice(0, 12);
      if (op.lost && op.lost.length) mk.kwLost = op.lost.slice(0, 12);
      this.ptMarks.set(id, mk);
      this.show({ marks: { [id]: mk } });
    }
    return [id];
  }
  /** What leaves the battlefield takes its mark with it (asked before the card is moved, while it is still found). */
  ptClear(op) {
    if (op.from !== 'battlefield' || op.to === 'battlefield' || !this.ptMarks.size) return;
    const gone = {};
    for (const ref of op.cards || [op.card]) {
      const id = ref && this.idOf(ref, op.fromSeat != null ? op.fromSeat : op.seat);
      // a stack of like tokens shares one card on the table: its mark stays while any of them does
      if (id && this.ptMarks.has(id) && !(this.stacks && this.stacks.has(id))) { this.ptMarks.delete(id); gone[id] = null; }
    }
    if (Object.keys(gone).length) this.show({ marks: gone });
  }
  async move(op) {
    await this.leaveFlash(op);
    this.ptClear(op);
    const out = [];
    for (const ref of op.cards || [op.card]) {
      const id = await this.moveOne(op, ref);
      if (id) out.push(id);
    }
    for (const t of op.targets || []) {
      const id = t.player != null || /^player:/.test(t.key || '') ? 'trk-life-' + this.tab(t.player != null ? t.player : +String(t.key).split(':')[1]) : this.idOf(t, null);
      if (id) out.push(id);
    }
    return out;
  }
  async moveOne(op, ref) {
    const from = op.from, to = op.to, fromE = op.fromSeat, toE = op.toSeat;
    const toTab = this.tab(toE), ownerE = Number(String(ref.key).split(':')[0]);
    const ownerTab = this.tab(ownerE);
    const actor = this.actor(this.isAiSeat(toE) ? toE : this.isAiSeat(fromE) ? fromE : toE != null ? toE : fromE);
    // a face-down card (morph, manifest, foretold): found by what it really is, laid face down; the name is never said
    const fd = !!ref.faceDown;
    const name = (fd && ref.real) || ref.name || ref.guess;
    // already on the table: the person put it there (a play), or the engine's key is tied to a table card
    const onTable = ref.key && this.ids.get(ref.key) && this.card(this.ids.get(ref.key)) ? this.ids.get(ref.key) : null;
    // ── out of a hidden zone ──
    if ((from === 'hand' || from === 'library') && !onTable) {
      const b = this.actor(fromE);
      const H = this.isHuman(fromE);
      const lib = b.pile(this.tab(fromE), 'library');
      if (to === 'hand' || to === 'library' || to === 'gone' || !name) {
        if (!H && from === 'library' && to === 'hand' && lib) { b.send({ t: 'pile.draw', pileId: lib.id, count: 1, to: 'hand' }); await this.barrier([b]); }
        return null;
      }
      if (from === 'hand') {
        let hid = H ? this.handIds.get(ref.key) : null;
        if (!hid || !b.hand().some(h => h.id === hid)) {
          const r = await b.request({ t: 'playtest.arrange', want: [{ name, to: 'hand' }] });
          const bound = new Set(this.handIds.values());
          const h = (r.hand || []).find(c => sameCard(c.name, name) && !bound.has(c.id)) || (r.hand || []).find(c => sameCard(c.name, name));
          hid = h ? h.id : null;
        }
        if (!hid) { this.stats.unmapped++; this.o.log(`no ${name} in ${b.name}'s hand or library`); return null; }
        if (H) { this.handIds.delete(ref.key); this.selfPlaced.add(hid); }
        if (to === 'battlefield' || to === 'stack' || (fd && to === 'exile')) {
          const face = (b.hand().find(c => c.id === hid) || {}).face || {};
          // (face down: a 2/2 creature's row; a foretold card lies face down beside the others, not in the exile pile, where its face would show)
          const row = to === 'stack' ? 'stack' : fd ? (to === 'exile' ? 'other' : 'creature') : rowFor(face.typeLine);
          const at = (await b.spots(row, 1, to === 'battlefield' && !fd && isLandType(face.typeLine) ? name : undefined, this.hosts()))[0];
          b.send({ t: 'hand.play', cardId: hid, x: at.x, z: at.z, faceUp: !fd, rot: at.rot });
          if (op.tapped) b.send({ t: 'card.tap', ids: [hid], tapped: true });
          this.ids.set(ref.key, hid); this.zoneOf.delete(ref.key); this.touched.add(hid);
          await this.barrier([b]);
          return hid;
        }
        // discarded, exiled from hand, put into the command zone
        b.send({ t: 'hand.toZone', cardId: hid, seat: toTab, zone: to === 'command' ? 'command' : to === 'phased' ? 'exile' : to });
        if (to === 'command') { this.ids.set(ref.key, hid); this.touched.add(hid); } else this.zoneOf.set(ref.key, { seat: toTab, zone: to });
        await this.barrier([b]);
        return to === 'command' ? hid : this.pileId(toTab, to);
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
      const id = await this.takeToTable(b, r.libraryId, top.id, name);
      if (id) await this.place(actor, id, ref.key, to, toE, op.tapped, fd);
      return id;
    }
    // ── out of a graveyard or exile ──
    if ((from === 'graveyard' || from === 'exile') && !onTable) {
      const src = this.zoneOf.get(ref.key);
      const pileOwner = src ? src.seat : this.tab(fromE);
      const pile = this.pileObj(pileOwner, from);
      if (!pile || !name) return null;
      const r = await this.obs.request({ t: 'playtest.read', pileIds: [pile.id] });
      const p = (r.piles || [])[0];
      const k = p ? p.cards.findIndex(c => sameCard(c.name, name)) : -1;
      if (k < 0) { this.stats.unmapped++; return null; }
      const cardId = p.ids[k];
      if (to === 'hand') {
        const tb = this.actor(toE);
        tb.send({ t: 'pile.take', pileId: pile.id, cardId, to: 'hand' });
        await this.barrier([tb]);
        this.zoneOf.delete(ref.key);
        return null;
      }
      const id = await this.takeToTable(actor, pile.id, cardId, name);
      if (!id) return null;
      if (to === 'graveyard' || to === 'exile' || to === 'library' || to === 'command') {
        actor.send({ t: 'card.toZone', ids: [id], seat: toTab, zone: to });
        if (to === 'command') { this.ids.set(ref.key, id); this.touched.add(id); } else { this.ids.delete(ref.key); this.zoneOf.set(ref.key, { seat: toTab, zone: to }); }
        await this.barrier([actor]);
        return to === 'command' ? id : this.pileId(toTab, to);
      }
      await this.place(actor, id, ref.key, to, toE, op.tapped, fd);
      return id;
    }
    // ── a card on the table (battlefield, stack, command zone) ──
    const id = onTable || this.idOf(ref, from === 'battlefield' ? fromE : from === 'command' ? ownerE : fromE);
    if (!id) { this.stats.unmapped++; this.o.log(`op ${op.seq}: cannot find ${name || ref.key} on the table`); return null; }
    if (to === 'battlefield' || to === 'stack') {
      await this.place(actor, id, ref.key, to, toE, op.tapped, fd);
      return id;
    }
    if (to === 'hand') {
      actor.send({ t: 'card.toHand', ids: [id], seat: ownerTab });
      this.ids.delete(ref.key);
      await this.barrier([actor]);
      if (this.isHuman(ownerE) && this.ctl) { const h = this.ctl.hand().find(x => sameCard(x.face.name, name) && ![...this.handIds.values()].includes(x.id)); if (h) { this.handIds.set(ref.key, h.id); this.handSeen.add(h.id); } }
      return null;
    }
    if (to === 'gone') { actor.send({ t: 'card.toZone', ids: [id], seat: ownerTab, zone: 'graveyard' }); this.ids.delete(ref.key); await this.barrier([actor]); return null; }
    // A commander leaving the battlefield for the command zone stays a card on the table, and the table carries counters
    // with a card it moves: take them off (a new object; its counters and statuses stayed behind).
    if (to === 'command' && from === 'battlefield') this.clearCounters(actor, id);
    actor.send({ t: 'card.toZone', ids: [id], seat: to === 'command' ? ownerTab : toTab, zone: to === 'phased' ? 'exile' : to });
    // (a commander going home stays a card on the table, in its command zone)
    if (to === 'command') { this.ids.set(ref.key, id); this.touched.add(id); }
    else { this.ids.delete(ref.key); this.zoneOf.set(ref.key, { seat: toTab, zone: to }); }
    await this.barrier([actor]);
    return to === 'command' ? id : this.pileId(toTab, to);
  }
  pileObj(tab, role) { return this.obs.pile(tab, role); }
  pileId(tab, role) { const p = this.pileObj(tab, role); return p ? p.id : null; }
  /** A card out of a pile onto the table (beside the pile); its new id. */
  /**
   * A reveal (Chaos Warp's top card, explore, a dig): each card from the library is taken off it face up beside the stack
   * for the pause, then put back on top face down (unreveal; a later op moves it from there). From a hand: said only.
   */
  async reveal(op) {
    this.revealSaid = (op.cards || []).map(c => c.name).filter(Boolean);
    const b = this.actor(op.seat);
    if (op.from !== 'library' || !b) return [this.pileId(this.tab(op.seat), op.from)].filter(Boolean);
    const shown = [], cards = (op.cards || []).slice(0, 6);
    // the first card revealed is the library's top: arrange from the last so they leave in order
    for (const ref of cards.slice().reverse()) {
      if (!ref.name) continue;
      const r = await b.request({ t: 'playtest.arrange', want: [{ name: ref.name, to: 'top' }] });
      const top = (r.top || [])[0];
      if (!top || !r.libraryId) { this.stats.unmapped++; continue; }
      const id = await this.takeToTable(b, r.libraryId, top.id, ref.name);
      if (!id) continue;
      const c = this.card(id);
      if (c && !c.faceUp) b.send({ t: 'card.flip', ids: [id], faceUp: true });
      const at = (await b.spots('stack', 1, undefined, this.hosts()))[0];
      if (at) b.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: at.rot }] });
      shown.unshift(id); this.libraryId = r.libraryId;
    }
    if (shown.length) { await this.barrier([b]); this.revealing = { b, ids: shown, pileId: this.libraryId }; }
    return shown;
  }
  /** Put the cards a reveal took off the library back on top, face down, in the order they were. */
  async unreveal() {
    const r = this.revealing; this.revealing = null;
    if (!r) return;
    this.busy++;
    try {
      const ids = r.ids.filter(id => this.card(id));
      if (!ids.length) return;
      r.b.send({ t: 'card.flip', ids, faceUp: false });
      for (const id of ids.slice().reverse()) r.b.send({ t: 'card.toPile', ids: [id], pileId: r.pileId, position: 'top' });
      await this.barrier([r.b]);
    } catch (e) { this.stats.errors++; this.o.log(`unreveal: ${(e && e.stack) || e}`); }
    finally { try { this.settle(); } catch { /* gone */ } this.busy--; }
  }
  async takeToTable(bot, pileId, cardId, name) {
    const before = new Set(Object.keys(this.view.objects));
    bot.send({ t: 'pile.take', pileId, cardId, to: 'table' });
    await this.barrier([bot]);
    const fresh = Object.values(this.view.objects).find(o => !before.has(o.id) && o.kind === 'card' && o.face && sameCard(o.face.name, name));
    if (fresh) this.touched.add(fresh.id);
    return fresh ? fresh.id : null;
  }
  /** Move a table card to its place on seat `toE`'s side: a battlefield row, or the stack. Each seat's own socket asks for its spot. */
  async place(bot, id, key, to, toE, tapped, faceDown) {
    const c = this.card(id);
    if (!c) return;
    const pb = this.actor(toE);
    const tl = c.face && !faceDown ? c.face.typeLine : faceDown ? 'Creature' : '';
    const at = (await pb.spots(to === 'stack' ? 'stack' : rowFor(tl), 1, to === 'battlefield' && isLandType(tl) ? c.face.name : undefined, this.hosts()))[0];
    if (at) bot.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: at.rot }] });
    if (tapped != null && !!tapped !== !!c.tapped) bot.send({ t: 'card.tap', ids: [id], tapped: !!tapped });
    // face down (manifested, cast face down) or face up again (a foretold card cast from exile)
    if (!!c.faceUp === !!faceDown) bot.send({ t: 'card.flip', ids: [id], faceUp: !faceDown });
    if (key) { this.ids.set(key, id); this.zoneOf.delete(key); }
    this.touched.add(id);
    await this.barrier([bot]);
  }

  async tokens(op) {
    const b = this.actor(op.seat);
    const out = [];
    if (!b) return out;
    const byFace = new Map();
    for (const t of op.cards) { const k = tokenSig(t); if (!byFace.has(k)) byFace.set(k, []); byFace.get(k).push(t); }
    for (const list of byFace.values()) {
      const fresh = await this.spawnTokens(b, this.tab(op.seat), list[0], list.length);
      const tap = [];
      list.forEach((t, k) => { const id = fresh[k]; if (!id) return; this.ids.set(t.key, id); this.touched.add(id); out.push(id); if (t.tapped) tap.push(id); });
      if (tap.length) { b.send({ t: 'card.tap', ids: tap, tapped: true }); await this.barrier([b]); }
    }
    return out;
  }
  /** `n` cards of token `t` onto table seat `tab`'s side (by its socket `b`): their ids, oldest first. */
  async spawnTokens(b, tab, t, n) {
    const face = await this.o.tokenFace(t.name, t.pt, t.typeLine, t.colors, t.text, t.from, t.copy);
    if (!face) { this.stats.unmapped += n; return []; }
    const spots = await b.spots(isCreatureType(t.typeLine) ? 'creature' : 'other', Math.min(10, n));
    const before = new Set(Object.keys(this.view.objects));
    for (let k = 0; k < n; k++) { const at = spots[k] || spots[spots.length - 1]; b.send({ t: 'card.spawn', face, x: at.x, z: at.z, isToken: true }); }
    await this.barrier([b]);
    return Object.values(this.view.objects).filter(o => !before.has(o.id) && o.kind === 'card' && o.isToken && o.owner === tab).sort((x, y) => x.order - y.order).map(o => o.id);
  }

  // ── token stacks ───────────────────────────────────────────────────────────
  /**
   * Before an op is shown: tokens made, tapped, untapped, given counters or gone change which stacks they lie in
   * (regroup), then the op is cut down to what is still shown card by card. A token in a stack is shown by its stack's
   * count, so the op drops it; a token that has just left a stack (a counter, an aura, a status) has a card of its own
   * again by then, and the op goes on to it. { op: what is left to show, ids: stack cards it touched, skip: nothing left }.
   */
  async stackStep(op) {
    const none = { op, ids: [], skip: false };
    if (op.private) return none;
    const sickOf = t => isCreatureType(t.typeLine) && !/\bhaste\b/i.test(t.text || '');
    if (op.type === 'token') for (const t of op.cards || []) if (t && t.key) this.tokInfo.set(t.key, { sig: tokenSig(t), t, sick: sickOf(t) });
    if (!this.tokInfo.size) return none;
    // summoning sickness: gone when its controller's turn starts; back when it changes hands
    if (op.type === 'turn') for (const [k, inf] of this.tokInfo) { const w = this.where(k); if (w && w.seat === op.seat) inf.sick = false; }
    if (op.type === 'control' && op.card && this.tokInfo.has(op.card.key)) { const inf = this.tokInfo.get(op.card.key); inf.sick = sickOf(inf.t); }
    if (op.type === 'status' && op.card) { if ((op.status || []).length) this.tokStatus.add(op.card.key); else this.tokStatus.delete(op.card.key); }
    this.tokFight = this.fightKeys(op);
    const was = new Map(this.stackOf);
    const freed = await this.regroup();
    const hidden = k => !!k && (this.stackOf.has(k) || (was.has(k) && !freed.has(k)));
    const ids = new Set();
    const mark = k => { const s = this.stackOf.get(k) || was.get(k); if (s && this.card(s)) ids.add(s); };
    const skip = () => ({ op, ids: [...ids], skip: true });
    let out = op;
    switch (op.type) {
      case 'token': {
        const cards = (op.cards || []).filter(t => !hidden(t.key) || (mark(t.key), false));
        if (!cards.length) return skip();
        if (cards.length !== op.cards.length) out = Object.assign({}, op, { cards });
        break;
      }
      case 'tap': {
        const keep = (op.keys || []).map((k, i) => i).filter(i => !hidden(op.keys[i]) || (mark(op.keys[i]), false));
        if (!keep.length) return skip();
        if (keep.length !== op.keys.length) out = Object.assign({}, op, { keys: keep.map(i => op.keys[i]), ...(op.names ? { names: keep.map(i => op.names[i]) } : {}) });
        break;
      }
      case 'move': case 'cast': {
        const refs = op.cards || [op.card];
        const keep = refs.filter(r => r && (!hidden(r.key) || (mark(r.key), false)));
        if (!keep.length) return skip();
        if (keep.length !== refs.length) out = Object.assign({}, op, op.cards ? { cards: keep } : { card: keep[0] });
        break;
      }
      case 'counters': case 'status': case 'attach': case 'transform': case 'control':
        if (op.card && hidden(op.card.key)) { mark(op.card.key); return skip(); }
        break;
      default: break;
    }
    return { op: out, ids: [...ids], skip: false };
  }
  /**
   * The tokens in a block this combat, blockers and the attackers they block, as of `op` (trackShow keeps the combat only
   * after the op is shown): each lies as a card of its own until combat is over, so two tokens of one stack blocking two
   * attackers are two cards with an arrow each, not one card with two arrows that seems to survive both. An attacking stack
   * nobody blocks stays one card.
   */
  fightKeys(op) {
    const out = new Set(), c = this.combatNow;
    const over = op.type === 'turn' || op.type === 'game_over' || (op.type === 'step' && !['attackers', 'blockers', 'damage'].includes(op.step)) || (op.type === 'attack' && !op.update);
    const add = b => { if (b.attacker && b.attacker.key) out.add(b.attacker.key); for (const x of b.blockers || []) if (x && x.key) out.add(x.key); };
    if (c && !over) for (const b of c.blocks || []) add(b);
    if (op.type === 'blocks') for (const b of op.blocks || []) if ((b.blockers || []).length) add(b);
    return out;
  }
  /**
   * Lay the tokens on the battlefield as the rules have them now. Plain copies of one token on one side (no counters,
   * nothing attached, no status) lie as one card per state — ready, summoning sick, tapped — with their count on it,
   * once there are STACK_AT of them, until fewer than UNSTACK_BELOW are left. A token leaving a stack, and still on
   * the battlefield, gets a card of its own again; one joining a stack loses its own. The keys freed (with a card now).
   */
  async regroup() {
    const freed = new Set(), used = new Set();
    const hosts = new Set();
    for (const s of this.model.seats) if (s) for (const c of s.zones.battlefield.values()) if (c.attachedTo) hosts.add(c.attachedTo);
    const byGroup = new Map();
    for (const [k, inf] of this.tokInfo) {
      const w = this.where(k);
      if (!w || w.zone !== 'battlefield') { this.tokInfo.delete(k); this.tokStatus.delete(k); continue; }
      const c = this.model.seats[w.seat].zones.battlefield.get(k);
      if (!c || c.attachedTo || hosts.has(k) || this.tokStatus.has(k) || (this.tokFight && this.tokFight.has(k)) || Object.values(c.counters || {}).some(n => n)) continue;
      const gk = w.seat + '|' + inf.sig;
      if (!byGroup.has(gk)) byGroup.set(gk, []);
      byGroup.get(gk).push({ k, bucket: c.tapped ? 'tapped' : inf.sick ? 'sick' : 'ready' });
    }
    for (const gk of [...this.grouped]) if (!byGroup.has(gk)) this.grouped.delete(gk);
    const want = new Map();                          // gk|bucket → { gk, bucket, seat, keys }
    for (const [gk, list] of byGroup) {
      if (list.length < (this.grouped.has(gk) ? UNSTACK_BELOW : STACK_AT)) { this.grouped.delete(gk); continue; }
      this.grouped.add(gk);
      for (const x of list) {
        const wk = gk + '|' + x.bucket;
        if (!want.has(wk)) want.set(wk, { gk, bucket: x.bucket, seat: +gk.split('|')[0], keys: [] });
        want.get(wk).keys.push(x.k);
      }
    }
    const stacked = new Set();
    for (const w of want.values()) for (const k of w.keys) stacked.add(k);
    // (1) out of a stack, still on the battlefield: a card of its own (tapped as it is)
    const leaving = [...this.stackOf.keys()].filter(k => !stacked.has(k));
    for (const k of leaving) this.stackOf.delete(k);
    const back = new Map();
    for (const k of leaving) {
      if (!this.tokInfo.has(k)) continue;
      const w = this.where(k), bk = w.seat + '|' + this.tokInfo.get(k).sig;
      if (!back.has(bk)) back.set(bk, []);
      back.get(bk).push(k);
    }
    for (const [bk, keys] of back) {
      const seat = +bk.split('|')[0], b = this.actor(seat);
      const fresh = await this.spawnTokens(b, this.tab(seat), this.tokInfo.get(keys[0]).t, keys.length);
      const tap = [];
      keys.forEach((k, i) => {
        const id = fresh[i];
        if (!id) return;
        this.ids.set(k, id); this.touched.add(id); freed.add(k);
        if (this.model.seats[seat].zones.battlefield.get(k).tapped) tap.push(id);
      });
      if (tap.length) { b.send({ t: 'card.tap', ids: tap, tapped: true }); used.add(b); }
    }
    // (2) into a stack: its own card goes (a token put in a graveyard is gone)
    for (const w of want.values()) for (const k of w.keys) {
      const id = this.ids.get(k);
      if (!id) continue;
      this.ids.delete(k); this.expect.delete(id);
      if (this.card(id)) { const b = this.actor(w.seat); b.send({ t: 'card.toZone', ids: [id], seat: this.tab(w.seat), zone: 'graveyard' }); used.add(b); }
    }
    // (3) the stack cards: one per side, token and state, with its count; a state none are in any more has none
    const have = new Map();
    for (const [id, s] of [...this.stacks]) {
      const wk = s.gk + '|' + s.bucket;
      if (want.has(wk) && this.card(id) && !have.has(wk)) { have.set(wk, id); continue; }
      this.stacks.delete(id);
      if (this.card(id)) { const b = this.actor(+s.gk.split('|')[0]); b.send({ t: 'card.toZone', ids: [id], seat: this.tab(+s.gk.split('|')[0]), zone: 'graveyard' }); used.add(b); }
    }
    for (const [wk, w] of want) {
      const b = this.actor(w.seat);
      let id = have.get(wk);
      if (!id) {
        id = (await this.spawnTokens(b, this.tab(w.seat), this.tokInfo.get(w.keys[0]).t, 1))[0];
        if (!id) continue;
        if (w.bucket === 'tapped') b.send({ t: 'card.tap', ids: [id], tapped: true });
        if (w.bucket === 'sick') b.send({ t: 'counter.add', cardId: id, type: 'custom', delta: 1, label: SICK_LABEL });
      }
      this.stacks.set(id, { gk: w.gk, bucket: w.bucket, keys: w.keys });
      for (const k of w.keys) this.stackOf.set(k, id);
      const n = countersOn(this.view, id)['custom:' + STACK_LABEL] || 0;
      if (n !== w.keys.length) b.send({ t: 'counter.add', cardId: id, type: 'custom', delta: w.keys.length - n, label: STACK_LABEL });
      used.add(b);
    }
    if (used.size) await this.barrier([...used]);
    return freed;
  }
  /** Prompt options that are one stack's tokens (they share its card) as one option with a count: { list, members: group key → keys }. */
  stackOptions(list) {
    const byId = new Map();
    for (const o of list) if (o.id && this.stacks.has(o.id)) { if (!byId.has(o.id)) byId.set(o.id, []); byId.get(o.id).push(o); }
    const members = new Map(), of = new Map(), out = [];
    for (const o of list) {
      const same = o.id ? byId.get(o.id) : null;
      if (!same || same.length < 2) { out.push(o); continue; }
      const gk = 'stack:' + o.id;
      of.set(o.key, gk);
      if (members.has(gk)) { members.get(gk).push(o.key); continue; }
      members.set(gk, [o.key]);
      out.push(Object.assign({}, o, { key: gk, count: same.length }));
    }
    return { list: out, members, of: k => of.get(k) || k };
  }
  async tap(op) {
    const ids = op.keys.map((k, i) => this.idOf({ key: k, name: op.names && op.names[i] }, op.seat)).filter(Boolean);
    const change = ids.filter(id => !!(this.card(id) || {}).tapped !== !!op.tapped);
    for (const id of ids) this.touched.add(id);
    if (change.length) { const b = this.actor(op.seat); b.send({ t: 'card.tap', ids: change, tapped: !!op.tapped }); await this.barrier([b]); }
    return ids;
  }
  async counters(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id) return [];
    const b = this.actor(op.seat);
    const have = countersOn(this.view, id);
    const want = {};
    for (const [k, n] of Object.entries(op.counters || {})) { const ct = counterType(k); const kk = ct.type === 'custom' ? 'custom:' + ct.label : ct.type; want[kk] = { ct, n: (want[kk] ? want[kk].n : 0) + n }; }
    for (const [kk, w] of Object.entries(want)) { const d = w.n - (have[kk] || 0); if (d) b.send({ t: 'counter.add', cardId: id, type: w.ct.type, delta: d, ...(w.ct.label ? { label: w.ct.label } : {}) }); }
    for (const [kk, n] of Object.entries(have)) if (!want[kk] && n) { const custom = kk.startsWith('custom:'); b.send({ t: 'counter.add', cardId: id, type: custom ? 'custom' : kk, delta: -n, ...(custom ? { label: kk.slice(7) } : {}) }); }
    this.touched.add(id);
    await this.barrier([b]);
    return [id];
  }
  /** Take every counter (and status label) off a table card. */
  clearCounters(b, id) {
    for (const status of [false, true]) for (const [kk, n] of Object.entries(countersOn(this.view, id, status))) {
      if (!n) continue;
      const custom = kk.startsWith('custom:');
      b.send({ t: 'counter.add', cardId: id, type: custom ? 'custom' : kk, delta: -n, ...(custom ? { label: kk.slice(7) } : {}) });
    }
  }
  /** Goaded, exerted, no abilities…: a labelled counter each, so it shows on the card. */
  async status(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id) return [];
    const b = this.actor(op.seat);
    const have = countersOn(this.view, id, true);
    const want = new Set((op.status || []).map(x => STATUS_LABEL[x]).filter(Boolean));
    for (const l of want) if (!have['custom:' + l]) b.send({ t: 'counter.add', cardId: id, type: 'custom', delta: 1, label: l });
    for (const [kk, n] of Object.entries(have)) if (n && !want.has(kk.slice(7))) b.send({ t: 'counter.add', cardId: id, type: 'custom', delta: -n, label: kk.slice(7) });
    this.touched.add(id);
    await this.barrier([b]);
    return [id];
  }
  /** The cards still on the table tucked under host `hid` (one gone to a graveyard drops out). */
  tuckedUnder(hid) {
    const list = (this.tucked.get(hid) || []).filter(x => this.card(x));
    if (list.length) this.tucked.set(hid, list); else this.tucked.delete(hid);
    return list;
  }
  /** Hosts with something tucked under them: never a fan for the next copy of a land (spots' `apart`). */
  hosts() { return [...this.tucked.keys()].filter(h => this.card(h) && this.tuckedUnder(h).length); }
  /** An aura or equipment attached (the op 'attach'; not `attach(send)`, the driver's events port). */
  async attachTo(op) {
    const id = this.idOf(op.card, op.seat);
    if (!id) return [];
    const b = this.actor(op.seat);
    this.touched.add(id);
    if (op.to && op.to.player != null) {
      // a curse: beside the life counter of the player it enchants, on the side away from the commander-damage dials
      // (those are at +u, where a card would hide under them); a second curse is fanned out beyond the first
      const tab = this.tab(op.to.player), trk = this.obj('trk-life-' + tab), fr = this.frames[tab];
      if (trk && fr) {
        const l = seatLocal(fr, trk.x, trk.z);
        const near = Object.values(this.view.objects).filter(o => o.kind === 'card' && o.id !== id && !o.peek && Math.hypot(o.x - trk.x, o.z - trk.z) < 0.3).map(o => seatLocal(fr, o.x, o.z));
        let du = 0.085;
        while (du < 0.3 && near.some(p => Math.abs(p.u - (l.u - du)) < 0.015 && Math.abs(p.v - l.v) < 0.03)) du += 0.03;
        const at = seatPoint(fr, l.u - du, l.v);
        b.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: fr.facing }] });
        await this.barrier([b]);
        return [id, trk.id];
      }
      return [id];
    }
    if (op.to) {
      const host = this.card(this.idOf(op.to, null));
      if (host) {
        // Tucked under its host, its top edge showing; a second one a little further out, so each name still shows.
        // A land fanned with its copies (Forests share a slot) first moves to a slot of its own, and is kept apart from
        // the fan after (spots' `apart`), so an enchanted land never lies in a pile of plain ones.
        const fr = this.frames[this.sideOf(host) != null ? this.sideOf(host) : this.tab(op.seat)];
        for (const [h, list] of this.tucked) { const k = list.indexOf(id); if (k >= 0) list.splice(k, 1); if (!list.length) this.tucked.delete(h); }
        const list = this.tuckedUnder(host.id);
        let hx = host.x, hz = host.z;
        const name = host.face && host.face.name, hl = seatLocal(fr, hx, hz);
        const fanned = name && isLandType(host.face.typeLine) && Object.values(this.view.objects).some(o => o.kind === 'card' && o.id !== host.id && o.face && o.face.name === name
          && (p => Math.abs(p.u - hl.u) < 0.07 && Math.abs(p.v - hl.v) < 0.06)(seatLocal(fr, o.x, o.z)));
        if (fanned && !list.length) {
          const own = (await b.spots('land', 1))[0];
          if (own) { hx = own.x; hz = own.z; }
        }
        list.push(id);
        this.tucked.set(host.id, list);
        const l = seatLocal(fr, hx, hz), moves = [];
        // furthest first, the host last, so each lies under the one before it
        for (let k = Math.min(list.length, 4) - 1; k >= 0; k--) {
          const at = seatPoint(fr, l.u + 0.012 * (k + 1), l.v + 0.03 + 0.022 * k);
          moves.push({ id: list[k], x: at.x, z: at.z, rot: host.rot });
          this.touched.add(list[k]);
        }
        for (const m of moves) b.send({ t: 'obj.move', moves: [m] });
        b.send({ t: 'obj.move', moves: [{ id: host.id, x: hx, z: hz, rot: host.rot }] });
        this.touched.add(host.id);
        await this.barrier([b]);
        return [id, host.id];
      }
    } else {
      const at = (await b.spots('other', 1))[0];
      if (at) b.send({ t: 'obj.move', moves: [{ id, x: at.x, z: at.z, rot: at.rot }] });
      await this.barrier([b]);
    }
    return [id];
  }
  async transform(op) {
    const id = this.idOf(op.card, op.seat);
    const c = this.card(id);
    // turned face up (morph, manifest), or face down: the card is flipped where it lies
    if (c && (op.faceUp || op.faceDown) && !!c.faceUp !== !!op.faceUp) { const b = this.actor(op.seat); b.send({ t: 'card.flip', ids: [id], faceUp: !!op.faceUp }); this.touched.add(id); await this.barrier([b]); return [id]; }
    if (c && c.face && c.face.backImageUrl && norm(op.name) !== norm(c.face.name)) { const b = this.actor(op.seat); b.send({ t: 'card.transform', id }); this.touched.add(id); await this.barrier([b]); }
    return id ? [id] : [];
  }
  async control(op) {
    const id = this.idOf(op.card, op.fromSeat);
    if (!id) return [];
    const b = this.actor(op.toSeat);
    await this.place(b, id, op.card.key, 'battlefield', op.toSeat, op.tapped);
    return [id];
  }
  async life(op) {
    const tab = this.tab(op.seat), id = 'trk-life-' + tab, t = this.obj(id);
    if (!t || !t.values) return [];
    const d = op.life - t.values[0];
    this.touched.add(id);
    if (d) this.flash([{ seat: tab, text: d > 0 ? `+${d}` : `${d}`, tone: d > 0 ? 'gain' : 'damage' }]);
    if (d) { const b = this.actor(op.seat); b.send({ t: 'tracker.adjust', id, index: 0, delta: d }); await this.barrier([b]); }
    return [id];
  }
  async cmdDamage(op) {
    const id = 'trk-cmd-' + this.tab(op.seat), t = this.obj(id), src = this.tab(op.fromSeat);
    if (!t || !t.values) return [];
    const d = op.total - (t.values[src] || 0);
    if (d) { const b = this.actor(op.fromSeat); b.send({ t: 'tracker.adjust', id, index: src, delta: d }); await this.barrier([b]); }
    return [id];
  }

  // ── questions ──────────────────────────────────────────────────────────────
  /** A card or player offered in a prompt, as the table names it. */
  option(x) {
    if (!x) return null;
    if (x.kind === 'player' || /^player:/.test(x.key || '')) {
      const s = x.seat != null ? x.seat : +String(x.key).split(':')[1];
      return { key: cap(x.key, 60), seat: this.tab(s), name: cap(this.isHuman(s) ? 'You' : x.name, 80), note: x.life != null ? `life ${x.life}` : undefined };
    }
    let id = null;
    if (x.zone === 'hand' && this.isHuman(x.seat)) id = this.handIds.get(x.key) || null;
    else if (x.zone !== 'trigger' && (!x.zone || ['battlefield', 'command', 'stack'].includes(x.zone))) id = this.idOf(x, x.seat);
    const notes = [];
    if (x.power != null) notes.push(`${x.power}/${x.toughness}`);
    if (x.loyalty != null) notes.push(`loyalty ${x.loyalty}`);
    if (x.tapped) notes.push('tapped');
    if (!id && x.zone && x.zone !== 'battlefield' && x.zone !== 'trigger') notes.push(this.isHuman(x.seat) ? `in your ${x.zone}` : `in ${x.zone}`);
    const o = { key: cap(x.key, 60), name: cap(x.name || 'a card', 120) };
    if (id) o.id = id;
    // off the table (and my hand, which is not on the table): the strip shows the card's picture
    if (!id || x.zone === 'hand') { const img = this.imgFor(x.name); if (img) o.img = img; }
    if (notes.length) o.note = cap(notes.join(', '), 60);
    return o;
  }
  imgFor(name) {
    if (!name) return null;
    if (this.imgs.has(norm(name))) return this.imgs.get(norm(name));
    for (const o of Object.values(this.view.objects)) if (o.kind === 'card' && o.face && o.face.imageUrl && sameCard(o.face.name, name)) return o.face.imageUrl;
    for (const h of this.ctl ? this.ctl.hand() : []) if (h.face && h.face.imageUrl && sameCard(h.face.name, name)) return h.face.imageUrl;
    return null;
  }
  /** Pictures of the cards in piles (graveyards, exiles, the person's library), for choices that are not on the table. */
  async learnImages(names) {
    const want = names.filter(n => n && !this.imgFor(n));
    if (!want.length || !this.ctl) return;
    const add = (n, u) => { if (n && /^https:\/\//.test(u || '')) this.imgs.set(norm(n), u); };
    try { const r = await this.ctl.request({ t: 'playtest.read' }); for (const p of r.piles || []) for (const f of p.cards) add(f.name, f.imageUrl); } catch { /* none */ }
    if (want.some(n => !this.imgFor(n))) { try { const r = await this.ctl.request({ t: 'playtest.library' }); for (const c of r.cards || []) add(c.name, c.imageUrl); } catch { /* none */ } }
  }
  async ask(p) {
    if (this.stopped) return null;
    await this.gate();
    const opts = list => (list || []).map(x => this.option(x)).filter(Boolean);
    const offTable = list => (list || []).filter(x => x && x.name && x.zone && !['battlefield', 'command', 'stack'].includes(x.zone)).map(x => x.name);
    switch (p.kind) {
      case 'priority': {
        this.actions = this.mapActions(p.legal || []);
        this.pool = (p.pool || []).map(String);
        if (p.stops) this.stops = { mine: p.stops.mine || [], theirs: p.stops.theirs || [] };
        // T206: Pass turn pressed while the engine was already on its way to this question (blocked in ask, so the settings
        // event waits on its port): the person is passing until the next turn, so this window is passed the same way
        if (this.passing) return { type: 'pass', until: 'end_of_turn' };
        const r = await this.waitFor({ kind: 'priority', text: p.text, step: p.step || undefined, active: p.active != null ? this.tab(p.active) : undefined, forced: !!p.forced }, { intent: true, event: true });
        if (!r) return null;
        if (r.reply) return r.reply.dflt ? null : { type: 'pass', ...(r.reply.eot ? { until: 'end_of_turn' } : {}) };
        return r.intent || r.event;
      }
      case 'choose': {
        await this.learnImages(offTable(p.options));
        const options = opts(p.options);
        const hint = p.suggest !== false && p.default && Array.isArray(p.default.choose) ? p.default.choose.map(String) : undefined;   // suggest: false — nothing picked in advance (what the person loses)
        const r = await this.waitFor({ kind: 'choose', what: cap(p.what, 30), text: p.text, min: p.min | 0, max: Math.max(p.min | 0, p.max | 0), options, hint });
        if (!r || !r.reply || r.reply.dflt || !Array.isArray(r.reply.keys)) return null;
        return { choose: r.reply.keys.filter(k => options.some(o => o.key === k)) };
      }
      case 'yesno': case 'pay': case 'discard_or_life': {
        const words = p.kind === 'discard_or_life' ? { yes: 'Discard', no: `Lose ${p.life} life` } : p.kind === 'pay' ? { yes: 'Pay', no: "Don't pay" } : { yes: cap(p.yesWord || 'Yes', 30), no: cap(p.noWord || 'No', 30) };
        const r = await this.waitFor({ kind: 'yesno', what: cap(p.what || p.kind, 30), text: p.text, ...words });
        if (!r || !r.reply || r.reply.dflt || r.reply.yes == null) return null;
        return p.kind === 'pay' ? { pay: !!r.reply.yes } : p.kind === 'discard_or_life' ? { discard: !!r.reply.yes } : { yes: !!r.reply.yes };
      }
      case 'x': case 'number': {
        const dflt = p.default && p.default.value != null ? p.default.value | 0 : p.max | 0;
        const r = await this.waitFor({ kind: 'number', what: cap(p.what || 'x', 30), text: p.text, min: p.min | 0, max: Math.max(p.min | 0, p.max | 0), dflt });
        if (!r || !r.reply || r.reply.dflt || typeof r.reply.value !== 'number') return null;
        return { value: Math.max(p.min | 0, Math.min(p.max | 0, Math.round(r.reply.value))) };
      }
      case 'modes': {
        const options = (p.options || []).map(x => ({ key: String(x.index), name: cap(x.text, 120) }));
        const hint = p.default && Array.isArray(p.default.modes) ? p.default.modes.map(String) : undefined;
        const r = await this.waitFor({ kind: 'modes', text: p.text, min: p.min | 0, max: Math.max(p.min | 0, p.max | 0), options, hint });
        if (!r || !r.reply || r.reply.dflt || !Array.isArray(r.reply.keys)) return null;
        return { modes: r.reply.keys.map(Number).filter(n => Number.isInteger(n)) };
      }
      case 'mulligan': {
        const r = await this.waitFor({ kind: 'mulligan', text: p.text, options: opts(p.hand), yes: 'Keep', no: 'Mulligan' });
        if (!r || !r.reply || r.reply.dflt || r.reply.yes == null) return null;
        return { keep: !!r.reply.yes };
      }
      case 'attackers': {
        const A = this.stackOptions(opts(p.attackers));
        const attackers = A.list;
        const defenders =(p.defenders || []).map(d => (d.kind === 'player' ? { key: cap(d.key, 60), seat: this.tab(d.seat), name: cap(d.name, 80), note: [d.life != null ? `life ${d.life}` : null, d.tax ? `pay {${d.tax}} each` : null].filter(Boolean).join(', ') || undefined }
          : Object.assign({ key: cap(d.key, 60), name: cap(d.name, 80), note: [d.loyalty != null ? `loyalty ${d.loyalty}` : null, d.defense != null ? `battle, defense ${d.defense}` : null, d.tax ? `pay {${d.tax}} each` : null].filter(Boolean).join(', ') || undefined }, (() => { const id = this.idOf(d, d.kind === 'battle' && d.controller != null ? d.controller : d.seat); return id ? { id } : {}; })())));
        const hint = [...new Set((p.suggested || []).map(x => A.of(x.card)))];
        const r = await this.waitFor({ kind: 'attackers', text: p.text, attackers, defenders, hint, ...(p.error ? { error: cap(p.error, 200) } : {}) });
        if (!r || !r.reply || r.reply.dflt) return null;
        // a stack's attack: that many of its tokens (each stack's tokens can be split between defenders)
        const attacks = [], used = new Set();
        for (const a of r.reply.attacks || []) {
          if (!defenders.some(x => x.key === a.target)) continue;
          const m = A.members.get(a.card);
          if (m) {
            const n = a.count == null ? m.length : Math.max(0, Math.min(m.length, a.count | 0));
            for (const k of m.filter(x => !used.has(x)).slice(0, n)) { used.add(k); attacks.push({ card: k, target: a.target }); }
          } else if (attackers.some(x => x.key === a.card) && !used.has(a.card)) { used.add(a.card); attacks.push({ card: a.card, target: a.target }); }
        }
        return { attacks };
      }
      case 'blocks': {
        // a stack's tokens (attacking, or able to block) are one choice with a count
        const A = this.stackOptions((p.attackers || []).map(a => this.option(a)).filter(Boolean));
        const B = this.stackOptions(opts(p.blockers));
        const attackers = A.list, blockers = B.list;
        const aims = {};
        for (const a of p.attackers || []) if (a.target && !aims[A.of(a.key)]) aims[A.of(a.key)] = a.target.kind === 'player' || a.target.seat != null && !a.target.key ? 'player:' + a.target.seat : a.target.key || 'player:' + a.target.seat;
        const hint = [...new Set((p.suggested || []).flatMap(b => b.blockers || []).map(B.of))];
        const legal = {};
        for (const [a, bl] of Object.entries(p.legal || {})) { const row = legal[A.of(a)] || (legal[A.of(a)] = []); for (const b of bl || []) if (!row.includes(B.of(b))) row.push(B.of(b)); }
        const why = {};                              // the reasons, within a size budget (a wide board must not overflow the message)
        let budget = 24000;
        for (const [a0, row] of Object.entries(p.why || {})) for (const [b0, t] of Object.entries(row || {})) {
          const a = A.of(a0), b = B.of(b0);
          if (why[a] && why[a][b]) continue;
          const r = cap(t, 200);
          if ((budget -= r.length + a.length + b.length + 8) < 0) break;
          (why[a] = why[a] || {})[b] = r;
        }
        const menace = [...new Set((p.menace || []).map(String).map(A.of))];
        const r = await this.waitFor({ kind: 'blocks', text: p.text, attackers, blockers, legal, why, menace, aims, hint, ...(p.error ? { error: cap(p.error, 200) } : {}) });
        if (!r || !r.reply || r.reply.dflt) return null;
        // the blockers of each choice: a stack of blockers gives that many of its tokens
        const per = new Map(), usedB = new Set();
        for (const b of r.reply.blocks || []) {
          const m = B.members.get(b.blocker);
          const ks = m ? m.filter(k => !usedB.has(k)).slice(0, Math.max(0, Math.min(m.length, b.count == null ? 1 : b.count | 0))) : [b.blocker].filter(k => !usedB.has(k));
          if (!per.has(b.attacker)) per.set(b.attacker, []);
          for (const k of ks) { usedB.add(k); per.get(b.attacker).push(k); }
        }
        // a stack of attackers: its blockers dealt out one each in turn (two each to tokens with menace)
        const by = new Map();
        const put = (a, k) => { if (!by.has(a)) by.set(a, []); by.get(a).push(k); };
        for (const [ak, bl] of per) {
          const am = A.members.get(ak);
          if (!am) { for (const k of bl) put(ak, k); continue; }
          if (menace.includes(ak)) { const groups = Math.max(1, Math.min(am.length, Math.floor(bl.length / 2))); bl.forEach((k, i) => put(am[Math.min(Math.floor(i / 2), groups - 1)], k)); }
          else bl.forEach((k, i) => put(am[i % am.length], k));
        }
        return { blocks: [...by].map(([attacker, bl]) => ({ attacker, blockers: bl })) };
      }
      case 'ninjutsu': {
        const options = opts(p.ninjas).map((o, i) => Object.assign(o, { note: cap([o.note, p.ninjas[i].cost].filter(Boolean).join(', '), 60) }));
        const r = await this.waitFor({ kind: 'ninjutsu', text: p.text, options, attackers: opts(p.unblocked), min: 0, max: 1 });
        if (!r || !r.reply || r.reply.dflt) return null;
        const [ninja, returning] = r.reply.keys || [];
        return ninja && returning ? { ninja, returning } : { ninja: null };
      }
      case 'manual': {
        const before = p.phase === 'before';
        const r = await this.waitFor({ kind: 'manual', text: `${p.text || ''}${p.reason ? ' (' + p.reason + ')' : ''}`, yes: before ? 'Let the engine do what it can' : 'Fix it by hand', no: before ? "I'll do it by hand" : "It's fine" });
        if (!r || !r.reply || r.reply.dflt || r.reply.yes == null) return null;
        return before ? { mode: r.reply.yes ? 'engine' : 'manual' } : { fix: !!r.reply.yes };
      }
      default: return null;
    }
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
  // a basic land's mana ability is in its reminder text only
  if (!out.length && /^\(\{T\}: Add \{[WUBRGC]\}\.\)$/.test(String(text || '').trim())) out.push({ tap: true, mana: true });
  return out;
}

function sig(x) { return JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(kk => [kk, v[kk]])) : v)); }

module.exports = { TabletopAdapter, activatedAbilities, _inCommand: inCommand, longSeats, seatLocal, seatPoint, counterType, engineCounters, shortName, PAUSE, PACE_BASE_MS, PACE_FACTOR, REPEAT_PACE, LEAVE_LEAD, STEP_TEXT };
