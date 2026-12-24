#!/usr/bin/env node
'use strict';
// Part table test: trigger:leaves_graveyard (P31e; reader engine2/sim/read/trigger_leaves_graveyard.js): WHEN a
// leaves-your-graveyard trigger fires, on real cards at a two-seat table: one or more cards (once per batch of cards leaving
// together, 603.2c), one or more creature / artifact cards, a card (each card), an opponent's graveyard, during your turn,
// put into exile from it, only once each turn, a Class level, the order of the person's simultaneous triggers. What the
// triggers do belongs to other parts; here we count them. Rows: scripts/fixtures/parts/trigger_leaves_graveyard.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_leaves_graveyard');
const fx = require('./fixtures/parts/trigger_leaves_graveyard-cards.json').cards;
const T = require('./fixtures/parts/trigger_leaves_graveyard.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin'];
const ONE = ['Ornithopter', 'Liliana of the Veil'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...ONE, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [], hook = null;
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && TM.EVENTS.has(q.rec.a.trigger.event) && !q.rec.keyword) seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); if (hook) hook(q); return rt0.call(this, q, ctx); };

function pod(n0, n1) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };


console.log('reader: every leaves-graveyard trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (TM.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TM.read(r, dd); if (rd.unread) un.push(d.name); }
  check('none unread', !un.length, un);
}
function inGy(P, G, name) {
  const o = G.you.library.concat(G.you.hand).find(x => x.def.name === name && x.zone !== 'graveyard');
  if (!o) throw new Error('no ' + name); G.move(o, 'graveyard'); return o;
}
console.log('rows');
for (const r of T.rows) {
  const P = pod([r.card], ['Hill Giant', 'Ornithopter']);
  let S; if (r.gy) { S = P.take(P.g, r.card); P.g.move(S, 'graveyard'); } else S = P.put(P.g, r.card);
  settle(P.t);
  if (r.pre) S.counters = Object.assign({}, S.counters, { '+1/+1': r.pre });
  const cards = r.batches.map(b => b.map(([w, nm, to]) => [w === 'me' ? P.g : P.o, inGy(P, w === 'me' ? P.g : P.o, nm), to]));
  if (r.active === 'op') P.t.active = P.o;
  settle(P.t); seen = [];
  for (const b of cards) { for (const [G, o, to] of b) G.move(o, to); settle(P.t); }
  const n = seen.filter(x => x === S).length;
  check(`${r.card}: ${r.v} -> ${r.n}`, n === r.n, { got: n, skips: [...(P.g.skips.get(r.card) || [])] });
}
console.log('a Class level: Advanced Reconstruction at level 2 hears it, at level 1 not');
for (const lv of [1, 2]) {
  const P = pod(['Advanced Reconstruction'], ['Hill Giant']);
  const S = P.put(P.g, 'Advanced Reconstruction'); S.level = lv;
  const o = inGy(P, P.g, 'Hill Giant'); settle(P.t); seen = [];
  P.g.move(o, 'exile'); settle(P.t);
  check(`level ${lv}: ${lv === 2 ? 1 : 0}`, seen.filter(x => x === S).length === (lv === 2 ? 1 : 0));
}
console.log('the order of the person\'s simultaneous triggers: Tormod and Desecrated Tomb on one creature card');
{
  const P = pod(['Tormod, the Desecrator', 'Desecrated Tomb'], ['Hill Giant']);
  P.put(P.g, 'Tormod, the Desecrator'); P.put(P.g, 'Desecrated Tomb');
  const o = inGy(P, P.g, 'Hill Giant'); settle(P.t);
  let asked = null; order = []; seen = [];
  P.g.pilot.orderTriggers = (g, qs) => { asked = qs.map(q => q.src.def.name); qs.reverse(); };
  P.g.move(o, 'exile'); settle(P.t);
  check('both triggered, the seat ordered them and its order decides', seen.length === 2 && asked && asked.length === 2 && order[order.length - 1] === asked[asked.length - 1], { asked, order });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
