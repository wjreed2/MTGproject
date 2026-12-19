#!/usr/bin/env node
'use strict';
// Part test T242 (top-10000 conditions, shard-T228 continued), each a general rule:
//  - read/branch.js isWords: "enchanted" / "equipped" beside a type ("If it's an enchanted creature or enchantment creature",
//    Karametra's Blessing); filter.js isWord asks for an Aura / Equipment attached to it.
//  - read/branch.js: "if that creature has a <kind> counter on it" is one or more counters on the object the ability is about, and
//    the "If it doesn't" sibling after it is its negation (Marcus, Mutant Mayor). (FLOW 35 knew those words only for a mana ability.)
//  - read/branch.js K5: "choose an opponent. If that player has more cards in hand than you" + draw the difference (Slithermuse).
//  - read/branch.js mv_q: "if the spell's mana value is less than (or equal to) <amount>" (Solstice Revelations, Bre of Clan
//    Stoutarm): the amount is read/amount.js's, counted as the condition is asked.
//  - read/branch.js: "if it's a <type> or if <condition>" (Mythos of Nethroi).
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t242-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x3' : n)).concat(['Mountain x8']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function me(label, fn) {
  try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const count = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n).length;
const unsick = H => { for (const g of H.t.games) for (const o of g.bf) o.sick = false; };
const toTop = (H, s, n, at) => { const g = H.G(s), o = g.you.library.find(x => x.def.name === n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.splice(at || 0, 0, o); return o; };

// -- Karametra's Blessing: "Target creature gets +2/+2 until end of turn. If it's an enchanted creature or enchantment creature, it
//    also gains hexproof and indestructible until end of turn." --
for (const ench of [true, false]) {
  row(`Karametra's Blessing on ${ench ? 'an enchanted' : 'a plain'} Hill Giant`, (H, a, d, e, L) => {
    H.put(a + ':Hill Giant');
    if (ench) { H.cast(a + ':Holy Strength', { aim: a + ':Hill Giant' }); }
    check(L + ': Holy Strength ' + (ench ? 'on' : 'off'), (count(H, a, 'Holy Strength') === 1) === ench, H.bf(a));
    const base = ench ? [4, 5] : [3, 3];   // (Holy Strength: +1/+2)
    H.cast(a + ':Karametra\'s Blessing', { aim: a + ':Hill Giant', keepTurn: true });
    check(L + ': +2/+2', H.pt(a + ':Hill Giant') === (base[0] + 2) + '/' + (base[1] + 2), H.pt(a + ':Hill Giant'));
    const k = H.kws(a + ':Hill Giant');
    check(L + ': hexproof and indestructible ' + (ench ? 'gained' : 'not gained'), (k.includes('hexproof') && k.includes('indestructible')) === ench && (k.includes('hexproof') || k.includes('indestructible')) === ench, k);
    noGap(H, L);
  });
}

// -- Marcus, Mutant Mayor: "Whenever a creature you control deals combat damage to a player, draw a card if that creature has a
//    +1/+1 counter on it. If it doesn't, put a +1/+1 counter on it." --
for (const ctr of [true, false]) {
  me(`Marcus: Hill Giant ${ctr ? 'with' : 'without'} a +1/+1 counter hits op`, (H, L) => {
    const g = H.G('me'); H.put('me:Marcus, Mutant Mayor'); H.put('me:Hill Giant'); unsick(H);
    const hg = H.ref('me:Hill Giant').o; if (ctr) hg.counters = Object.assign({}, hg.counters, { '+1/+1': 1 });
    let h0 = null;
    H.turn('me', { main1: () => { h0 = g.you.hand.length; }, attack: [['me:Hill Giant', 'op']], main2: () => { h0 = [h0, g.you.hand.length]; } });
    check(L + ': op was hit', H.G('op').you.life < 40, H.life());
    check(L + ': ' + (ctr ? 'drew a card' : 'no card'), Array.isArray(h0) && h0[1] - h0[0] === (ctr ? 1 : 0), h0);
    check(L + ': counters ' + (ctr ? 'still one' : 'now one'), H.ctr('me:Hill Giant') === 1, H.ctr('me:Hill Giant'));
    check(L + ': Marcus got no counter', H.ctr('me:Marcus, Mutant Mayor') === 0);
    noGap(H, L);
  });
}

// -- Slithermuse: "When this creature leaves the battlefield, choose an opponent. If that player has more cards in hand than you,
//    draw cards equal to the difference." --
for (const [mine, theirs, want] of [[1, 4, 3], [4, 2, 0]]) {
  row(`Slithermuse leaves with ${mine} cards in hand against ${theirs}: draws ${want}`, (H, a, d, e, L) => {
    H.put(a + ':Slithermuse');
    const fill = (s, n) => { const g = H.G(s); while (g.you.hand.length > n) g.move(g.you.hand[0], 'library'); while (g.you.hand.length < n) g.move(g.you.library.find(x => x.def.name === 'Mountain') || g.you.library[g.you.library.length - 1], 'hand'); };
    fill(a, mine); fill(d, theirs); fill(e, theirs);
    const g = H.G(a), o = H.ref(a + ':Slithermuse').o; g.move(o, 'graveyard'); H.settle();
    check(L + ': hand ' + (mine + want), g.you.hand.length === mine + want, g.you.hand.length);
    noGap(H, L);
  });
}

// -- Solstice Revelations: "Exile cards from the top of your library until you exile a nonland card. You may cast that card
//    without paying its mana cost if the spell's mana value is less than the number of Mountains you control. If you don't cast
//    that card this way, put it into your hand." --
for (const [mts, want] of [[6, true], [5, false]]) {
  row(`Solstice Revelations finds Serra Angel with ${mts} Mountains: ${want ? 'cast free' : 'into hand'}`, (H, a, d, e, L) => {
    for (let i = 0; i < mts; i++) H.put(a + ':Mountain');
    toTop(H, a, 'Serra Angel');
    H.ans.may = true; H.ans.yesno = true;
    H.cast(a + ':Solstice Revelations', { keepTurn: true });
    check(L + ': Serra Angel ' + (want ? 'on the battlefield' : 'in hand'), want ? count(H, a, 'Serra Angel') === 1 : H.z(a, 'hand').includes('Serra Angel') && count(H, a, 'Serra Angel') === 0, [H.bf(a), H.z(a, 'hand')]);
    noGap(H, L);
  });
}

// -- Bre of Clan Stoutarm: "At the beginning of your end step, if you gained life this turn, exile cards from the top of your
//    library until you exile a nonland card. You may cast that card without paying its mana cost if the spell's mana value is less
//    than or equal to the amount of life you gained this turn. If you don't cast the exiled card this way, put it into your hand." --
for (const [gain, want] of [[5, true], [4, false]]) {
  me(`Bre of Clan Stoutarm after gaining ${gain} life finds Serra Angel: ${want ? 'cast free' : 'into hand'}`, (H, L) => {
    const g = H.G('me'); H.put('me:Bre of Clan Stoutarm');
    toTop(H, 'me', 'Serra Angel', 1);   // (the draw step takes the top card)
    H.ans.may = true; H.ans.yesno = true;
    H.turn('me', { main1: () => g.gainLife(gain) });
    check(L + ': Serra Angel ' + (want ? 'on the battlefield' : 'in hand'), want ? count(H, 'me', 'Serra Angel') === 1 : H.z('me', 'hand').includes('Serra Angel') && count(H, 'me', 'Serra Angel') === 0, [H.bf('me'), H.z('me', 'hand')]);
    noGap(H, L);
  });
}
me('Bre of Clan Stoutarm with no life gained: nothing exiled', (H, L) => {
  const g = H.G('me'); H.put('me:Bre of Clan Stoutarm'); const ex0 = g.you.exile.length;
  H.turn('me', {});
  check(L + ': exile unchanged', g.you.exile.length === ex0, H.z('me', 'exile'));
  noGap(H, L);
});

// -- Mythos of Nethroi ({2}{B}): "Destroy target nonland permanent if it's a creature or if {G}{W} was spent to cast this spell." --
for (const [tgt, pool, want] of [['Hill Giant', ['B', 'C', 'C'], true], ['Holy Strength', ['B', 'C', 'C'], false], ['Holy Strength', ['B', 'G', 'W'], true], ['Holy Strength', ['B', 'G', 'C'], false]]) {
  row(`Mythos of Nethroi at ${tgt} paid ${pool.join('')}: ${want ? 'destroyed' : 'stays'}`, (H, a, d, e, L) => {
    H.put(d + ':Hill Giant');
    if (tgt === 'Holy Strength') H.cast(d + ':Holy Strength', { aim: d + ':Hill Giant' });
    H.cast(a + ':Mythos of Nethroi', { aim: d + ':' + tgt, pool });
    check(L + ': ' + tgt + (want ? ' destroyed' : ' still there'), (count(H, d, tgt) === 0) === want, H.bf(d));
    check(L + ': Mythos resolved', H.z(a, 'graveyard').includes('Mythos of Nethroi'), H.z(a, 'graveyard'));
    noGap(H, L);
  });
}

console.log(`sim-part-t242: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
