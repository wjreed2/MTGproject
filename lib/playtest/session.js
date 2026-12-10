'use strict';
// A playtest session: one tabletop table, one to three AI bot players, one live game (engine2/live).
// See docs/30-playtest-vs-ai.md.
//
//   start  → POST {TABLETOP_URL}/api/playtest/rooms (Bearer PLAYTEST_SECRET): a table of two to four seats
//          → one bot per opponent deck joins with the table's AI key, sits, loads its deck (decklist text)
//          → the person's controller joins with the table's controller key for their seat (it never sits; it plays
//            the person's cards for the engine and talks to them privately)
//          → the person's URL goes back to them (their deck arrives through its archive share link)
//   then   → once the person sits and their deck is on the table, the engine starts in a worker
//            (runLive) with the TabletopAdapter between it and the table: it shuffles and draws for them too
//   end    → game over (announced; the table stays up a while for a look), the person gone (the
//            tabletop closes the bots' sockets with 4410), an error, or stop() — always cleaned up.
//
// Nothing here may take the archive server down: every promise is caught, every timer unref'd.

const { runLive } = require('../../engine2/live/worker');
const { TableClient } = require('./table-client');
const { TabletopAdapter, shortName } = require('./tabletop-adapter');
const { decklistText } = require('./decks');

const HUMAN_TAB = 0;
const WAIT_FOR_PERSON_MS = 15 * 60 * 1000;
const LINGER_MS = 10 * 60 * 1000;

/**
 * A few words of a token's ability text to search its oracle text by: the first sentence without its subject
 * ('This token gets +1/+1 for each other Rat you control.' → '+1/+1 for each other Rat you control'). '' when none.
 */
