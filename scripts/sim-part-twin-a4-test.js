#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables: what their logs showed the engine misread or
// the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and checks the outcome the rules
// give. Card rows + IR: scripts/fixtures/parts/twin-a4-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-a4-cards.json')).cards.filter(c => c && c.row);

let passed = 0, failed = 0;
const F = require('../engine2/sim/filter');
const ER = require('../engine2/sim/effects');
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


console.log('Equip hosts priced by "Equip abilities ... that target enchanted creature cost less" are legal targets (a211 game 20)');
row('Strong Back', () => {
  const { H, g, log } = turn(['Dogmeat, Ever Loyal', 'Codsworth, Handy Helper', 'Lightning Greaves x2', 'Strong Back', 'Mountain x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Mountain', 6); const d = H.put('me:Dogmeat, Ever Loyal'); H.put('me:Lightning Greaves').attachedTo = d; H.put('me:Lightning Greaves');
    const hg = H.put('op:Hill Giant'); H.put('me:Strong Back').attachedTo = hg; H.put('me:Codsworth, Handy Helper').sick = true;
  });
  check('no equip aimed at the shrouded creature (no fizzle)', !did(log, /fizzles/), log.filter(s => /Equip|fizzle|targeting/.test(s)));
  check('the second Greaves goes on Codsworth', g.bf.some(o => o.def.name === 'Lightning Greaves' && o.attachedTo && o.attachedTo.def.name === 'Codsworth, Handy Helper'), g.bf.filter(o => o.attachedTo).map(o => o.def.name + '@' + o.attachedTo.def.name));
});
row('Strong Back (cast)', () => {
  for (const open of [false, true]) {
    const { H, g, log } = turn(['Dogmeat, Ever Loyal', 'Lightning Greaves', 'Strong Back', 'Grizzly Bears', 'Mountain x20'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 6); const d = H.put('me:Dogmeat, Ever Loyal'); H.put('me:Lightning Greaves').attachedTo = d; H.put('op:Hill Giant'); H.put('me:Strong Back', 'hand');
      if (open) H.put('me:Grizzly Bears');
    });
    const sb = g.bf.find(o => o.def.name === 'Strong Back');
    check(`a creature of ours it can enchant ${open}: ${open ? 'on Grizzly Bears' : 'not cast on the opponent\'s Hill Giant'}`, open ? !!sb && sb.attachedTo && sb.attachedTo.def.name === 'Grizzly Bears' : !sb, [sb && sb.attachedTo && sb.attachedTo.def.name, log.filter(s => /Strong Back/.test(s))]);
  }
});

console.log('A Class level that adds only a "when this Class becomes level N" trigger with no target waits (a211 game 33: Cleric Class)');
row('Cleric Class', () => {
  for (const gy of [false, true]) {
    const { H, g, log } = turn(['Cleric Class', 'Hill Giant', 'Plains x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 7); const c = H.put('me:Cleric Class'); c.level = 2; if (gy) H.put('me:Hill Giant', 'graveyard');
    });
    const c = g.bf.find(o => o.def.name === 'Cleric Class');
    check(`a creature card in the graveyard ${gy}: ${gy ? 'level 3, Hill Giant returned' : 'stays level 2'}`, gy ? c.level === 3 && H.bf('me').includes('Hill Giant') : c.level === 2 && !did(log, /no legal target/), [c.level, log.filter(s => /Cleric|legal/.test(s))]);
  }
});
row("Caretaker's Talent", () => {
  const { H, g } = turn(["Caretaker's Talent", 'Plains x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Plains', 7); H.put("me:Caretaker's Talent"); });
  check('no token of ours: no level 2 for its copy trigger', (g.bf.find(o => o.def.name === "Caretaker's Talent").level || 1) === 1, g.bf.find(o => o.def.name === "Caretaker's Talent").level);
});

