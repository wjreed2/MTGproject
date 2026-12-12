#!/usr/bin/env node
'use strict';
// Vren, the Relentless and a commander (found in a game, 9 Dec): "create X Rats, where X is the number of creatures that
// were exiled under your opponents' control this turn". A commander that is exiled, or that would die while Vren exiles it
// instead, is exiled first and only then moved to the command zone by its owner (903.9a), so it counts.
// Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/vren-commander.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/vren-commander.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat([Object.assign({}, row('Swamp'), { qty: 30 })]) });
function pod(vren) {
  const seats = [['Vren, the Relentless', 'Murder', 'Swords to Plowshares', 'Plains'], []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const g = t.games[0], op = t.games[1];
  const putIn = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => h.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); return ob; };
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  if (vren) putIn(g, 'Vren, the Relentless');
  const cmd = putIn(op, 'Grizzly Bears');
  settle();
  const cast = name => { g.you.pool.length = 0; for (let i = 0; i < 8; i++) g.you.pool.push('WUBRG'); const o = putIn(g, name, 'hand'); const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(); } g.you.pool.length = 0; return !!info; };
  return { t, g, op, cmd, cast, settle };
}
const rats = g => g.bf.filter(o => o.isToken && o.def.name === 'Rat').length;
const endStep = (t, g, settle) => { g.emit('end_step', {}); settle(); };

console.log('Vren, the Relentless: an opponent\'s commander');
{
  const { t, g, op, cmd, cast } = pod(true);
  check('the opponent\'s commander is on the battlefield as a commander', cmd.isCommander && cmd.zone === 'battlefield', [cmd.isCommander, cmd.zone]);
  check('Murder is cast on it', cast('Murder'));
  check('it would die, Vren exiles it instead (its owner may then move it to the command zone, 903.9a)', cmd.zone === 'exile' || cmd.zone === 'command', cmd.zone);
  check('it was exiled under an opponent\'s control this turn: X is 1', t.exiledFromOthers(g) === 1, t.exiledFromOthers(g));
  check('its owner counts no exile of an opponent\'s creature', t.exiledFromOthers(op) === 0, t.exiledFromOthers(op));
}
{
  const { t, g, cmd, cast } = pod(true);
  check('Swords to Plowshares exiles the commander: it counts too', cast('Swords to Plowshares') && (cmd.zone === 'exile' || cmd.zone === 'command') && t.exiledFromOthers(g) === 1, [cmd.zone, t.exiledFromOthers(g)]);
}
{
  const { t, g, op, cmd, settle } = pod(true);
  op.sacrifice(cmd); settle();
  check('a sacrificed commander would die, so Vren exiles it: X is 1', cmd.zone !== 'battlefield' && t.exiledFromOthers(g) === 1, [cmd.zone, t.exiledFromOthers(g)]);
}
{
  const { t, g, op, cmd, settle } = pod(true);
  cmd.damage = 5; op.dirty(); settle(); op.sba && op.sba(); settle();
  check('a commander with lethal damage would die, so Vren exiles it: X is 1', cmd.zone !== 'battlefield' && t.exiledFromOthers(g) === 1, [cmd.zone, t.exiledFromOthers(g)]);
}
{
  const { t, g, op, cmd, settle } = pod(false);
  op.sacrifice(cmd); settle();
  check('without Vren a sacrificed commander was not exiled: X is 0', cmd.zone !== 'battlefield' && t.exiledFromOthers(g) === 0, [cmd.zone, t.exiledFromOthers(g)]);
}
{
  const { t, g, cmd, cast } = pod(false);
  check('without Vren a destroyed commander dies (not exiled): X is 0', cast('Murder') && cmd.zone !== 'battlefield' && t.exiledFromOthers(g) === 0, [cmd.zone, t.exiledFromOthers(g)]);
}
{
  const { t, g, op, cmd } = pod(true);
  op.move(cmd, 'hand');
  check('a commander returned to hand was not exiled: X is 0', t.exiledFromOthers(g) === 0, [cmd.zone, t.exiledFromOthers(g)]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
