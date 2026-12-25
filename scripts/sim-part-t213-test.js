#!/usr/bin/env node
'use strict';
// Part test T213 (rank <= 10000: granted abilities and keywords, statics, keyword parts), each a general rule:
//  - read/grant_ability.js staticOf 'grant_cantlose': 'Equipped/Enchanted creature has "You can't lose the game and your
//    opponents can't win the game."' (Cloudsteel Kirin; 104.3a, 104.2): while attached, the creature's controller can't lose
//    and that player's opponents can't win (Table#_cantStatic).
//  - read/grant_ability.js staticOf 'own_keyword' partner: the deck-building keyword's own line "Partner—<name>" filed as a
//    grant (Leonardo, the Balance; 702.124): the card's keyword, nothing in play.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t213-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const unreadOf = def => [].concat(...['statics', 'triggers', 'activated', 'loyaltyAbilities', 'replacements'].map(k => (def[k] || []).map(r => r.a || r)))
  .flatMap(a => a.effects || []).filter(x => x.rd && x.rd.unread).map(x => x.rd.unread);

// -- Cloudsteel Kirin: Equipped creature has flying and "You can't lose the game and your opponents can't win the game." --
row('Cloudsteel Kirin attached to a\'s creature: a at 0 life stays in; unattached it does nothing', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Cloudsteel Kirin')).length === 0, unreadOf(H.def('Cloudsteel Kirin')));
  const m = H.put(a + ':Memnite'); H.put(a + ':Cloudsteel Kirin', 'battlefield', { attachTo: m });
  check(L + ': the creature has flying', H.kws(a + ':Memnite').includes('flying'), H.kws(a + ':Memnite'));
  H.G(a).you.life = 0; H.G(d).you.life = 0; H.settle();
  check(L + ': a is still in the game', !H.G(a).eliminated);
  check(L + ': d (no Kirin on its creature) lost', H.G(d).eliminated);
  check(L + ': e still in', !H.G(e).eliminated);
  noGap(H, L);
});
row('Cloudsteel Kirin on its own (a creature, not attached): its controller can lose', (H, a, d, e, L) => {
  H.put(a + ':Cloudsteel Kirin');
  H.G(a).you.life = 0; H.settle();
  check(L + ': a lost', H.G(a).eliminated);
});
row('Cloudsteel Kirin of a attached to d\'s creature: d can\'t lose, a can; d\'s opponents (a and e) can\'t win', (H, a, d, e, L) => {
  const m = H.put(d + ':Memnite'); H.put(a + ':Cloudsteel Kirin', 'battlefield', { attachTo: m });
  H.G(d).you.life = 0; H.settle();
  check(L + ': d still in', !H.G(d).eliminated);
  check(L + ': e can\'t win', H.t.cantWin(H.G(e)) && !H.t.cantWin(H.G(d)));
  // a loses: everything a owns leaves the game with them (800.4a), the Kirin too, and d at 0 life loses at the next check
  H.G(a).you.life = 0; H.settle();
  check(L + ': a lost, and the Kirin left with them', H.G(a).eliminated && H.G(d).eliminated);
});
row('Cloudsteel Kirin: the creature leaves, the static goes with it', (H, a, d, e, L) => {
  const m = H.put(a + ':Memnite'); H.put(a + ':Cloudsteel Kirin', 'battlefield', { attachTo: m });
  H.G(a).move(m, 'graveyard'); H.settle();
  H.G(a).you.life = 0; H.settle();
  check(L + ': a lost', H.G(a).eliminated);
});

// -- Leonardo, the Balance: "Partner—Character select" is the deck-building keyword, read; nothing in play --
row('Leonardo, the Balance: the partner line is the card\'s keyword, no unread grant, no gap on the battlefield', (H, a, d, e, L) => {
  const def = H.def('Leonardo, the Balance');
  check(L + ': keyword partner', def.keywords.has('partner'));
  check(L + ': nothing unread', unreadOf(def).length === 0, unreadOf(def));
  H.put(a + ':Leonardo, the Balance');
  noGap(H, L);
});

