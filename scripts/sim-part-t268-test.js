#!/usr/bin/env node
'use strict';
// Part test T268: a granted leaves-the-battlefield trigger looks back (603.10a). Game#snapLeaveGrants takes the leave grants a
// permanent has just before it leaves (Game#move); Game#_emit uses them for that leaving. A soulbond pair is broken after the
// mate leaves (702.95e), an Aura goes to the graveyard after its host, a sweeper takes the grant source in the same batch: the
// trigger still fires, as the permanent was. One general rule, no card names in the engine.
// Three seats (me, op, op2): each row runs with the card's controller on each seat, the others on d and e.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t268-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const DECK = cards.map(c => c.name).filter(n => !BASICS.includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const hand = (H, s) => H.z(s, 'hand').length;
const obj = (H, s, name) => H.G(s).bf.find(o => o.def.name === name);
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const pair = (H, a, L, other, sb) => {
  H.put(a + ':' + other); H.put(a + ':' + sb); H.settle();
  const o = obj(H, a, sb); check(L + ': paired', !!(o && o.pairedWith && o.pairedWith.def.name === other), o && o.pairedWith && o.pairedWith.def.name);
};

// -- Doom Weaver: "each of those creatures has 'When this creature dies, draw cards equal to its power.'" --
row('Doom Weaver paired with Hill Giant; Murder the Giant: the pair breaks, the Giant still draws 3 for its controller', (H, a, d, e, L) => {
  pair(H, a, L, 'Hill Giant', 'Doom Weaver');
  const h0 = [hand(H, a), hand(H, d), hand(H, e)];
  H.cast(a + ':Murder', { aim: a + ':Hill Giant', keepTurn: true }); H.settle();
  check(L + ': Hill Giant died', !obj(H, a, 'Hill Giant') && H.z(a, 'graveyard').includes('Hill Giant'));
  check(L + ': drew 3', hand(H, a) - h0[0] === 3, hand(H, a) - h0[0]);
  check(L + ': WHO: the next seat drew nothing', hand(H, d) === h0[1], hand(H, d) - h0[1]);
  check(L + ': WHO: the third seat drew nothing', hand(H, e) === h0[2], hand(H, e) - h0[2]);
  const w = obj(H, a, 'Doom Weaver'); check(L + ': Doom Weaver is unpaired now', !!w && !(w.pairedWith && w.pairedWith.zone === 'battlefield'));
  noGap(H, L);
});
row('Doom Weaver unpaired (its mate died earlier) dies: no trigger, it no longer had the ability', (H, a, d, e, L) => {
  pair(H, a, L, 'Hill Giant', 'Doom Weaver');
  H.cast(a + ':Murder', { aim: a + ':Hill Giant', keepTurn: true }); H.settle();
  const h0 = hand(H, a);
  H.G(a).destroy(obj(H, a, 'Doom Weaver')); H.settle();
  check(L + ': Doom Weaver died', H.z(a, 'graveyard').includes('Doom Weaver'));
  check(L + ': drew nothing', hand(H, a) === h0, hand(H, a) - h0);
});
row('Wrath of God with a Doom Weaver pair: both had it as the batch began, both trigger (3 + 1 cards)', (H, a, d, e, L) => {
  pair(H, a, L, 'Hill Giant', 'Doom Weaver');
  H.put(d + ':Hill Giant');
  const h0 = [hand(H, a), hand(H, d), hand(H, e)];
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': both died', H.z(a, 'graveyard').includes('Hill Giant') && H.z(a, 'graveyard').includes('Doom Weaver'));
  check(L + ': drew 4', hand(H, a) - h0[0] === 4, hand(H, a) - h0[0]);
  check(L + ': WHO: the next seat\'s unpaired Giant draws nothing', hand(H, d) === h0[1], hand(H, d) - h0[1]);
  check(L + ': WHO: the third seat drew nothing', hand(H, e) === h0[2], hand(H, e) - h0[2]);
  noGap(H, L);
});

// -- Breathkeeper Seraph: "each of those creatures has 'When this creature dies, you may return it to the battlefield under its owner's control.'" --
row('Breathkeeper Seraph paired with Hill Giant; Murder the Giant: it returns at its controller\'s next upkeep', (H, a, d, e, L) => {
  pair(H, a, L, 'Hill Giant', 'Breathkeeper Seraph');
  H.cast(a + ':Murder', { aim: a + ':Hill Giant', keepTurn: true }); H.settle();
  check(L + ': Hill Giant in the graveyard, the trigger fired', H.z(a, 'graveyard').includes('Hill Giant') && H.log(/Hill Giant triggers \(dies\)/, 99).length > 0);
  H.turn(d, {}); H.settle();
  check(L + ': WHO: not back at the next seat\'s upkeep', !obj(H, a, 'Hill Giant'), H.bf(a));
  H.turn(e, {}); H.turn(a, {}); H.settle();
  check(L + ': Hill Giant back on its owner\'s battlefield', !!obj(H, a, 'Hill Giant'), H.bf(a));
  check(L + ': WHO: not on the next seat\'s', !obj(H, d, 'Hill Giant') && !obj(H, e, 'Hill Giant'));
  noGap(H, L);
});

// -- Infernal Scarring on another seat's creature, swept with Wrath of God: that creature's controller draws (T121, kept) --
row('Infernal Scarring on the next seat\'s Hill Giant, Wrath of God: the Giant\'s controller draws 1, once', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant');
  H.cast(a + ':Infernal Scarring', { aim: d + ':Hill Giant', keepTurn: true }); H.settle();
  check(L + ': enchanted 5/3', H.pt(d + ':Hill Giant') === '5/3', H.pt(d + ':Hill Giant'));
  const h0 = [hand(H, a), hand(H, d), hand(H, e)];
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  check(L + ': WHO: the Giant\'s controller drew 1', hand(H, d) - h0[1] === 1, hand(H, d) - h0[1]);
  check(L + ': WHO: the Aura\'s controller drew nothing', hand(H, a) === h0[0], hand(H, a) - h0[0]);
  check(L + ': WHO: the third seat drew nothing', hand(H, e) === h0[2], hand(H, e) - h0[2]);
  noGap(H, L);
});

// -- Endless Whispers ("Each creature has 'When this creature dies, …'") swept with its creatures: one trigger per creature --
row('Endless Whispers with two seats\' creatures, Wrath of God: each creature triggers once (another seat\'s grant is not doubled)', (H, a, d, e, L) => {
  H.put(a + ':Endless Whispers'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  const n0 = H.log(/Hill Giant triggers \(dies\)/, 999).length;
  H.cast(a + ':Wrath of God', { keepTurn: true }); H.settle();
  const n = H.log(/Hill Giant triggers \(dies\)/, 999).length - n0;
  check(L + ': two dies triggers', n === 2, n);
});

// -- the reader: no soulbond leave-grant detector any more; the card lock sees no words:grant_ability on these cards --
const defOf = name => { const c = cards.find(x => x.name === name); return require('../engine2/sim').loadDeck({ name: 'T', commander: c.name, cards: [Object.assign({}, c, { qty: 1 })] }).unique.find(d => d.name === name); };
for (const n of ['Doom Weaver', 'Breathkeeper Seraph']) {
  const parts = require('./playtest-card-lock').partsOf(defOf(n));
  check(n + ': no words:grant_ability on the card', !parts.has('words:grant_ability'), [...parts].filter(p => /^words:/.test(p)));
}

console.log(`sim-part-t268: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
