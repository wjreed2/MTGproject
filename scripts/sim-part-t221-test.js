#!/usr/bin/env node
'use strict';
// Part test T221 (top-10000 shard after T215: restrictions, cost changes, prevention, replacement, untap), each a general rule:
//  - read/restriction.js 'no_cast_chosen_mv': "Noncreature spells with mana value equal to the chosen number can't be cast"
//    (Sanctum Prelate): Table#cantCastWhy against the number its permanent chose as it entered; every player is held,
//    creature spells and other mana values are not.
//  - read/replacement.js read_elsewhere: Krark's Thumb (read/flip_coin.js def.coinThumb; rows in sim-part-coin-die-test),
//    "If a player would begin an extra turn, that player skips that turn instead" (read/skip_step.js def.skipStatic; rows in
//    sim-part-skip-step), a buyback line (keyword:buyback, K2): the replacement record is the other part's.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t221-cards.json')).cards;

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

// -- Sanctum Prelate: "As this creature enters, choose a number. Noncreature spells with mana value equal to the chosen number can't be cast." --
row('Sanctum Prelate: noncreature spells of the chosen mana value are banned for every player; creatures and other values are not', (H, a, d, e, L) => {
  H.G(a).pilot.chooseNumber = () => 1;
  const sp = H.put(a + ':Sanctum Prelate');
  check(L + ': chose 1', sp.chosenNumber === 1, sp.chosenNumber);
  check(L + ': d cannot cast Shock (MV 1)', !H.cast(d + ':Shock'));
  check(L + ': e cannot cast Opt (MV 1)', !H.cast(e + ':Opt'));
  check(L + ': a (its controller) cannot cast Opt either', !H.cast(a + ':Opt'));
  check(L + ': d casts Llanowar Elves (a creature, MV 1)', !!H.cast(d + ':Llanowar Elves'));
  check(L + ': e casts Divination (MV 3)', !!H.cast(e + ':Divination'));
  H.G(a).sacrifice(sp); H.settle();
  check(L + ': Prelate gone: d casts Shock', !!H.cast(d + ':Shock', { aim: 'player:' + e }));
  noGap(H, L);
});

// -- Capsize: "Buyback {3}. Return target permanent to its owner's hand." --
row('Capsize: with buyback paid it bounces its target and returns to its caster\'s hand; without, it goes to the graveyard', (H, a, d, e, L) => {
  const hg = H.put(d + ':Hill Giant');
  const cap = H.cast(a + ':Capsize', { aim: d + ':Hill Giant' });
  check(L + ': Hill Giant to d\'s hand', hg.zone === 'hand' && H.z(d, 'hand').includes('Hill Giant'), hg.zone);
  check(L + ': buyback paid (plenty of mana): Capsize back in a\'s hand', cap && cap.zone === 'hand' && H.z(a, 'hand').includes('Capsize'), cap && cap.zone);
  H.put(e + ':Hill Giant');
  const cap2 = H.cast(a + ':Capsize', { aim: e + ':Hill Giant', pool: ['U', 'U', 'C'] });
  check(L + ': {1}{U}{U} only: no buyback, e\'s Hill Giant bounced', H.z(e, 'hand').includes('Hill Giant'));
  check(L + ': Capsize in a\'s graveyard', cap2 && cap2.zone === 'graveyard', cap2 && cap2.zone);
  noGap(H, L);
});

// -- Gerrard's Hourglass Pendant: "{4}, {T}, Exile ~: Return to the battlefield tapped all artifact, creature, enchantment, and land
//    cards in your graveyard that were put there from the battlefield this turn." --
row('Gerrard\'s Hourglass Pendant: returns, tapped, only its controller\'s cards that went to the graveyard from the battlefield this turn', (H, a, d, e, L) => {
  const g = H.G(a); g.table.active = g;
  H.put(a + ':Gerrard\'s Hourglass Pendant');
  const hg = H.put(a + ':Hill Giant'), sr = H.put(a + ':Sol Ring');
  const le = H.find(a + ':Llanowar Elves'); g.move(le, 'graveyard'); H.settle();
  const dg = H.put(d + ':Hill Giant'); H.G(d).sacrifice(dg); H.settle();
  g.sacrifice(hg); g.sacrifice(sr); H.settle();
  check(L + ': activated', H.activate(a + ':Gerrard\'s Hourglass Pendant', 0, { pool: ['C', 'C', 'C', 'C'] }) === true);
  check(L + ': Hill Giant and Sol Ring back, tapped', H.bf(a).includes('Hill Giant(T)') && H.bf(a).includes('Sol Ring(T)'), H.bf(a));
  check(L + ': Llanowar Elves (from the library) stays in the graveyard', H.z(a, 'graveyard').includes('Llanowar Elves'), H.z(a, 'graveyard'));
  check(L + ': d\'s Hill Giant stays in d\'s graveyard', H.z(d, 'graveyard').includes('Hill Giant') && !H.bf(a).some(x => /Hill Giant/.test(x) && x !== 'Hill Giant(T)'), H.z(d, 'graveyard'));
  check(L + ': Pendant exiled', H.z(a, 'exile').includes('Gerrard\'s Hourglass Pendant'));
  noGap(H, L);
});

console.log(`sim-part-t221: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
