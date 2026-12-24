#!/usr/bin/env node
'use strict';
// Part test T193 (the top 5000), each a general rule:
//  - "You may sacrifice a <type> or discard a [<type>] card. If you do, ..." (608.2d, 608.2c): one optional payment made either
//    way (read/optional.js payEither; read/modal.js 'pay_either' when the data filed it as two modes; effects.js payEither,
//    pilot / live choosePayEither). Declined or nothing to pay: what rides on it does not happen. Contract Hero (filed as a
//    pump behind a "may"; before, the pump always happened and nothing was sacrificed or discarded), Crypt Lurker, K'un-Lun
//    Warrior, Vision of Love, Reckless Detective, Highway Robbery (its draw inside each option), Chandra, Spark Hunter (+2).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e; person-seat
// rows (me human) where the rules give a choice.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t193-cards.json')).cards;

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
// a hand of n lands (no creature card) from the library
const lands = (H, s, n) => { const g = H.G(s); for (const c of g.you.library.filter(o => o.def.isLand).slice(0, n)) g.move(c, 'hand'); return g.you.hand.length; };
const tokens = (H, s, nm) => H.G(s).bf.filter(o => o.def.name === nm).length;
const gy = (H, s) => H.G(s).you.graveyard.length;

// -- Contract Hero: attacks; may sacrifice an artifact or discard a card; if so +2/+0 --
row('Contract Hero: a sacrifices its Treasure (a token) and the Hero hits d for 4; Ornithopter kept, e untouched', (H, a, d, e, L) => {
  H.put(a + ':Contract Hero'); H.put(a + ':Ornithopter');
  check(L + ': a Treasure was made', tokens(H, a, 'Treasure') === 1);
  const d0 = H.G(d).you.life, e0 = H.G(e).you.life;
  H.turn(a, { attack: [[a + ':Contract Hero', d]] });
  check(L + ': the Treasure is gone', tokens(H, a, 'Treasure') === 0);
  check(L + ': Ornithopter kept', !!H.ref(a + ':Ornithopter').o);
  check(L + ': d lost 4', d0 - H.G(d).you.life === 4, [d0, H.G(d).you.life]);
  check(L + ': e lost nothing', H.G(e).you.life === e0);
  noGap(H, L);
});
row('Contract Hero: no artifact and an empty hand: nothing paid, the Hero hits d for 2', (H, a, d, e, L) => {
  H.put(a + ':Contract Hero'); const g = H.G(a); for (const t of g.bf.filter(o => o.def.name === 'Treasure')) g.sacrifice(t); H.settle();
  const d0 = H.G(d).you.life;
  H.turn(a, { main1: () => { for (const c of g.you.hand.slice()) g.move(c, 'exile'); }, attack: [[a + ':Contract Hero', d]] });   // (the drawn card too: the hand is empty)
  check(L + ': hand empty', g.you.hand.length === 0);
  check(L + ': d lost 2', d0 - H.G(d).you.life === 2, [d0, H.G(d).you.life]);
});
row('Contract Hero: no artifact, three cards in hand: a discards one and the Hero hits d for 4', (H, a, d, e, L) => {
  H.put(a + ':Contract Hero'); const g = H.G(a); for (const t of g.bf.filter(o => o.def.name === 'Treasure')) g.sacrifice(t); H.settle();
  lands(H, a, 3); const g0 = gy(H, a), d0 = H.G(d).you.life;
  H.turn(a, { attack: [[a + ':Contract Hero', d]] });
  check(L + ': a discarded one card', gy(H, a) === g0 + 1, [g0, gy(H, a)]);
  check(L + ': d lost 4', d0 - H.G(d).you.life === 4, [d0, H.G(d).you.life]);
});
person('Contract Hero: the person declines: Treasure kept, the Hero hits op for 2', (H, L) => {
  H.put('me:Contract Hero'); H.ans.pay_either = "Don't";
  const d0 = H.G('op').you.life;
  H.turn('me', { attack: [['me:Contract Hero', 'op']] });
  check(L + ': asked', H.asked.some(q => /^pay_either: Contract Hero: you may sacrifice an artifact or discard a card/.test(q)), H.asked);
  check(L + ': Treasure kept', tokens(H, 'me', 'Treasure') === 1);
  check(L + ': op lost 2', d0 - H.G('op').you.life === 2, [d0, H.G('op').you.life]);
});
person('Contract Hero: the person discards (not the Treasure): op lost 4, Treasure kept', (H, L) => {
  H.put('me:Contract Hero'); lands(H, 'me', 2); H.ans.pay_either = 'Discard a card';
  const d0 = H.G('op').you.life, g0 = gy(H, 'me');
  H.turn('me', { attack: [['me:Contract Hero', 'op']] });
  check(L + ': Treasure kept', tokens(H, 'me', 'Treasure') === 1);
  check(L + ': one card discarded', gy(H, 'me') === g0 + 1, [g0, gy(H, 'me')]);
  check(L + ': op lost 4', d0 - H.G('op').you.life === 4, [d0, H.G('op').you.life]);
});

