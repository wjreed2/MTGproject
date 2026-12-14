#!/usr/bin/env node
'use strict';
// Part test T251 (rank <= 10000 shard: words:quantity), played on three seats: every row runs with the card's controller on
// each seat (a), the others on d and e. An activated ability that sacrifices as its cost counts "the sacrificed creature's
// <stat>" from the permanent it sacrificed (Game#activate ctx.sacrificed), as it last existed.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t251-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Plains x12']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const toks = (H, s, re) => H.G(s).bf.filter(o => re.test(o.def.name) && o.isToken).map(o => { const c = H.G(s).chars(o); return c.power + '/' + c.toughness; });

// -- Geralf, Visionary Stitcher: "{U}, {T}, Sacrifice another nontoken creature: Create an X/X blue Zombie creature token, where
//    X is the sacrificed creature's toughness." Sapling of Colfenor (2/5) sacrificed: a 5/5 (its toughness, not its power) --
row('Geralf: a sacrifices Sapling of Colfenor (2/5): a 5/5 Zombie for a, none for d or e', (H, a, d, e, L) => {
  H.put(a + ':Geralf, Visionary Stitcher'); H.put(a + ':Sapling of Colfenor');
  check(L + ': activated', H.activate(a + ':Geralf, Visionary Stitcher', 0, { pool: ['U'] }) === true);
  check(L + ': Sapling sacrificed', H.z(a, 'graveyard').includes('Sapling of Colfenor'), H.bf(a));
  check(L + ': one 5/5 Zombie token', JSON.stringify(toks(H, a, /Zombie/)) === '["5/5"]', toks(H, a, /Zombie/));
  check(L + ': no token for d / e', toks(H, d, /Zombie/).length + toks(H, e, /Zombie/).length === 0);
  noGap(H, L);
});
row('Geralf: a sacrifices Hill Giant (3/3): a 3/3 Zombie', (H, a, d, e, L) => {
  H.put(a + ':Geralf, Visionary Stitcher'); H.put(a + ':Hill Giant');
  H.activate(a + ':Geralf, Visionary Stitcher', 0, { pool: ['U'] });
  check(L + ': one 3/3 Zombie token', JSON.stringify(toks(H, a, /Zombie/)) === '["3/3"]', toks(H, a, /Zombie/));
  noGap(H, L);
});
row('Geralf: no other nontoken creature: not activatable', (H, a, d, e, L) => {
  H.put(a + ':Geralf, Visionary Stitcher'); H.put(d + ':Hill Giant');
  check(L + ': not activated', H.activate(a + ':Geralf, Visionary Stitcher', 0, { pool: ['U'] }) === null);
  check(L + ': d keeps Hill Giant', H.bf(d).includes('Hill Giant'));
});

// -- Ooze Garden: "{1}{G}, Sacrifice a non-Ooze creature: Create an X/X green Ooze creature token, where X is the sacrificed
//    creature's power. Activate only as a sorcery." Sapling (2/5): a 2/2 (its power) --
row('Ooze Garden: a sacrifices Sapling of Colfenor (2/5): a 2/2 Ooze for a', (H, a, d, e, L) => {
  H.put(a + ':Ooze Garden'); H.put(a + ':Sapling of Colfenor'); H.G(a).phase = 'main1';
  check(L + ': activated', H.activate(a + ':Ooze Garden', 0, { pool: ['G', 'C'] }) === true);
  check(L + ': Sapling sacrificed', H.z(a, 'graveyard').includes('Sapling of Colfenor'), H.bf(a));
  check(L + ': one 2/2 Ooze token', JSON.stringify(toks(H, a, /Ooze$/)) === '["2/2"]', toks(H, a, /Ooze$/));
  check(L + ': no token for d / e', toks(H, d, /Ooze$/).length + toks(H, e, /Ooze$/).length === 0);
  noGap(H, L);
});
row('Ooze Garden: a sacrifices Hill Giant (3/3): a 3/3 Ooze', (H, a, d, e, L) => {
  H.put(a + ':Ooze Garden'); H.put(a + ':Hill Giant'); H.G(a).phase = 'main1';
  H.activate(a + ':Ooze Garden', 0, { pool: ['G', 'C'] });
  check(L + ': one 3/3 Ooze token', JSON.stringify(toks(H, a, /Ooze$/)) === '["3/3"]', toks(H, a, /Ooze$/));
  noGap(H, L);
});

console.log(`sim-part-t251: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
