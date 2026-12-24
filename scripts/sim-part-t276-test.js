#!/usr/bin/env node
'use strict';
// Part test T276: leaving at the same time as others (a sweeper), a creature's last known power and toughness, its last known
// information and whether it was a creature are as the batch began (603.10a, 608.2h; Game#batchSnap), not as each one moved:
// a lord that leaves first in the same batch still counts. Three seats (me, op, op2): the card's controller on each seat.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t276-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const DECK = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const obj = (H, s, name) => H.G(s).bf.find(o => o.def.name === name);
const cnt = (H, s, name, k) => { const o = obj(H, s, name); return o ? ((o.counters || {})[k] || 0) : null; };
const life = (H, s) => H.G(s).you.life;
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// -- Bottle Golems: "When this creature dies, you gain life equal to its power." Master of Etherium: other artifact creatures get +1/+1 --
row('Master of Etherium first, Wrath of God: the Golems were 4/4 as the batch began, gain 4', (H, a, d, e, L) => {
  H.put(a + ':Master of Etherium'); H.put(a + ':Bottle Golems'); H.put(d + ':Hill Giant'); H.settle();
  const l0 = [life(H, a), life(H, d), life(H, e)];
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': gained 4', life(H, a) - l0[0] === 4, life(H, a) - l0[0]);
  check(L + ': WHO: next seat unchanged', life(H, d) === l0[1], life(H, d) - l0[1]);
  check(L + ': WHO: third seat unchanged', life(H, e) === l0[2], life(H, e) - l0[2]);
  noGap(H, L);
});
row('Golems first, Master second, Wrath of God: still 4', (H, a, d, e, L) => {
  H.put(a + ':Bottle Golems'); H.put(a + ':Master of Etherium'); H.settle();
  const l0 = life(H, a);
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': gained 4', life(H, a) - l0 === 4, life(H, a) - l0);
});
row('Master murdered first, then the Golems die alone: 3', (H, a, d, e, L) => {
  H.put(a + ':Master of Etherium'); H.put(a + ':Bottle Golems'); H.settle();
  H.cast(a + ':Murder', { aim: a + ':Master of Etherium', keepTurn: true }); H.settle();
  const l0 = life(H, a);
  H.G(a).destroy(obj(H, a, 'Bottle Golems')); H.settle();
  check(L + ': gained 3', life(H, a) - l0 === 3, life(H, a) - l0);
});
row('Another seat\'s Master does not pump the Golems: 3', (H, a, d, e, L) => {
  H.put(d + ':Master of Etherium'); H.put(a + ':Bottle Golems'); H.settle();
  const l0 = life(H, a);
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': gained 3', life(H, a) - l0 === 3, life(H, a) - l0);
});

console.log(`sim-part-t276: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
