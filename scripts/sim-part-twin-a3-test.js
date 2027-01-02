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
function turn(me, op, setup, op2, spellsBefore) {
  const H = table(me, op, op2); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));   // (no opening hand, no commander: only what the row sets)
  setup(H, g);
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => { if (spellsBefore) g.you.spellsThisTurn = spellsBefore; real.mainPhase(g); }, main2: () => real.mainPhase(g) });   // (spellsBefore: spells already cast this turn)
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

console.log('A mode that only adds mana is not chosen with nothing to spend it on (a210 game 16: Jeska\'s Will added seven red with only Stroke of Genius in hand)');
row("Jeska's Will", () => {
  for (const giant of [false, true]) {
    const { log } = turn(["Jeska's Will", 'Stroke of Genius', 'Hill Giant', 'Craw Wurm x10', 'Mountain x20', 'Island x5'], ['Plains x30'], (H, g) => {
      H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:Island'); H.put("me:Jeska's Will", 'hand'); H.put('me:Stroke of Genius', 'hand'); if (giant) H.put('me:Hill Giant', 'hand');
      g.you.library.filter(o => o.def.isLand || o.def.name === 'Hill Giant').forEach(o => g.move(o, 'exile'));
      for (let i = 0; i < 6; i++) H.put('op:Plains', 'hand');
    });
    if (giant) check('Hill Giant in hand: the mana mode, and Hill Giant cast with it', log.some(s => /choosing mode 1 of 2/.test(s)) && log.some(s => /cast Hill Giant/.test(s)), log);
    else check('only Stroke of Genius (blue) in hand: the exile-and-play mode', log.some(s => /choosing mode 2 of 2/.test(s)), log);
  }
});

console.log('"Target opponent sacrifices a creature" is not the mode chosen when no opponent has a creature (a210 game 17: Pharika\'s Libation did nothing)');
row("Pharika's Libation", () => {
  const { H, log } = turn(["Pharika's Libation", 'Swamp x20'], ['Anthropological Mission', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 3); H.put("me:Pharika's Libation", 'hand'); H.put('op:Anthropological Mission');
  });
  check('the enchantment mode: Anthropological Mission sacrificed', log.some(s => /choosing mode 2 of 2/.test(s)) && !H.bf('op').includes('Anthropological Mission'), [log, H.bf('op')]);
});

