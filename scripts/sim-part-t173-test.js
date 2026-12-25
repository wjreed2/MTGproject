#!/usr/bin/env node
'use strict';
// T173: silent faults T167 found (the engine did the wrong thing and raised no gap), each fixed by a general rule, played
// at three seats (me, op, op2: each seat the caster once). Rows: scripts/fixtures/parts/t173-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t173-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Jaws of Defeat', 'Felothar the Steadfast', 'Predatory Impetus', 'Chainer, Nightmare Adept', 'Malanthrope',
  'Hill Giant', 'Raging Goblin', 'Serra Angel', 'Wind Drake', 'Llanowar Elves', 'Opt', 'Divination', 'Shivan Dragon', 'Ornithopter', 'Sol Ring',
  'Lord of the Pit', 'Giant Growth', 'Merfolk Looter', 'Grizzly Bears x2', 'Forest', 'Plains x4'];
const lost = (H, s) => 40 - H.G(s).you.life;
const lv = (H, a, d) => `me ${lost(H, a)} next ${lost(H, d)} other ${lost(H, N3[a])}`;
const hand = (H, a) => H.G(a).you.hand.length;
const noLand = xs => xs.filter(x => !/^(Plains|Forest|Island|Swamp|Mountain)/.test(x));
const ROWS = [
  // Jaws of Defeat: "Whenever a creature you control enters, target opponent loses life equal to the difference between that creature's power and its toughness."
  ['Jaws of Defeat: Ornithopter (0/2) enters, the opponent loses 2', (H, a, d) => { H.put(a + ':Jaws of Defeat'); H.aim(H.G(a), 'player:' + d); H.cast(a + ':Ornithopter'); return lv(H, a, d); }, 'me 0 next 2 other 0'],
  ['Jaws of Defeat: Shivan Dragon (5/5) enters, nobody loses', (H, a, d) => { H.put(a + ':Jaws of Defeat'); H.aim(H.G(a), 'player:' + d); H.cast(a + ':Shivan Dragon'); return lv(H, a, d); }, 'me 0 next 0 other 0'],
  // Felothar: "{3}, {T}, Sacrifice another creature: Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power."
  ['Felothar: sacrifice Serra Angel (4/4), draw 4 then discard 4', (H, a) => { H.put(a + ':Felothar the Steadfast'); H.put(a + ':Serra Angel'); const g = H.G(a); for (const c of g.you.hand.slice()) g.move(c, 'library'); for (const n of ['Opt', 'Divination']) H.put(a + ':' + n, 'hand'); const r = H.activate(a + ':Felothar the Steadfast', 0, { pool: ['C', 'C', 'C'] }); return r + ' hand ' + hand(H, a) + ' bf ' + noLand(H.bf(a)); }, 'true hand 2 bf Felothar the Steadfast(T)'],
  ['Felothar: sacrifice Ornithopter (0/2), draw 2 discard 0', (H, a) => { H.put(a + ':Felothar the Steadfast'); H.put(a + ':Ornithopter'); const g = H.G(a); for (const c of g.you.hand.slice()) g.move(c, 'library'); const r = H.activate(a + ':Felothar the Steadfast', 0, { pool: ['C', 'C', 'C'] }); return r + ' hand ' + hand(H, a); }, 'true hand 2'],
  // Chainer: "Whenever a nontoken creature you control enters, if you didn't cast it from your hand, it gains haste until your next turn."
  ['Chainer: a creature cast from hand gets no haste', (H, a) => { H.put(a + ':Chainer, Nightmare Adept'); H.cast(a + ':Hill Giant'); return H.kws(a + ':Hill Giant'); }, ''],
  ['Chainer: a creature put onto the battlefield from the graveyard has haste', (H, a) => { H.put(a + ':Chainer, Nightmare Adept'); const g = H.G(a); const c = H.put(a + ':Hill Giant', 'graveyard'); H.t.active = g; g.move(c, 'battlefield'); H.settle(); return H.kws(a + ':Hill Giant'); }, 'haste'],
  // Malanthrope: "When this creature enters, exile target player's graveyard. Put a +1/+1 counter on this creature for each creature card exiled this way."
  ['Malanthrope: two creature cards and Opt exiled, two counters', (H, a, d) => { for (const n of ['Hill Giant', 'Serra Angel', 'Opt']) H.put(d + ':' + n, 'graveyard'); H.cast(a + ':Malanthrope', { aim: 'player:' + d }); return H.z(d, 'graveyard') + ' ex ' + H.z(d, 'exile') + ' ' + H.pt(a + ':Malanthrope'); }, ' ex Hill Giant,Serra Angel,Opt 4/4'],
  ['Malanthrope: only Opt in that graveyard, no counter; my own exiled Giant is not counted', (H, a, d) => { H.put(a + ':Hill Giant', 'exile'); H.put(d + ':Opt', 'graveyard'); H.cast(a + ':Malanthrope', { aim: 'player:' + d }); return H.z(d, 'exile') + ' ' + H.pt(a + ':Malanthrope'); }, 'Opt 2/2'],
  ['Jaws of Defeat: the opponent\'s creature entering does not trigger it', (H, a, d) => { H.put(a + ':Jaws of Defeat'); H.cast(d + ':Ornithopter'); return lv(H, a, d); }, 'me 0 next 0 other 0'],
];
const only = process.env.ROW;
let fails = 0;
for (const [name, act, want] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t173: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
