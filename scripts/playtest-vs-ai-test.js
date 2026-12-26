#!/usr/bin/env node
// Playtest vs AI (docs/30-playtest-vs-ai.md): the tabletop adapter against a fake tabletop, and the endpoints.
//
//   node scripts/playtest-vs-ai-test.js
//
// The fake tabletop is a small in-process stand-in for TableTopSim's room (docs/playtest-bots.md on that side): it
// keeps objects, hands, piles, trackers and the turn, answers the playtest requests (spot, read, arrange), and sends
// every socket a patch after each intent, as the real server does. The adapter talks to it through TableClient with a
// fake WebSocket class, so the whole bot path runs: op → intents → the table → say.
'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const { TableClient } = require('../lib/playtest/table-client');
const { TabletopAdapter, activatedAbilities, PACE_BASE_MS, PAUSE, REPEAT_PACE } = require('../lib/playtest/tabletop-adapter');
const { seatMap, SessionManager } = require('../lib/playtest/session');
const { playtestRouter, playtestConfig } = require('../lib/playtest/routes');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : '')); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(15); } return !!fn(); }

// ── the fake tabletop ────────────────────────────────────────────────────────
const SEATS = [
  { x: -0.475, z: 0.525, facing: 0 }, { x: 0.475, z: 0.525, facing: 0 },
  { x: 0.475, z: -0.525, facing: Math.PI }, { x: -0.475, z: -0.525, facing: Math.PI },
];
const at = (s, u, v) => { const f = SEATS[s], c = Math.cos(f.facing), sn = Math.sin(f.facing); return { x: f.x + u * c - v * sn, z: f.z - u * sn - v * c, rot: f.facing }; };
let idn = 0;
const nid = p => (p || 'o') + (++idn);
const face = (name, typeLine, oracleText) => ({ cardId: 'c-' + name, name, imageUrl: 'https://x/' + encodeURIComponent(name) + '.jpg', typeLine, oracleText: oracleText || '' });

class FakeRoom {
  constructor() {
    this.sockets = new Set(); this.players = {}; this.objects = {}; this.hands = { 0: [], 1: [], 2: [], 3: [] };
    this.libs = {}; this.turn = { activeSeat: null, turnNumber: 0 }; this.state = { on: true, ai: [], pace: { speed: 'normal', paused: false, steps: 0 }, prompt: null, signal: null };
    this.intents = []; this.seq = 0; this.shows = []; this.flashes = []; this.shuffles = [];
    for (let s = 0; s < 4; s++) {
      this.objects['trk-life-' + s] = { id: 'trk-life-' + s, kind: 'tracker', owner: s, values: [40], x: 0, z: 0, rot: 0 };
      this.objects['trk-cmd-' + s] = { id: 'trk-cmd-' + s, kind: 'tracker', owner: s, values: [0, 0, 0, 0], x: 0, z: 0, rot: 0 };
    }
  }
  pile(seat, role, cards) {
    const p = at(seat, role === 'library' ? 0.319 : 0.414, 0.074);
    const o = { id: nid('p'), kind: 'pile', owner: seat, role, faceUp: role !== 'library', count: cards.length, x: p.x, z: p.z, rot: p.rot };
    this.objects[o.id] = o; this.libs[o.id] = cards.map(f => ({ id: nid('c'), face: f }));
    return o;
  }
  pileOf(seat, role) { return Object.values(this.objects).find(o => o.kind === 'pile' && o.owner === seat && o.role === role); }
  card(seat, f, u, v, extra) {
    const p = at(seat, u, v);
    const o = Object.assign({ id: nid('t'), kind: 'card', owner: seat, faceUp: true, face: f, tapped: false, x: p.x, z: p.z, rot: p.rot, order: 1 }, extra || {});
    this.objects[o.id] = o; return o;
  }
  /** A socket's seat: where it sits, or the seat a controller plays for. */
  seatOf(ws) { const p = this.players[ws.pid]; return p ? (p.seat != null ? p.seat : ws.ctlSeat != null ? ws.ctlSeat : null) : null; }
  view(ws) {
    const seat = this.seatOf(ws), hands = {};
    for (const s of Object.keys(this.hands)) hands[s] = Object.assign({ seat: +s, count: this.hands[s].length }, +s === seat ? { cards: this.hands[s].map(c => ({ id: c.id, face: c.face })) } : {});
    for (const id of Object.keys(this.libs)) if (this.objects[id]) this.objects[id].count = this.libs[id].length;
    // (as the tabletop projects it: a face-down card's face goes to nobody)
    const objects = JSON.parse(JSON.stringify(this.objects));
    for (const o of Object.values(objects)) if (o.kind === 'card' && o.faceUp === false) o.face = null;
    return { objects, players: JSON.parse(JSON.stringify(this.players)), hands, turn: Object.assign({}, this.turn), settings: { seatCount: 4, tableShape: 'long' }, log: [] };
  }
  to(ws, m) { if (ws.readyState === 1) setImmediate(() => ws.onmessage && ws.onmessage({ data: JSON.stringify(m) })); }
  pt(m) { for (const ws of this.sockets) this.to(ws, { t: 'playtest', m }); }
  flush() {
    for (const ws of this.sockets) {
      const v = this.view(ws), ops = [];
      for (const id of ws.known || []) if (!v.objects[id]) ops.push({ op: 'obj.remove', id });
      for (const o of Object.values(v.objects)) ops.push({ op: 'obj.upsert', obj: o });
      for (const h of Object.values(v.hands)) ops.push({ op: 'hand', hand: h });
      for (const p of Object.values(v.players)) ops.push({ op: 'player.upsert', player: p });
      ops.push({ op: 'turn', turn: v.turn });
      ws.known = Object.keys(v.objects);
      this.to(ws, { t: 'patch', ops });
    }
  }
  sendState() { this.pt({ k: 'state', state: Object.assign({}, this.state) }); }
  lift(ids) { const out = []; for (const id of ids) { const o = this.objects[id]; if (o && o.kind === 'card') { out.push(o); delete this.objects[id]; } } return out; }
  handle(ws, m) {
    this.intents.push(Object.assign({ by: ws.pid }, m));
    const seat = this.seatOf(ws), reply = x => this.to(ws, { t: 'playtest', m: Object.assign({ reqId: m.reqId }, x) });
    switch (m.t) {
      case 'hello': {
        ws.pid = nid('pl');
        const ctl = /^ctl-(\d)$/.exec(m.playtest || '');
        const ai = !!m.playtest && !ctl;
        this.players[ws.pid] = { id: ws.pid, name: ctl ? 'Rules engine' : m.name + (ai ? ' (AI)' : ''), seat: null };
        if (ai) this.state.ai.push(ws.pid);
        if (ctl) { ws.ctlSeat = +ctl[1]; this.ctl = ws.pid; }
        ws.ai = ai;
        this.to(ws, { t: 'welcome', view: this.view(ws), playerId: ws.pid, resumeToken: 'rt-' + ws.pid });
        ws.known = Object.keys(this.objects);
        return;
      }
      case 'seat.take': this.players[ws.pid].seat = m.seat; break;
      case 'pile.draw': { const cards = this.libs[m.pileId].splice(0, m.count); this.hands[seat].push(...cards.map(c => ({ id: nid('h'), face: c.face }))); break; }
      case 'pile.shuffle': this.shuffles.push({ by: ws.pid, pileId: m.pileId }); break;
      case 'pile.take': {
        const cards = this.libs[m.pileId], i = cards.findIndex(c => c.id === m.cardId); if (i < 0) break;
        const [c] = cards.splice(i, 1), pl = this.objects[m.pileId];
        if (m.to === 'hand') this.hands[seat].push({ id: nid('h'), face: c.face });
        else this.objects[c.id] = { id: c.id, kind: 'card', owner: pl.owner, faceUp: true, face: c.face, tapped: false, x: pl.x + 0.07, z: pl.z, rot: pl.rot, order: 1 };
        break;
      }
      case 'pile.moveTop': { const src = this.libs[m.pileId], c = src.shift(); if (c) this.libs[this.pileOf(this.objects[m.pileId].owner, m.toZone).id].unshift(c); break; }
      case 'hand.toPile': { const h = this.hands[seat], i = h.findIndex(c => c.id === m.cardId); if (i < 0) break; const [c] = h.splice(i, 1); const lib = this.libs[m.pileId]; if (m.position === 'bottom') lib.push({ id: nid('c'), face: c.face }); else lib.unshift({ id: nid('c'), face: c.face }); break; }
      case 'hand.toZone': { const h = this.hands[seat], i = h.findIndex(c => c.id === m.cardId); if (i < 0) break; const [c] = h.splice(i, 1); this.libs[this.pileOf(m.seat, m.zone).id].unshift({ id: nid('c'), face: c.face }); break; }
      case 'card.toHand': for (const c of this.lift(m.ids)) this.hands[m.seat != null ? m.seat : seat].push({ id: nid('h'), face: c.face }); break;
      case 'card.toZone': if (m.zone === 'command') { for (const id of m.ids) { const o = this.objects[id]; if (o) Object.assign(o, at(m.seat, 0.319, 0.199), { tapped: false }); } } else for (const c of this.lift(m.ids)) this.libs[this.pileOf(m.seat, m.zone).id].unshift({ id: nid('c'), face: c.face }); break;
      case 'obj.move': for (const mv of m.moves) { const o = this.objects[mv.id]; if (o) Object.assign(o, { x: mv.x, z: mv.z, rot: mv.rot }); } break;
      case 'card.spawn': { const o = { id: nid('t'), kind: 'card', owner: seat, faceUp: true, face: m.face, isToken: !!m.isToken, tapped: false, x: m.x, z: m.z, rot: 0, order: ++this.seq }; this.objects[o.id] = o; break; }
      case 'playtest.spot': if (m.name && m.row === 'land') { const base = Object.values(this.objects).filter(o => o.kind === 'card' && o.owner === seat && o.face && o.face.name === m.name && !(m.apart || []).includes(o.id)).sort((a, b) => a.order - b.order)[0]; if (base) { reply({ k: 'spots', row: m.row, spots: [{ x: base.x + 0.012, z: base.z + 0.011, rot: base.rot }] }); break; } } { const rowV = { land: 0.185, creature: 0.075, other: -0.04, stack: -0.36 }[m.row] || 0; const n = Object.values(this.objects).filter(o => o.kind === 'card' && o.owner === seat).length; reply({ k: 'spots', row: m.row, spots: [...Array(m.count || 1)].map((_, i) => at(seat, -0.3 + 0.095 * ((n + i) % 7), -rowV)) }); break; }
      case 'playtest.read': reply({ k: 'piles', piles: Object.values(this.objects).filter(o => o.kind === 'pile' && o.faceUp).map(o => ({ pileId: o.id, owner: o.owner, role: o.role, cards: this.libs[o.id].map(c => c.face), ids: this.libs[o.id].map(c => c.id) })) }); break;
      case 'playtest.library': { const lib = this.pileOf(seat, 'library'); reply({ k: 'library', libraryId: lib.id, cards: this.libs[lib.id].map(c => ({ id: c.id, name: c.face.name, imageUrl: c.face.imageUrl })) }); break; }
      case 'playtest.arrange': {
        const lib = this.pileOf(seat, 'library');
        const cards = this.libs[lib.id], hand = this.hands[seat], ok = [];
        let top = 0;
        for (const w of m.want) {
          if (w.to === 'hand') {
            if (hand.some(c => c.face.name === w.name)) { ok.push(true); continue; }
            const i = cards.findIndex(c => c.face.name === w.name);
            if (i < 0 || !hand.length) { ok.push(false); continue; }
            const out = hand.findIndex(c => !m.want.some(x => x.name === c.face.name));
            const k = out >= 0 ? out : 0;
            const inc = { id: nid('h'), face: cards[i].face };
            cards[i] = { id: nid('c'), face: hand[k].face }; hand[k] = inc; ok.push(true);
          } else {
            const i = cards.findIndex((c, k) => k >= top && c.face.name === w.name);
            if (i >= 0) { const [c] = cards.splice(i, 1); cards.splice(top++, 0, { id: nid('c'), face: c.face }); ok.push(true); continue; }
            const h = hand.findIndex(c => c.face.name === w.name);
            if (h < 0 || cards.length <= top) { ok.push(false); continue; }
            const sw = cards[top]; cards[top++] = { id: nid('c'), face: hand[h].face }; hand[h] = { id: nid('h'), face: sw.face }; ok.push(true);
          }
        }
        reply({ k: 'arranged', ok, hand: hand.map(c => ({ id: c.id, name: c.face.name })), libraryId: lib.id, top: cards.slice(0, top).map(c => ({ id: c.id, name: c.face.name })) });
        break;
      }
      case 'hand.play': {
        const h = this.hands[seat], i = h.findIndex(c => c.id === m.cardId);
        if (i < 0) break;
        const [c] = h.splice(i, 1);
        this.objects[c.id] = { id: c.id, kind: 'card', owner: seat, faceUp: m.faceUp !== false, face: c.face, tapped: false, x: m.x, z: m.z, rot: m.rot || 0, order: 1 };
        break;
      }
      case 'card.toPile': { for (const c of this.lift(m.ids)) { const lib = this.libs[m.pileId]; const x = { id: nid('c'), face: c.face, wasUp: c.faceUp }; if (m.position === 'bottom') lib.push(x); else lib.unshift(x); } break; }
      case 'card.flip': for (const id of m.ids) { const o = this.objects[id]; if (o && o.kind === 'card') o.faceUp = m.faceUp == null ? !o.faceUp : !!m.faceUp; } break;
      case 'card.tap': for (const id of m.ids) if (this.objects[id]) this.objects[id].tapped = !!m.tapped; break;
      case 'tracker.adjust': { const t = this.objects[m.id]; if (t) t.values[m.index] += m.delta; break; }
      case 'counter.add': {
        const c = Object.values(this.objects).find(o => o.kind === 'counter' && o.on === m.cardId && o.type === m.type && (o.label || null) === (m.label || null));
        if (c) { c.value += m.delta; if (c.value <= 0) delete this.objects[c.id]; } else if (m.delta > 0) { const id = nid('k'); this.objects[id] = { id, kind: 'counter', on: m.cardId, type: m.type, label: m.label || null, value: m.delta }; }
        break;
      }
      case 'turn.pass': {
        const a = this.turn.activeSeat;
        this.turn = { activeSeat: a == null ? seat : (a + 3) % 4, turnNumber: this.turn.turnNumber + 1 };
        break;
      }
      case 'playtest.say': this.pt({ k: 'say', say: { id: nid('s'), by: ws.pid, seat, text: m.text, ids: (m.ids || []).filter(id => this.objects[id]), tone: m.tone || 'action' } }); return;
      case 'playtest.pace': { const p = this.state.pace; if (m.paused != null) p.paused = m.paused; if (m.step) p.steps++; if (m.speed) p.speed = m.speed; this.sendState(); return; }
      // the controller's private channel: only to the people at its seat; their acts only to the controller
      case 'playtest.engine': for (const w of this.sockets) if (!w.ai && w.ctlSeat == null && this.players[w.pid] && this.players[w.pid].seat === ws.ctlSeat) this.to(w, { t: 'playtest', m: { k: 'engine', m: m.m } }); return;
      case 'playtest.act': for (const w of this.sockets) if (w.ctlSeat != null && w.ctlSeat === seat) this.to(w, { t: 'playtest', m: { k: 'act', by: ws.pid, a: m.a } }); return;
      case 'playtest.show': if (m.show) this.shows.push(m.show); if (m.flash) this.flashes.push(...m.flash); return;
      default: break;
    }
    this.flush();
  }
}

function fakeWs(room) {
  return class FakeWS {
    constructor() { this.readyState = 1; room.sockets.add(this); setImmediate(() => this.onopen && this.onopen()); }
    send(s) { if (this.readyState !== 1) return; const m = JSON.parse(s); setImmediate(() => room.handle(this, m)); }
    close() { this.readyState = 3; room.sockets.delete(this); }
  };
}

