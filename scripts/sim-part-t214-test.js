#!/usr/bin/env node
'use strict';
// Part test T214 (top-10000: play from other zones, alternative and additional costs, copy and counter spells), each a general rule:
//  - read/cost.js orAlts: "sacrifice a legendary creature or pay {2}" (Louisoix's Sacrifice), "tap an untapped artifact you
//    control or pay {1}" (Disruption Protocol): a choice of two ways (601.2b), castable when either can be paid, one paid.
//  - read/cost.js plainAdd: "discard a land card" (Magmatic Insight): only a card of that kind pays it; none in hand, no cast.
//  - read/cost.js flashMore + read/restriction.js: "You may cast this spell as though it had flash if you pay {2} more to cast
//    it" (Rout, Saproling Symbiosis, Breaking Wave): at sorcery time its own cost; at any other time {2} more (601.2f).
//  - read/cost.js freeCondRead: a free-cast condition the data filed without its "If" (Mogg Salvage).
//  - read/cost.js sac_any tapAny: "you may tap any number of untapped creatures you control" + "{1} less for each creature tapped
//    this way" (Explosive Singularity); plainAdd "sacrifice half the lands you control, rounded up" (Tectonic Split, Game addlHalf).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t214-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn, seats) {
  for (const a of seats || S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const handTo = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s); g.move(o, 'hand'); return o; };
const costOf = (H, s, mode) => { const g = H.G(s.split(':')[0]); const o = H.find(s, ['hand']); for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c))) g.you.pool.push(m); const info = g.castable(o, mode || 'hand'); g.you.pool.length = 0; return info ? info.cost.generic + info.cost.pips.length : null; };