console.log('Below 0 life but kept in the game ("You can\'t lose the game"): no loss of life is lethal any more (a211 game 2: Darksteel Angel)');
row('Darksteel Angel', () => {
  for (const life of [-5, 5]) {
    const { H, g, log } = turn(['Darksteel Angel', "Kodama's Reach", 'Forest x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Forest', 4); H.put('me:Darksteel Angel'); H.put('me:Forest', 'hand'); H.put("me:Kodama's Reach", 'hand'); g.you.life = life;
    });
    check(`life ${life}: the land played and Kodama's Reach cast`, did(log, /play Forest/) && did(log, /cast Kodama's Reach/) && !g.eliminated, log.filter(s => /^\[1\] (play|cast)/.test(s)));
  }
});

console.log('"You may pay N life. If you do, draw a card" is not paid for a draw the library can\'t give (a211 game 9: Call of the Ring)');
row('Call of the Ring', () => {
  for (const lib of [0, 5]) {
    const H = table(['Call of the Ring', 'Claim the Precious', 'Grizzly Bears', 'Swamp x20'], ['Hill Giant', 'Plains x8']); const g = H.G('me');
    H.put('me:Call of the Ring'); H.put('me:Grizzly Bears'); H.put('op:Hill Giant');
    g.you.hand.slice().forEach(o => g.move(o, 'exile'));
    while (g.you.library.length > lib) g.move(g.you.library[g.you.library.length - 1], 'exile');
    H.cast('me:Claim the Precious', { from: 'exile', aim: 'op:Hill Giant' });
    check(`library ${lib}: ${lib ? 'pays 2 life and draws' : 'does not pay (still in the game)'}`, lib ? g.you.life === 38 && g.you.library.length === lib - 1 : !g.eliminated && g.you.life === 40, [g.eliminated, g.you.life, H.log(/pays|draw/, 4)]);
  }
});

console.log('"Draw cards equal to its power" on entering counts the +1/+1 counters it enters with (a211 game 23: Prime Speaker Zegana decked Animar)');
row('Prime Speaker Zegana', () => {
  for (const lib of [12, 30]) {
    const { H, g, log } = turn(['Prime Speaker Zegana', 'Hill Giant', 'Island x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 3); puts(H, 'me', 'Forest', 3); H.put('me:Hill Giant').counters = { '+1/+1': 12 }; H.put('me:Prime Speaker Zegana', 'hand');
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');   // (+1: the draw step)
    });
    check(`library ${lib}: ${lib > 20 ? 'cast (draws 16)' : 'held (16 power, 12 cards)'}`, lib > 20 ? did(log, /cast Prime Speaker Zegana/) && !g.eliminated : !did(log, /cast Prime Speaker Zegana/) && !g.eliminated, [g.you.library.length, log.filter(s => /Zegana|draws/.test(s))]);
  }
});

console.log('"Choose target creature. Roll a six-sided die." (rows of removal): the AI aims at a foe\'s creature, not its own (a211 game 18)');
row('Six-Sided Die', () => {
  const H = table(['Six-Sided Die', 'Hill Giant', 'Forest x20'], ['Savannah Lions', 'Grizzly Bears', 'Plains x8']); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const hg = H.put('me:Hill Giant'); hg.isCommander = true; hg.counters = { '+1/+1': 4 }; H.put('op:Savannah Lions'); H.put('op:Grizzly Bears').counters = { '+1/+1': 3 };
  H.cast('me:Six-Sided Die');
  check('aimed at an opponent\'s creature', did(H.log(/targeting/, 3), /targeting op's/) && H.bf('me').includes('Hill Giant'), [H.log(/targeting|rolled/, 3), H.bf('me')]);
});

console.log('The Ring-bearer\'s attack loot ("draw a card, then discard a card") is a forced draw: no attack with it on an empty library (a211 game 9 replay)');
row('One Ring to Rule Them All', () => {
  for (const lib of [1, 10]) {
    const { H, g, log } = turn(['Hill Giant', 'Savannah Lions', 'Swamp x20'], ['Plains x8'], (H, g) => {
      const hg = H.put('me:Hill Giant'); H.put('me:Savannah Lions'); g.ringBearer = hg; g.ringLevel = 2;
      while (g.you.library.length > lib) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    const atk = log.find(s => /attack with/.test(s)) || '';
    check(`library ${lib - 1} after the draw step: ${lib > 1 ? 'the Ring-bearer attacks' : 'the Ring-bearer stays home, the other attacks'}`, !g.eliminated && /Savannah Lions/.test(atk) && (lib > 1 ? /Hill Giant/.test(atk) : !/Hill Giant/.test(atk)), [g.eliminated, atk]);
  }
});

console.log('"Target land you control becomes an X/X creature with haste until end of turn": an untapped land, one at a time, and it attacks (a305 game 9: Destiny Spinner)');
row('Destiny Spinner', () => {
  const { H, g, log } = turn(['Destiny Spinner x3', 'Forest x30'], ['Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 9); H.put('me:Destiny Spinner'); H.put('me:Destiny Spinner').sick = true; H.put('me:Destiny Spinner').sick = true;
  });
  const acts = log.filter(s => /activate Destiny Spinner/.test(s)).length, atk = log.find(s => /attack with/.test(s)) || '';
  check('one land animated, and it attacks', acts === 1 && /attack with Forest/.test(atk), [acts, atk]);
});

console.log('"You may pay life equal to its mana value. If you do, put it onto the battlefield": at least 5 life (and the amount paid) kept, and never for a card gone from the graveyard (a305 game 15: Lorcan, Warlock Collector)');
row('Lorcan, Warlock Collector', () => {
  for (const life of [40, 8, 'gone']) {
    const H = table(['Lorcan, Warlock Collector', 'Swamp x30'], ['Hill Giant', 'Plains x8']); const g = H.G('me'), o = H.G('op');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Lorcan, Warlock Collector'); if (life !== 'gone') g.you.life = life;
    const hg = H.find('op:Hill Giant'); o.move(hg, 'graveyard'); if (life === 'gone') o.move(hg, 'exile'); H.settle();
    const pays = life === 40;
    check(`life ${life}: ${pays ? 'pays 4, takes Hill Giant' : 'does not pay'}`, pays ? g.you.life === 36 && H.bf('me').includes('Hill Giant') : g.you.life === (life === 'gone' ? 40 : life), [g.you.life, H.bf('me'), H.log(/pays|pay /, 2)]);
  }
});

console.log('"You draw X cards and you lose X life, where X is the number of creatures you control" is no suicide (a305 game 5: Minions\' Murmurs at 10 life, 13 creatures)');
row("Minions' Murmurs", () => {
  for (const life of [10, 30]) {
    const { H, g, log } = turn(["Minions' Murmurs", 'Hill Giant x13', 'Swamp x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 5); puts(H, 'me', 'Hill Giant', 13); H.put("me:Minions' Murmurs", 'hand'); g.you.life = life;
    });
    check(`life ${life}: ${life > 13 ? 'cast, draws 13' : 'held'}`, !g.eliminated && (life > 13 ? did(log, /draws 13/) : !did(log, /cast Minions/)), [g.eliminated, log.filter(s => /Murmurs|draws/.test(s))]);
  }
});

console.log('"Remove two +1/+1 counters from this creature: Draw a card" is not paid with the counters keeping it alive (a305 game 11: Mindless Automaton)');
row('Mindless Automaton', () => {
  for (const n of [2, 4]) {
    const { H, g, log } = turn(['Mindless Automaton', 'Island x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Island', 3); H.put('me:Mindless Automaton').counters = { '+1/+1': n }; });
    check(`${n} counters: ${n > 2 ? 'draws' : 'kept, not activated'}`, H.bf('me').some(s => /Mindless Automaton/.test(s)) && did(log, /activate Mindless Automaton/) === (n > 2), log.filter(s => /Automaton/.test(s)));
  }
});

console.log('"{G}: Exile target card from a graveyard. If it was a creature card, …": a creature card of ours or an opponent\'s card, never our own other cards (a305 game 21: Scavenging Ooze)');
row('Scavenging Ooze', () => {
  const { H, g, log } = turn(['Scavenging Ooze', 'Cultivate', 'Hill Giant', 'Forest x20'], ['Cultivate', 'Plains x8'], (H, g) => {
    puts(H, 'me', 'Forest', 6); H.put('me:Scavenging Ooze'); H.put('me:Cultivate', 'graveyard'); H.put('me:Forest', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('op:Cultivate', 'graveyard');
  });
  const gy = H.z('me', 'graveyard');
  check('Hill Giant and the opponent\'s Cultivate exiled; our Cultivate and Forest stay', gy.includes('Cultivate') && gy.includes('Forest') && !gy.includes('Hill Giant') && !H.z('op', 'graveyard').includes('Cultivate'), [gy, log.filter(s => /exile/.test(s))]);
});

console.log('An activation that draws the library down below three cards waits (a305 game 37: Atreus, Impulsive Son, 24 experience counters, 26 cards)');
row('Atreus, Impulsive Son', () => {
  for (const lib of [26, 40]) {
    const { H, g, log } = turn(['Atreus, Impulsive Son', 'Island x20', 'Hill Giant x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Island', 4); H.put('me:Atreus, Impulsive Son'); g.you.pcounters = { experience: 24 };
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    check(`library ${lib}: ${lib > 27 ? 'activated' : 'not activated'}`, did(log, /activate Atreus/) === (lib > 27) && !g.eliminated, [g.you.library.length, log.filter(s => /Atreus|draws/.test(s))]);
  }
});

console.log('"(you|they) may pay 3 life. If (you do|they don\'t), return that card": nobody pays for a card already gone from the graveyard (a305 game 38: Meathook Massacre II)');
row('Meathook Massacre II', () => {
  for (const whose of ['me', 'op']) for (const gone of [false, true]) {
    const H = table(['Meathook Massacre II', 'Hill Giant', 'Swamp x30'], ['Hill Giant', 'Plains x8']); const g = H.G('me'), h = H.G(whose);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Meathook Massacre II'); const hg = H.put(whose + ':Hill Giant');
    h.move(hg, 'graveyard'); if (gone) h.move(hg, 'exile'); H.settle();
    const paid = h.you.life === 37;
    check(`${whose === 'me' ? 'our' : 'an opponent\'s'} Hill Giant${gone ? ' exiled first: no payment' : ': 3 life paid'}`, paid === !gone, [h.you.life, H.log(/pays|pay /, 2)]);
  }
});

console.log('"Remove a +1/+1 counter from a creature you control: …" is not paid with a creature\'s last counter keeping it alive (a305 game 37: Ghave, Guru of Spores killed itself)');
row('Ghave, Guru of Spores', () => {
  for (const giant of [false, true]) {
    const { H, g, log } = turn(['Ghave, Guru of Spores', 'Hill Giant', 'Swamp x20'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 3); const gh = H.put('me:Ghave, Guru of Spores'); gh.counters = { '+1/+1': 1 }; if (giant) H.put('me:Hill Giant').counters = { '+1/+1': 2 };
    });
    check(`${giant ? 'a Hill Giant with counters too: Ghave alive' : 'Ghave alone with one counter: alive'}`, H.bf('me').some(s => /^Ghave/.test(s)), [H.bf('me'), log.filter(s => /Ghave|removes|dies/.test(s))]);
  }
});

console.log('"Two target players each draw a card" with only two players left draws for us too: not into an empty library (a306 game 16: Gleaming Splendor)');
row('Gleaming Splendor', () => {
  for (const lib of [2, 30]) {
    const { H, g, log } = turn(['Gleaming Splendor', 'Plains x20', 'Hill Giant x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 4); H.put('me:Gleaming Splendor'); H.G('op2').eliminated = true; H.G('op2').you.life = 0;
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    check(`library ${lib}: ${lib > 3 ? 'activated' : 'not activated'}`, did(log, /activate Gleaming Splendor/) === (lib > 3) && !g.eliminated, [g.you.library.length, log.filter(s => /Splendor|draws/.test(s))]);
  }
});

console.log('Delve on a spell cast by escape: the escape\'s cards are not delved too (a306 game 6: Dig Through Time through Underworld Breach)');
row('Dig Through Time (escape)', () => {
  const H = table(['Underworld Breach', 'Dig Through Time', 'Hill Giant x5', 'Island x20']); const g = H.G('me');
  H.put('me:Underworld Breach'); puts(H, 'me', 'Island', 8); H.put('me:Dig Through Time', 'graveyard'); puts(H, 'me', 'Hill Giant', 0);
  for (let i = 0; i < 5; i++) H.put('me:Hill Giant', 'graveyard');
  const o = H.find('me:Dig Through Time', ['graveyard']), info = g.castable(o, 'escape');
  if (info) { g.cast(o, info); H.settle(); }
  check('escape exiles 3, delve 2, {6} paid, no gap', !!info && info.delve === 2 && g.bf.filter(x => x.tapped).length === 6 && !H.skips().some(s => /delve/.test(s)), [info && info.delve, g.bf.filter(x => x.tapped).length, H.skips()]);
});

console.log('"Proliferate X times" beside our "Whenever you proliferate, draw a card": not into an empty library (a306 game 72: Tam, the Possibility with Ezuri, Stalker of Spheres)');
row('Tam, the Possibility', () => {
  for (const lib of [5, 30]) {
    const { H, g, log } = turn(['Tam, the Possibility', 'Ezuri, Stalker of Spheres', 'Liliana of the Dark Realms', "Vraska, Betrayal's Sting", 'Tamiyo, Field Researcher', 'Chandra, Legacy of Fire', 'Hill Giant x30', 'Forest x20'], ['Plains x8'], (H, g) => {
      for (const l of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) H.put('me:' + l);
      for (const c of ['Tam, the Possibility', 'Ezuri, Stalker of Spheres', 'Liliana of the Dark Realms', "Vraska, Betrayal's Sting", 'Tamiyo, Field Researcher', 'Chandra, Legacy of Fire']) H.put('me:' + c);
      while (g.you.library.length > lib + 1) g.move(g.you.library[g.you.library.length - 1], 'exile');
    });
    check(`library ${lib}: ${lib > 10 ? 'Tam activated' : 'Tam not activated'}`, did(log, /activate Tam/) === (lib > 10) && !g.eliminated, [g.you.library.length, log.filter(s => /Tam|Ezuri|draws/.test(s)).slice(0, 6)]);
  }
});

console.log('"As long as equipped creature has defender, it can attack as though it didn\'t have defender" (a306: Warmonger\'s Chariot gap x289)');
row("Warmonger's Chariot", () => {
  for (const eq of [true, false]) {
    const H = table(["Warmonger's Chariot", 'Wall of Omens', 'Island x20']); const g = H.G('me');
    const w = H.put('me:Wall of Omens'); if (eq) H.put("me:Warmonger's Chariot").attachedTo = w; H.settle();
    check(`${eq ? 'equipped: may attack' : 'bare: defender holds'}, no gap`, (g.cantAttackWhy(w) == null) === eq && !H.skips().length, [g.cantAttackWhy(w), H.skips()]);
  }
});

console.log('Below 1 life, kept in the game by an opponent\'s Abyssal Persecutor: no sweeper that destroys it (a305 game 65: Rout)');
row('Rout', () => {
  for (const life of [-3, 20]) {
    const { H, g, log } = turn(['Rout', 'Plains x20'], ['Abyssal Persecutor', 'Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Plains', 6); H.put('me:Rout', 'hand'); H.put('op:Abyssal Persecutor'); H.put('op:Hill Giant'); g.you.life = life;
    });
    check(`life ${life}: ${life > 0 ? 'Rout cast' : 'Rout held, still in the game'}`, did(log, /cast Rout/) === (life > 0) && !g.eliminated, [g.eliminated, log.filter(s => /Rout|out/.test(s))]);
  }
});

console.log('A sweeper at low life counts an opponent\'s "its owner loses 2 life" for our own card it holds (a306 game 16: Force of Despair into Thieving Amalgam)');
row('Force of Despair', () => {
  for (const [life, held] of [[3, true], [10, false]]) {
    const H = table(['Force of Despair', 'Hill Giant x20', 'Swamp x20'], ['Thieving Amalgam', 'Blood Artist', 'Plains x8']); const g = H.G('me'), o = H.G('op');
    H.put('op:Thieving Amalgam').enteredTurn = 0; H.put('op:Blood Artist').enteredTurn = 0;   // (only the manifest entered this turn)
    const c = g.you.library.find(x => x.def.name === 'Hill Giant'); const p = o.borrow(g, c, 'quiet'); o.manifest(p, false);
    g.you.life = life; const sp = H.put('me:Force of Despair', 'hand');
    check(`Force of Despair at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, [o.bf.map(x => x.def.name + (x.stolen ? '*' : ''))]);
  }
});

console.log('A wipe counts an opponent\'s "whenever another creature dies" drain once for every creature it kills, not only theirs (a305 game 50: Hour of Revelation into Poison-Tip Archer and Blood Artist)');
row('Hour of Revelation', () => {
  for (const [life, held] of [[16, true], [30, false]]) {
    const H = mk({ me: ['Hour of Revelation', 'Swamp x20'], op: ['Poison-Tip Archer', 'Blood Artist', 'Hill Giant x4', 'Plains x8'], op2: ['Savannah Lions x6', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('op:Poison-Tip Archer'); H.put('op:Blood Artist'); puts(H, 'op', 'Hill Giant', 4); puts(H, 'op2', 'Savannah Lions', 6);
    g.you.life = life; const sp = H.put('me:Hour of Revelation', 'hand');
    check(`Hour of Revelation at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, [H.bf('op').length, H.bf('op2').length]);
  }
});

console.log('"Exile up to one target nonland card of each card type from your graveyard. Copy those cards. You may cast … total mana value 6 or less from among the copies" (a306 games 49, 55: Uldaros Theorix gap)');
row('Uldaros Theorix', () => {
  const { H, g, log } = turn(['Uldaros Theorix', 'Divination', 'Hill Giant', 'Island x30'], ['Plains x8'], (H, g) => {
    for (const l of ['Island', 'Island', 'Island', 'Swamp', 'Swamp', 'Swamp']) H.put('me:' + l);
    H.put('me:Divination', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Island', 'graveyard'); H.put('me:Uldaros Theorix', 'hand');
  });
  const tok = g.bf.find(o => o.def.name === 'Hill Giant');
  check('Hill Giant and Divination exiled, the land left; a Hill Giant copy cast (a token); Divination past the total of 6 not cast; no gap',
    did(log, /cast Uldaros Theorix/) && !!tok && tok.isToken && g.you.exile.some(o => o.def.name === 'Divination') && g.you.exile.some(o => o.def.name === 'Hill Giant')
      && g.you.graveyard.some(o => o.def.name === 'Island') && !did(log, /cast Divination/) && !H.skips().length, [log.filter(s => /Uldaros|exiles|cast|cop/.test(s)), H.skips()]);
});

console.log('"Choose target opponent. Until that player\'s next turn, they gain protection from everything and their life total can\'t change. All nonland permanents they control phase out." (a306 game 75: Teferi\'s Reproach gap; it gave its caster\'s own creature protection)');
row("Teferi's Reproach", () => {
  const H = table(["Teferi's Reproach", 'Plains x20'], ['Hill Giant', 'Wall of Omens', 'Plains x8'], ['Savannah Lions', 'Plains x8']); const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
  puts(H, 'me', 'Plains', 3); const hg = H.put('op:Hill Giant'), wo = H.put('op:Wall of Omens'), pl = H.put('op:Plains'), sl = H.put('op2:Savannah Lions');
  const sp = H.put("me:Teferi's Reproach", 'hand'); const info = g.castable(sp); g.cast(sp, info); H.settle();
  const tgt = [o, o2].find(h => h.you.protected) || null, other = tgt === o ? o2 : o;
  const mine = tgt === o ? [hg, wo] : [sl], land = tgt === o ? pl : null;
  check('one opponent: protected, life locked, its nonland permanents phased out, its land not; the other opponent and the caster untouched; no gap',
    !!tgt && tgt.lifeFrozen() && mine.every(x => x.phasedOut || x.zone === 'phased') && !(land && (land.phasedOut || land.zone === 'phased')) && !other.you.protected && !other.lifeFrozen() && !g.you.protected && !g.lifeFrozen() && !H.skips().length,
    [tgt && tgt.name, hg.zone, wo.zone, pl.zone, sl.zone, o.you.protected, o2.you.protected, g.you.protected, H.skips()]);
  if (tgt) { H.turn(tgt === o ? 'op' : 'op2');
    check('at that player\'s next turn: protection and the life lock end, the permanents phase in', !tgt.you.protected && !tgt.lifeFrozen() && mine.every(x => x.zone === 'battlefield' && !x.phasedOut), [tgt.you.protected, tgt.lifeFrozen(), mine.map(x => x.zone)]); }
});

console.log('"Whenever Miss Highwater deals combat damage to a player who doesn\'t have a contract counter, they may discard their hand. If they do, they draw seven cards and get a contract counter. … when they lose the game, for each artifact and creature they controlled, create a token that\'s a copy of it." (a306 games 36, 83: gap)');
row('Miss Highwater', () => {
  for (const keep of [1, 5]) {
    const { H, g, log } = turn(['Miss Highwater', 'Swamp x30'], ['Hill Giant', 'Ornithopter', 'Island x40'], (H, g) => {
      const mh = H.put('me:Miss Highwater'); mh.sick = false; H.put('op:Hill Giant').tapped = true; H.put('op:Ornithopter').tapped = true;
      for (const s of ['op', 'op2']) { const h = H.G(s); h.you.hand.slice(keep).forEach(x => h.move(x, 'library')); while (h.you.hand.length < keep) h.draw(1); }
    }, ['Plains x40']);
    const o = H.G('op'), o2 = H.G('op2'), h = [o, o2].find(x => (x.contracts || []).length) || null;
    if (keep === 1) {
      check('a hand of 1: wheeled (seven cards), a contract counter, no gap', did(log, /Miss Highwater triggers/) && !!h && h.you.hand.length === 7 && !H.skips().length, [log.filter(x => /Highwater|contract|discard/.test(x)), H.skips()]);
      if (h) { if (h === o2) H.put('op2:Ornithopter');   // (whichever opponent it hit holds an artifact creature as it loses)
        const want = h.bf.filter(x => h.isCreature(x) || x.def.types.has('artifact')).map(x => x.def.name).sort(), n0 = g.bf.filter(x => x.isToken).length;
        g.table.eliminate(h, 'test'); const toks = g.bf.filter(x => x.isToken).map(x => x.def.name).sort();
        check('that player loses: a token copy of each artifact and creature they controlled', want.length > 0 && toks.length === n0 + want.length && JSON.stringify(toks) === JSON.stringify(want), [want, toks]); }
    } else check('a hand of 5: kept, no contract', did(log, /Miss Highwater triggers/) && !h && !H.skips().length, [log.filter(x => /Highwater|contract|discard|keeps/.test(x)), H.skips()]);
  }
});

console.log('"Create a token that\'s a copy of target nonlegendary creature you control, except it has haste": no activation with no such creature (a305 game 81: Kiki-Jiki, Mirror Breaker tapped for "nothing to copy")');
row('Kiki-Jiki, Mirror Breaker', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Kiki-Jiki, Mirror Breaker', 'Fellwar Stone', 'Hill Giant', 'Mountain x30'], ['Plains x8'], (H, g) => {
      H.put('me:Kiki-Jiki, Mirror Breaker').sick = false; H.put('me:Fellwar Stone'); puts(H, 'me', 'Mountain', 3); if (giant) H.put('me:Hill Giant');
    });
    check(giant ? 'a Hill Giant: copied' : 'only a legend and a noncreature artifact: not activated', giant ? did(log, /token copy of Hill Giant/) : !did(log, /activate Kiki-Jiki|nothing to copy/), log.filter(x => /Kiki|copy/.test(x)));
  }
});

console.log('"{2}, {T}: You may copy the exiled card. If you do, you may cast the copy without paying its mana cost": not paid for with nothing imprinted (a305 rerun game 98: Isochron Scepter four times)');
row('Isochron Scepter', () => {
  for (const imp of [false, true]) {
    const { log } = turn(['Isochron Scepter', 'Lightning Bolt', 'Mountain x30'], ['Hill Giant', 'Plains x8'], (H, g) => {
      puts(H, 'me', 'Mountain', 3); H.put('op:Hill Giant');
      if (imp) { H.put('me:Lightning Bolt', 'hand'); const sc = H.put('me:Isochron Scepter', 'hand'); g.cast(sc, g.castable(sc)); H.settle(); } else H.put('me:Isochron Scepter');
    });
    check(imp ? 'Lightning Bolt imprinted: the copy cast' : 'nothing imprinted: not activated', imp ? did(log, /activate Isochron Scepter/) && did(log, /Lightning Bolt/) : !did(log, /activate Isochron Scepter/), log.filter(x => /Isochron|Bolt|copy/.test(x)));
  }
});

console.log('"As an additional cost to cast this spell, sacrifice a creature. Draw two cards." with only our commander to give up (a305 rerun game 66: Altar\'s Reap on Meren of Clan Nel Toth)');
row("Altar's Reap", () => {
  for (const giant of [false, true]) {
    const { g, log } = turn(["Altar's Reap", 'Meren of Clan Nel Toth', 'Hill Giant', 'Swamp x30'], ['Plains x8'], (H, g) => {
      puts(H, 'me', 'Swamp', 4); const m = H.put('me:Meren of Clan Nel Toth'); m.isCommander = true; g.commander = m; if (giant) H.put('me:Hill Giant'); H.put("me:Altar's Reap", 'hand');
    });
    const meren = g.bf.some(o => o.def.name === 'Meren of Clan Nel Toth');
    check(giant ? 'beside a Hill Giant: cast, the Giant given up' : 'only the commander: not cast', giant ? did(log, /cast Altar's Reap/) && meren : !did(log, /cast Altar's Reap/) && meren, log.filter(x => /Reap|sacrifice/.test(x)));
  }
});

console.log('A spell cast from an exile grant "pay life equal to that spell\'s mana value rather than pay its mana cost" counts that life with its own loss (a306 seed-99306 game 6: Ancient Craving off Xander\'s Pact at 7 life)');
row("Xander's Pact", () => {
  for (const life of [7, 20]) {
    const { g, log } = turn(["Xander's Pact", 'Swamp x30'], ['Ancient Craving', 'Island x20'], (H, g) => {
      puts(H, 'me', 'Swamp', 6); H.put("me:Xander's Pact", 'hand'); g.you.life = life;
      for (const s of ['op', 'op2']) { const h = H.G(s); const c = h.you.library.find(o => o.def.name === 'Ancient Craving'); if (c) { h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); } }
    }, ['Ancient Craving', 'Plains x20']);
    check(`life ${life}: ${life > 10 ? 'Ancient Craving cast for 4 life' : 'Ancient Craving not cast, alive'}`, did(log, /cast Xander's Pact/) && did(log, /\] cast Ancient Craving/) === (life > 10) && g.you.life > 0 && !g.eliminated, [g.you.life, g.eliminated, did(log, /\] cast Ancient Craving/), log.filter(x => /Pact|Craving|pay|life/.test(x)).slice(0, 14)]);
  }
});

console.log('A spell\'s own creature tokens meet an opponent\'s "whenever a creature enchanted player controls enters, that player loses 1 life" (a306 seed-99306 game 3: Slime Against Humanity at 1 life under Trespasser\'s Curse)');
row("Trespasser's Curse", () => {
  for (const [sp, life, held] of [['Slime Against Humanity', 1, true], ['Raise the Alarm', 2, true], ['Raise the Alarm', 3, false], ['Slime Against Humanity', 10, false]]) {
    const H = table([sp, 'Plains x30'], ["Trespasser's Curse", 'Island x20']); const g = H.G('me');
    H.put("op:Trespasser's Curse").enchantsPlayer = g; g.you.life = life; const c = H.put('me:' + sp, 'hand');
    check(`${sp} at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, c) === held);
  }
});

console.log('A dash cast faces the ordinary cast\'s life gates, its Treasure judged by the dash cost (a306 seed-99306 g66)');
row('Smaug, Wicked Worm', () => {
  for (const [life, cast] of [[1, false], [5, true]]) {
    const { g, log } = turn(['Smaug, Wicked Worm', 'Ragavan, Nimble Pilferer', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Smaug, Wicked Worm');
      ER.run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Treasure', types: 'Artifact — Treasure', predefined: true }, target: { who: 'you' }, text: 'Create a Treasure token.' }], { src: g.bf[0] }); H.settle();
      H.put('me:Swamp'); H.put('me:Ragavan, Nimble Pilferer', 'hand'); g.you.life = life; });
    check(`Ragavan off a Treasure at ${life} life beside our Smaug: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Ragavan/) === cast && g.you.life > 0, log.filter(x => /cast|life|out|Treasure/.test(x)));
  }
});

console.log('"This artifact\'s owner draws a card, then that player may put a land card from their hand onto the battlefield": the owner, a land only (a306 seed-99306 g44)');
row('Pendant of Prosperity', () => {
  const H = table(['Open into Wonder', 'Pendant of Prosperity', 'Island x30'], ['Open into Wonder', 'Island x8']); const g = H.G('me'), o = H.G('op');
  g.you.hand.slice().forEach(x => g.move(x, 'library')); o.you.hand.slice().forEach(x => o.move(x, 'library'));
  H.put('me:Pendant of Prosperity'); const p = o.bf.find(x => x.def.name === 'Pendant of Prosperity');
  check('Pendant: enters under the opponent\'s control', !!p, o.bf.map(x => x.def.name));
  H.put('me:Open into Wonder', 'hand'); H.put('op:Open into Wonder', 'hand'); const lands0 = g.bf.filter(x => x.def.isLand).length;
  ER.run(o, p.def.activated[0].a.effects, { src: p }); H.settle();
  check('Pendant: no Open into Wonder put onto the battlefield', ![...g.bf, ...o.bf].some(x => x.def.name === 'Open into Wonder'), [g.bf.map(x => x.def.name), o.bf.map(x => x.def.name)]);
  check('Pendant: the owner puts its drawn land', g.bf.filter(x => x.def.isLand).length === lands0 + 1 && g.you.hand.some(x => x.def.name === 'Open into Wonder'), [g.bf.map(x => x.def.name), g.you.hand.map(x => x.def.name)]);
});

console.log('A creature a spell\'s additional cost sacrifices pays the opponents\' dies tolls, a drain\'s gain coming back too (a306 seed-99306 g75)');
row('Vito, Thorn of the Dusk Rose', () => {
  for (const [life, vito, cast] of [[2, true, false], [2, false, true], [6, true, true]]) {
    const { g, log } = turn(["Altar's Reap", 'Savannah Lions', 'Swamp x30'], ['Blood Artist', 'Vito, Thorn of the Dusk Rose', 'Island x8'], (H, g) => {
      H.put('op:Blood Artist'); if (vito) H.put('op:Vito, Thorn of the Dusk Rose'); puts(H, 'me', 'Swamp', 2); H.put('me:Savannah Lions'); H.put("me:Altar's Reap", 'hand'); g.you.life = life; });
    check(`Altar's Reap at ${life} life into Blood Artist${vito ? ' and Vito' : ''}: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Altar's Reap/) === cast && g.you.life > 0, log.filter(x => /cast|life|out|sacrific/.test(x)));
  }
});

console.log('A cast that leaves no mana for an opponent\'s Rhystic Study pays for the draw drains it sets off (a306 seed-99306 g33)');
row('Queza, Augur of Agonies', () => {
  // (3 Mountains + the drawn Forest = 4: Hill Giant with nothing left for {1}; 4 Mountains + Forest: {1} paid)
  for (const [life, lands, cast] of [[1, 3, false], [1, 4, true], [5, 3, true]]) {
    const { g, log } = turn(['Hill Giant', 'Swamp x30'], ['Rhystic Study', 'Queza, Augur of Agonies', 'Island x8'], (H, g) => {
      H.put('op:Rhystic Study'); H.put('op:Queza, Augur of Agonies'); puts(H, 'me', 'Mountain', lands); H.put('me:Hill Giant', 'hand'); g.you.life = life; });
    check(`Hill Giant at ${life} life with ${lands} Mountains: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Hill Giant/) === cast && g.you.life > 0, log.filter(x => /cast|life|out|pay/.test(x)));
  }
});

console.log('Kratos\'s end-step damage for creatures that didn\'t attack sends them in, and holds a creature cast after combat (a306 seed-99306 g8)');
row('Kratos, God of War', () => {
  for (const [life, inPlay] of [[1, false], [1, true], [2, true]]) {
    const { g, log } = turn(['Kratos, God of War', 'Kediss, Emberclaw Familiar', 'Swamp x30'], ['Hill Giant x3', 'Island x8'], (H, g) => {
      puts(H, 'op', 'Hill Giant', 3); puts(H, 'me', 'Mountain', 3); H.put('me:Kediss, Emberclaw Familiar'); H.put('me:Kratos, God of War', inPlay ? 'battlefield' : 'hand'); g.you.life = life; });
    check(`Kratos ${inPlay ? 'in play' : 'cast'} at ${life} life beside Kediss: no lethal end step`, g.you.life > 0 && g.bf.some(o => o.def.name === 'Kratos, God of War'), log.filter(x => /cast|life|out|attack|damage/.test(x)));
  }
  for (const [life, cast] of [[1, false], [2, true]]) {
    const H = table(['Kratos, God of War', 'Hill Giant', 'Swamp x30']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    puts(H, 'me', 'Mountain', 4); H.put('me:Kratos, God of War'); H.put('me:Hill Giant', 'hand'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => {}, main2: () => real.mainPhase(g) }); const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`Hill Giant after combat under Kratos at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Hill Giant/) === cast && g.you.life > 0, log.filter(x => /cast|life|out|attack|damage/.test(x)));
  }
});

console.log('A delayed "either of those creatures deals combat damage" trigger is not read as a standing one by the attack deck-out check (a305 seed-77305 g53)');
row('Love on the Battlefield', () => {
  const { H, g, log } = turn(['Love on the Battlefield', 'Hill Giant x2', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Love on the Battlefield'); puts(H, 'me', 'Hill Giant', 2); });
  check('Love: no gap', H.skips().length === 0, H.skips());
  check('Love: both attackers get a +1/+1 counter', g.bf.filter(o => o.def.name === 'Hill Giant' && (o.counters || {})['+1/+1'] === 1).length === 2, log.filter(x => /Love|counter|attack/.test(x)));
});

console.log('Attackers sent at an opponent\'s Elesh Norn ("that source\'s controller loses 2 life unless they pay {1}") are cut to what our life and mana bear (a305 seed-77305 g13)');
row('Elesh Norn // The Argent Etchings', () => {
  for (const [life, lands, want] of [[6, 0, 2], [6, 2, 4], [6, 5, 5], [11, 0, 5]]) {
    const H = table(['Hill Giant x5', 'Swamp x30'], ['Elesh Norn // The Argent Etchings', 'Island x8']); const g = H.G('me'), o = H.G('op');
    H.put('op:Elesh Norn // The Argent Etchings'); const gs = []; for (let i = 0; i < 5; i++) gs.push(H.put('me:Hill Giant')); puts(H, 'me', 'Swamp', lands); g.you.life = life;
    const real = makePilot(), p = Object.assign({}, real, { chooseAttackers0: g => { const pl = g.attackPlan = new Map(), seat = g.opps.find(x => x.game === o); for (const a of gs) pl.set(a, seat); return gs.slice(); } });
    const out = p.chooseAttackersT.call(p, g);
    check(`five Hill Giants at Elesh Norn's player, ${life} life and ${lands} mana: ${want} sent`, out.length === want, out.length);
  }
});

console.log('A cast that blinks an opponent\'s Norin the Wary pays for the enters damage its return sets off (a305 seed-77305 g40)');
row('Norin the Wary', () => {
  for (const [life, ojer, cast] of [[3, true, false], [1, false, false], [2, false, true]]) {
    const { g, log } = turn(['Hill Giant', 'Swamp x30'], ['Norin the Wary', 'General Kreat, the Boltbringer', 'Ojer Axonil, Deepest Might // Temple of Power', 'Island x8'], (H, g) => {
      H.put('op:Norin the Wary'); H.put('op:General Kreat, the Boltbringer'); if (ojer) H.put('op:Ojer Axonil, Deepest Might // Temple of Power');
      puts(H, 'me', 'Mountain', 3); H.put('me:Hill Giant', 'hand'); g.you.life = life; });
    check(`Hill Giant at ${life} life into Norin and Kreat${ojer ? ' and Ojer Axonil' : ''}: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Hill Giant/) === cast && g.you.life > 0, log.filter(x => /cast|life|out|Norin|Kreat/.test(x)));
  }
});

console.log('A pact\'s upkeep price is judged by the lands an untap cap lets us untap (a306 seed-77306 g84: Pact of Negation under our own Winter Orb)');
row('Pact of Negation', () => {
  const { pactUnpayable } = require('../engine2/sim/pilot');
  for (const [orb, tapped, bad] of [[true, 7, true], [true, 2, false], [false, 7, false]]) {
    const H = table(['Pact of Negation', 'Winter Orb', 'Island x30']); const g = H.G('me');
    const isl = []; for (let i = 0; i < 7; i++) isl.push(H.put('me:Island')); if (orb) H.put('me:Winter Orb');
    for (let i = 0; i < tapped; i++) isl[i].tapped = true;
    const pact = H.put('me:Pact of Negation', 'hand');
    check(`Pact with ${tapped} of 7 Islands tapped${orb ? ' under Winter Orb' : ''}: ${bad ? 'unpayable' : 'payable'}`, typeof pactUnpayable === 'function' && pactUnpayable(g, pact.def) === bad, typeof pactUnpayable === 'function' && pactUnpayable(g, pact.def));
  }
});

console.log('A turn whose end step would cost us the game is ended first by our own end-the-turn ability (a306 seed-77306 g32: Final Fortune with Obeka)');
row('Obeka, Brute Chronologist', () => {
  const H = table(['Final Fortune', 'Obeka, Brute Chronologist', 'Mountain x30']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  puts(H, 'me', 'Mountain', 3); H.put('me:Obeka, Brute Chronologist'); const ff = H.put('me:Final Fortune', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => { if (ff.zone === 'hand') { g.cast(ff, g.castable(ff)); H.settle(); } else real.mainPhase(g); }, main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('Obeka: the extra turn is ended before its end step, still in the game', !g.over && !g.lost && did(log, /activate Obeka/) && did(log, /extra turn/), log.filter(x => /Turn|cast|lose|end|Obeka|out/.test(x)));
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('Obeka: no Final Fortune loss left waiting for a later end step', !g.over && !(g.endStep || []).some(f => f && f.losesGame), (g.endStep || []).length);
});

console.log('A land drop whose own landfall draws pay an opponent\'s draw toll waits when that is our life (a306 seed-77306 g100)');
row('Nissa, Leyline Tamer', () => {
  for (const [life, play] of [[2, false], [4, true]]) {
    const { g, log } = turn(['Nissa, Leyline Tamer', 'Swamp x30'], ['Scrawling Crawler', 'Island x8'], (H, g) => { H.put('op:Scrawling Crawler'); H.put('me:Nissa, Leyline Tamer'); H.put('me:Swamp', 'hand'); g.you.life = life; });
    check(`a Swamp at ${life} life (1 after the draw step's toll) beside our Nissa under Scrawling Crawler: ${play ? 'played' : 'held'}, alive`, did(log, /\] play Swamp/) === play && g.you.life > 0, log.filter(x => /play|life|out|Crawler|Nissa/.test(x)));
  }
});

console.log('A pump\'s Phyrexian mana is paid in life only while 20 life or more is left (a306 seed-77306 g24)');
row('Moltensteel Dragon', () => {
  for (const [life, mtn, want] of [[30, 0, 20], [12, 3, 12]]) {
    const { g, log } = turn(['Moltensteel Dragon', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Moltensteel Dragon'); puts(H, 'me', 'Mountain', mtn); g.you.life = life; });
    check(`Moltensteel Dragon at ${life} life with ${mtn} Mountains: pumped down to ${want}, no lower`, g.you.life === want, [g.you.life, log.filter(x => /pays 2 life/.test(x)).length]);
  }
});

console.log('Text boxes exchanged: the moved words\' short name "Loran" (of "Loran of the Third Path") names the new holder (a305 seed-88305 g6, Exchange of Words)');
row('Loran of the Third Path', () => {
  const H = table(['Hero of Bretagard', 'Loran of the Third Path', 'Plains x20']); const g = H.G('me');
  const hero = H.put('me:Hero of Bretagard'), loran = H.put('me:Loran of the Third Path');
  require('../engine2/sim/text-fx').boxSwap(g, hero, loran, null, true);
  const TE = require('../engine2/sim/read/trigger_etb');
  const recs = (hero.def.triggers || []).filter(r => r.a && r.a.trigger && r.a.trigger.event === 'etb' && !r.keyword);
  check('Hero: holds Loran\'s enters trigger', recs.length === 1, (hero.def.triggers || []).map(r => r.a && r.a.text));
  check('Hero: that trigger reads (its own enters)', recs.length === 1 && !TE.read(recs[0], hero.def).unread, recs.map(r => [r.a.text, TE.read(r, hero.def).unread]));
});

console.log('Mana Vault\'s {4} untap is paid when its tapped draw-step damage is near our life (a305 seed-88305 g2)');
row('Mana Vault', () => {
  for (const [life, untap] of [[1, true], [30, false]]) {
    let v = null;
    const { g, log } = turn(['Mana Vault', 'Plains x30'], ['Island x8'], (H, g) => { v = H.put('me:Mana Vault'); v.tapped = true; puts(H, 'me', 'Plains', 4); g.you.life = life; });
    check(`a tapped Mana Vault at ${life} life with 4 Plains: ${untap ? 'untapped for {4}, alive' : 'left tapped (1 damage)'}`, untap ? (did(log, /pays \{4\}/) && g.you.life === life) : (!did(log, /pays \{4\}/) && g.you.life === life - 1), log.filter(x => /Vault|pay|untap|damage|out/.test(x)));
  }
});

console.log('When one creature dying costs us our life, no attacker goes where a creature can block it (a305 seed-88305 g15: Bastion of Remembrance)');
row('Bastion of Remembrance', () => {
  for (const [life, bastion, want] of [[1, true, 0], [2, true, 1], [3, true, 2], [1, false, 2]]) {
    const H = table(['Hill Giant', 'Serra Angel', 'Swamp x30'], ['Gilded Goose', 'Bastion of Remembrance', 'Island x8']); const g = H.G('me'), o = H.G('op');
    H.put('op:Gilded Goose'); if (bastion) H.put('op:Bastion of Remembrance'); const gs = [H.put('me:Hill Giant'), H.put('me:Serra Angel')]; g.you.life = life; g.table.active = g;
    const real = makePilot(), p = Object.assign({}, real, { chooseAttackers0: g => { const pl = g.attackPlan = new Map(), seat = g.opps.find(x => x.game === o); for (const a of gs) pl.set(a, seat); return gs.slice(); } });
    const out = p.chooseAttackers.call(p, g);
    check(`Hill Giant and Serra Angel at the Gilded Goose's player, ${life} life${bastion ? ' under Bastion' : ''}: ${want} sent`, out.length === want, out.map(x => x.def.name));
  }
});

console.log('An opponent\'s emblem\'s dies drain counts, and each blockable attacker is a death (a306 seed-99406 g57: Sephiroth\'s emblem, The Fantastic Four at 2 life)');
row('Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel', () => {
  for (const [life, em, want] of [[1, true, 0], [1, false, 1]]) {
    const H = table(['Hill Giant', 'Swamp x30'], ['Gilded Goose', 'Island x8']); const g = H.G('me'), o = H.G('op'), o2 = H.G('op2');
    H.put('op:Gilded Goose');
    if (em) o2.addEmblem({ from: 'Sephiroth, One-Winged Angel', text: 'Whenever a creature dies, target opponent loses 1 life and you gain 1 life.', trigger: { a: { kind: 'triggered', trigger: { event: 'dies', subject: { types: ['creature'], controller: 'any' }, controller_scope: 'any' }, effects: [{ op: 'drain', n: { kind: 'fixed', value: 1 }, target: { who: 'target_opponent', n_targets: 1 } }], text: 'Whenever a creature dies, target opponent loses 1 life and you gain 1 life.' } } });
    const gs = [H.put('me:Hill Giant')]; g.you.life = life; g.table.active = g;
    const real = makePilot(), p = Object.assign({}, real, { chooseAttackers0: g => { const pl = g.attackPlan = new Map(), seat = g.opps.find(x => x.game === o); for (const a of gs) pl.set(a, seat); return gs.slice(); } });
    const out = p.chooseAttackers.call(p, g);
    check(`Hill Giant at the Goose's player, ${life} life${em ? ' under the emblem' : ''}: ${want} sent`, out.length === want, out.map(x => x.def.name));
  }
});

console.log('No "you may pay … If you do, you … lose N life" paid when that loss is our life (a306 seed-99406 g33: Eye of Vecna at 1 life)');
row('Eye of Vecna', () => {
  for (const [life, pay] of [[1, false], [2, false], [10, true]]) {
    const { g, log } = turn(['Eye of Vecna', 'Plains x30'], ['Island x8'], (H, g) => { H.put('me:Eye of Vecna'); puts(H, 'me', 'Plains', 3); g.you.life = life; });
    check(`Eye of Vecna's upkeep at ${life} life: ${pay ? 'paid' : 'not paid'}, alive`, did(log, /pays \{2\}/) === pay && g.you.life > 0, log.filter(x => /Eye|pay|out/.test(x)));
  }
});

console.log('Our own cast trigger\'s draws pay an opponent\'s draw toll (a306 seed-99406 g56: Archmage Emeritus under Sheoldred, the Apocalypse)');
row('Archmage Emeritus', () => {
  // (the draw step's Sheoldred toll first: 5 → 3, 9 → 7)
  for (const [life, cast] of [[5, false], [9, true]]) {
    const { g, log } = turn(['Archmage Emeritus', 'Lava Spike', 'Island x30'], ['Sheoldred, the Apocalypse', 'Plains x8'], (H, g) => {
      H.put('op:Sheoldred, the Apocalypse'); H.put('me:Archmage Emeritus'); puts(H, 'me', 'Mountain', 2); H.put('me:Lava Spike', 'hand'); g.you.life = life; });
    check(`Lava Spike beside Archmage Emeritus under Sheoldred at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Lava Spike/) === cast && g.you.life > 1, log.filter(x => /cast|Sheoldred|out/.test(x)));
  }
});

console.log('A permanent whose entering sets off our own -1/-1 to their creatures pays their dies drains (a306 seed-99406 g82: Doomwake Giant into Poison-Tip Archer)');
row('Doomwake Giant', () => {
  for (const [life, cast] of [[4, false], [12, true]]) {
    const { g, log } = turn(['Doomwake Giant', 'Pacifism', 'Plains x30'], ['Poison-Tip Archer', 'Island x8'], (H, g) => { const o = H.G('op');
      H.put('me:Doomwake Giant'); H.put('op:Poison-Tip Archer');
      ER.run(o, [{ op: 'create_token', n: { kind: 'fixed', value: 4 }, token: { name: 'Squirrel', types: 'Creature — Squirrel', pt: '1/1', colors: ['G'] }, target: { who: 'you' }, text: 'Create four 1/1 green Squirrel creature tokens.' }], { src: o.bf[0] }); H.settle();
      puts(H, 'me', 'Plains', 2); H.put('me:Pacifism', 'hand'); g.you.life = life; });
    check(`Pacifism beside Doomwake Giant at ${life} life into the Archer and four 1/1s: ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Pacifism/) === cast && g.you.life > 0, log.filter(x => /cast|Archer|out/.test(x)));
  }
});

console.log('A creature at home under "can\'t be blocked as long as defending player controls an artifact" while its controller attacks two players: no defending player, not a gap (a305 seed-55305 g86: Scrapdiver Serpent ×29)');
row('Scrapdiver Serpent', () => {
  const H = table(['Scrapdiver Serpent', 'Hill Giant', 'Gray Ogre', 'Island x20'], ['Sol Ring', 'Forest x20'], ['Forest x20']);
  const s = H.put('me:Scrapdiver Serpent'); const a = H.put('me:Hill Giant'), b = H.put('me:Gray Ogre'); for (const x of [s, a, b]) x.sick = false; H.put('op:Sol Ring');
  H.turn('me', { attack: [['me:Hill Giant', 'op'], ['me:Gray Ogre', 'op2']] });
  const gaps = H.skips().filter(x => /Scrapdiver/.test(x));
  check('no "condition not read" gap for the Serpent at home', gaps.length === 0, gaps);
  const H2 = table(['Scrapdiver Serpent', 'Hill Giant', 'Island x20'], ['Sol Ring', 'Gray Ogre', 'Forest x20'], ['Forest x20']);
  const s2 = H2.put('me:Scrapdiver Serpent'); const a2 = H2.put('me:Hill Giant'); s2.sick = a2.sick = false; H2.put('op:Sol Ring'); H2.put('op:Gray Ogre');
  H2.turn('me', { attack: [['me:Scrapdiver Serpent', 'op'], ['me:Hill Giant', 'op2']], blocks: { 'op:Gray Ogre': 'me:Scrapdiver Serpent' } });
  check('attacking the artifact player beside an attack at another: still unblockable (op takes 5)', H2.G('op').you.life === 35, H2.G('op').you.life);
});

console.log('Demonic Consultation is not cast as a plain tutor: a singleton name in the top six exiles the whole library (a306 seed-55306 g23, g91: Najeela decked on turn 2)');
row('Demonic Consultation', () => {
  const { g, log } = turn(['Demonic Consultation', 'Hill Giant', 'Gray Ogre', 'Swamp x40'], null, (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Demonic Consultation', 'hand'); });
  check('no win on an empty library: Consultation held', !did(log, /\] cast Demonic Consultation/) && g.you.library.length > 6, log.filter(x => /cast|exile/.test(x)));
});

console.log('Immortal Coil ("When there are no cards in your graveyard, you lose the game") is not cast into an empty graveyard (a306 seed-55306 g58: Jodah lost on the spot)');
row('Immortal Coil', () => {
  for (const gy of [0, 3]) {
    const { g, log } = turn(['Immortal Coil', 'Hill Giant', 'Swamp x40'], null, (H, g) => { puts(H, 'me', 'Swamp', 4); H.put('me:Immortal Coil', 'hand'); for (let i = 0; i < gy; i++) H.put('me:Hill Giant', 'graveyard'); });
    check(`graveyard of ${gy}: Coil ${gy ? 'cast' : 'held'}, still in the game`, did(log, /\] cast Immortal Coil/) === !!gy && !g.you.lost && !g.eliminated, log.filter(x => /cast|lose/.test(x)));
  }
});

console.log('Our own Spiteful Visions ("Whenever a player draws a card, this enchantment deals 1 damage to that player") is a toll on our draws (a306 seed-55306 g46: Crushing Disappointment at 3 life, dead)');
row('Spiteful Visions', () => {
  for (const [life, cast] of [[4, false], [10, true]]) {
    const { g, log } = turn(['Spiteful Visions', 'Crushing Disappointment', 'Swamp x40'], null, (H, g) => { H.put('me:Spiteful Visions'); puts(H, 'me', 'Swamp', 4); H.put('me:Crushing Disappointment', 'hand'); g.you.life = life; });
    check(`at ${life} life: Crushing Disappointment ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Crushing Disappointment/) === cast && g.you.life > 0, log.filter(x => /cast|life|out/.test(x)));
  }
});

console.log('An opponent\'s Marchesa\'s Decree ("Whenever a creature attacks you …, that creature\'s controller loses 1 life") is a toll on each attacker sent at it (a305 seed-66305 g64: Kaalia at 2 life, three attackers, dead)');
row("Marchesa's Decree", () => {
  for (const [life, want] of [[2, 1], [3, 2], [5, 3]]) {
    const H = table(['Hill Giant x3', 'Swamp x30'], ["Marchesa's Decree", 'Island x8']); const g = H.G('me'), o = H.G('op');
    H.put("op:Marchesa's Decree"); const gs = []; for (let i = 0; i < 3; i++) gs.push(H.put('me:Hill Giant')); g.you.life = life;
    const real = makePilot(), p = Object.assign({}, real, { chooseAttackers0: g => { const pl = g.attackPlan = new Map(), seat = g.opps.find(x => x.game === o); for (const a of gs) pl.set(a, seat); return gs.slice(); } });
    const out = p.chooseAttackersT.call(p, g);
    check(`three Hill Giants at the Decree's player at ${life} life: ${want} sent`, out.length === want, out.length);
  }
});

console.log('Slumbering Trudge put onto the battlefield uncast: X is 0, three stun counters (a305 seed-66305 g95: "counter amount: three minus X" gap)');
row('Slumbering Trudge', () => {
  const H = table(['Slumbering Trudge', 'Forest x20']); const g = H.G('me'); const t = H.put('me:Slumbering Trudge', 'hand'); g.move(t, 'battlefield'); H.settle();
  check('put from the hand: 3 stun counters, tapped, no gap', ((t.counters || {}).stun || 0) === 3 && !!t.tapped && !H.skips().some(x => /Trudge/.test(x)), [t.counters, t.tapped, H.skips()]);
  const H2 = table(['Slumbering Trudge', 'Forest x20']); const t2 = H2.cast('me:Slumbering Trudge', { x: 1 });
  check('cast for X=1: 2 stun counters, tapped', ((t2.counters || {}).stun || 0) === 2 && !!t2.tapped, [t2.counters, t2.tapped]);
});

console.log('No creature sacrificed for mana while each death of ours drains us (a306 seed-66306 g13: Sliver Queen paid by Basal Sliver\'s sacrifice of its own tokens into Blood Artist, 10 life to 0)');
row('Basal Sliver', () => {
  for (const artist of [true, false]) {
    const { g, log } = turn(['Sliver Queen', 'Basal Sliver', 'Swamp x30'], artist ? ['Blood Artist', 'Island x8'] : null, (H, g) => {
      const q = H.put('me:Sliver Queen'); H.put('me:Basal Sliver'); q.sick = false; puts(H, 'me', 'Swamp', 2); if (artist) H.put('op:Blood Artist'); g.you.life = 10; });
    const sacs = log.filter(x => /sacrifice (?:Sliver|Basal)/.test(x)).length;
    if (artist) check('opponent\'s Blood Artist: no Sliver sacrificed for mana, life kept', sacs === 0 && g.you.life >= 9, [sacs, g.you.life, log.filter(x => /activate|sacrifice/.test(x)).slice(0, 6)]);
    else check('no drain: Queen still activated (Swamps)', did(log, /activate Sliver Queen/), log.filter(x => /activate|sacrifice/.test(x)).slice(0, 6));
  }
});

console.log('Rupture\'s damage to each player, the sacrificed creature\'s power, is a self-loss (a306 seed-66306 g39: Duskana at 1 life, dead)');
row('Rupture', () => {
  for (const [life, cast] of [[3, false]]) {
    const { g, log } = turn(['Rupture', 'Hill Giant', 'Mountain x30'], ['Gray Ogre x3', 'Island x8'], (H, g) => {
      H.put('me:Hill Giant'); puts(H, 'me', 'Mountain', 3); H.put('me:Rupture', 'hand'); for (let i = 0; i < 3; i++) H.put('op:Gray Ogre'); g.you.life = life; });
    check(`at ${life} life, a Hill Giant to sacrifice: Rupture ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Rupture/) === cast && g.you.life > 0, log.filter(x => /cast|attack|out/.test(x)));
  }
});

console.log('Painful Truths\' converge loss, at least the colours of its own pips, is a self-loss (a306 seed-66306 g97: Worf at 1 life, dead)');
row('Painful Truths', () => {
  const { g, log } = turn(['Painful Truths', 'Swamp x30'], null, (H, g) => { puts(H, 'me', 'Swamp', 3); H.put('me:Painful Truths', 'hand'); g.you.life = 1; });
  check('at 1 life: Painful Truths held, alive', !did(log, /\] cast Painful Truths/) && g.you.life > 0, log.filter(x => /cast|out/.test(x)));
});

console.log('Corpse Augur\'s "you draw X and lose X, X the creature cards in target player\'s graveyard" aims at a player it does not kill us with (a306 seed-66306 g78: Gisa at 3 life aimed it at nine cards)');
row('Corpse Augur', () => {
  for (const [life, want] of [[3, 0], [20, 6]]) {
    const H = table(['Corpse Augur', 'Hill Giant x5', 'Swamp x20'], ['Gray Ogre x5', 'Plains x8']); const g = H.G('me');
    for (let i = 0; i < 5; i++) H.put('op:Gray Ogre', 'graveyard'); for (let i = 0; i < 5; i++) H.put('me:Hill Giant', 'graveyard');
    const a = H.put('me:Corpse Augur'); g.you.life = life; const h0 = g.you.hand.length; g.move(a, 'graveyard'); H.settle();
    check(`at ${life} life (ours 6 with the Augur, op 5, op2 none): draws ${want}, alive`, g.you.hand.length - h0 === want && g.you.life === life - want, [g.you.hand.length - h0, g.you.life]);
  }
});

console.log('Undead Sprinter\'s "cast this card from your graveyard if a non-Zombie creature died this turn" is read (a306 seed-66306 g24, g59: condition gap ×38)');
row('Undead Sprinter', () => {
  for (const [who, ok] of [['Hill Giant', true], ['Walking Corpse', false]]) {
    const H = table(['Undead Sprinter', 'Hill Giant', 'Walking Corpse', 'Swamp x20']); const g = H.G('me');
    const sp = H.put('me:Undead Sprinter', 'graveyard'); puts(H, 'me', 'Swamp', 3); let can = null;
    H.turn('me', { main1: () => { const v = H.put('me:' + who); g.move(v, 'graveyard'); H.settle(); can = g.castSelfOk(sp); }, main2: () => {} });
    check(`a ${who} died this turn: castable from the graveyard ${ok}, no gap`, can === ok && !H.skips().some(x => /Sprinter/.test(x)), [can, H.skips()]);
  }
});

console.log('A Pact\'s upkeep colour that only Phyrexian Tower\'s creature sacrifice makes is no source of it (a305 seed-77405 g60: Slaughter Pact, lost at the upkeep)');
row('Phyrexian Tower', () => {
  const P = require('../engine2/sim/pilot');
  for (const [land, unpay] of [['Phyrexian Tower', true], ['Swamp', false]]) {
    const H = table(['Slaughter Pact', 'Phyrexian Tower', 'Memnite', 'Mountain x20', 'Swamp x5']); const g = H.G('me');
    H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:' + land); H.put('me:Memnite'); const sp = H.put('me:Slaughter Pact', 'hand');
    check(`two Mountains and a ${land}: Slaughter Pact's {2}{B} ${unpay ? 'unpayable' : 'payable'}`, P.pactUnpayable(g, sp.def) === unpay, P.pactUnpayable(g, sp.def));
  }
});

console.log('An opponent\'s The Frightful Four ("that player loses life equal to that spell\'s mana value") is a toll on our first noncreature spell (a305 seed-77405 g86: Night\'s Whisper at 3 life, dead)');
row('The Frightful Four', () => {
  for (const [life, cast] of [[4, false], [10, true]]) {
    const { g, log } = turn(["Night's Whisper", 'Swamp x30'], ['The Frightful Four', 'Island x8'], (H, g) => { H.put('op:The Frightful Four'); puts(H, 'me', 'Swamp', 2); H.put("me:Night's Whisper", 'hand'); g.you.life = life; });
    check(`at ${life} life: Night's Whisper ${cast ? 'cast' : 'held'}, alive`, did(log, /\] cast Night's Whisper/) === cast && g.you.life > 0, log.filter(x => /cast|life|out/.test(x)));
  }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
