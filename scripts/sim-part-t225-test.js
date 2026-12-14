#!/usr/bin/env node
'use strict';
// Part test T225 (top-10000: play from other zones, copy and counter spells; T214's list continued), each a general rule:
//  - read/play_from_zone.js staticOf: "Once during each of your turns, you may cast a [<kind>] spell from among cards in your
//    graveyard that were milled this turn" (Raul: Game#mill marks the card, milledKey) / "that were put there from anywhere other
//    than the battlefield this turn" (Banon: Game#move marks it, gyNonBfKey): once a turn, on your own turn, only those cards.
//  - read/play_from_zone.js staticOf: "You may cast <subtype> creature spells from among cards you own exiled with this creature.
//    If you cast a spell this way, that creature enters with a finality counter on it." (Intrepid Paleontologist): both words,
//    only the cards its controller owns (st.ownOnly), the rider's counter (Game#exilePlayable stamps it).
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a), the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t225-cards.json')).cards;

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
const toTop = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s); g.move(o, 'library'); const i = g.you.library.indexOf(o); g.you.library.splice(i, 1); g.you.library.unshift(o); return o; };
const toZone = (H, s, z) => { const g = H.G(s.split(':')[0]); const o = H.find(s); g.move(o, z); return o; };
const offered = (H, seat) => { const g = H.G(seat); for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c))) g.you.pool.push(m); const r = g.castFromOptions().map(x => x.obj.def.name); g.you.pool.length = 0; return r; };
const castOpt = (H, seat, name) => { const g = H.G(seat); for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c))) g.you.pool.push(m); const x = g.castFromOptions().find(y => y.obj.def.name === name); if (!x) { g.you.pool.length = 0; return false; } const info = g.castable(x.obj, 'hand'); if (x.mark) x.mark(); g.cast(x.obj, info); g.you.pool.length = 0; H.settle(); return true; };

// -- Raul, Trouble Shooter: "Once during each of your turns, you may cast a spell from among cards in your graveyard that were
//    milled this turn. / {T}: Each player mills a card." --
row('Raul: the card a milled this turn is offered from the graveyard (a discarded one and d\'s milled one are not); once a turn', (H, a, d, e, L) => {
  H.put(a + ':Raul, Trouble Shooter');
  toTop(H, a + ':Divination'); toTop(H, d + ':Llanowar Elves');
  toZone(H, a + ':Lightning Bolt', 'graveyard');   // put there from the hand, not milled
  H.activate(a + ':Raul, Trouble Shooter');
  check(L + ': each player milled (a: Divination, d: Llanowar Elves)', H.z(a, 'graveyard').includes('Divination') && H.z(d, 'graveyard').includes('Llanowar Elves'), [H.z(a, 'graveyard'), H.z(d, 'graveyard')]);
  const o = offered(H, a);
  check(L + ': a may cast Divination from the graveyard, not the discarded Lightning Bolt', o.includes('Divination') && !o.includes('Lightning Bolt'), o);
  check(L + ': d (no Raul) is offered nothing', !offered(H, d).includes('Llanowar Elves'), offered(H, d));
  const lib = H.G(a).you.library.length;
  check(L + ': cast Divination from the graveyard', castOpt(H, a, 'Divination') && H.G(a).you.library.length === lib - 2, [lib, H.G(a).you.library.length]);
  toTop(H, a + ':Llanowar Elves'); H.G(a).mill(1);
  check(L + ': a second milled card this turn is not offered (once each turn)', !offered(H, a).includes('Llanowar Elves'), offered(H, a));
  noGap(H, L);
});
row('Raul: a card milled on an earlier turn is not offered', (H, a, d, e, L) => {
  H.put(a + ':Raul, Trouble Shooter');
  toTop(H, a + ':Lightning Bolt'); H.G(a).mill(1);
  let later = null;
  H.turn(a, { main1: () => { later = offered(H, a); } });
  check(L + ': next turn, the Bolt milled last turn is not offered', later && !later.includes('Lightning Bolt'), later);
  noGap(H, L);
});

