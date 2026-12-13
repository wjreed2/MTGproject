#!/usr/bin/env node
'use strict';
// T172: top-2500 cards still unverified after T168's listing, played by name at three seats (me, op, op2: each seat the
// caster once), with a person-seat row where a choice is asked. Rows: scripts/fixtures/parts/t172-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t172-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Intuition', 'Gifts Ungiven', 'Hill Giant', 'Serra Angel', 'Shivan Dragon', 'Wind Drake', 'Lightning Bolt', 'Divination'];
const LIB = ['Hill Giant', 'Serra Angel', 'Shivan Dragon', 'Wind Drake'];
// the caster's library holds only LIB; every seat's chooseForOther is watched (who chose, how many)
const setup = (H, a) => {
  for (const n of ['Intuition', 'Gifts Ungiven']) H.put(a + ':' + n, 'hand');
  const g = H.G(a); g.you.library = g.you.library.filter(o => LIB.includes(o.def.name));
  const who = [];
  for (const s of S) { const P = H.G(s).pilot, f = P.chooseForOther; P.chooseForOther = function (gg, c, n, forG, to, src) { who.push(s + ' picks ' + n + ' of ' + c.length + ' to ' + to); return f.apply(this, arguments); }; }
  return who;
};
const zones = (H, a) => { const g = H.G(a); return 'hand ' + g.you.hand.filter(o => LIB.includes(o.def.name)).length + ' gy ' + g.you.graveyard.filter(o => LIB.includes(o.def.name)).length + ' lib ' + g.you.library.length; };
const ROWS = [
  // Intuition: "Search your library for three cards and reveal them. Target opponent chooses one. Put that card into your hand and the rest into your graveyard. Then shuffle."
  ['Intuition: the targeted opponent (not the other) picks one for my hand, two to my graveyard', (H, a, d) => { const w = setup(H, a); H.cast(a + ':Intuition', { aim: 'player:' + d }); return zones(H, a) + ' | ' + w.join('; '); },
    (a, d) => 'hand 1 gy 2 lib 1 | ' + d + ' picks 1 of 3 to hand'],
  ['Intuition: the other opponent as the target', (H, a, d, e) => { const w = setup(H, a); H.cast(a + ':Intuition', { aim: 'player:' + e }); return zones(H, a) + ' | ' + w.join('; '); },
    (a, d, e) => 'hand 1 gy 2 lib 1 | ' + e + ' picks 1 of 3 to hand'],
  // Gifts Ungiven: "Search your library for up to four cards with different names and reveal them. Target opponent chooses two of those cards. Put the chosen cards into your graveyard and the rest into your hand. Then shuffle."
  ['Gifts Ungiven: the targeted opponent bins two of four, two to my hand', (H, a, d) => { const w = setup(H, a); H.cast(a + ':Gifts Ungiven', { aim: 'player:' + d }); return zones(H, a) + ' | ' + w.join('; '); },
    (a, d) => 'hand 2 gy 2 lib 0 | ' + d + ' picks 2 of 4 to graveyard'],
  ['Gifts Ungiven: with two cards found, both go to the graveyard (no choice asked)', (H, a, d) => { const w = setup(H, a); const g = H.G(a); g.you.library = g.you.library.filter(o => o.def.name === 'Hill Giant' || o.def.name === 'Serra Angel'); H.cast(a + ':Gifts Ungiven', { aim: 'player:' + d }); return zones(H, a) + ' | ' + w.join('; '); },
    () => 'hand 0 gy 2 lib 0 | '],
];
// the person's seat: an AI caster targets me; I am asked which card goes to its hand
const PERSON = [
  ['Intuition (person is the target opponent): I choose Wind Drake for op\'s hand', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); setup(H, 'op'); H.G('op').you.library = H.G('op').you.library.filter(o => o.def.name !== 'Shivan Dragon'); H.ans.cards = 'Wind Drake';
    H.cast('op:Intuition', { aim: 'player:me' });
    const g = H.G('op'), lib = g.you.library.map(o => o.def.name);
    const found = LIB.filter(n => n !== 'Shivan Dragon' && !lib.includes(n));
    return 'hand ' + g.you.hand.filter(o => LIB.includes(o.def.name)).map(o => o.def.name) + ' gy ' + g.you.graveyard.filter(o => LIB.includes(o.def.name)).length + ' asked ' + H.asked.filter(q => /^cards: Intuition: choose 1 of op's cards/.test(q)).length + (found.includes('Wind Drake') ? '' : ' (Wind Drake not found)') + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
  }, 'hand Wind Drake gy 2 asked 1'],
];
const only = process.env.ROW;
let fails = 0, n = 0;
for (const [name, act, want] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got; n++;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a], N3[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    const w = want(a, NX[a], N3[a]);
    if (got !== w) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${w}\n  got:  ${got}`); }
  }
}
for (const [name, act, want] of PERSON) {
  if (only && !name.includes(only)) continue;
  let got; n++;
  try { got = String(act()); } catch (e) { got = 'ERR ' + e.message; }
  if (got !== want) { fails++; console.log(`FAIL ${name}\n  want: ${want}\n  got:  ${got}`); }
}
console.log(`sim-part-t172: ${n} checks, ${fails} failures`);
process.exit(fails ? 1 : 0);
