'use strict';
// The Archive's own playtest table (docs/31-playtest-table.md): one live game (engine2/live) whose table is a page
// of this app, not the tabletop. The session is the adapter between the engine and that page:
//
//   engine (worker, runLive) ── op ─────────▶ events[] ── Server-Sent Events ──▶ the page draws it, at its own pace
//                            ── ask / next ─▶ events[] (one open question) ───▶ the person answers on the table
//                            ◀─ the answer ── act({ reply, value }) ◀── POST ──
//
// Every outward message is kept in `events`, in order, each with its index `n`. The page asks for the stream from
// the index it has reached, so a reload or a dropped connection replays the game to where it is and nothing is lost.
// Nothing waits on the page to pace the game: the engine runs on to its next question and the page plays the
// operations back with its own animations.
//
// Hidden information: an operation never names a hidden card of another seat (engine2/live/stream.js), and `real`
// (a face-down card's true name, there for a table adapter) is stripped here before anything is sent. Card details
// (type line, picture, text) are sent for a name the first time an event shows that name, never before.
//
// Nothing here may take the server down: every promise is caught, every timer unref'd.

const { runLive } = require('../../engine2/live/worker');

const IDLE_END_MS = 15 * 60 * 1000;      // nobody watching the stream for this long: the game is stopped
const LINGER_MS = 30 * 60 * 1000;        // a finished game stays readable this long
const MAX_EVENTS = 60000;                // a runaway game is stopped rather than kept in memory
const STALL_MS = 120 * 1000;             // the engine silent this long while it is not waiting for the person: the game is stopped

/** A deep copy without `real` (a face-down card's true name: for adapters, never for a client). */
function publicCopy(v) {
  if (Array.isArray(v)) return v.map(publicCopy);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) if (k !== 'real') o[k] = publicCopy(v[k]);
    return o;
  }
  return v;
}

/** Every card name an event shows (its `name` fields, and the card a token came `from`). */
function namesIn(v, out = new Set()) {
  if (Array.isArray(v)) { for (const x of v) namesIn(x, out); return out; }
  if (v && typeof v === 'object') {
    if (typeof v.name === 'string' && v.name) out.add(v.name);
    if (typeof v.from === 'string' && v.from && v.typeLine) out.add(v.from);
    for (const k of Object.keys(v)) if (v[k] && typeof v[k] === 'object') namesIn(v[k], out);
  }
  return out;
}

const scryImg = (id, side = 'front') => (/^[0-9a-f-]{36}$/i.test(String(id || '')) ? `https://cards.scryfall.io/normal/${side}/${id[0]}/${id[1]}/${id}.jpg` : null);
const TWO_SIDED = /^(transform|modal_dfc|double_faced_token|reversible_card|meld)$/i;

/**
 * What the page needs to draw each card of the game, by name: { type, cost, text, pt, loyalty, img, back?, faces? }.
 * From the snapshots' own rows (always there) and, when given, pictures: `art` maps an oracle id to
 * { scryfall_id, image_normal, faces_json } (the catalogue's one printing), `printings` the person's own printings by
 * card name ([{ scryfallId }], lib/playtest/decks.js loadDeck). A name without a picture is drawn by the page from
 * Scryfall's by-name image.
 */
