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

console.log('An X/N token keeps its printed toughness (a202 game 26: Urabrask\'s Forge made a 0/0 Phyrexian Horror that died at once)');
row("Urabrask's Forge", () => {
  const H = table(["Urabrask's Forge", 'Mountain x20']);
  H.put("me:Urabrask's Forge");
  H.turn('me', {});
  check('first combat: a 1/1 Horror (one oil counter), not a 0/0', H.log(/create Phyrexian Horror 1\/1 token/, 99).length === 1 && !H.log(/Horror dies: its toughness/, 99).length, H.log(/Horror/, 6));
  H.turn('me', {});
  check('second combat: a 2/1 Horror', H.log(/create Phyrexian Horror 2\/1 token/, 99).length === 1, H.log(/Horror/, 6));
  check('each sacrificed at the end step', !H.bf('me').some(n => /Phyrexian Horror/.test(n)), H.bf('me'));
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Create a 0/0 … token. Put X +1/+1 counters on it, where X is the number of differently named lands you control" (a202 game 27: Emil\'s Fractal died a 0/0)');
row('Emil, Vastlands Roamer', () => {
  const H = table(['Emil, Vastlands Roamer', 'Arid Mesa', 'Jungle Shrine', 'Forest x20', 'Mountain x3']);
  puts(H, 'me', 'Forest', 4); H.put('me:Mountain'); H.put('me:Arid Mesa'); H.put('me:Jungle Shrine'); H.put('me:Emil, Vastlands Roamer');
  H.activate('me:Emil, Vastlands Roamer', 0, { pool: ['G', 'G', 'G', 'G', 'G'] });
  check('the Fractal gets four +1/+1 counters (Forest, Mountain, Arid Mesa, Jungle Shrine) and lives', H.ctr('me:Fractal') === 4 && H.pt('me:Fractal') === '4/4', [H.ctr('me:Fractal'), H.log(/Fractal/, 4)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A 0/0 clone of "a creature or planeswalker you control" is not cast with nothing of ours to copy (a204 game 6: Spark Double after a wipe)');
row('Spark Double', () => {
  for (const giant of [false, true]) {
    const { H, log } = turn(['Spark Double', 'Hill Giant', 'Island x20'], ['Craw Wurm', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 5); H.put('me:Spark Double', 'hand'); H.put('op:Craw Wurm'); if (giant) H.put('me:Hill Giant');
    });
    if (giant) check('a Hill Giant of ours: Spark Double cast as its copy', H.bf('me').filter(n => /Hill Giant/.test(n)).length === 2, [H.bf('me'), log]);
    else check('nothing of ours: Spark Double held (no 0/0 that dies, no copy of the opponent\'s Craw Wurm)', !log.some(s => /cast Spark Double/.test(s)) && H.z('me', 'hand').includes('Spark Double'), log);
  }
});

console.log('Borg Cube: its exile, assimilate on attack, stationed to 12+ a 6/6 creature giving artifact creatures flying (a202 game 23: "K7d station not yet verified")');
row('Borg Cube', () => {
  const H = table(['Borg Cube', 'Craw Wurm x2', 'Ornithopter', 'Swamp x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  H.put('op:Hill Giant'); H.put('me:Ornithopter');
  H.cast('me:Borg Cube');
  const cube = g.bf.find(o => o.def.name === 'Borg Cube');
  check('enters: nothing to assimilate, so it exiles the opponent\'s Hill Giant', !H.bf('op').includes('Hill Giant') && H.z('op', 'exile').includes('Hill Giant') && H.bf('me').includes('Ornithopter'), [H.bf('op'), H.bf('me')]);
  check('no charge counter: not a creature', !g.isCreature(cube));
  const T = g.table, was = T.active; T.active = g; g.phase = 'main2';
  for (let i = 0; i < 2; i++) { const w = H.put('me:Craw Wurm'); w.sick = true; cube.used = null; const sr = cube.def.activated.find(r => r.station), info = sr && g.activatable(cube, sr); if (info) { g.activate(cube, sr, Object.assign({}, info, { tapOther: w })); H.settle(); } }
  T.active = was;
  check('stationed twice by Craw Wurm: 12 charge counters, a 6/6 creature', (cube.counters || {}).charge === 12 && g.isCreature(cube) && H.pt('me:Borg Cube') === '6/6', [cube.counters, g.isCreature(cube), H.pt('me:Borg Cube')]);
  cube.sick = false; for (const o of g.bf) o.tapped = false;
  H.turn('me', { attack: [['me:Borg Cube', 'op']] });
  const hg = g.bf.find(o => o.def.name === 'Hill Giant');
  check('attacks: Hill Giant assimilated (ours, a +1/+1 counter, an artifact creature)', !!hg && (hg.counters || {})['+1/+1'] === 1 && require('../engine2/sim/filter').matches(g, { types: ['artifact'] }, hg, null), [H.bf('me'), hg && hg.counters]);
  check('12+: artifact creatures we control have flying (Hill Giant), Craw Wurm not', H.kws('me:Hill Giant').includes('flying') && !H.kws('me:Craw Wurm').includes('flying'), [H.kws('me:Hill Giant'), H.kws('me:Craw Wurm')]);
  for (const o of g.bf) o.tapped = false;
  H.turn('me', { attack: [['me:Borg Cube', 'op']] });
  check('attacks again with nothing exiled and no opposing creature: none of ours exiled', ['Ornithopter', 'Hill Giant'].every(n => H.bf('me').includes(n)), H.bf('me'));
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('The AI pays without the artifacts an opponent\'s Treasure Nabber would take when it can (a204 game 31: Sol Ring and Bender\'s Waterskin lost to it)');
row('Treasure Nabber', () => {
  for (const nab of [false, true]) {
    const H = table(['Sol Ring', 'Hill Giant', 'Mountain x20'], ['Treasure Nabber', 'Plains x8']);
    puts(H, 'me', 'Mountain', 4); H.put('me:Sol Ring'); if (nab) H.put('op:Treasure Nabber');
    H.cast('me:Hill Giant', { noMana: true });
    check(`Nabber ${nab}: Hill Giant cast, Sol Ring still ours`, H.bf('me').includes('Hill Giant') && H.bf('me').some(n => /^Sol Ring/.test(n)) && !H.bf('op').some(n => /^Sol Ring/.test(n)), [H.bf('me'), H.bf('op')]);
    if (nab) check('Nabber: paid with the four Mountains, Sol Ring untapped', H.bf('me').includes('Sol Ring'), H.bf('me'));
  }
});

console.log('"tap that creature and goad it. It gains trample until your next turn" (a204: Kros, Defense Contractor gave itself trample)');
row('Kros, Defense Contractor', () => {
  const H = table(['Kros, Defense Contractor', 'Island x20'], ['Hill Giant', 'Plains x8']);
  H.put('me:Kros, Defense Contractor'); const hg = H.put('op:Hill Giant');
  H.turn('me', {});
  check('upkeep: a shield counter on Hill Giant, tapped, goaded, trample on Hill Giant (not on Kros)', (hg.counters || {}).shield === 1 && hg.tapped && H.kws('op:Hill Giant').includes('trample') && !H.kws('me:Kros, Defense Contractor').includes('trample'), [hg.counters, hg.tapped, H.kws('op:Hill Giant'), H.kws('me:Kros, Defense Contractor')]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Whenever you discard one or more land cards, you may exile one of them from your graveyard" (a204 game 33: Goramou took a milled Stomping Ground)');
row('Goramou the Coral-Taken', () => {
  const H = table(['Goramou the Coral-Taken', 'Stomping Ground', 'Faithless Looting', 'Mountain x20', 'Island x3']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Goramou the Coral-Taken'); H.put('me:Stomping Ground', 'graveyard'); H.put('me:Mountain', 'hand');
  for (let i = 0; i < 2; i++) { const o = g.you.library.find(x => x.def.name === 'Island'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  H.cast('me:Faithless Looting');
  const ex = H.z('me', 'exile');
  check('one of the discarded lands exiled, not the Stomping Ground already there', ex.length === 1 && /^(Mountain|Island)$/.test(ex[0]) && H.z('me', 'graveyard').includes('Stomping Ground'), [ex, H.z('me', 'graveyard')]);
  const name = ex[0];
  H.turn('me', {});
  check('it enters tapped at the next end step', g.bf.some(o => o.def.name === name && o.tapped) && !H.z('me', 'exile').includes(name), [H.bf('me'), H.z('me', 'exile')]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A modal blink triggered twice aims the second at another creature (a204 game 30: Charming Prince doubled by Elesh Norn exiled Sun Titan twice, the second fizzled)');
row('Charming Prince', () => {
  for (const wall of [true, false]) {
    const H = table(['Charming Prince', 'Elesh Norn, Mother of Machines', 'Sun Titan', 'Wall of Omens', 'Doomed Traveler', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Elesh Norn, Mother of Machines'); H.put('me:Sun Titan'); if (wall) H.put('me:Wall of Omens'); H.put('me:Doomed Traveler', 'graveyard');
    const n0 = H.log(/./, 99999).length;
    H.put('me:Charming Prince');
    const log = H.log(/./, 99999).slice(n0);
    check(`Wall of Omens too ${wall}: no fizzle`, !log.some(s => /Charming Prince's trigger fizzles/.test(s)), log);
    if (wall) check('both Sun Titan and Wall of Omens blinked', log.some(s => /exile Sun Titan/.test(s)) && log.some(s => /exile Wall of Omens/.test(s)), log);
  }
});

console.log('An Aura that exiles what it enchants and returns it is a blink of ours, not removal (a202 game 25: Flickerform went on an opponent\'s Trinket Mage)');
row('Flickerform', () => {
  const { H, g } = turn(['Flickerform', 'Hill Giant', 'Plains x20'], ['Wall of Omens', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 3); H.put('me:Hill Giant'); H.put('me:Flickerform', 'hand'); H.put('op:Wall of Omens');
  });
  const ff = g.bf.find(o => o.def.name === 'Flickerform');
  check('Flickerform enchants a creature of ours', !!(ff && ff.attachedTo && (ff.attachedTo.home || g) === g), [ff && ff.attachedTo && ff.attachedTo.def.name, H.bf('me')]);
});

console.log('A graveyard exile of ours spares the card our clone on the stack will copy (a202 game 7: Armored Scrapgorger, tapped to pay for Body Double, exiled its creature card)');
row('Body Double', () => {
  const { H, log } = turn(['Body Double', 'Armored Scrapgorger', 'Island x20', 'Doomed Traveler x5'], ['Craw Wurm', 'Lightning Bolt', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 4); H.put('me:Armored Scrapgorger'); H.put('me:Body Double', 'hand'); H.put('op:Craw Wurm', 'graveyard'); H.put('op:Lightning Bolt', 'graveyard');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));   // (no land drop: the Scrapgorger pays)
  });
  check('Body Double enters as a copy of Craw Wurm', log.some(s => /Body Double enters as a copy of Craw Wurm/.test(s)), log);
  check('the Scrapgorger exiled Lightning Bolt instead', H.z('op', 'exile').includes('Lightning Bolt') && !H.z('op', 'exile').includes('Craw Wurm'), H.z('op', 'exile'));
});

console.log('A tap-for-indestructible ability is not used in our main phase with nothing to answer (a204 game 2: Akiri unattached and tapped each equipped creature, then no attack)');
row('Akiri, Fearless Voyager', () => {
  const { H, log } = turn(['Akiri, Fearless Voyager', 'Bonesplitter', 'Hill Giant', 'Plains x20', 'Doomed Traveler x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 6); H.put('me:Akiri, Fearless Voyager'); H.put('me:Hill Giant'); H.put('me:Bonesplitter');
  });
  check('Akiri\'s ability not activated', !log.some(s => /activate Akiri/.test(s)), log);
  check('both creatures attack', log.some(s => /attack with .*Akiri.*Hill Giant|attack with .*Hill Giant.*Akiri/.test(s)), log);
});

console.log('"Target creature becomes prepared" goes on a creature with a prepare spell (a204 game 9: Hexhaven Dueling Arena aimed at Krile Baldesion, "cannot become prepared")');
row('Hexhaven Dueling Arena', () => {
  const { H, g, log } = turn(['Hexhaven Dueling Arena', 'Joined Researchers // Secret Rendezvous', 'Craw Wurm', 'Island x20', 'Doomed Traveler x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 6); H.put('me:Hexhaven Dueling Arena'); H.put('me:Craw Wurm'); H.put('me:Joined Researchers // Secret Rendezvous');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no "cannot become prepared"', !log.some(s => /cannot become prepared/.test(s)), log);
  check('Joined Researchers becomes prepared', log.some(s => /Joined Researchers \/\/ Secret Rendezvous becomes prepared/.test(s)), log);
});

console.log('"You may pay eight {E}. If you pay, untap … additional combat": no energy paid, no untap and no extra combat (a204 game 23: Lightning Runner, six combats a turn)');
row('Lightning Runner', () => {
  for (const e0 of [0, 6]) {
    const H = table(['Lightning Runner', 'Mountain x20']); const g = H.G('me');
    H.put('me:Lightning Runner'); g.you.pcounters = { energy: e0 };
    H.turn('me', { attack: [['me:Lightning Runner', 'op']] });
    const extra = H.log(/an additional combat phase/, 999).length, cant = H.log(/can't pay 8 energy/, 999).length;
    if (e0 === 0) check('2 energy: no extra combat, no untap', cant >= 1 && extra === 0 && !H.log(/untap Lightning Runner/, 999).length, H.log(/energy|combat|untap/, 20));
    else check('8 energy: paid, one extra combat', H.log(/pays 8 energy/, 999).length >= 1 && extra >= 1 && (g.you.pcounters.energy || 0) < 8, [H.log(/energy|combat|untap/, 20), g.you.pcounters]);
  }
});

console.log('"Exile this spell and four cards named Sphinx\'s Approach from your graveyard. If you do, search …": all or none (a204 game 14: it exiled only itself and searched)');
row("Sphinx's Approach", () => {
  for (const n of [0, 3, 4]) {
    const H = table(["Sphinx's Approach x6", 'Sphinx of the Chimes', 'Island x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    for (let i = 0; i < n; i++) H.put("me:Sphinx's Approach", 'graveyard');
    H.cast("me:Sphinx's Approach");
    const sphinx = H.bf('me').includes('Sphinx of the Chimes'), ex = H.z('me', 'exile').filter(x => x === "Sphinx's Approach").length;
    if (n < 4) check(`${n} in the graveyard: nothing exiled, no search`, !sphinx && ex === 0 && H.z('me', 'graveyard').length === n + 1, [H.bf('me'), H.z('me', 'graveyard'), H.z('me', 'exile')]);
    else check('4 in the graveyard: all five exiled, the Sphinx found', sphinx && ex === 5, [H.bf('me'), H.z('me', 'exile')]);
  }
});

console.log('A team pump until end of turn is not cast before a combat that sends no creature (a202 game 6: Profit // Loss cast, then no attack into bigger blockers)');
row('Profit // Loss', () => {
  for (const walls of [false, true]) {
    const { log } = turn(['Profit // Loss', 'Doomed Traveler', 'Child of Night', 'Plains x20', 'Hill Giant x5'], ['Craw Wurm', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 3); H.put('me:Doomed Traveler'); H.put('me:Child of Night'); H.put('me:Profit // Loss', 'hand');
      if (walls) { H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); }
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Craw Wurm', 'Plains x8']);
    const cast = log.some(s => /cast Profit \/\/ Loss/.test(s)), atk = log.some(s => /attack with/.test(s));
    if (walls) check('a 6/4 behind each opponent: no attack, Profit // Loss kept', !atk && !cast, log);
    else check('open boards: Profit // Loss cast and both attack', cast && atk, log);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