// -- The Tenth Doctor: "Whenever you attack, exile cards from the top of your library until you exile a nonland card. Put three
//    time counters on it. If it doesn't have suspend, it gains suspend." --
const top = (H, s, names) => { const g = H.G(s); for (const n of names.slice().reverse()) { const o = g.you.library.find(x => x.def.name === n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); } };
row('The Tenth Doctor: attacking exiles the land and Llanowar Elves; the Elves get three time counters and suspend; the upkeep removes one', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('The Tenth Doctor')).length === 0, unreadOf(H.def('The Tenth Doctor')));
  H.put(a + ':The Tenth Doctor'); top(H, a, ['Plains', 'Island', 'Llanowar Elves']);
  H.turn(a, { attack: [[a + ':The Tenth Doctor', d]] });
  const el = H.G(a).you.exile.find(o => o.def.name === 'Llanowar Elves');
  check(L + ': Elves exiled with three time counters', el && el.counters && el.counters.time === 3, el && el.counters);
  check(L + ': Island exiled too', H.z(a, 'exile').includes('Island'));
  check(L + ': the Elves are suspended', el && H.G(a).suspendedNow(el));
  check(L + ': nothing exiled from d or e', !H.z(d, 'exile').length && !H.z(e, 'exile').length);
  H.G(a).suspendUpkeep(); H.settle();
  check(L + ': one time counter removed at the upkeep', el && el.counters.time === 2, el && el.counters);
});
// -- Jhoira of the Ghitu: "{2}, Exile a nonland card from your hand: Put four time counters on the exiled card. If it doesn't
//    have suspend, it gains suspend." --
row('Jhoira of the Ghitu: the exiled card (Craterhoof Behemoth) gets four time counters and suspend', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Jhoira of the Ghitu')).length === 0, unreadOf(H.def('Jhoira of the Ghitu')));
  H.put(a + ':Jhoira of the Ghitu'); H.put(a + ':Craterhoof Behemoth', 'hand');
  const r = H.activate(a + ':Jhoira of the Ghitu', 0, { pool: ['C', 'C'] });
  const ex = H.G(a).you.exile.filter(o => !o.def.isLand);
  check(L + ': activated', r === true, r);
  check(L + ': Craterhoof exiled with four time counters, suspended', ex.length === 1 && ex[0].def.name === 'Craterhoof Behemoth' && ex[0].counters.time === 4 && H.G(a).suspendedNow(ex[0]), ex.map(o => o.def.name + JSON.stringify(o.counters)));
  noGap(H, L);
});

// -- Merchant of Truth: "Whenever another nontoken creature you control dies, investigate. Clues you control have exalted." --
row('Merchant of Truth: a dies, a Clue for a only; the Clue has exalted; a lone attacker of a gets +1/+1', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Merchant of Truth')).length === 0);
  H.put(a + ':Merchant of Truth'); H.put(a + ':Memnite'); H.put(a + ':Llanowar Elves'); H.put(d + ':Memnite');
  H.G(a).move(H.ref(a + ':Llanowar Elves').o, 'graveyard'); H.settle();
  check(L + ': one Clue for a, none for d or e', H.bf(a).filter(x => /^Clue/.test(x)).length === 1 && !H.bf(d).some(x => /^Clue/.test(x)) && !H.bf(e).some(x => /^Clue/.test(x)), [H.bf(a), H.bf(d)]);
  check(L + ': the Clue has exalted, the creatures do not', H.kws(a + ':Clue').includes('exalted') && !H.kws(a + ':Memnite').includes('exalted') && !H.kws(d + ':Memnite').includes('exalted'));
  const l0 = H.G(d).you.life;
  H.turn(a, { attack: [[a + ':Memnite', d]] });
  check(L + ': Memnite (1/1) dealt 2 with exalted', l0 - H.G(d).you.life === 2, l0 - H.G(d).you.life);
  noGap(H, L);
});

