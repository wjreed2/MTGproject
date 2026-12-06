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
const { TabletopAdapter, activatedAbilities, PACE_BASE_MS, PAUSE } = require('../lib/playtest/tabletop-adapter');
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
    this.libs = {}; this.turn = { activeSeat: null, turnNumber: 0 }; this.prompt = null; this.state = { on: true, ai: [], pace: { speed: 'normal', paused: false, steps: 0 }, prompt: null, signal: null };
    this.intents = []; this.seq = 0;
    for (let s = 0; s < 4; s++) {
      this.objects['trk-life-' + s] = { id: 'trk-life-' + s, kind: 'tracker', owner: s, values: [40], x: 0, z: 0, rot: 0 };
      this.objects['trk-cmd-' + s] = { id: 'trk-cmd-' + s, kind: 'tracker', owner: s, values: [0, 0, 0, 0], x: 0, z: 0, rot: 0 };
    }
  }
  pile(seat, role, cards) {
    const p = at(seat, 0.42, 0.35);
    const o = { id: nid('p'), kind: 'pile', owner: seat, role, count: cards.length, x: p.x, z: p.z, rot: p.rot };
    this.objects[o.id] = o; this.libs[o.id] = cards.map(f => ({ id: nid('c'), face: f }));
    return o;
  }
  card(seat, f, u, v, extra) {
    const p = at(seat, u, v);
    const o = Object.assign({ id: nid('t'), kind: 'card', owner: seat, faceUp: true, face: f, tapped: false, x: p.x, z: p.z, rot: p.rot, order: 1 }, extra || {});
    this.objects[o.id] = o; return o;
  }
  seatOf(ws) { const p = this.players[ws.pid]; return p ? p.seat : null; }
  view(ws) {
    const seat = this.seatOf(ws), hands = {};
    for (const s of Object.keys(this.hands)) hands[s] = Object.assign({ seat: +s, count: this.hands[s].length }, +s === seat ? { cards: this.hands[s].map(c => ({ id: c.id, face: c.face })) } : {});
    for (const id of Object.keys(this.libs)) if (this.objects[id]) this.objects[id].count = this.libs[id].length;
    return { objects: JSON.parse(JSON.stringify(this.objects)), players: JSON.parse(JSON.stringify(this.players)), hands, turn: Object.assign({}, this.turn), settings: { seatCount: 4, tableShape: 'long' }, log: [] };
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
  sendState() { this.pt({ k: 'state', state: Object.assign({}, this.state, { prompt: this.prompt }) }); }
  handle(ws, m) {
    this.intents.push(Object.assign({ by: ws.pid }, m));
    const seat = this.seatOf(ws), reply = x => this.to(ws, { t: 'playtest', m: Object.assign({ reqId: m.reqId }, x) });
    switch (m.t) {
      case 'hello': {
        ws.pid = nid('pl');
        const ai = !!m.playtest;
        this.players[ws.pid] = { id: ws.pid, name: m.name + (ai ? ' (AI)' : ''), seat: null };
        if (ai) this.state.ai.push(ws.pid);
        this.to(ws, { t: 'welcome', view: this.view(ws), playerId: ws.pid, resumeToken: 'rt-' + ws.pid });
        ws.known = Object.keys(this.objects);
        return;
      }
      case 'seat.take': this.players[ws.pid].seat = m.seat; break;
      case 'pile.draw': { const cards = this.libs[m.pileId].splice(0, m.count); this.hands[seat].push(...cards); break; }
      case 'playtest.spot': { const rowV = { land: 0.185, creature: 0.075, other: -0.04, stack: -0.36 }[m.row] || 0; const n = Object.values(this.objects).filter(o => o.kind === 'card' && o.owner === seat).length; reply({ k: 'spots', row: m.row, spots: [...Array(m.count || 1)].map((_, i) => at(seat, -0.3 + 0.095 * ((n + i) % 7), -rowV)) }); break; }
      case 'playtest.read': reply({ k: 'piles', piles: [] }); break;
      case 'playtest.arrange': {
        const lib = Object.values(this.objects).find(o => o.kind === 'pile' && o.owner === seat && o.role === 'library');
        const cards = this.libs[lib.id], hand = this.hands[seat], ok = [];
        for (const w of m.want) {
          if (w.to === 'hand') {
            if (hand.some(c => c.face.name === w.name)) { ok.push(true); continue; }
            const i = cards.findIndex(c => c.face.name === w.name);
            if (i < 0 || !hand.length) { ok.push(false); continue; }
            const out = hand.findIndex(c => !m.want.some(x => x.name === c.face.name));
            const k = out >= 0 ? out : 0;
            const inc = { id: nid('c'), face: cards[i].face };
            cards[i] = { id: nid('c'), face: hand[k].face }; hand[k] = inc; ok.push(true);
          } else ok.push(false);
        }
        reply({ k: 'arranged', ok, hand: hand.map(c => ({ id: c.id, name: c.face.name })), libraryId: lib.id, top: [] });
        break;
      }
      case 'hand.play': {
        const h = this.hands[seat], i = h.findIndex(c => c.id === m.cardId);
        if (i < 0) break;
        const [c] = h.splice(i, 1);
        this.objects[c.id] = { id: c.id, kind: 'card', owner: seat, faceUp: true, face: c.face, tapped: false, x: m.x, z: m.z, rot: m.rot || 0, order: 1 };
        break;
      }
      case 'card.tap': for (const id of m.ids) if (this.objects[id]) this.objects[id].tapped = !!m.tapped; break;
      case 'tracker.adjust': { const t = this.objects[m.id]; if (t) t.values[m.index] += m.delta; break; }
      case 'turn.pass': {
        const a = this.turn.activeSeat;
        this.turn = { activeSeat: a == null ? seat : (a + 3) % 4, turnNumber: this.turn.turnNumber + 1 };
        break;
      }
      case 'playtest.say': this.pt({ k: 'say', say: { id: nid('s'), by: ws.pid, seat, text: m.text, ids: (m.ids || []).filter(id => this.objects[id]), tone: m.tone || 'action' } }); return;
      case 'playtest.ask': this.prompt = Object.assign({ from: ws.pid }, m); this.sendState(); return;
      case 'playtest.answer': { const pr = this.prompt; if (!pr || pr.id !== m.id) return; this.prompt = null; this.pt({ k: 'answer', promptId: pr.id, from: pr.from, by: ws.pid, answer: m.answer, withdrawn: false }); this.sendState(); return; }
      case 'playtest.withdraw': { const pr = this.prompt; if (!pr || pr.id !== m.id) return; this.prompt = null; this.pt({ k: 'answer', promptId: pr.id, from: pr.from, by: ws.pid, answer: { respond: false }, withdrawn: true }); this.sendState(); return; }
      case 'playtest.pace': { const p = this.state.pace; if (m.paused != null) p.paused = m.paused; if (m.step) p.steps++; if (m.speed) p.speed = m.speed; this.sendState(); return; }
      case 'playtest.done': this.pt({ k: 'signal', event: { seq: ++this.seq, by: ws.pid, signal: { kind: 'done' } } }); return;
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

// ── a table with three bots and a person ─────────────────────────────────────
async function pod(opts = {}) {
  const room = new FakeRoom(), WS = fakeWs(room);
  const h = 1, { tabOf, engOf } = seatMap(h);        // engine seat e at table seat (1 - e) mod 4: the person (e1) at table seat 0
  const deck = n => [face('Lightning Bolt', 'Instant', 'Lightning Bolt deals 3 damage to any target.'), face('Mountain', 'Basic Land — Mountain', '({T}: Add {R}.)'), face('Goblin Guide', 'Creature — Goblin Scout', 'Haste'), ...[...Array(20)].map((_, i) => face('Filler ' + n + '-' + i, 'Sorcery', ''))];
  const bots = new Map(), cmd = {};
  for (const e of [0, 2, 3]) {
    const t = tabOf(e);
    room.pile(t, 'library', deck(e)); room.pile(t, 'graveyard', []);
    cmd[e] = room.card(t, face('Commander ' + e, 'Legendary Creature — Goblin', ''), 0.319, 0.199);
    const b = new TableClient({ url: 'ws://fake', key: 'k', name: 'Bot ' + e, seat: t, WebSocket: WS });
    await b.connect(); b.send({ t: 'seat.take', seat: t }); bots.set(e, b);
  }
  // the person at table seat 0: a Forest, Grizzly Bears, three cards in hand
  room.pile(0, 'library', deck(1));
  const forest = room.card(0, face('Forest', 'Basic Land — Forest', '({T}: Add {G}.)'), -0.2, 0.185);
  const bears = room.card(0, face('Grizzly Bears', 'Creature — Bear', ''), 0, 0.075);
  room.hands[0] = [1, 2, 3].map(i => ({ id: nid('c'), face: face('Card ' + i, 'Instant', '') }));
  const person = new TableClient({ url: 'ws://fake', key: '', name: 'Ana', seat: 0, WebSocket: WS });
  await person.connect(); person.send({ t: 'seat.take', seat: 0 });
  await Promise.all([...bots.values(), person].map(b => b.sync()));
  const sent = [];
  const A = new TabletopAdapter({
    bots, humanSeat: h, humanTab: 0, humanId: person.me, tabOf, engOf, seatCount: 4, humanCommander: 'Someone',
    tokenFace: async () => null, log: process.env.PT_DEBUG ? s => console.log('    [adapter] ' + s) : () => {}, paceScale: opts.paceScale == null ? 0 : opts.paceScale, minSayGapMs: 0,
  });
  A.attach(ev => sent.push(ev));
  room.sendState();
  await sleep(30);
  return { room, bots, person, A, sent, cmd, forest, bears, tabOf };
}
const says = room => room.intents.filter(i => i.t === 'playtest.say');
const intentsSince = (room, n) => room.intents.slice(n).filter(i => !/^(playtest\.(spot|read|say|arrange))$/.test(i.t));

// ── tests ────────────────────────────────────────────────────────────────────
// the adapter's own timers are unref'd (they must never hold a server open): keep this process alive while it runs
setInterval(() => {}, 1000);

(async () => {
  console.log('adapter: ops become intents at the table, then a say');
  const P = await pod();
  const { room, A, bots, person, sent, cmd } = P;
  const b0 = bots.get(0), tab0 = P.tabOf(0);
  await A.emit({ type: 'game_start', seat: null, text: 'Playtest', weight: 0, seats: [0, 1, 2, 3].map(s => ({ seat: s, human: s === 1, life: 40, hand: 7, library: 92, commander: s === 1 ? [] : [{ key: s + ':100', name: 'Commander ' + s }] })) });
  check('game start: each AI player draws its opening hand from its own library', [0, 2, 3].every(e => room.hands[P.tabOf(e)].length === 7), Object.fromEntries(Object.entries(room.hands).map(([k, v]) => [k, v.length])));
  check('…and its commander on the table is bound to the engine key', A.ids.get('0:100') === cmd[0].id && A.stats.unmapped === 0, A.stats);

  await A.emit({ type: 'turn', seat: 0, round: 1, text: 'Turn 1: Bot 0\'s turn', weight: 3 });
  check('turn: the table\'s turn marker moves to that AI player (turn.pass from it)', room.turn.activeSeat === tab0, room.turn);

  let n = room.intents.length;
  await A.emit({ type: 'cast', seat: 0, card: { key: '0:5', name: 'Lightning Bolt' }, cards: [{ key: '0:5', name: 'Lightning Bolt' }], from: 'hand', to: 'stack', fromSeat: 0, toSeat: 0, targets: [{ key: '1:200', name: 'Grizzly Bears', ext: P.bears.id }], text: 'Bot 0 casts Lightning Bolt', weight: 4 });
  const bolt = Object.values(room.objects).find(o => o.kind === 'card' && o.face.name === 'Lightning Bolt');
  const arr = room.intents.slice(n).find(i => i.t === 'playtest.arrange');
  check('cast from hand: the card the engine means is put in the hand (arrange), then played onto the table', !!arr && !!bolt && bolt.owner === tab0 && room.hands[tab0].length === 6, { arr, bolt: !!bolt, hand: room.hands[tab0].length });
  await sleep(30);
  const sayCast = says(room).slice(-1)[0];
  check('…then one say, after the move, naming the card and its target to ring', sayCast && /casts Lightning Bolt/.test(sayCast.text) && sayCast.ids.includes(bolt.id) && sayCast.ids.includes(P.bears.id), sayCast);
  check('…said by the AI player who did it', sayCast && sayCast.by === b0.me);

  await A.emit({ type: 'move', seat: 0, card: { key: '0:6', name: 'Mountain' }, cards: [{ key: '0:6', name: 'Mountain' }], from: 'hand', to: 'battlefield', fromSeat: 0, toSeat: 0, text: 'Bot 0 plays Mountain', weight: 2 });
  const mountain = Object.values(room.objects).find(o => o.kind === 'card' && o.face.name === 'Mountain');
  check('a land played goes to the table, upright for its seat', !!mountain && mountain.rot === 0 && mountain.owner === tab0);
  n = room.intents.length;
  await A.emit({ type: 'tap', seat: 0, keys: ['0:6', '0:100'], tapped: true, names: ['Mountain', 'Commander 0'], text: 'Bot 0 taps Mountain, Commander 0', weight: 1 });
  const taps = room.intents.slice(n).filter(i => i.t === 'card.tap');
  check('taps are batched: one card.tap for every card in the op', taps.length === 1 && taps[0].ids.length === 2 && mountain && room.objects[mountain.id].tapped, taps);
  n = room.intents.length;
  await A.emit({ type: 'tap', seat: 0, keys: ['0:6'], tapped: true, names: ['Mountain'], text: 'Bot 0 taps Mountain', weight: 1 });
  check('…and a card already as the op says is not touched again', !room.intents.slice(n).some(i => i.t === 'card.tap'));
  await A.emit({ type: 'life', seat: 2, life: 37, delta: -3, text: 'Bot 2: life 40 → 37 (−3)', weight: 1 });
  check('life: the dial of that seat is turned to the engine\'s total', room.objects['trk-life-' + P.tabOf(2)].values[0] === 37);

  await sleep(500);
  check('no echo: the bots\' own moves come back as nothing from the person', sent.filter(e => e.type === 'ai_card' || e.type === 'set_life').length === 0, sent);

  console.log('adapter: the person\'s changes to AI things');
  person.send({ t: 'card.tap', ids: [mountain.id], tapped: false });
  person.send({ t: 'tracker.adjust', id: 'trk-life-' + P.tabOf(2), index: 0, delta: -2 });
  await until(() => sent.length >= 2, 2000);
  check('the person untaps an AI player\'s card: ai_card with its engine key', sent.some(e => e.type === 'ai_card' && e.key === '0:6' && e.tapped === false), sent);
  check('the person turns an AI player\'s life dial: set_life for that engine seat', sent.some(e => e.type === 'set_life' && e.seat === 2 && e.life === 35), sent);

  console.log('adapter: pacing, pause and step');
  {
    const op = { type: 'cast', seat: 0, weight: 4 };
    A.o.paceScale = 1;
    check('a cast waits PACE_BASE_MS × its weight factor (normal speed)', A.pauseMs(op) === PACE_BASE_MS * PAUSE.cast, A.pauseMs(op));
    room.state.pace.speed = 'faster'; room.sendState(); await sleep(30);
    check('…shorter at "faster"', A.pauseMs(op) < PACE_BASE_MS * PAUSE.cast);
    check('…and a weightless op does not wait', A.pauseMs({ type: 'say', weight: 0 }) === 0);
    A.o.paceScale = 0.02;
    const t0 = Date.now();
    await A.emit({ type: 'life', seat: 0, life: 39, delta: -1, text: 'Bot 0: life 40 → 39', weight: 1 });
    check('the wait is taken after the op (paceScale shrinks it for tests)', Date.now() - t0 >= Math.floor(A.pauseMs({ type: 'life', weight: 1 })), Date.now() - t0);
    A.o.paceScale = 0.001;                         // a visible op (one that waits at all) is what a pause holds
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
  }

  console.log('adapter: questions');
  {
    const asks = () => room.intents.filter(i => i.t === 'playtest.ask');
    // the person answers whatever they are asked, from their own socket
    let answer = null;
    person.listen(m => { if (m.t === 'playtest' && m.m.k === 'state' && m.m.state.prompt && answer) { const pr = m.m.state.prompt; const a = answer(pr); answer = null; if (a) setTimeout(() => person.send({ t: 'playtest.answer', id: pr.id, answer: a }), 20); } });
    const bolted = { kind: 'respond', item: 'spell', source: 0, card: { key: '0:5', name: 'Lightning Bolt' }, targets: [{ key: '1:200', name: 'Grizzly Bears', ext: P.bears.id }], text: 'Bot 0 casts Lightning Bolt targeting your Grizzly Bears.' };
    let seen = null;
    answer = pr => { seen = pr; return { respond: false }; };
    let r = await A.ask(bolted);
    check('respond, with open mana and cards in hand: the person is asked (a strip, its cards ringed)', seen && seen.kind === 'respond' && seen.item === 'spell' && (seen.focus || []).includes(P.bears.id) && r.respond === false, seen);
    check('…and it waits for them: no time limit (nothing withdrawn)', !room.intents.some(i => i.t === 'playtest.withdraw'));
    answer = () => ({ respond: true });
    r = await A.ask(Object.assign({}, bolted, { text: 'again' }));
    check('"Respond" reaches the driver as respond: true', r.respond === true);
    const trig = { kind: 'respond', item: 'trigger', source: 0, card: { key: '0:100', name: 'Commander 0' }, targets: [], text: 'Bot 0: Commander 0 triggers.' };
    answer = () => ({ respond: false });
    await A.ask(trig);
    const k = asks().length;
    r = await A.ask(trig);
    check('the same trigger again this turn, after a pass: passed for them, unseen', r.respond === false && asks().length === k);
    answer = () => ({ respond: false, rest: true });
    await A.ask(Object.assign({}, bolted, { text: 'third' }));
    const k2 = asks().length;
    r = await A.ask(Object.assign({}, bolted, { text: 'fourth' }));
    check('"Pass this turn": nothing more is asked this turn', r.respond === false && asks().length === k2);
    await A.emit({ type: 'turn', seat: 2, round: 1, text: 'Turn: Bot 2', weight: 3 });
    person.send({ t: 'card.tap', ids: [P.forest.id], tapped: true });
    await sleep(60);
    const k3 = asks().length;
    r = await A.ask(Object.assign({}, bolted, { text: 'fifth', source: 2 }));
    check('tapped out (no untapped mana, no ability): passed for them, nothing shown', r.respond === false && asks().length === k3);
    person.send({ t: 'card.tap', ids: [P.forest.id], tapped: false });
    await sleep(60);
    answer = pr => (pr.kind === 'respond' ? { respond: false } : null);
    r = await A.ask(Object.assign({}, bolted, { text: 'sixth', source: 2 }));
    check('the next turn asks again ("Pass this turn" is over)', asks().length === k3 + 1);
    // blockers: the person's answer comes back as engine keys
    answer = pr => ({ blocks: [{ attacker: pr.attackers[0], blocker: P.bears.id }] });
    r = await A.ask({ kind: 'blocks', source: 0, attackers: [{ key: '0:100', name: 'Commander 0', from: 0 }], blockers: [{ key: '1:200', name: 'Grizzly Bears', ext: P.bears.id }], text: 'Bot 0 attacks you. Declare blockers.' });
    check('blockers: the table\'s ids become the engine\'s keys', JSON.stringify(r) === JSON.stringify({ blocks: [{ attacker: '0:100', blockers: ['1:200'] }] }), r);
  }

  console.log('adapter: what counts as a way to respond');
  {
    const a = activatedAbilities;
    check('a land\'s mana ability is mana, not an ability to respond with', JSON.stringify(a('({T}: Add {R}.)')) === '[]' || a('{T}: Add {R}.').every(x => x.mana));
    check('a sacrifice outlet is an ability (usable tapped or not)', a('Sacrifice a creature: Goblin Bombardment deals 1 damage to any target.').some(x => !x.mana && !x.tap));
    check('a {T} ability is one while untapped', a('{2}{U}, {T}: Draw a card.').some(x => x.tap && !x.mana));
    check('loyalty abilities and sorcery-speed ones are not', a('+1: Draw a card.').length === 0 && a('{1}: Regenerate it. Activate only as a sorcery.').length === 0 && a('Equip {2}').length === 0);
    check('a triggered ability is not activated', a('Whenever you cast a spell, draw a card.').length === 0);
  }

  A.stop();
  for (const b of [...bots.values(), person]) b.close();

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
    const snapOk = { name: 'Goblins', commander: 'Krenko, Mob Boss', cards: [{ name: 'Krenko, Mob Boss', qty: 1, commander: true, row: { type_line: 'Legendary Creature' }, ir: {} }, ...[...Array(98)].map((_, i) => ({ name: 'C' + i, qty: 1, row: { type_line: i < 60 ? 'Creature' : 'Basic Land' }, ir: {} }))] };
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
      choose: async () => [1, 2, 3].map(i => ({ commander: 'Opp ' + i + ', The Test', origin: i === 1 ? 'own' : 'house', cards: [] })),
    }));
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
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
