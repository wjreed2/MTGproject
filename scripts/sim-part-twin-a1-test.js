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

console.log('"Each player may put two +1/+1 counters ... If a player does, creatures that player controls can\'t attack you": the last opponent declines (a208 game 21: Jace took them every upkeep and never attacked Yume for 12 turns)');
row('Orzhov Advokist', () => {
  for (const out of [false, true]) {
    const H = table(['Orzhov Advokist', 'Plains x20'], ['Hill Giant', 'Plains x8']);
    H.put('me:Orzhov Advokist'); H.put('op:Hill Giant');
    if (out) H.t.eliminate(H.G('op2'), 'test');
    H.turn('me', {});
    const pt = H.pt('op:Hill Giant');
    if (out) check('op2 out: op, the last opponent, does not take the counters', pt === '3/3', [pt, H.log(/counters|Advokist/, 6)]);
    else check('op2 in: op takes the counters (another opponent to attack)', pt === '5/5', [pt, H.log(/counters|Advokist/, 6)]);
  }
});

console.log('An untap of all of a kind is not cast with nothing tapped of ours to untap (a208 game 9: Rustler Rampage, "untap all creatures target player controls", on turn three with no creature)');
row('Rustler Rampage', () => {
  const { log } = turn(['Rustler Rampage', 'Dramatic Reversal', 'Plains x20', 'Island x5', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 3); puts(H, 'me', 'Island', 2); H.put('me:Rustler Rampage', 'hand'); H.put('me:Dramatic Reversal', 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('nothing tapped: neither Rustler Rampage nor Dramatic Reversal cast', !log.some(s => /cast (Rustler Rampage|Dramatic Reversal)/.test(s)), log);
  const H = table(['Dramatic Reversal', 'Sol Ring', 'Plains x8']); const g = H.G('me'), E = require('../engine2/sim/effects');
  const dr = H.find('me:Dramatic Reversal'), s = H.put('me:Sol Ring'); s.tapped = true;
  const v = E.estimate(g, [].concat(...(dr.def.statics || []).map(r => r.a.effects || [])), { src: dr, spell: true });
  check('a tapped Sol Ring: Dramatic Reversal is worth something', v > 0, v);
});

console.log('"Redistribute any number of players\' life totals" is not cast while no opponent has more life (a208 game 10: Reverse the Sands for eight at 73, the table\'s highest)');
row('Reverse the Sands', () => {
  for (const opLife of [30, 60]) {
    const { H, g, log } = turn(['Reverse the Sands', 'Plains x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 8); H.put('me:Reverse the Sands', 'hand'); g.you.life = 40; H.G('op').you.life = opLife;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Reverse the Sands/.test(s));
    if (opLife === 30) check('op at 30, me at 40: not cast', !cast, log);
    else check('op at 60: cast, the totals traded', cast && g.you.life === 60 && H.G('op').you.life === 40, [log, H.life()]);
  }
});

console.log('"Untap all creatures that attacked this turn. After this main phase, there is an additional combat phase" is cast after an attack (a212 game 2: Relentless Assault cast before combat, one attack in all)');
row('Relentless Assault', () => {
  const { H, log } = turn(['Relentless Assault', 'Hill Giant', 'Mountain x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 4); H.put('me:Hill Giant'); H.put('me:Relentless Assault', 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const atk = log.filter(s => /attack with .*Hill Giant/.test(s)).length, ci = log.findIndex(s => /cast Relentless Assault/.test(s)), ai = log.findIndex(s => /attack with/.test(s));
  check('cast after the first attack, Hill Giant attacks twice', ci > ai && ai >= 0 && atk === 2, log);
});

console.log('A hideaway land\'s "play the exiled card" is not activated once that card is gone (a212 game 19: Mosswort Bridge, {G} on three turns, "no card exiled with it")');
row('Mosswort Bridge', () => {
  const { log } = turn(['Mosswort Bridge', 'Craw Wurm x7', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 4); const b = H.put('me:Mosswort Bridge'); H.put('me:Craw Wurm'); H.put('me:Craw Wurm');
    b.tapped = false; b.hidden = null; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('Mosswort Bridge not activated', !log.some(s => /activate Mosswort Bridge/.test(s)), log);
});

console.log('"Create a token that\'s a copy of equipped creature … That token gains haste" with nothing equipped gives haste to nothing (a212 game 11: Helm of the Host gave a Thopter of ours haste)');
row('Helm of the Host', () => {
  for (const eq of [false, true]) {
    const H = table(['Helm of the Host', 'Hill Giant', 'Plains x20']); const g = H.G('me');
    const helm = H.put('me:Helm of the Host'); const gi = H.put('me:Hill Giant'); if (!eq) gi.isToken = true;   // (a token of ours: the grant's filter reads "token")
    if (eq) { helm.attachedTo = gi; g.dirty(); }
    H.turn('me', {});
    const L = H.log(/Hill Giant|Helm|copy/, 12);
    if (!eq) check('nothing equipped: no token, Hill Giant not aimed at nor given haste', !L.some(s => /targeting Hill Giant|Hill Giant gains haste/.test(s)) && H.bf('me').filter(n => /Hill Giant/.test(n)).length === 1, [L, H.bf('me')]);
    else check('Hill Giant equipped: a copy made', H.bf('me').filter(n => /Hill Giant/.test(n)).length === 2, [L, H.bf('me')]);
  }
});

console.log('"Target creature attacks that player each combat if able": a creature of another opponent, not one of the player hit (a212 game 8: Silver Surfer aimed at the hit player\'s own Human Soldier)');
row("Silver Surfer, Galactus's Herald", () => {
  const H = table(["Silver Surfer, Galactus's Herald", 'Plains x20'], ['Craw Wurm', 'Plains x8'], ['Hill Giant', 'Plains x8']);
  H.put("me:Silver Surfer, Galactus's Herald"); H.put('op:Craw Wurm'); H.put('op2:Hill Giant');
  H.turn('me', { attack: [["me:Silver Surfer, Galactus's Herald", 'op']] });
  const L = H.log(/Silver Surfer|targeting|attacks|no requirement/, 8), cw = H.ref('op2:Hill Giant').o;
  check('Hill Giant (op2\'s) must attack op, not op\'s bigger Craw Wurm', !!cw && !!cw.attackAt && cw.attackAt.game === H.G('op') && !L.some(s => /no requirement/.test(s)), L);
});

console.log('A creature\'s own +1/+1 counters are not spent on pings in our main phase without a kill (a212 game 12: Walking Ballista X=4 shot itself to death at a player on 24 life)');
row('Walking Ballista', () => {
  for (const opLife of [40, 3]) {
    const { H, log } = turn(['Walking Ballista', 'Plains x20', 'Craw Wurm x5'], ['Craw Wurm', 'Plains x8'], (H, g) => {
      const b = H.find('me:Walking Ballista'); g.move(b, 'battlefield'); b.sick = false; g.addCounter(b, '+1/+1', 4); H.settle(); H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); H.G('op').you.life = opLife;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Craw Wurm', 'Plains x8']);
    const pings = log.filter(s => /activate Walking Ballista/.test(s)).length;
    if (opLife === 40) check('no kill in reach: Walking Ballista keeps its counters', pings === 0 && H.ctr('me:Walking Ballista') === 4, [log, H.ctr('me:Walking Ballista')]);
    else check('op at 3: pinged out', H.G('op').eliminated || H.G('op').you.life <= 0, [log, H.life()]);
  }
});

console.log('"When this enters, return a permanent you control to its owner\'s hand": not cast just to return itself; a tapped Sol Ring goes back ahead of it (a212 game 1: Kor Skyfisher returned itself, twice)');
row('Kor Skyfisher', () => {
  for (const rock of [false, true]) {
    const { H, log } = turn(['Kor Skyfisher', 'Sol Ring', 'Hill Giant', 'Plains x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', rock ? 1 : 3); if (rock) H.put('me:Sol Ring'); else g.move(H.find('me:Sol Ring'), 'exile'); H.put('me:Hill Giant'); H.put('me:Kor Skyfisher', 'hand'); H.put('me:Plains', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Kor Skyfisher/.test(s)), sky = H.bf('me').some(n => /Kor Skyfisher/.test(n));
    if (!rock) check('lands and a Hill Giant, the land drop used: Kor Skyfisher kept in hand', !cast && H.z('me', 'hand').includes('Kor Skyfisher'), log);
    else check('a tapped Sol Ring: Skyfisher stays, Sol Ring returned', cast && sky && H.z('me', 'hand').includes('Sol Ring'), [log, H.bf('me'), H.z('me', 'hand')]);
  }
});

console.log('"Whenever one or more creatures you control deal combat damage to one or more players, draw a card, then discard a card" (a212 game 36: The Destined Thief, "filter" gap 24 times)');
row('The Destined Thief', () => {
  const { H, g, log } = turn(['The Destined Thief', 'Island x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 3); H.put('me:The Destined Thief'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('it attacks; its trigger draws and discards', log.some(s => /attack with The Destined Thief/.test(s)) && log.some(s => /The Destined Thief triggers/.test(s)), log);
  check('no gap (the AI reads the trigger as it weighs the attack)', H.skips().length === 0, H.skips());
});

console.log('"Whenever you cast your second spell each turn": a cast weighed against a draw toll counts the draw its nth makes (a303 game 3: Jori En, Ruin Diver, "filter" gap 95 times)');
row('Jori En, Ruin Diver', () => {
  const H = table(['Jori En, Ruin Diver', 'Lightning Bolt', 'Shock', 'Llanowar Elves', 'Mountain x20']); const g = H.G('me');
  H.t.active = g; for (const x of H.t.games) x.phase = x === g ? 'main1' : 'opp';
  H.put('me:Jori En, Ruin Diver'); for (const n of ['Lightning Bolt', 'Shock', 'Llanowar Elves']) H.put('me:' + n, 'hand');
  const h0 = g.you.hand.length;
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  H.cast('me:Shock', { pool: ['R'], aim: 'player:op', keepTurn: true }); H.settle();
  check('second spell: draws one', g.you.hand.length === h0 - 1, [g.you.hand.length - h0]);
  // the pilot weighing a cast under an opponent's Underworld Dreams reads the same trigger (the gap's source)
  const { H: H2, g: g2, log } = turn(['Jori En, Ruin Diver', 'Lightning Bolt', 'Shock', 'Mountain x20'], ['Underworld Dreams', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 2); H.put('me:Jori En, Ruin Diver'); H.put('me:Lightning Bolt', 'hand'); H.put('me:Shock', 'hand'); H.put('op:Underworld Dreams'); g.you.life = 2;   // (its draw step costs 1)
  });
  check('at 1 life under Underworld Dreams: the second spell (its Jori En draw kills) not cast; alive', g2.you.life > 0 && log.filter(s => /^\[\d\] cast /.test(s)).length <= 1, [log, g2.you.life]);
  check('no gap', H.skips().length === 0 && H2.skips().length === 0, [H.skips(), H2.skips()]);
});

console.log('A spell whose tokens or lands are counted on a board that gives 0 is not cast (a303 game 14: Call the Coppercoats with no opposing creature; game 38: Traverse the Outlands with no creature)');
row('Call the Coppercoats', () => {
  for (const wurm of [false, true]) {
    const { log } = turn(['Call the Coppercoats', 'Plains x20'], ['Craw Wurm', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 4); H.put('me:Call the Coppercoats', 'hand'); if (wurm) H.put('op:Craw Wurm');
    });
    const cast = log.some(s => /cast Call the Coppercoats/.test(s));
    check(`opposing creature ${wurm}: cast ${wurm}`, cast === wurm, log);
  }
});
row('Traverse the Outlands', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Traverse the Outlands', 'Hill Giant', 'Forest x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 5); H.put('me:Traverse the Outlands', 'hand'); if (giant) H.put('me:Hill Giant'); else g.move(H.find('me:Hill Giant'), 'exile');
    });
    const cast = log.some(s => /cast Traverse the Outlands/.test(s));
    check(`a creature of ours ${giant}: cast ${giant}`, cast === giant, log);
  }
});

console.log('"If this land would enter, sacrifice two untapped lands instead" is not played without two untapped lands (a303 game 44: Lotus Vale to the graveyard, then again from it under Icetill Explorer)');
row('Lotus Vale', () => {
  for (const two of [false, true]) {
    const { H, log } = turn(['Lotus Vale', 'Icetill Explorer', 'Forest x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', two ? 2 : 1); H.put('me:Lotus Vale', 'hand'); g.move(H.find('me:Icetill Explorer'), 'exile');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const gy = H.z('me', 'graveyard').includes('Lotus Vale');
    if (!two) check('one Forest: Lotus Vale kept in hand', !gy && H.z('me', 'hand').includes('Lotus Vale'), [log, H.z('me', 'hand')]);
    else check('two untapped Forests: Lotus Vale played, the Forests sacrificed', H.bf('me').some(n => /Lotus Vale/.test(n)), [log, H.bf('me')]);
  }
  const { H, log } = turn(['Lotus Vale', 'Icetill Explorer', 'Forest x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 1); H.put('me:Icetill Explorer'); H.put('me:Lotus Vale', 'graveyard');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('under Icetill Explorer: Lotus Vale not played from the graveyard with one Forest', !log.some(s => /play Lotus Vale/.test(s)), log);
});

console.log('"Create a token that\'s a copy of a card exiled with this artifact" is not activated with no card exiled with it (a303 game 8: Mimic Vat cast and activated for "nothing to copy")');
row('Mimic Vat', () => {
  for (const imp of [false, true]) {
    const { H, log } = turn(['Mimic Vat', 'Hill Giant', 'Plains x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 6); H.put('me:Mimic Vat'); g.move(H.find('me:Hill Giant'), 'exile'); const hg = g.you.exile.find(o => o.def.name === 'Hill Giant'); if (imp) hg.exiledWith = g.bf.find(o => o.def.name === 'Mimic Vat');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(s => /activate Mimic Vat/.test(s));
    check(`a card exiled with it ${imp}: activated ${imp}`, act === imp && !log.some(s => /nothing to copy/.test(s)), log);
  }
});

console.log('A spell whose own draws for us are more than the library is not cast (a303 game 59: Dark Deal with 46 cards in hand and 29 in the library decked The Speed Demon)');
row('Dark Deal', () => {
  for (const big of [false, true]) {
    const { H, g, log } = turn(['Dark Deal', 'Swamp x40', 'Craw Wurm x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Dark Deal', 'hand');
      for (let i = 0; i < 25; i++) H.put('me:Craw Wurm', 'hand');
      const keep = big ? 40 : 14; g.you.library.slice(keep).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Dark Deal/.test(s));
    if (!big) check('14 cards left, 25 in hand: Dark Deal kept, not decked', !cast && !g.eliminated, [log, g.you.library.length]);
    else check('40 cards left: no deck-out (cast or not)', !g.eliminated, log);
  }
});

console.log('An ability that draws or looks at X cards, X a count that is 0 now, is not activated (a303 game 61: Spymaster\'s Vault "connives 0" three times; game 45: Ellyn Harbreeze looked at 0 cards)');
row("Spymaster's Vault", () => {
  // (the commander left in the command zone: cast first, the Vault is the mana left over)
  const play = (me, setup) => { const H = table(me); const g = H.G('me'); g.you.hand.slice().forEach(o => g.move(o, 'library')); setup(H, g);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) }); return H.log(/./, 99999).slice(n0).map(s => s.trim()); };
  const log = play(["Spymaster's Vault", 'Hill Giant', 'Swamp x20', 'Craw Wurm x5'], (H, g) => { puts(H, 'me', 'Swamp', 2); H.put("me:Spymaster's Vault"); H.put('me:Hill Giant'); H.put('me:Craw Wurm', 'hand'); });
  check('no creature died this turn: Spymaster\'s Vault not activated', !log.some(s => /activate Spymaster's Vault|connives 0/.test(s)), log);
  const L2 = play(['Ellyn Harbreeze, Busybody', 'Plains x20', 'Craw Wurm x5'], (H, g) => { puts(H, 'me', 'Plains', 2); H.put('me:Ellyn Harbreeze, Busybody'); H.put('me:Craw Wurm', 'hand'); });
  check('no token created this turn: Ellyn Harbreeze not activated', !L2.some(s => /activate Ellyn Harbreeze/.test(s)), L2);
});

console.log('A targeted pump with no creature it could target is not activated (a303 game 57: Mishra\'s Factory "Target Assembly-Worker creature gets +1/+1" tapped every turn with none out)');
row("Mishra's Factory", () => {
  const { log } = turn(["Mishra's Factory", 'Hill Giant', 'Plains x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 2); H.put("me:Mishra's Factory"); H.put('me:Hill Giant'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no Assembly-Worker creature: the pump not activated', !log.some(s => /activate Mishra's Factory: \{T\}: Target/.test(s)), log);
});

console.log('A search for a card named X is not activated with no X where it searches (a303 game 74: Arachnus Spinner searched for its one Arachnus Web, already out, twice)');
row('Arachnus Spinner', () => {
  for (const web of [false, true]) {
    const { log } = turn(['Arachnus Spinner', 'Arachnus Web', 'Forest x20', 'Craw Wurm x5'], ['Craw Wurm', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 2); H.put('me:Arachnus Spinner'); H.put('op:Craw Wurm');
      if (web) H.put('me:Arachnus Web', 'graveyard'); else g.move(H.find('me:Arachnus Web'), 'exile');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Craw Wurm', 'Plains x8']);
    const act = log.some(s => /activate Arachnus Spinner/.test(s));
    if (!web) check('no Arachnus Web in library or graveyard: not activated', !act, log);
    else check('Arachnus Web in the graveyard: activated', act, log);
  }
});

console.log('"If you haven\'t cast a spell this turn, you may cast that card" is not activated after a spell this turn (a303 game 97: Conduit of Worlds activated the turn it was cast, for nothing)');
row('Conduit of Worlds', () => {
  const { log } = turn(['Conduit of Worlds', 'Hill Giant', 'Forest x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 5); H.put('me:Conduit of Worlds', 'hand'); H.put('me:Hill Giant', 'graveyard');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const cast = log.some(s => /cast Conduit of Worlds/.test(s)), act = log.some(s => /activate Conduit of Worlds/.test(s));
  check('Conduit cast this turn: its ability not activated', cast && !act, log);
});

console.log('A copy of the card exiled with it is not activated when that card is a counterspell and no spell is on the stack (a304 game 6: Isochron Scepter holding An Offer You Can\'t Refuse, "the copy cannot be cast", six times)');
row('Isochron Scepter', () => {
  const { log } = turn(['Isochron Scepter', "An Offer You Can't Refuse", 'Island x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 3); H.put('me:Isochron Scepter'); g.move(H.find("me:An Offer You Can't Refuse"), 'exile');
    const c = g.you.exile.find(o => /An Offer/.test(o.def.name)); c.exiledWith = g.bf.find(o => o.def.name === 'Isochron Scepter');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('a counterspell imprinted, no spell to counter: not activated', !log.some(s => /activate Isochron Scepter|cannot be cast/.test(s)), log);
});

console.log('Soulbond: a paired creature blinked comes back unpaired and its mate\'s soulbond pairs them again (a304 game 43: Eluge blinked by Deadeye Navigator\'s granted ability, the Navigator then blinked itself to pair, five times)');
row('Deadeye Navigator', () => {
  const H = table(['Deadeye Navigator', 'Hill Giant', 'Island x8']); const g = H.G('me');
  H.put('me:Hill Giant'); H.put('me:Deadeye Navigator'); H.settle();
  const nav = g.bf.find(o => o.def.name === 'Deadeye Navigator'), hg = () => g.bf.find(o => o.def.name === 'Hill Giant');
  check('the Navigator enters: paired with Hill Giant', nav.pairedWith === hg() && hg().pairedWith === nav, H.log(/soulbond/, 4));
  g.move(hg(), 'exile'); g.move(g.you.exile.find(o => o.def.name === 'Hill Giant'), 'battlefield'); H.settle();
  const RK = require('../engine2/sim/read/keyword');
  check('Hill Giant blinked: the soulbond trigger pairs them again', H.log(/soulbond: Deadeye Navigator is paired/, 9).length === 2 && RK.pairedMate(nav) === hg(), H.log(/soulbond|paired/, 9));
});

console.log('A token maker is not activated into a deck-out by the draws a granted enters-ability gives its tokens (a304 game 85: Sliver Queen beside Dormant Sliver, library 12, activated until it drew from an empty library)');
row('Sliver Queen', () => {
  const { H, g, log } = turn(['Sliver Queen', 'Dormant Sliver', 'Plains x30', 'Craw Wurm x8'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 12); H.put('me:Sliver Queen'); H.put('me:Dormant Sliver');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.library.slice(7).forEach(o => g.move(o, 'exile'));
  });
  const n = log.filter(s => /activate Sliver Queen/.test(s)).length;
  check('6 cards left: some tokens made, the library not emptied', n >= 1 && g.you.library.length >= 2 && !g.eliminated, [n, g.you.library.length, log.slice(0, 6)]);
});

console.log('"You may discard a card or sacrifice a land. If you do, draw two cards" cast with an empty hand gives up a land (a304 game 3: Highway Robbery declined with five lands out, for nothing)');
row('Highway Robbery', () => {
  const { H, g, log } = turn(['Highway Robbery', 'Mountain x20', 'Craw Wurm x8'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 5); H.put('me:Highway Robbery', 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const cast = log.some(s => /cast Highway Robbery/.test(s));
  check('cast with an empty hand: a Mountain sacrificed, two cards drawn', cast && H.bf('me').filter(n => /Mountain/.test(n)).length === 4 && g.you.hand.length >= 2, [log, H.z('me', 'hand')]);
});

console.log('A spell with "one or two target creatures" is not cast when the only creature has shroud (a304 game 40: Run for Your Life cast twice, its one creature under Lightning Greaves, with no target)');
row('Run for Your Life', () => {
  const { H, g, log } = turn(['Run for Your Life', 'Lightning Greaves', 'Hill Giant', 'Volcanic Island x20', 'Craw Wurm x8'], ['Craw Wurm', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Volcanic Island', 4); H.put('me:Run for Your Life', 'hand'); H.put('me:Lightning Greaves').attachedTo = H.put('me:Hill Giant'); H.put('op:Craw Wurm');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('only a shrouded creature of ours (an opponent\'s Craw Wurm the one legal target): not cast', !log.some(s => /cast Run for Your Life/.test(s)), log);
});

console.log('"{T}: This creature deals 1 damage to itself" with "it deals that much damage to the chosen player" is not activated once that player has left the game (a306 game 83: Stuffy Doll tapped three times after Jace, its chosen player, lost)');
row('Stuffy Doll', () => {
  for (const gone of [false, true]) {
    const { log } = turn(['Stuffy Doll', 'Plains x20', 'Craw Wurm x8'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 3); const d = H.put('me:Stuffy Doll'); H.settle();
      const cp = d.chosenPlayer, cg = cp && (cp.game || cp); if (!cg || cg === g) throw new Error('no opponent chosen: ' + (cg && cg.name));
      if (gone) cg.eliminated = true;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(s => /activate Stuffy Doll/.test(s));
    check(gone ? 'the chosen player has left: not activated' : 'the chosen player in the game: activated', act === !gone, log);
  }
});

console.log('A copy of a copy keeps the first card\'s name for its words (a307 game 54: Gogo as Irma as Kefka, "Whenever Kefka enters or attacks" unread on both)');
row('Gogo, Mysterious Mime', () => {
  const H = table(['Gogo, Mysterious Mime', 'Irma, Part-Time Mutant', 'Kefka, Court Mage // Kefka, Ruler of Ruin', 'Island x20']); const g = H.G('me');
  g.you.command.slice().forEach(o => g.move(o, 'exile'));
  H.put('me:Kefka, Court Mage // Kefka, Ruler of Ruin'); H.put('me:Irma, Part-Time Mutant'); H.settle();
  H.turn('me', {});
  g.move(g.bf.find(o => /^Kefka/.test(o.def.name)), 'exile'); H.put('me:Gogo, Mysterious Mime');
  H.turn('op', {}); H.turn('op2', {});
  const n0 = H.log(/./, 99999).length; H.turn('me', {}); const log = H.log(/./, 99999).slice(n0);
  check('Gogo and Irma, both Kefka by a copy of a copy, attack: their "Whenever Kefka attacks" triggers', log.filter(s => /(Gogo|Irma).* triggers \(attack\)/.test(s)).length === 2 && !H.skips().some(s => /not read/.test(s)), [log.filter(s => /^\[1\]/.test(s)).slice(0, 12), H.skips()]);
});

console.log('"Target opponent gains control of target creature" aimed at an opponent\'s creature gives it to another opponent (a307 game 4: Wrong Turn at Esika\'s Weaver of Harmony, handed back to Esika)');
row('Wrong Turn', () => {
  const { H, log } = turn(['Wrong Turn', 'Island x20', 'Craw Wurm x8'], ['Craw Wurm', 'Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 4); H.put('me:Wrong Turn', 'hand'); H.put('op:Craw Wurm'); H.put('op:Hill Giant');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const cast = log.some(s => /cast Wrong Turn/.test(s));
  check('cast: Craw Wurm (its best) taken from op and given to op2', !cast || (H.bf('op2').includes('Craw Wurm') && !H.bf('op').includes('Craw Wurm')), [log, H.bf('op'), H.bf('op2')]);
  check('cast at all', cast, log);
});

console.log('A spell whose one target is "target token you control" is not cast with no token (a307 game 43: For the Common Good cast for X=1, "nothing to copy")');
row('For the Common Good', () => {
  for (const tok of [false, true]) {
    const H = table(['For the Common Good', 'Hill Giant', 'Forest x20']); const g = H.G('me');
    puts(H, 'me', 'Forest', 4); const sp = H.put('me:For the Common Good', 'hand');
    if (tok) { const o = H.put('me:Hill Giant'); o.isToken = true; }
    check(tok ? 'a token of ours: castable' : 'no token: not castable', !!g.castable(sp, 'hand') === tok);
  }
});

console.log('"Target opponent discards two cards" goes to an opponent holding cards, not the default one with an empty hand (a308 game 53: Heartless Pillage at Ezio\'s empty hand)');
row('Heartless Pillage', () => {
  const { H } = turn(['Heartless Pillage', 'Swamp x20', 'Craw Wurm x5'], ['Hill Giant x5', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 3); H.put('me:Heartless Pillage', 'hand');
    for (const s of ['op', 'op2']) { const h = H.G(s); h.you.hand.slice().forEach(o => h.move(o, 'library')); if (s === 'op2') h.you.library.filter(o => o.def.name === 'Hill Giant').slice(0, 3).forEach(o => h.move(o, 'hand')); }
    H.G('op').you.life = 20; H.G('op2').you.life = 30;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  }, ['Hill Giant x5', 'Plains x8']);
  check('op (least life) has no cards: op2 discards two', H.G('op2').you.hand.length === 1, [H.G('op').you.hand.length, H.G('op2').you.hand.length]);
});

console.log('"Choose three. You may choose the same mode more than once": a mode that puts a land card from hand or graveyard onto the battlefield is not chosen more times than there are such cards (a308 game 87: Riveteers Confluence, modes 3, 3 and 3 with no land card)');
row('Riveteers Confluence', () => {
  for (const gyLand of [false, true]) {
    const { log } = turn(['Riveteers Confluence', 'Swamp x5', 'Mountain x5', 'Forest x5', 'Craw Wurm x5'], ['Hill Giant', 'Plains x8'], (H, g) => {
      for (const l of ['Swamp', 'Swamp', 'Mountain', 'Forest', 'Forest']) H.put('me:' + l); H.put('me:Riveteers Confluence', 'hand'); H.put('op:Hill Giant');
      if (gyLand) H.put('me:Forest', 'graveyard');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const m = log.find(s => /choosing modes/.test(s)) || '', threes = (m.replace(/ of \d+$/, '').match(/\b3\b/g) || []).length;
    check(gyLand ? 'one land card in the graveyard: the land mode once' : 'no land card: the land mode not chosen', !!m && threes === (gyLand ? 1 : 0), log);
  }
});

console.log('"{B}: Return all cards exiled with Asmodeus to their owner\'s hand and you lose that much life" is not activated with nothing exiled with it (a308 game 47: Asmodeus the Archfiend beside K\'rrik, twelve activations paid in life, 22 to 2)');
row('Asmodeus the Archfiend', () => {
  const { g, log } = turn(["Asmodeus the Archfiend", "K'rrik, Son of Yawgmoth", 'Swamp x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 6); H.put('me:Asmodeus the Archfiend', 'hand'); H.put("me:K'rrik, Son of Yawgmoth"); g.you.life = 22;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('cast after the draw, nothing exiled with it: the return not activated', log.some(s => /cast Asmodeus/.test(s)) && !log.some(s => /activate Asmodeus the Archfiend: \{B\}: Return/.test(s)), [g.you.life, log.slice(0, 8)]);
});

console.log('"Untap all creatures you control that attacked this turn … an additional combat phase" waits for a creature of ours to have attacked (a308 game 80: Overpowering Attack cast before combat, its extra combat first and the attackers tapped for the turn\'s own)');
row('Overpowering Attack', () => {
  const { log } = turn(['Overpowering Attack', 'Hill Giant', 'Mountain x20', 'Craw Wurm x5'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 5); H.put('me:Overpowering Attack', 'hand'); H.put('me:Hill Giant');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const ci = log.findIndex(s => /cast Overpowering Attack/.test(s)), ai = log.findIndex(s => /attack with Hill Giant/.test(s));
  check('cast after Hill Giant attacked (not before combat), and Hill Giant attacks twice', ci > ai && ai >= 0 && log.filter(s => /attack with Hill Giant/.test(s)).length === 2, log);
});

console.log('"Untap target creature. Until end of turn, it gains reach, hexproof, and …" is help: not cast at an opponent\'s creature (replay of a307 game 5: Legolas\'s Quick Reflexes on Rocco\'s Ragost; a308 game 46: on Lathril\'s Elvish Archdruid beside two creatures of its own)');
row("Legolas's Quick Reflexes", () => {
  for (const mine of [false, true]) {
    const { H, log } = turn(["Legolas's Quick Reflexes", 'Grizzly Bears', 'Forest x20', 'Craw Wurm x5'], ['Llanowar Elves', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 3); H.put("me:Legolas's Quick Reflexes", 'hand'); H.put('op:Llanowar Elves').tapped = true; if (mine) H.put('me:Grizzly Bears');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Plains x8']);
    const ci = log.findIndex(s => /cast Legolas/.test(s));
    if (mine) check('a creature of ours: aimed at Grizzly Bears, not the opponent\'s tapped Llanowar Elves', ci < 0 || /targeting Grizzly Bears/.test(log[ci + 1] || ''), log);
    else check('no creature of ours: not cast', ci < 0, log);
  }
});

console.log('A choose-one spell whose damage mode has no opponent\'s creature to hit and whose "discard up to two, then draw that many" has nothing to give up is not cast (replay of a307 game 75: Cathartic Pyre on turn 2, nothing discarded, nothing drawn)');
row('Cathartic Pyre', () => {
  for (const foe of [false, true]) {
    const { log } = turn(['Cathartic Pyre', 'Grizzly Bears', 'Mountain x20', 'Craw Wurm x5'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 2); H.put('me:Cathartic Pyre', 'hand'); H.put('me:Grizzly Bears'); if (foe) H.put('op:Hill Giant');
      for (const o of g.you.library.filter(o => o.def.name === 'Mountain').slice(0, 2)) g.move(o, 'hand');
      for (const o of g.you.library.filter(o => o.def.name === 'Craw Wurm').slice(0, 2)) g.move(o, 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const ci = log.findIndex(s => /cast Cathartic Pyre/.test(s));
    if (foe) check('an opponent\'s Hill Giant: cast at it', ci >= 0 && log.some(s => /3 damage to op's Hill Giant/.test(s)), log);
    else check('nothing to hit, nothing to loot away: not cast (Grizzly Bears alive)', ci < 0, log);
  }
});

console.log('"Each player chooses a creature they control. Destroy the rest." is not cast when no opponent has a second creature to lose (replay of a307 game 11: Divine Reckoning with each opponent holding one creature, nothing destroyed)');
row('Divine Reckoning', () => {
  for (const two of [false, true]) {
    const { H, log } = turn(['Divine Reckoning', 'Plains x20', 'Craw Wurm x5'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 4); H.put('me:Divine Reckoning', 'hand'); H.put('op:Hill Giant'); H.put('op2:Craw Wurm'); if (two) { H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op2:Craw Wurm'); }
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Craw Wurm x2', 'Plains x8']);
    const cast = log.some(s => /cast Divine Reckoning/.test(s));
    check(two ? 'opponents with three and two creatures: cast' : 'each opponent with one creature: not cast', cast === two, log);
  }
});

console.log('"Choose five. You may choose the same mode more than once": "Exile target player\'s graveyard" no more times than opponents with a card in theirs (replay of a308 game 84: Unite the Coalition, that mode five times)');
row('Unite the Coalition', () => {
  const H = table(['Unite the Coalition', 'Plains x8'], ['Hill Giant x3', 'Plains x8']); const g = H.G('me');
  H.put('op:Hill Giant', 'graveyard'); H.put('op2:Plains', 'graveyard');
  const sp = H.put('me:Unite the Coalition', 'hand'), e = sp.def.statics.flatMap(r => r.a.effects || []).find(x => x.op === 'modal');
  // (as effects.js hands it over, read/modal.js repeat; the graveyard mode first and the phase-out mode second, both worth nothing
  // here, as every mode was in that game: the required five filled from the first)
  const sub = Object.assign({}, e, { modes: Object.assign({}, e.modes, { options: [e.modes.options[2], e.modes.options[0]], min: 5, max: 5, choose: 5, repeat: true }) });
  const real = makePilot(); const picks = real.chooseModes(g, sub, { src: sp });
  const gy = picks.filter(i => i === 0).length;
  check('two opponents with cards in their graveyards: the graveyard mode at most twice of five', picks.length === 5 && gy <= 2, picks);
});

console.log('An inherited activated ability\'s words name the card it comes from (replay of a308 game 61: Necrotic Ooze with Yes Man\'s "{T}: Target opponent gains control of Yes Man. When they do, you draw two cards", unread three times)');
row('Necrotic Ooze', () => {
  const H = table(['Necrotic Ooze', 'Yes Man, Personal Securitron', 'Swamp x20', 'Craw Wurm x5']); const g = H.G('me');
  puts(H, 'me', 'Swamp', 3); const oo = H.put('me:Necrotic Ooze'); H.put('me:Yes Man, Personal Securitron', 'graveyard'); H.settle();
  const rec = g.grantedAbilities(oo).find(r => r.from && /Yes Man/.test(r.from)), info = rec && g.activatable(oo, rec);
  const h0 = g.you.hand.length; if (info) { g.activate(oo, rec, info); H.settle(); }
  check('activated: an opponent gains control of the Ooze, we draw two, no gap', !!info && !H.bf('me').some(n => /Necrotic Ooze/.test(n)) && H.bf('op').concat(H.bf('op2')).some(n => /Necrotic Ooze/.test(n)) && g.you.hand.length - h0 === 2 && !H.skips().length, [H.bf('op'), H.bf('op2'), g.you.hand.length - h0, H.skips()]);
});

console.log('"At the beginning of your next upkeep, pay {2}{B}. If you don\'t, you lose the game" is not cast when a tapped source that doesn\'t untap is counted toward it (a308 game 59: Slaughter Pact with a Swamp, an Arcane Signet and a tapped Mana Vault: the game lost)');
row('Slaughter Pact', () => {
  const { handCast } = require('../engine2/sim/pilot');
  for (const vault of [true, false]) {
    const H = table(['Slaughter Pact', 'Mana Vault', 'Arcane Signet', 'Swamp x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
    H.put('me:Swamp'); H.put('me:Arcane Signet'); if (vault) H.put('me:Mana Vault').tapped = true; else H.put('me:Swamp');
    const sp = H.put('me:Slaughter Pact', 'hand'); H.put('op:Hill Giant');
    const ok = !!handCast(g, sp);
    check(vault ? 'Swamp, Signet and a tapped Mana Vault: not castable for the AI' : 'two Swamps and a Signet: castable', ok === !vault, ok);
  }
});

console.log('A blink does not take a creature whose own enters-trigger would draw us out of library, its copies by Preston, the Vanisher counted (r2 game 9: Eerie Interlude took Tishana, Voice of Thunder with 20 cards left; Tishana and its Preston copy drew 14 and the game was lost)');
row('Tishana, Voice of Thunder', () => {
  for (const small of [true, false]) {
    const H = table(['Tishana, Voice of Thunder', 'Preston, the Vanisher', 'Eerie Interlude', 'Grizzly Bears', 'Craw Wurm', 'Hill Giant', 'Llanowar Elves', 'Island x60']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'library'));
    g.you.library.filter(o => o.def.isLand).slice(0, 8).forEach(o => g.move(o, 'hand'));   // (Tishana's toughness is our hand size)
    const ti = H.put('me:Tishana, Voice of Thunder'); H.put('me:Preston, the Vanisher'); for (const n of ['Grizzly Bears', 'Craw Wurm', 'Hill Giant', 'Llanowar Elves']) H.put('me:' + n);
    const sp = H.put('me:Eerie Interlude', 'hand');
    if (small) g.you.library.slice(14).forEach(o => g.move(o, 'exile'));
    const real = makePilot(); const picks = real.chooseOwnTargets(g, g.bf.filter(o => g.isCreature(o)), 99, { op: 'exile', src: sp, optional: true });
    check(small ? 'fourteen cards left: Tishana not blinked' : 'a full library: Tishana blinked', picks.includes(ti) === !small, [g.you.library.length, picks.map(o => o.def.name)]);
  }
});

console.log('"You may sacrifice it. If you do, draw cards equal to its power" is declined when the library holds fewer (a308 game 3: Foot Chopper on a 6-power Laelia with 3 cards left: drew from an empty library)');
row('Foot Chopper', () => {
  for (const small of [true, false]) {
    const H = table(['Foot Chopper', 'Craw Wurm', 'Swamp x40']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'library'));
    const w = H.put('me:Craw Wurm'); const fc = H.put('me:Foot Chopper'); fc.attachedTo = w;
    if (small) g.you.library.slice(3).forEach(o => g.move(o, 'exile'));
    H.turn('me', { attack: [['me:Craw Wurm', 'op']] });
    const lost = g.eliminated || !!g.you.lost, gone = !H.bf('me').some(n => /Craw Wurm/.test(n));
    check(small ? 'three cards left: Craw Wurm kept, the game not lost' : 'a full library: sacrificed for six cards', small ? (!gone && !lost) : gone, [g.you.library.length, H.bf('me'), lost, H.log(/Foot Chopper|draws|declines|empty/, 12)]);
  }
});

console.log('"Look at the top X cards of your library. … Put the rest into your graveyard": the AI\'s X leaves ten cards in its library (a308 game 50: Kamahl\'s Druidic Vow X=86 into a library of 47, then drew from an empty one)');
row("Kamahl's Druidic Vow", () => {
  const { handCast } = require('../engine2/sim/pilot');
  const H = table(["Kamahl's Druidic Vow", 'Preston, the Vanisher', 'Forest x60']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Forest', 12); H.put('me:Preston, the Vanisher'); g.you.library.slice(15).forEach(o => g.move(o, 'exile'));
  const sp = H.put("me:Kamahl's Druidic Vow", 'hand'), r = handCast(g, sp);
  check('fifteen cards left and thirteen mana: X at most 5', !!r && r.x <= 5, r && r.x);
});

console.log('A persist creature is not fed to a sacrifice outlet when its enters-removal has no opponent\'s permanent left and must take ours (a308 game 87: Ashnod\'s Altar sacrificed Woodfall Primus 32 times; with the opponents out of noncreature permanents it destroyed our Forests, Sol Ring and The Great Henge, then drew its library out)');
row('Woodfall Primus', () => {
  for (const foe of [true, false]) {
    const { H, log } = turn(['Woodfall Primus', "Ashnod's Altar", 'Forest x20', 'Craw Wurm x5'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 3); H.put("me:Ashnod's Altar"); H.put('me:Woodfall Primus'); if (foe) H.put('op:Plains');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const sacs = log.filter(s => /activate Ashnod's Altar, sacrificing Woodfall Primus/.test(s)).length, ownHit = log.some(s => /destroy (?:Forest|Ashnod's Altar)$/.test(s));
    if (foe) check('an opponent\'s Plains to destroy: fed once at least, the Plains destroyed', sacs >= 1 && log.some(s => /destroy op's Plains|destroy .*'s Plains/.test(s)), log);
    else check('nothing of an opponent\'s to destroy: our Forests and Altar not destroyed', !ownHit, log);
  }
  // (the same loop beside The Great Henge, "Whenever a nontoken creature you control enters, put a +1/+1 counter on it and draw a card": the counter undoes persist's, so it loops; 4 cards left)
  const { H, g, log } = turn(['Woodfall Primus', "Ashnod's Altar", 'The Great Henge', 'Forest x20', 'Craw Wurm x5'], ['Plains x12'], (H, g) => {
    puts(H, 'me', 'Forest', 3); H.put("me:Ashnod's Altar"); H.put('me:The Great Henge'); H.put('me:Woodfall Primus'); puts(H, 'op', 'Plains', 8);
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.library.slice(4).forEach(o => g.move(o, 'exile'));
  });
  check('four cards left and a draw on each return: stops before an empty library', !g.eliminated && g.you.library.length > 0, [g.you.library.length, log.filter(s => /Altar|draws|empty/.test(s)).length]);
});

console.log('"Draw cards equal to the number of cards in your hand" is not cast when the hand outnumbers the library (r3 game 32: Live Long and Prosper beside The Archimandrite and Rhox Faithmender, a life-gain payoff cast first, with 24 other cards in hand and 14 in the library: drew from an empty one)');
row('Live Long and Prosper', () => {
  // (in that game the spell's priority came from a life-gain payoff path that skips the library checks, so the cast gate every
  // main-phase cast passes through is what holds it: pilot freeCastGate, true = held)
  for (const small of [true, false]) {
    const H = table(['Live Long and Prosper', 'The Archimandrite', 'Rhox Faithmender', 'Plains x60', 'Craw Wurm x5']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Plains', 4); puts(H, 'me', 'Island', 4); H.put('me:The Archimandrite'); H.put('me:Rhox Faithmender'); const sp = H.put('me:Live Long and Prosper', 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand).slice(0, 20)) g.move(o, 'hand');
    if (small) g.you.library.slice(14).forEach(o => g.move(o, 'exile'));
    const held = !!makePilot().freeCastGate(g, sp);
    check(small ? 'twenty other cards in hand, fourteen in the library: held' : 'a full library: not held', held === small, [g.you.hand.length, g.you.library.length, held]);
  }
});

console.log('"Whenever you draw a card, you may pay {1}. If you do, … create a Tentacle token" is not paid when our token trigger\'s draw would near an empty library (r5 game 88: Nadir Kraken beside Marneus Calgar, "Whenever one or more tokens you control enter, draw a card": paid draw after draw until the library ran out)');
row('Nadir Kraken', () => {
  for (const small of [true, false]) {
    const H = table(['Nadir Kraken', 'Marneus Calgar', 'Island x60']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 6); H.put('me:Nadir Kraken'); H.put('me:Marneus Calgar');
    if (small) g.you.library.slice(3).forEach(o => g.move(o, 'exile'));
    g.draw(1); H.settle();
    const tents = H.bf('me').filter(n => /Tentacle/.test(n)).length;
    check(small ? 'three cards left: not paid, the game not lost' : 'a full library: paid (Tentacles made)', small ? (!g.eliminated && tents === 0) : tents > 0, [g.you.library.length, tents, !!g.eliminated]);
  }
});

console.log('A sacrifice outlet whose only effect is "Surveil 1", with no death payoff, is not looped on a creature that keeps coming back (r5 game 23: Umbral Collar Zealot fed Lesser Masticore under Mikaeus, the Unhallowed 400 times a turn, 1,600 activations)');
row('Umbral Collar Zealot', () => {
  const { log } = turn(['Umbral Collar Zealot', 'Mikaeus, the Unhallowed', 'Lesser Masticore', 'Swamp x20', 'Craw Wurm x5'], null, (H, g) => {
    puts(H, 'me', 'Swamp', 3); H.put('me:Umbral Collar Zealot'); H.put('me:Mikaeus, the Unhallowed'); H.put('me:Lesser Masticore');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const n = log.filter(s => /activate Umbral Collar Zealot/.test(s)).length;
  check('at most one surveil activation in the turn', n <= 1, n);
});

console.log('A draw spell is held when an opponent\'s "Whenever an opponent casts a spell, that player mills two cards" would leave too few cards for its draw (r6 game 28: Illusion of Choice cast with three cards left under Memory Erosion: the mill went first, the draw found an empty library)');
row('Memory Erosion', () => {
  for (const small of [true, false]) {
    const H = table(['Divination', 'Island x60'], ['Memory Erosion', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 3); H.put('op:Memory Erosion'); const sp = H.put('me:Divination', 'hand');
    if (small) g.you.library.slice(3).forEach(o => g.move(o, 'exile'));
    const held = !!makePilot().freeCastGate(g, sp);
    check(small ? 'three cards left: held' : 'a full library: not held', held === small, [g.you.library.length, held]);
  }
});

console.log('"Target opponent exiles cards from the top of their library until they exile a land card" goes to an opponent with cards in their library (r4 game 34: Umbris, Fear Manifest aimed at an opponent with an empty library twenty times while another held 35 cards)');
row('Umbris, Fear Manifest', () => {
  for (const empty of ['op', 'op2']) {
    const H = table(['Umbris, Fear Manifest', 'Island x60'], ['Hill Giant x3', 'Plains x30'], ['Hill Giant x3', 'Plains x30']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const E = H.G(empty); E.you.library.slice().forEach(o => E.move(o, 'graveyard'));
    const other = H.G(empty === 'op' ? 'op2' : 'op'), x0 = other.you.exile.length;
    H.put('me:Umbris, Fear Manifest'); H.settle();
    check(`${empty}'s library empty: the other opponent exiles`, other.you.exile.length > x0, [empty, other.you.exile.length - x0, H.skips()]);
  }
});

console.log('"Put target creature on the bottom of its owner\'s library. That creature\'s controller reveals …" is not activated with no opponent\'s creature it may target (r7 game 90: Proteus Staff with every opponent\'s creature hexproof: no target taken, "reveal until: whose library" logged)');
row('Proteus Staff', () => {
  for (const hex of [true, false]) {
    const { H, log } = turn(['Proteus Staff', 'Grizzly Bears', 'Island x30', 'Craw Wurm x5'], [hex ? 'Slippery Bogle' : 'Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 4); H.put('me:Proteus Staff'); H.put('me:Grizzly Bears'); H.put(hex ? 'op:Slippery Bogle' : 'op:Hill Giant');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(s => /activate Proteus Staff/.test(s));
    check(hex ? 'only a hexproof opponent\'s creature: not activated, no gap' : 'an opponent\'s Hill Giant: activated at it', hex ? (!act && !H.skips().length) : (act && log.some(s => /targeting op's Hill Giant/.test(s))), [log, H.skips()]);
  }
});

console.log('A creature whose own "deals combat damage to a player, roll a d20. Draw cards equal to the result" could draw the library out stays home (r7 game 51: Ancient Silver Dragon attacked with 13 cards left, rolled 14 and drew from an empty library)');
row('Ancient Silver Dragon', () => {
  for (const small of [true, false]) {
    const { log } = turn(['Ancient Silver Dragon', 'Island x60', 'Craw Wurm x5'], null, (H, g) => {
      H.put('me:Ancient Silver Dragon');
      if (small) g.you.library.slice(13).forEach(o => g.move(o, 'exile'));
    });
    const att = log.some(s => /attack with .*Ancient Silver Dragon/.test(s));
    check(small ? 'thirteen cards left: stays home' : 'a full library: attacks', att === !small, log);
  }
});

console.log('"Choose target creature. When that creature dies this turn, search your library …" is not cast in our own turn with no way to make it die (r8 game 9: Rushed Rebirth cast in a main phase, nothing died, the card wasted)');
row('Rushed Rebirth', () => {
  // (the cast priority the main phase ranks it by: pilot priority, > 0 = cast)
  for (const altar of [false, true]) {
    const H = table(['Rushed Rebirth', 'Craw Wurm', "Ashnod's Altar", 'Forest x20', 'Swamp x5']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Forest', 2); puts(H, 'me', 'Swamp', 1); H.put('me:Craw Wurm'); if (altar) H.put("me:Ashnod's Altar"); const sp = H.put('me:Rushed Rebirth', 'hand');
    const pr = makePilot().priority(g, sp);
    check(altar ? 'with Ashnod\'s Altar to sacrifice to: worth casting' : 'no sacrifice outlet: not worth casting', altar ? pr > 0 : pr <= 0, pr);
  }
});


console.log('"Two target players each draw" with one opponent left draws us a card too: not at a short library (r9 game 64: Gleaming Splendor at a library of four, decked by the monarch draw)');
row('Gleaming Splendor', () => {
  for (const lib of [6, 40]) {
    const { log, g } = turn(['Gleaming Splendor', 'Plains x60'], null, (H, g) => {
      H.t.eliminate(H.G('op2'), 'test');
      puts(H, 'me', 'Plains', 6); H.put('me:Gleaming Splendor');
      while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    });
    const act = log.filter(s => /activate Gleaming Splendor/.test(s)).length;
    check(lib < 20 ? `library ${lib}: not activated` : `library ${lib}: activated`, lib < 20 ? act === 0 : act > 0, [act, g.you.library.length]);
  }
});

console.log('A loyalty ability that reveals our top cards and puts the rest in the graveyard is not used at a library that short (r4 game 31: Dihada, Binder of Wills −3 at a library of four, decked at the next draw)');
row('Dihada, Binder of Wills', () => {
  for (const lib of [5, 40]) {
    const { log, g } = turn(['Dihada, Binder of Wills', 'Plains x60'], null, (H, g) => {
      puts(H, 'me', 'Plains', 3); const d = H.put('me:Dihada, Binder of Wills'); d.counters.loyalty = 4;
      while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    });
    const minus = log.filter(s => /Dihada.*−3:/.test(s)).length;
    if (lib < 20) check(`library ${lib}: −3 not used`, minus === 0 && !g.eliminated, [log.filter(s => /Dihada/.test(s)), g.you.library.length]);
    else check(`library ${lib}: −3 used`, minus > 0, log.filter(s => /Dihada/.test(s)));
  }
});

console.log('Ivy copies a spell onto itself only when the spell is not aimed at a creature its caster does not control (r10 game 52: our Pongify at an opponent\'s Light-Paws, copied onto Ivy and its eight Auras)');
row('Ivy, Gleeful Spellthief', () => {
  const H = table(['Ivy, Gleeful Spellthief', 'Pongify', 'Giant Growth', 'Craw Wurm', 'Forest x10', 'Island x10'], ['Hill Giant', 'Plains x8']);
  const g = H.G('me'); const iv = H.put('me:Ivy, Gleeful Spellthief'), hg = H.put('op:Hill Giant');
  const p0 = g.chars(iv).power;
  H.put('me:Craw Wurm'); H.cast('me:Giant Growth', { aim: 'me:Craw Wurm' });
  check('our Giant Growth on our Craw Wurm: copied onto Ivy (+3/+3)', g.chars(iv).power === p0 + 3, [p0, g.chars(iv).power, H.log(/./, 8)]);
  H.cast('me:Pongify', { aim: 'op:Hill Giant' });
  check('our Pongify at their Hill Giant: not copied onto Ivy', iv.zone === 'battlefield' && hg.zone !== 'battlefield', [iv.zone, hg.zone, H.log(/./, 8)]);
});

console.log('"When you cast a spell this way" is no trigger of every cast the pilot weighs (r10 game 32: The Ruinous Powers logged a filter gap as Be\'lakor\'s enters loss was counted)');
row('The Ruinous Powers', () => {
  const { H } = turn(['The Ruinous Powers', "Be'lakor, the Dark Master", 'Swamp x20', 'Mountain x10'], null, (H, g) => {
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Swamp', 3); H.put('me:The Ruinous Powers'); H.put("me:Be'lakor, the Dark Master", 'hand');
  });
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Choose one: a team pump no attack will use is not the mode taken when another does something (r6 game 54: Thorin\'s Last Stand pumped at 8 life, then no attack)');
row("Thorin's Last Stand", () => {
  const { log, H } = turn(["Thorin's Last Stand", 'Craw Wurm', 'Hill Giant', 'Plains x20', 'Mountain x10'], ['Sol Ring', 'Grizzly Bears', 'Ghalta, Primal Hunger', 'Colossal Dreadmaw', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Plains', 3); H.put('me:Craw Wurm'); H.put('me:Hill Giant');
    H.put('op:Sol Ring'); H.put('op:Grizzly Bears'); for (const n of ['Ghalta, Primal Hunger', 'Colossal Dreadmaw']) H.put('op:' + n).tapped = true;
    g.you.life = 8; H.t.eliminate(H.G('op2'), 'test'); H.put("me:Thorin's Last Stand", 'hand');
  });
  const i = log.findIndex(s => /cast Thorin's Last Stand/.test(s)), atk = log.some(s => /^\[1\] attack with/.test(s));
  check('cast: the pump only with an attack after it', i < 0 || /mode 2 of 2/.test(log[i + 1] || '') || atk, log);
});

console.log('"You may discard your hand. Draw X cards, where X is the number discarded" is declined with more cards in hand than in the library (r11 game 98: Balin, Loremaster discarded 45, decked)');
row('Balin, Loremaster', () => {
  for (const lib of [4, 40]) {
    const { log, g } = turn(['Balin, Loremaster', 'Plains x60', 'Mountain x10'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 4); for (let i = 0; i < 8; i++) H.put('me:Plains', 'hand'); H.put('me:Balin, Loremaster', 'hand');
      while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    });
    const cast = log.some(s => /cast Balin/.test(s)), disc = log.some(s => /discards \d+ cards/.test(s));
    if (lib < 20) check(`library ${lib}, 8 in hand: hand kept`, !disc && !g.eliminated, [cast, log.slice(-6), g.you.library.length]);
    else check(`library ${lib}, 8 in hand: discarded and drew`, !cast || disc, log.slice(-6));
  }
});

console.log('"Choose target card in a graveyard" needs a card there to cast (601.2c) (r11 game 11: Surgical Extraction cast on turn one for 2 life, nothing to target)');
row('Surgical Extraction', () => {
  const H = table(['Surgical Extraction', 'Swamp x20'], ['Sol Ring', 'Plains x8']); const g = H.G('me');
  const sp = H.put('me:Surgical Extraction', 'hand');
  check('every graveyard empty: not castable', !g.castable(sp, 'hand'));
  const a = H.G('op'), r = H.put('op:Sol Ring'); a.move(r, 'graveyard');
  check('Sol Ring in a graveyard: castable', !!g.castable(sp, 'hand'));
});

console.log('"If target player has exactly 10 life" is cast only with an opponent at 10 (r11 game 14: Hidetsugu\'s Second Rite cast with every opponent at 38 or more)');
row("Hidetsugu's Second Rite", () => {
  const H = table(["Hidetsugu's Second Rite", 'Mountain x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Mountain', 4); const sp = H.put("me:Hidetsugu's Second Rite", 'hand');
  H.G('op').you.life = 40; const p40 = makePilot().priority(g, sp);
  H.G('op').you.life = 10; const p10 = makePilot().priority(g, sp);
  check('opponents at 40: not cast; one at 10: cast', p40 <= 0 && p10 > 0, [p40, p10]);
});

console.log('"Remove all counters from up to one target permanent or opponent. The next spell … costs {1} less for each counter removed this way" at an opponent counts the player\'s counters (r12 game 94: Mutated Cultist logged a gap)');
row('Mutated Cultist', () => {
  const H = table(['Mutated Cultist', 'Swamp x20', 'Forest x10']); const g = H.G('me'), a = H.G('op');
  a.you.pcounters = Object.assign(a.you.pcounters || {}, { experience: 2 });
  H.cast('me:Mutated Cultist', { aim: 'player:op' });
  check('op\'s two experience counters removed, no gap', !((a.you.pcounters || {}).experience) && H.skips().length === 0, [a.you.pcounters, H.skips(), H.log(/./, 6)]);
});

console.log('A mode "Return target multicolored permanent card … from your graveyard" needs such a card there (601.2c) (r12 game 71: Obscura Charm cast for it with none, nothing happened)');
row('Obscura Charm', () => {
  const E = require('../engine2/sim/effects');
  const H = table(['Obscura Charm', 'Sol Ring', 'Fleecemane Lion', 'Swamp x20', 'Island x10', 'Plains x5']); const g = H.G('me');
  const sp = H.put('me:Obscura Charm', 'hand'), m = sp.def.statics.flatMap(r => r.a.effects).find(e => e.op === 'modal');
  const sr = H.put('me:Sol Ring'); g.move(sr, 'graveyard');
  const a = E.legalModes(g, m, { src: sp, spell: false, asSpell: true }) || [];
  const fl = H.put('me:Fleecemane Lion'); g.move(fl, 'graveyard');
  const b = E.legalModes(g, m, { src: sp, spell: false, asSpell: true }) || [];
  check('only Sol Ring in the graveyard: the return mode is not legal; Fleecemane Lion there: it is', !a.includes(0) && b.includes(0), [a, b]);
});

console.log('"Change the target of target spell or ability with a single target" needs such a spell or ability on the stack (601.2c) (r12 game 17: Bolt Bend cast at a trigger aimed at two creatures, nothing changed)');
row('Bolt Bend', () => {
  const H = table(['Bolt Bend', 'Craw Wurm', 'Mountain x20'], ['Lightning Bolt', 'Mountain x8']); const g = H.G('me');
  puts(H, 'me', 'Mountain', 4); H.put('me:Craw Wurm'); const sp = H.put('me:Bolt Bend', 'hand');
  check('empty stack: not castable', !g.castable(sp, 'hand'));
  H.t.running = true; H.cast('op:Lightning Bolt', { aim: 'me:Craw Wurm', hold: true, keepTurn: true });
  check('Lightning Bolt at Craw Wurm on the stack: castable', !!g.castable(sp, 'hand'), H.t.stack.map(it => it.obj && it.obj.def.name));
});

console.log('"Return all enchantment cards from your graveyard to the battlefield" is not cast when the draws the returned cards set off as they enter would deck us (r13 game 68: Resurgent Belief returned Eidolon of Blossoms with a dozen more, ten cards left)');
row('Resurgent Belief', () => {
  const pr = [];
  for (const lib of [6, 40]) {
    const H = table(['Resurgent Belief', 'Eidolon of Blossoms', 'Sigil of the Empty Throne', 'Propaganda', 'Plains x60']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Plains', 4);
    for (const n of ['Eidolon of Blossoms', 'Sigil of the Empty Throne', 'Propaganda']) g.move(H.put('me:' + n), 'graveyard');
    while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    pr.push(makePilot().priority(g, H.put('me:Resurgent Belief', 'hand')));
  }
  check('library 6: not cast (Eidolon draws 3 as the three enter); library 40: cast', pr[0] <= 0 && pr[1] > 0, pr);
});

console.log('An escalate spell none of whose modes does anything is not cast; a mode with no legal target counts as none (r14 game 54: Collective Effort cast for "+1/+1 counter on each creature target player controls" with no creature of ours)');
row('Collective Effort', () => {
  const H = table(['Collective Effort', 'Craw Wurm', 'Plains x20'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Plains', 3); H.put('op:Grizzly Bears'); const sp = H.put('me:Collective Effort', 'hand');
  const p0 = makePilot().priority(g, sp); H.put('me:Craw Wurm'); const p1 = makePilot().priority(g, sp);
  check('no creature of ours, no enchantment, no power-4 creature: not cast; with our Craw Wurm: cast', p0 <= 0 && p1 > 0, [p0, p1]);
});

console.log('"Each player … draws" beside our own Notion Thief is every player\'s draws ours (r12 game 98: Whispering Madness, 28 cards each, Umbris drew 56 into a smaller library)');
row('Whispering Madness', () => {
  const gate = [];
  for (const thief of [false, true]) {
    const H = table(['Whispering Madness', 'Notion Thief', 'Island x40', 'Swamp x20'], ['Plains x30']); const g = H.G('me'), a = H.G('op');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 2); puts(H, 'me', 'Swamp', 2); if (thief) H.put('me:Notion Thief');
    for (let i = 0; i < 12; i++) H.put('op:Plains', 'hand');
    while (g.you.library.length > 20) g.move(g.you.library[0], 'exile');
    gate.push(makePilot().freeCastGate(g, H.put('me:Whispering Madness', 'hand')));
  }
  check('12 cards in an opponent\'s hand, a library of 20: cast without Notion Thief, not with it', !gate[0] && gate[1], gate);
});

console.log('An attack trigger that exiles our own top cards counts against the library as the attack is chosen (r15 game 51: two Dragonhawk, Fate\'s Tempest and Kindred Discovery, 43 cards left, decked mid-combat)');
row("Dragonhawk, Fate's Tempest", () => {
  for (const lib of [2, 40]) {
    const { log } = turn(["Dragonhawk, Fate's Tempest", 'Craw Wurm', 'Colossal Dreadmaw', 'Mountain x60'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 3); for (const n of ["Dragonhawk, Fate's Tempest", 'Craw Wurm', 'Colossal Dreadmaw']) H.put('me:' + n);
      while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    });
    const atk = log.find(s => /^\[1\] attack with/.test(s)) || '';
    if (lib < 10) check(`library ${lib}: Dragonhawk stays home (exile 3), the others attack`, !/Dragonhawk/.test(atk) && /Craw Wurm/.test(atk), atk);
    else check(`library ${lib}: Dragonhawk attacks`, /Dragonhawk/.test(atk), atk);
  }
});

console.log('A copy of an opponent\'s legend whose name we control dies to the legend rule: the last choice (r11 game 41: Romana II copied an opponent\'s Belladonna Took beside our own)');
row('Belladonna Took', () => {
  const H = table(['Belladonna Took', 'Plains x20'], ['Belladonna Took', 'Grizzly Bears', 'Plains x8']); const g = H.G('me');
  H.put('me:Belladonna Took'); const b = H.put('op:Belladonna Took'), gb = H.put('op:Grizzly Bears');
  const pick = makePilot().chooseCreatures(g, [b, gb], 1, 'copy', {});
  check('copy: Grizzly Bears over their Belladonna Took', pick.length === 1 && pick[0] === gb, pick.map(o => o.def.name));
});

console.log('A mode that does nothing now is no reason to cast and not the mode taken (r16 game 84: Mob Rule took "power 4 or greater" with none of an opponent\'s that big; game 92: Inscription of Abundance gained 0 life on turn one)');
row('Mob Rule', () => {
  const H = table(['Mob Rule', 'Inscription of Abundance', 'Craw Wurm', 'Mountain x20', 'Forest x10'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Mountain', 6); puts(H, 'me', 'Forest', 3);
  const ia = H.put('me:Inscription of Abundance', 'hand'); const p0 = makePilot().priority(g, ia);
  H.put('me:Craw Wurm'); const mr = H.put('me:Mob Rule', 'hand'); const p1 = makePilot().priority(g, mr);
  H.put('op:Grizzly Bears'); const p2 = makePilot().priority(g, mr);
  const M = mr.def.statics.flatMap(r => r.a.effects).find(e => e.op === 'modal'), modes = makePilot().chooseModes(g, M, { src: mr });
  check('Inscription with no creature anywhere: not cast', p0 <= 0, p0);
  check('Mob Rule with only our Craw Wurm: not cast; with their Grizzly Bears: cast, "power 3 or less"', p1 <= 0 && p2 > 0 && JSON.stringify(modes) === '[1]', [p1, p2, modes]);
});
console.log('A "you may sacrifice another creature. If you do, … draw X cards, where X is that creature\'s power" skips a creature whose power is more than the library (r17 game 62: Disciple of Freyalise sacrificed a 59/59 Arbor Elf, drew from an empty library)');
row('Disciple of Freyalise // Garden of Freyalise', () => {
  for (const lib of [8, 40]) {
    const { log } = turn(['Disciple of Freyalise // Garden of Freyalise', 'Arbor Elf', 'Forest x60'], null, (H, g) => {
      puts(H, 'me', 'Forest', 6); const ae = H.put('me:Arbor Elf'); ae.counters = { '+1/+1': 8 };
      H.put('me:Disciple of Freyalise // Garden of Freyalise', 'hand');
      while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    });
    const sac = log.some(s => /^\[1\] sacrifice Arbor Elf/.test(s)), cast = log.some(s => /cast Disciple of Freyalise/.test(s));
    check(`library ${lib}, a 9/9 Arbor Elf: ${lib < 9 ? 'kept' : 'sacrificed'}`, cast && sac === lib >= 9 && !log.some(s => /empty library/.test(s)), log.filter(s => /Disciple|sacrifice|draws|empty/.test(s)));
  }
});
console.log('A permanent with X in its cost put onto the battlefield without being cast has X of 0 (r18 game 54: Slumbering Trudge put in from the hand, "three minus X" stun counters a counter-amount gap)');
row('Slumbering Trudge', () => {
  const H = table(['Slumbering Trudge', 'Forest x10']); const g = H.G('me');
  const t = H.put('me:Slumbering Trudge');
  check('put onto the battlefield: 3 stun counters, tapped', (t.counters || {}).stun === 3 && !!t.tapped, [t.counters, t.tapped]);
});
console.log('A land that makes itself a creature until end of turn does so once, before combat, with other lands paying, and attacks (a302 game 47 / a303 game 18: Inkmoth Nexus animated twice a turn, after combat, paid by tapping itself, never attacking)');
row('Inkmoth Nexus', () => {
  for (const forests of [2, 0]) {
    const { H, log } = turn(['Inkmoth Nexus', 'Forest x4', 'Hill Giant x20'], ['Plains x8'], (H, g) => { H.put('me:Inkmoth Nexus'); puts(H, 'me', 'Forest', forests); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const acts = log.filter(s => /activate Inkmoth Nexus/.test(s)).length, att = log.some(s => /attack with.*Inkmoth Nexus/.test(s));
    if (forests) check('two Forests: animated once and attacks', acts === 1 && att, [log, H.bf('me'), (H.find('me:Inkmoth Nexus')||{}).tapped]);
    else check('no other land: not animated (it would tap itself to pay)', acts === 0, log);
  }
  { const { log } = turn(['Inkmoth Nexus', 'Forest x4', 'Hill Giant x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Forest', 2); g.you.library.filter(o => o.def.isLand && o.def.name !== 'Inkmoth Nexus').forEach(o => g.move(o, 'exile')); const nx = g.you.library.find(o => o.def.name === 'Inkmoth Nexus'); g.move(nx, 'hand'); });
    check('played this turn: not animated', !log.some(s => /activate Inkmoth Nexus/.test(s)), log); }
});
console.log('A spell\'s damage to each opponent counts the draws our own "Whenever a source you control deals noncombat damage to an opponent, you draw that many cards" makes (a309 game 13: Galazeth Prismari cast Dragon\'s Approach beside Niv-Mizzet, Visionary, 18 cards a cast, decked)');
row("Niv-Mizzet, Visionary", () => {
  for (const lib of [5, 8]) {
    const { H, g, log } = turn(['Niv-Mizzet, Visionary', "Dragon's Approach", 'Mountain x4', 'Hill Giant x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 3); H.put('me:Niv-Mizzet, Visionary'); H.put("me:Dragon's Approach", 'hand');
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    const cast = log.some(s => /cast Dragon's Approach/.test(s));
    check(`${lib} cards left after the draw, two opponents (6 cards): ${lib < 6 ? 'held' : 'cast'}`, cast === lib >= 6 && !g.lost, log.filter(s => /Approach|draws|empty/.test(s)));
  }
});
console.log('"Whenever one or more Dragons you control attack, draw that many cards" counts one card for each Dragon sent against the library (a309 game 77: The Ur-Dragon sent nineteen Dragons with fewer cards left, decked mid-combat)');
row('The Ur-Dragon', () => {
  for (const lib of [3, 10]) {
    const { H, g, log } = turn(['The Ur-Dragon', 'Shivan Dragon x3', 'Mountain x8'], ['Plains x8'], (H, g) => {
      H.put('me:The Ur-Dragon'); puts(H, 'me', 'Shivan Dragon', 3);
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    const a = log.find(s => /attack with/.test(s)) || '', n = a ? a.replace(/^.*attack with /, '').split(', ').reduce((k, x) => k + (/^(\d+)×/.test(x) ? +/^(\d+)×/.exec(x)[1] : 1), 0) : 0;
    if (lib === 3) check('3 cards left: fewer than three Dragons attack, the player still in', !!a && n < 3 && !g.lost, [a, log.filter(s => /draws|empty/.test(s))]);
    else check('10 cards left: all four attack', n === 4, a);
  }
});
console.log('"−X: Search your library for an artifact card with mana value X or less, put it onto the battlefield" is used only with such a card there, at its mana value (a309 game 6: Tezzeret the Seeker −1 four times with none, the last at 1 loyalty)');
row('Tezzeret the Seeker', () => {
  for (const ring of [false, true]) {
    const { H, g, log } = turn(['Tezzeret the Seeker', 'Sol Ring', 'Wurmcoil Engine', 'Hill Giant x20'], ['Plains x8'], (H, g) => {
      const t = H.put('me:Tezzeret the Seeker'); t.counters = Object.assign({}, t.counters, { loyalty: 3 });
      if (!ring) g.move(g.you.library.find(o => o.def.name === 'Sol Ring'), 'exile');
      g.move(g.you.library.find(o => o.def.name === 'Wurmcoil Engine'), 'exile');
    });
    const minus = log.some(s => /Tezzeret the Seeker \(loyalty \d+\): −X/.test(s));
    if (!ring) check('no artifact in the library: the −X is not used', !minus && !log.some(s => /finds nothing/.test(s)), log);
    else check('Sol Ring in the library: −X at 1 finds it', minus && H.bf('me').includes('Sol Ring'), [log, H.bf('me')]);
  }
});
console.log('An edict mode "… with the greatest mana value among creatures and planeswalkers they control" is weighed without a gap (a311 game 53: Riveteers Charm logged a filter gap as its modes were chosen)');
row('Riveteers Charm', () => {
  const H = table(['Riveteers Charm', 'Swamp x10'], ['Hill Giant', 'Savannah Lions', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.put('op:Hill Giant'); H.put('op:Savannah Lions');
  H.cast('me:Riveteers Charm');
  check('the opponent sacrifices Hill Giant, its greatest mana value', !H.bf('op').includes('Hill Giant') && H.bf('op').includes('Savannah Lions'), [H.bf('op'), H.log(/Riveteers|sacrific|exile/, 8)]);
  check('no gap', H.skips().length === 0, H.skips());
});
console.log('A spell that copies our own sweeper is not cast on it: the copy takes nothing more (a311 game 21: Anhelo, the Painter sacrificed for Flare of Duplication to copy its Blasphemous Act)');
row('Flare of Duplication', () => {
  for (const cp of ['Reverberate', 'Flare of Duplication']) {
    const { H, log } = turn(['Blasphemous Act', cp, 'Mountain x20'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 9); H.put('me:Blasphemous Act', 'hand'); H.put('me:' + cp, 'hand'); for (let i = 0; i < 3; i++) H.put('op:Hill Giant');
    }, ['Hill Giant x3', 'Plains x8']);
    check(`${cp}: Blasphemous Act cast, not copied`, log.some(s => /cast Blasphemous Act/.test(s)) && !log.some(s => new RegExp('cast ' + cp).test(s)), log.filter(s => /cast|copy/.test(s)));
  }
});
console.log('A cast trigger on "an instant spell other than the first instant spell that player casts each turn" (or any ordinal of the turn\'s spells) is read on the turn\'s casts, not as filter words (a313 game 84: Ichneumon Druid logged a filter gap; game 95: Jori En, Ruin Diver)');
row('Ichneumon Druid', () => {
  const { H, g, log } = turn(['Shock x2', 'Mountain x10', 'Hill Giant x20'], ['Ichneumon Druid', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 4); H.put('me:Shock', 'hand'); H.put('me:Shock', 'hand'); H.put('op:Ichneumon Druid'); g.you.life = 4;
  });
  const n = log.filter(s => /cast Shock/.test(s)).length;
  check('at 4 life under Ichneumon Druid: one Shock at most, alive', n <= 1 && g.you.life > 0, [n, g.you.life, log.filter(s => /Shock|Ichneumon/.test(s))]);
  check('no gap', H.skips().length === 0, H.skips());
});
console.log('"Untap all lands you control" is cast as a ritual only when the mana it makes again buys a card the mana left could not (a313 game 50: Rude Awakening cast for 5 at 1 life holding a 10-drop it still could not cast)');
row('Rude Awakening', () => {
  for (const lands of [6, 9]) {
    const { H, log } = turn(['Rude Awakening', 'Apex Devastator', 'Forest x12', 'Hill Giant x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', lands); H.put('me:Rude Awakening', 'hand'); H.put('me:Apex Devastator', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const untap = log.some(s => /^\[1\]     untap /.test(s));
    if (lands === 6) check('six Forests: no untap for nothing', !untap, log.filter(s => /cast|untap/.test(s)));
    else check('nine Forests: Rude Awakening is still cast (its untap reaches Apex Devastator)', untap, log);
  }
});
console.log('A draw of "the number of creatures they control of the chosen type" aimed at ourselves counts our commonest creature type against the library (a311 game 38: Tyvar cast Pact of the Serpent with 41 Elves and 22 cards left, decked)');
row('Pact of the Serpent', () => {
  for (const lib of [11, 30]) {
    const { H, g, log } = turn(['Pact of the Serpent', 'Llanowar Elves x12', 'Swamp x8', 'Hill Giant x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); puts(H, 'me', 'Llanowar Elves', 12); H.put('me:Pact of the Serpent', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    const cast = log.some(s => /cast Pact of the Serpent/.test(s));
    check(`twelve Elves, ${lib} cards left: ${lib < 12 ? 'held' : 'cast'}`, cast === lib >= 12 && !g.lost, log.filter(s => /cast|draws|empty/.test(s)));
  }
});
console.log('A prepared creature\'s spell is cast only when it does something now (a315 game 68: Eiganjo Dynastorian\'s Replenish cast for 4 twice a turn with no enchantment card in the graveyard)');
row('Eiganjo Dynastorian // Replenish', () => {
  for (const ench of [false, true]) {
    const { H, log } = turn(['Eiganjo Dynastorian // Replenish', 'Phyrexian Arena', 'Plains x12', 'Hill Giant x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 6); const e = H.put('me:Eiganjo Dynastorian // Replenish'); e.prepared = true; if (ench) H.put('me:Phyrexian Arena', 'graveyard');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Replenish/.test(s));
    if (!ench) check('no enchantment card in the graveyard: Replenish not cast', !cast, log.filter(s => /cast|Replenish/.test(s)));
    else check('Phyrexian Arena in the graveyard: Replenish cast, the Arena returns', cast && H.bf('me').includes('Phyrexian Arena'), [log.filter(s => /cast|Replenish/.test(s)), H.bf('me')]);
  }
});
console.log('A target player\'s loss beside its draw is ours when an opponent\'s graveyard toll adds to it (a315 game 34: Sign in Blood at 4 life into Bloodchief Ascension, out at 0)');
row('Sign in Blood', () => {
  for (const life of [4, 6]) {
    const { g, log } = turn(['Sign in Blood', 'Swamp x20'], ['Bloodchief Ascension', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Sign in Blood', 'hand'); const a = H.put('op:Bloodchief Ascension'); a.counters = { quest: 5 }; g.you.life = life;
    });
    const cast = log.some(s => /cast Sign in Blood/.test(s));
    check(`${life} life: ${life === 4 ? 'held' : 'cast, alive at 2'}`, cast === (life === 6) && !g.eliminated && g.you.life === life - (cast ? 4 : 0), [g.you.life, log.filter(s => /cast|life/.test(s))]);
  }
});
console.log('A target player\'s X loss beside its X draw keeps our life above the graveyard toll it pays after (a313 game 96: Damnable Pact X=9 at 11 life into Bloodchief Ascension, out at 0)');
row('Damnable Pact', () => {
  const { g, log } = turn(['Damnable Pact', 'Swamp x40'], ['Bloodchief Ascension', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 11); H.put('me:Damnable Pact', 'hand'); const a = H.put('op:Bloodchief Ascension'); a.counters = { quest: 5 }; g.you.life = 11;
  });
  const c = log.find(s => /cast Damnable Pact/.test(s)), x = c ? +((/X=(\d+)/.exec(c) || [])[1] || 0) : 0;
  check('11 life: cast for X of 8 or less, alive at the end of the turn', !!c && x >= 1 && x <= 8 && !g.eliminated && g.you.life >= 1, [c, g.you.life]);
});
console.log('"Two target creatures you control that share a creature type" is read: a pair with a type in common (a317 game 68: Secret Tunnel, filter gap 25 times)');
row('Secret Tunnel', () => {
  for (const giants of [1, 2]) {
    const H = table(['Secret Tunnel', 'Llanowar Elves x2', 'Hill Giant x2', 'Swamp x8']); const g = H.G('me');
    H.put('me:Secret Tunnel'); puts(H, 'me', 'Swamp', 5); const cs = [H.put('me:Hill Giant'), H.put('me:Llanowar Elves'), H.put('me:Llanowar Elves')];
    if (giants === 2) cs.push(H.put('me:Hill Giant')); cs.forEach(o => { o.sick = false; });
    const ok = H.activate('me:Secret Tunnel');
    const ub = g.bf.filter(o => g.isCreature(o) && g.hasKw(o, 'unblockable')).map(o => o.def.name);
    check(`two Elves, ${giants} Hill Giant${giants > 1 ? 's' : ''}: two that share a type can't be blocked`, !!ok && ub.length === 2 && ub[0] === ub[1], [ok, ub, H.skips()]);
  }
});
console.log('"You may sacrifice it" of a combat damage trigger\'s own creature is no choice among ours to read (a317 game 5: Gorbag of Minas Morgul, filter gap "it — the Goblin or Orc that dealt the damage")');
row('Gorbag of Minas Morgul', () => {
  const { H, log } = turn(['Gorbag of Minas Morgul', 'Goblin Guide', 'Swamp x20'], ['Plains x8'], (H, g) => {
    H.put('me:Gorbag of Minas Morgul').sick = true; H.put('me:Goblin Guide');
  });
  const gap = H.skips().filter(s => /Gorbag/.test(s));
  check('Goblin Guide deals combat damage: the trigger is asked with no gap', log.some(s => /Gorbag of Minas Morgul triggers/.test(s)) && !gap.length, [gap, log.filter(s => /Gorbag|sacrific/.test(s))]);
});
console.log('Aimed shrinking counters need an opponent\'s creature (a317 game 12: Contagion cast for its alternative cost with only our own creature on the table)');
row('Contagion', () => {
  for (const theirs of [false, true]) {
    const { H, log } = turn(['Contagion', 'Dream Beavers', 'Llanowar Elves', 'Island x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
      H.put('me:Island'); H.put('me:Llanowar Elves'); H.put('me:Contagion', 'hand'); H.put('me:Dream Beavers', 'hand'); if (theirs) H.put('op:Hill Giant');
    });
    const cast = log.some(s => /cast Contagion/.test(s));
    check(theirs ? 'their Hill Giant: cast' : 'no creature of theirs: held', cast === theirs, log.filter(s => /Contagion|Beavers|target/.test(s)));
  }
});
console.log('A counter whose fixed tax the spell\'s caster has the mana for is not spent (a317 game 86: Vodalian Hexcatcher activated five times into Blasphemous Act, {1} paid each time)');
row('Vodalian Hexcatcher', () => {
  for (const open of [0, 2]) {
    const H = table(['Vodalian Hexcatcher', 'Merfolk Looter x3', 'Island x8'], ['Blasphemous Act', 'Mountain x20']); const g = H.G('me');
    H.put('me:Vodalian Hexcatcher'); puts(H, 'me', 'Merfolk Looter', 3); puts(H, 'op', 'Mountain', open);
    H.t.running = true; const sp = H.cast('op:Blasphemous Act', { hold: true, keepTurn: true });
    const r = makePilot().chooseCounter(g, H.t.stack.find(x => x.obj === sp));
    check(`their Blasphemous Act, ${open} Mountains open: ${open ? 'no counter' : 'Hexcatcher counters'}`, open ? !r : !!(r && r.obj.def.name === 'Vodalian Hexcatcher'), r && r.obj && r.obj.def.name);
  }
});
console.log('A repeat for each of a count that counts none now is weighed at nothing (a319 game 28: Blessed Reversal, "You gain 3 life for each creature attacking you", cast in its own main phase)');
row('Blessed Reversal', () => {
  const { log } = turn(['Blessed Reversal', 'Plains x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 3); H.put('op:Hill Giant'); H.put('me:Blessed Reversal', 'hand');
  });
  check('our own turn, nothing attacking us: not cast', !log.some(s => /cast Blessed Reversal/.test(s)), log.filter(s => /cast/.test(s)));
});
console.log('"The number of cards in target player\'s hand" filed with no target of its own counts the targeted player\'s hand (a319 game 68: Tibalt, the Fiend-Blooded\'s \u22124 read as a filter gap 46 times)');
row('Tibalt, the Fiend-Blooded', () => {
  const H = table(['Tibalt, the Fiend-Blooded', 'Mountain x20'], ['Plains x30']); const g = H.G('me'), go = H.G('op');
  const F = require('../engine2/sim/filter'), E = require('../engine2/sim/effects');
  const t = H.put('me:Tibalt, the Fiend-Blooded'); while (go.you.hand.length < 7) go.draw(1); H.G('op2').you.hand.slice().forEach(o => H.G('op2').move(o, 'library'));
  const rec = t.def.loyaltyAbilities[1], q = F.quantity(g, rec.a.effects[0].n, { src: t }, null), v = E.estimate(g, rec.a.effects, { src: t });
  check('before a target is chosen: the fullest opponent hand (7), weighed above 0', q === 7 && v > 0, [q, v]);
  t.counters = { loyalty: 5 }; const r = H.activate('me:Tibalt, the Fiend-Blooded', 1, { loyalty: true, aim: 'op' });
  check('\u22124 at the opponent with seven cards: 7 damage', !!r && go.you.life === 33, [r, go.you.life]);
});
console.log('An ability\'s loss of ours counted now is held when it is our life (a321 game 31: Shepherd of Rot, "Each player loses 1 life for each Zombie on the battlefield", tapped at 2 life with four Zombies)');
row('Shepherd of Rot', () => {
  for (const life of [3, 20]) {
    const { g, log } = turn(['Shepherd of Rot', 'Walking Corpse x2', 'Swamp x20'], ['Walking Corpse', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 2); const s = H.put('me:Shepherd of Rot'); s.sick = false; puts(H, 'me', 'Walking Corpse', 2); H.put('op:Walking Corpse'); g.you.life = life;
    });
    const act = log.some(s => /activate Shepherd of Rot/.test(s));
    check(`${life} life, four Zombies: ${life === 3 ? 'not tapped' : 'tapped'}`, act === (life === 20) && !g.eliminated, [g.you.life, log.filter(s => /Shepherd|life/.test(s))]);
  }
});
console.log('An enters trigger\'s "lose life equal to that card\'s mana value" counts the cheapest card it can return (a321 game 84: Phyrexian Delver cast at 4 life with only mana value 4 creature cards in the graveyard, out at 0)');
row('Phyrexian Delver', () => {
  for (const [life, elves] of [[4, false], [4, true], [9, false]]) {
    const { g, log } = turn(['Phyrexian Delver', 'Corpse Augur', 'Llanowar Elves', 'Swamp x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 5); H.put('me:Corpse Augur', 'graveyard'); if (elves) H.put('me:Llanowar Elves', 'graveyard'); H.put('me:Phyrexian Delver', 'hand'); g.you.life = life;
    });
    const cast = log.some(s => /cast Phyrexian Delver/.test(s));
    check(`${life} life, Corpse Augur${elves ? ' and Llanowar Elves' : ''} in the graveyard: ${cast ? 'cast' : 'held'}`, cast === (life === 9 || elves) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /Delver|return/.test(s))]);
  }
});
console.log('An ability that only searches our library is not activated when no card there fits (a321 game 73: Sliver Overlord taken by Insurrection, "finds nothing")');
row('Sliver Overlord', () => {
  for (const sl of [false, true]) {
    const { log } = turn(['Sliver Overlord', 'Gemhide Sliver', 'Hill Giant x10', 'Plains x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 6); H.put('me:Sliver Overlord'); if (!sl) g.move(H.find('me:Gemhide Sliver'), 'exile');
    });
    const n = log.filter(s => /activate Sliver Overlord: \{3\}: Search/.test(s)).length, none = log.some(s => /finds nothing/.test(s));
    check(sl ? 'one Sliver in the library: searched once' : 'no Sliver in the library: not searched', n === (sl ? 1 : 0) && !none, log.filter(s => /Overlord|finds|search/.test(s)));
  }
});
console.log('A spell\'s fixed damage to us counts as its own loss (a323 game 23: Notion Rain, "Notion Rain deals 2 damage to you", cast at 2 life)');
row('Notion Rain', () => {
  for (const life of [2, 3]) {
    const { g, log } = turn(['Notion Rain', 'Island x10', 'Swamp x10'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 2); puts(H, 'me', 'Swamp', 2); H.put('me:Notion Rain', 'hand'); g.you.life = life;
    });
    const cast = log.some(s => /cast Notion Rain/.test(s));
    check(`${life} life: ${life === 2 ? 'held' : 'cast, alive at 1'}`, cast === (life === 3) && !g.eliminated && g.you.life === (cast ? 1 : life), [g.you.life, log.filter(s => /cast|damage/.test(s))]);
  }
});
console.log('A mana ability\'s fixed life loss counts in what a payment costs (a323 game 51: Cryptolith Fragment, "Add one mana of any color. Each player loses 1 life.", tapped at 1 life for Swiftfoot Boots)');
row('Cryptolith Fragment // Aurora of Emrakul', () => {
  for (const mts of [1, 2]) {
    const { g, log } = turn(['Cryptolith Fragment // Aurora of Emrakul', 'Swiftfoot Boots', 'Mountain x20', 'Hill Giant x10'], ['Plains x8'], (H, g) => {
      H.put('me:Cryptolith Fragment // Aurora of Emrakul').tapped = false; puts(H, 'me', 'Mountain', mts); H.put('me:Swiftfoot Boots', 'hand'); g.you.life = 1;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Swiftfoot Boots/.test(s));
    check(`1 life, ${mts} Mountain${mts > 1 ? 's' : ''}: ${mts > 1 ? 'Boots cast off the Mountains' : 'Boots held'}`, cast === (mts > 1) && !g.eliminated && g.you.life === 1, [g.you.life, log.filter(s => /cast|life/.test(s))]);
  }
});
console.log('Two opponents\' Notion Thieves: each replaces a draw once, the draws they make instead included (614.5) (a325 game 29: the two traded one draw back and forth until the stack overflowed)');
row('Notion Thief', () => {
  const H = table(['Notion Thief', 'Island x20'], ['Notion Thief', 'Island x20']); const g = H.G('me'), go = H.G('op');
  H.put('me:Notion Thief'); H.put('op:Notion Thief');
  const h0 = g.you.hand.length, o0 = go.you.hand.length; let err = null;
  try { go.draw(1); } catch (e) { err = String(e.message || e).slice(0, 80); }
  check('the opponent draws one: our Thief takes it, theirs takes it back, the opponent draws it', !err && go.you.hand.length === o0 + 1 && g.you.hand.length === h0, [err, go.you.hand.length - o0, g.you.hand.length - h0]);
});
console.log('Ad Nauseam\'s first card is taken whatever it is: held when a fifth or more of the library would take our life (a325 game 27: cast at 4 life, Past in Flames revealed, out at 0)');
row('Ad Nauseam', () => {
  for (const life of [4, 30]) {
    const { g, log } = turn(['Ad Nauseam', 'Swamp x20', 'Hill Giant x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 5); H.put('me:Ad Nauseam', 'hand'); g.you.life = life;
    });
    const cast = log.some(s => /cast Ad Nauseam/.test(s));
    check(`${life} life, half the library Hill Giants: ${life === 4 ? 'held' : 'cast'}`, cast === (life === 30) && !g.eliminated, [g.you.life, log.filter(s => /cast|reveal/.test(s))]);
  }
});
console.log('A loyalty ability that deals an opponent its life is taken (a319 game 68: Tibalt, the Fiend-Blooded\'s \u22124 never aimed at an opponent it would kill)');
row('Tibalt, the Fiend-Blooded: lethal \u22124', () => {
  for (const life of [7, 30]) {
    const { H, log } = turn(['Tibalt, the Fiend-Blooded', 'Mountain x20'], ['Plains x30'], (H, g) => {
      const t = H.put('me:Tibalt, the Fiend-Blooded'); t.counters = { loyalty: 5 }; const go = H.G('op'); while (go.you.hand.length < 7) go.draw(1); go.you.life = life;
    });
    const minus = log.some(s => /\u22124: Tibalt deals damage/.test(s)), go = H.G('op');
    check(`the opponent at ${life} life with seven cards: ${life === 7 ? '\u22124, out' : '+1'}`, minus === (life === 7) && (life === 7 ? (go.eliminated || go.you.life <= 0) : go.you.life === 30), [go.you.life, log.filter(s => /Tibalt/.test(s))]);
  }
});
console.log('"The same target attacking creature" / "same target creature" is the step before\'s pick, not a filter gap (a329 games 60 and 64: Guide of Souls and an Aura\'s granted ability)');
row('Guide of Souls', () => {
  const H = table(['Guide of Souls', 'Hill Giant', 'Plains x20']); const g = H.G('me'), F = require('../engine2/sim/filter');
  const gs = H.put('me:Guide of Souls'), hg = H.put('me:Hill Giant');
  const a = F.matches(g, { types: ['creature'], text: 'the same target attacking creature' }, hg, gs), b = F.matches(g, { types: ['creature'], text: 'same target creature' }, hg, gs);
  check('both read, no gap', a && b && !H.skips().some(s => /same target/.test(s)), [a, b, H.skips()]);
});
console.log('"Its controller loses N life" on our own permanent is our loss (a329 game 37: Xantcha, Sleeper Agent, given to us, activated at 1 life)');
row('Xantcha, Sleeper Agent', () => {
  for (const life of [2, 20]) {
    const { H, g, log } = turn(['Swamp x20', 'Hill Giant x10'], ['Xantcha, Sleeper Agent', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); H.G('op').pilot.chooseNamedOpp = (gg, ops) => ops.find(p => p.game === g); H.put('op:Xantcha, Sleeper Agent'); g.you.life = life;
    });
    const act = log.some(s => /activate Xantcha/.test(s));
    check(`ours, ${life} life: ${life === 2 ? 'not activated' : 'activated'}`, H.bf('me').some(n => /Xantcha/.test(n)) && act === (life === 20) && !g.eliminated, [g.you.life, log.filter(s => /Xantcha/.test(s))]);
  }
});
console.log('A creature whose entering sets off our own enters-trigger draw is not cast when the draw tolls take our life (a329 game 31: Umbral Collar Zealot cast at 1 life beside Guardian Project under an opponent\'s Sheoldred, the Apocalypse)');
row('Guardian Project', () => {
  for (const life of [3, 6]) {
    const { g, log } = turn(['Umbral Collar Zealot', 'Guardian Project', 'Swamp x20'], ['Sheoldred, the Apocalypse', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); H.put('me:Guardian Project'); H.put('me:Umbral Collar Zealot', 'hand'); H.put('op:Sheoldred, the Apocalypse'); g.you.life = life;
    });
    const cast = log.some(s => /cast Umbral Collar Zealot/.test(s));
    check(`${life} life: ${cast ? 'cast' : 'held'}`, cast === (life === 6) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /Zealot|draw|life/.test(s)).slice(0, 8)]);
  }
});
console.log('An optional "you may sacrifice … If you do, draw" is not taken when the death and draw tolls take our life, an opponent\'s any-target draw ping counted (a331 game 38: Sephiroth, Fabled SOLDIER at 2 life under a Sephiroth emblem and Orcish Bowmasters)');
row('Sephiroth, Fabled SOLDIER', () => {
  const SE = 'Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel';
  for (const life of [2, 3]) {
    const { g, log } = turn([SE, 'Grizzly Bears', 'Swamp x20', 'Hill Giant x10'], ['Blood Artist', 'Orcish Bowmasters', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); H.put('me:Hill Giant'); g.bf.find(o => o.def.name === 'Hill Giant').isToken = true; H.put('me:' + SE, 'hand');
      H.put('op:Blood Artist'); H.put('op:Orcish Bowmasters'); g.you.life = life;
    });
    const sac = log.some(s => /sacrifice Hill Giant/.test(s));
    check(`${life} life: ${sac ? 'sacrificed' : 'kept'}`, log.some(s => /cast Sephiroth/.test(s)) && sac === (life === 3) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /Sephiroth|sacrifice|Bowmasters|Artist/.test(s)).slice(0, 8)]);
  }
});
console.log('"Whenever you cast a prepared spell" hears the copy a prepared creature casts (a333 game 14: Codie, Ravenous Codex, "filter: prepared spell" gap)');
row('Codie, Ravenous Codex', () => {
  const { H, log } = turn(['Eiganjo Dynastorian // Replenish', 'Codie, Ravenous Codex', 'Phyrexian Arena', 'Savannah Lions', 'Plains x12', 'Hill Giant x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 10); const e = H.put('me:Eiganjo Dynastorian // Replenish'); e.prepared = true; H.put('me:Codie, Ravenous Codex'); H.put('me:Phyrexian Arena', 'graveyard'); H.put('me:Savannah Lions', 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const trig = log.filter(s => /Codie, Ravenous Codex triggers/.test(s)).length;
  check('Replenish cast as a prepared spell and Savannah Lions from hand: Codie copies only Replenish', log.some(s => /cast Replenish/.test(s)) && log.some(s => /cast Savannah Lions/.test(s)) && trig === 1, [trig, log.filter(s => /cast|Replenish|Codie/.test(s)).slice(0, 10)]);
  // the gap came from the cast tolls weighing our own Codie's copy of a permanent spell under a draw toll (pilot castToll → castSubFits)
  const r = turn(['Codie, Ravenous Codex', 'Savannah Lions', 'Plains x20'], ['Sheoldred, the Apocalypse', 'Plains x8'], (H, g) => { puts(H, 'me', 'Plains', 2); H.put('me:Savannah Lions', 'hand'); H.put('me:Codie, Ravenous Codex'); H.put('op:Sheoldred, the Apocalypse'); g.you.life = 9; });
  check('Savannah Lions cast beside our Codie under an opponent\'s Sheoldred: no gap', r.log.some(s => /cast Savannah Lions/.test(s)) && r.H.skips().length === 0, [r.H.skips(), r.log.filter(s => /cast/.test(s))]);
});
console.log('An opponent\'s cast trigger\'s fixed ping at a target opponent counts as a toll of our cast, its "second spell each turn" judged by the cast (a333 game 9: Archfiend of Ifnir cast at 2 life as the second spell into Hearthborn Battler)');
row('Hearthborn Battler', () => {
  for (const life of [2, 3]) {
    const { g, log } = turn(['Grizzly Bears', 'Savannah Lions x2', 'Plains x20', 'Hill Giant x10'], ['Hearthborn Battler', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 4); H.put('me:Savannah Lions', 'hand'); H.put('me:Savannah Lions', 'hand'); H.put('op:Hearthborn Battler'); g.you.life = life;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const n = log.filter(s => /cast Savannah Lions/.test(s)).length;
    check(`${life} life: ${n} Savannah Lions cast`, n === (life === 2 ? 1 : 2) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /cast|Battler/.test(s))]);
  }
});
console.log('Becoming the monarch counts its end-step draw at the draw tolls, a "second card each turn" toll judged by the draws so far (a333 game 28: Queen Marchesa cast at 2 life under Princess Irulan Corrino)');
row('Queen Marchesa', () => {
  for (const life of [2, 3]) {
    const { g, log } = turn(['Grizzly Bears', 'Queen Marchesa', 'Swamp x20', 'Plains', 'Mountain', 'Hill Giant x10'], ['Princess Irulan Corrino', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 2); H.put('me:Plains'); H.put('me:Mountain'); H.put('me:Queen Marchesa', 'hand'); H.put('op:Princess Irulan Corrino'); g.you.life = life;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Queen Marchesa/.test(s));
    check(`${life} life: ${cast ? 'cast' : 'held'}`, cast === (life === 3) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /cast|monarch|Irulan/.test(s))]);
  }
});
console.log('A mode\'s name with a comma before its dash is not read as part of its sacrifice (a337 game 12: Dathon and Picard at El-Adrel, "Shaka, When the Walls Fell — Each opponent sacrifices …")');
row('Dathon and Picard at El-Adrel', () => {
  const H = mk({ me: ['Dathon and Picard at El-Adrel', 'Plains x8'], op: ['Phyrexian Arena', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  for (let i = 0; i < 3; i++) H.put('me:Plains'); H.put('me:Dathon and Picard at El-Adrel', 'hand'); H.put('op:Phyrexian Arena');
  H.cast('me:Dathon and Picard at El-Adrel', { modes: [1] });
  check('the second mode: the opponent sacrifices Phyrexian Arena, no gap', !H.bf('op').includes('Phyrexian Arena') && H.skips().length === 0, [H.bf('op'), H.skips()]);
});
console.log('Omnipresence casts a spell from hand for nothing while its mana value is at most our creature count (a337 game 5: "static condition" gap)');
row('Omnipresence', () => {
  const CR = ['Savannah Lions', 'Hill Giant', 'Doomed Traveler', 'Fleecemane Lion', 'Charming Prince', 'Guide of Souls'];
  for (const n of [5, 6]) {
    const H = table(['Grizzly Bears', 'Omnipresence', 'Craw Wurm', 'Plains x8'].concat(CR)); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Omnipresence'); for (const c of CR.slice(0, n)) H.put('me:' + c); const w = H.put('me:Craw Wurm', 'hand');
    const info = g.castable(w, 'hand');
    check(`${n} creatures, no land: Craw Wurm (mana value 6) ${n === 6 ? 'castable' : 'not castable'}, no gap`, !!info === (n === 6) && H.skips().length === 0, [!!info, H.skips()]);
  }
});
console.log('A flashback cost that sacrifices creatures pays an opponent\'s "that player loses" dies tolls (a339 game 14: Dread Return flashed back at 3 life under Massacre Wurm)');
row('Dread Return', () => {
  const CR = ['Savannah Lions', 'Doomed Traveler', 'Fleecemane Lion'];
  for (const life of [6, 20]) {
    const { g, log } = turn(['Grizzly Bears', 'Dread Return', 'Craw Wurm', 'Plains x8'].concat(CR), ['Massacre Wurm', 'Plains x8'], (H, g) => {
      H.put('op:Massacre Wurm'); H.settle(); for (const c of CR) H.put('me:' + c); H.put('me:Dread Return', 'graveyard'); H.put('me:Craw Wurm', 'graveyard'); g.you.life = life;
    });
    const cast = log.some(s => /cast Dread Return/.test(s));
    check(`${life} life: ${cast ? 'flashed back' : 'held'}`, cast === (life === 20) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /Dread Return|Massacre/.test(s)).slice(0, 6)]);
  }
});
console.log('Sphinx of the Second Sun cast before combat counts its extra beginning phase\'s draw at the draw tolls (a343 game 19: cast in the first main phase at 3 life under Nekusar, the Mindrazer and Spiteful Visions)');
row('Sphinx of the Second Sun', () => {
  for (const life of [4, 6]) {
    const { g, log } = turn(['Grizzly Bears', 'Sphinx of the Second Sun', 'Island x8', 'Hill Giant', 'Craw Wurm', 'Savannah Lions', 'Doomed Traveler', 'Fleecemane Lion'], ['Sheoldred, the Apocalypse', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 6); puts(H, 'me', 'Plains', 2); H.put('me:Sphinx of the Second Sun', 'hand'); H.put('op:Sheoldred, the Apocalypse'); g.you.life = life;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const extra = log.some(s => /additional beginning phase after this phase/.test(s));
    check(`${life} life: Sphinx cast, ${extra ? 'with' : 'without'} the extra beginning phase`, log.some(s => /cast Sphinx of the Second Sun/.test(s)) && extra === (life === 6) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /Sphinx|beginning|Sheoldred/.test(s))]);
  }
});
console.log('A destroy whose target\'s mana value is capped by its controller\'s graveyard has a legal target only within that cap (a339 game 7: Drown in the Loch cast with no fitting creature, its destroy mode fizzled)');
row('Drown in the Loch', () => {
  for (const theirs of [0, 2]) {
    const { H, log } = turn(['Grizzly Bears', 'Drown in the Loch', 'Island x8', 'Hill Giant', 'Craw Wurm', 'Doomed Traveler'], ['Savannah Lions', 'Plains x8', 'Fleecemane Lion', 'Guide of Souls'], (H, g) => {
      puts(H, 'me', 'Island', 2); H.put('me:Swamp'); H.put('me:Drown in the Loch', 'hand'); H.put('op:Fleecemane Lion'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Craw Wurm', 'graveyard');
      for (const c of ['Savannah Lions', 'Guide of Souls'].slice(0, theirs)) H.put('op:' + c, 'graveyard');
    });
    const cast = log.some(s => /cast Drown in the Loch/.test(s));
    check(`opponent's graveyard ${theirs}: ${theirs ? 'cast, Fleecemane Lion destroyed' : 'held'}`, cast === (theirs === 2) && H.bf('op').includes('Fleecemane Lion') === !theirs, [H.bf('op'), log.filter(s => /Drown|target|destroy/.test(s))]);
  }
});
console.log('Drizzt Do\'Urden\'s "if it had power greater than Drizzt\'s power" when Drizzt itself dies (a349 game 10: a "trigger condition" gap as the commander died)');
row("Drizzt Do'Urden", () => {
  const H = table(['Grizzly Bears', "Drizzt Do'Urden", 'Craw Wurm', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const d = H.put("me:Drizzt Do'Urden"); const w = H.put('me:Craw Wurm');
  g.move(w, 'graveyard'); H.settle();
  check('Craw Wurm (6 power) dies: Drizzt (3 power) gets 3 counters', ((d.counters || {})['+1/+1'] || 0) === 3, [d.counters, H.log(/Drizzt/, 6)]);
  g.move(d, 'graveyard'); H.settle();
  check('Drizzt itself dies: no gap', H.skips().length === 0, H.skips());
});
console.log('Vigorous Charge kicked: "Whenever that creature deals combat damage this turn, … you gain life equal to that damage" (a349: a "life amount" gap)');
row('Vigorous Charge', () => {
  for (const kick of [false, true]) {
    const H = table(['Grizzly Bears', 'Vigorous Charge', 'Craw Wurm', 'Plains x8', 'Forest x8', 'Hill Giant']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Forest'); if (kick) H.put('me:Plains'); H.put('me:Craw Wurm'); H.put('me:Vigorous Charge', 'hand'); g.you.life = 20;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.turn('me', { main1: () => { const v = H.find('me:Vigorous Charge'); const info = g.castable(v, 'hand'); info.kicks = kick ? 1 : 0; g.cast(v, info); } });
    check(`${kick ? 'kicked' : 'not kicked'}: Craw Wurm's 6 combat damage ${kick ? 'gains 6 life' : 'gains nothing'}, no gap`, g.you.life === (kick ? 26 : 20) && H.skips().length === 0, [g.you.life, H.skips(), H.log(/Charge|attack/, 6)]);
  }
});
console.log('A "you may put a card from your hand onto the battlefield" passes over one whose enters-trigger loss takes all our life (a351 game 19: Strefan, Maurer Progenitor put Champion of Dusk in at 1 life)');
row('Strefan, Maurer Progenitor', () => {
  for (const life of [2, 3]) {
    const { g, log } = turn(['Grizzly Bears', 'Strefan, Maurer Progenitor', 'Champion of Dusk', 'Swamp x8', 'Hill Giant', 'Craw Wurm', 'Savannah Lions', 'Doomed Traveler'], null, (H, g) => {
      H.put('me:Strefan, Maurer Progenitor'); H.put('me:Champion of Dusk', 'hand');
      for (let i = 0; i < 2; i++) { const t = g.newObj(require('../engine2/sim/cards').tokenDef({ name: 'Blood', types: 'Artifact', predefined: true }), 'battlefield'); t.isToken = true; g.bf.push(t); }
      g.you.life = life;
    });
    const put = log.some(s => /put Champion of Dusk onto the battlefield/.test(s));
    check(`${life} life: Champion of Dusk ${put ? 'put in' : 'kept in hand'}`, put === (life === 3) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /Strefan|Champion|put/.test(s)).slice(0, 8)]);
  }
});
console.log('A cast whose cost reductions leave nothing to pay is a cast with no mana spent (a353 game 24: Surgical Skullbomb for {0} beside Etherium Sculptor at 2 life into Roiling Vortex)');
row('Surgical Skullbomb', () => {
  for (const life of [5, 6]) {
    const { g, log } = turn(['Grizzly Bears', 'Surgical Skullbomb', 'Etherium Sculptor', 'Island x8', 'Hill Giant', 'Craw Wurm'], ['Roiling Vortex', 'Plains x8'], (H, g) => {
      H.put('me:Etherium Sculptor'); H.put('me:Surgical Skullbomb', 'hand'); H.put('op:Roiling Vortex'); g.you.life = life;
    });
    check(`${life} life (1 to the Vortex's upkeep): Skullbomb held`, !log.some(s => /cast Surgical Skullbomb/.test(s)) && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /cast|Vortex/.test(s))]);
  }
});
console.log('"Draw X cards, where X is the greatest power among creatures you controlled as you cast this spell" is weighed by our creatures now (a353 game 36: Lifestream\'s Blessing cast for six with no creature, drew nothing)');
row("Lifestream's Blessing", () => {
  for (const cr of [false, true]) {
    const { log } = turn(['Grizzly Bears', "Lifestream's Blessing", 'Craw Wurm', 'Forest x8', 'Hill Giant', 'Savannah Lions', 'Doomed Traveler'], null, (H, g) => {
      puts(H, 'me', 'Forest', 6); if (cr) H.put('me:Hill Giant'); H.put("me:Lifestream's Blessing", 'hand');
    });
    const cast = log.some(s => /cast Lifestream's Blessing/.test(s));
    check(`${cr ? 'Hill Giant (3 power)' : 'no creature'}: ${cr ? 'cast, draws 3' : 'held'}`, cast === cr && (!cr || log.some(s => /draws 3/.test(s))), log.filter(s => /cast|draws/.test(s)));
  }
});
console.log('"Whenever one or more creature cards are put into your graveyard from anywhere" filed as a dies trigger hears a card from any zone (a355: Robot Domination, a "filter" gap)');
row('Robot Domination', () => {
  const H = table(['Grizzly Bears', 'Robot Domination', 'Craw Wurm', 'Hill Giant', 'Savannah Lions', 'Forest x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Robot Domination'); const w = H.put('me:Craw Wurm'); const hg = H.put('me:Hill Giant', 'hand');
  const l0 = g.you.life; g.move(w, 'graveyard'); H.settle(); g.move(hg, 'graveyard'); H.settle(); g.move(H.find('me:Savannah Lions'), 'graveyard'); H.settle();
  // the gap came from the pilot weighing a sacrifice outlet's draws (sacEngine → dieDraws)
  const r = turn(['Grizzly Bears', 'Robot Domination', "Ashnod's Altar", 'Hill Giant', 'Forest x8'], null, (H2, g2) => { H2.put('me:Robot Domination'); H2.put("me:Ashnod's Altar"); H2.put('me:Hill Giant'); });
  check("beside Ashnod's Altar and Hill Giant: the pilot's turn records no gap", r.H.skips().length === 0, r.H.skips());
  check('a creature dying, one discarded, one milled: three triggers, 3 life lost, three Robot Villains, no gap', l0 - g.you.life === 3 && H.bf('me').filter(n => /Robot Villain/.test(n)).length === 3 && H.skips().length === 0, [l0 - g.you.life, H.bf('me'), H.skips()]);
});
console.log('An edict mode whose words begin at "the greatest power among creatures they control" is the choice, not a filter (a359 game 8: Gix\'s Command, a "filter" gap as its modes were weighed)');
row("Gix's Command", () => {
  const H = table(["Gix's Command", 'Swamp x10'], ['Hill Giant', 'Savannah Lions', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.put('op:Hill Giant'); H.put('op:Savannah Lions');
  H.cast("me:Gix's Command");
  check('modes weighed with no gap', H.skips().length === 0, [H.skips(), H.log(/Gix|mode|sacrific/, 8)]);
});
console.log('An opponent\'s "Whenever an opponent casts a spell, that player draws seven cards" makes our cast pay the draw tolls (a361 game 9: a commander cast at 3 life into Forced Fruition beside Underworld Dreams)');
row('Forced Fruition', () => {
  for (const life of [7, 12]) {
    const { g, log } = turn(['Grizzly Bears', 'Hill Giant', 'Mountain x8', 'Craw Wurm', 'Savannah Lions', 'Doomed Traveler', 'Fleecemane Lion', 'Guide of Souls', 'Charming Prince'], ['Forced Fruition', 'Underworld Dreams', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:Hill Giant', 'hand'); H.put('op:Forced Fruition'); H.put('op:Underworld Dreams'); g.you.life = life;
    });
    const cast = log.some(s => /cast Hill Giant/.test(s));
    check(`${life} life (1 to the draw step, 7 to the seven draws): ${life > 8 ? 'cast' : 'held'}`, cast === life > 8 && !g.eliminated && g.you.life > 0, [g.you.life, log.filter(s => /cast|draws/.test(s))]);
  }
});
console.log('A modal cast trigger\'s still-open mode that drains each opponent weighs on our cast (a363 game 14: Talisman of Hierarchy cast at 1 life into an opponent\'s Gollum, Riddle Master set to even)');
row('Gollum, Riddle Master', () => {
  for (const [life, par, want] of [[2, 'even', false], [5, 'even', true], [2, 'odd', true]]) {
    const { g, log } = turn(['Grizzly Bears', 'Talisman of Hierarchy', 'Plains x8', 'Hill Giant', 'Craw Wurm', 'Savannah Lions'], ['Gollum, Riddle Master', 'Swamp x8'], (H, g) => {
      puts(H, 'me', 'Plains', 2); H.put('me:Talisman of Hierarchy', 'hand'); const go = H.put('op:Gollum, Riddle Master'); go.chosenParity = par; g.you.life = life;
    });
    const cast = log.some(s => /cast Talisman of Hierarchy/.test(s));
    check(`${life} life, Gollum set to ${par}: Talisman ${want ? 'cast' : 'held'}`, cast === want && g.you.life > 0, [g.you.life, log.filter(s => /cast|Gollum|life/.test(s))]);
  }
});
console.log('A pump past combat that the mana on hand cannot carry to the power its reflexive trigger waits for is not activated (a365 game 24: Inferno of the Star Mounts pumped from 9 to 15 after combat)');
row('Inferno of the Star Mounts', () => {
  for (const [lands, want] of [[6, false], [10, true]]) {
    // (the lands untapped again after combat, as Sword of Feast and Famine did: the pilot's second main phase only)
    const H = table(['Inferno of the Star Mounts', 'Mountain x12', 'Hill Giant'], ['Craw Wurm', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const f = H.put('me:Inferno of the Star Mounts'); g.addCounter(f, '+1/+1', 4); puts(H, 'me', 'Mountain', lands);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => {}, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), n = log.filter(s => /activate Inferno/.test(s)).length;
    check(`${lands} Mountains (power 10), second main phase: ${want ? 'pumped to 20, its trigger' : 'not pumped'}`, want ? n >= 10 && log.some(s => /Inferno of the Star Mounts triggers/.test(s)) : n === 0, [n, log.filter(s => /attack|triggers/.test(s)).slice(0, 4)]);
  }
});
console.log('A creature whose death our own dies triggers make cost all our life is the last one sacrificed (a371 game 15: Dreadfeast Demon\'s end-step sacrifice gave up a Zombie at 1 life beside our Undead Augur)');
row('Undead Augur', () => {
  for (const life of [1, 5]) {
    const { g, log } = turn(['Dreadfeast Demon', 'Undead Augur', 'Diregraf Ghoul', 'Hill Giant', 'Swamp x8'], null, (H, g) => {
      H.put('me:Dreadfeast Demon'); H.put('me:Undead Augur'); H.put('me:Diregraf Ghoul'); H.put('me:Hill Giant'); g.you.life = life;
    });
    const gave = (log.find(s => /^\[1\] sacrifice /.test(s)) || '').replace(/^\[1\] sacrifice /, '');
    check(`${life} life: ${life === 1 ? 'Hill Giant sacrificed, alive' : 'Diregraf Ghoul sacrificed'}`, life === 1 ? gave === 'Hill Giant' && !g.eliminated && g.you.life > 0 : gave === 'Diregraf Ghoul', [gave, g.you.life, log.filter(s => /sacrifice|Augur|Dreadfeast/.test(s))]);
  }
});
console.log('"Target opponent sacrifices a nontoken artifact" goes to an opponent who has one (a377 game 14: Rootcast Apprenticeship chose that mode three times at an opponent with no artifact)');
row('Rootcast Apprenticeship', () => {
  const H = table(['Rootcast Apprenticeship', 'Forest x10'], ['Hill Giant', 'Craw Wurm', 'Plains x8'], ['Etherium Sculptor', 'Breya, Etherium Shaper', 'Sol Ring', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.put('op2:Etherium Sculptor'); H.put('op2:Breya, Etherium Shaper'); H.put('op2:Sol Ring'); H.put('op:Craw Wurm'); H.put('op:Hill Giant');
  H.cast('me:Rootcast Apprenticeship', { modes: [3, 3, 3] });
  check('the artifact player sacrifices three nontoken artifacts, the Thopters stay', H.bf('op2').filter(n => n !== 'Thopter' && !/Plains/.test(n)).length === 0 && H.bf('op2').filter(n => n === 'Thopter').length === 2, [H.bf('op2'), H.bf('op')]);
});
console.log('"a nonland card chosen by you" is a nonland card, chosen by the caster (a379 game 20: Aggressive Negotiations, a "filter" gap)');
row('Aggressive Negotiations', () => {
  const H = table(['Hill Giant', 'Aggressive Negotiations', 'Swamp x10'], ['Craw Wurm', 'Sol Ring', 'Plains x8']); const o = H.G('op');
  o.you.hand.slice().forEach(x => o.move(x, 'library'));
  H.put('op:Craw Wurm', 'hand'); H.put('op:Plains', 'hand'); H.put('me:Hill Giant');
  H.cast('me:Aggressive Negotiations');
  check('Craw Wurm exiled from their hand, the Plains kept, no gap', o.you.exile.some(x => x.def.name === 'Craw Wurm') && o.you.hand.some(x => x.def.name === 'Plains') && H.skips().length === 0, [o.you.hand.map(x => x.def.name), H.skips()]);
});
console.log('A search of our library under a lock we cannot pay to ignore does nothing: not cast, not activated (a381 game 20: Final Parting and Oriq Loremage under an opponent\'s Ashiok, Dream Render)');
row('Ashiok, Dream Render', () => {
  for (const ash of [true, false]) {
    const { log } = turn(['Oriq Loremage', 'Final Parting', 'Swamp x10', 'Hill Giant', 'Craw Wurm'], ['Ashiok, Dream Render', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 5); H.put('me:Oriq Loremage'); H.put('me:Final Parting', 'hand'); if (ash) H.put('op:Ashiok, Dream Render');
    });
    const used = log.filter(s => /cast Final Parting|activate Oriq Loremage/.test(s)).length;
    check(`${ash ? 'under Ashiok: neither used' : 'no Ashiok: both used'}`, ash ? used === 0 : used === 2, log.filter(s => /cast|activate|search/.test(s)));
  }
});
console.log('A converge spell cast with no mana spent draws nothing: not cast for free (a404 game 100: Painful Truths cast free from hand under Yusri, Fortune\'s Flame)');
row('Painful Truths', () => {
  for (const omni of [true, false]) {
    const { log } = turn(['Grizzly Bears', 'Painful Truths', 'Omnipresence', 'Island x4', 'Swamp x4', 'Hill Giant', 'Savannah Lions', 'Craw Wurm'], null, (H, g) => {
      puts(H, 'me', 'Island', 2); puts(H, 'me', 'Swamp', 1); H.put('me:Hill Giant'); H.put('me:Savannah Lions'); H.put('me:Craw Wurm'); if (omni) H.put('me:Omnipresence'); H.put('me:Painful Truths', 'hand');
    });
    const cast = log.find(s => /cast Painful Truths/.test(s)) || '';
    check(`${omni ? 'under Omnipresence (free): not cast free' : 'three lands: cast for 3, draws'}`, omni ? !/for 0/.test(cast) : /for 3/.test(cast) && log.some(s => /draws 2/.test(s)), log.filter(s => /cast|draws/.test(s)));
  }
});
console.log('Selenia\'s Curse is ours, attached to the target opponent, and doubles the life that player loses (a404 game 33: the token was made under the opponent with its rule an unbuilt "token ability" gap)');
row('Selenia, the Cursed Heart', () => {
  const H = table(['Selenia, the Cursed Heart', 'Swamp x10'], ['Hill Giant', 'Plains x8']); const g = H.G('me'), o = H.G('op');
  const s = H.put('me:Selenia, the Cursed Heart'); g.move(s, 'graveyard'); H.settle();
  const cur = g.bf.find(x => /Selenia's Curse/.test(x.def.name));
  const l0 = o.you.life; o.loseLife(3); const m0 = g.you.life; g.loseLife(3);
  check('the Curse on our battlefield enchanting op; op loses 6 of 3, we lose 3; no gap', !!cur && cur.enchantsPlayer === o && l0 - o.you.life === 6 && m0 - g.you.life === 3 && H.skips().length === 0, [H.bf('me'), H.bf('op'), l0 - o.you.life, H.skips()]);
});
console.log('"assimilate target creature card from an opponent\'s graveyard" filed as its reminder\'s three steps is one assimilate (a387: Borg Queen, Perfection Manifest, a "change_type not read" gap)');
row('Borg Queen, Perfection Manifest', () => {
  const H = table(['Borg Queen, Perfection Manifest', 'Island x10'], ['Hill Giant', 'Plains x8']); const g = H.G('me'), o = H.G('op');
  o.move(H.find('op:Hill Giant'), 'graveyard');
  H.put('me:Borg Queen, Perfection Manifest'); H.settle();
  const x = g.bf.find(y => y.def.name === 'Hill Giant');
  check('Hill Giant ours, a 6/4 artifact (3/3, the counter, the Queen\'s +2/+0), no gap', !!x && g.chars(x).power === 6 && g.chars(x).toughness === 4 && H.skips().length === 0, [H.bf('me'), x && g.chars(x).power, H.skips()]);
});
console.log('A modal double-faced card\'s back face is judged at the cast tolls as the card itself (a391 game 14: Harnfel, Horn of Bounty cast at 2 life into an opponent\'s Kambal, Consul of Allocation)');
row('Birgi, God of Storytelling // Harnfel, Horn of Bounty', () => {
  for (const life of [2, 9]) {
    const { log } = turn(['Grizzly Bears', 'Birgi, God of Storytelling // Harnfel, Horn of Bounty', 'Mountain x10', 'Hill Giant'], ['Kambal, Consul of Allocation', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 7); H.put('me:Birgi, God of Storytelling // Harnfel, Horn of Bounty', 'hand'); H.put('op:Kambal, Consul of Allocation'); g.you.life = life;
      // (only the back face may be cast here: the front's cast is taken away, so the pilot weighs Harnfel)
      const c0 = g.castable.bind(g); g.castable = (o, m, ...r) => o && o.def && /^Birgi/.test(o.def.name) && m !== 'back' ? null : c0(o, m, ...r);
    });
    const cast = log.some(s => /cast Harnfel/.test(s));
    check(`${life} life (2 to Kambal): Harnfel ${life > 2 ? 'cast' : 'held'}`, cast === (life > 2), log.filter(s => /cast|Kambal/.test(s)));
  }
});
console.log('An opponent\'s cast-trigger damage counted as it resolves ("equal to its power") is weighed after their damage doublers (a399 game 3: The One Ring cast at 2 life into Gleeful Arsonist, 1 power, doubled by Trance Kuja)');
row('Gleeful Arsonist', () => {
  for (const life of [3, 9]) {
    const { g, log } = turn(['Grizzly Bears', 'The One Ring', 'Mountain x10', 'Hill Giant'], ['Gleeful Arsonist', 'Fiery Emancipation', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:The One Ring', 'hand'); H.put('op:Gleeful Arsonist'); H.put('op:Fiery Emancipation'); g.you.life = life;
    });
    const cast = log.some(s => /cast The One Ring/.test(s));
    check(`${life} life (1 power, tripled): The One Ring ${life > 3 ? 'cast' : 'held'}`, cast === (life > 3) && g.you.life > 0, [g.you.life, log.filter(s => /cast|Arsonist|damage/.test(s))]);
  }
});
console.log('A modal spell whose other modes do nothing now is a ritual: its mana mode is cast only for what it buys (a503 game 4: Konstrari Charm cast for {C}{C}{C} on turn 3 with nothing to cast)');
row('Konstrari Charm', () => {
  const { log } = turn(['Grizzly Bears', 'Konstrari Charm', 'Forest x10', 'Mountain x5'], null, (H, g) => {
    H.put('me:Forest'); H.put('me:Forest'); H.put('me:Mountain'); H.put('me:Konstrari Charm', 'hand');
  });
  check('no flier, no creature, nothing to buy: not cast', !log.some(s => /cast Konstrari Charm/.test(s)), log.filter(s => /cast|play/.test(s)));
});
console.log('While the creatures attacking us would deal all our life, a removal goes at one of them first (a509 game 1: Green Slime\'s destroy aimed at Traxos while U.S.S. Enterprise-D attacked us for lethal)');
row('Green Slime', () => {
  for (const life of [3, 20]) {
    const H = table(['Grizzly Bears', 'Swamp x10'], ['Craw Wurm', 'Hill Giant', 'Plains x8']); const g = H.G('me'), o = H.G('op');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const w = H.put('op:Craw Wurm'), hg = H.put('op:Hill Giant'); hg.attacking = true; o.attackPlan = new Map([[hg, { game: g }]]); g.you.life = life;
    const pick = g.pilot.chooseEnemyTargets(g, [w, hg], 1, 'destroy')[0];
    check(`${life} life, Hill Giant (3) attacking us: ${life <= 3 ? 'Hill Giant' : 'Craw Wurm'} destroyed`, pick === (life <= 3 ? hg : w), pick && pick.def.name);
  }
});
console.log('A search of our library for a kind of card it holds none of finds nothing: not cast (a511 game 4: Steelshaper\'s Gift with no Equipment left in the library)');
row("Steelshaper's Gift", () => {
  for (const eq of [false, true]) {
    const { log } = turn(['Grizzly Bears', "Steelshaper's Gift", 'Bonesplitter', 'Plains x10', 'Hill Giant'], null, (H, g) => {
      puts(H, 'me', 'Plains', 3); H.put("me:Steelshaper's Gift", 'hand'); if (!eq) H.put('me:Bonesplitter', 'graveyard');
    });
    const cast = log.some(s => /cast Steelshaper's Gift/.test(s));
    check(`${eq ? 'Bonesplitter in the library: cast, finds it' : 'no Equipment in the library: not cast'}`, cast === eq, log.filter(s => /cast|search/.test(s)));
  }
});
console.log('A card exiled when no mana was spent to cast it is not cast for nothing (a517 game 33: Primeval Spawn cast for 0, exiled instead of entering)');
row('Primeval Spawn', () => {
  const H = table(['Grizzly Bears', 'Primeval Spawn', 'Forest x10', 'Hill Giant']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const ps = H.put('me:Primeval Spawn', 'hand'), hg = H.put('me:Hill Giant', 'hand');
  check('a free cast of it is held, of Hill Giant not', g.pilot.freeCastGate(g, ps) === true && !g.pilot.freeCastGate(g, hg), [g.pilot.freeCastGate(g, ps), g.pilot.freeCastGate(g, hg)]);
});
console.log('"Exile the top card of your library: put X +1/+1 counters, where X is the exiled card\'s mana value" counts the card the cost exiled (a523 game 6: Phyrexian Devourer stayed 1/1 through 20 activations)');
row('Phyrexian Devourer', () => {
  const H = table(['Phyrexian Devourer', 'Hill Giant', 'Swamp x8']); const g = H.G('me');
  const pd = H.put('me:Phyrexian Devourer'); pd.sick = false;
  const lib = g.you.library, hg = lib.find(o => o.def.name === 'Hill Giant'); lib.splice(lib.indexOf(hg), 1); lib.unshift(hg);
  const ok = H.activate('me:Phyrexian Devourer');
  check('Hill Giant exiled (mana value 4): four +1/+1 counters', !!ok && hg.zone === 'exile' && (pd.counters || {})['+1/+1'] === 4, [ok, hg.zone, pd.counters, H.skips()]);
});
console.log('"Exchange target opponent\'s life total with this creature\'s toughness" names the opponent with the most life, not the one at the least (a523 game 6: Tree of Perdition at toughness 33 took an opponent at 8 up to 33)');
row('Tree of Perdition', () => {
  const { H, g } = turn(['Tree of Perdition', 'Swamp x12'], ['Plains x8'], (H, g) => { for (let i = 0; i < 4; i++) H.put('me:Swamp'); const o = H.put('me:Tree of Perdition'); o.setT = 33; o.sick = false; g.dirty(); H.G('op').you.life = 8; H.G('op2').you.life = 39; });
  check('the opponent at 39 goes to 33, the one at 8 stays', H.G('op').you.life === 8 && H.G('op2').you.life === 33, [H.G('op').you.life, H.G('op2').you.life]);
});
console.log('A return of the cards exiled with Asmodeus counts the life its {B} is paid with through K\'rrik (a525 game 20: at 6 life, paid 2, then lost 6 for the cards)');
row('Asmodeus the Archfiend, life paid', () => {
  for (const life of [6, 20]) {
    const H = table(['Asmodeus the Archfiend', "K'rrik, Son of Yawgmoth", 'Swamp x12']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const a = H.put('me:Asmodeus the Archfiend'); H.put("me:K'rrik, Son of Yawgmoth");
    for (let i = 0; i < 4; i++) { const c = g.you.library.find(o => o.def.name === 'Swamp'); g.move(c, 'exile'); c.exiledWith = a; c.faceDown = true; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'library')); real.mainPhase(g); }, main2: () => {} });   // (main1 only: no lifelink from combat, no land drop)
    const act = H.log(/./, 99999).slice(n0).some(s => /activate Asmodeus the Archfiend: \{B\}/.test(s));
    check(`four under it at ${life} life, {B} paid with 2 life: ${life === 6 ? 'held' : 'returned'}`, life === 6 ? !act : act, [g.you.life, act]);
  }
});
console.log('A land is not played at 2 life or less into an opponent\'s Polluted Bonds, "that player loses 2 life and you gain 2 life" (a531 game 20: a Forest played at 1 life, dead)');
row('Polluted Bonds', () => {
  for (const life of [1, 10]) {
    const { H, g, log } = turn(['Grizzly Bears', 'Forest x12'], ['Polluted Bonds', 'Plains x8'], (H, g) => { H.put('op:Polluted Bonds'); H.put('me:Forest', 'hand'); g.you.life = life; });
    const played = log.some(s => /play Forest/.test(s));
    check(`at ${life} life: ${life === 1 ? 'held' : 'played'}`, life === 1 ? !played && g.you.life === 1 : played, [g.you.life, played]);
  }
});
console.log('An overloaded spell at 2 life meets an opponent\'s Spellshock, "2 damage to that player", like any other cast (a533 game 29: Cyclonic Rift overloaded at 2 life, dead)');
row('Cyclonic Rift', () => {
  for (const life of [2, 10]) {
    const { H, g, log } = turn(['Cyclonic Rift', 'Island x12'], ['Spellshock', 'Hill Giant', 'Craw Wurm', 'Air Elemental', 'Grizzly Bears', 'Plains x8'], (H, g) => { for (let i = 0; i < 7; i++) H.put('me:Island'); for (const n of ['Spellshock', 'Hill Giant', 'Craw Wurm', 'Air Elemental', 'Grizzly Bears']) H.put('op:' + n); H.put('me:Cyclonic Rift', 'hand'); g.you.life = life; });
    const cast = log.some(s => /cast Cyclonic Rift/.test(s));
    check(`at ${life} life: ${life === 2 ? 'held' : 'cast'}`, life === 2 ? !cast && g.you.life === 2 : cast, [g.you.life, log.filter(s => /Cyclonic/.test(s))]);
  }
});
console.log('A land drop into an opponent\'s Zo-Zu the Punisher counts that opponent\'s Torbran, Thane of Red Fell (a539 game 25: a land played at 4 life, Zo-Zu\'s 2 made 4, dead)');
row('Zo-Zu the Punisher', () => {
  for (const life of [4, 10]) {
    const { H, g, log } = turn(['Grizzly Bears', 'Forest x12'], ['Zo-Zu the Punisher', 'Torbran, Thane of Red Fell', 'Mountain x8'], (H, g) => { H.put('op:Zo-Zu the Punisher'); H.put('op:Torbran, Thane of Red Fell'); H.put('me:Forest', 'hand'); g.you.life = life; });
    const played = log.some(s => /play Forest/.test(s));
    check(`at ${life} life: ${life === 4 ? 'held' : 'played'}`, life === 4 ? !played && g.you.life === 4 : played && g.you.life === 6, [g.you.life, played]);
  }
});
console.log('A creature whose enters trigger must destroy an opponent\'s creature counts that opponent\'s dies drains (a541 game 9: Big Game Hunter at 1 life beside Funeral Room, dead)');
row('Big Game Hunter', () => {
  for (const [drain, life] of [['Zulaport Cutthroat', 1], ['Funeral Room // Awakening Hall', 1], ['Zulaport Cutthroat', 10]]) {
    const { H, g, log } = turn(['Big Game Hunter', 'Swamp x12'], [drain, 'Craw Wurm', 'Plains x8'], (H, g) => { for (let i = 0; i < 4; i++) H.put('me:Swamp'); H.put('op:' + drain); H.put('op:Craw Wurm'); H.put('me:Big Game Hunter', 'hand'); g.you.life = life; });
    const cast = log.some(s => /cast Big Game Hunter/.test(s));
    check(`${drain} at ${life} life: ${life === 1 ? 'held' : 'cast'}`, life === 1 ? !cast && g.you.life === 1 : cast && H.bf('op').every(n => !/Craw Wurm/.test(n)), [g.you.life, cast]);
  }
});
console.log('"Draw a card, then you lose life equal to the number of cards in your hand" counts the damage its mana takes (a551 game 6: Castle Locthwain at 5 life, three cards in hand and Talisman of Indulgence\'s 1, dead)');
row('Castle Locthwain', () => {
  for (const life of [5, 9]) {
    const H = table(['Hill Giant', 'Castle Locthwain', 'Talisman of Indulgence', 'Mind Stone', 'Craw Wurm', 'Air Elemental', 'Colossal Dreadmaw', 'Swamp x12']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of ['Castle Locthwain', 'Talisman of Indulgence', 'Mind Stone', 'Swamp']) H.put('me:' + n);
    for (const n of ['Craw Wurm', 'Air Elemental', 'Colossal Dreadmaw']) H.put('me:' + n, 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; g.you.hand.filter(o => o.def.isLand || !['Craw Wurm', 'Air Elemental', 'Colossal Dreadmaw'].includes(o.def.name)).forEach(o => g.move(o, 'library')); real.mainPhase(g); }, main2: () => {} });
    const act = H.log(/./, 99999).slice(n0).some(s => /activate Castle Locthwain/.test(s));
    check(`three in hand at ${life} life: ${life === 5 ? 'held' : 'activated'}`, life === 5 ? !act && g.you.life === 5 : act, [g.you.life, act]);
  }
});
console.log('"Choose target opponent. Whenever a creature you control deals combat damage to that player this turn" names an opponent who can be targeted (a553 game 2: Great Train Heist aimed at an opponent under The One Ring\'s protection, fizzled)');
row('Great Train Heist', () => {
  const H = table(['Grizzly Bears', 'Great Train Heist', 'Mountain x12']); const g = H.G('me');
  for (let i = 0; i < 4; i++) H.put('me:Mountain');
  H.G('op').you.protected = true; H.G('op').you.life = 10;
  g.pilot.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e); return { picks: [2], cost: { generic: cs[2].generic, pips: cs[2].pips.slice() } }; };
  const n0 = H.log(/./, 99999).length;
  const ok = H.cast('me:Great Train Heist');
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('the protected opponent passed over: aimed at the other, not fizzled', !!ok && log.some(s => /targeting op2$/.test(s)) && !log.some(s => /fizzles/.test(s)), log);
});
console.log('"Deals damage to each player equal to the number of lands they control" counts our own lands against our life (a559 game 15: Acidic Soil at 4 life with five lands, dead)');
row('Acidic Soil', () => {
  for (const life of [4, 10]) {
    const { H, g, log } = turn(['Grizzly Bears', 'Acidic Soil', 'Mountain x12'], ['Plains x8'], (H, g) => { for (let i = 0; i < 5; i++) H.put('me:Mountain'); for (let i = 0; i < 6; i++) { H.put('op:Plains'); H.put('op2:Plains'); } H.put('me:Acidic Soil', 'hand'); g.you.life = life; });
    const cast = log.some(s => /cast Acidic Soil/.test(s));
    check(`five lands at ${life} life: ${life === 4 ? 'held' : 'cast'}`, life === 4 ? !cast && g.you.life === 4 : cast, [g.you.life, cast]);
  }
});
console.log('"{0}: This creature gets -1/-0 and gains swampwalk until end of turn" is not activated again once it has swampwalk (a563 game 9: Viscid Lemures activated twenty times a turn, to -1 power)');
row('Viscid Lemures', () => {
  const { H, g, log } = turn(['Viscid Lemures', 'Swamp x12'], ['Swamp x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Viscid Lemures').sick = false; for (let i = 0; i < 3; i++) H.put('op:Swamp'); });
  const n = log.filter(s => /activate Viscid Lemures/.test(s)).length;
  check('activated at most once', n <= 1, [n, log.filter(s => /Viscid/.test(s)).slice(0, 6)]);
});
console.log('"Two target players each draw a card" counts our own draw\'s toll (a575 game 2: Gleaming Splendor at 1 life under an opponent\'s Orcish Bowmasters, dead)');
row('Gleaming Splendor', () => {
  for (const life of [1, 10]) {
    const H = table(['Hill Giant', 'Gleaming Splendor', 'Plains x12'], ['Orcish Bowmasters', 'Swamp x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Gleaming Splendor'); for (let i = 0; i < 3; i++) H.put('me:Plains'); H.put('op:Orcish Bowmasters');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; g.you.hand.forEach(o => g.move(o, 'library')); real.mainPhase(g); }, main2: () => {} });
    const act = H.log(/./, 99999).slice(n0).some(s => /activate Gleaming Splendor/.test(s));
    check(`at ${life} life: ${life === 1 ? 'held' : 'activated'}`, life === 1 ? !act && g.you.life === 1 : act, [g.you.life, act]);
  }
});
console.log('A land drop whose own landfall makes us discard pays an opponent\'s discard gain turned drain (a583 game 4: Flubs, the Fool\'s land at 2 life under Sangromancer and Enduring Tenacity, dead)');
row('Flubs, the Fool', () => {
  for (const life of [2, 10]) {
    const { H, g, log } = turn(['Hill Giant', 'Flubs, the Fool', 'Craw Wurm', 'Forest x12'], ['Sangromancer', 'Enduring Tenacity', 'Swamp x8'], (H, g) => {
      H.put('me:Flubs, the Fool'); H.put('me:Forest'); H.put('op:Sangromancer'); H.put('op:Enduring Tenacity'); H.put('me:Forest', 'hand'); H.put('me:Craw Wurm', 'hand'); g.you.life = life; });
    const played = log.some(s => /play Forest/.test(s));
    check(`at ${life} life: ${life === 2 ? 'held' : 'played'}`, life === 2 ? !played && g.you.life === 2 : played, [g.you.life, played]);
  }
});
console.log('A search-and-cast activation that cast nothing is not taken again that turn (a591 game 19: Sunforger re-equipped and activated 33 times, its searches finding only instants the AI holds back)');
row('Sunforger', () => {
  const { H, g, log } = turn(['Hill Giant', 'Sunforger', "Angel's Grace", 'Mountain x8', 'Plains x8'], ['Plains x8'], (H, g) => {
    for (let i = 0; i < 5; i++) { H.put('me:Mountain'); H.put('me:Plains'); } const c = H.put('me:Hill Giant'); c.sick = false; H.put('me:Sunforger').attachedTo = c; g.dirty(); });
  const n = log.filter(s => /activate Sunforger: \{R\}\{W\}/.test(s)).length;
  check('the search-and-cast taken at most once', n <= 1, [n, log.filter(s => /Sunforger|Angel/.test(s)).slice(0, 8)]);
});
console.log('An unearth counts its own "enters from a graveyard" life loss (a593 game 25: Triarch Praetorian unearthed at 1 life, "you draw two cards and you lose 2 life", dead)');
row('Triarch Praetorian', () => {
  for (const life of [1, 10]) {
    const { H, g, log } = turn(['Hill Giant', 'Triarch Praetorian', 'Swamp x12'], ['Plains x8'], (H, g) => { for (let i = 0; i < 6; i++) H.put('me:Swamp'); H.put('me:Triarch Praetorian', 'graveyard'); g.you.life = life; });
    const un = log.some(s => /unearth of Triarch Praetorian/.test(s));
    check(`at ${life} life: ${life === 1 ? 'held' : 'unearthed'}`, life === 1 ? !un && g.you.life === 1 : un, [g.you.life, un]);
  }
});
console.log('Spoils of the Vault names a card in our own library, not an opponent\'s (a597 game 23: it named an opponent\'s commander, revealed the whole library, 40 to -51)');
row('Spoils of the Vault', () => {
  const H = table(['Hill Giant', 'Spoils of the Vault', 'Craw Wurm', 'Swamp x12'], ['Air Elemental', 'Plains x8']); const g = H.G('me');
  H.put('me:Swamp'); H.put('op:Air Elemental');
  { const L = g.you.library; for (const nm of ['Craw Wurm', 'Hill Giant']) { const o = L.find(x => x.def.name === nm); if (o) { L.splice(L.indexOf(o), 1); L.splice(3, 0, o); } } }   // (near the top: the harness library is not shuffled)
  const real = makePilot(); g.pilot.chooseCardName = real.chooseCardName;
  const n0 = H.log(/./, 99999).length;
  H.cast('me:Spoils of the Vault');
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), nm = (log.find(s => /chooses the name/.test(s)) || '').replace(/^.*chooses the name /, '');
  check('a name from our own library, life not gone', !!nm && g.you.library.concat(g.you.hand, g.you.exile, g.you.graveyard, g.bf).some(o => o.def.name === nm && (o.home || g) === g) && g.you.life > 20, [nm, g.you.life]);
});
console.log('A search of our library pays an opponent\'s River Song, "put a +1/+1 counter on River Song. Then River Song deals damage to that player equal to its power" (a603 game 31: Hithlain Rope\'s land search at 3 life, 5 damage, dead)');
row('River Song', () => {
  for (const life of [3, 20]) {
    const { H, g, log } = turn(['Hill Giant', 'Hithlain Rope', 'Swamp x12'], ['River Song', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Hithlain Rope'); const rs = H.put('op:River Song'); g.addCounter(rs, '+1/+1', 2); g.you.hand.forEach(o => g.move(o, 'library')); g.you.life = life; });
    const act = log.some(s => /activate Hithlain Rope: \{1\}, \{T\}: Search/.test(s));
    check(`at ${life} life: ${life === 3 ? 'held' : 'searched'}`, life === 3 ? !act && g.you.life === 3 : act, [g.you.life, act]);
  }
});
console.log('A removal spell whose every target asks a ward life payment counts it with the cast tolls (a605 game 5: Pongify at 3 life on Valgavoth, "Ward—Pay 2 life", into Gleeful Arsonist, dead; here Spellshock)');
row('Pongify', () => {
  for (const life of [3, 10]) {
    const { H, g, log } = turn(['Hill Giant', 'Pongify', 'Island x12'], ['Valgavoth, Harrower of Souls', 'Spellshock', 'Swamp x8'], (H, g) => { H.put('me:Island'); H.put('op:Valgavoth, Harrower of Souls'); H.put('op:Spellshock'); H.put('me:Pongify', 'hand'); g.you.life = life; });
    const cast = log.some(s => /cast Pongify/.test(s));
    check(`at ${life} life: ${life === 3 ? 'held' : 'cast'}`, life === 3 ? !cast && g.you.life === 3 : cast, [g.you.life, log.filter(s => /Pongify|ward|life/.test(s)).slice(0, 5)]);
  }
});
console.log('A creature given "Cumulative upkeep {1}" by an opponent\'s enchantment is paid for by its controller, or sacrificed (a615 game 37: Wolfir Silverheart and Ohran Frostfang under Breath of Dreams took age counters and stayed, unpaid)');
row('Breath of Dreams', () => {
  for (const lands of [3, 0]) {
    const { g, log } = turn(['Hill Giant', 'Grizzly Bears', 'Forest x12'], ['Breath of Dreams', 'Island x8'], (H, g) => { for (let i = 0; i < lands; i++) H.put('me:Forest'); const b = H.put('me:Grizzly Bears'); b.sick = false; b.counters = { age: 1 }; H.put('op:Breath of Dreams'); });
    const bears = g.bf.find(o => o.def.name === 'Grizzly Bears');
    check(`${lands} lands: ${lands ? 'pays {2}, kept' : 'sacrificed'}`, lands ? !!bears && log.some(s => /pays \{2\}/.test(s)) : !bears && log.some(s => /sacrifice Grizzly Bears/.test(s)), [lands, !!bears, log.slice(0, 6)]);
  }
});
console.log('A spell that only puts a graveyard card on top of a library is cast once a turn (a617 game 18: Noxious Revival escaped ten times off Underworld Breach in one turn, 20 life paid)');
row('Noxious Revival', () => {
  const { g, log } = turn(['Hill Giant', 'Noxious Revival', 'Underworld Breach', 'Lightning Bolt', 'Grizzly Bears', 'Craw Wurm', 'Forest x20'], ['Plains x8'], (H, g) => {
    for (let i = 0; i < 4; i++) H.put('me:Forest'); H.put('me:Underworld Breach'); H.put('me:Noxious Revival', 'graveyard'); for (let i = 0; i < 12; i++) H.put('me:Forest', 'graveyard');
    H.put('me:Lightning Bolt', 'graveyard'); H.put('me:Grizzly Bears', 'graveyard'); H.put('me:Craw Wurm', 'graveyard'); });
  const n = log.filter(s => /cast Noxious Revival/.test(s)).length;
  check('cast at most once', n <= 1, [n, g.you.life]);
});
console.log('"Target creature an opponent controls deals damage equal to its power to that player": the opponent who controls it takes it (a621 game 91: Dong Zhou, the Tyrant\'s target dealt its 6 to Dong Zhou\'s own controller at 3 life, dead)');
row('Dong Zhou, the Tyrant', () => {
  const H = table(['Hill Giant', 'Dong Zhou, the Tyrant', 'Mountain x8'], ['Craw Wurm', 'Island x8']);
  const w = H.put('op:Craw Wurm'); H.cast('me:Dong Zhou, the Tyrant', { aim: w });
  check('Craw Wurm deals 6 to its controller, none to us', H.G('op').you.life === 34 && H.G('me').you.life === 40, H.life());
});
console.log('A cycling from the hand counts what its cost does to us: the lands it taps under an opponent\'s Manabarbs (a621 game 66: Ziatora\'s Proving Ground cycled for {3} at 1 life, dead)');
row("Ziatora's Proving Ground", () => {
  for (const life of [1, 10]) {
    const H = table(['Hill Giant', "Ziatora's Proving Ground", 'Mountain x12'], ['Manabarbs', 'Island x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 6; i++) H.put('me:Mountain'); H.put('op:Manabarbs'); H.put("me:Ziatora's Proving Ground", 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; g.you.landsPlayed = 9; real.mainPhase(g); }, main2: () => {} });
    const cyc = H.log(/./, 99999).slice(n0).some(s => /discard Ziatora's Proving Ground/.test(s));
    check(`at ${life} life: ${life === 1 ? 'kept' : 'cycled'}`, life === 1 ? !cyc && g.you.life === 1 : cyc, [life, g.you.life, cyc]);
  }
});
console.log('"Whenever one or more cards are put into exile from your graveyard, put that many +1/+1 counters" counts the cards exiled together (a623 game 42: Rakshasa Vizier after The Mimeoplasm exiled two, a "counter amount: that many" gap)');
row('Rakshasa Vizier', () => {
  const H = table(['Hill Giant', 'Rakshasa Vizier', 'Swamp x8']); const g = H.G('me');
  const v = H.put('me:Rakshasa Vizier'); const cs = [0, 1, 2].map(() => H.put('me:Swamp', 'graveyard'));
  for (const o of cs) g.move(o, 'exile'); H.settle();
  check('three +1/+1 counters, no gap', ((v.counters || {})['+1/+1'] || 0) === 3 && H.skips().length === 0, [v.counters, H.skips()]);
});
console.log('A prepared creature\'s spell is held by the cast gates (a406 game 100: Arc of Fortune cast off a prepared Variable Chaser at 2 life into an opponent\'s Spellshock, dead)');
row('Variable Chaser // Arc of Fortune', () => {
  for (const life of [2, 10]) {
    const H = table(['Hill Giant', 'Variable Chaser // Arc of Fortune', 'Island x12'], ['Spellshock', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 6; i++) H.put('me:Island'); const v = H.put('me:Variable Chaser // Arc of Fortune'); v.prepared = true; v.sick = false; H.put('op:Spellshock');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; real.mainPhase(g); }, main2: () => {} });
    const cast = H.log(/./, 99999).slice(n0).some(s => /cast Arc of Fortune/.test(s));
    check(`at ${life} life: ${life === 2 ? 'held' : 'cast'}`, life === 2 ? !cast && g.you.life === 2 : cast, [life, g.you.life, cast]);
  }
});
console.log('"Deals X damage to target opponent and half X damage, rounded up, to you" counts the half X it deals us (a629 game 64: Eternal Flame with ten Mountains at 2 life, 5 to its caster, dead)');
row('Eternal Flame', () => {
  for (const life of [2, 20]) {
    const { g, log } = turn(['Hill Giant', 'Eternal Flame', 'Mountain x20'], ['Plains x8'], (H, g) => { for (let i = 0; i < 6; i++) H.put('me:Mountain'); H.put('me:Eternal Flame', 'hand'); g.you.life = life; });
    const cast = log.some(s => /cast Eternal Flame/.test(s));
    check(`at ${life} life: ${life === 2 ? 'held' : 'cast'}`, life === 2 ? !cast && g.you.life === 2 : cast, [life, g.you.life, cast]);
  }
});
console.log('What cascade hits is not cast into a free-cast toll that takes our life (a631 game 71: Boltwave cascaded at 3 life into an opponent\'s Roiling Vortex, 5 damage, dead)');
row('Roiling Vortex', () => {
  for (const life of [3, 20]) {
    const H = table(['Hill Giant', 'Bloodbraid Elf', 'Lightning Bolt', 'Mountain x12', 'Forest x6'], ['Roiling Vortex', 'Plains x8']); const g = H.G('me');
    H.put('op:Roiling Vortex'); const b = g.you.library.find(o => o.def.name === 'Lightning Bolt'); g.you.library.splice(g.you.library.indexOf(b), 1); g.you.library.unshift(b);
    g.you.life = life; H.cast('me:Bloodbraid Elf');
    const bolt = H.log(/./, 99999).some(s => /cast Lightning Bolt/.test(s));
    check(`at ${life} life: Lightning Bolt ${life === 3 ? 'not cast' : 'cast'}`, life === 3 ? !bolt && g.you.life === 3 : bolt, [life, g.you.life, H.log(/Bolt|cascade/, 6)]);
  }
});
console.log('A land\'s tapped-for-mana damage to us counts our own damage doublers (a641 game 21: Darksteel Plate equipped at 4 life under its own Manabarbs beside its own Furnace of Rath, two lands at 2 each, dead)');
row('Furnace of Rath', () => {
  for (const life of [4, 20]) {
    const H = table(['Hill Giant', 'Darksteel Plate', 'Manabarbs', 'Furnace of Rath', 'Mountain x12'], ['Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 4; i++) H.put('me:Mountain'); H.put('me:Manabarbs'); H.put('me:Furnace of Rath'); H.put('me:Darksteel Plate'); const c = H.put('me:Hill Giant'); c.sick = false;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; real.mainPhase(g); }, main2: () => {} });
    const eq = H.log(/./, 99999).slice(n0).some(s => /activate Darksteel Plate/.test(s));
    check(`at ${life} life: ${life === 4 ? 'not equipped' : 'equipped'}`, life === 4 ? !eq && g.you.life === 4 : eq, [life, g.you.life, eq]);
  }
});
console.log('A spell whose cast trigger of ours draws pays the draw\'s toll (a649 game 6: Invigorate at 1 life, our Season of Growth drawing a card under an opponent\'s Scrawling Crawler, dead)');
row('Season of Growth', () => {
  for (const life of [1, 20]) {
    const H = table(['Hill Giant', 'Giant Growth', 'Season of Growth', 'Grizzly Bears', 'Forest x12'], ['Scrawling Crawler', 'Island x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Season of Growth'); const b = H.put('me:Grizzly Bears'); b.sick = false; H.put('op:Scrawling Crawler');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; H.put('me:Giant Growth', 'hand'); real.mainPhase(g); }, main2: () => {} });
    const cast = H.log(/./, 99999).slice(n0).some(s => /cast Giant Growth/.test(s));
    check(`at ${life} life: Giant Growth ${life === 1 ? 'held' : 'cast'}`, life === 1 ? !cast && g.you.life === 1 : cast, [life, g.you.life, cast]);
  }
});
console.log('An enchantment whose own enters trigger draws pays the draw\'s toll (a653 game 5: Garruk\'s Uprising at 2 life, its "if you control a creature with power 4 or greater, draw a card" under an opponent\'s Scrawling Crawler and Princess Irulan Corrino, dead)');
row("Garruk's Uprising", () => {
  for (const life of [1, 20]) {
    const H = table(['Hill Giant', "Garruk's Uprising", 'Craw Wurm', 'Forest x12'], ['Scrawling Crawler', 'Island x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 4; i++) H.put('me:Forest'); H.put('me:Craw Wurm').sick = false; H.put('op:Scrawling Crawler');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.life = life; H.put("me:Garruk's Uprising", 'hand'); real.mainPhase(g); }, main2: () => {}, combat: () => {} });
    const cast = H.log(/./, 99999).slice(n0).some(s => /cast Garruk's Uprising/.test(s));
    check(`at ${life} life: ${life === 1 ? 'held' : 'cast'}`, life === 1 ? !cast && g.you.life === 1 : cast, [life, g.you.life, cast]);
  }
});
console.log('"Protection from spells that are one or more colors" is read: a coloured spell can\'t target it (a669: Emrakul, the Aeons Torn, a "keyword: protection (wording not read)" gap)');
row('Emrakul, the Aeons Torn', () => {
  const H = table(['Hill Giant', 'Lightning Bolt', 'Mountain x8'], ['Emrakul, the Aeons Torn', 'Plains x8']);
  const e = H.put('op:Emrakul, the Aeons Torn'); H.cast('me:Lightning Bolt', { aim: e });
  const gap = H.skips().filter(s => /protection/.test(s));
  check('no protection gap; Emrakul not dealt damage', !gap.length && !(e.damage > 0) && !H.log(/./, 99999).some(s => /3 damage to op's Emrakul/.test(s)), [gap, e.damage, H.log(/Bolt|Emrakul/, 5)]);
});
console.log('A tax is not paid with mana whose source\'s damage takes the rest of our life (a675 game 8: Rhystic Study\'s {1} paid at 1 life off a City of Brass, dead)');
row('Rhystic Study', () => {
  for (const life of [1, 20]) {
    const H = table(['Hill Giant', 'Opt', 'City of Brass', 'Island x8'], ['Rhystic Study', 'Plains x8']); const g = H.G('me');
    H.put('me:City of Brass'); H.put('op:Rhystic Study'); g.you.life = life;
    H.cast('me:Opt', { pool: ['U'] });
    const paid = H.log(/./, 99999).some(s => /pays \{1\}/.test(s));
    check(`at ${life} life: ${life === 1 ? 'not paid, alive' : 'paid'}`, life === 1 ? !paid && g.you.life === 1 : paid && g.you.life === 19, [life, g.you.life, paid, H.log(/Rhystic|pay|City/, 4)]);
  }
});

console.log('"Those creatures don\'t untap" after "Tap all creatures target player controls" holds every one of them, the already tapped too (a691 game 20: Sleep at an opponent whose creatures were all tapped held none down)');
row('Sleep', () => {
  const { log, H } = turn(['Hill Giant', 'Sleep', 'Island x10', 'Grizzly Bears'], ['Llanowar Elves', 'Hill Giant', 'Air Elemental', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 5); H.put('me:Sleep', 'hand'); H.put('me:Grizzly Bears'); H.put('me:Hill Giant');
    for (const s of ['op', 'op2']) for (const n of ['Hill Giant', 'Air Elemental', 'Llanowar Elves']) H.put(s + ':' + n);
    H.G('op').bf.forEach(o => { if (o.def.isCreature) o.tapped = true; });
  }, ['Llanowar Elves', 'Hill Giant', 'Air Elemental', 'Plains x8']);
  const cast = log.some(s => /cast Sleep/.test(s)), tp = log.find(s => /tap op2's/.test(s));
  const held = tp ? 'op2' : 'op';
  H.turn(held, {});
  const still = H.G(held).bf.filter(o => o.def.isCreature && o.tapped).length;
  check(`Sleep cast, its player's three creatures still tapped after their untap step, no gap`, cast && still === 3 && H.skips().length === 0, [log.filter(s => /Sleep|tap|untap/.test(s)), held, still, H.skips()]);
});

console.log('An aftermath half or a disturb back face cast from the graveyard is held by the cast gates (as a modal double-faced card\'s back face: Kambal, Consul of Allocation\'s 2 at 2 life)');
row('Dusk // Dawn', () => {
  for (const life of [2, 9]) {
    const { log } = turn(['Grizzly Bears', 'Dusk // Dawn', 'Plains x10', 'Hill Giant', 'Llanowar Elves'], ['Kambal, Consul of Allocation', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 6); H.put('me:Dusk // Dawn', 'graveyard'); H.put('me:Llanowar Elves', 'graveyard'); H.put('op:Kambal, Consul of Allocation'); g.you.life = life;
    });
    const cast = log.some(s => /cast Dawn/.test(s));
    check(`${life} life (2 to Kambal): Dawn ${life > 2 ? 'cast' : 'held'}`, cast === (life > 2), log.filter(s => /cast|Kambal/.test(s)));
  }
});
row("Lantern Bearer // Lanterns' Lift", () => {
  for (const life of [2, 9]) {
    const { log } = turn(['Grizzly Bears', "Lantern Bearer // Lanterns' Lift", 'Island x10', 'Hill Giant'], ['Kambal, Consul of Allocation', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 3); H.put("me:Lantern Bearer // Lanterns' Lift", 'graveyard'); H.put('me:Hill Giant'); H.put('op:Kambal, Consul of Allocation'); g.you.life = life;
    });
    const cast = log.some(s => /cast Lanterns' Lift/.test(s));
    check(`${life} life (2 to Kambal): Lanterns' Lift ${life > 2 ? 'cast' : 'held'}`, cast === (life > 2), log.filter(s => /cast|Kambal/.test(s)));
  }
});

console.log('A punisher\'s "may have you draw" is let through when the other mode\'s damage to us could take all our life (a699 game 19: an opponent\'s Combustible Gearhulk refused at 3 life, 10 damage, dead)');
row('Combustible Gearhulk', () => {
  for (const life of [3, 30]) {
    const H = table(['Grizzly Bears', 'Combustible Gearhulk', 'Mountain x8', 'Hill Giant x3'], ['Hill Giant', 'Plains x8']); const g = H.G('me'), o = H.G('op');
    g.you.library.slice().forEach(x => { if (x.def.name === 'Hill Giant') { g.you.library.splice(g.you.library.indexOf(x), 1); g.you.library.unshift(x); } });
    o.you.life = life;
    H.cast('me:Combustible Gearhulk', { pool: ['R','R','C','C','C','C'] });
    const lets = H.log(/./, 99999).some(s => /\blets me draw/.test(s));
    check(`at ${life} life: the draw ${life <= 10 ? 'let through, alive' : 'refused'}`, life <= 10 ? lets && o.you.life === life : !lets, [life, o.you.life, H.log(/let|draw|damage/, 5)]);
  }
});

console.log('A cast paid with life from the top of the library keeps its margin against this turn\'s end-step "life lost this turn" losses (a709 game 32: Bolas\'s Citadel paid 4 life twice from 21 under an opponent\'s Archfiend of Despair, dead at the end step)');
row("Bolas's Citadel", () => {
  for (const arch of [true, false]) {
    const { log } = turn(['Grizzly Bears', "Bolas's Citadel", 'Swamp x10', 'Hill Giant'], ['Archfiend of Despair', 'Plains x8'], (H, g) => {
      H.put("me:Bolas's Citadel"); if (arch) H.put('op:Archfiend of Despair'); g.you.life = 14;
      const o = g.you.library.find(x => x.def.name === 'Hill Giant'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.splice(1, 0, o);
    });
    const cast = log.some(s => /cast Hill Giant without paying/.test(s));
    check(`14 life${arch ? ', their Archfiend of Despair' : ''}: Hill Giant off the top ${arch ? 'held' : 'cast for 4 life'}`, cast === !arch, log.filter(s => /cast|life|draws/.test(s)));
  }
});

console.log('"except for commanders" spares the commanders, and the wipe is weighed so (a711 game 21: Slash the Ranks, a filter gap, never cast)');
row('Slash the Ranks', () => {
  const { H, log } = turn(['Grizzly Bears', 'Slash the Ranks', 'Plains x10', 'Hill Giant'], ['Grizzly Bears', 'Llanowar Elves', 'Air Elemental', 'Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 5); H.put('me:Slash the Ranks', 'hand'); H.put('op:Llanowar Elves'); H.put('op:Air Elemental'); H.put('op:Hill Giant');
    const o = H.G('op'); if (o.commander.zone !== 'battlefield') o.move(o.commander, 'battlefield');
  });
  const op = H.bf('op');
  check('cast into three of theirs: their commander (Grizzly Bears) stays, the rest destroyed', log.some(s => /cast Slash the Ranks/.test(s)) && op.some(n => /Grizzly/.test(n)) && !op.some(n => /Llanowar|Air Elemental|Hill Giant/.test(n)), [log, op]);
});

console.log('A ward payment whose sacrificed creatures\' death tolls take all our life is not made (a721 game 21: Coercive Impetus at 2 life into Valgavoth, Terror Eater\'s ward, two creature tokens sacrificed under an opponent\'s Massacre Wurm, dead)');
row('Valgavoth, Terror Eater', () => {
  for (const life of [2, 20]) {
    const H = table(['Hill Giant', 'Coercive Impetus', 'Island x8'], ['Valgavoth, Terror Eater', 'Massacre Wurm', 'Plains x8']); const g = H.G('me'), o = H.G('op');
    H.put('op:Valgavoth, Terror Eater'); H.put('op:Massacre Wurm'); H.settle();
    const tk = (name, types, pt) => g.createToken(require(path.join(__dirname, '../engine2/sim/cards')).tokenDef(Object.assign({ name, types }, pt ? { pt } : {})));
    tk('Cat', 'Creature — Cat', '2/2'); tk('Pegasus', 'Creature — Pegasus', '2/2'); tk('Treasure', 'Artifact — Treasure'); H.settle();
    g.you.life = life;
    const v = o.bf.find(x => x.def.name === 'Valgavoth, Terror Eater');
    H.cast('me:Coercive Impetus', { aim: v });
    const paid = H.log(/./, 99999).some(s => /pays sacrifice/.test(s));
    check(`at ${life} life: the ward ${life === 2 ? 'not paid, alive' : 'paid'}`, life === 2 ? !paid && g.you.life === 2 : paid, [life, g.you.life, H.log(/ward|sacrifice|Coercive/, 6)]);
  }
});

console.log('A card Guile lets us play free is played once a turn, not into the same counter again (a723 game 22: Guile beside our own Grandmother Goby, Gifts Ungiven exiled and recast without end, out of memory)');
row('Guile', () => {
  const H = table(['Grandmother Goby', 'Guile', 'Opt', 'Island x10'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  H.put('me:Grandmother Goby'); H.put('me:Guile');
  H.cast('me:Opt', { pool: ['U'] });
  const lg = H.log(/./, 99999), casts = lg.filter(s => /cast Opt/.test(s)).length;
  check('Opt cast, exiled, played free once, then left in exile', casts === 2 && H.z('me', 'exile').includes('Opt') && lg.some(s => /does not play Opt again/.test(s)), [casts, H.z('me', 'exile'), lg.filter(s => /Opt|Guile/.test(s)).slice(0, 8)]);
});

console.log('A creature put into play off the graveyard (eternalize, unearth) meets the enters tolls (a725 game 6: Timeless Witness eternalized at 1 life into an opponent\'s Suture Priest, dead)');
row('Timeless Witness', () => {
  for (const life of [1, 20]) {
    const { log } = turn(['Grizzly Bears', 'Timeless Witness', 'Forest x12', 'Hill Giant'], ['Suture Priest', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 8); H.put('me:Timeless Witness', 'graveyard'); H.put('op:Suture Priest'); g.you.life = life;
    });
    const et = log.some(s => /eternalize of Timeless Witness/.test(s));
    check(`${life} life (1 to Suture Priest): ${life > 1 ? 'eternalized' : 'held'}`, et === (life > 1), log.filter(s => /eternalize|Suture|life/.test(s)));
  }
});

console.log('"with mana value 4, 5, or 6": a list of mana values (a733: Kozilek\'s Unsealing, read as mana value 4 only, and a filter gap)');
row("Kozilek's Unsealing", () => {
  for (const nm of ['Air Elemental', 'Grizzly Bears']) {
    const H = table(['Hill Giant', "Kozilek's Unsealing", 'Air Elemental', 'Grizzly Bears', 'Island x8'], ['Plains x8']); const g = H.G('me');
    H.put("me:Kozilek's Unsealing");
    H.cast('me:' + nm);
    const spawn = H.bf('me').filter(n => /Eldrazi Spawn/.test(n)).length;
    check(`${nm} (mana value ${nm === 'Air Elemental' ? 5 : 2}): ${nm === 'Air Elemental' ? 'two' : 'no'} Eldrazi Spawn, no gap`, spawn === (nm === 'Air Elemental' ? 2 : 0) && H.skips().length === 0, [H.bf('me'), H.skips()]);
  }
});

console.log('A cast that gives an opponent a draw is weighed at that opponent\'s own draw pings (a757 game 17: Midnight Angel Armor and Masterwork of Ingenuity cast at 2 life into Mystic Remora beside Niv-Mizzet, Parun, both dead)');
row('Mystic Remora', () => {
  for (const life of [1, 20]) {
    const { log } = turn(['Grizzly Bears', 'Darksteel Plate', 'Plains x10', 'Hill Giant'], ['Niv-Mizzet, Parun', 'Mystic Remora', 'Island x8'], (H, g) => {
      puts(H, 'me', 'Plains', 3); H.put('me:Darksteel Plate', 'hand'); H.put('me:Hill Giant'); H.put('op:Mystic Remora'); H.put('op:Niv-Mizzet, Parun'); g.you.life = life;
    });
    const cast = log.some(s => /cast Darksteel Plate/.test(s));
    check(`${life} life (Remora's draw, Niv-Mizzet's 1): Darksteel Plate ${life > 1 ? 'cast' : 'held'}`, cast === (life > 1), log.filter(s => /cast|Remora|Niv|life/.test(s)));
  }
});

console.log('A "destroy all creatures with power greater than target creature\'s power" weighed at the death tolls takes the creatures above the least power in play (a775 game 37: Fell the Mighty, a filter gap at every seat)');
row('Fell the Mighty', () => {
  const { H, log } = turn(['Grizzly Bears', 'Fell the Mighty', 'Plains x10', 'Hill Giant', 'Llanowar Elves'], ['Massacre Wurm', 'Air Elemental', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 5); H.put('me:Fell the Mighty', 'hand'); H.put('op:Air Elemental'); H.put('op:Massacre Wurm'); H.settle(); H.put('me:Llanowar Elves'); H.put('me:Hill Giant'); g.you.life = 20;
  });
  const gap = H.skips().filter(s => /Fell the Mighty/.test(s));
  check('weighed with no filter gap', gap.length === 0, [gap, log.filter(s => /Fell|cast/.test(s))]);
});

console.log('"While attacking" is its own attacking (a409: Bolshack Dragon, a static condition gap)');
row('Bolshack Dragon', () => {
  const H = table(['Grizzly Bears', 'Bolshack Dragon', 'Hill Giant', 'Mountain x8'], ['Plains x8']); const g = H.G('me');
  const b = H.put('me:Bolshack Dragon'); H.put('me:Hill Giant', 'graveyard'); H.settle();
  const p0 = g.chars(b).power; b.attacking = true; g.dirty && g.dirty(); const p1 = g.chars(b).power;
  check('6 at home, 7 attacking with one red card in our graveyard, no gap', p0 === 6 && p1 === 7 && H.skips().length === 0, [p0, p1, H.skips()]);
});

console.log('Treasure mana is weighed at an opponent\'s artifact-to-graveyard drains (a801 game 19: Willie Lumpkin at 1 life sacrificed three Treasures into Disciple of the Vault)');
row('Disciple of the Vault', () => {
  for (const disc of [true, false]) {
    const r = turn(['Grizzly Bears', 'Hill Giant', 'Divination', 'Island x30'], ['Disciple of the Vault', 'Plains x8'], (H, g) => {
      const TD = require(path.join(__dirname, '../engine2/sim/cards')).tokenDef;
      for (let i = 0; i < 3; i++) g.createToken(TD({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
      if (disc) H.put('op:Disciple of the Vault');
      const o = g.you.library.find(x => x.def.name === 'Divination'); g.move(o, 'hand');
      g.you.life = 2; H.settle(); });
    const cast = r.log.some(l => /cast Divination/.test(l));
    check((disc ? 'under' : 'without') + ' Disciple: ' + (disc ? 'no' : 'a') + ' Divination off Treasures at 2 life', cast === !disc && r.g.you.life > 0, [cast, r.g.you.life, r.log.filter(l => /cast|sacrifice|life/.test(l)).slice(0, 8)]);
  }
});

console.log('A copied counterspell we take over may aim at the spell it copies (a809 game 75: Wandering Archaic copied Mana Leak onto its own Queen Marchesa, a gap)');
row('Wandering Archaic // Explore the Vastlands', () => {
  const r = turn(['Grizzly Bears', 'Wandering Archaic // Explore the Vastlands', 'Shivan Dragon', 'Mountain x30'], ['Mana Leak', 'Island x8'], (H, g) => {
    H.put('me:Wandering Archaic // Explore the Vastlands'); puts(H, 'me', 'Mountain', 6);
    g.move(g.you.library.find(x => x.def.name === 'Shivan Dragon'), 'hand');
    const og = H.G('op'); for (const o of og.bf.filter(o => /Island/.test(o.def.name))) og.move(o, 'library'); puts(H, 'op', 'Island', 2);
    og.you.hand.slice().forEach(o => og.move(o, 'library')); og.move(og.you.library.find(x => x.def.name === 'Mana Leak'), 'hand'); const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') og.pilot[k] = real[k]; H.settle(); });
  const L = r.log.filter(l => /Mana Leak|Shivan|countered|pay|targeting/i.test(l));
  check('Shivan Dragon resolves, no gap', r.H.bf('me').some(n => /Shivan Dragon/.test(n)) && r.H.skips().length === 0, [L, r.H.skips()]);
});

console.log('Two discard-for-mana sources are not planned on one spare card (a811 game 32: Skirge Familiar and Bog Witch, a gap, Bog Witch\'s mana made free)');
row('Bog Witch', () => {
  for (const spare of [1, 2]) {
    const H = table(['Grizzly Bears', 'Skirge Familiar', 'Bog Witch', 'Abyssal Specter', 'Divination', 'Opt', 'Swamp x30'], ['Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Skirge Familiar'); H.put('me:Bog Witch'); H.put('me:Swamp'); H.settle();
    for (const nm of ['Abyssal Specter', 'Divination', 'Opt'].slice(0, 1 + spare)) g.move(g.you.library.find(x => x.def.name === nm), 'hand');
    const sp = g.you.hand.find(x => x.def.name === 'Abyssal Specter');
    let info = null; try { info = g.castable(sp, 'hand'); } catch (_) { info = null; }
    check(spare + ' spare card(s): Abyssal Specter ' + (spare === 2 ? '' : 'not ') + 'castable off Swamp, Bog Witch and Skirge Familiar', !!info === (spare === 2), [!!info, info && info.plan && info.plan.tap]);
  }
});

console.log('An "up to one target" return whose "you lose life equal to its mana value" would take all our life takes none (a815 game 47: Queen\'s Bay Paladin returned Voldaren Epicure at 1 life)');
row("Queen's Bay Paladin", () => {
  for (const life of [3, 1]) {
    const H = table(['Grizzly Bears', "Queen's Bay Paladin", 'Voldaren Epicure', 'Swamp x30'], ['Plains x8']); const g = H.G('me');
    H.put('me:Voldaren Epicure', 'graveyard'); g.you.life = life; H.settle();
    H.cast("me:Queen's Bay Paladin", { pool: ['B', 'B', 'B', 'B', 'B'] }); H.settle();
    const back = H.bf('me').some(n => /Voldaren Epicure/.test(n));
    check('at ' + life + ' life: Voldaren Epicure ' + (life === 1 ? 'stays in the graveyard' : 'returns') + ', we live', back === (life !== 1) && g.you.life > 0 && !g.eliminated, [back, g.you.life, H.log(/Epicure|life|return/i, 6)]);
  }
});

console.log('A spell whose only targets are "any number of target creatures" is not cast with none to aim at (a817 game 18: Hour of Need cast on an empty board, a gap)');
row('Hour of Need', () => {
  const r = turn(['Grizzly Bears', 'Hour of Need', 'Island x30'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 3); g.move(g.you.library.find(x => x.def.name === 'Hour of Need'), 'hand'); H.settle(); });
  const cast = r.log.some(l => /cast Hour of Need/.test(l));
  check('held on an empty board, no gap', !cast && r.H.skips().length === 0, [cast, r.H.skips()]);
});

console.log('An activation that makes a target opponent draw counts that opponent\'s draw pings (a819 game 78: Loran of the Third Path at 2 life into Niv-Mizzet, Parun)');
row('Loran of the Third Path', () => {
  for (const life of [1, 20]) {
    const r = turn(['Grizzly Bears', 'Loran of the Third Path', 'Island x30'], ['Niv-Mizzet, Parun', 'Island x30'], (H, g) => {
      const lo = H.put('me:Loran of the Third Path'); lo.sick = false; lo.summoningSick = false; H.put('op:Niv-Mizzet, Parun'); g.you.life = life; H.settle(); }, ['Niv-Mizzet, Parun', 'Island x30']);
    const act = r.log.some(l => /activate Loran of the Third Path/.test(l));
    check('at ' + life + ' life: Loran ' + (life === 1 ? 'not ' : '') + 'activated, we live', act === (life !== 1) && r.g.you.life > 0, [act, r.g.you.life, r.log.filter(l => /Loran|Niv|life|draw/i.test(l)).slice(0, 8)]);
  }
});

console.log('A creature whose own enters trigger makes a creature token pays the enters tolls for the token too (a819 game 6: Slimefoot and Squee at 10 life into Rampaging Ferocidon beside Ojer Axonil)');
row('Slimefoot and Squee', () => {
  for (const life of [6, 20]) {
    const r = turn(['Grizzly Bears', 'Slimefoot and Squee', 'Swamp x10', 'Mountain x10', 'Forest x10'], ['Rampaging Ferocidon', 'Ojer Axonil, Deepest Might // Temple of Power', 'Mountain x30'], (H, g) => {
      H.put('me:Swamp'); H.put('me:Mountain'); H.put('me:Forest');
      H.put('op:Rampaging Ferocidon'); H.put('op:Ojer Axonil, Deepest Might // Temple of Power');
      g.move(g.you.library.find(x => x.def.name === 'Slimefoot and Squee'), 'hand'); g.you.life = life; H.settle(); });
    const cast = r.log.some(l => /cast Slimefoot and Squee/.test(l));
    check('at ' + life + ' life: ' + (life === 6 ? 'held' : 'cast') + ', we live', cast === (life !== 6) && r.g.you.life > 0, [cast, r.g.you.life, r.log.filter(l => /Slimefoot|Ferocidon|life|Saproling/i.test(l)).slice(0, 8)]);
  }
});

console.log('A creature spell with power 4, 5, or 6 is read as the list (a821: Sarkhan\'s Unsealing, a filter gap)');
row("Sarkhan's Unsealing", () => {
  for (const nm of ['Craw Wurm', 'Grizzly Bears']) {
    const H = table(['Hill Giant', "Sarkhan's Unsealing", 'Craw Wurm', 'Grizzly Bears', 'Forest x30'], ['Plains x8']); const g = H.G('me');
    H.put("me:Sarkhan's Unsealing"); H.settle();
    const tot = () => ['op', 'op2'].reduce((k, s) => k + H.G(s).you.life, 0), t0 = tot();
    H.cast('me:' + nm, { pool: ['G', 'G', 'G', 'G', 'G', 'G'] }); H.settle();
    const lost = t0 - tot();
    check(nm + ': ' + (nm === 'Craw Wurm' ? '4 damage' : 'nothing') + ', no gap', lost === (nm === 'Craw Wurm' ? 4 : 0) && H.skips().length === 0, [lost, H.skips(), H.log(/Unsealing|damage/i, 4)]);
  }
});

console.log('An optional search that puts the card into our graveyard is declined when an opponent\'s graveyard toll would kill us (a821 game 63: Corpse Connoisseur at 2 life into Bloodchief Ascension)');
row('Corpse Connoisseur', () => {
  for (const life of [2, 20]) {
    const H = table(['Corpse Connoisseur', 'Hill Giant', 'Swamp x20'], ['Bloodchief Ascension', 'Plains x8']); const g = H.G('me');
    H.put('op:Bloodchief Ascension'); const ba = H.ref('op:Bloodchief Ascension').o; ba.counters = Object.assign({}, ba.counters, { quest: 3 });
    g.you.life = life; H.settle();
    H.cast('me:Corpse Connoisseur', { pool: ['B', 'B', 'B', 'B', 'B'] }); H.settle();
    const gy = H.z('me', 'graveyard').includes('Hill Giant');
    check('at ' + life + ' life: ' + (life === 2 ? 'no search, we live' : 'Hill Giant searched into the graveyard'), life === 2 ? !gy && g.you.life > 0 : gy, [gy, g.you.life, H.log(/Connoisseur|search|life/i, 6)]);
  }
});

console.log('Two target players who lose an unknown amount of life are the opponents when we are low (a821 game 74: Parker Luck aimed at its controller on 3 life, dead)');
row('Parker Luck', () => {
  for (const life of [3, 40]) {
    const H = table(['Parker Luck', 'Hill Giant', 'Island x20'], ['Craw Wurm', 'Plains x8'], ['Craw Wurm', 'Plains x8']); const g = H.G('me');
    H.put('me:Parker Luck'); g.you.life = life;
    H.turn('me', { main1: () => { for (const s of ['op', 'op2']) { const h = H.G(s), c = h.you.library.find(o => o.def.name === 'Craw Wurm'); h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); } } });
    const hit = ['op', 'op2'].filter(s => H.z(s, 'hand').includes('Craw Wurm'));
    if (life === 3) check('at 3 life: both opponents targeted, we live', hit.length === 2 && g.you.life === 3, [hit, H.life()]);
    else check('at 40 life: itself and one opponent, as before', hit.length === 1 && g.you.life === 34, [hit, H.life()]);
  }
});

console.log('A target player\'s hand revealed for a pick is aimed at an opponent holding cards (tw a3678 game 26: Divest at an opponent with an empty hand)');
row('Divest', () => {
  const H = table(['Divest', 'Swamp x20'], ['Plains x8'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  for (const s of ['op', 'op2']) { const h = H.G(s); h.you.hand.slice().forEach(o => h.move(o, 'library')); }
  H.G('op').you.life = 5; H.put('op2:Hill Giant', 'hand'); H.settle();
  H.cast('me:Divest', { pool: ['B'] }); H.settle();
  check('Divest makes the opponent holding Hill Giant discard it', H.z('op2', 'graveyard').includes('Hill Giant'), [H.z('op2', 'hand'), H.z('op2', 'graveyard'), H.log(/Divest|reveal|discard/i, 5)]);
});

console.log('A permanent that phases out when a spell targets it is not what our spell aims at (a831 game 8: Unsubstantiate at King of the Oathbreakers, fizzled)');
row('King of the Oathbreakers', () => {
  for (const other of [true, false]) {
    const { H, log } = turn(['Unsubstantiate', 'Island x20'], ['King of the Oathbreakers', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 3); H.put('me:Unsubstantiate', 'hand'); H.put('op:King of the Oathbreakers'); if (other) H.put('op2:Hill Giant');
    }, ['Hill Giant', 'Plains x8']);
    const fz = log.some(l => /fizzles/.test(l)), cast = log.some(l => /cast Unsubstantiate/.test(l));
    if (other) check('with Hill Giant out: Unsubstantiate goes at Hill Giant, no fizzle', !fz && H.z('op2', 'hand').includes('Hill Giant'), [log.filter(l => /Unsub|target|phase|fizz/.test(l))]);
    else check('King alone: Unsubstantiate not cast at it', !fz && !log.some(l => /targeting .*King of the Oathbreakers/.test(l)), [cast, log.filter(l => /Unsub|target|phase|fizz/.test(l))]);
  }
});

console.log('A 0/0 that enters with a +1/+1 counter for each card of a count that is now 0 is not cast (a831 game 75: Golgari Grave-Troll with no creature card in the graveyard died at once)');
row('Golgari Grave-Troll', () => {
  for (const gy of [false, true]) {
    const { H, log } = turn(['Golgari Grave-Troll', 'Hill Giant', 'Forest x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 5); H.put('me:Golgari Grave-Troll', 'hand'); if (gy) H.put('me:Hill Giant', 'graveyard');
    });
    const cast = log.some(l => /cast Golgari Grave-Troll/.test(l)), died = log.some(l => /Grave-Troll dies/.test(l));
    if (gy) check('a creature card in the graveyard: cast, a 1/1', cast && !died && H.bf('me').some(n => /Grave-Troll/.test(n)), [log.filter(l => /Troll/.test(l)), H.bf('me')]);
    else check('none: not cast', !cast && !died, log.filter(l => /Troll/.test(l)));
  }
});

console.log('An opponents\' sacrifice of a kind none of them controls is not cast (a831 game 43: Visions of Ruin with no artifact on any opponent\'s side)');
row('Visions of Ruin', () => {
  for (const art of [false, true]) {
    const { H, log } = turn(['Visions of Ruin', 'Mountain x20'], ['Mind Stone', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 5); H.put('me:Visions of Ruin', 'hand'); if (art) H.put('op:Mind Stone');
    });
    const cast = log.some(l => /cast Visions of Ruin/.test(l));
    if (art) check('an opponent\'s Mind Stone: cast, it is sacrificed, a Treasure for us', cast && !H.bf('op').includes('Mind Stone') && H.bf('me').some(n => /Treasure/.test(n)), [log.filter(l => /Visions|Mind Stone|Treasure/.test(l)), H.bf('op')]);
    else check('no artifact: not cast', !cast, log.filter(l => /Visions/.test(l)));
  }
});

console.log('A destroy that checks the target\'s mana value as it resolves is cast only at one it destroys (a831 game 46: Fatal Push at the end of a turn at The Beamtown Bullies, mana value 4, no revolt)');
row('Fatal Push', () => {
  for (const nm of ['Hill Giant', 'Grizzly Bears']) {
    const H = table(['Fatal Push', 'Swamp x20'], [nm, 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Swamp', 2); H.put('me:Fatal Push', 'hand'); H.put('op:' + nm); H.ref('op:' + nm).o.counters = { '+1/+1': 4 };
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.turn('op', {});
    const cast = H.log(/cast Fatal Push/, 99).length > 0;
    if (nm === 'Hill Giant') check('Hill Giant (mana value 4): Fatal Push held', !cast && H.bf('op').includes('Hill Giant'), [H.log(/Fatal Push|destroy/, 4)]);
    else check('Grizzly Bears (mana value 2): Fatal Push destroys it', cast && !H.bf('op').includes('Grizzly Bears'), [H.log(/Fatal Push|destroy/, 4)]);
  }
});

console.log('Damage that must go to one of our own permanents goes to one that lives through it (a831 game 29: Lightning Bolt with every opponent out of reach, at our Rose Room Treasurer)');
row('Sparkmage Apprentice', () => {
  const H = table(['Sparkmage Apprentice', 'Llanowar Elves', 'Hill Giant', 'Mountain x20'], ['Leyline of Sanctity', 'Plains x8'], ['Leyline of Sanctity', 'Plains x8']); const g = H.G('me');
  H.put('me:Llanowar Elves'); H.put('me:Hill Giant'); H.put('op:Leyline of Sanctity'); H.put('op2:Leyline of Sanctity'); H.settle();
  H.cast('me:Sparkmage Apprentice', { pool: ['R', 'R'] }); H.settle();
  check('the 1 damage goes to Hill Giant: Llanowar Elves and Sparkmage Apprentice live', H.bf('me').includes('Llanowar Elves') && H.bf('me').some(n => /Sparkmage/.test(n)) && H.bf('me').some(n => /Hill Giant/.test(n)), [H.bf('me'), H.log(/damage|targeting/, 4)]);
});

console.log('A "whenever a spell or ability you control counters a spell" trigger is no cast trigger in the AI\'s cast tolls (a410 game 14: Lullmage Mentor, a filter gap on every spell weighed)');
row('Lullmage Mentor', () => {
  const { H, log } = turn(['Lullmage Mentor', 'Hill Giant', 'Island x10', 'Mountain x10'], ['Underworld Dreams', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 4); H.put('me:Lullmage Mentor'); H.put('me:Hill Giant', 'hand'); H.put('op:Underworld Dreams');   // (a draw toll: the cast tolls are weighed)
  });
  check('Hill Giant cast, no Merfolk, no gap', log.some(l => /cast Hill Giant/.test(l)) && !H.bf('me').some(n => /Merfolk/.test(n)) && H.skips().length === 0, [H.skips(), log.filter(l => /Giant|Merfolk/.test(l))]);
});

console.log('"That much damage to target opponent" triggers spread past an opponent they already kill (a410 game 51: Shalai and Hallar, five triggers at an opponent on 5, three fizzled)');
row('Shalai and Hallar', () => {
  const H = table(['Shalai and Hallar', "Basri's Solidarity", 'Llanowar Elves x6', 'Plains x20']); const g = H.G('me');
  H.put('me:Shalai and Hallar'); puts(H, 'me', 'Llanowar Elves', 5);
  H.G('op').you.life = 3; H.G('op2').you.life = 20; H.settle();
  H.cast("me:Basri's Solidarity", { pool: ['W', 'W'] }); H.settle();
  check('six 1-damage triggers: three kill the opponent on 3, three go to the other', H.G('op').you.life <= 0 && H.G('op2').you.life === 17 && !H.log(/fizzles/, 99).length, [H.life(), H.log(/fizzles/, 3)]);
});

console.log('A permanent that closes a mandatory draw / life-gain loop with one of ours is not cast (a831 game 79: Shabraz, the Skyshark beside Drogskol Reaver, decked)');
row('Shabraz, the Skyshark', () => {
  for (const reaver of [true, false]) {
    const { H, log } = turn(['Shabraz, the Skyshark', 'Drogskol Reaver', 'Island x10', 'Plains x10'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 3); puts(H, 'me', 'Plains', 3); H.put('me:Shabraz, the Skyshark', 'hand'); if (reaver) H.put('me:Drogskol Reaver');
    });
    const cast = log.some(l => /cast Shabraz/.test(l));
    check(reaver ? 'beside Drogskol Reaver: Shabraz held, not decked' : 'alone: Shabraz cast', cast === !reaver && !H.G('me').eliminated, [cast, H.G('me').you.library.length, log.filter(l => /Shabraz|empty/.test(l)).slice(0, 4)]);
  }
});

console.log('A counter that our own upkeep trigger charges life for is not added when the charge would take all our life (a831 game 85: The One Ring activated at 1 life with five burden counters)');
row('The One Ring', () => {
  for (const life of [3, 30]) {
    const { H, log } = turn(['The One Ring', 'Plains x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 2); H.put('me:The One Ring'); H.ref('me:The One Ring').o.counters = { burden: 2 }; g.you.life = life + 2;   // (the upkeep takes 2)
    });
    const act = log.some(l => /activate The One Ring/.test(l));
    check('at ' + life + ' life after the upkeep, two burden counters: ' + (life === 3 ? 'not activated' : 'activated'), act === (life !== 3), [act, H.G('me').you.life, log.filter(l => /One Ring/.test(l)).slice(0, 3)]);
  }
});

console.log('Squirrellink: the damage the creature deals makes that many Squirrels (a835: Earl of Squirrel, "damage trigger not read")');
row('Earl of Squirrel', () => {
  const H = table(['Earl of Squirrel', 'Forest x20']);
  H.put('me:Earl of Squirrel');
  H.turn('me', { attack: [['me:Earl of Squirrel', 'op']] });
  const sq = H.bf('me').filter(n => n === 'Squirrel').length;
  check('a 4-power hit: four Squirrel tokens, no gap', H.G('op').you.life === 36 && sq === 4 && H.skips().length === 0, [H.life(), sq, H.skips()]);
});

console.log('A random survivor\'s words are no filter: the sweep is weighed and its death tolls counted (a835 game 19: Last One Standing, a filter gap at every seat and never cast in any batch)');
row('Last One Standing', () => {
  for (const life of [40, 5]) {
    const { H, log } = turn(['Last One Standing', 'Swamp x10', 'Mountain x10'], ['Blood Artist', 'Craw Wurm x3', 'Hill Giant x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 2); puts(H, 'me', 'Mountain', 2); H.put('me:Last One Standing', 'hand'); H.put('op:Blood Artist'); puts(H, 'op', 'Craw Wurm', 3); puts(H, 'op', 'Hill Giant', 3); g.you.life = life;
    });
    const cast = log.some(l => /cast Last One Standing/.test(l)), left = H.bf('op').filter(n => /Craw Wurm|Hill Giant|Blood Artist/.test(n)).length;
    if (life === 40) check('at 40 life: cast, one creature left', cast && left === 1, [cast, H.bf('op')]);
    else check('at 5 life (Blood Artist drains 1 a death): held', !cast, log.filter(l => /Last One/.test(l)));
    check('at ' + life + ' life: no filter gap', !H.skips().some(s => /Last One Standing/.test(s)), H.skips());
  }
});
console.log('Demonic Pact is cast only with a card that gives it away (a903 game 32: Ertai Resurrected cast it alone and lost at the fourth upkeep)');
row('Demonic Pact', () => {
  for (const offer of [false, true]) {
    const { H, log } = turn(['Demonic Pact', 'Harmless Offering', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 4); puts(H, 'me', 'Mountain', 2); H.put('me:Demonic Pact', 'hand'); H.put('me:Harmless Offering', offer ? 'hand' : 'exile');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast Demonic Pact/.test(l));
    if (offer) check('Harmless Offering in hand: cast', cast, log);
    else check('alone: held', !cast, log);
  }
});

console.log('An enters trigger dealing X to each player is not brought in at X or less life (a909 game 27: Electroduplicate copied Themberchaud at 8 life with 8 Mountains and its own trigger killed it)');
row('Themberchaud', () => {
  for (const life of [8, 20]) {
    const { log } = turn(['Electroduplicate', 'Themberchaud', 'Craw Wurm x20'], ['Grizzly Bears', 'Hill Giant x20'], (H, g) => {
      puts(H, 'me', 'Mountain', 8); H.put('me:Themberchaud', 'battlefield'); H.put('me:Electroduplicate', 'hand'); H.put('op:Grizzly Bears', 'battlefield');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    });
    const cast = log.some(l => /cast Electroduplicate/.test(l));
    if (life > 8) check('20 life: Electroduplicate copies it', cast, log);
    else check('8 life, 8 Mountains: Electroduplicate held', !cast, log);
  }
  for (const life of [7, 20]) {
    const { log } = turn(['Themberchaud', 'Craw Wurm x20'], ['Grizzly Bears', 'Hill Giant x20'], (H, g) => {
      puts(H, 'me', 'Mountain', 7); H.put('me:Themberchaud', 'hand'); H.put('op:Grizzly Bears', 'battlefield');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    });
    const cast = log.some(l => /cast Themberchaud/.test(l));
    if (life > 7) check('20 life: cast', cast, log);
    else check('7 life, 7 Mountains: held', !cast, log);
  }
});

console.log('"Remove a counter from a permanent you control: put a counter on target …" is not activated with no counter worth taking off (a909 game 34: Power Conduit took a +1/+1 counter off Joshua, then a charge counter off itself onto itself, each turn)');
row('Power Conduit', () => {
  for (const bad of [false, true]) {
    const { log } = turn(['Power Conduit', 'Grizzly Bears', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 2); H.put('me:Power Conduit'); const b = H.put('me:Grizzly Bears'); b.counters = bad ? { '-1/-1': 1 } : { '+1/+1': 1 };
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(l => /activate Power Conduit/.test(l));
    if (bad) check('a -1/-1 counter on Grizzly Bears: activated', act, log);
    else check('only a +1/+1 counter: not activated', !act, log);
  }
});

console.log('"Target creature … loses all abilities. Target creature you control deals damage equal to its power to that permanent" bites the first target (a915 game 37: Flourishing Grapple a gap, "filter: that permanent; the damage source is target creature you control")');
row('Flourishing Grapple', () => {
  const H = table(['Flourishing Grapple', 'Craw Wurm', 'Forest x20'], ['Hill Giant', 'Grizzly Bears', 'Plains x8']);
  H.put('me:Craw Wurm'); H.put('op:Hill Giant'); H.put('op:Grizzly Bears');
  H.cast('me:Flourishing Grapple'); H.settle && H.settle();
  check('the Hill Giant dies, the Bears live', H.z('op', 'graveyard').includes('Hill Giant') && H.bf('op').includes('Grizzly Bears'), [H.bf('op'), H.z('op', 'graveyard')]);
  check('the Craw Wurm takes nothing', H.bf('me').includes('Craw Wurm') && !(H.G('me').bf.find(o => o.def.name === 'Craw Wurm') || {}).damage);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Whenever one or more Birds you control attack, look at that many cards … the rest into your graveyard" counts one card of our library per Bird sent (a915 game 6: Choco, Seeker of Paradise attacked with 16 Birds and 25 cards left: decked mid-combat)');
row('Choco, Seeker of Paradise', () => {
  const { H, log } = turn(['Choco, Seeker of Paradise', 'Storm Crow x6', 'Craw Wurm x20'], null, (H, g) => {
    puts(H, 'me', 'Forest', 3); H.put('me:Choco, Seeker of Paradise'); for (let i = 0; i < 6; i++) H.put('me:Storm Crow');
    const keep = g.you.library.filter(o => !o.def.isLand).slice(0, 5); g.you.library.filter(o => !keep.includes(o)).forEach(o => g.move(o, 'exile'));
  });
  check('five cards before the draw: some library left after the attack', H.G('me').you.library.length > 0, [H.G('me').you.library.length, log.slice(0, 8)]);
});

console.log('Demonic Consultation goes before Thassa\'s Oracle, and only with the mana for both (a901 game 37: Oloro cast Thassa\'s Oracle, then Consultation with its trigger gone: decked)');
row("Thassa's Oracle", () => {
  for (const isl of [2, 1]) {
    const { H, log } = turn(["Thassa's Oracle", 'Demonic Consultation', 'Craw Wurm x30'], null, (H, g) => {
      puts(H, 'me', 'Island', isl); puts(H, 'me', 'Swamp', 1); H.put("me:Thassa's Oracle", 'hand'); H.put('me:Demonic Consultation', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const ic = log.findIndex(l => /cast Demonic Consultation/.test(l)), io = log.findIndex(l => /cast Thassa's Oracle/.test(l));
    if (isl === 2) check('two Islands and a Swamp: Consultation first, then the Oracle', ic >= 0 && io > ic, log.slice(0, 12));
    if (isl === 2) check('… naming a card not in the library: the whole library exiled, the Oracle wins', log.some(l => /wins/.test(l)), log.slice(0, 14));
    else check('one Island: no Consultation', ic < 0 && H.G('me').you.library.length > 0, log.slice(0, 12));
  }
});

console.log('"Pay 50 life: … deals 50 damage to any target" is paid at more than 50 life to take an opponent out (a901 game 19: Queza at 160 life beside its Aetherflux Reservoir, the last opponent at 10, decked instead)');
row('Aetherflux Reservoir', () => {
  const { H, log } = turn(['Aetherflux Reservoir', 'Craw Wurm x20'], null, (H, g) => {
    puts(H, 'me', 'Island', 2); H.put('me:Aetherflux Reservoir'); g.you.life = 160;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    const op = H.G('op'); op.you.life = 10;
  });
  check('activated: the opponent at 10 is out, then the one at 40, 60 life left', log.some(l => /op is out/.test(l)) && log.some(l => /op2 is out/.test(l)) && H.G('me').you.life === 60, [H.G('me').you.life, log.slice(0, 8)]);
  { const { log } = turn(['Aetherflux Reservoir', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 2); H.put('me:Aetherflux Reservoir'); g.you.life = 55; H.G('op').you.life = 10;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    check('55 life: not paid (5 left)', !log.some(l => /activate Aetherflux Reservoir/.test(l)), log.slice(0, 6)); }
});

console.log('"Target player … loses half their life. Round up each time." is not cast on ourselves at 1 life (a412 game 17: Princess Irulan Corrino cast Peer into the Abyss at 1 life at itself: out)');
row('Peer into the Abyss', () => {
  for (const life of [1, 20]) {
    const { H, log } = turn(['Peer into the Abyss', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 7); H.put('me:Peer into the Abyss', 'hand'); g.you.life = life;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    if (life === 1) check('1 life: still in the game', !H.G('me').eliminated && H.G('me').you.life === 1, log.slice(0, 6));
  }
});

console.log('A venture at 1 life does not go into Tomb of Annihilation, "Trapped Entry (Each player loses 1 life.)" (a923 game 12: Zada\'s Kick in the Door copies took it at 1 life: out)');
row('Kick in the Door', () => {
  const { H, log } = turn(['Kick in the Door', 'Grizzly Bears', 'Craw Wurm x20'], null, (H, g) => {
    puts(H, 'me', 'Mountain', 3); H.put('me:Grizzly Bears'); H.put('me:Kick in the Door', 'hand'); g.you.life = 1;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('cast, not into Tomb of Annihilation: still in at 1 life', log.some(l => /cast Kick in the Door/.test(l)) && !log.some(l => /Tomb of Annihilation/.test(l)) && !H.G('me').eliminated, log.slice(0, 8));
  // the choice itself, with the other dungeon's rooms worth nothing on this board (as Zada's board made Tomb the best)
  const g = H.G('me'), maps = JSON.parse(JSON.stringify(require(path.join(__dirname, '../engine2/sim/dungeons')).maps()));
  for (const r of maps['Lost Mine of Phandelver']) r.effects = [];
  g.you.life = 1; const pick = g.pilot.chooseDungeon(g, ['Lost Mine of Phandelver', 'Tomb of Annihilation'], maps);
  check('1 life: Lost Mine of Phandelver over Tomb of Annihilation', pick === 0, pick);
});

console.log('A return to the battlefield of a creature card that enters with X +1/+1 counters and no X is not the mode taken, and its X is 0, no gap (a925 game 31: Abiding Grace returned Wren\'s Run Hydra as a 0/0 each end step, "counter amount: X")');
row('Abiding Grace', () => {
  const { H, log } = turn(['Abiding Grace', "Wren's Run Hydra", 'Craw Wurm x20'], null, (H, g) => {
    puts(H, 'me', 'Forest', 2); H.put('me:Abiding Grace'); H.put("me:Wren's Run Hydra", 'graveyard'); g.you.life = 30;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  H.settle && H.settle();
  check('end step: 1 life gained, the Hydra left in the graveyard', H.G('me').you.life === 31 && H.z('me', 'graveyard').includes("Wren's Run Hydra"), [H.G('me').you.life, log.slice(-6)]);
  // put onto the battlefield without being cast: X is 0 (107.3m), no gap
  const H2 = table(["Wren's Run Hydra", 'Forest x10']); const g2 = H2.G('me'); const w = H2.put("me:Wren's Run Hydra", 'graveyard');
  g2.move(w, 'battlefield'); H2.settle && H2.settle();
  check('uncast: enters with no counters and dies, no gap', H2.skips().length === 0 && H2.z('me', 'graveyard').includes("Wren's Run Hydra"), [H2.skips(), H2.bf('me')]);
});

console.log('"Whenever an opponent is dealt damage by a red instant or sorcery spell you control or by a red planeswalker you control" reads both sources (a929 game 100: Chandra\'s Phoenix a gap, "filter: by a")');
row("Chandra's Phoenix", () => {
  const H = table(["Chandra's Phoenix", 'Lightning Bolt', 'Mountain x10']);
  H.put("me:Chandra's Phoenix", 'graveyard');
  H.cast('me:Lightning Bolt', { pool: ['R'], aim: 'player:op' });
  check('Lightning Bolt to an opponent: the Phoenix back in hand, no gap', H.z('me', 'hand').includes("Chandra's Phoenix") && H.skips().length === 0, [H.z('me', 'hand'), H.z('me', 'graveyard'), H.skips()]);
  // (the game's own: Chandra, a red planeswalker, dealt the damage)
  const H3 = table(["Chandra's Phoenix", 'Chandra, Pyromaster', 'Mountain x10']);
  H3.put("me:Chandra's Phoenix", 'graveyard'); const c = H3.put('me:Chandra, Pyromaster'); c.counters = { loyalty: 4 };
  H3.activate('me:Chandra, Pyromaster', 0, { loyalty: true, aim: 'player:op' });
  check('Chandra, Pyromaster\'s +1 to an opponent: the Phoenix back in hand, no gap', H3.z('me', 'hand').includes("Chandra's Phoenix") && H3.skips().length === 0, [H3.z('me', 'hand'), H3.skips()]);
});

console.log('"Exchange control of two target nonland permanents that share a card type": the pair rule is not asked of each target (a937 game 6: Bilbo, Luckwearer // Burglar\'s Plot a gap 23 times, "filter: nonland, share a card type")');
row("Burglar's Plot", () => {
  const { H, g } = turn(["Bilbo, Luckwearer // Burglar's Plot", 'Vampire Nighthawk', 'Island x20'], ['Enigma Thief', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 5); H.put("me:Bilbo, Luckwearer // Burglar's Plot", 'hand'); H.put('op:Enigma Thief'); H.put('me:Vampire Nighthawk');
  });
  check("Burglar's Plot's turn: no gap", H.skips().length === 0, H.skips());
  // (the game's own: castGate judges the adventure face as the card, castable(face, 'hand'))
  const H2 = table(["Bilbo, Luckwearer // Burglar's Plot", 'Vampire Nighthawk', 'Island x20'], ['Enigma Thief', 'Plains x8']), g2 = H2.G('me');
  g2.you.hand.slice().forEach(o => g2.move(o, 'library'));
  puts(H2, 'me', 'Island', 5); const b = H2.put("me:Bilbo, Luckwearer // Burglar's Plot", 'hand'); H2.put('op:Enigma Thief'); H2.put('me:Vampire Nighthawk');   // (the Thief first: its enters trigger bounces one of ours)
  const info = g2.castable(Object.assign(Object.create(b), { def: b.def.backDef, isCommander: false }), 'hand');
  check("the Burglar's Plot face castable with Vampire Nighthawk and Enigma Thief, no gap", !!info && H2.skips().length === 0, H2.skips());
  // the pair rule still holds: Enigma Thief shares no card type with our Islands alone
  const H3 = table(["Bilbo, Luckwearer // Burglar's Plot", 'Island x20'], ['Enigma Thief', 'Plains x8']), g3 = H3.G('me');
  g3.you.hand.slice().forEach(o => g3.move(o, 'library'));
  puts(H3, 'me', 'Island', 5); const b3 = H3.put("me:Bilbo, Luckwearer // Burglar's Plot", 'hand'); H3.put('op:Enigma Thief');
  check("with Enigma Thief the only nonland permanent: the Burglar's Plot face not castable, no gap", !g3.castable(Object.assign(Object.create(b3), { def: b3.def.backDef, isCommander: false }), 'hand') && H3.skips().length === 0, H3.skips());
});
console.log('"Discard your hand, then draw a card for each card you\'ve discarded this turn" with nothing to discard and none discarded this turn is not cast (a937 game 40 l474: Change of Fortune cast with an empty hand, drew nothing)');
row('Change of Fortune', () => {
  // (the pilot's priority of the card, as mainPhase's castOptions judges it: in the game 46, and cast)
  for (const held of [0, 2]) {
    const H = table(['Change of Fortune', 'Sire of Insanity', 'Hill Giant', 'Mountain x20']), g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Mountain', 4); const c = H.put('me:Change of Fortune', 'hand'); if (held) { H.put('me:Sire of Insanity', 'hand'); H.put('me:Hill Giant', 'hand'); }
    const pr = makePilot().priority(g, c);
    check(`${held} other cards in hand: Change of Fortune ${held ? 'worth casting' : 'not worth casting'}`, held ? pr > 0 : pr <= 0, pr);
  }
  // one discarded earlier this turn: it draws one
  const H = table(['Change of Fortune', 'Hill Giant', 'Mountain x20']), g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Mountain', 4); const c = H.put('me:Change of Fortune', 'hand'); g.discard(H.put('me:Hill Giant', 'hand'));
  check('a card discarded this turn already: worth casting with an empty hand', makePilot().priority(g, c) > 0, [H.z('me', 'graveyard'), makePilot().priority(g, c)]);
});
console.log('An opponent\'s "whenever a noncreature artifact is sacrificed or destroyed" damage counts against a payment that sacrifices one (a939 game 3: Jaws, Relentless Predator a gap, "filter: noncreature artifact sacrificed or destroyed")');
row('Jaws, Relentless Predator', () => {
  const H = table(['Mind Stone', 'Ornithopter', 'Island x20'], ['Jaws, Relentless Predator', 'Plains x8']), g = H.G('me');
  H.put('op:Jaws, Relentless Predator'); const ms = H.put('me:Mind Stone'), orn = H.put('me:Ornithopter');
  check('Mind Stone sacrificed: Jaws deals us 1', g.sacPing(ms) === 1, g.sacPing(ms));
  check('Ornithopter (an artifact creature): nothing', g.sacPing(orn) === 0, g.sacPing(orn));
  check('no gap', H.skips().length === 0, H.skips());
});
console.log('A pact\'s next-upkeep cost is planned on the mana our permanents really make (a943 game 45 l164: Pact of Negation on turn 4 with Mana Confluence, Hallowed Fountain, Badlands, Rakdos Signet and a Mox Opal without metalcraft: four mana for {3}{U}{U}, lost)');
row('Pact of Negation', () => {
  const { pactUnpayable } = require('../engine2/sim/pilot');
  for (const land of [false, true]) {
    const H = table(['Pact of Negation', 'Mana Confluence', 'Hallowed Fountain', 'Badlands', 'Rakdos Signet', 'Mox Opal', 'Island x20']), g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of ['Mana Confluence', 'Hallowed Fountain', 'Badlands', 'Rakdos Signet', 'Mox Opal']) H.put('me:' + n);
    if (land) H.put('me:Island');
    const p = H.put('me:Pact of Negation', 'hand');
    check(`${land ? 'an Island too: payable' : 'four mana from five permanents: unpayable'}`, pactUnpayable(g, p.def) === !land, pactUnpayable(g, p.def));
  }
});
console.log('A return to the battlefield passes over a card whose entering draws more than our library holds (a939 game 23: Yuna, Hope of Spira\'s end step returned Eidolon of Blossoms with an empty library: decked)');
row('Yuna, Hope of Spira', () => {
  for (const lib of [1, 6]) {
    const H = table(['Yuna, Hope of Spira', 'Eidolon of Blossoms', 'Plains x20']), g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Yuna, Hope of Spira'); H.put('me:Eidolon of Blossoms', 'graveyard');
    g.you.library.slice(lib).forEach(o => g.move(o, 'exile'));
    H.turn('me', {});
    const back = H.bf('me').some(n => /Eidolon of Blossoms/.test(n));
    check(`library ${lib} before the draw: Eidolon ${lib === 1 ? 'left in the graveyard, not decked' : 'returned'}`, lib === 1 ? !back && !g.eliminated && !g.you.lost : back, [H.bf('me'), g.you.library.length, H.log(/Yuna|Eidolon|draw/i, 8)]);
  }
});
console.log('An opponent\'s Contract, "Whenever enchanted creature attacks, it gets +2/+0 … if it\'s attacking one of your opponents. Otherwise, its controller loses 2 life", costs the attack at its controller (a945 game 50 l722: Doctor Doom at 3 life attacked the last opponent, Scriv, the Obligator, through its Contracts: out)');
row('Scriv, the Obligator', () => {
  for (const alone of [true, false]) {
    const { H, g } = turn(['Hill Giant', 'Mountain x20'], ['Scriv, the Obligator', 'Plains x8'], (H, g) => {
      H.put('me:Hill Giant'); H.put('op:Scriv, the Obligator'); g.you.life = 2;
      if (alone) { H.G('op2').you.life = 0; H.settle(); }
    });
    const hit = H.log(/attack with Hill Giant/, 9).length > 0;
    check(`${alone ? 'Scriv\'s player the last opponent: Hill Giant stays home' : 'another opponent: the attack costs nothing'}, alive at 2`, g.you.life === 2 && !g.eliminated && (alone ? !hit : true), [alone, hit, g.you.life, H.log(/attack|Contract|life/i, 8)]);
  }
});
console.log('A converted cast (more than meets the eye) passes the cast gates: at 1 life, no second spell beside our own Lotho, Corrupt Shirriff (a945 game 29 l586: Slicer cast converted as the second spell: out)');
row('Lotho, Corrupt Shirriff', () => {
  for (const life of [1, 10]) {
    const H = table(['Slicer, Hired Muscle // Slicer, High-Speed Antagonist', 'Lotho, Corrupt Shirriff', 'Lightning Bolt', 'Mountain x20']), g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Mountain', 4); H.put('me:Lotho, Corrupt Shirriff'); H.put('me:Lightning Bolt', 'hand');
    H.put('me:Slicer, Hired Muscle // Slicer, High-Speed Antagonist', 'hand'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { H.cast('me:Lightning Bolt', { aim: 'player:op' }); H.settle(); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), cast = log.some(s => /cast Slicer/.test(s));
    check(`life ${life}: Slicer ${life === 1 ? 'not cast, alive' : 'cast converted'}`, life === 1 ? !cast && !g.eliminated : cast, [cast, g.you.life, log.filter(s => /cast|Lotho|life/i.test(s)).slice(0, 8)]);
  }
});
console.log('A mode "Each creature deals 1 damage to its controller" that takes our last life with our own creatures is not the one chosen (a965 game 33 l495: Rakdos Charm chosen so at 3 life with three creatures: out)');
row('Rakdos Charm', () => {
  // (the pilot's mode choice itself, the card's own two modes with the damage one first, as the game's pick had it)
  const cs = require(path.join(__dirname, 'fixtures/parts/twin-a1-cards.json')).cards, rc = cs.find(c => c.name === 'Rakdos Charm');
  const opts = rc.ir.faces[0].abilities[0].effects[0].modes.options;
  for (const life of [3, 20]) {
    const H = table(['Rakdos Charm', 'Ob Nixilis, Captive Kingpin', 'Grizzly Bears', 'Vampire Nighthawk', 'Mountain x20'], ['Hill Giant x8', 'Plains x8']), g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of ['Ob Nixilis, Captive Kingpin', 'Grizzly Bears', 'Vampire Nighthawk']) H.put('me:' + n);
    puts(H, 'op', 'Hill Giant', 8); g.you.life = life;
    const src = H.put('me:Rakdos Charm', 'hand');
    const e = { op: 'modal', modes: { choose: 1, options: [opts[2], opts[0]] } };
    const pick = [].concat(makePilot().chooseModes(g, e, { src }));
    check(`life ${life}: ${life === 3 ? 'the graveyard mode, not three damage to us' : 'the damage mode'}`, life === 3 ? pick.length === 1 && pick[0] === 1 : pick[0] === 0, pick);
  }
});
console.log('Anyone\'s "Whenever a player plays a land, that player draws a card" is our draw when we play a land, and pays our draw tolls (a967 game 12 l677: Nekusar at 1 life played a Swamp beside its own Horn of Greed and Spiteful Visions: out)');
row('Horn of Greed', () => {
  for (const life of [3, 10]) {
    const { H, g } = turn(['Horn of Greed', 'Spiteful Visions', 'Swamp x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Horn of Greed'); H.put('me:Spiteful Visions'); H.put('me:Swamp', 'hand'); g.you.life = life;
    });
    const played = H.log(/^\[1\] play Swamp/, 9).length > 0;
    check(`life ${life}: ${life === 3 ? 'no land played, alive at 1' : 'a land played'}`, life === 3 ? !played && g.you.life === 1 && !g.eliminated : played, [played, g.you.life, H.log(/play|draws|damage/i, 8)]);
  }
});
console.log('A copy in our own turn is not of a creature whose end-step hit on "that player", with the ones at the table, takes our life (a967 game 8 l416: Cursed Mirror copied Titan Hunter at 6 life beside an opponent\'s Titan Hunter: 8 at our end step, out)');
row('Cursed Mirror', () => {
  for (const life of [6, 20]) {
    const H = table(['Cursed Mirror', 'Mountain x20'], ['Titan Hunter', 'Hill Giant', 'Plains x8']), g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('op:Titan Hunter'); H.put('op:Hill Giant'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    let copied = null;
    H.turn('me', { main1: () => { H.put('me:Cursed Mirror', 'hand'); H.cast('me:Cursed Mirror', { pool: 'RRR' }); H.settle(); const m = g.bf.find(o => o.frontDef && o.frontDef.name === 'Cursed Mirror'); copied = m ? m.def.name : null; } });
    check(`life ${life}: Cursed Mirror ${life === 6 ? 'copies Hill Giant, alive' : 'copies Titan Hunter'}`, life === 6 ? copied === 'Hill Giant' && !g.eliminated : copied === 'Titan Hunter', [copied, g.you.life, H.log(/copy|Titan Hunter/i, 6)]);
  }
});
console.log('"Exile the spell you cast" of a card cast from another player\'s exile is that card, in its owner\'s exile (a969 game 14: Taigam copied an opponent\'s Aura Gnarlid cast through Court of Locthwain; the time counters went on Rassilon and "if it doesn\'t have suspend" was a gap)');
row('Taigam, Master Opportunist', () => {
  const H = table(['Taigam, Master Opportunist', 'Lightning Bolt', 'Island x20'], ['Divination', 'Plains x8']), g = H.G('me'), o = H.G('op');
  H.put('me:Taigam, Master Opportunist'); H.t.active = g; g.you.spellsThisTurn = 0;
  H.cast('me:Lightning Bolt', { keepTurn: true, aim: 'op' });
  const dv = H.find('op:Divination', ['library', 'hand']); const n = g.borrow(o, dv); H.settle();
  for (const m of 'UUUCC') g.you.pool.push(m);
  const info = g.castable(n, 'exile'); if (info) { g.cast(n, info); H.settle(); }
  check('the borrowed Divination: in its owner\'s exile with four time counters and suspend, no gap', !!info && dv.zone === 'exile' && (dv.counters || {}).time === 4 && !!dv.gainedSuspend && !H.skips().some(x => /Taigam/.test(x)), [dv.zone, dv.counters, !!dv.gainedSuspend, H.skips()]);
});
console.log('A permanent is not cast in our turn when its own end-step trigger, the "otherwise" of an "if" the board fails, takes our life (a977 game 34 l1079: Unholy Annex cast at 1 life with no Demon, "Otherwise, you lose 2 life": out at that end step)');
row('Unholy Annex // Ritual Chamber', () => {
  for (const life of [2, 3]) {
    const { g, log } = turn(['Unholy Annex // Ritual Chamber', 'Swamp x20'], ['Plains x8'], (H, g) => {
      for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Unholy Annex // Ritual Chamber', 'hand'); g.you.life = life; });
    const cast = log.some(l => /cast Unholy Annex/.test(l));
    check(`life ${life}: Unholy Annex ${life === 2 ? 'held, alive' : 'cast'}`, life === 2 ? !cast && !g.eliminated : cast && g.you.life === 1, [cast, g.you.life]);
  }
});
console.log('A "you may discard a card. If you do, draw a card" is declined when the draw would empty the library (a977 game 26 l830: Artist\'s Talent looted in our upkeep with one card left: the draw step drew from the empty library)');
row("Artist's Talent", () => {
  for (const lib of [1, 5]) {
    const H = table(["Artist's Talent", 'Lightning Bolt', 'Mountain x20']), g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.put("me:Artist's Talent"); H.put('me:Mountain', 'hand'); H.put('me:Mountain', 'hand'); puts(H, 'me', 'Mountain', 8); H.put('me:Lightning Bolt', 'hand');
    while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    H.cast('me:Lightning Bolt', { aim: 'op' });
    check(`${lib} card${lib === 1 ? '' : 's'} left: ${lib === 1 ? 'no loot, the card stays' : 'loots'}`, g.you.library.length === lib - (lib === 1 ? 0 : 1), [g.you.library.length, H.log(/Artist|discard/, 4)]);
  }
});
console.log('Our attack trigger\'s "lose life equal to that permanent\'s mana value" is one at least (a981 game 13 l433: Jhoira, Weatherlight Corsair attacked at 1 life, took Sol Ring: out)');
row('Jhoira, Weatherlight Corsair', () => {
  for (const life of [1, 10]) {
    const { log } = turn(['Jhoira, Weatherlight Corsair', 'Swamp x20'], ['Sol Ring', 'Plains x8'], (H, g) => {
      const j = H.put('me:Jhoira, Weatherlight Corsair'); j.sick = false; g.you.life = life; });
    const atk = log.some(l => /attack with Jhoira/.test(l));
    check(`life ${life}: Jhoira ${life === 1 ? 'stays home' : 'attacks'}`, life === 1 ? !atk : atk, log.filter(l => /attack|life/.test(l)).slice(0, 4));
  }
});
console.log('A permanent whose own enters trigger exiles our library until a nonland card is not cast with only lands left in it (a987 game 34 l217: Q, Stacking the Deck recast with 78 Mountains left: all exiled, out at the next draw)');
row('Q, Stacking the Deck', () => {
  for (const spell of [false, true]) {
    const { g, log } = turn(['Q, Stacking the Deck', 'Hill Giant', 'Mountain x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:Q, Stacking the Deck', 'hand');
      if (!spell) g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const cast = log.some(l => /cast Q, Stacking the Deck/.test(l));
    check(`${spell ? 'a Hill Giant' : 'only Mountains'} in the library: ${spell ? 'cast' : 'held'}`, cast === spell && g.you.library.length > 0, [cast, g.you.library.length]);
  }
});
console.log('Our attack trigger\'s "for each flip you lose, it deals 2 damage to you" risks 2 at least (a989 game 10 l1313: Yusri, Fortune\'s Flame attacked at 1 life, one flip lost: out)');
row("Yusri, Fortune's Flame", () => {
  for (const life of [2, 10]) {
    const { log } = turn(["Yusri, Fortune's Flame", 'Island x20'], ['Plains x8'], (H, g) => {
      const y = H.put("me:Yusri, Fortune's Flame"); y.sick = false; g.you.life = life; });
    const atk = log.some(l => /attack with Yusri/.test(l));
    check(`life ${life}: Yusri ${life === 2 ? 'stays home' : 'attacks'}`, life === 2 ? !atk : atk, log.filter(l => /attack|life|flip/.test(l)).slice(0, 4));
  }
});
console.log('A manifest dread of our attack trigger takes two cards from our library (a993 game 2 l1147: Hauntwoods Shrieker attacked with two cards left: both gone, the next draw from an empty library)');
row('Hauntwoods Shrieker', () => {
  for (const lib of [2, 8]) {
    const { log } = turn(['Hauntwoods Shrieker', 'Swamp x20'], ['Plains x8'], (H, g) => {
      const s = H.put('me:Hauntwoods Shrieker'); s.sick = false; while (g.you.library.length > lib) g.move(g.you.library[0], 'exile'); });
    const atk = log.some(l => /attack with Hauntwoods Shrieker/.test(l));
    check(`${lib} cards left: Hauntwoods Shrieker ${lib === 2 ? 'stays home' : 'attacks'}`, lib === 2 ? !atk : atk, log.filter(l => /attack|manifest/.test(l)).slice(0, 4));
  }
});
console.log('Lethal combat damage coming at us: an ability of ours that only gains life is used (a995 game 36 l800: Hearthhull at 1 life, Zuran Orb in play, never used: out)');
row('Zuran Orb', () => {
  const H = table(['Zuran Orb', 'Forest x20'], ['Hill Giant x3', 'Plains x8']), g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.put('me:Zuran Orb'); puts(H, 'me', 'Forest', 6); const a = H.put('op:Hill Giant'); a.sick = false; g.you.life = 2; H.settle();
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  check('Hill Giant at 2 life: a land sacrificed for 2, alive at 1, the rest kept', !g.eliminated && g.you.life === 1 && g.bf.filter(o => o.def.isLand).length === 5, [g.you.life, g.eliminated, H.log(/Zuran|sacrifice/, 6)]);
});
console.log('"Target player reveals … If that library contains …, it deals 8 damage to that player": an opponent, the branch\'s damage read with the target (a414 game 12 l549: Gonti aimed Mindblaze at itself on 6 life: out)');
row('Mindblaze', () => {
  const H = table(['Mindblaze', 'Hill Giant', 'Swamp x20'], ['Hill Giant', 'Plains x8']), g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.put('me:Mindblaze', 'hand'); g.you.life = 6;
  H.cast('me:Mindblaze');
  check('an opponent reveals and takes 8; we keep our 6', g.you.life === 6 && !H.log(/me reveals/, 8).length && (H.G('op').you.life === 32 || H.G('op2').you.life === 32), [g.you.life, H.log(/Mindblaze|reveals|damage/, 6)]);
});
console.log('A "reveal until you reveal a card with that name … lose 1 life for each of the exiled cards" is not cast while the library is our life or more (a997 game 7 l105: Spoils of the Vault at 38 life, 88 cards left: 62 exiled, out)');
row('Spoils of the Vault', () => {
  for (const lib of [60, 12]) {
    const { g, log } = turn(['Spoils of the Vault', 'Hill Giant', 'Swamp x70'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 2); H.put('me:Spoils of the Vault', 'hand'); g.you.life = 30; while (g.you.library.length > lib) g.move(g.you.library[g.you.library.length - 1], 'exile'); });
    const cast = log.some(l => /cast Spoils of the Vault/.test(l));
    check(`${lib} cards left at 30 life: ${lib === 60 ? 'held' : 'cast'}`, cast === (lib === 12) && !g.eliminated, [cast, g.you.life]);
  }
});
console.log('An exile of ours (a blink) takes our permanent whose own upkeep trigger at its last counter loses us the game (a997 game 28 l1113: Ephemerate\'s rebound blinked Haliya beside Archfiend of the Dross with one oil counter: out)');
row('Archfiend of the Dross', () => {
  for (const oil of [1, 3]) {
    const H = table(['Archfiend of the Dross', 'Ephemerate', 'Haliya, Guided by Light', 'Plains x20']), g = H.G('me'), real = makePilot();
    const a = H.put('me:Archfiend of the Dross'); a.counters = { oil }; const h = H.put('me:Haliya, Guided by Light'); const e = H.put('me:Ephemerate', 'hand');
    const p = real.chooseOwnTargets(g, [h, a], 1, { op: 'exile', src: e }) || [];
    check(`${oil} oil counter${oil === 1 ? '' : 's'}: Ephemerate takes ${oil === 1 ? 'Archfiend' : 'Haliya'}`, p[0] === (oil === 1 ? a : h), p.map(o => o.def.name));
  }
});
console.log('An extra turn that ends in our loss is taken only when our attackers get through the blockers the opponents still have untapped (a999 game 54: Vivi Ornitier cast Last Chance into four untapped Rat Colonies and lost)');
row('Last Chance', () => {
  for (const tapped of [false, true]) {
    const { H, log } = turn(['Last Chance', 'Craw Wurm', 'Mountain x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 2); H.put('me:Craw Wurm'); const hg = H.put('op:Hill Giant'); hg.tapped = tapped; H.put('me:Last Chance', 'hand');
      for (const s of ['op', 'op2']) H.G(s).you.life = 3;
    });
    const cast = log.some(l => /cast Last Chance/.test(l));
    if (tapped) check('their only creature tapped: Last Chance cast (Craw Wurm 6 power against 6 life)', cast, log.slice(0, 8));
    else check('an untapped Hill Giant to chump Craw Wurm: Last Chance held', !cast, log.slice(0, 8));
  }
});

console.log('A blink of ours passes over a permanent whose return\'s own enters trigger takes all our life (a1001 game 1: Conjurer\'s Closet blinked Themberchaud at 7 life with 7 Mountains, its damage to each player killed us)');
row("Conjurer's Closet", () => {
  for (const life of [7, 40]) {
    const { log } = turn(["Conjurer's Closet", 'Themberchaud', 'Craw Wurm x20'], ['Grizzly Bears', 'Hill Giant x20'], (H, g) => {
      puts(H, 'me', 'Mountain', 7); H.put('me:Themberchaud'); H.put("me:Conjurer's Closet"); H.put('op:Grizzly Bears'); g.you.life = life;
    });
    const blink = log.some(l => /exile Themberchaud/.test(l));
    if (life === 7) check('at 7 life: Themberchaud not blinked, we live', !blink && !log.some(l => /me is out/.test(l)), log.filter(l => /Closet|Themberchaud|out/.test(l)));
    else check('at 40 life: Themberchaud blinked (7 to each player, the Bears die again)', blink, log.filter(l => /Closet|Themberchaud|out/.test(l)));
  }
});

console.log('Immortal Coil is not cast while the opposing creatures\' power could empty our graveyard through its prevention (a1007 game 26: cast with 2 cards there against 7 power, a 2-damage ping emptied it, Phage lost)');
row('Immortal Coil', () => {
  for (const gy of [2, 6]) {
    const { g, log } = turn(['Immortal Coil', 'Craw Wurm x40'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); H.put('me:Immortal Coil', 'hand'); H.put('op:Hill Giant'); H.put('op:Hill Giant');
      for (let i = 0; i < gy; i++) H.put('me:Craw Wurm', 'graveyard');
    });
    const cast = log.some(l => /\] cast Immortal Coil/.test(l));
    check(`graveyard of ${gy} against two Hill Giants (6 power): Coil ${gy > 6 ? 'cast' : 'held'}`, gy > 6 ? cast : !cast, log.filter(x => /cast|lose/.test(x)));
  }
  const { log } = turn(['Immortal Coil', 'Craw Wurm x40'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 4); H.put('me:Immortal Coil', 'hand'); H.put('op:Hill Giant'); H.put('op:Hill Giant');
    for (let i = 0; i < 7; i++) H.put('me:Craw Wurm', 'graveyard');
  });
  check('graveyard of 7 against 6 power: Coil cast', log.some(l => /\] cast Immortal Coil/.test(l)), log.filter(x => /cast|lose/.test(x)));
});

console.log('A copy of our spell whose loss is the target card\'s stat counts the losses our other copies on the stack already aim at (a1009 game 50: Codie and Veyran copied Reanimate at 9 life onto cards of mana value 4, 3 and 4: out)');
row('Reanimate', () => {
  const { g, log } = turn(['Reanimate', 'Swarm Intelligence', 'Craw Wurm', 'Hill Giant', 'Swamp x40'], null, (H, g) => {
    puts(H, 'me', 'Swamp', 2); H.put('me:Swarm Intelligence'); H.put('me:Reanimate', 'hand'); H.put('me:Craw Wurm', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); g.you.life = 8;
  });
  check('at 8 life: Reanimate and its copy bring back no more than 7 mana value in all, we live', !g.you.lost && !g.eliminated && g.you.life > 0 && log.some(x => /return Craw Wurm|return Hill Giant/.test(x)), [g.you.life, log.filter(x => /cast|return|targeting|copy|life/.test(x))]);
});

console.log('A cast whose cost its own reduction cuts is judged at that cost for our "if mana from a Treasure was spent to cast it, … lose 1 life" triggers (a1011 game 6: Prosper, at 2 life with only Treasures, cast Bloodsoaked Insight, {5}{B/R}{B/R} cut to 2, beside Smaug, Wicked Worm and Mastermind Plum: out)');
row('Mastermind Plum', () => {
  for (const life of [2, 3]) {
    const { g, log } = turn(['Frogmite', 'Mastermind Plum', 'Smaug, Wicked Worm', 'Craw Wurm x40'], null, (H, g) => {
      H.put('me:Mastermind Plum'); H.put('me:Smaug, Wicked Worm'); for (const t of g.bf.filter(o => (o.def.subLc || []).includes('treasure'))) g.move(t, 'exile');
      H.put('me:Frogmite', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      const TD = require(path.join(__dirname, '../engine2/sim/cards')).tokenDef; for (let i = 0; i < 3; i++) g.createToken(TD({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
    });
    const cast = log.some(l => /cast Frogmite/.test(l));
    if (life === 2) check('at 2 life: Frogmite (affinity leaves {1}, a Treasure pays it, 2 losses) held', !cast && !g.you.lost, log.slice(0, 8));
    else check('at 3 life: Frogmite cast, still in', cast && !g.you.lost, log.slice(0, 8));
  }
});

console.log('A copy of ours, or a cast, whose own enters trigger deals each player damage as large as our life, counted as many times as Panharmonicon makes it trigger, is not made (a1019 game 6: The Fire Crystal copied Themberchaud at 11 life with 6 Mountains beside Panharmonicon: 12 to us, out)');
row('The Fire Crystal', () => {
  const H = table(['The Fire Crystal', 'Themberchaud', 'Grizzly Bears', 'Panharmonicon', 'Mountain x30']); const g = H.G('me');
  puts(H, 'me', 'Mountain', 6); const th = H.put('me:Themberchaud'); const gb = H.put('me:Grizzly Bears'); H.put('me:The Fire Crystal'); H.put('me:Panharmonicon');
  g.you.life = 11; const real = makePilot();
  const pick = (real.chooseCreatures(g, [th, gb], 1, 'copy', {}) || [])[0], alone = real.chooseCreatures(g, [th], 1, 'copy', {}) || [];
  check('at 11 life beside Panharmonicon: the copy is of Grizzly Bears; Themberchaud alone (6 twice) is not copied', pick === gb && !alone.includes(th), [pick && pick.def.name, alone.map(o => o.def.name)]);
  for (const pan of [true, false]) {
    const { log } = turn(['Themberchaud', 'Panharmonicon', 'Craw Wurm x20'], ['Grizzly Bears', 'Hill Giant x20'], (H, g) => {
      puts(H, 'me', 'Mountain', 7); if (pan) H.put('me:Panharmonicon'); H.put('me:Themberchaud', 'hand'); H.put('op:Grizzly Bears'); g.you.life = 13;
    });
    const cast = log.some(l => /cast Themberchaud/.test(l));
    check(`Themberchaud cast at 13 life with 7 Mountains${pan ? ' beside Panharmonicon (14): held' : ' (7): cast'}`, pan ? !cast : cast, log.slice(0, 6));
  }
});

console.log('The AI\'s look-ahead at a splice card\'s effects is quiet on every seat (a1021 game 5: Fell Beast\'s Shriek weighed for a splice onto Over the Top logged "filter: the chosen creatures" as a gap on each opponent)');
row("Fell Beast's Shriek", () => {
  const H = table(["Fell Beast's Shriek", 'Over the Top', 'Mountain x20'], ['Hill Giant', 'Plains x8'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
  for (let i = 0; i < 6; i++) H.put('me:Mountain'); for (let i = 0; i < 6; i++) H.put('me:Island');
  const a = H.put('op:Hill Giant'), b = H.put('op2:Grizzly Bears'); H.put("me:Fell Beast's Shriek", 'hand'); H.put('me:Over the Top', 'hand');
  H.cast('me:Over the Top');
  const spliced = H.log(/splices it onto Over the Top/, 40).length > 0;
  check('spliced onto Over the Top: both chosen creatures tapped, no gap on any seat', spliced && a.tapped && b.tapped && !H.skips().length, [spliced, a.tapped, b.tapped, H.skips()]);
});

console.log('"With different names", a rule of a pick across several graveyard targets, is not read as a filter on one card when the AI weighs the spell (a1023 game 24: Behold the Sinister Six! weighed for casualty logged "filter: with different names")');
row('Behold the Sinister Six!', () => {
  const { H, log } = turn(['Behold the Sinister Six!', 'Anhelo, the Painter', 'Grizzly Bears', 'Hill Giant', 'Craw Wurm', 'Swamp x30'], null, (H, g) => {
    puts(H, 'me', 'Swamp', 7); H.put('me:Anhelo, the Painter'); H.put('me:Grizzly Bears'); H.put('me:Behold the Sinister Six!', 'hand');
    H.put('me:Hill Giant', 'graveyard'); H.put('me:Craw Wurm', 'graveyard');
  });
  const cast = log.some(l => /cast Behold the Sinister Six!/.test(l));
  check('cast with Anhelo\'s casualty on offer: Hill Giant and Craw Wurm back, no gap', cast && H.bf('me').some(n => /Hill Giant/.test(n)) && H.bf('me').some(n => /Craw Wurm/.test(n)) && !H.skips().length, [log.slice(0, 8), H.skips()]);
});

console.log('An optional return of our card to the battlefield is declined when its own enters trigger\'s loss takes all our life (a1027 game 50: Shirei, Shizo\'s Caretaker returned Dusk Legion Zealot at 1 life: out)');
row("Shirei, Shizo's Caretaker", () => {
  for (const life of [1, 3]) {
    const H = table(["Shirei, Shizo's Caretaker", 'Dusk Legion Zealot', 'Swamp x20']); const g = H.G('me');
    H.put("me:Shirei, Shizo's Caretaker"); const z = H.put('me:Dusk Legion Zealot'); H.settle(); g.you.life = life;
    g.move(z, 'graveyard'); H.settle(); H.turn('me', {});
    const back = H.bf('me').some(n => /Dusk Legion Zealot/.test(n));
    if (life === 1) check('at 1 life: Zealot left in the graveyard, we live', !back && g.you.life === 1 && !g.you.lost, [H.bf('me'), g.you.life]);
    else check('at 3 life: Zealot returned (3 to 2)', back && g.you.life === 2, [H.bf('me'), g.you.life]);
  }
});

console.log('A permanent whose enters trigger makes us sacrifice a creature counts our own dies triggers\' loss (a1031 game 8: Fleshbag Marauder cast at 1 life beside our Midnight Reaper, "deals 1 damage to you": out)');
row('Fleshbag Marauder', () => {
  for (const life of [1, 3]) {
    const { g, log } = turn(['Fleshbag Marauder', 'Midnight Reaper', 'Grizzly Bears', 'Swamp x30'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Midnight Reaper'); H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.put('me:Fleshbag Marauder', 'hand'); g.you.life = life;
    });
    const cast = log.some(l => /cast Fleshbag Marauder/.test(l));
    if (life === 1) check('at 1 life: Fleshbag Marauder held', !cast && !g.you.lost, log.slice(0, 8));
    else check('at 3 life: Fleshbag Marauder cast, still in', cast && !g.you.lost, log.slice(0, 8));
  }
});

console.log('Damage "to each player equal to the number of nonbasic lands that player controls" counts our nonbasic lands as our share (a1037 game 64: Conjurer\'s Closet blinked Sunspine Lynx at 1 life with two nonbasic lands: out)');
row('Sunspine Lynx', () => {
  const { g, log } = turn(["Conjurer's Closet", 'Sunspine Lynx', 'Terrain Generator x2', 'Craw Wurm x20'], ['Grizzly Bears', 'Hill Giant x20'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); H.put('me:Terrain Generator'); H.put('me:Terrain Generator'); H.put('me:Sunspine Lynx'); H.put("me:Conjurer's Closet"); g.you.life = 2;
  });
  check('at 2 life with two nonbasic lands: Sunspine Lynx not blinked, we live', !log.some(l => /exile Sunspine Lynx/.test(l)) && !g.you.lost && g.you.life === 2, log.filter(l => /Closet|Lynx|out/.test(l)));
});

console.log('An optional gain of ours is declined while a replacement turns our gains into losses (a1039 game 2: Sangromancer\'s "you may gain 3 life" at 2 life under an opponent\'s Plague Drone: out)');
row('Sangromancer', () => {
  for (const drone of [true, false]) {
    const H = table(['Sangromancer', 'Swamp x20'], ['Grizzly Bears', 'Plague Drone', 'Plains x8']); const g = H.G('me');
    H.put('me:Sangromancer'); const gb = H.put('op:Grizzly Bears'); if (drone) H.put('op:Plague Drone'); H.settle(); g.you.life = 2;
    H.G('op').move(gb, 'graveyard'); H.settle();
    if (drone) check('under Plague Drone: the gain declined, still at 2', g.you.life === 2 && !g.you.lost, [g.you.life, H.log(/Sangromancer|life|declines/, 20)]);
    else check('no Plague Drone: 3 life gained', g.you.life === 5, g.you.life);
  }
});

console.log('A converge loss counts the colours the payment would spend, not only its pips (a1043 g5: Kaalia at 3 life cast Painful Truths from a Mountain, a Plains and a Swamp: out)');
row('Painful Truths', () => {
  for (const [life, cast] of [[3, false], [4, true]]) {
    const { g, log } = turn(['Painful Truths', 'Craw Wurm x30'], null, (H, g) => { puts(H, 'me', 'Mountain', 1); puts(H, 'me', 'Plains', 1); puts(H, 'me', 'Swamp', 1); H.put('me:Painful Truths', 'hand'); g.you.life = life; });
    check(`at ${life} life, three colours up: Painful Truths ${cast ? 'cast' : 'held'}, alive`, /\] cast Painful Truths/.test(log.join('\n')) === cast && g.you.life > 0, log.filter(x => /cast|out|life/.test(x)));
  }
});

console.log('Immortal Coil\'s own graveyard-exile activation keeps back the opposing creatures\' power too (a1049 g1: Phage drew with 3 cards there against a 3/3, whose attack emptied it: lost)');
row('Immortal Coil', () => {
  for (const gy of [3, 7]) {
    const { g, log } = turn(['Immortal Coil', 'Craw Wurm x40'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
      for (let i = 0; i < gy; i++) H.put('me:Craw Wurm', 'graveyard');
      puts(H, 'me', 'Swamp', 2); H.put('me:Immortal Coil'); H.put('op:Hill Giant');
    });
    const act = log.some(l => /\] activate Immortal Coil/.test(l));
    check(`graveyard of ${gy} against a Hill Giant (3 power): Coil's draw ${gy > 5 ? 'taken' : 'held'}, ${g.you.graveyard.length} left`, gy > 5 ? act : !act, log.filter(x => /activate|exile|lose/.test(x)));
  }
});

console.log('A "this becomes a copy of target creature" activation is taken once a turn, not over and over (a1051 g15: Volrath, the Shapestealer copied the Imp, the Rats, the Imp … with every mana)');
row('Volrath, the Shapestealer', () => {
  const { g, log } = turn(['Volrath, the Shapestealer', 'Flesh-Eater Imp', 'Ichor Rats', 'Craw Wurm x30'], null, (H, g) => {
    puts(H, 'me', 'Swamp', 6); const v = H.put('me:Volrath, the Shapestealer'); const a = H.put('me:Flesh-Eater Imp'), b = H.put('me:Ichor Rats');
    for (const o of [a, b]) o.counters = Object.assign({}, o.counters, { '+1/+1': 1 });
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  const n = log.filter(l => /\] activate .*becomes a copy of/.test(l)).length;
  check(`six Swamps, two creatures with counters: Volrath's copy ability taken at most once (${n})`, n <= 1, log.filter(x => /activate|copy/.test(x)));
});

console.log('A copy\'s "target player" with a self-loss counts the loss the spell it copies already aims at us (a1053 g9: Codie, Ravenous Codex at 6 life copied Ancestral Craving, "Target player draws three cards and loses 3 life", both at us: out)');
row('Codie, Ravenous Codex', () => {
  const { g, log } = turn(['Codie, Ravenous Codex', 'Bloodline Recollector // Ancestral Craving', 'Craw Wurm x30'], null, (H, g) => {
    puts(H, 'me', 'Swamp', 4); H.put('me:Codie, Ravenous Codex'); const b = H.put('me:Bloodline Recollector // Ancestral Craving'); b.prepared = true; g.you.life = 6;
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  check('at 6 life, Codie out, the Recollector prepared: alive after Ancestral Craving and its copy', g.you.life > 0 && !log.some(l => /me is out/.test(l)), [g.you.life, log.filter(x => /cast|copy|out|target/.test(x))]);
});

console.log('A spell that first takes a card of a kind from our graveyard, the rest about "it", is not cast with none there (a1055 g37: Mordor on the March on turn 5, graveyard empty: "nothing to copy")');
row('Mordor on the March', () => {
  for (const gy of [0, 1]) {
    const { log } = turn(['Mordor on the March', 'Craw Wurm x30'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 4); puts(H, 'me', 'Mountain', 2); H.put('me:Mordor on the March', 'hand'); if (gy) H.put('me:Craw Wurm', 'graveyard');
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    });
    const cast = log.some(l => /\] cast Mordor on the March/.test(l));
    check(`${gy ? 'a Craw Wurm' : 'nothing'} in the graveyard: Mordor on the March ${gy ? 'cast' : 'held'}`, cast === !!gy, log.filter(x => /cast|copy|token/.test(x)));
  }
});

console.log('The graveyard-first spell gate reads a first exile with no target (a1059 game 51: Abstract Performance, "Exile the top four cards of your library …", priced in hand: crash)');
row('Abstract Performance', () => {
  const { log } = turn(['Abstract Performance', 'Craw Wurm x30'], null, (H, g) => {
    puts(H, 'me', 'Island', 6); H.put('me:Abstract Performance', 'hand');
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  check('six Islands, Abstract Performance in hand: the turn plays through', log.some(l => /Turn/.test(l)), log.filter(x => /cast|exile/.test(x)));
});

console.log('A token copy of ours is not made of a creature whose own enters loss takes all our life (a1061 g62: Echocasting Symposium\'s copy at 1 life took Boomer Scrapper, "Whenever this creature enters or attacks, you lose 1 life": out)');
row('Boomer Scrapper', () => {
  const { g, log } = turn(['Echocasting Symposium', 'Boomer Scrapper', 'Craw Wurm x30'], null, (H, g) => {
    puts(H, 'me', 'Island', 7); H.put('me:Boomer Scrapper'); H.put('me:Craw Wurm'); H.put('me:Echocasting Symposium', 'hand'); g.you.life = 1;
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  check('at 1 life, Boomer Scrapper and a Craw Wurm out: the copy is not of the Scrapper, alive', g.you.life > 0 && !log.some(l => /targeting Boomer Scrapper/.test(l)), [g.you.life, log.filter(x => /cast|copy|target|out/.test(x))]);
});

console.log('A "target opponent reveals their hand" then discard goes to an opponent with cards in hand (a1049 g27: Duress aimed at Homer with an empty hand while another opponent held seven)');
row('Duress', () => {
  for (const emptyOp of ['op', 'op2']) {
    const fullOp = emptyOp === 'op' ? 'op2' : 'op';
    const { H, log } = turn(['Duress', 'Craw Wurm x30'], ['Painful Truths x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 1); H.put('me:Duress', 'hand');
      for (const s of ['op', 'op2']) H.G(s).you.hand.slice().forEach(o => H.G(s).move(o, 'library'));
      for (let i = 0; i < 3; i++) H.put(fullOp + ':Painful Truths', 'hand');
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    }, ['Painful Truths x3', 'Plains x8']);
    const full = H.G(fullOp), hit = log.some(l => new RegExp(full.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "'s hand revealed: [1-9]").test(l));
    check(`${emptyOp}'s hand empty, ${fullOp} holds 3: Duress reveals ${fullOp}'s`, hit, log.filter(x => /cast|reveal|discard/.test(x)));
  }
});

console.log('A loss equal to the card\'s stat is not weighed while a loss can\'t matter (a1063 g40: Reanimate at -9 life under an opponent\'s Abyssal Persecutor took nothing)');
row('Reanimate', () => {
  const { g, log } = turn(['Reanimate', 'Craw Wurm x30'], ['Abyssal Persecutor', 'Plains x8'], (H, g) => {
    H.put('op:Abyssal Persecutor'); puts(H, 'me', 'Swamp', 1); H.put('me:Craw Wurm', 'graveyard'); H.put('me:Reanimate', 'hand'); g.you.life = -5;
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  check('at -5 life beside an opponent\'s Abyssal Persecutor: Reanimate returns the Craw Wurm', g.bf.some(o => o.def.name === 'Craw Wurm'), log.filter(x => /cast|Reanimate|battlefield/.test(x)));
});

console.log('A land an opponent\'s Aura makes us lose life on tapping pays last, never for our last life (a1071 g35: Eriette at 2 life tapped the Plains under Corrupted Roots, "its controller loses 2 life": out)');
row('Corrupted Roots', () => {
  const { g, log } = turn(['Savannah Lions', 'Craw Wurm x30'], ['Corrupted Roots', 'Plains x8'], (H, g) => {
    const p1 = H.put('me:Plains'); H.put('me:Plains'); const cr = H.put('op:Corrupted Roots'); cr.attachedTo = p1;
    H.put('me:Savannah Lions', 'hand'); g.you.life = 2;
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  check('at 2 life, two Plains, one under Corrupted Roots: Savannah Lions cast from the other, alive', g.bf.some(o => o.def.name === 'Savannah Lions') && g.you.life === 2, [g.you.life, log.filter(x => /cast|life|Roots|out/.test(x))]);
});

console.log('A fixed loss of ours, "each player" ones too, counts each copy our own "copy it" cast triggers make (a1075 g43: Codie, Ravenous Codex at 3 life cast Vandal\'s Edit prepared, "Each player loses 2 life", copied: out)');
row('Defacing Duskmage // Vandal\'s Edit', () => {
  for (const [life, cast] of [[3, false], [5, true]]) {
    const { g, log } = turn(['Codie, Ravenous Codex', 'Defacing Duskmage // Vandal\'s Edit', 'Craw Wurm x30'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 2); puts(H, 'me', 'Plains', 2); H.put('me:Codie, Ravenous Codex'); const b = H.put('me:Defacing Duskmage // Vandal\'s Edit'); b.prepared = true; g.you.life = life;
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    });
    const did = log.some(l => /\] cast Vandal's Edit/.test(l));
    check(`at ${life} life, Codie out, the Duskmage prepared: Vandal's Edit ${cast ? 'cast' : 'held'}, alive`, did === cast && g.you.life > 0, [g.you.life, log.filter(x => /cast|copy|out/.test(x))]);
  }
});

console.log('Below 1 life, our removal never takes the permanent that keeps us in the game (a1075 g58: Lord of the Nazgûl copied Chain of Vapor onto an opponent\'s Abyssal Persecutor at 0 or less life: out)');
row('Chain of Vapor', () => {
  const { g, log } = turn(['Chain of Vapor', 'Craw Wurm x30'], ['Abyssal Persecutor', 'Craw Wurm', 'Plains x8'], (H, g) => {
    H.put('op:Abyssal Persecutor'); H.put('op:Craw Wurm'); puts(H, 'me', 'Island', 1); H.put('me:Chain of Vapor', 'hand'); g.you.life = -3;
    for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
  });
  check('at -3 life beside an opponent\'s Abyssal Persecutor: Chain of Vapor not aimed at the Persecutor, still in the game', !log.some(l => /bounce .*Abyssal Persecutor|targeting .*Abyssal Persecutor/.test(l)) && !g.eliminated, log.filter(x => /cast|bounce|target|out/.test(x)));
});

console.log('A copy of a spell cast at one thing spreads to another (a1075 g9: Swarm Intelligence copied Swords to Plowshares onto the same Angel of Indemnity the original took)');
row('Swarm Intelligence', () => {
  const H = table(['Swarm Intelligence', 'Swords to Plowshares', 'Island x20'], ['Craw Wurm', 'Hill Giant', 'Plains x8']); const g = H.G('me');
  H.put('me:Swarm Intelligence'); const w = H.put('op:Craw Wurm'), h = H.put('op:Hill Giant');
  const sp = H.put('me:Swords to Plowshares', 'hand'); H.turn('me', { main1: () => {
    for (const m of ['W', 'W']) g.you.pool.push(m);
    const info = g.castable(sp, 'hand'); if (info) g.cast(sp, info, { target: w }); H.settle();
  } });
  const ex = o => o.zone === 'exile' || (H.G('op').you.exile || []).includes(o);
  check('Swords cast at Craw Wurm, copied: the copy takes Hill Giant, both exiled', ex(w) && ex(h), [H.log(/Swords|exile|copy/, 10)]);
});

console.log('"It\'s a Spirit Detective. (It\'s no longer a Human.)" after a return sets its creature types (a1093 g50: Otherworldly Escort came back a Human, so its "if it\'s not a Spirit" returned it a second time)');
row('Otherworldly Escort', () => { const F = require('../engine2/sim/filter');
  const H = table(['Otherworldly Escort', 'Plains x8']); const g = H.G('me');
  const e = H.put('me:Otherworldly Escort'); g.destroy(e); H.settle();
  const e2 = g.you.battlefield.find(o => o.def.name === 'Otherworldly Escort');
  check('dies once: back with four charge counters, a Spirit Detective, no Human', !!e2 && (e2.counters || {}).charge === 4 && F.hasSub(g, e2, 'spirit') && F.hasSub(g, e2, 'detective') && !F.hasSub(g, e2, 'human'), e2 && F.subsOf(g, e2));
  if (e2) { g.destroy(e2); H.settle(); }
  check('dies again as a Spirit: stays in the graveyard', !g.you.battlefield.some(o => o.def.name === 'Otherworldly Escort'), H.log(/Escort/, 6));
});

console.log('A permanent that hurts us each upkeep is given away at a token\'s cost when its damage is lethal by our next upkeep (a1095 g46: Darien, King of Kjeldor at 1 life beside 14 Soldiers kept Jinxed Idol, died to its upkeep 2)');
row('Jinxed Idol', () => {
  for (const life of [3, 30]) {
    const { g, H, log } = turn(['Jinxed Idol', 'Grizzly Bears', 'Craw Wurm x30'], ['Plains x8'], (H, g) => {
      H.put('me:Jinxed Idol'); H.put('me:Grizzly Bears'); puts(H, 'me', 'Plains', 2); g.you.life = life;
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    });
    H.settle(); const gave = !g.eliminated && ['op', 'op2'].some(s => H.G(s).bf.some(o => o.def.name === 'Jinxed Idol'));
    if (life === 3) check('at 3 life, 1 after its upkeep 2: Grizzly Bears sacrificed, the Idol given to an opponent', gave, [log.slice(-6), H.log(/Idol|control/, 6), H.skips(), ['me','op','op2'].map(s => H.G(s).bf.filter(o => /Idol/.test(o.def.name)).map(o => s + ':' + o.zone)), g.eliminated]);
    else check('at 30 life: the Idol and Grizzly Bears kept', g.you.battlefield.some(o => o.def.name === 'Jinxed Idol') && g.you.battlefield.some(o => o.def.name === 'Grizzly Bears'), log.slice(-6));
  }
});

console.log('A prevention fog is not cast when every attacker\'s damage can\'t be prevented (a1099 g40: Fog cast beside an opponent\'s Sunspine Lynx, "Damage can\'t be prevented.": all of it through)');
row('Sunspine Lynx', () => {
  for (const lynx of [true, false]) {
    const H = table(['Fog', 'Forest x20'], ['Craw Wurm x2', 'Sunspine Lynx', 'Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    puts(H, 'me', 'Forest', 1); H.put('me:Fog', 'hand'); g.you.life = 10;
    const w1 = H.put('op:Craw Wurm'), w2 = H.put('op:Craw Wurm'); w1.sick = w2.sick = false; if (lynx) H.put('op:Sunspine Lynx');
    const n0 = H.log(/./, 99999).length;
    H.turn('op', { attack: [['op:Craw Wurm', 'me'], ['op:Craw Wurm', 'me']] });
    const cast = H.log(/./, 99999).slice(n0).some(l => /cast Fog/.test(l));
    if (lynx) check('Sunspine Lynx on their side: Fog kept', !cast, H.log(/Fog|attack|life/, 8));
    else check('no Lynx: Fog cast at 12 coming at 10 life', cast, H.log(/Fog|attack|life/, 8));
  }
});

console.log('A Room door is not unlocked when the lands it taps under a tapped-for-mana toll take our life (a1101 g63: Ob Nixilis, Captive Kingpin at 4 life unlocked Warped Space, {4}{R}{R}, under its own Manabarbs: out)');
row('Charred Foyer // Warped Space', () => {
  for (const life of [5, 20]) {
    const { g, log } = turn(['Charred Foyer // Warped Space', 'Manabarbs', 'Craw Wurm x30'], ['Plains x8'], (H, g) => {
      H.put('me:Charred Foyer // Warped Space'); H.put('me:Manabarbs'); puts(H, 'me', 'Mountain', 6); g.you.life = life;
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    });
    const un = log.some(l => /unlock Warped Space/.test(l));
    if (life === 5) check('at 5 life under Manabarbs: Warped Space kept locked, still in the game', !un && !g.eliminated, log.filter(x => /unlock|damage|out/.test(x)).slice(-8));
    else check('at 20 life: Warped Space unlocked', un, log.slice(-6));
  }
});

console.log('A creature card put onto the battlefield is not one whose own enters loss takes our life (a1103 g6: Olivia, Crimson Bride at 4 life returned Champion of Dusk, "you draw X cards and you lose X life, where X is the number of Vampires you control", beside 13 Vampires: out)');
row('Olivia, Crimson Bride', () => {
  const H = table(['Olivia, Crimson Bride', 'Champion of Dusk', 'Hill Giant', 'Vampire Nighthawk x5', 'Swamp x20'], ['Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const ol = H.put('me:Olivia, Crimson Bride'); ol.sick = false; for (let i = 0; i < 5; i++) H.put('me:Vampire Nighthawk');
  H.put('me:Champion of Dusk', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); g.you.life = 6;
  H.turn('me', { attack: [['me:Olivia, Crimson Bride', 'op']] });
  check('at 6 life with six Vampires: Hill Giant returned, not Champion of Dusk', !g.eliminated && g.you.graveyard.some(o => o.def.name === 'Champion of Dusk'), [H.log(/Olivia|return|Champion|draws|Hill Giant/, 8), g.you.life]);
});

console.log('A cast drain\'s gain that comes back at us is counted as the drainer\'s gain replacements make it (a1107 g33: Notion Rain cast at 8 life into Kambal, Consul of Allocation beside Rhox Faithmender and Vito, Thorn of the Dusk Rose: 2 gained became 4, 4 lost, out)');
row('Rhox Faithmender', () => {
  for (const [life, cast] of [[8, false], [9, true]]) {
    const { g, log } = turn(['Notion Rain', 'Craw Wurm x30'], ['Kambal, Consul of Allocation', 'Vito, Thorn of the Dusk Rose', 'Rhox Faithmender', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 2); puts(H, 'me', 'Swamp', 1); H.put('me:Notion Rain', 'hand'); g.you.life = life;
      H.put('op:Kambal, Consul of Allocation'); H.put('op:Vito, Thorn of the Dusk Rose'); H.put('op:Rhox Faithmender');
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    });
    const did = log.some(l => /cast Notion Rain/.test(l));
    check(`Notion Rain at ${life} life (toll 2 + 4, its own 2): ${cast ? 'cast' : 'held'}, alive`, did === cast && !g.eliminated, [log.filter(x => /cast|life|out/.test(x)).slice(-6), g.you.life]);
  }
});

console.log('"If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost" is the cast\'s cost, not a payment as the trigger resolves (a1109 g30: Nashi, Moon Sage\'s Scion hit at 2 life and paid 2: out)');
row("Nashi, Moon Sage's Scion", () => {
  const H = table(["Nashi, Moon Sage's Scion", 'Hill Giant x20'], ['Forest x20'], ['Hill Giant x20']); const g = H.G('me');
  const n = H.put("me:Nashi, Moon Sage's Scion"); n.sick = false; g.you.life = 5;
  for (const s of ['me', 'op2']) { const L = H.G(s).you.library; for (const o of L.filter(x => x.def.isLand)) H.G(s).move(o, 'exile'); }
  { const L = H.G('op').you.library; for (const o of L.filter(x => !x.def.isLand)) H.G('op').move(o, 'exile'); }   // (a land of theirs to play, as a1109 g30's Overgrown Tomb)
  H.turn('me', { attack: [["me:Nashi, Moon Sage's Scion", 'op']] });
  check('Nashi hits at 5 life: the top cards exiled, no life paid for them', g.you.life === 5 && !g.eliminated && H.log(/Nashi/, 20).some(l => /triggers/.test(l)), [g.you.life, H.log(/Nashi|pay|exile/, 8)]);
});

console.log('A blink does not take a creature whose enters damage to our other creatures comes back at us under our Repercussion (a1123 g46: Conjurer\'s Closet blinked Themberchaud at 7 life with 5 Mountains beside Repercussion and Stuffy Doll: out)');
row('Repercussion', () => {
  for (const rep of [true, false]) {
    const { g, log } = turn(['Themberchaud', "Conjurer's Closet", 'Repercussion', 'Grizzly Bears', 'Craw Wurm x30'], ['Plains x8'], (H, g) => {
      H.put('me:Themberchaud'); H.put("me:Conjurer's Closet"); if (rep) H.put('me:Repercussion'); H.put('me:Grizzly Bears'); puts(H, 'me', 'Mountain', 5); g.you.life = rep ? 7 : 20;
      for (const o of g.you.library.filter(x => x.def.isLand)) g.move(o, 'exile');
    });
    const blinked = log.some(l => /exile Themberchaud/.test(l));
    if (rep) check('Repercussion out, 7 life: Themberchaud not blinked, still in the game', !blinked && !g.eliminated, log.filter(x => /Themberchaud|damage|out/.test(x)).slice(-6));
    else check('no Repercussion, 20 life: Themberchaud blinked', blinked && !g.eliminated, log.filter(x => /Themberchaud|Closet|damage|out/.test(x)).slice(-8));
  }
});

console.log('"Deals that much damage" after "if you sacrificed one or more permanents this turn" is the permanents sacrificed (a903: Sawblade Skinripper\'s end-step trigger was a gap)');
row('Sawblade Skinripper', () => {
  const H = table(['Sawblade Skinripper', 'Grizzly Bears', 'Hill Giant', 'Swamp x20'], ['Plains x8']); const g = H.G('me');
  H.put('me:Sawblade Skinripper'); const b = H.put('me:Grizzly Bears'), h = H.put('me:Hill Giant');
  H.turn('me', { main1: () => { g.sacrifice(b); g.sacrifice(h); } });
  const lost = 40 - Math.min(H.G('op').you.life, H.G('op2').you.life);
  check('two permanents sacrificed: 2 damage at the end step, no gap', lost === 2 && !H.skips().some(x => /Skinripper/.test(x)), [H.life(), H.skips(), H.log(/Skinripper|damage/, 6)]);
});

console.log('"Choose two target creatures controlled by the same opponent" needs two of one opponent\'s (a903 game 8: Trial of Agony cast at an opponent with one creature: "no target is still legal")');
row('Trial of Agony', () => {
  for (const two of [false, true]) {
    const { H, log } = turn(['Trial of Agony', 'Craw Wurm x20'], ['Hill Giant x2', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 2); H.put('me:Trial of Agony', 'hand'); H.put('op:Hill Giant'); if (two) H.put('op:Hill Giant'); H.put('op2:Grizzly Bears');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Grizzly Bears', 'Forest x8']);
    const cast = log.some(l => /cast Trial of Agony/.test(l));
    if (two) check('two Hill Giants of one opponent: cast, one takes 5', cast && !log.some(l => /no target is still legal/.test(l)), log);
    else check('one creature each: not cast', !cast, log);
  }
});

console.log('A search for a coloured kind of card our library lacks is not cast (a901 game 16: Merchant Scroll, "a blue instant card", cast with none left: "finds nothing")');
row('Merchant Scroll', () => {
  for (const opt of [false, true]) {
    const { H, log } = turn(['Merchant Scroll', 'Opt', 'Lightning Bolt', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 2); H.put('me:Merchant Scroll', 'hand');
      g.you.library.filter(o => o.def.isLand || (!opt && o.def.name === 'Opt')).forEach(o => g.move(o, 'exile'));
      for (const n of ['Opt', 'Lightning Bolt']) { const c = g.you.library.find(o => o.def.name === n); if (c) { g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.push(c); } }
    });
    const cast = log.some(l => /cast Merchant Scroll/.test(l));
    if (opt) check('Opt in the library: cast, finds it', cast && !log.some(l => /finds nothing/.test(l)), log);
    else check('only a red instant: held', !cast, log);
  }
});

console.log('A blink is not taken on a permanent whose own enters-trigger draws from a library too small (a901 game 30: Displacer Kitten blinked Spelunking, "draw a card, then you may put a land card …", with one card left: decked)');
row('Displacer Kitten', () => {
  for (const lib of [2, 20]) {
    const { H, log } = turn(['Displacer Kitten', 'Spelunking', 'Swords to Plowshares', 'Craw Wurm x30'], ['Serra Angel', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 2); H.put('me:Displacer Kitten'); H.put('me:Spelunking'); H.put('me:Swords to Plowshares', 'hand'); H.put('op:Serra Angel');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.library.slice(lib).forEach(o => g.move(o, 'exile'));
    });
    const blinked = log.some(l => /exile Spelunking/.test(l));
    if (lib > 2) check('a full library: Spelunking blinked', blinked, log);
    else check('one card left after the draw: Spelunking not blinked', !blinked && log.some(l => /cast Swords to Plowshares/.test(l)), log);
  }
});

console.log('"Exile all creature cards from target player\'s graveyard" is not cast with none in an opponent\'s graveyard (a899 game 17: Crypt Incursion cast at an opponent\'s graveyard of Path to Exile, Arid Mesa and Lightning Helix)');
row('Crypt Incursion', () => {
  for (const cr of [false, true]) {
    const { H, log } = turn(['Crypt Incursion', 'Hill Giant', 'Craw Wurm x20'], ['Hill Giant', 'Lightning Bolt', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Crypt Incursion', 'hand'); H.put('me:Hill Giant', 'graveyard'); H.put('op:Lightning Bolt', 'graveyard'); if (cr) H.put('op:Hill Giant', 'graveyard');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Lightning Bolt', 'Forest x8']);
    const cast = log.some(l => /cast Crypt Incursion/.test(l));
    if (cr) check('a Hill Giant in the opponent\'s graveyard: cast, exiled, 3 life', cast && H.G('me').you.life === 43, [log, H.life()]);
    else check('no creature in an opponent\'s graveyard: held', !cast, log);
  }
});

console.log('A search for a kind of card the words name and our library lacks is not cast (a891 game 28: Summoner\'s Pact cast with no creature left in the library, "finds nothing")');
row("Summoner's Pact", () => {
  for (const wurm of [false, true]) {
    const { H, log } = turn(["Summoner's Pact", 'Craw Wurm', 'Opt x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 4); H.put("me:Summoner's Pact", 'hand');
      g.you.library.filter(o => o.def.isLand || (!wurm && o.def.name === 'Craw Wurm')).forEach(o => g.move(o, 'exile'));
      const w = g.you.library.find(o => o.def.name === 'Craw Wurm'); if (w) { g.you.library.splice(g.you.library.indexOf(w), 1); g.you.library.push(w); }
    });
    const cast = log.some(l => /cast Summoner's Pact/.test(l));
    if (wurm) check('Craw Wurm in the library: cast, finds it', cast && !log.some(l => /finds nothing/.test(l)), log);
    else check('no creature in the library: held', !cast, log);
  }
});

console.log('A spell cast in the middle of another passes over the permanents of an opponent it already put at 0 life (a899 game 19: Electrodominance put Doctor Doom, King of Latveria at -2, then its free Cyclonic Rift aimed at Doom\'s Loki, the Deceiver and fizzled)');
row('Electrodominance', () => {
  const { H, log } = turn(['Electrodominance', 'Cyclonic Rift', 'Craw Wurm x20'], ['Craw Wurm x3', 'Serra Angel x2', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Island', 3); H.put('me:Electrodominance', 'hand'); H.put('me:Cyclonic Rift', 'hand');
    for (let i = 0; i < 3; i++) H.put('op:Craw Wurm'); H.put('op:Serra Angel'); H.put('op:Serra Angel'); H.G('op').you.life = 3; H.put('op2:Hill Giant');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  }, ['Hill Giant', 'Forest x8']);
  check('the opponent at 0 out; the free Cyclonic Rift bounces op2\'s Hill Giant, no fizzle', log.some(l => /cast Cyclonic Rift/.test(l)) && !log.some(l => /fizzles/.test(l)) && !H.bf('op2').some(n => /Hill Giant/.test(n)), [log, H.bf('op2')]);
});

console.log('A spell that lets our lands be sacrificed for mana is cast only for what that mana reaches (a897 game 29: Rain of Filth on turn 1 with one Swamp, nothing to spend it on)');
row('Rain of Filth', () => {
  for (const sw of [1, 4]) {
    const { H, log } = turn(['Rain of Filth', 'Demonic Tutor', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', sw); H.put('me:Rain of Filth', 'hand'); H.put('me:Demonic Tutor', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast Rain of Filth/.test(l));
    if (sw > 1) check('four Swamps and a Craw Wurm drawn (its mana reaches the Wurm): cast', cast, log);
    else check('one Swamp, only Demonic Tutor: held', !cast, log);
  }
  // tw a909 game 3 (Rain of Filth cast on turn 2 with Healing Grace, an instant held for a reply, the only card in reach): held
  { const { log } = turn(['Rain of Filth', 'Healing Grace', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 1); H.put('me:Rain of Filth', 'hand'); H.put('me:Healing Grace', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    check('one Swamp, only the instant Healing Grace: held', !log.some(l => /cast Rain of Filth/.test(l)), log); }
});

console.log('A search of our library for a card type it holds none of is not cast (a891 game 19: Fabricate cast after Skyship Weatherlight exiled every artifact: "finds nothing")');
row('Fabricate', () => {
  for (const ring of [false, true]) {
    const { H, log } = turn(['Fabricate', 'Sol Ring', 'Hill Giant x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 3); H.put('me:Fabricate', 'hand');
      g.you.library.filter(o => o.def.isLand || (!ring && o.def.name === 'Sol Ring')).forEach(o => g.move(o, 'exile'));
      const sr = g.you.library.find(o => o.def.name === 'Sol Ring'); if (sr) { g.you.library.splice(g.you.library.indexOf(sr), 1); g.you.library.push(sr); }
    });
    const cast = log.some(l => /cast Fabricate/.test(l));
    if (ring) check('Sol Ring in the library: cast, finds it', cast && !log.some(l => /finds nothing/.test(l)), log);
    else check('no artifact in the library: held', !cast, log);
  }
});

console.log('Forbidden Crypt waits for a graveyard that lasts (a897 game 84: cast with an empty graveyard, Blim, Comedic Genius lost at the next draw)');
row('Forbidden Crypt', () => {
  for (const gy of [0, 10]) {
    const { H, log } = turn(['Forbidden Crypt', 'Hill Giant x30'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 5); H.put('me:Forbidden Crypt', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      for (let i = 0; i < gy; i++) g.move(g.you.library[0], 'graveyard');
    });
    const cast = log.some(l => /cast Forbidden Crypt/.test(l));
    if (gy) check('ten cards in the graveyard: cast', cast, log);
    else check('empty graveyard: held', !cast, log);
  }
});

console.log('A defeated Siege whose free cast an opponent\'s tax makes cost mana we lack stays in exile, no gap (a835 game 63: Invasion of Ikoria under Grand Arbiter Augustin IV)');
row('Invasion of Ikoria // Zilortha, Apex of Ikoria', () => {
  for (const mana of [0, 1]) {
    const H = table(['Invasion of Ikoria // Zilortha, Apex of Ikoria', 'Forest x20'], ['Grand Arbiter Augustin IV', 'Plains x8']); const g = H.G('me');
    H.put('op:Grand Arbiter Augustin IV'); if (mana) H.put('me:Forest');
    const o = H.put('me:Invasion of Ikoria // Zilortha, Apex of Ikoria'); o.counters = { defense: 0 }; H.settle();
    const bf = H.bf('me').some(n => /Zilortha, Apex/.test(n));
    if (mana) check('a Forest open: Zilortha cast for the {1} tax', bf && H.skips().length === 0, [H.bf('me'), H.skips()]);
    else check('no mana: Zilortha stays in exile, no gap', !bf && H.z('me', 'exile').some(n => /Ikoria/.test(n)) && H.skips().length === 0, [H.z('me', 'exile'), H.skips(), H.log(/Zilortha|Ikoria/, 4)]);
  }
});

console.log('A defeated Siege whose free cast an opponent\'s lock forbids stays in exile, no gap (a897 game 79: Invasion of Zendikar defeated in combat beside Marisi, Breaker of the Coil, "Your opponents can\'t cast spells during combat")');
row('Invasion of Zendikar // Awakened Skyclave', () => {
  for (const combat of [true, false]) {
    const H = table(['Invasion of Zendikar // Awakened Skyclave', 'Forest x20'], ['Marisi, Breaker of the Coil', 'Plains x8']); const g = H.G('me');
    H.put('op:Marisi, Breaker of the Coil');
    const o = H.put('me:Invasion of Zendikar // Awakened Skyclave'); if (combat) g.phase = 'combat'; o.counters = { defense: 0 }; H.settle();
    const bf = H.bf('me').some(n => /Awakened Skyclave/.test(n));
    if (combat) check('in combat under Marisi: stays in exile, no gap', !bf && H.z('me', 'exile').some(n => /Zendikar/.test(n)) && H.skips().length === 0, [H.z('me', 'exile'), H.skips()]);
    else check('outside combat: Awakened Skyclave cast', bf && H.skips().length === 0, [H.bf('me'), H.skips()]);
  }
});

console.log('A spell paid for by sacrificing what it counts is judged without it (a835 game 19: Shamanic Revelation cast by sacrificing the only creature, an Eldrazi Scion, drew nothing)');
row('Shamanic Revelation', () => {
  for (const wurm of [false, true]) {
    const { H, log } = turn(['Shamanic Revelation', 'From Beyond', 'Craw Wurm', 'Hill Giant x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 4); H.put('me:From Beyond'); if (wurm) H.put('me:Craw Wurm'); H.put('me:Shamanic Revelation', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast Shamanic Revelation/.test(l));
    if (wurm) check('beside Craw Wurm: cast (sacrificing the Scion), draws 1', cast && H.z('me', 'hand').filter(n => n === 'Hill Giant').length === 2, [log, H.z('me', 'hand')]);
    else check('the Scion the only creature: held, the Scion kept', !cast && H.bf('me').includes('Eldrazi Scion'), [log, H.bf('me')]);
  }
});

console.log('No pay to copy our spell whose only targets are cards in our graveyard the spell takes (a837 game 57: Riku of Two Reflections copied Shreds of Sanity onto its only target, Call to Mind; the copy discarded a card, the spell fizzled)');
row('Riku of Two Reflections', () => {
  for (const two of [false, true]) {
    const { H, log } = turn(['Riku of Two Reflections', 'Shreds of Sanity', 'Call to Mind x2', 'Wild Ricochet', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 3); puts(H, 'me', 'Mountain', 3); H.put('me:Riku of Two Reflections'); H.put('me:Shreds of Sanity', 'hand'); H.put('me:Wild Ricochet', 'hand');
      H.put('me:Call to Mind', 'graveyard'); if (two) H.put('me:Call to Mind', 'graveyard');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast Shreds of Sanity/.test(l)), copied = log.some(l => /copy Shreds of Sanity/.test(l));
    if (two) check('two Call to Minds: cast and copied, both back', cast && copied && H.z('me', 'hand').filter(n => n === 'Call to Mind').length >= 1 && !log.some(l => /fizzles/.test(l)), [log, H.z('me', 'hand')]);
    else check('one Call to Mind: cast, Riku does not pay to copy it', cast && !copied && !log.some(l => /fizzles/.test(l)), log);
  }
});

console.log('Below 1 life, no overload that bounces the permanent keeping us in the game (a837 game 61: Cyclonic Rift overloaded at 0 or less life bounced the opponents\' Abyssal Persecutors, and every player below 1 lost)');
row('Cyclonic Rift', () => {
  for (const life of [-2, 20]) {
    const { H, log } = turn(['Cyclonic Rift', 'Craw Wurm x20'], ['Abyssal Persecutor', 'Serra Angel x3', 'Swamp x8'], (H, g) => {
      puts(H, 'me', 'Island', 7); H.put('me:Cyclonic Rift', 'hand'); H.put('op:Abyssal Persecutor'); for (let i = 0; i < 3; i++) H.put('op:Serra Angel');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    });
    const ov = log.some(l => /cast Cyclonic Rift/.test(l) && /overload/i.test(l)) || log.some(l => /return all|bounce all|returns? \d+ /i.test(l));
    if (life < 0) check('at -2 life: no overload, the Persecutor kept, still in', H.bf('op').some(n => /Abyssal Persecutor/.test(n)) && !log.some(l => /is out/.test(l)), [log, H.bf('op')]);
    else check('at 20 life: overloaded, the board bounced', !H.bf('op').some(n => /Abyssal Persecutor|Serra Angel/.test(n)), [log, H.bf('op')]);
  }
});

console.log('Storm copies of a 1-damage spell spread past a creature the spell already kills (a895 game 31: Scattershot and both copies aimed at Wharf Infiltrator, two fizzled)');
row('Scattershot', () => {
  const { H, log } = turn(['Scattershot', 'Ornithopter', 'Memnite', 'Craw Wurm x20'], ['Wharf Infiltrator', "Sythis, Harvest's Hand", 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); H.put('op:Wharf Infiltrator'); H.put("op:Sythis, Harvest's Hand");
    for (const n of ['Ornithopter', 'Memnite', 'Scattershot']) H.put('me:' + n, 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('cast with storm 2', log.some(l => /copy Scattershot ×2/.test(l)), log);
  check('no copy fizzles: the Infiltrator and Sythis both die', !log.some(l => /fizzles/.test(l)) && !H.bf('op').some(n => /Wharf Infiltrator|Sythis/.test(n)), [log, H.bf('op')]);
});

console.log('"Destroy any number of target planeswalkers" with no planeswalker anywhere is not cast (a895 game 6: The Elderspell cast with none: "no planeswalker of yours to choose")');
row('The Elderspell', () => {
  for (const pw of [false, true]) {
    const { H, log } = turn(['The Elderspell', 'Craw Wurm x20'], ['Chandra, Torch of Defiance', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:The Elderspell', 'hand'); if (pw) H.put('op:Chandra, Torch of Defiance');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast The Elderspell/.test(l));
    if (pw) check('an opponent\'s Chandra: cast, destroying it', cast && H.z('op', 'graveyard').includes('Chandra, Torch of Defiance'), [log, H.z('op', 'graveyard')]);
    else check('no planeswalker anywhere: held', !cast, log);
  }
});

console.log('A spell whose only target is the permanent its mana plan sacrifices is held (a895 game 44: Molten Duplication paid by sacrificing Reckless Barbarian, its only target: "nothing to copy")');
row('Molten Duplication', () => {
  for (const lands of [0, 2]) {
    const { H, log } = turn(['Molten Duplication', 'Reckless Barbarian', 'Craw Wurm x20'], null, (H, g) => {
      if (lands) puts(H, 'me', 'Mountain', lands); H.put('me:Reckless Barbarian'); H.put('me:Molten Duplication', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast Molten Duplication/.test(l));
    if (lands) check('two Mountains: cast, copying the Barbarian', cast && !log.some(l => /nothing to copy/.test(l)), log);
    else check('only the Barbarian\'s own mana: held, the Barbarian kept', !cast && H.bf('me').some(n => /^Reckless Barbarian/.test(n)), [log, H.bf('me')]);
  }
});

console.log('An opponent\'s creature spell that shares no colour with a creature we control is read (a837: Invoke Prejudice\'s cast trigger was a gap)');
row('Invoke Prejudice', () => {
  for (const nm of ['Craw Wurm', 'Air Elemental']) {
    const H = table(['Invoke Prejudice', 'Air Elemental', 'Island x10'], ['Craw Wurm', 'Air Elemental', 'Plains x8']);
    H.put('me:Invoke Prejudice'); H.put('me:Air Elemental');
    H.cast('op:' + nm, { pool: nm === 'Craw Wurm' ? ['G', 'G', 'G', 'G', 'G', 'G'] : ['U', 'U', 'U', 'U', 'U'] });
    const bf = H.bf('op').includes(nm);
    if (nm === 'Craw Wurm') check('green Craw Wurm beside our blue Air Elemental: countered (no mana to pay 6)', !bf && H.z('op', 'graveyard').includes('Craw Wurm'), [H.bf('op'), H.z('op', 'graveyard')]);
    else check('blue Air Elemental shares blue: resolves', bf, H.bf('op'));
    check(nm + ': no gap', !H.skips().some(x => /Invoke Prejudice/.test(x)), H.skips());
  }
});

console.log('"Untap target creature. It gets +2/+2" is a combat trick; a kicked-only cast trigger needs the kicker paid (a837 game 19: Gift of Growth cast unkicked in main 1 on a summoning-sick Hallar, the Firefletcher)');
row('Gift of Growth', () => {
  for (const lands of [3, 5]) {
    const { H, log } = turn(['Gift of Growth', 'Hallar, the Firefletcher', 'Hill Giant x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', lands); H.put('me:Hallar, the Firefletcher'); H.put('me:Gift of Growth', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const ci = log.findIndex(l => /cast Gift of Growth/.test(l)), ai = log.findIndex(l => /attack with/.test(l));
    if (lands === 3) check('3 lands (no kicker): held for combat, not cast before the attack', ai >= 0 && (ci < 0 || ci > ai), log);
    else check('5 lands: cast kicked before combat (Hallar\'s trigger: 1 to each opponent)', ci >= 0 && /kicked/.test(log[ci]) && (ai < 0 || ci < ai) && H.G('op2').you.life <= 39, [log, H.life()]);
  }
});
console.log('A spell cast from a "you may cast that card. If you don\'t" choice that does nothing now is declined (a837 game 19: Chandra, Torch of Defiance cast Sweltering Suns with no creature anywhere)');
row('Chandra, Torch of Defiance', () => {
  for (const giant of [false, true]) {
    const { H, log } = turn(['Chandra, Torch of Defiance', 'Sweltering Suns', 'Hill Giant x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 3); H.put('me:Chandra, Torch of Defiance'); if (giant) H.put('op:Hill Giant');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      const o = g.you.library.find(x => x.def.name === 'Sweltering Suns'); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.splice(1, 0, o);
    });
    const cast = log.some(l => /cast Sweltering Suns/.test(l));
    if (giant) check('an opponent\'s Hill Giant: Sweltering Suns cast', cast && !H.bf('op').includes('Hill Giant'), [log, H.bf('op')]);
    else check('no creature: not cast, 2 damage to each opponent', !cast && H.G('op').you.life === 38 && H.G('op2').you.life === 38, [log, H.life()]);
  }
});

console.log('Below 1 life, no damage sweep that kills our own "can\'t lose" creature (a837 game 13: Daretti at -44 cast Chain Reaction into its own Platinum Angel and lost)');
row('Chain Reaction', () => {
  for (const life of [-5, 30]) {
    const { H, g, log } = turn(['Chain Reaction', 'Platinum Angel', 'Mountain x20'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 4); if (life < 0) H.put('me:Platinum Angel'); H.put('me:Chain Reaction', 'hand'); puts(H, 'op', 'Hill Giant', 3); g.you.life = life;
    });
    const cast = log.some(l => /cast Chain Reaction/.test(l));
    if (life < 0) check('at -5 life: Chain Reaction held, Platinum Angel kept, still in the game', !cast && H.bf('me').includes('Platinum Angel') && !g.eliminated, [log, H.bf('me')]);
    else check('at 30 life, no Angel: cast at three Hill Giants', cast && !H.bf('op').includes('Hill Giant'), [log, H.bf('op')]);
  }
});

console.log('An enters sweep counts our own death-trigger life loss (a837 game 15: Rakdos, the Showstopper cast at 1 life beside Kothophed, Soul Hoarder; Kothophed\'s loss killed us)');
row('Rakdos, the Showstopper', () => {
  for (const life of [1, 5]) {
    const { H, g, log } = turn(['Kothophed, Soul Hoarder', 'Rakdos, the Showstopper', 'Swamp x20', 'Mountain x20'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); puts(H, 'me', 'Mountain', 3); H.put('me:Kothophed, Soul Hoarder'); H.put('me:Rakdos, the Showstopper', 'hand'); puts(H, 'op', 'Hill Giant', 3); g.you.life = life;
    });
    const cast = log.some(l => /cast Rakdos, the Showstopper/.test(l));
    if (life === 1) check('at 1 life: Rakdos held, still in the game', !cast && !g.eliminated, log);
    else check('at 5 life: Rakdos cast', cast, log);
  }
});

console.log('No equip onto our own creature an opponent\'s Cowardice bounces when it is targeted (a837 game 92: Lightning Greaves equipped twice, both hosts back in hand)');
row('Cowardice', () => {
  for (const cow of [true, false]) {
    const { H, log } = turn(['Lightning Greaves', 'Hill Giant', 'Hill Giant x20'], ['Cowardice', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 2); H.put('me:Lightning Greaves'); H.put('me:Hill Giant'); if (cow) H.put('op:Cowardice');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const eq = log.some(l => /activate Lightning Greaves/.test(l));
    if (cow) check('under Cowardice: no equip, Hill Giant kept on the battlefield', !eq && H.bf('me').some(n => /^Hill Giant/.test(n)), [log, H.bf('me')]);
    else check('no Cowardice: Lightning Greaves equipped', eq, log);
  }
});

console.log('A doubled "you lose X life, X counted in target player\'s graveyard" trigger counts what the first copy already takes (a837 game 89: Teysa Karlov at 5 life, both Corpse Augur triggers at a graveyard of three)');
row('Corpse Augur', () => {
  const H = table(['Corpse Augur', 'Teysa Karlov', 'Wrath of God', 'Plains x20'], ['Hill Giant x5', 'Plains x8'], ['Craw Wurm x5', 'Plains x8']); const g = H.G('me');
  H.put('me:Corpse Augur'); H.put('me:Teysa Karlov'); puts(H, 'op', 'Hill Giant', 3); H.put('op2:Craw Wurm', 'graveyard'); for (let i = 0; i < 3; i++) H.G('op').move(H.G('op').bf.find(o => o.def.name === 'Hill Giant'), 'graveyard');
  g.you.life = 5; H.cast('me:Wrath of God');
  check('5 life, two Corpse Augur triggers: still alive, lost at most 4', !g.eliminated && g.you.life >= 1, [g.you.life, H.log(/Corpse Augur|draws/, 6)]);
});

console.log('"X, the number of creatures they control of the chosen type" counts our own creatures (a891 game 37: Pact of the Serpent cast with no creature, nothing drawn)');
row('Pact of the Serpent', () => {
  for (const elves of [0, 2]) {
    const { H, g, log } = turn(['Pact of the Serpent', 'Llanowar Elves x2', 'Hill Giant x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 3); puts(H, 'me', 'Llanowar Elves', elves); H.put('me:Pact of the Serpent', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(l => /cast Pact of the Serpent/.test(l));
    if (!elves) check('no creature: Pact of the Serpent held', !cast, log);
    else check('two Llanowar Elves: cast, two cards drawn', cast && g.you.life === 38, [log, g.you.life]);
  }
});

console.log('A batch of our "-1/-1 counter on target creature" triggers passes over a creature the ones before already kill (a891 game 94: Blowfly Infestation, three fizzled at a dead Firbolg Flutist)');
row('Blowfly Infestation', () => {
  const H = table(['Blowfly Infestation', 'Llanowar Elves x5', 'Forest x20'], ['Hill Giant', 'Craw Wurm', 'Plains x8']); const g = H.G('me');
  H.put('me:Blowfly Infestation'); const giant = H.put('op:Hill Giant'); H.put('op:Craw Wurm');
  const es = []; for (let i = 0; i < 5; i++) es.push(H.put('me:Llanowar Elves'));
  for (const o of es) o.counters = { '-1/-1': 1 }; g.dirty(); H.settle();
  const fz = H.log(/fizzles|no legal target/, 99).length;
  check('five triggers: four kill Craw Wurm, the fifth and the Wurm\'s own go to Hill Giant (two counters), none fizzles', !H.bf('op').includes('Craw Wurm') && ((giant.counters || {})['-1/-1'] || 0) === 2 && fz === 0, [H.bf('op'), giant.counters, fz]);
});

console.log('An Aura that raises a creature card never raises Worldgorger Dragon, whose entering exiles the Aura with all else (a893 game 91: Dance of the Dead on it, 5,000 loops to the trigger cap)');
row('Dance of the Dead', () => {
  for (const giant of [false, true]) {
    const { H, log } = turn(['Dance of the Dead', 'Worldgorger Dragon', 'Hill Giant', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 2); H.put('me:Worldgorger Dragon', 'graveyard'); if (giant) H.put('me:Hill Giant', 'graveyard'); H.put('me:Dance of the Dead', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const loop = H.skips().some(x => /trigger cap/.test(x));
    if (giant) check('Hill Giant in the graveyard too: Dance of the Dead raises Hill Giant, no loop', H.bf('me').some(n => /^Hill Giant/.test(n)) && !loop, [log.slice(0, 6), H.bf('me')]);
    else check('only Worldgorger Dragon: Dance of the Dead held, no loop', !log.some(l => /cast Dance of the Dead/.test(l)) && !loop, [log.slice(0, 6), H.skips().slice(0, 2)]);
  }
});

console.log('Nashi\'s "If you cast a spell this way, pay life equal to its mana value rather than paying its mana cost": the AI casts a spell exiled by its hit for life, no mana (card lock: weak-rev-theft, yuriko-ninjas never reached it)');
row("Nashi, Moon Sage's Scion", () => {
  const H = table(["Nashi, Moon Sage's Scion", 'Hill Giant x20'], ['Hill Giant x20'], ['Hill Giant x20']); const g = H.G('me');
  const n = H.put("me:Nashi, Moon Sage's Scion"); n.sick = false;
  for (const s of ['me', 'op', 'op2']) { const L = H.G(s).you.library; for (const o of L.filter(x => x.def.isLand)) H.G(s).move(o, 'exile'); }
  const life0 = g.you.life, n0 = H.log(/./, 99999).length;
  H.turn('me', { attack: [["me:Nashi, Moon Sage's Scion", 'op']] });
  const log = H.log(/./, 99999).slice(n0), giants = H.bf('me').filter(x => x === 'Hill Giant').length;
  check('no land anywhere: an exiled Hill Giant is cast for 4 life and resolves', giants >= 1 && (life0 - g.you.life) === 4 * giants && log.some(l => /pay 4 life/.test(l)), [giants, life0, g.you.life, log.filter(l => /Nashi|Hill Giant|life/.test(l)).slice(0, 8)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A destroy capped by its target\'s controller\'s graveyard is not cast when only our own creatures are that low (a416 game 26: Drown in the Loch cast at one card in the opponent\'s graveyard, resolved as nothing)');
row('Drown in the Loch', () => {
  for (const gy of [1, 4]) {
    const { H, log } = turn(['Drown in the Loch', 'Grizzly Bears', 'Island x10', 'Swamp x10'], ['Plains x8', 'Hill Giant'], (H, g) => {
      H.put('me:Island'); H.put('me:Swamp'); H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); const d = H.G('op'); for (let i = 0; i < gy; i++) d.move(d.you.library[0], 'graveyard');
      for (let i = 0; i < 8; i++) g.move(g.you.library.find(o => o.def.name === 'Island'), 'graveyard');
      g.move(g.you.library.find(o => o.def.name === 'Drown in the Loch'), 'hand'); });
    const cast = log.some(s => /cast Drown in the Loch/.test(s));
    check(gy === 1 ? 'opponent\'s graveyard 1, ours 8: held, Grizzly Bears kept' : 'opponent\'s graveyard 4: cast, Hill Giant destroyed', gy === 1 ? !cast && H.bf('me').some(n => /^Grizzly Bears/.test(n)) : cast && !H.bf('op').includes('Hill Giant'), [log.filter(s => /Drown|destroy|target/.test(s)), H.bf('op')]);
  }
});

console.log('An ability that removes a target attacking creature of ours from combat takes out the one blocked to its death, not the unblocked ones (a416 game 5: Reconnaissance activated forty times on unblocked Warriors)');
row('Reconnaissance', () => {
  const cs = ['Grizzly Bears', 'Savannah Lions', 'Llanowar Elves', 'Doomed Traveler', 'Fleecemane Lion'];
  const H = table(['Reconnaissance'].concat(cs, ['Forest x20']), ['Plains x8', 'Hill Giant']); const g = H.G('me');
  for (const s of ['me', 'op']) { const x = H.G(s); x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'library')); }
  H.put('me:Reconnaissance'); for (const c of cs) H.put('me:' + c); H.put('op:Hill Giant');
  g.pilot.respond = makePilot().respond;
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { attack: cs.map(c => ['me:' + c, 'op']), blocks: { 'op:Hill Giant': 'me:Grizzly Bears' } });
  const log = H.log(/./, 99999).slice(n0), acts = log.filter(s => /activate Reconnaissance/.test(s)).length;
  check('one activation, on Grizzly Bears: it lives, the other four deal 7', acts === 1 && H.bf('me').includes('Grizzly Bears') && H.G('op').you.life === 33, [acts, log.filter(s => /removed from combat/.test(s)), H.life()]);
});

console.log('A target whose mana value we lose is chosen with the damage the payment deals us counted (a1081 game 25: Feed the Swarm at 3 life on a mana value 2 creature, paid with Talisman of Indulgence\'s 1 damage: out)');
row('Feed the Swarm', () => {
  // (the other source an Island, so the Talisman's {B} and its 1 damage are the only way; beside a Treasure the payment is painless)
  for (const [life, other] of [[3, 'Island'], [4, 'Island'], [3, 'Treasure']]) {
    const { H, g } = turn(['Feed the Swarm', 'Talisman of Indulgence', 'Swamp x20', 'Hill Giant x10'], ['Plains x8', 'Grizzly Bears', 'Savannah Lions'], (H, g) => {
      H.put('me:Talisman of Indulgence'); g.you.life = life; H.put('op:Grizzly Bears'); H.put('op:Savannah Lions'); H.put('me:Feed the Swarm', 'hand');
      if (other === 'Treasure') g.createToken(require(path.join(__dirname, '../engine2/sim/cards')).tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' })); else H.put('me:Island');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const lions = life === 3 && other === 'Island';
    check(`life ${life} beside ${other}: ${lions ? 'Savannah Lions destroyed (1 damage + 1 life)' : 'Grizzly Bears destroyed'}, alive`, !g.eliminated && g.you.life > 0 && !H.bf('op').includes(lions ? 'Savannah Lions' : 'Grizzly Bears'), [H.bf('op'), g.you.life]);
  }
});

console.log('Mana counted on our attacking creatures and a grant to them are nothing in a main phase (a2101 game 37: Dragonrage cast on turn 5 before combat)');
row('Dragonrage', () => {
  const { log } = turn(['Dragonrage', 'Grizzly Bears', 'Mountain x20', 'Hill Giant x10'], null, (H, g) => {
    for (let i = 0; i < 3; i++) H.put('me:Mountain'); H.put('me:Grizzly Bears'); H.put('me:Dragonrage', 'hand'); });
  check('not cast in the main phase', !log.some(s => /cast Dragonrage/.test(s)), log.slice(0, 6));
});

console.log('A copy of our ability whose only target is the one card of its kind in our graveyard is not paid for (a2101 game 97: Rings of Brighthearth copied Academy Ruins at Junk Diver, the ability fizzled)');
row('Rings of Brighthearth', () => {
  for (const two of [false, true]) {
    const { log } = turn(['Rings of Brighthearth', 'Academy Ruins', 'Junk Diver', 'Sol Ring', 'Island x20', 'Hill Giant x10'], null, (H, g) => {
      puts(H, 'me', 'Island', 5); H.put('me:Rings of Brighthearth'); H.put('me:Academy Ruins'); H.put('me:Junk Diver', 'graveyard'); if (two) H.put('me:Sol Ring', 'graveyard');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const paid = log.some(s => /copy Academy Ruins's ability/.test(s)), fz = log.some(s => /Academy Ruins's ability fizzles/.test(s));
    check(two ? 'Sol Ring there too: copied, both go on top' : 'Junk Diver alone: not copied, no fizzle', two ? paid && !fz : !paid && !fz, log.filter(s => /Ruins|Rings|copy|pays|fizzle|return/.test(s)));
  }
});

console.log('"Return this creature to its owner\'s hand" with no object in the data returns the source (a2101 game 97: Glitterfang\'s end-step return never happened)');
row('Glitterfang', () => {
  const H = table(['Glitterfang', 'Mountain x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Glitterfang'); H.turn('me', {});
  check('end step: Glitterfang back in hand', !H.bf('me').includes('Glitterfang') && H.z('me', 'hand').includes('Glitterfang') && !H.skips().length, [H.bf('me'), H.z('me', 'hand'), H.skips()]);
});

console.log('"Target creature defending player controls blocks it this combat if able" finds its target without a gap (a2105 game 24: Avalanche Tusker, "filter: defending player controls; blocks it")');
row('Avalanche Tusker', () => {
  const H = table(['Avalanche Tusker', 'Mountain x20'], ['Plains x8', 'Hill Giant', 'Savannah Lions']);
  for (const s of ['me', 'op']) { const x = H.G(s); x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'library')); }
  H.put('me:Avalanche Tusker'); H.put('op:Savannah Lions'); H.put('op:Hill Giant');
  const t = H.ref('me:Avalanche Tusker').o, hg = H.ref('op:Hill Giant').o, f = t.def.triggers[0].a.effects[0].target.object;
  check('the target\'s words fit the defending player\'s creature (as the trigger\'s target is looked for), no gap', (() => { const g = H.G('me'); g._runDef = H.G('op'); try { return require('../engine2/sim/filter').matches(g, f, hg, t) === true; } finally { delete g._runDef; } })() && !H.skips().length, H.skips());
  H.turn('me', { attack: [['me:Avalanche Tusker', 'op']] });
  check('an opponent\'s creature is made to block it, no gap', H.log(/must block Avalanche Tusker/, 9).length > 0 && !H.skips().length, [H.log(/Tusker|block/, 9), H.skips()]);
});

console.log('A "for each <kind> card in target opponent\'s graveyard" with no such card in any is not cast (a2105 game 39: Spoils of Evil cast with only lands there)');
row('Spoils of Evil', () => {
  for (const gy of ['Plains', 'Hill Giant']) {
    const { g, log } = turn(['Spoils of Evil', 'Swamp x20', 'Craw Wurm x10'], ['Plains x8', 'Hill Giant'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Spoils of Evil', 'hand'); H.put('op:' + gy, 'graveyard'); });
    const cast = log.some(s => /cast Spoils of Evil/.test(s));
    check(gy === 'Plains' ? 'only a land there: held' : 'Hill Giant there: cast, 1 life', gy === 'Plains' ? !cast : cast && g.you.life === 41, [log.slice(0, 5), g.you.life]);
  }
});

console.log('A champion creature is not cast with nothing of ours to champion (a2105 game 50: Changeling Berserker sacrificed as it entered on turn 2)');
row('Changeling Berserker', () => {
  for (const bear of [false, true]) {
    const { H, log } = turn(['Changeling Berserker', 'Grizzly Bears', 'Mountain x20', 'Craw Wurm x10'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 4); if (bear) H.put('me:Grizzly Bears'); H.put('me:Changeling Berserker', 'hand'); });
    const cast = log.some(s => /cast Changeling Berserker/.test(s));
    check(bear ? 'Grizzly Bears out: cast, the Bears championed' : 'no creature: held', bear ? cast && H.bf('me').some(n => /^Changeling Berserker/.test(n)) : !cast, log.filter(s => /Berserker|champion/.test(s)));
  }
});

console.log('An activated ability\'s own "Activate only if …" restriction reads right as it resolves after a look at the card\'s whole text (a2107 game 20: Isolated Watchtower, "restriction (cant_activate) not read")');
row('Isolated Watchtower', () => {
  const H = table(['Isolated Watchtower', 'Island x20', 'Hill Giant x30'], ['Plains x30']); const g = H.G('me');
  const iw = H.put('me:Isolated Watchtower'); puts(H, 'me', 'Island', 4); puts(H, 'op', 'Plains', 8);
  g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
  const rec = iw.def.activated.find(r => /Scry/.test(r.a.text)), e = rec.a.effects.find(x => x.op === 'restriction');
  require('../engine2/sim/rules').restrictionKeywords(e, { text: iw.def.text });   // (the pilot's look, pilot.js asKw)
  const info = g.activatable(iw, rec); if (info) { g.activate(iw, rec, info); H.settle(); }
  check('activated with the opponent two lands ahead: scry, no gap', !!info && H.log(/scry 1/, 9).length > 0 && !H.skips().length, [!!info, H.skips()]);
});

console.log('A ritual counting the cards in our hand does not count itself (a2107 game 33: Inner Fire cast for four with five cards in hand, its four red spent on nothing)');
row('Inner Fire', () => {
  for (const n of [5, 6]) {
    const { log } = turn(['Inner Fire', 'Gilded Lotus', 'Mountain x20', 'Craw Wurm x10'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:Inner Fire', 'hand'); H.put('me:Gilded Lotus', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      for (let i = 0; i < n - 3; i++) g.move(g.you.library[0], 'hand'); });
    const fire = log.some(s => /cast Inner Fire/.test(s)), lotus = log.some(s => /cast Gilded Lotus/.test(s));
    check(n === 5 ? 'five in hand (four red): held' : 'six in hand (five red): cast, then Gilded Lotus', n === 5 ? !fire : fire && lotus, log.filter(s => /cast/.test(s)));
  }
});

console.log('A "one or two target" mode is not chosen with nothing to target (a2109 game 86: Yuna\'s Decision cast with an empty graveyard and no creature, mode 2 resolving as nothing)');
row("Yuna's Decision", () => {
  for (const gy of [false, true]) {
    const { log } = turn(["Yuna's Decision", 'Forest x10'], null, (H, g) => {
      if (gy) g.move(g.you.library.find(o => o.def.name === 'Forest'), 'graveyard');
      puts(H, 'me', 'Forest', 4); H.put("me:Yuna's Decision", 'hand'); });
    const cast = log.some(s => /cast Yuna's Decision/.test(s));
    check(gy ? 'a Forest in the graveyard: cast for mode 2' : 'empty graveyard, no creature: held', gy ? cast && log.some(s => /choosing mode 2/.test(s)) : !cast, log.slice(0, 4));
  }
});

console.log('A combat trick is not cast after combat for a "spell they don\'t own" trigger our own card cannot set off (a2111 game 15: Groundswell cast in main 2 beside Gonti, Night Minister)');
row('Groundswell', () => {
  for (const late of [true, false]) {
    const H = table(['Groundswell', 'Grizzly Bears', 'Gonti, Night Minister', 'Forest x10']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Forest', 2); H.put('me:Grizzly Bears'); H.put('me:Gonti, Night Minister');
    if (!late) H.put('me:Groundswell', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length, lands = () => g.you.battlefield.filter(o => o.def.isLand);
    H.turn('me', { main1: () => { if (late) lands().forEach(o => { o.tapped = true; }); else real.mainPhase(g); },
      main2: () => { if (late) { lands().forEach(o => { o.tapped = false; }); g.move(g.you.library.find(o => o.def.name === 'Groundswell'), 'hand'); } real.mainPhase(g); } });
    const log = H.log(/./, 99999).slice(n0), i = log.findIndex(s => /cast Groundswell/.test(s)), b = log.findIndex(s => /after blockers/.test(s));
    check(late ? 'drawn after combat: held in main 2' : 'in hand for combat: cast after blockers', late ? i < 0 : i > b && b >= 0, log.filter(s => /cast|attack|blockers/.test(s)));
  }
});

console.log('An instant that only guards or arms our creatures till end of turn is not cast in main 2 after the last combat (a2111 game 2: Akroma\'s Will cast after combat for both modes)');
row("Akroma's Will", () => {
  for (const late of [true, false]) {
    const H = table(["Akroma's Will", 'Grizzly Bears', 'Plains x10']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Plains', 4); H.put('me:Grizzly Bears');
    if (!late) H.put("me:Akroma's Will", 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length, lands = () => g.you.battlefield.filter(o => o.def.isLand);
    H.turn('me', { main1: () => { if (late) lands().forEach(o => { o.tapped = true; }); else real.mainPhase(g); },
      main2: () => { if (late) { lands().forEach(o => { o.tapped = false; }); g.move(g.you.library.find(o => o.def.name === "Akroma's Will"), 'hand'); } real.mainPhase(g); } });
    const log = H.log(/./, 99999).slice(n0), cast = log.some(s => /cast Akroma's Will/.test(s));
    check(late ? 'drawn after combat: held in main 2' : 'in hand before combat: cast, the Bears hit for double strike', late ? !cast : cast && H.G('op').you.life <= 36, log.filter(s => /cast|attack/.test(s)));
  }
});

console.log('A player target passes over the opponent our own "each opponent loses N life" on the stack already kills (a2113 game 18: 60 Orcish Bowmasters triggers at the opponent at 1 life, Psychosis Crawler triggers below them; all fizzled, their amass too)');
row('Orcish Bowmasters', () => {
  const H = table(['Psychosis Crawler', 'Orcish Bowmasters', 'Island x10'], ['Plains x10'], ['Plains x10']); const g = H.G('me');
  const cr = H.put('me:Psychosis Crawler'), bm = H.put('me:Orcish Bowmasters');
  H.G('op').you.life = 1; H.G('op2').you.life = 20;
  const opps = g.livingOpps();
  const dmg = () => { const r = g.pilot.chooseDamageTargets(g, { src: bm, trigger: true }, { aim: { player: 'all', creature: true, planeswalker: true }, n: 1, min: 1, amount: null, one: 1, cands: opps.map(o => ({ opp: o })) }); return r && r[0] && r[0].opp ? r[0].opp.game.name : null; };
  const tp = () => { g.tpTargeting = true; try { const r = g.targetOpp(); return r ? r.game.name : null; } finally { g.tpTargeting = false; } };
  check('nothing on the stack: the opponent at 1', dmg() === 'op' && tp() === 'op', [dmg(), tp()]);
  g.table.stack.push({ kind: 'ability', trigger: true, g, src: cr, label: 'Psychosis Crawler', effs: cr.def.triggers[0].a.effects, ctx: { src: cr, trigger: true }, resolve() {} });
  check('a Psychosis Crawler trigger below: the other opponent (damage and target player)', dmg() === 'op2' && tp() === 'op2', [dmg(), tp()]);
  g.table.stack.pop();
});

console.log('An untap-all spell is not cast for a tapped {T} ability with nothing to target (a2115 game 35: Dramatic Reversal untapped Emry, Lurker of the Loch with no artifact card left in the graveyard)');
row('Dramatic Reversal', () => {
  for (const art of [false, true]) {
    const H = table(['Dramatic Reversal', 'Emry, Lurker of the Loch', 'Ornithopter', 'Island x10', 'Craw Wurm x10']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 5); const em = H.put('me:Emry, Lurker of the Loch');
    g.move(g.you.library.find(o => o.def.name === 'Ornithopter'), art ? 'graveyard' : 'exile');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    H.put('me:Dramatic Reversal', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { em.tapped = true; real.mainPhase(g); }, main2: () => {} });
    const log = H.log(/./, 99999).slice(n0), cast = log.some(s => /cast Dramatic Reversal/.test(s));
    check(art ? 'Ornithopter in the graveyard: cast, Emry used again' : 'no artifact card in the graveyard: held', art ? cast && log.some(s => /cast Ornithopter/.test(s)) : !cast, log.filter(s => /cast|activate/.test(s)));
  }
});

console.log('A painless payment on the same sources is used over a painful one (brief lead: Feed the Swarm paid with Talisman of Dominance\'s {B}, 1 damage, and a Treasure for the {1})');
row('Talisman of Dominance', () => {
  for (const other of ['Treasure', 'Swamp', 'Island']) {
    const H = table(['Feed the Swarm', 'Talisman of Dominance', 'Swamp x10']); const g = H.G('me');
    H.put('me:Talisman of Dominance');
    if (other === 'Treasure') g.createToken(require(path.join(__dirname, '../engine2/sim/cards')).tokenDef({ name: 'Treasure', types: 'Artifact — Treasure' })); else H.put('me:' + other);
    H.settle();
    const fs = g.you.library.find(o => o.def.name === 'Feed the Swarm'), q = g.planPay(fs.def.cost, fs);
    const life0 = g.you.life; g.pay(q); H.settle();
    const want = other === 'Island' ? life0 - 1 : life0;
    check(`Talisman + ${other}: paid, ${other === 'Island' ? 'the Talisman\'s {B} (1 damage, no other way)' : 'no damage'}`, !!q && g.you.life === want && (other !== 'Treasure' || !H.bf('me').includes('Treasure')), [g.you.life, want, H.bf('me')]);
  }
});

console.log('A "whenever a creature or enchantment you control enters this turn" spell waits for one it can cast after it (a419 game 27: Rite of Harmony cast, then flashed back, with none in hand)');
row('Rite of Harmony', () => {
  for (const [lions, zone] of [[false, 'hand'], [true, 'hand'], [false, 'graveyard']]) {
    const { log } = turn(['Rite of Harmony', 'Savannah Lions', 'Forest x10', 'Plains x10', 'Hill Giant x10'], null, (H, g) => {
      puts(H, 'me', 'Forest', 3); puts(H, 'me', 'Plains', 3); H.put('me:Rite of Harmony', zone); if (lions) H.put('me:Savannah Lions', 'hand'); H.put('me:Hill Giant', 'hand');
      g.you.library.filter(o => o.def.isLand || o.def.name === 'Savannah Lions').forEach(o => g.move(o, 'exile'));
    });
    const rite = log.findIndex(s => /cast Rite of Harmony/.test(s)), gb = log.findIndex(s => /cast Savannah Lions/.test(s));
    check(lions ? 'Savannah Lions in hand: Rite first, then the Lions' : `in the ${zone}, only Hill Giant ({R}, no red source) to follow: held`, lions ? rite >= 0 && gb > rite : rite < 0, log.filter(s => /cast/.test(s)));
  }
});

console.log('An edict with a "gift was promised" return is held with no opposing creature, or cast with the gift for a creature card of ours (a419 game 48: Consumed by Greed after our Mutilate, no gift, nothing)');
row('Consumed by Greed', () => {
  // (an instant: the AI casts it on an opponent's turn, so the gift choice is asked of the pilot directly)
  for (const gy of [false, true]) {
    const H = table(['Consumed by Greed', 'Hill Giant', 'Swamp x20'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
    H.put('op:Grizzly Bears'); if (gy) H.put('me:Hill Giant', 'graveyard');
    const o = H.put('me:Consumed by Greed', 'hand'), gift = makePilot().chooseGift(g, o, {});
    check(gy ? 'Hill Giant (mana value 4) in our graveyard: the gift promised' : 'no creature card in our graveyard: no gift', gift === gy, gift);
  }
  // no creature opposite and none in our graveyard: nothing to do
  { const { log } = turn(['Consumed by Greed', 'Hill Giant', 'Swamp x20', 'Craw Wurm x10'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:Consumed by Greed', 'hand');
      g.you.library.filter(o => o.def.isLand || o.def.name === 'Hill Giant').forEach(o => g.move(o, 'exile'));
    });
    check('no creature anywhere: held', !log.some(s => /cast Consumed by Greed/.test(s)), log.filter(s => /cast|gift/.test(s))); }
});

console.log('Divided damage of a counted amount on the stack counts for the next trigger\'s targets (a419 game 4: Ureni, the Song Unending\'s two enters triggers under Panharmonicon at the same two creatures, the second fizzling)');
row('Ureni, the Song Unending', () => {
  const H = table(['Ureni, the Song Unending', 'Panharmonicon', 'Mountain x20'], ['Grizzly Bears', 'Hill Giant', 'Plains x8'], ['Savannah Lions', 'Craw Wurm', 'Plains x8']);
  puts(H, 'me', 'Mountain', 6); H.put('me:Panharmonicon'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); H.put('op2:Savannah Lions'); H.put('op2:Craw Wurm');
  H.put('me:Ureni, the Song Unending'); H.settle();
  check('two triggers of 6: all four creatures dead, none fizzles', !H.bf('op').concat(H.bf('op2')).length && !H.log(/fizzles/, 99).length, [H.bf('op'), H.bf('op2'), H.log(/targeting|fizzles/, 9)]);
});

console.log('A spell passes over a creature that sacrifices itself for tokens as it is targeted (a2117 game 8: Chaos Warp at Myriad Construct, fizzled, six Constructs made)');
row('Myriad Construct', () => {
  for (const giant of [true, false]) {
    const H = table(['Chaos Warp', 'Mountain x20'], ['Myriad Construct', 'Hill Giant', 'Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    puts(H, 'me', 'Mountain', 3); H.put('op:Myriad Construct'); if (giant) H.put('op:Hill Giant');
    H.cast('me:Chaos Warp'); H.settle();
    check(giant ? 'Hill Giant there too: Chaos Warp takes it' : 'Myriad Construct alone: not aimed at', giant ? !H.bf('op').includes('Hill Giant') && H.bf('op').includes('Myriad Construct') : !H.bf('op').some(n => n === 'Construct'), [H.bf('op'), H.log(/targeting|fizzles/, 4)]);
  }
});

console.log('A one-target burn spell with every player out of reach takes a creature it kills (a2117 game 13: Lightning Bolt, the opponents behind Leyline of Sanctity, at a 4/4 Valeria Richards, Precocious beside an Axebane Guardian 0/3)');
row('Lightning Bolt', () => {
  for (const axe of [true, false]) {
    const { H, log } = turn(['Lightning Bolt', 'Mountain x20', 'Hill Giant x10'], ['Valeria Richards, Precocious', 'Axebane Guardian', 'Leyline of Sanctity', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 3); H.put('me:Lightning Bolt', 'hand');
      const v = H.put('op:Valeria Richards, Precocious'); v.counters = Object.assign({}, v.counters, { '+1/+1': 1 }); if (axe) H.put('op:Axebane Guardian'); H.put('op:Leyline of Sanctity'); H.put('op2:Leyline of Sanctity'); H.G('op').you.life = 3;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Leyline of Sanctity', 'Plains x8']);
    const cast = log.some(s => /cast Lightning Bolt/.test(s));
    check(axe ? 'Axebane Guardian there: the Bolt kills it, not 3 to the 4/4' : 'only the 4/4: the Bolt is held', axe ? cast && !H.bf('op').includes('Axebane Guardian') : !cast, log.filter(s => /Bolt|targeting|damage/.test(s)));
  }
});

console.log('A noncreature spell whose cast sets off our damage to each opponent and "draw that many" is held when those draws empty the library (a419 games 18 and 52: Vivi Ornitier beside Niv-Mizzet, Visionary, Mox Opal cast with no library)');
row('Vivi Ornitier', () => {
  for (const lib of [3, 10]) {
    const { g, log } = turn(['Vivi Ornitier', 'Niv-Mizzet, Visionary', 'Sol Ring', 'Island x20', 'Craw Wurm x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 2); H.put('me:Vivi Ornitier'); H.put('me:Niv-Mizzet, Visionary'); H.put('me:Sol Ring', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      while (g.you.library.length > lib) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    const cast = log.some(s => /cast Sol Ring/.test(s));
    check(lib === 3 ? 'two cards left after the draw, two draws a cast: Sol Ring held, not decked' : 'nine left: Sol Ring cast', lib === 3 ? !cast && !g.eliminated : cast, [log.filter(s => /cast|empty/.test(s)), g.you.library.length]);
  }
});

console.log('The one target a cast was for is not taken again while our own item on the stack already takes it (a2119 game 12: Aether Channeler and its token copy, both bounces at the one Sol Ring, the second fizzling)');
row('Aether Channeler', () => {
  const H = table(['Aether Channeler', 'Island x20'], ['Sol Ring', 'Hill Giant', 'Plains x8']); const g = H.G('me');
  const ch = H.put('me:Aether Channeler'), ring = H.put('op:Sol Ring'), giant = H.put('op:Hill Giant');
  const real = makePilot(), bounce = ch.def.triggers[0].a.effects.find(e => e.op === 'modal').modes.options.flat().find(e => e && e.op === 'bounce') || { op: 'bounce' };
  g.wantTarget = ring;
  const pick = () => (real.chooseEnemyTargets(g, [ring, giant], 1, 'bounce', null, false, false, ch) || [])[0];
  check('nothing on the stack: the Sol Ring in mind', pick() === ring, pick() && pick().def.name);
  g.table.stack.push({ kind: 'ability', trigger: true, g, src: ch, label: 'Aether Channeler', effs: [bounce], ctx: { src: ch, trigger: true, picked: new Map([[bounce, [ring]]]) }, resolve() {} });
  check('our bounce already at the Sol Ring: the Hill Giant', pick() === giant, pick() && pick().def.name);
  g.table.stack.pop(); g.wantTarget = null;
});

console.log('A graveyard card our own item on the stack already targets is passed over (a2119 game 12: Puppeteer Clique and its token copy both at one Llanowar Elves card, the second fizzling)');
row('Puppeteer Clique', () => {
  const H = table(['Puppeteer Clique', 'Swamp x20'], ['Llanowar Elves', 'Hill Giant', 'Plains x8']); const g = H.G('me');
  const pc = H.put('me:Puppeteer Clique'), elf = H.put('op:Llanowar Elves', 'graveyard'), giant = H.put('op:Hill Giant', 'graveyard');
  const real = makePilot(), e = pc.def.triggers[0].a.effects[0];
  const pick = () => (real.chooseCards(g, [elf, giant], 1, 'battlefield') || [])[0];
  const first = pick(), other = first === elf ? giant : elf;
  g.table.stack.push({ kind: 'ability', trigger: true, g, src: pc, label: 'Puppeteer Clique', effs: [e], ctx: { src: pc, trigger: true, picked: new Map([[e, [first]]]) }, resolve() {} });
  check('our trigger already at ' + (first && first.def.name) + ': the other card', pick() === other, pick() && pick().def.name);
  g.table.stack.pop();
});

console.log('A noncreature response is held when our own cast trigger\'s draw, made two by a draw replacement, empties the library (a419 game 16: Krang cast Counterspell with one card left beside Anthropological Mission under Mr. Spock, Science Officer)');
row('Anthropological Mission', () => {
  for (const lib of [1, 5]) {
    const H = table(['Anthropological Mission', 'Mr. Spock, Science Officer', 'Counterspell', 'Island x20'], ['Wrath of God', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Island', 2); H.put('me:Anthropological Mission'); H.put('me:Mr. Spock, Science Officer'); const cs = H.put('me:Counterspell', 'hand');
    while (g.you.library.length > lib) g.move(g.you.library[g.you.library.length - 1], 'exile');
    const P = makePilot({ interaction: 'fire' }); H.resp.me = (gg, v) => P.respond(gg, v);
    H.put('op:Wrath of God', 'hand');
    H.turn('op', { main1: () => { H.cast('op:Wrath of God', { pool: ['W', 'W', 'C', 'C'], keepTurn: true }); H.settle(); } });
    const cast = cs.zone !== 'hand';
    check(lib === 1 ? 'one card left, two draws a cast: Counterspell held, not decked' : 'five left: Wrath of God countered', lib === 1 ? !cast && !g.eliminated : cast && H.bf('me').some(n => /Spock/.test(n)), [cs.zone, g.eliminated, g.you.library.length, H.bf('op')]);
  }
});

console.log('"Combined, enchanted, and equipped creatures you control have menace": a creature with an Aura or an Equipment on it (a420 games 41 and 79: Grusilda, Monster Masher, a filter gap each look)');
row('Grusilda, Monster Masher', () => {
  const H = table(['Grusilda, Monster Masher', 'Bonesplitter', 'Ethereal Armor', 'Hill Giant x3', 'Swamp x20']); const g = H.G('me');
  H.put('me:Grusilda, Monster Masher'); const [a, b, c] = [0, 1, 2].map(() => H.put('me:Hill Giant'));
  H.put('me:Bonesplitter').attachedTo = a; H.put('me:Ethereal Armor').attachedTo = b; g.dirty();
  const m = o => g.hasKw(o, 'menace');
  check('equipped and enchanted Hill Giants have menace, the bare one not', m(a) && m(b) && !m(c), [m(a), m(b), m(c)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A look and a permission to cast a graveyard instant or sorcery this turn is held when no such card fits the mana left (a2121 game 14: Mission Briefing cast with Spectacular Showdown there and no mana for it)');
row('Mission Briefing', () => {
  for (const lands of [3, 4]) {
    const H = table(['Mission Briefing', 'Spectacular Showdown', 'Hill Giant', 'Volcanic Island x20'], ['Craw Wurm', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Volcanic Island', lands); H.put('me:Hill Giant'); H.put('op:Craw Wurm');
    const mb = H.put('me:Mission Briefing', 'hand'); H.put('me:Spectacular Showdown', 'graveyard'); g.phase = 'main1';
    const pr = makePilot().priority(g, mb);
    check(lands === 3 ? 'three lands, one left after it: Mission Briefing held' : 'four lands, two left for Spectacular Showdown: Mission Briefing worth casting', lands === 3 ? !(pr > 0) : pr > 0, pr);
  }
});

console.log('"You may turn a permanent you control face up" passes over a face-down instant or sorcery card, which can\'t be turned face up (a420 game 91: Zimone, Mystery Unraveler picked a manifested instant six times)');
row('Zimone, Mystery Unraveler', () => {
  const H = table(['Counterspell', 'Island x20']); const g = H.G('me');
  const fd = nm => { const c = g.you.library.find(x => x.def.name === nm); return g.manifest(c); };
  const cs = fd('Counterspell'), isl = fd('Island'); H.settle();
  const P = makePilot();
  check('a face-down Counterspell and a face-down Island: the Island', P.chooseFlip(g, [cs, isl]) === isl, [cs && cs.faceDown && cs.faceDown.def.name, isl && isl.faceDown && isl.faceDown.def.name]);
  check('only the face-down Counterspell: no pick', P.chooseFlip(g, [cs]) === null, P.chooseFlip(g, [cs]) && 'picked');
});

console.log('Doomsday (a pile of five, the rest of the library exiled) is cast only beside a card that wins on a small library (a2129 game 5: cast free off Improvisation Capstone with no such card, out soon after)');
row('Doomsday', () => {
  for (const oracle of [false, true]) {
    const H = table(['Doomsday', "Thassa's Oracle", 'Island x20', 'Craw Wurm x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Island', 5); const d = H.put('me:Doomsday', 'hand'); if (oracle) H.put("me:Thassa's Oracle", 'hand'); g.phase = 'main1';
    const pr = makePilot().priority(g, d);
    check(oracle ? "Thassa's Oracle in hand, mana for both: worth casting" : 'no win card: not worth casting', oracle ? pr > 0 : !(pr > 0), pr);
  }
});

console.log('A permanent of ours whose own trigger makes us lose the game is given away by a give-away ability (a420 games 48 and 86: Zedruu the Greathearted kept its Nine Lives and its Transcendence and lost to each)');
row('Zedruu the Greathearted', () => {
  for (const card of ['Nine Lives', 'Transcendence']) {
    const { H, log } = turn(['Zedruu the Greathearted', card, 'Volcanic Island x20', 'Plains x20'], null, (H, g) => {
      if (card === 'Transcendence') g.you.life = 15;
      puts(H, 'me', 'Volcanic Island', 2); puts(H, 'me', 'Plains', 2); H.put('me:Zedruu the Greathearted'); H.put('me:' + card);
    });
    const gave = log.some(s => new RegExp('gain control of me\'s ' + card).test(s));
    if (card === 'Nine Lives') check(card + ': given to an opponent', gave && !H.bf('me').includes(card) && (H.bf('op').includes(card) || H.bf('op2').includes(card)), [H.bf('me'), log.filter(s => /activate|gain control/.test(s))]);
    else check(card + ': given to an opponent at 40 life, who loses the game to it', gave && (H.G('op').eliminated || H.G('op2').eliminated), [H.bf('me'), log.filter(s => /activate|gain control|loses/.test(s))]);
  }
  { // (a420 game 48: Mystic Barrier cast first with the mana the give-away needed)
    const { H, log } = turn(['Zedruu the Greathearted', 'Nine Lives', 'Mystic Barrier', 'Volcanic Island x20', 'Plains x20'], null, (H, g) => {
      puts(H, 'me', 'Volcanic Island', 2); puts(H, 'me', 'Plains', 4); H.put('me:Zedruu the Greathearted'); H.put('me:Nine Lives'); H.put('me:Mystic Barrier', 'hand');
    });
    check('Mystic Barrier in hand with six lands: Nine Lives given away first', !H.bf('me').includes('Nine Lives'), [H.bf('me'), log.filter(s => /activate|gain control|cast/.test(s))]);
  }
});

console.log('A counterspell or spell-exile an effect offers to cast is not cast with no opponent\'s spell on the stack (a421 game 3: Oskar, Rubbish Reclaimer cast a discarded Mindbreak Trap at nothing, then Flusterstorm at it)');
row('Oskar, Rubbish Reclaimer', () => {
  for (const nm of ['Flusterstorm', 'Mindbreak Trap']) {
    for (const on of ['none', 'ours', 'theirs']) {
      const H = table(['Oskar, Rubbish Reclaimer', nm, 'Lightning Bolt', 'Volcanic Island x20'], ['Lightning Bolt', 'Mountain x8']); const g = H.G('me');
      g.you.hand.slice().forEach(o => g.move(o, 'library'));
      puts(H, 'me', 'Volcanic Island', 4); H.put('me:Oskar, Rubbish Reclaimer'); H.put('op:Mountain');
      const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
      const sp = H.put('me:' + nm, 'hand');
      H.t.running = true; if (on !== 'none') H.cast((on === 'ours' ? 'me' : 'op') + ':Lightning Bolt', { pool: ['R'], hold: true, keepTurn: true });
      g.discard(sp); H.t.running = false; H.settle();
      const cast = H.log(new RegExp('^\\[1\\] cast ' + nm), 20).length > 0;
      check(`${nm}, ${on === 'theirs' ? "an opponent's Lightning Bolt on the stack: cast" : on === 'ours' ? 'only our own Lightning Bolt on the stack: not cast' : 'nothing on the stack: not cast'}`, on === 'theirs' ? cast : !cast, [sp.zone, H.log(/cast|targeting/, 8)]);
    }
  }
});

console.log('Damage to any target kills the one permanent that keeps an opponent at 0 or less life in the game (a421 game 83: Aetherflux Reservoir shot Rowan, Scion of War at -53 twenty times past Georgiou, Terran Emperor)');
row('Aetherflux Reservoir', () => {
  for (const keeper of ['Georgiou, Terran Emperor', 'Platinum Angel']) {
    const H = table(['Aetherflux Reservoir', 'Swamp x20'], [keeper, 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Aetherflux Reservoir'); const kp = H.put('op:' + keeper); g.you.life = 120; H.G('op2').you.life = 100;
    H.G('op').you.life = -20; H.settle();
    const alive0 = !H.G('op').eliminated;
    H.activate('me:Aetherflux Reservoir', 0);
    check(`${keeper} keeps the opponent at -20 in: it takes the 50 and the opponent is out`, alive0 && kp.zone !== 'battlefield' && H.G('op').eliminated, [alive0, kp.zone, H.G('op').eliminated, H.life(), H.log(/targeting|damage/, 4)]);
  }
});

console.log('A protection ability of ours for "target Merfolk you control" answers removal only at a Merfolk (a421 game 1: Sygg, River Guide gave itself protection from green five times against a Flickerwisp trigger at its Abdel Adrian)');
row('Sygg, River Guide', () => {
  for (const nm of ['Craw Wurm', 'Tishana, Voice of Thunder']) {
    const H = table(['Sygg, River Guide', nm, 'Plains x20', 'Island x20'], ['Swords to Plowshares', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Plains', 4); puts(H, 'me', 'Island', 4); for (let i = 0; i < 5; i++) H.put('me:Island', 'hand');
    H.put('me:Sygg, River Guide'); const x = H.put('me:' + nm);
    const pr = makePilot().chooseProtection(g, x, 'exile');
    check(nm === 'Craw Wurm' ? 'Craw Wurm (no Merfolk): Sygg is no answer' : 'Tishana (a Merfolk): Sygg answers', nm === 'Craw Wurm' ? !(pr && pr.obj && pr.obj.def.name === 'Sygg, River Guide') : !!(pr && pr.obj && pr.obj.def.name === 'Sygg, River Guide'), pr && pr.obj && pr.obj.def.name);
  }
});

console.log('"Protection from the color of your choice" is no answer to a colourless source (a421 game 1: Sygg, River Guide chose green six times against Maze of Ith)');
row('Maze of Ith', () => {
  for (const how of ['Sygg, River Guide', 'Gods Willing']) {
    const H = table([how, 'Tishana, Voice of Thunder', 'Plains x20', 'Island x20'], ['Maze of Ith', 'Swords to Plowshares', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Plains', 4); puts(H, 'me', 'Island', 4); for (let i = 0; i < 5; i++) H.put('me:Island', 'hand');
    H.put('me:' + how, how === 'Gods Willing' ? 'hand' : 'battlefield'); const x = H.put('me:Tishana, Voice of Thunder');
    const maze = H.put('op:Maze of Ith'), stp = H.put('op:Swords to Plowshares', 'hand');
    const P = makePilot(), nm = r => r && r.obj && r.obj.def.name;
    check(`${how}: no answer to Maze of Ith`, nm(P.chooseProtection(g, x, 'untap', null, maze)) !== how, nm(P.chooseProtection(g, x, 'untap', null, maze)));
    check(`${how}: an answer to Swords to Plowshares`, nm(P.chooseProtection(g, x, 'exile', null, stp)) === how, nm(P.chooseProtection(g, x, 'exile', null, stp)));
  }
});

console.log('"For each permanent you control that you\'ve put a counter on this turn, create …" is not activated for none (a421 game 50: La Forge, Thoughtful as Ever tapped for no Faerie, three times a game)');
row('La Forge, Thoughtful as Ever', () => {
  for (const ctr of [false, true]) {
    const H = table(['La Forge, Thoughtful as Ever', 'Hill Giant', 'Island x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 2); H.put('me:La Forge, Thoughtful as Ever'); const hg = H.put('me:Hill Giant');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (ctr) g.putCounters(hg, { '+1/+1': 1 }, { by: g }); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const acts = H.log(/./, 99999).slice(n0).filter(x => /activate La Forge/.test(x)).length, fae = H.bf('me').filter(n => /Faerie/.test(n)).length;
    check(ctr ? 'a counter put on Hill Giant: La Forge makes a Faerie' : 'no counter put this turn: La Forge is not tapped for nothing', ctr ? fae >= 1 : acts === 0, [acts, fae]);
  }
});

console.log('"Choose a creature card at random from target opponent\'s graveyard. Put that card onto the battlefield" names an opponent with one (a421 game 116: Tariel, Reckoner of Souls aimed at the opponent on 10 life with no creature card there)');
row('Tariel, Reckoner of Souls', () => {
  for (const low of ['op', 'op2']) {
    const H = table(['Tariel, Reckoner of Souls', 'Swamp x8'], ['Lightning Bolt', 'Plains x8'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Tariel, Reckoner of Souls'); H.put('op:Lightning Bolt', 'graveyard'); H.put('op2:Hill Giant', 'graveyard'); H.G(low).you.life = 5;
    H.activate('me:Tariel, Reckoner of Souls', 0);
    check(`${low === 'op' ? 'the opponent with no creature card' : 'the one with Hill Giant'} on 5 life: Hill Giant returned`, H.bf('me').includes('Hill Giant'), [H.bf('me'), H.log(/return|activate/, 3)]);
  }
});

console.log('A reveal-until of our own library that no card in it fits, the rest into the graveyard, waits for a card that wins (a421 game 105: Hermit Druid milled 86 cards with no basic land left and no Thassa\'s Oracle, decked)');
row('Hermit Druid', () => {
  for (const oracle of [false, true]) {
    const { H, g, log } = turn(['Hermit Druid', "Thassa's Oracle", 'Hill Giant x30'], null, (H, g) => {
      puts(H, 'me', 'Forest', 2); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      H.put('me:Hermit Druid'); if (oracle) H.put("me:Thassa's Oracle", 'hand'); else g.move(g.you.library.find(o => o.def.name === "Thassa's Oracle"), 'exile');
    });
    const act = log.some(x => /activate Hermit Druid/.test(x));
    check(oracle ? "Thassa's Oracle in hand: Hermit Druid activated" : 'no win card: Hermit Druid left alone, the library kept', oracle ? act : !act && g.you.library.length > 20, [act, g.you.library.length]);
  }
});

console.log('"Counter target spell unless its controller pays {1}" aimed at a spell of our own: we may pay (a421 game 3: Flusterstorm\'s storm copies at our own Flusterstorm, a gap each)');
row('Flusterstorm', () => {
  for (const lands of [3, 0]) {
    const H = table(['Flusterstorm', 'Lightning Bolt', 'Volcanic Island x8'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
    const hg = H.put('op:Hill Giant'); puts(H, 'me', 'Volcanic Island', lands);
    H.t.running = true;
    const b = H.cast('me:Lightning Bolt', { aim: hg, pool: ['R'], hold: true, keepTurn: true });
    H.cast('me:Flusterstorm', { aim: b, pool: ['U'], hold: true, keepTurn: true });
    H.t.running = false; H.settle();
    if (lands) check('three lands open: we pay, Lightning Bolt kills Hill Giant, no gap', hg.zone !== 'battlefield' && H.skips().length === 0 && H.log(/pays \{1\}/, 9).length >= 1, [hg.zone, H.skips(), H.log(/pays|countered|damage/, 6)]);
    else check('no land open: Lightning Bolt is countered, no gap', hg.zone === 'battlefield' && H.skips().length === 0, [hg.zone, H.skips(), H.log(/pays|countered|damage/, 6)]);
  }
});

console.log('d20 attack triggers read through every row of their result table (card lock: edhrec-mrhouse-dice never rolled each row): Hoarding Ogre\'s Treasures, Lightfoot Rogue\'s deathtouch / +1/+0 / +3/+0 and first strike');
row('Hoarding Ogre', () => {
  for (const [r, want] of [[0, 1], [0.5, 2], [0.99, 3]]) {
    const H = table(['Hoarding Ogre', 'Hill Giant x20'], ['Hill Giant x20'], ['Hill Giant x20']); const g = H.G('me');
    const o = H.put('me:Hoarding Ogre'); o.sick = false; g.rng = () => r;
    H.turn('me', { attack: [['me:Hoarding Ogre', 'op']] });
    const t = H.bf('me').filter(x => x === 'Treasure').length;
    check(`a roll of ${1 + Math.floor(r * 20)}: ${want} Treasure(s)`, t === want, [t, H.log(/roll|Treasure/, 20)]);
    check('no gap', !H.skips().length, H.skips());
  }
});
row('Lightfoot Rogue', () => {
  for (const [r, plus, fs] of [[0, 0, false], [0.5, 1, false], [0.99, 3, true]]) {
    const H = table(['Lightfoot Rogue', 'Hill Giant x20'], ['Hill Giant x20'], ['Hill Giant x20']); const g = H.G('me'), O = H.G('op');
    const o = H.put('me:Lightfoot Rogue'); o.sick = false; g.rng = () => r; const base = g.chars(o).power, l0 = O.you.life;
    const n0 = H.log(/./, 99999).length; H.turn('me', { attack: [['me:Lightfoot Rogue', 'op']] });
    const log = H.log(/./, 99999).slice(n0);
    check(`a roll of ${1 + Math.floor(r * 20)}: deathtouch, +${plus}/+0${fs ? ', first strike' : ''}`, log.some(l => /gains deathtouch/.test(l)) && l0 - O.you.life === base + plus && log.some(l => /gains first strike/.test(l)) === fs, [base, l0 - O.you.life, log.filter(l => /Rogue|roll|deathtouch|first strike|damage/.test(l)).slice(0, 10)]);
    check('no gap', !H.skips().length, H.skips());
  }
});

console.log('"You may cast target instant or sorcery card from your graveyard" (paid for) aims at a card it can pay for now (a2125 game 34: Emet-Selch of the Third Seat aimed twice at a Dig Through Time it could not pay for)');
row('Emet-Selch of the Third Seat', () => {
  const H = table(['Emet-Selch of the Third Seat', 'Dig Through Time', 'Shock', 'Lightning Bolt', 'Volcanic Island x8']); const O = H.G('op');
  H.put('me:Emet-Selch of the Third Seat'); H.put('me:Shock', 'graveyard'); H.put('me:Dig Through Time', 'graveyard'); H.put('me:Volcanic Island');
  const l0 = O.you.life; H.cast('me:Lightning Bolt', { aim: 'player:op', pool: ['R'] });
  check('one land open: Shock is cast from the graveyard (and exiled), Dig Through Time stays', l0 - O.you.life === 5 && H.z('me', 'exile').includes('Shock') && H.z('me', 'graveyard').includes('Dig Through Time'), [l0 - O.you.life, H.z('me', 'exile'), H.log(/targeting|cast|can't/, 8)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('At 20 life or more a Phyrexian pip is paid with life only for the mana it keeps for a card in hand (house session: Zopandrel, Hunger Dominus\'s {G/P}{G/P} paid with 4 life beside three untapped Forests)');
row('Zopandrel, Hunger Dominus', () => {
  for (const bears of [false, true]) {
    const H = table(['Zopandrel, Hunger Dominus', 'Grizzly Bears', 'Hill Giant x2', 'Forest x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Zopandrel, Hunger Dominus'); H.put('me:Hill Giant'); H.put('me:Hill Giant'); puts(H, 'me', 'Forest', 3); if (bears) H.put('me:Grizzly Bears', 'hand');
    const r = H.activate('me:Zopandrel, Hunger Dominus', 0), tapped = g.bf.filter(o => o.def.name === 'Forest' && o.tapped).length;
    if (!bears) check('nothing in hand: both pips paid with Forests, no life', r && g.you.life === 40 && tapped === 2, [r, g.you.life, tapped]);
    else check('Grizzly Bears in hand: one pip with a Forest, one with 2 life (two Forests left for the Bears)', r && g.you.life === 38 && tapped === 1, [r, g.you.life, tapped]);
    check('no gap', !H.skips().length, H.skips());
  }
});

console.log('A "change the target of target spell" answer is cast only while the spell has a new target that is not ours (a423 game 37: Misdirection, exiling Stifle, at Into the Flood Maw with no other creature an opponent of its caster controlled)');
row('Misdirection', () => {
  for (const other of [false, true]) {
    const H = table(['Misdirection', 'Stifle', 'Hill Giant', 'Island x8'], ['Into the Flood Maw', 'Island x8'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const hg = H.put('me:Hill Giant'); H.put('me:Misdirection', 'hand'); H.put('me:Stifle', 'hand'); if (other) H.put('op2:Grizzly Bears');
    H.t.running = true; H.cast('op:Into the Flood Maw', { aim: hg, pool: ['U'], hold: true, keepTurn: true }); H.t.running = false; H.settle();
    if (!other) check('no other creature of an opponent of the caster: Misdirection and Stifle stay in hand', H.z('me', 'hand').includes('Misdirection') && H.z('me', 'hand').includes('Stifle'), [H.z('me', 'hand'), H.log(/cast|targets/, 6)]);
    else check('Grizzly Bears out: Misdirection moves Into the Flood Maw to it, Hill Giant stays', hg.zone === 'battlefield' && !H.bf('op2').includes('Grizzly Bears'), [hg.zone, H.bf('op2'), H.log(/cast|targets/, 6)]);
    check('no gap', !H.skips().length, H.skips());
  }
});

console.log('A creature of ours sacrificed as it becomes a target is no target for our copy ability (a423 game 6: Orthion, Hero of Lavabrink aimed at our Phantasmal Image copying Overlord of the Hauntwoods: the Image sacrificed, the ability fizzled)');
row('Orthion, Hero of Lavabrink', () => {
  const { H, log } = turn(['Orthion, Hero of Lavabrink', 'Phantasmal Dragon', 'Grizzly Bears', 'Mountain x30'], null, (H, g) => {
    puts(H, 'me', 'Mountain', 3); H.put('me:Orthion, Hero of Lavabrink'); H.put('me:Grizzly Bears'); H.put('me:Phantasmal Dragon'); g.bf.forEach(o => { o.sick = false; });
  });
  check('Phantasmal Dragon is not targeted and stays', H.bf('me').some(n => /^Phantasmal Dragon/.test(n)) && !log.some(s => /targeting Phantasmal Dragon/.test(s)), [H.bf('me'), log.filter(s => /Orthion|targeting|copy|sacrifice|fizzle/.test(s)).slice(0, 8)]);
  check('Orthion copies Grizzly Bears', log.some(s => /create a token copy of Grizzly Bears/.test(s)), log.filter(s => /Orthion|targeting|copy/.test(s)).slice(0, 6));
  check('no gap', !H.skips().length, H.skips());
});

console.log('An optional "you may pay" loop is ended by its player: paid at most 50 times a turn (a2301 game 33: Springheart Nantuko on Lumra, Bellow of the Woods beside Spelunking, paid with the Havenwood Battleground each copy returned, 6,600 times into the trigger cap)');
row('Springheart Nantuko', () => {
  const H = mk({ me: ['Lumra, Bellow of the Woods', 'Springheart Nantuko', 'Havenwood Battleground', 'Spelunking', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me');
  for (let i = 0; i < 4; i++) H.put('me:Forest');
  H.put('me:Spelunking'); const lu = H.put('me:Lumra, Bellow of the Woods'); for (const l of g.bf.filter(o => o.def.name === 'Forest')) l.tapped = false;
  const sn = H.cast('me:Springheart Nantuko', { mode: 'bestow', aim: 'me:Lumra, Bellow of the Woods' });
  g.you.library.slice().forEach(o => g.move(o, 'exile')); g.you.hand.slice().forEach(o => g.move(o, 'exile')); for (const l of g.bf.filter(o => o.def.name === 'Forest')) l.tapped = true;
  const n0 = H.log(/./, 999999).length; H.put('me:Havenwood Battleground'); H.settle();
  const n = H.log(/./, 999999).slice(n0).filter(s => /create a token copy of Lumra/.test(s)).length;
  check('bestowed on Lumra', !!(sn && sn.attachedTo === lu), sn && sn.attachedTo && sn.attachedTo.def.name);
  check('the loop runs, then stops at 50 copies; no trigger cap', n >= 10 && n <= 51 && !H.skips().length, [n, H.skips()]);
});

console.log('A loyalty ability\'s "Add one mana … When you spend this mana to cast an Aura spell this turn, …" is a delayed trigger its mana sets off (a2303 game 13: The Unluckiest Planeswalker\'s +1, a gap each time)');
row('The Unluckiest Planeswalker', () => {
  for (const mode of ['aura', 'creature', 'lands']) {
    const H = table(['The Unluckiest Planeswalker', 'Rancor', 'Grizzly Bears', 'Llanowar Elves', 'Forest x10']); const g = H.G('me');
    H.put('me:The Unluckiest Planeswalker'); const el = H.put('me:Llanowar Elves'); if (mode === 'lands') H.put('me:Forest');
    H.activate('me:The Unluckiest Planeswalker', 0, { loyalty: true, keepTurn: true });
    if (mode === 'lands') g.you.pool.length = 0;
    if (mode === 'creature') { g.you.pool.push('G'); H.cast('me:Grizzly Bears', { noMana: true, keepPool: true }); } else H.cast('me:Rancor', { aim: el, noMana: true, keepPool: true });
    const grem = H.bf('me').filter(n => n === 'Gremlin').length;
    if (mode === 'aura') check('its mana casts Rancor: a Gremlin', grem === 1 && H.bf('me').includes('Rancor'), [H.bf('me'), H.log(/emblem|Gremlin|cast/, 6)]);
    else if (mode === 'creature') check('its mana casts Grizzly Bears: no Gremlin', grem === 0 && H.bf('me').includes('Grizzly Bears'), H.bf('me'));
    else check('Rancor paid with a Forest, its mana gone: no Gremlin', grem === 0 && H.bf('me').includes('Rancor'), H.bf('me'));
    check(`${mode}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('Station\'s reminder words the data kept as an ability of their own are the keyword, not a second ability (a2303 game 14: Borg Scout Sphere, 40 creatures tapped into it past its 6+)');
row('Borg Scout Sphere', () => {
  const H = table(['Borg Scout Sphere', 'Hill Giant x4', 'Forest x20'], ['Craw Wurm x4', 'Plains x8'], ['Craw Wurm x4', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  const b = H.put('me:Borg Scout Sphere'); for (let i = 0; i < 4; i++) { H.put('me:Hill Giant'); H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); }
  g.bf.forEach(o => { o.sick = false; });
  check('one activated ability, the Station keyword', b.def.activated.length === 1 && /^Station \(/.test(b.def.activated[0].a.text), b.def.activated.map(r => r.a.text));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  for (let t = 0; t < 3; t++) H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('stationed once a turn, not past 6', ((b.counters || {}).charge || 0) === 6, b.counters);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A spell that returns cards from our graveyard, the rest of it about "either of them", does nothing with no such card there (a424 game 13: Call of the Death-Dweller cast with no creature card in the graveyard)');
row('Call of the Death-Dweller', () => {
  for (const bears of [false, true]) {
    const { H, g, log } = turn(['Call of the Death-Dweller', 'Llanowar Elves', 'Divination', 'Hill Giant', 'Swamp x20'], null, (H, g) => {
      puts(H, 'me', 'Swamp', 7); H.put('me:Call of the Death-Dweller', 'hand'); H.put('me:Divination', 'graveyard'); H.put('me:Hill Giant'); if (bears) H.put('me:Llanowar Elves', 'graveyard');
    });
    const cast = log.some(s => /cast Call of the Death-Dweller/.test(s));
    if (!bears) check('no creature card in the graveyard: not cast', !cast && H.z('me', 'hand').includes('Call of the Death-Dweller'), log.filter(s => /cast/.test(s)));
    else check('Grizzly Bears there: cast, it returns', cast && H.bf('me').includes('Llanowar Elves'), [log.filter(s => /cast/.test(s)), H.bf('me')]);
    check(`bears ${bears}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('A look at what a "destroy all" spell of ours takes of another seat\'s artifacts reads that seat\'s board quietly (a424 game 37: Fell the Mighty, a filter gap on the seat of Ramos)');
row('Fell the Mighty', () => {
  const { H, log } = turn(['Fell the Mighty', 'Memnite', 'Plains x20'], ['Hill Giant x2', 'Ornithopter', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 5); H.put('me:Fell the Mighty', 'hand'); H.put('me:Memnite'); H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Ornithopter');
  });
  check('Fell the Mighty cast, Hill Giant destroyed', log.some(s => /cast Fell the Mighty/.test(s)) && !H.bf('op').includes('Hill Giant'), [log.filter(s => /cast/.test(s)), H.bf('op')]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A return of "a card at random" from our graveyard is a random pick of any card, no filter (a424 game 75: Fossil Find, a gap at each look)');
row('Fossil Find', () => {
  for (const full of [false, true]) {
    const { H, log } = turn(['Fossil Find', 'Hill Giant', 'Divination', 'Forest x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 1); H.put('me:Fossil Find', 'hand'); if (full) { H.put('me:Hill Giant', 'graveyard'); H.put('me:Divination', 'graveyard'); }
    });
    const cast = log.some(s => /cast Fossil Find/.test(s));
    check(`graveyard ${full ? 'with two cards: cast' : 'empty: not cast'}`, cast === full, log.filter(s => /cast|return/.test(s)));
    check(`graveyard ${full}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('An instant whose copy is of the next spell we cast is no copy of a spell on the stack (a2305 game 42: Galvanic Iteration cast in answer to an opponent\'s Skyshroud Claim, nothing of ours to copy)');
row('Galvanic Iteration', () => {
  for (const copier of ['Galvanic Iteration', 'Twincast']) {
    const H = table([copier, 'Island x10', 'Mountain x10'], ['Divination', 'Island x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 2); H.put('me:Mountain'); H.put('me:' + copier, 'hand');
    g.pilot.respond = makePilot().respond;
    const n0 = H.log(/./, 99999).length; H.cast('op:Divination'); const log = H.log(/./, 99999).slice(n0);
    const cast = log.some(s => s.includes('cast ' + copier));
    if (copier === 'Twincast') check('Twincast: cast on the opponent\'s Divination, we draw two', cast && g.you.hand.length === 2, [log.filter(s => /cast|draw/.test(s)), g.you.hand.length]);
    else check('Galvanic Iteration: kept in hand', !cast && H.z('me', 'hand').includes(copier), log.filter(s => /cast|copied/.test(s)));
  }
});

console.log('An optional fight of ours is not taken into a trade of a bigger card of ours for a smaller one (a2305 game 90: Thorn Mammoth, 2 damage on it, fought a 4/2 Sakashima and died)');
row('Thorn Mammoth', () => {
  for (const foe of ['Craw Wurm', 'Grizzly Bears']) {
    const H = table(['Thorn Mammoth', 'Llanowar Elves', 'Forest x20'], [foe, 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('op:' + foe); H.put('me:Thorn Mammoth'); H.put('me:Llanowar Elves');
    const alive = H.bf('me').includes('Thorn Mammoth'), theirs = H.bf('op').includes(foe);
    if (foe === 'Craw Wurm') check('a 6/4 Craw Wurm: no fight, Thorn Mammoth lives', alive && theirs, [H.bf('me'), H.bf('op'), H.log(/fight/, 4)]);
    else check('Grizzly Bears: fought and killed', alive && !theirs, [H.bf('me'), H.bf('op')]);
    check(`${foe}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('"Target opponent gains 2 life" is an opponent\'s gain, not ours (a2307 game 4: Phelddagrif\'s {W} ability gained its controller 2 life, eighty times a turn)');
row('Phelddagrif', () => {
  { const H = table(['Phelddagrif', 'Plains x20']); H.put('me:Phelddagrif'); H.activate('me:Phelddagrif', 1, { pool: ['W'] });
    check('the opponent gains 2, we gain none; Phelddagrif flies', H.G('me').you.life === 40 && H.G('op').you.life + H.G('op2').you.life === 82 && H.kws('me:Phelddagrif').includes('flying'), [H.life(), H.kws('me:Phelddagrif')]); }
  const { H, log } = turn(['Phelddagrif', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 6); H.put('me:Phelddagrif'); });
  const n = log.filter(s => /activate Phelddagrif: \{W\}/.test(s)).length;
  check('the pilot does not pump life into the opponents: at most one {W} activation', n <= 1 && H.G('me').you.life === 40, [n, H.life()]);
});

console.log('A help for one target creature, with no creature of ours, is not given to an opponent\'s (a2307 game 88: Practiced Offense gave Wick, the Whorled Mind double strike)');
row('Practiced Offense', () => {
  for (const mine of [false, true]) {
    const { H, log } = turn(['Practiced Offense', 'Grizzly Bears', 'Plains x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 3); H.put('me:Practiced Offense', 'hand'); H.put('op:Hill Giant'); if (mine) H.put('me:Grizzly Bears');
    });
    const cast = log.some(s => /cast Practiced Offense/.test(s)), theirs = log.some(s => /Hill Giant gains/.test(s)) || H.kws('op:Hill Giant').some(k => /double|lifelink/i.test(k)) || H.ctr('op:Hill Giant') > 0;
    if (!mine) check('no creature of ours: not cast, Hill Giant gets nothing', !cast && !theirs, log.filter(s => /cast|gains|counter/.test(s)));
    else check('Grizzly Bears: anything given goes to ours, not Hill Giant', !theirs, log.filter(s => /cast|gains|counter/.test(s)));
  }
});

console.log('Our commander\'s own "When ~ dies, you may cast it from your graveyard" keeps it in the graveyard for the trigger (a2307 game 17: Hildibrand Manderville sacrificed, sent to the command zone, "nothing to cast")');
row('Hildibrand Manderville', () => {
  const H = table(["Hildibrand Manderville // Gentleman's Rise", 'Swamp x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const o = H.put('me:Hildibrand Manderville'); o.isCommander = true; puts(H, 'me', 'Swamp', 4);
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  g.sacrifice(o); H.settle();
  check('still in the graveyard as its trigger resolves: the Adventure is allowed', o.zone === 'graveyard' && !H.log(/nothing to cast as an Adventure/).length, [o.zone, H.log(/Hildibrand/, 3)]);
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('Gentleman\'s Rise cast from the graveyard: a Zombie', H.bf('me').includes('Zombie'), [H.bf('me'), H.log(/cast|Zombie/, 4)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('Demonic Consultation for a Thassa\'s Oracle win only with the mana for both, colors counted together (a424 game 40: {U}{U} and {B} from two colored lands and a Mana Vault: the library exiled, decked)');
row('Demonic Consultation', () => {
  for (const third of ['Mana Vault', 'Watery Grave']) {
    const { H, g, log } = turn(['Demonic Consultation', "Thassa's Oracle", 'Watery Grave x3', 'Gloomlake Verge', 'Mana Vault', 'Island x30'], null, (H, g) => {
      g.bf.filter(o => o.def.isLand).forEach(o => g.move(o, 'library')); g.you.landsPlayed = 1;
      g.you.library.filter(o => o.def.name === 'Island').forEach(o => g.move(o, 'exile'));
      H.put('me:Watery Grave'); H.put('me:Gloomlake Verge'); H.put('me:' + third); H.put('me:Demonic Consultation', 'hand'); H.put("me:Thassa's Oracle", 'hand');
    });
    const cons = log.some(s => /cast Demonic Consultation/.test(s));
    if (third === 'Mana Vault') check('two colored lands and Mana Vault: Consultation held, the library kept', !cons && g.you.library.length > 0, [log.filter(s => /cast|exile|chooses/.test(s)), g.you.library.length]);
    else check('three colored lands: Consultation names the Oracle, the Oracle wins', log.some(s => /chooses the name Thassa's Oracle/.test(s)) && log.some(s => /wins on turn/.test(s)), log.filter(s => /cast|wins|chooses/.test(s)));
  }
});

console.log('Narset\'s Reversal\'s "then return it to its owner\'s hand" returns the spell it copied (a2305 game 7: our own Austere Command copied and then resolved as well)');
row("Narset's Reversal", () => {
  for (const caster of ['me', 'op']) {
    const H = mk({ me: ["Narset's Reversal", 'Divination', 'Island x20'], op: ['Divination', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); H.G('op').you.hand.slice().forEach(o => H.G('op').move(o, 'library'));
    H.t.running = true; const d = H.cast(caster + ':Divination', { hold: true, keepTurn: true });
    H.cast("me:Narset's Reversal", { aim: d, keepTurn: true, hold: true }); H.t.running = false; H.settle();
    check(`${caster}'s Divination: copied (we draw two), the spell back in its owner's hand`, d.zone === 'hand' && H.z(caster, 'hand').includes('Divination') && g.you.hand.filter(o => o.def.name !== 'Divination').length === 2, [d.zone, H.z('me', 'hand'), H.z('op', 'hand')]);
    check(`${caster}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('An untap-all spell taps the mana permanents it untaps for their mana first (a2307 game 60: Dramatic Reversal paid from an Island and Thought Vessel untapped only the Vessel, Sol Ring and Everflowing Chalice never tapped)');
row('Dramatic Reversal floats its rocks first', () => {
  const { g, log } = turn(['Dramatic Reversal', 'Sol Ring', 'Mind Stone', 'Wurmcoil Engine', 'Island x20'], null, (H, g) => {
    puts(H, 'me', 'Island', 2); H.put('me:Sol Ring'); H.put('me:Mind Stone'); H.put('me:Dramatic Reversal', 'hand'); H.put('me:Wurmcoil Engine', 'hand'); g.you.landPlays = 0; g.you.landsPlayed = 1; });
  const i = log.findIndex(s => /cast Dramatic Reversal/.test(s));
  check('Dramatic Reversal cast, Sol Ring and Mind Stone untapped by it', i >= 0 && log.slice(i).some(s => /untap .*Sol Ring/.test(s) && /Mind Stone/.test(s)), log.filter(s => /cast|untap|taps/.test(s)));
  check('five mana out makes six: Wurmcoil Engine cast after it', log.slice(Math.max(0, i)).some(s => /cast Wurmcoil Engine/.test(s)) && g.bf.some(o => o.def.name === 'Wurmcoil Engine'), log.filter(s => /cast|untap|taps/.test(s)));
});

console.log('Voracious Bibliophile\'s "draw that many" counts the targets the spell was cast with after it left the stack (a425 game 98: Mathemagics gone first, a gap)');
row('Voracious Bibliophile, spell gone', () => {
  const H = table(['Voracious Bibliophile', 'Lightning Bolt', 'Island x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Voracious Bibliophile');
  H.t.running = true; const b = H.cast('me:Lightning Bolt', { aim: 'player:op', hold: true, keepTurn: true });
  const k = H.t.stack.findIndex(x => x.obj === b); if (k >= 0) H.t.stack.splice(k, 1); g.move(b, 'graveyard');
  H.t.running = false; H.settle();
  check('one target: one card, no gap', g.you.hand.length === 1 && !H.skips().length, [g.you.hand.length, H.skips()]);
});

console.log('Mardu Siegebreaker exiles a creature of ours whose copies it sends at each opponent (a425 game 65: it exiled nothing, then "nothing to copy" on every attack)');
row('Mardu Siegebreaker', () => {
  const { log } = turn(['Mardu Siegebreaker', 'Serra Angel', 'Mountain x20', 'Plains x2', 'Swamp x2'], null, (H, g) => {
    H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:Plains'); H.put('me:Swamp'); H.put('me:Serra Angel'); H.put('me:Mardu Siegebreaker', 'hand'); });
  check('Serra Angel exiled, a copy made for each opponent', log.some(s => /exile Serra Angel/.test(s)) && log.some(s => /create 2 token copies of Serra Angel/.test(s)) && !log.some(s => /nothing to copy/.test(s)), log.filter(s => /cast|exile|copy|copies/.test(s)));
});

console.log('A commander cast as its Adventure stays in exile "on an adventure", the creature then cast from there (903.9a: its owner may choose; it went to the command zone)');
row('Kellan, Daring Traveler', () => {
  const H = table(['Kellan, Daring Traveler // Journey On', 'Forest x20', 'Plains x3']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  H.put('me:Forest'); const k = H.put('me:Kellan, Daring Traveler', 'hand'); k.isCommander = true; H.put('op:Grizzly Bears');
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && x !== 'mainPhase') g.pilot[x] = real[x];
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('Journey On cast, Kellan in exile on an adventure', H.log(/cast Journey On/).length > 0 && k.zone === 'exile' && k.onAdventure, [k.zone, H.log(/Journey On|Kellan/, 4)]);
  for (let i = 0; i < 3; i++) H.put('me:Plains');
  H.turn('op', {}); H.turn('op2', {}); H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('Kellan cast from exile, no commander tax counted', k.zone === 'battlefield' && !(g.you.commanderCasts > 0), [k.zone, g.you.commanderCasts]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('Ichormoon Gauntlet\'s "choose a counter on target permanent" with only counters we would rather not add aims at a permanent with none (a2305 game 23: a third -1/-1 counter on our own Nicol Bolas, the Ravager)');
row('Ichormoon Gauntlet', () => {
  for (const good of [false, true]) {
    const H = table(['Ichormoon Gauntlet', 'Hill Giant', 'Divination', 'Island x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Island'); H.put('me:Island'); H.put('me:Island'); H.put('me:Ichormoon Gauntlet');
    const mine = H.put('me:Hill Giant'); mine.counters = { [good ? '+1/+1' : '-1/-1']: 1 };
    const theirs = H.put('op:Hill Giant'); theirs.counters = { '+1/+1': 1 };
    H.cast('me:Divination'); H.settle();
    const c = mine.counters || {};
    check(good ? 'our +1/+1 counter: another one on it' : 'our -1/-1 counter: none added, none on the opponent\'s +1/+1 giant either',
      good ? c['+1/+1'] === 2 && theirs.counters['+1/+1'] === 1 : c['-1/-1'] === 1 && theirs.counters['+1/+1'] === 1, [mine.counters, theirs.counters, H.log(/targeting|counter/, 4)]);
    check(`${good}: no gap`, !H.skips().length, H.skips());
  }
});

console.log('A graveyard exile answering a reanimation aimed at our card takes that card, once (a2309 game 1: Withered Wretch, against Sepulchral Primordial\'s trigger on our Overseer of the Damned, exiled twelve other cards and never the Overseer)');
row('Withered Wretch answers Reanimate', () => {
  const H = mk({ me: ['Withered Wretch', 'Craw Wurm', 'Hill Giant', 'Swamp x20'], op: ['Reanimate', 'Serra Angel', 'Lightning Bolt', 'Swamp x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Swamp', 4); H.put('me:Withered Wretch');
  H.put('me:Craw Wurm', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('op:Serra Angel', 'graveyard'); H.put('op:Lightning Bolt', 'graveyard'); H.put('op:Swamp');
  const n0 = H.log(/./, 99999).length;
  H.cast('op:Reanimate');
  const log = H.log(/./, 99999).slice(n0), aim = (log.find(s => /targeting me's /.test(s)) || '').replace(/.*targeting me's /, '').trim();
  check('the targeted card exiled, by one activation; the opponent\'s graveyard untouched', !!aim && H.z('me', 'exile').includes(aim) && log.filter(s => /activate Withered Wretch/.test(s)).length === 1 && H.z('op', 'graveyard').includes('Serra Angel') && H.z('op', 'graveyard').includes('Lightning Bolt'), [aim, log.filter(s => /Wretch|exile|Reanimate/.test(s)), H.z('op', 'graveyard')]);
});

console.log('Shiko and Narset\'s "If you don\'t copy a spell this way, draw a card" counts as a draw for a second spell with no target (a425 game 63: Lyse Hext cast at 1 life under an opponent\'s Razorkin Needlehead: out)');
row('Shiko and Narset, Unified', () => {
  for (const life of [2, 10]) {
    const { g, log } = turn(['Shiko and Narset, Unified', 'Llanowar Elves', 'Forest x20'], ['Razorkin Needlehead', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 6); H.put('me:Shiko and Narset, Unified'); H.put('op:Razorkin Needlehead');
      H.put('me:Llanowar Elves', 'hand'); H.put('me:Grizzly Bears', 'hand'); g.you.life = life; });
    const casts = log.filter(s => /\] cast /.test(s)).length;
    check(life === 2 ? 'at 2 life (1 after the draw step): one spell, no second one to draw into the Needlehead' : 'at 10 life: both cast',
      life === 2 ? casts === 1 && !g.eliminated : casts === 2, [casts, g.you.life, log.filter(s => /cast|draw|out/.test(s))]);
  }
});

console.log('A spell\'s own "Sacrifice a creature" is a death of ours an opponent\'s Massacre Wurm charges for (a2311 game 24: Victimize cast at 2 life: out)');
row('Victimize under Massacre Wurm', () => {
  for (const life of [2, 10]) {
    const { g, log } = turn(['Victimize', 'Craw Wurm x2', 'Llanowar Elves', 'Swamp x20'], ['Massacre Wurm', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); H.put('op:Massacre Wurm'); H.put('me:Llanowar Elves'); H.put('me:Craw Wurm', 'graveyard'); H.put('me:Craw Wurm', 'graveyard');
      H.put('me:Victimize', 'hand'); g.you.life = life; });
    const cast = log.some(s => /cast Victimize/.test(s));
    check(life === 2 ? 'at 2 life: held' : 'at 10 life: cast, two Craw Wurms back', life === 2 ? !cast && !g.eliminated : cast && g.bf.filter(o => o.def.name === 'Craw Wurm').length === 2, [life, log.filter(s => /cast|sacrifice|out/.test(s)), g.you.life]);
  }
});

console.log('No attack on the player a Sower of Discord links us to while the damage would take all our life (a425 game 84: Sidar Jabari of Zhalfir at 5 life attacked that player for 16: out)');
row('Sower of Discord', () => {
  for (const life of [5, 30]) {
    const { H, g } = turn(['Craw Wurm', 'Forest x20'], ['Sower of Discord', 'Plains x8'], (H, g) => {
      const w = H.put('me:Craw Wurm'); w.sick = false; const s = H.put('op:Sower of Discord'); s.chosenPlayers = [g, H.G('op2')]; s.tapped = true;
      H.G('op2').you.life = 6; g.you.life = life; });
    check(life === 5 ? 'at 5 life: the Wurm goes at the other opponent, we live' : 'at 30 life: the Wurm finishes the linked player at 6',
      life === 5 ? !g.eliminated && g.you.life === 5 && H.G('op2').you.life === 6 : H.G('op2').you.life <= 0 && g.you.life === 24, [g.you.life, H.G('op').you.life, H.G('op2').you.life]);
  }
});

console.log('Summons of Saruman\'s flashback X, "Exile X cards from your graveyard", is no more than its "Mill X cards" leaves ten cards in our library (a2311 game 34: X=45 beside a library of 36: decked)');
row('Summons of Saruman flashback X', () => {
  const { g, log } = turn(['Summons of Saruman', 'Opt x40', 'Island x20', 'Mountain x10'], null, (H, g) => {
    puts(H, 'me', 'Island', 3); puts(H, 'me', 'Mountain', 3); H.put('me:Summons of Saruman', 'graveyard');
    const lib = g.you.library.slice(); lib.slice(0, lib.length - 20).forEach(o => g.move(o, 'graveyard')); });
  const c = log.find(s => /cast Summons of Saruman \(X=\d+\) from flashback/.test(s)), x = c ? +/X=(\d+)/.exec(c)[1] : null;
  check('flashed back, X leaving ten cards in the library', x != null && x >= 1 && g.you.library.length >= 10, [c, g.you.library.length]);
});

console.log('An overloaded sweep is priced as a wipe under a death punisher (a2309 game 32: Damn overloaded at 7 life into an opponent\'s Blood Artist, eighteen creatures dying: dead)');
row('Damn overloaded into Blood Artist', () => {
  for (const life of [7, 30]) {
    const { g, log } = turn(['Damn', 'Hill Giant', 'Plains x20', 'Swamp x10'], ['Blood Artist', 'Craw Wurm x6', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 2); puts(H, 'me', 'Swamp', 2); H.put('me:Hill Giant');
      H.put('op:Blood Artist'); puts(H, 'op', 'Craw Wurm', 6); H.put('me:Damn', 'hand'); g.you.life = life; g.you.landsPlayed = 1; });
    const ov = log.some(s => /cast Damn with overload/.test(s));
    check(life === 7 ? 'at 7 life: the overload held' : 'at 30 life: overloaded', life === 7 ? !ov && g.you.life === 7 : ov, [life, g.you.life, log.filter(s => /cast|Damn/.test(s)).slice(0, 4)]);
  }
});

console.log('A spell whose first step exiles a target card of one kind from a graveyard is cast only with one there (n425 game 83: Reenact the Crime cast with no nonland card put into a graveyard that turn: nothing)');
row('Reenact the Crime needs its target', () => {
  for (const now of [false, true]) {
    const H = table(['Reenact the Crime', 'Island x20'], ['Divination', 'Island x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Island', 4); const dv = H.find('op:Divination'); if (!now) H.G('op').move(dv, 'graveyard');
    H.put('me:Reenact the Crime', 'hand'); g.you.landsPlayed = 1;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (now) H.G('op').move(dv, 'graveyard'); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), cast = log.some(s => /cast Reenact the Crime/.test(s));
    check(now ? 'Divination put there this turn: cast, Divination copied' : 'Divination there since an earlier turn: not cast', now ? cast && dv.zone === 'exile' : !cast, [now, dv.zone, log.filter(s => /Reenact|Divination/.test(s)).slice(0, 4)]);
  }
});

console.log('An exchange of control the AI weighs before casting keeps its reading of the card (n425 game 85: Cultural Exchange, weighed with no card, then "those players exchange control of those creatures" a gap as it resolved)');
row('Cultural Exchange, weighed then cast', () => {
  const { H, g, log } = turn(['Cultural Exchange', 'Ornithopter', 'Island x20'], ['Wurmcoil Engine', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 6); H.put('me:Ornithopter'); H.put('op:Wurmcoil Engine'); H.put('me:Cultural Exchange', 'hand'); g.you.landsPlayed = 1; });
  check('cast: Ornithopter for Wurmcoil Engine, no gap', log.some(s => /cast Cultural Exchange/.test(s)) && H.bf('me').includes('Wurmcoil Engine') && H.skips().length === 0, [log.filter(s => /Cultural|gives/.test(s)), H.skips()]);
});

console.log('Yusri, Fortune\'s Flame flips no more coins than cards left to draw (n425 game 13: five chosen beside a library of one after Enter the Infinite, two won: decked)');
row('Yusri beside a short library', () => {
  const H = mk({ me: ["Yusri, Fortune's Flame", 'Hill Giant x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'), y = H.put("me:Yusri, Fortune's Flame"); y.sick = false;
  g.you.library.slice(2).forEach(o => g.move(o, 'exile')); g.rng = () => 0.01;
  H.turn('me', { attack: [["me:Yusri, Fortune's Flame", 'op']], main1: () => {}, main2: () => {} });
  check('one flip chosen, still in the game', H.log(/chooses 1\b/).length === 1 && !g.eliminated && !g.you.lost, [H.log(/chooses|flips|empty library/, 4), g.you.library.length]);
});

console.log('A land whose landfall makes us a creature token is priced with the tolls on creatures entering (n2309 game 5: The Necrobloom at 1 life played a Forest, its Plant entering into an opponent\'s Gideon the Oathless: out)');
row('The Necrobloom under Gideon the Oathless', () => {
  for (const life of [1, 5]) {
    const { g, log } = turn(['The Necrobloom', 'Forest x20'], ['Gideon the Oathless', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 3); H.put('me:The Necrobloom'); H.put('op:Gideon the Oathless'); H.put('me:Forest', 'hand'); g.you.life = life; });
    const played = log.some(s => /play Forest/.test(s));
    check(life === 1 ? 'at 1 life: no land played, still in' : 'at 5 life: the Forest played', life === 1 ? !played && g.you.life === 1 : played, [life, g.you.life, log.filter(s => /play|Plant/.test(s))]);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