// -- Overload "target" -> "each" (702.96b) for tap and a targeted player: Blustersquall ("Tap target creature you don't control.
//    Overload {3}{U}"), Mind Rake ("Target player discards two cards. Overload {1}{B}": each player discards two) --
row('Blustersquall overloaded: every creature a does not control is tapped, a\'s own stay untapped', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Blustersquall')).length === 0 && !require('../engine2/sim/read/keyword').overloadWhy(H.def('Blustersquall')));
  H.put(a + ':Memnite'); H.put(d + ':Memnite'); H.put(e + ':Memnite'); H.put(d + ':Llanowar Elves');
  check(L + ': cast with overload', !!H.cast(a + ':Blustersquall', { mode: 'overload' }));
  const tapped = s => H.G(s).bf.filter(o => o.def.isCreature).map(o => !!o.tapped);
  check(L + ': d and e: all tapped', tapped(d).every(Boolean) && tapped(e).every(Boolean) && tapped(d).length === 2, [tapped(d), tapped(e)]);
  check(L + ': a: untapped', !tapped(a).some(Boolean), tapped(a));
  noGap(H, L);
});
row('Blustersquall cast for its cost: one target creature (d\'s Memnite) tapped', (H, a, d, e, L) => {
  H.put(d + ':Memnite'); H.put(e + ':Memnite');
  H.cast(a + ':Blustersquall', { aim: d + ':Memnite' });
  check(L + ': d\'s tapped, e\'s not', H.ref(d + ':Memnite').o.tapped && !H.ref(e + ':Memnite').o.tapped);
  noGap(H, L);
});
const hand3 = (H, s) => { for (const n of ['Island', 'Swamp', 'Forest']) H.put(s + ':' + n, 'hand'); };
row('Mind Rake overloaded: each player (a too) discards two', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Mind Rake')).length === 0 && !require('../engine2/sim/read/keyword').overloadWhy(H.def('Mind Rake')));
  for (const s of S) hand3(H, s);
  check(L + ': cast with overload', !!H.cast(a + ':Mind Rake', { mode: 'overload' }));
  check(L + ': one card left in each hand', S.every(s => H.z(s, 'hand').length === 1), S.map(s => H.z(s, 'hand').length));
  check(L + ': two discarded by each', S.every(s => H.z(s, 'graveyard').filter(n => n !== 'Mind Rake').length === 2), S.map(s => H.z(s, 'graveyard')));
  noGap(H, L);
});
row('Mind Rake for its cost: only the target player (d) discards two', (H, a, d, e, L) => {
  for (const s of S) hand3(H, s);
  H.cast(a + ':Mind Rake', { aim: 'player:' + d });
  check(L + ': d one card, a and e three', H.z(d, 'hand').length === 1 && H.z(a, 'hand').length === 3 && H.z(e, 'hand').length === 3, S.map(s => H.z(s, 'hand').length));
  noGap(H, L);
});
// -- "Choose one — … • Manifest dread." (Twist Reality, Break Down the Door): the mode is the keyword's own effect --
for (const [card, k] of [['Twist Reality', 1], ['Break Down the Door', 2]]) {
  row(card + ': the manifest dread mode: one face-down 2/2 for a, the other card into a\'s graveyard', (H, a, d, e, L) => {
    check(L + ': read', unreadOf(H.def(card)).length === 0);
    H.put(a + ':' + card, 'hand');
    const lib0 = H.G(a).you.library.length, gy0 = H.z(a, 'graveyard').length;
    check(L + ': cast', !!H.cast(a + ':' + card, { modes: [k] }));
    const fd = H.G(a).bf.filter(o => o.faceDown);
    check(L + ': one face-down permanent, a 2/2 creature', fd.length === 1 && H.G(a).chars(fd[0]).power === 2 && H.G(a).chars(fd[0]).toughness === 2, fd.length);
    check(L + ': two cards left the library', lib0 - H.G(a).you.library.length === 2);
    check(L + ': the other card and the spell in the graveyard', H.z(a, 'graveyard').length - gy0 === 2, H.z(a, 'graveyard'));
    check(L + ': nothing for d or e', !H.G(d).bf.some(o => o.faceDown) && !H.G(e).bf.some(o => o.faceDown));
    noGap(H, L);
  });
}

