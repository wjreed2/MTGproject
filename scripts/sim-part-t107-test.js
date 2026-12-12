#!/usr/bin/env node
'use strict';
// T107: spell cost cuts made by a triggered / activated ability or a chapter for the rest of the turn (read/cost.js turnCutWords,
// OPS.cost_reduction, Game#turnCuts / turnCutsFor), played on a three-seat table (me = the person's seat or an AI seat, op, op2).
//   words   the spells it applies to as spell words: "Historic spells", "Spells … that are black and/or red", "the next instant or
//           sorcery spell", "the next Giant spell" (read/trigger_cast_spell.js readSpellWords)
//   amount  {X} / "for each" counted once as the effect resolves (read/amount.js): life lost this turn, life GAINED this turn
//           (T107: was read as a count of permanents), Wizards you control
//   who     only the controller's spells are cut: the same spell in another seat's hand costs its full cost
//   next    a "next spell" cut is used up by that spell; a "this turn" cut is not; neither lasts into the next turn
// Cards: scripts/fixtures/parts/t107-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t107-cards.json')).cards;
let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log('  ✗ ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : '')); } };
// the generic part of a card's cost in a seat's hand, as that seat would cast it now
const gen = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s, ['hand']) || H.put(s, 'hand'); const c = g.spellCost(o, 'hand'); return c ? c.generic : null; };
const pips = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s, ['hand']); const c = g.spellCost(o, 'hand'); return c ? c.pips.length : null; };
const fresh = (H, s) => { const { g, o } = H.ref(s); o.sick = false; o.tapped = false; g.phase = 'main1'; H.t.active = g; g.dirty(); };

for (const ai of [false, true]) for (const seat of ['me', 'op', 'op2']) {
  const tag = ' [' + seat + (seat === 'me' && !ai ? ', person' : ', AI') + ']';
  const others = ['me', 'op', 'op2'].filter(x => x !== seat);
  // Rowan: black and/or red spells cost {X} less, X = life you lost this turn
  { const H = mk({ me: ['Rowan, Scion of War', 'Doom Blade', 'Giant Growth', 'Lightning Bolt'], op: ['Rowan, Scion of War', 'Doom Blade', 'Giant Growth', 'Lightning Bolt'], op2: ['Rowan, Scion of War', 'Doom Blade', 'Giant Growth', 'Lightning Bolt'] }, { ai, cards });
    H.put(seat + ':Rowan, Scion of War'); fresh(H, seat + ':Rowan, Scion of War'); H.G(seat).loseLife(3);
    for (const x of others) H.G(x).loseLife(5);
    const before = gen(H, seat + ':Doom Blade');
    const ok = H.activate(seat + ':Rowan, Scion of War', 0, { keepTurn: true });
    check('Rowan activated' + tag, ok === true, ok);
    check('Rowan: Doom Blade {1}{B} costs {X=3} less: generic 0' + tag, before === 1 && gen(H, seat + ':Doom Blade') === 0, [before, gen(H, seat + ':Doom Blade')]);
    check('Rowan: the cut takes only generic mana ({B} stays)' + tag, pips(H, seat + ':Doom Blade') === 1, pips(H, seat + ':Doom Blade'));
    check('Rowan: green Giant Growth not cut' + tag, gen(H, seat + ':Giant Growth') === 0 && pips(H, seat + ':Giant Growth') === 1);
    for (const x of others) check('Rowan: ' + x + "'s Doom Blade costs its full cost" + tag, gen(H, x + ':Doom Blade') === 1, gen(H, x + ':Doom Blade'));
    check('Rowan: no gap' + tag, !H.skips().length, H.skips());
  }
  // Will: white and/or blue spells cost {X} less, X = life you GAINED this turn
  { const H = mk({ me: ['Will, Scion of Peace', 'Divination', 'Doom Blade'], op: ['Will, Scion of Peace', 'Divination', 'Doom Blade'], op2: ['Will, Scion of Peace', 'Divination'] }, { ai, cards });
    H.put(seat + ':Will, Scion of Peace'); fresh(H, seat + ':Will, Scion of Peace'); H.G(seat).gainLife(2); for (const x of others) H.G(x).gainLife(1);
    const ok = H.activate(seat + ':Will, Scion of Peace', 0, { keepTurn: true });
    check('Will activated' + tag, ok === true, ok);
    check('Will: Divination {2}{U} costs {X=2} less: generic 0' + tag, gen(H, seat + ':Divination') === 0, gen(H, seat + ':Divination'));
    if (seat !== 'op2') check('Will: black Doom Blade not cut' + tag, gen(H, seat + ':Doom Blade') === 1, gen(H, seat + ':Doom Blade'));
    for (const x of others) check('Will: ' + x + "'s Divination full cost" + tag, gen(H, x + ':Divination') === 2, gen(H, x + ':Divination'));
    check('Will: no gap' + tag, !H.skips().length, H.skips());
  }
  // Kaza: the next instant or sorcery spell costs {X} less, X = Wizards you control as it resolves; used up by that spell
  { const H = mk({ me: ['Kaza, Roil Chaser', 'Prodigal Sorcerer', 'Divination', 'Counterspell', 'Hill Giant'], op: ['Kaza, Roil Chaser', 'Prodigal Sorcerer', 'Divination', 'Counterspell', 'Hill Giant'], op2: ['Kaza, Roil Chaser', 'Prodigal Sorcerer', 'Divination', 'Counterspell', 'Hill Giant'] }, { ai, cards });
    H.put(seat + ':Kaza, Roil Chaser'); H.put(seat + ':Prodigal Sorcerer'); for (const x of others) H.put(x + ':Prodigal Sorcerer');
    fresh(H, seat + ':Kaza, Roil Chaser');
    const ok = H.activate(seat + ':Kaza, Roil Chaser', 0, { keepTurn: true });
    check('Kaza activated' + tag, ok === true, ok);
    H.put(seat + ':Hill Giant'); H.G(seat).move(H.ref(seat + ':Hill Giant').o, 'hand');
    check('Kaza: Hill Giant (a creature spell) not cut' + tag, gen(H, seat + ':Hill Giant') === 3, gen(H, seat + ':Hill Giant'));
    check('Kaza: Divination {2}{U} costs {X=2 Wizards} less' + tag, gen(H, seat + ':Divination') === 0, gen(H, seat + ':Divination'));
    for (const x of others) check('Kaza: ' + x + "'s Divination full cost" + tag, gen(H, x + ':Divination') === 2, gen(H, x + ':Divination'));
    H.G(seat).you.pool.push('U'); const g = H.G(seat), dv = H.find(seat + ':Divination', ['hand']); const info = g.castable(dv, 'hand');
    check('Kaza: Divination castable for {U}' + tag, !!info, info); if (info) { g.cast(dv, info); H.settle(); }
    check('Kaza: the cut is used up: Counterspell {U}{U} has no generic to cut, next sorcery-like spell full' + tag, !(g.turnCuts || []).some(t => t.next), g.turnCuts);
    check('Kaza: no gap' + tag, !H.skips().length, H.skips());
  }
}

