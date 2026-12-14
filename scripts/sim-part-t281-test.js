#!/usr/bin/env node
'use strict';
// Part test T281 (top-10000 conditions), a general rule:
//  - read/trigger_damage.js sp.anyBy + damage-events.js instances: "<recipients> are dealt combat damage, if any of that damage
//    was dealt by a Warrior" (Mindblade Render): an intervening if over the same damage batch; the trigger fires once for the
//    batch only when one of its records has such a source (a Warrior), never for a batch of other sources, and never for damage
//    to its controller.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t281-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const DECK = ['Mindblade Render', 'Canyon Minotaur x2', 'Hill Giant x2', 'Mountain x20'];
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const hand = (H, s) => H.G(s).you.hand.length;

// a: Mindblade Render's controller; attackers in the attacking seat hit the next seat
for (const [who, atk, want] of [['a Warrior and a Giant', ['Canyon Minotaur', 'Hill Giant'], 1], ['two Warriors', ['Canyon Minotaur', 'Canyon Minotaur'], 1], ['a Giant only', ['Hill Giant'], 0]]) {
  row(`Mindblade Render: ${who} hit an opponent`, (H, a, d, e, L) => {
    H.put(a + ':Mindblade Render'); const objs = atk.map(n => H.put(a + ':' + n)); for (const o of objs) o.sick = false;
    H.settle(); const h0 = hand(H, a), l0 = H.G(a).you.life, dl = H.G(d).you.life;
    const refs = []; { const seen = {}; for (const n of atk) { seen[n] = (seen[n] || 0); refs.push(a + ':' + n + (seen[n]++ ? '#' + seen[n] : '')); } }
    H.turn(a, { attack: refs.map(r => [r, d]) });
    check(L + ': the defender took damage', H.G(d).you.life < dl, H.life());
    check(L + ': drew ' + want + ' (draw step +1)', hand(H, a) - h0 === 1 + want, [h0, hand(H, a)]);
    check(L + ': lost ' + want + ' life', l0 - H.G(a).you.life === want, H.life());
    noGap(H, L);
  });
}
// negative: an opponent's Warrior hits Mindblade Render's controller (not "your opponents")
row('Mindblade Render: an opponent\'s Warrior hits its controller', (H, a, d, e, L) => {
  H.put(a + ':Mindblade Render'); const m = H.put(e + ':Canyon Minotaur'); m.sick = false; H.settle();
  const h0 = hand(H, a), l0 = H.G(a).you.life;
  H.turn(e, { attack: [[e + ":Canyon Minotaur", a]] });
  check(L + ': its controller took 3', l0 - H.G(a).you.life === 3, H.life());
  check(L + ': no card drawn', hand(H, a) === h0, [h0, hand(H, a)]);
  noGap(H, L);
});

console.log(`sim-part-t281: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
