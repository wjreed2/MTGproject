#!/usr/bin/env node
'use strict';
// T172: top-2500 cards still unverified after T168's listing, played by name at three seats (me, op, op2: each seat the
// caster once), with a person-seat row where a choice is asked. Rows: scripts/fixtures/parts/t172-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t172-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Intuition', 'Gifts Ungiven', 'Warden of the Grove', 'Semblance Anvil', 'Hill Giant', 'Serra Angel', 'Shivan Dragon', 'Wind Drake', 'Lightning Bolt', 'Divination'];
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
  // Warden of the Grove: "Whenever another nontoken creature you control enters, it endures X, where X is the number of counters on this creature."
  // The data held only the counters (no Spirit, no choice): read/keyword.js actions writes endure's two options (701.63a).
  ['Warden of the Grove: my Giant entering endures 2 (Warden has two counters); an opponent\'s Giant does not', (H, a, d) => { const w = H.put(a + ':Warden of the Grove'); w.counters = { '+1/+1': 2 }; H.put(d + ':Hill Giant'); const r0 = H.ctr(d + ':Hill Giant') + ' ' + H.bf(d).filter(n => n === 'Spirit').length; H.put(a + ':Hill Giant'); return 'opp ' + r0 + ' | mine ' + H.ctr(a + ':Hill Giant') + ' spirits ' + H.G(a).bf.filter(o => o.def.name === 'Spirit').map(o => H.G(a).chars(o).power + '/' + H.G(a).chars(o).toughness); },
    () => 'opp 0 0 | mine 0 spirits 2/2'],   // (the AI takes the Spirit)
  // Semblance Anvil: "Imprint — When this artifact enters, you may exile a nonland card from your hand. Spells you cast that share a card type with the exiled card cost {2} less to cast."
  ['Semblance Anvil: a creature exiled; my Hill Giant costs {1}{R}, my Divination not less, the opponent\'s Giant not less', (H, a, d) => { H.put(a + ':Serra Angel', 'hand'); H.put(a + ':Semblance Anvil'); const ex = H.z(a, 'exile').join(',');
    const giant = !!H.cast(a + ':Hill Giant', { pool: ['R', 'C'] }), div = !!H.cast(a + ':Divination', { pool: ['U'] }), opp = !!H.cast(d + ':Hill Giant', { pool: ['R', 'C'] });
    return 'exiled ' + ex + ' giant ' + giant + ' divination ' + div + ' opp giant ' + opp; },
    () => 'exiled Serra Angel giant true divination false opp giant false'],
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
  ['Warden of the Grove (person): I choose the Spirit; it is 3/3 (three counters on Warden)', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const w = H.put('me:Warden of the Grove'); w.counters = { '+1/+1': 3 }; H.ans.modes = [1];
    H.put('me:Hill Giant'); const g = H.G('me');
    return 'giant ' + H.ctr('me:Hill Giant') + ' spirits ' + g.bf.filter(o => o.def.name === 'Spirit').map(o => g.chars(o).power + '/' + g.chars(o).toughness) + ' asked ' + H.asked.filter(q => /modes/.test(q)).length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
  }, 'giant 0 spirits 3/3 asked 1'],
  ['Warden of the Grove (person): I choose the counters', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); const w = H.put('me:Warden of the Grove'); w.counters = { '+1/+1': 3 }; H.ans.modes = [0];
    H.put('me:Hill Giant'); const g = H.G('me');
    return 'giant ' + H.ctr('me:Hill Giant') + ' spirits ' + g.bf.filter(o => o.def.name === 'Spirit').length + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
  }, 'giant 3 spirits 0'],
  ['Semblance Anvil (person): I exile Divination; my Divination-type spells (sorcery) cost {2} less, a creature does not', () => {
    const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); H.put('me:Divination', 'hand'); H.put('me:Hill Giant', 'hand'); H.ans.cards = 'Divination';
    H.put('me:Semblance Anvil'); const ex = H.z('me', 'exile').join(',');
    const giant = !!H.cast('me:Hill Giant', { pool: ['R', 'C'] });
    return 'exiled ' + ex + ' giant ' + giant + (H.skips().length ? ' SKIP ' + H.skips().join('; ') : '');
  }, 'exiled Divination giant false'],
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