// Ballad of the Black Flag chapter IV: historic spells this turn cost {2} less (Sol Ring, Kaza = legendary; Divination not)
for (const seat of ['me', 'op', 'op2']) {
  const H = mk({ me: ['Ballad of the Black Flag', 'Sol Ring', 'Kaza, Roil Chaser', 'Divination'], op: ['Ballad of the Black Flag', 'Sol Ring', 'Kaza, Roil Chaser', 'Divination'], op2: ['Ballad of the Black Flag', 'Sol Ring', 'Kaza, Roil Chaser', 'Divination'] }, { ai: true, cards });
  H.put(seat + ':Ballad of the Black Flag'); const b = H.ref(seat + ':Ballad of the Black Flag').o; b.counters = Object.assign({}, b.counters, { lore: 3 }); H.G(seat).dirty();
  for (const n of ['Sol Ring', 'Kaza, Roil Chaser', 'Divination']) for (const x of ['me', 'op', 'op2']) { const o = H.find(x + ':' + n, ['library']); if (o) H.G(x).move(o, 'hand'); }
  const seen = {};
  H.turn(seat, { main1: () => { for (const x of ['me', 'op', 'op2']) { seen[x + 'ring'] = gen(H, x + ':Sol Ring'); seen[x + 'kaza'] = gen(H, x + ':Kaza, Roil Chaser'); seen[x + 'div'] = gen(H, x + ':Divination'); } } });
  const tag = ' [' + seat + ']';
  check('Ballad IV: Sol Ring {1} costs 0' + tag, seen[seat + 'ring'] === 0, seen);
  check('Ballad IV: Kaza {U}{R} + nothing generic: 0 (legendary, nothing to cut)' + tag, seen[seat + 'kaza'] === 0, seen);
  check('Ballad IV: Divination (not historic) costs its {2}' + tag, seen[seat + 'div'] === 2, seen);
  for (const x of ['me', 'op', 'op2'].filter(y => y !== seat)) check('Ballad IV: ' + x + "'s Sol Ring full cost" + tag, seen[x + 'ring'] === 1, seen);
  const nx = ['me', 'op', 'op2'][(['me', 'op', 'op2'].indexOf(seat) + 1) % 3]; let later = null;
  H.turn(nx, { main1: () => { later = gen(H, seat + ':Sol Ring'); } });
  check('Ballad IV: the cut is over on the next turn' + tag, later === 1, later);
}