function cardInfoMap(snaps, art, printings) {
  const info = new Map();
  const add = (name, v) => { if (name && !info.has(name)) info.set(name, v); };
  for (const snap of snaps) {
    const own = snap === snaps[0] ? (printings || {}) : (snap.printings || {});
    for (const c of snap.cards || []) {
      const row = c.row;
      if (!row) { add(c.name, { type: '', cost: '', text: '' }); continue; }
      const a = (art && art.get(row.oracle_id)) || {};
      const mine = (own[c.name] || []).find(p => p && p.scryfallId);
      const sid = (mine && mine.scryfallId) || a.scryfall_id || null;
      const two = TWO_SIDED.test(String(row.layout || ''));
      const faces = Array.isArray(a.faces_json) ? a.faces_json : [];
      const faceImg = i => (faces[i] && faces[i].image_uris && (faces[i].image_uris.normal || faces[i].image_uris.large)) || null;
      const front = (mine ? scryImg(sid) : null) || a.image_normal || faceImg(0) || scryImg(sid);
      const back = two ? ((mine ? scryImg(sid, 'back') : null) || faceImg(1) || scryImg(sid, 'back')) : null;
      const base = {
        type: row.type_line || '', cost: row.mana_cost || '', text: row.oracle_text || '',
        pt: row.power != null && row.toughness != null ? `${row.power}/${row.toughness}` : null, loyalty: row.loyalty || null,
        img: front || null, ...(back ? { back } : {}),
      };
      add(c.name, base);
      add(row.name, base);
      // each face under its own name too (a transformed permanent is named by the face it shows)
      const rf = Array.isArray(row.faces_json) ? row.faces_json : [];
      const types = String(row.type_line || '').split(' // ');
      rf.forEach((f, i) => {
        if (!f || !f.name) return;
        add(f.name, {
          type: (types[i] || types[0] || '').trim(), cost: i === 0 ? base.cost : '', text: f.oracle_text || '',
          pt: f.power != null && f.toughness != null ? `${f.power}/${f.toughness}` : null, loyalty: f.loyalty || null,
          img: (two && i === 1 ? back : front) || null,
        });
      });
    }
  }
  return info;
}

class TableSession {
  /**
   * @param {object} o { id, accountId, human: snapshot, opponents: [1–3 snapshots], seed, humanSeat?, deckName?,
   *                     info?: Map<name, card info>, log?(line), store?(rows), onEnd?(session), maxTurns?,
   *                     run?: runLive (tests), idleMs?, lingerMs? }
   */
  constructor(o) {
    this.o = Object.assign({ log: () => {}, idleMs: IDLE_END_MS, lingerMs: LINGER_MS, stallMs: STALL_MS }, o);
    this.id = o.id; this.accountId = o.accountId;
    this.seats = 1 + o.opponents.length;
    this.h = o.humanSeat == null ? Math.abs(o.seed | 0) % this.seats : o.humanSeat;
    this.events = []; this.listeners = new Set();
    this.pending = null;                 // the one open question: { kind: 'ask' | 'next', id, resolve }
    this.sent = new Set();               // card names whose details the page already has
    this.nextId = 0;
    this.state = 'starting'; this.ended = false; this.live = null; this.result = null;
    this.timers = new Set(); this.idle = null;
    this.startedAt = Date.now();
  }
  log(s) { this.o.log(`[playtable ${this.id}] ${s}`); }
  timer(fn, ms) { const t = setTimeout(() => { this.timers.delete(t); try { fn(); } catch (e) { this.log('timer: ' + e.message); } }, ms); if (t.unref) t.unref(); this.timers.add(t); return t; }

  /** One more outward message; card details ride with the first event that names a card. */
  push(ev) {
    if (this.events.length >= MAX_EVENTS) { if (!this.ended) this.fail(new Error('the game grew too long')); return; }
    const info = this.o.info;
    if (info) {
      let cards = null;
      for (const name of namesIn(ev)) {
        if (this.sent.has(name)) continue;
        this.sent.add(name);
        const v = info.get(name) || info.get(String(name).split(' // ')[0]);
        if (v) (cards = cards || {})[name] = v;
      }
      if (cards) ev.cards = cards;
    }
    ev.n = this.events.length;
    this.events.push(ev);
    this.lastAt = Date.now();
    for (const fn of this.listeners) { try { fn(ev); } catch (e) { /* a closed stream */ } }
  }