// -- Astrid Peth: "Whenever Astrid Peth enters or attacks, create a Food token. Whenever you sacrifice a Clue or Food, Astrid
//    Peth explores." --
row('Astrid Peth: a Food on entering; sacrificing it makes Astrid explore; another artifact does not', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Astrid Peth')).length === 0);
  H.put(a + ':Astrid Peth');
  const g = H.G(a), food = g.bf.find(o => o.def.name === 'Food');
  check(L + ': one Food for a', !!food && !H.bf(d).includes('Food') && !H.bf(e).includes('Food'), H.bf(a));
  top(H, a, ['Llanowar Elves']);
  g.sacrifice(food); H.settle();
  check(L + ': explored: a nonland revealed, a +1/+1 counter on Astrid', H.ctr(a + ':Astrid Peth') === 1, H.ctr(a + ':Astrid Peth'));
  H.put(a + ':Treasure Map'); top(H, a, ['Island']); const h0 = g.you.hand.length;
  g.sacrifice(H.ref(a + ':Treasure Map').o); H.settle();
  check(L + ': a Treasure Map sacrificed: no explore', H.ctr(a + ':Astrid Peth') === 1 && g.you.hand.length === h0);
  H.put(d + ':Treasure Map'); H.G(d).sacrifice(H.ref(d + ':Treasure Map').o); H.settle();
  check(L + ': d\'s sacrifice: nothing', H.ctr(a + ':Astrid Peth') === 1);
});
// -- Brenard, Ginger Sculptor: "Each creature you control that's a Food or a Golem gets +2/+2 and has trample. Whenever another
//    nontoken creature you control dies, you may exile it. If you do, create a token that's a copy of that creature, except it's
//    a 1/1 Food Golem artifact creature in addition to its other types and it has "{2}, {T}, Sacrifice this token: You gain 3
//    life."" --
row('Brenard: a\'s Elves die: exiled, a 1/1 Food Golem copy that is 3/3 with trample; Memnite and d\'s creatures unchanged', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Brenard, Ginger Sculptor')).length === 0);
  H.put(a + ':Brenard, Ginger Sculptor'); H.put(a + ':Llanowar Elves'); H.put(a + ':Memnite'); H.put(d + ':Memnite');
  H.G(a).move(H.ref(a + ':Llanowar Elves').o, 'graveyard'); H.settle();
  const g = H.G(a), tk = g.bf.find(o => o.isToken);
  check(L + ': Elves exiled', H.z(a, 'exile').includes('Llanowar Elves') && !H.z(a, 'graveyard').includes('Llanowar Elves'));
  check(L + ': the token is a Food Golem artifact creature copy of the Elves', !!tk && tk.def.name === 'Llanowar Elves' && require('../engine2/sim/filter').hasSub(g, tk, 'food') && require('../engine2/sim/filter').hasSub(g, tk, 'golem') && tk.def.types.has('artifact'), tk && [tk.def.name, [...tk.def.types]]);
  check(L + ': it has the Food\'s gain-life ability', !!tk && (tk.def.activated || []).some(r => /sacrifice this token: you gain 3 life/i.test(r.a.text)));
  check(L + ': 3/3 with trample', tk && g.chars(tk).power === 3 && g.chars(tk).toughness === 3 && g.chars(tk).keywords.has('trample'));
  check(L + ': Memnite 1/1, no trample; d\'s Memnite 1/1', H.pt(a + ':Memnite') === '1/1' && !H.kws(a + ':Memnite').includes('trample') && H.pt(d + ':Memnite') === '1/1');
  check(L + ': nothing for d or e', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken));
  noGap(H, L);
});

// -- Great Goblin, Foul-Hearted: "Whenever Great Goblin enters or attacks, amass Goblins 3. … Armies you control have trample." --
row('Great Goblin: entering makes a 3/3 Goblin Army for a, with trample; d\'s creatures do not get trample', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Great Goblin, Foul-Hearted')).length === 0);
  H.put(a + ':Great Goblin, Foul-Hearted'); H.put(a + ':Memnite'); H.put(d + ':Memnite');
  const g = H.G(a), army = g.bf.find(o => o.isToken);
  check(L + ': one Army token for a, 3 counters', !!army && /Army/.test(army.def.name) && (army.counters || {})['+1/+1'] === 3, army && [army.def.name, army.counters]);
  check(L + ': the Army has trample, Memnite and Great Goblin do not', !!army && g.chars(army).keywords.has('trample') && !H.kws(a + ':Memnite').includes('trample') && !H.kws(a + ':Great Goblin, Foul-Hearted').includes('trample'));
  check(L + ': no Army for d or e; d\'s Memnite has no trample', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken) && !H.kws(d + ':Memnite').includes('trample'));
  noGap(H, L);
});

