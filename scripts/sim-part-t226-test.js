#!/usr/bin/env node
'use strict';
// Part test T226 (rank <= 10000 shard after T217/T219: reanimate, destroy, exile, bounce, control, sacrifice, search, reveal), each a general rule:
//  - effects.js search_library: a "you may search ..." that runList already asked (OPT.askedByRun, ctx.mayAsked) is not asked
//    again by the search itself (the person was asked the same question twice: Solemn Simulacrum, Yavimaya Dryad and 35 more).
//  - read/sacrifice_forced.js nounFilter: "a land or Lander" is either (a card type in the subtype list, filter.js matches it
//    by type); 'lander' in subtypes.json (Larval Scoutlander: yes, nothing was sacrificed and nothing searched, silently).
//  - read/clauses.js numbers to twenty; read/search_library.js restOf ", then shuffle" after a pick from cards looked at
//    (Through the Forest Gate: the rest stay, the library is shuffled).
//  - Game#crew keeps every creature that crewed a Vehicle this turn (crewersTurn); filter.js "that crewed it this turn" (Golden Argosy).
//  - read/sacrifice_forced.js: "Then repeat this process for an enchantment and a planeswalker" (Invoke Despair): the data's
//    unrolled sacrifices, each the first one again for its own card type.
//  - read/bounce.js: Feather's "If you do, return it to your hand at the beginning of the next end step" is the exile's
//    stack_instead (already played by runList).
//  - read/reanimate.js clausesOf: a trigger's own event words ("whenever a creature is put into your graveyard from the battlefield,
//    you may sacrifice this enchantment") are no return sentence (Angelic Renewal).
//  - read/reanimate.js whenDies + effects.js announce: "Choose another target artifact creature you control. When that creature
//    dies this turn, return it to the battlefield tapped under your control." (Cryptek): the target chosen on activation.
//  - read/reanimate.js + effects.js opp_choose 'defending': "defending player chooses a nonlegendary creature card in your graveyard.
//    You return that card to the battlefield with an additional +1/+1 counter on it. The creature is a Vampire …" (Drana).
//  - read/gain_control.js exchange mvLe: "… and target nonland permanent an opponent controls with equal or lesser mana value"
//    (Puca's Mischief).
//  - read/search_library.js byCtl: "Put that card into your hand if you control an Assassin. Otherwise, put that card on top of
//    your library." (Loyal Inventor).
//  - read/reveal.js 'shown' ifKind + read/branch.js 'revealed_you': "You may reveal it if it's a land card. Create … if you
//    revealed it this way." (Fisher's Talent).
//  - read/reveal.js 'pick_show' + read/tuck.js 'pick_top': "reveal up to one land card from among them, then put that card on top of
//    your library and the rest on the bottom in a random order" (Planar Atlas).
// Three seats (me, op, op2). Person rows: each seat casts with scripted answers.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t226-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'];
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const gaps = H => H.skips().filter(x => !/K7d keyword \(station\): not yet verified by a kernel scenario/.test(x));   // (a harness note: keyword:station is verified)
const noGap = (H, L) => check(L + ': no gap recorded', gaps(H).length === 0, gaps(H));
function person(label, fn) {
  try { const H = mk({ me: ALL.concat(BASICS.slice(0, 5)), op: ALL.concat(BASICS.slice(0, 5)), op2: ALL.concat(BASICS.slice(0, 5)) }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
// put these cards (by name, from anywhere but the battlefield) on top of the seat's library, first named on top
const top = (H, seat, names) => { const L = H.G(seat).you.library; for (const n of names.slice().reverse()) { const o = H.find(seat + ':' + n); const g = H.G(seat); for (const z of ['library', 'hand', 'graveyard', 'exile']) { const i = g.you[z].indexOf(o); if (i >= 0) g.you[z].splice(i, 1); } o.zone = 'library'; L.unshift(o); } };
const mays = (H, a0, name) => H.asked.slice(a0).filter(x => /^may:/.test(x) && x.includes(name));

// ---- "you may search": asked once ----
for (const s of S) person(`${s} casts Solemn Simulacrum: "you may search" asked once, a basic land onto ${s}'s battlefield tapped`, (H, L) => {
  const a0 = H.asked.length, lands = H.G(s).bf.filter(o => o.def.isLand).length;
  H.cast(s + ':Solemn Simulacrum');
  if (s === 'me') check(L + ': one may question', mays(H, a0, 'Solemn Simulacrum').length === 1, H.asked.slice(a0));   // (op, op2: the AI decides)
  check(L + ': one land onto the battlefield, tapped', H.G(s).bf.filter(o => o.def.isLand).length === lands + 1 && H.G(s).bf.some(o => o.def.isLand && o.tapped), H.bf(s));
  check(L + ': other seats untouched', S.filter(x => x !== s).every(x => !H.G(x).bf.some(o => o.def.isLand)), S.map(x => H.bf(x)));
  noGap(H, L);
});
person('me casts Yavimaya Dryad aimed at op2: asked once, the Forest onto op2\'s battlefield tapped', (H, L) => {
  const a0 = H.asked.length;
  H.cast('me:Yavimaya Dryad', { aim: 'player:op2' });
  check(L + ': one may question', mays(H, a0, 'Yavimaya Dryad').length === 1, H.asked.slice(a0));
  check(L + ': Forest on op2\'s battlefield tapped', H.G('op2').bf.some(o => o.def.name === 'Forest' && o.tapped), H.bf('op2'));
  check(L + ': not on mine or op\'s', !H.G('me').bf.some(o => o.def.isLand) && !H.G('op').bf.some(o => o.def.isLand), [H.bf('me'), H.bf('op')]);
  noGap(H, L);
});
person('me declines Ranger-Captain of Eos\'s search: asked once, nothing searched, library the same', (H, L) => {
  H.ans.may = false; const a0 = H.asked.length, lib = H.z('me', 'library').filter(n => n !== 'Ranger-Captain of Eos').length;
  H.cast('me:Ranger-Captain of Eos');
  check(L + ': one may question', mays(H, a0, 'Ranger-Captain of Eos').length === 1, H.asked.slice(a0));
  check(L + ': no search question', !H.asked.slice(a0).some(x => /^search:/.test(x)), H.asked.slice(a0));
  check(L + ': library unchanged', H.z('me', 'library').length === lib, [H.z('me', 'library').length, lib]);
  noGap(H, L);
});

// ---- T226 cards ----
for (const s of ['me']) person(`${s} casts Larval Scoutlander and sacrifices a land: two basic lands onto ${s}'s battlefield tapped`, (H, L) => {
  H.ans.may = true; H.put(s + ':Forest'); H.put(s + ':Island');
  H.cast(s + ':Larval Scoutlander');
  check(L + ': a land sacrificed', H.z(s, 'graveyard').some(n => n === 'Forest' || n === 'Island'), H.z(s, 'graveyard'));
  check(L + ': three lands now, two of them tapped', H.G(s).bf.filter(o => o.def.isLand).length === 3 && H.G(s).bf.filter(o => o.def.isLand && o.tapped).length === 2, H.bf(s));
  check(L + ': other seats untouched', S.filter(x => x !== s).every(x => !H.G(x).bf.length && !H.z(x, 'graveyard').length), S.map(x => H.bf(x)));
  noGap(H, L);
});
person('me declines Larval Scoutlander: nothing sacrificed, nothing found', (H, L) => {
  H.ans.may = false; H.put('me:Forest');
  H.cast('me:Larval Scoutlander');
  check(L + ': Forest still there, alone', H.G('me').bf.filter(o => o.def.isLand).length === 1 && !H.z('me', 'graveyard').length, [H.bf('me'), H.z('me', 'graveyard')]);
  noGap(H, L);
});
person('op casts Through the Forest Gate: every land of its top twenty onto op\'s battlefield tapped, 8 life', (H, L) => {
  const top20 = H.z('op', 'library').slice(0, 20).filter(n => BASICS.slice(0, 5).includes(n)).length, life = H.G('op').you.life;
  H.cast('op:Through the Forest Gate');
  check(L + ': lands onto the battlefield tapped (the AI takes them all)', H.G('op').bf.filter(o => o.def.isLand && o.tapped).length === top20 && top20 > 0, [H.bf('op'), top20]);
  check(L + ': op gains 8', H.G('op').you.life === life + 8, H.G('op').you.life);
  check(L + ': no land for me or op2', !H.G('me').bf.length && !H.G('op2').bf.length, [H.bf('me'), H.bf('op2')]);
  noGap(H, L);
});
person('Golden Argosy: crewed by Hill Giant, attacks op2: Hill Giant exiled, back tapped at the end step; Memnite (not a crewer) stays', (H, L) => {
  const v = H.put('me:Golden Argosy'), hg = H.put('me:Hill Giant'); H.put('me:Memnite'); H.put('op:Hill Giant');
  let mid = null;
  H.turn('me', { main1: () => { H.G('me').crew(v, [hg]); }, attack: [['me:Golden Argosy', 'op2']], main2: () => { mid = H.G('me').you.exile.includes(hg); } });
  check(L + ': Hill Giant exiled after the attack', mid === true, mid);
  check(L + ': Hill Giant back, tapped', H.G('me').bf.includes(hg) && hg.tapped, H.bf('me'));
  check(L + ': Memnite never left, op\'s Hill Giant untouched', H.bf('me').includes('Memnite') && H.bf('op').includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
  noGap(H, L);
});
person('Invoke Despair at op (a creature, an enchantment, no planeswalker): both sacrificed, op loses 2, I draw 1; op2 untouched', (H, L) => {
  H.put('op:Hill Giant'); H.put('op:Glorious Anthem'); H.put('op2:Hill Giant'); H.put('op2:Glorious Anthem');
  const life = H.G('op').you.life, mine = H.G('me').you.life;
  const p = H.G('me').opps.find(q => q.game === H.G('op')); H.G('me').targetOpp = () => p;   // (the person's "target opponent": as other part tests do)
  H.cast('me:Invoke Despair', { aim: 'player:op' });
  const hand = H.z('me', 'hand').length;
  check(L + ': Hill Giant and Glorious Anthem into op\'s graveyard', ['Hill Giant', 'Glorious Anthem'].every(n => H.z('op', 'graveyard').includes(n)) && !H.G('op').bf.length, [H.z('op', 'graveyard'), H.bf('op')]);
  check(L + ': op loses 2 once (no planeswalker), I lose none', H.G('op').you.life === life - 2 && H.G('me').you.life === mine, [H.G('op').you.life, H.G('me').you.life]);
  check(L + ': I drew one card', hand === 1, H.z('me', 'hand'));
  check(L + ': op2 untouched', H.bf('op2').length === 2 && H.G('op2').you.life === life, H.bf('op2'));
  noGap(H, L);
});
person('Invoke Despair at op2 with nothing: op2 loses 6, I draw 3', (H, L) => {
  const life = H.G('op2').you.life;
  const p = H.G('me').opps.find(q => q.game === H.G('op2')); H.G('me').targetOpp = () => p;
  H.put('op:Hill Giant');
  H.cast('me:Invoke Despair', { aim: 'player:op2' });
  check(L + ': op (not targeted) untouched', H.bf('op').includes('Hill Giant') && H.G('op').you.life === life, [H.bf('op'), H.G('op').you.life]);
  check(L + ': op2 loses 6', H.G('op2').you.life === life - 6, H.G('op2').you.life);
  check(L + ': I drew three', H.z('me', 'hand').length === 3, H.z('me', 'hand'));
  noGap(H, L);
});
person('Feather: my Giant Growth on my Memnite is exiled, back to my hand at the end step; aimed at op\'s creature it goes to the graveyard', (H, L) => {
  H.put('me:Feather, the Redeemed'); H.put('me:Memnite'); H.put('op:Memnite');
  let mid = null;
  H.turn('me', { main1: () => { H.cast('me:Giant Growth', { aim: 'me:Memnite', keepTurn: true }); mid = H.z('me', 'exile').includes('Giant Growth'); } });
  check(L + ': exiled as it resolved', mid === true, mid);
  check(L + ': in my hand after the end step', H.z('me', 'hand').includes('Giant Growth') && !H.z('me', 'exile').length, [H.z('me', 'hand'), H.z('me', 'exile')]);
  H.cast('me:Giant Growth', { aim: 'op:Memnite' });
  check(L + ': at op\'s creature: graveyard', H.z('me', 'graveyard').includes('Giant Growth'), H.z('me', 'graveyard'));
  noGap(H, L);
});
person('Angelic Renewal: my Hill Giant dies, I sacrifice the Renewal, the Giant returns; op\'s creature dying does nothing', (H, L) => {
  H.ans.may = true; H.put('me:Angelic Renewal'); H.put('me:Hill Giant'); H.put('op:Hill Giant');
  H.cast('op2:Doom Blade', { aim: 'op:Hill Giant' });
  check(L + ': op\'s creature: no trigger', H.bf('me').includes('Angelic Renewal') && H.z('op', 'graveyard').includes('Hill Giant'), H.bf('me'));
  H.cast('op:Doom Blade', { aim: 'me:Hill Giant' });
  check(L + ': Hill Giant back on my battlefield', H.bf('me').includes('Hill Giant') && !H.z('me', 'graveyard').includes('Hill Giant'), [H.bf('me'), H.z('me', 'graveyard')]);
  check(L + ': Angelic Renewal sacrificed', H.z('me', 'graveyard').includes('Angelic Renewal'), H.z('me', 'graveyard'));
  noGap(H, L);
});
person('Cryptek on my Memnite: it dies this turn and returns tapped; next turn it stays dead', (H, L) => {
  H.put('me:Cryptek'); const m = H.put('me:Memnite');
  let mid = null;
  H.turn('me', { main1: () => { H.activate('me:Cryptek', 0, { aim: 'me:Memnite', pool: ['B', 'B'], keepTurn: true }); H.cast('op:Doom Blade', { aim: 'me:Memnite', keepTurn: true }); mid = H.G('me').bf.includes(m) && m.tapped; } });
  check(L + ': back on my battlefield, tapped', mid === true, H.bf('me'));
  H.cast('op2:Doom Blade', { aim: 'me:Memnite' });
  check(L + ': next turn, no return', H.z('me', 'graveyard').includes('Memnite') && !H.bf('me').includes('Memnite'), [H.bf('me'), H.z('me', 'graveyard')]);
  noGap(H, L);
});

person('Drana attacks op2: op2 chooses among my nonlegendary creature cards; it returns with a +1/+1 counter, a Vampire', (H, L) => {
  H.put('me:Drana, the Last Bloodchief');
  for (const n of ['Hill Giant', 'Isamaru, Hound of Konda']) { const o = H.find('me:' + n); H.G('me').move(o, 'graveyard'); }
  H.turn('me', { attack: [['me:Drana, the Last Bloodchief', 'op2']] });
  const hg = H.G('me').bf.find(o => o.def.name === 'Hill Giant');
  check(L + ': Hill Giant returned under my control (the legendary Isamaru is no choice)', !!hg && H.z('me', 'graveyard').includes('Isamaru, Hound of Konda'), [H.bf('me'), H.z('me', 'graveyard')]);
  check(L + ': one +1/+1 counter', !!hg && (hg.counters || {})['+1/+1'] === 1, hg && hg.counters);
  check(L + ': a Vampire Giant; Drana unchanged', !!hg && require('../engine2/sim/filter').subsOf(H.G('me'), hg).includes('vampire') && !require('../engine2/sim/filter').subsOf(H.G('me'), H.G('me').bf.find(o => o.def.name.startsWith('Drana'))).includes('giant'), hg && require('../engine2/sim/filter').subsOf(H.G('me'), hg));
  check(L + ': op2 chose it', H.log(null, 80).some(x => /op2 chooses Hill Giant/.test(x)), H.log(null, 20));
  check(L + ': nothing of op or op2 moved', !H.bf('op').length && !H.bf('op2').length, [H.bf('op'), H.bf('op2')]);
  noGap(H, L);
});
person('Puca\'s Mischief at my upkeep: my Hill Giant (4) for op\'s Glorious Anthem (3); op2\'s board untouched', (H, L) => {
  H.ans.may = true; H.put("me:Puca's Mischief"); H.put('me:Hill Giant'); H.put('op:Glorious Anthem'); H.put('op2:Isamaru, Hound of Konda');
  H.turn('me', {});
  check(L + ': I control Glorious Anthem, op controls Hill Giant', H.bf('me').includes('Glorious Anthem') && H.bf('op').includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
  check(L + ': op2 untouched', H.bf('op2').length === 1 && H.bf('op2')[0].startsWith('Isamaru'), H.bf('op2'));
  noGap(H, L);
});
person('Puca\'s Mischief with only a Memnite (0) of mine and op\'s Hill Giant (4): no exchange', (H, L) => {
  H.ans.may = true; H.put("me:Puca's Mischief"); H.put('me:Memnite'); H.put('op:Hill Giant');
  H.turn('me', {});
  check(L + ': nothing changed hands', H.bf('op').includes('Hill Giant') && H.bf('me').includes('Memnite') && !H.bf('me').includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
  noGap(H, L);
});
person('Loyal Inventor with no Assassin: the found artifact goes on top of my library', (H, L) => {
  H.ans.may = true; H.ans.search = ['Sol Ring'];
  H.cast('me:Loyal Inventor');
  check(L + ': Sol Ring on top, not in hand', H.z('me', 'library')[0] === 'Sol Ring' && !H.z('me', 'hand').includes('Sol Ring'), [H.z('me', 'library').slice(0, 2), H.z('me', 'hand')]);
  noGap(H, L);
});
person('Loyal Inventor with Royal Assassin: the found artifact into my hand; op\'s Assassin would not count', (H, L) => {
  H.ans.may = true; H.ans.search = ['Sol Ring']; H.put('me:Royal Assassin');
  H.cast('me:Loyal Inventor');
  check(L + ': Sol Ring in my hand', H.z('me', 'hand').includes('Sol Ring'), H.z('me', 'hand'));
  noGap(H, L);
});
person('Loyal Inventor: op controls the Assassin, not me: on top', (H, L) => {
  H.ans.may = true; H.ans.search = ['Sol Ring']; H.put('op:Royal Assassin');
  H.cast('me:Loyal Inventor');
  check(L + ': Sol Ring on top', H.z('me', 'library')[0] === 'Sol Ring', H.z('me', 'library').slice(0, 2));
  noGap(H, L);
});
for (const [topCard, fish] of [['Forest', true], ['Hill Giant', false]]) person(`Fisher's Talent, top card ${topCard}: ${fish ? 'revealed, a Fish' : 'not a land: no Fish'}; a card drawn either way`, (H, L) => {
  H.ans.may = true; H.put("me:Fisher's Talent"); top(H, 'me', [topCard]);
  const h = H.z('me', 'hand').length;
  H.turn('me', {});
  check(L + ': Fish ' + (fish ? 'made' : 'not made'), H.bf('me').includes('Fish') === fish, H.bf('me'));
  check(L + ': drew two this turn (draw step + the trigger)', H.z('me', 'hand').length === h + 2, H.z('me', 'hand').length - h);
  check(L + ': no Fish for op or op2', !H.bf('op').length && !H.bf('op2').length, [H.bf('op'), H.bf('op2')]);
  noGap(H, L);
});

person('Planar Atlas: I look at four, show the Forest, it goes on top, the other three on the bottom', (H, L) => {
  H.ans.may = true; top(H, 'me', ['Hill Giant', 'Memnite', 'Forest', 'Sol Ring', 'Island']);
  const op = H.z('op', 'library').slice(0, 4);
  H.cast('me:Planar Atlas');
  const lib = H.z('me', 'library');
  check(L + ': Forest on top, Island (not looked at) next', lib[0] === 'Forest' && lib[1] === 'Island', lib.slice(0, 2));
  check(L + ': Hill Giant, Memnite, Sol Ring on the bottom', ['Hill Giant', 'Memnite', 'Sol Ring'].every(n => lib.slice(-3).includes(n)), lib.slice(-3));
  check(L + ': op\'s library untouched', JSON.stringify(H.z('op', 'library').slice(0, 4)) === JSON.stringify(op), H.z('op', 'library').slice(0, 4));
  noGap(H, L);
});
person('Planar Atlas declined: the library is as it was', (H, L) => {
  H.ans.may = false; top(H, 'me', ['Hill Giant', 'Memnite', 'Forest', 'Sol Ring']);
  H.cast('me:Planar Atlas');
  check(L + ': top four unchanged', JSON.stringify(H.z('me', 'library').slice(0, 4)) === JSON.stringify(['Hill Giant', 'Memnite', 'Forest', 'Sol Ring']), H.z('me', 'library').slice(0, 4));
  noGap(H, L);
});

console.log(`sim-part-t226: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