// -- Magmatic Insight: "As an additional cost to cast this spell, discard a land card. Draw two cards." --
row('Magmatic Insight: a land card in hand pays it (the land is discarded, two cards drawn); a nonland card does not', (H, a, d, e, L) => {
  const g = H.G(a);
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  handTo(H, a + ':Magmatic Insight'); handTo(H, a + ':Lightning Bolt');
  check(L + ': only a Lightning Bolt beside it: not castable', costOf(H, a + ':Magmatic Insight') === null);
  handTo(H, a + ':Mountain');
  const h0 = g.you.hand.length;
  H.cast(a + ':Magmatic Insight');
  check(L + ': the Mountain was discarded, the Bolt kept', H.z(a, 'graveyard').includes('Mountain') && H.z(a, 'hand').includes('Lightning Bolt') && !H.z(a, 'graveyard').includes('Lightning Bolt'), [H.z(a, 'hand'), H.z(a, 'graveyard')]);
  check(L + ': two cards drawn (hand: -Insight -Mountain +2)', g.you.hand.length === h0, [h0, g.you.hand.length]);
  check(L + ': d and e discard nothing', H.z(d, 'graveyard').length === 0 && H.z(e, 'graveyard').length === 0);
  noGap(H, L);
});
// -- Louisoix's Sacrifice: "As an additional cost to cast this spell, sacrifice a legendary creature or pay {2}. Counter target
//    activated ability, triggered ability, or noncreature spell." / Disruption Protocol: "As an additional cost to cast this
//    spell, tap an untapped artifact you control or pay {1}. Counter target spell." Cast in answer to d's Divination. --
const answer = (H, a, d, card) => { handTo(H, a + ':' + card); handTo(H, d + ':Divination'); H.respondWith(a, card, { aim: d + ':Divination' }); const lib = H.G(d).you.library.length; H.cast(d + ':Divination'); return lib; };
const countered = (H, d, lib, L) => check(L + ': d\'s Divination countered (no card drawn)', H.G(d).you.library.length === lib && H.z(d, 'graveyard').includes('Divination'), [lib, H.G(d).you.library.length, H.z(d, 'graveyard')]);
const paidFor = (H, card) => (H.log(new RegExp('cast ' + card.replace(/[.*+?^${}()|[\]\\']/g, '.') + ' for (\\d+)')).map(x => +/for (\d+)/.exec(x)[1]))[0];
row('Louisoix\'s Sacrifice: a legendary creature there: it is sacrificed (not the nonlegendary one) and the spell costs {U}', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves'); H.put(a + ':Isamaru, Hound of Konda');
  const lib = answer(H, a, d, 'Louisoix\'s Sacrifice');
  countered(H, d, lib, L);
  check(L + ': Isamaru sacrificed, Llanowar Elves kept', H.z(a, 'graveyard').includes('Isamaru, Hound of Konda') && H.bf(a).some(x => /Llanowar/.test(x)), [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': paid 1 mana', paidFor(H, 'Louisoix.s Sacrifice') === 1, H.log(/cast Louisoix/));
  check(L + ': d and e lose no permanent', H.z(e, 'graveyard').length === 0);
  noGap(H, L);
});
row('Louisoix\'s Sacrifice: only a nonlegendary creature: the {2} way ({2}{U}), nothing sacrificed', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves');
  const lib = answer(H, a, d, 'Louisoix\'s Sacrifice');
  countered(H, d, lib, L);
  check(L + ': Llanowar Elves kept', H.bf(a).some(x => /Llanowar/.test(x)) && !H.z(a, 'graveyard').includes('Llanowar Elves'), [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': paid 3 mana', paidFor(H, 'Louisoix.s Sacrifice') === 3, H.log(/cast Louisoix/));
  noGap(H, L);
});
row('Disruption Protocol: an untapped artifact: it is tapped and the spell costs {U}{U}', (H, a, d, e, L) => {
  H.put(a + ':Ornithopter');
  const lib = answer(H, a, d, 'Disruption Protocol');
  countered(H, d, lib, L);
  const paid = paidFor(H, 'Disruption Protocol'), orn = H.ref(a + ':Ornithopter').o;
  check(L + ': either the Ornithopter tapped and 2 paid, or 3 paid with it untapped', (orn.tapped && paid === 2) || (!orn.tapped && paid === 3), [orn.tapped, paid]);
  check(L + ': e is untouched', H.z(e, 'graveyard').length === 0);
  noGap(H, L);
});
row('Disruption Protocol: no artifact: {1}{U}{U}', (H, a, d, e, L) => {
  const lib = answer(H, a, d, 'Disruption Protocol');
  countered(H, d, lib, L);
  check(L + ': paid 3 mana', paidFor(H, 'Disruption Protocol') === 3, H.log(/cast Disruption/));
  noGap(H, L);
});
// -- "You may cast this spell as though it had flash if you pay {2} more to cast it." --
for (const [card, base] of [['Rout', 5], ['Saproling Symbiosis', 4], ['Breaking Wave', 4]]) {
  row(card + ': its own cost at sorcery time; {2} more on another player\'s turn; castable then', (H, a, d, e, L) => {
    const g = H.G(a);
    handTo(H, a + ':' + card);
    H.t.active = g; g.phase = 'main1';
    const c0 = costOf(H, a + ':' + card);
    check(L + ': own main phase, empty stack: its mana cost (' + base + ')', c0 === base, c0);
    H.t.active = H.G(d); H.G(d).phase = 'main1';
    const c1 = costOf(H, a + ':' + card);
    check(L + ': d\'s turn: castable, {2} more', c1 === base + 2, c1);
    check(L + ': flash permission on d\'s turn', g.flashOk(g.you.hand.find(o => o.def.name === card).def, g.you.hand.find(o => o.def.name === card)));
    H.t.active = g;
    noGap(H, L);
  });
}
row('Saproling Symbiosis on d\'s turn: cast for {1}{G}+{2}: one Saproling for each creature a controls', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves'); H.put(a + ':Memnite');
  H.t.active = H.G(d);
  H.cast(a + ':Saproling Symbiosis', { keepTurn: true });
  check(L + ': two Saprolings for a', H.bf(a).filter(x => /Saproling$/.test(x)).length === 2, H.bf(a));
  check(L + ': none for d or e', !H.bf(d).some(x => /Saproling$/.test(x)) && !H.bf(e).some(x => /Saproling$/.test(x)));
  noGap(H, L);
});
// -- Mogg Salvage: "If an opponent controls an Island and you control a Mountain, you may cast this spell without paying its mana
//    cost. Destroy target artifact." (the data drops the condition's "If": read/cost.js freeCondRead, Game#castable) --
row('Mogg Salvage: free while an opponent controls an Island and a controls a Mountain; not without either', (H, a, d, e, L) => {
  handTo(H, a + ':Mogg Salvage'); H.put(d + ':Ornithopter');
  const g = H.G(a), o = () => g.you.hand.find(x => x.def.name === 'Mogg Salvage');
  check(L + ': neither: no free cast', g.castable(o(), 'free_condition') === null);
  H.put(a + ':Mountain');
  check(L + ': a Mountain, no opponent Island: no free cast', g.castable(o(), 'free_condition') === null);
  H.put(e + ':Island');
  const info = g.castable(o(), 'free_condition');
  check(L + ': e\'s Island and a\'s Mountain: a free cast', !!info && info.cost.generic + info.cost.pips.length === 0, info && info.cost);
  H.aim(g, d + ':Ornithopter');
  g.cast(o(), info); H.settle();
  check(L + ': d\'s Ornithopter destroyed', H.z(d, 'graveyard').includes('Ornithopter'), H.bf(d));
  check(L + ': the Mountain untapped (nothing paid)', H.bf(a).includes('Mountain'), H.bf(a));
  noGap(H, L);
});
// -- Explosive Singularity: "As an additional cost to cast this spell, you may tap any number of untapped creatures you control.
//    This spell costs {1} less to cast for each creature tapped this way. Explosive Singularity deals 10 damage to any target." --
row('Explosive Singularity: two untapped creatures tapped: {2} less ({8}{R}{R} -> 8 mana); d takes 10', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves'); H.put(a + ':Memnite'); H.put(d + ':Ornithopter'); H.ref(d + ':Ornithopter').o.tapped = false;
  H.cast(a + ':Explosive Singularity', { aim: 'player:' + d });
  check(L + ': both a\'s creatures tapped', H.bf(a).filter(x => /\(T\)/.test(x)).length === 2, H.bf(a));
  check(L + ': paid 8', paidFor(H, 'Explosive Singularity') === 8, H.log(/Explosive/));
  check(L + ': d at 30', H.G(d).you.life === 30 && H.G(e).you.life === 40 && H.G(a).you.life === 40, H.life());
  check(L + ': d\'s Ornithopter never tapped', !H.ref(d + ':Ornithopter').o.tapped);
  noGap(H, L);
});
row('Explosive Singularity: no creature: the full {8}{R}{R}', (H, a, d, e, L) => {
  H.cast(a + ':Explosive Singularity', { aim: 'player:' + d });
  check(L + ': paid 10', paidFor(H, 'Explosive Singularity') === 10, H.log(/Explosive/));
  check(L + ': d at 30', H.G(d).you.life === 30, H.life());
  noGap(H, L);
});
// -- Tectonic Split: "As an additional cost to cast this spell, sacrifice half the lands you control, rounded up." --
row('Tectonic Split: five lands: three sacrificed as it is cast; d\'s lands untouched', (H, a, d, e, L) => {
  for (const l of ['Forest', 'Island', 'Swamp', 'Plains', 'Mountain']) H.put(a + ':' + l);
  H.put(d + ':Forest');
  H.cast(a + ':Tectonic Split');
  const lands = H.G(a).bf.filter(o => o.def.isLand).length;
  check(L + ': two lands left (5 - ceil(5/2))', lands === 2, H.bf(a));
  check(L + ': Tectonic Split on the battlefield', H.bf(a).includes('Tectonic Split'), H.bf(a));
  check(L + ': d keeps its Forest', H.bf(d).includes('Forest'), H.bf(d));
  noGap(H, L);
});
row('Tectonic Split: no land: castable, nothing sacrificed', (H, a, d, e, L) => {
  H.put(a + ':Llanowar Elves');
  H.cast(a + ':Tectonic Split');
  check(L + ': on the battlefield, the Elves kept', H.bf(a).includes('Tectonic Split') && H.bf(a).some(x => /Llanowar/.test(x)), H.bf(a));
  noGap(H, L);
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
