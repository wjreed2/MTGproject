#!/usr/bin/env node
'use strict';
// Part test T169 (ranks 2501-5000 of the top 5000), each a general rule:
//  - read/grant_keyword.js: "You may cast <colour> <kind> spells as though they had flash" (rd.colour; Game#flashOk tests it): Yeva.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t169-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// read/grant_keyword.js: "You may cast <colour> <kind> spells as though they had flash" (rd.colour, Game#flashOk)
row("Yeva, Nature's Herald: green creature spells may be cast as though they had flash; a red one may not", (H, a, d, e, L) => {
  H.put(a + ":Yeva, Nature's Herald");
  const fl = (s, n) => { const o = H.find(s + ':' + n); return !!H.G(s).flashOk(o.def, o); };
  check(L + ': Grizzly Bears (green): flash', fl(a, 'Grizzly Bears'));
  check(L + ': Hill Giant (red): no flash', !fl(a, 'Hill Giant'));
  check(L + ': d and e get no flash from my Yeva', !fl(d, 'Grizzly Bears') && !fl(e, 'Grizzly Bears'));
  H.t.active = H.G(d); for (const x of H.t.games) x.phase = 'main1';
  check(L + ': Grizzly Bears cast on d\'s turn', !!H.cast(a + ':Grizzly Bears', { keepTurn: true }) && H.bf(a).includes('Grizzly Bears'), H.bf(a));
  noGap(H, L);
});

console.log(`sim-part-t169: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
