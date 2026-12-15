#!/usr/bin/env node
'use strict';
// Part test T325 (14 Dec, words:quantity in real users' decks, after T308), rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t325-cards.json.
//   defending player  "+1/+0 for each <noun> defending player controls" on a self-attack trigger (Killmonger, Coastline
//                     Marauders): filter.js quantity 'pp' counts the attack event's player (Game emit('attack', { obj, opp })).
//                     It always played right; the lock's probe (playtest-card-lock.js stepCtx) gave the attack event no player.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t325-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const basePow = n => +String(cards.find(c => c.name === n).row.power);

console.log('defending player controls: an attack trigger counts the attacked player only');
row('Killmonger', () => {
  const K = 'Killmonger, Ruthless Usurper';
  const H = mk({ me: [K], op: ['Sol Ring', 'Mind Stone'], op2: ['Sol Ring'] }, { ai: true, cards });
  H.put('me:' + K); H.put('op:Sol Ring'); H.put('op:Mind Stone'); H.put('op2:Sol Ring');
  H.turn('op', {}); H.turn('op2', {});
  H.turn('me', { attack: [['me:' + K, 'op']] });
  check('Killmonger: +1/+0 per artifact of the attacked player (2), not op2\'s', H.life() === `me=40 op=${40 - basePow(K) - 2} op2=40`, H.life());
  check('Killmonger: combat damage makes the player sacrifice an artifact and me a Treasure', H.bf('op').length === 1 && H.bf('me').includes('Treasure'), [H.bf('op'), H.bf('me')]);
  check('Killmonger: no gap', !H.skips().length, H.skips());
});
row('Coastline Marauders', () => {
  const C = 'Coastline Marauders';
  const H = mk({ me: [C], op: ['Forest', 'Island', 'Swamp'], op2: ['Forest'] }, { ai: true, cards });
  H.put('me:' + C); H.put('op:Forest'); H.put('op:Island'); H.put('op2:Forest');
  H.turn('op', {}); H.turn('op2', {});
  const lands = H.G('op').bf.filter(o => o.def.types.has('land')).length;
  H.turn('me', { attack: [['me:' + C, 'op']] });
  check('Coastline Marauders: +1/+0 per land of the attacked player', lands >= 2 && H.life().startsWith(`me=40 op=${40 - basePow(C) - lands} `), [H.life(), lands]);
  check('Coastline Marauders: no gap', !H.skips().length, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
