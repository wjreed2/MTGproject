#!/usr/bin/env node
'use strict';
// Part test T255 (words:quantity), played on three seats: every row runs with the card's controller on each seat (a), the
// others on d and e. "that card's / the card's / the milled card's / the exiled card's <stat>" is the card the step before acted
// on, as it last existed (read/amount.js stepStat, filter.js ownAmount); a later "its <stat>" in that sentence is that card's
// too (Sapling of Colfenor); "for each creature it devoured" counts the creatures sacrificed for its devour (Game obj.devoured).
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t255-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n)).concat(['Plains x12', 'Island', 'Swamp', 'Forest']);
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const life = (H, s) => H.G(s).you.life;
const toks = (H, s, re) => H.G(s).bf.filter(o => o.isToken && re.test(o.def.name)).length;
// the named card to library index i (0 = top)
const top = (H, s, nm, i) => { const g = H.G(s), o = H.find(s + ':' + nm); g.you[o.zone].splice(g.you[o.zone].indexOf(o), 1); o.zone = 'library'; g.you.library.splice(i || 0, 0, o); return o; };

// -- Sapling of Colfenor: "Whenever ~ attacks, reveal the top card of your library. If it's a creature card, you gain life equal
//    to that card's toughness, lose life equal to its power, then put it into your hand." Craw Wurm (6/4): +4 then -6 --
row('Sapling: reveals Craw Wurm (6/4): a gains 4 and loses 6 (its power is the card\'s, not Sapling\'s 2), Wurm to hand', (H, a, d, e, L) => {
  H.put(a + ':Sapling of Colfenor'); top(H, a, 'Craw Wurm', 1);   // the draw step takes index 0
  H.turn(a, { attack: [[a + ':Sapling of Colfenor', d]] });
  check(L + ': a at 38', life(H, a) === 38, H.life());
  check(L + ': Craw Wurm in a\'s hand', H.z(a, 'hand').includes('Craw Wurm'));
  check(L + ': e untouched', life(H, e) === 40, H.life());
  noGap(H, L);
});
row('Sapling: reveals a land: no life change, the land stays on top', (H, a, d, e, L) => {
  H.put(a + ':Sapling of Colfenor'); top(H, a, 'Island', 1);
  H.turn(a, { attack: [[a + ':Sapling of Colfenor', d]] });
  check(L + ': a at 40', life(H, a) === 40, H.life());
  check(L + ': Island still on top', H.G(a).you.library[0].def.name === 'Island');
  noGap(H, L);
});

// -- Rotfeaster Maggot: "When this creature enters, exile target creature card from a graveyard. You gain life equal to that
//    card's toughness." Craw Wurm (6/4) in d's graveyard: a gains 4 (toughness, not power) --
row('Rotfeaster Maggot: exiles d\'s Craw Wurm (6/4): a gains 4', (H, a, d, e, L) => {
  H.put(d + ':Craw Wurm', 'graveyard'); H.cast(a + ':Rotfeaster Maggot', { aim: d + ':Craw Wurm' });
  check(L + ': Wurm exiled', H.z(d, 'exile').includes('Craw Wurm'));
  check(L + ': a at 44', life(H, a) === 44, H.life());
  check(L + ': d / e at 40', life(H, d) === 40 && life(H, e) === 40, H.life());
  noGap(H, L);
});

// -- Ruin Raider: "Raid — At the beginning of your end step, if you attacked this turn, reveal the top card of your library and
//    put that card into your hand. You lose life equal to the card's mana value." Craw Wurm (MV 6) --
row('Ruin Raider: attacked, Craw Wurm on top: a loses 6, Wurm to hand', (H, a, d, e, L) => {
  H.put(a + ':Ruin Raider'); top(H, a, 'Craw Wurm', 1);
  H.turn(a, { attack: [[a + ':Ruin Raider', d]] });
  check(L + ': a at 34', life(H, a) === 34, H.life());
  check(L + ': Craw Wurm in hand', H.z(a, 'hand').includes('Craw Wurm'));
  noGap(H, L);
});
row('Ruin Raider: no attack: no trigger', (H, a, d, e, L) => {
  H.put(a + ':Ruin Raider'); top(H, a, 'Craw Wurm', 1);
  H.turn(a, {});
  check(L + ': a at 40', life(H, a) === 40, H.life());
  check(L + ': Wurm still in library', !H.z(a, 'hand').includes('Craw Wurm'));
  noGap(H, L);
});

// -- Heed the Mists: "Mill a card, then draw cards equal to the milled card's mana value." --
row('Heed the Mists: mills Craw Wurm (MV 6): a draws 6', (H, a, d, e, L) => {
  top(H, a, 'Craw Wurm'); H.put(a + ':Heed the Mists', 'hand'); const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Heed the Mists');
  check(L + ': Wurm milled', H.z(a, 'graveyard').includes('Craw Wurm'));
  check(L + ': 6 cards drawn', H.G(a).you.hand.length - (h0 - 1) === 6, H.G(a).you.hand.length - h0);
  noGap(H, L);
});
row('Heed the Mists: mills a land: draws none', (H, a, d, e, L) => {
  top(H, a, 'Island'); H.put(a + ':Heed the Mists', 'hand'); const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Heed the Mists');
  check(L + ': no card drawn', H.G(a).you.hand.length === h0 - 1, H.G(a).you.hand.length - h0);
  noGap(H, L);
});

