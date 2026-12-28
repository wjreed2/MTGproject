#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables (batches a210 / a214): what their logs showed
// the engine misread or the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and checks
// the outcome the rules give. Card rows + IR: scripts/fixtures/parts/twin-a3-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-a3-cards.json')).cards.filter(c => c && c.row);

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

console.log('A replicated destroy is copied only for targets of its own (a210 game 10: Shattering Spree replicated twice at one Twitching Doll, both copies fizzled)');
row('Shattering Spree', () => {
  for (const n of [1, 3]) {
    const { H, log } = turn(['Shattering Spree', 'Sol Ring', 'Mountain x20'], ['Twitching Doll', 'Ornithopter x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 5); H.put('me:Sol Ring'); H.put('me:Shattering Spree', 'hand');
      H.put('op:Twitching Doll'); puts(H, 'op', 'Ornithopter', n - 1);
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.find(s => /cast Shattering Spree/.test(s)) || '';
    if (n === 1) check('one opposing artifact: cast with no replicate', /cast Shattering Spree for/.test(cast) && !/replicate/.test(cast) && H.bf('me').includes('Sol Ring'), log);
    else check('three opposing artifacts: replicated, all three destroyed', /replicate cost 2/.test(cast) && !H.bf('op').some(x => /Ornithopter|Twitching Doll/.test(x)) && H.bf('me').includes('Sol Ring'), [log, H.bf('op')]);
    check(`${n}: nothing fizzles`, !log.some(s => /fizzles/.test(s)), log);
  }
});

console.log('Damage our abilities on the stack already aim at a player counts for the next one (a210 game 28: 42 Toralf triggers all at one opponent on 31 life, 27 fizzled)');
row('Toralf, God of Fury', () => {
  const H = table(['Toralf, God of Fury // Toralf\'s Hammer', 'Pyroclasm', 'Mountain x20'], ['Llanowar Elves x4', 'Plains x8'], ['Llanowar Elves x4', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Toralf, God of Fury // Toralf\'s Hammer'); puts(H, 'op', 'Llanowar Elves', 4); H.G('op').you.life = 2; H.G('op2').you.life = 30;
  H.cast('me:Pyroclasm');
  check('the first two at the opponent on 2 (out), the other two at the other one', H.G('op').eliminated && H.G('op2').you.life === 28, [H.life(), H.log(/Toralf|damage/, 20)]);
  check('no trigger fizzles', !H.log(/fizzles/, 99).length, H.log(/fizzles/, 9));
});

console.log('"Whenever an Archer you control deals damage to a creature, that Archer deals that much damage to that creature\'s controller" (a210 game 27: Legolas dealt 20 to its own controller at 3 life)');
row('Greatbow Doyen', () => {
  const H = table(['Greatbow Doyen', 'Elvish Archers', 'Prey Upon', 'Forest x20'], ['Llanowar Elves', 'Plains x8']);
  H.put('me:Greatbow Doyen'); H.put('me:Elvish Archers'); H.put('op:Llanowar Elves');
  H.cast('me:Prey Upon');
  check('the Archer (3 power) fights the Elves: 3 to the Elves\' controller, none to its own', H.G('op').you.life === 37 && H.G('me').you.life === 40 && H.G('op2').you.life === 40, H.life());
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('An opponent\'s "Whenever an opponent casts a spell, that player draws seven cards" counts against our library (a210 game 12: Etali cast a dozen spells into Forced Fruition and drew 85 cards out)');
row('Forced Fruition', () => {
  const four = ['Llanowar Elves', 'Ornithopter', 'Sol Ring', 'Grizzly Bears'];
  const { g, log } = turn(four.concat(['Forest x40']), ['Forced Fruition', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 6); for (const n of four) H.put('me:' + n, 'hand'); H.put('op:Forced Fruition');
    while (g.you.library.length > 25) g.move(g.you.library[g.you.library.length - 1], 'exile');
  });
  const casts = log.filter(s => /\bcast (?:Llanowar Elves|Ornithopter|Sol Ring|Grizzly Bears)\b/.test(s)).length;
  check('24 cards after the draw: three spells cast (21 drawn, 3 left), the fourth held', casts === 3 && g.you.library.length === 3 && !g.eliminated, [casts, g.you.library.length, g.eliminated]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
