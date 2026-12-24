#!/usr/bin/env node
'use strict';
// Part table test: trigger:counter_placed (P31e; reader engine2/sim/read/trigger_counter_placed.js): WHEN a counter
// trigger fires, on real cards at a two-seat table: what kind, on what (this, yours, another, a type, theirs), put by whom,
// once per counter event (122.6) or once per counter ('a +1/+1 counter is put'), the Nth counter, the first time each turn,
// whenever you proliferate, an intervening 'if' (603.4), the order of the person's simultaneous triggers. What the triggers
// do belongs to other parts; here we count them. Rows: scripts/fixtures/parts/trigger_counter_placed.json (-cards.json).
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_counter_placed');
const fx = require('./fixtures/parts/trigger_counter_placed-cards.json').cards;
const T = require('./fixtures/parts/trigger_counter_placed.json');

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

const ON = { mine: ['g', 'Hill Giant'], theirs: ['o', 'Hill Giant'], goblin: ['g', 'Raging Goblin'], orn: ['g', 'Ornithopter'], pw: ['g', 'Liliana of the Veil'] };
function act(P, S, objs, [on, kind, n, by]) {
  let o = S;
  if (on !== 'S') { const [w, nm] = ON[on]; const key = on; o = objs[key] || (objs[key] = P.put(P[w], nm)); }
  const H = o.home || P.g, B = by === 'me' ? P.g : P.o;
  if (kind === 'bundle') H.putCounters(o, { '+1/+1': n, shield: 1 }, { by: B }); else H.addCounter(o, kind, n, { by: B });
  settle(P.t);
}

console.log('reader: every counter trigger of the fixture cards is read (Dark Depths: a state trigger; Moss-Pit Skeleton: a graveyard trigger, read since P31j)');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (TM.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TM.read(r, dd); if (rd.unread) un.push(d.name); }
  check('none is unread (Dark Depths, Darksteel Reactor: state triggers since T8; Moss-Pit Skeleton: a graveyard trigger, read since P31j marks it rec.gy)', un.length === 0, un);
}
console.log('rows');
for (const r of T.rows) {
  const P = pod([r.card], ['Hill Giant']);
  const S = P.put(P.g, r.card); const objs = {};
  if (r.pre) S.counters = Object.assign({}, S.counters, { '+1/+1': r.pre });   // a 0/0 (Hydra) stays alive
  settle(P.t); seen = [];
  // the objects first, so their arrival is not counted
  for (const a of r.acts) if (a[0] !== 'S') { const [w, nm] = ON[a[0]]; if (!objs[a[0]]) objs[a[0]] = P.put(P[w], nm); }
  settle(P.t); seen = [];
  for (const a of r.acts) act(P, S, objs, a);
  const n = seen.filter(x => x === S).length;
  check(`${r.card}: ${r.v} -> ${r.n}`, n === r.n, { got: n, skips: [...(P.g.skips.get(r.card) || [])] });
}
console.log('whenever you proliferate: yours, not an opponent\'s (Ezuri, Scheming Aspirant, Voidwing Hybrid)');
for (const name of ['Ezuri, Stalker of Spheres', 'Scheming Aspirant', 'Voidwing Hybrid']) {
  const P = pod([name], ['Hill Giant']);
  let S; if (name === 'Voidwing Hybrid') { S = P.take(P.g, name); P.g.move(S, 'graveyard'); } else S = P.put(P.g, name);   // Voidwing: from the graveyard
  settle(P.t); seen = [];
  P.t.active = P.o; P.o.emit('proliferated'); settle(P.t);
  P.t.active = P.g; P.g.emit('proliferated'); settle(P.t);
  check(`${name}: once`, seen.filter(x => x === S).length === 1, seen.map(x => x.def.name));
}
console.log('the order of the person\'s simultaneous triggers: Simic Ascendancy and Basking Broodscale on one event');
{
  const P = pod(['Simic Ascendancy', 'Basking Broodscale'], ['Hill Giant']);
  P.put(P.g, 'Simic Ascendancy'); const W = P.put(P.g, 'Basking Broodscale'); settle(P.t);
  let asked = null; order = []; seen = [];
  P.g.pilot.orderTriggers = (g, qs) => { asked = qs.map(q => q.src.def.name); qs.reverse(); };
  P.g.addCounter(W, '+1/+1', 1, { by: P.g }); settle(P.t);
  check('both triggered, the seat ordered them and its order decides', seen.length === 2 && asked && asked.length === 2 && order[order.length - 1] === asked[asked.length - 1], { asked, order });
}
console.log('T8: state triggers the data files under counter_placed (603.8): checked after each state-based-action check, never heard as a counter event');
{
  const P = pod(['Dark Depths'], ['Hill Giant']);
  const D = P.put(P.g, 'Dark Depths'); D.counters = { ice: 1 }; P.g.dirty(); settle(P.t); seen = []; order = [];
  check('Dark Depths: read as a state trigger', TM.read(D.def.triggers.find(r => TM.EVENTS.has(r.a.trigger.event)), D.def).form === 'state');
  P.g.addCounter(D, 'ice', 1, { by: P.g }); settle(P.t);
  check('  an ice counter put on it (2 now): no trigger', D.zone === 'battlefield' && !order.includes('Dark Depths'), { zone: D.zone, order });
  D.counters.ice = 0; P.g.dirty(); P.g.sba(); settle(P.t);
  check('  no ice counters left: sacrificed, Marit Lage (20/20 flying, indestructible) created', D.zone === 'graveyard' && P.g.bf.some(o => o.isToken && /Marit Lage/.test(o.def.name) && P.g.chars(o).power === 20), { zone: D.zone, bf: P.g.bf.map(o => o.def.name) });
}
{
  const P = pod(['Darksteel Reactor'], ['Hill Giant']);
  const R = P.put(P.g, 'Darksteel Reactor'); R.counters = { charge: 18 }; P.g.dirty(); settle(P.t);
  P.g.addCounter(R, 'charge', 1, { by: P.g }); P.g.sba(); settle(P.t);
  check('Darksteel Reactor: 19 charge counters: nothing', !P.t.over && !P.g.won, { over: P.t.over });
  P.g.addCounter(R, 'charge', 1, { by: P.g }); P.g.sba(); settle(P.t);
  check('  twenty: its controller wins the game', !!P.g.won || (P.t.winner === P.g) || !!P.o.eliminated, { won: P.g.won, over: P.t.over, elim: P.o.eliminated });
}
{
  const P = pod(['Helix Pinnacle'], ['Hill Giant']);
  const H = P.put(P.g, 'Helix Pinnacle'); H.counters = { tower: 99 }; P.g.dirty(); settle(P.t);
  check('Helix Pinnacle (an upkeep state, not this form): 99 tower counters, no win yet', !P.g.won && !P.o.eliminated);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
