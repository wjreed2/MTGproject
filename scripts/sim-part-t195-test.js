#!/usr/bin/env node
'use strict';
// Part test T195 (the top 5000), each a general rule:
//  - A subject of two, "<this card's name> (or ~ / this creature) and that creature", on a pump, a keyword grant and an
//    attack requirement (effects.js selfAndThat, read/pump.js selfAndThat): the source and the creature the ability's earlier
//    effect chose, both. Gogo, Mysterious Mime: before, the pump was unread, haste went to Gogo only and only the copied
//    creature had to attack.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a); a person-seat row for the "may".
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t195-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const life = H => S.map(s => H.G(s).you.life);

// -- Gogo, Mysterious Mime: begin combat, becomes a copy of Llanowar Elves; both get +2/+0, haste, attack --
row('Gogo copies Llanowar Elves: both 3/1 with haste attack, 6 damage to the opponents, a takes none', (H, a, d, e, L) => {
  const go = H.put(a + ':Gogo, Mysterious Mime'), el = H.put(a + ':Llanowar Elves');
  const l0 = life(H);
  H.turn(a, {});   // no attack scripted: both attack only because they must
  const l1 = life(H), lost = S.filter(s => s !== a).reduce((n, s) => n + l0[S.indexOf(s)] - l1[S.indexOf(s)], 0);
  check(L + ': both attacked (tapped)', go.tapped && el.tapped, [go.tapped, el.tapped]);
  check(L + ': opponents lost 6 (3 + 3)', lost === 6, [l0, l1]);
  check(L + ': a lost nothing', l1[S.indexOf(a)] === l0[S.indexOf(a)]);
  check(L + ': the copy and the pump ended (Gogo 2/2 again)', H.G(a).chars(go).power === 2 && H.G(a).chars(el).power === 1);
  noGap(H, L);
});
row('Gogo with no other creature: no copy, nothing pumped, nothing forced', (H, a, d, e, L) => {
  const go = H.put(a + ':Gogo, Mysterious Mime');
  const l0 = life(H);
  H.turn(a, {});
  check(L + ': no one lost life', JSON.stringify(life(H)) === JSON.stringify(l0), [l0, life(H)]);
  check(L + ': Gogo not forced to attack', !go.tapped);
});
person('Gogo, person declines the may: no copy, no pump, nothing forced', (H, L) => {
  H.ans = { may: false };
  const go = H.put('me:Gogo, Mysterious Mime'), el = H.put('me:Llanowar Elves');
  const l0 = life(H);
  H.turn('me', {});
  check(L + ': the may was asked', H.asked.some(q => /^may: Gogo/.test(q)), H.asked);
  check(L + ': nobody attacked', !go.tapped && !el.tapped && JSON.stringify(life(H)) === JSON.stringify(l0), [go.tapped, el.tapped, life(H)]);
  noGap(H, L);
});
person('Gogo, person accepts: each must-attack creature asks whom it attacks; 3 + 3 to op', (H, L) => {
  H.ans = { may: true, targets: { seq: ['Llanowar Elves', 'op', 'op'] } };
  const go = H.put('me:Gogo, Mysterious Mime'), el = H.put('me:Llanowar Elves');
  const l0 = H.G('op').you.life, o2 = H.G('op2').you.life;
  H.turn('me', {});
  check(L + ': Gogo and the Elves each asked', H.asked.filter(q => /must attack this combat/.test(q)).length === 2, H.asked);
  check(L + ': op lost 6', l0 - H.G('op').you.life === 6, [l0, H.G('op').you.life]);
  check(L + ': op2 untouched', H.G('op2').you.life === o2);
  check(L + ': both tapped', go.tapped && el.tapped);
  noGap(H, L);
});

console.log(`sim-part-t195: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
