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

// The AI (17 Dec, judge round): it never used the ability for value; a forced use with nothing worth returning declined it.
const DECK_S = ['Temur Sabertooth', 'Wall of Omens', 'Gray Ogre', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'];
const aiMain = (other) => {
  const H = mk({ me: DECK_S, op: DECK, op2: DECK }, { ai: true, cards });
  H.put('me:Temur Sabertooth'); H.put('me:' + other); for (let i = 0; i < 4; i++) H.put('me:Forest');
  const P0 = H.sim.makePilot({ interaction: 'fire' });
  H.turn('me', { main1: () => P0.mainPhase(H.G('me')) });
  return H;
};
row('AI: pays to return Wall of Omens (its enters draw again)', () => {
  const H = aiMain('Wall of Omens');
  check('activated', H.log(/activate Temur Sabertooth/, 3).length > 0, H.log(/Sabertooth|Wall/, 6));
  check('Wall of Omens back in hand', H.z('me', 'hand').includes('Wall of Omens'), H.z('me', 'hand'));
  check('no gaps', H.skips().length === 0, H.skips());
});
row('AI: nothing worth returning (Gray Ogre): the ability is not used', () => {
  const H = aiMain('Gray Ogre');
  check('not activated', H.log(/activate Temur Sabertooth/, 3).length === 0, H.log(/Sabertooth/, 6));
  check('Gray Ogre stays', H.bf('me').includes('Gray Ogre'), H.bf('me'));
});

console.log("The AI weighs an opponent's draw punisher (Razorkin Needlehead 1 damage, Sheoldred 2 life a card): no draw that kills or leaves it near dead");
const DECK_D = ['Divination', 'Gray Ogre', 'Hill Giant', 'Opt'].concat(Array(30).fill('Island'));
const drawTurn = (pun, life) => {
  const H = mk({ me: DECK_D, op: DECK_D.concat(['Razorkin Needlehead', 'Sheoldred, the Apocalypse']), op2: DECK_D }, { ai: true, cards });
  if (pun) H.put('op:' + pun); for (let i = 0; i < 6; i++) H.put('me:Island');
  const g = H.G('me'); g.move(H.find('me:Divination'), 'hand'); g.you.life = life;
  const P0 = H.sim.makePilot({ interaction: 'fire' }); H.turn('me', { main1: () => P0.mainPhase(g) });
  return { cast: H.log(/cast Divination/, 2).length > 0, H, g };
};
for (const [pun, life, want] of [['Razorkin Needlehead', 2, false], ['Razorkin Needlehead', 5, false], ['Razorkin Needlehead', 20, true], ['Sheoldred, the Apocalypse', 5, false], ['Sheoldred, the Apocalypse', 20, true], [null, 2, true]]) {
  row(`${pun || 'no punisher'} at ${life} life: Divination ${want ? 'cast' : 'held'}`, () => {
    const r = drawTurn(pun, life);
    check(want ? 'cast' : 'held', r.cast === want, [r.g.you.life, r.H.log(/Divination|draw|damage|lose/, 6)]);
    check('no gaps', r.H.skips().length === 0, r.H.skips());
  });
}

console.log('Skyclave Shade: "Landfall — … if this card is in your graveyard and it\'s your turn, you may cast it from your graveyard this turn"');
row('AI: a land enters on its turn, the Shade is cast from the graveyard', () => {
  const D = ['Skyclave Shade', 'Gray Ogre'].concat(Array(30).fill('Swamp'));
  const H = mk({ me: D, op: D, op2: D }, { ai: true, cards }); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Swamp'); g.move(H.find('me:Skyclave Shade'), 'graveyard');
  const P0 = H.sim.makePilot({ interaction: 'fire' }); H.turn('me', { main1: () => P0.mainPhase(g) });
  check('triggered', H.log(/Skyclave Shade triggers \(landfall\)/, 2).length > 0, H.log(/Shade|play /, 6));
  check('on the battlefield', H.bf('me').includes('Skyclave Shade'), H.bf('me'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Scalding Viper // Steam Clean: the Adventure half returns a nonland permanent and the card goes on an adventure');
row('AI casts Steam Clean at an opponent\'s creature', () => {
  const D = ['Scalding Viper', 'Gray Ogre', 'Hill Giant'].concat(Array(30).fill('Island'));
  const H = mk({ me: D, op: D, op2: D }, { ai: true, cards }); const g = H.G('me'); const o = H.find('me:Scalding Viper');
  H.put('op:Hill Giant'); g.move(o, 'hand'); g.you.pool = g.you.pool.concat(Array(6).fill('WUBRGC'));
  const info = g.castable(o, 'back'); check('castable as Steam Clean', !!info && info.mode === 'back', info && info.mode);
  if (info) { g.cast(o, info); H.settle(); }
  check('Hill Giant returned', H.z('op', 'hand').includes('Hill Giant'), H.log(/Steam|bounce/, 4));
  check('Viper on an adventure (exile, castable)', H.z('me', 'exile').includes('Scalding Viper') && o.onAdventure, H.z('me', 'exile'));
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Sephiroth list (17 Dec adds): Zulaport Cutthroat, Midnight Reaper, Pitiless Plunderer on a creature dying');
row('a token and then Gray Ogre die', () => {
  const D = ['Pitiless Plunderer', 'Midnight Reaper', 'Zulaport Cutthroat', 'Viscera Seer', 'Gray Ogre', 'Raise the Alarm', 'Shock'].concat(Array(30).fill('Swamp'));
  const H = mk({ me: D, op: D, op2: D }, { ai: true, cards }); const g = H.G('me');
  for (const n of ['Pitiless Plunderer', 'Midnight Reaper', 'Zulaport Cutthroat', 'Viscera Seer', 'Gray Ogre']) H.put('me:' + n);
  H.cast('me:Raise the Alarm');
  const opp = () => g.opps.map(p => p.game.you.life);
  const l0 = g.you.life, h0 = g.you.hand.length, o0 = opp();
  H.activate('me:Viscera Seer', 0);
  check('a token: Zulaport drains 1, Plunderer makes a Treasure, the Reaper (nontoken only) does nothing',
    g.you.life === l0 + 1 && g.you.hand.length === h0 && opp().every((v, i) => v === o0[i] - 1) && H.bf('me').filter(n => n === 'Treasure').length === 1, [g.you.life, g.you.hand.length, opp(), H.bf('me')]);
  const l1 = g.you.life, h1 = g.you.hand.length, o1 = opp();
  H.cast('me:Shock', { aim: 'me:Gray Ogre' });
  check('Gray Ogre: the Reaper draws and costs 1 life, Zulaport gives it back, a second Treasure',
    g.you.life === l1 && g.you.hand.length === h1 + 1 && opp().every((v, i) => v === o1[i] - 1) && H.bf('me').filter(n => n === 'Treasure').length === 2, [g.you.life, g.you.hand.length, opp(), H.log(/Reaper|Zulaport|Plunderer/, 6)]);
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
