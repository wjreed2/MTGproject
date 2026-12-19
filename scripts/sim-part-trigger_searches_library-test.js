#!/usr/bin/env node
'use strict';
// Part table test: trigger:searches_library (P31e; reader engine2/sim/read/trigger_searches_library.js): "whenever an
// opponent searches their library" triggers once per search of an opponent's own library (701.23), not for yours, not
// for an opponent searching someone else's library. Archivist of Oghma, Wan Shi Tong, Ob Nixilis, Unshackled.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_searches_library');
const fx = require('./fixtures/parts/trigger_searches_library-cards.json').cards;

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





for (const name of ['Archivist of Oghma', 'Wan Shi Tong, Librarian', 'Ob Nixilis, Unshackled']) {
  const P = pod([name], ['Hill Giant']);
  const S = P.put(P.g, name); settle(P.t); seen = [];
  P.g.emit('searches_library', { controller: 'you', own: true }); settle(P.t);
  check(`${name}: you search -> none`, seen.length === 0);
  P.o.emit('searches_library', { controller: 'you', own: false }); settle(P.t);
  check(`${name}: an opponent searches another player's library -> none`, seen.length === 0);
  P.o.emit('searches_library', { controller: 'you', own: true }); settle(P.t);
  check(`${name}: an opponent searches their library -> 1`, seen.filter(x => x === S).length === 1, { got: seen.map(x => x.def.name), skips: [...(P.g.skips.get(name) || [])] });
}
console.log('a real search: the opponent casts a fetch from their library (OPS.search_library)');
{
  const P = pod(['Archivist of Oghma'], ['Hill Giant']);
  const S = P.put(P.g, 'Archivist of Oghma'); settle(P.t); seen = [];
  const effects = require('../engine2/sim/effects');
  effects.run(P.o, [{ op: 'search_library', text: 'Search your library for a basic land card, reveal it, put it into your hand, then shuffle.', target: { who: 'you' }, filter: { types: ['land'], supertypes: ['basic'] }, to: 'hand' }], { src: P.o.bf[0] || P.put(P.o, 'Hill Giant') });
  settle(P.t);
  check('Archivist triggers once', seen.filter(x => x === S).length === 1, [...(P.o.skips.values())].map(x => [...x]).flat().slice(0, 3));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
