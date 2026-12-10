#!/usr/bin/env node
'use strict';
// "Players have no maximum hand size" (Anvil of Bogardan, Folio of Fancies, Price of Knowledge, The Second Doctor): every
// player's, whoever controls the permanent (read/restriction.js noMaxHandAll; Game#noMaxHand). Before 10 Dec only "You have
// no maximum hand size" was read. Real cards at a small table; no DB. Rows + CardIRs: scripts/fixtures/parts/gaps12.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const fx = require('./fixtures/parts/gaps12.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const deck = () => sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: c.name === 'Island' ? 30 : c.name === 'Memnite' ? 12 : 1 })) });
function pod(n) {
  const t = new Table(Array.from({ length: n || 3 }, (_, i) => ({ deck: deck(), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 3; x.turnSeq = 3; x.turnKey = 'y3'; x.phase = 'main2'; for (const c of x.you.hand.slice()) x.move(c, 'library'); for (let i = 0; i < 10; i++) x.move(x.you.library.find(o => o.def.name === 'Memnite'), 'hand'); }
  const put = (h, name) => { const o = h.you.library.find(x => x.def.name === name); h.move(o, 'battlefield'); return o; };
  return { t, g: t.games, put };
}

for (const name of ['Anvil of Bogardan', 'Folio of Fancies', 'Price of Knowledge']) {
  console.log(name);
  const { t, g, put } = pod(3);
  const src = put(g[1], name); for (const x of t.games) x.flush();
  check('its controller has no maximum hand size', g[1].noMaxHand());
  check('…and so does every other player', g[0].noMaxHand() && g[2].noMaxHand());
  t.active = g[0]; const out = g[0].cleanupHand();
  check('an opponent of its controller keeps all ten cards at cleanup', out.length === 0 && g[0].you.hand.length === 10, [out.length, g[0].you.hand.length]);
  g[1].move(src, 'graveyard'); for (const x of t.games) x.flush();
  check('when it leaves, the maximum is back: seven, three discarded', !g[0].noMaxHand() && g[0].cleanupHand().length === 3 && g[0].you.hand.length === 7, g[0].you.hand.length);
}

console.log('"You have no maximum hand size" stays the controller\'s only (Reliquary Tower)');
{
  const { t, g, put } = pod(2);
  put(g[1], 'Reliquary Tower'); for (const x of t.games) x.flush();
  check('its controller: none', g[1].noMaxHand());
  check('the other player: seven as usual', !g[0].noMaxHand() && g[0].cleanupHand().length === 3);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
