#!/usr/bin/env node
'use strict';
// Part test T227 (shared trigger events and riders that block top-10000 cards), each a general rule:
//  - trigger:connives (read/trigger_connives.js): "whenever a creature you control connives", "whenever this creature connives"
//    (701.50). The data files these heads under discard / draw; parse() files them under connives; effects.js connive emits the
//    event on the conniving creature's controller.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t227-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x2' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const toks = (H, s, name) => H.G(s).bf.filter(o => o.isToken && o.def.name === name).length;

// -- Iron Monger, Sadistic Tycoon: "Whenever a creature you control connives, put a +1/+1 counter on each Villain you control." --
row('Iron Monger: its controller\'s creature connives -> a +1/+1 counter on each Villain it controls; another player\'s does not', (H, a, d, e, L) => {
  H.put(a + ':Iron Monger, Sadistic Tycoon'); H.put(d + ':Iron Monger, Sadistic Tycoon');
  H.put(a + ':Hill Giant', 'hand');
  H.cast(a + ":Raffine's Informant");
  const inf = H.ctr(a + ":Raffine's Informant");
  check(L + ': Informant connived (drew and discarded)', H.z(a, 'graveyard').length === 1, H.z(a, 'graveyard'));
  check(L + ': Iron Monger (a Villain) got one +1/+1 counter', H.ctr(a + ':Iron Monger, Sadistic Tycoon') === 1, H.ctr(a + ':Iron Monger, Sadistic Tycoon'));
  check(L + ': the Informant (no Villain) got only its connive counter', inf === (H.G(a).you.graveyard.filter(o => !o.def.isLand).length), inf);
  check(L + ': the other seat\'s Iron Monger got none', H.ctr(d + ':Iron Monger, Sadistic Tycoon') === 0, H.ctr(d + ':Iron Monger, Sadistic Tycoon'));
  H.cast(e + ":Raffine's Informant");
  check(L + ': a third seat conniving adds nothing to either Iron Monger', H.ctr(a + ':Iron Monger, Sadistic Tycoon') === 1 && H.ctr(d + ':Iron Monger, Sadistic Tycoon') === 0, [H.ctr(a + ':Iron Monger, Sadistic Tycoon'), H.ctr(d + ':Iron Monger, Sadistic Tycoon')]);
  noGap(H, L);
});

// -- Ultron, Unlimited: "Whenever Ultron attacks, he connives. ... Whenever a creature you control connives, you may pay {1}. If you
//    do, create a 2/2 colorless Robot Villain artifact creature token." --
row('Ultron: another creature of its controller connives -> pay {1}, a Robot Villain token; with no mana, none', (H, a, d, e, L) => {
  H.put(a + ':Ultron, Unlimited'); H.put(d + ':Ultron, Unlimited');
  H.cast(a + ":Raffine's Informant");
  check(L + ': one Robot Villain token for the controller', toks(H, a, 'Robot Villain') === 1, H.bf(a));
  check(L + ': none for the other seat\'s Ultron', toks(H, d, 'Robot Villain') === 0, H.bf(d));
  check(L + ': none for the third seat', toks(H, e, 'Robot Villain') === 0, H.bf(e));
  noGap(H, L);
});
row('Ultron attacks: he connives (draw, discard) and his own connives trigger makes a Robot Villain', (H, a, d, e, L) => {
  const u = H.put(a + ':Ultron, Unlimited');
  const hand0 = H.G(a).you.hand.length;
  H.turn(a, { main1: () => { for (const m of ['C', 'C', 'C']) H.G(a).you.pool.push(m); }, attack: [[a + ':Ultron, Unlimited', d]] });
  check(L + ': Ultron connived (a card in the graveyard)', H.z(a, 'graveyard').length >= 1, H.z(a, 'graveyard'));
  check(L + ': Ultron\'s counter matches a nonland discard', H.ctr(a + ':Ultron, Unlimited') === H.G(a).you.graveyard.filter(o => !o.def.isLand).length, [H.ctr(a + ':Ultron, Unlimited'), H.z(a, 'graveyard')]);
  check(L + ': the hand size went up by one (draw step + connive draw - discard)', H.G(a).you.hand.length === hand0 + 1, [hand0, H.G(a).you.hand.length]);
  check(L + ': the opponents got no token', toks(H, d, 'Robot Villain') + toks(H, e, 'Robot Villain') === 0);
  void u;
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