  /** Start the game. The page may subscribe before or after: it gets everything from the index it asks for. */
  start() {
    const o = this.o;
    this.push({ t: 'hello', id: this.id, you: this.h, seats: this.seats, deck: o.deckName || o.human.name || null,
      decks: [...Array(this.seats).keys()].map(e => (e === this.h ? o.human : o.opponents[e < this.h ? e : e - 1])).map(s => ({ commander: s.commander, commander2: s.commander2 || null })) });
    const adapter = {
      emit: op => { this.push({ t: 'op', op: publicCopy(op) }); },
      ask: p => this.question('ask', p),
      next: ctx => this.question('next', ctx),
      unread: () => {},
    };
    this.state = 'playing';
    try {
      this.live = (o.run || runLive)({ human: o.human, opponents: o.opponents, seed: o.seed, humanSeat: this.h, maxTurns: o.maxTurns || 40 }, adapter);
    } catch (e) { this.fail(e); return this; }
    this.live.done.then(r => this.finish(r), e => { if (!this.ended && this.state !== 'over') this.fail(e); });
    this.watch();
    // an engine that loops without a word (a card it cannot get out of) must not hold a worker and a waiting page
    this.lastAt = Date.now();
    this.stall = setInterval(() => {
      if (this.ended || this.state !== 'playing') { clearInterval(this.stall); return; }
      if (!this.pending && Date.now() - this.lastAt > this.o.stallMs) { clearInterval(this.stall); this.fail(new Error(`the engine made no progress for ${Math.round(this.o.stallMs / 1000)} s`)); }
    }, Math.max(20, Math.min(5000, this.o.stallMs / 4)));
    if (this.stall.unref) this.stall.unref();
    return this;
  }

  /** A question to the person: it goes out as an event and the engine waits for `act({ reply })`. */
  question(kind, body) {
    return new Promise(resolve => {
      const id = `${kind === 'ask' ? 'q' : 't'}${++this.nextId}`;
      this.pending = { kind, id, resolve };
      this.push(kind === 'ask' ? { t: 'ask', id, prompt: publicCopy(body) } : { t: 'next', id, ctx: publicCopy(body) });
    });
  }

  /**
   * What the person did.
   *   { reply: id, value }   the answer to the open question (value null: its default)
   *   { send: event }        unasked: settings, or concede
   * Returns { ok: true } or { error }.
   */
  act(msg) {
    if (this.ended || !this.live || this.state === 'over') return { error: 'This game is over.' };
    if (msg && msg.reply != null) {
      const p = this.pending;
      if (!p || p.id !== String(msg.reply)) return { error: 'That question is no longer open.' };
      const value = msg.value && typeof msg.value === 'object' ? msg.value : null;
      this.pending = null;
      this.push({ t: 'answered', id: p.id });
      p.resolve(value);
      return { ok: true };
    }
    const ev = msg && msg.send;
    if (ev && typeof ev === 'object' && (ev.type === 'settings' || ev.type === 'concede')) {
      // while the engine waits for the person's next play, the event is that play's answer (it is applied and the
      // engine asks again); otherwise it goes on the unasked channel and is applied at the engine's next moment
      const p = this.pending;
      if (p && p.kind === 'next') { this.pending = null; this.push({ t: 'answered', id: p.id }); p.resolve(ev); }
      else this.live.send(ev);
      return { ok: true };
    }
    return { error: 'Not understood.' };
  }

  /** The stream from event `from` on: `fn(ev)` for each, now and as they come. Returns the unsubscribe. */
  subscribe(from, fn) {
    const start = Math.max(0, Math.min(this.events.length, from | 0));
    for (let i = start; i < this.events.length; i++) fn(this.events[i]);
    this.listeners.add(fn);
    this.watch();
    return () => { this.listeners.delete(fn); this.watch(); };
  }

  /** Stop a game nobody is looking at. */
  watch() {
    if (this.idle) { clearTimeout(this.idle); this.timers.delete(this.idle); this.idle = null; }
    if (this.ended || this.listeners.size) return;
    this.idle = this.timer(() => { if (!this.listeners.size) this.end('nobody at the table'); }, this.state === 'over' ? this.o.lingerMs : this.o.idleMs);
  }