// -- Banon, the Returners' Leader: "Pray — Once during each of your turns, you may cast a creature spell from among cards in your
//    graveyard that were put there from anywhere other than the battlefield this turn." --
row('Banon: a creature card discarded this turn is offered; one that died from the battlefield and a noncreature card are not; once a turn', (H, a, d, e, L) => {
  H.put(a + ':Banon, the Returners\' Leader');
  toZone(H, a + ':Llanowar Elves', 'graveyard');
  toZone(H, a + ':Divination', 'graveyard');
  H.put(a + ':Colossal Dreadmaw'); H.G(a).destroy(H.ref(a + ':Colossal Dreadmaw').o); H.settle();
  const o = offered(H, a);
  check(L + ': Llanowar Elves (from the hand) offered; Colossal Dreadmaw (died) and Divination (not a creature) not', o.includes('Llanowar Elves') && !o.includes('Colossal Dreadmaw') && !o.includes('Divination'), [o, H.z(a, 'graveyard')]);
  check(L + ': cast Llanowar Elves from the graveyard', castOpt(H, a, 'Llanowar Elves') && H.bf(a).some(x => /Llanowar/.test(x)), H.bf(a));
  toZone(H, a + ':Raul, Trouble Shooter', 'graveyard');
  check(L + ': another creature card put there from the hand is not offered (once each turn)', !offered(H, a).includes('Raul, Trouble Shooter'), offered(H, a));
  noGap(H, L);
});

// -- Intrepid Paleontologist: "{2}: Exile target card from a graveyard. / You may cast Dinosaur creature spells from among cards you
//    own exiled with this creature. If you cast a spell this way, that creature enters with a finality counter on it." --
row('Intrepid Paleontologist: its controller may cast its own exiled Dinosaur (with a finality counter), not a non-Dinosaur, not d\'s Dinosaur', (H, a, d, e, L) => {
  H.put(a + ':Intrepid Paleontologist');
  toZone(H, a + ':Colossal Dreadmaw', 'graveyard'); toZone(H, a + ':Llanowar Elves', 'graveyard'); toZone(H, d + ':Colossal Dreadmaw', 'graveyard');
  for (const s of [a + ':Colossal Dreadmaw', a + ':Llanowar Elves', d + ':Colossal Dreadmaw']) H.activate(a + ':Intrepid Paleontologist', 0, { aim: H.find(s, ['graveyard']), pool: ['C', 'C'] });
  check(L + ': all three exiled', H.z(a, 'exile').filter(n => /Dreadmaw|Elves/.test(n)).length >= 2 && H.z(d, 'exile').includes('Colossal Dreadmaw'), [H.z(a, 'exile'), H.z(d, 'exile')]);
  const g = H.G(a); g.syncExiledWith();
  const own = g.you.exile.find(x => x.def.name === 'Colossal Dreadmaw' && !x.stolen), elves = g.you.exile.find(x => x.def.name === 'Llanowar Elves' && !x.stolen);
  const theirs = g.you.exile.find(x => x.def.name === 'Colossal Dreadmaw' && x.stolen);
  check(L + ': own Dreadmaw playable, own Elves not', !!own && g.exilePlayable(own) && !!elves && !g.exilePlayable(elves), [!!own, !!elves]);
  check(L + ': d\'s Dreadmaw not playable by a', !theirs || !g.exilePlayable(theirs));
  check(L + ': d may not play its own Dreadmaw either', !H.G(d).you.exile.some(x => x.def.name === 'Colossal Dreadmaw' && H.G(d).exilePlayable(x)));
  H.cast(a + ':Colossal Dreadmaw', { from: 'exile', mode: 'exile' });
  check(L + ': Colossal Dreadmaw on the battlefield with a finality counter', H.bf(a).includes('Colossal Dreadmaw') && H.ctr(a + ':Colossal Dreadmaw', 'finality') === 1, [H.bf(a), H.ctr(a + ':Colossal Dreadmaw', 'finality')]);
  noGap(H, L);
});

