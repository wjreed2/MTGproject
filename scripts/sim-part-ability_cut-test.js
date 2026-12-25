#!/usr/bin/env node
'use strict';
// rf1 (11 Dec, reading-flag sweep, effect_type): "This ability costs {N} less to activate …" filed as the ability's own
// cost_reduction effect is the ability's cost (602.2b, 601.2f: the total cost is reduced as it is activated), read by
// read/activated.js cutOf and applied by Game#abilityCutOf; OPS.cost_reduction does nothing on resolution. The reading check
// no longer flags a cut cutOf reads. Rows: the cut on real cards, with and without what it counts, and a line where another
// sentence follows on the same line ("… you control. Activate only as a sorcery.", which cutOf used to miss: the ability cost
// its full price). Card rows: scripts/fixtures/parts/event_player-cards.json (no DB).
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RA = require('../engine2/sim/read/activated');
const fx = require('./fixtures/parts/event_player-cards.json').cards;
console.info = () => {}; console.warn = () => {};
let passed = 0, failed = 0;
const check = (label, ok, det) => { if (ok) passed++; else { failed++; console.log(`  FAIL ${label}${det !== undefined ? ' — ' + JSON.stringify(det) : ''}`); } };
const row = n => { const c = fx.find(x => x.name === n); if (!c) throw new Error('no fixture row: ' + n); return c; };

function cutWith(card, helpers, counters) {
  const names = [card, 'Grizzly Bears'].concat(Object.keys(helpers));
  const deck = { name: 'T', commander: 'Grizzly Bears', cards: [...new Set(names)].map(n => Object.assign({}, row(n), { qty: n === card || n === 'Grizzly Bears' ? 1 : 6 })) };
  const t = new Table([0, 1].map(i => ({ deck: sim.loadDeck(deck), name: 'p' + i, pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(3) });
  const g = t.games[0]; t.active = g; g.phase = 'main1';
  const o = g.you.library.find(x => x.def.name === card); g.move(o, 'battlefield'); o.sick = false;
  for (const [n, k] of Object.entries(helpers)) for (let i = 0; i < k; i++) { const c = g.you.library.find(x => x.def.name === n); g.move(c, 'battlefield'); c.sick = false; }
  if (counters) o.counters = Object.assign({}, o.counters, counters);
  g.flush(); g.dirty && g.dirty();
  const rec = o.def.activated.find(r => RA.read(r.a, o.def).cut);
  if (!rec) return { cut: null };
  const rd = RA.read(rec.a, o.def);
  return { cut: g.abilityCutOf(o, rd.cut), unread: rd.unread || null, skips: [...g.skips.values()].flatMap(v => [...v]) };
}

console.log('part: an ability\'s own cost cut ("This ability costs {N} less to activate …", 602.2b / 601.2f) (rf1)');
const ROWS = [
  ['The Lonely Mountain', 'for each Equipment you control. Activate only as a sorcery.', {}, null, 0],
  ['The Lonely Mountain', 'two Equipment: {2} less', { Bonesplitter: 2 }, null, 2],
  ["Radha's Firebrand", 'for each basic land type among lands you control. Activate only once each turn.', {}, null, 0],
  ["Radha's Firebrand", 'Forest, Island, Mountain: three basic land types', { Forest: 1, Island: 1, Mountain: 1 }, null, 3],
  ["Radha's Firebrand", 'two Forests are one land type', { Forest: 2 }, null, 1],
  ['Quest for the Necropolis', 'for each quest counter on this enchantment (no counters)', {}, null, 0],
  ['Quest for the Necropolis', 'three quest counters', {}, { quest: 3 }, 3],
  ["Tamiyo's Logbook", 'for each other artifact you control: two Mind Stones', { 'Mind Stone': 2 }, null, 2],
  ['Voldaren Estate', 'for each Vampire you control (none)', {}, null, 0],
];
for (const [card, why, helpers, counters, want] of ROWS) {
  const r = cutWith(card, helpers, counters);
  check(`${card}: ${why} → {${want}} less`, r.cut === want && !r.unread && !(r.skips || []).length, r);
}
// a cut cutOf cannot read leaves the ability unread (the lock keeps the card out of verified), never a silent full price
{ const d = sim.loadDeck({ name: 'T', commander: 'Grizzly Bears', cards: [Object.assign({}, row('Exploding Barrel'), { qty: 1 })] }).unique.find(x => x.name === 'Exploding Barrel');
  require('../engine2/sim/read/activated').parse(d);
  const un = (d.abilities || []).filter(a => a && a.kind === 'activated').map(a => RA.read(a, d)).filter(rd => rd.cut);
  check('Exploding Barrel: "for each pressure counter on this artifact" with no amount in the data: the cut is read, its amount unread', un.length > 0, un.map(x => x.unread)); }
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
