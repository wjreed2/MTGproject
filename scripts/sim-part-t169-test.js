#!/usr/bin/env node
'use strict';
// Part test T169 (ranks 2501-5000 of the top 5000), each a general rule:
//  - read/grant_keyword.js: "You may cast <colour> <kind> spells as though they had flash" (rd.colour; Game#flashOk tests it): Yeva.
//  - "the first time you would create one or more tokens each turn, you may instead create that many tokens that are copies of
//    equipped creature / enchanted permanent" (Mirrormind Crown, Moonlit Meditation): read/copy_permanent.js form 'first_tokens',
//    read/replacement.js token_copy_first, Game#rules tokenCopyFirst, effects.js makeTokens (the turn's first creation only).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t169-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());

// read/grant_keyword.js: "You may cast <colour> <kind> spells as though they had flash" (rd.colour, Game#flashOk)
row("Yeva, Nature's Herald: green creature spells may be cast as though they had flash; a red one may not", (H, a, d, e, L) => {
  H.put(a + ":Yeva, Nature's Herald");
  const fl = (s, n) => { const o = H.find(s + ':' + n); return !!H.G(s).flashOk(o.def, o); };
  check(L + ': Grizzly Bears (green): flash', fl(a, 'Grizzly Bears'));
  check(L + ': Hill Giant (red): no flash', !fl(a, 'Hill Giant'));
  check(L + ': d and e get no flash from my Yeva', !fl(d, 'Grizzly Bears') && !fl(e, 'Grizzly Bears'));
  H.t.active = H.G(d); for (const x of H.t.games) x.phase = 'main1';
  check(L + ': Grizzly Bears cast on d\'s turn', !!H.cast(a + ':Grizzly Bears', { keepTurn: true }) && H.bf(a).includes('Grizzly Bears'), H.bf(a));
  noGap(H, L);
});

const toks = (H, s, n) => H.G(s).bf.filter(o => o.isToken && (!n || o.def.name === n));
for (const [card, how] of [['Moonlit Meditation', 'enchanted'], ['Mirrormind Crown', 'equipped']]) {
  row(card + ': the turn\'s first tokens are copies of the ' + how + ' creature; the second batch and other players\' are not', (H, a, d, e, L) => {
    const hg = H.put(a + ':Hill Giant');
    H.put(a + ':' + card, 'battlefield', { attachTo: hg });
    check(L + ': attached', H.ref(a + ':' + card).o.attachedTo === hg);
    H.G(a).turnKey = 'k169a';
    check(L + ': Raise the Alarm cast', !!H.cast(a + ':Raise the Alarm', { keepTurn: true }));
    const g1 = toks(H, a, 'Hill Giant');
    check(L + ': two Hill Giant token copies, no Soldiers', g1.length === 2 && !toks(H, a, 'Soldier').length, H.bf(a));
    check(L + ': the copies are 3/3', g1.every(o => H.G(a).chars(o).power === 3 && H.G(a).chars(o).toughness === 3));
    H.G(a).move(H.find(a + ':Raise the Alarm', ['graveyard']), 'hand');
    check(L + ': second cast same turn', !!H.cast(a + ':Raise the Alarm', { keepTurn: true }));
    check(L + ': now two Soldiers', toks(H, a, 'Soldier').length === 2 && toks(H, a, 'Hill Giant').length === 2, H.bf(a));
    H.put(d + ':Hill Giant'); H.G(d).turnKey = 'k169d';
    check(L + ': d\'s Raise the Alarm makes Soldiers', !!H.cast(d + ':Raise the Alarm') && toks(H, d, 'Soldier').length === 2 && !toks(H, d, 'Hill Giant').length, H.bf(d));
    check(L + ': e unaffected', !toks(H, e).length);
    H.G(a).turnKey = 'k169b'; H.G(a).move(H.find(a + ':Raise the Alarm', ['graveyard']), 'hand');
    check(L + ': next turn: copies again', !!H.cast(a + ':Raise the Alarm', { keepTurn: true }) && toks(H, a, 'Hill Giant').length === 4, H.bf(a));
    noGap(H, L);
  });
}
row('Moonlit Meditation: with no creature attached nothing is replaced', (H, a, d, e, L) => {
  const hg = H.put(a + ':Hill Giant'); H.put(a + ':Moonlit Meditation', 'battlefield', { attachTo: hg });
  H.G(a).move(hg, 'graveyard'); H.settle();
  H.G(a).turnKey = 'k169c';
  H.cast(a + ':Raise the Alarm', { keepTurn: true });
  check(L + ': Soldiers', toks(H, a, 'Soldier').length === 2 && !toks(H, a, 'Hill Giant').length, H.bf(a));
});

console.log(`sim-part-t169: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
