#!/usr/bin/env node
'use strict';
// Part test T284 (14 Dec, T270 coverage triage: statically verified cards with a part that "ran with no effect"), rows played on
// the three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t284-cards.json.
//   draw who      read/draw.js: an imperative "Draw cards equal to the number of cards in target opponent's hand" is YOUR draw
//                 (the data's target player is the amount's); effects.js handCountKey reads "equal to the number of cards in
//                 target opponent's hand" as that target's hand (before: the opponent drew, and counted nothing)
//   tuck n        read/tuck.js: "one on top of your library, and one on the bottom" = one card each (before: all on top)
//   tuck by       read/tuck.js: the wordless second piece of "Each player shuffles their hand and graveyard into their library"
//                 is done by the first (before: a second, empty shuffle of every library)
//   destroy obj   effects.js removal: "destroy target permanent" whose data lost the target's object takes it from the words
//                 (before: the attack trigger destroyed nothing)
//   search ctl    effects.js search_library 'controller': a spell that really removed a permanent lets its controller search
//                 (before: ctx.phantom stopped "Its controller may search …")
//   vastlands     read/reveal.js each_top_pick credits the pieces it does (coverage)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t284-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const eff = (H, name, op) => H.def(name).abilities.flatMap(a => a.effects || []).filter(e => e.op === op);