// ── a table with three bots, a person and the person's controller ────────────
async function pod(opts = {}) {
  const room = new FakeRoom(), WS = fakeWs(room);
  const h = 1, { tabOf, engOf } = seatMap(h);        // engine seat e at table seat (1 - e) mod 4: the person (e1) at table seat 0
  const deck = n => [face('Lightning Bolt', 'Instant', 'Lightning Bolt deals 3 damage to any target.'), face('Mountain', 'Basic Land — Mountain', '({T}: Add {R}.)'), face('Goblin Guide', 'Creature — Goblin Scout', 'Haste'), face('Hooded Hydra', 'Creature — Snake Hydra', 'Morph {3}{G}{G}'), face('Saw It Coming', 'Instant', 'Counter target spell.\nForetell {1}{U}'), face('Curse of Opulence', 'Enchantment — Aura Curse', 'Enchant player'), face('Curse of Opulence', 'Enchantment — Aura Curse', 'Enchant player'), ...[...Array(20)].map((_, i) => face('Filler ' + n + '-' + i, 'Sorcery', ''))];
  const bots = new Map(), cmd = {};
  for (const e of [0, 2, 3]) {
    const t = tabOf(e);
    room.pile(t, 'library', deck(e)); room.pile(t, 'graveyard', []); room.pile(t, 'exile', []);
    cmd[e] = room.card(t, face('Commander ' + e, 'Legendary Creature — Goblin', ''), 0.319, 0.199);
    const b = new TableClient({ url: 'ws://fake', key: 'k', name: 'Bot ' + e, seat: t, WebSocket: WS });
    await b.connect(); b.send({ t: 'seat.take', seat: t }); bots.set(e, b);
  }
  // the person at table seat 0: a library of named cards, a Forest and Grizzly Bears on the table, their commander
  room.pile(0, 'library', [face('Forest', 'Basic Land — Forest', '({T}: Add {G}.)'), face('Llanowar Elves', 'Creature — Elf Druid', '{T}: Add {G}.'), face('Giant Growth', 'Instant', 'Target creature gets +3/+3 until end of turn.'), face('Forest', 'Basic Land — Forest', '({T}: Add {G}.)'), ...[...Array(20)].map((_, i) => face('Card ' + i, 'Sorcery', ''))]);
  room.pile(0, 'graveyard', []); room.pile(0, 'exile', []);
  const forest = room.card(0, face('Forest', 'Basic Land — Forest', '({T}: Add {G}.)'), -0.2, 0.185);
  const bears = room.card(0, face('Grizzly Bears', 'Creature — Bear', ''), 0, 0.075);
  const myCmd = room.card(0, face('Someone, the Commander', 'Legendary Creature — Elf', ''), 0.319, 0.199);
  const person = new TableClient({ url: 'ws://fake', key: '', name: 'Ana', seat: 0, WebSocket: WS });
  await person.connect(); person.send({ t: 'seat.take', seat: 0 });
  const ctl = new TableClient({ url: 'ws://fake', key: 'ctl-0', name: 'Rules engine', seat: 0, WebSocket: WS });
  await ctl.connect();
  await Promise.all([...bots.values(), person, ctl].map(b => b.sync()));
  const sent = [];
  const A = new TabletopAdapter({
    bots, ctl, humanSeat: h, humanTab: 0, humanId: person.me, tabOf, engOf, seatCount: 4, humanCommander: 'Someone, the Commander',
    tokenFace: async name => face(name, 'Token Creature', ''), log: process.env.PT_DEBUG ? s => console.log('    [adapter] ' + s) : () => {}, paceScale: opts.paceScale == null ? 0 : opts.paceScale, minSayGapMs: 0,
  });
  A.attach(ev => sent.push(ev));
  room.sendState();
  // what the person's browser hears from their engine, and what each bot hears
  const engine = [], heard = new Map();
  person.listen(m => { if (m.t === 'playtest' && m.m.k === 'engine') engine.push(m.m.m); });
  for (const b of bots.values()) b.listen(m => { if (m.t === 'playtest' && (m.m.k === 'engine' || m.m.k === 'act')) heard.set(b, (heard.get(b) || 0) + 1); });
  await sleep(30);
  return { room, bots, person, ctl, A, sent, cmd, forest, bears, myCmd, tabOf, engine, heard };
}
const says = room => room.intents.filter(i => i.t === 'playtest.say');
const lastWait = engine => { for (let i = engine.length - 1; i >= 0; i--) if (engine[i].k === 'state') return engine[i].state.wait; return null; };
const seenWaits = new Set();
/** The next question the person is asked (a new one, not one already answered). */
const nextWait = async (engine, kind) => { await until(() => { const w = lastWait(engine); return w && !seenWaits.has(w.id) && (!kind || w.kind === kind); }, 3000); const w = lastWait(engine); if (w) seenWaits.add(w.id); return w; };
const act = (person, a) => person.send({ t: 'playtest.act', a });

// ── tests ────────────────────────────────────────────────────────────────────
// the adapter's own timers are unref'd (they must never hold a server open): keep this process alive while it runs
setInterval(() => {}, 1000);

