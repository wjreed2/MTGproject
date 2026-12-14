#!/usr/bin/env node
'use strict';
// Part test T216 (rank <= 10000: tokens, copies, type and P/T changes, attach), each a general rule:
//  - playtest-card-lock.js useGaps: an amass's own Army (the reminder's "create a 0/0 black Zombie Army" filed as a token whose
//    abilities are its subtypes) is made by the amass keyword action, never from the spec's words (as tokenTextGaps already said).
//  - read/amount.js parse: a counted filter naming the card itself ("for each Equipment attached to Kemba") is the source.
//  - rules.js compileEffect: "target [attacking] creature gains <keyword> until end of turn" in a token's granted trigger.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t216-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const armies = (H, s) => H.G(s).bf.filter(o => o.isToken && o.def.subLc.includes('army'));
const ctr = o => (o && o.counters && o.counters['+1/+1']) || 0;

// -- Commence the Endgame: "Draw two cards, then amass Zombies X, where X is the number of cards in your hand." --
row('Commence the Endgame: draws two, then a 0/0 Zombie Army with X counters, X = cards in hand after the draw', (H, a, d, e, L) => {
  H.put(a + ':Hill Giant', 'hand'); H.put(a + ':Ornithopter', 'hand');
  H.cast(a + ':Commence the Endgame');
  const hand = H.G(a).you.hand.length, ar = armies(H, a);
  check(L + ': hand is the two kept + two drawn', hand === 4, H.z(a, 'hand'));
  check(L + ': one Army, a Zombie, with X counters', ar.length === 1 && ar[0].def.subLc.includes('zombie') && ctr(ar[0]) === hand, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': d and e get no Army', !armies(H, d).length && !armies(H, e).length);
  noGap(H, L);
});
// -- Dunland Crebain: "When this creature enters, amass Orcs 2." --
row('Dunland Crebain: each one entering amasses Orcs 2 on the same Army', (H, a, d, e, L) => {
  H.cast(a + ':Dunland Crebain');
  let ar = armies(H, a);
  check(L + ': a 0/0 Orc Army with two counters', ar.length === 1 && ar[0].def.subLc.includes('orc') && ctr(ar[0]) === 2 && H.pt(a + ':' + ar[0].def.name) === '2/2', ar.map(o => [o.def.name, ctr(o)]));
  H.G(a).move(H.G(a).bf.find(o => o.def.name === 'Dunland Crebain'), 'hand'); H.settle();
  H.cast(a + ':Dunland Crebain');
  ar = armies(H, a);
  check(L + ': the second amass puts two more on the same Army', ar.length === 1 && ctr(ar[0]) === 4, ar.map(o => [o.def.name, ctr(o)]));
  check(L + ': d and e get no Army', !armies(H, d).length && !armies(H, e).length);
  noGap(H, L);
});
// -- Kemba, Kha Regent: "At the beginning of your upkeep, create a 2/2 white Cat creature token for each Equipment attached to Kemba." --
const cats = (H, s) => H.G(s).bf.filter(o => o.isToken && o.def.name === 'Cat');
row('Kemba: two Equipment on Kemba, one on another creature: two Cats in a\'s upkeep, none in d\'s', (H, a, d, e, L) => {
  const k = H.put(a + ':Kemba, Kha Regent'), gi = H.put(a + ':Hill Giant');
  H.put(a + ':Bonesplitter', 'battlefield', { attachTo: k }); H.put(a + ':Short Sword', 'battlefield', { attachTo: k });
  H.put(d + ':Bonesplitter', 'battlefield', { attachTo: H.put(d + ':Hill Giant') });
  check(L + ': both a\'s Equipment are on Kemba', H.G(a).bf.filter(o => o.attachedTo === k).length === 2);
  H.turn(d, {});
  check(L + ': no Cat in d\'s upkeep', cats(H, a).length === 0 && cats(H, d).length === 0);
  H.turn(a, {});
  check(L + ': two 2/2 white Cats for a', cats(H, a).length === 2 && cats(H, a).every(o => H.G(a).chars(o).power === 2 && (o.def.colors || []).includes('W')), H.bf(a));
  check(L + ': none for d or e', cats(H, d).length === 0 && cats(H, e).length === 0);
  void gi; noGap(H, L);
});
row('Kemba: no Equipment attached (one on another creature): no Cat', (H, a, d, e, L) => {
  H.put(a + ':Kemba, Kha Regent'); const gi = H.put(a + ':Hill Giant');
  H.put(a + ':Bonesplitter', 'battlefield', { attachTo: gi });
  H.turn(a, {});
  check(L + ': no Cat', cats(H, a).length === 0, H.bf(a));
  noGap(H, L);
});
// -- Gwaihir: end step, if you gained 3 or more life this turn, a 3/3 Bird with flying and "Whenever this token attacks, target
//    attacking creature gains flying until end of turn." --
row('Gwaihir: the Bird made after a 3-life gain; when the Bird attacks, the other attacker gains flying until end of turn', (H, a, d, e, L) => {
  H.put(a + ':Gwaihir, Greatest of the Eagles'); H.put(a + ':Hill Giant');
  H.turn(a, { main1() { H.G(a).gainLife(3); } });
  const bird = H.G(a).bf.find(o => o.isToken && o.def.name === 'Bird');
  check(L + ': a 3/3 flying Bird', !!bird && H.G(a).chars(bird).power === 3 && H.G(a).chars(bird).keywords.has('flying'), H.bf(a));
  check(L + ': the Bird has its attack trigger built', !!bird && (bird.def.abilities || []).some(x => x.kind === 'triggered' && x.trigger.event === 'attack'));
  check(L + ': no Bird for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  if (bird) bird.sick = false;
  let flew = null;
  H.aim(H.G(a), a + ':Hill Giant');
  H.turn(a, { attack: [[a + ':Bird', d], [a + ':Hill Giant', d]], main2() { const gi = H.G(a).bf.find(o => o.def.name === 'Hill Giant'); flew = !!gi && H.G(a).chars(gi).keywords.has('flying'); } });
  check(L + ': Hill Giant had flying after the attack', flew === true, flew);
  const gi = H.G(a).bf.find(o => o.def.name === 'Hill Giant');
  check(L + ': and lost it at end of turn', !!gi && !H.G(a).chars(gi).keywords.has('flying'));
  noGap(H, L);
});
row('Gwaihir: only 2 life gained: no Bird', (H, a, d, e, L) => {
  H.put(a + ':Gwaihir, Greatest of the Eagles');
  H.turn(a, { main1() { H.G(a).gainLife(2); } });
  check(L + ': no Bird', !H.G(a).bf.some(o => o.isToken), H.bf(a));
  noGap(H, L);
});

console.log(`sim-part-t216: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
