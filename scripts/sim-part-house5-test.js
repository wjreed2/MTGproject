#!/usr/bin/env node
'use strict';
// Part test house5 (17 Dec): cards of the five house decks added that day (docs/28-sim-judge-todo.md, "Fifteenth round")
// whose catalogue state was "verified" but which played wrong, plus the cards whose "never saw this work" was checked by
// hand before they were swapped out of a list. Played on the three-seat table of scripts/sim-seat-harness.js. Card rows +
// IR in scripts/fixtures/parts/house5-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/house5-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const DECK = ['Primordial Hydra', 'Neverwinter Hydra', 'The Goose Mother', 'Unbound Flourishing', 'Marauding Raptor', 'Colossal Dreadmaw',
  "Thassa's Oracle", 'Temur Sabertooth', 'Wall of Omens', 'Mirkwood Bats', 'Raise the Alarm', 'Viscera Seer', 'Spikefield Hazard', 'Gray Ogre', 'Hill Giant',
  'Ghyrson Starn, Kelermorph', 'Electrostatic Field', 'Opt', 'Shock', 'Season of Gathering', 'Lava Dart', 'Llanowar Elves'];
const M = ai => mk({ me: DECK, op: DECK, op2: DECK }, { ai, cards });

console.log('Primordial Hydra: "double the number of +1/+1 counters on this creature" is the creature\'s counters, not the player\'s');
row('upkeep doubles 3 to 6', () => {
  const H = M(true); H.cast('me:Primordial Hydra', { x: 3 });
  check('enters with 3', H.ctr('me:Primordial Hydra') === 3, H.ctr('me:Primordial Hydra'));
  H.turn('me', {});
  check('6 after the upkeep', H.ctr('me:Primordial Hydra') === 6, [H.ctr('me:Primordial Hydra'), H.log(/Primordial|double/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Neverwinter Hydra: "roll X d6 … counters equal to the total of those results"');
row('X = 3: three dice, their total in counters', () => {
  const H = M(true); H.cast('me:Neverwinter Hydra', { x: 3 });
  const rolled = H.log(/rolled .*\(d6\)/, 1)[0] || '', rs = ((/rolled ([\d, ]+) \(d6\)/.exec(rolled) || [])[1] || '').split(',').map(Number).filter(Boolean);
  check('three d6 rolled', rs.length === 3, H.log(/Neverwinter|roll/i, 6));
  check('counters = the total', rs.length === 3 && H.ctr('me:Neverwinter Hydra') === rs.reduce((a, b) => a + b, 0), [H.ctr('me:Neverwinter Hydra'), rs]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('not cast: X is 0, no dice, a 0/0 that dies (107.3m)', () => {
  const H = M(true); H.put('me:Neverwinter Hydra');
  check('in the graveyard', H.z('me', 'graveyard').includes('Neverwinter Hydra'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('The Goose Mother: "create half X Food tokens, rounded up"');
row('cast with X = 5: 5 counters, 3 Food', () => {
  const H = M(true); H.cast('me:The Goose Mother', { x: 5 });
  check('5 counters', H.ctr('me:The Goose Mother') === 5, H.ctr('me:The Goose Mother'));
  check('3 Food', H.bf('me').filter(n => n === 'Food').length === 3, H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('put onto the battlefield: X is 0, no Food, no gap (107.3m)', () => {
  const H = M(true); H.put('me:The Goose Mother');
  check('no Food', !H.bf('me').includes('Food'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Unbound Flourishing: "double the value of X"');
row('X = 3 doubled to 6', () => {
  const H = M(true); H.put('me:Unbound Flourishing'); H.cast('me:Primordial Hydra', { x: 3 });
  check('6 counters', H.ctr('me:Primordial Hydra') === 6, [H.ctr('me:Primordial Hydra'), H.log(/Flourish|X /, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('X = 0: nothing to double, no gap', () => {
  const H = M(true); H.put('me:Unbound Flourishing'); H.cast('me:Primordial Hydra', { x: 0 });
  check('no gaps', H.skips().length === 0, H.skips());
});

// The cards below were swapped out of a house list because the deck check never saw them work there; each plays right here.
console.log('Marauding Raptor: 2 damage to each other creature you control that enters; +2/+0 when it hits a Dinosaur');
row('Gray Ogre dies, Colossal Dreadmaw survives and pumps the Raptor', () => {
  const H = M(true); H.put('me:Marauding Raptor'); H.cast('me:Gray Ogre'); H.cast('me:Colossal Dreadmaw');
  check('Gray Ogre died', H.z('me', 'graveyard').includes('Gray Ogre'), H.bf('me'));
  check('Raptor 4/3 (2/3 +2/+0)', H.pt('me:Marauding Raptor') === '4/3', H.pt('me:Marauding Raptor'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log("Thassa's Oracle: look at the top X (devotion to blue); win if X is at least the library");
row('one card left, devotion 2: wins', () => {
  const H = M(true); const g = H.G('me'); g.move(H.find("me:Thassa's Oracle"), 'hand'); g.you.library.splice(1);
  H.cast("me:Thassa's Oracle");
  check('the game is won', H.t.games[0].won === true, H.log(/Oracle|win/i, 6));
});
row('a full library: looks at 2, no win', () => {
  const H = M(true); H.cast("me:Thassa's Oracle");
  check('looks at 2', H.log(/looks at 2 cards/).length === 1, H.log(/Oracle|look/i, 6));
  check('not won', !H.t.games[0].won);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Temur Sabertooth: {1}{G}: you may return another creature you control; if you do, indestructible');
row('person bounces Gray Ogre', () => {
  const H = M(false); H.ans.may = true; H.ans.targets = 'Gray Ogre';
  H.put('me:Temur Sabertooth'); H.put('me:Gray Ogre'); H.activate('me:Temur Sabertooth', 0, { pool: ['G', 'G'] });
  check('Gray Ogre in hand', H.z('me', 'hand').includes('Gray Ogre'), H.z('me', 'hand'));
  check('indestructible', H.kws('me:Temur Sabertooth').includes('indestructible'), H.kws('me:Temur Sabertooth'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Mirkwood Bats: each opponent loses 1 life whenever you create or sacrifice a token');
row('two tokens made, one sacrificed: 3 life from each opponent', () => {
  const H = M(true); H.put('me:Mirkwood Bats'); H.put('me:Viscera Seer'); H.cast('me:Raise the Alarm');
  const g = H.G('me'), tok = g.bf.find(o => o.isToken); g.pilot.chooseSacrifice = () => [tok];
  H.activate('me:Viscera Seer', 0);
  check('op and op2 at 37', H.G('op').you.life === 37 && H.G('op2').you.life === 37, H.life());
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Spikefield Hazard: 1 damage; a permanent dealt damage this way that would die this turn is exiled');
row('Hill Giant with 2 damage: exiled, not in the graveyard', () => {
  const H = M(true); H.put('op:Hill Giant'); H.ref('op:Hill Giant').o.damage = 2; H.settle();
  H.cast('me:Spikefield Hazard', { aim: 'op:Hill Giant' });
  check('exiled', H.z('op', 'exile').includes('Hill Giant') && !H.z('op', 'graveyard').includes('Hill Giant'), [H.z('op', 'exile'), H.z('op', 'graveyard')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Ghyrson Starn: "another source you control deals exactly 1 damage to a permanent or player, Ghyrson deals 2 damage to that permanent or player"');
row('1 damage to Hill Giant: 2 more to Hill Giant (not to the source)', () => {
  const H = M(true); H.put('me:Ghyrson Starn, Kelermorph'); H.put('op:Hill Giant');
  H.cast('me:Spikefield Hazard', { aim: 'op:Hill Giant' });
  check('Hill Giant dealt 3 and exiled (Spikefield Hazard)', H.z('op', 'exile').includes('Hill Giant'), [H.z('op', 'exile'), H.log(/damage/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row('Electrostatic Field pings each opponent: 2 more to each; the Field is not hit', () => {
  const H = M(true); H.put('me:Ghyrson Starn, Kelermorph'); H.put('me:Electrostatic Field'); H.cast('me:Opt');
  check('op and op2 at 37, me at 40', H.G('op').you.life === 37 && H.G('op2').you.life === 37 && H.G('me').you.life === 40, H.life());
  check('Electrostatic Field undamaged', (H.ref('me:Electrostatic Field').o || {}).damage === 0, H.log(/damage/, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('2 damage (Shock): no trigger', () => {
  const H = M(true); H.put('me:Ghyrson Starn, Kelermorph'); H.cast('me:Shock', { aim: 'player:op' });
  check('op at 38', H.G('op').you.life === 38, H.life());
});

console.log('The AI never draws more cards than its library holds (704.5b): Season of Gathering\'s "draw cards equal to the greatest power"');
for (const [lib, draws] of [[3, false], [40, true]]) row(`a 6/6 out, ${lib} cards in the library`, () => {
  const H = M(true); H.put('me:Colossal Dreadmaw'); const g = H.G('me'); g.move(H.find('me:Season of Gathering'), 'hand'); g.you.library.splice(lib);
  H.cast('me:Season of Gathering');
  check(`${lib}: not dead`, !g.you.dead, H.log(/Season|choosing|draws/i, 4));
  check(`${lib}: ${draws ? 'draws' : 'does not draw'}`, draws ? g.you.library.length < lib : g.you.library.length === lib, [g.you.library.length, H.log(/choosing|draws/i, 3)]);
});

console.log('The AI keeps its lands while it has fewer than six: Lava Dart\'s "Flashback—Sacrifice a Mountain"');
row('two Mountains, Lava Dart in the graveyard, an Elf to ping: no flashback', () => {
  const H = M(true); const g = H.G('me'); H.put('me:Mountain'); H.put('me:Mountain'); g.move(H.find('me:Lava Dart'), 'graveyard'); H.put('op:Llanowar Elves');
  H.turn('me', {});
  check('Lava Dart still in the graveyard', H.z('me', 'graveyard').includes('Lava Dart'), H.log(/Lava Dart|sacrifice/, 4));
  check('no Mountain sacrificed', !H.z('me', 'graveyard').includes('Mountain'), H.z('me', 'graveyard'));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
