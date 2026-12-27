#!/usr/bin/env node
'use strict';
// Playtest vs AI with two commanders (903.3c: partners, a Background, Friends forever): the deck keeps both
// (lib/playtest/decks.js deckFromRow), the snapshot flags both (lib/sim-snapshot.js), the engine puts both in the command zone
// with a tax each (engine2/sim/run.js loadDeck, 903.8), and the table adapter reads the second command slot as the command zone.
// Card rows + IR: scripts/fixtures/parts/partner-cards.json.
const path = require('path');
const { loadDeck: deckOf, humanProblem } = require('../lib/playtest/decks');
const { snapshotDeck } = require('../lib/sim-snapshot');
const { loadDeck } = require('../engine2/sim/run');
const { Game } = require('../engine2/sim/game');
const { seatLocal, seatPoint } = require('../lib/playtest/tabletop-adapter');
const cards = require(path.join(__dirname, 'fixtures/parts/partner-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const byName = new Map(cards.map(c => [c.name, c]));

/** A stand-in for MySQL: the deck's rows, and the oracle rows of the fixture. */
function fakeDb(deckCards) {
  return {
    async query(sql, args) {
      if (/FROM deck_cards/.test(sql)) return [deckCards.map(c => ({ card_data: JSON.stringify(c) }))];
      if (/FROM decks/.test(sql)) return [[{ id: 'd1', name: 'Pair', format: 'commander', data: '{}', share_token: null, share_link_off: 0 }]];
      if (/WHERE o\.name IN/.test(sql)) return [(args[0] || []).filter(n => byName.has(n)).map(n => Object.assign({}, byName.get(n).row, { ir_json: JSON.stringify(byName.get(n).ir), status: 'ok' }))];
      return [[]];
    },
  };
}

(async () => {
  const pair = (a, b) => [{ name: a, qty: 1, isCommander: true }, { name: b, qty: 1, isCommander: true }, { name: 'Forest', qty: 49 }, { name: 'Plains', qty: 49 }];

  console.log('A deck with two flagged commanders keeps both');
  const deck = await deckOf(fakeDb(pair('Wilson, Refined Grizzly', 'Raised by Giants')), 1, 'd1');
  check('commander', deck.commander === 'Wilson, Refined Grizzly', deck.commander);
  check('commander2', deck.commander2 === 'Raised by Giants', deck.commander2);
  const one = await deckOf(fakeDb([{ name: 'Grizzly Bears', qty: 1, isCommander: true }, { name: 'Forest', qty: 99 }]), 1, 'd1');
  check('a single commander has no commander2', one.commander === 'Grizzly Bears' && !one.commander2, one);

  console.log('The snapshot flags both commanders and counts them in the 100');
  const snap = await snapshotDeck(fakeDb([]), { name: deck.name, commander: deck.commander, commander2: deck.commander2, cards: deck.cards });
  check('both flagged', snap.cards.filter(c => c.commander).map(c => c.name).join('|') === 'Wilson, Refined Grizzly|Raised by Giants', snap.cards.filter(c => c.commander).map(c => c.name));
  check('commander2 named', snap.commander2 === 'Raised by Giants', snap.commander2);
  check('100 cards', snap.cards.reduce((s, c) => s + (c.qty || 1), 0) === 100);
  check('the deck can be playtested', humanProblem(deck, snap) === null, humanProblem(deck, snap));

  console.log('The engine puts a Background beside its commander, each with its own tax');
  const d = loadDeck(snap);
  check('commander2 paired (a Background is no "Partner")', d.commander && d.commander2 && d.commander2.name === 'Raised by Giants', d.commander2 && d.commander2.name);
  check('the Background is not in the library', !d.defs.some(x => x.name === 'Raised by Giants'));
  const g = new Game(d, { rng: () => 0.5, interaction: 'fire', pilot: require('../engine2/sim/pilot').makePilot() });
  check('both in the command zone', g.you.command.length === 2 && !!g.commander2, g.you.command.map(o => o.def.name));
  const wilson = g.commander, bg = g.commander2;
  for (let i = 0; i < 12; i++) { const l = g.you.library.find(o => o.def.name === (i % 2 ? 'Plains' : 'Forest')); g.move(l, 'battlefield'); }
  g.turn = 3; g.phase = 'main1';
  const c0 = g.castable(wilson, 'command');
  check('Wilson castable from the command zone', !!c0);
  if (c0) g.cast(wilson, c0);
  g.move(wilson, 'command');
  const cW = g.spellCost(wilson, 'command'), cB = g.spellCost(bg, 'command');
  check('Wilson owes {2} tax after one cast', cW.generic === ((wilson.def.cost && wilson.def.cost.generic) || 0) + 2, cW);
  check('the Background owes no tax (its own count)', cB.generic === ((bg.def.cost && bg.def.cost.generic) || 0), cB);

  console.log('Two plain partners still pair without the deck naming the second');
  const tt = loadDeck({ name: 'TT', commander: 'Thrasios, Triton Hero', cards: [Object.assign({}, byName.get('Thrasios, Triton Hero'), { commander: true }), Object.assign({}, byName.get('Tymna the Weaver'), { commander: true }), Object.assign({}, byName.get('Island'), { qty: 98 })] });
  check('Thrasios + Tymna', tt.commander2 && tt.commander2.name === 'Tymna the Weaver', tt.commander2 && tt.commander2.name);
  check('identity takes both', ['G', 'U', 'W', 'B'].every(c => tt.identity.includes(c)), tt.identity);
  const nb = loadDeck({ name: 'NB', commander: 'Grizzly Bears', cards: [Object.assign({}, byName.get('Grizzly Bears'), { commander: true }), Object.assign({}, byName.get('Raised by Giants'), { commander: true }), Object.assign({}, byName.get('Forest'), { qty: 98 })] });
  check('a Background beside a commander without "Choose a Background" is no pair', !nb.commander2, nb.commander2 && nb.commander2.name);

  console.log('The table adapter reads both command slots as the command zone');
  // TableTopSim room.ts commandSlot: the k-th commander at SEAT_ZONES.command.u − k × (63 + 12) mm
  const seat = { x: 0.4, z: -0.6, facing: 0.7 };
  const A = require('../lib/playtest/tabletop-adapter');
  const inCmd = A._inCommand;
  for (const [k, want] of [[0, true], [1, true], [3, false]]) {
    const p = seatPoint(seat, 0.319 - k * 0.075, 0.199), l = seatLocal(seat, p.x, p.z);
    check(`slot ${k} ${want ? 'is' : 'is not'} the command zone`, inCmd(l) === want, l);
  }
  const ex = seatLocal(seat, seatPoint(seat, 0.319 + 0.075, 0.199).x, seatPoint(seat, 0.319 + 0.075, 0.199).z);
  check('the exile slot is not the command zone', !inCmd(ex), ex);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
