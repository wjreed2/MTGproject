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

console.log(`sim-part-t225: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