// -- the exiled / milled card's stat as an X (create_token / pump / put_counter) --
row('Morbid Bloom: exiles d\'s Craw Wurm (6/4): 4 Saprolings for a', (H, a, d, e, L) => {
  H.put(d + ':Craw Wurm', 'graveyard'); H.cast(a + ':Morbid Bloom', { aim: d + ':Craw Wurm' });
  check(L + ': 4 Saprolings', toks(H, a, /Saproling/) === 4, toks(H, a, /Saproling/));
  check(L + ': none for d / e', toks(H, d, /Saproling/) + toks(H, e, /Saproling/) === 0);
  noGap(H, L);
});
row('Scour the Desert: exiles a\'s Craw Wurm (6/4): 4 Birds', (H, a, d, e, L) => {
  H.put(a + ':Craw Wurm', 'graveyard'); H.cast(a + ':Scour the Desert', { aim: a + ':Craw Wurm' });
  check(L + ': 4 Birds', toks(H, a, /Bird/) === 4, toks(H, a, /Bird/));
  noGap(H, L);
});
row('Mindshrieker: d mills Craw Wurm (MV 6): 1/1 becomes 7/7', (H, a, d, e, L) => {
  H.put(a + ':Mindshrieker'); top(H, d, 'Craw Wurm');
  check(L + ': activated', H.activate(a + ':Mindshrieker', 0, { pool: ['C', 'C'], aim: 'player:' + d }) === true);
  check(L + ': d milled the Wurm', H.z(d, 'graveyard').includes('Craw Wurm'));
  check(L + ': 7/7', H.pt(a + ':Mindshrieker') === '7/7', H.pt(a + ':Mindshrieker'));
  noGap(H, L);
});
row('Venom, Deadly Devourer: exiles Craw Wurm (6/4): four +1/+1 counters', (H, a, d, e, L) => {
  H.put(a + ':Venom, Deadly Devourer'); H.put(d + ':Craw Wurm', 'graveyard');
  H.activate(a + ':Venom, Deadly Devourer', 0, { pool: ['C', 'C', 'C'], aim: d + ':Craw Wurm' });
  check(L + ': Wurm exiled', H.z(d, 'exile').includes('Craw Wurm'));
  check(L + ': 4 counters', H.ctr(a + ':Venom, Deadly Devourer') === 4, H.ctr(a + ':Venom, Deadly Devourer'));
  noGap(H, L);
});
row('Infernal Genesis: d\'s upkeep mills Craw Wurm (MV 6): 6 Minions for d', (H, a, d, e, L) => {
  H.put(a + ':Infernal Genesis'); top(H, d, 'Craw Wurm', 0); top(H, d, 'Island', 1);
  H.turn(d, {});
  check(L + ': d milled the Wurm', H.z(d, 'graveyard').includes('Craw Wurm'));
  check(L + ': 6 Minions for d', toks(H, d, /Minion/) === 6, toks(H, d, /Minion/));
  check(L + ': none for a / e', toks(H, a, /Minion/) + toks(H, e, /Minion/) === 0);
  noGap(H, L);
});

// -- devour: "for each creature it devoured" (Skullmulcher draws, Tar Fiend: target player discards, Marrow Chomper: 2 life) --
for (const n of [0, 1, 2]) {
  row(`Skullmulcher devours ${n}: draws ${n}`, (H, a, d, e, L) => {
    H.put(a + ':Hill Giant'); H.put(a + ':Walking Corpse'); H.G(a).pilot.chooseDevour = (g, c) => c.slice(0, n);
    H.put(a + ':Skullmulcher', 'hand'); const h0 = H.G(a).you.hand.length;
    H.cast(a + ':Skullmulcher');
    check(L + `: ${n} drawn`, H.G(a).you.hand.length - (h0 - 1) === n, H.G(a).you.hand.length - h0);
    check(L + ': size', H.pt(a + ':Skullmulcher') === (3 + n) + '/' + (3 + n), H.pt(a + ':Skullmulcher'));
    noGap(H, L);
  });
  row(`Tar Fiend devours ${n}: d discards ${n}`, (H, a, d, e, L) => {
    H.put(a + ':Hill Giant'); H.put(a + ':Walking Corpse'); for (const c of ['Island', 'Swamp', 'Forest']) H.put(d + ':' + c, 'hand');
    H.G(a).pilot.chooseDevour = (g, c) => c.slice(0, n); const dh = H.G(d).you.hand.length;
    H.cast(a + ':Tar Fiend', { aim: 'player:' + d });
    check(L + `: d discarded ${n}`, dh - H.G(d).you.hand.length === n && H.G(d).you.graveyard.length === n, H.z(d, 'graveyard'));
    check(L + ': e discarded none', H.G(e).you.graveyard.length === 0);
    noGap(H, L);
  });
  row(`Marrow Chomper devours ${n}: a gains ${2 * n}`, (H, a, d, e, L) => {
    H.put(a + ':Hill Giant'); H.put(a + ':Walking Corpse'); H.G(a).pilot.chooseDevour = (g, c) => c.slice(0, n);
    H.cast(a + ':Marrow Chomper');
    check(L + `: a at ${40 + 2 * n}`, life(H, a) === 40 + 2 * n, H.life());
    noGap(H, L);
  });
}

console.log(`sim-part-t255: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
