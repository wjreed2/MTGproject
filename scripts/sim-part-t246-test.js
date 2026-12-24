#!/usr/bin/env node
'use strict';
// Part test T246 (top-10k: an optional additional cost and its "instead" branch). "As an additional cost to cast this spell,
// you may blight N / collect evidence N" (read/cost.js 'opt_kw', paid in Game#cast as obj.addPaid) and "if this spell's
// additional cost was paid" / "if evidence was collected" (read/branch.js paid 'additional'). Played on three seats: every
// row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t246-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Grizzly Bears', 'Plains x12']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const m11 = o => (o.counters && o.counters['-1/-1']) || 0;

// -- Burning Curiosity: "As an additional cost to cast this spell, you may blight 1. Exile the top two cards of your library.
//    If this spell's additional cost was paid, exile the top three cards instead. Until the end of your next turn, you may
//    play those cards." --
row('Burning Curiosity with a Serra Angel to blight: one -1/-1 counter on it, three cards exiled', (H, a, d, e, L) => {
  const ang = H.put(a + ':Serra Angel'); const ex0 = H.z(a, 'exile').length;
  H.cast(a + ':Burning Curiosity');
  check(L + ': Serra Angel has one -1/-1 counter', m11(ang) === 1, ang.counters);
  check(L + ': three cards from a\'s library exiled', H.z(a, 'exile').length - ex0 === 3, H.z(a, 'exile'));
  check(L + ': d and e untouched', H.z(d, 'exile').length === 0 && H.z(e, 'exile').length === 0);
  noGap(H, L);
});
row('Burning Curiosity with no creature to blight: two cards exiled', (H, a, d, e, L) => {
  H.put(d + ':Serra Angel'); const ex0 = H.z(a, 'exile').length;
  H.cast(a + ':Burning Curiosity');
  check(L + ': two cards from a\'s library exiled', H.z(a, 'exile').length - ex0 === 2, H.z(a, 'exile'));
  check(L + ': d\'s Serra Angel not blighted', !H.G(d).bf.some(o => m11(o)), H.bf(d));
  noGap(H, L);
});
row('Burning Curiosity: a declines the blight (wantsOptional 0): two cards exiled, the Angel untouched', (H, a, d, e, L) => {
  const ang = H.put(a + ':Serra Angel'); H.G(a).pilot.wantsOptional = () => 0; const ex0 = H.z(a, 'exile').length;
  H.cast(a + ':Burning Curiosity');
  check(L + ': two exiled, no counter', H.z(a, 'exile').length - ex0 === 2 && m11(ang) === 0, [H.z(a, 'exile'), ang.counters]);
  noGap(H, L);
});

// -- Analyze the Pollen: "As an additional cost to cast this spell, you may collect evidence 8. Search your library for a
//    basic land card. If evidence was collected, instead search your library for a creature or land card. Reveal that card,
//    put it into your hand, then shuffle." --
row('Analyze the Pollen with 9 mana value in the graveyard: evidence collected, a creature card (Craw Wurm) found', (H, a, d, e, L) => {
  for (const n of ['Serra Angel', 'Hill Giant', 'Ancestral Recall']) H.put(a + ':' + n, 'graveyard');   // 5 + 4 + 1 = 10
  for (const o of H.G(a).you.library.filter(o => o.def.isLand)) H.G(a).move(o, 'battlefield');   // no land left to find: the creature-or-land search finds a creature
  const hand0 = H.z(a, 'hand').length;
  H.cast(a + ':Analyze the Pollen');
  const got = H.z(a, 'hand').filter(x => x !== 'Analyze the Pollen');
  check(L + ': graveyard exiled for evidence (mana value 8 or more)', H.G(a).you.exile.reduce((s, o) => s + (o.def.mv || 0), 0) >= 8, H.z(a, 'exile'));
  check(L + ': one more card in hand, a creature (Craw Wurm)', got.length === hand0 + 1 && got.includes('Craw Wurm'), [H.z(a, 'hand'), hand0]);
  noGap(H, L);
});
row('Analyze the Pollen with 2 mana value in the graveyard: no evidence, a basic land found', (H, a, d, e, L) => {
  H.put(a + ':Opt', 'graveyard'); H.put(d + ':Serra Angel', 'graveyard'); H.put(d + ':Hill Giant', 'graveyard');
  const hand0 = H.z(a, 'hand').length;
  H.cast(a + ':Analyze the Pollen');
  const got = H.z(a, 'hand');
  check(L + ': Opt still in a\'s graveyard, d\'s graveyard untouched', H.z(a, 'graveyard').includes('Opt') && H.z(d, 'graveyard').length === 2, [H.z(a, 'graveyard'), H.z(d, 'graveyard')]);
  check(L + ': a basic land to hand, no creature', got.length === hand0 + 1 && got.some(x => /^(?:Plains|Forest|Island|Swamp|Mountain)$/.test(x)) && !got.includes('Craw Wurm'), [got, hand0]);
  noGap(H, L);
});

// -- Crimestopper Sprite: "As an additional cost to cast this spell, you may collect evidence 6. Flying. When this creature
//    enters, tap target creature. If evidence was collected, put a stun counter on it." (train110: its stale unread row in
//    keyword_collect_evidence.json made real here) --
const stun = o => (o.counters && o.counters.stun) || 0;
row('Crimestopper Sprite with 10 mana value in the graveyard: evidence collected, d\'s creature tapped with a stun counter', (H, a, d, e, L) => {
  for (const n of ['Serra Angel', 'Hill Giant', 'Ancestral Recall']) H.put(a + ':' + n, 'graveyard');
  const ang = H.put(d + ':Serra Angel');
  H.cast(a + ':Crimestopper Sprite');
  check(L + ': graveyard exiled for evidence (mana value 6 or more)', H.G(a).you.exile.reduce((s, o) => s + (o.def.mv || 0), 0) >= 6, H.z(a, 'exile'));
  check(L + ': d\'s Serra Angel tapped with one stun counter', ang.tapped && stun(ang) === 1, { tapped: ang.tapped, counters: ang.counters });
  noGap(H, L);
});
row('Crimestopper Sprite with 1 mana value in the graveyard: no evidence, d\'s creature tapped, no stun counter', (H, a, d, e, L) => {
  H.put(a + ':Opt', 'graveyard');
  const ang = H.put(d + ':Serra Angel');
  H.cast(a + ':Crimestopper Sprite');
  check(L + ': Opt still in a\'s graveyard', H.z(a, 'graveyard').includes('Opt'), H.z(a, 'graveyard'));
  check(L + ': d\'s Serra Angel tapped, no stun counter', ang.tapped && stun(ang) === 0, { tapped: ang.tapped, counters: ang.counters });
  noGap(H, L);
});

console.log(`sim-part-t246: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
