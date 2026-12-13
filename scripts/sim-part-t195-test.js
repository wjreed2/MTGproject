#!/usr/bin/env node
'use strict';
// Part test T195 (the top 5000), each a general rule:
//  - A subject of two, "<this card's name> (or ~ / this creature) and that creature", on a pump, a keyword grant and an
//    attack requirement (effects.js selfAndThat, read/pump.js selfAndThat): the source and the creature the ability's earlier
//    effect chose, both. Gogo, Mysterious Mime: before, the pump was unread, haste went to Gogo only and only the copied
//    creature had to attack.
//  - Imprint's "this creature has the power, toughness, and creature types of the last creature card exiled with it. It's still
//    a <type>" while a creature card exiled with it is there (read/set_pt.js 'imprint', Game#_chars / lastImprinted, filter.js
//    subsOf; effects.js exiledSeq orders "the last"). Duplicant: before, the static was unread (a 2/4 Shapeshifter always).
//  - "Whenever you cast a <kind> spell, it gains sunburst" (read/grant_keyword.js spell_gains; Game#_entered counts the gained
//    instance with the printed ones), and the intervening "if there are N or more counters among <types> you control"
//    (read/branch.js ctr_total). Lux Artillery.
//  - "Exile all creatures except those that share a creature type with a creature that convoked this spell" (read/exile.js
//    convokeShare puts the exception on the filter; filter.js reads it with the spell's convokedWith; read/keyword.js counts
//    convoke's line read). Everything Comes to Dust: before, convoke was unread (the exile would have taken every creature).
//  - Paradigm's reminder filed as an alternative cost is the keyword's own line (read/cost.js KW_LINE; Game#castParadigm runs
//    it), and "target player creates a token that's a copy of …" is the AI's own (effects.js PLAYER_SELF_OPS copy_permanent;
//    before, the AI gave the copy to an opponent). Echocasting Symposium.
// Three seats (me, op, op2): every row runs with the card's controller on each seat (a); a person-seat row for the "may".
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t195-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = cards.map(c => c.name).filter(n => !['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'].includes(n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
function person(label, fn) {
  try { const H = mk({ me: ALL, op: ALL, op2: ALL }, { cards }); fn(H, `${label} [person]`); }
  catch (err) { check(`${label} [person]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const life = H => S.map(s => H.G(s).you.life);

// -- Gogo, Mysterious Mime: begin combat, becomes a copy of Llanowar Elves; both get +2/+0, haste, attack --
row('Gogo copies Llanowar Elves: both 3/1 with haste attack, 6 damage to the opponents, a takes none', (H, a, d, e, L) => {
  const go = H.put(a + ':Gogo, Mysterious Mime'), el = H.put(a + ':Llanowar Elves');
  const l0 = life(H);
  H.turn(a, {});   // no attack scripted: both attack only because they must
  const l1 = life(H), lost = S.filter(s => s !== a).reduce((n, s) => n + l0[S.indexOf(s)] - l1[S.indexOf(s)], 0);
  check(L + ': both attacked (tapped)', go.tapped && el.tapped, [go.tapped, el.tapped]);
  check(L + ': opponents lost 6 (3 + 3)', lost === 6, [l0, l1]);
  check(L + ': a lost nothing', l1[S.indexOf(a)] === l0[S.indexOf(a)]);
  check(L + ': the copy and the pump ended (Gogo 2/2 again)', H.G(a).chars(go).power === 2 && H.G(a).chars(el).power === 1);
  noGap(H, L);
});
row('Gogo with no other creature: no copy, nothing pumped, nothing forced', (H, a, d, e, L) => {
  const go = H.put(a + ':Gogo, Mysterious Mime');
  const l0 = life(H);
  H.turn(a, {});
  check(L + ': no one lost life', JSON.stringify(life(H)) === JSON.stringify(l0), [l0, life(H)]);
  check(L + ': Gogo not forced to attack', !go.tapped);
});
person('Gogo, person declines the may: no copy, no pump, nothing forced', (H, L) => {
  H.ans = { may: false };
  const go = H.put('me:Gogo, Mysterious Mime'), el = H.put('me:Llanowar Elves');
  const l0 = life(H);
  H.turn('me', {});
  check(L + ': the may was asked', H.asked.some(q => /^may: Gogo/.test(q)), H.asked);
  check(L + ': nobody attacked', !go.tapped && !el.tapped && JSON.stringify(life(H)) === JSON.stringify(l0), [go.tapped, el.tapped, life(H)]);
  noGap(H, L);
});
person('Gogo, person accepts: each must-attack creature asks whom it attacks; 3 + 3 to op', (H, L) => {
  H.ans = { may: true, targets: { seq: ['Llanowar Elves', 'op', 'op'] } };
  const go = H.put('me:Gogo, Mysterious Mime'), el = H.put('me:Llanowar Elves');
  const l0 = H.G('op').you.life, o2 = H.G('op2').you.life;
  H.turn('me', {});
  check(L + ': Gogo and the Elves each asked', H.asked.filter(q => /must attack this combat/.test(q)).length === 2, H.asked);
  check(L + ': op lost 6', l0 - H.G('op').you.life === 6, [l0, H.G('op').you.life]);
  check(L + ': op2 untouched', H.G('op2').you.life === o2);
  check(L + ': both tapped', go.tapped && el.tapped);
  noGap(H, L);
});

// -- Duplicant: enters, may exile target nontoken creature; then its size and creature types --
row('Duplicant exiles d\'s Serra Angel: a 4/4 Angel Shapeshifter; e\'s Angel untouched', (H, a, d, e, L) => {
  const sa = H.put(d + ':Serra Angel'), se = H.put(e + ':Serra Angel');
  const du = H.cast(a + ':Duplicant', { aim: d + ':Serra Angel' });
  const F = require('../engine2/sim/filter');
  check(L + ': d\'s Angel exiled with it', sa.zone === 'exile' && sa.exiledWith === du);
  check(L + ': e\'s Angel stays', se.zone === 'battlefield');
  check(L + ': Duplicant is 4/4', H.pt(a + ':Duplicant') === '4/4', H.pt(a + ':Duplicant'));
  check(L + ': Angel and still Shapeshifter', JSON.stringify(F.subsOf(H.G(a), du).slice().sort()) === '["angel","shapeshifter"]', F.subsOf(H.G(a), du));
  noGap(H, L);
});
person('Duplicant, person declines the exile: a 2/4 Shapeshifter, the Angel stays', (H, L) => {
  H.ans = { may: false };
  const sa = H.put('op:Serra Angel');
  H.cast('me:Duplicant', { aim: 'op:Serra Angel' });
  check(L + ': the may was asked', H.asked.some(q => /^may: Duplicant/.test(q)), H.asked);
  check(L + ': Angel stays', sa.zone === 'battlefield');
  check(L + ': Duplicant 2/4', H.pt('me:Duplicant') === '2/4', H.pt('me:Duplicant'));
  noGap(H, L);
});
person('Duplicant, person exiles the Angel: 4/4', (H, L) => {
  H.ans = { may: true, targets: 'Serra Angel' };
  const sa = H.put('op:Serra Angel');
  H.cast('me:Duplicant');
  check(L + ': Angel exiled', sa.zone === 'exile');
  check(L + ': Duplicant 4/4', H.pt('me:Duplicant') === '4/4', H.pt('me:Duplicant'));
  noGap(H, L);
});

// -- Lux Artillery --
row('Lux Artillery: Steel Overseer cast with W and U enters with two +1/+1 counters; Grizzly Bears (not an artifact) none', (H, a, d, e, L) => {
  H.put(a + ':Lux Artillery');
  const so = H.cast(a + ':Steel Overseer', { pool: ['W', 'U'] });
  const gb = H.cast(a + ':Grizzly Bears', { pool: ['G', 'R'] });
  check(L + ': Overseer 3/3 with two counters', so && (so.counters || {})['+1/+1'] === 2 && H.pt(a + ':Steel Overseer') === '3/3', so && so.counters);
  check(L + ': Bears no counters', gb && gb.zone === 'battlefield' && !((gb.counters || {})['+1/+1'] > 0), gb && gb.counters);
  noGap(H, L);
});
row('Lux Artillery: 29 counters at the end step: nothing; 30: 10 damage to each opponent, a untouched', (H, a, d, e, L) => {
  H.put(a + ':Lux Artillery');
  const so = H.cast(a + ':Steel Overseer', { pool: ['W', 'U'] });
  const g = H.G(a), life = s => H.G(s).you.life;
  g.addCounter(so, '+1/+1', 27);
  H.turn(a, {});
  check(L + ': 29 counters: nobody lost life', [a, d, e].every(s => life(s) === 40), [a, d, e].map(life));
  g.addCounter(so, '+1/+1', 1);
  H.turn(a, {});
  check(L + ': 30 counters: d and e lost 10', life(d) === 30 && life(e) === 30, [life(d), life(e)]);
  check(L + ': a lost nothing', life(a) === 40);
  noGap(H, L);
});

// -- Everything Comes to Dust --
row('Everything Comes to Dust convoked by a Bear and an Angel: Bears and Angels stay at every seat, Elves and artifacts go', (H, a, d, e, L) => {
  const ab = H.put(a + ':Grizzly Bears'), aa = H.put(a + ':Serra Angel');
  const db = H.put(d + ':Grizzly Bears'), da = H.put(d + ':Serra Angel'), de = H.put(d + ':Llanowar Elves'), so = H.put(d + ':Steel Overseer'), lx = H.put(d + ':Lux Artillery'), ee = H.put(e + ':Llanowar Elves');
  H.G(a).phase = 'main2';   // (the AI convokes in its second main phase)
  const sp = H.cast(a + ':Everything Comes to Dust', { pool: ['W', 'W', 'W', 'C', 'C', 'C', 'C', 'C'] });
  check(L + ': cast, convoked by the Bear and the Angel', sp && sp.zone === 'graveyard' && sp.convokedWith && sp.convokedWith.length === 2, sp && [sp.zone, (sp.convokedWith || []).map(o => o.def.name)]);
  check(L + ': Bears and Angels stay', [ab, aa, db, da].every(o => o.zone === 'battlefield'), [ab, aa, db, da].map(o => o.zone));
  check(L + ': Elves exiled at d and e', de.zone === 'exile' && ee.zone === 'exile');
  check(L + ': Steel Overseer and Lux Artillery (artifacts) exiled', so.zone === 'exile' && lx.zone === 'exile');
  noGap(H, L);
});
person('Everything Comes to Dust, person convokes with Grizzly Bears and Llanowar Elves: Bears and Elves stay, the Angel goes', (H, L) => {
  const ab = H.put('me:Grizzly Bears'), ae = H.put('me:Llanowar Elves');
  const da = H.put('op:Serra Angel'), db = H.put('op:Grizzly Bears'), ee = H.put('op2:Llanowar Elves');
  const sp = H.cast('me:Everything Comes to Dust', { pool: ['W', 'W', 'W', 'C', 'C', 'C', 'C', 'C'] });
  check(L + ': convoked by both', sp && sp.convokedWith && sp.convokedWith.length === 2, sp && (sp.convokedWith || []).map(o => o.def.name));
  check(L + ': the Angel exiled', da.zone === 'exile');
  check(L + ': Bears and Elves stay at every seat', [ab, ae, db, ee].every(o => o.zone === 'battlefield'), [ab, ae, db, ee].map(o => o.zone));
  noGap(H, L);
});

// -- Echocasting Symposium --
const angels = (H, s) => H.G(s).bf.filter(o => o.def.name === 'Serra Angel').length;
row('Echocasting Symposium: a copies its own Serra Angel (a 2nd Angel at a only), exiled; next turn the paradigm copy makes a 3rd', (H, a, d, e, L) => {
  H.put(a + ':Serra Angel');
  const sp = H.cast(a + ':Echocasting Symposium', { aim: a + ':Serra Angel' });
  check(L + ': a has 2 Angels, d and e none', angels(H, a) === 2 && angels(H, d) === 0 && angels(H, e) === 0, [a, d, e].map(s => angels(H, s)));
  check(L + ': the spell is exiled (paradigm)', sp && sp.zone === 'exile');
  H.turn(a, {});
  check(L + ': first main phase: the copy cast, 3 Angels at a', angels(H, a) === 3 && angels(H, d) === 0 && angels(H, e) === 0, [a, d, e].map(s => angels(H, s)));
  check(L + ': the card stays in exile', sp.zone === 'exile');
  noGap(H, L);
});
person('Echocasting Symposium, person targets op: op gets the token copy of my Angel; next turn the copy is declined', (H, L) => {
  H.ans = { target_player: 'op', may_cast: false };
  H.put('me:Serra Angel');
  H.cast('me:Echocasting Symposium', { aim: 'me:Serra Angel' });
  check(L + ': op has the Angel token, I keep mine', angels(H, 'op') === 1 && angels(H, 'me') === 1 && H.G('op').bf.find(o => o.def.name === 'Serra Angel').isToken, [angels(H, 'me'), angels(H, 'op')]);
  H.turn('me', {});
  check(L + ': the paradigm copy was offered', H.asked.some(q => /^may_cast: Cast Echocasting Symposium/.test(q)), H.asked);
  check(L + ': declined: no new Angel', angels(H, 'me') === 1 && angels(H, 'op') === 1, [angels(H, 'me'), angels(H, 'op')]);
  noGap(H, L);
});

console.log(`sim-part-t195: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