console.log('An attack trigger\'s "draw a card for each artifact you control", made twice by Isshin, counts against our library (a214 game 11: Memnarch, the Warden attacked with ten cards left and drew 16)');
row('Memnarch, the Warden', () => {
  for (const lib of [10, 30]) {
    const { H, g, log } = turn(['Memnarch, the Warden', 'Isshin, Two Heavens as One', 'Ornithopter x3', 'Plains x40'], ['Plains x8'], (H, g) => {
      H.put('me:Memnarch, the Warden'); H.put('me:Isshin, Two Heavens as One'); puts(H, 'me', 'Ornithopter', 3); puts(H, 'me', 'Plains', 2);
      for (const o of g.bf) o.sick = false;
      while (g.you.library.length > lib) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    const atk = log.some(s => /attack with [^\n]*Memnarch/.test(s));
    if (lib === 10) check('nine cards after the draw step: Memnarch (2 × 6 cards: itself, 3 Ornithopters, 2 Myr) stays home, the player alive', !atk && !g.eliminated && g.you.library.length === 9, [log, g.you.library.length]);
    else check('29 cards: Memnarch attacks and draws 12', atk && g.you.library.length === 17, [log, g.you.library.length]);
  }
});

console.log('A ritual is not cast when its own cast toll and that of what it buys take our life (a214 game 10: Mana Geyser at 3 life into Liesa, Shroud of Dusk, left at 1 with nothing cast)');
row('Liesa, Shroud of Dusk', () => {
  for (const life of [40, 3]) {
    const { g, log } = turn(['Dark Ritual', 'Hypnotic Specter', 'Swamp x20', 'Craw Wurm x10'], ['Liesa, Shroud of Dusk', 'Plains x8'], (H, g) => {
      H.put('me:Swamp'); H.put('me:Dark Ritual', 'hand'); H.put('me:Hypnotic Specter', 'hand'); H.put('op:Liesa, Shroud of Dusk'); g.you.life = life;
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const rit = log.some(s => /cast Dark Ritual/.test(s)), spec = log.some(s => /cast Hypnotic Specter/.test(s));
    if (life === 40) check('life 40: Dark Ritual, then Hypnotic Specter (2 life each)', rit && spec && g.you.life === 36, [log, g.you.life]);
    else check('life 3: neither cast, still at 3', !rit && !spec && g.you.life === 3, [log, g.you.life]);
  }
});

console.log('A "you may pay {2}. If you do, return this card from your graveyard" trigger is not paid once the card has left the graveyard (a301 game 3: Asgardian Inspiration, three triggers from one Reckless Fireweaver ping, {2} paid three times)');
row('Asgardian Inspiration', () => {
  const H = table(['Asgardian Inspiration', 'Reckless Fireweaver', 'Ornithopter', 'Mountain x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Mountain', 8); H.put('me:Reckless Fireweaver'); H.put('me:Asgardian Inspiration', 'graveyard');
  H.cast('me:Ornithopter');
  const paid = H.log(/pays \{2\}/, 99).length;
  check('paid once, the card back in hand', paid === 1 && g.you.hand.some(o => o.def.name === 'Asgardian Inspiration'), [paid, H.log(/Asgardian|pays/, 20)]);
});

console.log('Saw in Half is not cast at the end of a turn on an opponent\'s creature (a301 game 1: on Kate Stewart\'s Overlord of the Mistmoors, which came back as two copies and four Insects)');
row('Saw in Half', () => {
  for (const spell of ['Saw in Half', 'Murder']) {
    const H = table([spell, 'Swamp x20'], ['Plains x8'], ['Overlord of the Mistmoors', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    puts(H, 'me', 'Swamp', 3); H.put('me:' + spell, 'hand'); H.put('op2:Overlord of the Mistmoors');
    H.turn('op2', {});
    const cast = H.log(new RegExp('cast ' + spell), 9).length > 0;
    if (spell === 'Murder') check('Murder (control): cast at the end of the turn on the Overlord', cast && !H.bf('op2').includes('Overlord of the Mistmoors'), H.log(/./, 20));
    else check('Saw in Half: kept in hand, the Overlord left alone', !cast && H.bf('op2').filter(x => /Overlord/.test(x)).length === 1, H.log(/./, 20));
  }
});

console.log('An additional cost of "pay 3 life" chosen among others is logged as the life paid (a301 game 5: "Bitter Triumph: pays pay life as its additional cost")');
row('Bitter Triumph', () => {
  const H = table(['Bitter Triumph', 'Swamp x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Swamp', 2); H.put('op:Hill Giant'); H.put('me:Bitter Triumph', 'hand');
  H.cast('me:Bitter Triumph');
  const l = H.log(/additional cost/, 9);
  check('"pays 3 life"', l.some(s => /pays 3 life as its additional cost/.test(s)) && g.you.life === 37, [l, g.you.life]);
});

console.log('A spree mode that only pays off this turn\'s combat damage by our creatures is not bought with no creature to attack (a301 game 23: Great Train Heist on turn 2 for its Treasure mode, no creature out)');
row('Great Train Heist', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Great Train Heist', 'Hill Giant', 'Mountain x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 2); H.put('me:Great Train Heist', 'hand'); if (giant) H.put('me:Hill Giant');
      for (const o of g.bf) o.sick = false;
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Great Train Heist/.test(s));
    if (!giant) check('no creature: not cast', !cast, log);
    else check('a Hill Giant to attack with: cast', cast, log);
  }
});

console.log('"Sacrifice five Treasures" can\'t be activated while we control Quark, Humble Proprietor ("You can\'t sacrifice Treasure tokens") (a301 game 17: Magda searched 19 times, each "Treasure can\'t be sacrificed")');
row('Magda, Brazen Outlaw', () => {
  for (const quark of [false, true]) {
    const H = table(['Magda, Brazen Outlaw', 'Quark, Humble Proprietor', 'Sol Ring', 'Mountain x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    H.put('me:Magda, Brazen Outlaw'); if (quark) H.put('me:Quark, Humble Proprietor');
    for (let i = 0; i < 5; i++) g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
    const magda = g.bf.find(o => o.def.name === 'Magda, Brazen Outlaw'), rec = magda.def.activated.find(r => /Sacrifice five Treasures/i.test(r.text || r.a && r.a.text || ''));
    const info = rec ? g.activatable(magda, rec) : 'no ability';
    const treasures = g.bf.filter(o => /Treasure/.test(o.def.name)).length;
    if (quark) check('with Quark: not activatable', !info && treasures === 5, [!!info, treasures]);
    else check('without Quark: activatable', !!info, !!info);
  }
});

console.log('"Target creature gets +X/+X until end of turn, where X is your devotion to green" is a combat trick, held in a main phase (a301 game 42: Aspect of Hydra cast in main 1 on a creature that had just entered)');
row('Aspect of Hydra', () => {
  const { log } = turn(['Aspect of Hydra', 'Llanowar Elves', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 3); H.put('me:Aspect of Hydra', 'hand'); H.put('me:Llanowar Elves', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('Llanowar Elves cast, Aspect of Hydra kept', log.some(s => /cast Llanowar Elves/.test(s)) && !log.some(s => /cast Aspect of Hydra/.test(s)), log);
});

console.log('"Put one of them onto the battlefield" does not take a 0/0 that dies at once while another card is there (a301 game 43: Colossal Grave-Reaver put Hydroid Krasis, not Hedron Crab, onto the battlefield)');
row('Colossal Grave-Reaver', () => {
  const H = table(['Colossal Grave-Reaver', 'Thought Scour', 'Hydroid Krasis', 'Hedron Crab', 'Island x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Colossal Grave-Reaver'); H.put('me:Thought Scour', 'hand');
  for (const n of ['Hedron Crab', 'Hydroid Krasis']) { const c = g.you.library.find(o => o.def.name === n); g.you.library.splice(g.you.library.indexOf(c), 1); g.you.library.unshift(c); }
  H.cast('me:Thought Scour', { aim: 'player:me' });
  check('Hedron Crab put onto the battlefield, Krasis left in the graveyard', H.bf('me').includes('Hedron Crab') && g.you.graveyard.some(o => o.def.name === 'Hydroid Krasis'), [H.bf('me'), H.log(/./, 15)]);
});

console.log('A creature whose own "each player sacrifices a creature" enters trigger resolves may be the one given up (a301 game 48: Merciless Executioner\'s trigger took Sephiroth, our commander)');
row('Merciless Executioner', () => {
  const H = table(['Merciless Executioner', 'Hill Giant', 'Swamp x20'], ['Llanowar Elves', 'Plains x8'], ['Llanowar Elves', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  H.put('me:Hill Giant'); const giant = g.bf.find(o => o.def.name === 'Hill Giant'); giant.isCommander = true;
  H.put('op:Llanowar Elves'); H.put('op2:Llanowar Elves');
  H.cast('me:Merciless Executioner');
  check('the Executioner sacrificed, Hill Giant (commander) kept', H.bf('me').includes('Hill Giant') && !H.bf('me').includes('Merciless Executioner'), [H.bf('me'), H.log(/sacrifice/, 9)]);
});

console.log('"Change the target of target spell or ability with a single target" is not cast at an item with two targets (a301 game 81: Bolt Bend at The Kang Dynasty\'s chapter I, two targets, did nothing)');
row('Bolt Bend', () => {
  for (const n of [1, 2]) {
    const H = table(['Bolt Bend', 'Hill Giant x2', 'Mountain x20'], ['Murder', 'Plains x8']); const g = H.G('me'), op = H.G('op');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Mountain', 4); H.put('me:Hill Giant'); H.put('me:Hill Giant'); H.put('me:Bolt Bend', 'hand'); H.put('op:Murder', 'hand');
    const giants = g.bf.filter(o => o.def.name === 'Hill Giant');
    const src = op.you.hand.find(o => o.def.name === 'Murder');
    const top = { kind: 'ability', label: 'Murder', g: op, obj: src, ctx: { picked: new Map([[{ op: 'destroy' }, giants.slice(0, n)]]) } };
    H.t.stack.push(top);   // (on the table's stack: Game#castable asks it for a targeted item)
    const r = makePilot().respond0(g, { top, stack: [top] });
    H.t.stack.pop();
    const bend = !!(r && r.obj && r.obj.def.name === 'Bolt Bend');
    if (n === 1) check('one target (a Hill Giant of ours): Bolt Bend cast', bend, r && r.obj && r.obj.def.name);
    else check('two targets: Bolt Bend kept', !bend, r && r.obj && r.obj.def.name);
  }
});

console.log('"When this land enters, return a land you control to its owner\'s hand" names no target: a doubled trigger returns a second land (a302 game 8: Guildless Commons\' second trigger "fizzles (no legal target)" after the first returned the Forest both had picked)');
row('Simic Growth Chamber', () => {
  for (const yarok of [false, true]) {
    const H = table(['Simic Growth Chamber', 'Yarok, the Desecrated', 'Forest x10', 'Island x10']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    puts(H, 'me', 'Forest', 2); H.put('me:Island'); if (yarok) H.put('me:Yarok, the Desecrated');
    const n0 = H.log(/./, 99999).length;
    H.put('me:Simic Growth Chamber');
    const log = H.log(/./, 99999).slice(n0), lands = H.bf('me').filter(x => /Forest|Island|Chamber/.test(x)).length;
    check(`${yarok ? 'Yarok: two lands' : 'one land'} returned, nothing fizzles`, H.z('me', 'hand').length === (yarok ? 2 : 1) && lands === (yarok ? 2 : 3) && !log.some(s => /fizzles/.test(s)), [log, H.bf('me'), H.z('me', 'hand')]);
  }
});

console.log('A spree mode that untaps all our creatures and adds a combat, or pumps them, is worth nothing with no creature of ours (r301 game 23: Great Train Heist cast for 3 with no creature after the Treasure mode was ruled out)');
row('Great Train Heist (no creature, three lands)', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Great Train Heist', 'Hill Giant', 'Mountain x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 3); H.put('me:Great Train Heist', 'hand'); if (giant) H.put('me:Hill Giant');
      for (const o of g.bf) o.sick = false;
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Great Train Heist/.test(s));
    if (!giant) check('no creature: not cast', !cast, log);
    else check('a Hill Giant to attack with: cast', cast, log);
  }
});

console.log('"Untap all creatures you control. Those creatures get +1/+1 until end of turn" is weighed without testing "those creatures" as a group (s302 game 50: every seat logged "Gideon, Martial Paragon: filter: Those creatures")');
row('Gideon, Martial Paragon', () => {
  const { H, log } = turn(['Gideon, Martial Paragon', 'Hill Giant', 'Plains x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 5); H.put('me:Hill Giant'); H.put('me:Gideon, Martial Paragon', 'hand'); H.put('op:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const sk = H.skips().filter(s => /Those creatures/.test(s));
  check('+2 used, no "filter: Those creatures" gap', log.some(s => /Gideon, Martial Paragon \(loyalty 7\): \+2/.test(s)) && !sk.length, [sk, log]);
});

console.log('A tutor for a card with mana value up to a count is not cast while no card in the library fits (s302 game 5: Mausoleum Secrets on turn 2 with no creature card in the graveyard "finds nothing")');
row('Mausoleum Secrets', () => {
  for (const dead of [0, 2]) {
    const { log } = turn(['Mausoleum Secrets', 'Bitter Triumph', 'Hill Giant x2', 'Swamp x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 2); H.put('me:Mausoleum Secrets', 'hand');
      for (let i = 0; i < dead; i++) H.put('me:Hill Giant', 'graveyard');
      g.you.library.filter(o => !o.def.isLand && o.def.name !== 'Bitter Triumph').forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Mausoleum Secrets/.test(s));
    if (!dead) check('no creature card in the graveyard: not cast', !cast, log);
    else check('two creature cards in the graveyard: cast, Bitter Triumph found', cast && !log.some(s => /finds nothing/.test(s)), log);
  }
});

console.log('"All creatures get -1/-1 until end of turn" is worth the opponents\' creatures it kills: not cast when it kills none (s302 game 55: Golgari Charm on turn 2, nothing to kill)');
row('Golgari Charm', () => {
  for (const foe of ['Hill Giant', 'Llanowar Elves']) {
    const { H, log } = turn(['Golgari Charm', 'Hill Giant', 'Forest x10', 'Swamp x10'], [foe, 'Plains x8'], (H, g) => {
      H.put('me:Forest'); H.put('me:Swamp'); H.put('me:Hill Giant'); H.put('me:Golgari Charm', 'hand'); H.put('op:' + foe);
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Golgari Charm/.test(s));
    if (foe === 'Hill Giant') check('nothing it kills: not cast', !cast, log);
    else check('Llanowar Elves to kill: cast, the Elves die', cast && !H.bf('op').includes('Llanowar Elves'), log);
  }
});

console.log('"Untap target creature" is worth nothing with no tapped creature of ours; an extra combat nothing with no creature (s301 game 15: Seize the Day cast at an opponent\'s Fynn with no creature of ours)');
row('Seize the Day', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Seize the Day', 'Hill Giant', 'Mountain x20'], ['Llanowar Elves', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:Seize the Day', 'hand'); H.put('op:Llanowar Elves'); if (giant) H.put('me:Hill Giant');
      for (const o of g.bf) o.sick = false;
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Seize the Day/.test(s));
    if (!giant) check('no creature of ours: not cast', !cast, log);
    else check('Hill Giant: cast, a second combat', cast && log.filter(s => /attack with Hill Giant/.test(s)).length === 2, log);
  }
});

console.log('"Discard up to two cards, then draw that many cards" is worth the cards the AI would pitch: not cast with none to pitch (s301 game 2: Cathartic Pyre cast for its rummage mode, nothing discarded)');
row('Cathartic Pyre', () => {
  for (const spare of [false, true]) {
    const { log } = turn(['Cathartic Pyre', 'Hill Giant', 'Mountain x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', spare ? 7 : 2); H.put('me:Cathartic Pyre', 'hand'); H.put('me:Hill Giant', 'hand');
      if (spare) for (let i = 0; i < 3; i++) H.put('me:Mountain', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Cathartic Pyre/.test(s));
    if (!spare) check('nothing to pitch: not cast', !cast, log);
    else check('spare lands in hand: cast, cards discarded and drawn', cast && log.some(s => /discards?\b/.test(s)), log);
  }
});

console.log('"Target creature gets +1/+1 until end of turn for each creature you control" is a combat trick: not cast in main 1 with nothing else to do (s301 game 11: Might of the Masses cast in main 1, no attack after)');
row('Might of the Masses', () => {
  const { log } = turn(['Might of the Masses', 'Hill Giant', 'Llanowar Elves', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 2); H.put('me:Hill Giant'); H.put('me:Might of the Masses', 'hand'); H.put('me:Llanowar Elves', 'hand');
    for (const o of g.bf) o.sick = false;
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const atk = log.findIndex(s => /attack with/.test(s)), before = atk < 0 ? log : log.slice(0, atk);
  check('Llanowar Elves cast, Might of the Masses not cast before combat', log.some(s => /cast Llanowar Elves/.test(s)) && !before.some(s => /cast Might of the Masses/.test(s)), log);
});

console.log('A tiered mode "Target creature gets +2/+2" aims at a creature: not cast with no creature anywhere (t302 game 15: Tifa\'s Limit Break cast on turn 1, no target)');
row("Tifa's Limit Break", () => {
  const effects = require('../engine2/sim/effects');
  const { log } = turn(["Tifa's Limit Break", 'Forest x20'], ['Plains x8'], (H, g) => {
    H.put("me:Tifa's Limit Break", 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no creature: not cast', !log.some(s => /cast Tifa's Limit Break/.test(s)), log);
  const H = table(["Tifa's Limit Break", 'Hill Giant', 'Forest x20']); const g = H.G('me');
  H.put('me:Hill Giant'); const o = H.put("me:Tifa's Limit Break", 'hand');
  const e = o.def.statics.flatMap(r => r.a.effects).find(x => x && x.modes);
  const modes = e.modes.options.map(m => [].concat(m)[0]);
  check('each mode aims at a creature; with Hill Giant out, Somersault is a legal mode', modes.every(x => x.target && x.target.object && (x.target.object.types || []).includes('creature')) && (effects.legalModes(g, e, { src: o, spell: true }) || []).includes(0), modes.map(x => x.target));
});

console.log('A basic-land search with a delirium branch is not cast with no basic land card left and no delirium (t302 game 45: Traverse the Ulvenwald "finds nothing")');
row('Traverse the Ulvenwald', () => {
  for (const basics of [false, true]) {
    const { log } = turn(['Traverse the Ulvenwald', 'Llanowar Elves', 'Simic Growth Chamber x12', 'Forest x12'], ['Plains x8'], (H, g) => {
      H.put('me:Llanowar Elves'); H.put('me:Traverse the Ulvenwald', 'hand');
      g.you.library.filter(o => !o.def.isLand || (!basics && /^(?:Forest|Plains|Island|Swamp|Mountain)$/.test(o.def.name))).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Traverse the Ulvenwald/.test(s));
    if (!basics) check('no basic land left: not cast', !cast, log);
    else check('basic lands left: cast, one found', cast && !log.some(s => /finds nothing/.test(s)), log);
  }
});

console.log('"Untap target permanent" filed with no object aims at a permanent; untapping a basic land that paid for it is no gain (t302 game 23: Dream\'s Grip entwined on turn 1 to untap an Island)');
row("Dream's Grip", () => {
  const { log } = turn(["Dream's Grip", 'Island x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 2); H.put("me:Dream's Grip", 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('not cast', !log.some(s => /cast Dream's Grip/.test(s)), log);
  const H = table(["Dream's Grip", 'Island x20']); const o = H.put("me:Dream's Grip", 'hand');
  const ts = o.def.statics.flatMap(r => r.a.effects).find(x => x && x.modes).modes.options.map(m => [].concat(m)[0].target);
  check('each mode aims at a permanent', ts.every(t => t && t.object && (t.object.types || []).includes('permanent')), ts);
});

console.log('"Untap all creatures that attacked this turn" / "… target player controls" and an extra combat are worth nothing before any attack, with none of ours able to attack; a populate nothing with no creature token (u301 games 39, 57, 73: Wake the Reflections, Rustler Rampage, Relentless Assault)');
row('Relentless Assault', () => {
  const { log } = turn(['Relentless Assault', 'Dryad Arbor', 'Mountain x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 4); H.put('me:Relentless Assault', 'hand'); H.put('me:Dryad Arbor', 'hand');
    g.you.library.filter(o => o.def.name !== 'Mountain').forEach(o => g.move(o, 'exile'));
  });
  check('only a Dryad Arbor played this turn: not cast', log.some(s => /play Dryad Arbor/.test(s)) && !log.some(s => /cast Relentless Assault/.test(s)), log);
});
row('Rustler Rampage', () => {
  const { log } = turn(['Rustler Rampage', 'Plains x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 2); H.put('me:Rustler Rampage', 'hand'); H.put('op:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no creature of ours: not cast', !log.some(s => /cast Rustler Rampage/.test(s)), log);
});
row('Wake the Reflections', () => {
  const { log } = turn(['Wake the Reflections', 'Hill Giant', 'Plains x20'], ['Plains x8'], (H, g) => {
    H.put('me:Plains'); H.put('me:Wake the Reflections', 'hand'); H.put('me:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no creature token: not cast', !log.some(s => /cast Wake the Reflections/.test(s)), log);
});

console.log('A spell\'s "You may sacrifice a permanent. If you do, draw two cards." is no mode with nothing the AI would sacrifice (u301 game 60: Witherbloom Charm chosen for it with lands and a creature, then nothing sacrificed)');
row('Witherbloom Charm', () => {
  const setup = tok => (H, g) => {
    puts(H, 'me', 'Swamp', 4); H.put('me:Hill Giant'); H.put('me:Witherbloom Charm', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    if (tok) require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Soldier', types: 'Creature — Soldier', colors: ['W'], pt: '1/1' }, target: { who: 'you' }, text: 'Create a 1/1 white Soldier creature token.' }], { src: g.bf[0] });
  };
  const a = turn(['Witherbloom Charm', 'Hill Giant', 'Swamp x20'], ['Plains x8'], setup(false)).log;
  check('lands and a Hill Giant only: the sacrifice mode is not chosen', !a.some(s => /choosing mode 1 of 3/.test(s)), a);
  const b = turn(['Witherbloom Charm', 'Hill Giant', 'Swamp x20'], ['Plains x8'], setup(true)).log;
  const i = b.findIndex(s => /cast Witherbloom Charm/.test(s));
  check('with a Soldier token: cast, the token sacrificed', i >= 0 && /choosing mode 1 of 3/.test(b[i + 1] || '') && b.slice(i).some(s => /sacrifices? Soldier/.test(s)), b.slice(Math.max(0, i)));
});

console.log('Damage to a player is not aimed at one all of whose damage is prevented while another opponent can be hit (v302 game 65: Boros Charm at the Glacial Chasm player)');
row('Boros Charm', () => {
  const H = table(['Boros Charm', 'Mountain x20'], ['Glacial Chasm', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.put('op:Plains'); H.put('op:Plains'); H.put('op:Glacial Chasm');   // (its enters-trigger sacrifices a land: a Plains)
  H.G('op').you.life = 5; H.G('op2').you.life = 40;
  H.t.active = g; g.phase = 'main1'; H.cast('me:Boros Charm');
  check('4 damage to the other opponent, none wasted on the shielded one', H.G('op2').you.life === 36 && H.G('op').you.life === 5, [H.life(), H.log(null, 6)]);
});

console.log('"You may put a creature card and/or a land card from your hand onto the battlefield" puts one of each (v302 game 4: Yuna\'s Decision put only a land, two creatures in hand)');
row("Yuna's Decision", () => {
  const H = table(["Yuna's Decision", "Tromell, Seymour's Butler", 'Hill Giant', 'Forest x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.put('me:Hill Giant'); H.put("me:Tromell, Seymour's Butler", 'hand'); H.put('me:Forest', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast("me:Yuna's Decision", { modes: [0] });
  check('Tromell and a Forest put onto the battlefield', H.bf('me').includes("Tromell, Seymour's Butler") && H.bf('me').includes('Forest'), [H.bf('me'), H.log(null, 6)]);
});

console.log('Retraced Image is not cast with no card in hand named like a permanent (v302 game 7: cast for nothing)');
row('Retraced Image', () => {
  const setup = two => (H, g) => {
    puts(H, 'me', 'Island', 2); H.put('me:Retraced Image', 'hand'); H.put('me:Hill Giant');
    if (two) H.put('me:Hill Giant', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  };
  const a = turn(['Retraced Image', 'Hill Giant', 'Island x20'], ['Plains x8'], setup(false)).log;
  check('no match in hand: not cast', !a.some(s => /cast Retraced Image/.test(s)), a);
  const b = turn(['Retraced Image', 'Hill Giant x2', 'Island x20'], ['Plains x8'], setup(true));
  check('a second Hill Giant in hand: cast, the Giant put', b.log.some(s => /cast Retraced Image/.test(s)) && b.H.bf('me').filter(n => /^Hill Giant/.test(n)).length === 2, [b.log, b.H.bf('me')]);
});

console.log('An ability step on "If you haven\'t cast a spell this turn" is worth nothing after a spell (v302 game 49: Conduit of Worlds tapped after two spells)');
row('Conduit of Worlds', () => {
  const go = spells => turn(['Conduit of Worlds', 'Llanowar Elves', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 5); H.put('me:Conduit of Worlds'); H.put('me:Llanowar Elves', 'graveyard');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }, undefined, spells);
  const a = go(1).log, b = go(0).log;
  check('after a spell: not activated', !a.some(s => /activate Conduit of Worlds/.test(s)), a);
  check('no spell yet: activated, Llanowar Elves cast from the graveyard', b.some(s => /activate Conduit of Worlds/.test(s)) && b.some(s => /cast Llanowar Elves/.test(s)), b);
});

console.log('A ritual is not cast for a card a cast lock keeps us from casting (w301 game 45: Culling the Weak for Aetherflux Reservoir under Lavinia, Azorius Renegade)');
row('Culling the Weak', () => {
  const go = lock => turn(['Culling the Weak', 'Aetherflux Reservoir', 'Esper Sentinel', 'Bleachbone Verge', 'Swamp x20'], ['Lavinia, Azorius Renegade', 'Plains x8'], (H, g) => {
    H.put('me:Swamp'); for (const n of ['Bleachbone Verge', 'Culling the Weak', 'Aetherflux Reservoir', 'Esper Sentinel']) H.put('me:' + n, 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    if (lock) H.put('op:Lavinia, Azorius Renegade');
  }).log;
  const a = go(true), b = go(false);
  check('under Lavinia (two lands, Aetherflux 4): Culling the Weak not cast', !a.some(s => /cast Culling the Weak/.test(s)), a);
  check('no lock: Culling the Weak, then Aetherflux Reservoir', b.some(s => /cast Culling the Weak/.test(s)) && b.some(s => /cast Aetherflux Reservoir/.test(s)), b);
});

console.log('A cast paying no mana is not made into an opponent\'s "if no mana was spent to cast it, counter that spell" (w301 game 45: free casts into Lavinia, Azorius Renegade)');
row('Ornithopter', () => {
  const go = lock => turn(['Ornithopter', 'Swamp x20'], ['Lavinia, Azorius Renegade', 'Plains x8'], (H, g) => {
    H.put('me:Swamp'); H.put('me:Ornithopter', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    if (lock) H.put('op:Lavinia, Azorius Renegade');
  }).log;
  const a = go(true), b = go(false);
  check('under Lavinia: Ornithopter ({0}) not cast', !a.some(s => /cast Ornithopter/.test(s)), a);
  check('no Lavinia: cast', b.some(s => /cast Ornithopter/.test(s)), b);
});

console.log('Becoming a copy of a card in our graveyard: the card most worth it, never a land; with only lands (and a 0-power creature) not done (w301 game 86: Shifting Woodland became a copy of a Forest)');
row('Shifting Woodland', () => {
  const go = giant => turn(['Shifting Woodland', 'Hill Giant', 'Ornithopter', 'Counterspell', 'Island x3', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 4); H.put('me:Shifting Woodland');
    for (const n of ['Forest', 'Island', 'Counterspell', 'Ornithopter'].concat(giant ? ['Hill Giant'] : [])) H.put('me:' + n, 'graveyard');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go(false), b = go(true);
  check('lands, Counterspell and Ornithopter only: not activated', !a.some(s => /activate Shifting Woodland/.test(s)), a);
  check('with Hill Giant: becomes Hill Giant', b.some(s => /becomes a copy of Hill Giant/.test(s)), b);
});

console.log('A destroy that checks the target\'s mana value as it resolves is aimed at one it destroys (w301 games 5, 13, 57: Fatal Push at mana value 4+ creatures, none destroyed)');
row('Fatal Push', () => {
  const go = (elves, revolt) => { const H = table(['Fatal Push', 'Ornithopter', 'Swamp x20'], ['Hill Giant', 'Llanowar Elves', 'Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.put('me:Swamp'); H.put('me:Fatal Push', 'hand'); H.put('op:Hill Giant'); if (elves) H.put('op:Llanowar Elves');
    H.t.active = g; g.phase = 'main1'; if (revolt) g.move(H.put('me:Ornithopter'), 'graveyard');
    H.cast('me:Fatal Push'); return { bf: H.bf('op'), hand: H.z('me', 'hand'), log: H.log(null, 5) }; };
  const a = go(true, false), b = go(false, false), c = go(false, true);
  check('Hill Giant and Llanowar Elves: the Elves destroyed', !a.bf.includes('Llanowar Elves') && a.bf.includes('Hill Giant'), a);
  check('Hill Giant only: Fatal Push kept', b.hand.includes('Fatal Push') && b.bf.includes('Hill Giant'), b);
  check('revolt (Ornithopter died this turn): Hill Giant destroyed', !c.bf.includes('Hill Giant'), c);
});

console.log('Isochron Scepter is not activated for a copy of a spell that only aims at spells with none on the stack (w301 game 13: Counterspell, "the copy cannot be cast", five times)');
row('Isochron Scepter', () => {
  const go = card => turn(['Isochron Scepter', card, 'Island x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 4); const sc = H.put('me:Isochron Scepter'); const c = H.find('me:' + card); g.move(c, 'exile'); c.exiledWith = sc; sc.imprinted = c;
    H.put('op:Hill Giant'); g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go('Counterspell'), b = go('Lightning Bolt');
  check('Counterspell imprinted: not activated', !a.some(s => /activate Isochron Scepter/.test(s)), a);
  // y301 games 16, 24 (Malakir Rebirth with no creature card in our graveyard, March of Swirling Mist: "the copy is not cast")
  const m = go('Malakir Rebirth // Malakir Mire');
  check('Malakir Rebirth imprinted, no creature card in the graveyard: not activated', !m.some(s => /activate Isochron Scepter/.test(s)), m);
  check('Lightning Bolt imprinted: activated, the copy cast', b.some(s => /casts a copy of Lightning Bolt/.test(s)), b);
});

console.log('"Move any number of counters from target permanent you control onto a second target permanent you control" is not activated with no counter to move (v302 game 56: Resourceful Defense, twice)');
row('Resourceful Defense', () => {
  const { log } = turn(['Resourceful Defense', 'Hill Giant', 'Plains x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 6); H.put('me:Resourceful Defense'); H.put('me:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no counters anywhere: not activated', !log.some(s => /activate Resourceful Defense/.test(s)), log);
});

console.log('"Mindswipe deals X damage to that spell\'s controller" after the X is paid: the spell\'s caster (x302 game 52: a gap, "no player for evt_ctl")');
row('Mindswipe', () => {
  const TB = require('../engine2/sim/table'), TP = (TB.Table || TB).prototype || TB, pay0 = TP.payTax;
  TP.payTax = function () { return true; };   // (the X is paid)
  try {
    const H = table(['Mindswipe', 'Island x20'], ['Divination', 'Island x8']);
    H.put('op:Divination', 'hand'); H.put('me:Mindswipe', 'hand');
    H.respondWith('me', 'Mindswipe', { aim: 'op:Divination' }); H.cast('op:Divination');
    check('Divination resolves, its caster takes the X', H.G('op').you.life < 40 && H.log(null, 8).some(s => /op draws 2/.test(s)) && !H.skips().some(x => /Mindswipe/.test(x)), [H.life(), H.log(null, 8), H.skips()]);
  } finally { TP.payTax = pay0; }
});

console.log('A ritual that costs a creature is not cast with no creature worth less than the mana it nets (x302 game 31: Infernal Plunge sacrificing the creature just cast)');
row('Infernal Plunge', () => {
  const { log } = turn(['Infernal Plunge', 'Klaw, Master of Sound', 'Party Thrasher', 'Mountain x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); for (const n of ['Infernal Plunge', 'Klaw, Master of Sound', 'Party Thrasher']) H.put('me:' + n, 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('Party Thrasher (2) not sacrificed for {R}{R}{R}', !log.some(s => /cast Infernal Plunge/.test(s)) && !log.some(s => /sacrifice Party Thrasher/.test(s)), log);
});

console.log('"Return target multicolored permanent card … from your graveyard" is worth nothing with none there (y301 games 10, 56: Obscura Charm cast for its return mode with no such card)');
row('Obscura Charm', () => {
  const go = lav => turn(['Obscura Charm', 'Mindswipe', 'Hill Giant', 'Lavinia, Azorius Renegade', 'Island x5', 'Plains x5', 'Swamp x10'], ['Plains x8'], (H, g) => {
    for (const n of ['Island', 'Plains', 'Swamp']) H.put('me:' + n); H.put('me:Obscura Charm', 'hand');
    H.put('me:Mindswipe', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); if (lav) H.put('me:Lavinia, Azorius Renegade', 'graveyard');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const a = go(false).log, b = go(true);
  check('Mindswipe (an instant) and Hill Giant (one colour) only: not cast', !a.some(s => /cast Obscura Charm/.test(s)), a);
  check('Lavinia there: cast, Lavinia returned', b.log.some(s => /cast Obscura Charm/.test(s)) && b.H.bf('me').some(n => /^Lavinia/.test(n)), [b.log, b.H.bf('me')]);
});

console.log('A spell is not aimed at a permanent whose ward we can\'t pay after casting it (y301: Snap, Swords to Plowshares, Curse of the Swine at Vren, the Relentless or Jin-Gitaxias, each countered by Ward {2})');
row('Vren, the Relentless', () => {
  const go = n => { const H = table(['Swords to Plowshares', 'Plains x20'], ['Vren, the Relentless', 'Island x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    puts(H, 'me', 'Plains', n); H.put('me:Swords to Plowshares', 'hand'); H.put('op:Vren, the Relentless');
    H.t.active = g; g.phase = 'main1'; H.cast('me:Swords to Plowshares', { noMana: true }); return { bf: H.bf('op'), hand: H.z('me', 'hand'), log: H.log(null, 6) }; };
  const a = go(2), b = go(3);
  check('two Plains (1 for it, 1 left for Ward {2}): kept in hand', a.hand.includes('Swords to Plowshares') && a.bf.includes('Vren, the Relentless'), a);
  check('three Plains: cast, the ward paid, Vren exiled', !b.bf.includes('Vren, the Relentless'), b);
});

console.log('"Proliferate X times, where X is the number of planeswalker types among planeswalkers you control" is worth nothing with none (y301 game 36: Tam, the Possibility activated for {W}{U}{B}{R}{G} with no planeswalker)');
row('Tam, the Possibility', () => {
  const go = pw => turn(['Tam, the Possibility', 'Hill Giant', 'Liliana of the Veil', 'Plains x4', 'Island x4', 'Swamp x4', 'Mountain x4', 'Forest x4'], ['Plains x8'], (H, g) => {
    for (const n of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) H.put('me:' + n);
    H.put('me:Tam, the Possibility'); const hg = H.put('me:Hill Giant'); hg.counters = { '+1/+1': 2 };
    if (pw) { const l = H.put('me:Liliana of the Veil'); l.counters = { loyalty: 3 }; }
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go(false);
  check('no planeswalker: Tam not activated', !a.some(s => /activate Tam, the Possibility/.test(s)), a);
  const b = go(true);
  check('Liliana there: Tam activated, a proliferate', b.some(s => /activate Tam, the Possibility/.test(s)) && b.some(s => /proliferates/.test(s)), b);
});

console.log('"Remove up to X counters from target permanent" is not activated with no counter to remove (z302 game 12: Hex Parasite activated ten times at a land, paid for with Krark-Clan Ironworks and Phyrexian life down to 1)');
row('Hex Parasite', () => {
  const go = ctr => turn(['Hex Parasite', 'Hill Giant', 'Swamp x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 4); H.put('me:Hex Parasite'); const hg = H.put('op:Hill Giant'); if (ctr) hg.counters = { '+1/+1': 3 };
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go(false);
  check('no counter anywhere: Hex Parasite not activated', !a.some(s => /activate Hex Parasite/.test(s)), a);
  const b = go(true);
  check('three +1/+1 counters on their Hill Giant: activated at it', b.some(s => /activate Hex Parasite/.test(s)), b);
});

console.log('"Create a token that\'s a copy of another target creature you control" can\'t be activated with no other creature of ours (z302 game 66: Orthion, Hero of Lavabrink alone, "nothing to copy")');
row('Orthion, Hero of Lavabrink', () => {
  const go = hg => turn(['Orthion, Hero of Lavabrink', 'Hill Giant', 'Mountain x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); H.put('me:Orthion, Hero of Lavabrink'); H.put('op:Hill Giant'); if (hg) H.put('me:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go(false), b = go(true);
  check('Orthion alone: not activated', !a.some(s => /activate Orthion/.test(s)), a);
  check('with our Hill Giant: activated, a Hill Giant copy made', b.some(s => /activate Orthion/.test(s)) && !b.some(s => /nothing to copy/.test(s)), b);
});

console.log('"Deals X damage … where X is the number of cards with a cycling ability in your graveyard" is worth nothing with none there (z302 game 75: Zenith Flare cast on turn 4 with an empty graveyard)');
row('Zenith Flare', () => {
  const go = n => turn(['Zenith Flare', 'Renewed Faith x3', 'Mountain x10', 'Plains x10'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 2); puts(H, 'me', 'Plains', 2); H.put('me:Zenith Flare', 'hand'); H.put('op:Hill Giant');
    for (let i = 0; i < n; i++) H.put('me:Renewed Faith', 'graveyard');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const a = go(0).log, b = go(3);
  check('no cycling card in the graveyard: not cast', !a.some(s => /cast Zenith Flare/.test(s)), a);
  check('three Renewed Faith there: cast, 3 damage dealt and 3 life gained', b.log.some(s => /cast Zenith Flare/.test(s)) && b.g.you.life === 43, [b.log, b.g.you.life]);
});

console.log('With "Equip abilities you activate that target this creature cost {2} less" out, an equip is not aimed at a creature it can\'t target (z302 game 35: Wrecking Ball Arm at Cloud, Ex-SOLDIER in Lightning Greaves, Skullclamp at Helitrooper in them: both "fizzle (no legal target)")');
row('Helitrooper', () => {
  const go = (eq, host) => { const H = table([eq, 'Isamaru, Hound of Konda', 'Red XIII, Proud Warrior', 'Helitrooper', 'Lightning Greaves', 'Forest x20'], ['Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    puts(H, 'me', 'Forest', 7); const E = H.put('me:' + eq); const os = ['Isamaru, Hound of Konda', 'Red XIII, Proud Warrior', 'Helitrooper'].map(n => H.put('me:' + n));
    const lg = H.put('me:Lightning Greaves'); lg.attachedTo = os.find(o => o.def.name === host); g.dirty();
    H.t.active = g; g.phase = 'main1';
    const r = H.activate('me:' + eq, 0); return { r, log: H.log(null, 8), on: (E.attachedTo || { def: {} }).def.name }; };
  const a = go('Wrecking Ball Arm', 'Isamaru, Hound of Konda'), b = go('Skullclamp', 'Helitrooper');
  check('Wrecking Ball Arm: onto Red XIII (Isamaru has shroud), nothing fizzles', a.r === true && a.on === 'Red XIII, Proud Warrior' && !a.log.some(s => /fizzles/.test(s)), a);
  check('Skullclamp: not onto Helitrooper (shroud), nothing fizzles', b.r === true && b.on && b.on !== 'Helitrooper' && !b.log.some(s => /fizzles/.test(s)), b);
});

console.log('A "remove counters" step with no target is estimated without a crash (b301 games 51 and 89: "Cannot read properties of undefined (reading \'n_targets\')")');
row('remove_counter untargeted', () => {
  const H = table(['Hill Giant', 'Plains x8']); const g = H.G('me'); const src = H.put('me:Hill Giant');
  let v = null, err = null; try { v = require('../engine2/sim/effects').estimate(g, [{ op: 'remove_counter', text: 'Remove those counters.' }], { src }); } catch (e) { err = e.message; }
  check('no crash', err === null && typeof v === 'number', err);
});

console.log('"Put a +1/+1 counter on each artifact creature and/or Vehicle you control" puts one on each, itself too (b301 game 82: Iron Spider, Stark Upgrade activated, no counter anywhere)');
row('Iron Spider, Stark Upgrade', () => {
  const H = table(['Iron Spider, Stark Upgrade', 'Ornithopter', 'Hill Giant', 'Sol Ring', "Smuggler's Copter", 'Plains x8'], ['Plains x8']); const g = H.G('me');
  const is = H.put('me:Iron Spider, Stark Upgrade'), orn = H.put('me:Ornithopter'), hg = H.put('me:Hill Giant'), sr = H.put('me:Sol Ring'), sc = H.put("me:Smuggler's Copter");
  H.t.active = g; g.phase = 'main1';
  const r = H.activate('me:Iron Spider, Stark Upgrade', 0); const c = o => (o.counters || {})['+1/+1'] || 0;
  check('Iron Spider, Ornithopter and the uncrewed Copter get one; Hill Giant and Sol Ring none', r === true && c(is) === 1 && c(orn) === 1 && c(sc) === 1 && c(hg) === 0 && c(sr) === 0, [r, c(is), c(orn), c(sc), c(hg), c(sr), H.log(null, 6)]);
});

console.log('"Target attacking Assembly-Worker gets +2/+2" can\'t be activated with no attacking Assembly-Worker (b301 game 56: Mishra\'s Foundry activated in main 1, five times in the game)');
row("Mishra's Foundry", () => {
  const H = table(["Mishra's Foundry", 'Hill Giant', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  puts(H, 'me', 'Plains', 2); const mf = H.put("me:Mishra's Foundry"); const hg = H.put('me:Hill Giant');
  H.t.active = g; g.phase = 'main1';
  const rec = mf.def.activated.find(r => /attacking Assembly-Worker/.test(String((r.a || r).text || '')));
  const a = g.activatable(mf, rec);
  hg.attacking = true; const b = g.activatable(mf, rec); hg.attacking = false;
  check('no attacker: not activatable', !a, !!a);
  check('an attacking Hill Giant (no Assembly-Worker): not activatable', !b, !!b);
  const d0 = hg.def; hg.def = Object.assign(Object.create(d0), { subLc: d0.subLc.concat('assembly-worker') }); hg.attacking = true; g.dirty();
  const c = g.activatable(mf, rec); hg.attacking = false; hg.def = d0;
  check('an attacking Assembly-Worker: activatable', !!c, !!c);
});

console.log('An untapper aims at the tapped creature of ours it was activated for, never itself or an untapped one of theirs (c302 game 29: Aphetto Alchemist untapping itself, Thousand-Year Elixir an opponent\'s untapped creature)');
row('Aphetto Alchemist', () => {
  const go = el => turn(['Aphetto Alchemist', 'Prodigal Pyromancer', 'Thousand-Year Elixir', 'Island x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Island', 2); H.put(el ? 'me:Thousand-Year Elixir' : 'me:Aphetto Alchemist'); const pp = H.put('me:Prodigal Pyromancer'); pp.tapped = true; H.put('op:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go(false), b = go(true);
  const aims = l => l.filter(s => /^\[1\]\s+targeting /.test(s));
  check('Aphetto Alchemist: untaps Prodigal Pyromancer, never itself', a.some(s => /activate Aphetto Alchemist/.test(s)) && !a.some(s => /targeting Aphetto Alchemist/.test(s)) && a.some(s => /untap Prodigal Pyromancer/.test(s)), a);
  check('Thousand-Year Elixir: never at their untapped Hill Giant', !b.some(s => /targeting .*Hill Giant/.test(s) && /Elixir/.test(b[b.indexOf(s) - 1] || '')), b);
});

console.log('"Target Assembly-Worker creature gets +1/+1" aims only at an Assembly-Worker: none, no activation (d301 game 21: Mishra\'s Factory pumping Badgermole Cub)');
row("Mishra's Factory", () => {
  const H = table(["Mishra's Factory", 'Hill Giant', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  const mf = H.put("me:Mishra's Factory"); const hg = H.put('me:Hill Giant');
  H.t.active = g; g.phase = 'main1';
  const rec = mf.def.activated.find(r => /Target Assembly-Worker creature/.test(String((r.a || r).text || '')));
  const a = g.activatable(mf, rec);
  const d0 = hg.def; hg.def = Object.assign(Object.create(d0), { subLc: d0.subLc.concat('assembly-worker') }); g.dirty();
  const b = g.activatable(mf, rec); hg.def = d0; g.dirty();
  check('no Assembly-Worker: not activatable', !a, !!a);
  check('an Assembly-Worker: activatable', !!b, !!b);
});

console.log('"You may put a creature or Vehicle card from your hand onto the battlefield" is not activated with none in hand (d301 game 51: Oviya, Automech Artisan with an empty hand; the rider on an artifact put this way is the put\x27s own)');
row('Oviya, Automech Artisan', () => {
  const go = hand => turn(['Oviya, Automech Artisan', 'Hill Giant', 'Sol Ring', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 2); H.put('me:Oviya, Automech Artisan'); if (hand) H.put('me:Hill Giant', 'hand'); else H.put('me:Sol Ring', 'hand');
    for (const o of g.bf) o.sick = false;
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const a = go(false).log, b = go(true);
  check('only Sol Ring in hand: not activated', !a.some(s => /activate Oviya/.test(s)), a);
  check('Hill Giant in hand: activated, Hill Giant put onto the battlefield', b.log.some(s => /activate Oviya/.test(s)) && b.H.bf('me').some(n => /^Hill Giant/.test(n)), b.log);
});

console.log('"Target creature you control deals damage equal to its power to target creature you don\'t control" is not cast for damage that kills nothing (d301 game 73: Ram Through, Llanowar Elves at a 1/3)');
row('Ram Through', () => {
  const go = big => turn(['Ram Through', 'Llanowar Elves', 'Hill Giant', 'Forest x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    H.put('me:Forest'); H.put('me:Ram Through', 'hand'); H.put(big ? 'me:Hill Giant' : 'me:Llanowar Elves'); H.put('op:Hill Giant');
    for (const o of g.bf) o.sick = true;
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const a = go(false).log, b = go(true);
  check('Llanowar Elves (1) at Hill Giant (3/3): not cast', !a.some(s => /cast Ram Through/.test(s)), a);
  check('our Hill Giant (3) at theirs: cast, theirs dies', b.log.some(s => /cast Ram Through/.test(s)) && !b.H.bf('op').includes('Hill Giant'), b.log);
});

console.log('"Reveal cards … until you reveal X creature cards of the chosen type, where X is the number of creatures you control of that type" is worth nothing with no creature of ours (d301 game 74: Kindred Summons cast for 7 with none, "reveals 0 cards")');
row('Kindred Summons', () => {
  const go = n => turn(['Kindred Summons', 'Hill Giant x6', 'Forest x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 6); H.put('me:Kindred Summons', 'hand'); puts(H, 'me', 'Hill Giant', n);
    g.you.library.filter(o => !o.def.isLand && o.def.name !== 'Hill Giant').forEach(o => g.move(o, 'exile'));
  });
  const a = go(0).log, b = go(2);
  check('no creature: not cast', !a.some(s => /cast Kindred Summons/.test(s)), a);
  check('two Hill Giants: cast, two more Giants put onto the battlefield', b.log.some(s => /cast Kindred Summons/.test(s)) && b.g.bf.filter(o => o.def.name === 'Hill Giant').length === 4, [b.log, b.H.bf('me')]);
});

console.log('"Choose target commander that entered this turn" can\'t be activated with none (e302 games 6 and 10: Forge of Heroes tapped on turn 5 with no commander entering)');
row('Forge of Heroes', () => {
  const H = table(['Forge of Heroes', 'Hill Giant x2', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  const fh = H.put('me:Forge of Heroes'); const hg = H.put('me:Hill Giant'); hg.isCommander = true; hg.enteredTurn = -5; hg.enteredTid = -5;
  H.t.active = g; g.phase = 'main1';
  const rec = fh.def.activated.find(r => /Choose target commander/.test(String((r.a || r).text || '')));
  const a = g.activatable(fh, rec);
  const hg2 = H.put('me:Hill Giant'); hg2.isCommander = true; g.dirty();
  const b = g.activatable(fh, rec); const r = b ? H.activate('me:Forge of Heroes', fh.def.activated.indexOf(rec), { aim: hg2 }) : null;
  check('the commander entered an earlier turn: not activatable', !a, !!a);
  check('a commander that entered now: activatable, a +1/+1 counter on it', !!b && ((hg2.counters || {})['+1/+1'] || 0) === 1 && !((hg.counters || {})['+1/+1']), [!!b, r, hg2.counters, H.log(null, 5)]);
});

console.log('A pump instant is not cast in main 2 after combat, with no combat left (c302 game 64, e302 game 45: Tifa\'s Limit Break cast at Cloud, Ex-SOLDIER after its attack, paid with its Treasure)');
row('pump after combat', () => {
  ['main2', 'main1'].forEach(ph => {
    const H = table(["Tifa's Limit Break", 'Cloud, Ex-SOLDIER', 'Forest x8'], ['Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Forest'); H.put("me:Tifa's Limit Break", 'hand'); const c = H.put('me:Cloud, Ex-SOLDIER'); c.sick = false;
    H.t.active = g; g.phase = ph; const n0 = H.log(/./, 99999).length; real.mainPhase(g); const log = H.log(/./, 99999).slice(n0);
    if (ph === 'main2') check('main 2: not cast', !log.some(s => /cast Tifa's Limit Break/.test(s)), log);
    else check('main 1, Cloud able to attack: cast at Cloud', log.some(s => /cast Tifa's Limit Break/.test(s)), log);
  });
});

console.log('"Create a tapped token that\'s a copy of target token that entered this turn" can\'t be activated with none (e302 game 1: Romana II, "nothing to copy")');
row('Romana II', () => {
  const H = table(['Romana II', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  puts(H, 'me', 'Plains', 2); const ro = H.put('me:Romana II'); ro.sick = false;
  H.t.active = g; g.phase = 'main1';
  const rec = ro.def.activated.find(r => /copy of target token/.test(String((r.a || r).text || '')));
  const a = g.activatable(ro, rec);
  check('no token: not activatable', !a, !!a);
});

console.log('"All creatures gain trample and haste until end of turn" is not activated again once ours all have both (e302 game 60: Kenrith, the Returned King, five times a turn)');
row('Kenrith, the Returned King', () => {
  const { log } = turn(['Kenrith, the Returned King', 'Hill Giant', 'Mountain x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 4); H.put('me:Kenrith, the Returned King'); H.put('me:Hill Giant'); H.put('op:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const n = log.filter(s => /activate Kenrith, the Returned King: \{R\}: All creatures gain trample and haste/.test(s)).length;
  check('at most once', n <= 1, log);
});

console.log('"Create a token that\'s a copy of target nonlegendary creature you control" can\'t be activated with only legendary ones (f301 game 12: Kiki-Jiki, Mirror Breaker, "nothing to copy")');
row('Kiki-Jiki, Mirror Breaker', () => {
  const H = table(['Kiki-Jiki, Mirror Breaker', 'Isamaru, Hound of Konda', 'Hill Giant', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  const kj = H.put('me:Kiki-Jiki, Mirror Breaker'); kj.sick = false; H.put('me:Isamaru, Hound of Konda');
  H.t.active = g; g.phase = 'main1';
  const rec = kj.def.activated[0];
  const a = g.activatable(kj, rec); H.put('me:Hill Giant'); g.dirty(); const b = g.activatable(kj, rec);
  check('only Isamaru (legendary) beside it: not activatable', !a, !!a);
  check('a Hill Giant too: activatable', !!b, !!b);
});

console.log('"Target red creature gains haste until end of turn" is not activated at a creature that has it already (f301 game 53: Jawbone Skulkin twice at Reaper King)');
row('Jawbone Skulkin', () => {
  const go = sick => { const H = table(['Jawbone Skulkin', 'Hill Giant', 'Raging Goblin', 'Mountain x20'], ['Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    puts(H, 'me', 'Mountain', 4); H.put('me:Jawbone Skulkin'); H.put('me:Raging Goblin'); const hg = H.put('me:Hill Giant');
    for (const o of g.bf) o.sick = false; if (sick) hg.sick = true;
    H.t.active = g; g.phase = 'main1'; const n0 = H.log(/./, 99999).length; real.mainPhase(g); return H.log(/./, 99999).slice(n0); };
  const a = go(false), b = go(true);
  check('every creature able to attack: not activated', !a.some(s => /activate Jawbone Skulkin/.test(s)), a);
  check('a summoning-sick Hill Giant (red): activated at it', b.some(s => /activate Jawbone Skulkin/.test(s)) && b.some(s => /Hill Giant gains haste/.test(s)), b);
});

console.log('"Exile each creature you control. Return those cards … at the beginning of the next end step" is not cast with no creature of ours (f301 game 53: Ghostway on turn 2)');
row('Ghostway', () => {
  const { log } = turn(['Ghostway', 'Plains x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 2); H.put('me:Ghostway', 'hand'); H.put('op:Hill Giant');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('no creature of ours: not cast', !log.some(s => /cast Ghostway/.test(s)), log);
});

console.log('A copy of a counterspell cast with only our own spell to aim at is not cast (a310 game 3: Zethi\'s Fierce Guardianship copy countered its own Tithe copy)');
row('Zethi, Arcane Blademaster', () => {
  const H = table(['Zethi, Arcane Blademaster', 'Fierce Guardianship', 'Tithe', 'Plains x10', 'Island x10'], ['Plains x9']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Island', 4); puts(H, 'me', 'Plains', 2); puts(H, 'op', 'Plains', 9); const z = H.put('me:Zethi, Arcane Blademaster'); z.sick = false;
  for (const n of ['Tithe', 'Fierce Guardianship']) { const c = H.put('me:' + n, 'exile'); c.counters = { kick: 1 }; }
  H.turn('me', { attack: [['me:Zethi, Arcane Blademaster', 'op']] });
  check('the Tithe copy resolves (two Plains found): not countered by our own copy', !H.log(/Tithe is countered/, 9).length && !H.log(/copy of Fierce Guardianship$/, 9).length, H.log(/Tithe|Guardianship/, 20));
});

console.log('"{B}: This creature gets +1/+1 until end of turn" (no target) is not activated on a creature of ours that can\'t attack (a310 game 48: Nirkana Revenant pumped sixteen times the turn it was cast)');
row('Nirkana Revenant', () => {
  const go = sick => { const { log } = turn(['Nirkana Revenant', 'Hill Giant', 'Swamp x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 9); H.put('me:Hill Giant'); H.put('me:Nirkana Revenant', sick ? 'hand' : 'battlefield');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    }); return log; };
  const a = go(true), b = go(false);
  check('cast this turn (summoning sick), a Hill Giant beside it: not pumped', !a.some(s => /activate Nirkana Revenant/.test(s)), a);
  check('able to attack: pumped', b.some(s => /activate Nirkana Revenant/.test(s)), b);
});

console.log('"Each opponent sacrifices a creature with the greatest power among creatures they control": each its own biggest (a310 game 85: Gix\'s Command, a gap)');
row("Gix's Command", () => {
  for (const modes of [[2, 3], null]) {
    const H = table(["Gix's Command", 'Swamp x20'], ['Hill Giant', 'Llanowar Elves', 'Plains x8'], ['Grizzly Bears', 'Llanowar Elves', 'Plains x8']);
    H.put('op:Hill Giant'); H.put('op:Llanowar Elves'); H.put('op2:Grizzly Bears'); H.put('op2:Llanowar Elves');
    H.cast("me:Gix's Command", Object.assign({ pool: ['B', 'B', 'C', 'C', 'C'] }, modes ? { modes } : {}));   // (null: the AI's modes, weighed by the edict's hits)
    if (modes) check('the edict: Hill Giant and Grizzly Bears sacrificed, the Elves stay', !H.bf('op').includes('Hill Giant') && H.bf('op').includes('Llanowar Elves') && !H.bf('op2').includes('Grizzly Bears') && H.bf('op2').includes('Llanowar Elves'), [H.bf('op'), H.bf('op2')]);
    check((modes ? 'chosen modes' : "the AI's modes") + ': no gap', H.skips().length === 0, H.skips());
  }
});

console.log('"Whenever a Goblin or Orc you control deals combat damage to a player, you may sacrifice it": the AI weighs that one creature (a310 game 76: Gorbag of Minas Morgul, a gap each hit)');
row('Gorbag of Minas Morgul', () => {
  const H = table(['Gorbag of Minas Morgul', 'Raging Goblin', 'Mountain x20'], ['Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const gb = H.put('me:Gorbag of Minas Morgul'), rg = H.put('me:Raging Goblin'); gb.sick = false; rg.sick = false;
  H.turn('me', { attack: [['me:Gorbag of Minas Morgul', 'op'], ['me:Raging Goblin', 'op']] });
  check('both hit: no gap', H.G('op').you.life === 37 && H.skips().length === 0, [H.life(), H.skips()]);
  check('Gorbag itself is not sacrificed', H.bf('me').some(x => /^Gorbag/.test(x)), H.bf('me'));
});

console.log('"{T}: Target creature gains trample and haste until end of turn" (haste\'s target "same target creature") is weighed without a gap (a310 game 100: Footfall Crater on an Island)');
row('Footfall Crater', () => {
  const go = sick => { const H = table(['Footfall Crater', 'Hill Giant', 'Mountain x20'], ['Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const isl = H.put('me:Mountain'); const fc = H.put('me:Footfall Crater'); g.attach ? g.attach(fc, isl) : (fc.attachedTo = isl); const hg = H.put('me:Hill Giant');
    for (const o of g.bf) o.sick = false; if (sick) hg.sick = true;
    H.t.active = g; g.phase = 'main1'; const n0 = H.log(/./, 99999).length; real.mainPhase(g); return { log: H.log(/./, 99999).slice(n0), gaps: H.skips() }; };
  const a = go(false), b = go(true);
  check('no gap', !a.gaps.length && !b.gaps.length, [a.gaps, b.gaps]);
  check('Hill Giant able to attack: the land is not tapped for it', !a.log.some(s => /gains trample/.test(s)), a.log);
});

console.log('Solitude is not evoked with no other creature to exile (a310 game 20: evoked on turn 2, Selfless Spirit pitched, "up to one other target creature" with none but our own Sakura-Tribe Elder)');
row('Solitude', () => {
  const go = big => turn(['Solitude', 'Selfless Spirit', 'Sakura-Tribe Elder', 'Plains x20'], ['Sol Ring', 'Lightning Greaves', 'Sheoldred, the Apocalypse', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Plains', 2); H.put('me:Sakura-Tribe Elder'); H.put('me:Solitude', 'hand'); H.put('me:Selfless Spirit', 'hand');
    H.put('op:Sol Ring'); H.put('op:Lightning Greaves'); if (big) H.put('op:Sheoldred, the Apocalypse');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  }).log;
  const a = go(false), b = go(true);
  check('an opponent\'s Sol Ring and Lightning Greaves, no creature: not evoked', !a.some(s => /cast Solitude/.test(s)), a);
  check('their Sheoldred too: evoked at it', b.some(s => /cast Solitude from evoke/.test(s)), b);
});

console.log('"Until end of turn, creatures you control gain trample and get +X/+X" is not cast after our combat (a310 game 37: Overwhelming Stampede in main 2)');
row('Overwhelming Stampede', () => {
  const H = table(['Overwhelming Stampede', 'Hill Giant x5', 'Forest x20'], ['Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Forest', 5); H.put('me:Hill Giant'); for (let i = 0; i < 4; i++) H.put('me:Hill Giant').tapped = true; H.put('me:Overwhelming Stampede', 'hand');
  for (const o of g.bf) o.sick = false;
  H.t.active = g; g.phase = 'main2'; const n0 = H.log(/./, 99999).length; real.mainPhase(g); const log = H.log(/./, 99999).slice(n0);
  check('main 2, four Hill Giants tapped from attacking: not cast', !log.some(s => /cast Overwhelming Stampede/.test(s)), log);
});

console.log('"Tap three untapped creatures you control: Create a Treasure token" is not paid before combat with creatures that would attack (a312 game 35: Prosperous Partnership nineteen times in main 1, no attack at an opponent on 5 life)');
row('Prosperous Partnership', () => {
  const { log } = turn(['Prosperous Partnership', 'Hill Giant x3', 'Mountain x20'], ['Plains x8'], (H, g) => {
    H.put('me:Prosperous Partnership'); puts(H, 'me', 'Hill Giant', 3); H.G('op').you.life = 5;
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  const atk = log.findIndex(s => /attack with/.test(s)), act = log.findIndex(s => /activate Prosperous Partnership/.test(s));
  check('the three Hill Giants attack; no Treasure made before', atk >= 0 && /3× Hill Giant|Hill Giant, Hill Giant, Hill Giant/.test(log[atk]) && (act < 0 || act > atk), log);
});

console.log('"Put X +1/+1 counters on it and mill twice X cards" on entering without being cast: X is 0 (a312 game 32: a token copy of The Master of Keys, a gap)');
row('The Master of Keys', () => {
  const H = table(['The Master of Keys', 'Cackling Counterpart', 'Island x20'], ['Plains x8']); const g = H.G('me');
  const mk = H.put('me:The Master of Keys');
  H.cast('me:Cackling Counterpart', { pool: ['U', 'U', 'C', 'C'], aim: mk });
  check('the token copy (not cast): nothing milled, no gap', g.you.graveyard.every(o => o.def.name === 'Cackling Counterpart') && H.skips().length === 0, [g.you.graveyard.map(o => o.def.name), H.skips()]);
});

console.log('A copy of divided damage (Illusionist\'s Bracers) aims at another creature than the original, each keeping its own division (a312 game 8, a314 games 3 and 6: Captain America\'s copied "Throw", both at one creature, the original fizzling)');
row('Captain America, First Avenger', () => {
  const H = table(['Captain America, First Avenger', "Illusionist's Bracers", 'Loxodon Warhammer', 'Plains x20'], ['Hill Giant', 'Grizzly Bears', 'Plains x8']); const g = H.G('me');
  const ca = H.put('me:Captain America, First Avenger'); H.put("me:Illusionist's Bracers").attachedTo = ca; H.put('me:Loxodon Warhammer').attachedTo = ca; g.dirty();
  puts(H, 'me', 'Plains', 4); H.put('op:Hill Giant'); H.put('op:Grizzly Bears');
  H.t.active = g; g.phase = 'main1';
  const rec = ca.def.activated[0], info = g.activatable(ca, rec); if (info) g.activate(ca, rec, info); H.settle();
  check('Hill Giant (3) and Grizzly Bears both die; nothing fizzles', !H.bf('op').some(x => /Hill Giant|Grizzly Bears/.test(x)) && !H.log(/fizzles/, 9).length, [H.bf('op'), H.log(/./, 12)]);
});

console.log('"Put a creature card with total power and toughness 5 or less from your hand onto the battlefield" reads the total (a316: Meek Attack, a gap)');
row('Meek Attack', () => {
  const H = table(['Meek Attack', 'Raging Goblin', 'Hill Giant', 'Mountain x20'], ['Plains x8']); const g = H.G('me');
  const ma = H.put('me:Meek Attack'); H.put('me:Raging Goblin', 'hand'); H.put('me:Hill Giant', 'hand'); puts(H, 'me', 'Mountain', 2);
  H.t.active = g; g.phase = 'main1';
  const rec = ma.def.activated[0], info = g.activatable(ma, rec); if (info) g.activate(ma, rec, info); H.settle();
  check('Raging Goblin (2) put in, Hill Giant (6) not; no gap', H.bf('me').some(x => /^Raging Goblin/.test(x)) && !H.bf('me').some(x => /^Hill Giant/.test(x)) && H.skips().length === 0, [H.bf('me'), H.skips()]);
});

console.log('"Sacrifice a nontoken white creature rather than pay" for a shield of our permanents is not paid with the one the opponent\'s removal aims at (a318 game 2: Flare of Fortitude, Liesa sacrificed to answer Despark at Liesa)');
row('Flare of Fortitude', () => {
  for (const two of [false, true]) {
    const H = table(['Serra Angel', 'Selfless Spirit', 'Flare of Fortitude', 'Plains x20'], ['Despark', 'Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const sa = H.put('me:Serra Angel'); if (two) H.put('me:Selfless Spirit'); H.put('me:Flare of Fortitude', 'hand');
    H.t.active = H.G('op'); H.G('op').phase = 'main1';
    H.cast('op:Despark', { pool: ['W', 'B'], aim: sa });
    const log = H.log(/./, 20);
    if (!two) check('only Serra Angel to sacrifice: Flare not cast, the Angel exiled', !log.some(s => /cast Flare of Fortitude/.test(s)) && sa.zone === 'exile', log);
    else check('Selfless Spirit sacrificed for it: Serra Angel kept', log.some(s => /sacrifice Selfless Spirit/.test(s)) && H.bf('me').includes('Serra Angel'), log);
  }
});

console.log('A Saga whose chapter I sweeps is not cast when the sweep costs us more than them (a310 game 61: Hidetsugu Consumes All destroyed fifteen of its caster\'s tokens, none of the opponents\')');
row('Hidetsugu Consumes All // Vessel of the All-Consuming', () => {
  const go = ours => { const { log } = turn(['Hidetsugu Consumes All // Vessel of the All-Consuming', 'Ornithopter x4', 'Mountain x10', 'Swamp x10'], ['Ornithopter x4', 'Hill Giant', 'Plains x8'], (H, g) => {
      for (let i = 0; i < 3; i++) { H.put('me:Mountain'); H.put('me:Swamp'); } H.put('op:Hill Giant');
      puts(H, ours ? 'me' : 'op', 'Ornithopter', 4); H.put('me:Hidetsugu Consumes All // Vessel of the All-Consuming', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    }); return log; };
  const a = go(true), b = go(false);
  check('four Ornithopters of ours, none of theirs: not cast', !a.some(s => /cast Hidetsugu Consumes All/.test(s)), a);
  check('four of theirs, none of ours: cast', b.some(s => /cast Hidetsugu Consumes All/.test(s)), b);
});

console.log("Hullbreaker Horror's \"return target spell you don't control\" is not aimed at the spell our own counterspell already takes (a318 game 42: Pact of Negation fizzled, Hour of Revelation back in its caster's hand)");
row('Hullbreaker Horror, Pact of Negation', () => {
  const H = table(['Hullbreaker Horror', 'Pact of Negation', 'Island x20'], ['Hour of Revelation', 'Serra Angel', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  puts(H, 'me', 'Island', 6); H.put('me:Hullbreaker Horror'); H.put('me:Pact of Negation', 'hand'); H.put('op:Serra Angel');
  H.t.active = H.G('op'); H.G('op').phase = 'main1';
  H.cast('op:Hour of Revelation', { pool: ['W', 'W', 'W', 'C', 'C', 'C'] });
  const log = H.log(/./, 20);
  check('Pact cast and Hour of Revelation countered; the Horror bounces Serra Angel', log.some(s => /cast Pact of Negation/.test(s)) && !log.some(s => /Pact of Negation fizzles/.test(s)) && !H.bf('op').includes('Serra Angel'), log);
});

console.log('"Regenerate target creature. You gain life equal to that creature\'s toughness." is not cast with no creature of ours (a322 game 35: Heal the Scars cast in main 1, no target, a gap)');
row('Heal the Scars', () => {
  const { log, H } = turn(['Heal the Scars', 'Forest x20'], ['Serra Angel', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 5); H.put('op:Serra Angel'); H.put('me:Heal the Scars', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('not cast; no gap', !log.some(s => /cast Heal the Scars/.test(s)) && !H.skips().length, [log, H.skips()]);
  const H2 = table(['Heal the Scars', 'Hill Giant', 'Forest x8']); const hg = H2.put('me:Hill Giant'); H2.cast('me:Heal the Scars', { pool: ['G', 'G', 'C', 'C'], aim: hg });
  check('at our Hill Giant: shield and 3 life', H2.G('me').you.life === 43 && !!hg.regen, H2.log(/./, 5));
});

console.log('Walking Ballista\'s counters, spent in our main phase for a kill, go at the creature one shot kills, not at a player they can\'t finish (a322 game 91, a310 game 46: X=13, all thirteen at an opponent on 50 life)');
row('Walking Ballista', () => {
  const go = life => { const { log, H } = turn(['Walking Ballista', 'Forest x20'], ['Llanowar Elves', 'Serra Angel', 'Plains x8'], (H, g) => {
      const wb = H.cast('me:Walking Ballista', { pool: Array(12).fill('C'), x: 6 }); wb.sick = false; H.put('op:Llanowar Elves'); H.put('op:Serra Angel'); H.G('op2').eliminated = true; H.G('op').you.life = life;
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    }); return { log, H }; };
  const a = go(40), b = go(5);
  check('opponent on 40: Llanowar Elves shot, Ballista kept', a.log.some(s => /1 damage to op's Llanowar Elves/.test(s)) && a.H.G('op').you.life >= 35 && a.H.bf('me').some(x => /^Walking Ballista/.test(x)), a.log);
  check('opponent on 5: shot at the player', b.H.G('op').you.life <= 0 || b.H.G('op').eliminated, b.log);
});

console.log('"Tap each creature that was blocked by one of those creatures this turn" read by the filter without a gap (a318: Triton Tactics under Isochron Scepter, a gap at every seat)');
row('Triton Tactics', () => {
  const F = require('../engine2/sim/filter');
  const H = table(['Triton Tactics', 'Hill Giant', 'Island x8'], ['Grizzly Bears', 'Llanowar Elves', 'Plains x8']); const g = H.G('me');
  const tt = H.put('me:Triton Tactics', 'hand'), hg = H.put('me:Hill Giant'), gb = H.put('op:Grizzly Bears'), le = H.put('op:Llanowar Elves');
  const f = tt.def.statics.flatMap(r => r.a.effects).find(e => e.op === 'tap').target.object;
  hg.blockedThisTurn = { turn: H.t.turnId(), atts: [gb] };
  const T = H.t, was = T.runCtx; T.runCtx = { aimed: [hg] }; let a, b; try { a = F.matches(H.G('op'), f, gb, tt); b = F.matches(H.G('op'), f, le, tt); } finally { T.runCtx = was; }
  check('the Bears (blocked by the Giant) fit, the Elves not; no gap', a === true && b === false && H.skips().length === 0, [a, b, H.skips()]);
});

console.log('A copy spell is not cast on our own spell that only goads and restricts all of their creatures (a312 game 23: Reverberate on Taunt from the Rampart, the same creatures goaded twice)');
row('Taunt from the Rampart, Reverberate', () => {
  const H = table(['Taunt from the Rampart', 'Reverberate', 'Mountain x20', 'Plains x10'], ['Serra Angel', 'Hill Giant', 'Plains x8'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  puts(H, 'me', 'Mountain', 4); H.put('op:Serra Angel'); H.put('op:Hill Giant'); H.put('op2:Grizzly Bears'); const rv = H.put('me:Reverberate', 'hand');
  H.t.active = g; g.phase = 'main1';
  H.cast('me:Taunt from the Rampart', { pool: ['R', 'W', 'C', 'C', 'C'] });
  const log = H.log(/./, 20);
  check('Taunt resolves once; Reverberate kept', log.some(s => /goads 3 creatures/.test(s)) && !log.some(s => /cast Reverberate/.test(s)) && rv.zone === 'hand', log);
});

console.log('An ability that mills our own library is not activated while our own Yawgmoth\'s Will exiles what would go to our graveyard (a326 game 83: Hermit Druid exiled 87 cards, decked)');
row("Hermit Druid, Yawgmoth's Will", () => {
  const go = will => { const H = table(['Hermit Druid', 'Protean Hulk', "Thassa's Oracle", 'Hill Giant x60', 'Forest x2', 'Swamp x3'], ['Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const hd = H.put('me:Hermit Druid'); for (let i = 0; i < 3; i++) H.put('me:Swamp'); for (let i = 0; i < 2; i++) H.put('me:Forest');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    H.put("me:Thassa's Oracle", 'hand');   // (twin-a1 a421 game 105: with no basic land left, Hermit Druid waits for a card in hand that wins)
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { hd.sick = false; if (will) { g.gyTurnKey = H.t.turnId(); g.gyTurnBy = hd; } real.mainPhase(g); } });
    return { log: H.log(/./, 99999).slice(n0), g }; };
  const a = go(true), b = go(false);
  check('under Yawgmoth\'s Will: Hermit Druid not activated', !a.log.some(s => /activate Hermit Druid/.test(s)) && a.g.you.library.length > 0, a.log);
  check('without it: activated', b.log.some(s => /activate Hermit Druid/.test(s)), b.log);
});

console.log('The Great Aurora\'s "draws that many" does not count a commander put into the command zone instead (a326 game 64: Yuriko drew 21 from a library of 20 and lost)');
row('The Great Aurora', () => {
  const H = table(['The Great Aurora', 'Hill Giant', 'Forest', 'Island x30'], ['Grizzly Bears', 'Plains x30']); const g = H.G('me');
  const cmd = g.you.command[0]; g.you.hand.slice().forEach(x => g.move(x, 'library'));
  H.put('me:Hill Giant'); H.put('me:Forest'); if (cmd) { g.move(cmd, 'battlefield'); cmd.sick = false; }
  H.cast('me:The Great Aurora', { pool: ['G', 'G', 'G', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  const lands = g.bf.filter(x => x.def.isLand).length;
  check('a commander there: in the command zone; drew 2 (Hill Giant, Forest)', !!cmd && cmd.zone === 'command' && g.you.hand.length + lands === 2, [cmd && cmd.zone, g.you.hand.length, lands, H.log(/draws|shuffles/, 6)]);
});

console.log('"Put X -1/-1 counters on each creature" on the AI\'s own cast: no more X than kills the toughest opponent\'s creature (a326 game 25: Black Sun\'s Zenith X=12 into 1/1 and 2/2 tokens, Oblivion Stone left in hand)');
row("Black Sun's Zenith", () => {
  const { log } = turn(["Black Sun's Zenith", 'Oblivion Stone', 'Swamp x20'], ['Grizzly Bears', 'Hill Giant', 'Llanowar Elves x3', 'Plains x8'], (H, g) => {
    const o = H.G('op'); o.you.hand.slice().forEach(x => o.move(x, 'library'));
    puts(H, 'me', 'Swamp', 11); H.put('op:Hill Giant'); puts(H, 'op', 'Llanowar Elves', 3);
    H.put("me:Black Sun's Zenith", 'hand'); H.put('me:Oblivion Stone', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('X=3 (Hill Giant), Oblivion Stone cast too', log.some(s => /cast Black Sun's Zenith \(X=3\)/.test(s)) && log.some(s => /cast Oblivion Stone/.test(s)), log.filter(s => /cast/.test(s)));
});

console.log('Turnabout is not cast in our own main phase to tap an opponent\'s artifacts or lands, untapped again at their untap step (a328 game 25, a318 game 25)');
row('Turnabout', () => {
  const { log } = turn(['Turnabout', 'Island x20'], ['Mox Opal', 'Sol Ring', 'Plains x8'], (H, g) => {
    const o = H.G('op'); o.you.hand.slice().forEach(x => o.move(x, 'library'));
    puts(H, 'me', 'Island', 4); H.put('op:Mox Opal'); H.put('op:Sol Ring'); H.put('me:Turnabout', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('not cast', !log.some(s => /cast Turnabout/.test(s)), log);
});

console.log('"Damage can\'t be prevented this turn" (kicker: 5 damage) is not cast unkicked with nothing that prevents damage (a326 game 38: Unstable Footing for {R})');
row('Unstable Footing', () => {
  const go = n => { const { log, H } = turn(['Unstable Footing', 'Mountain x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', n); H.put('me:Unstable Footing', 'hand'); g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    }); return { log, hurt: ['op', 'op2'].some(s => H.G(s).you.life <= 35) }; };
  const a = go(1), b = go(4);
  check('two lands (one played): not cast', !a.log.some(s => /cast Unstable Footing/.test(s)), a.log);
  check('five: cast kicked, 5 damage', b.log.some(s => /cast Unstable Footing \(kicked/.test(s)) && b.hurt, b.log);
});

console.log('Rain of Filth is not cast with nothing in hand to spend its mana on (a330 game 53: cast with an empty hand)');
row('Rain of Filth', () => {
  const { log } = turn(['Rain of Filth', 'Swamp x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Swamp', 3); H.put('me:Rain of Filth', 'hand'); g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('not cast', !log.some(s => /cast Rain of Filth/.test(s)), log);
});

console.log('Magnetic Theft moves an Equipment onto a creature of ours it is not on: an opponent\'s, else not cast (a330 game 37: our Equipment re-attached to the creature wearing it)');
row('Magnetic Theft', () => {
  const go = theirs => { const { log, H } = turn(['Magnetic Theft', 'Hill Giant', 'Trusty Machete', 'Mountain x20'], ['Serra Angel', 'Loxodon Warhammer', 'Plains x8'], (H, g) => {
      const o = H.G('op'); o.you.hand.slice().forEach(x => o.move(x, 'library'));
      const hg = H.put('me:Hill Giant'); const tm = H.put('me:Trusty Machete'); tm.attachedTo = hg; g.dirty(); if (theirs) H.put('op:Loxodon Warhammer'); H.put('op:Serra Angel');
      puts(H, 'me', 'Mountain', 3); H.put('me:Magnetic Theft', 'hand'); g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    }); return { log, H }; };
  const a = go(false), b = go(true);
  check('only our Machete, on our only creature: not cast', !a.log.some(s => /cast Magnetic Theft/.test(s)), a.log);
  check('their Warhammer out: it goes on Hill Giant', b.log.some(s => /attach Loxodon Warhammer to Hill Giant/.test(s)), b.log);
});

console.log('"Put a number of +1/+1 counters equal to that artifact\'s mana value": the artifact that went to the graveyard (a403: Joven and Chandler, a gap)');
row('Joven and Chandler', () => {
  const H = table(['Joven and Chandler', 'Sol Ring', 'Island x8']); const g = H.G('me');
  const j = H.put('me:Joven and Chandler'), s = H.put('me:Sol Ring'); g.sacrifice(s); H.settle();
  check('one counter (Sol Ring), no gap', ((j.counters || {})['+1/+1'] || 0) === 1 && !H.skips().length, [j.counters, H.skips()]);
});

console.log('"Sifa Grent can be your commander." filed with the words alone is a deck rule, no gap (a403)');
row('Sifa Grent', () => {
  const { H } = turn(['Sifa Grent', 'Island x20'], ['Plains x8'], (H, g) => { H.put('me:Sifa Grent'); });
  check('no gap', !H.skips().some(x => /Sifa Grent/.test(x)), H.skips());
});

console.log('"Two target creatures you control that share a creature type" read without a gap (a336: Secret Tunnel)');
row('Secret Tunnel', () => {
  const F = require('../engine2/sim/filter');
  const H = table(['Secret Tunnel', 'Llanowar Elves x2', 'Hill Giant', 'Forest x8']); const g = H.G('me');
  const st = H.put('me:Secret Tunnel'), e1 = H.put('me:Llanowar Elves'), e2 = H.put('me:Llanowar Elves'), hg = H.put('me:Hill Giant');
  const f = st.def.activated.flatMap(a => a.a.effects).find(e => e.op === 'restriction').target.object;
  const a = F.matches(g, f, e1, st), b = F.matches(g, f, hg, st);
  check('an Elf with another Elf fits, the lone Giant not; no gap', a === true && b === false && !H.skips().length, [a, b, H.skips()]);
});

console.log('"This creature enters prepared." with its reminder filed as a static copy: no gap; it enters prepared (a336: Quill-Blade Laureate)');
row('Quill-Blade Laureate // Twofold Intent', () => {
  const H = table(['Quill-Blade Laureate // Twofold Intent', 'Island x8']);
  const q = H.put('me:Quill-Blade Laureate'); H.settle();
  check('no gap; prepared', !H.skips().length && !!q.prepared, [H.skips(), q.prepared]);
});

console.log('Brudiclad\'s "each other token you control becomes a copy of that token" is not a token whose copies are 0/0 (a336 game 32: a Threefold Thunderhulk token chosen, 175 tokens died)');
row('Brudiclad, Telchor Engineer', () => {
  const C = require('../engine2/sim/cards');
  const H = table(['Hill Giant', 'Brudiclad, Telchor Engineer', 'Threefold Thunderhulk', 'Mountain x20']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.put('me:Brudiclad, Telchor Engineer'); const th = H.find('me:Threefold Thunderhulk');
  const t = g.createToken(C.copyFace(th.def), {}); t.counters = { '+1/+1': 4 }; t.sick = false; H.settle();
  const n0 = g.bf.filter(o => o.isToken).length;
  H.turn('me', {});
  check('no token dies of 0 toughness', !H.log(/dies: its toughness is 0/, 30).length && g.bf.filter(o => o.isToken).length >= n0, H.log(/Brudiclad|copies|dies/, 12));
});

console.log('Maestros Ascendancy offers no changeling creature as an "instant or sorcery", and Village Rites only with a second creature to sacrifice (a338 game 27: Omni-Changeling cast from the graveyard; Village Rites cast with one sacrifice, a gap)');
row('Maestros Ascendancy, Omni-Changeling, Village Rites', () => {
  for (const n of [1, 2]) {
    const H = table(['Hill Giant', 'Maestros Ascendancy', 'Omni-Changeling', 'Village Rites', 'Llanowar Elves x2', 'Island x8']); const g = H.G('me');
    H.put('me:Maestros Ascendancy'); puts(H, 'me', 'Llanowar Elves', n); H.put('me:Omni-Changeling', 'graveyard'); H.put('me:Village Rites', 'graveyard');
    H.t.active = g; g.phase = 'main1'; for (const m of 'UUUUUBBGGGG') g.you.pool.push(m);
    const offer = g.castFromOptions().map(c => c.obj.def.name); g.you.pool.length = 0;
    check(`${n} creature(s): Omni-Changeling not offered`, !offer.includes('Omni-Changeling'), offer);
    check(`${n} creature(s): Village Rites ${n === 2 ? '' : 'not '}offered`, offer.includes('Village Rites') === (n === 2), offer);
  }
});

console.log('Niv-Mizzet, Ghost Counsel with Sheoldred, the Apocalypse: the AI stops paying before its library runs out (a338 game 11: 37 payments drew 77 cards, decked)');
row('Niv-Mizzet, Ghost Counsel, Sheoldred, the Apocalypse', () => {
  const H = table(['Hill Giant', 'Niv-Mizzet, Ghost Counsel', 'Sheoldred, the Apocalypse', 'Island x40']); const g = H.G('me');
  H.put('me:Niv-Mizzet, Ghost Counsel'); H.put('me:Sheoldred, the Apocalypse');
  while (g.you.library.length > 30) g.move(g.you.library[0], 'exile');
  g.gainLife(2); H.settle();
  const paid = H.log(/pays 2 life/, 999).length;
  check('pays some, keeps ten cards; nobody decked', paid > 0 && g.you.library.length >= 10, [paid, g.you.library.length]);
});

console.log('"a basic land card or a card named Starship Enterprise" is either (a340 game 7: Captain Kirk, Boldly Going found nothing, four times, with Islands in the library)');
row('Captain Kirk, Boldly Going', () => {
  const H = table(['Hill Giant', 'Captain Kirk, Boldly Going', 'Island x20']); const g = H.G('me');
  const isl = () => g.you.hand.filter(o => o.def.isLand && (o.def.supertypes || new Set()).has('basic')).length;
  const h0 = isl(); H.put('me:Captain Kirk, Boldly Going'); H.settle();
  check('a basic land to hand', isl() === h0 + 1 && !H.log(/finds nothing/, 10).length, H.log(/search|finds/, 10));
});

console.log('Clash of Elements: the owner chooses the top (2 damage) or the bottom; no gaps (a340 game 13: two gaps, the card always on top)');
row('Clash of Elements', () => {
  for (const life of [40, 6]) {
    const H = mk({ me: ['Hill Giant', 'Clash of Elements', 'Island x10', 'Mountain x10'], op: ['Plains x8', 'Serra Angel'], op2: ['Plains x8'] }, { ai: true, cards }); const og = H.G('op'); og.you.life = life;
    const sa = H.put('op:Serra Angel'); H.put('me:Clash of Elements', 'hand'); for (let i = 0; i < 3; i++) { H.put('me:Island'); H.put('me:Mountain'); }
    H.cast('me:Clash of Elements', { aim: sa }); H.settle();
    const at = og.you.library.indexOf(sa), n = og.you.library.length;
    if (life === 40) check('at 40 life: on top, 2 damage; no gap', at === 0 && og.you.life === 38 && !H.skips().length, [at, og.you.life, H.skips()]);
    else check('at 6 life: on the bottom, no damage; no gap', at === n - 1 && og.you.life === 6 && !H.skips().length, [at, n, og.you.life, H.skips()]);
  }
});

console.log('A flash creature cast after a lethal attack aims its enters exile at the attacker (a340 game 35: Solitude evoked at 2 life exiled a creature that was not attacking; dead)');
row('Solitude, after attackers', () => {
  const H = mk({ me: ['Hill Giant', 'Solitude', 'Silence', 'Plains x10'], op: ['Plains x8', 'Hill Giant', 'Serra Angel'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); g.you.life = 2;
  const hg = H.put('op:Hill Giant'), sa = H.put('op:Serra Angel'); hg.sick = false; sa.sick = false;
  H.put('me:Solitude', 'hand'); H.put('me:Silence', 'hand');
  H.t.active = og; og.phase = 'combat'; H.t.step = 'attackers';
  og.combat = { attackers: [hg] }; og.attackPlan = new Map([[hg, { game: g }]]); hg.attacking = true; hg.tapped = true;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const r = real.instantAction(g, { kind: 'attack', active: og });
  if (r) { if (r.etbWant) r.obj.etbWant = r.etbWant; g.cast(r.obj, r.info, { target: r.target || null, aim: r.aim || null }); H.settle(); }
  check('Solitude cast; the attacking Hill Giant exiled, Serra Angel stays', !!r && r.obj.def.name === 'Solitude' && hg.zone === 'exile' && sa.zone === 'battlefield', [r && r.obj.def.name, hg.zone, sa.zone]);
});

console.log('Rebound\'s free cast at the upkeep is taken (a403, a328 game 45: World at War, Prey\'s Vengeance and Invisible Force Field left in exile)');
row('World at War, Prey\'s Vengeance, Invisible Force Field: rebound', () => {
  for (const n of ['World at War', "Prey's Vengeance", 'Invisible Force Field']) {
    const H = table(['Hill Giant', n, 'Grizzly Bears', 'Mountain x20', 'Plains x10', 'Forest x10']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const gb = H.put('me:Grizzly Bears'); gb.sick = false; for (let i = 0; i < 3; i++) { H.put('me:Mountain'); H.put('me:Plains'); H.put('me:Forest'); }
    H.put('me:' + n, 'hand'); H.t.active = g; g.phase = 'main1'; H.cast('me:' + n, { aim: gb }); H.settle();
    const ex = g.you.exile.some(o => o.def.name === n);
    H.turn('op', {}); H.turn('op2', {}); H.turn('me', {});
    check(n + ': exiled, then cast again at the upkeep', ex && H.log(new RegExp(n.replace(/[.*+?^${}()|[\]\\']/g, '.') + ' rebounds'), 99).length === 1, [ex, H.log(/rebound/, 9)]);
  }
});

console.log('"Whenever one or more creature cards are put into your graveyard from anywhere" read in the pilot\'s sacrifice weighing without a gap (a348 game 26: Robot Domination, 8 gaps)');
row('Robot Domination', () => {
  const { H, log } = turn(['Hill Giant', 'Robot Domination', 'Viscera Seer', 'Llanowar Elves x3', 'Island x30'], null, (H, g) => {
    H.put('me:Robot Domination'); H.put('me:Viscera Seer'); for (let i = 0; i < 2; i++) H.put('me:Llanowar Elves'); for (let i = 0; i < 3; i++) H.put('me:Island');
  });
  check('no gap', !H.skips().length, [H.skips(), log.filter(s => /Robot|sacrifice/.test(s)).slice(0, 6)]);
});

console.log('A creature\'s own pump before combat waits for a creature the attack choice sends (a356 game 11: Steel Hellkite pumped five times, then did not attack)');
row('Steel Hellkite, pump before combat', () => {
  // (house report: the row passed by rng luck; one extra draw before combat sent the unpumped 5/5 at the Dragons): every seed, with
  // extra draws before combat, with and without mana to pump
  const bad = [];
  for (const seed of [1, 2, 3, 5, 8, 13]) for (const extra of [0, 1, 2]) for (const islands of [8, 0]) for (const big of [true, false]) {
    const H = mk({ me: ['Hill Giant', 'Steel Hellkite', 'Island x30'], op: ['Plains x8', 'Shivan Dragon x2'], op2: ['Plains x8', 'Shivan Dragon x2'] }, { ai: true, cards, seed }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const hk = H.put('me:Steel Hellkite'); hk.sick = false; for (let i = 0; i < islands; i++) H.put('me:Island');
    if (big) for (const s of ['op', 'op2']) for (let i = 0; i < 2; i++) { const d = H.put(s + ':Shivan Dragon'); d.sick = false; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { for (let i = 0; i < extra; i++) g.rng(); real.mainPhase(g); for (let i = 0; i < extra; i++) g.rng(); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0);
    const pumps = log.filter(s => /activate Steel Hellkite: \{2\}/.test(s)).length, atk = log.some(s => /attack with Steel Hellkite/.test(s));
    const ok = big ? !atk && pumps <= 1 : atk && (islands ? pumps >= 3 : true);
    if (!ok) bad.push({ seed, extra, islands, big, pumps, atk });
  }
  check('two untapped Shivan Dragons at each opponent: never an attack, at most one pump; no blockers: attacks (pumped with mana), on every seed', !bad.length, bad.slice(0, 4));
});

console.log('A granted "Cumulative upkeep {1}." is paid once for each age counter, or the creature is sacrificed; no gap (a358 game 38: Mana Chains on a Zendikon land, a gap each upkeep)');
row('Mana Chains', () => {
  for (const lands of [3, 0]) {
    const H = mk({ me: ['Hill Giant', 'Island x20'], op: ['Plains x8', 'Mana Chains', 'Shivan Dragon'], op2: ['Plains x8'] }, { ai: true, cards }); const og = H.G('op');
    const sd = H.put('op:Shivan Dragon'); for (let i = 0; i < lands; i++) H.put('op:Plains');
    const ch = og.you.library.find(o => o.def.name === 'Mana Chains') || og.you.hand.find(o => o.def.name === 'Mana Chains');
    og.move(ch, 'battlefield'); ch.attachedTo = sd; og.dirty(); H.settle();
    H.turn('me', {}); H.turn('op', {}); H.turn('op2', {}); H.turn('me', {}); H.turn('op', {});
    if (lands) check('with mana: paid twice ({1}, then {2}); it stays; no gap', H.log(/pay cumulative upkeep/, 9).length === 2 && sd.zone === 'battlefield' && !H.skips().length, [H.log(/cumulative/, 9), H.skips()]);
    else check('no mana: not paid, sacrificed; no gap', sd.zone === 'graveyard' && !H.skips().length, [sd.zone, H.skips()]);
  }
});

console.log('"Any number of target players may each search" is read: the caster fetches a basic land (a366 game 22: Turtle Tracks cast for 3, nothing happened)');
row('Turtle Tracks', () => {
  const H = table(['Hill Giant', 'Turtle Tracks', 'Forest x20']); const g = H.G('me'), og = H.G('op');
  for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Turtle Tracks', 'hand');
  const b = g.you.battlefield.length, ob = og.you.battlefield.length;
  H.cast('me:Turtle Tracks'); H.settle();
  check('one basic land for me, none for the opponent; no gap', g.you.battlefield.length === b + 1 && og.you.battlefield.length === ob && !H.skips().length, [g.you.battlefield.length - b, og.you.battlefield.length - ob, H.skips()]);
});

console.log('A delayed "copy of that artifact" copies the one sacrificed when it triggered (a368 game 3: Esoteric Duplicator paid {2} four times, "nothing to copy" each end step)');
row('Esoteric Duplicator', () => {
  const H = table(['Hill Giant', 'Esoteric Duplicator', 'Mind Stone', 'Island x20']); const g = H.G('me');
  for (let i = 0; i < 4; i++) H.put('me:Island'); H.put('me:Esoteric Duplicator'); const ms = H.put('me:Mind Stone');
  H.turn('me', { main1: () => { g.sacrifice(ms); H.settle(); } });
  check('paid {2}; a Mind Stone token at the end step', H.log(/pays \{2\}/, 9).length === 1 && g.bf.some(o => o.isToken && o.def.name === 'Mind Stone') && !H.log(/nothing to copy/, 9).length, H.log(/Esoteric|copy|pays/, 9));
});

console.log('Omnipresence: spells from the hand with mana value up to your creature count are free; no gap (a370 game 10: "static condition" gap)');
row('Omnipresence', () => {
  for (const n of [6, 5]) {
    const H = table(['Hill Giant', 'Omnipresence', 'Craw Wurm', 'Serra Angel x6', 'Forest x20']); const g = H.G('me');
    H.put('me:Omnipresence'); puts(H, 'me', 'Serra Angel', n); const cw = H.put('me:Craw Wurm', 'hand');
    const c = g.spellCost(cw, 'hand');
    check(n + ' creatures: Craw Wurm costs ' + (n >= 6 ? 'nothing' : 'its mana cost') + '; no gap', (n >= 6 ? c.mv === 0 && !c.pips.length && !c.generic : c.mv === 6) && !H.skips().length, [c.raw, H.skips()]);
  }
});

console.log('"A copy of target token you control that entered this turn" is no activation with no such token (a378 game 15: Ghired\'s ability tapped six creatures each turn for "nothing to copy")');
row('Ghired, Mirror of the Wilds', () => {
  const none = turn(['Hill Giant', 'Ghired, Mirror of the Wilds', 'Elvish Mystic', 'Forest x20'], null, (H) => { H.put('me:Ghired, Mirror of the Wilds'); H.put('me:Elvish Mystic'); puts(H, 'me', 'Forest', 2); });
  check('no token: never activated', !none.log.some(l => /activate .*copy of target token/.test(l)) && !none.log.some(l => /nothing to copy/.test(l)), none.log.filter(l => /activate|copy/.test(l)));
  const H = table(['Hill Giant', 'Ghired, Mirror of the Wilds', 'Elvish Mystic', 'Raise the Alarm', 'Plains x10']); const g = H.G('me');
  H.put('me:Ghired, Mirror of the Wilds'); const em = H.put('me:Elvish Mystic'); puts(H, 'me', 'Plains', 2); H.put('me:Raise the Alarm', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Raise the Alarm'); H.settle();
  const rec = em.def.activated.concat(g.grantedAbilities(em)).find(r => /copy of target token/i.test(r.a.text || ''));
  check('a Soldier that entered this turn: activatable', !!rec && !!g.activatable(em, rec), [!!rec]);
});

console.log('"If it had a counter on it" of a creature blinked and back is read as it left (a380 game 8: Claim Jumper Cloudshifted, Leader\'s Talent gap)');
row("Leader's Talent, Cloudshift", () => {
  const H = table(['Hill Giant', "Leader's Talent", 'Cloudshift', 'Serra Angel', 'Plains x10']); const g = H.G('me');
  const lt = H.put("me:Leader's Talent"); lt.level = 2; const sa = H.put('me:Serra Angel'); g.putCounters ? g.putCounters(sa, '+1/+1', 1) : (sa.counters = { '+1/+1': 1 });
  puts(H, 'me', 'Plains', 2); H.put('me:Cloudshift', 'hand'); const life = g.you.life;
  H.t.active = g; g.phase = 'main1'; H.cast('me:Cloudshift', { aim: sa }); H.settle();
  check('Serra Angel blinked: 2 life; no gap', sa.zone === 'battlefield' && g.you.life === life + 2 && !H.skips().length, [sa.zone, g.you.life - life, H.skips()]);
});

console.log('"Sacrifices a creature or planeswalker … with the greatest mana value among creatures and planeswalkers they control" is read (a382: Riveteers Charm gap)');
row('Riveteers Charm', () => {
  const H = table(['Hill Giant', 'Riveteers Charm', 'Swamp x5', 'Mountain x5', 'Forest x5'], ['Plains x8', 'Serra Angel', 'Grizzly Bears']); const g = H.G('me');
  H.put('me:Swamp'); H.put('me:Mountain'); H.put('me:Forest'); const sa = H.put('op:Serra Angel'), gb = H.put('op:Grizzly Bears');
  H.put('me:Riveteers Charm', 'hand'); H.t.active = g; g.phase = 'main1';
  H.cast('me:Riveteers Charm', { mode: 0, aim: H.G('op') }); H.settle();
  check('Serra Angel (mana value 5) sacrificed, Grizzly Bears stays; no gap', sa.zone === 'graveyard' && gb.zone === 'battlefield' && !H.skips().length, [sa.zone, gb.zone, H.skips()]);
});

console.log('"Up to X target creatures you control": a shrouded creature is no target; with none, no activation (a384 game 15: Agility Bobblehead aimed at Dogmeat under Lightning Greaves, fizzled three times)');
row('Agility Bobblehead, Lightning Greaves', () => {
  const r = turn(['Hill Giant', 'Agility Bobblehead', 'Serra Angel', 'Lightning Greaves', 'Plains x20'], null, (H, g) => { puts(H, 'me', 'Plains', 4); H.put('me:Agility Bobblehead'); const sa = H.put('me:Serra Angel'); const lg = H.put("me:Lightning Greaves"); lg.attachedTo = sa; });
  check('not activated, no fizzle', !r.log.some(l => /activate Agility Bobblehead: \{3\}/.test(l) || /fizzles/.test(l)), r.log.filter(l => /Bobblehead|fizzle/.test(l)));
});

console.log('A modal spell whose only target mode has no creature within its controller\'s graveyard size is not cast (a384 game 28: Drown in the Loch cast on turn 2 for nothing)');
row('Drown in the Loch', () => {
  for (const gy of [0, 5]) {
    const r = turn(['Hill Giant', 'Drown in the Loch', 'Island x10', 'Swamp x10'], ['Plains x20', 'Serra Angel'], (H, g) => {
      H.put('me:Island'); H.put('me:Swamp'); H.put('op:Serra Angel'); H.put('me:Drown in the Loch', 'hand');
      for (const h of H.t.games) h.you.graveyard.slice().forEach(o => h.move(o, 'exile'));
      const og = H.G('op'); for (let i = 0; i < gy; i++) og.move(og.you.library.find(o => o.def.name === 'Plains'), 'graveyard'); });
    const cast = r.log.some(l => /cast Drown in the Loch/.test(l)), sa = r.H.find('op:Serra Angel') || r.H.G('op').you.graveyard.find(o => o.def.name === 'Serra Angel');
    if (!gy) check('empty graveyards: not cast', !cast, r.log.filter(l => /Drown|mode/.test(l)));
    else check('five cards in its graveyard: cast, Serra Angel destroyed', cast && r.H.G('op').you.graveyard.some(o => o.def.name === 'Serra Angel'), r.log.filter(l => /Drown|mode|destroy/.test(l)));
  }
});

console.log('"A spell that\'s both green and blue" is read (a384: Shorecrasher Mimic gap)');
row('Shorecrasher Mimic', () => {
  for (const [sp, pt] of [['Simic Charm', '8/6'], ['Giant Growth', '5/4']]) {
    const H = table(['Hill Giant', 'Shorecrasher Mimic', sp, 'Forest x10', 'Island x10']); const g = H.G('me');
    for (let i = 0; i < 2; i++) { H.put('me:Forest'); H.put('me:Island'); } const sm = H.put('me:Shorecrasher Mimic'); H.put('me:' + sp, 'hand');
    H.t.active = g; g.phase = 'main1'; H.cast('me:' + sp, { aim: sm, mode: 1 }); H.settle();
    check(sp + ': Shorecrasher Mimic ' + pt + '; no gap', H.pt('me:Shorecrasher Mimic') === pt && !H.skips().length, [H.pt('me:Shorecrasher Mimic'), H.skips()]);
    // (the pilot's reading of the trigger's subject words, pilot.js castSubFits, as an opponent's cast trigger it weighs: filter.js matches)
    const F = require('../engine2/sim/filter'), card = g.you.graveyard.find(o => o.def.name === sp);
    const fits = F.matches(g, { types: ['spell'], text: 'both green and blue' }, card, sm);
    check(sp + ': "both green and blue" ' + (sp === 'Simic Charm') + '; no gap', fits === (sp === 'Simic Charm') && !H.skips().length, [fits, H.skips()]);
  }
});

console.log('Omniscience and an X spell: paid with X when it can be, never cast free for X 0 (a386 game 22: Sylvan Offering and Tempt with Vengeance cast for 0, 0/0 Treefolk)');
row('Omniscience, Sylvan Offering', () => {
  for (const n of [5, 0]) {
    const r = turn(['Hill Giant', 'Omniscience', 'Sylvan Offering', 'Forest x20'], null, (H) => { H.put('me:Omniscience'); puts(H, 'me', 'Forest', n); H.put('me:Sylvan Offering', 'hand'); });
    if (n) check('5 Forests (and the land drop): cast with X 5', r.log.some(l => /cast Sylvan Offering \(X=5\)/.test(l)), r.log.filter(l => /Sylvan|Treefolk/.test(l)));
    else check('one Forest: not cast (no X 0)', !r.log.some(l => /cast Sylvan Offering/.test(l)), r.log.filter(l => /Sylvan|Treefolk/.test(l)));
  }
});

console.log('A spell that only puts a counter on target creature is not cast under Solemnity (a388 game 18: Visions of Dominance, "no +1/+1 counter")');
row('Visions of Dominance, Solemnity', () => {
  for (const sol of [true, false]) {
    const r = turn(['Hill Giant', 'Visions of Dominance', 'Serra Angel', 'Forest x20'], ['Plains x8', 'Solemnity'], (H) => { puts(H, 'me', 'Forest', 3); H.put('me:Serra Angel'); if (sol) H.put('op:Solemnity'); H.put('me:Visions of Dominance', 'hand'); });
    const cast = r.log.some(l => /cast Visions of Dominance/.test(l));
    check(sol ? 'Solemnity: not cast' : 'no Solemnity: cast', cast === !sol, r.log.filter(l => /Visions|counter/.test(l)));
  }
});

console.log('An equipment is not attached to a creature an opponent\'s Horobi destroys once targeted (a398 game 41: Lightning Greaves equipped to Tellah, destroyed twice)');
row("Lightning Greaves, Horobi, Death's Wail", () => {
  const r = turn(['Hill Giant', 'Lightning Greaves', 'Serra Angel', 'Plains x20'], ['Plains x8', "Horobi, Death's Wail"], (H) => { puts(H, 'me', 'Plains', 4); H.put('me:Lightning Greaves'); H.put('me:Serra Angel'); H.put("op:Horobi, Death's Wail"); });
  check('not equipped; Serra Angel lives', !r.log.some(l => /activate Lightning Greaves/.test(l)) && r.g.bf.some(o => o.def.name === 'Serra Angel'), r.log.filter(l => /Greaves|destroy|Horobi/.test(l)));
});

console.log('"Target opponent reveals their hand. You choose …" goes to an opponent holding cards (a398 game 46: Talara\'s Bane at the opponent with an empty hand, Avenger of Zendikar in another\'s)');
row("Talara's Bane", () => {
  const H = table(['Hill Giant', "Talara's Bane", 'Swamp x10'], null, ['Plains x8', 'Avenger of Zendikar']); const g = H.G('me'), og = H.G('op'), o2 = H.G('op2');
  puts(H, 'me', 'Swamp', 2); H.put("me:Talara's Bane", 'hand');
  for (const h of [og, o2]) h.you.hand.slice().forEach(o => h.move(o, 'library')); H.put('op2:Avenger of Zendikar', 'hand'); og.you.life = 10;
  H.t.active = g; g.phase = 'main1'; H.cast("me:Talara's Bane"); H.settle();
  check('aimed at the hand with Avenger of Zendikar: discarded, 5 life', o2.you.graveyard.some(o => o.def.name === 'Avenger of Zendikar') && g.you.life === 45, [H.log(/revealed|discard|gains/, 9), g.you.life]);
});

console.log('Elkin Lair at the upkeep of a player with an empty hand: nothing exiled, nothing to put away; no gap (a3602 game 99: "condition" gap)');
row('Elkin Lair, empty hand', () => {
  const H = table(['Hill Giant', 'Elkin Lair', 'Mountain x10']); const og = H.G('op');
  H.put('me:Elkin Lair'); og.you.hand.slice().forEach(o => og.move(o, 'library'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') og.pilot[k] = real[k];
  og.pilot.mainPhase = () => {};
  H.turn('op', {});
  check('no gap', !H.skips().length, H.skips());
});

console.log('Elkin Lair: the upkeep player may play the card exiled from their own hand (a3602 game 99: twenty cards of the other players exiled and put into their graveyards, never played; a phantom copy in the Lair controller\'s exile)');
row('Elkin Lair, the owner plays it', () => {
  const H = table(['Hill Giant', 'Elkin Lair', 'Mountain x10'], ['Plains x8', 'Serra Angel']); const og = H.G('op');
  H.put('me:Elkin Lair'); og.you.hand.slice().forEach(o => og.move(o, 'library')); og.you.command.slice().forEach(o => og.move(o, 'exile'));
  puts(H, 'op', 'Plains', 5); const sa = H.put('op:Serra Angel', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') og.pilot[k] = real[k];
  H.turn('op', { main1: () => real.mainPhase(og), main2: () => real.mainPhase(og) });
  check('op casts Serra Angel from exile; nothing in my exile', sa.zone === 'battlefield' && !H.G('me').you.exile.some(o => o.def.name === 'Serra Angel'), [sa.zone, H.log(/Elkin|Serra/, 9)]);
});

console.log('A self pump paid with mana waits for blockers while an opponent has an untapped creature (a3604 game 22: Nirkana Revenant pumped nineteen times before combat, then chump-blocked)');
row('Nirkana Revenant, pump after blockers', () => {
  const r = turn(['Hill Giant', 'Nirkana Revenant', 'Swamp x20'], ['Plains x8', 'Serra Angel'], (H) => { puts(H, 'me', 'Swamp', 6); const nr = H.put('me:Nirkana Revenant'); nr.sick = false; H.put('op:Serra Angel'); });
  const at = r.log.findIndex(l => /attack with Nirkana Revenant/.test(l)), acts = r.log.map((l, i) => /activate Nirkana Revenant/.test(l) ? i : -1).filter(i => i >= 0);
  check('attacks; no pump before the attack, pumps after it', at >= 0 && acts.length > 0 && acts.every(i => i > at), [at, acts.length, acts[0]]);
});

console.log('"Target player sacrifices <a kind>" is chosen for a kind an opponent controls (a3614 game 56: Angrath\'s Rampage took "an artifact" on turn 2, no artifact anywhere, a Soul Warden out)');
row("Angrath's Rampage", () => {
  for (const [opp, mode, gone] of [['Soul Warden', 2, 'Soul Warden']]) {
    const { H, log } = turn(["Angrath's Rampage", 'Swamp x10', 'Mountain x10'], [opp, 'Plains x8'], (H) => { H.put('me:Swamp'); H.put('me:Mountain'); H.put("me:Angrath's Rampage", 'hand'); H.put('op:' + opp); });
    check(opp + ': mode ' + mode + ', the ' + gone + ' sacrificed', log.some(l => new RegExp('choosing mode ' + mode + ' of 3$').test(l)) && !H.bf('op').includes(gone), [log.filter(l => /Rampage|mode|sacrifice/.test(l)), H.bf('op')]);
  }
});

console.log('"A land you play or a spell you cast from exile" is read whole, no gap (a3614 game 88: Urianger Augurelt\'s subject a gap ×16 from the pilot\'s cast weighing)');
row('Urianger Augurelt', () => {
  const H = table(['Urianger Augurelt', 'Grizzly Bears', 'Forest x20']); const g = H.G('me'), F = require('../engine2/sim/filter');
  const u = H.put('me:Urianger Augurelt'), gb = H.put('me:Grizzly Bears', 'hand'), sub = u.def.triggers[0].a.trigger.subject;
  const inHand = F.matches(g, sub, gb, u, gb); gb.castFrom = 'exile'; const fromEx = F.matches(g, sub, gb, u, gb);
  check('a card from the hand: no; one cast from exile: yes; no gap', inHand === false && fromEx === true && !H.skips().length, [inHand, fromEx, H.skips()]);
});

console.log('A blink spell aimed at anyone takes what does not come back as it was (a token), else one of ours with an enters-trigger (a3620 game 24: Flicker of Fate at an opponent\'s tapped Ancient Gold Dragon, untapped it, 31 Faerie Dragon tokens beside it)');
row('Flicker of Fate', () => {
  for (const tok of [false, true]) {
    const H = table(['Flicker of Fate', 'Wall of Omens', 'Plains x20'], ['Ancient Gold Dragon', 'Plains x8']); const g = H.G('me'), op = H.G('op');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    puts(H, 'me', 'Plains', 2); H.put('me:Wall of Omens'); H.put('me:Flicker of Fate', 'hand'); const d = H.put('op:Ancient Gold Dragon'); d.tapped = true;
    if (tok) op.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Faerie Dragon', types: 'Creature — Faerie Dragon', pt: '1/1' }));
    H.t.active = g; g.phase = 'main1'; H.cast('me:Flicker of Fate'); H.settle();
    const aim = H.log(/targeting/, 6).join(' ');
    if (tok) check('an opposing token: it is taken, the Dragon stays tapped', /Faerie Dragon/.test(aim) && d.tapped && !op.bf.some(o => o.isToken && o.def.name === 'Faerie Dragon'), [aim, d.tapped]);
    else check('no opposing token: our Wall of Omens blinked, a card drawn; the Dragon stays tapped', /Wall of Omens/.test(aim) && d.tapped && /exile Wall of Omens/.test(H.log(/./, 12).join(' ')) && /Wall of Omens triggers \(etb\)$/.test(H.log(/./, 12).slice(-1)[0] || ''), [aim, d.tapped, H.log(/./, 12)]);
  }
});

console.log('"You win the game if there are eight or more different names among unlocked doors" is no gap as the Room is cast (a3634 game 18: a "static branch" gap; Game#staticWins checks it)');
row('Central Elevator // Promising Stairs', () => {
  const H = table(['Central Elevator // Promising Stairs', 'Island x20']); const g = H.G('me');
  puts(H, 'me', 'Island', 6); H.put('me:Central Elevator // Promising Stairs', 'hand');
  H.t.active = g; g.phase = 'main1'; H.cast('me:Central Elevator // Promising Stairs', { mode: 'back' }); H.settle();
  check('cast as Promising Stairs: no gap, no win', H.log(/cast .*Promising Stairs/, 9).length > 0 && !H.skips().some(s => /Promising Stairs/.test(s)) && !g.over, [H.skips(), H.log(/Elevator|Stairs/, 6)]);
});

console.log('Selenia\'s Curse is made by Selenia\'s controller, attached to the target opponent, and doubles that player\'s life loss; no gap (a3636: "token ability: enchant player …" gap, the opponent made the token)');
row('Selenia, the Cursed Heart', () => {
  const H = table(['Selenia, the Cursed Heart', 'Mountain x20']); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  const s = H.put('me:Selenia, the Cursed Heart'); H.t.active = g; g.phase = 'main1'; g.move(s, 'graveyard'); H.settle();
  const c = g.bf.find(o => o.def.name === "Selenia's Curse"), P = c && c.enchantsPlayer, Q = P === op ? op2 : op;
  const l0 = [P && P.you.life, Q.you.life]; if (P) P.loseLife(3); Q.loseLife(3);
  check('ours, on an opponent; that player loses 6 for 3, the other 3; no gap', !!c && !!P && P !== g && P.you.life === l0[0] - 6 && Q.you.life === l0[1] - 3 && !H.skips().length, [!!c, P && P.name, P && P.you.life, Q.you.life, H.skips()]);
});

console.log('A search of our own a lock stops, its price to ignore not left over after the spell, is not cast (a3636 game 33: Shared Roots on turn 2 under an opponent\'s Leonin Arbiter, "can\'t search")');
row('Shared Roots, Leonin Arbiter', () => {
  for (const lands of [2, 4]) {
    const { H, log } = turn(['Shared Roots', 'Forest x20'], ['Leonin Arbiter', 'Plains x8'], (H) => { puts(H, 'me', 'Forest', lands - 1); H.put('me:Shared Roots', 'hand'); H.put('op:Leonin Arbiter'); });
    const cast = log.some(l => /cast Shared Roots/.test(l)), stopped = log.some(l => /can't search/.test(l));
    if (lands === 2) check('two lands: not cast', !cast, log.filter(l => /Shared|search/.test(l)));
    else check('four lands: cast, {2} paid to ignore the Arbiter, a land found', cast && !stopped && log.some(l => /pays \{2\} to ignore/.test(l)), log.filter(l => /Shared|search|pays/.test(l)));
  }
});

console.log('Helm of the Host is equipped before the turn\'s spells take its {5} (a3646: cast four times, never equipped, 24 begin-combat triggers with nothing to copy)');
row('Helm of the Host', () => {
  const { log } = turn(['Helm of the Host', 'Serra Angel', 'Craw Wurm', 'Plains x10', 'Forest x10'], null, (H) => {
    puts(H, 'me', 'Plains', 3); puts(H, 'me', 'Forest', 2); H.put('me:Helm of the Host'); H.put('me:Serra Angel'); H.put('me:Craw Wurm', 'hand'); });
  const eq = log.findIndex(l => /activate Helm of the Host: Equip/.test(l)), cp = log.some(l => /create a token copy of Serra Angel/.test(l));
  check('equipped to Serra Angel, a copy at combat', eq >= 0 && cp, log.filter(l => /Helm|cast|copy/.test(l)));
});

console.log('Call the Coppercoats names the opponent with creatures (a3648 game 18: aimed at one with none, Willie Lumpkin\'s player passed over, nothing made)');
row('Call the Coppercoats', () => {
  for (const seat of ['op', 'op2']) {
    const { log } = turn(['Call the Coppercoats', 'Plains x20'], ['Plains x8'].concat(seat === 'op' ? ['Grizzly Bears'] : []), (H) => { puts(H, 'me', 'Plains', 2); H.put('me:Call the Coppercoats', 'hand'); H.put(seat + ':Grizzly Bears'); }, ['Plains x8'].concat(seat === 'op2' ? ['Grizzly Bears'] : []));
    check('Grizzly Bears at ' + seat + ': one Human Soldier', log.some(l => /cast Call the Coppercoats/.test(l)) && log.some(l => /create Human Soldier 1\/1 token/.test(l)), log.filter(l => /Coppercoats|create|target/.test(l)));
  }
});

console.log('Enchantment Alteration is no spell with no Aura on a creature or land (a3648 game 49: cast with no Aura anywhere, "the Aura is no longer a legal target")');
row('Enchantment Alteration', () => {
  for (const aura of [false, true]) {
    const H = table(['Enchantment Alteration', 'Grizzly Bears', 'Island x20'], ['Plains x8', 'Pacifism', 'Hill Giant']); const g = H.G('me');
    const gb = H.put('me:Grizzly Bears'); const ea = H.put('me:Enchantment Alteration', 'hand');
    if (aura) { const hg = H.put('op:Hill Giant'), pc = H.put('op:Pacifism'); pc.attachedTo = hg; }
    H.t.active = g; g.phase = 'main1'; g.you.pool.push('U', 'U');
    const ok = !!g.castable(ea, 'hand'); g.you.pool.length = 0;
    check(aura ? 'an opponent\'s Pacifism on a creature: castable' : 'no Aura anywhere: not castable', ok === aura, [aura, ok]);
  }
});

console.log('A removal at the end of a turn is not aimed at a ward it can\'t pay (a408 game 35: Swords to Plowshares at Adrix and Nev, Twincasters, Ward {2}, with one land: no target taken, the spell did nothing)');
row('Swords to Plowshares, Adrix and Nev ward', () => {
  for (const lands of [1, 3]) {
    const H = mk({ me: ['Swords to Plowshares', 'Plains x20'], op: ['Adrix and Nev, Twincasters', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
    const g = H.G('me'), og = H.G('op');
    for (let i = 0; i < lands; i++) H.put('me:Plains'); H.put('me:Swords to Plowshares', 'hand'); const an = H.put('op:Adrix and Nev, Twincasters');
    H.t.active = og; og.phase = 'end'; H.t.step = 'end';
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const r = real.instantAction(g, { kind: 'end', active: og, next: true });
    const at = r && r.obj.def.name === 'Swords to Plowshares' && r.target === an;
    check(lands === 1 ? 'one land: not cast at Adrix and Nev' : 'three lands: cast at Adrix and Nev (the ward paid)', lands === 1 ? !at : at, [lands, r && r.obj.def.name, r && r.target && r.target.def.name]);
  }
});

console.log('Vision of Love discards the one card left to draw two (a408 game 63: cast with Bedlam the only other card, "declines", the spell did nothing)');
row('Vision of Love', () => {
  const H = table(['Vision of Love', 'Hill Giant', 'Mountain x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const hg = H.put('me:Hill Giant', 'hand'); const n0 = H.log(/./, 99999).length;
  H.cast('me:Vision of Love');
  const log = H.log(/./, 99999).slice(n0);
  check('Hill Giant discarded, two cards drawn', hg.zone === 'graveyard' && g.you.hand.length === 2, [hg.zone, g.you.hand.map(o => o.def.name), log.filter(l => !/Δ/.test(l))]);
});

console.log('Self-Destruct is not cast with no creature of ours that has power (a408 game 41: cast with only PuPu UFO, a 0/4: nothing dealt)');
row('Self-Destruct', () => {
  for (const mine of ['PuPu UFO', 'Hill Giant']) {
    const { log } = turn(['Self-Destruct', mine, 'Mountain x20'], ['Plains x8', 'Grizzly Bears'], (H) => { puts(H, 'me', 'Mountain', 2); H.put('me:' + mine).sick = false; H.put('me:Self-Destruct', 'hand'); H.put('op:Grizzly Bears'); });
    const cast = log.some(l => /cast Self-Destruct/.test(l));
    check(mine === 'PuPu UFO' ? 'PuPu UFO (power 0): not cast' : 'Hill Giant: cast', mine === 'PuPu UFO' ? !cast : cast, log.filter(l => /Self-Destruct|deals|target/.test(l)));
  }
});

console.log('"<Name> doesn\'t untap during your untap step" by its name holds it tapped, and such a tapper is not sent to attack (a3650 game 35: Merieke Ri Berit attacked, then untapped each turn)');
row('Merieke Ri Berit', () => {
  { const H = table(['Hill Giant', 'Merieke Ri Berit', 'Swamp x20']); const m = H.put('me:Merieke Ri Berit'); m.tapped = true; H.turn('me', {});
    check('tapped Merieke stays tapped through the untap step', m.tapped === true, [m.tapped]); }
  const { log } = turn(['Hill Giant', 'Merieke Ri Berit', 'Swamp x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Swamp', 3); H.put('me:Merieke Ri Berit').sick = false; });
  check('Merieke does not attack', !log.some(l => /attack with Merieke/.test(l)), log.filter(l => /attack|Merieke/.test(l)));
});

console.log('Displacer Kitten does not blink what our own spell on the stack aims at (a3650 game 80: a cipher copy of Stolen Identity aimed at Cloud of Faeries, the Cloud blinked, the copy fizzled twice)');
row('Displacer Kitten, own spell\'s target', () => {
  const H = mk({ me: ['Hill Giant', 'Displacer Kitten', 'Wall of Omens', 'Grizzly Bears', 'Giant Growth', 'Forest x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Displacer Kitten'); const w = H.put('me:Wall of Omens'); H.put('me:Grizzly Bears'); const gg = H.put('me:Giant Growth', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.t.active = g; g.phase = 'main1'; g.you.pool.push('G'); const n0 = H.log(/./, 99999).length;
  g.cast(gg, g.castable(gg, 'hand'), { target: w }); H.settle();
  const log = H.log(/./, 99999).slice(n0);
  check('Wall of Omens not exiled; Giant Growth does not fizzle', !log.some(l => /exile Wall of Omens|Giant Growth fizzles/.test(l)), log.filter(l => !/Δ/.test(l)));
});

console.log('Steal the Show\'s rummage is aimed at us and pitches the spare land it was chosen for (a3652 game 78: aimed at an opponent with no hand, nothing discarded)');
row('Steal the Show, rummage', () => {
  const { log, g } = turn(['Hill Giant', 'Steal the Show', 'Craw Wurm', 'Mountain x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Mountain', 4); H.put('me:Steal the Show', 'hand'); H.put('me:Craw Wurm', 'hand'); H.put('me:Mountain', 'hand'); H.put('me:Mountain', 'hand'); });
  // (hand: Craw Wurm, the turn's draw and the rummage's draw)
  check('cast; we discard a Mountain and draw one', log.some(l => /cast Steal the Show/.test(l)) && log.some(l => /me discards Mountain/.test(l)) && g.you.hand.length === 3, [log.filter(l => /Steal|discard|draw/.test(l)), g.you.hand.map(o => o.def.name)]);
});

console.log('A tutor that reveals what it finds is not cast under a search lock (a3654 game 6: Eladamri\'s Call cast under Ashiok, Dream Render, "can\'t search")');
row('Eladamri\'s Call, Ashiok', () => {
  for (const lock of [true, false]) {
    const { log } = turn(['Hill Giant', 'Eladamri\'s Call', 'Craw Wurm', 'Forest x20'], ['Plains x8', 'Ashiok, Dream Render'], (H) => { puts(H, 'me', 'Forest', 2); puts(H, 'me', 'Plains', 2); H.put('me:Eladamri\'s Call', 'hand'); if (lock) H.put('op:Ashiok, Dream Render'); });
    const cast = log.some(l => /cast Eladamri's Call/.test(l));
    check(lock ? 'under Ashiok: not cast' : 'no lock: cast', cast === !lock, log.filter(l => /Eladamri|search/.test(l)));
  }
});

console.log('Lantern Flare cast for its mana cost has X = the creatures we control; cast for cleave, the X paid (a3656 game 87, a3650 game 11: no damage, no life)');
row('Lantern Flare', () => {
  for (const cleave of [false, true]) {
    const H = mk({ me: ['Hill Giant', 'Lantern Flare', 'Grizzly Bears', 'Plains x20'], op: ['Plains x8', 'Craw Wurm'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Grizzly Bears'); H.put('me:Hill Giant'); const cw = H.put('op:Craw Wurm');
    H.cast('me:Lantern Flare', cleave ? { aim: cw, mode: 'cleave', x: 3 } : { aim: cw });
    const want = cleave ? 3 : 2;
    check(cleave ? 'cleave with X 3: 3 damage, 3 life' : 'mana cost, two creatures: 2 damage, 2 life', cw.damage === want && g.you.life === 40 + want, [cw.damage, g.you.life]);
  }
});

console.log('Blood\'s "Target creature you control deals damage equal to its power" is dealt by that creature (a3656 game 60: Flesh // Blood\'s face text read the target as the spell\'s name, nothing dealt)');
row('Flesh // Blood', () => {
  const H = table(['Hill Giant', 'Flesh // Blood', 'Mountain x20'], ['Plains x8', 'Serra Angel']);
  H.put('me:Hill Giant'); const sa = H.put('op:Serra Angel');
  H.cast('me:Flesh // Blood', { mode: 'back', aim: sa });
  check('Blood with Hill Giant at Serra Angel: 3 damage', sa.damage === 3, [sa.damage, H.log(/Blood|damage|target/, 8)]);
});

console.log('Borg Queen, Perfection Manifest assimilates the target creature card from an opponent\'s graveyard (a3658 game 81: its words read as the reminder\'s "put it onto the battlefield", keyword and change_type gaps)');
row('Borg Queen, Perfection Manifest', () => {
  const H = table(['Hill Giant', 'Borg Queen, Perfection Manifest', 'Plains x20'], ['Plains x8', 'Craw Wurm']); const g = H.G('me');
  const cw = H.find('op:Craw Wurm'); H.G('op').move(cw, 'graveyard');
  H.cast('me:Borg Queen, Perfection Manifest');
  const mine = g.bf.find(o => o.def.name === 'Craw Wurm');
  check('Craw Wurm ours with one +1/+1 counter; no gap', !!mine && ((mine.counters || {})['+1/+1'] || 0) === 1 && !H.skips().length, [!!mine, mine && mine.counters, H.skips()]);
});

console.log('Refuse needs a spell on the stack to aim at (a3658 game 95: Refuse // Cooperate cast in its own main phase, "the target spell is gone")');
row('Refuse // Cooperate', () => {
  const H = table(['Hill Giant', 'Refuse // Cooperate', 'Island x20'], ['Plains x8', 'Craw Wurm']); const g = H.G('me');
  const r = H.find('me:Refuse // Cooperate'); g.move(r, 'hand');
  H.t.active = g; g.phase = 'main1'; g.you.pool.push('R', 'R', 'U', 'U', 'C', 'C', 'C');
  const empty = !!g.castable(r, 'hand');
  const cw = H.find('op:Craw Wurm'); H.G('op').move(cw, 'stack'); H.t.stack.push({ kind: 'spell', g: H.G('op'), obj: cw, ctx: {} });
  g.you.pool.length = 0; g.you.pool.push('R', 'R', 'U', 'U', 'C', 'C', 'C');
  const withSpell = !!g.castable(r, 'hand');
  check('empty stack: not castable; Craw Wurm on the stack: castable', !empty && withSpell, [empty, withSpell, H.t.stack.map(it => it.obj && it.obj.def.name)]);
});

console.log('Iron Man keeps its Treasure with no artifact one mana value up in the library (a408 game 26: the new Treasure sacrificed four attacks running, every search finding nothing)');
row('Iron Man, Titan of Innovation', () => {
  for (const ring of [false, true]) {
    const { log } = turn(['Hill Giant', 'Iron Man, Titan of Innovation', 'Island x20'].concat(ring ? ['Sol Ring'] : []), ['Plains x8'], (H) => { H.put('me:Iron Man, Titan of Innovation'); puts(H, 'me', 'Island', 3); });
    const sac = log.some(l => /sacrifice Treasure/.test(l));
    check(ring ? 'Sol Ring in the library: Treasure sacrificed, Sol Ring found' : 'no 1-mana artifact: Treasure kept', ring ? sac && log.some(l => /searches library: 1 card/.test(l)) : !sac, log.filter(l => /Treasure|search|sacrifice/.test(l)));
  }
});

console.log('Iron Man gives up the artifact whose step up the library holds, not the cheapest (a3668 game 67: Sol Ring and two Signets in play, the new Treasure given up five times, every search finding nothing)');
row('Iron Man, the artifact sacrificed', () => {
  const { log } = turn(['Hill Giant', 'Iron Man, Titan of Innovation', 'Island x20', 'Mind Stone', 'Sol Ring'], ['Plains x8'], (H) => { H.put('me:Iron Man, Titan of Innovation'); H.put('me:Sol Ring'); puts(H, 'me', 'Island', 3); });
  check('Sol Ring sacrificed, Mind Stone found, Treasure kept', log.some(l => /sacrifice Sol Ring/.test(l)) && !log.some(l => /sacrifice Treasure/.test(l)) && log.some(l => /searches library: 1 card/.test(l)), log.filter(l => /Treasure|search|sacrifice/.test(l)));
});

console.log('Rites of Initiation is not cast when it would discard nothing (a3666 game 40: cast in the first main phase with only a new Snail token to attack: nothing discarded, the card lost)');
row('Rites of Initiation', () => {
  for (const two of [false, true]) {
    const { log } = turn(['Rites of Initiation', 'Hill Giant', 'Gray Ogre', 'Divination', 'Mountain x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Mountain', 2); H.put('me:Hill Giant').sick = false; if (two) H.put('me:Gray Ogre').sick = false; H.put('me:Divination', 'hand'); H.put('me:Rites of Initiation', 'hand'); });
    const cast = log.some(l => /cast Rites of Initiation/.test(l));
    check(two ? 'two attackers: cast' : 'one attacker: not cast', two ? cast : !cast, log.filter(l => /Rites|discard/.test(l)));
  }
});

console.log("Lifestream's Blessing is not cast with no creature of ours (a3670 game 92: cast for six mana after Time Wipe left none: nothing drawn)");
row("Lifestream's Blessing", () => {
  for (const crt of [false, true]) {
    const { log } = turn(["Lifestream's Blessing", 'Hill Giant', 'Forest x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Forest', 5); if (crt) H.put('me:Hill Giant').sick = false; H.put("me:Lifestream's Blessing", 'hand'); });
    const cast = log.some(l => /cast Lifestream's Blessing/.test(l));
    check(crt ? 'Hill Giant: cast, 3 drawn' : 'no creature: not cast', crt ? cast && log.some(l => /draws 3$/.test(l)) : !cast, log.filter(l => /Lifestream|draw/.test(l)));
  }
});

console.log("Nature's Rhythm is not cast when no creature card in the library costs X or less for the X it can pay (a3672 game 23: X=1 for three mana, no creature of mana value 1 or less in the deck: nothing found)");
row("Nature's Rhythm", () => {
  for (const elf of [false, true]) {
    const { log } = turn(["Nature's Rhythm", 'Craw Wurm', 'Forest x20'].concat(elf ? ['Llanowar Elves'] : []), ['Plains x8'], (H) => { puts(H, 'me', 'Forest', 3); H.put("me:Nature's Rhythm", 'hand'); });
    const cast = log.some(l => /cast Nature's Rhythm/.test(l));
    check(elf ? 'Llanowar Elves in the library: cast, found' : 'only Craw Wurm: not cast', elf ? cast && log.some(l => /searches library: 1 card/.test(l)) : !cast, log.filter(l => /Rhythm|search/.test(l)));
  }
});

console.log("Dragon's Approach searches only when it and four others named so are exiled from the graveyard (a3684 game 41: cast with no other in the graveyard, the spell itself exiled off the stack and a search made)");
row("Dragon's Approach", () => {
  for (const four of [false, true]) {
    const { g, log } = turn(["Dragon's Approach x5", 'Shivan Dragon', 'Mountain x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Mountain', 2); const da = H.find ? null : null;
      const all = g.you.library.filter(o => o.def.name === "Dragon's Approach"); g.move(all[0], 'hand'); if (four) for (const o of all.slice(1)) g.move(o, 'graveyard'); });
    const sd = g.bf.some(o => o.def.name === 'Shivan Dragon'), inGy = g.you.graveyard.filter(o => o.def.name === "Dragon's Approach").length, ex = g.you.exile.filter(o => o.def.name === "Dragon's Approach").length;
    check(four ? 'four in the graveyard: five exiled, Shivan Dragon found' : 'none other: no search, the spell in the graveyard', four ? sd && ex === 5 : !sd && inGy === 1 && ex === 0, [sd, inGy, ex, log.filter(l => /Dragon|search|exile/.test(l))]);
  }
});

console.log("Oketra's Last Mercy is not cast at the starting life total or more (a3684 game 32: cast on turn 3 at 40 life: life 40, lands held tapped)");
row("Oketra's Last Mercy", () => {
  for (const life of [40, 12]) {
    const { log } = turn(["Oketra's Last Mercy", 'Plains x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Plains', 3); g.you.life = life; H.put("me:Oketra's Last Mercy", 'hand'); });
    const cast = log.some(l => /cast Oketra's Last Mercy/.test(l));
    check(life === 40 ? 'at 40: not cast' : 'at 12: cast', life === 40 ? !cast : cast, log.filter(l => /Oketra|life/.test(l)));
  }
});

console.log('"Squirrellink (Damage dealt by this creature also causes you to create that many …)": a trigger of its own damage (a832 game 28: Earl of Squirrel, a "damage trigger not read" gap)');
row('Earl of Squirrel', () => {
  const H = table(['Earl of Squirrel', 'Forest x8']);
  H.put('me:Earl of Squirrel');
  H.turn('me', { attack: [['me:Earl of Squirrel', 'op']] });
  const sq = H.G('me').bf.filter(o => o.isToken && /Squirrel/.test(o.def.name));
  check('4 combat damage: four Squirrel tokens (2/2 beside the Earl), no gap', H.G('op').you.life === 36 && sq.length === 4 && sq.every(o => H.G('me').chars(o).power === 2) && !H.skips().length, [H.life(), H.bf('me'), H.skips()]);
});

console.log('"Return up to one target Vampire card … to the battlefield with a finality counter on it": the counter is the return\'s, not a second target (Queen\'s Bay Paladin: the counter landed on a Vampire already on the battlefield)');
row("Queen's Bay Paladin", () => {
  for (const inGy of [false, true]) {
    const H = table(['Grizzly Bears', "Queen's Bay Paladin", 'Voldaren Epicure', 'Swamp x30'], ['Voldaren Epicure', 'Plains x8']); const g = H.G('me');
    H.put('me:Voldaren Epicure', inGy ? 'graveyard' : 'battlefield'); H.put('op:Voldaren Epicure');
    H.cast("me:Queen's Bay Paladin", { pool: ['B', 'B', 'B', 'B', 'B'] }); H.settle();
    const fin = H.t.games.flatMap(x => x.bf.filter(o => o.counters && o.counters.finality).map(o => x.name + ':' + o.def.name + ':' + o.counters.finality));
    check(inGy ? 'Epicure in the graveyard: it returns with one finality counter, nothing else gets one' : 'no Vampire card in the graveyard: no finality counter anywhere', inGy ? fin.length === 1 && fin[0] === 'me:Voldaren Epicure:1' : fin.length === 0, [fin, H.log(/Paladin|target|return/, 6)]);
  }
});

console.log('A cast trigger the cast reader files under another event ("whenever a spell or ability you control counters a spell") is not weighed as set off by our cast (a834 game 67: Lullmage Mentor, 12 "filter" gaps)');
row('Lullmage Mentor', () => {
  const { H, log } = turn(['Lullmage Mentor', 'Hill Giant', 'Island x20', 'Mountain x10'], ['Underworld Dreams', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Island', 2); H.put('me:Lullmage Mentor'); H.put('me:Hill Giant', 'hand'); g.you.life = 3; H.put('op:Underworld Dreams'); });
  check('at 3 life under Underworld Dreams: Hill Giant cast, no gap', log.some(l => /cast Hill Giant/.test(l)) && !H.skips().length, [log, H.skips()]);
});

console.log('"As an additional cost, pay X life" counts the life its mana payment costs (a834 game 30: Toxic Deluge cast at 10 life paid with Ancient Tomb\'s 2 damage, then X = 0: "9 creatures get +0/+0")');
row('Toxic Deluge', () => {
  for (const life of [10, 20]) {
    const { log } = turn(['Toxic Deluge', 'Ancient Tomb', 'Swamp x20'], ['Llanowar Elves', 'Hill Giant x3', 'Craw Wurm', 'Plains x8'], (H, g) => {
      H.put('me:Ancient Tomb'); H.put('me:Swamp'); H.put('me:Toxic Deluge', 'hand'); g.you.life = life;
      H.put('op:Llanowar Elves'); puts(H, 'op', 'Hill Giant', 3); H.put('op:Craw Wurm');
      g.you.library.filter(o => o.def.name !== 'Swamp').forEach(o => g.move(o, 'exile')); });
    const cast = log.find(l => /cast Toxic Deluge/.test(l)), paid = log.find(l => /pays \d+ life/.test(l)) || '';
    check(life === 10 ? 'at 10 life, 2 of it to Ancient Tomb: held' : 'at 20 life: cast, X paid', life === 10 ? !cast : !!cast && /pays [1-9]\d* life/.test(paid), log.filter(l => /Deluge|pays|life|damage/.test(l)));
  }
});

console.log('"… with exactly one word in its name" counts the name\'s words (a836 game 42: Very Cryptic Command, a "filter" gap)');
row('Very Cryptic Command', () => {
  const H = table(['Very Cryptic Command', 'Island x10'], ['Hill Giant', 'Plains x8']);
  const p = H.put('op:Plains'), hg = H.put('op:Hill Giant');
  H.aimPlayer = null; H.cast('me:Very Cryptic Command', { modes: [1, 2], aim: 'player:op' });
  check('op\'s Plains tapped, Hill Giant untouched, no gap', p.tapped && !hg.tapped && !H.skips().length, [p.tapped, hg.tapped, H.skips(), H.log(/Cryptic|tap/, 6)]);
});

console.log('"Choose any number of target creatures. Double the number of +1/+1 counters on each of them" counts only our counters (a836 game 7: Solidarity of Heroes cast with counters only on an opponent\'s creatures, nothing targeted)');
row('Solidarity of Heroes', () => {
  for (const ours of [false, true]) {
    const { H, log } = turn(['Solidarity of Heroes', 'Hill Giant', 'Forest x20'], ['Craw Wurm', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 4); const hg = H.put('me:Hill Giant'); if (ours) hg.counters = Object.assign({}, hg.counters, { '+1/+1': 2 });
      const w = H.put('op:Craw Wurm'); w.counters = Object.assign({}, w.counters, { '+1/+1': 2 }); H.put('me:Solidarity of Heroes', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const cast = log.some(l => /cast Solidarity of Heroes/.test(l));
    check(ours ? 'Hill Giant with two counters: cast on it, four' : 'counters only on op\'s Craw Wurm: held', ours ? cast && H.ctr('me:Hill Giant') === 4 && H.ctr('op:Craw Wurm') === 2 : !cast, [log.filter(l => /Solidarity|target|counter/.test(l)), H.ctr('me:Hill Giant'), H.ctr('op:Craw Wurm')]);
  }
});

console.log('A cast trigger\'s subject words the cast reader reads ("whenever you cast a modal spell") are weighed by it, not the filter (a411 game 31: Riku of Many Paths, a "filter" gap)');
row('Riku of Many Paths', () => {
  const { H, log } = turn(['Riku of Many Paths', 'Hill Giant', 'Island x20', 'Mountain x10'], ['Underworld Dreams', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 3); puts(H, 'me', 'Island', 2); H.put('me:Riku of Many Paths'); H.put('me:Hill Giant', 'hand'); g.you.life = 3; H.put('op:Underworld Dreams'); });
  check('at 3 life under Underworld Dreams: Hill Giant cast, no gap', log.some(l => /cast Hill Giant/.test(l)) && !H.skips().length, [log, H.skips()]);
});

console.log('A defeated Siege whose back face a rule forbids casting (Arcane Laboratory, the Siege already the turn\'s spell) stays in exile with no gap (a411 game 2: Invasion of Theros)');
row('Invasion of Theros', () => {
  const H = table(['Invasion of Theros // Ephara, Ever-Sheltering', 'Arcane Laboratory', 'Plains x10']); const g = H.G('me');
  H.put('me:Arcane Laboratory'); H.t.active = g; g.phase = 'main1';
  H.cast('me:Invasion of Theros', { keepTurn: true });
  const o = H.ref('me:Invasion of Theros').o; o.counters.defense = 0; g.siegeTrigger(o); H.settle();
  check('exiled, Ephara not cast, a note and no gap', H.z('me', 'exile').some(n => /Invasion of Theros/.test(n)) && !H.bf('me').some(n => /Ephara/.test(n)) && H.log(/can't be cast: Arcane Laboratory/, 3).length > 0 && !H.skips().length, [H.bf('me'), H.skips()]);
});

console.log('"Gain control of target creature if its toughness is 2 or less" aims at one that fits (a838 game 13: Welcome to the Fold cast at Mycoloth, "control does not change")');
row('Welcome to the Fold', () => {
  const H = table(['Welcome to the Fold', 'Island x10'], ['Craw Wurm', 'Llanowar Elves', 'Plains x8']);
  const w = H.put('op:Craw Wurm'); w.counters = Object.assign({}, w.counters, { '+1/+1': 6 }); H.put('op:Llanowar Elves');
  H.cast('me:Welcome to the Fold');
  check('Llanowar Elves taken, Craw Wurm left', H.bf('me').includes('Llanowar Elves') && H.bf('op').some(n => /Craw Wurm/.test(n)), [H.bf('me'), H.log(/Welcome|control|target/, 5)]);
});

console.log('A card "exiled with" our permanent and cast from another player\'s exile is cast once, its stand-in in our exile gone with it (a842 game 32: Jeleva cast an opponent\'s Extract from Darkness on two attacks; the card then in its owner\'s graveyard twice, a delve gap)');
row("Jeleva, Nephalia's Scourge", () => {
  const H = mk({ me: ['Plains x20'], op: ['Extract from Darkness', 'Hill Giant', 'Plains x20'], op2: ["Jeleva, Nephalia's Scourge", 'Island x10', 'Swamp x10', 'Mountain x10'] }, { ai: true, cards }); const g = H.G('op2'), op = H.G('op');
  const ex = H.find('op:Extract from Darkness'); op.you.library = [ex].concat(op.you.library.filter(o => o !== ex));
  H.put('op:Hill Giant', 'graveyard');
  H.cast("op2:Jeleva, Nephalia's Scourge", { pool: ['U', 'B', 'R', 'C'] }); H.ref("op2:Jeleva, Nephalia's Scourge").o.sick = false;
  g.syncExiledWith();
  for (let i = 0; i < 2; i++) { H.turn('op2', { attack: [["op2:Jeleva, Nephalia's Scourge", 'op']] }); g.syncExiledWith(); }
  const n = z => H.t.games.reduce((k, h) => k + h.you[z].filter(o => o.def.name === 'Extract from Darkness').length, 0);
  check('cast once: in op\'s graveyard once, in no exile', H.log(/cast Extract from Darkness/, 9).length === 1 && op.you.graveyard.filter(o => o.def.name === 'Extract from Darkness').length === 1 && n('exile') === 0, [H.log(/cast Extract/, 9), n('graveyard'), n('exile')]);
});

console.log('A destroy that checks the mana value as it resolves is not aimed at one over the cap (a842 game 98: Fatal Push cast at an end step at Oracle of Mul Daya, mana value 4, no revolt; nothing destroyed)');
row('Fatal Push', () => {
  for (const foe of ['Oracle of Mul Daya', 'Hermit Druid']) {
    const H = table(['Fatal Push', 'Swamp x20'], ['Plains x8'], [foe, 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    puts(H, 'me', 'Swamp', 3); H.put('me:Fatal Push', 'hand'); H.put('op2:' + foe);
    H.turn('op2', {});
    const cast = H.log(/cast Fatal Push/, 9).length > 0;
    if (foe === 'Hermit Druid') check('Hermit Druid (mana value 2): pushed', cast && !H.bf('op2').includes(foe), H.log(/./, 20));
    else check('Oracle of Mul Daya (mana value 4, no revolt): Fatal Push kept in hand', !cast && H.bf('op2').includes(foe), H.log(/./, 20));
  }
});

console.log('A land given up as an additional cost of a spell after the mana is paid is a tapped one (a836 game 44: Harrow under Leonin Arbiter sacrificed an untapped Guildgate, then "can\'t search")');
row('Harrow', () => {
  const { H, g, log } = turn(['Harrow', 'Selesnya Guildgate', 'Forest x20', 'Plains x5', 'Island x5'], ['Leonin Arbiter', 'Plains x8'], (H, g) => {
    H.put('me:Selesnya Guildgate'); H.put('me:Plains'); H.put('me:Island'); H.put('me:Forest'); H.put('me:Harrow', 'hand'); H.put('op:Leonin Arbiter');
    g.you.library.filter(o => o.def.name !== 'Forest').forEach(o => g.move(o, 'exile')); });
  check('five lands: Harrow paid, {2} paid to ignore the Arbiter, two Forests found', log.some(l => /pays \{2\} to ignore Leonin Arbiter/.test(l)) && !log.some(l => /can't search/.test(l)) && g.bf.filter(o => o.def.isLand).length === 6, log.filter(l => /Harrow|sacrifice|search|Arbiter/.test(l)));
});

console.log('"Destroy any number of target planeswalkers" with none on any battlefield is not cast (a842 game 40: The Elderspell cast after a Wrath, "no planeswalker of yours to choose", nothing destroyed)');
row('The Elderspell', () => {
  for (const pw of [false, true]) {
    const { H, log } = turn(['The Elderspell', 'Swamp x20'], ['Liliana Vess', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); H.put('me:The Elderspell', 'hand'); if (pw) H.put('op:Liliana Vess');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const cast = log.some(l => /cast The Elderspell/.test(l));
    if (pw) check("op's Liliana Vess out: cast, Liliana destroyed", cast && !H.bf('op').includes('Liliana Vess'), log);
    else check('no planeswalker anywhere: kept in hand', !cast, log);
  }
});

console.log('"Draw cards equal to the sacrificed creature\'s power" is not cast giving up a creature with no power (a846 game 22: Life\'s Legacy sacrificed Birds of Paradise, 0/1, and drew nothing)');
row("Life's Legacy", () => {
  for (const big of [false, true]) {
    const { g, log } = turn(["Life's Legacy", 'Birds of Paradise', 'Hill Giant x2', 'Forest x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 2); H.put('me:Birds of Paradise'); const cmd = H.put('me:Hill Giant'); cmd.isCommander = true; if (big) H.put('me:Hill Giant'); H.put("me:Life's Legacy", 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const cast = log.some(l => /cast Life's Legacy/.test(l));
    if (big) check('with a second Hill Giant: cast, that Giant given up, three cards', cast && log.some(l => /sacrifice Hill Giant/.test(l)) && g.bf.some(o => o.isCommander) && g.you.hand.length >= 3, [log, g.you.hand.length]);
    else check('only Birds of Paradise (0 power) and the commander: kept in hand', !cast, log);
  }
});

console.log('"Choose target land. Create three tokens that are copies of it, except …": "it" is that target (a846 game 21: Rebuild the City cast for 6, "nothing to copy")');
row('Rebuild the City', () => {
  const H = table(['Rebuild the City', 'Forest x20'], ['Plains x8']); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Rebuild the City', 'hand');
  H.cast('me:Rebuild the City', { pool: ['B', 'R', 'G', 'C', 'C', 'C'] });
  const ts = g.bf.filter(o => o.isToken);
  check('three 3/3 land creature copies with vigilance and menace', ts.length === 3 && ts.every(o => g.isCreature(o) && o.def.isLand && g.chars(o).power === 3 && g.chars(o).toughness === 3 && g.hasKw(o, 'vigilance') && g.hasKw(o, 'menace')), [H.log(/./, 6), H.bf('me')]);
});

console.log('"This ability costs {1} less to activate for each +1/+1 counter on the creature it targets" counts the target\'s counters (a850: Warrior\'s Blades, "ability cost reduction not read")');
row("Warrior's Blades", () => {
  const H = table(["Warrior's Blades", 'Hill Giant', 'Plains x20'], ['Plains x8']); const g = H.G('me');
  H.put('me:Plains'); const wb = H.put("me:Warrior's Blades"); const hg = H.put('me:Hill Giant'); hg.counters = Object.assign({}, hg.counters, { '+1/+1': 2 });
  const eq = (wb.def.activated || []).find(r => /^equip/i.test(String((r.a || r).text || '')));
  const info = eq && g.activatable(wb, eq);
  check('equip at Hill Giant with two +1/+1 counters: {1}, no gap', !!info && info.cost.generic === 1 && !H.skips().length, [info && info.cost, H.skips()]);
});

console.log('A tap another step does (Teferi, Who Slows the Sunset\'s "Tap the chosen permanents you don\'t control", its untap\'s) is not weighed on its own words (a846 game 23: "filter: chosen permanents you don\'t control" ×49)');
row('Teferi, Who Slows the Sunset', () => {
  const H = table(['Hill Giant', 'Island x20'], ['Teferi, Who Slows the Sunset', 'Hill Giant', 'Plains x8']); const op = H.G('op');
  H.put('me:Hill Giant'); H.put('op:Teferi, Who Slows the Sunset'); H.put('op:Hill Giant'); H.put('op:Plains');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') op.pilot[k] = real[k];
  H.turn('op', { main1: () => real.mainPhase(op) });
  check('no gap', !H.skips().length, H.skips());
});

console.log('A spell whose counters count none now and whose keyword is an attacker\'s, after our combat, is not cast (a854 game 35: Undercity Upheaval after the attack, no creature card in the graveyard: no counter, vigilance for nothing)');
row('Undercity Upheaval', () => {
  for (const gy of [0, 2]) {
    const H = table(['Undercity Upheaval', 'Grizzly Bears', 'Hill Giant x3', 'Forest x20'], ['Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    puts(H, 'me', 'Forest', 3); const b = H.put('me:Grizzly Bears'); b.sick = false; H.put('me:Undercity Upheaval', 'hand');
    for (let i = 0; i < gy; i++) H.put('me:Hill Giant', 'graveyard');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    H.turn('me', { main1: () => {}, main2: () => real.mainPhase(g) });
    const cast = H.log(/cast Undercity Upheaval/, 9).length > 0;
    if (gy) check('two creature cards in the graveyard: cast after combat, two counters on the Bears', cast && (b.counters || {})['+1/+1'] === 2, [H.log(/./, 9), b.counters]);
    else check('none: kept in hand', !cast, H.log(/./, 9));
  }
});

console.log('A cast trigger of the creature a spell\'s own sacrifice gives up is no payoff for it (a866 game 5: Infernal Plunge cast giving up Balmor, Battlemage Captain, about to attack, for {R}{R}{R} spent on nothing)');
row('Infernal Plunge', () => {
  const { H, log } = turn(['Infernal Plunge', 'Dualcaster Mage', 'Octopus Form', 'Balmor, Battlemage Captain', 'Island x10', 'Mountain x10'], ['Plains x8'], (H, g) => {
    const b = H.put('me:Balmor, Battlemage Captain'); b.sick = false; H.put('me:Mountain');
    for (const n of ['Infernal Plunge', 'Dualcaster Mage', 'Octopus Form']) H.put('me:' + n, 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
  check('Infernal Plunge kept, Balmor attacks', !log.some(l => /cast Infernal Plunge/.test(l)) && H.bf('me').some(n => /Balmor/.test(n)), log);
});

console.log('A ritual whose threshold line adds more mana instead is weighed as a ritual (a852 game 24: Cabal Ritual cast with nothing left in hand to spend it on)');
row('Cabal Ritual', () => {
  for (const [merchant, gy] of [[false, 7], [true, 4], [true, 7]]) {
    const { log } = turn(['Cabal Ritual', 'Gray Merchant of Asphodel', 'Swamp x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 1); H.put('me:Cabal Ritual', 'hand'); if (merchant) H.put('me:Gray Merchant of Asphodel', 'hand');
      for (let i = 0; i < gy; i++) H.put('me:Swamp', 'graveyard');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const rit = log.some(l => /cast Cabal Ritual/.test(l)), gm = log.some(l => /cast Gray Merchant/.test(l));
    if (!merchant) check('alone in hand: kept', !rit, log);
    else if (gy < 7) check('Gray Merchant (5) and no threshold, two lands: three mana is not enough, kept', !rit && !gm, log);
    else check('Gray Merchant and threshold: five mana, the Merchant cast', rit && gm, log);
  }
});

console.log('"You may put a creature card exiled this way onto the battlefield. It gains haste. Return it to your hand at the beginning of the next end step." puts one (a880 game 9: Anzrag\'s Rampage read as a permission to cast the exiled cards this turn)');
row("Anzrag's Rampage", () => {
  const H = table(["Anzrag's Rampage", 'Hill Giant x3', 'Mountain x20'], ['Arcane Signet x2', 'Sol Ring', 'Plains x8']); const g = H.G('me');
  g.you.library.filter(o => o.def.name === 'Hill Giant').forEach(o => { g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); });
  H.put('op:Sol Ring'); H.put('op:Arcane Signet'); H.put("me:Anzrag's Rampage", 'hand');
  H.cast("me:Anzrag's Rampage", { pool: ['R', 'R', 'C', 'C', 'C'] });
  const hg = g.bf.find(o => o.def.name === 'Hill Giant');
  check('two artifacts destroyed, two cards exiled, a Hill Giant put onto the battlefield with haste', !H.bf('op').length && !!hg && g.hasKw(hg, 'haste') && !H.log(/may cast Hill Giant/, 9).length, [H.log(/./, 9), H.bf('me')]);
  H.turn('me', {});
  check('back in hand at the next end step', !!hg && hg.zone === 'hand', hg && hg.zone);
});

console.log('A cast trigger that only adds mana is no payoff for a ritual (a888 game 30: Seething Song cast under Birgi, God of Storytelling with nothing it could buy)');
row('Seething Song', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Seething Song', 'Birgi, God of Storytelling // Harnfel, Horn of Bounty', 'Shivan Dragon', 'Mountain x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 3); H.put('me:Birgi, God of Storytelling // Harnfel, Horn of Bounty'); H.put('me:Seething Song', 'hand'); if (giant) H.put('me:Shivan Dragon', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const ss = log.some(l => /cast Seething Song/.test(l));
    if (!giant) check('alone in hand under Birgi: kept', !ss, log);
    else check('with Shivan Dragon: cast, so the Dragon is cast too', log.some(l => /cast Shivan Dragon/.test(l)), log);
  }
});

console.log('"Add {R} for each card in target opponent\'s hand" is not chosen for a spell whose X additional cost has nothing to pay it (a898 game 26: Jeska\'s Will made seven red mana for Soul Immolation, "blight X", with no creature to blight)');
row("Jeska's Will, Soul Immolation", () => {
  const H = table(["Jeska's Will", 'Soul Immolation', 'Mountain x20'], ['Plains x20']); const g = H.G('me');
  g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  const og = H.G('op'); for (let i = 0; i < 7; i++) og.move(og.you.library.find(x => x.zone === 'library'), 'hand');
  H.put('me:Soul Immolation', 'hand');
  check('Soul Immolation with no creature of ours: not worth casting', g.pilot.priority(g, H.find('me:Soul Immolation')) < 0, g.pilot.priority(g, H.find('me:Soul Immolation')));
  H.put("me:Jeska's Will", 'hand'); H.cast("me:Jeska's Will", { pool: ['R', 'C', 'C'] });
  check('the exile mode chosen, not seven red mana for nothing', H.log(/choosing mode 2 of 2/, 9).length > 0, H.log(/./, 9));
});

console.log('"Whenever you cast a spell while ~ is attacking" is no payoff for a ritual cast before combat (a898 game 1: Pyretic Ritual cast from flashback under Fire Lord Azula with nothing to buy)');
row('Pyretic Ritual, Fire Lord Azula', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Pyretic Ritual', 'Fire Lord Azula', 'Shivan Dragon', 'Mountain x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:Fire Lord Azula'); H.put('me:Pyretic Ritual', 'hand'); if (giant) H.put('me:Shivan Dragon', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const pr = log.some(l => /cast Pyretic Ritual/.test(l));
    if (!giant) check('alone in hand, Azula home: kept', !pr, log);
    else check('with Shivan Dragon: cast, and the Dragon too', pr && log.some(l => /cast Shivan Dragon/.test(l)), log);
  }
});

console.log('"Whenever a noncreature artifact is sacrificed or destroyed" is weighed as a ping when we sacrifice one, with no gap (a898 game 12: Jaws, Relentless Predator logged "filter: noncreature artifact sacrificed or destroyed" as the others paid with Wayfarer\'s Bauble and Treasures)');
row('Jaws, Relentless Predator', () => {
  const H = table(['Mind Stone', 'Ornithopter', 'Mountain x8'], ['Jaws, Relentless Predator', 'Plains x8']); const g = H.G('me');
  H.put('op:Jaws, Relentless Predator'); const ms = H.put('me:Mind Stone'), orn = H.put('me:Ornithopter');
  check('a noncreature artifact of ours sacrificed: 1 from Jaws; an artifact creature: none', g.sacPing(ms) === 1 && g.sacPing(orn) === 0, [g.sacPing(ms), g.sacPing(orn)]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('"Exile up to three target cards from a single graveyard" is not weighed as removal of permanents (a904 game 6: Decompose logged "filter: cards from a single graveyard" hundreds of times)');
row('Decompose', () => {
  const H = table(['Decompose', 'Swamp x8'], ['Hill Giant x3', 'Plains x8']); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('op:Hill Giant', 'graveyard');
  H.put('op:Plains'); H.put('me:Decompose', 'hand'); g.pilot.priority(g, H.find('me:Decompose'));
  check('weighed with an opponent\'s permanent out: no gaps', H.skips().length === 0, H.skips());
});

console.log('"Add {R} for each card in target opponent\'s hand" is chosen only for a card the red can pay with what is left (a906 game 13: Jeska\'s Will made six red for Mauhúr, Uruk-hai Captain, {B}{R}, with only Desolate Lighthouse left)');
row("Jeska's Will, Mauhúr", () => {
  for (const land of ['Desolate Lighthouse', 'Swamp']) {
    const H = table(["Jeska's Will", 'Mauhúr, Uruk-hai Captain', 'Mountain x20', land], ['Plains x20']); const g = H.G('me');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    const og = H.G('op'); for (let i = 0; i < 7; i++) og.move(og.you.library.find(x => x.zone === 'library'), 'hand');
    H.put('me:' + land); H.put('me:Mauhúr, Uruk-hai Captain', 'hand'); H.put("me:Jeska's Will", 'hand'); H.cast("me:Jeska's Will", { pool: ['R', 'C', 'C'] });
    if (land === 'Swamp') check('a Swamp left for its {B}: the red mana chosen', H.log(/choosing mode 1 of 2/, 9).length > 0, H.log(/./, 9));
    else check('only {C} left: the exile mode chosen', H.log(/choosing mode 2 of 2/, 9).length > 0, H.log(/./, 9));
  }
});

console.log('A bite that kills nothing makes no excess-damage tokens (a908 game 10: Windswift Slice cast with Llanowar Elves into Meren of Clan Nel Toth, 1 damage to a 3/4)');
row('Windswift Slice', () => {
  for (const big of [false, true]) {
    const H = table(['Windswift Slice', 'Llanowar Elves', 'Hill Giant', 'Forest x8'], ['Meren of Clan Nel Toth', 'Plains x8']); const g = H.G('me');
    H.put('me:' + (big ? 'Hill Giant' : 'Llanowar Elves')); H.put('op:Meren of Clan Nel Toth'); const w = H.put('me:Windswift Slice', 'hand');
    const p = g.pilot.priority(g, w);
    if (big) check('with a 3/3: still not worth it into a 3/4', p < 0, p);
    else check('Llanowar Elves into a 3/4: not worth casting', p < 0, p);
  }
  const H = table(['Windswift Slice', 'Craw Wurm', 'Forest x8'], ['Meren of Clan Nel Toth', 'Plains x8']); const g = H.G('me');
  H.put('me:Craw Wurm'); H.put('op:Meren of Clan Nel Toth'); const w = H.put('me:Windswift Slice', 'hand');
  check('a 6/4 kills it, with two tokens: worth casting', g.pilot.priority(g, w) > 0, g.pilot.priority(g, w));
});

console.log('A ritual is cast only for what the engine could cast once the ritual is paid, with its mana (a910 game 7: Dark Ritual paid with Overgrown Tomb, the only green source, with Legolas Greenleaf, {2}{G}, in hand: nothing cast after it)');
row('Dark Ritual, Overgrown Tomb', () => {
  const play = (hand, bf) => { const H = table(hand.concat(bf, ['Swamp x10'])); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of bf) H.put('me:' + n); for (const n of hand) H.put('me:' + n, 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    return H.log(/./, 99999).slice(n0); };
  { const log = play(['Dark Ritual', 'Cankerbloom', 'Legolas Greenleaf', 'Agent Frank Horrigan'], ['Overgrown Tomb', 'Sol Ring']);
    check('Tomb and Sol Ring: Legolas cast, no Dark Ritual', log.some(l => /cast Legolas Greenleaf/.test(l)) && !log.some(l => /cast Dark Ritual/.test(l)), log); }
  { const log = play(['Dark Ritual', 'Gray Merchant of Asphodel'], ['Swamp', 'Swamp', 'Swamp']);
    check('three Swamps and Gray Merchant: the ritual and the Merchant cast', log.some(l => /cast Dark Ritual/.test(l)) && log.some(l => /cast Gray Merchant/.test(l)), log); }
});

console.log('"Put each card exiled with this artifact into its owner\'s graveyard" counts the cards its own exile holds, with no gap (a413 game 37: Pinnacle Starcage logged "filter: each card exiled with this artifact" 84 times)');
row('Pinnacle Starcage', () => {
  const H = table(['Pinnacle Starcage', 'Plains x8'], ['Memnite x2', 'Hill Giant', 'Plains x8']); const g = H.G('me');
  H.put('op:Memnite'); H.put('op:Memnite'); H.put('op:Hill Giant'); const sc = H.put('me:Pinnacle Starcage'); H.settle();
  const op = H.G('op'), ex = op.you.exile.filter(o => o.def.name === 'Memnite').length;
  const ab = sc.def.activated[0];
  const e = (ab && ab.a ? ab.a.effects : [])[0]; const F = require('../engine2/sim/filter');
  const n = e ? F.quantity(g, e.n, { src: sc }, null) : null;
  check('both Memnites exiled, the Giant stays; the count reads 2', ex === 2 && n === 2, [ex, n, H.bf('op')]);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('"Target creature you control deals damage …" never aims at a creature of ours with shroud (a413 game 52: Chandra\'s Ignition aimed at Thanos, the Mad Titan under Lightning Greaves, and fizzled)');
row("Chandra's Ignition, Lightning Greaves", () => {
  const H = table(["Chandra's Ignition", 'Thanos, the Mad Titan', 'Hill Giant', 'Lightning Greaves', 'Mountain x8'], ['Memnite', 'Plains x8']); const g = H.G('me');
  const th = H.put('me:Thanos, the Mad Titan'); H.put('me:Hill Giant'); const lg = H.put('me:Lightning Greaves'); g.attach ? g.attach(lg, th) : (lg.attachedTo = th); H.settle();
  H.put('op:Memnite'); H.put("me:Chandra's Ignition", 'hand');
  H.cast("me:Chandra's Ignition", { pool: ['R', 'R', 'C', 'C', 'C'] });
  check('Thanos has shroud: Hill Giant deals the damage, nothing fizzles', g.hasKw(th, 'shroud') && H.log(/Hill Giant deals 3 damage/, 9).length > 0 && !H.log(/fizzles/, 9).length, H.log(/./, 9));
});

console.log('"Untap target creature. Until end of turn, it gains reach, hexproof, …" is protection, kept for an answer (a912 game 35: Legolas\'s Quick Reflexes cast on Noble Hierarch in a first main phase, nothing after it)');
row("Legolas's Quick Reflexes", () => {
  const H = table(["Legolas's Quick Reflexes", 'Noble Hierarch', 'Rafiq of the Many', 'Bear Umbra', 'Stoic Angel', 'Forest x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.put('me:Forest'); const nh = H.put('me:Noble Hierarch'), rf = H.put('me:Rafiq of the Many');
  for (const n of ["Legolas's Quick Reflexes", 'Bear Umbra', 'Stoic Angel']) H.put('me:' + n, 'hand');
  g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => { nh.tapped = true; rf.sick = true; g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0);
  check('Noble Hierarch tapped, nothing aimed at ours: not cast in our own turn', !log.some(l => /cast Legolas's Quick Reflexes/.test(l)), log);
});

console.log('"Tap target untapped creature you control. If you do, add {C} equal to its mana value" is a ritual (a914 game 12: Energy Tap tapped Nicol Bolas, the Ravager for four with nothing to spend it on)');
row('Energy Tap', () => {
  for (const dragon of [false, true]) {
    const { log } = turn(['Energy Tap', 'Hill Giant', 'Solemn Simulacrum', 'Island x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 2); H.put('me:Hill Giant'); H.put('me:Energy Tap', 'hand'); if (dragon) H.put('me:Solemn Simulacrum', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    if (!dragon) check('nothing else in hand: kept', !log.some(l => /cast Energy Tap/.test(l)), log);
    else check('Solemn Simulacrum in hand: Energy Tap on Hill Giant pays for it', log.some(l => /cast Energy Tap/.test(l)) && log.some(l => /cast Solemn Simulacrum/.test(l)), log);
  }
});

console.log('A bite mode with no creature of ours to deal the damage does nothing (a920 game 15: Compel Brutality cast on turn 3 with no creature, "the creature that would deal the damage is gone: no damage")');
row('Compel Brutality', () => {
  const H = table(['Compel Brutality', 'Forest x8'], ['Indebted Spirit', 'Plains x8']); const g = H.G('me');
  H.put('op:Indebted Spirit'); const c = H.put('me:Compel Brutality', 'hand');
  check('no creature or planeswalker of ours: not worth casting', g.pilot.priority(g, c) < 0, g.pilot.priority(g, c));
  const H2 = table(['Compel Brutality', 'Craw Wurm', 'Forest x8'], ['Indebted Spirit', 'Plains x8']); const g2 = H2.G('me');
  H2.put('me:Craw Wurm'); H2.put('op:Indebted Spirit'); const c2 = H2.put('me:Compel Brutality', 'hand');
  check('Craw Wurm to bite with: worth casting', g2.pilot.priority(g2, c2) > 0, g2.pilot.priority(g2, c2));
});

console.log('"Whenever you cast your second spell each turn" in the trigger\'s condition is no payoff for the first spell (a920 game 28: Mana Geyser cast under Shiko and Narset, Unified with nothing red to buy)');
row('Mana Geyser, Shiko and Narset', () => {
  const { log } = turn(['Mana Geyser', 'Shiko and Narset, Unified', 'Time Wipe', 'Mountain x20'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 4); H.put('me:Shiko and Narset, Unified'); H.put('me:Mana Geyser', 'hand'); H.put('me:Time Wipe', 'hand');
    const op = H.G('op'); for (let i = 0; i < 6; i++) { const l = H.put('op:Plains'); l.tapped = true; }
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
  check('Mana Geyser kept: its red buys nothing in hand', !log.some(l => /cast Mana Geyser/.test(l)), log);
});

console.log('"Target creature gets -X/-X, where X is the number of creature cards in your graveyard" with none there does nothing (a928 game 31: Necrotic Wound cast on turn 3 at our own Six, -0/-0)');
row('Necrotic Wound', () => {
  for (const n of [0, 3]) {
    const H = table(['Necrotic Wound', 'Six', 'Craw Wurm x3', 'Swamp x8'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
    H.put('me:Six'); H.put('op:Hill Giant'); for (let i = 0; i < n; i++) H.put('me:Craw Wurm', 'graveyard'); const w = H.put('me:Necrotic Wound', 'hand');
    const p = g.pilot.priority(g, w);
    if (!n) check('no creature card in our graveyard: not worth casting', p < 0, p);
    else check('three there: worth casting at the Hill Giant', p > 0, p);
  }
});

console.log('Lands given "Sacrifice this land: Add {B}." are a ritual: cast only for what the lands alone cannot pay (a934 game 17: Rain of Filth cast on turn 1 off the one Swamp, nothing bought)');
row('Rain of Filth', () => {
  for (const n of [1, 2]) {
    const H = table(['Rain of Filth', 'Necropotence', 'Shivan Dragon x3', 'Swamp x8']); const g = H.G('me');
    for (let i = 0; i < n; i++) H.put('me:Swamp'); const w = H.put('me:Rain of Filth', 'hand'); H.put('me:Necropotence', 'hand');
    const p = g.pilot.priority(g, w);
    if (n === 1) check('one Swamp: nothing it buys, not cast', p < 0, p);
    else check('two Swamps: buys Necropotence, cast', p > 0, p);
  }
});

console.log('At the permanent cap a trigger that only makes our tokens is not put on the stack (a936 game 32: some 290 Scute Swarms, each landfall 290 triggers making nothing, the game never ending)');
row('Scute Swarm', () => {
  for (const n of [10, 299]) {
    const H = table(['Scute Swarm', 'Memnite x300', 'Forest x8']); const g = H.G('me');
    H.put('me:Scute Swarm'); puts(H, 'me', 'Memnite', n); const f = H.put('me:Forest', 'hand'); const n0 = H.log(/./, 99999).length;
    g.playLand(f); H.settle();
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    if (n === 10) check('below the cap: it triggers and makes an Insect', log.some(s => /Scute Swarm triggers/.test(s)) && log.some(s => /create Insect/.test(s)), log);
    else check('at the cap: no trigger', !log.some(s => /Scute Swarm triggers|token not made/.test(s)), log);
  }
});

console.log('A karoo land whose bounce has no words of its own returns no target: doubled, the second returns another land (a936 game 32: Azorius Chancery / Selesnya Sanctuary under Ancient Greenwarden, the second trigger fizzled)');
row('Selesnya Sanctuary', () => {
  for (const L of ['Selesnya Sanctuary', 'Azorius Chancery']) {
    const H = table([L, 'Ancient Greenwarden', 'Forest x3', 'Plains x3']); const g = H.G('me');
    H.put('me:Ancient Greenwarden'); H.put('me:Forest'); H.put('me:Plains'); const f = H.put('me:' + L, 'hand'); const n0 = H.log(/./, 99999).length;
    g.playLand(f); H.settle();
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(L + ': both triggers return a land, Forest and Plains', !log.some(s => /fizzles/.test(s)) && !H.bf('me').some(x => /^(?:Forest|Plains)/.test(x)), [log, H.bf('me')]);
  }
});

console.log('A prepared ritual is cast only for what its mana buys (a938 game 6: Seething Song cast off a prepared Blazing Firesinger with nothing left in hand)');
row('Blazing Firesinger // Seething Song', () => {
  for (const h of [false, true]) {
    const { H, log } = turn(['Blazing Firesinger // Seething Song', 'Shivan Dragon x4', 'Mountain x12'], null, (H, g) => {
      puts(H, 'me', 'Mountain', h ? 4 : 3); const b = H.put('me:Blazing Firesinger // Seething Song'); b.prepared = true;
      if (h) H.put('me:Shivan Dragon', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    if (!h) check('nothing in hand: the prepared Seething Song is not cast', !log.some(s => /cast Seething Song/.test(s)), log);
    else check('Shivan Dragon in hand, four Mountains: Seething Song cast, then the Dragon', log.some(s => /cast Seething Song/.test(s)) && H.bf('me').some(x => /^Shivan Dragon/.test(x)), log);
  }
});

console.log('A spell that only makes a Treasure is not paid for by sacrificing a Treasure (a956 game 23: Strike It Rich flashed back on turn 2 paid with our one Treasure, a Treasure again)');
row('Strike It Rich', () => {
  for (const n of [2, 3]) {
    const { H, log } = turn(['Strike It Rich', 'Shivan Dragon x4', 'Mountain x12'], null, (H, g) => {
      puts(H, 'me', 'Mountain', n); H.put('me:Strike It Rich', 'graveyard');
      g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    if (n === 2) check('two Mountains and a Treasure: no flashback (it would spend the Treasure for one)', !log.some(s => /cast Strike It Rich/.test(s)), log);
    else check('three Mountains: flashed back off the lands, two Treasures', log.some(s => /cast Strike It Rich from flashback/.test(s)) && H.bf('me').filter(x => /^Treasure/.test(x)).length === 2, [log, H.bf('me')]);
  }
});

console.log('A return of up to three creature cards from our graveyard with none there, then counters on "each of them", does nothing (a960 game 14: Scout for Survivors cast with an empty graveyard)');
row('Scout for Survivors', () => {
  for (const n of [0, 1]) {
    const H = table(['Scout for Survivors', 'Savannah Lions', 'Plains x8']); const g = H.G('me');
    puts(H, 'me', 'Plains', 3); if (n) H.put('me:Savannah Lions', 'graveyard'); const w = H.put('me:Scout for Survivors', 'hand');
    const p = g.pilot.priority(g, w);
    if (!n) check('empty graveyard: not worth casting', p < 0, p); else check('Savannah Lions there: worth casting', p > 0, p);
  }
});

console.log('A doubled blink whose exile sits in a branch takes a second creature, not the one the first aims at (a966 game 12: Restoration Angel under Starfield Vocalist, both at Cloudblazer, Mulldrifter there)');
row('Restoration Angel', () => {
  const H = table(['Restoration Angel', 'Starfield Vocalist', 'Cloudblazer', 'Mulldrifter', 'Plains x8', 'Island x8']); const g = H.G('me');
  H.put('me:Starfield Vocalist'); H.put('me:Cloudblazer'); H.put('me:Mulldrifter'); puts(H, 'me', 'Plains', 4); H.put('me:Restoration Angel', 'hand');
  const n0 = H.log(/./, 99999).length; H.cast('me:Restoration Angel'); H.settle();
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('both triggers blink a creature, none fizzles', !log.some(s => /fizzles/.test(s)) && log.filter(s => /^\[1\] +exile /.test(s)).length === 2, log);
});

console.log('"Untap all creatures you control" counts no mana from a summoning-sick mana creature (a968 game 36: Vitalize cast beside two Elf Druids, one made that turn)');
row('Vitalize', () => {
  for (const sick of [true, false]) {
    const H = table(['Vitalize', 'Llanowar Elves x2', 'Craw Wurm x2', 'Forest x8']); const g = H.G('me');
    puts(H, 'me', 'Forest', 2); H.put('me:Llanowar Elves'); const e2 = H.put('me:Llanowar Elves'); if (sick) e2.sick = true;
    H.put('me:Craw Wurm', 'hand'); const w = H.put('me:Vitalize', 'hand');
    const p = g.pilot.priority(g, w);
    if (sick) check('one Elf sick: break-even, not cast', p < 0, p); else check('two Elves able to tap: nets one, cast', p > 0, p);
  }
});

console.log('"Exile the top three cards of your library. You may play them this turn." is no cast with no mana left after it and the land play spent (a980 game 16: Jeska\'s Will on turn 3 with all three lands, nothing exiled playable)');
row("Jeska's Will, no mana left", () => {
  for (const n of [3, 5]) {
    const H = table(["Jeska's Will", 'Shivan Dragon x6', 'Mountain x12']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Mountain', n); H.put("me:Jeska's Will", 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.landsPlayed = g.landPlays(); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    if (n === 3) check('three Mountains, land played: held', !log.some(s => /cast Jeska's Will/.test(s)), log);
    else check('five Mountains: two left after it, cast', log.some(s => /cast Jeska's Will/.test(s)), log);
  }
});

console.log('"Creatures target player controls get +0/+1" is held with no creature of ours (a982 game 17: Shields of Velis Vel cast on turn 2, only an opponent\'s Guide of Souls out)');
row('Shields of Velis Vel', () => {
  for (const mine of [false, true]) {
    const H = table(['Shields of Velis Vel', 'Savannah Lions', 'Plains x8'], ['Savannah Lions', 'Plains x8']); const g = H.G('me');
    puts(H, 'me', 'Plains', 2); H.put('op:Savannah Lions'); if (mine) H.put('me:Savannah Lions'); const w = H.put('me:Shields of Velis Vel', 'hand');
    const p = g.pilot.priority(g, w);
    if (!mine) check('only an opponent\'s creature: held', p < 0, p); else check('a creature of ours: worth casting', p > 0, p);
  }
});

console.log('"Choose a land of each basic land type, then destroy those lands": no target, an opponent\'s land of each type first, ours only where no other has it (a992: Sundering Titan, "destroy not read")');
row('Sundering Titan', () => {
  const H = table(['Sundering Titan', 'Mountain x3', 'Plains x8'], ['Island x3', 'Forest x2', 'Plains x8'], ['Swamp x2', 'Plains x8']); const g = H.G('me');
  H.put('me:Mountain'); H.put('op:Island'); H.put('op:Forest'); H.put('op2:Swamp'); H.put('op:Plains'); H.put('me:Plains');
  const t = H.put('me:Sundering Titan', 'hand'); const n0 = H.log(/./, 99999).length; g.move(t, 'battlefield'); H.settle();
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('their Island, Forest, Swamp and Plains and our only Mountain destroyed, our Plains kept, no gap', !H.bf('op').length && !H.bf('op2').length && H.bf('me').includes('Plains') && !H.bf('me').includes('Mountain') && !H.skips().length, [log, H.bf('me'), H.skips()]);
});

console.log('"Once each turn, you may pay {0} rather than pay the mana cost for a spell … with mana value X or less": costing a card asks the pilot of the rest of the hand once, not of every ordering of it (a994 game 3: As Foretold beside a full hand, the game never finished)');
row('As Foretold', () => {
  const H = table(['As Foretold', 'Divination', 'Think Twice', 'Preordain', 'Opt', 'Impulse', 'Brainstorm', 'Dissolve', 'Island x12'], ['Plains x8'], ['Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Island', 4); const af = H.put('me:As Foretold'); af.counters = Object.assign(af.counters || {}, { time: 3 });
  const hand = ['Divination', 'Think Twice', 'Preordain', 'Opt', 'Impulse', 'Brainstorm', 'Dissolve'].map(n => H.put('me:' + n, 'hand'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  let asks = 0; const wc = g.pilot.wouldCast; g.pilot.wouldCast = function (...a) { asks++; return wc.apply(this, a); };
  g.table.active = g; g.phase = 'main1';
  const t0 = Date.now(); const c = g.spellCost(hand[0]); const ms = Date.now() - t0;
  check('Divination costed with a bounded number of asks, quickly', asks < 200 && ms < 5000, [asks, ms]);
  check('the largest castable spell still costs {0} under As Foretold', c && c.generic === 0 && !(c.pips || []).length, c);
});

console.log('"Return up to two target creature cards from your graveyard to your hand. You gain 2 life." with no creature card there: the 2 life alone is not worth the card, the Treasure or the ritual (a994 game 30: Pull from the Grave cast off a Treasure and Dark Ritual)');
row('Pull from the Grave', () => {
  for (const gy of [false, true]) {
    const { H, log } = turn(['Pull from the Grave', 'Dark Ritual', 'Prosperous Innkeeper', 'Forest x12'], null, (H, g) => {
      H.put('me:Forest'); H.put('me:Forest'); H.put('me:Pull from the Grave', 'hand'); H.put('me:Dark Ritual', 'hand');
      g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Treasure', types: 'Artifact — Treasure', predefined: true }));
      if (gy) H.put('me:Prosperous Innkeeper', 'graveyard');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Pull from the Grave/.test(s));
    if (!gy) check('no creature card in our graveyard: Pull from the Grave, the Treasure and Dark Ritual kept', !cast && !log.some(s => /sacrifice Treasure|cast Dark Ritual/.test(s)), log);
    else check('Prosperous Innkeeper in our graveyard: Pull from the Grave cast, the Innkeeper back in hand', cast && H.G('me').you.hand.some(o => o.def.name === 'Prosperous Innkeeper'), log);
  }
});

console.log('"You may cast target instant or sorcery card from your graveyard" offering a ritual: cast only with something to spend its mana on (a1004 game 30: Emet-Selch of the Third Seat cast Dark Ritual in another player\'s draw step, the mana lost, the card exiled)');
row('Emet-Selch of the Third Seat', () => {
  for (const ours of [false, true]) {
    const H = table(['Emet-Selch of the Third Seat', 'Dark Ritual', 'Hill Giant', 'Swamp x10', 'Mountain x3']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Swamp'); H.put('me:Mountain'); H.put('me:Emet-Selch of the Third Seat'); const dr = H.put('me:Dark Ritual', 'graveyard');
    if (ours) H.put('me:Hill Giant', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    if (!ours) H.turn('op', { main1: () => { H.G('op').loseLife(1); H.settle(); } });
    else H.turn('me', { main1: () => { H.G('op').loseLife(1); H.settle(); real.mainPhase(g); } });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    if (!ours) check('another player\'s turn: Dark Ritual not cast, still in our graveyard', !log.some(s => /cast Dark Ritual/.test(s)) && dr.zone === 'graveyard', log);
    else check('our main phase with Hill Giant in hand: Dark Ritual cast, then Hill Giant', log.some(s => /cast Dark Ritual/.test(s)) && log.some(s => /cast Hill Giant/.test(s)), log);
  }
});

console.log('Answering an opponent\'s trigger with a sacrifice outlet: only its kill steps are asked of our creatures (a1016 game 31: Trostani Discordant\'s "each player gains control of all creatures they own" recorded a filter gap)');
row('Trostani Discordant', () => {
  const H = table(['Viscera Seer', 'Grizzly Bears', 'Swamp x10'], ['Trostani Discordant', 'Plains x20']); const g = H.G('me');
  H.put('me:Viscera Seer'); H.put('me:Grizzly Bears'); H.put('op:Trostani Discordant');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('op', { main1: () => {}, main2: () => {} });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('its end step trigger resolves with no gap, our creatures kept', log.some(s => /Trostani Discordant triggers \(end_step\)/.test(s)) && !H.skips().length && H.bf('me').includes('Grizzly Bears'), [log, H.skips()]);
});

console.log('"Regenerate target artifact creature": the artifact word checked on the card\'s types, no crash (a1018 game 32: Jhoira\'s Toolbox blocked, its regeneration crashed the game)');
row("Jhoira's Toolbox", () => {
  const H = table(["Jhoira's Toolbox", 'Ornithopter', 'Grizzly Bears', 'Swamp x10']); const g = H.G('me');
  H.put('me:Swamp'); H.put('me:Swamp'); H.put("me:Jhoira's Toolbox"); H.put('me:Ornithopter'); H.put('me:Grizzly Bears');
  let err = null; try { H.activate("me:Jhoira's Toolbox", 0); } catch (e) { err = e.message; }
  const log = H.log(/Toolbox|regenerat/i, 6);
  check('activated with no crash: a regeneration shield on an artifact creature, not the Bears', !err && log.some(s => /regeneration shield on (?:Jhoira's Toolbox|Ornithopter)/.test(s)) && !log.some(s => /Grizzly Bears/.test(s)) && !H.skips().length, [err, log, H.skips()]);
});

console.log('"Whenever you cast a spell during combat, …" is no payoff for a ritual cast in a main phase (a415 game 16: Pyretic Ritual cast beside Zuko, Firebending Master with nothing to buy)');
row('Zuko, Firebending Master', () => {
  const { log } = turn(['Pyretic Ritual', 'Zuko, Firebending Master', 'Reckless Blaze', 'Mountain x10', 'Swamp x3'], null, (H, g) => {
    H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:Zuko, Firebending Master'); H.put('me:Pyretic Ritual', 'hand'); H.put('me:Swamp', 'hand'); H.put('me:Reckless Blaze', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('Pyretic Ritual kept in the main phase', !log.some(s => /cast Pyretic Ritual/.test(s)), log);
});

console.log('"Exile all attacking creatures target player controls": aimed at the player whose creatures attack, the player words no filter gap (a1026 game 32: Settle the Wreckage)');
row('Settle the Wreckage', () => {
  const H = table(['Settle the Wreckage', 'Plains x10'], ['Hill Giant', 'Grizzly Bears', 'Plains x20'], ['Serra Angel', 'Plains x8']);
  H.put('op:Hill Giant'); H.put('op:Grizzly Bears'); H.put('op2:Serra Angel').attacking = true;
  H.cast('me:Settle the Wreckage', { keepTurn: true });
  check('op2\'s attacking Serra Angel exiled, op\'s creatures kept, no gap', !H.bf('op2').includes('Serra Angel') && H.bf('op').includes('Hill Giant') && !H.skips().length, [H.log(/Settle|exile|search/, 5), H.skips()]);
});

console.log('"Add seven {R}. You can cast only one more spell this turn." is a ritual: not cast with nothing to buy (a1030 game 7: Irencrag Feat cast off a Treasure with an empty hand)');
row('Irencrag Feat', () => {
  for (const buy of [false, true]) {
    const { log } = turn(['Irencrag Feat', 'Shivan Dragon', 'Mountain x12'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 4); H.put('me:Irencrag Feat', 'hand'); if (buy) H.put('me:Shivan Dragon', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    if (!buy) check('nothing else in hand: Irencrag Feat kept', !log.some(s => /cast Irencrag Feat/.test(s)), log);
    else check('Shivan Dragon in hand: Irencrag Feat cast, then Shivan Dragon', log.some(s => /cast Irencrag Feat/.test(s)) && log.some(s => /cast Shivan Dragon/.test(s)), log);
  }
});

console.log('A ritual is not cast for another ritual (a1034 game 21: Dark Ritual cast on turn 1 with Cabal Ritual, Manglehorn and Cyclonic Rift in hand, nothing cast)');
row('Dark Ritual for Cabal Ritual', () => {
  const { log } = turn(['Dark Ritual', 'Cabal Ritual', 'Manglehorn', 'Cyclonic Rift', 'Swamp x12'], null, (H, g) => {
    for (const n of ['Dark Ritual', 'Cabal Ritual', 'Manglehorn', 'Cyclonic Rift', 'Swamp']) H.put('me:' + n, 'hand');
    g.you.library.filter(o => o.def.name !== 'Swamp').forEach(o => g.move(o, 'exile'));
  });
  check('Swamp played, no ritual cast', log.some(s => /play Swamp/.test(s)) && !log.some(s => /cast (?:Dark|Cabal) Ritual/.test(s)), log);
});

console.log('"Once each turn, you may pay {0} rather than pay the mana cost for a colorless spell you cast from your hand": costing a card asks the pilot of the hand once, not of every ordering of it (a1040 game 30: Darksteel Monolith beside a hand of artifacts, the game never finished)');
row('Darksteel Monolith', () => {
  const H = table(['Darksteel Monolith', "Kozilek's Command", 'It That Heralds the End', 'Heroic Intervention', 'Wastes x12'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Wastes', 5); H.put('me:Darksteel Monolith'); H.put('me:It That Heralds the End'); H.put('op:Grizzly Bears');
  const kc = H.put("me:Kozilek's Command", 'hand'); H.put('me:Heroic Intervention', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  let calls = 0, depth = 0, deep = 0; const mp = g.monolithPick; g.monolithPick = function (...a) { calls++; depth++; deep = Math.max(deep, depth); try { return mp.apply(this, a); } finally { depth--; } };
  g.table.active = g; g.phase = 'main1';
  const t0 = Date.now(); g.spellCost(kc); const ms = Date.now() - t0;
  check("Kozilek's Command costed with no nested re-ask of the pilot, quickly", deep <= 2 && ms < 5000, [calls, deep, ms]);
});

console.log('"Cast instant and sorcery spells from the top of your graveyard" reads the top card only, with no gap (a1068 game 2: Bösium Strip, gap "filter: from the top of your graveyard")');
row('Bösium Strip', () => {
  for (const top of ['Mountain', 'Lava Axe']) {
    const { H, log } = turn(['Bösium Strip', 'Lava Axe', 'Shock', 'Mountain x12'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 8); H.put('me:Bösium Strip');
      for (const n of (top === 'Lava Axe' ? ['Shock', 'Lava Axe'] : ['Shock', 'Mountain'])) H.put('me:' + n, 'graveyard');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(s => /activate Bösium Strip/.test(s));
    if (top === 'Lava Axe') check('Lava Axe on top: Bösium Strip activated, Lava Axe cast', act && log.some(s => /cast Lava Axe/.test(s)), log);
    else check('a land on top: Bösium Strip not activated', !act, log);
    check(`${top} on top: no gap`, !H.skips().length, H.skips());
  }
});

console.log('Exchanged text boxes: a legend\'s short name "Sharae" (of "Sharae of Numbing Depths") in the moved text names the creature that now has it (a1072 game 7: Exchange of Words on Yennett, Cryptic Sovereign and Sharae, gap "enters trigger not read: when sharae enters" at each land)');
row('Exchange of Words', () => {
  const H = table(['Exchange of Words', 'Yennett, Cryptic Sovereign', 'Island x12'], ['Sharae of Numbing Depths', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Island', 3); const y = H.put('me:Yennett, Cryptic Sovereign'); const sh = H.put('op:Sharae of Numbing Depths');
  H.put('me:Exchange of Words', 'hand'); H.cast('me:Exchange of Words', { pool: ['U', 'U', 'U'] }); H.settle();
  check('Yennett has the "When Yennett enters" text', /When Yennett enters/.test(y.def.text || '') && /When Sharae enters/.test(sh.def.text || '') === false, [y.def.text, sh.def.text, H.log(/Exchange|text box/, 5)]);
  H.put('me:Island'); H.settle();
  check('a land enters: no gap', !H.skips().length, H.skips());
});

console.log('A graveyard-return reading the pilot\'s estimate left unread is read again at resolution (a1072 game 7: Jeskai Infiltrator cast by the pilot, then its combat damage: gap "graveyard return not read: no return sentence | then manifest those cards", nothing manifested)');
row('Jeskai Infiltrator', () => {
  const { H, g, log } = turn(['Jeskai Infiltrator', 'Hill Giant', 'Island x12'], null, (H, g) => {
    puts(H, 'me', 'Island', 3); H.put('me:Jeskai Infiltrator', 'hand');
  });
  check('the pilot cast Jeskai Infiltrator', log.some(s => /cast Jeskai Infiltrator/.test(s)), log);
  const ji = g.bf.find(o => o.def.name === 'Jeskai Infiltrator'); if (ji) ji.sick = false;
  H.turn('me', { attack: [['me:Jeskai Infiltrator', 'op']] });
  const fd = g.bf.filter(c => c.faceDown);
  check('its combat damage: it and the top card manifested', fd.length === 2 && fd.includes(ji), [fd.map(c => c.def.name), ji && ji.zone, H.log(/Infiltrator|manifest|exile/, 6)]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A transformed double-faced card another player took leaves the battlefield as its front face (a1090 game 6: Sephiroth, One-Winged Angel stolen by Volatile Stormdrake and sacrificed: to the command zone as its back face, "no mana cost — never cast")');
row('Sephiroth, Fabled SOLDIER', () => {
  const H = table(['Sephiroth, Fabled SOLDIER', 'Swamp x12']); const g = H.G('me'), op = H.G('op');
  const s = H.put('me:Sephiroth, Fabled SOLDIER'); H.settle(); g.transform(s); H.settle();
  check('transformed: Sephiroth, One-Winged Angel', s.def.name === 'Sephiroth, One-Winged Angel', s.def.name);
  const n = op.takeControl(s, {}); H.settle();
  check('op controls it', !!n && op.bf.includes(n), !!n);
  op.move(n, 'graveyard'); H.settle();
  check('in my graveyard as Sephiroth, Fabled SOLDIER', s.zone === 'graveyard' && s.def.name === 'Sephiroth, Fabled SOLDIER' && g.you.graveyard.includes(s), [s.zone, s.def.name]);
});

console.log('"Exile up to one target card from an opponent\'s graveyard" triggers together aim at a card no other trigger of ours takes, else at none (a1106 game 19: thirteen Lord Skitter, Sewer King triggers at a graveyard of four cards, nine fizzled)');
row('Lord Skitter, Sewer King', () => {
  const H = table(['Lord Skitter, Sewer King', 'Swamp x12'], ['Shock', 'Lava Axe', 'Plains x8']); const g = H.G('me'), op = H.G('op');
  H.put('me:Lord Skitter, Sewer King'); H.put('op:Shock', 'graveyard'); H.put('op:Lava Axe', 'graveyard'); H.settle();
  const n0 = H.log(/./, 99999).length;
  for (let i = 0; i < 4; i++) g.createToken(require('../engine2/sim/cards').tokenDef({ name: 'Rat', types: 'Creature — Rat', pt: '1/1' }));
  H.settle(); const log = H.log(/./, 99999).slice(n0);
  check("both of op's graveyard cards exiled", !op.you.graveyard.some(o => /Shock|Lava Axe/.test(o.def.name)), [op.you.graveyard.map(o => o.def.name), log]);
  check('no trigger fizzles', !log.some(s => /fizzles/.test(s)), log);
});

console.log('Earthbend\'s "target land you control" is never a land with shroud (a1106 game 36: Toph, Earthbending Master\'s attack trigger aimed at a Forest wearing Lightning Greaves, and fizzled)');
row('Toph, Earthbending Master', () => {
  const H = table(['Toph, Earthbending Master', 'Forest x12']); const g = H.G('me');
  const t = H.put('me:Toph, Earthbending Master'); t.sick = false; const f = H.put('me:Forest'); f.mods = [{ kw: 'shroud', until: 'eot' }]; g.dirty();   // (as Lightning Greaves on the land creature gave it)
  const f2 = H.put('me:Forest'); H.settle();
  check('the one Forest has shroud', g.hasKw(f, 'shroud'), null);
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { attack: [['me:Toph, Earthbending Master', 'op']] });
  const log = H.log(/./, 99999).slice(n0);
  check('earthbend aims at the other Forest, no fizzle', !log.some(s => /fizzles/.test(s)) && log.some(s => /earthbend \d+: Forest/.test(s)) && g.isCreature(f2), log.filter(s => /Toph|earthbend|targeting|fizzle/.test(s)));
});

console.log('"1 plus the number of permanents named Food Fight you control" counts the permanents with that name (a1172 game 17: Food Fight\'s granted sacrifice ability on a Food, gap "damage amount: 1 plus the number of permanents named Food Fight you control")');
row('Food Fight', () => {
  const H = table(['Food Fight x2', 'Swamp x12']); const g = H.G('me'); const F = require('../engine2/sim/filter');
  const ff = H.put('me:Food Fight'); H.put('me:Food Fight'); H.settle();
  const q = F.quantity(g, { kind: 'variable', formula: '1 plus the number of permanents named Food Fight you control' }, { src: ff }, 0);
  check('two Food Fights: 3', q === 3, [q, H.skips()]);
  check('no gap', !H.skips().length, H.skips());
});

console.log('A copy of Stuffy Doll has no chosen player: its "deals that much damage to the chosen player" deals none, with no gap (a1206 game 8: Irma, Part-Time Mutant become a copy of Stuffy Doll, gap "damage: no player for \\"chosen\\" here")');
row('Irma, Part-Time Mutant', () => {
  const H = table(['Irma, Part-Time Mutant', 'Stuffy Doll', 'Island x12']); const g = H.G('me');
  H.put('me:Stuffy Doll'); const ir = H.put('me:Irma, Part-Time Mutant'); H.settle();
  H.turn('me', {});
  check('Irma is a copy of Stuffy Doll', /Stuffy Doll|Irma/.test(ir.def.name) && (ir.copyFx || ir.cloneOf), [ir.def.name, !!ir.copyFx, !!ir.cloneOf, H.log(/Irma|copy/, 4)]);
  const l0 = [H.G('op').you.life, H.G('op2').you.life, g.you.life];
  H.activate('me:Irma, Part-Time Mutant', 0); H.settle();
  check('no gap', !H.skips().length, [H.skips(), H.log(/Irma|damage|chosen/, 6)]);
  check('nobody lost life', H.G('op').you.life === l0[0] && H.G('op2').you.life === l0[1] && g.you.life === l0[2], [l0, H.G('op').you.life, H.G('op2').you.life, g.you.life]);
});

console.log('Two "target attacking … gains protection from creatures" triggers aim at two creatures, not one (a1212 game 6: two Seasoned Dungeoneer attack triggers at Terra, Herald of Hope, the second fizzled)');
row('Seasoned Dungeoneer', () => {
  const H = table(['Seasoned Dungeoneer x2', 'Plains x12']); const g = H.G('me');
  const a = H.put('me:Seasoned Dungeoneer'), b = H.put('me:Seasoned Dungeoneer'); a.sick = b.sick = false; H.settle();
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { attack: [['me:Seasoned Dungeoneer', 'op'], ['me:Seasoned Dungeoneer#2', 'op']] });
  const log = H.log(/./, 99999).slice(n0);
  check('both attack, both triggers resolve, two explores', !log.some(s => /fizzles/.test(s)) && log.filter(s => /explores/.test(s)).length === 2, log.filter(s => /Dungeoneer|fizzle|explore|attack/.test(s)));
});

console.log('"Target opponent loses that much life" passes over an opponent at 0 or less life who can\'t lose the game for it (a1280 game 31: Sanguine Bond + Exquisite Blood drained Cecil\'s player, kept alive by Phyrexian Unlife, to -179985; a draw by 104.4b)');
row('Sanguine Bond', () => {
  const H = table(['Sanguine Bond', 'Island x12'], ['Platinum Angel', 'Island x12']); const g = H.G('me');
  H.put('me:Sanguine Bond'); H.put('op:Platinum Angel'); H.settle();
  H.G('op').you.life = -5; const l2 = H.G('op2').you.life;
  g.gainLife(3, { src: g.bf.find(o => o.def.name === 'Sanguine Bond') }); H.settle();
  check('op2 lost 3, op stayed at -5', H.G('op2').you.life === l2 - 3 && H.G('op').you.life === -5, [H.G('op').you.life, l2, H.G('op2').you.life, H.log(/Sanguine|life/, 6)]);
});

console.log('Perplexing Chimera does not take a counterspell whose only target left is a spell of its controller\'s (a1382 game 22: Chimera took Mana Drain cast at Zedruu\'s own Fractured Identity and countered it for them)');
row('Perplexing Chimera', () => {
  const H = table(['Mana Drain', 'Island x12'], ['Perplexing Chimera', 'Divination', 'Island x12']);
  H.put('op:Perplexing Chimera'); H.settle();
  H.respondWith('me', 'Mana Drain');
  H.cast('op:Divination'); H.settle();
  check('the Chimera stays with op, Mana Drain stays ours', H.bf('op').includes('Perplexing Chimera') && !H.bf('me').includes('Perplexing Chimera') && H.log(/declines the exchange/, 2).length === 1, [H.bf('op'), H.bf('me'), H.log(/Chimera|Mana Drain|Divination|exchange|counter/, 8)]);
});

console.log('"Exile any number of other nonland permanents you control until ~ leaves" keeps the Aura whose leaving sacrifices ~ (a1114 game 6: Abdel Adrian, Gorion\'s Ward, returned by Necromancy, exiled Necromancy: sacrificed, returned, again, until the game was drawn)');
row("Abdel Adrian, Gorion's Ward", () => {
  const H = table(["Abdel Adrian, Gorion's Ward", 'Necromancy', 'Swamp x12']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const ab = H.put("me:Abdel Adrian, Gorion's Ward", 'graveyard'); const nc = H.put('me:Necromancy', 'hand');
  g.table.active = g; g.phase = 'main1';
  H.cast('me:Necromancy', { pool: ['B', 'B', 'B', 'B'] }); H.settle();
  check('Abdel Adrian on the battlefield under Necromancy', ab.zone === 'battlefield' && nc.zone === 'battlefield' && nc.attachedTo === ab, [ab.zone, nc.zone, H.log(/Abdel|Necromancy|draw|loop/, 10)]);
  check('no loop', !H.log(/loop|draw/, 5).some(s => /loop/.test(s)), H.log(/loop/, 3));
});

console.log('The attack plan asks whether a blocker may block an attacker once per pair (a1390 game 23: Kobold tokens against a dozen attackers, each of Akroma, Angel of Fury\'s {R} pumps weighed the attack again for ~4 s, and the game never ended)');
row('Akroma, Angel of Fury', () => {
  let calls = 0;
  const { log } = turn(['Hill Giant x10', 'Mountain x20'], ['Ornithopter x12', 'Plains x8'], (H, g) => {
    for (let i = 0; i < 10; i++) { const o = H.put('me:Hill Giant'); o.sick = false; }
    for (let i = 0; i < 6; i++) H.put('op:Ornithopter'); H.G('op').you.life = 20;
    const T = g.table, cb = T.canBlock; T.canBlock = function () { calls++; return cb.apply(this, arguments); };
  });
  check('no more than twice the 60 blocker-attacker pairs asked', calls <= 120, [calls, log.filter(s => /attack/.test(s)).slice(0, 3)]);
});

console.log('Two "target opponent loses that much life" triggers from one life gain: the second passes over the opponent the first already takes to 0 (a1406 game 22: Sanguine Bond and Enduring Tenacity both at Sephiroth\'s player at 1 life, Tenacity fizzled)');
row('Enduring Tenacity', () => {
  const H = table(['Sanguine Bond', 'Enduring Tenacity', 'Island x12']); const g = H.G('me');
  H.put('me:Sanguine Bond'); H.put('me:Enduring Tenacity'); H.settle();
  H.G('op').you.life = 2; const l2 = H.G('op2').you.life;
  g.gainLife(3, { src: g.bf.find(o => o.def.name === 'Sanguine Bond') }); H.settle();
  check('one trigger takes op, the other op2; no fizzle', H.G('op').eliminated && H.G('op2').you.life === l2 - 3 && !H.log(/fizzles/, 5).length, [H.G('op').you.life, !!H.G('op').eliminated, l2, H.G('op2').you.life, H.log(/Sanguine|Tenacity|fizzle|life/, 8)]);
});

console.log('Two Angel of Serenity enters triggers ("exile up to three other target creatures from the battlefield and/or creature cards from graveyards") aim at creatures the other does not already take (a1412 game 27: Panharmonicon, both at the same three, the second fizzled)');
row('Angel of Serenity', () => {
  const H = table(['Angel of Serenity', 'Panharmonicon', 'Plains x8'], ['Hill Giant', 'Craw Wurm', 'Plains x8'], ['Hill Giant', 'Craw Wurm', 'Plains x8']);
  H.put('me:Panharmonicon'); H.put('op:Hill Giant'); H.put('op:Craw Wurm'); H.put('op2:Hill Giant'); H.put('op2:Craw Wurm'); H.settle();
  H.cast('me:Angel of Serenity'); H.settle();
  check('all four exiled, no fizzle', !H.bf('op').length && !H.bf('op2').length && !H.log(/fizzles/, 5).length, [H.bf('op'), H.bf('op2'), H.log(/Angel|targeting|fizzle|exile/, 10)]);
});

console.log('Under "No more than one creature can attack each combat", a creature that must attack takes the one place: no other creature of ours is pumped for the attack (a1390 game 23: Akroma, Angel of Fury pumped {R} 171 times beside Silent Arbiter, then Jhoira, Weatherlight Corsair, goaded, attacked alone)');
row('Silent Arbiter', () => {
  const { H, log } = turn(['Shivan Dragon', 'Grizzly Bears', 'Mountain x20'], ['Silent Arbiter', 'Plains x8'], (H, g) => {
    for (let i = 0; i < 10; i++) H.put('me:Mountain');
    const d = H.put('me:Shivan Dragon'), b = H.put('me:Grizzly Bears'); d.sick = b.sick = false;
    H.put('op:Silent Arbiter'); g.goad(b, H.G('op'), true);
  });
  const pumps = log.filter(s => /activate Shivan Dragon/.test(s)).length;
  check('no pump of Shivan Dragon, the Bears attack', pumps === 0 && log.some(s => /attack with Grizzly Bears/.test(s)), [pumps, log.filter(s => /attack|Shivan|Arbiter/.test(s)).slice(0, 6)]);
});

console.log('Two "target opponent loses 1 life and you gain 1 life" triggers of two permanents at once: the second passes over the opponent the first already takes to 0 (a1472 game 32: Sephiroth, One-Winged Angel and its emblem both at Maralen\'s player at 1 life, one fizzled)');
row('Blood Artist', () => {
  const H = table(['Blood Artist x2', 'Grizzly Bears', 'Island x12']); const g = H.G('me');
  H.put('me:Blood Artist'); H.put('me:Blood Artist'); const b = H.put('me:Grizzly Bears'); H.settle();
  H.G('op').you.life = 1; const l2 = H.G('op2').you.life;
  g.destroy ? g.destroy(b) : g.move(b, 'graveyard'); H.settle();
  check('one drain takes op, the other op2; no fizzle', H.G('op').eliminated && H.G('op2').you.life === l2 - 1 && !H.log(/fizzles/, 5).length, [H.G('op').you.life, !!H.G('op').eliminated, l2, H.G('op2').you.life, H.log(/Blood Artist|fizzle|life|dies/, 8)]);
});

console.log('Chief Magistrate of Mercadia\'s upkeep: "Then if you\'re the monarch, for each creature token you control, create a token that\'s a copy of it" is read (a1482 game 7: gap "repeat_for_each: then if you\'re the monarch, …")');
row('Chief Magistrate of Mercadia', () => {
  const H = table(['Chief Magistrate of Mercadia', 'Plains x12']); const g = H.G('me');
  H.put('me:Chief Magistrate of Mercadia'); H.settle(); g.you.monarch = true;
  const toks = () => g.bf.filter(o => o.isToken && /Goblin/.test(o.def.name)).length;
  H.turn('me', {});
  check('no gap; two Goblins (one made, one copied)', !H.skips().some(s => /repeat_for_each/.test(s)) && toks() === 2, [H.skips(), toks(), H.log(/Magistrate|Goblin|copy/, 6)]);
});

console.log('Two Inferno Titan enters triggers under Panharmonicon ("3 damage divided as you choose among one, two, or three targets"): the second passes over the creature the first already kills (a1486 game 23: four triggers all at one Plant, three fizzled)');
row('Inferno Titan', () => {
  const H = table(['Inferno Titan', 'Panharmonicon', 'Mountain x12'], ['Hill Giant x3', 'Plains x8']);
  H.put('me:Panharmonicon'); for (let i = 0; i < 3; i++) H.put('op:Hill Giant'); H.settle();
  H.cast('me:Inferno Titan'); H.settle();
  check('two Hill Giants die, no fizzle', H.bf('op').filter(x => x === 'Hill Giant').length === 1 && !H.log(/fizzles/, 9).length, [H.bf('op'), H.log(/Titan|targeting|fizzle|damage/, 12)]);
});

console.log('"You may exile a card from a graveyard" passes over the card our own spell on the stack targets (a417 game 22: Lazav, Familiar Stranger\'s crime trigger exiled the Bonny Pall, Clearcutter our Reanimate aimed at; Reanimate fizzled)');
row('Lazav, Familiar Stranger', () => {
  const H = table(['Lazav, Familiar Stranger', 'Reanimate', 'Swamp x12'], ['Craw Wurm', 'Plains x8']);
  H.put('me:Lazav, Familiar Stranger'); H.put('op:Craw Wurm', 'graveyard'); H.settle();
  H.cast('me:Reanimate'); H.settle();
  check('Reanimate returns the Wurm; Lazav stays Lazav', H.bf('me').includes('Craw Wurm') && H.bf('me').includes('Lazav, Familiar Stranger') && !H.log(/fizzles/, 9).length, [H.bf('me'), H.log(/./, 8)]);
});

console.log('A copy of "3 damage to any target" (Rings of Brighthearth) passes over the creature the original already kills (a417 game 31: Ugin, the Spirit Dragon\'s +2 and its copy both at one Solemn Simulacrum, the original fizzled)');
row('Rings of Brighthearth', () => {
  const H = table(['Ugin, the Spirit Dragon', 'Rings of Brighthearth', 'Plains x12'], ['Solemn Simulacrum', 'Plains x8']); const g = H.G('me');
  const u = H.put('me:Ugin, the Spirit Dragon'); H.put('me:Rings of Brighthearth'); puts(H, 'me', 'Plains', 4); H.put('op:Solemn Simulacrum'); H.settle();
  H.t.active = g; g.phase = 'main1'; u.counters = { loyalty: 7 };
  g.activateLoyalty(u, u.def.loyaltyAbilities[0], {}); H.settle();
  check('the Simulacrum dies, the other 3 goes elsewhere; no fizzle', !H.bf('op').includes('Solemn Simulacrum') && !H.log(/fizzles/, 9).length && (H.G('op').you.life < 40 || H.G('op2').you.life < 40), [H.bf('op'), H.life(), H.log(/./, 10)]);
});

console.log('An activated ability\'s own "Activate only if …" is no gap as it resolves, even after a read of it that knew neither the ability nor the card (a2102 game 52: Isolated Watchtower, a gap each activation)');
row('Isolated Watchtower', () => {
  const RS = require('../engine2/sim/read/restriction');
  const H = table(['Isolated Watchtower', 'Island x12'], ['Plains x8']); const g = H.G('me');
  const w = H.put('me:Isolated Watchtower'); H.put('me:Island'); H.put('me:Island'); puts(H, 'op', 'Plains', 6); H.settle();
  H.t.active = g; g.phase = 'main1';
  const rec = w.def.activated[0], e = rec.a.effects.find(x => x && x.op === 'restriction');
  e.rd = null; RS.of(e, { text: rec.a.text }, 'triggered');   // (as effects.js announce looks at it: no ability, no card)
  const info = g.activatable(w, rec); if (info) g.activate(w, rec, info); H.settle();
  check('activated, no gap', !!info && H.skips().length === 0 && H.log(/scry 1/, 5).length > 0, [!!info, H.skips(), H.log(/./, 6)]);
});

console.log('"You may cast a spell with mana value 5 or less from your hand without paying its mana cost" counts no spell whose own sacrifice cost can\'t be paid (a2102 game 79: Rishkar\'s Expertise cast with no creature, an Eldritch Evolution the only other spell in hand)');
row("Rishkar's Expertise", () => {
  for (const withCr of [false, true]) {
    const { log } = turn(["Rishkar's Expertise", 'Eldritch Evolution', 'Grizzly Bears', 'Forest x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 6); if (withCr) H.put('me:Grizzly Bears');
      H.put("me:Rishkar's Expertise", 'hand'); H.put('me:Eldritch Evolution', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Rishkar's Expertise/.test(s));
    check(withCr ? 'with a Bears: cast' : 'no creature: not cast', cast === withCr, log.filter(s => /cast|draws/.test(s)));
  }
});

console.log('"1 damage to any target" passes over the opponent our own "each opponent loses 1 life" triggers beside it already take to 0 (a1508 game 18: Niv-Mizzet, Parun\'s triggers at the opponent on 2 life Psychosis Crawler\'s triggers killed, two fizzled)');
row('Niv-Mizzet, Parun', () => {
  const H = table(['Psychosis Crawler', 'Niv-Mizzet, Parun', 'Island x12']); const g = H.G('me');
  for (let i = 0; i < 3; i++) H.put('me:Island', 'hand');
  H.put('me:Psychosis Crawler'); H.put('me:Niv-Mizzet, Parun'); H.settle();
  H.G('op').you.life = 2; H.G('op2').you.life = 10;
  g.draw(2); H.settle();
  check('op out to the Crawler, Niv-Mizzet\'s 2 at op2 (10 - 2 - 2 = 6), no fizzle', H.G('op').eliminated && H.G('op2').you.life === 6 && !H.log(/fizzles/, 9).length, [H.life(), H.log(/./, 8)]);
});

console.log('A copy of "copy target instant or sorcery spell" passes over the copier of its own name it copies (a2104 game 30: a Primal Wellspring copy of Expansion // Explosion aimed at that Expansion, 299 copies to the chain cap)');
row('Expansion // Explosion', () => {
  const E = require('../engine2/sim/effects');
  const H = table(['Expansion // Explosion', 'Reiterate', 'Island x12'], ['Blasphemous Act', 'Plains x8']); const g = H.G('me');
  H.t.running = true; H.cast('op:Blasphemous Act', { hold: true, keepTurn: true }); H.cast('me:Reiterate', { hold: true, keepTurn: true }); H.cast('me:Expansion // Explosion', { hold: true, keepTurn: true });
  const it = H.t.stack.find(x => x.obj && /^Expansion/.test(x.obj.def.name));
  if (it) E.copyStackSpell(g, it, 1, 'test'); H.t.running = false; H.settle();
  const n = H.log(/copy Expansion/, 9999).length;
  check('the copy aims at Reiterate: one copy of Expansion, no chain', !!it && n === 1 && !H.log(/targeting me's Expansion/, 99).length && !H.skips().some(s => /copy chain/.test(s)), [n, H.skips(), H.log(/./, 8)]);
});

console.log('"Create a number of 1/1 red Warrior creature tokens equal to the number of creatures target player controls" is worth nothing with no creature anywhere (a417 game 41: Will of the Mardu cast on turn 2, nothing made)');
row('Will of the Mardu', () => {
  for (const who of [null, 'op']) {
    const H = table(['Will of the Mardu', 'Mountain x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Mountain', 3); if (who) H.put(who + ':Grizzly Bears');
    const w = H.put('me:Will of the Mardu', 'hand'), pr = makePilot().priority(g, w);
    check(who ? 'an opposing creature: worth casting' : 'no creature anywhere: not worth casting', who ? pr > 0 : pr <= 0, pr);
  }
});

console.log('"You may play up to three additional lands this turn" is worth nothing without a land in hand beyond the turn\'s drop (a2106 game 51: Summer Bloom cast with no land card in hand)');
row('Summer Bloom', () => {
  for (const n of [0, 1, 2]) {
    const H = table(['Summer Bloom', 'Forest x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Forest', 3); for (let i = 0; i < n; i++) H.put('me:Forest', 'hand');
    const pr = makePilot().priority(g, H.put('me:Summer Bloom', 'hand'));
    check(n + ' lands in hand: ' + (n >= 2 ? 'worth casting' : 'not worth casting'), n >= 2 ? pr > 0 : pr <= 0, pr);
  }
});

console.log('The AI\'s "discard up to" pick inside an estimate is not asked again inside itself (a1600 game 12: a hang on turn 6, keepValue -> priority -> threat of an opposing Sokka, Bold Boomeranger -> its "discard up to two cards" -> the pick again, multiplying)');
row('Sokka, Bold Boomeranger', () => {
  const H = table(['Doom Blade x4', 'Sokka, Bold Boomeranger', 'Swamp x12'], ['Sokka, Bold Boomeranger x3', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Swamp', 4); puts(H, 'op', 'Sokka, Bold Boomeranger', 3);
  const ds = []; for (let i = 0; i < 4; i++) ds.push(H.put('me:Doom Blade', 'hand')); H.put('me:Sokka, Bold Boomeranger', 'hand');
  const P = makePilot(); let n = 0; g.pilot.chooseDiscardUpTo = function () { n++; return P.chooseDiscardUpTo.apply(this, arguments); };
  P.priority(g, ds[0]);
  check('a handful of picks, not hundreds', n <= 10, n);
});

console.log('Abundance\'s "choose land or nonland" takes the kind the library still has (a2106 game 29: nonland chosen 46 times with only lands left, nothing to hand each time)');
row('Abundance', () => {
  const H = table(['Abundance', 'Forest x20', 'Grizzly Bears x3']); const g = H.G('me');
  puts(H, 'me', 'Forest', 6); H.put('me:Abundance');
  g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  const h0 = g.you.hand.length; g.draw(1); H.settle();
  check('a land to hand, not "none of that kind"', g.you.hand.length === h0 + 1 && !H.log(/none of that kind/, 9).length, [H.log(/Abundance/, 4)]);
});

console.log('"When Ghalta enters, put any number of creature cards from your hand onto the battlefield" puts more than one (a417 game 52: Ghalta, Stampede Tyrant read as one card)');
row('Ghalta, Stampede Tyrant', () => {
  const H = table(['Ghalta, Stampede Tyrant', 'Regal Behemoth x3', 'Forest x30']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  for (let i = 0; i < 3; i++) H.put('me:Regal Behemoth', 'hand');
  H.put('me:Ghalta, Stampede Tyrant'); H.settle();
  check('all three Behemoths put in', H.bf('me').filter(x => /^Regal Behemoth/.test(x)).length === 3, [H.bf('me'), H.log(/put/, 6)]);
});

console.log('A creature that has another\'s "choose a card name … create a copy of the card with the chosen name" copies from that card\'s names (a418 game 27: Marvin, Murderous Mimic with Garth One-Eye\'s ability: "no card data for Disenchant")');
row('Marvin, Murderous Mimic', () => {
  const H = table(['Marvin, Murderous Mimic', 'Garth One-Eye', 'Swamp x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const M = H.put('me:Marvin, Murderous Mimic'); M.sick = false; H.put('me:Garth One-Eye'); puts(H, 'me', 'Swamp', 2); const hg = H.put('op:Hill Giant');
  const rec = g.grantedAbilities(M).find(r => r.from === 'Garth One-Eye'), info = rec && g.activatable(M, rec);
  check('Marvin has Garth\'s ability, activatable', !!info, [!!rec, info]);
  if (info) { g.activate(M, rec, info); H.settle(); }
  check('a name chosen, its copy cast: Terror destroys Hill Giant', hg.zone === 'graveyard' && M.namesChosen && M.namesChosen.s.has('Terror'), [hg.zone, H.log(/Marvin|Terror|copy|name/, 8)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A 0/0 that "enters with X +1/+1 counters" is not cast without paying its mana cost (X is 0) (a418 game 10: Primordial Hydra cast free off Maralen, Fae Ascendant, died at once)');
row('Primordial Hydra', () => {
  { const H = table(['Primordial Hydra', 'Grizzly Bears', 'Forest x20']); const g = H.G('me');
    const P = makePilot(), hy = H.put('me:Primordial Hydra', 'exile'), gb = H.put('me:Grizzly Bears', 'exile');
    check('a free cast (cascade, suspend): the Hydra is gated, the Bears not', P.freeCastGate(g, hy) === true && P.freeCastGate(g, gb) === false, [P.freeCastGate(g, hy), P.freeCastGate(g, gb)]); }
  for (const from of ['exile', 'hand']) {
    const { log } = turn(['Primordial Hydra', 'Forest x20'], null, (H, g) => {
      puts(H, 'me', 'Forest', 6); g.you.library.forEach(o => { if (!o.def.isLand) g.move(o, 'exile'); });
      const hy = H.put('me:Primordial Hydra', from);
      if (from === 'exile') { hy.playFree = true; const c0 = g.castFromOptions.bind(g); g.castFromOptions = () => c0().concat(hy.zone === 'exile' ? [{ obj: hy, info: g.castable(hy, 'exile') }] : []); }
    });
    const c = log.find(s => /cast Primordial Hydra/.test(s));
    check(from === 'exile' ? 'free from exile: not cast (a 0/0)' : 'from hand with six lands: cast with X', from === 'exile' ? !c : !!c, log.slice(0, 8));
  }
});

console.log('"Sacrifice a creature rather than pay this spell\'s mana cost. Counter target spell" is not paid with the creature that spell aims at (a2114 game 6: Baral sacrificed to Flare of Denial to counter the Assassin\'s Trophy aimed at Baral)');
row('Flare of Denial', () => {
  for (const two of [false, true]) {
    const H = table(['Flare of Denial', 'Baral, Chief of Compliance', 'Merfolk Looter', 'Island x8'], ['Assassin\'s Trophy', 'Forest x8', 'Swamp x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const B = H.put('me:Baral, Chief of Compliance'); if (two) H.put('me:Merfolk Looter');
    H.put('op:Forest'); H.put('op:Swamp'); const fl = H.put('me:Flare of Denial', 'hand');
    H.t.running = true; H.cast('op:Assassin\'s Trophy', { hold: true, keepTurn: true });
    const it = H.t.stack.find(x => x.obj && x.obj.def.name === 'Assassin\'s Trophy'), aimed = it && it.ctx && it.ctx.picked && [...it.ctx.picked.values()].flat().includes(B);
    const info = require('../engine2/sim/pilot').pitchCast(g, fl); H.t.running = false;
    const pays = info && info.substPay.flatMap(p => p.objs.map(x => x.def.name));
    check(two ? 'Baral aimed at, a Looter beside it: the Looter pays' : 'Baral aimed at, alone: not paid with Baral', !!aimed && (two ? !!pays && pays.join() === 'Merfolk Looter' : !info), [aimed, pays]);
  }
});

console.log('Storm copies of "Target player reveals a card at random from their hand. ~ deals damage to that player equal to that card\'s mana value" spread past an opponent the others already cover (a2112 game 20: 12 Ignite Memories at the opponent on 7, 11 fizzled)');
row('Ignite Memories', () => {
  const H = table(['Ignite Memories', 'Mountain x20'], ['Hill Giant x8', 'Plains x8'], ['Hill Giant x8', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  puts(H, 'me', 'Mountain', 3); for (const s of ['op', 'op2']) { H.G(s).you.hand.slice().forEach(o => H.G(s).move(o, 'library')); puts(H, s, 'Hill Giant', 0); for (let i = 0; i < 4; i++) H.put(s + ':Hill Giant', 'hand'); }
  H.G('op').you.life = 3; H.G('op2').you.life = 30;
  g.you.spellsThisTurn = 5; H.cast('me:Ignite Memories');
  const fz = H.log(/Ignite Memories fizzles/, 99).length;
  check('storm copies made', H.log(/copy Ignite Memories/, 9).length > 0, H.log(/Ignite/, 9));
  check('the opponent on 3 out, the other hit; at most one fizzles', H.G('op').eliminated && H.G('op2').you.life < 30 && fz <= 1, [fz, H.life(), H.log(/Ignite|damage/, 14)]);
});

console.log('"You may cast target instant or sorcery card from an opponent\'s graveyard" is not cast with no such card there (a2116 game 5: Arcane Heist cast on turn 2, nothing in any graveyard)');
row('Arcane Heist', () => {
  for (const bolt of ['none', 'mine', 'op']) {
    const { log } = turn(['Arcane Heist', 'Lightning Bolt', 'Island x20'], ['Lightning Bolt', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 4); H.put('me:Arcane Heist', 'hand'); g.you.library.forEach(o => { if (!o.def.isLand) g.move(o, 'exile'); });
      if (bolt !== 'none') H.put(bolt === 'op' ? 'op:Lightning Bolt' : 'me:Lightning Bolt', 'graveyard');
    });
    const c = log.some(s => /cast Arcane Heist/.test(s));
    check(bolt === 'op' ? 'a Lightning Bolt in an opponent\'s graveyard: cast' : 'no instant or sorcery in an opponent\'s graveyard (' + bolt + '): not cast', bolt === 'op' ? c : !c, log.slice(0, 8));
  }
});

console.log('A mode whose one target a destroy of ours on the stack already takes is not chosen again (a2118 game 29: two Silverback Elder triggers at the one Demonic Ruckus left, the second fizzled)');
row('Silverback Elder', () => {
  const H = table(['Silverback Elder x2', 'Grizzly Bears', 'Forest x20'], ['Glorious Anthem', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  H.put('me:Silverback Elder'); H.put('me:Silverback Elder'); puts(H, 'me', 'Forest', 2); H.put('op:Glorious Anthem');
  H.cast('me:Grizzly Bears');
  const fz = H.log(/fizzles|no legal target/, 99).length;
  check('the Anthem destroyed once; the other trigger takes another mode, nothing fizzles', fz === 0 && !H.bf('op').some(x => /Glorious Anthem/.test(x)) && H.log(/choosing mode [23]/, 9).length === 1, [fz, H.bf('op'), H.log(/Silverback|Anthem|mode|target|life|look/, 12)]);
});

console.log('"Tap target creature. Metalcraft — If you control three or more artifacts, exile that creature" is not cast only to tap, with nothing of ours to attack (a2116 game 7: Dispatch cast on turn 2 at Vnwxt, no artifact, no creature of ours)');
row('Dispatch', () => {
  for (const arts of [0, 3]) {
    const { log, H } = turn(['Dispatch', 'Ornithopter x3', 'Plains x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 2); H.put('me:Dispatch', 'hand'); g.you.library.forEach(o => { if (!o.def.isLand) g.move(o, 'exile'); });
      for (let i = 0; i < arts; i++) H.put('me:Ornithopter');
      H.put('op:Hill Giant');
    });
    const c = log.some(s => /cast Dispatch/.test(s));
    check(arts ? 'metalcraft: cast, the Giant exiled' : 'no metalcraft, nothing to attack with: not cast', arts ? c && !H.bf('op').some(x => /Hill Giant/.test(x)) : !c, log.slice(0, 8));
  }
});

console.log('"For each color, return up to one target creature card of that color from your graveyard" is worth nothing with only colorless creature cards there (a2122 game 27: Rogues\' Gallery cast with Bloodline Pretender alone in the graveyard)');
row('Rogues\' Gallery', () => {
  for (const gy of ['Ornithopter', 'Hill Giant']) {
    const H = table(['Rogues\' Gallery', 'Grizzly Bears', 'Ornithopter', 'Hill Giant', 'Swamp x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Swamp', 3); H.put('me:' + gy, 'graveyard');
    const pr = makePilot().priority(g, H.put('me:Rogues\' Gallery', 'hand'));
    check(gy + ' in the graveyard: ' + (gy === 'Ornithopter' ? 'not worth casting' : 'worth casting'), gy === 'Ornithopter' ? pr <= 0 : pr > 0, pr);
  }
});

console.log('Demonic Consultation is not cast to empty the library for Thassa\'s Oracle while the Oracle\'s own cost can\'t be paid (a2116 game 17: turn 3, Overgrown Tomb, Swamp and Reliquary Tower, no blue: the library exiled, decked)');
row('Demonic Consultation', () => {
  for (const blue of [false, true]) {
    const { log, H, g } = turn(['Demonic Consultation', 'Thassa\'s Oracle', 'Swamp x10', 'Forest x10', 'Island x10'], null, (H, g) => {
      H.put('me:Swamp'); if (blue) { H.put('me:Island'); H.put('me:Island'); } else { H.put('me:Forest'); H.put('me:Forest'); }
      H.put('me:Demonic Consultation', 'hand'); H.put('me:Thassa\'s Oracle', 'hand');
      g.you.library.filter(o => o.def.isLand).slice(0, 20).forEach(o => g.move(o, 'exile'));
      g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const c = log.some(s => /cast Demonic Consultation/.test(s));
    check(blue ? 'two Islands: Consultation cast (then the Oracle)' : 'no blue source: Consultation not cast, the library kept', blue ? c : !c && g.you.library.length > 0, [g.you.library.length, log.slice(0, 10)]);
  }
});

console.log('The creature we meant to tap this turn is not aimed at again by a tap of ours once one on the stack takes it (a2130 game 22: thirteen Derevi, Empyrial Tactician triggers all at Zimone, Infinite Analyst)');
row('Derevi, Empyrial Tactician', () => {
  const H = table(['Derevi, Empyrial Tactician', 'Forest x20'], ['Hill Giant x2', 'Plains x8']); const g = H.G('me');
  const D = H.put('me:Derevi, Empyrial Tactician'), A = H.put('op:Hill Giant'), B = H.put('op:Hill Giant');
  const tapE = D.def.triggers[0].a.effects[0].modes.options[0][0];
  g.tapWant = { o: A, key: H.t.turnId(), any: true };
  const P = makePilot(), first = P.chooseEnemyTargets.call(g.pilot, g, [A, B], 1, 'tap', () => [A, B], false, false, D);
  H.t.stack.push({ g, kind: 'ability', src: D, effs: [tapE], ctx: { src: D, picked: new Map([[tapE, [A]]]) } });
  const second = P.chooseEnemyTargets.call(g.pilot, g, [A, B], 1, 'tap', () => [A, B], false, false, D);
  H.t.stack.pop();
  check('the first at the one we meant, the second at the other', first[0] === A && second[0] === B, [first.map(o => o.id), second.map(o => o.id), A.id, B.id]);
});

console.log('A stacked "target opponent loses 1 life … loses 2 life instead if …" counts the 2 once its condition holds (a2142 game 4: Vengeance Mission at 20+ quest counters, its triggers and Blood Artist\'s at the opponent on 5, five fizzled)');
row('Vengeance Mission', () => {
  const H = table(['Vengeance Mission', 'Pyroclasm', 'Mountain x20'], ['Llanowar Elves x3', 'Plains x8'], ['Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  const V = H.put('me:Vengeance Mission'); V.counters = Object.assign({}, V.counters, { quest: 10 }); puts(H, 'op', 'Llanowar Elves', 3);
  H.G('op').you.life = 3; H.G('op2').you.life = 30;
  H.cast('me:Pyroclasm');
  const fz = H.log(/fizzles|no legal target/, 99).length;
  check('two at the opponent on 3 (out), the third at the other; none fizzles', H.G('op').eliminated && H.G('op2').you.life === 28 && fz === 0, [fz, H.life(), H.log(/Vengeance|life|fizzles/, 12)]);
});

console.log('"Gain control of target creature … Until end of turn, it has base power and toughness 10/10 and gains trample, annihilator 2, and haste" gives all of it to that creature (a2138 game 22: Flayer of Loyalties, the keywords went to creatures of our own)');
row('Flayer of Loyalties', () => {
  const H = table(['Flayer of Loyalties', 'Hill Giant', 'Wastes x20'], ['Llanowar Elves', 'Plains x8']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  const hg = H.put('me:Hill Giant'), el = H.put('op:Llanowar Elves'); puts(H, 'me', 'Wastes', 10);
  H.cast('me:Flayer of Loyalties');
  const kw = o => o ? ['trample', 'haste', 'annihilator'].filter(k => g.hasKw(o, k)) : [], mine = g.bf.find(o => o.def.name === 'Llanowar Elves');
  check('the Elves ours, 10/10, with trample, haste and annihilator; Hill Giant with none', !!mine && g.chars(mine).power === 10 && kw(mine).length === 3 && kw(hg).length === 0, [!!mine, kw(mine), kw(hg), H.log(/Flayer|gains|control/, 8)]);
});

console.log('Coalition Victory is not cast while we control no creature of each color (a2144 game 22: cast for eight with a land of each basic type and no creature)');
row('Coalition Victory', () => {
  for (const all of [false, true]) {
    const { log, H } = turn(['Coalition Victory', 'Savannah Lions', 'Merfolk Looter', 'Blood Artist', 'Hill Giant', 'Llanowar Elves', 'Mountain x20', 'Plains x3', 'Island x3', 'Swamp x3', 'Forest x3'], null, (H, g) => {
      for (const l of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Island', 'Forest', 'Plains']) H.put('me:' + l);
      if (all) for (const c of ['Savannah Lions', 'Merfolk Looter', 'Blood Artist', 'Hill Giant', 'Llanowar Elves']) H.put('me:' + c);
      H.put('me:Coalition Victory', 'hand');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const c = log.some(s => /cast Coalition Victory/.test(s));
    check(all ? 'a creature of each color: cast' : 'no creature: not cast', all ? c : !c, log.slice(0, 8));
  }
});

console.log('A second trigger of ours does not airbend the permanent the first already exiles (a2148 game 3: Appa, Loyal Sky Bison\'s enters trigger made twice by Katara, the Fearless, both at Earth King\'s Lieutenant, the second fizzled)');
row('Appa, Loyal Sky Bison', () => {
  const { log } = turn(['Appa, Loyal Sky Bison', 'Katara, the Fearless', 'Earth King\'s Lieutenant', 'Hill Giant', 'Plains x20'], null, (H, g) => {
    for (let i = 0; i < 7; i++) H.put('me:Plains');
    H.put('me:Katara, the Fearless'); H.put('me:Earth King\'s Lieutenant'); H.put('me:Hill Giant'); H.put('me:Appa, Loyal Sky Bison', 'hand');
    g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
  });
  check('one airbends the Lieutenant, the other gives flying; nothing fizzles', log.filter(s => /^\[1\] +exile Earth King's Lieutenant/.test(s)).length === 1 && log.some(s => /gains flying/.test(s)) && !log.some(s => /fizzles/.test(s)), log.slice(0, 14));
});

console.log('Doctor Doom, Unrivaled\'s "{T}: draw a card … if your library has no cards in it, you win the game" is activated on an empty library (a2158 game 25: Demonic Consultation emptied it, Doom attacked instead, decked at the next draw)');
row('Doctor Doom, Unrivaled', () => {
  for (const left of [1, 5]) {
    const { log, g } = turn(['Doctor Doom, Unrivaled', 'Swamp x20'], null, (H, g) => {
      for (let i = 0; i < 4; i++) H.put('me:Swamp'); const D = H.put('me:Doctor Doom, Unrivaled'); D.sick = false;
      g.you.library.slice(left).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(s => /activate Doctor Doom, Unrivaled/.test(s));
    check(left === 1 ? 'library empty after the draw step: activated, the game won' : 'four cards left: not activated', left === 1 ? act && g.won === true : !act && !g.won, log.slice(0, 6));
  }
});

console.log('K\'rrik\'s "pay 2 life rather than {B}" is not taken when Vilis, Broker of Blood\'s draws for the life would deck us (a2196 game 14: Vile Entomber paid with life at 126, the draws ran the library out)');
row('K\'rrik, Son of Yawgmoth', () => {
  for (const left of [4, 40]) {
    const { log, g } = turn(['K\'rrik, Son of Yawgmoth', 'Vilis, Broker of Blood', 'Vampire Nighthawk', 'Swamp x20'], null, (H, g) => {
      for (let i = 0; i < 5; i++) H.put('me:Swamp'); H.put('me:K\'rrik, Son of Yawgmoth'); H.put('me:Vilis, Broker of Blood'); H.put('me:Vampire Nighthawk', 'hand');
      g.you.library.slice(left).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Vampire Nighthawk/.test(s)), drew = log.some(s => /draws \d/.test(s));
    check(left === 4 ? 'four cards left: cast with mana, no life paid, not decked' : 'forty left: the life paid, four drawn', left === 4 ? cast && !drew && !g.eliminated : cast && drew && !g.eliminated, log.slice(0, 8));
  }
});

console.log('A change of control is no new object: a spell or ability whose target changes hands before it resolves still resolves on it (a2204: Willbreaker took the creature Bounty Board\'s ability targeted, the ability fizzled; CR 400.7, 608.2b)');
row('Willbreaker', () => {
  const steal = (H, seat, aim) => H.respondWith(seat, 'Ray of Command', { aim });
  { const H = table(['Willbreaker', 'Bounty Board', 'Wastes x20'], ['Hill Giant', 'Plains x8']);
    H.put('me:Willbreaker'); H.put('me:Bounty Board'); const hg = H.put('op:Hill Giant');
    H.activate('me:Bounty Board', 0, { aim: hg, pool: ['C', 'C'] });
    const n = H.G('me').bf.find(o => o.def.name === 'Hill Giant');
    check('Bounty Board: Willbreaker takes the Giant, the bounty counter goes on it', !!n && (n.counters || {}).bounty === 1 && !H.log(/fizzles/, 99).length, [H.bf('me'), H.log(/Bounty|Hill Giant|fizz/, 6)]); }
  { const H = table(['Murder', 'Swamp x20'], ['Hill Giant', 'Plains x8'], ['Ray of Command', 'Island x8']);
    const hg = H.put('op:Hill Giant'); steal(H, 'op2', hg); H.cast('me:Murder', { aim: hg });
    check('Murder: the Giant taken in response is destroyed all the same', !H.bf('op2').includes('Hill Giant') && H.z('op', 'graveyard').includes('Hill Giant'), [H.bf('op2'), H.log(/Murder|Hill Giant|fizz/, 6)]); }
  { const H = table(['Shock', 'Mountain x20'], ['Hill Giant', 'Plains x8'], ['Ray of Command', 'Island x8']);
    const hg = H.put('op:Hill Giant'); steal(H, 'op2', hg); H.cast('me:Shock', { aim: hg });
    const n = H.G('op2').bf.find(o => o.def.name === 'Hill Giant');
    check('Shock: 2 damage to the Giant under its new controller', !!n && n.damage === 2, [n && n.damage, H.log(/Shock|Hill Giant|fizz/, 6)]); }
  { const H = table(['Shock', 'Mountain x20'], ['Murder', 'Hill Giant', 'Swamp x8'], ['Willbreaker', 'Bounty Board', 'Wastes x8']);
    const hg = H.put('op:Hill Giant'); H.put('op2:Willbreaker'); H.put('op2:Bounty Board'); H.activate('op2:Bounty Board', 0, { aim: hg, pool: ['C', 'C'] });
    const n = H.G('op2').bf.find(o => o.def.name === 'Hill Giant');
    H.respondWith('op', 'Murder', { aim: H.G('op2').bf.find(o => o.def.name === 'Willbreaker') }); H.cast('me:Shock', { aim: n });
    const back = H.G('op').bf.find(o => o.def.name === 'Hill Giant');
    check('Shock at the taken Giant, Willbreaker killed in response: the Giant back with its owner takes the 2', !!n && !!back && back.damage === 2 && !H.bf('op2').includes('Willbreaker'), [back && back.damage, H.log(/Shock|Murder|Hill Giant|fizz|back/, 8)]); }
  { const H = table(['Ranger\'s Guile', 'Hill Giant', 'Forest x20'], ['Ray of Command', 'Island x8']);
    const hg = H.put('me:Hill Giant'); steal(H, 'op', hg); H.cast('me:Ranger\'s Guile', { aim: hg });
    check('"target creature you control" taken in response: Ranger\'s Guile fizzles', H.log(/Ranger's Guile fizzles/, 9).length === 1 && H.pt('op:Hill Giant') === '3/3', [H.pt('op:Hill Giant'), H.log(/Guile|Hill Giant|fizz/, 6)]); }
  { const H = table(['Willbreaker', 'Ray of Command', 'Island x20'], ['Hill Giant', 'Plains x8']);
    H.put('me:Willbreaker'); const hg = H.put('op:Hill Giant'); H.cast('me:Ray of Command', { aim: hg });
    check('"target creature an opponent controls" that Willbreaker takes as it is targeted: Ray of Command fizzles', H.log(/Ray of Command fizzles/, 9).length === 1, H.log(/Ray|Hill Giant|fizz/, 6)); }
});

console.log('"Creature tokens you control gain indestructible until end of turn" is every token of ours, and is no answer to removal aimed at a nontoken (a422 game 59: Ainok Strike Leader sacrificed for Pongify on Adeline, one Goblin token got it)');
row('Ainok Strike Leader', () => {
  const C = require('../engine2/sim/cards'), toks = g => { for (let i = 0; i < 2; i++) g.createToken(C.tokenDef({ name: 'Goblin', types: 'Creature — Goblin', pt: '1/1' })); };
  { const H = table(['Ainok Strike Leader', 'Adeline, Resplendent Cathar', 'Plains x20']); const g = H.G('me');
    H.put('me:Ainok Strike Leader'); H.put('me:Adeline, Resplendent Cathar'); toks(g); H.settle();
    H.activate('me:Ainok Strike Leader', 0);
    const gs = g.bf.filter(o => o.def.name === 'Goblin'), ad = g.bf.find(o => /^Adeline/.test(o.def.name));
    check('both Goblin tokens indestructible, Adeline not; nothing targeted', gs.length === 2 && gs.every(o => g.hasKw(o, 'indestructible')) && !g.hasKw(ad, 'indestructible') && !H.log(/targeting Goblin/, 9).length, [gs.map(o => g.hasKw(o, 'indestructible')), H.log(/Ainok|Goblin/, 5)]); }
  { const H = table(['Ainok Strike Leader', 'Adeline, Resplendent Cathar', 'Plains x20'], ['Pongify', 'Island x8']); const g = H.G('me');
    H.put('me:Ainok Strike Leader'); const ad = H.put('me:Adeline, Resplendent Cathar'); toks(g); H.settle();
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.cast('op:Pongify', { aim: ad });
    check('Pongify at Adeline: Ainok Strike Leader is not sacrificed', H.bf('me').includes('Ainok Strike Leader') && !H.log(/sacrifice Ainok/, 9).length, H.log(/./, 8)); }
});

console.log('A "create a token that\'s a copy of target enchantment you control" ability is not activated with no legal target (a422 game 38: Yenna, Redtooth Regent activated six times while Sterling Grove gave every enchantment shroud, "nothing to copy")');
row('Yenna, Redtooth Regent', () => {
  for (const grove of [true, false]) {
    const { log, H } = turn(['Yenna, Redtooth Regent', 'Sterling Grove', 'Land Tax', 'Forest x20'], null, (H, g) => {
      for (let i = 0; i < 6; i++) H.put('me:Forest'); H.put('me:Yenna, Redtooth Regent'); H.put('me:Land Tax');
      if (grove) { H.put('me:Sterling Grove'); const C = require('../engine2/sim/cards'); g.createToken(C.copyFace(g.bf.find(o => o.def.name === 'Sterling Grove').def), {}); H.settle(); }
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const act = log.some(s => /activate Yenna/.test(s)), taxes = H.bf('me').filter(n => n === 'Land Tax').length;
    check(grove ? 'every enchantment shrouded: Yenna not activated' : 'no Sterling Grove: Land Tax copied', grove ? !act && !log.some(s => /nothing to copy/.test(s)) : act && taxes === 2, log.slice(0, 6));
  }
});

console.log('A token\'s "protection from Demons and from Dragons" is a keyword of the token, no gap (a2216 game 8: Balefang the Unslayable\'s Baneslayer Angel token)');
row('Balefang the Unslayable', () => {
  const TB = require('../engine2/sim/table');
  const H = table(['Balefang the Unslayable', 'Shivan Dragon', 'Swamp x20'], ['Hill Giant', 'Plains x8']);
  const sd = H.put('me:Shivan Dragon'), hg = H.put('op:Hill Giant');
  H.cast('me:Balefang the Unslayable', { aim: 'player:op' });
  const tok = [H.G('op'), H.G('op2')].flatMap(h => h.bf).find(o => o.def.name === 'Baneslayer Angel');
  check('the token made, protected from the Dragon, not from the Giant; no gap', !!tok && TB.protectedFrom(tok.home, tok, sd) && !TB.protectedFrom(tok.home, tok, hg) && !H.skips().length, [!!tok, H.skips()]);
});

console.log('"Whenever one or more artifacts you control enter, this creature deals that much damage to each opponent" triggers once for artifacts entering together (a2160 game 4: Ingenious Artillerist triggered once per Treasure of 12, 1 damage each)');
row('Ingenious Artillerist', () => {
  const H = table(['Ingenious Artillerist', 'Brass\'s Bounty', 'Sol Ring', 'Mountain x20']);
  for (let i = 0; i < 4; i++) H.put('me:Mountain'); H.put('me:Ingenious Artillerist');
  H.cast('me:Brass\'s Bounty');
  check('four Treasures together: one trigger, 4 to each opponent', H.log(/Ingenious Artillerist triggers/, 9).length === 1 && H.G('op').you.life === 36 && H.G('op2').you.life === 36, [H.life(), H.log(/Artillerist|Treasure/, 8)]);
  H.cast('me:Sol Ring');
  check('then Sol Ring alone: 1 more each', H.G('op').you.life === 35 && H.G('op2').you.life === 35, H.life());
});

console.log('"Until end of turn, other Elves you control gain vigilance and get +1/+1 for each +1/+1 counter on Haldir" is every other Elf of ours, no target (a2218 game 6: Haldir, Lórien Lieutenant aimed it at Lathril alone)');
row('Haldir, Lórien Lieutenant', () => {
  const H = table(['Haldir, Lórien Lieutenant', 'Llanowar Elves', 'Elvish Mystic', 'Forest x20']); const g = H.G('me');
  const hd = H.find('me:Haldir, Lórien Lieutenant'); g.move(hd, 'battlefield'); hd.counters = { '+1/+1': 2 }; hd.sick = false; H.settle();
  H.put('me:Llanowar Elves'); H.put('me:Elvish Mystic');
  H.activate('me:Haldir, Lórien Lieutenant', 0, { pool: ['G', 'G', 'G', 'G', 'G', 'G'] });
  check('both Elves 3/3 with vigilance, Haldir unchanged, nothing targeted', H.pt('me:Llanowar Elves') === '3/3' && H.pt('me:Elvish Mystic') === '3/3' && H.kws('me:Elvish Mystic').includes('vigilance') && H.pt('me:Haldir, Lórien Lieutenant') === '2/2' && !H.log(/targeting/, 9).length, [H.pt('me:Llanowar Elves'), H.pt('me:Elvish Mystic'), H.log(/Haldir|Elves|Mystic/, 5)]);
});

console.log('"1 damage to any target" with every opponent out of reach is not aimed at our own creatures it kills (a2244 game 34: Niv-Mizzet, Parun, both opponents behind Leyline of Sanctity, killed our own Niv-Mizzets and Sheoldred at 12+ life)');
row('Niv-Mizzet, Parun', () => {
  for (const hurt of [false, true]) {
    const H = table(['Niv-Mizzet, Parun', 'Hill Giant', 'Divination', 'Island x20'], ['Leyline of Sanctity', 'Plains x8'], ['Leyline of Sanctity', 'Plains x8']); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const nv = H.put('me:Niv-Mizzet, Parun'), hg = H.put('me:Hill Giant'); H.put('op:Leyline of Sanctity'); H.put('op2:Leyline of Sanctity');
    if (hurt) { nv.damage = 4; hg.damage = 2; }
    H.cast('me:Divination');
    const alive = H.bf('me').includes('Niv-Mizzet, Parun') && H.bf('me').includes('Hill Giant'), dmg = H.log(/Niv-Mizzet, Parun triggers \(draw\)/, 9).length;
    check(hurt ? 'both one damage from dying: the three at us, both live' : 'three triggers: spread over our creatures, both live', dmg === 3 && alive && (hurt ? g.you.life === 37 : g.you.life === 40), [g.you.life, H.log(/targeting|damage to/, 8)]);
  }
});

console.log('"Whenever a creature enters, if you cast it from your hand" is only a creature its controller cast (a2234 game 31: Wild Pair triggered on opponents\' creatures and fetched a creature for them)');
row('Wild Pair', () => {
  const H = table(['Wild Pair', 'Hill Giant x2', 'Forest x20'], ['Hill Giant', 'Plains x8']);
  H.put('me:Wild Pair');
  H.cast('op:Hill Giant');
  check('an opponent casts Hill Giant: no trigger, no search', !H.log(/Wild Pair triggers|searches/, 9).length && !H.bf('me').includes('Hill Giant'), [H.log(/Wild Pair|search/, 4), H.bf('me')]);
  H.cast('me:Hill Giant');
  check('we cast Hill Giant: the other one fetched', H.bf('me').filter(n => n === 'Hill Giant').length === 2, [H.log(/Wild Pair|search/, 4), H.bf('me')]);
});

console.log('"Destroy all Islands" is weighed by the Islands it destroys, not as a creature sweeper (a2220 game 25: Boil cast with no Island anywhere, the opponents\' boards bigger than ours)');
row('Boil', () => {
  for (const isl of [0, 3]) {
    const { log } = turn(['Boil', 'Mountain x20'], ['Hill Giant x3', 'Island x8', 'Plains x8'], (H, g) => {
      for (let i = 0; i < 5; i++) H.put('me:Mountain'); H.put('me:Boil', 'hand');
      for (let i = 0; i < 3; i++) { H.put('op:Hill Giant'); H.put('op2:Hill Giant'); } for (let i = 0; i < isl; i++) H.put('op:Island'); H.put('op:Plains');
      g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile'));
    }, ['Hill Giant x3', 'Plains x8']);
    const cast = log.some(s => /cast Boil/.test(s));
    check(isl ? 'three opposing Islands: cast' : 'no Island anywhere: not cast', isl ? cast : !cast, log.slice(0, 5));
  }
});

console.log('A removal spell under a target tax it does not pay is cast only with an opponent\'s permanent left in reach (a2218 game 17: Bone Shards under Callaphe, Beloved of the Sea, tax unpaid, cast at nothing)');
row('Bone Shards', () => {
  for (const sw of [1, 2]) {
    const { log } = turn(['Bone Shards', 'Territorial Hammerskull', 'Divination x10', 'Swamp x20'], ['Callaphe, Beloved of the Sea', 'Shivan Dragon', 'Island x8'], (H, g) => {
      for (let i = 0; i < sw; i++) H.put('me:Swamp'); H.put('me:Territorial Hammerskull'); H.put('me:Bone Shards', 'hand'); H.put('me:Divination', 'hand');
      H.put('op:Callaphe, Beloved of the Sea'); H.put('op:Shivan Dragon');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cast = log.some(s => /cast Bone Shards/.test(s)), hit = log.some(s => /destroy op's Shivan Dragon/.test(s));
    check(sw === 1 ? 'one Swamp, no mana for the tax: not cast' : 'two Swamps: the tax paid, Shivan Dragon destroyed', sw === 1 ? !cast : cast && hit, log.filter(s => /Bone Shards|destroy|targeting/.test(s)).slice(0, 5));
  }
});

console.log('"Whenever one or more creatures attack you, those creatures get -1/-0" shrinks the creatures attacking you (a2248 game 10: Sabotage Strategist, "filter: those creatures" gap, no attacker shrunk)');
row('Sabotage Strategist', () => {
  const H = table(['Sabotage Strategist', 'Island x8'], ['Hill Giant', 'Shivan Dragon', 'Mountain x8'], ['Hill Giant', 'Plains x8']);
  H.put('me:Sabotage Strategist'); H.put('op:Hill Giant'); H.put('op:Shivan Dragon'); H.put('op2:Hill Giant');
  H.turn('op', { attack: [['op:Hill Giant', 'me'], ['op:Shivan Dragon', 'op2']] });
  check('Hill Giant at us deals 2, Shivan Dragon at the other player still 5, no gap', H.G('me').you.life === 38 && H.G('op2').you.life === 35 && !H.skips().length, [H.G('me').you.life, H.G('op2').you.life, H.skips(), H.log(/Sabotage|get -1/, 4)]);
});

console.log('"Creatures controlled by that player or by that planeswalker\'s controller can\'t block" binds to the damage\'s target (a2266 game 9: Concussive Bolt, a "filter:" gap, no creature restricted)');
row('Concussive Bolt', () => {
  for (const [arts, pw] of [[3, false], [3, true], [2, false]]) {
    const H = table(['Concussive Bolt', 'Ornithopter x3', 'Mountain x8'], ['Hill Giant', 'Island x8'], ['Hill Giant', 'Ajani Goldmane', 'Plains x8']);
    for (let i = 0; i < arts; i++) H.put('me:Ornithopter'); H.put('op:Hill Giant'); H.put('op2:Hill Giant'); const aj = H.put('op2:Ajani Goldmane');
    H.cast('me:Concussive Bolt', { pool: ['R', 'R', 'R', 'R', 'R'], aim: pw ? aj : 'player:op' });
    const a = H.log(/Hill Giant: cant block/, 4), who = pw ? 'op2' : 'op';
    check(arts < 3 ? 'two artifacts: nothing restricted' : (pw ? 'at Ajani Goldmane: its controller\'s Hill Giant' : 'at the player: that player\'s Hill Giant') + ' can\'t block, the other player\'s can',
      (arts < 3 ? !a.length : a.length === 1 && a[0].includes(who + "'s Hill Giant")) && !H.skips().length, [a, H.skips()]);
  }
});

console.log('An Aura spell whose target changes control in response still enchants it (a change of control is no new object: Pacifism "fizzles (no legal target)")');
row('Pacifism', () => {
  const H = table(['Pacifism', 'Plains x20'], ['Hill Giant', 'Plains x8'], ['Ray of Command', 'Island x8']);
  const hg = H.put('op:Hill Giant');
  H.respondWith('op2', 'Ray of Command', { aim: hg }); H.cast('me:Pacifism', { aim: hg });
  const n = H.G('op2').bf.find(o => o.def.name === 'Hill Giant'), pa = H.G('me').bf.find(o => o.def.name === 'Pacifism');
  check('op2 took Hill Giant in response: Pacifism enchants it there', !!n && !!pa && pa.attachedTo === n, [H.bf('me'), H.bf('op2'), H.log(/Pacifism|fizz/, 4)]);
  H.turn('me', {}); H.turn('op', {});
  const o = H.G('op').bf.find(x => x.def.name === 'Hill Giant');
  check('the Giant back with op at end of turn: still enchanted', !!o && !!pa && pa.zone === 'battlefield' && pa.attachedTo === o, [H.bf('op'), pa && pa.zone]);
});

console.log('An Aura of ours is not aimed at our creature that is sacrificed as it is targeted (a2288 game 23: Combat Research at Jace, Cunning Castaway\'s Illusion, sacrificed, the Aura fizzled)');
row('Combat Research', () => {
  for (const giant of [false, true]) {
    const { H, log } = turn(['Combat Research', 'Phantasmal Bear', 'Hill Giant', 'Divination x10', 'Island x20'], null, (H, g) => {
      H.put('me:Island'); H.put('me:Phantasmal Bear').sick = true; if (giant) H.put('me:Hill Giant').sick = true; H.put('me:Combat Research', 'hand');
      g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    });
    const cr = H.G('me').bf.find(o => o.def.name === 'Combat Research');
    if (!giant) check('only Phantasmal Bear: not cast', !log.some(s => /cast Combat Research/.test(s)) && H.bf('me').some(n => /Phantasmal Bear/.test(n)), log.filter(s => /Combat Research|sacrifice|fizz/.test(s)));
    else check('Phantasmal Bear and Hill Giant: on Hill Giant', !!cr && !!cr.attachedTo && cr.attachedTo.def.name === 'Hill Giant', [log.filter(s => /Combat Research|sacrifice|fizz/.test(s)), cr && cr.attachedTo && cr.attachedTo.def.name]);
  }
});

console.log('Our triggers that attach Equipment to one target put the attach of a shroud-giving Equipment on the stack first (a2296 game 14: Hammer of Nazahn\'s triggers, Lightning Greaves attached first, the others fizzled)');
row('Hammer of Nazahn', () => {
  const H = table(['Hill Giant', 'Hammer of Nazahn', 'Lightning Greaves', 'Belt of Giant Strength', 'Plains x20']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const hg = H.put('me:Hill Giant');
  for (const n of ['Belt of Giant Strength', 'Hammer of Nazahn']) g.move(H.find('me:' + n), 'battlefield');
  H.put('me:Lightning Greaves');
  const on = g.bf.filter(o => o.attachedTo === hg).map(o => o.def.name).sort();
  check('Hammer of Nazahn and Lightning Greaves both on Hill Giant, nothing fizzled', on.join() === 'Hammer of Nazahn,Lightning Greaves' && !H.log(/fizzles/, 6).length, [on, H.log(/attach|fizz/, 6)]);
});

console.log('A ward paid by sacrifice keeps the creature our own spell on the stack aims at (a2306 game 10: Ygra\'s "Ward—Sacrifice a Food" paid with Trophy Mage, Waterbender\'s Restoration\'s target, which fizzled)');
row('Ygra, Eater of All', () => {
  const H = table(["Ranger's Guile", 'Murder', 'Elvish Mystic', 'Hill Giant', 'Swamp x20'], ['Ygra, Eater of All', 'Forest x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const em = H.put('me:Elvish Mystic'); H.put('me:Hill Giant'); const y = H.put('op:Ygra, Eater of All');
  H.t.running = true; H.cast("me:Ranger's Guile", { aim: em, hold: true, keepTurn: true }); H.cast('me:Murder', { aim: y, hold: true, keepTurn: true }); H.t.running = false; H.settle();
  check('Hill Giant sacrificed for the ward, Elvish Mystic kept, Ranger\'s Guile resolves', H.bf('me').join() === 'Elvish Mystic' && y.zone === 'graveyard' && !H.log(/fizzles/, 8).length, [H.bf('me'), H.log(/sacrifice|fizz|destroy/, 8)]);
});

console.log('A double-faced creature given another text box keeps the size on its face (a2338 game 18: Deadpool, Trading Card and Ojer Kaslem, "power/toughness missing from the card data", a 0/0)');
row('Deadpool, Trading Card', () => {
  const H = table(['Deadpool, Trading Card', 'Swamp x20'], ['Ojer Kaslem, Deepest Growth // Temple of Cultivation', 'Forest x8']);
  const oj = H.put('op:Ojer Kaslem, Deepest Growth // Temple of Cultivation');
  H.cast('me:Deadpool, Trading Card');
  check('text boxes exchanged: Ojer Kaslem still 6/5 on the battlefield, no gap', H.log(/exchange their text boxes/, 4).length === 1 && oj.zone === 'battlefield' && H.pt('op:Ojer Kaslem, Deepest Growth // Temple of Cultivation') === '6/5' && !H.skips().length, [H.pt('op:Ojer Kaslem, Deepest Growth // Temple of Cultivation'), oj.zone, H.skips()]);
});

console.log('"Target player loses 1 life" passes over an opponent our "each opponent loses 1 life and you gain 1 life" triggers on the stack already take to 0 (a2338 game 8: Blood Artist beside Bastion of Remembrance, six fizzling)');
row('Bastion of Remembrance', () => {
  const H = table(['Bastion of Remembrance', 'Hill Giant x3', 'Plains x20'], ['Island x5'], ['Island x5']); const g = H.G('me');
  H.put('me:Bastion of Remembrance'); g.bf.filter(o => o.isToken).forEach(o => g.move(o, 'exile'));
  const hg = g.you.library.filter(o => o.def.name === 'Hill Giant'); for (const o of hg) g.move(o, 'battlefield');
  for (const o of hg) g.move(o, 'graveyard'); H.t.collect();
  H.G('op').you.life = 3; g.tpTargeting = true; const p = g.targetOpp(); g.tpTargeting = false;
  check('three Bastion drains on the stack, op at 3: the target is op2', g.eachOppLossDue() === 3 && !!p && p.game === H.G('op2'), [g.eachOppLossDue(), p && p.game && p.game.name]);
});

console.log('"At the beginning of your second main phase, the player to your left gains control of ~" (a2278 game 10: Elusen, the Giving never changed hands, "gain_control: the player to your left" not read)');
row('Elusen, the Giving', () => {
  const H = table(['Elusen, the Giving', 'Plains x20']); const g = H.G('me');
  H.put('me:Elusen, the Giving');
  H.turn('me', {});
  check('in the second main phase Elusen goes to the next seat in turn order (op), not the one before (op2); no gain_control gap', H.bf('op').includes('Elusen, the Giving') && !H.bf('me').includes('Elusen, the Giving') && !H.skips().some(s => /gain_control/.test(s)), [H.bf('me'), H.bf('op'), H.bf('op2'), H.skips()]);
});

console.log('"Whenever a player donates a permanent to another player, the donating player draws a card, gains 1 life, and creates three Treasure tokens" (a2278 game 10: "trigger event never happens in play")');
row('Elusen, the Giving (donates)', () => {
  { const H = table(['Elusen, the Giving', 'Plains x20']); const g = H.G('me');
    H.put('me:Elusen, the Giving'); const h0 = g.you.hand.length, l0 = g.you.life;
    H.turn('me', {});
    const trs = H.log(/Elusen, the Giving triggers \(state_trigger\)/, 9);
    check('Elusen hands itself to op: op controls the trigger, the donor (me) draws, gains 1 and makes three Treasures, once', H.bf('me').filter(x => x === 'Treasure').length === 3 && !H.bf('op').includes('Treasure') && g.you.life === l0 + 1 && g.you.hand.length === h0 + 2 && trs.length === 1 && /^\[2\]/.test(trs[0] || ''), [H.bf('me'), H.bf('op'), H.life(), g.you.hand.length - h0, H.log(/Elusen/, 9)]); }
  { const H = table(['Harmless Offering', 'Hill Giant', 'Mountain x20'], ['Elusen, the Giving', 'Plains x8']);
    H.put('op:Elusen, the Giving'); H.put('me:Hill Giant'); H.cast('me:Harmless Offering');
    check('Harmless Offering gives Hill Giant to op: op\'s Elusen triggers, the Treasures are mine', H.bf('op').includes('Hill Giant') && H.bf('me').filter(x => x === 'Treasure').length === 3 && !H.bf('op').includes('Treasure') && H.life().includes('me=41'), [H.bf('me'), H.bf('op'), H.life()]); }
  { const H = table(['Control Magic', 'Island x20'], ['Elusen, the Giving', 'Hill Giant', 'Plains x8']);
    H.put('op:Elusen, the Giving'); const hg = H.put('op:Hill Giant'); H.cast('me:Control Magic', { aim: hg });
    check('a steal is no donation: no Treasures', H.bf('me').some(x => x === 'Hill Giant' || x === 'Elusen, the Giving') && !H.bf('me').includes('Treasure') && !H.bf('op').includes('Treasure'), [H.bf('me'), H.bf('op')]); }
});


console.log('Death or Glory is not cast with fewer than two creature cards in our graveyard (a426 game 48: cast on turn 3 with only Vampiric Tutor there)');
row('Death or Glory', () => {
  for (const [k, gyN] of [['no card', 0], ['a land', -1], ['one creature', 1], ['two creatures', 2]]) {
    const { log } = turn(['Death or Glory', 'Hill Giant x2', 'Plains x20'], null, (H, g) => {
      puts(H, 'me', 'Plains', 6); H.put('me:Death or Glory', 'hand');
      if (gyN < 0) H.put('me:Plains', 'graveyard');
      g.you.library.filter(o => o.def.name === 'Hill Giant').slice(0, Math.max(0, gyN)).forEach(o => g.move(o, 'graveyard'));
    });
    const cast = log.some(s => /cast Death or Glory/.test(s));
    check(`${k} in the graveyard: ${gyN === 2 ? 'cast' : 'not cast'}`, cast === (gyN === 2), log);
  }
});


console.log('Our +1/+1 counters do not aim at a creature of ours an opponent\'s Horobi destroys as it is targeted (a426 game 82: eight Szarel, Genesis Shepherd triggers at Tireless Provisioner, Innkeeper\'s Talent at the commander)');
row('Szarel, Genesis Shepherd', () => {
  { const H = table(['Szarel, Genesis Shepherd', 'Hill Giant', 'Evolving Wilds', 'Forest x20'], ["Horobi, Death's Wail", 'Plains x8']);
    H.put('me:Szarel, Genesis Shepherd'); H.put('me:Hill Giant'); H.put('me:Evolving Wilds'); H.put("op:Horobi, Death's Wail");
    H.turn('me', { main1: () => H.activate('me:Evolving Wilds') });
    check('"up to one other target creature": none, Hill Giant kept', H.bf('me').includes('Hill Giant') && H.log(/Szarel, Genesis Shepherd triggers \(sacrifice\)/, 9).length === 1 && !H.log(/fizzles/, 9).length, [H.bf('me'), H.log(/Szarel|Horobi|destroy|fizzle|targeting/, 9)]); }
  { const H = table(["Innkeeper's Talent", 'Hill Giant', 'Llanowar Elves', 'Forest x20'], ["Horobi, Death's Wail", 'Plains x8']);
    H.put("me:Innkeeper's Talent"); H.put('me:Hill Giant'); H.put('me:Llanowar Elves'); H.put("op:Horobi, Death's Wail");
    H.turn('me', {});
    check('"target creature you control" (required): the least valuable one, Llanowar Elves; Hill Giant kept', H.bf('me').includes('Hill Giant') && !H.bf('me').includes('Llanowar Elves'), [H.bf('me'), H.log(/Innkeeper|Horobi|destroy|targeting/, 9)]); }
});


console.log('Under another player\'s Pandemonium the entering creatures\' controller counts the damage it already aimed (a2310 game 20: two Warriors both at one Iron Myr, the second trigger fizzling)');
row('Pandemonium', () => {
  const H = table(['Raise the Alarm', 'Plains x20'], ['Pandemonium', 'Plains x8'], ['Llanowar Elves', 'Plains x8']);
  H.put('op:Pandemonium'); H.put('op2:Llanowar Elves'); const n0 = H.log(/./, 99999).length;
  H.cast('me:Raise the Alarm');
  const log = H.log(/./, 99999).slice(n0);
  check('one Soldier kills Llanowar Elves, the other goes elsewhere; nothing fizzles', !H.bf('op2').includes('Llanowar Elves') && !log.some(s => /fizzles/.test(s)) && log.filter(s => /me chooses the target/.test(s)).length === 2, log);
});


console.log('A blink is not spent on a creature whose enters trigger a Torpor Orb stops (a426 game 116: Displacer Kitten blinked Thassa\'s Oracle nine times beside our own Torpor Orb)');
row('Displacer Kitten', () => {
  for (const orb of [true, false]) {
    const H = table(['Displacer Kitten', 'Mulldrifter', 'Torpor Orb', 'Sol Ring', 'Island x20']);
    H.put('me:Displacer Kitten'); H.put('me:Mulldrifter'); if (orb) H.put('me:Torpor Orb'); const n0 = H.log(/./, 99999).length;
    H.cast('me:Sol Ring');
    const log = H.log(/./, 99999).slice(n0);
    if (orb) check('Torpor Orb out: Mulldrifter not blinked', !log.some(s => /exile Mulldrifter|targeting Mulldrifter/.test(s)), log);
    else check('no Torpor Orb: Mulldrifter blinked, draws 2', log.some(s => /exile Mulldrifter/.test(s)) && log.some(s => /draws 2/.test(s)), log);
  }
});


console.log('"Exile target attacking creature unless its controller pays {X}" (a2403 game 6: Excise cast for X=1, a gap, nothing exiled)');
row('Excise', () => {
  for (const lands of [0, 3]) {
    const H = table(['Excise', 'Plains x20'], ['Hill Giant', 'Plains x8']);
    puts(H, 'me', 'Plains', 5); const hg = H.put('op:Hill Giant'); puts(H, 'op', 'Plains', lands); hg.attacking = true;
    H.cast('me:Excise', { aim: hg, x: 2 });
    if (lands) check('op with 3 lands pays {2}: Hill Giant stays', hg.zone === 'battlefield' && H.log(/op pays \{2\}/, 4).length === 1 && !H.skips().length, [hg.zone, H.log(/Excise|pays|exile/, 6), H.skips()]);
    else check('op with no mana: Hill Giant exiled, no gap', hg.zone === 'exile' && !H.skips().length, [hg.zone, H.skips()]);
  }
});


console.log('"Destroy all creatures target player controls. For each creature that died this way, that player creates two 1/1 red Goblin creature tokens." (a2403 game 81: Mogg Infestation a filter gap, never cast)');
row('Mogg Infestation', () => {
  const { H, log } = turn(['Mogg Infestation', 'Mountain x20'], ['Hill Giant x3', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 5); H.put('me:Mogg Infestation', 'hand'); puts(H, 'op', 'Hill Giant', 3);
  });
  check('cast at the opponent with three Hill Giants: destroyed, six Goblins for them, no gap', log.some(s => /cast Mogg Infestation/.test(s)) && !H.bf('op').includes('Hill Giant') && H.bf('op').filter(x => x === 'Goblin').length === 6 && !H.skips().length, [log, H.bf('op'), H.skips()]);
});


console.log('Twinflame is not cast with no creature of ours it may target (a2403 game 30: cast for nothing, the one creature under Lightning Greaves)');
row('Twinflame', () => {
  for (const greaves of [true, false]) {
    const { log } = turn(['Twinflame', 'Hill Giant', 'Lightning Greaves', 'Mountain x20'], null, (H, g) => {
      puts(H, 'me', 'Mountain', 2); H.put('me:Twinflame', 'hand'); const hg = H.put('me:Hill Giant');
      if (greaves) { const lg = H.put('me:Lightning Greaves'); lg.attachedTo = hg; g.dirty(); }
    });
    const cast = log.some(s => /cast Twinflame/.test(s));
    check(greaves ? 'Hill Giant under Lightning Greaves: not cast' : 'Hill Giant open: cast, copied', greaves ? !cast : cast && log.some(s => /create a token copy of Hill Giant/.test(s)), log);
  }
});


console.log('A Torpor Orb is not cast while more of our creatures than the opponents\' have enters triggers (a426 game 116: cast by the Shorikai deck beside its own Thassa\'s Oracle)');
row('Torpor Orb', () => {
  for (const mine of [true, false]) {
    const { log } = turn(['Torpor Orb', 'Mulldrifter x2', 'Hill Giant', 'Island x20'], null, (H, g) => {
      puts(H, 'me', 'Island', 1); H.put('me:Torpor Orb', 'hand');
      const mds = g.you.library.filter(o => o.def.name === 'Mulldrifter');
      if (mine) { g.move(mds[0], 'battlefield'); g.move(mds[1], 'hand'); } else H.put('me:Hill Giant');
    });
    const cast = log.some(s => /cast Torpor Orb/.test(s));
    check(mine ? 'two Mulldrifters of ours: Torpor Orb not cast' : 'no enters triggers of ours: Torpor Orb cast', cast === !mine, log);
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
