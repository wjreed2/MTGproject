#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables (twin batches a203/a205): what their logs
// showed the engine misread or the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and
// checks the outcome the rules give. Card rows + IR: scripts/fixtures/parts/twin-a2-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-a2-cards.json')).cards.filter(c => c && c.row);

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const table = (me, op, op2) => mk({ me, op: op || ['Plains x8'], op2: op2 || ['Plains x8'] }, { ai: true, cards });
const puts = (H, seat, name, n) => { for (let i = 0; i < n; i++) H.put(seat + ':' + name); };
/** One turn of seat `me` played by the real pilot. Returns { H, g, log } (log: the lines of that turn). */
function turn(me, op, setup, op2) {
  const H = table(me, op, op2); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));   // (no opening hand, no commander: only what the row sets)
  setup(H, g);
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  return { H, g, log };
}

console.log('An evasion rider ("can\'t be blocked except by ...") on our own creatures is part of a pump (a203 game 15)');
row('Agility Bobblehead', () => {
  for (const withCreature of [false, true]) {
    const { H, log } = turn(['Agility Bobblehead', 'Grizzly Bears', 'Island x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Island', 4); H.put('me:Agility Bobblehead'); if (withCreature) { const b = H.put('me:Grizzly Bears'); if (b) b.sick = true; } });
    const act = log.some(s => /activate Agility Bobblehead: \{3\}/.test(s));
    check(`creature ${withCreature}: ${withCreature ? 'activated for the sick Bears' : 'not activated with no creature'}`, act === withCreature, log.filter(s => /Bobblehead|attack/.test(s)));
    check(`creature ${withCreature}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"For each Aura and Equipment you control, you may attach it to a creature you control" with no creature (a203 game 33)');
row('Inventory Management', () => {
  for (const withCreature of [false, true]) {
    const H = table(['Inventory Management', "Commander's Plate", 'Grizzly Bears', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); puts(H, 'me', 'Plains', 2); H.put("me:Commander's Plate"); if (withCreature) H.put('me:Grizzly Bears');
    const im = H.put('me:Inventory Management', 'hand'); const pr = makePilot().priority(g, im);
    check(`creature ${withCreature}: ${withCreature ? 'worth casting' : 'nothing to attach to: not worth casting'}`, withCreature ? pr > 0 : pr <= 0, pr);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
