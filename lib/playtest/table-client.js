'use strict';
// One AI player's connection to the tabletop (TableTopSim, docs/playtest-bots.md on that side).
//
// A bot is an ordinary WebSocket player: it says hello with the table's AI key, takes a seat, loads
// a deck and then sends the same intents a person's browser sends. This keeps the bot's copy of the
// table (welcome + patches, as `shared/apply.ts` does), answers requests that have a private reply
// (`playtest.spot`, `playtest.read`, `playtest.arrange`), and comes back after a dropped socket with
// its resume token. Close code 4410 ("the playtest is over": nobody at the table for 15 minutes) is
// final.
//
// `WebSocket` is Node's own (Node 22+); a test passes a fake one as `opts.WebSocket`.

const PLAYTEST_OVER = 4410;

/** The server's patch ops applied to a ClientView (the subset a bot reads; see shared/apply.ts). */
function applyPatch(view, op) {
  switch (op.op) {
    case 'obj.upsert': view.objects[op.obj.id] = op.obj; break;
    case 'obj.move': { const o = view.objects[op.id]; if (o) Object.assign(o, { x: op.x, z: op.z, rot: op.rot, order: op.order, heldBy: op.heldBy }); break; }
    case 'obj.remove': delete view.objects[op.id]; break;
    case 'player.upsert': view.players[op.player.id] = op.player; break;
    case 'player.remove': delete view.players[op.id]; break;
    case 'hand': view.hands[String(op.hand.seat)] = op.hand; break;
    case 'settings': view.settings = op.settings; break;
    case 'turn': view.turn = op.turn; break;
    case 'log': if (Array.isArray(view.log)) { view.log.push(op.entry); if (view.log.length > 200) view.log.shift(); } break;
    default: break;
  }
}

let reqSeq = 0;

class TableClient {
  /**
   * @param {object} o { url (ws://…/ws?room=CODE), key (aiKey), name, seat, log?(line), WebSocket?, onMessage?(msg, client), reconnects? }
   */
  constructor(o) {
    this.o = Object.assign({ reconnects: 6, log: () => {} }, o);
    this.WS = this.o.WebSocket || globalThis.WebSocket;
    this.view = null; this.me = null; this.token = null;
    this.waiters = []; this.replies = new Map();
    this.closed = false; this.over = false; this.ws = null; this.tries = 0;
    this.listeners = new Set();
  }
  get seat() { return this.o.seat; }
  get name() { return this.view && this.me && this.view.players[this.me] ? this.view.players[this.me].name : this.o.name; }

  /** Open the socket and resolve on the welcome. */
  connect() {
    return new Promise((resolve, reject) => {
      let ws;
      try { ws = new this.WS(this.o.url); } catch (e) { reject(e); return; }
      this.ws = ws;
      let welcomed = false;
      ws.onopen = () => {
        this.raw({ t: 'hello', name: this.o.name, playtest: this.o.key, ...(this.token ? { resumeToken: this.token } : {}) });
      };
      ws.onmessage = ev => {
        let m;
        try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
        if (m.t === 'welcome' && !welcomed) { welcomed = true; this.tries = 0; this.onMsg(m); resolve(this); return; }
        this.onMsg(m);
      };
      ws.onerror = () => { if (!welcomed) reject(new Error('could not reach the table')); };
      ws.onclose = ev => {
        if (!welcomed) { reject(new Error('the table closed the connection (' + ev.code + ')')); return; }
        this.onClose(ev.code, ev.reason);
      };
    });
  }

  onClose(code, reason) {
    if (this.closed) return;
    if (code === PLAYTEST_OVER) { this.over = true; this.closed = true; this.o.log(`${this.o.name}: the table closed the playtest (${reason || code})`); this.emitEvent({ t: '_over', code, reason }); return; }
    if (this.tries >= this.o.reconnects) { this.closed = true; this.emitEvent({ t: '_lost', code, reason }); return; }
    const wait = Math.min(8000, 500 * 2 ** this.tries++);
    this.o.log(`${this.o.name}: socket closed (${code}); reconnecting in ${wait} ms`);
    setTimeout(() => {
      if (this.closed) return;
      this.connect().then(() => this.emitEvent({ t: '_reconnected' }), () => this.onClose(1006, 'reconnect failed'));
    }, wait).unref?.();
  }

