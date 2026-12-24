#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables: what their logs showed the engine misread or
// the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and checks the outcome the rules
// give. Card rows + IR: scripts/fixtures/parts/twin-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-cards.json')).cards.filter(c => c && c.row);

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const table = (me, op, op2) => mk({ me, op: op || ['Plains x8'], op2: op2 || ['Plains x8'] }, { ai: true, cards });
const puts = (H, seat, name, n) => { for (let i = 0; i < n; i++) H.put(seat + ':' + name); };
const did = (log, re) => log.some(s => re.test(s));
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

console.log('"dies while you\'re the monarch"; "with the greatest power among creatures your opponents control" (a1)');
row('Padishah Emperor Shaddam IV', () => {
  for (const monarch of [true, false]) {
    const H = table(['Padishah Emperor Shaddam IV', 'Grizzly Bears', 'Swamp x20'], ['Hill Giant', 'Savannah Lions', 'Plains x20'], ['Craw Wurm', 'Forest x20']);
    puts(H, 'me', 'Swamp', 7); H.put('op:Hill Giant'); H.put('op:Savannah Lions'); H.put('op2:Craw Wurm'); H.put('me:Grizzly Bears');
    H.cast('me:Padishah Emperor Shaddam IV');
    if (!monarch) { H.G('me').you.monarch = false; if (H.t.monarch !== undefined) H.t.monarch = null; }
    const life = H.G('me').you.life;
    H.turn('me', {});
    check(`monarch ${monarch}: the end step destroys the greatest power among the opponents' creatures (Craw Wurm)`, !H.bf('op2').includes('Craw Wurm') && H.bf('op').includes('Hill Giant') && H.bf('me').includes('Grizzly Bears'), [H.bf('op'), H.bf('op2')]);
    check(`monarch ${monarch}: a Treasure for 1 life only while the monarch`, H.bf('me').includes('Treasure') === monarch && H.G('me').you.life === life - (monarch ? 1 : 0), [H.bf('me'), H.G('me').you.life]);
    check(`monarch ${monarch}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('A discard cost whose card kind only the printed cost says (a1 game 1: Trade Routes discarded Lethal Scheme)');
row('Trade Routes', () => {
  for (const land of [false, true]) {
    const H = table(['Trade Routes', 'Lightning Bolt', 'Hill Giant', 'Island x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Island', 4); H.put('me:Trade Routes'); H.put('me:Lightning Bolt', 'hand'); H.put('me:Hill Giant', 'hand'); if (land) H.put('me:Island', 'hand');
    let err = null; try { H.activate('me:Trade Routes', 1); } catch (e) { err = e.message; }
    const gy = H.z('me', 'graveyard');
    check(`land in hand ${land}: only a land card pays "Discard a land card"`, land ? gy.join() === 'Island' && H.z('me', 'hand').length === 3 : gy.length === 0 && H.z('me', 'hand').length === 2, [err, gy, H.z('me', 'hand')]);
  }
});

console.log('"Sacrifice X creatures" is no one-fodder sacrifice outlet (a2 game 19: the pilot asked a filter of the cost words)');
row('Krav, the Unredeemed', () => {
  const { H, g } = turn(['Krav, the Unredeemed', 'Savannah Lions x3', 'Swamp x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Swamp', 4); H.put('me:Krav, the Unredeemed'); puts(H, 'me', 'Savannah Lions', 3); });
  check('the pilot\'s turn records no gap', H.skips().length === 0, H.skips());
  const life = g.you.life, hand = g.you.hand.length;
  H.activate('me:Krav, the Unredeemed', 0, { x: 3 });
  const krav = g.bf.find(o => o.def.name === 'Krav, the Unredeemed');
  check('X = 3: three creatures sacrificed, three cards, 3 life, three +1/+1 counters', !H.bf('me').some(n => /Savannah Lions/.test(n)) && g.you.hand.length === hand + 3 && g.you.life === life + 3 && krav && (krav.counters || {})['+1/+1'] === 3, [H.bf('me'), g.you.hand.length - hand, g.you.life - life, krav && krav.counters]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
