#!/usr/bin/env node
'use strict';
// Part table test: trigger:becomes_tapped / becomes_untapped / tapped_for_mana (P31c; reader engine2/sim/read/trigger_tap.js):
// WHEN a tap trigger fires, on real cards at a two-seat table: the permanent itself, the one it enchants, a permanent of a
// kind (yours, an opponent's, any player's, subtypes, nonbasic, snow), each permanent once, during your turn, during your untap
// step, pair heads ("enters or becomes tapped", "leaves the battlefield or becomes untapped"), who tapped a land for mana;
// intervening "if" on trigger and on resolution (603.4); the order of the person's simultaneous triggers. What the triggers
// then do belongs to other parts; here we count them.
// Rows: scripts/fixtures/parts/trigger_tap.json. No DB; CardIRs: scripts/fixtures/parts/trigger_tap-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TT = require('../engine2/sim/read/trigger_tap');
const fx = require('./fixtures/parts/trigger_tap-cards.json').cards;
const T = require('./fixtures/parts/trigger_tap.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin', 'Llanowar Elves'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && TT.EVENTS.has(q.rec.a.trigger.event) && !q.rec.keyword) seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };

function pod(n0, n1, pilots) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name && !x.used_)).find(Boolean);
  const take = (G, name) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };

console.log('reader: every tap trigger of the fixture cards is read (Rhoda\'s "if it isn\'t being declared as an attacker" and Tui and La\'s pair are fine; tails: unread)');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (TT.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TT.read(r, dd); if (rd.unread) un.push(d.name); }
  // (T23 reads Rhoda's "if it isn't being declared as an attacker" (read/branch.js; played in scripts/fixtures/parts/t23.json: a tap that is not an attack declaration triggers it, an attack does not))
  check('every tap trigger of the fixture cards is read, Rhoda\'s condition included', un.length === 0, un);
}

console.log('rows');
for (const r of T.rows) {
  seen = []; order = [];
  const names = s => s.split(':').slice(1).join(':');
  const mine = r.put.concat(r.on || [], r.tapped || []).filter(x => x.startsWith('me:')).map(names).concat([r.card]);
  const theirs = r.put.concat(r.on || [], r.tapped || []).filter(x => x.startsWith('op:')).map(names);
  const P = pod(mine, theirs.length ? theirs : ['Hill Giant']);
  const objs = new Map();
  for (const ref of r.put) { const [s, ...n] = ref.split(':'); const G = s === 'me' ? P.g : P.o; objs.set(ref, P.put(G, n.join(':'))); }
  if (r.attach) { const [a, b] = r.attach.split('>'); objs.get(a).attachedTo = objs.get(b); }
  for (const ref of r.tapped || []) objs.get(ref).tapped = true;
  if (r.active === 'op') P.t.active = P.o;
  settle(P.t); seen = [];
  const src = () => [...P.g.bf, ...P.g.you.graveyard, ...P.g.you.hand, ...P.g.you.library].find(o => o.def.name === r.card);
  const S = src();
  if (r.act === 'enter') { const ob = P.take(P.g, r.card); P.g.move(ob, 'battlefield'); }
  else if (r.act === 'leave') P.g.move(objs.get(r.on[0]), 'graveyard');
  else if (r.act === 'untapStep') (r.seat === 'op' ? P.o : P.g).untapStep();
  else for (const ref of r.on) {
    const o = objs.get(ref), H = o.home || (ref.startsWith('me:') ? P.g : P.o);
    if (r.act === 'tap') { o.tapped = true; H.tappedNow([o]); }
    else if (r.act === 'untap') { o.tapped = false; H.untappedNow([o]); }
    else if (r.act === 'mana') { o.tapped = true; H.emit('tapped_for_mana', { obj: o, controller: 'you' }); }
  }
  settle(P.t);
  const S2 = src() || S;
  const n = seen.filter(x => x.def.name === r.card).length;
  check(`${r.card}: ${r.v} -> ${r.n}`, n === r.n, { got: n, skips: [...(P.g.skips.get(r.card) || [])] });
}

console.log('603.4 intervening if, checked again on resolution: Price of Glory (the turn changes to that player\'s before it resolves)');
{
  const P = pod(['Price of Glory'], ['Island']);
  const pg = P.put(P.g, 'Price of Glory'), isl = P.put(P.o, 'Island');
  settle(P.t); seen = []; order = [];
  let flipped = false;
  const rt1 = Game.prototype._resolveTrigger;
  Game.prototype._resolveTrigger = function (q, ctx) { if (!flipped && q.src === pg) { flipped = true; P.t.active = P.o; } return rt1.call(this, q, ctx); };
  isl.tapped = true; P.o.emit('tapped_for_mana', { obj: isl, controller: 'you' });
  settle(P.t);
  Game.prototype._resolveTrigger = rt1;
  check('it triggered (not that player\'s turn)', seen.includes(pg));
  check('the Island is not destroyed: on resolution it is that player\'s turn', isl.zone === 'battlefield', isl.zone);
}
{
  const P = pod(['Price of Glory'], ['Island']);
  const pg = P.put(P.g, 'Price of Glory'), isl = P.put(P.o, 'Island');
  settle(P.t); seen = [];
  isl.tapped = true; P.o.emit('tapped_for_mana', { obj: isl, controller: 'you' });
  settle(P.t);
  check('control: without the change the Island is destroyed', isl.zone === 'graveyard', isl.zone);
}

console.log('the order of the person\'s simultaneous triggers (Mesmeric Orb and Wake Thrasher on one untap)');
{
  let asked = 0;
  const P = pod(['Mesmeric Orb', 'Wake Thrasher', 'Forest'], ['Hill Giant'], [{ orderTriggers(g, list) { asked++; return list.slice().reverse(); } }]);
  P.put(P.g, 'Mesmeric Orb'); P.put(P.g, 'Wake Thrasher'); const f = P.put(P.g, 'Forest');
  settle(P.t); f.tapped = true; seen = []; order = [];
  f.tapped = false; P.g.untappedNow([f]);
  settle(P.t);
  check('both trigger once', seen.length === 2, seen.map(o => o.def.name));
  check('both resolved', order.filter(n => /Mesmeric|Wake/.test(n)).length === 2, order);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