// -- A target tax granted to a group (601.2f): Jubilant Skybonder ('Creatures you control with flying have "Spells your
//    opponents cast that target this creature cost {2} more to cast."'), Callaphe ('Creatures and enchantments you control have
//    "… this permanent cost {1} more …"') --
const taxCast = (H, s, pool, pay) => { const g = H.G(s), b = H.find(s + ':Murder', ['hand']) || H.put(s + ':Murder', 'hand'); g.you.pool.length = 0; g.you.pool.push(...pool); g.pilot.wantsOptional = (gg, o, kind) => (kind === 'full_cost' ? (pay ? 1 : 0) : 0); b.targetIf = null; const i = g.castable(b, 'hand'); g.you.pool.length = 0; return { i, b }; };
row('Jubilant Skybonder: d\'s Murder may not target a\'s flyers unless {2} more is paid; a\'s ground creature, e\'s flyer and a\'s own spells are free', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Jubilant Skybonder')).length === 0 || unreadOf(H.def('Jubilant Skybonder')).every(w => /Spells your opponents/.test(w)));
  H.put(a + ':Jubilant Skybonder'); H.put(a + ':Ornithopter'); H.put(a + ':Memnite'); H.put(e + ':Ornithopter');
  const R = (s, n) => H.ref(s + ':' + n).o;
  { const { i, b } = taxCast(H, d, ['B', 'B', 'C'], false);
    check(L + ': {1}{B}{B} only: castable, the tax not paid', !!i && !i.fullCost);
    const f = b.targetIf && b.targetIf.fits;
    check(L + ': a\'s Skybonder and Ornithopter barred, a\'s Memnite and e\'s Ornithopter not', !!f && !f(R(a, 'Jubilant Skybonder')) && !f(R(a, 'Ornithopter')) && f(R(a, 'Memnite')) && f(R(e, 'Ornithopter'))); }
  { const { i } = taxCast(H, d, ['B', 'B', 'C', 'C', 'C'], true);
    check(L + ': {1}{B}{B} and {2}, the tax paid: cost {3}{B}{B}', !!i && i.fullCost && i.cost.generic === 3, i && [i.fullCost, i.cost]); }
  { const { i, b } = taxCast(H, a, ['B', 'B', 'C'], false);
    check(L + ': a\'s own Murder: no tax, nothing barred', !!i && !(b.targetIf && b.targetIf.tax)); }
  noGap(H, L);
});
row('Callaphe: a\'s creatures and enchantments are barred to d\'s Murder without {1} more; d\'s own are not', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Callaphe, Beloved of the Sea')).every(w => /Spells your opponents/.test(w)));
  H.put(a + ':Callaphe, Beloved of the Sea'); H.put(a + ':Memnite'); H.put(d + ':Memnite');
  const { i, b } = taxCast(H, d, ['B', 'B', 'C'], false), f = b.targetIf && b.targetIf.fits;
  check(L + ': castable without the tax', !!i && !i.fullCost);
  check(L + ': Callaphe and a\'s Memnite barred, d\'s Memnite not', !!f && !f(H.ref(a + ':Callaphe, Beloved of the Sea').o) && !f(H.ref(a + ':Memnite').o) && f(H.ref(d + ':Memnite').o));
  const p = taxCast(H, d, ['B', 'B', 'C', 'C'], true);
  check(L + ': the tax paid: cost {2}{B}{B}', !!p.i && p.i.fullCost && p.i.cost.generic === 2, p.i && p.i.cost);
  noGap(H, L);
});

// -- Valley Questcaller: "Whenever one or more other Rabbits, Bats, Birds, and/or Mice you control enter, scry 1. Other Rabbits,
//    Bats, Birds, and Mice you control get +1/+1." (the data left the head's tail in the scry's words) --
row('Valley Questcaller: itself entering: no scry; a\'s Birds of Paradise: scry 1 once, 1/2; d\'s Birds: nothing, 0/1', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Valley Questcaller')).length === 0);
  const sc = () => H.log(/scry 1/, 400).length;
  H.put(a + ':Valley Questcaller');
  check(L + ': no scry for itself', sc() === 0, H.log(/scry/));
  H.put(a + ':Birds of Paradise');
  check(L + ': one scry after a Bird of a entered', sc() === 1, H.log(/scry/));
  H.put(d + ':Birds of Paradise');
  check(L + ': none for d\'s Bird', sc() === 1, H.log(/scry/));
  check(L + ': a\'s Bird 1/2, d\'s 0/1', H.pt(a + ':Birds of Paradise') === '1/2' && H.pt(d + ':Birds of Paradise') === '0/1');
  noGap(H, L);
});

