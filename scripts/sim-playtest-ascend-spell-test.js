#!/usr/bin/env node
'use strict';
// Ascend on an instant or sorcery (702.131a): as the spell resolves, a player with ten or more permanents gets the city's
// blessing for the rest of the game, and the spell's own "if you have the city's blessing" sees it. Real cards; no DB.
// Rows + CardIRs: scripts/fixtures/parts/gaps14.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/gaps14.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const deck = () => sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: /^(Island|Plains)$/.test(c.name) ? 20 : c.name === 'Memnite' ? 12 : 1 })) });
function pod(perms) {
  const t = new Table([0, 1].map(i => ({ deck: deck(), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 4; x.turnSeq = 4; x.turnKey = 'y4'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g;
  for (let i = 0; i < perms; i++) { const o = g.you.library.find(x => x.def.name === (i < 5 ? 'Island' : 'Memnite')); g.move(o, 'battlefield'); o.sick = false; }
  for (const x of t.games) x.flush();
  const cast = n => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'hand'); g.you.pool.length = 0; for (let i = 0; i < 6; i++) g.you.pool.push('WUBRG'); g.cast(o, g.castable(o, 'hand')); for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush(); return o; };
  return { t, g, cast };
}

{
  const { g, cast } = pod(10), h0 = g.you.hand.length;
  cast('Secrets of the Golden City');
  check('ten permanents: Secrets of the Golden City gives the blessing and draws three', g.you.blessing && g.you.hand.length === h0 + 3, [g.you.blessing, g.you.hand.length - h0]);
}
{
  const { g, cast } = pod(9), h0 = g.you.hand.length;
  cast('Secrets of the Golden City');
  check('nine permanents: no blessing, draws two', !g.you.blessing && g.you.hand.length === h0 + 2, [g.you.blessing, g.you.hand.length - h0]);
}
{
  const { g, cast } = pod(10);
  const m = g.bf.find(o => o.def.name === 'Memnite');
  cast('Pride of Conquerors');
  const c = g.chars(m);
  check('Pride of Conquerors at ten permanents: the blessing, and +2/+2 instead of +1/+1', g.you.blessing && c.power === 3 && c.toughness === 3, [g.you.blessing, c.power + '/' + c.toughness]);
}
{
  const { g, cast } = pod(10);
  cast('Secrets of the Golden City');
  for (const o of g.bf.filter(o => o.def.name === 'Memnite')) g.move(o, 'graveyard');
  g.flush();
  check('the blessing stays when the permanents are gone (for the rest of the game)', g.you.blessing && g.bf.length < 10);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