  recordUnread(rows) {
    if (this.unreadDone) return;
    this.unreadDone = true;
    // what the engine could not read or play in this game goes to the sim work queue, as Playtest vs AI's does
    // (lib/sim-unread.js through `store`; rows carry no user or deck)
    try {
      const clean = (Array.isArray(rows) ? rows : []).filter(r => r && r.name && r.reason).map(r => ({ oracle_id: r.oracle_id || null, name: String(r.name), reason: String(r.reason), text: r.text || null, count: r.count || 1, games: 1 }));
      if (clean.length) this.log(`not read: ${clean.length} card effects`);
      if (this.o.store && clean.length) Promise.resolve().then(() => this.o.store(clean)).catch(e => this.log('not-read list not stored: ' + ((e && e.message) || e)));
    } catch (e) { this.log('not-read list: ' + e.message); }
  }
  finish(r) {
    this.result = r;
    this.state = 'over';
    this.recordUnread(r && r.unread);
    this.log(`game over after ${r.rounds} rounds: ${r.reason}`);
    this.push({ t: 'over', result: { winner: r.winner, winnerName: r.winnerName || null, humanWon: !!r.humanWon, humanOut: !!r.humanOut, reason: r.reason || '', rounds: r.rounds } });
    this.timer(() => this.end('game over'), this.o.lingerMs);
    if (this.o.onEnd) try { this.o.onEnd(this, 'over'); } catch { /* ignore */ }
  }
  fail(e) {
    this.recordUnread((e && e.unread) || (this.live && this.live.unread && this.live.unread()));
    this.error = (e && e.message) || String(e);
    this.log('failed: ' + ((e && e.stack) || e));
    this.state = 'over';
    const ev = { t: 'error', text: 'Something went wrong in the rules engine, so this game has stopped. Start a new one from the deck.', n: this.events.length };
    this.events.push(ev);
    for (const fn of this.listeners) { try { fn(ev); } catch { /* closed */ } }
    this.pending = null;
    try { if (this.live) this.live.stop(); } catch { /* ignore */ }      // a failed game's worker is stopped now, not when the table is cleared away
    this.timer(() => this.end('error'), 60000);
  }
  /** Stop everything: the worker and the timers. Safe to call twice. */
  end(why) {
    if (this.ended) return;
    this.ended = true;
    if (this.state !== 'over') this.state = 'ended';
    this.log('ended: ' + why);
    if (this.live && this.state !== 'over') this.recordUnread(this.live.unread && this.live.unread());
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.stall) clearInterval(this.stall);
    try { if (this.live) this.live.stop(); } catch { /* ignore */ }
    const bye = { t: 'closed', why, n: this.events.length };
    for (const fn of this.listeners) { try { fn(bye); } catch { /* closed */ } }
    this.listeners.clear();
    if (this.o.onEnd) try { this.o.onEnd(this, 'ended'); } catch { /* ignore */ }
  }
}

/** All running tables: at most `max` at once, one per account (a new one replaces the old). */
class TableSessions {
  constructor(o) { this.o = Object.assign({ max: 4, log: s => console.log(s) }, o); this.byId = new Map(); }
  get size() { let n = 0; for (const s of this.byId.values()) if (!s.ended && s.state !== 'over') n++; return n; }
  get(id) { const s = this.byId.get(String(id)); return s || null; }
  ofAccount(accountId) { for (const s of this.byId.values()) if (s.accountId === accountId && !s.ended && s.state !== 'over') return s; return null; }
  hasRoom(accountId) { return this.size - (this.ofAccount(accountId) ? 1 : 0) < this.o.max; }
  start(opts) {
    const old = this.ofAccount(opts.accountId);
    if (old) old.end('replaced by a new table');
    if (!this.hasRoom(opts.accountId)) { const e = new Error('busy'); e.code = 'busy'; throw e; }
    const s = new TableSession(Object.assign({ log: this.o.log, store: this.o.store }, opts, { onEnd: (x, how) => { if (how === 'ended') this.byId.delete(x.id); } }));
    this.byId.set(s.id, s);
    return s.start();
  }
  stopAll() { for (const s of [...this.byId.values()]) s.end('server stopping'); }
}

module.exports = { TableSession, TableSessions, cardInfoMap, publicCopy, namesIn, scryImg };
