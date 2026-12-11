#!/usr/bin/env node
'use strict';
// Part table test: trigger:plotted (P31e; reader engine2/sim/read/trigger_plotted.js): "when this card becomes plotted"
// triggers once, from exile, as the card itself becomes plotted (Game#plot, 702.170); another card becoming plotted does not
// set it off. Both catalogue cards (Aloe Alchemist, Longhorn Sharpshooter), a two-seat table.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_plotted');
const fx = require('./fixtures/parts/trigger_plotted-cards.json').cards;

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




for (const name of ['Aloe Alchemist', 'Longhorn Sharpshooter']) {
  const P = pod([name, 'Hill Giant'], ['Hill Giant']);
  const S = P.take(P.g, name); P.g.move(S, 'exile'); P.put(P.o, 'Hill Giant'); settle(P.t); seen = [];
  const other = P.take(P.g, 'Hill Giant'); P.g.move(other, 'exile'); P.g.plot(other); settle(P.t);
  check(`${name}: another card plotted -> none`, seen.length === 0, seen.map(x => x.def.name));
  P.g.plot(S); settle(P.t);
  check(`${name}: becomes plotted -> 1 trigger`, seen.filter(x => x === S).length === 1, { got: seen.map(x => x.def.name), skips: [...(P.g.skips.get(name) || [])] });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