console.log('Recurring Insight: you draw, counting the target opponent\'s hand');
row('Recurring Insight', () => {
  const H = mk({ me: ['Recurring Insight'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  for (let i = 0; i < 3; i++) op.move(op.you.library[0], 'hand');
  op2.move(op2.you.library[0], 'hand');
  const h0 = me.you.hand.length, o0 = op.you.hand.length, p0 = op2.you.hand.length;
  check('reader: who draws is you', eff(H, 'Recurring Insight', 'draw')[0].rd.who === 'you', eff(H, 'Recurring Insight', 'draw')[0].rd);
  H.cast('me:Recurring Insight', { aim: 'player:op' });
  check('the caster draws 3 (the targeted opponent holds 3)', me.you.hand.length === h0 + 3, [h0, me.you.hand.length]);
  check('WHO: the targeted opponent does not draw', op.you.hand.length === o0, op.you.hand.length);
  check('WHO: the other opponent does not draw', op2.you.hand.length === p0, op2.you.hand.length);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Telling Time: one to hand, one on top, one on the bottom');
row('Telling Time', () => {
  const H = mk({ me: ['Telling Time'], op: [], op2: [] }, { ai: true, cards });
  const me = H.G('me'), L = me.you.library;
  H.put('me:Telling Time', 'hand');
  const top3 = L.slice(0, 3), n0 = L.length, h0 = me.you.hand.length;
  H.cast('me:Telling Time');
  const inHand = top3.filter(o => o.zone === 'hand'), onTop = top3.filter(o => L[0] === o), onBot = top3.filter(o => L[L.length - 1] === o);
  check('one of the three into the hand', inHand.length === 1 && me.you.hand.length === h0, inHand.map(o => o.def.name));
  check('one of the three on top', onTop.length === 1, L.slice(0, 2).map(o => o.def.name));
  check('one of the three on the bottom', onBot.length === 1 && !onTop.includes(onBot[0]), L.slice(-2).map(o => o.def.name));
  check('the library is one card smaller', L.length === n0 - 1, [n0, L.length]);
  check('WHO: the opponents\' libraries untouched', H.G('op').you.library.length === H.G('op2').you.library.length, [H.G('op').you.library.length, H.G('op2').you.library.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Echo of Eons: one shuffle of hand and graveyard per player, then seven cards');
row('Echo of Eons', () => {
  const H = mk({ me: ['Echo of Eons'], op: [], op2: [] }, { ai: true, cards });
  const ts = eff(H, 'Echo of Eons', 'tuck');
  check('reader: the wordless graveyard piece is done by the first', ts.length === 2 && ts[0].rd.form === 'hand' && ts[0].rd.gy && ts[1].rd.form === 'by' && ts[1].rd.by === 'hand_gy', ts.map(e => e.rd && e.rd.form));
  const seats = ['me', 'op', 'op2'].map(s => H.G(s));
  for (const g of seats) { g.move(g.you.library[0], 'graveyard'); g.move(g.you.library[0], 'hand'); }
  let shuffles = 0; for (const g of seats) { const s0 = g.shuffle; g.shuffle = function () { shuffles++; return s0.apply(this, arguments); }; }
  H.cast('me:Echo of Eons');
  for (const [s, g] of [['me', seats[0]], ['WHO: op', seats[1]], ['WHO: op2', seats[2]]]) {
    check(`${s}: seven cards in hand`, g.you.hand.length === 7, g.you.hand.length);
    check(`${s}: the graveyard went in (only Echo itself may be there)`, g.you.graveyard.every(o => o.def.name === 'Echo of Eons'), g.you.graveyard.map(o => o.def.name));
  }
  check('one shuffle per player (not two)', shuffles === 3, shuffles);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Argentum Armor: destroy target permanent when the equipped creature attacks');
row('Argentum Armor', () => {
  const H = mk({ me: ['Argentum Armor', 'Hill Giant'], op: ['Walking Corpse'], op2: ['Ornithopter'] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), ar = H.put('me:Argentum Armor'); H.put('op:Walking Corpse'); H.put('op2:Ornithopter');
  ar.attachedTo = hg; H.G('me').dirty(); H.settle();
  check('equipped: +6/+6', H.pt('me:Hill Giant') === '9/9', H.pt('me:Hill Giant'));
  H.aim(H.G('me'), 'op:Walking Corpse');
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('the aimed permanent is destroyed', H.z('op', 'graveyard').includes('Walking Corpse'), H.bf('op'));
  check('WHO: the other opponent keeps its permanent', H.bf('op2').some(n => /^Ornithopter/.test(n)), H.bf('op2'));
  check('WHO: the attacker and the Armor stay', H.bf('me').some(n => /^Hill Giant/.test(n)) && H.bf('me').includes('Argentum Armor'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Cleansing Wildfire: the land\'s controller may search for a basic land');
row('Cleansing Wildfire', () => {
  const H = mk({ me: ['Cleansing Wildfire'], op: [], op2: [] }, { ai: true, cards });
  H.put('op:Forest'); H.put('op:Plains'); H.put('op2:Forest');
  const me = H.G('me'), op = H.G('op'), op2 = H.G('op2'), h0 = me.you.hand.length, l0 = op.you.library.length, b2 = op2.bf.length;
  H.cast('me:Cleansing Wildfire', { aim: 'op:Forest' });
  check('the target land is destroyed', H.z('op', 'graveyard').includes('Forest'), H.z('op', 'graveyard'));
  const lands = op.bf.filter(o => o.def.isLand);
  check('its controller searched: a basic land entered tapped', lands.length === 2 && lands.some(o => o.tapped && o.def.name !== 'Plains') && op.you.library.length === l0 - 1, H.bf('op'));
  check('WHO: the caster draws a card and does not search', me.you.hand.length === h0 + 1 && !me.bf.some(o => o.def.isLand), [h0, me.you.hand.length, H.bf('me')]);
  check('WHO: the other opponent is untouched', op2.bf.length === b2, H.bf('op2'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Explore the Vastlands: the reveal does the hand and bottom pieces');
row('Vastlands reader', () => {
  const H = mk({ me: ['Wandering Archaic // Explore the Vastlands'], op: [], op2: [] }, { ai: true, cards });
  const back = H.def('Wandering Archaic').backDef, es = back.abilities.flatMap(a => a.effects || []);
  const rv = es.find(e => e.op === 'reveal');
  check('each_top_pick covers the draw and the tuck pieces', rv.rd.form === 'each_top_pick' && (rv.rd.covers || []).length === 2 && rv.rd.covers.every(x => x.op === 'draw' || x.op === 'tuck'), rv.rd.covers && rv.rd.covers.map(x => x.op));
});

console.log(`sim-part-t284: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