function tokenTextHint(text) {
  let s = String(text || '').split('\n')[0].replace(/["“”]/g, '').trim();
  s = s.split(/(?<=[a-z)])\.\s/i)[0].replace(/\.$/, '');
  s = s.replace(/^(this (token|creature)|it)\s+(gets|has)\s+/i, '').replace(/~/g, '').trim();
  if (s.length < 6) return '';
  if (s.length > 60) s = s.slice(0, 60).replace(/\s+\S*$/, '');
  return s;
}

/**
 * The exact token the card `from` makes, as a search the tabletop understands (`!"Rat" e:tblb cn:5`), from
 * Scryfall's list of the card's related parts. Null when the card names no such token (a token copy of a card,
 * an unknown card) or Scryfall cannot be reached; the caller then searches by name and text. Cached per process.
 */
const SCRY = 'https://api.scryfall.com';
const SCRY_HEADERS = { 'User-Agent': 'MTGArchive/1.0', Accept: 'application/json' };
const relatedTokens = new Map();
async function scryJson(url, fetchFn) {
  const r = await fetchFn(url, { headers: SCRY_HEADERS, signal: AbortSignal.timeout(10000) });
  return r.ok ? r.json() : null;
}
async function relatedTokenQuery(from, name, pt, colors, fetchFn = fetch) {
  const src = String(from || '').split(' // ')[0].trim(), nm = String(name || '').trim();
  if (!src || !nm) return null;
  const k = [src, nm, pt || '', (colors || []).join('')].join('|');
  if (relatedTokens.has(k)) return relatedTokens.get(k);
  let q = null;
  try {
    const card = await scryJson(`${SCRY}/cards/named?exact=${encodeURIComponent(src)}`, fetchFn);
    const lc = x => String(x || '').toLowerCase();
    const parts = ((card && card.all_parts) || []).filter(p => p.component === 'token' && lc(p.name) === lc(nm) && p.uri);
    const [p0, t0] = String(pt || '').split('/');
    const want = (colors || []).slice().sort().join('');
    let pick = null;
    for (const p of parts.slice(0, 4)) {                 // one card can make several tokens of a name (two kinds of Soldier)
      const t = await scryJson(p.uri, fetchFn);
      if (!t || !t.set || !t.collector_number || t.card_faces) continue;
      const fits = (!pt || (String(t.power) === p0 && String(t.toughness) === t0)) && (!colors || (t.colors || []).slice().sort().join('') === want);
      if (fits) { pick = t; break; }
      if (!pick) pick = t;
    }
    if (pick) q = `!"${nm.replace(/"/g, '')}" e:${pick.set} cn:${pick.collector_number}`;
  } catch { q = null; }
  relatedTokens.set(k, q);
  return q;
}

/**
 * A token's picture from the tabletop's own card search (Scryfall behind it), cached per process. First the token
 * the card that made it (`from`) makes (a token copy of a card: that card), then: a token with rules text by that text (Vren's Rat, not any 1/1 black
 * Rat); one without, among vanilla tokens first. Double-faced token cards ("Dinosaur // Treasure") are never used:
 * their front is another token.
 */
const tokenFaces = new Map();
async function tokenFace(base, name, pt, typeLine, colors, text, from, copy, fetchFn = fetch) {
  const k = [name, pt, typeLine, text || '', from || '', copy ? 'copy' : ''].join('|');
  if (tokenFaces.has(k)) return tokenFaces.get(k);
  const [p, t] = String(pt || '').split('/');
  const nm = String(name || 'Token').replace(/["()]/g, '').trim();
  const sub = (/—\s*(.+)$/.exec(typeLine || '') || [])[1] || nm;
  const color = (colors || []).length ? ` c:${colors.join('').toLowerCase()}` : '';
  const stats = p ? ` pow=${p} tou=${t}` : '';
  const hint = tokenTextHint(text);
  const exact = from && !copy ? await relatedTokenQuery(from, nm, pt, colors, fetchFn) : null;
  // A token copy of a card (Darkstar Augur's copy of itself, Season of Weaving's copy of an artifact): the card's own picture.
  const tries = [
    copy ? { q: `!"${nm}"`, cards: true } : null,
    exact,
    hint ? `!"${nm}"${stats}${color} o:"${hint}"` : `!"${nm}"${stats}${color} is:vanilla`,
    `!"${nm}"${stats}${color}`,
    `!"${nm}"`,
    `t:${sub.split(' ')[0].toLowerCase()}${stats}`,
  ].filter(Boolean);
  const oneFace = c => c.imageUrl && /^https:/.test(c.imageUrl) && !/\/\//.test(c.typeLine || '') && !/\/\//.test(c.name || '');
  let face = null;
  for (const t0 of tries) {
    const q = typeof t0 === 'string' ? t0 : t0.q;
    try {
      const r = await fetchFn(`${base}/api/cards/search?q=${encodeURIComponent(q)}${t0.cards ? '' : '&tokens=1'}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const j = await r.json();
      face = (j.cards || []).find(oneFace) || null;
      if (face) break;
    } catch { /* next */ }
  }
  if (face) face = Object.assign({}, face, { name: nm });
  tokenFaces.set(k, face);
  return face;
}

/**
 * Engine seats ↔ table seats. The table's turn goes clockwise, which on the tabletop is down the
 * seat numbers (0, 3, 2, 1 … at four seats); the engine plays its seats 0, 1, 2, …. So engine seat e
 * sits at table seat (h − e) mod n, where h is the person's engine seat and n the seats at the
 * table (the person and one to three AI players): the person is at table seat 0.
 */
function seatMap(h, n = 4) {
  const tabOf = e => (((h - e) % n) + n) % n;
  const engOf = t => (((h - t) % n) + n) % n;
  return { tabOf, engOf };
}

/**
 * The game's not-read list: what the engine could not read or play (engine skips for any seat, the
 * person's by-hand resolutions and board corrections, choices it could not put to the person).
 * Rows are { oracle_id, name, text, reason, count } (plus kind and seats; see engine2/live/driver.js
 * `unreadRows`). Counted in the log, and handed to `store(rows)` — in the server, the sim work queue
 * (lib/sim-unread.js, table sim_unread_effects, source 'playtest'); rows carry no user or deck.
 */
function recordUnread(rows, log, store) {
  rows = Array.isArray(rows) ? rows : [];
  if (!rows.length) return 0;
  const n = rows.reduce((a, r) => a + (r.count || 1), 0);
  if (log) log(`not read: ${rows.length} card effects (${n} times)`);
  if (store) {
    const clean = rows.filter(r => r && r.name && r.reason).map(r => ({ oracle_id: r.oracle_id || null, name: String(r.name), reason: String(r.reason), text: r.text || null, count: r.count || 1, games: 1 }));
    Promise.resolve().then(() => store(clean)).catch(e => { if (log) log('not-read list not stored: ' + ((e && e.message) || e)); });
  }
  return rows.length;
}

/** The engine's version for the not-read list: the checkout's commit, if there is one (null in a build without git). */
let engineVer;
function engineVersion() {
  if (engineVer !== undefined) return engineVer;
  try { engineVer = require('child_process').execSync('git rev-parse --short HEAD', { cwd: require('path').join(__dirname, '..', '..'), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || null; }
  catch { engineVer = null; }
  return engineVer;
}

/** The server's store for the not-read list: lib/sim-unread.js, source 'playtest'. */
function simUnreadStore(db) {
  const U = require('../sim-unread');
  return rows => U.upsertUnread(typeof db === 'function' ? db() : db, rows, { source: 'playtest', engineVersion: engineVersion() });
}

class Session {
  /**
   * @param {object} o { id, accountId, tabletopUrl, secret, human: snapshot, humanName, deckLink, opponents: [1–3 snapshots], seed,
   *                     lookup?(name), log?(line), logDir?, WebSocket?, fetch?, paceScale?, onEnd?(session) }
   */
  constructor(o) {
    this.o = Object.assign({ log: () => {} }, o);
    this.id = o.id; this.accountId = o.accountId;
    this.state = 'starting'; this.url = null; this.code = null;
    this.bots = new Map(); this.ctl = null; this.live = null; this.adapter = null; this.result = null; this.error = null;
    this.timers = new Set();
    this.ended = false; this.unreadDone = false;
    this.startedAt = Date.now();
    // the table: the person and one AI player per opponent deck (three when none are given yet)
    this.seats = 1 + Math.min(3, Math.max(1, (o.opponents || []).length || 3));
    // the person's engine seat: never first, so an AI player starts the table's turn at its own seat
    this.h = 1 + (Math.abs(o.seed | 0) % (this.seats - 1));
    Object.assign(this, seatMap(this.h, this.seats));
  }
  log(s) { this.o.log(`[playtest ${this.code || this.id}] ${s}`); }
  timer(fn, ms) { const t = setTimeout(() => { this.timers.delete(t); try { fn(); } catch (e) { this.log('timer: ' + e.message); } }, ms); if (t.unref) t.unref(); this.timers.add(t); return t; }

  /** Make the table and seat the bots; resolves with the person's URL. */
  async start() {
    const base = this.o.tabletopUrl.replace(/\/+$/, '');
    const f = this.o.fetch || fetch;
    const res = await f(`${base}/api/playtest/rooms`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.o.secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatCount: this.seats, seat: HUMAN_TAB, tableShape: 'long', ...(this.o.humanName ? { name: String(this.o.humanName).slice(0, 32) } : {}), ...(this.o.deckLink ? { deck: this.o.deckLink } : {}) }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`the tabletop refused the table (${res.status})`);
    const room = await res.json();
    this.code = room.code; this.url = room.url;
    const wsUrl = `${base.replace(/^http/, 'ws')}/ws?room=${encodeURIComponent(room.code)}`;
    const engineSeats = [...Array(this.seats).keys()].filter(e => e !== this.h);
    await Promise.all(engineSeats.map(async (e, k) => {
      const snap = this.o.opponents[k];
      const b = new TableClient({ url: wsUrl, key: room.aiKey, name: shortName(snap.commander), seat: this.tabOf(e), WebSocket: this.o.WebSocket, log: s => this.log(s) });
      this.bots.set(e, b);
      await b.connect();
      b.listen(m => { if (m.t === '_over') this.end('the person left the table'); if (m.t === '_lost') this.end('lost the connection to the table'); });
      b.send({ t: 'seat.take', seat: b.seat });
      await b.on(m => m.t === 'patch' && b.view.players[b.me] && b.view.players[b.me].seat === b.seat, 15000);
      b.send({ t: 'deck.import', text: decklistText(snap) });
      const r = await b.on(m => m.t === 'deckImport', 90000);
      if (!r.result || !r.result.ok) throw new Error(`could not load ${snap.commander} at the table: ${(r.result && r.result.message) || 'import failed'}`);
      await b.sync();
      const lib = b.pile(b.seat, 'library');
      if (lib) b.send({ t: 'pile.shuffle', pileId: lib.id });
    }));
    // the person's controller: the engine's hands at their seat
    if (!room.ctlKey) throw new Error('the tabletop gave no controller key (update the tabletop)');
    const ctl = new TableClient({ url: wsUrl, key: room.ctlKey, name: 'Rules engine', seat: HUMAN_TAB, WebSocket: this.o.WebSocket, log: s => this.log(s) });
    await ctl.connect();
    ctl.listen(m => { if (m.t === '_over') this.end('the person left the table'); if (m.t === '_lost') this.end('lost the connection to the table'); });
    this.ctl = ctl;
    this.state = 'waiting';
    this.timer(() => { if (this.state === 'waiting') this.end('nobody came to the table'); }, WAIT_FOR_PERSON_MS);
    this.waitForPerson().catch(e => this.fail(e));
    return this.url;
  }

  /** The person sits at their seat and their deck is on the table: then the game starts. */
  async waitForPerson() {
    const obs = [...this.bots.values()][0];
    const ready = () => {
      const p = Object.values(obs.view.players).find(x => x.seat === HUMAN_TAB && !/\(AI\)$/.test(x.name));
      const lib = obs.pile(HUMAN_TAB, 'library');
      const cmd = Object.values(obs.view.objects).some(o => o.kind === 'card' && o.owner === HUMAN_TAB);
      return p && lib && cmd ? p : null;
    };
    while (!this.ended && !ready()) await obs.on(m => m.t === 'patch' || m.t === '_over', 60 * 60 * 1000).catch(() => null);
    if (this.ended) return;
    const person = ready();
    this.state = 'playing';
    const say = (text, tone = 'info') => obs.send({ t: 'playtest.say', text, ids: [], tone });
    const names = this.o.opponents.map(s => shortName(s.commander));
    const who = person.name.replace(/\s+\(.*\)$/, '').trim();
    say(`Welcome${who && !/^player$/i.test(who) ? ', ' + who : ''}. You are playing ${shortName(this.o.human.commander)} against ${names.join(', ')}. The rules engine shuffles and deals for everyone: your opening hand is coming.`, 'cast');
    await new Promise(r => this.timer(r, 3000));
    this.adapter = new TabletopAdapter({
      bots: this.bots, ctl: this.ctl, humanSeat: this.h, humanTab: HUMAN_TAB, humanId: person.id, tabOf: this.tabOf, engOf: this.engOf, seatCount: this.seats,
      humanCommander: this.o.human.commander, log: s => this.log(s), paceScale: this.o.paceScale == null ? 1 : this.o.paceScale,
      tokenFace: (n, pt, tl, c, text, from, copy) => tokenFace(this.o.tabletopUrl.replace(/\/+$/, ''), n, pt, tl, c, text, from, copy),
      onGone: m => this.end(m.t === '_over' ? 'the person left the table' : 'lost the connection to the table'),
    });
    if (this.o.lookup) this.adapter.lookup = name => this.o.lookup(name);
    this.openGameLog();
    this.live = runLive({ human: this.o.human, opponents: this.o.opponents, seed: this.o.seed, humanSeat: this.h, maxTurns: 40 }, this.adapter);
    this.live.done.then(r => this.finish(r), e => { if (!this.ended) this.fail(e); });
  }

  /**
   * The game's engine log (lib/playtest/game-log.js) when the manager has a log folder: every operation, question and
   * answer, and the person's plays, by wrapping the adapter's emit / ask / inward.
   */
  openGameLog() {
    if (!this.o.logDir || !this.adapter) return;
    const { GameLog } = require('./game-log');
    const opp = this.o.opponents.map(s => s.commander);
    const gl = this.gameLog = new GameLog(this.o.logDir, this.code || this.id, {
      seed: this.o.seed, engine: engineVersion() || 'unknown', person: `engine seat ${this.h}, ${this.o.human.commander} (${this.o.human.name || 'deck'})`,
      opponents: opp.map((_, i) => i).concat(opp.length).filter(e => e !== this.h).map((e, k) => `engine seat ${e}: ${opp[k]}`).join('; '),   // only the seats in this game
    });
    const A = this.adapter, emit = A.emit.bind(A), ask = A.ask.bind(A), inward = A.inward.bind(A);
    A.emit = op => { gl.op(op); return emit(op); };
    A.ask = async p => { const r = await ask(p); gl.ask(p, r); return r; };
    A.inward = ev => { gl.person(ev); return inward(ev); };
    this.log('engine log: ' + (gl.file || 'off'));
  }
  closeGameLog(why) { if (this.gameLog) { this.gameLog.note(why); this.gameLog.close(); } }

  /** Hand the not-read list on once per game, however it ended. */
  recordUnread(rows) {
    if (this.unreadDone) return;
    this.unreadDone = true;
    try { recordUnread(rows, s => this.log(s), this.o.store); } catch (e) { this.log('not-read list: ' + e.message); }
  }
  finish(r) {
    this.recordUnread(r && r.unread);
    this.result = r;
    this.state = 'over';
    this.log(`game over after ${r.rounds} rounds: ${r.reason}; ${this.adapter ? JSON.stringify(this.adapter.stats) : ''}`);
    if (this.gameLog) this.gameLog.note(`game over after ${r.rounds} rounds: ${r.reason}`);
    // the table stays up for a look at the final board; the bots leave later
    this.timer(() => this.end('game over'), LINGER_MS);
    if (this.o.onEnd) try { this.o.onEnd(this, 'over'); } catch { /* ignore */ }
  }
  fail(e) {
    this.recordUnread((e && e.unread) || (this.live && this.live.unread()));
    this.error = (e && e.message) || String(e);
    this.log('failed: ' + ((e && e.stack) || e));
    if (this.gameLog) this.gameLog.note('failed: ' + ((e && e.stack) || e));
    const obs = [...this.bots.values()][0];
    try { if (obs) obs.send({ t: 'playtest.say', text: 'Something went wrong with the AI players, so this game has stopped. Sorry: start a new one from MTG Archive.', ids: [], tone: 'attack' }); } catch { /* gone */ }
    this.timer(() => this.end('error'), 3000);
  }
  /** Stop everything: the worker, the timers, the sockets. Safe to call twice. */
  end(why) {
    if (this.ended) return;
    this.ended = true;
    if (this.state !== 'over') this.state = 'ended';
    this.log('ended: ' + why);
    this.closeGameLog('ended: ' + why);
    if (this.live) this.recordUnread(this.live.unread());        // stopped mid-game: what was not read so far
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    try { if (this.adapter) this.adapter.stop(); } catch { /* ignore */ }
    try { if (this.live) this.live.stop(); } catch { /* ignore */ }
    for (const b of this.bots.values()) { try { b.close(); } catch { /* ignore */ } }
    try { if (this.ctl) this.ctl.close(); } catch { /* ignore */ }
    if (this.o.onEnd) try { this.o.onEnd(this, 'ended'); } catch { /* ignore */ }
  }
}

/** All running sessions: at most `max` at once, one per account. */
class SessionManager {
  constructor(o) { this.o = Object.assign({ max: 4, log: s => console.log(s) }, o); this.byAccount = new Map(); }
  get size() { let n = 0; for (const s of this.byAccount.values()) if (!s.ended) n++; return n; }
  get(accountId) { const s = this.byAccount.get(accountId); return s && !s.ended ? s : null; }
  /** Room for one more (an account's own running session is replaced, so it does not count). */
  hasRoom(accountId) { return this.size - (this.get(accountId) ? 1 : 0) < this.o.max; }
  async start(opts) {
    const old = this.get(opts.accountId);
    if (old) old.end('replaced by a new playtest');
    if (!this.hasRoom(opts.accountId)) { const e = new Error('busy'); e.code = 'busy'; throw e; }
    const s = new Session(Object.assign({ log: this.o.log, store: this.o.store, logDir: this.o.logDir }, opts, { onEnd: (x, how) => { if (how === 'ended' && this.byAccount.get(x.accountId) === x) this.byAccount.delete(x.accountId); } }));
    this.byAccount.set(opts.accountId, s);
    try { return { session: s, url: await s.start() }; }
    catch (e) { s.end('could not start: ' + e.message); throw e; }
  }
  stopAll() { for (const s of this.byAccount.values()) s.end('server stopping'); }
}

module.exports = { Session, SessionManager, seatMap, tokenFace, tokenTextHint, relatedTokenQuery, recordUnread, simUnreadStore, engineVersion, HUMAN_TAB };