  close() {
    this.closed = true;
    try { if (this.ws) this.ws.close(1000, 'playtest finished'); } catch { /* already gone */ }
    for (const w of this.waiters.splice(0)) w.reject(new Error('closed'));
    for (const r of this.replies.values()) r.reject(new Error('closed'));
    this.replies.clear();
  }

  raw(msg) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }
  /** Send an intent. Returns false when the socket is not open (the intent is dropped). */
  send(intent) { return this.raw(intent); }

  onMsg(m) {
    if (m.t === 'welcome') { this.view = m.view; this.me = m.playerId; this.token = m.resumeToken; if (!Array.isArray(this.view.log)) this.view.log = []; }
    else if (m.t === 'patch' && this.view) { for (const op of m.ops || []) applyPatch(this.view, op); }
    else if (m.t === 'error') this.o.log(`${this.o.name}: refused ${m.intent || ''}: ${m.message}`);
    else if (m.t === 'playtest' && m.m && m.m.reqId && this.replies.has(m.m.reqId)) {
      const r = this.replies.get(m.m.reqId); this.replies.delete(m.m.reqId); r.resolve(m.m);
    }
    for (const w of [...this.waiters]) if (w.test(m)) { this.waiters.splice(this.waiters.indexOf(w), 1); w.resolve(m); }
    this.emitEvent(m);
  }
  emitEvent(m) { for (const f of this.listeners) { try { f(m, this); } catch (e) { this.o.log('listener: ' + (e && e.stack || e)); } } }
  listen(f) { this.listeners.add(f); return () => this.listeners.delete(f); }

  /** Resolve on the next message passing `test` (rejects after `ms`, default 30 s). */
  on(test, ms = 30000) {
    return new Promise((resolve, reject) => {
      const w = { test, resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } };
      const t = setTimeout(() => { const i = this.waiters.indexOf(w); if (i >= 0) this.waiters.splice(i, 1); reject(new Error('timed out waiting for the table')); }, ms);
      t.unref?.();
      this.waiters.push(w);
    });
  }

  /** An intent with a private reply ({ t:'playtest', m:{ reqId } }). */
  request(intent, ms = 15000) {
    const reqId = 'r' + (++reqSeq).toString(36) + Math.random().toString(36).slice(2, 6);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { if (this.replies.delete(reqId)) reject(new Error('no reply to ' + intent.t)); }, ms);
      t.unref?.();
      this.replies.set(reqId, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      if (!this.send(Object.assign({}, intent, { reqId }))) { clearTimeout(t); this.replies.delete(reqId); reject(new Error('not connected')); }
    });
  }

  /**
   * Resolve once every intent sent before it has been handled and its patch has reached this socket
   * (patches are flushed per message, and a socket's messages arrive in order).
   */
  sync() { return this.request({ t: 'playtest.spot', row: 'stack', count: 1 }).then(() => true, () => false); }

  // ── reading the table ──────────────────────────────────────────────────────
  objects() { return this.view ? Object.values(this.view.objects) : []; }
  hand() { const h = this.view && this.view.hands[String(this.o.seat)]; return (h && h.cards) || []; }
  handCount(seat) { const h = this.view && this.view.hands[String(seat)]; return h ? h.count : 0; }
  pile(seat, role) {
    let best = null;
    for (const o of this.objects()) if (o.kind === 'pile' && o.owner === seat && o.role === role && (!best || o.count > best.count)) best = o;
    return best;
  }
  playerAt(seat) { return this.view ? Object.values(this.view.players).find(p => p.seat === seat) || null : null; }
  async spots(row, count = 1, name, apart) {
    const r = await this.request({ t: 'playtest.spot', row, count, ...(name ? { name } : {}), ...(name && apart && apart.length ? { apart: apart.slice(0, 64) } : {}) });
    return r.spots || [];
  }
}

module.exports = { TableClient, applyPatch, PLAYTEST_OVER };