// Ezzaroot Channeler (static): "Creature spells you cast cost {X} less to cast, where X is the amount of life you gained this turn":
// the life its controller GAINED this turn (T107: it counted permanents before); Divination is not a creature spell
for (const seat of ['me', 'op', 'op2']) {
  const H = mk({ me: ['Ezzaroot Channeler', 'Hill Giant', 'Divination'], op: ['Ezzaroot Channeler', 'Hill Giant', 'Divination'], op2: ['Ezzaroot Channeler', 'Hill Giant', 'Divination'] }, { ai: true, cards });
  H.put(seat + ':Ezzaroot Channeler'); const g = H.G(seat); H.t.active = g;
  const tag = ' [' + seat + ']';
  check('Ezzaroot: no life gained, Hill Giant full {3}' + tag, gen(H, seat + ':Hill Giant') === 3, gen(H, seat + ':Hill Giant'));
  g.gainLife(2); for (const x of ['me', 'op', 'op2'].filter(y => y !== seat)) H.G(x).gainLife(5);
  check('Ezzaroot: 2 life gained, Hill Giant {3}{R} generic 1' + tag, gen(H, seat + ':Hill Giant') === 1, gen(H, seat + ':Hill Giant'));
  check('Ezzaroot: Divination (not a creature spell) full' + tag, gen(H, seat + ':Divination') === 2, gen(H, seat + ':Divination'));
  for (const x of ['me', 'op', 'op2'].filter(y => y !== seat)) check('Ezzaroot: ' + x + "'s Hill Giant full cost" + tag, gen(H, x + ':Hill Giant') === 3, gen(H, x + ':Hill Giant'));
  check('Ezzaroot: no gap' + tag, !H.skips().length, H.skips());
}

// Mutated Cultist: "remove all counters from up to one target permanent …. The next spell you cast this turn costs {1} less to cast
// for each counter removed this way": 3 counters off op's Grizzly Bears = {3} off the caster's next spell only
for (const seat of ['me', 'op', 'op2']) {
  const H = mk({ me: ['Mutated Cultist', 'Divination', 'Grizzly Bears'], op: ['Mutated Cultist', 'Divination', 'Grizzly Bears'], op2: ['Mutated Cultist', 'Divination', 'Grizzly Bears'] }, { ai: true, cards });
  H.put('op:Grizzly Bears'); const gb = H.ref('op:Grizzly Bears').o; gb.counters = { '+1/+1': 3 }; H.G('op').dirty();
  for (const x of ['me', 'op', 'op2']) H.G(x).move(H.find(x + ':Divination', ['library']), 'hand');
  const g = H.G(seat); g.phase = 'main1'; H.t.active = g;
  H.cast(seat + ':Mutated Cultist', { aim: 'op:Grizzly Bears', keepTurn: true });
  const tag = ' [' + seat + ']';
  check('Mutated Cultist: the counters are removed' + tag, H.ctr('op:Grizzly Bears') === 0, H.ctr('op:Grizzly Bears'));
  check('Mutated Cultist: the next spell (Divination {2}{U}) costs {3} less: generic 0' + tag, gen(H, seat + ':Divination') === 0, gen(H, seat + ':Divination'));
  for (const x of ['me', 'op', 'op2'].filter(y => y !== seat)) check('Mutated Cultist: ' + x + "'s Divination full cost" + tag, gen(H, x + ':Divination') === 2, gen(H, x + ':Divination'));
  check('Mutated Cultist: no gap' + tag, !H.skips().length, H.skips());
}