// -- Ancient Imperiosaur: "Convoke … This creature enters with two +1/+1 counters on it for each creature that convoked it." --
row('Ancient Imperiosaur: two creatures convoke it: four +1/+1 counters; cast with mana only: none', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Ancient Imperiosaur')).length === 0);
  const g = H.G(a); g.phase = 'main2';
  for (const n of ['Memnite', 'Ornithopter', 'Llanowar Elves']) H.put(a + ':' + n);
  check(L + ': cast', !!H.cast(a + ':Ancient Imperiosaur', { pool: ['G', 'G', 'C', 'C', 'C'] }));
  const ai = H.ref(a + ':Ancient Imperiosaur').o;
  check(L + ': two creatures tapped for convoke', (ai.convokedWith || []).length === 2 && g.bf.filter(o => o.tapped && o.def.isCreature).length === 2, (ai.convokedWith || []).map(o => o.def.name));
  check(L + ': four counters', H.ctr(a + ':Ancient Imperiosaur') === 4, H.ctr(a + ':Ancient Imperiosaur'));
  // d with no other creature: nothing can convoke it, no counters
  check(L + ': d casts it with mana only: no counters', !!H.cast(d + ':Ancient Imperiosaur', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C'] }) && H.ctr(d + ':Ancient Imperiosaur') === 0 && !(H.ref(d + ':Ancient Imperiosaur').o.convokedWith || []).length);
  check(L + ': d\'s cast added none to a\'s', H.ctr(a + ':Ancient Imperiosaur') === 4);
  noGap(H, L);
});

// -- Flashback paid by tapping creatures: Battle Screech ("Flashback—Tap three untapped white creatures you control."), Group
//    Project ("Flashback—Tap three untapped creatures you control.") --
row('Battle Screech: two Birds; flashback taps three white creatures (the Birds and a Lion), two more Birds, the card exiled', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Battle Screech')).length === 0);
  H.put(a + ':Savannah Lions'); H.put(a + ':Memnite');
  H.cast(a + ':Battle Screech', { pool: ['W', 'W', 'C', 'C'] });
  check(L + ': two Birds', H.bf(a).filter(x => /^Bird/.test(x)).length === 2 && H.z(a, 'graveyard').includes('Battle Screech'));
  check(L + ': flashback with no mana', !!H.cast(a + ':Battle Screech', { from: 'graveyard', mode: 'flashback', noMana: true }));
  check(L + ': four Birds, the card in exile', H.bf(a).filter(x => /^Bird/.test(x)).length === 4 && H.z(a, 'exile').includes('Battle Screech'));
  const tapped = H.G(a).bf.filter(o => o.tapped).map(o => o.def.name).sort();
  check(L + ': the two first Birds and the Lion tapped, Memnite (colorless) not', JSON.stringify(tapped) === JSON.stringify(['Bird', 'Bird', 'Savannah Lions']), tapped);
  check(L + ': nothing for d or e', !H.bf(d).some(x => /^Bird/.test(x)) && !H.bf(e).some(x => /^Bird/.test(x)));
  noGap(H, L);
});
row('Battle Screech flashback: only two white creatures: not castable that way', (H, a, d, e, L) => {
  H.put(a + ':Savannah Lions'); H.put(a + ':Memnite'); H.put(a + ':Ornithopter');
  H.G(a).move(H.find(a + ':Battle Screech'), 'graveyard');
  check(L + ': not castable', !H.cast(a + ':Battle Screech', { from: 'graveyard', mode: 'flashback', noMana: true }) && H.z(a, 'graveyard').includes('Battle Screech'));
});
row('Group Project: flashback taps any three creatures of a', (H, a, d, e, L) => {
  check(L + ': read', unreadOf(H.def('Group Project')).length === 0);
  for (const n of ['Memnite', 'Ornithopter', 'Savannah Lions']) H.put(a + ':' + n);
  H.G(a).move(H.find(a + ':Group Project'), 'graveyard');
  check(L + ': flashback with no mana', !!H.cast(a + ':Group Project', { from: 'graveyard', mode: 'flashback', noMana: true }));
  check(L + ': a Spirit for a, three creatures tapped, the card exiled', H.bf(a).filter(x => /^Spirit/.test(x)).length === 1 && H.G(a).bf.filter(o => o.tapped).length === 3 && H.z(a, 'exile').includes('Group Project'), H.bf(a));
  noGap(H, L);
});

console.log(`sim-part-t213: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
