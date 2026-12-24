#!/usr/bin/env node
'use strict';
// Part test T318 (14 Dec): "At the beginning of each player's first main phase, …, that player adds {C} for each artifact they
// control" (Blinkmoth Urn), played on the three-seat table of scripts/sim-seat-harness.js. That player (the one whose turn it is,
// 109.5) adds the mana and counts only their own artifacts (effects.js add_mana thatPl). Before T317 every seat's turn gave the
// Urn's controller its own count; at T317 the count was the right player's, but the mana went to the controller and the
// controller's own turn recorded a gap. Card rows + IR in scripts/fixtures/parts/t318-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t318-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const ALL = ['Blinkmoth Urn', 'Sol Ring', 'Darksteel Relic', 'Ornithopter x3', 'Hill Giant'];
const SEATS = ['me', 'op', 'op2'];

console.log('Blinkmoth Urn: that player adds {C} for each artifact they control');
for (const ai of [true, false]) for (const [seat, want] of [['me', 2], ['op', 3], ['op2', 1]]) row(`Urn on ${seat}'s turn (${ai ? 'AI' : 'person'} controls it)`, () => {
  const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai, cards });
  H.put('me:Blinkmoth Urn'); H.put('me:Sol Ring');                                   // me: 2 artifacts
  H.put('op:Sol Ring'); H.put('op:Darksteel Relic'); H.put('op:Ornithopter');        // op: 3
  H.put('op2:Ornithopter');                                                          // op2: 1
  let pools = null;
  const main1 = () => { if (!pools) pools = SEATS.map(s => H.G(s).you.pool.length); };
  H.turn(seat, { main1 });
  if (!pools) pools = SEATS.map(s => H.G(s).you.pool.length);
  const i = SEATS.indexOf(seat);
  check(`${seat}: adds ${want}`, pools[i] === want, [pools, H.log(/Urn|adds/, 4)]);
  check(`${seat}: nobody else adds`, pools.every((n, j) => j === i || n === 0), pools);
  check(`${seat}: no gaps`, H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