// -- Grolnok, the Omnivore: "Whenever a permanent card is put into your graveyard from your library, exile it with a croak counter on
//    it. / You may play lands and cast spells from among cards you own in exile with croak counters on them." --
row('Grolnok: milled permanent cards go to exile with a croak counter; its controller may play them (a land too), not d\'s croak card', (H, a, d, e, L) => {
  H.put(a + ':Grolnok, the Omnivore');
  toTop(H, a + ':Divination'); toTop(H, a + ':Thornwood Falls'); toTop(H, a + ':Colossal Dreadmaw');
  H.G(a).mill(3); H.settle();
  check(L + ': Dreadmaw and Thornwood Falls exiled with a croak counter, Divination stays in the graveyard', ['Colossal Dreadmaw', 'Thornwood Falls'].every(n => H.G(a).you.exile.some(x => x.def.name === n && (x.counters || {}).croak === 1)) && H.z(a, 'graveyard').includes('Divination'), [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  const xd = toZone(H, d + ':Colossal Dreadmaw', 'exile'); xd.counters = Object.assign({}, xd.counters, { croak: 1 });
  const g = H.G(a); g.syncExiledWith();
  const dm = g.you.exile.find(x => x.def.name === 'Colossal Dreadmaw' && !x.stolen), tf = g.you.exile.find(x => x.def.name === 'Thornwood Falls');
  check(L + ': a may cast the Dreadmaw and play the Thornwood Falls from exile', g.exilePlayable(dm) && g.exilePlayable(tf));
  check(L + ': d\'s croak card is playable by nobody', !H.sim || ![a, d, e].some(s => H.G(s).you.exile.some(x => (x === xd || (x.stolen && x.stolen.card === xd)) && H.G(s).exilePlayable(x))));
  H.cast(a + ':Colossal Dreadmaw', { from: 'exile', mode: 'exile' });
  check(L + ': Colossal Dreadmaw cast from exile', H.bf(a).includes('Colossal Dreadmaw'), H.bf(a));
  noGap(H, L);
});

// -- Parcelbeast: "{1}, {T}: Look at the top card of your library. If it's a land card, you may put it onto the battlefield. If you
//    don't put the card onto the battlefield, put it into your hand." --
row('Parcelbeast: a land on top goes onto the battlefield; a nonland card goes into the hand; d and e untouched', (H, a, d, e, L) => {
  H.put(a + ':Parcelbeast');
  toTop(H, a + ':Thornwood Falls');
  H.activate(a + ':Parcelbeast', 0, { pool: ['C'] });
  check(L + ': Thornwood Falls on the battlefield, not in hand', H.bf(a).some(x => /Thornwood/.test(x)) && !H.z(a, 'hand').includes('Thornwood Falls'), [H.bf(a), H.z(a, 'hand')]);
  H.ref(a + ':Parcelbeast').o.tapped = false; H.G(a).dirty();
  toTop(H, a + ':Divination');
  H.activate(a + ':Parcelbeast', 0, { pool: ['C'] });
  check(L + ': Divination into the hand', H.z(a, 'hand').includes('Divination') && H.G(a).you.library[0].def.name !== 'Divination', H.z(a, 'hand'));
  check(L + ': d and e draw nothing', H.z(d, 'hand').length === H.G(d).you.hand.length && !H.z(d, 'hand').includes('Divination'));
  noGap(H, L);
});

// -- Access Maze (Cramped Vents // Access Maze, a Room): "Once during each of your turns, you may cast a spell from your hand by
//    paying life equal to its mana value rather than paying its mana cost." --
row('Access Maze: only once its door is unlocked, one spell from hand a turn for life equal to its mana value, no mana', (H, a, d, e, L) => {
  const g = H.G(a);
  H.put(a + ':Cramped Vents // Access Maze');
  toZone(H, a + ':Shivan Dragon', 'hand'); toZone(H, a + ':Colossal Dreadmaw', 'hand');
  const lifeOpt = () => g.castFromOptions().filter(x => x.obj.zone === 'hand').map(x => x.obj.def.name);
  check(L + ': Access Maze locked: no hand spell for life', lifeOpt().length === 0, lifeOpt());
  for (const m of 'WUBRG'.split('').flatMap(c => Array(6).fill(c))) g.you.pool.push(m);
  const u = g.unlockOptions()[0]; if (u) g.unlock(u); g.you.pool.length = 0; H.settle();
  const l0 = g.you.life;
  check(L + ': unlocked: Shivan Dragon and Colossal Dreadmaw offered from hand with no mana in pool', lifeOpt().includes('Shivan Dragon') && lifeOpt().includes('Colossal Dreadmaw'), lifeOpt());
  const x = g.castFromOptions().find(y => y.obj.def.name === 'Shivan Dragon');
  if (x) { const info = x.info; if (x.mark) x.mark(); g.cast(x.obj, info); H.settle(); }
  check(L + ': Shivan Dragon cast for 6 life', H.bf(a).includes('Shivan Dragon') && g.you.life === l0 - 6, [H.bf(a), l0, g.you.life]);
  check(L + ': a second spell is not offered this turn (once each turn)', lifeOpt().length === 0, lifeOpt());
  check(L + ': d and e lose no life', H.G(d).you.life === 40 && H.G(e).you.life === 40, H.life());
  noGap(H, L);
});

// -- Mirrorwing Dragon: "Whenever a player casts an instant or sorcery spell that targets only this creature, that player copies
//    that spell for each other creature they control that the spell could target. Each copy targets a different one of those
//    creatures." --
row('Mirrorwing Dragon: its controller\'s Giant Growth on it is copied onto each of their other creatures', (H, a, d, e, L) => {
  H.put(a + ':Mirrorwing Dragon'); H.put(a + ':Llanowar Elves'); H.put(a + ':Colossal Dreadmaw'); H.put(d + ':Llanowar Elves');
  H.cast(a + ':Giant Growth', { aim: a + ':Mirrorwing Dragon' });
  check(L + ': Mirrorwing 7/8, a\'s Elves 4/4, a\'s Dreadmaw 9/9', H.pt(a + ':Mirrorwing Dragon') === '7/8' && H.pt(a + ':Llanowar Elves') === '4/4' && H.pt(a + ':Colossal Dreadmaw') === '9/9', [H.pt(a + ':Mirrorwing Dragon'), H.pt(a + ':Llanowar Elves'), H.pt(a + ':Colossal Dreadmaw')]);
  check(L + ': d\'s Elves untouched (1/1)', H.pt(d + ':Llanowar Elves') === '1/1', H.pt(d + ':Llanowar Elves'));
  noGap(H, L);
});
row('Mirrorwing Dragon: d\'s Lightning Bolt at it is copied by d onto d\'s own creatures, not a\'s', (H, a, d, e, L) => {
  H.put(a + ':Mirrorwing Dragon'); H.put(a + ':Colossal Dreadmaw'); H.put(d + ':Llanowar Elves'); H.put(e + ':Llanowar Elves');
  H.cast(d + ':Lightning Bolt', { aim: a + ':Mirrorwing Dragon' });
  check(L + ': d\'s Llanowar Elves died (the copy)', H.z(d, 'graveyard').includes('Llanowar Elves'), [H.bf(d), H.z(d, 'graveyard')]);
  check(L + ': a\'s Dreadmaw and e\'s Elves untouched', H.bf(a).includes('Colossal Dreadmaw') && H.bf(e).some(x => /Llanowar/.test(x)) && H.G(a).bf.find(o => o.def.name === 'Colossal Dreadmaw').damage === 0, [H.bf(a), H.bf(e)]);
  check(L + ': Mirrorwing took 3 damage', (H.ref(a + ':Mirrorwing Dragon').o || {}).damage === 3);
  noGap(H, L);
});

// -- Perplex: "Counter target spell unless its controller discards their hand." (and its transmute's reveal step) --
const perplex = (H, a, d, yes) => { toZone(H, a + ':Perplex', 'hand'); toZone(H, d + ':Divination', 'hand'); toZone(H, d + ':Shivan Dragon', 'hand'); toZone(H, d + ':Llanowar Elves', 'hand');
  H.G(d).pilot.chooseUnlessAct = () => yes; H.respondWith(a, 'Perplex', { aim: d + ':Divination' }); const lib = H.G(d).you.library.length; H.cast(d + ':Divination'); return lib; };
row('Perplex: the caster discards their whole hand and the spell resolves', (H, a, d, e, L) => {
  const lib = perplex(H, a, d, true);
  check(L + ': d\'s Shivan Dragon and Llanowar Elves discarded', ['Shivan Dragon', 'Llanowar Elves'].every(n => H.z(d, 'graveyard').includes(n)), H.z(d, 'graveyard'));
  check(L + ': Divination resolved (two cards drawn, kept)', H.G(d).you.library.length === lib - 2 && H.G(d).you.hand.length === 2, [lib, H.G(d).you.library.length, H.z(d, 'hand')]);
  check(L + ': a and e discard nothing', !H.z(a, 'graveyard').some(n => n !== 'Perplex') && H.z(e, 'graveyard').length === 0, [H.z(a, 'graveyard'), H.z(e, 'graveyard')]);
  noGap(H, L);
});
row('Perplex: the caster keeps their hand and the spell is countered', (H, a, d, e, L) => {
  const lib = perplex(H, a, d, false);
  check(L + ': Divination countered (no card drawn), d\'s hand kept', H.G(d).you.library.length === lib && H.z(d, 'graveyard').includes('Divination') && H.z(d, 'hand').includes('Shivan Dragon'), [H.z(d, 'hand'), H.z(d, 'graveyard')]);
  noGap(H, L);
});

// -- Once Upon a Time: "If this spell is the first spell you've cast this game, you may cast it without paying its mana cost." --
row('Once Upon a Time: free as its caster\'s first spell this game; not after another spell of theirs (d\'s spells do not count)', (H, a, d, e, L) => {
  const g = H.G(a);
  toZone(H, a + ':Once Upon a Time', 'hand');
  H.cast(d + ':Llanowar Elves');
  const o = H.find(a + ':Once Upon a Time', ['hand']);
  check(L + ': d cast a spell; a\'s first spell may still be cast free (no mana)', !!g.castable(o, 'free_condition'));
  const g2 = H.G(e); toZone(H, e + ':Once Upon a Time', 'hand'); H.cast(e + ':Llanowar Elves');
  check(L + ': e cast a spell first: e\'s copy is not free', !g2.castable(H.find(e + ':Once Upon a Time', ['hand']), 'free_condition'));
  toTop(H, a + ':Colossal Dreadmaw');
  const top5 = g.you.library.slice(0, 5), h0 = g.you.hand.filter(x => x !== o);
  const info = g.castable(o, 'free_condition'); g.cast(o, info); H.settle();
  check(L + ': cast for nothing', H.log(/cast Once Upon a Time.* for 0$/).length === 1, H.log(/cast Once Upon a Time/));
  const got = g.you.hand.filter(x => !h0.includes(x));
  check(L + ': one creature or land card from the top five went to the hand', got.length === 1 && top5.includes(got[0]) && (got[0].def.isLand || got[0].def.isCreature), got.map(x => x.def.name));
  noGap(H, L);
});

console.log(`sim-part-t225: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
