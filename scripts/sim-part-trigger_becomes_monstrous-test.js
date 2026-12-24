#!/usr/bin/env node
'use strict';
// Part table test: trigger:becomes_monstrous (P31e; reader engine2/sim/read/trigger_becomes_monstrous.js): "when this
// creature / <name> [enters or] becomes monstrous" triggers once, when the source itself becomes monstrous by its own
// monstrosity ability (701.37), with the monstrosity X (701.37b); a second activation does nothing (already monstrous);
// another creature becoming monstrous does not set it off. Real cards, a two-seat table.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_becomes_monstrous');
const fx = require('./fixtures/parts/trigger_becomes_monstrous-cards.json').cards;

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
let seen = [], order = [], hook = null, xs = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && TM.EVENTS.has(q.rec.a.trigger.event) && !q.rec.keyword) { seen.push(q.src); xs.push(c.x); } return c; };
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



const effects = require('../engine2/sim/effects');
const monst = (G, o) => { const r = o.def.activated.find(x => (x.a.effects || []).some(e => e.op === 'monstrosity')); if (!r) throw new Error('no monstrosity: ' + o.def.name); effects.run(G, r.a.effects, { src: o, x: 3, rec: r }); settle(G.table); };
console.log('reader: every monstrous trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const r of d.triggers) if (TM.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TM.read(r, d); if (rd.unread) un.push(d.name); }
  check('none unread', !un.length, un);
}
const CARDS = ['Hydra Broodmaster', 'Death Kiss', 'Alpha Deathclaw', 'Shipbreaker Kraken', 'Stormbreath Dragon', 'Polukranos, World Eater', 'Hythonia the Cruel'];
for (const name of CARDS) {
  const P = pod([name], ['Hill Giant']);
  const S = P.put(P.g, name); P.put(P.o, 'Hill Giant'); settle(P.t); seen = []; xs = [];
  monst(P.g, S);
  const n1 = seen.filter(x => x === S).length;
  monst(P.g, S);
  const n2 = seen.filter(x => x === S).length;
  check(`${name}: becomes monstrous -> 1 trigger (X ${xs[0]}); again -> none`, n1 === 1 && n2 === 1, { n1, n2, skips: [...(P.g.skips.get(name) || [])] });
}
console.log('another creature becoming monstrous does not set it off (Death Kiss and Shipbreaker Kraken)');
{
  const P = pod(['Death Kiss', 'Shipbreaker Kraken'], ['Hill Giant']);
  const A = P.put(P.g, 'Death Kiss'), B = P.put(P.g, 'Shipbreaker Kraken'); settle(P.t); seen = [];
  monst(P.g, B);
  check('only the Kraken triggers', seen.filter(x => x === A).length === 0 && seen.filter(x => x === B).length === 1, seen.map(x => x.def.name));
}
console.log('the X of Hydra Broodmaster\'s trigger is the monstrosity X (701.37b)');
{
  const P = pod(['Hydra Broodmaster'], ['Hill Giant']);
  const S = P.put(P.g, 'Hydra Broodmaster'); settle(P.t); seen = []; xs = [];
  monst(P.g, S);
  check('X = 3', xs[0] === 3, xs);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
