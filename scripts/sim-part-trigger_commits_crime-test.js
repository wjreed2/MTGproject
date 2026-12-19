#!/usr/bin/env node
'use strict';
// Part table test: trigger:commits_crime (P31e; reader engine2/sim/read/trigger_commits_crime.js): a player commits a crime
// as their spell or ability targets an opponent, a permanent an opponent controls or a card in an opponent's graveyard (once
// per spell or ability); "whenever you commit a crime" (only once each turn where the card says so; from the graveyard:
// Forsaken Miner), "during your turn", "whenever an opponent commits a crime"; heads the data filed under becomes_target or
// gains_ability_word_bonus (Kaervek, Freestrider Lookout, Rattleback Apothecary, Marauding Sphinx, Patrolling Peacemaker,
// Duelist of the Mind, Vadmir) are read as crimes.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_commits_crime');
const fx = require('./fixtures/parts/trigger_commits_crime-cards.json').cards;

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





const aim = (G, kind, P) => {
  const foe = G === P.g ? P.o : P.g;
  if (kind === 'own') G.becameTargets([G.bf.find(x => x.def.name === 'Hill Giant')], null, {});
  else if (kind === 'perm') G.becameTargets([foe.bf.find(x => x.def.name === 'Hill Giant')], null, {});
  else if (kind === 'gy') G.becameTargets([foe.you.graveyard[0]], null, {});
  else if (kind === 'player') { const opp = G.opps.find(p => p.game === foe); G.becameTargets([], null, { tpPick: new Map([['x', { opp }]]) }); }
  settle(P.t);
};
function setup(name, gy) {
  const P = pod([name, 'Hill Giant'], ['Hill Giant', 'Forest']);
  let S; if (gy) { S = P.take(P.g, name); P.g.move(S, 'graveyard'); } else S = P.put(P.g, name);
  P.put(P.g, 'Hill Giant'); P.put(P.o, 'Hill Giant'); P.o.move(P.take(P.o, 'Forest'), 'graveyard'); settle(P.t); seen = [];
  return { P, S };
}
const ROWS = [
  ['Magda, the Hoardmaster', 'perm', 1, 'targets a creature an opponent controls'],
  ['Gisa, the Hellraiser', 'player', 1, 'targets an opponent'],
  ['Raven of Fell Omens', 'gy', 1, "targets a card in an opponent's graveyard"],
  ['Blood Hustler', 'own', 0, 'targets your own creature: no crime'],
  ['Kaervek, the Punisher', 'perm', 1, '(filed as becomes_target)'],
  ['Freestrider Lookout', 'player', 1, '(filed as becomes_target)'],
  ['Rattleback Apothecary', 'gy', 1, '(filed as becomes_target)'],
  ['Marauding Sphinx', 'perm', 1, '(filed as becomes_target)'],
  ['Duelist of the Mind', 'perm', 1, '(filed as gains_ability_word_bonus)'],
  ['Vadmir, New Blood', 'player', 1, '(filed as gains_ability_word_bonus)'],
];
for (const [name, kind, n, v] of ROWS) {
  const { P, S } = setup(name);
  aim(P.g, kind, P);
  check(`${name}: ${v} -> ${n}`, seen.filter(x => x === S).length === n, { got: seen.map(x => x.def.name), skips: [...(P.g.skips.get(name) || [])] });
}
console.log('only once each turn (Magda, Raven, Gisa): two crimes, one trigger');
for (const name of ['Magda, the Hoardmaster', 'Raven of Fell Omens', 'Gisa, the Hellraiser']) {
  const { P, S } = setup(name); aim(P.g, 'perm', P); aim(P.g, 'player', P);
  check(`${name}: 1`, seen.filter(x => x === S).length === 1, seen.map(x => x.def.name));
}
console.log('from the graveyard: Forsaken Miner');
{ const { P, S } = setup('Forsaken Miner', true); aim(P.g, 'perm', P); check('Forsaken Miner: 1', seen.filter(x => x === S).length === 1, [...(P.g.skips.get('Forsaken Miner') || [])]); }
console.log('during your turn: Overzealous Muscle');
{ const { P, S } = setup('Overzealous Muscle'); aim(P.g, 'perm', P); check('your turn: 1', seen.filter(x => x === S).length === 1);
  P.t.active = P.o; seen = []; aim(P.g, 'perm', P); check("an opponent's turn: 0", seen.filter(x => x === S).length === 0); }
console.log('whenever an opponent commits a crime: Patrolling Peacemaker');
{ const { P, S } = setup('Patrolling Peacemaker'); aim(P.g, 'perm', P); check('your crime: 0', seen.filter(x => x === S).length === 0);
  aim(P.o, 'perm', P); check("an opponent's crime: 1", seen.filter(x => x === S).length === 1, seen.map(x => x.def.name)); }
console.log('T204: the static pass (Game#audit) knows the kernel emits commits_crime (no "never happens in play")');
{ const { P } = setup('Forsaken Miner', true); const g = P.g, bad = [];
  for (const c of fx) { if (!/commit|crime/i.test(c.oracle_text || '')) continue; const def = sim.loadDeck(deckOf([c.name])).unique.find(d => d && d.name === c.name); if (!def) continue;
    g.skips.clear(); g.audited.delete(def.name); g.audit({ def, zone: 'battlefield', id: -1, counters: {}, owner: g, controller: g });
    for (const [, rs] of g.skips) for (const r of rs) if (/never happens in play \(commits_crime\)/.test(r)) bad.push(c.name); }
  check('no crime card is recorded as an event that never happens', bad.length === 0, bad); }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