// "This spell costs … less to cast if <condition>" with conditions read by read/branch.js (T107):
//   another player's tally this turn: Even the Score ({U}{U}{U} less if an opponent has drawn four or more cards this turn),
//   Ertai's Scorn ({U} less if an opponent cast two or more spells this turn): an opponent's own count, never the caster's
//   graveyard counts: Octavia ({8} less with eight or more instant and/or sorcery cards in YOUR graveyard), Avatar of Woe ({6}
//   less with ten or more creature cards total in ALL graveyards)
const cost = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s, ['hand']) || H.put(s, 'hand'); const c = g.spellCost(o, 'hand'); return c ? c.generic + '+' + c.pips.length : null; };
const fill = (H, seat, name, n) => { const g = H.G(seat); for (let i = 0; i < n; i++) { const o = g.you.library.find(x => x.def.name === name); if (!o) throw new Error('no ' + name + ' left in ' + seat); g.move(o, 'graveyard'); } };
for (const seat of ['me', 'op', 'op2']) {
  const oth = ['me', 'op', 'op2'].filter(y => y !== seat), tag = ' [' + seat + ']';
  { const H = mk({ me: ['Even the Score', "Ertai's Scorn"], op: ['Even the Score', "Ertai's Scorn"], op2: ['Even the Score', "Ertai's Scorn"] }, { ai: true, cards });
    const g = H.G(seat); H.t.active = g;
    const es0 = cost(H, seat + ':Even the Score'), sc0 = cost(H, seat + ":Ertai's Scorn");
    g.you.drawnThisTurn = 6; g.you.spellsThisTurn = 5;   // the caster's own tallies do not count
    check("Even the Score / Ertai's Scorn: the caster's own draws and spells cut nothing" + tag, cost(H, seat + ':Even the Score') === es0 && cost(H, seat + ":Ertai's Scorn") === sc0, [es0, sc0, cost(H, seat + ':Even the Score'), cost(H, seat + ":Ertai's Scorn")]);
    H.G(oth[0]).you.drawnThisTurn = 3; H.G(oth[1]).you.spellsThisTurn = 1;
    check('Even the Score: opponents with 3 draws: full {U}{U}{U}' + tag, cost(H, seat + ':Even the Score') === es0, cost(H, seat + ':Even the Score'));
    check("Ertai's Scorn: opponents with 1 spell: full" + tag, cost(H, seat + ":Ertai's Scorn") === sc0, cost(H, seat + ":Ertai's Scorn"));
    H.G(oth[1]).you.drawnThisTurn = 4; H.G(oth[0]).you.spellsThisTurn = 2;
    check('Even the Score: ' + oth[1] + ' drew 4: {U}{U}{U} less' + tag, cost(H, seat + ':Even the Score') === '0+0', [es0, cost(H, seat + ':Even the Score')]);
    check("Ertai's Scorn: " + oth[0] + ' cast 2 spells: {U} less' + tag, cost(H, seat + ":Ertai's Scorn") === sc0.split('+')[0] + '+' + (sc0.split('+')[1] - 1), [sc0, cost(H, seat + ":Ertai's Scorn")]);
    check('Even the Score / Scorn: no gap' + tag, !H.skips().length, H.skips()); }
  { const dk = ['Octavia, Living Thesis', 'Avatar of Woe', 'Opt x9', 'Hill Giant x8', 'Divination'];
    const H = mk({ me: dk, op: dk, op2: dk }, { ai: true, cards });
    const g = H.G(seat); H.t.active = g;
    const oc0 = cost(H, seat + ':Octavia, Living Thesis'), av0 = cost(H, seat + ':Avatar of Woe');
    fill(H, oth[0], 'Opt', 9); fill(H, seat, 'Opt', 7); fill(H, seat, 'Hill Giant', 3);
    check('Octavia: 7 instants in your graveyard (9 in an opponent\'s): full cost' + tag, cost(H, seat + ':Octavia, Living Thesis') === oc0, cost(H, seat + ':Octavia, Living Thesis'));
    fill(H, seat, 'Divination', 1);
    check('Octavia: 7 instants + 1 sorcery in your graveyard: {8} less' + tag, cost(H, seat + ':Octavia, Living Thesis') === '0+' + oc0.split('+')[1], [oc0, cost(H, seat + ':Octavia, Living Thesis')]);
    check('Avatar of Woe: 3 creature cards in all graveyards: full' + tag, cost(H, seat + ':Avatar of Woe') === av0, cost(H, seat + ':Avatar of Woe'));
    fill(H, oth[0], 'Hill Giant', 4); fill(H, oth[1], 'Hill Giant', 2);
    check('Avatar of Woe: 9 creature cards total: full' + tag, cost(H, seat + ':Avatar of Woe') === av0, cost(H, seat + ':Avatar of Woe'));
    fill(H, oth[1], 'Hill Giant', 1);
    check('Avatar of Woe: 10 creature cards total across the three graveyards: {6} less' + tag, cost(H, seat + ':Avatar of Woe') === (+av0.split('+')[0] - 6) + '+' + av0.split('+')[1], [av0, cost(H, seat + ':Avatar of Woe')]);
    check('Octavia / Avatar: no gap' + tag, !H.skips().length, H.skips()); }
}

console.log(`T107 turn cost cuts: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