// -- Crypt Lurker: enters; may sacrifice a creature or discard a creature card; if so draw --
row('Crypt Lurker: no creature card in hand: a sacrifices Ornithopter and draws one; d, e draw nothing', (H, a, d, e, L) => {
  H.put(a + ':Ornithopter'); lands(H, a, 2);
  const h0 = H.G(a).you.hand.length, dh = H.G(d).you.hand.length, eh = H.G(e).you.hand.length;
  H.put(a + ':Crypt Lurker');
  check(L + ': Ornithopter sacrificed', !H.ref(a + ':Ornithopter').o && H.z(a, 'graveyard').includes('Ornithopter'));
  check(L + ': a drew one', H.G(a).you.hand.length === h0 + 1, [h0, H.G(a).you.hand.length]);
  check(L + ': d and e drew none', H.G(d).you.hand.length === dh && H.G(e).you.hand.length === eh);
  noGap(H, L);
});
row('Crypt Lurker: nothing to pay (no other creature, lands in hand): no draw', (H, a, d, e, L) => {
  lands(H, a, 2); const h0 = H.G(a).you.hand.length;
  H.put(a + ':Crypt Lurker');
  check(L + ': Crypt Lurker itself kept', !!H.ref(a + ':Crypt Lurker').o);
  check(L + ': a drew none', H.G(a).you.hand.length === h0, [h0, H.G(a).you.hand.length]);
});
person('Crypt Lurker: the person discards Hill Giant (a creature card) and draws', (H, L) => {
  lands(H, 'me', 1); H.put('me:Hill Giant', 'hand'); H.put('me:Ornithopter');
  H.ans.pay_either = 'Discard a creature card';
  const h0 = H.G('me').you.hand.length;
  H.put('me:Crypt Lurker');
  check(L + ': Hill Giant discarded', H.z('me', 'graveyard').includes('Hill Giant'));
  check(L + ': Ornithopter kept', !!H.ref('me:Ornithopter').o);
  check(L + ': hand the same (one out, one drawn)', H.G('me').you.hand.length === h0, [h0, H.G('me').you.hand.length]);
});

// -- K'un-Lun Warrior: enters; may sacrifice an artifact or discard a card; if so draw --
row("K'un-Lun Warrior: no artifact, three cards: a discards one, draws one", (H, a, d, e, L) => {
  lands(H, a, 3); const h0 = H.G(a).you.hand.length, g0 = gy(H, a);
  H.put(a + ":K'un-Lun Warrior");
  check(L + ': one discarded', gy(H, a) === g0 + 1, [g0, gy(H, a)]);
  check(L + ': hand the same', H.G(a).you.hand.length === h0, [h0, H.G(a).you.hand.length]);
  noGap(H, L);
});
row("K'un-Lun Warrior: no artifact, empty hand: nothing paid, no draw", (H, a, d, e, L) => {
  const g = H.G(a); for (const c of g.you.hand.slice()) g.move(c, 'library');
  H.put(a + ":K'un-Lun Warrior");
  check(L + ': hand still empty', g.you.hand.length === 0, H.z(a, 'hand'));
});

