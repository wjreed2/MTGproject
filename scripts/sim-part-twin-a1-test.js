#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables (batches a202 / a204): what their logs showed
// the engine misread or the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and checks
// the outcome the rules give. Card rows + IR: scripts/fixtures/parts/twin-a1-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-a1-cards.json')).cards.filter(c => c && c.row);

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

console.log('A secret bid for a free cast from three exiled cards, then one of the rest to the hand (a204 game 10: Itazura put all three in hand)');
row('Itazura, Lingering Wick', () => {
  for (const life of [40, 10]) {
    const H = table(['Itazura, Lingering Wick', 'Air Elemental', 'Divination', 'Hill Giant', 'Island x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    for (const s of ['op', 'op2']) H.G(s).you.life = life;
    H.put('me:Itazura, Lingering Wick');
    for (const nm of ['Hill Giant', 'Divination', 'Air Elemental']) { const o = g.you.library.find(x => x.def.name === nm); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
    H.turn('me', {});
    const three = ['Air Elemental', 'Divination', 'Hill Giant'];
    const inHand = H.z('me', 'hand').filter(n => three.includes(n)), inExile = H.z('me', 'exile').filter(n => three.includes(n));
    const oppAir = H.bf('op').concat(H.bf('op2')).some(n => /Air Elemental/.test(n));
    if (life === 40) {
      check('life 40: the opponents bid 1, one takes 1 damage and casts Air Elemental free', oppAir && [H.G('op').you.life, H.G('op2').you.life].sort().join() === '39,40', [H.bf('op'), H.bf('op2'), H.life()]);
      check('life 40: one of the two left to the hand, the other stays exiled', inHand.length === 1 && inExile.length === 1 && !inHand.includes('Air Elemental'), [inHand, inExile]);
    } else {
      check('life 10: both bid 0, no damage; the chosen one still casts Air Elemental free', oppAir && H.G('op').you.life === 10 && H.G('op2').you.life === 10, [H.bf('op'), H.bf('op2'), H.life()]);
      check('life 10: one of the two left to the hand, the other stays exiled', inHand.length === 1 && inExile.length === 1 && !inHand.includes('Air Elemental'), [inHand, inExile]);
    }
    check(`life ${life}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('A self-loss of the target\'s mana value counts the ward life it costs too (a202 game 2: Feed the Swarm at 6 on a Ward—Pay 2 life mana value 4)');
row('Feed the Swarm', () => {
  for (const giant of [false, true]) {
    const { H, g } = turn(['Feed the Swarm', 'Swamp x20'], ['Valgavoth, Harrower of Souls', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Feed the Swarm', 'hand'); g.you.life = 6; H.put('op:Valgavoth, Harrower of Souls'); if (giant) H.put('op2:Hill Giant');
    }, ['Hill Giant', 'Plains x8']);
    check(`Hill Giant too ${giant}: Valgavoth left alone, the player alive`, H.bf('op').some(n => /Valgavoth/.test(n)) && g.you.life > 0, [H.bf('op'), g.you.life]);
    if (giant) check('Hill Giant too: Feed the Swarm destroys Hill Giant (4 life)', !H.bf('op2').includes('Hill Giant') && g.you.life === 2, [H.bf('op2'), g.you.life]);
  }
});

console.log('A short library is no reason to hold a land or a spell that draws nothing (a202 game 25: five cards left, no land played, nothing cast)');
row('Phyrexian Arena', () => {
  const { H, g, log } = turn(['Phyrexian Arena', 'Savannah Lions', 'Plains x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 4); H.put('me:Phyrexian Arena'); H.put('me:Savannah Lions', 'hand'); H.put('me:Plains', 'hand');
    while (g.you.library.length > 6) g.move(g.you.library[g.you.library.length - 1], 'exile');   // 4 left after the Arena's draw and the draw step
  });
  check('four cards left: the land is played', log.some(s => /play Plains/.test(s)), log);
  check('four cards left: Savannah Lions is cast', H.bf('me').some(n => /Savannah Lions/.test(n)), H.bf('me'));
  check('the library is untouched by them', g.you.library.length === 4, g.you.library.length);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
