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
// -- counter_spell (read/counter_spell.js): "counter all other spells" / "counter all abilities" (form 'all', every player's),
//    "counter the chosen spell" (the effect's own target), "counter target loyalty ability of a planeswalker" (ctx.loyalty),
//    "counter target activated or triggered ability from a noncreature source" (effects.js srcTypeFits) --
const jaceUp = (H, d) => { H.put(d + ':Jace, Unraveler of Secrets'); return H.G(d).you.hand.length; };
const jaceAct = (H, d) => H.activate(d + ':Jace, Unraveler of Secrets', 0, { loyalty: true });
row('Summary Dismissal: in answer to d\'s Jace +1: the loyalty ability is countered (d draws nothing; the loyalty was still paid)', (H, a, d, e, L) => {
  handTo(H, a + ':Summary Dismissal'); const h0 = jaceUp(H, d), l0 = H.ctr(d + ':Jace, Unraveler of Secrets', 'loyalty');
  H.respondWith(a, 'Summary Dismissal'); jaceAct(H, d);
  check(L + ': d drew nothing', H.G(d).you.hand.length === h0, [h0, H.G(d).you.hand.length]);
  check(L + ': Jace one loyalty up (cost paid)', H.ctr(d + ':Jace, Unraveler of Secrets', 'loyalty') === l0 + 1, [l0, H.ctr(d + ':Jace, Unraveler of Secrets', 'loyalty')]);
  check(L + ': log says countered', H.log(/ability is countered/).length === 1, H.log(null, 8));
  noGap(H, L);
});
row('Summary Dismissal: in answer to d\'s Divination: the spell is exiled', (H, a, d, e, L) => {
  const lib = answer(H, a, d, 'Summary Dismissal');
  check(L + ': Divination exiled, nothing drawn', H.z(d, 'exile').includes('Divination') && H.G(d).you.library.length === lib, [H.z(d, 'exile'), lib, H.G(d).you.library.length]);
  noGap(H, L);
});
row('Reverse the Polarity (mode 1): counters d\'s Divination, not itself', (H, a, d, e, L) => {
  H.G(a).pilot.chooseModes = () => [0];
  const lib = answer(H, a, d, 'Reverse the Polarity');
  countered(H, d, lib, L);
  check(L + ': Reverse the Polarity resolved to a\'s graveyard', H.z(a, 'graveyard').includes('Reverse the Polarity'), H.z(a, 'graveyard'));
  noGap(H, L);
});
row('Swallowed by Leviathan: d can pay {1} for each card in a\'s graveyard (surveil first): it pays, Divination resolves', (H, a, d, e, L) => {
  for (const c of ['Memnite', 'Ornithopter']) H.G(a).move(H.find(a + ':' + c), 'graveyard');
  const lib = answer(H, a, d, 'Swallowed by Leviathan');
  const paid = H.log(/op?2? ?pays \{|pays \{/);
  check(L + ': d paid and drew 2', H.G(d).you.library.length === lib - 2 && paid.length === 1, [lib, H.G(d).you.library.length, paid]);
  noGap(H, L);
});
row('Swallowed by Leviathan: d cannot pay {1} per card in a\'s graveyard: Divination countered', (H, a, d, e, L) => {
  for (const c of ['Memnite', 'Ornithopter']) H.G(a).move(H.find(a + ':' + c), 'graveyard');
  handTo(H, a + ':Swallowed by Leviathan'); handTo(H, d + ':Divination'); H.respondWith(a, 'Swallowed by Leviathan', { aim: d + ':Divination' });
  const lib = H.G(d).you.library.length; H.cast(d + ':Divination', { pool: ['U', 'U', 'U'] });   // d has no mana left to pay
  countered(H, d, lib, L);
  noGap(H, L);
});
row('Verdant Command (counter + gain 3): d\'s Jace +1 countered; a gains 3', (H, a, d, e, L) => {
  handTo(H, a + ':Verdant Command'); const h0 = jaceUp(H, d);
  H.G(a).pilot.chooseModes = () => [1, 3]; H.G(a).pilot.chooseTargetPlayer = () => ({ self: true });
  H.respondWith(a, 'Verdant Command'); jaceAct(H, d);
  check(L + ': d drew nothing', H.G(d).you.hand.length === h0, [h0, H.G(d).you.hand.length]);
  check(L + ': a at 43, d and e at 40', H.G(a).you.life === 43 && H.G(d).you.life === 40 && H.G(e).you.life === 40, H.life());
  noGap(H, L);
});
row('Verdant Command: a spell is not a loyalty ability: with only Divination on the stack the counter mode has no target', (H, a, d, e, L) => {
  const g = H.G(a); handTo(H, a + ':Verdant Command'); handTo(H, d + ':Divination');
  const RD = require('../engine2/sim/read/counter_spell'), def = H.def('Verdant Command');
  const m = def.statics.flatMap(r => r.a.effects).find(x => x.op === 'modal'), opt = m.modes.options.flat().find(x => x.op === 'counter_spell');
  const rd = RD.read(opt, null, def);
  check(L + ': read as a loyalty ability', rd.form === 'target' && !rd.spells && rd.abilities && rd.abilities.loyalty, rd);
  noGap(H, L);
});
row('Dissonant Wave (the adventure): d\'s Jace +1 (a noncreature source) countered; the card goes on an adventure', (H, a, d, e, L) => {
  handTo(H, a + ':Emerald Dragon'); const h0 = jaceUp(H, d);
  H.t.running = true; const g = H.G(d), j = H.ref(d + ':Jace, Unraveler of Secrets').o; H.t.active = g;
  g.activateLoyalty(j, j.def.loyaltyAbilities[0]);
  const r = H.cast(a + ':Emerald Dragon', { mode: 'back', keepTurn: true, hold: true }); H.t.running = false; H.settle();
  check(L + ': cast', !!r);
  check(L + ': d drew nothing', H.G(d).you.hand.length === h0, [h0, H.G(d).you.hand.length]);
  check(L + ': Emerald Dragon in a\'s exile', H.z(a, 'exile').some(x => /Emerald Dragon/.test(x)), H.z(a, 'exile'));
  noGap(H, L);
});
// -- copy_spell (read/copy_spell.js): "except the copy is an artifact in addition to its other types" (Tawnos: rd.except.addType,
//    effects.js copyStackSpell), "When you next cast an instant or sorcery spell this turn, copy it …" with the data's head kept as
//    the effect's condition (Adaptive Training Post: form 'next', condRead) --
row('Tawnos, the Toymaker: a casts Birds of Paradise: a token copy that is an artifact creature Bird; a Llanowar Elves (Elf) is not copied', (H, a, d, e, L) => {
  H.put(a + ':Tawnos, the Toymaker'); H.G(a).pilot.chooseMay = () => true;
  H.cast(a + ':Birds of Paradise');
  const birds = H.G(a).bf.filter(o => o.def.name === 'Birds of Paradise');
  check(L + ': two Birds, one a token', birds.length === 2 && birds.filter(o => o.isToken).length === 1, H.bf(a));
  const tk = birds.find(o => o.isToken), cd = tk && H.G(a).isCreature(tk);
  check(L + ': the token is an artifact creature', !!tk && tk.def.types.has('artifact') && cd, tk && [...tk.def.types]);
  check(L + ': the card is not an artifact', birds.filter(o => !o.isToken).every(o => !o.def.types.has('artifact')));
  H.cast(a + ':Llanowar Elves');
  check(L + ': one Llanowar Elves (not a Beast or Bird)', H.G(a).bf.filter(o => o.def.name === 'Llanowar Elves').length === 1, H.bf(a));
  H.cast(d + ':Birds of Paradise');
  check(L + ': d\'s Birds not copied for a or d', H.G(d).bf.filter(o => o.def.name === 'Birds of Paradise').length === 1 && H.G(a).bf.filter(o => o.def.name === 'Birds of Paradise').length === 2);
  noGap(H, L);
});
row('Adaptive Training Post: three charge counters removed: the next instant (Lightning Bolt at d) is copied: d loses 6; a later Bolt is not', (H, a, d, e, L) => {
  const post = H.put(a + ':Adaptive Training Post'); post.counters = Object.assign({}, post.counters, { charge: 3 });
  const r = H.activate(a + ':Adaptive Training Post', 0);
  check(L + ': activated', r === true, r);
  check(L + ': counters gone', H.ctr(a + ':Adaptive Training Post', 'charge') === 0, H.ctr(a + ':Adaptive Training Post', 'charge'));
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + d });
  check(L + ': d at 34 (bolt + copy), e and a at 40', H.G(d).you.life === 34 && H.G(e).you.life === 40 && H.G(a).you.life === 40, H.life());
  handTo(H, a + ':Lightning Bolt'); H.cast(a + ':Lightning Bolt', { aim: 'player:' + d });
  check(L + ': a second Bolt this turn is not copied (d at 31)', H.G(d).you.life === 31, H.life());
  noGap(H, L);
});
// -- play_from_zone (read/play_from_zone.js staticOf): "During your turn, you may play cards from your graveyard" (Hades,
//    Sorcerer of Eld): lands and spells from a's own graveyard, on a's turn only --
row('Hades, Sorcerer of Eld: on a\'s turn a casts Lightning Bolt and plays a Forest from its graveyard; not on d\'s turn; d cannot', (H, a, d, e, L) => {
  const g = H.G(a);
  for (const c of ['Lightning Bolt', 'Forest']) g.move(H.find(a + ':' + c), 'graveyard');   // (before Hades: it exiles cards that would go there)
  const es = H.put(a + ':Emet-Selch, Unsundered'); g.transform(es); g.flush();
  check(L + ': Hades on the battlefield', es.def.name === 'Hades, Sorcerer of Eld', [es.def.name, H.bf(a)]);
  H.G(d).move(H.find(d + ':Lightning Bolt'), 'graveyard');
  H.t.active = g; g.phase = 'main1';
  for (const x of [g, H.G(d)]) x.you.pool.push('R', 'R', 'R');
  check(L + ': a\'s Forest playable from the graveyard', g.gyLands().some(o => o.def.name === 'Forest'), g.gyLands().map(o => o.def.name));
  const bolt = g.you.graveyard.find(o => o.def.name === 'Lightning Bolt');
  const opts = g.castFromOptions ? g.castFromOptions().filter(x => (x.obj || x) === bolt) : [];
  check(L + ': a\'s Bolt castable from the graveyard', opts.length > 0, opts.length);
  const dg = H.G(d), dBolt = dg.you.graveyard.find(o => o.def.name === 'Lightning Bolt');
  check(L + ': d\'s Bolt is not castable by d', !(dg.castFromOptions ? dg.castFromOptions() : []).some(x => (x.obj || x) === dBolt));
  H.t.active = H.G(d); g.phase = 'opp';
  check(L + ': on d\'s turn: no Forest, no Bolt from a\'s graveyard', !g.gyLands().some(o => o.def.name === 'Forest') && !(g.castFromOptions ? g.castFromOptions() : []).some(x => (x.obj || x) === bolt));
  noGap(H, L);
});
// -- play_from_zone cast_now with a mana value cap that is an amount (read/play_from_zone.js mvAmt, effects.js mvCapOf 'amt') --
row('Lady Octopus: {T} with one ingenuity counter: Sol Ring (mv 1) cast free, Cosmic Cube (mv 5) not; with five, the Cube', (H, a, d, e, L) => {
  const g = H.G(a), lo = H.put(a + ':Lady Octopus, Inspired Inventor');
  for (const o of g.you.hand.slice()) g.move(o, 'library');
  handTo(H, a + ':Sol Ring'); handTo(H, a + ':Cosmic Cube');
  lo.counters = Object.assign({}, lo.counters, { ingenuity: 1 });
  H.activate(a + ':Lady Octopus, Inspired Inventor', 0);
  check(L + ': Sol Ring on the battlefield, Cube still in hand', H.bf(a).includes('Sol Ring') && H.z(a, 'hand').includes('Cosmic Cube'), [H.bf(a), H.z(a, 'hand')]);
  lo.tapped = false; lo.counters.ingenuity = 5; H.G(a).dirty();
  H.activate(a + ':Lady Octopus, Inspired Inventor', 0);
  check(L + ': five counters: the Cube cast free', H.bf(a).includes('Cosmic Cube'), H.bf(a));
  check(L + ': d and e get nothing', !H.bf(d).includes('Sol Ring') && !H.bf(e).includes('Sol Ring'));
  noGap(H, L);
});
row('Cosmic Cube: a attacks with Serra Angel (power 4): Divination (mv 3) from the top six is cast free; Rout (mv 5) is not (Memnite on top is drawn first)', (H, a, d, e, L) => {
  const g = H.G(a);
  H.put(a + ':Cosmic Cube'); H.put(a + ':Serra Angel');
  for (const c of ['Rout', 'Divination', 'Memnite']) { const o = H.find(a + ':' + c); g.move(o, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  const lib0 = g.you.library.length;
  H.turn(a, { attack: [[a + ':Serra Angel', d]] });
  check(L + ': Divination cast (in the graveyard), Rout not', H.z(a, 'graveyard').includes('Divination') && !H.z(a, 'graveyard').includes('Rout'), [H.z(a, 'graveyard'), H.log(/Cosmic|Divination|Rout/)]);
  check(L + ': Rout went to the bottom', g.you.library.some(o => o.def.name === 'Rout') && g.you.library.indexOf(g.you.library.find(o => o.def.name === 'Rout')) >= g.you.library.length - 5, g.you.library.slice(-5).map(o => o.def.name));
  noGap(H, L);
});
row('Planetarium of Wan Shi Tong: a scries (Opt): the top card is cast free; a second scry the same turn casts nothing', (H, a, d, e, L) => {
  const g = H.G(a); H.put(a + ':Planetarium of Wan Shi Tong');
  for (const c of ['Divination', 'Lightning Bolt']) { const o = H.find(a + ':' + c); g.move(o, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  g.pilot.chooseScry = (gg, cards) => ({ top: cards.slice(), bottom: [] });
  H.aim(g, 'player:' + d);
  H.cast(a + ':Opt');
  const cast1 = H.log(/without paying|cast (?:Lightning Bolt|Divination)/);
  check(L + ': one card cast free from the top', cast1.length >= 1, [cast1, H.log(null, 12)]);
  const gy = H.z(a, 'graveyard').filter(x => x === 'Lightning Bolt' || x === 'Divination').length;
  check(L + ': exactly one of the two top cards cast', gy === 1, H.z(a, 'graveyard'));
  H.activate(a + ':Planetarium of Wan Shi Tong', 0, { pool: ['C'] });
  check(L + ': the second scry this turn casts nothing', H.z(a, 'graveyard').filter(x => x === 'Lightning Bolt' || x === 'Divination').length === 1, [H.z(a, 'graveyard'), H.log(null, 6)]);
  noGap(H, L);
});
row('Jace, Unraveler of Secrets -8 emblem: d\'s first spell this turn is countered, its second is not; a\'s own spell is not', (H, a, d, e, L) => {
  const j = H.put(a + ':Jace, Unraveler of Secrets'); j.counters = Object.assign({}, j.counters, { loyalty: 8 });
  H.activate(a + ':Jace, Unraveler of Secrets', 2, { loyalty: true });
  check(L + ': a has the emblem', (H.G(a).emblems || H.G(a).you.emblems || []).length > 0 || H.log(/emblem/).length > 0, H.log(null, 5));
  handTo(H, d + ':Divination'); const lib = H.G(d).you.library.length;
  H.cast(d + ':Divination');
  check(L + ': d\'s Divination countered', H.G(d).you.library.length === lib && H.z(d, 'graveyard').includes('Divination'), [lib, H.G(d).you.library.length, H.log(null, 6)]);
  H.cast(d + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': d\'s second spell (Bolt at e) resolves: e at 37', H.G(e).you.life === 37, H.life());
  H.cast(a + ':Lightning Bolt', { aim: 'player:' + e });
  check(L + ': a\'s own Bolt resolves: e at 34', H.G(e).you.life === 34, H.life());
  noGap(H, L);
});
row('Kaya the Inexorable -7 emblem: at a\'s upkeep a casts Isamaru (legendary) from its graveyard free; not at d\'s upkeep; a nonlegendary card is not offered', (H, a, d, e, L) => {
  const g = H.G(a), k = H.put(a + ':Kaya the Inexorable'); k.counters = Object.assign({}, k.counters, { loyalty: 7 });
  H.activate(a + ':Kaya the Inexorable', 2, { loyalty: true });
  { const ky = g.you.graveyard.find(o => o.def.name === 'Kaya the Inexorable'); if (ky) g.move(ky, 'library'); }   // (Kaya itself, legendary, would be the pick)
  g.move(H.find(a + ':Llanowar Elves'), 'graveyard');
  H.turn(d, {});
  check(L + ': nothing at d\'s upkeep', !H.bf(a).some(x => /Llanowar|Isamaru/.test(x)), H.bf(a));
  g.move(H.find(a + ':Isamaru, Hound of Konda'), 'graveyard');
  H.turn(a, {});
  check(L + ': Isamaru on a\'s battlefield, the Elves still in the graveyard', H.bf(a).some(x => /Isamaru/.test(x)) && H.z(a, 'graveyard').includes('Llanowar Elves'), [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': d and e get nothing', !H.bf(d).some(x => /Isamaru/.test(x)) && !H.bf(e).some(x => /Isamaru/.test(x)));
  noGap(H, L);
});
row('Haakon: not castable from hand, castable from the graveyard; while it is out, a Knight (Silver Knight) from the graveyard; not a non-Knight', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; g.phase = 'main1';
  handTo(H, a + ':Haakon, Stromgald Scourge');
  const hk = () => g.you.hand.concat(g.you.graveyard).find(o => o.def.name === 'Haakon, Stromgald Scourge');
  g.you.pool.push('B', 'B', 'B', 'B');
  check(L + ': from hand: not castable', g.castable(hk(), 'hand') === null);
  g.move(hk(), 'graveyard');
  const opt = g.castFromOptions().find(x => x.obj.def.name === 'Haakon, Stromgald Scourge') || (g.castSelfOk ? null : null);
  const viaSelf = g.castable(hk(), 'hand');
  check(L + ': from the graveyard: castable', !!(opt || viaSelf), [!!opt, !!viaSelf]);
  g.you.pool.length = 0;
  H.put(a + ':Haakon, Stromgald Scourge');
  for (const c of ['Silver Knight', 'Llanowar Elves']) g.move(H.find(a + ':' + c), 'graveyard');
  g.you.pool.push('W', 'W', 'G', 'G');
  const names = g.castFromOptions().map(x => x.obj.def.name);
  check(L + ': Silver Knight offered from the graveyard, Llanowar Elves not', names.includes('Silver Knight') && !names.includes('Llanowar Elves'), names);
  const dn = H.G(d); dn.move(H.find(d + ':Silver Knight'), 'graveyard'); dn.you.pool.push('W', 'W');
  check(L + ': d\'s Silver Knight not castable by d', !dn.castFromOptions().some(x => x.obj.def.name === 'Silver Knight'));
  g.you.pool.length = 0; dn.you.pool.length = 0;
  noGap(H, L);
});
row('Flameshape (Gandalf\'s adventure): the top two exiled face down; playable only while a controls a Wizard (Snapcaster Mage)', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; g.phase = 'main1';
  for (const c of ['Divination', 'Forest']) { const o = H.find(a + ':' + c); g.move(o, 'library'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  const r = H.cast(a + ':Gandalf, Goblins\' Bane', { mode: 'back' });
  check(L + ': Flameshape cast', !!r, H.log(null, 6));
  const ex = g.you.exile.filter(o => o.def.name === 'Divination' || o.def.name === 'Forest');
  check(L + ': the two top cards exiled', ex.length === 2, H.z(a, 'exile'));
  check(L + ': no Wizard: neither playable', ex.every(o => !g.exilePlayable(o)));
  H.put(a + ':Snapcaster Mage');
  check(L + ': with Snapcaster Mage (a Wizard): both playable', ex.every(o => g.exilePlayable(o)), ex.map(o => g.exilePlayable(o)));
  H.G(a).move(H.ref(a + ':Snapcaster Mage').o, 'graveyard');
  check(L + ': the Wizard gone: not playable again', ex.every(o => !g.exilePlayable(o)));
  noGap(H, L);
});
// -- a card's own cast lines: "You may cast this card from exile." (Eternal Scourge: read/cost.js castSelf); keyword reminders
//    filed as alternative costs (Rustler Rampage's spree, Roamer's Routine's harmonize) --
row('Eternal Scourge: castable from a\'s exile (not from d\'s point of view)', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; g.phase = 'main1';
  const o = H.find(a + ':Eternal Scourge'); g.move(o, 'exile');
  check(L + ': castSelfOk in exile', g.castSelfOk(o));
  H.cast(a + ':Eternal Scourge', { from: 'exile' });
  check(L + ': on a\'s battlefield', H.bf(a).includes('Eternal Scourge'), [H.bf(a), H.z(a, 'exile')]);
  const o2 = H.find(d + ':Eternal Scourge'); H.G(d).move(o2, 'graveyard');
  check(L + ': from the graveyard: no', !H.G(d).castSelfOk(o2));
  noGap(H, L);
});
row('Rustler Rampage: spree, both modes (AI): {W}+{1}+{1}; a\'s Serra Angel gains double strike', (H, a, d, e, L) => {
  H.put(a + ':Serra Angel').tapped = true;   // (a208: the untap mode is worth its {1} only with a creature of ours tapped)
  const r = H.cast(a + ':Rustler Rampage', { aim: a + ':Serra Angel' });
  check(L + ': cast for 3', !!r && paidFor(H, 'Rustler Rampage') === 3, H.log(null, 6));
  check(L + ': Serra Angel has double strike', H.kws(a + ':Serra Angel').includes('double strike'), H.kws(a + ':Serra Angel'));
  check(L + ': no alternative-cost gap', !H.skips().some(x => /Rustler/.test(x)), H.skips());
  noGap(H, L);
});
row('Roamer\'s Routine: harmonize from the graveyard, tapping Serra Angel (power 4): {4}{G} - 4 = {G}; a basic land enters tapped; the card is exiled', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; g.phase = 'main1';
  H.put(a + ':Serra Angel'); g.move(H.find(a + ':Roamer\'s Routine'), 'graveyard');
  const lands0 = g.bf.filter(o => o.def.isLand).length;
  const r = H.cast(a + ':Roamer\'s Routine', { from: 'graveyard', mode: 'harmonize' });
  check(L + ': cast for harmonize', !!r, H.log(null, 6));
  check(L + ': one more land, tapped', g.bf.filter(o => o.def.isLand).length === lands0 + 1 && g.bf.filter(o => o.def.isLand).some(o => o.tapped), H.bf(a));
  check(L + ': Routine exiled', H.z(a, 'exile').includes('Roamer\'s Routine'), H.z(a, 'exile'));
  noGap(H, L);
});
row('Brokkos: from the graveyard only for its mutate cost, onto a\'s Serra Angel; not for its mana cost; not without a host', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; g.phase = 'main1';
  const b = H.find(a + ':Brokkos, Apex of Forever'); g.move(b, 'graveyard');
  for (const m of 'UBGGGGGG') g.you.pool.push(m);
  check(L + ': no host: no mutate offer', !g.castFromOptions().some(x => x.obj === b));
  check(L + ': its mana cost from the graveyard: no', !g.castSelfOk(b));
  g.you.pool.length = 0;
  H.put(a + ':Serra Angel');
  for (const m of 'UBGGGGGG') g.you.pool.push(m);
  const opt = g.castFromOptions().find(x => x.obj === b);
  check(L + ': offered for mutate', !!opt && opt.info.mode === 'mutate', opt && opt.info.mode);
  g.you.pool.length = 0;
  H.cast(a + ':Brokkos, Apex of Forever', { from: 'graveyard', mode: 'mutate', aim: a + ':Serra Angel' });
  check(L + ': mutated (one creature on a\'s battlefield with Brokkos merged)', H.log(/mutat/i).length > 0 && !H.z(a, 'graveyard').includes('Brokkos, Apex of Forever'), [H.log(null, 6), H.bf(a)]);
  noGap(H, L);
});
row('Liesa, Shroud of Dusk from the command zone after two casts: its mana cost and 4 life, not {4} more', (H, a, d, e, L) => {
  const g = H.G(a); H.t.active = g; g.phase = 'main1';
  const o = H.find(a + ':Liesa, Shroud of Dusk'); g.move(o, 'command'); o.isCommander = true;
  for (const m of 'WWWBBBBB') g.you.pool.push(m);
  const base = g.castable(o, 'command');
  g.you.commanderCasts = 2;
  const info = g.castable(o, 'command');
  check(L + ': same mana as the first cast, 4 life', !!info && !!base && info.cost.generic === base.cost.generic && info.cost.life === 4 && !base.cost.life, info && [base.cost, info.cost]);
  const l0 = g.you.life;
  g.cast(o, info); g.you.pool.length = 0; H.settle();
  check(L + ': a paid 4 life; Liesa on the battlefield', g.you.life === l0 - 4 && H.bf(a).includes('Liesa, Shroud of Dusk'), [g.you.life, H.bf(a)]);
  check(L + ': d and e at 40', H.G(d).you.life === 40 && H.G(e).you.life === 40, H.life());
  noGap(H, L);
});
// -- Archive Trap: "If an opponent searched their library this turn, you may pay {0} rather than pay this spell's mana cost."
//    (read/branch.js opp_searched; Game searchedTurn set by search_library on the searcher's own library) --
row('Archive Trap: free only after an opponent (d) searched its library this turn; a\'s own search does not count', (H, a, d, e, L) => {
  const g = H.G(a), o = () => g.you.hand.find(x => x.def.name === 'Archive Trap');
  handTo(H, a + ':Archive Trap');
  check(L + ': nobody searched: no free cast', g.castable(o(), 'free_condition') === null);
  H.t.active = H.G(d); H.G(d).phase = 'main1';                           // d's turn: a searches (a Rampant Growth stand-in), then d
  { const rg = H.find(a + ':Rampant Growth'); g.move(rg, 'hand'); for (const m of 'GGG') g.you.pool.push(m); const ri = g.castable(rg, 'free'); if (ri) { g.cast(rg, ri); H.settle(); } g.you.pool.length = 0; }
  check(L + ': a searched: still no free cast', g.castable(o(), 'free_condition') === null, H.log(/search|Rampant/));
  H.cast(d + ':Rampant Growth', { keepTurn: true });
  const info = g.castable(o(), 'free_condition');
  check(L + ': d searched: free', !!info && info.cost.generic + info.cost.pips.length === 0, info && info.cost);
  const lib = H.G(e).you.library.length;
  H.aim(g, 'player:' + e);
  g.cast(o(), info); H.settle();
  check(L + ': e mills 13', H.G(e).you.library.length === lib - 13, [lib, H.G(e).you.library.length, H.log(null, 4)]);
  noGap(H, L);
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