// -- Vision of Love (sorcery): may sacrifice an artifact or discard a card; if so draw two --
row('Vision of Love: a sacrifices Ornithopter, draws two; d, e draw none', (H, a, d, e, L) => {
  H.put(a + ':Ornithopter'); const dh = H.G(d).you.hand.length, eh = H.G(e).you.hand.length;
  H.put(a + ':Vision of Love', 'hand'); const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Vision of Love');
  check(L + ': Ornithopter sacrificed', H.z(a, 'graveyard').includes('Ornithopter'));
  check(L + ': a drew two', H.G(a).you.hand.length === h0 - 1 + 2, [h0, H.G(a).you.hand.length]);
  check(L + ': d and e drew none', H.G(d).you.hand.length === dh && H.G(e).you.hand.length === eh);
  noGap(H, L);
});
person('Vision of Love: the person declines: no draw, Ornithopter kept', (H, L) => {
  H.put('me:Ornithopter'); lands(H, 'me', 2); H.put('me:Vision of Love', 'hand'); H.ans.pay_either = "Don't";
  const h0 = H.G('me').you.hand.length;
  H.cast('me:Vision of Love');
  check(L + ': Ornithopter kept', !!H.ref('me:Ornithopter').o);
  check(L + ': no draw', H.G('me').you.hand.length === h0 - 1, [h0, H.G('me').you.hand.length]);
});

// -- Reckless Detective: attacks; may pay; if so draw and +2/+0 --
row('Reckless Detective: sacrifices Ornithopter: a draws one, the Detective hits d for power+2', (H, a, d, e, L) => {
  H.put(a + ':Reckless Detective'); H.put(a + ':Ornithopter');
  const p0 = +H.pt(a + ':Reckless Detective').split('/')[0], d0 = H.G(d).you.life, e0 = H.G(e).you.life, g = H.G(a);
  H.turn(a, { main1: () => { g._h = g.you.hand.length; }, attack: [[a + ':Reckless Detective', d]] });
  check(L + ': Ornithopter sacrificed', H.z(a, 'graveyard').includes('Ornithopter'));
  check(L + ': d lost power + 2', d0 - H.G(d).you.life === p0 + 2, [p0, d0, H.G(d).you.life]);
  check(L + ': e lost nothing', H.G(e).you.life === e0);
  noGap(H, L);
});

// -- Highway Robbery: may discard a card or sacrifice a land; if so draw two (the draw is inside each option) --
row('Highway Robbery: a discards one, draws two', (H, a, d, e, L) => {
  lands(H, a, 3); H.put(a + ':Highway Robbery', 'hand'); const h0 = H.G(a).you.hand.length, g0 = gy(H, a), dh = H.G(d).you.hand.length;
  H.cast(a + ':Highway Robbery');
  check(L + ': one discarded (and the spell)', gy(H, a) === g0 + 2, [g0, gy(H, a)]);
  check(L + ': a drew two', H.G(a).you.hand.length === h0 - 2 + 2, [h0, H.G(a).you.hand.length]);
  check(L + ': d drew none', H.G(d).you.hand.length === dh);
  noGap(H, L);
});
person('Highway Robbery: the person sacrifices a land: draws two, hand untouched otherwise', (H, L) => {
  H.put('me:Forest'); H.put('me:Highway Robbery', 'hand'); H.ans.pay_either = 'Sacrifice a land';
  const h0 = H.G('me').you.hand.length;
  H.cast('me:Highway Robbery');
  check(L + ': Forest sacrificed', !H.ref('me:Forest').o, H.bf('me'));
  check(L + ': drew two', H.G('me').you.hand.length === h0 - 1 + 2, [h0, H.G('me').you.hand.length]);
});

// -- Chandra, Spark Hunter +2: may sacrifice an artifact or discard a card; if so draw --
row('Chandra +2: a sacrifices Ornithopter, draws one', (H, a, d, e, L) => {
  H.put(a + ':Ornithopter'); const ch = H.put(a + ':Chandra, Spark Hunter'); ch.counters.loyalty = 4;
  const h0 = H.G(a).you.hand.length;
  H.G(a).phase = 'main1'; H.activate(a + ':Chandra, Spark Hunter', 0, { loyalty: true });
  check(L + ': Ornithopter sacrificed', H.z(a, 'graveyard').includes('Ornithopter'));
  check(L + ': drew one', H.G(a).you.hand.length === h0 + 1, [h0, H.G(a).you.hand.length]);
  check(L + ': loyalty 6', ch.counters.loyalty === 6, ch.counters);
  noGap(H, L);
});

console.log(`sim-part-t193: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
