#!/usr/bin/env node
'use strict';
// Part test T273: leaving the battlefield at the same time as others (a sweeper), each permanent is as the batch began
// (603.10a, Game#batchSnap): a lord's granted undying, a conditional self-granted persist, and a granted "whenever another
// creature dies" still apply even when the grant's source (or the condition's creature) left earlier in the same batch.
// Three seats (me, op, op2): each row runs with the card's controller on each seat, the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t273-cards.json')).cards;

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
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// -- Mikaeus, the Unhallowed: "Other non-Human creatures you control get +1/+1 and have undying." Mikaeus leaves first --
row('Mikaeus first, Wrath of God: the Giant and the Goliath had undying as the batch began, both return with a +1/+1 counter', (H, a, d, e, L) => {
  H.put(a + ':Mikaeus, the Unhallowed'); H.put(a + ':Hill Giant'); H.put(a + ':Zombie Goliath'); H.put(d + ':Zombie Goliath'); H.settle();
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': Hill Giant back with +1/+1', cnt(H, a, 'Hill Giant', '+1/+1') === 1, H.bf(a));
  check(L + ': Zombie Goliath back with +1/+1', cnt(H, a, 'Zombie Goliath', '+1/+1') === 1, H.bf(a));
  check(L + ': Mikaeus (a Human) stays dead', !obj(H, a, 'Mikaeus, the Unhallowed') && H.z(a, 'graveyard').includes('Mikaeus, the Unhallowed'));
  check(L + ': WHO: the next seat\'s Goliath stays dead', !obj(H, d, 'Zombie Goliath') && H.z(d, 'graveyard').includes('Zombie Goliath'), H.bf(d));
  check(L + ': WHO: nothing on the third seat', H.bf(e).length === 0, H.bf(e));
  noGap(H, L);
});
row('Mikaeus murdered first, then the Giant dies alone: no undying any more', (H, a, d, e, L) => {
  H.put(a + ':Mikaeus, the Unhallowed'); H.put(a + ':Hill Giant'); H.settle();
  H.cast(a + ':Murder', { aim: a + ':Mikaeus, the Unhallowed', keepTurn: true }); H.settle();
  H.G(a).destroy(obj(H, a, 'Hill Giant')); H.settle();
  check(L + ': Hill Giant stays dead', !obj(H, a, 'Hill Giant') && H.z(a, 'graveyard').includes('Hill Giant'), H.bf(a));
});

// -- Rattleblaze Scarecrow: "This creature has persist as long as you control a black creature." The black creature leaves first --
row('Gray Merchant first, Wrath of God: the Scarecrow had persist as the batch began, it returns with a -1/-1 counter', (H, a, d, e, L) => {
  H.put(a + ':Gray Merchant of Asphodel'); H.put(a + ':Rattleblaze Scarecrow'); H.settle();
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': Scarecrow back with -1/-1', cnt(H, a, 'Rattleblaze Scarecrow', '-1/-1') === 1, H.bf(a));
  check(L + ': WHO: not on another seat', !obj(H, d, 'Rattleblaze Scarecrow') && !obj(H, e, 'Rattleblaze Scarecrow'));
  noGap(H, L);
});
row('Scarecrow alone (no black creature), Wrath of God: no persist', (H, a, d, e, L) => {
  H.put(a + ':Rattleblaze Scarecrow'); H.put(d + ':Gray Merchant of Asphodel'); H.settle();
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': Scarecrow stays dead (another seat\'s black creature does not count)', !obj(H, a, 'Rattleblaze Scarecrow'), H.bf(a));
});

// -- Expedition Diviner: 'As long as you control another Wizard, this creature has "When this creature dies, draw a card."' --
row('Prodigal Sorcerer first, Wrath of God: the Diviner had the grant as the batch began, its controller draws 1', (H, a, d, e, L) => {
  H.put(a + ':Prodigal Sorcerer'); H.put(a + ':Expedition Diviner'); H.settle();
  const h0 = [H.z(a, 'hand').length, H.z(d, 'hand').length, H.z(e, 'hand').length];
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': drew 1', H.z(a, 'hand').length - h0[0] === 1, H.z(a, 'hand').length - h0[0]);
  check(L + ': WHO: the next seat drew nothing', H.z(d, 'hand').length === h0[1]);
  check(L + ': WHO: the third seat drew nothing', H.z(e, 'hand').length === h0[2]);
  noGap(H, L);
});

// -- Necrosynthesis: 'Enchanted creature has "Whenever another creature dies, put a +1/+1 counter on this creature."' --
row('Necrosynthesis on a Goliath that dies first in Wrath of God: it sees the other three creatures die (any seat)', (H, a, d, e, L) => {
  H.put(a + ':Zombie Goliath'); H.put(a + ':Hill Giant'); H.put(a + ':Llanowar Elves'); H.put(d + ':Hill Giant'); H.settle();
  H.cast(a + ':Necrosynthesis', { aim: a + ':Zombie Goliath', keepTurn: true }); H.settle();
  const n0 = H.log(/Zombie Goliath triggers \(dies\)/, 999).length;
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  const n = H.log(/Zombie Goliath triggers \(dies\)/, 999).length - n0;
  check(L + ': three triggers (not its own death)', n === 3, n);
  noGap(H, L);
});

console.log(`sim-part-t273: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