(async () => {
  console.log('adapter: ops become intents at the table, then a say');
  const P = await pod();
  const { room, A, bots, person, ctl, sent, cmd, engine, heard } = P;
  const b0 = bots.get(0), tab0 = P.tabOf(0);
  await A.emit({ type: 'game_start', seat: null, text: 'Playtest', weight: 0, seats: [0, 1, 2, 3].map(s => ({ seat: s, human: s === 1, life: 40, hand: s === 1 ? 0 : 7, library: 92, commander: [{ key: s + ':100', name: s === 1 ? 'Someone, the Commander' : 'Commander ' + s }] })) });
  check('game start: each AI player draws its opening hand from its own library', [0, 2, 3].every(e => room.hands[P.tabOf(e)].length === 7), Object.fromEntries(Object.entries(room.hands).map(([k, v]) => [k, v.length])));
  check('…and every commander on the table is bound to its engine key (the person\'s too)', A.ids.get('0:100') === cmd[0].id && A.ids.get('1:100') === P.myCmd.id && A.stats.unmapped === 0, A.stats);

  await A.emit({ type: 'turn', seat: 0, round: 1, text: 'Turn 1: Bot 0\'s turn', weight: 3 });
  check('turn: the table\'s turn marker moves to that AI player (turn.pass from it)', room.turn.activeSeat === tab0, room.turn);
  await sleep(30);
  check('…and the turn and step go to the table\'s show (seat, step, round)', room.shows.some(s => s.turn && s.turn.seat === tab0 && s.turn.round === 1));
  await A.emit({ type: 'step', seat: 0, step: 'upkeep', round: 1, text: 'upkeep', weight: 0.2 });
  await sleep(30);
  check('step: shown as the turn\'s step, never said', room.shows.some(s => s.turn && s.turn.step === 'upkeep') && !says(room).some(s => s.text === 'upkeep'));

  let n = room.intents.length;
  await A.emit({ type: 'cast', seat: 0, card: { key: '0:5', name: 'Lightning Bolt' }, cards: [{ key: '0:5', name: 'Lightning Bolt' }], from: 'hand', to: 'stack', fromSeat: 0, toSeat: 0, targets: [{ key: '1:200', name: 'Grizzly Bears', ext: P.bears.id }], text: 'Bot 0 casts Lightning Bolt', weight: 4 });
  const bolt = Object.values(room.objects).find(o => o.kind === 'card' && o.face.name === 'Lightning Bolt');
  const arr = room.intents.slice(n).find(i => i.t === 'playtest.arrange');
  check('cast from hand: the card the engine means is put in the hand (arrange), then played onto the table', !!arr && !!bolt && bolt.owner === tab0 && room.hands[tab0].length === 6, { arr, bolt: !!bolt, hand: room.hands[tab0].length });
  await sleep(30);
  const sayCast = says(room).slice(-1)[0];
  check('…then one say, after the move, naming the card and its target to ring, by the AI player who did it', sayCast && /casts Lightning Bolt/.test(sayCast.text) && sayCast.ids.includes(bolt.id) && sayCast.ids.includes(P.bears.id) && sayCast.by === b0.me, sayCast);
  // the stack and combat as everyone sees them (playtest.show): on as cast / triggered, off as they resolve
  {
    const lastShow = k => { for (let i = room.shows.length - 1; i >= 0; i--) if (k in room.shows[i]) return room.shows[i][k]; return undefined; };
    let stk = lastShow('stack');
    check('stack: a spell cast is shown on it, with its card on the table, its controller\'s seat and what it targets', stk && stk.length === 1 && stk[0].kind === 'spell' && stk[0].name === 'Lightning Bolt' && stk[0].id === bolt.id && stk[0].seat === tab0 && stk[0].targets.length === 1 && stk[0].targets[0].id === P.bears.id, stk);
    await A.emit({ type: 'trigger', seat: 2, card: { key: '2:100', name: 'Commander 2' }, targets: [{ key: 'player:0', name: 'Bot 0' }], text: 'Bot 2: Commander 2\'s trigger (deal 2 damage) targeting Bot 0 goes on the stack', weight: 1 });
    await sleep(20);
    stk = lastShow('stack');
    check('…a trigger goes on top, saying what it does, pointing at a player by their table seat', stk.length === 2 && stk[0].kind === 'trigger' && stk[0].id === cmd[2].id && stk[0].seat === P.tabOf(2) && /deal 2 damage/.test(stk[0].text) && !/goes on the stack|targeting/.test(stk[0].text) && stk[0].targets[0].seat === tab0 && stk[1].name === 'Lightning Bolt', stk);
    await A.emit({ type: 'resolve', seat: 2, item: 'trigger', card: { key: '2:100', name: 'Commander 2' }, text: 'Commander 2 trigger resolves', weight: 0.5 });
    await sleep(20);
    stk = lastShow('stack');
    check('…and comes off as it resolves', stk.length === 1 && stk[0].name === 'Lightning Bolt', stk);
    // the engine sends the ability's own rules text (`ability`): that is what the stack says, not "X trigger"
    await A.emit({ type: 'trigger', seat: 2, card: { key: '2:100', name: 'Commander 2' }, targets: [], ability: 'Whenever you cast an instant or sorcery spell, create a 1/1 red Elemental creature token.', text: 'Bot 2: Commander 2 trigger goes on the stack', weight: 1 });
    await sleep(20);
    stk = lastShow('stack');
    check('…a trigger shows the ability\'s own words', stk.length === 2 && stk[0].text === 'Whenever you cast an instant or sorcery spell, create a 1/1 red Elemental creature token.', stk);
    await A.emit({ type: 'resolve', seat: 2, item: 'trigger', card: { key: '2:100', name: 'Commander 2' }, text: 'Commander 2 trigger resolves', weight: 0.5 });
    await sleep(20);
    await A.emit({ type: 'move', seat: 0, card: { key: '0:5', name: 'Lightning Bolt' }, cards: [{ key: '0:5', name: 'Lightning Bolt' }], from: 'stack', to: 'graveyard', fromSeat: 0, toSeat: 0, text: 'Lightning Bolt resolves', weight: 2 });
    await sleep(20);
    check('…a spell comes off as it leaves the stack', lastShow('stack').length === 0, lastShow('stack'));
    // a permanent's power / toughness now (counters, lords, a back face): the table's marks, by its card on the table
    {
      const ptOp = (pw, tg) => ({ type: 'pt', seat: 0, card: { key: '0:100', name: 'Commander 0' }, power: pw, toughness: tg, weight: 0, text: 'Bot 0\'s Commander 0 is ' + pw + '/' + tg });
      const marksShown = () => room.shows.filter(x => x.marks).length;
      const n0 = marksShown();
      await A.emit(ptOp(5, 4));
      await sleep(20);
      let mk = lastShow('marks');
      check('power / toughness: what the rules say it is now goes to the table as that card\'s mark', marksShown() === n0 + 1 && mk && mk[cmd[0].id] && mk[cmd[0].id].p === 5 && mk[cmd[0].id].t === 4 && mk[cmd[0].id].dmg === 0, mk);
      await A.emit(ptOp(5, 4));
      await sleep(20);
      check('…the same numbers are not sent twice', marksShown() === n0 + 1, marksShown() - n0);
      await A.emit(ptOp(6, 5));
      await sleep(20);
      mk = lastShow('marks');
      check('…a change is sent', marksShown() === n0 + 2 && mk[cmd[0].id].p === 6 && mk[cmd[0].id].t === 5, mk);
      // T239: a keyword from a static effect (Eldrazi Monument's flying) is said to the table with the card rung, and rides on its mark
      const nSay = says(room).length;
      await A.emit({ type: 'keywords', seat: 0, card: { key: '0:100', name: 'Commander 0' }, keywords: ['flying', 'indestructible'], granted: ['flying', 'indestructible'], lost: [], weight: 0.5, text: 'Bot 0\'s Commander 0 has flying, indestructible' });
      await sleep(20);
      mk = lastShow('marks'); const sayKw = says(room).slice(nSay).find(s => /has flying, indestructible/.test(s.text));
      check('keywords: a granted keyword is said at the table, ringing the card, and its mark carries it (numbers kept)', !!sayKw && (sayKw.ids || []).includes(cmd[0].id) && mk[cmd[0].id] && mk[cmd[0].id].p === 6 && JSON.stringify(mk[cmd[0].id].kw) === '["flying","indestructible"]', { mk, says: says(room).slice(nSay) });
      await A.emit(ptOp(7, 6));
      await sleep(20);
      mk = lastShow('marks');
      check('…a later power / toughness change keeps the keywords on the mark', marksShown() === n0 + 4 && mk[cmd[0].id].p === 7 && JSON.stringify(mk[cmd[0].id].kw) === '["flying","indestructible"]', mk);
      A.ptClear({ type: 'move', from: 'battlefield', to: 'graveyard', fromSeat: 0, cards: [{ key: '0:100', name: 'Commander 0' }] });
      await sleep(20);
      mk = lastShow('marks');
      check('…and the mark is taken off when the permanent leaves the battlefield', marksShown() === n0 + 5 && cmd[0].id in mk && mk[cmd[0].id] === null, mk);
    }
    await A.emit({ type: 'attack', seat: 0, attackers: [{ card: { key: '0:100', name: 'Commander 0' }, defender: 2, target: { kind: 'player', seat: 2, key: 'player:2', name: 'Bot 2' }, power: 2, toughness: 2, keywords: [] }], text: 'Bot 0 attacks', weight: 3 });
    await sleep(20);
    let cb = lastShow('combat');
    check('combat: each attacker and the table seat of the player it attacks', cb && cb.attackers.length === 1 && cb.attackers[0].id === cmd[0].id && cb.attackers[0].seat === P.tabOf(2) && cb.blocks.length === 0, cb);
    await A.emit({ type: 'blocks', seat: 2, attacker: 0, blocks: [{ attacker: { key: '0:100', name: 'Commander 0' }, blockers: [{ key: '2:100', name: 'Commander 2' }] }], text: 'Bot 2 blocks', weight: 2 });
    await sleep(20);
    cb = lastShow('combat');
    check('…then the blocks: which of the defender\'s creatures block which attacker', cb.blocks.length === 1 && cb.blocks[0].attacker === cmd[0].id && cb.blocks[0].blockers[0] === cmd[2].id, cb);
    await A.emit({ type: 'step', seat: 0, step: 'damage', round: 1, text: 'combat damage', weight: 0.2 });
    await sleep(20);
    check('…kept through combat damage', lastShow('combat') && lastShow('combat').attackers.length === 1);
    await A.emit({ type: 'step', seat: 0, step: 'end_combat', round: 1, text: 'end of combat', weight: 0.2 });
    await sleep(20);
    check('…and gone at the end of combat', lastShow('combat') === null, lastShow('combat'));
  }
  // An AI seat's line about the person names them as they sat down (the table shows their seat under that name).
  await A.emit({ type: 'say', seat: 0, text: 'Bot 0 attacks: Goblin 2/2 → you (your life: 40)', weight: 1 });
  await sleep(30);
  const sayYou = says(room).slice(-1)[0];
  check('an AI seat\'s caption about the person uses their chosen name, not "you"', A.personName() === 'Ana' && A.namedPerson('Goblin → you; your life') === "Goblin → Ana; Ana's life" && !!sayYou && /→ Ana \(Ana's life: 40\)/.test(sayYou.text), sayYou && sayYou.text);

  await A.emit({ type: 'move', seat: 0, card: { key: '0:6', name: 'Mountain' }, cards: [{ key: '0:6', name: 'Mountain' }], from: 'hand', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Bot 0 plays Mountain', weight: 2 });
  const mountain = Object.values(room.objects).find(o => o.kind === 'card' && o.face.name === 'Mountain');
  check('a land played goes to the table, upright for its seat', !!mountain && mountain.rot === Math.PI * 0 + room.objects[mountain.id].rot && mountain.owner === tab0);
  n = room.intents.length;
  await A.emit({ type: 'tap', seat: 0, keys: ['0:6', '0:100'], tapped: true, names: ['Mountain', 'Commander 0'], text: 'Bot 0 taps Mountain, Commander 0', weight: 1 });
  const taps = room.intents.slice(n).filter(i => i.t === 'card.tap');
  check('taps are batched: one card.tap for every card in the op', taps.length === 1 && taps[0].ids.length === 2 && room.objects[mountain.id].tapped, taps);
  n = room.intents.length;
  await A.emit({ type: 'tap', seat: 0, keys: ['0:6'], tapped: true, names: ['Mountain'], text: 'Bot 0 taps Mountain', weight: 1 });
  check('…and a card already as the op says is not touched again', !room.intents.slice(n).some(i => i.t === 'card.tap'));
  await A.emit({ type: 'life', seat: 2, life: 37, delta: -3, text: 'Bot 2: life 40 → 37 (−3)', weight: 1 });
  check('life: the dial of that seat is turned to the engine\'s total', room.objects['trk-life-' + P.tabOf(2)].values[0] === 37);
  await A.emit({ type: 'shuffle', seat: 2, text: 'Bot 2 shuffles their library', weight: 1 });
  check('shuffle: that player shuffles its library at the table (the tabletop\'s own shuffle)', room.shuffles.some(s => s.by === bots.get(2).me && s.pileId === room.pileOf(P.tabOf(2), 'library').id));
  await A.emit({ type: 'poison', seat: 2, poison: 3, text: 'Bot 2: 3 poison counters', weight: 1 });
  await sleep(30);
  check('poison: shown for that seat', room.shows.some(s => s.players && s.players[String(P.tabOf(2))] && s.players[String(P.tabOf(2))].poison === 3));
  check('life: a change is a number flashed on that seat\'s dial (−3)', room.flashes.some(f => f.seat === P.tabOf(2) && f.text === '-3' && f.tone === 'damage'), room.flashes);

  // combat everyone sees: who attacks whom, the blocks, the hits; and how each permanent leaves (dies, exiled, returned)
  {
    const ogre = room.card(P.tabOf(0), face('Test Ogre', 'Creature — Ogre', ''), 0.1, 0.075);
    const knight = room.card(P.tabOf(2), face('Test Knight', 'Creature — Knight', ''), 0.1, 0.075);
    const relic = room.card(P.tabOf(2), face('Test Relic', 'Artifact', ''), 0.2, -0.075);
    const squire = room.card(P.tabOf(2), face('Test Squire', 'Creature — Human', ''), 0.3, 0.075);
    room.flush(); await sleep(30);
    const ref = (o, key) => ({ key, name: o.face.name, ext: o.id });
    const lastCombat = () => room.shows.filter(s => s.combat !== undefined).slice(-1)[0];
    await A.emit({ type: 'step', seat: 0, step: 'attackers', round: 2, text: 'attackers', weight: 0.2 });
    await A.emit({ type: 'attack', seat: 0, attackers: [{ card: ref(ogre, '0:70'), defender: 2, target: { kind: 'player', seat: 2, key: 'player:2', name: 'Bot 2' }, power: 5, toughness: 5, keywords: [] }], text: 'Bot 0 attacks Bot 2 with Test Ogre', weight: 4 });
    await sleep(30);
    let cb = lastCombat();
    check('attack: the combat is shown to everyone, each attacker with the seat it attacks', cb && cb.combat && cb.combat.attackers.length === 1 && cb.combat.attackers[0].id === ogre.id && cb.combat.attackers[0].seat === P.tabOf(2), cb);
    await A.emit({ type: 'blocks', seat: 2, attacker: 0, blocks: [{ attacker: ref(ogre, '0:70'), blockers: [ref(knight, '2:71')] }], text: 'Bot 2 blocks Test Ogre with Test Knight', weight: 3 });
    await sleep(30);
    cb = lastCombat();
    check('blocks: added to the combat shown, attacker by attacker', cb.combat && cb.combat.blocks.length === 1 && cb.combat.blocks[0].attacker === ogre.id && cb.combat.blocks[0].blockers[0] === knight.id, cb);
    let f0 = room.flashes.length;
    await A.emit({ type: 'combat_damage', seat: 0, attacker: ref(ogre, '0:70'), blockers: [ref(knight, '2:71')], dealt: [{ card: ref(knight, '2:71'), seat: 2, damage: 5, dies: true }, { card: ref(ogre, '0:70'), seat: 0, damage: 2, dies: false }], text: 'Test Ogre and Test Knight fight', weight: 2 });
    await sleep(30);
    check('combat damage: a number on each creature hit', room.flashes.slice(f0).some(f => f.id === knight.id && f.text === '-5') && room.flashes.slice(f0).some(f => f.id === ogre.id && f.text === '-2'), room.flashes.slice(f0));
    // the mark must reach the table while the card is still where it lies: record whether it was there at the move
    f0 = room.flashes.length;
    const n0 = room.intents.length;
    await A.emit({ type: 'move', seat: 2, card: ref(knight, '2:71'), cards: [ref(knight, '2:71')], from: 'battlefield', to: 'graveyard', fromSeat: 2, toSeat: 2, text: 'Test Knight dies', weight: 2 });
    const dies = room.flashes.slice(f0).find(f => f.id === knight.id);
    check('a creature to its graveyard: a "dies" mark on it, and it goes', dies && dies.tone === 'dies' && dies.text === 'Dies' && room.intents.slice(n0).some(i => i.t === 'card.toZone'), { dies, intents: room.intents.slice(n0).map(i => i.t) });
    f0 = room.flashes.length;
    await A.emit({ type: 'move', seat: 2, card: ref(relic, '2:72'), cards: [ref(relic, '2:72')], from: 'battlefield', to: 'graveyard', fromSeat: 2, toSeat: 2, text: 'Bot 2 sacrifices Test Relic', weight: 2 });
    check('…an artifact to the graveyard goes quietly (a Treasure cracked is no event)', !room.flashes.slice(f0).some(f => f.id === relic.id), room.flashes.slice(f0));
    await A.emit({ type: 'move', seat: 0, card: ref(ogre, '0:70'), cards: [ref(ogre, '0:70')], from: 'battlefield', to: 'exile', fromSeat: 0, toSeat: 0, text: 'Test Ogre is exiled', weight: 2 });
    check('…exiled: an "exile" mark, not a death', room.flashes.slice(f0).some(f => f.id === ogre.id && f.tone === 'exile' && f.text === 'Exiled'), room.flashes.slice(f0));
    await A.emit({ type: 'move', seat: 2, card: ref(squire, '2:73'), cards: [ref(squire, '2:73')], from: 'battlefield', to: 'hand', fromSeat: 2, toSeat: 2, text: 'Test Squire returns to its owner\'s hand', weight: 2 });
    check('…returned to a hand: a "bounce" mark', room.flashes.slice(f0).some(f => f.id === squire.id && f.tone === 'bounce'), room.flashes.slice(f0));
    await A.emit({ type: 'step', seat: 0, step: 'end_combat', round: 2, text: 'end of combat', weight: 0.2 });
    await sleep(30);
    cb = lastCombat();
    check('end of combat: the combat shown is cleared', cb && cb.combat === null, cb);
  }

  // counters and status words: counters as the table's own, status words (goaded…) as labelled counters beside them
  {
    const on = () => Object.values(room.objects).filter(o => o.kind === 'counter' && o.on === mountain.id).map(o => (o.label || o.type) + '=' + o.value).sort().join(',');
    await A.emit({ type: 'counters', seat: 0, card: { key: '0:6', name: 'Mountain' }, counters: { '+1/+1': 2 }, text: 'x', weight: 1 });
    await A.emit({ type: 'status', seat: 0, card: { key: '0:6', name: 'Mountain' }, status: ['goaded', 'no abilities'], text: 'x', weight: 1 });
    check('status: goaded and "no abilities" become labelled counters on the card, next to its real counters', on() === 'Goaded=1,No abilities=1,p1p1=2', on());
    await A.emit({ type: 'counters', seat: 0, card: { key: '0:6', name: 'Mountain' }, counters: { '+1/+1': 1 }, text: 'x', weight: 1 });
    check('…a counters op leaves the status labels alone', on() === 'Goaded=1,No abilities=1,p1p1=1', on());
    await A.emit({ type: 'status', seat: 0, card: { key: '0:6', name: 'Mountain' }, status: [], text: 'x', weight: 1 });
    check('…and status [] takes them off, leaving the counters', on() === 'p1p1=1', on());
    await A.emit({ type: 'status', seat: 0, card: { key: '0:6', name: 'Mountain' }, status: ['chosen green'], text: 'x', weight: 1 });
    check('…a colour chosen as it entered (Utopia Sprawl) shows on the card as "Chosen: green"', on() === 'Chosen: green=1,p1p1=1', on());
    await A.emit({ type: 'status', seat: 0, card: { key: '0:6', name: 'Mountain' }, status: [], text: 'x', weight: 1 });
  }
  // a commander with counters goes to the command zone: it stays a card on the table, without its counters
  {
    const cmdId = A.ids.get('0:100'), wasTapped = !!(room.objects[cmdId] || {}).tapped;
    const on = () => Object.values(room.objects).filter(o => o.kind === 'counter' && o.on === cmdId).map(o => (o.label || o.type) + '=' + o.value).sort().join(',');
    await A.emit({ type: 'counters', seat: 0, card: { key: '0:100', name: 'Commander 0' }, counters: { '+1/+1': 3 }, text: 'x', weight: 1 });
    await A.emit({ type: 'status', seat: 0, card: { key: '0:100', name: 'Commander 0' }, status: ['goaded'], text: 'x', weight: 1 });
    const had = on();
    await A.emit({ type: 'move', seat: 0, card: { key: '0:100', name: 'Commander 0' }, cards: [{ key: '0:100', name: 'Commander 0' }], from: 'battlefield', to: 'command', fromSeat: 0, toSeat: 0, text: 'Commander 0 returns to the command zone', weight: 2 });
    check('a commander gone to the command zone leaves its counters and statuses behind', had === 'Goaded=1,p1p1=3' && on() === '' && A.ids.get('0:100') === cmdId && !!room.objects[cmdId], { had, now: on() });
    await A.emit({ type: 'move', seat: 0, card: { key: '0:100', name: 'Commander 0' }, cards: [{ key: '0:100', name: 'Commander 0' }], from: 'command', to: 'battlefield', fromSeat: 0, toSeat: 0, tapped: wasTapped, text: 'x', weight: 2 });   // (back as it was: later cases untap it)
  }
  // face down: morph cast from an AI's hand, turned face up; a foretold card; a curse by its player; designations
  {
    n = room.intents.length;
    await A.emit({ type: 'cast', seat: 0, card: { key: '0:40', name: 'face-down creature', faceDown: true, real: 'Hooded Hydra', how: 'morph' }, cards: [{ key: '0:40', name: 'face-down creature', faceDown: true, real: 'Hooded Hydra', how: 'morph' }], from: 'hand', to: 'stack', fromSeat: 0, toSeat: 0, targets: [], text: 'Bot 0: cast a card face down (morph) for 3', weight: 4 });
    const fdId = A.ids.get('0:40'), fdObj = room.objects[fdId];
    const play = room.intents.slice(n).find(i => i.t === 'hand.play');
    check('face down: the card the engine means is found in that AI\'s hand and played face down (hand.play faceUp: false)', !!fdObj && fdObj.face.name === 'Hooded Hydra' && fdObj.faceUp === false && play && play.faceUp === false, { play, fd: fdObj && { up: fdObj.faceUp } });
    await sleep(40);
    const seenBy = [...bots.values()].filter(b => b !== b0).concat([person]).map(b => b.view && b.view.objects[fdId] ? b.view.objects[fdId].face : 'missing');
    check('…what the other AI sockets and the person receive of it: a card with no face', seenBy.every(f => f === null), seenBy);
    check('…and nothing said at the table names it', !says(room).some(x => /Hooded Hydra/.test(x.text)), says(room).slice(-2));
    await A.emit({ type: 'move', seat: 0, card: { key: '0:40', name: 'face-down creature', faceDown: true, real: 'Hooded Hydra', how: 'morph' }, cards: [{ key: '0:40', name: 'face-down creature', faceDown: true, real: 'Hooded Hydra', how: 'morph' }], from: 'stack', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'face-down creature resolves', weight: 2 });
    check('…resolving, it stays face down on the battlefield', room.objects[fdId] && room.objects[fdId].faceUp === false);
    await A.emit({ type: 'transform', seat: 0, card: { key: '0:40', name: 'Hooded Hydra' }, name: 'Hooded Hydra', faceUp: true, text: "Bot 0's face-down creature is turned face up: Hooded Hydra", weight: 1 });
    check('…turned face up (a transform op with faceUp): the card is flipped where it lies', room.objects[fdId] && room.objects[fdId].faceUp === true);
    const asAttacker = A.option({ key: '0:40', name: 'Hooded Hydra', zone: 'battlefield', seat: 0, power: 5, toughness: 5 });
    check('…and as an attacker afterwards (a blocks wait) it is that card on the table', asAttacker && asAttacker.id === fdId, asAttacker);
    const asFaceDown = A.option({ key: '0:40', name: 'face-down creature', zone: 'battlefield', seat: 0, power: 2, toughness: 2 });
    check('…a face-down creature as an option is found by its key', asFaceDown && asFaceDown.id === fdId, asFaceDown);
    // a foretold card: face down beside the others (not into the exile pile, where its face would show); cast later, face up
    await A.emit({ type: 'move', seat: 0, card: { key: '0:41', name: 'foretold card', faceDown: true, real: 'Saw It Coming', how: 'foretell' }, cards: [{ key: '0:41', name: 'foretold card', faceDown: true, real: 'Saw It Coming', how: 'foretell' }], from: 'hand', to: 'exile', fromSeat: 0, toSeat: 0, text: 'Bot 0 exiles foretold card from their hand', weight: 2 });
    const fId = A.ids.get('0:41');
    check('foretold: the card is laid face down on the table, not put in the exile pile', !!fId && room.objects[fId] && room.objects[fId].faceUp === false && room.objects[fId].face.name === 'Saw It Coming', fId && room.objects[fId]);
    await A.emit({ type: 'cast', seat: 0, card: { key: '0:41', name: 'Saw It Coming' }, cards: [{ key: '0:41', name: 'Saw It Coming' }], from: 'exile', to: 'stack', fromSeat: 0, toSeat: 0, targets: [], text: 'Bot 0 casts Saw It Coming from their exile', weight: 4 });
    check('…cast from exile later: onto the stack, face up', room.objects[fId] && room.objects[fId].faceUp === true);
    // a curse beside the life counter of the player it enchants
    await A.emit({ type: 'move', seat: 0, card: { key: '0:42', name: 'Curse of Opulence' }, cards: [{ key: '0:42', name: 'Curse of Opulence' }], from: 'hand', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Bot 0 puts Curse of Opulence onto the battlefield', weight: 2 });
    await A.emit({ type: 'attach', seat: 0, card: { key: '0:42', name: 'Curse of Opulence' }, to: { key: 'player:2', player: 2 }, text: 'Curse of Opulence enchants Bot 2', weight: 1 });
    const cu = room.objects[A.ids.get('0:42')], trk = room.objects['trk-life-' + P.tabOf(2)];
    check('a curse: moved beside the life counter of the player it enchants', !!cu && !!trk && Math.hypot(cu.x - trk.x, cu.z - trk.z) < 0.2, cu && trk && { cu: [cu.x, cu.z], trk: [trk.x, trk.z] });
    await A.emit({ type: 'move', seat: 0, card: { key: '0:43', name: 'Curse of Opulence' }, cards: [{ key: '0:43', name: 'Curse of Opulence' }], from: 'hand', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Bot 0 puts Curse of Opulence onto the battlefield', weight: 2 });
    await A.emit({ type: 'attach', seat: 0, card: { key: '0:43', name: 'Curse of Opulence' }, to: { key: 'player:2', player: 2 }, text: 'Curse of Opulence enchants Bot 2', weight: 1 });
    const cu2 = room.objects[A.ids.get('0:43')];
    check('…a second curse on the same player lies beside the first, not on it', !!cu2 && Math.hypot(cu2.x - trk.x, cu2.z - trk.z) < 0.3 && Math.hypot(cu2.x - cu.x, cu2.z - cu.z) > 0.02, cu2 && { cu: [cu.x, cu.z], cu2: [cu2.x, cu2.z] });
    // an Aura on a land fanned with its copies: the land takes a slot of its own, the Aura tucked under it; a second
    // Aura further out; the next copy of that land fans onto the plain one, never onto the enchanted one
    const pl = k => ({ type: 'move', seat: 0, card: { key: k, name: 'Plains' }, cards: [{ key: k, name: 'Plains' }], from: 'hand', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Bot 0 plays Plains', weight: 2 });
    const aura = (k, host) => [{ type: 'move', seat: 0, card: { key: k, name: 'Wild Growth' }, cards: [{ key: k, name: 'Wild Growth' }], from: 'hand', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Bot 0 puts Wild Growth onto the battlefield', weight: 2 },
      { type: 'attach', seat: 0, card: { key: k, name: 'Wild Growth' }, to: { key: host, name: 'Plains' }, text: 'Wild Growth enchants Plains', weight: 1 }];
    for (const [i, f] of [face('Plains', 'Basic Land — Plains', '({T}: Add {W}.)'), face('Plains', 'Basic Land — Plains', '({T}: Add {W}.)'), face('Plains', 'Basic Land — Plains', '({T}: Add {W}.)'), face('Wild Growth', 'Enchantment — Aura', 'Enchant land'), face('Wild Growth', 'Enchantment — Aura', 'Enchant land')].entries()) room.hands[P.tabOf(0)].push({ id: 'hx' + i, face: f });
    room.flush(); await sleep(20);
    await A.emit(pl('0:50')); await A.emit(pl('0:51'));
    const m0 = room.objects[A.ids.get('0:50')], m1 = room.objects[A.ids.get('0:51')], d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const fanBefore = d(m0, m1);
    for (const op of aura('0:52', '0:51')) await A.emit(op);
    const w1 = room.objects[A.ids.get('0:52')];
    check('an Aura on a land fanned with its copies: the land moves to a slot of its own, the Aura tucked just under it', fanBefore < 0.03 && d(m0, m1) > 0.09 && d(w1, m1) < 0.05 && d(w1, m1) > 0.02, { fanBefore, apart: d(m0, m1), tuck: d(w1, m1) });
    for (const op of aura('0:53', '0:51')) await A.emit(op);
    const w2 = room.objects[A.ids.get('0:53')];
    check('…a second Aura on it lies a little further out, both names showing', d(w2, m1) < 0.09 && d(w2, w1) > 0.015 && d(w2, m1) > d(w1, m1), { w1: d(w1, m1), w2: d(w2, m1) });
    await A.emit(pl('0:54'));
    const m2 = room.objects[A.ids.get('0:54')];
    check('…the next Plains fans onto the plain one, not onto the enchanted one', d(m2, m0) < 0.03 && d(m2, m1) > 0.05, { plain: d(m2, m0), enchanted: d(m2, m1) });
    await A.emit({ type: 'designations', seat: 2, monarch: false, blessing: false, initiative: true, ring: 2, dayNight: 'night', text: 'Bot 2: the initiative', weight: 1 });
    await sleep(30);
    const sh = room.shows.slice().reverse().find(x => x.players && x.players[String(P.tabOf(2))]);
    check('designations: the initiative and the Ring\'s level go to the table\'s show for that seat; day/night for the table', !!sh && sh.players[String(P.tabOf(2))].initiative === true && sh.players[String(P.tabOf(2))].ring === 2 && sh.dayNight === 'night', sh);
    // a fog's shield and the Ring-bearer as labels on the card
    await A.emit({ type: 'status', seat: 0, card: { key: '0:40', name: 'Hooded Hydra' }, status: ['ring-bearer', 'damage prevented'], text: 'x', weight: 1 });
    const lab = Object.values(room.objects).filter(o => o.kind === 'counter' && o.on === fdId).map(o => o.label).sort().join(',');
    check('status: the Ring-bearer and a fog\'s "damage prevented" are labels on the card', lab === 'Damage prevented,Ring-bearer', lab);
  }
  await sleep(400);
  check('no echo: the adapter\'s own moves come back as nothing from the person', sent.length === 0, sent);

  console.log('adapter: a reveal is shown face up, then goes back on top');
  {
    const { room, A } = await pod();
    const t0 = 1, lib = room.pileOf(t0, 'library'), shown = [];
    const name = room.libs[lib.id][2].face.name, n0 = room.libs[lib.id].length;
    const was = room.handle.bind(room);
    room.handle = (ws, m) => { was(ws, m); if (m.t === 'obj.move' || m.t === 'card.flip') for (const o of Object.values(room.objects)) if (o.kind === 'card' && o.face && o.face.name === name && o.faceUp) shown.push(o.id); };
    const s0 = says(room).length;
    await A.emit({ type: 'reveal', seat: 0, from: 'library', cards: [{ key: '0:90', name }], text: 'Bot 0 reveals ' + name, weight: 1 });
    await A.emit({ type: 'say', seat: 0, raw: 'x', text: 'Bot 0 reveals ' + name, weight: 1 });
    await sleep(30);
    check('reveal: the card comes off the library face up on the table', shown.length > 0, { name });
    check('…then back on top of the library, face down, and off the table', room.libs[lib.id].length === n0 && room.libs[lib.id][0].face.name === name && room.libs[lib.id][0].wasUp === false && !Object.values(room.objects).some(o => o.kind === 'card' && o.face && o.face.name === name),
      { top: room.libs[lib.id][0] && room.libs[lib.id][0].face.name, n: room.libs[lib.id].length, n0 });
    const said = says(room).slice(s0).map(i => i.text);
    check('…said once (the engine\'s own "reveals" line is not said again)', said.filter(t => t.includes('reveals ' + name)).length === 1, said);
    A.stop && A.stop();
  }

  console.log('adapter: the person\'s seat, played by their controller');
  {
    n = room.intents.length;
    await A.emit({ type: 'shuffle', seat: 1, text: 'You shuffle your library', weight: 1 });
    check('the person\'s library is shuffled by their controller, where they see it', room.shuffles.some(s => s.by === ctl.me && s.pileId === room.pileOf(0, 'library').id));
    await A.emit({ type: 'draw', seat: 1, count: 3, hidden: true, text: 'You draw 3 cards', weight: 1 });
    check('a draw of theirs waits for the names (the private op that follows)', room.hands[0].length === 0);
    await A.emit({ type: 'drawn', seat: 1, private: true, from: 'library', cards: [{ key: '1:1', name: 'Giant Growth' }, { key: '1:2', name: 'Forest' }, { key: '1:3', name: 'Llanowar Elves' }], text: 'You draw Giant Growth, Forest, Llanowar Elves', weight: 0 });
    const names = room.hands[0].map(c => c.face.name).sort();
    check('…then exactly the cards the engine drew come off the top of their library into their hand', JSON.stringify(names) === JSON.stringify(['Forest', 'Giant Growth', 'Llanowar Elves']), names);
    check('…drawn by the controller (arrange, then pile.draw: the table\'s own draw)', room.intents.slice(n).some(i => i.t === 'playtest.arrange' && i.by === ctl.me) && room.intents.slice(n).some(i => i.t === 'pile.draw' && i.by === ctl.me));
    check('…each bound to its engine key', ['1:1', '1:2', '1:3'].every(k => room.hands[0].some(c => c.id === A.handIds.get(k))), [...A.handIds]);
    await sleep(30);
    check('…the public line says only "You draw 3 cards", the names go privately to the person', says(room).some(s => s.text === 'You draw 3 cards') && !says(room).some(s => /Giant Growth/.test(s.text)) && engine.some(m => m.k === 'note' && /Giant Growth/.test(m.text)));
    check('the AI players never hear the person\'s engine', !heard.size, [...heard.values()]);
    // the engine's hand: one card fewer, one more (a mulligan-like change): the table's hand follows
    await A.emit({ type: 'hand', seat: 1, private: true, cards: [{ key: '1:1', name: 'Giant Growth' }, { key: '1:2', name: 'Forest' }, { key: '1:3', name: 'Llanowar Elves' }], text: 'Your hand', weight: 0 });
    check('a hand op that matches the table changes nothing', room.hands[0].length === 3);
  }

  console.log('adapter: the person plays by putting cards down');
  {
    // the person's main phase: the engine waits for them
    let ret = null;
    const legal = [{ id: 'land:1:2', type: 'play_land', card: { key: '1:2', name: 'Forest' }, label: 'Play Forest', cost: '', speed: 'sorcery' }, { id: 'cast:1:3:hand', type: 'cast', card: { key: '1:3', name: 'Llanowar Elves' }, label: 'Cast Llanowar Elves', cost: '{G}', speed: 'sorcery' }];
    let p = A.next({ kind: 'turn', seat: 1, round: 1, phase: 'main1', legal, pool: [], mana: 1, landsLeft: 1, canAttack: true, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
    let w = await nextWait(engine, 'turn');
    check('the person\'s main phase: a "turn" wait with what they may do, each tied to the card in their hand', w && w.kind === 'turn' && w.canAttack === true && w.landsLeft === 1, w);
    const st = engine.filter(m => m.k === 'state').slice(-1)[0].state;
    check('…the actions name the hand cards by their table ids', st.actions.length === 2 && st.actions[0].card === A.handIds.get('1:2') && st.actions[0].zone === 'hand', st.actions);
    check('…and the turn marker is theirs', room.turn.activeSeat === 0, room.turn);
    // they drag the Forest from their hand onto the table
    const forestId = A.handIds.get('1:2');
    person.send({ t: 'hand.play', cardId: forestId, x: -0.4, z: 0.3, faceUp: true });
    await until(() => ret, 3000); await p;
    check('a land dragged out of the hand: play_land with its engine key', ret && ret.type === 'play_land' && ret.card.key === '1:2', ret);
    // the engine plays it: the card already lies on the table; it goes to the land row
    n = room.intents.length;
    await A.emit({ type: 'move', seat: 1, card: { key: '1:2', name: 'Forest' }, cards: [{ key: '1:2', name: 'Forest' }], from: 'hand', to: 'battlefield', fromSeat: 1, toSeat: 1, text: 'You play Forest', weight: 2 });
    check('…the engine\'s move puts the same card in its row (the controller moves it, nothing new appears)', room.intents.slice(n).some(i => i.t === 'obj.move' && i.by === ctl.me && i.moves[0].id === forestId) && !room.intents.slice(n).some(i => i.t === 'hand.play'));
    await sleep(400);
    check('…and its arrival is not taken for a second play', sent.length === 0, sent);

    // a creature dragged out while nothing waits for them: refused, back to the hand
    const elvesId = A.handIds.get('1:3');
    const before = engine.length;
    person.send({ t: 'hand.play', cardId: elvesId, x: 0, z: 0.3, faceUp: true });
    await until(() => engine.slice(before).some(m => m.k === 'refused'), 3000);
    await until(() => room.hands[0].some(c => c.face.name === 'Llanowar Elves'), 3000);
    check('a card put down when the engine is not waiting for them: a one-line reason, and it goes back to the hand', engine.slice(before).some(m => m.k === 'refused' && /priority/.test(m.text)) && room.hands[0].some(c => c.face.name === 'Llanowar Elves') && !room.objects[elvesId], engine.slice(before));
    check('…and is bound to its key again', room.hands[0].some(c => c.id === A.handIds.get('1:3')));

    // the engine refuses a play: the card goes back
    ret = null;
    p = A.next({ kind: 'turn', seat: 1, round: 1, phase: 'main1', legal, pool: [], mana: 0, landsLeft: 0, canAttack: true, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
    await nextWait(engine, 'turn');
    const e2 = A.handIds.get('1:3');
    person.send({ t: 'hand.play', cardId: e2, x: 0, z: 0.3, faceUp: true });
    await until(() => ret, 3000); await p;
    check('a creature dragged out: cast with its key', ret && ret.type === 'cast' && ret.card.key === '1:3', ret);
    await A.emit({ type: 'refused', seat: 1, private: true, intent: 'cast', card: ret.card, text: 'Llanowar Elves needs {G}; you have no untapped mana', weight: 0 });
    await until(() => room.hands[0].some(c => c.face.name === 'Llanowar Elves'), 3000);
    check('refused by the rules: the reason goes to the person, the card back to their hand', room.hands[0].some(c => c.face.name === 'Llanowar Elves') && !room.objects[e2] && engine.some(m => m.k === 'refused' && /needs \{G\}/.test(m.text)));
    check('…never said to the table', !says(room).some(s => /needs \{G\}/.test(s.text)));

    // a modal card whose only legal play is its land face (a spell // land, the spell not affordable): played as the land
    ret = null;
    const mdfc = [{ id: 'land:1:1:back', type: 'play_land', card: { key: '1:1', name: 'Giant Growth' }, label: 'Play the back face', cost: '', speed: 'sorcery' }];
    p = A.next({ kind: 'turn', seat: 1, round: 1, phase: 'main1', legal: mdfc, pool: [], mana: 0, landsLeft: 1, canAttack: false, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
    await nextWait(engine, 'turn');
    const gg = A.handIds.get('1:1');
    person.send({ t: 'hand.play', cardId: gg, x: 0.1, z: 0.3, faceUp: true });
    await until(() => ret, 3000); await p;
    check('a non-land card whose only legal play is its land face, dragged out: play_land, that action', ret && ret.type === 'play_land' && ret.id === 'land:1:1:back' && ret.card.key === '1:1', ret);
    await A.emit({ type: 'refused', seat: 1, private: true, intent: 'play_land', card: ret.card, text: 'test: back to the hand', weight: 0 });
    await until(() => room.hands[0].some(c => c.face.name === 'Giant Growth'), 3000);
    // a spell cast in the only mode the engine allows (an alternative cost): that action's id goes with the cast
    ret = null;
    const alt = [{ id: 'cast:1:1:free', type: 'cast', card: { key: '1:1', name: 'Giant Growth' }, label: 'Cast Giant Growth without paying its mana cost', cost: '', speed: 'instant' }];
    p = A.next({ kind: 'turn', seat: 1, round: 1, phase: 'main1', legal: alt, pool: [], mana: 0, landsLeft: 0, canAttack: false, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
    await nextWait(engine, 'turn');
    person.send({ t: 'hand.play', cardId: A.handIds.get('1:1'), x: 0.1, z: 0.3, faceUp: true });
    await until(() => ret, 3000); await p;
    check('…and a spell whose legal cast is another mode: cast, with that action\'s id', ret && ret.type === 'cast' && ret.id === 'cast:1:1:free', ret);
    const hopt = A.option({ key: '1:1', name: 'Giant Growth', zone: 'hand', seat: 1 });
    check('a card in the person\'s hand offered in a choice: its hand id and its picture (the strip shows it as a chip)', hopt && hopt.id === A.handIds.get('1:1') && /Giant%20Growth\.jpg$/.test(hopt.img || ''), hopt);
    await A.emit({ type: 'refused', seat: 1, private: true, intent: 'cast', card: ret.card, text: 'test: back to the hand', weight: 0 });
    await until(() => room.hands[0].some(c => c.face.name === 'Giant Growth'), 3000);

    // a card with two legal plays (a modal card: its land side and its spell side): put down, the strip offers both
    // with the face's picture and cost; the one picked is played; "put back" returns it to the hand
    for (const pickLand of [true, false, null]) {
      ret = null;
      const two = [{ id: 'land:1:1:back', type: 'play_land', card: { key: '1:1', name: 'Giant Growth' }, face: 'back', label: 'Play Forest Side (land side)', cost: '', speed: 'sorcery' },
        { id: 'cast:1:1:hand', type: 'cast', card: { key: '1:1', name: 'Giant Growth' }, face: 'front', label: 'Cast Giant Growth', cost: '{G}', speed: 'instant' }];
      p = A.next({ kind: 'turn', seat: 1, round: 1, phase: 'main1', legal: two, pool: [], mana: 1, landsLeft: 1, canAttack: false, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
      await nextWait(engine, 'turn');
      const gid = A.handIds.get('1:1');
      person.send({ t: 'hand.play', cardId: gid, x: 0.1, z: 0.3, faceUp: true });
      await until(() => engine.some(m => m.k === 'state' && m.state.how && m.state.how.card === gid), 3000);
      const how = (engine.filter(m => m.k === 'state' && m.state.how).slice(-1)[0] || { state: {} }).state.how;
      if (pickLand === true) {
        check('a card with a land side and a spell side put down: nothing played yet, the strip offers both ways (label, cost, picture)', !ret && how && how.options.length === 2 && how.options.some(o => o.type === 'play_land' && /land side/.test(o.label)) && how.options.some(o => o.type === 'cast' && o.cost === '{G}') && how.options.every(o => /^https:/.test(o.img || '')) && !!room.objects[gid], how);
      }
      if (pickLand === null) {
        act(person, { kind: 'unplay' });
        await until(() => room.hands[0].some(c => c.face.name === 'Giant Growth') && !(engine.filter(m => m.k === 'state').slice(-1)[0].state.how), 15000);
        check('…"put back": the card returns to the hand and the main phase still waits', !ret && room.hands[0].some(c => c.face.name === 'Giant Growth') && !engine.filter(m => m.k === 'state').slice(-1)[0].state.how, ret);
        const w2 = engine.filter(m => m.k === 'state').slice(-1)[0].state.wait;
        act(person, { kind: 'reply', id: w2.id, answer: { pass: true } });
        await until(() => ret, 3000); await p;
        continue;
      }
      const o = how.options.find(x => (pickLand ? x.type === 'play_land' : x.type === 'cast'));
      act(person, { kind: 'intent', intent: { type: o.type, action: o.action, card: gid } });
      await until(() => ret, 3000); await p;
      check(`…picking "${o.label}": that action, with the card's key`, ret && ret.id === o.action && ret.type === o.type && ret.card.key === '1:1', ret);
      await A.emit({ type: 'refused', seat: 1, private: true, intent: ret.type, card: ret.card, text: 'test: back to the hand', weight: 0 });
      await until(() => room.hands[0].some(c => c.face.name === 'Giant Growth'), 3000);
    }

    // the strip: pass, pass until end of turn
    ret = null;
    p = A.next({ kind: 'turn', seat: 1, round: 1, phase: 'main2', legal: [], pool: [], mana: 0, landsLeft: 0, canAttack: false, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'turn');
    act(person, { kind: 'reply', id: w.id, answer: { pass: true, eot: true } });
    await until(() => ret, 3000);
    check('"Pass until end of turn" from the strip: pass until end_of_turn', ret && ret.type === 'pass' && ret.until === 'end_of_turn', ret);

    // their commander dragged out of the command zone: cast from there
    ret = null;
    p = A.next({ kind: 'turn', seat: 1, round: 2, phase: 'main1', legal: [], pool: [], mana: 4, landsLeft: 1, canAttack: false, stops: { mine: [], theirs: [] } }).then(r => { ret = r; });
    await nextWait(engine, 'turn');
    person.send({ t: 'obj.move', moves: [{ id: P.myCmd.id, x: 0, z: 0.45, rot: 0 }] });
    await until(() => ret, 3000);
    check('their commander dragged out of the command zone: cast with its key', ret && ret.type === 'cast' && ret.card.key === '1:100', ret);
    await A.emit({ type: 'refused', seat: 1, private: true, intent: 'cast', card: ret.card, text: 'Someone needs {4}{G}', weight: 0 });
    await until(() => { const o = room.objects[P.myCmd.id]; return o && Math.abs(o.x - at(0, 0.319, 0.199).x) < 0.01; }, 3000);
    check('…refused: back to the command zone', Math.abs(room.objects[P.myCmd.id].x - at(0, 0.319, 0.199).x) < 0.01);

    // tapping one of their lands while a question waits: tap_mana; with nothing waiting: untapped again, with a reason
    ret = null;
    p = A.ask({ kind: 'priority', reason: 'stack', step: 'main1', forced: false, active: 0, stack: [], legal: [], pool: [], stops: { mine: [], theirs: [] }, text: 'Bot 0\'s Lightning Bolt targeting Grizzly Bears is on the stack. You have priority.', default: { type: 'pass' } }).then(r => { ret = r; });
    w = await nextWait(engine, 'priority');
    check('priority: a "priority" wait with the engine\'s line', w && w.kind === 'priority' && /on the stack/.test(w.text), w);
    person.send({ t: 'card.tap', ids: [forestId], tapped: true });
    await until(() => ret, 3000);
    check('a land of theirs tapped while they have priority: tap_mana', ret && ret.type === 'tap_mana' && ret.card.key === '1:2', ret);
    await A.emit({ type: 'tap', seat: 1, keys: ['1:2'], tapped: false, names: ['Forest'], text: 'You untap Forest', weight: 1 });
    const before2 = engine.length;
    person.send({ t: 'card.tap', ids: [forestId], tapped: true });
    await until(() => engine.slice(before2).some(m => m.k === 'refused'), 3000);
    await until(() => !room.objects[forestId].tapped, 3000);
    check('…tapped when nothing waits: untapped again, with a reason', !room.objects[forestId].tapped && engine.slice(before2).some(m => m.k === 'refused' && /priority/.test(m.text)));
  }

  console.log('adapter: questions, answered in the strip or on the table');
  {
    let ret = null;
    // targets: the options name table cards and players; the answer comes back as engine keys
    let p = A.ask({ kind: 'choose', what: 'targets', purpose: 'damage', min: 1, max: 1, text: 'Lightning Bolt: choose a target', options: [{ key: '0:100', name: 'Commander 0', seat: 0, zone: 'battlefield', power: 2, toughness: 2 }, { key: 'player:2', kind: 'player', seat: 2, name: 'Bot 2', life: 37 }, { key: '1:2', name: 'Forest', seat: 1, zone: 'battlefield' }], default: { choose: ['player:2'] } }).then(r => { ret = r; });
    let w = await nextWait(engine, 'choose');
    const o0 = w && w.options.find(o => o.key === '0:100'), o1 = w && w.options.find(o => o.key === 'player:2');
    check('choose: cards on the table by their ids, players by their table seats, the engine\'s pick as a hint', o0 && o0.id === cmd[0].id && o0.note === '2/2' && o1 && o1.seat === P.tabOf(2) && JSON.stringify(w.hint) === '["player:2"]', w);
    act(person, { kind: 'reply', id: w.id, answer: { keys: ['0:100'] } });
    await until(() => ret, 3000); await p;
    check('…the person\'s pick back as engine keys', JSON.stringify(ret) === JSON.stringify({ choose: ['0:100'] }), ret);
    ret = null;
    p = A.ask({ kind: 'choose', what: 'targets', min: 1, max: 1, text: 'again', options: [{ key: '0:100', name: 'Commander 0', seat: 0, zone: 'battlefield' }], default: { choose: ['0:100'] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'choose');
    act(person, { kind: 'reply', id: 'w-stale', answer: { keys: ['0:100'] } });
    await sleep(60);
    check('an answer to an older question is ignored', ret === null);
    act(person, { kind: 'reply', id: w.id, answer: { keys: ['0:999'] } });
    await until(() => ret, 3000);
    check('…and keys that were not offered are dropped', JSON.stringify(ret) === JSON.stringify({ choose: [] }), ret);
    // what the person loses (an opponent's "each player sacrifices a creature"): nothing picked in advance
    ret = null;
    p = A.ask({ kind: 'choose', what: 'sacrifice', min: 1, max: 1, suggest: false, text: "Rankle and Torbran (Bot 2's): sacrifice a creature", options: [{ key: '0:100', name: 'Commander 0', seat: 0, zone: 'battlefield' }], default: { choose: ['0:100'] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'choose');
    check('a sacrifice question names the card asking and has no pick made in advance', !w.hint && /Rankle and Torbran/.test(w.text), w);
    act(person, { kind: 'reply', id: w.id, answer: { keys: ['0:100'] } });
    await until(() => ret, 3000); await p;
    // a card of theirs in the graveyard (not on the table): a picture
    room.libs[room.pileOf(0, 'graveyard').id].push({ id: nid('c'), face: face('Raise Dead', 'Sorcery', '') });
    ret = null;
    p = A.ask({ kind: 'choose', what: 'cards', min: 1, max: 1, text: 'Choose a card', options: [{ key: '1:50', name: 'Raise Dead', seat: 1, zone: 'graveyard' }], default: { choose: ['1:50'] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'choose');
    check('a card off the table is offered with its picture and where it is', w.options[0].img === 'https://x/Raise%20Dead.jpg' && /graveyard/.test(w.options[0].note) && !w.options[0].id, w.options);
    act(person, { kind: 'reply', id: w.id, answer: { dflt: true } });
    await until(() => ret !== null || true, 300); await p;
    check('…"default" takes the engine\'s pick (null to the driver)', ret === null);

    // priority: an action from the strip (activate a permanent) is the answer
    ret = null;
    p = A.ask({ kind: 'priority', reason: 'step', step: 'end', forced: true, active: 0, stack: [], legal: [{ id: 'act:1:2#0', type: 'activate', card: { key: '1:2', name: 'Forest' }, label: 'Forest: {T}: Add {G}', cost: '', speed: 'instant' }], pool: ['G'], stops: { mine: [], theirs: ['end'] }, text: 'Bot 0\'s end step. You have priority.', default: { type: 'pass' } }).then(r => { ret = r; });
    w = await nextWait(engine, 'priority');
    const st = engine.filter(m => m.k === 'state').slice(-1)[0].state;
    check('priority at a stop they set: forced, the floating mana and their stops shown', w.forced === true && st.pool.join('') === 'G' && st.stops.theirs.includes('end'), st);
    act(person, { kind: 'intent', intent: { type: 'activate', action: 'act:1:2#0', card: A.ids.get('1:2') } });
    await until(() => ret, 3000);
    check('…an ability picked on the table: activate with the engine\'s action id and the card', ret && ret.type === 'activate' && ret.id === 'act:1:2#0' && ret.card.key === '1:2', ret);

    // stops changed at any time: a settings event to the driver
    const k = sent.length;
    act(person, { kind: 'stop', step: 'upkeep', whose: 'mine', on: true });
    await until(() => sent.length > k, 2000);
    check('a stop switched on in the strip: settings { stop } to the driver at once', sent.slice(k).some(e => e.type === 'settings' && e.stop && e.stop.step === 'upkeep' && e.stop.whose === 'mine' && e.stop.on === true), sent.slice(k));
    await until(() => (engine.filter(m => m.k === 'state').slice(-1)[0].state.stops.mine || []).includes('upkeep'), 2000);
    check('…and shown back in the state', engine.filter(m => m.k === 'state').slice(-1)[0].state.stops.mine.includes('upkeep'));

    // asking for priority, or not: the strip's toggle
    check('priority is asked by default (shown in the state)', engine.filter(m => m.k === 'state').slice(-1)[0].state.priority === 'ask');
    let k3 = sent.length;
    act(person, { kind: 'priority', on: false });
    await until(() => sent.length > k3, 2000);
    check('"ask me for priority" off: settings { respond: "stops" } to the driver', sent.slice(k3).some(e => e.type === 'settings' && e.respond === 'stops'), sent.slice(k3));
    await until(() => engine.filter(m => m.k === 'state').slice(-1)[0].state.priority === 'auto', 2000);
    check('…and shown back in the state', engine.filter(m => m.k === 'state').slice(-1)[0].state.priority === 'auto');
    k3 = sent.length;
    act(person, { kind: 'intent', intent: { type: 'activate', action: 'act:1:2#0', card: A.ids.get('1:2') } });
    await until(() => sent.length > k3, 2000);
    check('…a play with nothing asked goes to the driver (taken at its next window), not refused', sent.slice(k3).some(e => e.type === 'activate' && e.id === 'act:1:2#0'), sent.slice(k3));
    act(person, { kind: 'priority', on: true });
    await until(() => sent.slice(k3).some(e => e.type === 'settings' && e.respond === 'able'), 2000);
    check('…on again: settings { respond: "able" }', sent.slice(k3).some(e => e.type === 'settings' && e.respond === 'able'));
    ret = null; p = A.ask({ kind: 'priority', reason: 'stack', active: 0, stack: [], legal: [], text: 'Bot 0\'s spell is on the stack. You have priority.', default: { type: 'pass' } }).then(r => { ret = r; });
    w = await nextWait(engine, 'priority');
    act(person, { kind: 'priority', on: false });
    await until(() => ret, 2000);
    check('…switched off while asked: that question is passed', !!ret && !!(ret.pass || ret.type === 'pass'), ret);
    act(person, { kind: 'priority', on: true });
    await sleep(30);

    // yes / no, numbers, modes, mulligan
    ret = null; p = A.ask({ kind: 'pay', amount: 2, reason: 'Rhystic Study', source: 0, text: 'Pay {1}?', default: { pay: false } }).then(r => { ret = r; });
    w = await nextWait(engine, 'yesno'); act(person, { kind: 'reply', id: w.id, answer: { yes: true } }); await until(() => ret, 2000);
    check('pay: a yes/no, "Pay" → { pay: true }', w.yes === 'Pay' && ret && ret.pay === true, { w, ret });
    ret = null; p = A.ask({ kind: 'x', what: 'x', min: 0, max: 5, text: 'Choose X', default: { value: 5 } }).then(r => { ret = r; });
    w = await nextWait(engine, 'number'); act(person, { kind: 'reply', id: w.id, answer: { value: 9 } }); await until(() => ret, 2000);
    check('X: a number, kept within its range', w.dflt === 5 && ret && ret.value === 5, { w, ret });
    ret = null; p = A.ask({ kind: 'modes', min: 1, max: 1, card: { key: '1:9', name: 'Charm' }, options: [{ index: 0, text: 'Deal 2 damage' }, { index: 1, text: 'Draw a card' }], text: 'Choose one', default: { modes: [0] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'modes'); act(person, { kind: 'reply', id: w.id, answer: { keys: ['1'] } }); await until(() => ret, 2000);
    check('modes: picked by index', ret && JSON.stringify(ret.modes) === '[1]', ret);
    ret = null; p = A.ask({ kind: 'mulligan', mulligans: 0, hand: [{ key: '1:1', name: 'Giant Growth', seat: 1, zone: 'hand' }], text: 'Keep it?', default: { keep: true } }).then(r => { ret = r; });
    w = await nextWait(engine, 'mulligan');
    check('mulligan: their hand cards by their ids, Keep / Mulligan', w.options[0].id === A.handIds.get('1:1') && w.yes === 'Keep' && w.no === 'Mulligan', w);
    act(person, { kind: 'reply', id: w.id, answer: { yes: false } }); await until(() => ret, 2000);
    check('…"Mulligan" → keep: false', ret && ret.keep === false, ret);

    // attackers: creatures and defenders (players by seat); the answer as engine keys
    ret = null;
    p = A.ask({ kind: 'attackers', attackers: [{ key: '1:200', name: 'Grizzly Bears', seat: 1, zone: 'battlefield', power: 2, toughness: 2, ext: P.bears.id }], defenders: [{ key: 'player:0', kind: 'player', seat: 0, name: 'Bot 0', life: 40, tax: 0 }, { key: 'player:2', kind: 'player', seat: 2, name: 'Bot 2', life: 37, tax: 2 }], suggested: [], text: 'Declare attackers', default: { attacks: [] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'attackers');
    check('attackers: their creatures by table id, defenders by seat (with an attack tax said)', w.attackers[0].id === P.bears.id && w.defenders.find(d => d.key === 'player:2').seat === P.tabOf(2) && /\{2\}/.test(w.defenders.find(d => d.key === 'player:2').note), w);
    act(person, { kind: 'reply', id: w.id, answer: { attacks: [{ card: '1:200', target: 'player:0' }, { card: '1:999', target: 'player:0' }] } }); await until(() => ret, 2000);
    check('…the attack back as keys (cards not offered dropped)', JSON.stringify(ret) === JSON.stringify({ attacks: [{ card: '1:200', target: 'player:0' }] }), ret);

    // blocks: the legal matrix goes to the table; the answer is grouped per attacker
    ret = null;
    p = A.ask({ kind: 'blocks', source: 0, attackers: [{ key: '0:100', name: 'Commander 0', seat: 0, zone: 'battlefield', from: 0, target: { kind: 'player', seat: 1 }, menace: false }], blockers: [{ key: '1:200', name: 'Grizzly Bears', seat: 1, zone: 'battlefield', ext: P.bears.id }], legal: { '0:100': ['1:200'] }, why: { '0:100': { '1:201': 'Wall can\'t block Commander 0 (it has flying)' + 'x'.repeat(300) } }, menace: ['0:100'], suggested: [], text: 'Bot 0 attacks you. Declare blockers.', default: { blocks: [] } }).then(r => { ret = r; });
    w = await nextWait(engine, 'blocks');
    check('blocks: attackers and blockers by table id, the legal matrix and what each attacker attacks', w.attackers[0].id === cmd[0].id && w.blockers[0].id === P.bears.id && JSON.stringify(w.legal) === '{"0:100":["1:200"]}' && w.aims['0:100'] === 'player:1', w);
    check('…why a creature can\'t block (capped) and the menace attackers go with it', /^Wall can't block Commander 0 \(it has flying\)x+$/.test(w.why['0:100']['1:201']) && w.why['0:100']['1:201'].length === 200 && JSON.stringify(w.menace) === '["0:100"]', w.why);
    act(person, { kind: 'reply', id: w.id, answer: { blocks: [{ attacker: '0:100', blocker: '1:200' }] } }); await until(() => ret, 2000);
    check('…the blocks back as the engine\'s shape', JSON.stringify(ret) === JSON.stringify({ blocks: [{ attacker: '0:100', blockers: ['1:200'] }] }), ret);

    // the escape hatch: fix by hand, then Done
    ret = null;
    p = A.next({ kind: 'manual', seat: 1, round: 2, text: 'Resolve Odd Card by hand' }).then(r => { ret = r; });
    w = await nextWait(engine, 'fix');
    check('manual: a "fix" wait', w && /Odd Card/.test(w.text));
    person.send({ t: 'card.tap', ids: [cmd[0].id], tapped: false });
    await until(() => ret, 3000); await p;
    check('…a change to an AI player\'s card meanwhile comes back as ai_card (to the open fix)', ret && ret.type === 'ai_card' && ret.key === '0:100' && ret.tapped === false, ret);
    ret = null;
    p = A.next({ kind: 'manual', seat: 1, round: 2, text: 'Resolve Odd Card by hand' }).then(r => { ret = r; });
    w = await nextWait(engine, 'fix');
    act(person, { kind: 'reply', id: w.id, answer: { done: true } }); await until(() => ret, 2000);
    check('…Done ends it', ret && ret.type === 'done', ret);
    const k2 = sent.length;
    person.send({ t: 'tracker.adjust', id: 'trk-life-' + P.tabOf(2), index: 0, delta: -2 });
    await until(() => sent.length > k2, 2000);
    check('a life dial turned with nothing waiting: set_life straight to the driver', sent.slice(k2).some(e => e.type === 'set_life' && e.seat === 2 && e.life === 35), sent.slice(k2));
  }

  console.log('adapter: pacing, pause and step');
  {
    const op = { type: 'cast', seat: 0, weight: 4 };
    A.o.paceScale = 1;
    check('a cast waits PACE_BASE_MS × its weight factor (normal speed)', A.pauseMs(op) === PACE_BASE_MS * PAUSE.cast, A.pauseMs(op));
    check('…the person\'s own cast much less', A.pauseMs({ type: 'cast', seat: 1, weight: 4 }) < A.pauseMs(op) / 2);
    room.state.pace.speed = 'faster'; room.sendState(); await sleep(30);
    check('…shorter at "faster"', A.pauseMs(op) < PACE_BASE_MS * PAUSE.cast);
    check('…and a weightless op does not wait', A.pauseMs({ type: 'say', weight: 0 }) === 0);
    A.o.paceScale = 0.02;
    const t0 = Date.now();
    await A.emit({ type: 'life', seat: 0, life: 39, delta: -1, text: 'Bot 0: life 40 → 39', weight: 1 });
    check('the wait is taken after the op (paceScale shrinks it for tests)', Date.now() - t0 >= Math.floor(A.pauseMs({ type: 'life', weight: 1 })), Date.now() - t0);
    A.o.paceScale = 0.001;
    room.state.pace.speed = 'normal';
    person.send({ t: 'playtest.pace', paused: true });
    await sleep(40);
    let done1 = false, done2 = false;
    A.emit({ type: 'life', seat: 0, life: 38, delta: -1, text: 'a', weight: 1 }).then(() => { done1 = true; });
    await sleep(200);
    check('paused: the next visible op waits', !done1 && room.objects['trk-life-' + tab0].values[0] === 39);
    person.send({ t: 'playtest.pace', step: true });
    await until(() => done1, 2000);
    check('step: exactly one op goes ahead', done1 && room.objects['trk-life-' + tab0].values[0] === 38);
    A.emit({ type: 'life', seat: 0, life: 37, delta: -1, text: 'b', weight: 1 }).then(() => { done2 = true; });
    await sleep(200);
    check('…and the one after waits again', !done2);
    person.send({ t: 'playtest.pace', paused: false });
    await until(() => done2, 2000);
    check('resume: it goes on', done2);
    A.o.paceScale = 0;

    // one trigger again and again (Shared Animosity per attacker): every op, but quick, and one line for the run
    await A.emit({ type: 'step', seat: 0, step: 'attackers', round: 1, text: 'attackers', weight: 0.2 });
    const trig = { type: 'trigger', seat: 0, card: { key: '0:300', name: 'Shared Animosity' }, targets: [], text: 'Bot 0: Shared Animosity trigger goes on the stack', weight: 1 };
    // the earlier ops ("b") are said first, so a late line under load is not counted as part of the run
    await until(() => says(room).some(x => x.text === 'b'), 15000);
    const s0 = says(room).length;
    for (let i = 0; i < 6; i++) await A.emit(Object.assign({}, trig));
    await sleep(30);
    check('a run of one trigger: only its first is said while it runs', says(room).length - s0 === 1, says(room).slice(s0).map(x => x.text));
    A.o.paceScale = 1;
    check('…its repeats wait a fraction of the usual pause', REPEAT_PACE < 0.2 && A.pauseMs(trig) > 0);
    A.o.paceScale = 0;
    await A.emit({ type: 'resolve', seat: 0, item: 'trigger', card: trig.card, text: 'Shared Animosity trigger resolves', weight: 0.5 });
    await until(() => says(room).slice(s0).some(x => /×6/.test(x.text)), 15000);
    const sum = says(room).slice(s0).map(x => x.text);
    check('…and when it ends, one line says how many', sum.length === 2 && /Shared Animosity trigger ×6 on the stack/.test(sum[1]), sum);
    await A.emit({ type: 'step', seat: 0, step: 'blockers', round: 1, text: 'blockers', weight: 0.2 });
    check('a new step starts afresh: the same trigger is not a repeat', A.repeatOf(trig) === false);
  }

  console.log('adapter: what counts as a mana source');
  {
    const a = activatedAbilities;
    check('a basic land\'s reminder text is a mana ability', a('({T}: Add {R}.)').every(x => x.mana && x.tap) && a('({T}: Add {R}.)').length === 1);
    check('a sacrifice outlet is an ability, not mana', a('Sacrifice a creature: Goblin Bombardment deals 1 damage to any target.').some(x => !x.mana && !x.tap));
    check('a {T} mana ability is one', a('{T}: Add {G}.').some(x => x.tap && x.mana));
    check('loyalty abilities and sorcery-speed ones are not', a('+1: Draw a card.').length === 0 && a('{1}: Regenerate it. Activate only as a sorcery.').length === 0 && a('Equip {2}').length === 0);
  }

  A.stop();
  for (const b of [...bots.values(), person, ctl]) b.close();

  console.log('adapter: token stacks');
  {
    const Q = await pod(), A = Q.A, room = Q.room;
    const gob = (s, i, extra) => Object.assign({ key: s + ':' + (500 + i), name: 'Goblin', typeLine: 'Token Creature — Goblin', pt: '1/1', colors: ['R'], text: '', from: 'Krenko' }, extra || {});
    const mk = (s, from, n, extra) => A.emit({ type: 'token', seat: s, cards: [...Array(n)].map((_, i) => gob(s, from + i, extra)), text: `create ${n} Goblin`, weight: 2 });
    const goblins = s => Object.values(room.objects).filter(o => o.kind === 'card' && o.isToken && o.face.name === 'Goblin' && o.owner === Q.tabOf(s));
    const ctr = (id, label) => { const c = Object.values(room.objects).find(o => o.kind === 'counter' && o.on === id && o.label === label); return c ? c.value : 0; };
    await mk(0, 0, 3);
    check('three tokens: three cards of their own', goblins(0).length === 3 && !A.stackOf.size, goblins(0).length);
    await mk(0, 3, 3);
    const st = A.stackOf.get('0:500');
    check('six of one token on one side: one card, the count on it, marked summoning sick (their own cards gone)', goblins(0).length === 1 && st && goblins(0)[0].id === st && ctr(st, 'Tokens') === 6 && ctr(st, 'Summoning sick') === 1 && !A.ids.has('0:500'), goblins(0).map(o => o.id));
    await mk(0, 6, 2);
    check('…two more made: the same card counts eight', goblins(0).length === 1 && ctr(st, 'Tokens') === 8 && A.stackOf.get('0:507') === st);
    await A.emit({ type: 'tap', seat: 0, keys: ['0:500', '0:501'], names: ['Goblin', 'Goblin'], tapped: true, text: 'tap two', weight: 1 });
    const tapped = goblins(0).find(o => o.tapped);
    check('two of them tapped: a second card, tapped, counting two; the first counts six', goblins(0).length === 2 && tapped && ctr(tapped.id, 'Tokens') === 2 && ctr(st, 'Tokens') === 6 && A.stackOf.get('0:500') === tapped.id);
    check('…the stack card stands for its tokens (in pointers and prompts)', A.idOf({ key: '0:503', name: 'Goblin' }, 0) === st && A.option({ key: '0:501', name: 'Goblin', seat: 0, zone: 'battlefield' }).id === tapped.id);
    await A.emit({ type: 'turn', seat: 0, round: 3, text: "Bot 0's turn", weight: 3 });
    const ready = goblins(0).find(o => !o.tapped);
    check("its controller's turn: no longer summoning sick (the label gone)", goblins(0).length === 2 && ready && ctr(ready.id, 'Summoning sick') === 0 && ctr(ready.id, 'Tokens') === 6, goblins(0).map(o => o.id));
    await A.emit({ type: 'counters', seat: 0, card: { key: '0:503', name: 'Goblin' }, counters: { '+1/+1': 1 }, text: 'x', weight: 1 });
    const own = A.ids.get('0:503');
    check('a token given a counter: a card of its own again, with the counter; the stack counts one fewer', own && room.objects[own] && !A.stackOf.has('0:503') && Object.values(room.objects).some(o => o.kind === 'counter' && o.on === own && o.type === 'p1p1' && o.value === 1) && ctr(ready.id, 'Tokens') === 5);
    await A.emit({ type: 'move', seat: 0, card: { key: '0:504', name: 'Goblin' }, cards: [{ key: '0:504', name: 'Goblin' }, { key: '0:505', name: 'Goblin' }], from: 'battlefield', to: 'graveyard', fromSeat: 0, toSeat: 0, text: 'two die', weight: 2 });
    check('…two of the stack die: it counts three; the token with its own card is untouched', ctr(ready.id, 'Tokens') === 3 && room.objects[own] && goblins(0).length === 3);
    // the attack: a stack is one choice, with how many
    const B = Q.person;
    let ret = null;
    const atk = [0, 1, 2, 3, 4, 5].map(i => ({ key: '1:' + (500 + i), name: 'Goblin', seat: 1, zone: 'battlefield', power: 1, toughness: 1 }));
    await A.emit({ type: 'token', seat: 1, cards: atk.map(a => gob(1, +a.key.split(':')[1] - 500, { text: 'Haste' })), text: 'create 6 Goblin', weight: 2 });
    const mine = A.stackOf.get('1:500');
    check('hasty tokens: one card, never summoning sick', goblins(1).length === 1 && ctr(mine, 'Summoning sick') === 0 && ctr(mine, 'Tokens') === 6);
    let p = A.ask({ kind: 'attackers', attackers: atk.concat([{ key: '1:200', name: 'Grizzly Bears', seat: 1, zone: 'battlefield', ext: Q.bears.id }]), defenders: [{ key: 'player:0', kind: 'player', seat: 0, name: 'Bot 0', life: 40 }, { key: 'player:2', kind: 'player', seat: 2, name: 'Bot 2', life: 40 }], suggested: [{ card: '1:502', target: 'player:0' }], text: 'Declare attackers', default: { attacks: [] } }).then(r => { ret = r; });
    let w = await nextWait(Q.engine, 'attackers');
    const opt = w && w.attackers.find(o => o.id === mine);
    check('attackers: the stack is one choice with its count (its tokens not listed one by one)', w.attackers.length === 2 && opt && opt.key === 'stack:' + mine && opt.count === 6 && JSON.stringify(w.hint) === JSON.stringify(['stack:' + mine]), w && w.attackers);
    act(B, { kind: 'reply', id: w.id, answer: { attacks: [{ card: 'stack:' + mine, target: 'player:0', count: 4 }, { card: 'stack:' + mine, target: 'player:2', count: 5 }, { card: '1:200', target: 'player:2' }] } });
    await until(() => ret, 2000); await p;
    check('…"4 at Bot 0, the rest at Bot 2": that many of its tokens, each once', ret && JSON.stringify(ret.attacks) === JSON.stringify([...['1:500', '1:501', '1:502', '1:503'].map(card => ({ card, target: 'player:0' })), ...['1:504', '1:505'].map(card => ({ card, target: 'player:2' })), { card: '1:200', target: 'player:2' }]), ret);
    await A.emit({ type: 'attack', seat: 1, attackers: atk.map(a => ({ card: { key: a.key, name: 'Goblin' }, defender: 0, target: { kind: 'player', seat: 0, key: 'player:0', name: 'Bot 0' } })), text: 'attack', weight: 3 });
    await until(() => room.shows.some(s => s.combat && s.combat.attackers.some(a => a.id === mine)), 2000); const shown = room.shows.filter(s => s.combat).pop();
    check('…the combat shown: the stack attacks as its one card', shown && shown.combat.attackers.length === 1 && shown.combat.attackers[0].id === mine, shown);
    // blocks: Bot 0's stack of three attacks; the person blocks with two of their stack
    ret = null;
    // (Bot 0's tapped stack: 0:500, 0:501; untapped: 0:502, 0:506, 0:507)
    const att3 = ['0:502', '0:506', '0:507'].map(k => ({ key: k, name: 'Goblin', seat: 0, zone: 'battlefield', from: 0, target: { kind: 'player', seat: 1 }, menace: false }));
    p = A.ask({ kind: 'blocks', source: 0, attackers: att3, blockers: atk.slice(0, 3).map(a => Object.assign({}, a)), legal: Object.fromEntries(att3.map(a => [a.key, ['1:500', '1:501', '1:502']])), why: {}, menace: [], suggested: [], text: 'Declare blockers', default: { blocks: [] } }).then(r => { ret = r; });
    w = await nextWait(Q.engine, 'blocks');
    const ga = 'stack:' + ready.id, gb = 'stack:' + mine;
    check('blocks: a stack of attackers and a stack of blockers, one choice each, the legal matrix between them', w.attackers.length === 1 && w.attackers[0].key === ga && w.attackers[0].count === 3 && w.blockers.length === 1 && w.blockers[0].key === gb && w.blockers[0].count === 3 && JSON.stringify(w.legal) === JSON.stringify({ [ga]: [gb] }) && w.aims[ga] === 'player:1', w);
    act(B, { kind: 'reply', id: w.id, answer: { blocks: [{ attacker: ga, blocker: gb, count: 2 }] } });
    await until(() => ret, 2000); await p;
    check('…"two of mine block that stack": one blocker each on two of its tokens', ret && JSON.stringify(ret.blocks) === JSON.stringify([{ attacker: '0:502', blockers: ['1:500'] }, { attacker: '0:506', blockers: ['1:501'] }]), ret);
    // menace: blockers on a stack go two to a token
    ret = null;
    p = A.ask({ kind: 'blocks', source: 0, attackers: att3.map(a => Object.assign({}, a, { menace: true })), blockers: atk.slice(0, 5), legal: Object.fromEntries(att3.map(a => [a.key, atk.slice(0, 5).map(x => x.key)])), why: {}, menace: att3.map(a => a.key), suggested: [], text: 'Declare blockers', default: { blocks: [] } }).then(r => { ret = r; });
    w = await nextWait(Q.engine, 'blocks');
    check('…menace on a stack: said once, for the stack', JSON.stringify(w.menace) === JSON.stringify([ga]), w.menace);
    act(B, { kind: 'reply', id: w.id, answer: { blocks: [{ attacker: ga, blocker: gb, count: 5 }] } });
    await until(() => ret, 2000); await p;
    check('…five blockers on a stack with menace: two and three, never one alone', ret && JSON.stringify(ret.blocks) === JSON.stringify([{ attacker: '0:502', blockers: ['1:500', '1:501'] }, { attacker: '0:506', blockers: ['1:502', '1:503', '1:504'] }]), ret);
    // a block between stacks, as the engine declares it: each token in it a card of its own until combat ends (one stack card
    // with two arrows looked like one Goblin blocking two attackers and living)
    await A.emit({ type: 'attack', seat: 0, attackers: att3.map(a => ({ card: { key: a.key, name: 'Goblin' }, defender: 1, target: { kind: 'player', seat: 1, key: 'player:1', name: 'Bot 1' } })), text: 'attack', weight: 3 });
    await A.emit({ type: 'blocks', seat: 1, blocks: [{ attacker: { key: '0:502', name: 'Goblin' }, blockers: [{ key: '1:500', name: 'Goblin' }] }, { attacker: { key: '0:506', name: 'Goblin' }, blockers: [{ key: '1:501', name: 'Goblin' }] }], text: 'blocks', weight: 2 });
    const solo = ['1:500', '1:501', '0:502', '0:506'];
    check('…blocks between stacks: each blocker and each blocked attacker a card of its own; the unblocked one stays in its stack', solo.every(k => !A.stackOf.has(k) && A.ids.get(k) && room.objects[A.ids.get(k)]) && new Set(solo.map(k => A.ids.get(k))).size === 4 && A.stackOf.has('0:507') && A.stackOf.has('1:502'), [...A.stackOf.keys()]);
    await A.emit({ type: 'step', seat: 0, step: 'main2', text: 'second main phase', weight: 1 });
    check('…combat over: back in their stacks', solo.every(k => A.stackOf.has(k)), [...A.stackOf.keys()]);
    // fewer than three left: each a card of its own again
    await A.emit({ type: 'move', seat: 0, card: { key: '0:502', name: 'Goblin' }, cards: ['0:502', '0:506'].map(key => ({ key, name: 'Goblin' })), from: 'battlefield', to: 'graveyard', fromSeat: 0, toSeat: 0, text: 'two die', weight: 2 });
    check('…fewer than three plain ones untapped left: the stacks stay while there are three or more in all', !!A.stackOf.get('0:507') && A.stackOf.get('0:500'), [...A.stackOf]);
    await A.emit({ type: 'move', seat: 0, card: { key: '0:500', name: 'Goblin' }, cards: ['0:500', '0:507'].map(key => ({ key, name: 'Goblin' })), from: 'battlefield', to: 'exile', fromSeat: 0, toSeat: 0, text: 'two exiled', weight: 2 });
    const left = goblins(0);
    check('…two plain ones left: cards of their own again (tapped as it was), no stack', ![...A.stackOf.keys()].some(k => k.startsWith('0:')) && left.length === 2 && A.ids.get('0:501') && room.objects[A.ids.get('0:501')].tapped && A.ids.get('0:503') === own, left.map(o => [o.id, o.tapped]));
    Q.A.stop();
  }

  console.log('table client: reconnect and the end of a playtest');
  {
    const room = new FakeRoom(), WS = fakeWs(room);
    const c = new TableClient({ url: 'ws://fake', key: 'k', name: 'Bot', seat: 1, WebSocket: WS, reconnects: 2 });
    await c.connect();
    const events = [];
    c.listen(m => { if (m.t && m.t[0] === '_') events.push(m.t); });
    const first = c.ws;
    first.readyState = 3; room.sockets.delete(first); first.onclose({ code: 1006 });
    await until(() => events.includes('_reconnected'), 3000);
    check('a dropped socket comes back with its resume token', events.includes('_reconnected') && room.intents.filter(i => i.t === 'hello').length === 2 && room.intents.filter(i => i.t === 'hello')[1].resumeToken === 'rt-' + first.pid, room.intents.filter(i => i.t === 'hello'));
    c.ws.readyState = 3; c.ws.onclose({ code: 4410, reason: 'The playtest is over' });
    await sleep(50);
    check('close code 4410 ends it: no reconnect, an _over event', events.includes('_over') && c.closed && room.intents.filter(i => i.t === 'hello').length === 2);
  }

  // ── endpoints ──────────────────────────────────────────────────────────────
  console.log('endpoints: /api/playtest');
  {
    const decks = {
      'd-own': { id: 'd-own', name: 'Goblins', format: 'commander', commander: 'Krenko, Mob Boss', cards: [], shareToken: 'tok123', linkOff: false, account: 7 },
      'd-nocmd': { id: 'd-nocmd', name: 'No commander', format: 'commander', commander: null, cards: [], shareToken: 'x', linkOff: false, account: 7 },
      'd-modern': { id: 'd-modern', name: 'Modern', format: 'modern', commander: null, cards: [], shareToken: 'x', linkOff: false, account: 7 },
      'd-off': { id: 'd-off', name: 'Link off', format: 'commander', commander: 'Krenko, Mob Boss', cards: [], shareToken: null, linkOff: true, account: 7 },
    };
    const snapOk = { name: 'Goblins', commander: 'Krenko, Mob Boss', cards: [{ name: 'Krenko, Mob Boss', qty: 1, commander: true, row: { type_line: 'Legendary Creature' }, ir: {} }, ...[...Array(99)].map((_, i) => ({ name: 'C' + i, qty: 1, row: { type_line: i < 60 ? 'Creature' : 'Basic Land' }, ir: {} }))] };
    const env = { TABLETOP_URL: 'http://table.test', PLAYTEST_SECRET: 'sixteen-chars-or-more' };
    const started = [];
    const manager = { hasRoom: () => true, start: async o => { started.push(o); return { url: 'http://table.test/?room=ABC' }; } };
    const app = express();
    app.use(express.json());
    const requireAuth = (req, res, next) => { const a = req.get('x-account'); if (!a) return res.status(401).json({ error: 'Sign in' }); req.accountId = +a; next(); };
    const db = () => ({ query: async () => [[{ display_name: 'Ana' }]] });
    app.use('/api/playtest', playtestRouter({
      db, requireAuth, baseUrl: () => 'https://archive.test', manager, env,
      load: async (_db, account, id) => (decks[id] && decks[id].account === account ? decks[id] : null),
      snapshot: async () => snapOk,
      choose: async (_db, _a, _d, _h, _s, opts) => { chose.push(opts); return [1, 2, 3].slice(0, Math.min(poolSize, (opts && opts.count) || 3)).map(i => ({ commander: 'Opp ' + i + ', The Test', origin: i === 1 ? 'own' : 'house', cards: [], bracket: opts && opts.bracket })); },
      check: async (_db, a) => { checked.push(a); return deckCheck; },
      poolCount: async () => ({ total: poolSize, house: poolSize, own: 0 }),
      gameChangers: async () => { if (gcFail) throw new Error('scryfall down'); return ['Sol Ring', 'rhystic study']; },
      // this harness posts many starts for one account: roomy budgets (the real limits are tested below)
      limits: { start: { max: 1000, windowMs: 60000 }, check: { max: 1000, windowMs: 60000 } }, isCached: async () => false,
    }));
    const chose = [], checked = [];
    let gcFail = false, poolSize = 3, deckCheck = { ok: true, problems: [], cached: true, ms: 1 };
    const server = http.createServer(app);
    await new Promise(r => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}/api/playtest`;
    const post = async (body, account) => { const r = await fetch(base + '/start', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, account ? { 'x-account': String(account) } : {}), body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };

    let s = await (await fetch(base + '/status')).json();
    check('status: on when TABLETOP_URL and a 16+ character PLAYTEST_SECRET are set', s.enabled === true);
    let r = await post({ deckId: 'd-own' });
    check('start: signed out → 401', r.status === 401);
    r = await post({ deckId: 'd-own' }, 8);
    check('start: someone else\'s deck → 404 (another user\'s decks are never loaded for you)', r.status === 404 && started.length === 0);
    r = await post({}, 7);
    check('start: no deck → 400', r.status === 400);
    r = await post({ deckId: 'd-modern' }, 7);
    check('start: not a Commander deck → 422 with a plain reason', r.status === 422 && /Commander/.test(r.body.error));
    r = await post({ deckId: 'd-nocmd' }, 7);
    check('start: no commander → 422 saying so', r.status === 422 && /commander/i.test(r.body.error) && r.body.reason === 'deck');
    r = await post({ deckId: 'd-off' }, 7);
    check('start: share link switched off → 409 saying how to fix it', r.status === 409 && /Share/.test(r.body.error));
    r = await post({ deckId: 'd-own' }, 7);
    check('start: the owner gets the table\'s URL and the opponents', r.status === 200 && r.body.url === 'http://table.test/?room=ABC' && r.body.opponents.length === 3 && r.body.opponents[0].yours === true, r.body);
    const o = started[0] || {};
    check('…the session gets the deck link, the account and the tabletop config', o.accountId === 7 && o.deckLink === 'https://archive.test/d/tok123' && o.tabletopUrl === 'http://table.test' && o.secret === env.PLAYTEST_SECRET && o.humanName === 'Ana', o);
    check('…three opponents of any bracket by default; no Game Changer list fetched for that', chose[0] && chose[0].count === 3 && chose[0].bracket === null && chose[0].gameChangers === null, chose[0]);
    for (const bad of [{ opponents: 0 }, { opponents: 4 }, { opponents: 'two' }, { bracket: 5 }, { bracket: 0 }, { bracket: 2.5 }]) {
      r = await post(Object.assign({ deckId: 'd-own' }, bad), 7);
      check(`start: ${JSON.stringify(bad)} → 400 with a plain reason`, r.status === 400 && /opponent|bracket/i.test(r.body.error), r);
    }
    r = await post({ deckId: 'd-own', opponents: 1, bracket: 3 }, 7);
    const last = chose[chose.length - 1];
    check('start: one opponent at bracket 3 → chosen with that count and bracket and the Game Changers (lower case); the session gets one deck; the reply carries the bracket',
      r.status === 200 && last.count === 1 && last.bracket === 3 && last.gameChangers.has('sol ring') && last.gameChangers.has('rhystic study') && started[started.length - 1].opponents.length === 1 && r.body.opponents.length === 1 && r.body.opponents[0].bracket === 3, { r: r.body, last });
    gcFail = true;
    r = await post({ deckId: 'd-own', opponents: 2, bracket: 4 }, 7);
    check('…the Game Changer list unavailable: the game still starts (no list handed on)', r.status === 200 && r.body.opponents.length === 2 && chose[chose.length - 1].gameChangers === null, r.body);
    gcFail = false;
    // the deck check is on request only (the deck menu): a start never runs it, and never refuses a deck for its cards
    check('start: no deck check is run to start a table', checked.length === 0, checked.length);
    deckCheck = { ok: false, cached: false, ms: 5, problems: [{ card: 'Nonesuch', reasons: ['no card data yet'] }, { card: 'Frobnicator', reasons: ["the engine can't yet do: When this creature enters, frobnicate target creature."] }] };
    const before = started.length;
    r = await post({ deckId: 'd-own' }, 7);
    check('start: a deck the check would refuse still starts (a table is made, no "cards" refusal)', r.status === 200 && r.body.reason === undefined && started.length === before + 1 && checked.length === 0, r.body);
    const ck = await fetch(base + '/check', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-account': '7' }, body: JSON.stringify({ deckId: 'd-own', force: true }) }).then(x => x.json());
    check('check (the deck menu): the same list, without starting a table; force is passed on', ck.ok === false && ck.problems.length === 2 && checked[checked.length - 1].force === true && started.length === before + 1, ck);
    deckCheck = { ok: true, problems: [], cached: true, ms: 1 };
    // the judged pool: fewer approved opponents than asked → fewer AI seats, said; none → refused
    poolSize = 1;
    r = await post({ deckId: 'd-own', opponents: 3 }, 7);
    check('start: only one approved opponent → a table with one AI player, and the reply says why', r.status === 200 && r.body.opponents.length === 1 && /Only one approved opponent deck is available, so your table has one AI player/.test(r.body.note || ''), r.body);
    poolSize = 0;
    r = await post({ deckId: 'd-own' }, 7);
    check('start: no approved opponent at all → refused with a plain message, no table', r.status === 503 && r.body.reason === 'pool' && /No opponent decks have been checked and approved/.test(r.body.error), r.body);
    const pc = await fetch(base + '/pool?deckId=d-own', { headers: { 'x-account': '7' } }).then(x => x.json());
    check('pool: how many approved opponents there are, for the setup dialog', pc.total === 0, pc);
    poolSize = 3;
    manager.hasRoom = () => false;
    r = await post({ deckId: 'd-own' }, 7);
    check('start: every table in use → 503', r.status === 503);
    manager.hasRoom = () => true;
    manager.start = async () => { throw new Error('the tabletop refused the table (500)'); };
    r = await post({ deckId: 'd-own' }, 7);
    check('start: the tabletop failing → 502, and the server stays up', r.status === 502 && (await fetch(base + '/status')).ok);
    delete env.PLAYTEST_SECRET;
    s = await (await fetch(base + '/status')).json();
    r = await post({ deckId: 'd-own' }, 7);
    check('feature off (no PLAYTEST_SECRET): status says so and start is 404', s.enabled === false && r.status === 404);
    env.PLAYTEST_SECRET = 'short';
    check('…a secret under 16 characters counts as off', playtestConfig(env).enabled === false);
    server.close();
  }

  // ── rate limits: per account; the reads and a cached verdict are free ─────
  console.log('endpoints: rate limits');
  {
    const deck = { id: 'd-own', name: 'Goblins', format: 'commander', commander: 'Krenko, Mob Boss', cards: [], shareToken: 'tok123', linkOff: false, account: 7 };
    const snapOk = { name: 'Goblins', commander: 'Krenko, Mob Boss', cards: [{ name: 'Krenko, Mob Boss', qty: 1, commander: true, row: { type_line: 'Legendary Creature' }, ir: {} }, ...[...Array(99)].map((_, i) => ({ name: 'C' + i, qty: 1, row: { type_line: i < 60 ? 'Creature' : 'Basic Land' }, ir: {} }))] };
    const env = { TABLETOP_URL: 'http://table.test', PLAYTEST_SECRET: 'sixteen-chars-or-more' };
    const stored = new Set(); let runs = 0;
    const app = express();
    app.use(express.json());
    const requireAuth = (req, res, next) => { const a = req.get('x-account'); if (!a) return res.status(401).json({ error: 'Sign in' }); req.accountId = +a; next(); };
    app.use('/api/playtest', playtestRouter({ // the real default limits
      db: () => ({ query: async () => [[{ display_name: 'Ana' }]] }), requireAuth, baseUrl: () => 'https://archive.test', env,
      manager: { hasRoom: () => true, start: async () => ({ url: 'http://table.test/?room=ABC' }) },
      load: async (_db, account, id) => (id === 'd-own' ? Object.assign({}, deck, { account }) : null),
      snapshot: async () => snapOk,
      choose: async () => [1, 2, 3].map(i => ({ commander: 'Opp ' + i + ', The Test', origin: 'house', cards: [] })),
      poolCount: async () => ({ total: 3, house: 3, own: 0 }),
      // a verdict is stored per account and deck version once it has run (as the real check does)
      isCached: async (_db, a) => stored.has(a),
      check: async (_db, { accountId, force }) => { const was = !force && stored.has(accountId); if (!was) runs++; stored.add(accountId); return { ok: true, problems: [], cached: was, ms: 1 }; },
    }));
    const server = http.createServer(app);
    await new Promise(r => server.listen(0, r));
    const base = `http://127.0.0.1:${server.address().port}/api/playtest`;
    const H = a => ({ 'Content-Type': 'application/json', 'x-account': String(a) });
    const get = (p, a) => fetch(base + p, { headers: H(a) }).then(async x => ({ status: x.status, body: await x.json().catch(() => null) }));
    const post = (p, body, a) => fetch(base + p, { method: 'POST', headers: H(a), body: JSON.stringify(body) }).then(async x => ({ status: x.status, body: await x.json().catch(() => null), retry: x.headers.get('retry-after') }));
    // the owner's case: open the setup (status, pool, the deck check) and start, three times in a minute
    const seen = [];
    for (let i = 0; i < 3; i++) {
      seen.push((await get('/status', 21)).status, (await get('/pool?deckId=d-own', 21)).status);
      seen.push((await post('/check', { deckId: 'd-own' }, 21)).status, (await post('/start', { deckId: 'd-own' }, 21)).status);
    }
    check('opening the setup and starting three times in a minute: no limit hit (every reply 200)', seen.length === 12 && seen.every(x => x === 200), seen);
    check('…the deck check ran once; the rest read the stored verdict', runs === 1, runs);
    // the reads never count
    const reads = [];
    for (let i = 0; i < 40; i++) reads.push((await get(i % 2 ? '/status' : '/pool?deckId=d-own', 22)).status);
    check('the reads (status, pool) never count: 40 in a row, all 200', reads.every(x => x === 200), reads);
    // a cached check is free, however often
    const cachedRuns = [];
    for (let i = 0; i < 30; i++) cachedRuns.push((await post('/check', { deckId: 'd-own' }, 21)).status);
    check('a stored verdict is free: 30 checks of the same deck version, all 200', cachedRuns.every(x => x === 200), cachedRuns);
    // starts: 6 a minute, then 429 marked as a limit (not a deck problem), with Retry-After
    let st = [];
    for (let i = 0; i < 7; i++) st.push(await post('/start', { deckId: 'd-own' }, 23));
    const last = st[6];
    check('start: six tables a minute per account; the seventh → 429 with reason "rate", a plain wait message and Retry-After', st.slice(0, 6).every(x => x.status === 200) && last.status === 429 && last.body.reason === 'rate' && /Wait a minute/.test(last.body.error) && last.retry === '60', st.map(x => x.status));
    check('…another account is not held up by it', (await post('/start', { deckId: 'd-own' }, 24)).status === 200);
    // fresh checks: 20 a minute, then 429 marked as a limit
    st = [];
    for (let i = 0; i < 21; i++) st.push(await post('/check', { deckId: 'd-own', force: true }, 25));
    check('check: twenty fresh checks a minute; the next → 429 with reason "rate" (never a deck verdict)', st.slice(0, 20).every(x => x.status === 200) && st[20].status === 429 && st[20].body.reason === 'rate' && st[20].body.problems === undefined, st.map(x => x.status));
    server.close();
  }

  console.log('sessions: one per account, a cap overall');
  {
    const m = new SessionManager({ max: 2, log: () => {} });
    const { Session } = require('../lib/playtest/session');
    const orig = Session.prototype.start;
    Session.prototype.start = async function () { this.state = 'waiting'; return 'http://t/?room=' + this.id; };
    try {
      const base = { tabletopUrl: 'http://t', secret: 's', human: {}, opponents: [], seed: 1 };
      const a1 = await m.start(Object.assign({ id: 'a1', accountId: 1 }, base));
      await m.start(Object.assign({ id: 'b1', accountId: 2 }, base));
      check('two accounts, two sessions', m.size === 2);
      let busy = null;
      try { await m.start(Object.assign({ id: 'c1', accountId: 3 }, base)); } catch (e) { busy = e.code; }
      check('a third account over the cap is refused (busy)', busy === 'busy' && m.size === 2);
      const a2 = await m.start(Object.assign({ id: 'a2', accountId: 1 }, base));
      check('the same account again replaces its old session (ended)', a1.session.ended && !a2.session.ended && m.size === 2 && m.get(1) === a2.session);
      m.stopAll();
      check('stopAll ends every session', m.size === 0);
    } finally { Session.prototype.start = orig; }
  }

  console.log('sessions: one to three opponents');
  {
    const { Session } = require('../lib/playtest/session');
    for (const n of [1, 2, 3]) {
      let body = null;
      const opponents = [...Array(n)].map((_, i) => ({ commander: 'Opp ' + i, cards: [] }));
      const shapes = [];
      for (let seed = 1; seed <= 6; seed++) {
        const s = new Session({ id: 'n' + n, accountId: 1, seed, opponents, tabletopUrl: 'http://t', secret: 's',
          fetch: async (url, init) => { body = JSON.parse(init.body); return { ok: false, status: 500 }; } });
        await s.start().catch(() => null);
        const eng = [...Array(n + 1).keys()];
        shapes.push({ seats: body.seatCount, h: s.h, tabs: eng.map(e => s.tabOf(e)).sort().join(','), back: eng.every(e => s.engOf(s.tabOf(e)) === e), mine: s.tabOf(s.h) });
      }
      check(`${n} opponent${n > 1 ? 's' : ''}: a ${n + 1}-seat table; the person never first, at table seat 0; engine and table seats map one to one`,
        shapes.every(x => x.seats === n + 1 && x.h >= 1 && x.h <= n && x.tabs === [...Array(n + 1).keys()].join(',') && x.back && x.mine === 0), shapes);
    }
  }

  console.log('sessions: the lite table, and the roll for who goes first');
  {
    const { Session } = require('../lib/playtest/session');
    let body = null;
    const mk = o => new Session(Object.assign({ id: 'r', accountId: 1, seed: 5, tabletopUrl: 'http://t', secret: 's', paceScale: 0.01,
      opponents: ['A', 'B', 'C'].map(c => ({ commander: c + ', the Opponent', cards: [] })),
      fetch: async (url, init) => { body = JSON.parse(init.body); return { ok: false, status: 500 }; } }, o));
    await mk({}).start().catch(() => null);
    check('the table asked for is the lite one (shown inside the archive page), its shape left to the tabletop', body.lite === true && body.tableShape === undefined && body.seatCount === 4, body);
    await mk({ lite: false }).start().catch(() => null);
    check('lite: false asks for the full long table', body.lite === undefined && body.tableShape === 'long', body);
    check('no roll without the lite table or the seats\' places', !mk({}).rolls() && !Object.assign(mk({ lite: false }), { frames: [] }).rolls());

    // a table of four on a stub: seat t's die shows rolls[round][t] once the person throws
    const play = async (rolls, frames) => {
      const s = mk({});
      s.frames = frames || [0, 1, 2, 3].map(k => ({ x: 0, z: 0, facing: k * Math.PI / 2 }));
      const objs = {}, said = [], waits = [], spawned = [], waiters = [];
      let n = 0, round = 0;
      const obs = {
        view: { objects: objs }, objects: () => Object.values(objs),
        send(m) {
          if (m.t === 'die.spawn') { const id = 'die' + (++n); objs[id] = { id, kind: 'die', sides: m.sides, value: 1, rollSeq: 0, color: m.color, x: m.x, z: m.z }; spawned.push(objs[id]); }
          else if (m.t === 'obj.remove') for (const id of m.ids) delete objs[id];
          else if (m.t === 'playtest.say') said.push(m.text);
          return true;
        },
        sync: async () => true,
        on: () => new Promise(r => waiters.push(r)),
      };
      s.ctl = { send(m) {
        const w = m.m.state.wait; waits.push(w);
        if (!w) return;
        const mine = rolls[round++];
        setTimeout(() => { for (const id of w.dice) { const t = spawned.findIndex(d => d.id === id); objs[id].value = mine[t]; objs[id].rollSeq++; } for (const r of waiters.splice(0)) r({ t: 'patch' }); }, 5);
      } };
      // engine seats before the roll: the bots as start() seats them
      const eng = [0, 1, 2, 3].filter(e => e !== s.h);
      eng.forEach((e, k) => s.bots.set(e, { seat: s.tabOf(e), snap: s.o.opponents[k] }));
      const chairs = new Map([...s.bots.values()].map(b => [b.seat, b.snap.commander]));
      await s.rollForFirst(obs, t => said.push(t));
      for (const t of s.timers) clearTimeout(t);
      return { s, said, waits, spawned, objs, chairs };
    };
    {
      const { s, said, waits, spawned, objs, chairs } = await play([[4, 17, 9, 2]]);
      check('a d20 for every seat, in its colour, each a little toward its player from the middle', spawned.length === 4 && spawned.every(d => d.sides === 20) && new Set(spawned.map(d => d.color)).size === 4 && Math.abs(spawned[0].z - 0.16) < 1e-9 && Math.abs(spawned[1].x - 0.16) < 1e-9, spawned);
      {
        // four players sit two facing two (a long table): the two of a row face the same way, so each die goes
        // toward its player's own place
        const long = [{ x: -0.5, z: 0.6, facing: 0 }, { x: 0.5, z: 0.6, facing: 0 }, { x: 0.5, z: -0.6, facing: Math.PI }, { x: -0.5, z: -0.6, facing: Math.PI }];
        const r = await play([[4, 17, 9, 2]], long);
        const at = r.spawned.map(d => `${Math.sign(d.x)},${Math.sign(d.z)}`);
        check('two facing two: every die lies toward its own player, none on another', at.join(' ') === '-1,1 1,1 1,-1 -1,-1' && r.spawned.every(d => Math.abs(Math.hypot(d.x, d.z) - 0.16) < 1e-9), r.spawned);
      }
      check('the person is asked to roll them all, and the question closes', waits.length === 2 && waits[0].kind === 'roll' && waits[0].dice.length === 4 && waits[1] === null, waits);
      check('highest goes first: table seat 1 becomes the engine\'s seat 0, the person follows the turn round', s.h === 1 && s.engOf(1) === 0 && s.tabOf(s.h) === 0 && /A goes first|B goes first|C goes first/.test(said.join(' ')) && /You 4/.test(said.join(' ')), { h: s.h, said });
      check('the AI players keep their chairs, and the decks are handed to the engine in its seat order', [...s.bots].every(([e, b]) => s.tabOf(e) === b.seat && chairs.get(b.seat) === b.snap.commander) && [0, 1, 2, 3].filter(e => e !== s.h).every((e, k) => s.o.opponents[k] === s.bots.get(e).snap), [...s.bots.keys()]);
      check('the dice are cleared away', Object.keys(objs).length === 0, objs);
    }
    {
      const { s, said, waits } = await play([[12, 3, 12, 5], [15, 0, 6, 0]]);
      check('a tie for highest is rolled again by those tied only; the person can win and go first', waits.filter(Boolean).length === 2 && waits.filter(Boolean)[1].dice.length === 2 && s.h === 0 && s.engOf(0) === 0 && /You go first/.test(said.join(' ')), { h: s.h, said, waits });
    }
  }

  // ── the not-read list is handed on once per game, however it ends ──
  {
    const { Session, recordUnread } = require('../lib/playtest/session');
    const rows = [{ oracle_id: 'x', name: 'Odd Card', text: 'Do something odd.', reason: 'no IR', count: 2 }];
    const lines = [];
    check('recordUnread logs a count of the rows', recordUnread(rows, l => lines.push(l)) === 1 && /1 card effects \(2 times\)/.test(lines[0]), lines);
    const s = new Session({ id: 'u1', accountId: 9, seed: 1, opponents: [], log: l => lines.push(l) });
    s.live = { unread: () => rows, stop() {} };
    s.fail(Object.assign(new Error('boom'), { unread: rows }));
    s.end('test');
    check('a failed game records its not-read list once (fail, then end)', lines.filter(l => /not read:/.test(l)).length === 2, lines);
    // stored for the sim work queue: lib/sim-unread.js with source 'playtest' (a fake db: the SQL it is sent)
    const { simUnreadStore } = require('../lib/playtest/session');
    const sent = [];
    const store = simUnreadStore({ query: async (sql, vals) => { sent.push({ sql, vals }); return [[]]; } });
    recordUnread(rows.concat([{ oracle_id: null, name: 'Odd Card', text: 'x', reason: 'no IR', count: 1 }, { name: '', reason: 'nameless' }]), null, store);
    await until(() => sent.length > 0, 2000);
    const up = sent.find(q => /sim-unread:upsert/.test(q.sql));
    check('the not-read list is stored in sim_unread_effects with source "playtest", rows merged, no user or deck in it', !!up && up.vals.includes('playtest') && up.vals.filter(v => v === 'Odd Card').length === 1 && up.vals.includes(3), up && up.vals);
  }

  console.log('engine log');
  {
    const fs = require('fs'), os = require('os'), path = require('path');
    const { Session } = require('../lib/playtest/session');
    const { GameLog } = require('../lib/playtest/game-log');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ptlog-'));
    const s = new Session({ id: 'g1', accountId: 3, seed: 42, logDir: dir, human: { commander: 'Ms. Bumbleflower', name: 'Bumble' }, opponents: [{ commander: 'Vren, the Relentless' }, { commander: 'Ingris Stingerquill' }, { commander: 'Helga, Skittish Seer' }], log: () => {} });
    s.code = 'ABC123';
    const seen = [];
    s.adapter = { emit: op => seen.push(op.type), ask: async () => ({ choose: ['0:5'] }), inward: () => true };
    s.openGameLog();
    s.adapter.emit({ type: 'move', seat: 0, card: { name: 'Spore Frog' }, from: 'stack', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Spore Frog resolves' });
    s.adapter.emit({ type: 'say', seat: 0, text: 'You: Spore Frog dies: its toughness is 0 (M.O.D.O.K.)' });
    s.adapter.emit({ type: 'token', seat: 1, cards: [{ name: 'Rat', pt: '1/1', from: 'Vren, the Relentless' }], text: 'Vren creates Rat token 1/1' });
    await s.adapter.ask({ kind: 'choose', what: 'sacrifice', text: "Rankle and Torbran (Ingris Stingerquill's): sacrifice a creature", options: [{ key: '0:5', name: 'Spore Frog' }], default: { choose: ['0:5'] } });
    s.adapter.inward({ type: 'cast', card: { name: 'Riot Control' } });
    s.end('test');
    const files = fs.readdirSync(dir), text = files.length ? fs.readFileSync(path.join(dir, files[0]), 'utf8') : '';
    check('each game writes one engine log, named by the table code, with the seed and seats first', files.length === 1 && /-ABC123\.log$/.test(files[0]) && /# seed: 42/.test(text) && /Vren, the Relentless/.test(text), files);
    check('…every op (and the op still reaches the table), each question with its answer, the person\'s plays, how it ended',
      seen.join() === 'move,say,token' && /Spore Frog: stack → battlefield/.test(text) && /toughness is 0 \(M\.O\.D\.O\.K\.\)/.test(text) && /Rat 1\/1 from Vren/.test(text)
      && /\? choose\/sacrifice: Rankle and Torbran/.test(text) && /→ \{"choose":\["0:5"\]\}/.test(text) && /person .*Riot Control/.test(text) && /ended: test/.test(text), text);
    // prodlogs (6M9MC5 stopped with a question open; the log showed nothing, since a question was written only once answered)
    {
      const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ptlog-'));
      const s2 = new Session({ id: 'g2', accountId: 3, seed: 7, logDir: d2, human: { commander: 'Tymna the Weaver', name: 'T' }, opponents: [{ commander: 'Volo, Guide to Monsters' }, { commander: 'Talrand, Sky Summoner' }, { commander: 'Satya, Aetherflux Genius' }] });
      s2.code = 'WAIT01';
      s2.adapter = { emit: () => {}, ask: () => new Promise(() => {}), inward: () => true };
      s2.openGameLog();
      s2.adapter.emit({ type: 'move', seat: 1, card: { name: 'Mountain' }, from: 'hand', to: 'battlefield', fromSeat: 1, toSeat: 1, tapped: true, text: 'Talrand plays Mountain' });
      s2.adapter.ask({ kind: 'priority', text: 'Your upkeep. You have priority.', legal: [{ label: 'Cast Stroke of Midnight' }], default: { type: 'pass' } });
      s2.closeGameLog('test');
      const t2 = fs.readFileSync(path.join(d2, fs.readdirSync(d2)[0]), 'utf8');
      check('a question still waiting for its answer is in the log', /\? priority: Your upkeep\. You have priority\. \| can: Cast Stroke of Midnight/.test(t2) && !/^\s*[\d.]+\s+→/m.test(t2), t2);
      check('a permanent that enters tapped says so (an AI land tapped for mana the turn it is played has no tap line)', /Mountain: hand → battlefield \(tapped\)\]/.test(t2), t2);
      fs.rmSync(d2, { recursive: true, force: true });
    }
    {
      const { execFileSync } = require('child_process');
      const v = execFileSync(process.execPath, ['-e', "process.stdout.write(String(require('./lib/playtest/session').engineVersion()))"], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { GIT_DIR: '/nonexistent-git-dir', GIT_COMMIT: '0e76c9b9041bbedde413438f687fd084562c7cf5' }) }).toString();
      check('with no git checkout (the prod image), the engine version is the build\'s GIT_COMMIT, not "unknown"', v === '0e76c9b90', v);
    }
    for (let i = 0; i < 5; i++) new GameLog(dir, 'K' + i, {}, { keep: 3 }).close();
    check('only the newest logs are kept', fs.readdirSync(dir).length === 3, fs.readdirSync(dir));
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log('token pictures');
  {
    const { tokenFace, tokenTextHint } = require('../lib/playtest/session');
    check("a token's rules text becomes an oracle search hint without its subject", tokenTextHint('This token gets +1/+1 for each other Rat you control.') === '+1/+1 for each other Rat you control' && tokenTextHint('') === '');
    const asked = [];
    const results = {
      rat: [{ name: 'Rat', typeLine: 'Token Creature — Rat', imageUrl: 'https://x/vren-rat.jpg' }],
      treasure: [{ name: 'Dinosaur // Treasure', typeLine: 'Token Creature — Dinosaur // Token Artifact — Treasure', imageUrl: 'https://x/dino.jpg' },
        { name: 'Treasure', typeLine: 'Token Artifact — Treasure', imageUrl: 'https://x/treasure.jpg' }],
    };
    const realFetch = global.fetch;
    global.fetch = async url => { const q = decodeURIComponent(/q=([^&]*)/.exec(url)[1]); asked.push(q); return { ok: true, json: async () => ({ cards: /Rat/.test(q) ? (/o:"/.test(q) ? results.rat : []) : results.treasure }) }; };
    try {
      const rat = await tokenFace('http://tt', 'Rat', '1/1', 'Token Creature — Rat', ['B'], 'This token gets +1/+1 for each other Rat you control.');
      check("Vren's Rat is looked up by its rules text first", rat && rat.imageUrl === 'https://x/vren-rat.jpg' && /o:"\+1\/\+1 for each other Rat you control"/.test(asked[0]), asked);
      const tr = await tokenFace('http://tt', 'Treasure', null, 'Token Artifact — Treasure', [], 'test-only text so the cache misses');
      check('a Treasure is never pictured by a double-faced "Dinosaur // Treasure" token', tr && tr.imageUrl === 'https://x/treasure.jpg', tr);
      asked.length = 0;
      global.fetch = async url => { asked.push(url); return { ok: true, json: async () => ({ cards: /tokens=1/.test(url) ? [{ name: 'Bird', typeLine: 'Token Creature — Bird', imageUrl: 'https://x/bird.jpg' }] : [{ name: 'Darkstar Augur', typeLine: 'Creature — Bat Warlock', imageUrl: 'https://x/augur.jpg' }] }) }; };
      const cp = await tokenFace('http://tt', 'Darkstar Augur', '2/2', 'Token Creature — Bat Warlock', ['B'], '', 'Darkstar Augur', true);
      check('a token copy of a card is pictured as that card, not as some token', cp && cp.imageUrl === 'https://x/augur.jpg' && !/tokens=1/.test(asked[0]), asked);
      // the card that made it: Scryfall's related token, then the tabletop's search for exactly that printing
      asked.length = 0;
      global.fetch = async url => {
        asked.push(url);
        if (/cards\/named/.test(url)) return { ok: true, json: async () => ({ all_parts: [{ component: 'token', name: 'Rat', uri: 'https://api.scryfall.com/cards/r1' }, { component: 'combo_piece', name: 'Vren, the Relentless', uri: 'x' }] }) };
        if (/cards\/r1/.test(url)) return { ok: true, json: async () => ({ set: 'tblb', collector_number: '13', power: '1', toughness: '1', colors: ['B'] }) };
        return { ok: true, json: async () => ({ cards: /e:tblb cn:13/.test(decodeURIComponent(url)) ? [{ name: 'Rat', typeLine: 'Token Creature — Rat', imageUrl: 'https://x/tblb-13.jpg' }] : [] }) };
      };
      const vr = await tokenFace('http://tt', 'Rat', '1/1', 'Token Creature — Rat', ['B'], 'x-cache-miss', 'Vren, the Relentless', false);
      check("a token is pictured as the exact token the card that made it makes (Scryfall's related parts)", vr && vr.imageUrl === 'https://x/tblb-13.jpg', asked);
    } finally { global.fetch = realFetch; }
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
