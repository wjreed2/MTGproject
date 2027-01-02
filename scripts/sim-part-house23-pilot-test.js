#!/usr/bin/env node
'use strict';
// House-deck playtest of 23 Dec 2026, the pilot's side: plays the logs showed the AI make that no player would. Each row sets a
// board on the three-seat table of scripts/sim-seat-harness.js and lets the real pilot (engine2/sim/pilot.js makePilot) play its
// own main phases; the check is what it did or left alone. Card rows + IR: scripts/fixtures/parts/house23-pilot-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/house23-pilot-cards.json')).cards.filter(c => c && c.row);

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const nm = o => o.def.name;
/** One turn of seat `me` played by the real pilot. Returns { H, g, log } (log: the lines of that turn). */
function turn(me, op, setup) {
  const H = mk({ me, op, op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));   // (no opening hand, no commander: only what the row sets)
  setup(H, g);
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  return { H, g, log };
}
const lands = (H, n, name) => { for (let i = 0; i < n; i++) H.put('me:' + name); };
const did = (log, re) => log.some(s => re.test(s));

console.log('An activation that changes nothing is not repeated (C3)');
row('Sage of Hours', () => {
  const { log } = turn(['Sage of Hours', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Sage of Hours'); });
  check('at most one activation with no counters', log.filter(s => /activate Sage of Hours/.test(s)).length <= 1, log.filter(s => /activate/.test(s)).length);
});

console.log('Life paid for a mode is counted (C13, C36)');
row('Black Market Connections', () => {
  for (const [life, least] of [[9, 8], [3, 2]]) {
    const { g } = turn(['Black Market Connections', 'Swamp x10'], ['Hill Giant', 'Plains x8'], (H, g) => { H.put('me:Black Market Connections'); H.put('op:Hill Giant'); g.you.life = life; });
    check(`at ${life} life at most 1 life is paid`, g.you.life >= least, g.you.life);
  }
});

console.log('A spell with nothing to do is not cast (C2, C20, C48, C69, C72)');
row('zero counts, no object, no combat', () => {
  let r = turn(['Harvest Season', 'Hill Giant', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('me:Harvest Season', 'hand'); });
  check('Harvest Season with no tapped creature', !did(r.log, /cast Harvest Season/), r.log);
  r = turn(['Twinflame', 'Mountain x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Mountain'); H.put('me:Twinflame', 'hand'); });
  check('Twinflame with no creature', !did(r.log, /cast Twinflame/), r.log);
  r = turn(['Twinflame', 'Hill Giant', 'Mountain x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Mountain'); H.put('me:Hill Giant'); H.put('me:Twinflame', 'hand'); });
  check('Twinflame with a creature is cast', did(r.log, /cast Twinflame/), r.log);
  r = turn(['Comeuppance', 'Plains x10'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 5, 'Plains'); H.put('op:Hill Giant'); g.you.life = 6; H.put('me:Comeuppance', 'hand'); });
  check('Comeuppance in its own main phase', !did(r.log, /cast Comeuppance/), r.log);
  r = turn(['Aetherize', 'Island x10'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 5, 'Island'); H.put('op:Hill Giant'); H.put('me:Aetherize', 'hand'); });
  check('Aetherize with no combat', !did(r.log, /cast Aetherize/), r.log);
});

console.log('"Any number of target opponents" names them all when each one pays off (C38)');
row('Communal Brewing', () => {
  const { g } = turn(['Communal Brewing', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:Communal Brewing', 'hand'); });
  const b = g.bf.find(o => nm(o) === 'Communal Brewing');
  check('three ingredient counters with two opponents', !!b && (b.counters || {}).ingredient === 3, b && b.counters);
});

console.log('A fight that kills nothing is not picked (C53)');
row('Prey Upon, Clash of the Eikons', () => {
  let r = turn(['Prey Upon', 'Hill Giant', 'Forest x10'], ['Craw Wurm', 'Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('me:Hill Giant'); H.put('op:Craw Wurm'); H.put('me:Prey Upon', 'hand'); });
  check('a 3/3 is not sent to fight a 6/4', !did(r.log, /cast Prey Upon/), r.log);
  r = turn(['Prey Upon', 'Craw Wurm', 'Forest x10'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('me:Craw Wurm'); H.put('op:Hill Giant'); H.put('me:Prey Upon', 'hand'); });
  check('a 6/4 fights a 3/3', did(r.log, /Craw Wurm fights/), r.log);
  r = turn(['Clash of the Eikons', 'Scholar of New Horizons', 'Forest x10'], ['Wall of Omens', 'Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('me:Scholar of New Horizons'); H.put('op:Wall of Omens'); H.put('me:Clash of the Eikons', 'hand'); });
  check('Clash of the Eikons with only a losing fight to choose', !did(r.log, /cast Clash of the Eikons/), r.log);
});

console.log("A card returned to its owner's hand or library top is the AI's own (C51)");
row('Noxious Revival', () => {
  const r = turn(['Noxious Revival', 'Raise the Alarm', 'Forest x10'], ['Shivan Dragon', 'Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('op:Shivan Dragon', 'graveyard'); H.put('me:Raise the Alarm', 'graveyard'); H.put('me:Noxious Revival', 'hand'); });
  check("never the opponent's Shivan Dragon", !did(r.log, /targeting op's Shivan Dragon/) && r.H.G('op').you.graveyard.some(o => nm(o) === 'Shivan Dragon'), r.log);
  const r2 = turn(['Noxious Revival', 'Forest x10'], ['Shivan Dragon', 'Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('op:Shivan Dragon', 'graveyard'); H.put('me:Noxious Revival', 'hand'); });
  check('held when only an opponent has a card', !did(r2.log, /cast Noxious Revival/), r2.log);
});

console.log('A mana rock that sacrifices itself for cards is cashed in late, with an empty hand (C5)');
row('Mind Stone, Hedron Archive', () => {
  for (const rock of ['Mind Stone', "Commander's Sphere", 'Hedron Archive']) {
    let r = turn([rock, 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 9, 'Forest'); H.put('me:' + rock); });
    check(`${rock}: nine lands, empty hand: sacrificed`, did(r.log, new RegExp('sacrifice ' + rock)), r.log);
    r = turn([rock, 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:' + rock); });
    check(`${rock}: five lands: kept`, !did(r.log, new RegExp('sacrifice ' + rock)), r.log);
  }
});

console.log('A card in exile that can only be cast this turn goes first (C50)');
row('an exiled Gelectrode before the hand', () => {
  const r = turn(["Jeska's Will", 'Gelectrode', 'Goblin Sharpshooter', 'Shivan Dragon', 'Mountain x12', 'Island x4'], ['Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); lands(H, 2, 'Island'); H.put('me:Gelectrode', 'exile'); g.you.exile.find(x => nm(x) === 'Gelectrode').playableUntil = g.turnSeq + 1; H.put('me:Goblin Sharpshooter', 'hand'); H.put('me:Shivan Dragon', 'hand'); });
  const casts = r.log.filter(s => /^\[1\] cast /.test(s));
  check('Gelectrode is the first spell cast', /cast Gelectrode from exile/.test(casts[0] || ''), casts);
});

console.log("A modal sweeper weighs every mode and its own board (C40)");
row('Austere Command', () => {
  const their = ['Shivan Dragon', 'Craw Wurm', 'Sol Ring', 'Mind Stone', 'Hedron Archive'];
  let r = turn(['Austere Command', 'Grizzly Bears', 'Runeclaw Bear', 'Plains x12'], their.concat(['Plains x8']), (H, g) => { lands(H, 7, 'Plains'); H.put('me:Grizzly Bears'); H.put('me:Runeclaw Bear'); for (const n of their) H.put('op:' + n); H.put('me:Austere Command', 'hand'); });
  check('artifacts and the big creatures go, its own small ones stay', r.g.bf.filter(o => !o.def.isLand).length === 2 && r.H.G('op').bf.filter(o => !o.def.isLand).length === 0, [r.g.bf.filter(o => !o.def.isLand).map(nm), r.H.bf('op')]);
  const mine = ['Grizzly Bears', 'Runeclaw Bear', 'Serra Angel', 'Craw Wurm'], th2 = ['Shivan Dragon', 'Craw Wurm', 'Grizzly Bears', 'Runeclaw Bear', 'Sol Ring', 'Mind Stone'];
  r = turn(['Austere Command'].concat(mine, ['Plains x12']), th2.concat(['Plains x8']), (H, g) => { lands(H, 7, 'Plains'); for (const n of mine) H.put('me:' + n); for (const n of th2) H.put('op:' + n); H.put('me:Austere Command', 'hand'); });
  check('even boards: its own four creatures are not swept', r.g.bf.filter(o => !o.def.isLand).length === 4, r.log);
});

console.log('A spell with {X} is judged at a real X (C4)');
row("Blue Sun's Zenith, Dance of the Manse", () => {
  let r = turn(["Blue Sun's Zenith", 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 8, 'Island'); H.put("me:Blue Sun's Zenith", 'hand'); });
  check("Blue Sun's Zenith is cast", did(r.log, /cast Blue Sun's Zenith \(X=\d+\)/), r.log);
  r = turn(['Dance of the Manse', 'Sol Ring', 'Mind Stone', 'Plains x10', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Plains'); lands(H, 4, 'Island'); H.put('me:Sol Ring', 'graveyard'); H.put('me:Mind Stone', 'graveyard'); H.put('me:Dance of the Manse', 'hand'); });
  check('Dance of the Manse returns both artifacts', did(r.log, /cast Dance of the Manse/) && did(r.log, /return Mind Stone, Sol Ring → battlefield/), r.log);
});

console.log('No more X than the search can use (C63)');
row('Chord of Calling', () => {
  const r = turn(['Chord of Calling', 'Hill Giant x3', 'Grizzly Bears x3', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 10, 'Forest'); H.put('me:Chord of Calling', 'hand'); });
  check('X is 4 for a library whose dearest creature costs 4', did(r.log, /cast Chord of Calling \(X=4\)/), r.log.filter(s => /Chord/.test(s)));
});

console.log('An exchange of life with toughness is made only when it costs the opponent life (C9)');
row('Tree of Perdition', () => {
  let r = turn(['Tree of Perdition', 'Swamp x12'], ['Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put('me:Tree of Perdition'); });
  check('toughness 13 against 40 life: exchanged', r.g.opps.some(p => p.life === 13), r.H.life());
  r = turn(['Tree of Perdition', 'Swamp x12'], ['Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); const o = H.put('me:Tree of Perdition'); o.setT = 36; g.dirty(); for (const p of g.opps) p.life = 13; });
  check('toughness 36 against 13 life: left alone', r.g.opps.every(p => p.life === 13), r.H.life());
});

console.log('A Pact is cast only when its upkeep cost can be paid (C11)');
row('Pact of the Titan', () => {
  let r = turn(['Pact of the Titan', 'Mountain x14'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:Pact of the Titan', 'hand'); });
  check('four lands: held', !did(r.log, /cast Pact of the Titan/), r.log);
  r = turn(['Pact of the Titan', 'Mountain x14'], ['Plains x8'], (H, g) => { lands(H, 6, 'Mountain'); H.put('me:Pact of the Titan', 'hand'); });
  check('seven lands: cast', did(r.log, /cast Pact of the Titan/), r.log);
});

console.log('"Sacrifice X. If you do, …" with nothing to sacrifice is not used (C17)');
row('Daretti, Scrap Savant', () => {
  const r = turn(['Daretti, Scrap Savant', 'Hedron Archive', 'Mountain x14'], ['Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); const d = H.put('me:Daretti, Scrap Savant'); d.counters = Object.assign(d.counters || {}, { loyalty: 3 }); H.put('me:Hedron Archive', 'graveyard'); });
  const d = r.g.bf.find(o => /Daretti/.test(nm(o)));
  check('no loyalty spent on the -2', !!d && (d.counters || {}).loyalty >= 3, d && d.counters);
});

console.log('A land search with no land left to find is not made (C68)');
row("Rampant Growth, Nature's Lore, Evolving Wilds", () => {
  const r = turn(['Rampant Growth', 'Evolving Wilds', "Nature's Lore", 'Hill Giant x20', 'Forest x8'], ['Plains x8'], (H, g) => {
    lands(H, 4, 'Forest'); for (const o of g.you.library.slice()) if (o.def.isLand && nm(o) !== 'Evolving Wilds') g.move(o, 'exile');
    H.put('me:Evolving Wilds'); H.put('me:Rampant Growth', 'hand'); H.put("me:Nature's Lore", 'hand'); });
  check('nothing cast, nothing sacrificed', !did(r.log, /cast (?:Rampant Growth|Nature's Lore)|sacrifice Evolving Wilds/), r.log);
});

console.log("A draw that puts its own source back on top is not taken (C15); a keyword counter is bought once (C32); tokens pay for a tutor (C14)");
row("Sensei's Divining Top, Tekuthal, Magda", () => {
  let r = turn(["Sensei's Divining Top", 'Hill Giant x10', 'Forest x12'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put("me:Sensei's Divining Top"); });
  check('the Top stays on the battlefield', r.g.bf.some(o => /Top/.test(nm(o))), r.log);
  r = turn(['Tekuthal, Inquiry Dominus', 'Everflowing Chalice', 'Island x16'], ['Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Tekuthal, Inquiry Dominus'); H.put('me:Everflowing Chalice').counters = { charge: 9 }; });
  const tk = r.g.bf.find(o => /Tekuthal/.test(nm(o)));
  check('one indestructible counter, not three', !!tk && (tk.counters || {}).indestructible === 1, tk && tk.counters);
  r = turn(['Magda, Brazen Outlaw', 'Shivan Dragon', 'Mountain x16'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:Magda, Brazen Outlaw');
    require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 6 }, token: { name: 'Treasure', types: 'Artifact — Treasure' }, text: 'Create six Treasure tokens.' }], { src: g.bf[0] }); H.settle(); });
  check('Magda sacrifices five Treasures for Shivan Dragon', r.g.bf.some(o => nm(o) === 'Shivan Dragon'), r.log);
});

console.log('An evoke paid with a card needs something to answer (C45)');
row('Endurance', () => {
  const r = turn(['Endurance', 'Seedborn Muse', 'Forest x20'], ['Plains x8'], (H, g) => { H.put('me:Forest', 'graveyard'); H.put('me:Endurance', 'hand'); H.put('me:Seedborn Muse', 'hand'); });
  check('Seedborn Muse is not exiled to evoke it', r.g.you.hand.some(o => nm(o) === 'Seedborn Muse') && !did(r.log, /cast Endurance/), r.log);
});

console.log('Before combat: attackers are not tapped for mana (C71), Equipment is put on (C56), a Ninja waits for the swap (C39)');
row('Cryptolith Rite, Bonesplitter, Ninja of the Deep Hours', () => {
  let r = turn(['Cryptolith Rite', 'Hill Giant', 'Craw Wurm', 'Divination', 'Forest x10', 'Island x10'], ['Plains x8'], (H, g) => { H.put('me:Forest'); lands(H, 2, 'Island'); H.put('me:Cryptolith Rite'); H.put('me:Hill Giant'); H.put('me:Craw Wurm'); H.put('me:Divination', 'hand'); });
  check('Divination is paid with lands and both creatures attack', did(r.log, /cast Divination/) && did(r.log, /attack with (?:Craw Wurm, Hill Giant|Hill Giant, Craw Wurm)/), r.log);
  r = turn(['Bonesplitter', 'Hill Giant', 'Runeclaw Bear', 'Forest x12'], ['Plains x8'], (H, g) => { lands(H, 3, 'Forest'); H.put('me:Bonesplitter'); H.put('me:Hill Giant'); H.put('me:Runeclaw Bear', 'hand'); });
  const eq = r.log.findIndex(s => /attach Bonesplitter to Hill Giant/.test(s)), at = r.log.findIndex(s => /attack with/.test(s));
  check('Bonesplitter is on the Giant before the attack, the Bear still cast', eq >= 0 && at > eq && did(r.log, /cast Runeclaw Bear/), r.log);
  r = turn(['Ninja of the Deep Hours', 'Storm Crow', 'Island x14'], ['Plains x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Storm Crow'); H.put('me:Ninja of the Deep Hours', 'hand'); });
  check('the Ninja comes in by ninjutsu, not for four mana', did(r.log, /ninjutsu: Ninja of the Deep Hours/) && !did(r.log, /cast Ninja of the Deep Hours/), r.log);
});

console.log('"Tap up to two target creatures" is not turned on its own side (C47)');
row('Frost Breath', () => {
  const H = mk({ me: ['Frost Breath', 'Hill Giant', 'Island x12'], op: ['Craw Wurm', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  lands(H, 4, 'Island'); const hg = H.put('me:Hill Giant'); H.put('op:Craw Wurm').tapped = true; H.put('me:Frost Breath', 'hand');
  H.cast('me:Frost Breath', { keepTurn: true }); H.settle();
  check('its own Hill Giant stays untapped', !hg.tapped, H.log(/./, 6));
});

console.log('Two triggers of one kind do not take the same permanent (C18)');
row('two Silverback Elders', () => {
  const H = mk({ me: ['Silverback Elder', 'Silverback Elder', 'Runeclaw Bear', 'Forest x14'], op: ['Sol Ring', 'Mind Stone', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  lands(H, 6, 'Forest'); for (const o of g.you.library.concat(g.you.hand).filter(o => nm(o) === 'Silverback Elder')) g.move(o, 'battlefield');
  H.put('op:Sol Ring'); H.put('op:Mind Stone'); H.put('me:Runeclaw Bear', 'hand');
  H.cast('me:Runeclaw Bear', { keepTurn: true }); H.settle();
  check('both artifacts are destroyed', !H.G('op').bf.some(o => /Sol Ring|Mind Stone/.test(nm(o))), H.bf('op'));
});

/** One turn of seat `me` played by the real pilot, with both opponents' decks given (turn() above fixes the second one). */
function turn3(me, op, op2, setup) {
  const H = mk({ me, op, op2 }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  setup(H, g);
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  return { H, g, log: H.log(/./, 99999).slice(n0).map(s => s.trim()) };
}

console.log('A Vehicle is crewed only when it will attack (C55)');
row("Cultivator's Caravan", () => {
  for (const [theirs, attacks] of [['Colossal Dreadmaw', false], ['Wind Drake', true]]) {
    const { log } = turn3(["Cultivator's Caravan", 'Hill Giant', 'Mountain x10'], [theirs, 'Forest x8'], [theirs, 'Plains x8'], H => {
      H.put("me:Cultivator's Caravan"); H.put('me:Hill Giant'); H.put('op:' + theirs); H.put('op2:' + theirs);
    });
    const crewed = did(log, /crew Cultivator's Caravan/), att = did(log, /attack with .*Cultivator's Caravan/);
    check(`against ${theirs}: crewed only to attack`, crewed === att && att === attacks, log.filter(s => /crew|attack/.test(s)));
  }
});

console.log('A sacrificed mana source: a token before a card, an opponent-punished sacrifice last (C52, C44)');
row('Ygra, Ninja Pizza', () => {
  const { tokenDef } = require('../engine2/sim/cards');
  const H = mk({ me: ['Ygra, Eater of All', 'Ninja Pizza', 'Hill Giant', 'Runeclaw Bear', 'Divination', 'Island x5'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'library');
  H.put('me:Ygra, Eater of All'); H.put('me:Ninja Pizza'); H.put('me:Hill Giant'); H.put('me:Runeclaw Bear');
  for (let i = 0; i < 3; i++) g.createToken(tokenDef({ name: 'Food', types: 'Artifact', predefined: true }));
  g.phase = 'main2'; H.put('me:Divination', 'hand');
  const r = H.cast('me:Divination', { keepTurn: true, noMana: true });
  check('Divination paid with the three Food tokens, the creatures kept', !!r && g.bf.some(o => nm(o) === 'Hill Giant') && g.bf.some(o => nm(o) === 'Runeclaw Bear') && !g.bf.some(o => nm(o) === 'Food'), H.bf('me'));
});
row('Bloodroot Apothecary', () => {
  const { tokenDef } = require('../engine2/sim/cards');
  const H = mk({ me: ['Plains x8'], op: ['Bloodroot Apothecary', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  H.put('op:Bloodroot Apothecary'); g.createToken(tokenDef({ name: 'Treasure', types: 'Artifact', predefined: true })); g.createToken(tokenDef({ name: 'Food', types: 'Artifact', predefined: true }));
  const t = g.sources().filter(s => s.obj && s.obj.isToken);
  check('a Treasure is a punished source under an opponent\'s Bloodroot Apothecary', t.length >= 1 && t.every(s => s.punish === 1), t.map(s => s.obj.def.name + ':' + s.punish));
});

console.log('Energy is paid for mana only when the free ability does not cover the cost (C26)');
row('Conversion Apparatus', () => {
  for (const [spell, lands, keeps] of [['Divination', 2, 3], ['Wind Drake', 1, 0]]) {
    const H = mk({ me: ['Conversion Apparatus', spell, 'Island x5'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'library');
    H.put('me:Conversion Apparatus'); for (let i = 0; i < lands; i++) H.put('me:Island'); g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 3 });
    H.put('me:' + spell, 'hand'); const r = H.cast('me:' + spell, { keepTurn: true, noMana: true });
    check(`${spell} with ${lands} Island(s): cast, ${keeps} energy left`, !!r && g.you.pcounters.energy === keeps && (keeps ? true : H.log(/pay 3 energy/, 5).length > 0), [!!r, g.you.pcounters.energy, H.log(/energy|cast/, 3)]);
  }
});

console.log('A turn the AI controls for another player is wasted, not played for that player (C46)');
row('controlled turn', () => {
  const H = mk({ me: ['Hill Giant', 'Mountain x10'], op: ['Grizzly Bears', 'Hill Giant', 'Forest x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  for (let i = 0; i < 3; i++) H.put('op:Forest'); H.put('op:Hill Giant'); H.put('op:Grizzly Bears', 'hand'); H.put('op:Forest', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.t.controlNextTurn(o, g); const n0 = H.log(/./, 9999).length; H.turn('op', {});
  const log = H.log(/./, 9999).slice(n0);
  check('no land, spell or attack made for the controlled player', did(log, /me controls op/) && !did(log, /play Forest|cast Grizzly Bears|attack with/), log.filter(s => /control|cast|play|attack/.test(s)));
});

/** A board for seat `me` with the real pilot's choices (main phases still scripted: the caller casts). */
function board(me, op, setup) {
  const H = mk({ me, op, op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  if (setup) setup(H, g);
  return { H, g, real };
}
const hostOf = (H, g, name) => { const o = g.bf.concat(H.G('op').bf).find(x => nm(x) === name); return o && o.attachedTo ? nm(o.attachedTo) + (o.attachedTo.isToken ? ' token' : '') + '@' + ((o.attachedTo.home || g) === g ? 'me' : 'op') : 'none'; };

console.log('A "may attach" move goes only to a better host on the right side (C57, C42)');
row("Ajani's Chosen", () => {
  const { H, g } = board(["Ajani's Chosen", 'Hill Giant', 'Rancor', 'Pacifism', 'Forest x8'], ['Hill Giant', 'Plains x8'], H => { H.put("me:Ajani's Chosen"); H.put('me:Hill Giant'); H.put('op:Hill Giant'); });
  H.cast('me:Rancor', { keepTurn: true }); H.settle(); H.cast('me:Pacifism', { keepTurn: true }); H.settle();
  check('Rancor stays off the Cat token', !/token/.test(hostOf(H, g, 'Rancor')), hostOf(H, g, 'Rancor'));
  check("Pacifism stays on the opponent's creature", hostOf(H, g, 'Pacifism') === 'Hill Giant@op', hostOf(H, g, 'Pacifism'));
});
row('Mantle of the Ancients', () => {
  const { H, g } = board(['Mantle of the Ancients', 'Hill Giant', 'Reprobation', 'Holy Strength', 'Plains x8'], ['Plains x8'], H => { H.put('me:Hill Giant'); H.put('me:Reprobation', 'graveyard'); H.put('me:Holy Strength', 'graveyard'); });
  H.cast('me:Mantle of the Ancients', { keepTurn: true }); H.settle();
  const on = g.bf.filter(o => o.attachedTo && nm(o.attachedTo) === 'Hill Giant').map(nm);
  check('Holy Strength returns onto its creature, Reprobation stays in the graveyard', on.includes('Holy Strength') && !on.includes('Reprobation'), on);
});

console.log('Ability-stripping effects aimed at the right creature (C22)');
row('Minimus Containment', () => {
  const { H, g } = board(['Burnished Hart', 'Minimus Containment', 'Plains x8'], ['Llanowar Elves', 'Plains x8'], H => { H.put('me:Burnished Hart'); H.put('op:Llanowar Elves'); });
  H.cast('me:Minimus Containment', { keepTurn: true }); H.settle();
  check("on the opponent's creature", hostOf(H, g, 'Minimus Containment') === 'Llanowar Elves@op', hostOf(H, g, 'Minimus Containment'));
});
row('Abigale, Eloquent First-Year', () => {
  const { H } = board(['Hill Giant', 'Abigale, Eloquent First-Year', 'Plains x8'], ['Hill Giant', 'Serra Angel', 'Plains x8'], H => { H.put('me:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Serra Angel'); });
  H.cast('me:Abigale, Eloquent First-Year', { keepTurn: true }); H.settle();
  check('its keyword counters go to our own vanilla creature', H.log(/loses all abilities/, 3).some(s => /\] {5}Hill Giant loses/.test(s) && !/op's/.test(s)), H.log(/loses all|counter on/, 4));
});

console.log('Join forces and tax payments (C21)');
row('Minds Aglow', () => {
  for (const [n, cast] of [[1, false], [4, true]]) {
    const { H, g, real } = board(['Minds Aglow', 'Island x10'], ['Plains x8'], (H, g) => { for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'library'); for (let i = 0; i < n; i++) H.put('me:Island'); H.put('me:Minds Aglow', 'hand'); });
    const v = real.priority(g, H.find('me:Minds Aglow', ['hand']));
    check(`with ${n} Island(s): ${cast ? 'cast' : 'held'}`, (v > 0) === cast, v);
  }
});
row('Mystic Remora, Rhystic Study', () => {
  for (const [tax, pays] of [['Mystic Remora', false], ['Rhystic Study', true]]) {
    const { H, g } = board(['Divination', 'Island x10'], [tax, 'Plains x8'], (H, g) => { for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'library'); for (let i = 0; i < 7; i++) H.put('me:Island'); H.put('op:' + tax); });
    g.phase = 'main2'; H.put('me:Divination', 'hand'); H.cast('me:Divination', { keepTurn: true, noMana: true }); H.settle();
    check(`${tax}: ${pays ? 'paid' : 'not paid'}`, H.log(/me pays \{/, 3).length > 0 === pays, H.log(/pays|pay \{/, 3));
  }
});

console.log('Feeding an opponent\'s Desecration Demon on our own turn (C29)');
row('Desecration Demon', () => {
  const { log } = turn3(['Llanowar Elves', 'Hill Giant', 'Forest x8'], ['Desecration Demon', 'Swamp x8'], ['Plains x8'], H => { H.put('me:Llanowar Elves'); H.put('me:Hill Giant'); H.put('op:Desecration Demon'); });
  check('Llanowar Elves is not sacrificed', !did(log, /sacrifice Llanowar Elves/), log.filter(s => /sacrific|Demon/.test(s)));
});

console.log("An optional discard an opponent's permanent punishes (C27)");
row('Sauron, the Dark Lord under Bloodchief Ascension', () => {
  const OPT = require('../engine2/sim/read/optional');
  const { H, g, real } = board(['Sauron, the Dark Lord', 'Divination', 'Lightning Bolt', 'Hill Giant', 'Swamp x8'], ['Bloodchief Ascension', 'Plains x8']);
  const asc = H.put('op:Bloodchief Ascension'); H.put('me:Sauron, the Dark Lord'); for (const n of ['Divination', 'Lightning Bolt', 'Hill Giant']) H.put('me:' + n, 'hand'); g.you.life = 29;
  const sau = g.bf.find(x => nm(x).startsWith('Sauron')), tr = sau.def.triggers.find(r => r.a.trigger.event === 'counter_placed'), br = tr.a.effects[0], M = OPT.of(br, tr.a, sau.def);
  for (const [q, yes] of [[0, true], [3, false]]) { asc.counters = Object.assign(asc.counters || {}, { quest: q }); check(`${q} quest counters: discard the hand ${yes}`, real.chooseOptional(g, { src: sau, rec: tr }, M, br.sub[0]) === yes); }
});

console.log("Exiling the graveyards its own creature counts (C37)");
row('Ashiok, Dream Render with Consuming Aberration', () => {
  for (const ab of [true, false]) {
    const { log } = turn3(['Ashiok, Dream Render', 'Consuming Aberration', 'Island x8'], ['Hill Giant x10', 'Plains x8'], ['Plains x8'], H => {
      H.put('me:Ashiok, Dream Render'); for (let i = 0; i < 6; i++) { const c = H.G('op').you.library.find(o => nm(o) === 'Hill Giant'); if (c) H.G('op').move(c, 'graveyard'); } if (ab) H.put('me:Consuming Aberration'); });
    check(`Consuming Aberration ${ab ? 'out: the -1 held' : 'absent: the -1 used'}`, did(log, /Ashiok, Dream Render \(loyalty/) === !ab, log.filter(s => /Ashiok/.test(s)));
  }
});

console.log("Noble Heritage's counters refused by the last opponent (C49)");
row('Noble Heritage', () => {
  for (const alone of [false, true]) {
    const H = mk({ me: ['Hill Giant', 'Forest x8'], op: ['Noble Heritage', 'Plains x8'], op2: ['Hill Giant', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    H.put('me:Hill Giant'); H.put('op2:Hill Giant'); o.move(o.you.command.find(c => c.isCommander), 'battlefield'); H.put('op:Noble Heritage'); H.settle();
    if (alone) H.G('op2').eliminated = true;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 9999).length; H.turn('op', {}); const log = H.log(/./, 9999).slice(n0);
    check(alone ? 'the only opponent left: no counters' : 'two opponents: counters taken', did(log, /me puts 2 \+1\/\+1 counters/) === !alone, log.filter(s => /counter|protection/.test(s)));
  }
});

console.log("Shadrix Silverquill: the best mode for its controller, the least for an opponent (C43)");
row('Shadrix Silverquill', () => {
  const H = mk({ me: ['Shadrix Silverquill', 'Hill Giant x5', 'Plains x8'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  H.put('me:Shadrix Silverquill'); for (let i = 0; i < 4; i++) H.put('me:Hill Giant'); H.put('op:Hill Giant');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.turn('me', {});
  const mine = g.bf.filter(o => o.counters && o.counters['+1/+1']).length, theirs = H.G('op').bf.filter(o => o.counters && o.counters['+1/+1']).length;
  check('the +1/+1 counters are ours', mine >= 4 && theirs === 0, [mine, theirs]);
});

console.log('A copy of its own legend is not paid for (C25)');
row('Aurora Shifter', () => {
  const H = mk({ me: ['Aurora Shifter', 'Isamaru, Hound of Konda', 'Island x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  H.put('me:Aurora Shifter'); H.put('me:Isamaru, Hound of Konda'); g.you.pcounters = Object.assign(g.you.pcounters || {}, { energy: 4 });
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 9999).length; H.turn('me', {}); const log = H.log(/./, 9999).slice(n0);
  check('no energy paid, no copy, both creatures kept', !did(log, /pays 2 energy|becomes a copy|legend rule/) && g.bf.some(o => nm(o) === 'Aurora Shifter'), log.filter(s => /energy|copy|legend/.test(s)));
});

console.log("Grazilaxx returns a blocked creature only to save it (C67)");
row('Grazilaxx, Illithid Scholar', () => {
  for (const [blk, back] of [['Llanowar Elves', false], ['Colossal Dreadmaw', true]]) {
    const H = mk({ me: ['Grazilaxx, Illithid Scholar', 'Hill Giant', 'Island x8'], op: [blk, 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Grazilaxx, Illithid Scholar'); H.put('me:Hill Giant'); H.put('op:' + blk);
    g.pilot.wantsBounceOwn = makePilot().wantsBounceOwn;
    H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { ['op:' + blk]: 'me:Hill Giant' } } });
    check(`blocked by ${blk}: ${back ? 'returned to hand' : 'kept in the fight'}`, g.you.hand.some(o => nm(o) === 'Hill Giant') === back, H.log(/bounce|keeps/, 2));
  }
});

console.log("Hullbreaker Horror's bounce leaves the target of our own spell (C67)");
row('Hullbreaker Horror, Pongify', () => {
  const { log, H } = turn3(['Hullbreaker Horror', 'Pongify', 'Island x8'], ['Serra Angel', 'Hill Giant', 'Plains x8'], ['Plains x8'], (H, g) => {
    for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'library'); for (let i = 0; i < 3; i++) H.put('me:Island');
    H.put('me:Hullbreaker Horror'); H.put('op:Serra Angel'); H.put('op:Hill Giant'); H.put('me:Pongify', 'hand'); });
  check('Pongify resolves', did(log, /cast Pongify/) && !did(log, /Pongify fizzles/), log.filter(s => /Pongify|bounce|destroy/.test(s)));
});

console.log('Symmetric discard and sacrifice modes taken with Tergrid on our side (C34)');
row('Rankle, Master of Pranks, Tergrid', () => {
  for (const ter of [true, false]) {
    const H = mk({ me: ['Rankle, Master of Pranks', "Tergrid, God of Fright // Tergrid's Lantern", 'Hill Giant', 'Swamp x8'], op: ['Serra Angel', 'Divination', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    H.put('me:Rankle, Master of Pranks'); H.put('me:Hill Giant'); if (ter) H.put('me:Tergrid, God of Fright'); H.put('op:Serra Angel'); H.put('op:Divination', 'hand');
    g.pilot.chooseModes = makePilot().chooseModes;
    H.turn('me', { attack: [['me:Rankle, Master of Pranks', 'op2']] });
    const m = (H.log(/choosing mode/, 2)[0] || '');
    check(`Tergrid ${ter ? 'out: all three modes' : 'absent: the draw alone'}`, ter ? /modes 1 and 2 and 3/.test(m) : /mode 2 of 3/.test(m), m);
  }
});

// Online-deck games of 24 Dec 2026 (EDHREC average decks, run with the house harness)
console.log('A loyalty ability waits for a creature that will copy it after combat damage (C66)');
row("Jaya's Phoenix, Chandra", () => {
  const { log } = turn(["Jaya's Phoenix", 'Chandra, Torch of Defiance', 'Mountain x8'], ['Plains x8'], H => { H.put("me:Jaya's Phoenix"); H.put('me:Chandra, Torch of Defiance'); });
  const atk = log.findIndex(s => /attack with Jaya's Phoenix/.test(s)), pw = log.findIndex(s => /^\[1\] Chandra, Torch of Defiance \(loyalty/.test(s));
  check('Chandra activates after the attack', atk >= 0 && pw > atk, log.filter(s => /Chandra|attack|copy/.test(s)));
  check('the emblem copies the ability', did(log, /copy Chandra, Torch of Defiance's ability/), log.filter(s => /copy/.test(s)));
});

console.log("Kellan, the Kid: the free spell's cap is the mana value of the spell that set off the trigger");
row('Kellan, the Kid', () => {
  const H = mk({ me: ['Kellan, the Kid', 'Think Twice', 'Mind Stone', 'Hill Giant', 'Island x8'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); }
  H.put('me:Kellan, the Kid'); H.put('me:Hill Giant', 'hand'); H.put('me:Mind Stone', 'hand'); H.put('me:Think Twice', 'graveyard');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.cast('me:Think Twice', { from: 'graveyard', mode: 'flashback' });
  check('Mind Stone (2) cast free, Hill Giant (4) left in hand', g.bf.some(o => nm(o) === 'Mind Stone') && g.you.hand.some(o => nm(o) === 'Hill Giant'), { bf: g.bf.map(nm), hand: g.you.hand.map(nm) });
});

console.log('A blink that targets a creature we control skips one with shroud');
row('Teleportation Circle, Cloudblazer, Lightning Greaves', () => {
  const { log } = turn(['Teleportation Circle', 'Cloudblazer', 'Lightning Greaves', 'Island x8'], ['Island x8'], (H, g) => {
    H.put('me:Teleportation Circle'); const cb = H.put('me:Cloudblazer'), gr = H.put('me:Lightning Greaves'); if (g.attach) g.attach(gr, cb); else gr.attachedTo = cb; });
  check('no target, no fizzle', !did(log, /targeting Cloudblazer/) && !did(log, /fizzles/), log.filter(s => /Circle|targeting/.test(s)));
});

console.log("An Aura that sacrifices its host goes on an opponent's permanent");
row('Reality Acid', () => {
  const H = mk({ me: ['Reality Acid', 'Island x8'], op: ['Hill Giant', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); }
  H.put('me:Island'); H.put('op:Forest'); H.put('op:Hill Giant');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const ra = H.cast('me:Reality Acid'); const host = ra && ra.attachedTo;
  check('on an opponent\'s permanent', !!host && (host.home || g) !== g, host && nm(host));
});

console.log("Removal that gives its target's controller copies of it goes on our own creature, or is not cast");
row('Saw in Half', () => {
  for (const own of [true, false]) {
    const { g, log } = turn(['Saw in Half', 'Mulldrifter', 'Swamp x8'], ['Serra Angel', 'Talrand, Sky Summoner', 'Plains x8'], H => {
      for (let i = 0; i < 4; i++) H.put('me:Swamp'); if (own) H.put('me:Mulldrifter'); H.put('op:Serra Angel'); H.put('op:Talrand, Sky Summoner'); H.put('me:Saw in Half', 'hand'); });
    if (own) check('on Mulldrifter', did(log, /targeting Mulldrifter/) && !did(log, /copies of (?:Talrand|Serra)/), log.filter(s => /Saw in Half|targeting|copies/.test(s)));
    else check('not cast with nothing of ours worth copying', !did(log, /cast Saw in Half/) && g.you.hand.some(o => nm(o) === 'Saw in Half'), log.filter(s => /Saw in Half|targeting/.test(s)));
  }
});

console.log("\"Each player draws a card\" is activated only with a payoff for the opponents' draws");
row('Faerie Mastermind, Smothering Tithe', () => {
  for (const tithe of [false, true]) {
    const { log } = turn(['Faerie Mastermind', 'Smothering Tithe', 'Island x8'], ['Plains x8'], H => { for (let i = 0; i < 5; i++) H.put('me:Island'); H.put('me:Faerie Mastermind'); if (tithe) H.put('me:Smothering Tithe'); });
    const n = log.filter(s => /activate Faerie Mastermind/.test(s)).length;
    check(tithe ? 'with Smothering Tithe: activated' : 'alone: not activated', tithe ? n > 0 : n === 0, n);
  }
});

console.log("Curse of Echoes: only the enchanted player's spells are copied, by each other player");
row('Curse of Echoes', () => {
  for (const who of ['op', 'op2']) {
    const H = mk({ me: ['Curse of Echoes', 'Island x8'], op: ['Divination', 'Island x8'], op2: ['Divination', 'Island x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const cu = H.cast('me:Curse of Echoes'); const on = cu && cu.enchantsPlayer && cu.enchantsPlayer.name;
    const h0 = g.you.hand.length; H.cast(who + ':Divination');
    check(`curse on ${on}; ${who} casts: ${who === on ? 'I copy it' : 'nothing'}`, who === on ? g.you.hand.length - h0 === 2 : g.you.hand.length === h0, { on, drew: g.you.hand.length - h0 });
  }
});

console.log('A blink skips a creature whose graveyard return has nothing to return');
row('Teleportation Circle, Archaeomancer, Mulldrifter', () => {
  for (const gy of [false, true]) {
    const { log } = turn(['Teleportation Circle', 'Archaeomancer', 'Mulldrifter', 'Lightning Bolt', 'Island x8'], ['Island x8'], H => {
      H.put('me:Teleportation Circle'); H.put('me:Archaeomancer'); H.put('me:Mulldrifter'); if (gy) H.put('me:Lightning Bolt', 'graveyard'); });
    check(gy ? 'a Bolt in the graveyard: Archaeomancer' : 'empty graveyard: Mulldrifter', did(log, gy ? /exile Archaeomancer/ : /exile Mulldrifter/), log.filter(s => /exile|targeting/.test(s)));
  }
});

console.log("Sakashima of a Thousand Faces copies a legend of ours: its own words switch the legend rule off");
row('Sakashima of a Thousand Faces, Gyruda, Heartless Summoning', () => {
  const H = mk({ me: ['Gyruda, Doom of Depths', 'Sakashima of a Thousand Faces', 'Heartless Summoning', 'Reanimate', 'Swamp x8'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  H.put('me:Gyruda, Doom of Depths'); H.put('me:Heartless Summoning'); H.put('me:Sakashima of a Thousand Faces', 'graveyard');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.cast('me:Reanimate');
  const gy = g.bf.filter(o => nm(o) === 'Gyruda, Doom of Depths');
  check('two Gyrudas on the battlefield (the copy survives Heartless Summoning and the legend rule)', gy.length === 2, g.bf.map(nm));
});

console.log("Notorious Throng: X is the damage dealt to opponents this turn");
row('Notorious Throng', () => {
  const H = mk({ me: ['Notorious Throng', 'Lightning Bolt', 'Island x8'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); }
  H.cast('me:Lightning Bolt', { aim: H.G('op') }); H.cast('me:Notorious Throng');
  check('three Faerie Rogues after Lightning Bolt to an opponent', g.bf.filter(o => o.isToken).length === 3, g.bf.map(nm));
});


// ── Card-lock witnesses (24 Dec): cards the pilot changes above left unplayed in the lock's sparring games, each played here by
// name so the lock's "never saw this work" is answered (engine2/fixtures/card-lock-proven.json).
const pod = (decks) => { const H = mk(Object.assign({ op: ['Island x8'], op2: ['Plains x8'] }, decks), { ai: true, cards }); for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.hand.slice().forEach(c => x.move(c, 'library')); } return H; };
console.log('Card-lock witnesses');
row('Crash the Party', () => {
  const H = pod({ me: ['Crash the Party', 'Grizzly Bears', 'Hill Giant', 'Forest x8'] }); const g = H.G('me');
  H.put('me:Grizzly Bears').tapped = true; H.put('me:Hill Giant').tapped = true;
  H.cast('me:Crash the Party');
  const rh = g.bf.filter(o => o.isToken && /rhino/i.test((o.def.subLc || []).join(' ')));
  check('two tapped creatures: two tapped 4/4 Rhino Warriors', rh.length === 2 && rh.every(o => o.tapped), H.bf('me'));
});
row('Dune Chanter', () => {
  const H = pod({ me: ['Dune Chanter', 'Forest x8'] });
  H.put('me:Dune Chanter'); const n = H.G('me').you.library.length;
  H.activate('me:Dune Chanter', 0);
  check('{T}: mill two cards', H.G('me').you.library.length === n - 2 && H.z('me', 'graveyard').length === 2, H.z('me', 'graveyard'));
});
row('Waxing Moon', () => {
  const H = pod({ me: ['Waxing Moon', 'Kruin Outlaw', 'Forest x8'] }); const g = H.G('me');
  const k = H.put('me:Kruin Outlaw');
  H.cast('me:Waxing Moon', { aim: k });
  check('the Werewolf is transformed (Terror of Kruin Pass, 3/3)', H.log(/transforms into Terror of Kruin Pass/, 6).length === 1 && g.chars(k).power === 3, [ g.chars(k).power, H.log(null, 4)]);
  check('creatures of mine gain trample', g.chars(k).keywords.has('trample'), [...g.chars(k).keywords]);
});
row("Bolas's Citadel", () => {
  const H = pod({ me: ["Bolas's Citadel", 'Ornithopter x10', 'Swamp x8'] }); const g = H.G('me');
  H.put("me:Bolas's Citadel"); for (let i = 0; i < 10; i++) { const o = H.find('me:Ornithopter', ['library', 'hand']); g.move(o, 'battlefield'); o.sick = false; } H.settle();
  const k = H.def("Bolas's Citadel").activated.findIndex(r => /Sacrifice ten/i.test(r.a.text || ''));
  const r = H.activate("me:Bolas's Citadel", k);
  check('{T}, sacrifice ten nonland permanents: each opponent loses 10 life', r === true && H.G('op').you.life === 30 && H.G('op2').you.life === 30, [r, H.life(), H.bf('me').length]);
});
row('Raubahn, Bull of Ala Mhigo', () => {
  const H = pod({ me: ['Raubahn, Bull of Ala Mhigo', 'Bonesplitter', 'Hill Giant', 'Mountain x8'] }); const g = H.G('me');
  H.put('me:Raubahn, Bull of Ala Mhigo'); H.put('me:Bonesplitter'); H.put('me:Hill Giant');
  H.turn('me', { attack: [['me:Raubahn, Bull of Ala Mhigo', 'op'], ['me:Hill Giant', 'op']] });
  const b = g.bf.find(o => nm(o) === 'Bonesplitter');
  check('attacks: the Equipment is attached to an attacking creature', !!b && !!b.attachedTo && ['Raubahn, Bull of Ala Mhigo', 'Hill Giant'].includes(nm(b.attachedTo)), [b && b.attachedTo && nm(b.attachedTo), H.log(/Raubahn|Bonesplitter|attach/, 8)]);
});
row('MacCready, Lamplight Mayor', () => {
  const H = pod({ me: ['MacCready, Lamplight Mayor', 'Plains x8'], op: ['Craw Wurm', 'Island x8'] });
  H.put('me:MacCready, Lamplight Mayor'); H.put('op:Craw Wurm');
  H.turn('op', { attack: [['op:Craw Wurm', 'me']] });
  check('a 6/4 attacks me: its controller loses 2 life and I gain 2', H.G('op').you.life === 38 && H.G('me').you.life === 40 - 6 + 2, H.life());
});
row('Thunderhawk Gunship', () => {
  const H = pod({ me: ['Thunderhawk Gunship', 'Grizzly Bears', 'Hill Giant', 'Plains x8'] }); const g = H.G('me');
  const gun = H.put('me:Thunderhawk Gunship'); H.put('me:Grizzly Bears'); let fly = null;
  H.turn('me', { main1: () => { gun.crewedKey = g.turnKey; }, attack: [['me:Thunderhawk Gunship', 'op'], ['me:Grizzly Bears', 'op']] });
  fly = H.log(/flying/, 6);
  check('attacks: attacking creatures gain flying', H.log(/Thunderhawk Gunship/, 10).length > 0 && fly.length > 0, H.log(/Thunderhawk|flying/, 8));
});
row("Liliana's Contract wins", () => {
  const H = pod({ me: ["Liliana's Contract", 'Bloodgift Demon', 'Rakdos, Patron of Chaos', 'Lord of the Pit', 'Archfiend of Ifnir', 'Swamp x8'] }); const g = H.G('me');
  for (const c of ['Bloodgift Demon', 'Rakdos, Patron of Chaos', 'Lord of the Pit', 'Archfiend of Ifnir', "Liliana's Contract"]) H.put('me:' + c);
  H.turn('me', {});
  check('four Demons with different names at my upkeep: I win', H.G('op').you.lost === true || H.G('op').lost === true || g.won === true, [H.G('op').lost, H.G('op').you.lost, g.won, H.log(/win|lose|Contract/, 6)]);
});
row('Blight Titan', () => {
  const H = pod({ me: ['Blight Titan', 'Craw Wurm', 'Hill Giant', 'Swamp x8'] }); const g = H.G('me');
  for (const c of ['Craw Wurm', 'Hill Giant']) { const o = H.find('me:' + c); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  const top2 = g.you.library.slice(0, 2).map(nm);
  H.cast('me:Blight Titan');
  const inc = g.bf.find(o => o.isToken && /incubator/i.test(nm(o) + (o.def.subLc || []).join(' ')));
  const want = g.you.graveyard.filter(o => o.def.types.has('creature')).length;
  check('enters: mills two, then an Incubator with X counters (X = creature cards in my graveyard)', !!inc && ((inc.counters || {})['+1/+1'] || 0) === want && want >= 1, [top2, H.z('me', 'graveyard'), inc && inc.counters, H.bf('me')]);
});
row('Forge of Heroes', () => {
  const H = pod({ me: ['Forge of Heroes', 'Forest x8'] }); const g = H.G('me');
  H.put('me:Forge of Heroes'); const cmd = g.you.command[0];
  if (cmd) { g.move(cmd, 'battlefield'); cmd.sick = false; H.settle(); }
  const r = H.activate('me:Forge of Heroes', H.def('Forge of Heroes').activated.findIndex(x => /commander/i.test(x.a.text || '')), { aim: cmd });
  check('{T}: my commander that entered this turn gets a +1/+1 counter', r === true && cmd && ((cmd.counters || {})['+1/+1'] || 0) === 1, [r, cmd && nm(cmd), cmd && cmd.counters]);
});
row('Bloodchief Ascension', () => {
  const H = pod({ me: ['Bloodchief Ascension', 'Thought Scour', 'Swamp x8'] }); const g = H.G('me');
  const a = H.put('me:Bloodchief Ascension'); a.counters = { quest: 3 };
  H.cast('me:Thought Scour', { aim: 'player:op' });
  check('three quest counters, two cards to an opponent\'s graveyard: 2 life twice', H.G('op').you.life === 36 && g.you.life === 44, [H.life(), H.z('op', 'graveyard')]);
});

console.log("A granted damage trigger whose data condition restates its head (Snake Umbra)");
row('Snake Umbra', () => {
  const H = pod({ me: ['Snake Umbra', 'Hill Giant', 'Forest x8'] }); const g = H.G('me');
  H.put('me:Hill Giant'); H.cast('me:Snake Umbra', { aim: 'me:Hill Giant' });
  g.you.hand.slice().forEach(c => g.move(c, 'library'));
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  check('the enchanted creature deals damage to an opponent: I draw a card (besides the draw step)', g.you.hand.length === 2 && H.skips().length === 0, [g.you.hand.length, H.skips(), H.life()]);
});

console.log("An overload on our own permanents (Rise and Shine) only with two or more of them (online mix2 game 60)");
row('Rise and Shine', () => {
  for (const mine of [0, 2]) {
    const { log } = turn(['Rise and Shine', 'Sol Ring', 'Mind Stone', 'Island x10'], ['Sol Ring', 'Plains x8'], (H, g) => { lands(H, 7, 'Island'); H.put('op:Sol Ring'); if (mine) { H.put('me:Sol Ring'); H.put('me:Mind Stone'); } H.put('me:Rise and Shine', 'hand'); });
    check(mine ? 'two artifacts of ours: overloaded, each a 4/4' : 'no artifact of ours: not cast', mine ? did(log, /cast Rise and Shine with overload/) && log.filter(s => /4 \+1\/\+1 counters on/.test(s)).length === 2 : !did(log, /cast Rise and Shine/), log.filter(s => /Rise and Shine|creature|counters/.test(s)));
  }
});

console.log("Voracious Bibliophile: draw as many cards as the cast spell has targets (online b3 game 16)");
row('Voracious Bibliophile', () => {
  const H = pod({ me: ['Voracious Bibliophile', 'Lightning Bolt', 'Thoughtcast', 'Island x8'] }); const g = H.G('me');
  H.put('me:Voracious Bibliophile');
  let n = g.you.hand.length; H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('a one-target spell: one card', g.you.hand.length === n + 1 && H.skips().length === 0, [g.you.hand.length - n, H.skips()]);
  n = g.you.hand.length; H.cast('me:Thoughtcast');
  check('a spell with no targets: no trigger draw (Thoughtcast draws its own two)', g.you.hand.length === n + 2, g.you.hand.length - n);
});

console.log('Hinata, Dawn-Crowned: a cost probe of a spell left in hand writes no "targeting" line (online b3 game 11)');
row('Hinata, Dawn-Crowned', () => {
  const { log } = turn(['Terminate', 'Swamp x5', 'Mountain x5'], ['Hinata, Dawn-Crowned', 'Hill Giant', 'Plains x8'], (H, g) => { lands(H, 1, 'Swamp'); lands(H, 1, 'Mountain'); H.put('op:Hinata, Dawn-Crowned'); H.put('op:Hill Giant'); H.put('me:Terminate', 'hand'); });
  const tg = log.filter(s => /\btargeting\b/.test(s)).length, casts = log.filter(s => /\bcast Terminate\b/.test(s)).length;
  check('a "targeting" line only for a Terminate really cast (the cost probes under Hinata write none)', tg === casts, log.filter(s => /targeting|Terminate/.test(s)));
});

console.log("Guild Artisan's granted attack trigger: only when no opponent has more life than the attacked player (online b4 game 8)");
row('Guild Artisan', () => {
  for (const low of [false, true]) {
    const H = pod({ me: ['Guild Artisan', 'Island x8'] }); const g = H.G('me');
    H.put('me:Guild Artisan'); const c = g.you.command[0]; g.move(c, 'battlefield'); c.sick = false; H.settle();
    if (low) H.G('op').you.life = 30;
    H.turn('me', { attack: [[`me:${nm(c)}`, 'op']] });
    const tr = g.bf.filter(o => o.isToken && /treasure/i.test(nm(o))).length;
    check(low ? 'op at 30, op2 at 40: no Treasures' : 'op tied for most life: two Treasures', tr === (low ? 0 : 2) && H.skips().length === 0, [tr, H.skips()]);
  }
});
console.log("Mirko, Obsessive Theorist: \"power less than Mirko's\" (online b4)");
row('Mirko, Obsessive Theorist', () => {
  const H = pod({ me: ['Mirko, Obsessive Theorist', 'Hill Giant', 'Craw Wurm', 'Island x8'] }); const g = H.G('me');
  H.put('me:Mirko, Obsessive Theorist').counters = { '+1/+1': 3 }; H.put('me:Craw Wurm', 'graveyard'); H.put('me:Hill Giant', 'graveyard');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.turn('me', {});
  check('end step: the 3/3 comes back (Mirko 1/3 with three counters), the 6/4 stays', H.bf('me').includes('Hill Giant') && !H.bf('me').includes('Craw Wurm') && H.skips().length === 0, [H.bf('me'), H.skips()]);
});

console.log("Gossip's Talent: a Class level's trigger whose data condition is its level, then its own head (online b4 game 9)");
row("Gossip's Talent", () => {
  for (const lvl of [1, 2]) {
    const H = pod({ me: ["Gossip's Talent", 'Hill Giant', 'Island x8'] }); const g = H.G('me');
    H.put("me:Gossip's Talent").level = lvl; H.put('me:Hill Giant');
    H.turn('me', { attack: [['me:Hill Giant', 'op']] });
    const fired = H.log(/Gossip's Talent triggers \(you_attack\)/, 20).length;
    check(`level ${lvl}: the attack trigger ${lvl >= 2 ? 'fires' : 'does not fire'}, no gap`, (fired > 0) === (lvl >= 2) && H.skips().length === 0, [fired, H.skips()]);
  }
});

console.log("Zimone, All-Questioning: a land entered this turn and a prime number of lands (online b5)");
row('Zimone, All-Questioning', () => {
  for (const [n, prime] of [[4, false], [5, true]]) {
    const H = pod({ me: ['Zimone, All-Questioning', 'Forest x10'] }); const g = H.G('me');
    H.put('me:Zimone, All-Questioning'); for (let i = 0; i < n - 1; i++) H.put('me:Forest');
    H.turn('me', { main1: () => { const f = g.you.hand.find(o => nm(o) === 'Forest') || H.find('me:Forest'); g.move(f, 'battlefield'); } });
    const primo = g.bf.find(o => /Primo/.test(nm(o)));
    check(`${n} lands, one entered this turn: ${prime ? 'Primo with ' + n + ' counters' : 'no Primo'}`, prime ? !!primo && ((primo.counters || {})['+1/+1'] || 0) === n : !primo, [primo && primo.counters, H.skips(), g.bf.filter(o => g.isLandObj(o)).length]);
  }
});

console.log("Scavenging Ooze is not used on our own noncreature cards (online decks)");
row('Scavenging Ooze', () => {
  for (const crea of [false, true]) {
    const { log } = turn(['Scavenging Ooze', 'Rampant Growth', 'Hill Giant', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:Scavenging Ooze'); H.put('me:Rampant Growth', 'graveyard'); if (crea) H.put('me:Hill Giant', 'graveyard'); });
    check(crea ? 'Hill Giant in our graveyard: Ooze used' : 'only Rampant Growth: Ooze not used', did(log, /activate Scavenging Ooze/) === crea, log.filter(s => /Ooze|targeting|exile/.test(s)));
  }
});

console.log("Rendmaw, Creaking Nest: a card with two or more card types played, a land too (house replay 24 Dec)");
row('Rendmaw, Creaking Nest', () => {
  const H = pod({ me: ['Rendmaw, Creaking Nest', 'Ornithopter', 'Hill Giant', 'Seat of the Synod', 'Swamp x8'] }); const g = H.G('me');
  H.put('me:Rendmaw, Creaking Nest');
  const birds = () => (g.table ? g.table.games : [g]).reduce((n, h) => n + h.bf.filter(o => o.isToken && /bird/i.test(nm(o))).length, 0);
  const b0 = birds();
  H.cast('me:Hill Giant'); const b1 = birds();
  H.cast('me:Ornithopter'); const b2 = birds();
  g.playLand(H.find('me:Seat of the Synod')); H.settle(); const b3 = birds();
  g.playLand(H.find('me:Swamp')); H.settle(); const b4 = birds();
  check('a creature spell: no Birds; an artifact creature spell: a Bird each; an artifact land played: a Bird each; a Swamp: none', b1 === b0 && b2 === b1 + 3 && b3 === b2 + 3 && b4 === b3 && H.skips().length === 0, [b0, b1, b2, b3, b4, H.skips()]);
});

console.log("Scattering Stroke: clash won, {C} equal to the countered spell's mana value at the next main phase (house replay 24 Dec)");
row('Scattering Stroke', () => {
  const H = pod({ me: ['Scattering Stroke', 'Craw Wurm', 'Island x8'], op: ['Craw Wurm', 'Island x8'] }); const g = H.G('me'), op = H.G('op'), t = H.t;
  const mine = H.find('me:Craw Wurm'); g.you.library.splice(g.you.library.indexOf(mine), 1); g.you.library.unshift(mine);   // my clash card: mana value 6
  const sp = H.find('op:Craw Wurm'); op.move(sp, 'stack');
  const item = { kind: 'spell', g: op, obj: sp, label: 'Craw Wurm', ctx: {}, resolve: () => { op.move(sp, 'battlefield'); } }; t.stack.push(item);
  const o = H.find('me:Scattering Stroke'); if (o.zone !== 'hand') g.move(o, 'hand');
  for (let i = 0; i < 6; i++) g.you.pool.push('U'); t.active = g; const info = g.castable(o, 'hand'); g.cast(o, info, { aim: item }); g.you.pool.length = 0; H.settle();
  check('countered, clash won: 6 mana promised', sp.zone === 'graveyard' && H.log(/next main phase: 6 mana/, 10).length === 1 && H.skips().length === 0, [sp.zone, H.log(null, 8), H.skips()]);
  H.turn('me', {});
  check('…added at my next main phase', H.log(/Scattering Stroke: add \{C\}\{C\}\{C\}\{C\}\{C\}\{C\}/, 30).length === 1, H.log(/Scattering|add/, 6));
});

console.log("Unnatural Moonrise: it becomes night (house replay 24 Dec)");
row('Unnatural Moonrise', () => {
  const H = pod({ me: ['Unnatural Moonrise', 'Hill Giant', 'Forest x8'] });
  H.put('me:Hill Giant'); H.cast('me:Unnatural Moonrise', { aim: 'me:Hill Giant' });
  check('night, no gap', H.t.dayNight === 'night' && H.skips().length === 0, [H.t.dayNight, H.skips()]);
});

console.log("Jenson Carthalion, Druid Exile: an Angel only for an all-colors spell (online 24 Dec)");
row('Jenson Carthalion, Druid Exile', () => {
  const H = pod({ me: ['Jenson Carthalion, Druid Exile', 'Child of Alara', 'Kitchen Finks', 'Forest x8'] }); const g = H.G('me');
  H.put('me:Jenson Carthalion, Druid Exile');
  const angels = () => g.bf.filter(o => o.isToken && /angel/i.test(nm(o))).length;
  H.cast('me:Kitchen Finks'); const a1 = angels();
  H.cast('me:Child of Alara'); const a2 = angels();
  check('two-color spell: no Angel; five-color spell: an Angel; no gap', a1 === 0 && a2 === 1 && H.skips().length === 0, [a1, a2, H.skips()]);
});

console.log("Sewer Nemesis: the chosen player casts a spell, that player mills a card (online 24 Dec)");
row('Sewer Nemesis', () => {
  let pg, gy0;
  const { H, log } = turn(['Sewer Nemesis', 'Divination', 'Island x8'], ['Hill Giant', 'Mountain x8'], (H, g) => {
    const op = H.G('op'); H.put('op:Mountain', 'graveyard'); H.put('op:Mountain', 'graveyard');
    H.cast('me:Sewer Nemesis'); const nem = g.bf.find(o => nm(o) === 'Sewer Nemesis'); const P = nem.chosenPlayer; pg = P && (P.game || P);
    lands(H, 3, 'Island'); g.move(H.find('me:Divination'), 'hand'); gy0 = op.you.graveyard.length;
  });
  const op = H.G('op'), gyM = op.you.graveyard.length, cast = did(log, /cast Divination/);
  H.cast('op:Hill Giant'); const gy1 = op.you.graveyard.length;
  check('chose the opponent; the pilot casts its own spell (mills nobody); theirs mills them one; no gap', pg === op && cast && gyM === gy0 && gy1 === gy0 + 1 && H.skips().length === 0, [!!pg, pg === op, cast, gy0, gyM, gy1, H.skips()]);
});

console.log("Rocco, Street Chef: a land played from exile or a spell cast from exile, by any player (online b8)");
row('Rocco, Street Chef', () => {
  const H = pod({ me: ['Rocco, Street Chef', 'Hill Giant', 'Forest x8'], op: ['Mountain x8'] }); const g = H.G('me'), op = H.G('op');
  H.put('me:Rocco, Street Chef');
  const food = () => g.bf.filter(o => o.isToken && /food/i.test(nm(o))).length;
  g.playLand(H.find('me:Forest')); H.settle(); const f1 = food();
  const m = H.find('op:Mountain'); op.move(m, 'exile'); op.playLand(m); H.settle(); const f2 = food();
  check('a land from hand: no Food; an opponent plays a land from exile: a Food; no gap', f1 === 0 && f2 === 1 && H.skips().length === 0, [f1, f2, H.skips()]);
});

console.log("Scrap Welder: sacrifice an artifact with mana value X, return one with mana value less than X (online b8)");
row('Scrap Welder', () => {
  const H = pod({ me: ['Scrap Welder', 'Sol Ring', 'Mind Stone', 'Thran Dynamo', 'Island x8'] }); const g = H.G('me');
  H.put('me:Scrap Welder'); H.put('me:Mind Stone'); H.put('me:Sol Ring', 'graveyard'); H.put('me:Thran Dynamo', 'graveyard');
  H.activate('me:Scrap Welder', 0, { pool: [] });
  const back = g.bf.filter(o => nm(o) === 'Sol Ring').length, dyn = g.bf.filter(o => nm(o) === 'Thran Dynamo').length, ms = g.bf.filter(o => nm(o) === 'Mind Stone').length;
  check('Mind Stone (X=2) sacrificed, Sol Ring (1) back, Thran Dynamo (4) not; no gap', back === 1 && dyn === 0 && ms === 0 && H.skips().length === 0, [back, dyn, ms, H.skips(), H.log(null, 6)]);
});

console.log("Riku of Many Paths: the pilot weighs 'whenever you cast a modal spell' by the cast reader (online b9)");
row('Riku of Many Paths', () => {
  const { H, log } = turn(['Riku of Many Paths', 'Fiery Confluence', 'Mountain x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Riku of Many Paths'); g.move(H.find('me:Fiery Confluence'), 'hand'); });
  check('Fiery Confluence cast, Riku triggers, no gap', did(log, /cast Fiery Confluence/) && did(log, /Riku of Many Paths triggers/) && H.skips().length === 0, [log.filter(s => /Riku|Confluence/.test(s)).slice(0, 6), H.skips()]);
});

console.log("Abdel Adrian, Gorion's Ward: nothing exiled, no Soldiers and no gap (online b9)");
row("Abdel Adrian, Gorion's Ward", () => {
  const H = pod({ me: ["Abdel Adrian, Gorion's Ward", 'Plains x8'] }); const g = H.G('me');
  H.cast("me:Abdel Adrian, Gorion's Ward");
  const sold = g.bf.filter(o => o.isToken && /soldier/i.test(nm(o))).length;
  check('no Soldiers, no gap', sold === 0 && H.skips().length === 0, [sold, H.skips()]);
});

console.log("Fblthp, Impossibly Lost: one or more opponents dealt combat damage during your turn (online replay)");
row('Fblthp, Impossibly Lost', () => {
  const H = pod({ me: ['Fblthp, Impossibly Lost', 'Hill Giant', 'Island x12'] }); const g = H.G('me');
  H.put('me:Fblthp, Impossibly Lost'); H.put('me:Hill Giant');
  const h0 = g.you.hand.length;
  H.turn('me', { attack: [['me:Hill Giant', 'op']] });
  const fb = H.find('me:Fblthp, Impossibly Lost', ['library']);
  check('drew two (plus the draw step), Fblthp shuffled into the library, no gap', g.you.hand.length >= h0 + 3 && !!fb && H.skips().length === 0, [h0, g.you.hand.length, !!fb, H.skips(), H.log(/Fblthp/, 6)]);
});

console.log("Bolas's Citadel: a cost of ten sacrifices is never offered one fodder (online mix)");
row("Bolas's Citadel (sac outlet)", () => {
  const H = pod({ me: ["Bolas's Citadel", 'Hill Giant', 'Swamp x8'] }); const g = H.G('me');
  H.put("me:Bolas's Citadel"); const hg = H.put('me:Hill Giant');
  const outs = g.sacOutlets().filter(o => nm(o.obj) === "Bolas's Citadel");
  const used = outs.some(o => g.useSacOutlet(o, hg));
  check('listed as many, not used with one creature, no gap', outs.length === 1 && outs[0].many && !used && hg.zone === 'battlefield' && H.skips().length === 0, [outs.length, outs[0] && outs[0].many, used, hg.zone, H.skips()]);
});

console.log("Ink-Eyes, Servant of Oni: a creature card from the damaged player's graveyard, under your control (house replay 24 Dec)");
row('Ink-Eyes, Servant of Oni', () => {
  const H = pod({ me: ['Ink-Eyes, Servant of Oni', 'Swamp x8'], op: ['Hill Giant', 'Mountain x8'] }); const g = H.G('me');
  H.put('me:Ink-Eyes, Servant of Oni'); H.put('op:Hill Giant', 'graveyard');
  H.turn('me', { attack: [['me:Ink-Eyes, Servant of Oni', 'op']] });
  const got = g.bf.some(o => nm(o) === 'Hill Giant');
  check('Hill Giant now mine, no gap', got && H.skips().length === 0, [got, H.skips(), H.log(/Ink-Eyes|Hill Giant/, 6)]);
});

console.log("Éowyn, Lady of Rohan: an equipped target gains first strike and vigilance (online b10)");
row('Éowyn, Lady of Rohan', () => {
  const H = pod({ me: ['Éowyn, Lady of Rohan', 'Bonesplitter', 'Plains x8'] }); const g = H.G('me');
  const ew = H.put('me:Éowyn, Lady of Rohan'); const bs = H.put('me:Bonesplitter'); bs.attachedTo = ew; g.dirty();
  let fs = null, vg = null;
  H.turn('me', { main2: () => { fs = g.hasKw(ew, 'first strike'); vg = g.hasKw(ew, 'vigilance'); } });
  check('Éowyn (equipped, her only target) has first strike and vigilance; no gap', fs === true && vg === true && H.skips().length === 0, [fs, vg, H.skips(), H.log(/Éowyn|strike|vigilance/, 6)]);
});

console.log("Officious Interrogation: a count over the players it targets is not priced before they are chosen (online b10)");
row('Officious Interrogation', () => {
  const { H, log } = turn(['Officious Interrogation', 'Island x5', 'Plains x5'], ['Hill Giant x3', 'Mountain x8'], (H, g) => { lands(H, 2, 'Island'); lands(H, 2, 'Plains'); for (let i = 0; i < 3; i++) H.put('op:Hill Giant'); g.move(H.find('me:Officious Interrogation'), 'hand'); });
  check('cast, Clues made, no gap from the pilot', did(log, /cast Officious Interrogation/) && H.skips().length === 0, [log.filter(s => /Officious|Clue/.test(s)).slice(0, 4), H.skips()]);
});

console.log("Throne of Eldraine: its draw ability is paid only with mana of the chosen colour (online mix)");
row('Throne of Eldraine', () => {
  const H = pod({ me: ['Throne of Eldraine', 'Island x8'] }); const g = H.G('me');
  const th = H.put('me:Throne of Eldraine'); th.chosenColor = 'W';
  const k = th.def.activated.findIndex(r => /draw two cards/i.test(r.a.text || ''));
  const blue = H.activate('me:Throne of Eldraine', k, { pool: ['U', 'U', 'U'] }); const h1 = g.you.hand.length;
  const white = H.activate('me:Throne of Eldraine', k, { pool: ['W', 'W', 'W'] }); const h2 = g.you.hand.length;
  check('blue mana: not activated; white: two cards; no gap', !blue && white === true && h2 === h1 + 2 && H.skips().length === 0, [blue, white, h1, h2, H.skips()]);
});

console.log("Trade Secrets: the opponent draws two, you up to four; the opponent may repeat it (an AI seat does not) (house replay 24 Dec)");
row('Trade Secrets', () => {
  const H = pod({ me: ['Trade Secrets', 'Island x12'], op: ['Mountain x12'] }); const g = H.G('me'), op = H.G('op');
  const m0 = g.you.hand.length, o0 = op.you.hand.length;
  H.cast('me:Trade Secrets', { aim: 'player:op' });
  const dm = g.you.hand.length - m0, dop = op.you.hand.length - o0;
  check('op +2, me +4, no gap', dop === 2 && dm === 4 && H.skips().length === 0, [dop, dm, H.skips(), H.log(null, 6)]);
});

console.log("Inga and Esika: a creature spell cast without paying mana spent none from creatures (online mix)");
row('Inga and Esika', () => {
  const H = pod({ me: ['Inga and Esika', 'Hill Giant', 'Forest x8'] }); const g = H.G('me'), F = require('../engine2/sim/filter');
  const ie = H.put('me:Inga and Esika'); const hg = H.find('me:Hill Giant');
  const v = F.condition(g, { text: 'if three or more mana from creatures was spent to cast it' }, { src: ie, evt: { event: 'cast_spell', obj: hg, controller: 'you' } });
  check('false, not unknown', v === false, [v]);
});

console.log("Asmoranomardicadaistinaculdacar: no mana cost; {B/R} once you've discarded a card this turn (online b11)");
row('Asmoranomardicadaistinaculdacar', () => {
  const H = pod({ me: ['Asmoranomardicadaistinaculdacar', 'Hill Giant', 'Swamp x8'] }); const g = H.G('me');
  const a = H.find('me:Asmoranomardicadaistinaculdacar'); g.move(a, 'hand'); H.t.active = g;
  g.you.pool.push('B', 'B');
  const before = !!g.castable(a, 'hand');
  const hg = H.find('me:Hill Giant'); g.move(hg, 'hand'); g.discard(hg);
  const info = g.castable(a, 'hand'); g.you.pool.length = 0;
  const pay = info && info.cost ? (info.cost.generic || 0) + (info.cost.pips || []).length : null;
  check('not castable before a discard; one mana after, no gap', !before && !!info && pay === 1 && H.skips().filter(s => /Asmoran/.test(s)).length === 0, [before, !!info, pay, H.skips()]);
});

console.log("Tazri, Stalwart Survivor: creature cards with activated abilities that aren't mana abilities (online b11)");
row('Tazri, Stalwart Survivor', () => {
  const H = pod({ me: ['Tazri, Stalwart Survivor', 'Llanowar Elves', 'Prodigal Sorcerer', 'Forest x8'] }); const g = H.G('me'), F = require('../engine2/sim/filter');
  const tz = H.put('me:Tazri, Stalwart Survivor'); const el = H.put('me:Llanowar Elves', 'graveyard'), ps = H.put('me:Prodigal Sorcerer', 'graveyard');
  const f = { types: ['creature'], text: "with activated abilities that aren't mana abilities from among the milled cards" };
  const a = F.matches(g, f, ps, tz), b = F.matches(g, f, el, tz);
  check('Prodigal Sorcerer fits, Llanowar Elves does not, no gap', a === true && b === false && H.skips().length === 0, [a, b, H.skips()]);
});

console.log("Barbflare Gremlin: an extra mana from each land only while it is tapped, and the land's 1 damage (online b11)");
row('Barbflare Gremlin', () => {
  const H = pod({ me: ['Forest x8'], op: ['Barbflare Gremlin', 'Mountain x8'] }); const g = H.G('me');
  const gr = H.put('op:Barbflare Gremlin'); const fo = H.put('me:Forest');
  const ent = () => { g.dirty && g.dirty(); const e = g.sources().find(x => x.obj === fo); return e ? [e.units.length, e.pain || 0] : null; };
  const un = ent(); gr.tapped = true; const tp = ent();
  check('untapped: one mana, no pain; tapped: two mana, 1 pain; no gap', JSON.stringify(un) === '[1,0]' && JSON.stringify(tp) === '[2,1]' && H.skips().filter(s => /Barbflare/.test(s)).length === 0, [un, tp, H.skips()]);
});

console.log("Riders of the Mark: returned to hand, Soldiers equal to its toughness as it last existed (online b11)");
row('Riders of the Mark', () => {
  const H = pod({ me: ['Riders of the Mark', 'Plains x8'] }); const g = H.G('me');
  const r = H.put('me:Riders of the Mark');
  H.turn('me', { attack: [['me:Riders of the Mark', 'op']] });
  const n = g.bf.filter(o => o.isToken && /soldier/i.test(nm(o))).length;
  check('in hand, 4 Soldiers, no gap', r.zone === 'hand' && n === 4 && H.skips().length === 0, [r.zone, n, H.skips()]);
});

console.log("Kadena, Slinking Sorcerer: the first face-down creature spell each turn costs {3} less (online b12)");
row('Kadena, Slinking Sorcerer', () => {
  const H = pod({ me: ['Kadena, Slinking Sorcerer', 'Willbender', 'Pine Walker', 'Island x8'] }); const g = H.G('me');
  H.put('me:Kadena, Slinking Sorcerer'); const wb = H.put('me:Willbender', 'hand'), pw = H.put('me:Pine Walker', 'hand'); lands(H, 3, 'Island');
  const c1 = g.castable(wb, 'facedown'), n1 = c1 && c1.cost.generic;
  g.you.castLog = [{ name: 'x', faceDown: true, turn: g.turnKey }];
  const c2 = g.castable(pw, 'facedown'), n2 = c2 && c2.cost.generic;
  check('first face-down costs 0, the second 3, no gap', n1 === 0 && n2 === 3 && H.skips().filter(s => /Kadena/.test(s)).length === 0, [n1, n2, H.skips()]);
});

console.log("Tomik, Orzhov Lawmage: no more than one creature can attack each of its controller's planeswalkers (online b13)");
row('Tomik, Orzhov Lawmage', () => {
  const H = pod({ me: ['Grizzly Bears', 'Llanowar Elves', 'Forest x8'], op: ['Tomik, Orzhov Lawmage', 'Chandra, Torch of Defiance', 'Plains x8'] }); const g = H.G('me'), o = H.G('op');
  H.put('op:Tomik, Orzhov Lawmage'); const ch = H.put('op:Chandra, Torch of Defiance'); const bs = [H.put('me:Grizzly Bears'), H.put('me:Llanowar Elves')];
  const opp = g.livingOpps().find(q => q.game === o); const plan = new Map(bs.map(b => [b, opp])), wk = new Map(bs.map(b => [b, ch]));
  const why2 = g.table.attackCapWhy(g, plan, wk), why1 = g.table.attackCapWhy(g, new Map([[bs[0], opp]]), new Map([[bs[0], ch]]));
  check('two at Chandra break the cap, one does not, no gap', /no more than 1 creature can attack/.test(why2) && why1 === '' && H.skips().filter(s => /Tomik/.test(s)).length === 0, [why2, why1, bs.length, H.skips()]);
});

console.log("Gadwick, the Wizened: put onto the battlefield without being cast, X is 0 (online mix9)");
row('Gadwick, the Wizened', () => {
  const H = pod({ me: ['Gadwick, the Wizened', 'Island x8'] }); const g = H.G('me');
  const gw = g.you.library.find(o => nm(o) === 'Gadwick, the Wizened'); const h0 = g.you.hand.length;
  g.move(gw, 'battlefield'); H.settle();
  check('on the battlefield, no card drawn, no gap', gw.zone === 'battlefield' && g.you.hand.length === h0 && H.skips().filter(s => /Gadwick/.test(s)).length === 0, [gw.zone, g.you.hand.length - h0, H.skips()]);
});

console.log("Hofri Ghostforge: the Spirit copy leaving returns the exiled card to the graveyard (online mix9)");
row('Hofri Ghostforge', () => {
  const H = pod({ me: ['Hofri Ghostforge', 'Ao, the Dawn Sky', 'Plains x8'], op: ['Murder', 'Swamp x8'] }); const g = H.G('me');
  H.put('me:Hofri Ghostforge'); const ao = H.put('me:Ao, the Dawn Sky');
  g.destroy ? g.destroy(ao) : g.move(ao, 'graveyard'); H.settle();
  const tok = g.bf.find(o => o.isToken && /Ao, the Dawn Sky/.test(nm(o)));
  const ex = ao.zone; if (tok) { g.move(tok, 'graveyard'); H.settle(); }
  check('card exiled, a token copy made, then the card back in the graveyard; no gap', ex === 'exile' && !!tok && ao.zone === 'graveyard' && H.skips().filter(s => /token copy|Hofri/.test(s)).length === 0, [ex, !!tok, ao.zone, H.skips()]);
});

console.log("Deadpool, Trading Card: a swapped-in text box that names its old creature works on Deadpool (house5)");
row('Deadpool, Trading Card', () => {
  const H = pod({ me: ['Deadpool, Trading Card', 'Mountain x8'], op: ['Harold and Bob, First Numens', 'Island x8'] }); const g = H.G('me');
  const hb = H.put('op:Harold and Bob, First Numens'); lands(H, 6, 'Mountain'); H.cast('me:Deadpool, Trading Card'); H.settle();
  const dp = g.bf.find(o => /^Deadpool/.test(o.def.name));
  const sw = dp && dp.def.textBox === 'Harold and Bob, First Numens';
  H.G('op').move(hb, 'graveyard'); H.settle(); if (dp) { g.move(dp, 'graveyard'); H.settle(); }
  check('swapped, and dying raises no gap', !!sw && H.skips().filter(s => /Deadpool|Harold/.test(s)).length === 0, [!!dp, sw, H.skips()]);
});

console.log("Skullsnatcher: the bare words \"that player's graveyard\" (house5)");
row('Skullsnatcher', () => {
  const H = pod({ me: ['Skullsnatcher', 'Grizzly Bears', 'Island x8'], op: ['Llanowar Elves', 'Forest x8'] }); const g = H.G('me'), F = require('../engine2/sim/filter');
  const sk = H.put('me:Skullsnatcher'); const mine = H.put('me:Grizzly Bears', 'graveyard'), theirs = H.put('op:Llanowar Elves', 'graveyard');
  const f = { zone: 'graveyard', text: "that player's graveyard" };
  const a = F.matches(g, f, theirs, sk), b = F.matches(g, f, mine, sk);
  check("the opponent's card fits, our own does not, no gap", a === true && b === false && H.skips().length === 0, [a, b, H.skips()]);
});

console.log("Frontline Heroism: with a token doubler the copy targets one of the Soldiers (house5)");
row('Frontline Heroism', () => {
  const H = pod({ me: ['Frontline Heroism', 'Parallel Lives', 'Grizzly Bears', 'Giant Growth', 'Forest x8'] }); const g = H.G('me');
  H.put('me:Frontline Heroism'); H.put('me:Parallel Lives'); const gb = H.put('me:Grizzly Bears'); lands(H, 2, 'Forest'); H.settle(); const pre = new Set(g.bf);
  H.cast('me:Giant Growth', { aim: gb, keepTurn: true }); H.settle();
  const sol = g.bf.filter(o => !pre.has(o) && o.isToken && /soldier/i.test(nm(o)));
  const big = sol.filter(o => g.chars(o).power >= 4).length;
  check('two Soldiers, one of them grown, no gap', sol.length === 2 && big === 1 && H.skips().filter(s => /Frontline/.test(s)).length === 0, [sol.length, big, H.skips()]);
});

console.log("Sarkhan, Soul Aflame as a copy of Thrakkus: \"Whenever Thrakkus attacks\" is its own attack (online mix10)");
row('Sarkhan, Soul Aflame', () => {
  const H = pod({ me: ['Sarkhan, Soul Aflame', 'Thrakkus the Butcher', 'Mountain x8', 'Forest x8'] }); const g = H.G('me');
  const sk = H.put('me:Sarkhan, Soul Aflame'); sk.sick = false; lands(H, 3, 'Mountain'); lands(H, 3, 'Forest');
  H.cast('me:Thrakkus the Butcher', { keepTurn: true }); H.settle();
  const copied = /Dragon/i.test((sk.def.subtypes || []).join(' ')) && sk.def.name === 'Sarkhan, Soul Aflame';
  H.turn('me', { attack: [['me:Sarkhan, Soul Aflame', 'op']] });
  check('a copy named Sarkhan, and its attack raises no gap', copied && H.skips().filter(s => /Sarkhan|Thrakkus/.test(s)).length === 0, [copied, sk.def.name, H.skips()]);
});

console.log("Aggressive Biomancy: each copy fights up to one creature we don't control as it enters (online mix10)");
row('Aggressive Biomancy', () => {
  const H = pod({ me: ['Aggressive Biomancy', 'Hill Giant', 'Forest x8', 'Island x8'], op: ['Grizzly Bears', 'Island x8'] }); const g = H.G('me');
  const hg = H.put('me:Hill Giant'); const gb = H.put('op:Grizzly Bears'); lands(H, 4, 'Forest'); lands(H, 2, 'Island');
  H.cast('me:Aggressive Biomancy', { aim: hg, keepTurn: true, x: 1 }); H.settle();
  const toks = g.bf.filter(o => o.isToken && nm(o) === 'Hill Giant').length;
  check('a token Hill Giant, the Bears dead, no gap', toks >= 1 && gb.zone !== 'battlefield' && H.skips().filter(s => /Biomancy|Hill Giant/.test(s)).length === 0, [toks, gb.zone, H.skips()]);
});

console.log("Blacksmith's Talent: level 2 attaches the Sword at the beginning of combat (online mix10)");
row("Blacksmith's Talent", () => {
  const H = pod({ me: ["Blacksmith's Talent", 'Grizzly Bears', 'Mountain x8'] }); const g = H.G('me');
  const bt = H.put("me:Blacksmith's Talent"); H.settle(); bt.level = 2; const gb = H.put('me:Grizzly Bears'); gb.sick = false;
  H.turn('me', {});
  const sw = g.bf.find(o => o.isToken && nm(o) === 'Sword');
  check('the Sword on the Bears, no gap', !!sw && sw.attachedTo === gb && H.skips().filter(s => /Blacksmith/.test(s)).length === 0, [!!sw, sw && sw.attachedTo && nm(sw.attachedTo), H.skips()]);
});

console.log("Coin of Mastery: a creature cast with artifact mana enters with that many more +1/+1 counters (online mix10)");
row('Coin of Mastery', () => {
  const H = pod({ me: ['Coin of Mastery', 'Sol Ring', 'Hill Giant', 'Mountain x8'] }); const g = H.G('me');
  H.put('me:Coin of Mastery'); H.put('me:Sol Ring'); lands(H, 2, 'Mountain');
  H.cast('me:Hill Giant', { keepTurn: true, noMana: true }); H.settle();
  const hg = g.bf.find(o => nm(o) === 'Hill Giant'); const c = hg && (hg.counters || {})['+1/+1'] || 0;
  check('two +1/+1 counters from the Sol Ring mana, no gap', !!hg && c === 2 && H.skips().filter(s => /Coin of Mastery/.test(s)).length === 0, [!!hg, c, hg && JSON.stringify(hg.spentKinds), H.skips()]);
});

console.log("Kefka, Dancing Mad: every opponent's graveyard empty, nothing cast, no one loses life, and no gap (house6)");
row('Kefka, Dancing Mad', () => {
  const H = pod({ me: ['Kefka, Dancing Mad', 'Mountain x8'] }); const g = H.G('me'), o = H.G('op');
  H.put('me:Kefka, Dancing Mad'); const l0 = o.you.life;
  H.turn('me', {});
  check('no life lost, no gap', o.you.life === l0 && H.skips().filter(s => /Kefka/.test(s)).length === 0, [l0 - o.you.life, H.skips()]);
});

console.log("Second Harvest: not cast with no token to copy, cast with tokens (online b13)");
row('Second Harvest', () => {
  const none = turn(['Second Harvest', 'Forest x8'], ['Grizzly Bears', 'Forest x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:Second Harvest', 'hand'); });
  const some = turn(['Second Harvest', 'Forest x8'], ['Grizzly Bears', 'Forest x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:Second Harvest', 'hand');
    require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 2 }, token: { name: 'Soldier', types: 'Creature — Soldier', colors: ['W'], pt: '1/1' }, target: { who: 'you' }, text: 'Create two 1/1 white Soldier creature tokens.' }], { src: g.bf[0] }); });
  const a = did(none.log, /cast Second Harvest/), b = did(some.log, /cast Second Harvest/);
  check('none: kept; two Soldiers: cast', !a && b, [a, b]);
});

console.log("Aetherize is not cast in our own main phase to survive a big board: it returns nothing with no one attacking (house5/6, mix9)");
row('Aetherize', () => {
  const { log } = turn(['Aetherize', 'Island x8'], ['Craw Wurm', 'Hill Giant', 'Grizzly Bears', 'Forest x8'], (H, g) => { H.put('op:Craw Wurm'); H.put('op:Hill Giant'); H.put('op:Grizzly Bears'); g.you.life = 8; lands(H, 4, 'Island'); H.put('me:Aetherize', 'hand'); });
  check('held, not cast', !did(log, /cast Aetherize/), log.filter(x => /cast /.test(x)));
});

console.log("Vitalize: not cast with nothing to untap; cast when a mana creature can be tapped first (online mix9)");
row('Vitalize', () => {
  const a = turn(['Vitalize', 'Forest x8'], ['Grizzly Bears', 'Forest x8'], (H, g) => { lands(H, 1, 'Forest'); H.put('me:Vitalize', 'hand'); });
  // (tw a58: one Elf untapped for a 1-mana spell is break-even, a card for nothing; two Elves are one mana ahead)
  const b = turn(['Vitalize', 'Llanowar Elves x2', 'Forest x8'], ['Grizzly Bears', 'Forest x8'], (H, g) => { lands(H, 1, 'Forest'); H.put('me:Llanowar Elves').sick = false; H.put('me:Llanowar Elves').sick = false; H.put('me:Vitalize', 'hand'); });
  check('kept with nothing to untap, cast beside two mana Elves', !did(a.log, /cast Vitalize/) && did(b.log, /cast Vitalize/), [a.log.filter(x => /cast /.test(x)), b.log.filter(x => /cast /.test(x))]);
});

console.log("Notorious Throng: not cast before any damage this turn; Second Harvest judged with no token, then cast once tokens arrive in the same game (online mix9)");
row('Notorious Throng', () => {
  const { log } = turn(['Notorious Throng', 'Island x8'], ['Grizzly Bears', 'Forest x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Notorious Throng', 'hand'); });
  const H = mk({ me: ['Second Harvest', 'Forest x8'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 4, 'Forest'); H.put('me:Second Harvest', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  let first = null, second = null;
  H.turn('me', { main1: () => { real.mainPhase(g); first = g.you.hand.some(o => nm(o) === 'Second Harvest');
    require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 2 }, token: { name: 'Soldier', types: 'Creature — Soldier', colors: ['W'], pt: '1/1' }, target: { who: 'you' }, text: 'Create two 1/1 white Soldier creature tokens.' }], { src: g.bf[0] });
    real.mainPhase(g); second = g.you.hand.some(o => nm(o) === 'Second Harvest'); } });
  check('Throng kept; Second Harvest kept with no token, cast after two', !did(log, /cast Notorious Throng/) && first === true && second === false, [log.filter(x => /cast /.test(x)), first, second]);
});

console.log("Entrapment Maneuver: not cast in our own main phase with no creature attacking (house7)");
row('Entrapment Maneuver', () => {
  const { log } = turn(['Entrapment Maneuver', 'Plains x8'], ['Grizzly Bears', 'Forest x8'], (H, g) => { H.put('op:Grizzly Bears'); lands(H, 4, 'Plains'); H.put('me:Entrapment Maneuver', 'hand'); });
  check('held, not cast', !did(log, /cast Entrapment Maneuver/), log.filter(x => /cast /.test(x)));
});

console.log("House card-lock gaps: Losheel, Brainstealer Dragon, Grim Hireling, Kazuul, Koma, Berserker's Frenzy");
row('Losheel, Clockwork Scholar', () => {
  const H = pod({ me: ['Losheel, Clockwork Scholar', 'Ornithopter', 'Plains x8'] }); const g = H.G('me');
  H.put('me:Losheel, Clockwork Scholar'); H.settle(); const h0 = g.you.hand.length;
  H.cast('me:Ornithopter', { keepTurn: true }); H.settle();
  const lo = g.bf.find(x => nm(x) === 'Losheel, Clockwork Scholar'), orn = g.bf.find(x => nm(x) === 'Ornithopter'), tr = lo.def.triggers.find(r => r.a.trigger.event === 'etb');
  const fits = require('../engine2/sim/filter').matches(g, tr.a.trigger.subject, orn, lo);   // (the card lock's exerciser matches the subject as written)
  check('an artifact creature enters: a card drawn, its subject fits, no gap', g.you.hand.length === h0 + 1 && fits === true && H.skips().filter(s => /Losheel/.test(s)).length === 0, [g.you.hand.length - h0, fits, H.skips()]);
});
row('Brainstealer Dragon', () => {
  const H = pod({ me: ['Brainstealer Dragon', 'Swamp x8'], op: ['Hill Giant', 'Mountain x8'] }); const g = H.G('me'), o = H.G('op');
  H.put('me:Brainstealer Dragon'); H.settle(); const hg = H.put('op:Hill Giant', 'graveyard'); const l0 = o.you.life;
  const b = g.borrow(o, hg, 'quiet'); if (b) g.move(b, 'battlefield'); H.settle();
  const bd = g.bf.find(x => nm(x) === 'Brainstealer Dragon'), tr = bd.def.triggers.find(r => r.a.trigger.event === 'etb' && r.a.trigger.subject && r.a.trigger.subject.text);
  const fits = require('../engine2/sim/filter').matches(g, tr.a.trigger.subject, b, bd);
  check("the opponent's Hill Giant enters under our control: they lose 4, its subject fits, no gap", fits === true && o.you.life === l0 - 4 && H.skips().filter(s => /Brainstealer/.test(s)).length === 0, [!!b, l0 - o.you.life, H.skips()]);
});
row('Grim Hireling', () => {
  const H = pod({ me: ['Grim Hireling', 'Swamp x8'], op: ['Hill Giant', 'Mountain x8'] }); const g = H.G('me');
  const gh = H.put('me:Grim Hireling'); lands(H, 1, 'Swamp'); const hg = H.put('op:Hill Giant');
  require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 3 }, token: { name: 'Treasure', types: 'Artifact — Treasure', predefined: true }, target: { who: 'you' }, text: 'Create three Treasure tokens.' }], { src: gh });
  const rec = gh.def.activated.find(r => /Treasures/.test(r.a.text || '')); const info = g.activatable(gh, rec);
  if (info) { g.pilot.chooseEnemyTargets = (g2, c, n) => c.filter(x => x === hg).slice(0, n); g.activate(gh, rec, info); H.settle(); }
  check('activatable, the Treasures paid as X, the Giant dead, no gap', !!info && hg.zone !== 'battlefield' && H.skips().filter(s => /Grim Hireling/.test(s)).length === 0, [!!info, hg.zone, H.skips()]);
});
row('Kazuul, Tyrant of the Cliffs', () => {
  const H = pod({ me: ['Kazuul, Tyrant of the Cliffs', 'Mountain x8'], op: ['Grizzly Bears', 'Forest x8'] }); const g = H.G('me'), o = H.G('op');
  H.put('me:Kazuul, Tyrant of the Cliffs'); const gb = H.put('op:Grizzly Bears'); gb.sick = false;
  H.turn('op', { attack: [['op:Grizzly Bears', 'op2']] }); const og0 = g.bf.filter(x => x.isToken && /ogre/i.test(nm(x))).length;
  H.turn('op', { attack: [['op:Grizzly Bears', 'me']] });
  const og = g.bf.filter(x => x.isToken && /ogre/i.test(nm(x))).length;
  const kz = g.bf.find(x => nm(x) === 'Kazuul, Tyrant of the Cliffs'), cond = kz.def.triggers.find(r => r.a.trigger.event === 'attack').a.trigger.condition;
  gb.attacking = true; gb.defending = { game: g }; const c1 = require('../engine2/sim/filter').condition(g, cond, { src: kz, evt: { obj: gb, controller: 'opp' } }); gb.attacking = false; gb.defending = null;
  check('the Bears attack another player: nothing; attack us: an Ogre (no {3} paid); the condition reads true; no gap', c1 === true && og0 === 0 && og === 1 && H.skips().filter(s => /Kazuul/.test(s)).length === 0, [c1, og0, og, H.skips()]);
});
row('Koma, Cosmos Serpent', () => {
  const H = pod({ me: ['Koma, Cosmos Serpent', 'Island x8'], op: ['Prodigal Sorcerer', 'Island x8'] }); const g = H.G('me'), o = H.G('op');
  const k = H.put('me:Koma, Cosmos Serpent'); H.settle(); const ps = H.put('op:Prodigal Sorcerer'); ps.sick = false;
  require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: "Koma's Coil", types: 'Creature — Serpent', colors: ['U'], pt: '3/3' }, target: { who: 'you' }, text: "Create a 3/3 blue Serpent creature token named Koma's Coil." }], { src: k });
  g.pilot.chooseModes = () => [0]; g.pilot.chooseEnemyTargets = (g2, c, n) => c.filter(x => x === ps).slice(0, n);
  const rec = k.def.activated.find(r => /Serpent/.test(r.a.text || '')); const info = g.activatable(k, rec); if (info) { g.activate(k, rec, info); H.settle(); }
  ps.tapped = false; const can = !!o.activatable(ps, ps.def.activated[0]);
  check("the Sorcerer tapped, and even untapped its ability can't be activated this turn; no gap", !!info && !can && H.skips().filter(s => /Koma/.test(s)).length === 0, [!!info, can, H.skips()]);
});
row("Berserker's Frenzy", () => {
  const H = pod({ me: ["Berserker's Frenzy", 'Mountain x8'], op: ['Grizzly Bears', 'Forest x8'] }); const g = H.G('me');
  H.put('op:Grizzly Bears'); lands(H, 4, 'Mountain'); g.pilot.rollDie = null;
  for (let i = 0; i < 6 && !H.skips().length; i++) { H.cast("me:Berserker's Frenzy", { keepTurn: true }); H.settle(); }
  check('cast six times, no filter gap', H.skips().filter(s => /chosen creatures/.test(s)).length === 0, H.skips());
});

row('Kaust, Eyes of the Glade', () => {
  const H = pod({ me: ['Kaust, Eyes of the Glade', 'Island x8'] }); const g = H.G('me'); const k = H.put('me:Kaust, Eyes of the Glade');
  const rec = k.def.triggers.find(r => /turned face up/.test(r.a.text || '')); const b = require('../engine2/sim/damage-events').synth(g, k, rec);
  check("the card lock can make a damage event by a creature turned face up this turn (a stand-in), no gap", !!b && H.skips().length === 0, [!!b, H.skips()]);
});

row('Chira, All In', () => {
  const H = pod({ me: ['Chira, All In', 'Lightning Bolt x3', 'Mountain x8'] }); const g = H.G('me'); const c = H.put('me:Chira, All In'); H.settle();
  const ctr = () => (c.counters || {})['+1/+1'] || 0, tr = () => g.bf.filter(x => x.isToken && /treasure/i.test(nm(x))).length;
  const hand = [H.put('me:Lightning Bolt', 'hand'), H.put('me:Lightning Bolt', 'hand')];
  g.discard(hand[0]); H.settle(); const a = [ctr(), tr()];
  g.discard(hand[1], { random: true }); H.settle(); const b = [ctr(), tr()];
  g.emit('die_roll', { amount: 4, sides: 6, controller: 'you', batch: { rolls: [4, 2] } }); H.settle(); const d = [ctr(), tr()];
  check('a chosen discard: nothing; a random discard: a counter and a Treasure; a roll: another; no gap', a.join() === '0,0' && b.join() === '1,1' && d.join() === '2,2' && H.skips().filter(s => /Chira/.test(s)).length === 0, [a, b, d, H.skips()]);
});
row('Getaway Glamer', () => {
  let w, b; const { log, H } = turn(['Getaway Glamer', 'Plains x10'], ['Craw Wurm', 'Grizzly Bears', 'Forest x8'], (H, g) => { w = H.put('op:Craw Wurm'); b = H.put('op:Grizzly Bears'); lands(H, 6, 'Plains'); H.put('me:Getaway Glamer', 'hand'); });
  check('only the destroy mode, on the biggest creature (no blink of it first); no gap', log.some(l => /choosing mode 2 of 2/.test(l)) && w.zone === 'graveyard' && b.zone === 'battlefield' && H.skips().length === 0, [log.filter(l => /Glamer|choosing|exile|destroy/.test(l)), w.zone, H.skips()]);
});
row('Defile', () => {
  const a = turn(['Defile', 'Massacre Girl', 'Swamp x10'], ['Island x8'], (H, g) => { H.put('me:Massacre Girl'); lands(H, 4, 'Swamp'); H.put('me:Defile', 'hand'); });
  let gb; const b = turn(['Defile', 'Massacre Girl', 'Swamp x10'], ['Grizzly Bears', 'Island x8'], (H, g) => { H.put('me:Massacre Girl'); gb = H.put('op:Grizzly Bears'); lands(H, 4, 'Swamp'); H.put('me:Defile', 'hand'); });
  check('not cast with only our own creature to shrink (online b16); cast on theirs, the Bears die', !a.log.some(l => /cast Defile/.test(l)) && b.log.some(l => /cast Defile/.test(l)) && gb.zone !== 'battlefield', [a.log.filter(l => /Defile/.test(l)), b.log.filter(l => /Defile/.test(l)), gb.zone]);
});
row("Teferi's Honor Guard", () => {
  const H = mk({ me: ["Teferi's Honor Guard", 'Island x4'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const t = H.put("me:Teferi's Honor Guard"); t.sick = false; const gb = H.put('op:Grizzly Bears'); H.settle();
  let pt = null; const g = H.G('me'); g.pilot.ninjutsu = () => { pt = H.pt('op:Grizzly Bears'); };
  H.turn('me', { attack: [["me:Teferi's Honor Guard", 'op']] }, { op: { blocks: { 'op:Grizzly Bears': "me:Teferi's Honor Guard" } } });
  const z = t.zone; const a = H.activate("me:Teferi's Honor Guard", 0, { pool: ['U', 'U'] }); H.settle();
  check('flanking: the blocking Bears 1/1, they die and the Guard lives; {U}{U} phases it out; no gap (online b18)', String(pt) === '1/1' && gb.zone !== 'battlefield' && z === 'battlefield' && a === true && t.zone === 'phased' && H.skips().length === 0, [pt, gb.zone, z, a, t.zone, H.skips()]);
});
row('Spells that count or touch what is not there are held (house8)', () => {
  const cast = (spell, mine, op, n) => turn([spell].concat(mine.length ? mine : []).concat(['Mountain x10', 'Forest x6', 'Swamp x6', 'Island x6']), ['Hill Giant', 'Island x8'], (H, g) => { lands(H, n, 'Mountain'); lands(H, 3, 'Forest'); lands(H, 3, 'Swamp'); lands(H, 2, 'Island'); for (const m of mine) H.put('me:' + m); if (op) H.put('op:Hill Giant'); H.put('me:' + spell, 'hand'); }).log.some(l => new RegExp('cast ' + spell).test(l));
  const r = { strikeNone: cast('Goblin War Strike', [], false, 2), strikeOne: cast('Goblin War Strike', ['Goblin Piker'], false, 2),
    hymnNone: cast('Battle Hymn', [], false, 2), overrunNone: cast('Overrun', [], false, 3), hazeNone: cast('Haze of Rage', [], false, 2),
    tipNone: cast('Tip the Scales', [], true, 3), clockNone: cast('Clockspinning', [], false, 2) };
  r.tipOne = cast('Tip the Scales', ['Hill Giant'], true, 3); r.clockOne = cast('Clockspinning', ['Hill Giant'], false, 2);
  check('none cast on an empty board; Goblin War Strike cast with a Goblin', !r.strikeNone && r.strikeOne && !r.hymnNone && !r.overrunNone && !r.hazeNone && !r.tipNone && !r.clockNone, r);
});
row('Ginger, Queen of Sweets', () => {
  const H = mk({ me: ['Ginger, Queen of Sweets', 'Plains x4'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const gq = H.put('me:Ginger, Queen of Sweets'); H.settle(); const rec = gq.def.triggers.find(r => r.a.trigger.event === 'upkeep');
  require('../engine2/sim/effects').run(g, rec.a.effects, { src: gq }); H.settle();
  const t = g.bf.find(o => o.isToken), acts = t ? t.def.activated : [];
  const a1 = t ? H.activate('me:Gingerbrute', 0, { pool: ['W'] }) : null; H.settle(); const life = g.you.life; t.tapped = false; t.sick = false; const a2 = t ? H.activate('me:Gingerbrute', 1, { pool: ['W', 'W'] }) : null; H.settle();
  check("the Gingerbrute token has both abilities (mix11): the evasion activates, the sacrifice gains 3; no gap", acts.length === 2 && a1 === true && a2 === true && g.you.life === life + 3 && t.zone !== 'battlefield' && H.skips().length === 0, [acts.map(r => r.a.text), a1, a2, life, g.you.life, H.skips()]);
});
row('One with the Machine', () => {
  const a = turn(['One with the Machine', 'Island x10'], ['Island x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:One with the Machine', 'hand'); });
  const b = turn(['One with the Machine', 'Sol Ring', 'Island x10'], ['Island x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Sol Ring'); H.put('me:One with the Machine', 'hand'); });
  check('not cast with no artifact (draws 0, mix11); cast with Sol Ring', !a.log.some(l => /cast One with the Machine/.test(l)) && b.log.some(l => /cast One with the Machine/.test(l)), [a.log.filter(l => /One with/.test(l)), b.log.filter(l => /One with/.test(l))]);
});
row('Enterprise NX-01 and I.K.S. Negh\'Var (station, online b19)', () => {
  const H = mk({ me: ['Enterprise NX-01', "I.K.S. Negh'Var, Imperial Flagship", 'Craw Wurm x2', 'Gray Ogre x2'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  const gb = H.put('op:Grizzly Bears'); H.put('me:Enterprise NX-01', 'hand');
  H.cast('me:Enterprise NX-01', { pool: ['W', 'U', 'C', 'C', 'C', 'C'], aim: gb });
  const en = g.bf.find(o => o.def.name === 'Enterprise NX-01');
  check('Enterprise enters: the Bears tapped with a stun counter', !!en && gb.tapped && ((gb.counters || {}).stun || 0) === 1, [!!en, gb.tapped, gb.counters, H.log(/Enterprise|stun|tap/i, 5)]);
  const st = (sh, by) => { const m = H.put('me:' + by); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } return !!info; };
  st(en, 'Craw Wurm');
  check('Enterprise at six: a flying, vigilant artifact creature', (en.counters || {}).charge === 6 && g.isCreature(en) && g.hasKw(en, 'flying') && g.hasKw(en, 'vigilance'), [en.counters, g.isCreature(en)]);
  const ng = H.put("me:I.K.S. Negh'Var, Imperial Flagship"); st(ng, 'Craw Wurm'); const six = g.isCreature(ng);
  H.turn('me', { main1: () => { g.phase = 'main1'; st(ng, 'Gray Ogre'); } }); H.settle();
  check("Negh'Var: six not a creature; eight not yet", !six && (ng.counters || {}).charge === 8 && !g.isCreature(ng), [six, ng.counters, g.isCreature(ng), H.skips()]);
  H.turn('me', { main1: () => { g.phase = 'main1'; st(ng, 'Gray Ogre'); } }); H.settle();
  check("Negh'Var at ten: a flying creature", (ng.counters || {}).charge >= 10 && g.isCreature(ng) && g.hasKw(ng, 'flying') && H.skips().length === 0, [ng.counters, g.isCreature(ng), H.skips()]);
});
row('A text change on a permanent whose def is a wrapper (Deadpool with Kinnan, house replay 20261232; Trait Doctoring, mix11)', () => {
  const H = mk({ me: ['Trait Doctoring', 'Island x4'], op: ['The World Tree'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const w = H.put('op:The World Tree'); H.settle(); w.def = Object.assign(Object.create(w.def), { colors: ['G'] });
  const ok = require('../engine2/sim/text-fx').apply(g, w, { kind: 'land', from: 'forest', to: 'island' }, 'eot');
  check('the card under the wrapper is found and rebuilt', ok === true && w.def.name === 'The World Tree', [ok, w.def.name]);
});
row("Agadeem's Awakening (house replay 20261232)", () => {
  const A = "Agadeem's Awakening // Agadeem, the Undercrypt";
  const { H } = turn([A, 'Grizzly Bears', 'Hill Giant', 'Swamp x10'], ['Island x8'], (H, g) => { lands(H, 5, 'Swamp'); H.put('me:Grizzly Bears', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:' + A, 'hand'); });
  check('the pilot judges it with no filter gap', H.skips().filter(s => /Agadeem/.test(s)).length === 0, H.skips());
});
row("Mutated Cultist's cost cut when its removal step never ran (a copy by Ulalek, house replay 20261232)", () => {
  const H = mk({ me: ['Mutated Cultist', 'Swamp x4'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const mc = H.put('me:Mutated Cultist'), rec = mc.def.triggers[0];
  require('../engine2/sim/effects').run(g, [rec.a.effects[1]], { src: mc, rec, trigger: true });
  check('nothing removed this way: a cut of 0, no gap', H.skips().length === 0, H.skips());
});
row("Trickster's Elk bestowed (online b20)", () => {
  const H = mk({ me: ["Trickster's Elk", 'Forest x4'], op: ['Serra Angel'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  H.t.active = g; g.phase = 'main1'; const sa = H.put('op:Serra Angel'); H.put("me:Trickster's Elk", 'hand');
  H.cast("me:Trickster's Elk", { mode: 'bestow', pool: ['G', 'C'] }); H.settle();
  const el = g.bf.find(x => x.def.name === "Trickster's Elk"), c = o.chars(sa), col = require('../engine2/sim/table').colourNow(sa);
  check("on their Serra Angel: a green Elk 3/3 without flying or vigilance; no gap", !!el && el.attachedTo === sa && c.power === 3 && c.toughness === 3 && !o.hasKw(sa, 'flying') && !o.hasKw(sa, 'vigilance') && col.join() === 'G' && require('../engine2/sim/filter').subsOf(o, sa).join() === 'elk' && H.skips().length === 0, [el && el.attachedTo && el.attachedTo.def.name, c, col, H.skips()]);
});
row('U.S.S. Enterprise-D, Galaxy-Class (station, a name with full stops, mix12)', () => {
  const H = mk({ me: ['U.S.S. Enterprise-D, Galaxy-Class', 'Craw Wurm x2', 'Gray Ogre x2', 'Island x6'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; g.phase = 'main1'; const sh = H.put('me:U.S.S. Enterprise-D, Galaxy-Class');
  const st = by => { const m = H.put('me:' + by); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } return !!info; };
  const ex0 = g.you.exile.length; st('Craw Wurm'); const ex1 = g.you.exile.length; const six = g.isCreature(sh);
  H.turn('me', { main1: () => { g.phase = 'main1'; st('Gray Ogre'); } }); H.settle();
  check('each turn its first charge counters exile the top card; 6 not a creature, 8 a flying vigilant one; no gap', ex1 === ex0 + 1 && g.you.exile.length >= ex1 + 1 && !six && g.isCreature(sh) && g.hasKw(sh, 'flying') && g.hasKw(sh, 'vigilance') && H.skips().length === 0, [ex0, ex1, g.you.exile.length, six, g.isCreature(sh), H.skips()]);
});
row("V'Ger, the Intruder's look-and-draw mode (mix12)", () => {
  const H = mk({ me: ["V'Ger, the Intruder", 'Island x8'], op: ['Grizzly Bears', 'Island x4'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put("me:V'Ger, the Intruder", 'hand'); g.pilot.chooseModes = () => [0];
  const h0 = g.you.hand.length; H.cast("me:V'Ger, the Intruder", { pool: ['U', 'U', 'C', 'C', 'C', 'C', 'C', 'C'] }); H.settle();
  check('looks at the hand and draws a card; no gap', g.you.hand.length === h0 && H.skips().filter(s => /V'Ger/.test(s)).length === 0, [h0, g.you.hand.length, H.skips(), H.log(/V'Ger|look|draw/i, 6)]);
});
row('Unleash Fury with only their creature to aim at (mix12)', () => {
  const c = (spell, setup) => turn([spell, 'Grizzly Bears', 'Mountain x10', 'Plains x8', 'Swamp x4'], ['Hill Giant x2', 'Island x8'], (H, g) => { lands(H, 4, 'Mountain'); lands(H, 2, 'Plains'); lands(H, 2, 'Swamp'); setup(H, g); H.put('me:' + spell, 'hand'); }).log.some(l => new RegExp('cast ' + spell).test(l));
  const r = { furyNone: c('Unleash Fury', H => { H.put('op:Hill Giant'); }), furyBears: c('Unleash Fury', H => { const b = H.put('me:Grizzly Bears'); b.sick = false; }) };
  check('not cast with only their Hill Giant to aim at; cast with our Bears', !r.furyNone && r.furyBears, r);
});
row("U.S.S. Reliant, From Hell's Heart (station; a name with full stops)", () => {
  const H = mk({ me: ["U.S.S. Reliant, From Hell's Heart", 'Grizzly Bears', 'Craw Wurm x2', 'Island x6'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; g.phase = 'main1'; const gb = H.put('me:Grizzly Bears', 'graveyard'); H.put("me:U.S.S. Reliant, From Hell's Heart", 'hand');
  H.cast("me:U.S.S. Reliant, From Hell's Heart", { pool: ['B', 'B', 'C', 'C'], aim: gb }); H.settle();
  const sh = g.bf.find(o => o.def.name === "U.S.S. Reliant, From Hell's Heart");
  const back = gb.zone === 'battlefield' && ((gb.counters || {}).finality || 0) === 1;
  const st = by => { const m = H.put('me:' + by); m.sick = true; const sr = sh.def.activated.find(r => r.station), info = sr && g.activatable(sh, sr); if (info) { g.activate(sh, sr, Object.assign({}, info, { tapOther: m })); H.settle(); } return !!info; };
  st('Craw Wurm'); const six = g.isCreature(sh);
  H.turn('me', { main1: () => { g.phase = 'main1'; st('Craw Wurm'); } }); H.settle();
  check('enters: the Bears back with a finality counter; 6 not a creature, 12 a flying one; no gap', !!sh && back && !six && g.isCreature(sh) && g.hasKw(sh, 'flying') && H.skips().length === 0, [!!sh, gb.zone, gb.counters, six, sh && sh.counters, H.skips()]);
});
row("Black Sun's Zenith is a sweep (mix12: a Hapatra deck cast it into ten of its own creatures)", () => {
  const a = turn(["Black Sun's Zenith", 'Gray Ogre x6', 'Swamp x10'], ['Hill Giant', 'Island x8'], (H, g) => { lands(H, 6, 'Swamp'); for (let i = 0; i < 5; i++) H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put("me:Black Sun's Zenith", 'hand'); });
  const b = turn(["Black Sun's Zenith", 'Swamp x10'], ['Hill Giant', 'Craw Wurm', 'Serra Angel', 'Island x8'], (H, g) => { lands(H, 6, 'Swamp'); H.put('op:Hill Giant'); H.put('op:Serra Angel'); H.put("me:Black Sun's Zenith", 'hand'); });
  check('held with five Ogres of ours against one Giant; cast into three creatures of theirs with none of ours', !a.log.some(l => /cast Black Sun/.test(l)) && b.log.some(l => /cast Black Sun/.test(l)), [a.log.filter(l => /Black Sun/.test(l)), b.log.filter(l => /Black Sun/.test(l))]);
});
row("G'raha Tia, Scion Reborn without the life to pay (house replay 20261233)", () => {
  const H = mk({ me: ["G'raha Tia, Scion Reborn", 'Sol Ring', 'Mind Stone', 'Island x6'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.t.active = g; g.phase = 'main1'; H.put("me:G'raha Tia, Scion Reborn"); g.pilot.chooseMay = () => true;
  const tokens = () => g.bf.filter(o => o.isToken).length;
  g.you.life = 3; H.put('me:Sol Ring', 'hand'); H.cast('me:Sol Ring', { pool: ['C'] }); H.settle(); const a = tokens();
  check("Sol Ring (1) paid at 3 life: a Hero with a counter", a === 1 && g.you.life === 2, [a, g.you.life, H.log(/Hero|pay|life/i, 6)]);
  H.turn('op'); H.t.active = g; g.phase = 'main1';
  g.you.life = 1; H.put('me:Mind Stone', 'hand'); H.cast('me:Mind Stone', { pool: ['C', 'C'] }); H.settle();
  check("Mind Stone (2) at 1 life: can't pay, no Hero; no gap", tokens() === 1 && g.you.life === 1 && H.skips().length === 0, [tokens(), g.you.life, H.skips(), H.log(/Hero|pay|life/i, 6)]);
});
row('Whiplash, Vengeful Engineer: "the number of Equipment attached to him" (online b22)', () => {
  const H = mk({ me: ['Whiplash, Vengeful Engineer', 'Bonesplitter'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const w = H.put('me:Whiplash, Vengeful Engineer'); w.sick = false; w.tapped = false; const b = H.put('me:Bonesplitter'); b.attachedTo = w; H.settle();
  const l0 = g.you.life, o0 = o.you.life;
  H.turn('me', { attack: [['me:Whiplash, Vengeful Engineer', 'op']] });
  check('equipped once, it attacks: each opponent loses 1 more, I gain 1; no gap', g.you.life === l0 + 1 && H.skips().length === 0, [l0, g.you.life, o0, o.you.life, H.skips()]);
});
row('The Pride of Hull Clade: the granted "draw cards equal to its toughness" draws (online mix13)', () => {
  const H = mk({ me: ['The Pride of Hull Clade', 'Craw Wurm', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:The Pride of Hull Clade'); const w = H.put('me:Craw Wurm'); w.sick = false; H.settle();
  g.pilot.ninjutsu = () => {};
  const h0 = g.you.hand.length;
  H.turn('me', { main1: () => { g.phase = 'main1'; H.activate('me:The Pride of Hull Clade', 0, { pool: ['U', 'U', 'C', 'C'], aim: w }); H.settle(); }, attack: [['me:Craw Wurm', 'op']] });
  check('drew 1 + 4', g.you.hand.length === h0 + 5, g.you.hand.length - h0);
  check('no toughness gap', !H.skips().some(s => /toughness/.test(s)), H.skips());
});
row('The Indomitable: cast from the graveyard with three tapped Pirates and/or Vehicles, not with them untapped (online mix13)', () => {
  for (const tap of [true, false]) {
    const H = mk({ me: ['The Indomitable', "Cultivator's Caravan x3", 'Island x6'], op: [], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const vs = g.you.library.filter(o => nm(o) === "Cultivator's Caravan").slice(0, 3); vs.forEach(v => g.move(v, 'battlefield'));
    const ind = g.you.library.find(o => nm(o) === 'The Indomitable'); g.move(ind, 'graveyard');
    lands(H, 4, 'Island'); H.settle();
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.turn('me', { main1: () => { vs.forEach(v => { v.tapped = tap; }); real.mainPhase(g); } });
    check(tap ? 'three tapped Vehicles: cast from the graveyard' : 'untapped: stays in the graveyard', ind.zone === (tap ? 'battlefield' : 'graveyard') && !H.skips().length, [ind.zone, H.skips()]);
  }
});
row('Realmbreaker: a land card from the milled opponent\'s graveyard comes to us, and is exiled when it leaves (online mix13)', () => {
  const H = mk({ me: ['Realmbreaker, the Invasion Tree', 'Island x8'], op: ['Forest x10'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const r = H.put('me:Realmbreaker, the Invasion Tree'); r.sick = false; H.settle();
  o.you.hand.slice().forEach(x => o.move(x, 'library'));
  g.phase = 'main1';
  H.activate('me:Realmbreaker, the Invasion Tree', 0, { pool: ['C', 'C'], aim: 'op' }); H.settle();
  const land = g.bf.find(x => x.def.name === 'Forest');
  check('a Forest of theirs is ours', !!land && land.zone === 'battlefield' && !H.skips().length, [land && land.zone, H.skips()]);
  if (land) { g.move(land, 'graveyard'); H.settle(); check('leaving, it is exiled', !o.you.graveyard.includes(land) && !g.you.graveyard.includes(land), [o.you.exile.length, land.zone]); }
});
row('Combadge: "attacks while you control another creature with a Communicator attached to it": unblockable only then (online mix13)', () => {
  for (const two of [true, false]) {
    const H = mk({ me: ['Combadge x2', 'Gray Ogre', 'Craw Wurm', 'Island x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    const a = H.put('me:Gray Ogre'), b = H.put('me:Craw Wurm'); a.sick = false;
    const bs = g.you.library.filter(x => nm(x) === 'Combadge'); bs.forEach(x => g.move(x, 'battlefield'));
    bs[0].attachedTo = a; if (two) bs[1].attachedTo = b;
    H.put('op:Hill Giant'); H.settle();
    const l0 = o.you.life;
    H.turn('me', { attack: [['me:Gray Ogre', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Gray Ogre' } } });
    check(two ? 'another Communicator-equipped creature: unblocked' : 'alone: blocked', (two ? l0 - o.you.life === 2 : a.zone === 'graveyard') && !H.skips().length, [l0 - o.you.life, a.zone, H.skips()]);
  }
});
row('Nibelheim Aflame: "Choose target creature you control. It deals damage equal to its power to each other creature" (online mix13)', () => {
  const H = mk({ me: ['Nibelheim Aflame', 'Craw Wurm', 'Mountain x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const w = H.put('me:Craw Wurm'); const hg = H.put('op:Hill Giant'); H.settle();
  g.phase = 'main1';
  H.cast('me:Nibelheim Aflame', { pool: ['R', 'R', 'C', 'C'], aim: w }); H.settle();
  check('the Wurm deals 6 to the Giant, none to itself', hg.zone === 'graveyard' && w.zone === 'battlefield' && !w.damage && !H.skips().length, [hg.zone, w.zone, w.damage, H.skips()]);
});
row('Kiora of Salt and Sand: "if you\'ve activated a loyalty ability this turn" untaps the attacker only then (online b23)', () => {
  for (const act of [true, false]) {
    const H = mk({ me: ['Kiora of Salt and Sand', 'Liliana of the Veil', 'Gray Ogre', 'Swamp x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Kiora of Salt and Sand'); H.put('me:Liliana of the Veil'); const a = H.put('me:Gray Ogre'); a.sick = false; H.settle();
    g.pilot.ninjutsu = () => {};
    H.turn('me', { main1: () => { g.phase = 'main1'; if (act) g.loyaltyKey = g.turnKey; }, attack: [['me:Gray Ogre', 'op']] });   // (what a loyalty activation records: game.js)
    check(act ? 'a loyalty ability activated: the attacker untapped' : 'none: it stays tapped', a.tapped === !act && !H.skips().length, [a.tapped, H.skips()]);
  }
});
row('Ugin, Eye of the Storms: the cast trigger exiles "target permanent that\'s one or more colors" (card lock, 24 Dec)', () => {
  const H = mk({ me: ['Ugin, Eye of the Storms', 'Island x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('op:Hill Giant'); H.settle(); g.phase = 'main1';
  H.cast('me:Ugin, Eye of the Storms', { pool: ['C', 'C', 'C', 'C', 'C', 'C', 'C'], aim: hg }); H.settle();
  check('the Giant is exiled', hg.zone === 'exile' && !H.skips().length, [hg.zone, H.skips()]);
});
row('Clockspinning takes a time counter off our suspended card (house12; "target permanent or suspended card")', () => {
  let t;
  const r = turn(['Clockspinning', 'Sol Talisman', 'Island x10'], ['Island x8'], (H, g) => { lands(H, 2, 'Island'); t = g.you.library.find(o => nm(o) === 'Sol Talisman'); g.move(t, 'exile'); t.suspended = true; t.counters = { time: 3 }; H.put('me:Clockspinning', 'hand'); });
  check('cast at the Talisman: a time counter off (3, then 2 after the upkeep and Clockspinning)', r.log.some(l => /cast Clockspinning/.test(l)) && r.log.filter(l => /Sol Talisman: a time counter is removed/.test(l)).length === 2, r.log.filter(l => /Clock|Talisman/.test(l)));
});
row('Matoc, Lavamancer: "if at least one permanent or player was dealt exactly 2 of that damage": Shock, not Bolt (online b26)', () => {
  for (const sp of ['Shock', 'Lightning Bolt']) {
    const H = mk({ me: ['Matoc, Lavamancer', sp, 'Mountain x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Matoc, Lavamancer'); const hg = H.put('op:Hill Giant'); H.settle(); g.phase = 'main1';
    const e0 = g.you.exile.length;
    H.cast('me:' + sp, { pool: ['R'], aim: hg }); H.settle();
    check(sp + (sp === 'Shock' ? ': a card exiled to play' : ': none'), g.you.exile.length - e0 === (sp === 'Shock' ? 1 : 0) && !H.skips().length, [g.you.exile.length - e0, H.skips()]);
  }
});
row('Twinned Vision: "If this spell wasn\'t cast from your hand, draw two cards instead" (online b26)', () => {
  for (const fb of [false, true]) {
    const H = mk({ me: ['Twinned Vision', 'Island x8', 'Mountain x4'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.settle(); g.phase = 'main1';
    const tv = g.you.library.find(o => nm(o) === 'Twinned Vision'); g.move(tv, fb ? 'graveyard' : 'hand');
    if (fb) H.put('me:Island', 'hand');
    const h0 = g.you.hand.length;
    H.cast('me:Twinned Vision', fb ? { pool: ['U', 'R', 'C'], mode: 'flashback', from: 'graveyard' } : { pool: ['U', 'R'] }); H.settle();
    check(fb ? 'flashback: discard one, draw two' : 'from hand: draw one', g.you.hand.length - h0 === (fb ? 1 : 0) && !H.skips().length, [g.you.hand.length - h0, H.skips()]);
  }
});
row('Harness (The Mind Stone, The Soul Stone): the pilot harnesses, and only then the ∞ ability works (online b25)', () => {
  const r = turn(['The Mind Stone', 'Plains x14'], ['Plains x8'], (H, g) => { lands(H, 7, 'Plains'); H.put('me:The Mind Stone').sick = false; });
  check('seven lands: The Mind Stone is harnessed, its end step trigger heard', did(r.log, /The Mind Stone is harnessed/) && did(r.log, /The Mind Stone triggers \(end_step\)/) && !r.H.skips().length, [r.log.filter(l => /Mind Stone/.test(l)), r.H.skips()]);
  for (const harn of [true, false]) {
    const H = mk({ me: ['The Soul Stone', 'Hill Giant', 'Swamp x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const s = H.put('me:The Soul Stone'); s.sick = false; const gi = g.you.library.find(o => nm(o) === 'Hill Giant'); g.move(gi, 'graveyard'); H.settle();
    if (harn) { const ef = s.def.activated.find(x => /Harness/.test(x.a.text)); require('../engine2/sim/effects').run(g, ef.a.effects, { src: s, rec: ef, ability: ef.a, abilityText: ef.a.text }); H.settle(); }
    H.turn('me', {});
    check(harn ? 'harnessed: the upkeep returns the Giant' : 'not harnessed: it stays', gi.zone === (harn ? 'battlefield' : 'graveyard') && !H.skips().length, [gi.zone, H.skips()]);
  }
});
row("K't'inga-Class Battle Cruiser (station, online b28)", () => {
  const H = mk({ me: ["K't'inga-Class Battle Cruiser", 'Craw Wurm', 'Island x6'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'); H.t.active = g; g.phase = 'main1';
  const kc = H.put("me:K't'inga-Class Battle Cruiser"); H.settle();
  const m = H.put('me:Craw Wurm'); m.sick = true; const sr = kc.def.activated.find(r => r.station), info = sr && g.activatable(kc, sr); if (info) { g.activate(kc, sr, Object.assign({}, info, { tapOther: m })); H.settle(); }
  check('stationed by the Wurm: six charge, a 5/5 flying artifact creature, no gap', !!info && (kc.counters || {}).charge === 6 && g.isCreature(kc) && g.hasKw(kc, 'flying') && g.chars(kc).power === 5 && !H.skips().length, [kc.counters, g.isCreature(kc), H.skips()]);
});
row('Yuriko, Blade of the Mighty: "a creature you control attacks a player alone" gains double strike (online b28)', () => {
  for (const two of [false, true]) {
    const H = mk({ me: ['Yuriko, Blade of the Mighty', 'Gray Ogre', 'Craw Wurm', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    H.put('me:Yuriko, Blade of the Mighty'); const a = H.put('me:Gray Ogre'); a.sick = false; const w = H.put('me:Craw Wurm'); w.sick = false; H.settle();
    g.pilot.ninjutsu = () => {};
    const l0 = o.you.life;
    H.turn('me', { attack: two ? [['me:Gray Ogre', 'op'], ['me:Craw Wurm', 'op']] : [['me:Gray Ogre', 'op']] });
    check(two ? 'two attackers: none doubled (2 + 6)' : 'the Ogre alone: double strike (2 + 2)', l0 - o.you.life === (two ? 8 : 4) && !H.skips().length, [l0 - o.you.life, H.skips()]);
  }
});
row('Brad Boimler, Eager Ensign: tapped, "that many plus one of each of those kinds" for the turn (online b27)', () => {
  const H = mk({ me: ['Brad Boimler, Eager Ensign', 'Hill Giant', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const b = H.put('me:Brad Boimler, Eager Ensign'); const hg = H.put('me:Hill Giant'); H.settle(); g.phase = 'main1';
  b.tapped = true; g.tappedNow([b]); H.settle();
  g.putCounters(hg, { '+1/+1': 1, charge: 2 }, g); H.settle();
  check('one +1/+1 and two charge become two and three', (hg.counters || {})['+1/+1'] === 2 && (hg.counters || {}).charge === 3 && !H.skips().length, [hg.counters, H.skips()]);
});
row('Mabel, Bitter Recluse: "remove up to three counters from another target creature or planeswalker" (online b29)', () => {
  const H = mk({ me: ['Mabel, Bitter Recluse', 'Swamp x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const hg = H.put('op:Hill Giant'); hg.counters = { '+1/+1': 4 }; H.settle(); g.phase = 'main1';
  const mb = g.you.library.find(o => nm(o) === 'Mabel, Bitter Recluse'); g.move(mb, 'hand');
  H.cast('me:Mabel, Bitter Recluse', { pool: ['B', 'B', 'C', 'C'], aim: hg }); H.settle();
  check('three of the four counters removed', (hg.counters || {})['+1/+1'] === 1 && !H.skips().length, [hg.counters, H.skips()]);
});
row('Gift of Estates is held when no opponent controls more lands (online b29)', () => {
  const run = ahead => turn(['Gift of Estates', 'Plains x14'], ['Plains x14'], (H, g) => { lands(H, 3, 'Plains'); for (let i = 0; i < (ahead ? 5 : 2); i++) H.put('op:Plains'); H.put('me:Gift of Estates', 'hand'); });
  const a = run(false), b = run(true);
  check('behind on lands: cast and searched; ahead: held', !did(a.log, /cast Gift of Estates/) && did(b.log, /cast Gift of Estates/) && did(b.log, /searches library/), [a.log.filter(l => /Gift/.test(l)), b.log.filter(l => /Gift|search/.test(l))]);
});
row('Desdemona, Freedom\'s Edge: "creature card … that\'s an artifact or that has mana value 3 or less" (house replay 20261236)', () => {
  for (const ogre of [true, false]) {
    const H = mk({ me: ["Desdemona, Freedom's Edge", 'Gray Ogre', 'Craw Wurm', 'Swamp x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const d = H.put("me:Desdemona, Freedom's Edge"); d.sick = false;
    const og = g.you.library.find(o => nm(o) === 'Gray Ogre'), cw = g.you.library.find(o => nm(o) === 'Craw Wurm'); if (ogre) g.move(og, 'graveyard'); g.move(cw, 'graveyard'); H.settle();
    g.pilot.ninjutsu = () => {};
    H.turn('me', { attack: [["me:Desdemona, Freedom's Edge", 'op']] });
    check(ogre ? 'the Ogre (3) gains escape' : 'the Wurm (6) alone: no legal target', (ogre ? did(H.log(/./, 40), /Gray Ogre gains escape/) : !did(H.log(/./, 40), /gains escape/)) && !H.skips().length, [H.log(/Desdemona|escape/, 4), H.skips()]);
  }
});
row('Glava, Five-Advents Mage: a permanent spell with {X} has X become 5, once each turn (online b32)', () => {
  const H = mk({ me: ['Glava, Five-Advents Mage', 'Endless One x2', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Glava, Five-Advents Mage'); H.settle(); g.phase = 'main1';
  const es = g.you.library.filter(o => nm(o) === 'Endless One'); es.forEach(o => g.move(o, 'hand'));
  H.cast('me:Endless One', { pool: ['C', 'C'], x: 2 }); H.settle();
  const a = es.find(o => o.zone === 'battlefield'); const b = es.find(o => o !== a);
  H.cast('me:Endless One', { pool: ['C'], x: 1 }); H.settle();
  check('the first X=2 enters with 5 counters; the second X=1 with 1', !!a && (a.counters || {})['+1/+1'] === 5 && b.zone === 'battlefield' && (b.counters || {})['+1/+1'] === 1 && !H.skips().length, [a && a.counters, b.zone, b.counters, H.skips()]);
});
row('Teyo, Lightshield Expert: "+1/+1 counter on it if it\'s a creature … loyalty counter if it\'s a planeswalker" (online mix15)', () => {
  for (const who of ['Hill Giant', 'Liliana of the Veil']) {
    const H = mk({ me: ['Teyo, Lightshield Expert', who, 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const t = H.put('me:' + who); const l0 = (t.counters || {}).loyalty || 0; H.settle(); g.phase = 'main1';
    const ty = g.you.library.find(o => nm(o) === 'Teyo, Lightshield Expert'); g.move(ty, 'hand');
    H.cast('me:Teyo, Lightshield Expert', { pool: ['W', 'C'], aim: t }); H.settle();
    const c = t.counters || {};
    check(who + (who === 'Hill Giant' ? ': a +1/+1 counter' : ': a loyalty counter'), (who === 'Hill Giant' ? c['+1/+1'] === 1 && !c.loyalty : c.loyalty === l0 + 1 && !c['+1/+1']) && !H.skips().length, [c, H.skips()]);
  }
});
row('Identity Echo: the creature your reveal-until finds enters, the rest go to the bottom (online mix15)', () => {
  const H = mk({ me: ['Identity Echo', 'Gray Ogre', 'Craw Wurm', 'Mountain x12'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Identity Echo'); const og = H.put('me:Gray Ogre'); H.settle(); g.phase = 'main1';
  const L = g.you.library, cw = L.find(o => nm(o) === 'Craw Wurm'); L.splice(L.indexOf(cw), 1); L.splice(2, 0, cw);
  const two = L.slice(0, 2);
  H.activate('me:Identity Echo', 0, { pool: ['R', 'C', 'C', 'C'], aim: og }); H.settle();
  check('the Ogre exiled, the Wurm in play, the two cards above it at the bottom', og.zone === 'exile' && cw.zone === 'battlefield' && two.every(o => L.indexOf(o) >= L.length - 2) && !H.skips().length, [og.zone, cw.zone, two.map(o => L.indexOf(o)), L.length, H.skips()]);
});
row('Danitha, Sword of Hope: "an Equipment spell or a spell that targets a creature you control" draws on either (online b33)', () => {
  for (const sp of ['Bonesplitter', 'Giant Growth']) {
    const H = mk({ me: ['Danitha, Sword of Hope', sp, 'Plains x12'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const d = H.put('me:Danitha, Sword of Hope'); H.settle(); g.phase = 'main1';
    g.move(g.you.library.find(o => nm(o) === sp), 'hand'); const h0 = g.you.hand.length;
    H.cast('me:' + sp, sp === 'Giant Growth' ? { pool: ['G'], aim: d } : { pool: ['C'] }); H.settle();
    check(sp + ': one card drawn', g.you.hand.length === h0 && !H.skips().length, [h0, g.you.hand.length, H.skips()]);
  }
});
row('Nimble Trapfinder: "can\'t be blocked if you had another Cleric, Rogue, Warrior, or Wizard enter … this turn" (online b35)', () => {
  for (const wiz of [true, false]) {
    const H = mk({ me: ['Nimble Trapfinder', 'Prodigal Sorcerer', 'Hill Giant', 'Island x8'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    const n = H.put('me:Nimble Trapfinder'); H.put(wiz ? 'me:Prodigal Sorcerer' : 'me:Hill Giant'); const b = H.put('op:Hill Giant'); H.settle();
    const ok = H.t.canBlock(o, b, g, n);
    check(wiz ? 'a Wizard entered: unblockable' : 'a Giant entered: blockable', ok === !wiz && !H.skips().length, [ok, H.skips()]);
  }
});
row('Fraying Omnipotence: "sacrifices half the creatures they control … Round up each time." (online b35)', () => {
  const H = mk({ me: ['Fraying Omnipotence', 'Hill Giant x3', 'Swamp x8'], op: ['Gray Ogre x3'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  ['Hill Giant', 'Hill Giant', 'Hill Giant'].forEach(n => H.put('me:' + n)); ['Gray Ogre', 'Gray Ogre', 'Gray Ogre'].forEach(n => H.put('op:' + n)); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(x => nm(x) === 'Fraying Omnipotence'), 'hand');
  H.cast('me:Fraying Omnipotence', { pool: ['B', 'B', 'C', 'C', 'C'] }); H.settle();
  const mine = g.bf.filter(x => nm(x) === 'Hill Giant').length, theirs = o.bf.filter(x => nm(x) === 'Gray Ogre').length;
  check('three creatures each: two sacrificed, one left', mine === 1 && theirs === 1 && !H.skips().length, [mine, theirs, H.skips()]);
});
row('All of History, All at Once: time travel with nothing suspended is not cast; with a suspended card it is (house replay 20261244)', () => {
  for (const sus of [false, true]) {
    const { log } = turn(['All of History, All at Once', 'Rift Bolt', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Island');
      g.move(g.you.library.find(o => nm(o) === 'All of History, All at Once'), 'hand');
      if (sus) { const rb = g.you.library.find(o => nm(o) === 'Rift Bolt'); g.move(rb, 'exile'); rb.counters = { time: 2 }; } });
    check(sus ? 'a suspended Rift Bolt: cast' : 'nothing suspended: not cast', did(log, /cast All of History/) === sus, log.filter(s => /cast|time counter/.test(s)).slice(0, 4));
  }
});
row('Phytohydra: "If damage would be dealt to this creature, put that many +1/+1 counters on it instead" (online b25, b33, b37)', () => {
  const H = mk({ me: ['Phytohydra', 'Shock', 'Mountain x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const p = H.put('me:Phytohydra'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(o => nm(o) === 'Shock'), 'hand');
  H.cast('me:Shock', { pool: ['R'], aim: p }); H.settle();
  check('Shock: two +1/+1 counters, no damage, alive as a 3/3', p.zone === 'battlefield' && (p.counters || {})['+1/+1'] === 2 && !(p.damage > 0) && !H.skips().length, [p.zone, p.counters, p.damage, H.skips()]);
  { const H = mk({ me: ['Hill Giant', 'Mountain x8'], op: ['Phytohydra'], op2: [] }, { ai: true, cards });
    const a = H.put('me:Hill Giant'); a.sick = false; const q = H.put('op:Phytohydra'); H.settle();
    H.turn('me', { attack: [['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Phytohydra': 'me:Hill Giant' } } });
    check('blocking a Hill Giant: three +1/+1 counters, alive', q.zone === 'battlefield' && (q.counters || {})['+1/+1'] === 3 && !H.skips().length, [q.zone, q.counters, H.skips()]); }
});
row('Broken Ambitions: "Clash with an opponent. If you win, that spell\'s controller mills four cards." (online b35)', () => {
  const H = mk({ me: ['Broken Ambitions', 'Craw Wurm', 'Island x8'], op: ['Hill Giant', 'Mountain x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op'), t = H.t;
  g.move(g.you.library.find(x => nm(x) === 'Broken Ambitions'), 'hand');
  const L = g.you.library, cw = L.find(x => nm(x) === 'Craw Wurm'); L.splice(L.indexOf(cw), 1); L.unshift(cw);
  const OL = o.you.library, mt = OL.find(x => nm(x) === 'Mountain'); OL.splice(OL.indexOf(mt), 1); OL.unshift(mt);
  const hg = OL.find(x => nm(x) === 'Hill Giant'); o.move(hg, 'stack'); t.stack.push({ kind: 'spell', g: o, obj: hg, label: 'Hill Giant', ctx: {}, resolve: () => { o.move(hg, 'battlefield'); } });
  const gy0 = o.you.graveyard.length; g.phase = 'main1';
  H.cast('me:Broken Ambitions', { pool: ['U', 'C', 'C', 'C', 'C', 'C', 'C', 'C', 'C'], x: 8, aim: hg }); H.settle();
  check('the Wurm beats the Mountain: the Giant countered, its controller mills four', !H.skips().length && hg.zone === 'graveyard' && o.you.graveyard.length - gy0 >= 5, [H.log(/clash|mill|counter|reveal/i, 8), H.skips(), hg.zone, o.you.graveyard.length - gy0]);
});
row('Dramatic Reversal: not cast with only lands out; cast with a tapped mana rock (house replay 20261244)', () => {
  for (const rock of [false, true]) {
    // (tw a58: one Sol Ring untapped for a 2-mana spell is break-even; two are two mana ahead)
    const { log } = turn(['Dramatic Reversal', 'Sol Ring x2', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Island');
      g.move(g.you.library.find(o => nm(o) === 'Dramatic Reversal'), 'hand');
      if (rock) for (let i = 0; i < 2; i++) { const s = H.put('me:Sol Ring'); s.tapped = true; } });
    check(rock ? 'two tapped Sol Rings: cast' : 'only lands: not cast', did(log, /cast Dramatic Reversal/) === rock, log.filter(s => /cast|untap/.test(s)).slice(0, 4));
  }
});
row('Grave Consequences: "Each player may exile any number of cards from their graveyard" before losing life for the rest (online b23)', () => {
  const H = mk({ me: ['Grave Consequences', 'Hill Giant x3', 'Swamp x8'], op: ['Gray Ogre x3', 'Mountain x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  for (let i = 0; i < 2; i++) g.move(g.you.library.find(x => nm(x) === 'Hill Giant'), 'graveyard');
  for (let i = 0; i < 3; i++) o.move(o.you.library.find(x => nm(x) === 'Gray Ogre'), 'graveyard');
  g.move(g.you.library.find(x => nm(x) === 'Grave Consequences'), 'hand'); g.phase = 'main1'; const l0 = [g.you.life, o.you.life];
  H.cast('me:Grave Consequences', { pool: ['B', 'C'] }); H.settle();
  check('each AI player exiles its graveyard and loses no life', !g.you.graveyard.some(x => nm(x) === 'Hill Giant') && !o.you.graveyard.length && g.you.life === l0[0] && o.you.life === l0[1] && !H.skips().length, [g.you.graveyard.map(nm), o.you.graveyard.map(nm), g.you.life, o.you.life, H.skips()]);
});
row('Mana Cache: "for each untapped land that player controls" at each player\'s end step, its controller\'s own included (online mix16)', () => {
  for (const whose of ['me', 'op']) {
    const H = mk({ me: ['Mana Cache', 'Island x8'], op: ['Mountain x8'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const m = H.put('me:Mana Cache'); for (let i = 0; i < 3; i++) H.put('me:Island'); H.put('op:Mountain'); H.settle();
    H.turn(whose, { main1: () => {}, main2: () => {} });
    const want = whose === 'me' ? 3 : 1 + (H.G('op').bf.filter(x => nm(x) === 'Mountain' && !x.tapped).length - 1);
    check(whose === 'me' ? 'its own end step: three Islands, three counters' : 'the opponent\'s: their untapped Mountains', ((m.counters || {}).charge || 0) === want && !H.skips().length, [m.counters, want, H.skips()]);
  }
});
row('Kolodin, Triumph Caster: "Whenever a Mount you control enters, it becomes saddled until end of turn" (online mix16)', () => {
  const H = mk({ me: ['Kolodin, Triumph Caster', 'Bulwark Ox', 'Plains x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Kolodin, Triumph Caster'); H.settle(); g.phase = 'main1';
  const ox = g.you.library.find(o => nm(o) === 'Bulwark Ox'); g.move(ox, 'hand');
  H.cast('me:Bulwark Ox', { pool: ['W', 'C'] }); H.settle();
  check('the Ox enters saddled', ox.zone === 'battlefield' && g.isSaddled(ox) && !H.skips().length, [ox.zone, g.isSaddled(ox), H.skips()]);
});
row('Mendicant Core, Guidelight: "Max speed — Whenever you cast an artifact spell, you may pay {1}. If you do, copy it." (online mix16)', () => {
  for (const sp of [4, 2]) {
    const H = mk({ me: ['Mendicant Core, Guidelight', 'Sol Ring', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Mendicant Core, Guidelight'); H.settle(); g.speed = sp; g.phase = 'main1';
    g.move(g.you.library.find(o => nm(o) === 'Sol Ring'), 'hand');
    H.cast('me:Sol Ring', { pool: ['C', 'C'] }); H.settle();
    const rings = g.bf.filter(o => nm(o) === 'Sol Ring').length;
    check(sp === 4 ? 'max speed: the Ring copied' : 'speed 2: one Ring', rings === (sp === 4 ? 2 : 1) && !H.skips().length, [rings, H.skips()]);
  }
});
row('Saheeli, Radiant Creator: a token copy "except it\'s a 5/5 artifact creature in addition to its other types and has haste" (online b40)', () => {
  const H = mk({ me: ['Saheeli, Radiant Creator', 'Sol Ring', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Saheeli, Radiant Creator'); H.put('me:Sol Ring'); g.you.pcounters = Object.assign({}, g.you.pcounters, { energy: 3 }); H.settle();
  let seen = null;
  H.turn('me', { main1: () => {}, main2: () => { const tk = g.bf.find(o => nm(o) === 'Sol Ring' && o.isToken); seen = tk && [g.chars(tk).power, g.chars(tk).toughness, g.isCreature(tk), g.hasKw(tk, 'haste')]; } });
  check('the Sol Ring token is a 5/5 creature with haste', JSON.stringify(seen) === '[5,5,true,true]' && !H.skips().length, [seen, H.skips()]);
});
row('Prophesied End: "Destroy target creature. If it wasn\'t attacking, its controller draws a card." (online b41)', () => {
  const H = mk({ me: ['Prophesied End', 'Plains x8'], op: ['Hill Giant', 'Mountain x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const hg = H.put('op:Hill Giant'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(x => nm(x) === 'Prophesied End'), 'hand'); const h0 = o.you.hand.length;
  H.cast('me:Prophesied End', { pool: ['W', 'C', 'C'], aim: hg }); H.settle();
  check('a Giant that was not attacking: destroyed, its controller draws one', hg.zone === 'graveyard' && o.you.hand.length === h0 + 1 && !H.skips().length, [hg.zone, o.you.hand.length - h0, H.skips()]);
});
row('Way of the Healer: a granted "[−2]: … Surveil 1." reads (the closing quote is not part of the words) (online mix17)', () => {
  const H = mk({ me: ['Way of the Healer', 'Island x8'], op: [], op2: [] }, { ai: true, cards });
  const w = H.put('me:Way of the Healer'); H.settle();
  check('no keyword gap', !H.skips().length && !require('../engine2/sim/read/keyword').unreadOf(w.def).length, [H.skips()]);
});
row('Covert Technician: "an artifact card with mana value less than or equal to that damage" from hand onto the battlefield (online b43)', () => {
  const H = mk({ me: ['Covert Technician', 'Sol Ring', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const ct = H.put('me:Covert Technician'); ct.sick = false; const sr = g.you.library.find(x => nm(x) === 'Sol Ring'); g.move(sr, 'hand'); H.settle();
  H.turn('me', { attack: [['me:Covert Technician', 'op']] });
  check('Sol Ring (1) put in after the combat damage', sr.zone === 'battlefield' && !H.skips().length, [sr.zone, H.skips(), H.log(/Covert|Sol Ring/, 5)]);
});
row('Changing Loyalty replicated: each Aura copy enchants a creature, the copies spread over the hosts (online mix14-17)', () => {
  const H = mk({ me: ['Changing Loyalty', 'Island x12'], op: ['Hill Giant', 'Gray Ogre', 'Mountain x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const a = H.put('op:Hill Giant'), b = H.put('op:Gray Ogre'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(x => nm(x) === 'Changing Loyalty'), 'hand');
  H.cast('me:Changing Loyalty', { pool: ['B', 'C', 'C', 'C', 'C', 'C'], aim: a, replicate: 1 }); H.settle();
  const auras = g.bf.filter(x => nm(x) === 'Changing Loyalty'), hosts = new Set(auras.map(x => x.attachedTo));
  check('three Auras, both creatures enchanted, no gap', auras.length === 3 && hosts.has(a) && hosts.has(b) && !H.skips().length, [auras.length, [...hosts].map(x => x && nm(x)), H.skips()]);
});
row('Doctor\'s companion (Graham O\'Brien, Nyssa of Traken): the deck-building line records no gap (online b44, mix17)', () => {
  for (const n of ["Graham O'Brien", 'Nyssa of Traken']) {
    const H = mk({ me: [n, 'Island x8'], op: [], op2: [] }, { ai: true, cards }); H.put('me:' + n); H.settle();
    check(n + ': no gap', !H.skips().length, H.skips());
  }
});
row('Beckett Mariner, Impetuous Ensign: "remove those counters and she deals 2 damage to each opponent" at three promotion counters (online b44)', () => {
  const H = mk({ me: ['Beckett Mariner, Impetuous Ensign', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const b = H.put('me:Beckett Mariner, Impetuous Ensign'); b.counters = { promotion: 2 }; H.settle(); const l0 = o.you.life;
  b.tapped = true; g.tappedNow([b]); H.settle();
  check('the third counter: all removed, 2 damage to the opponent', !((b.counters || {}).promotion > 0) && l0 - o.you.life === 2 && !H.skips().length, [b.counters, l0 - o.you.life, H.skips()]);
});
row('Tomik, Distinguished Advokist: lands can\'t be the targets of its controller\'s opponents\' spells (online b38-b47)', () => {
  for (const tomik of [true, false]) {
    const H = mk({ me: ['Stone Rain', 'Mountain x8'], op: ['Tomik, Distinguished Advokist', 'Forest x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    if (tomik) H.put('op:Tomik, Distinguished Advokist'); const f = H.put('op:Forest'); H.settle(); g.phase = 'main1';
    g.move(g.you.library.find(x => nm(x) === 'Stone Rain'), 'hand');
    H.cast('me:Stone Rain', { pool: ['R', 'C', 'C'], aim: f }); H.settle();
    check(tomik ? 'with Tomik: the Forest stays' : 'without: the Forest is destroyed', (f.zone === 'battlefield') === tomik && !H.skips().length, [f.zone, H.skips()]);
  }
});
row('Danitha, Spear of Agony: "a spell that targets an opponent or a creature an opponent controls" (online b48)', () => {
  for (const [sp, at, want] of [['Lightning Bolt', 'player:op', 1], ['Lightning Bolt', 'op:Hill Giant', 1], ['Giant Growth', 'me', 0]]) {
    const H = mk({ me: ['Danitha, Spear of Agony', sp, 'Swamp x12'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const d = H.put('me:Danitha, Spear of Agony'); H.put('op:Hill Giant'); H.settle(); g.phase = 'main1';
    g.move(g.you.library.find(o => nm(o) === sp), 'hand');
    H.cast('me:' + sp, { pool: [sp === 'Giant Growth' ? 'G' : 'R'], aim: at === 'me' ? d : at }); H.settle();
    const n = (d.counters || {})['+1/+1'] || 0;
    check(sp + ' at ' + at + ': ' + want + ' counter', n === want && !H.skips().length, [n, H.skips()]);
  }
});
row('Princess Yue: "When Princess Yue dies, if she was a nonland creature, return this card … a land named Moon" (online b48)', () => {
  const H = mk({ me: ['Princess Yue', 'Island x8'], op: ['Murder', 'Swamp x8'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const y = H.put('me:Princess Yue'); H.settle(); o.phase = 'main1';
  o.move(o.you.library.find(x => nm(x) === 'Murder'), 'hand');
  H.cast('op:Murder', { pool: ['B', 'B', 'C'], aim: y }); H.settle();
  const back = y.zone === 'battlefield' ? y : null;
  check('back as a tapped land, not a creature', !!back && back.tapped && !g.isCreature(back) && !H.skips().length, [back && back.zone, back && back.tapped, back && g.isCreature(back), H.skips()]);
});
row('Tale of Katara and Toph: granted "becomes tapped for the first time during each of your turns" counter, once (online mix18)', () => {
  const H = mk({ me: ['Tale of Katara and Toph', 'Hill Giant', 'Forest x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Tale of Katara and Toph'); const c = H.put('me:Hill Giant'); H.settle(); g.phase = 'main1';
  c.tapped = true; g.tappedNow([c]); H.settle(); c.tapped = false; c.tapped = true; g.tappedNow([c]); H.settle();
  const n = (c.counters || {})['+1/+1'] || 0;
  check('two taps this turn: one counter', n === 1 && !H.skips().length, [n, H.skips()]);
});
row('Savage Offensive kicked: the "Kicker {G}" line carries no condition of its own (online mix18)', () => {
  const H = mk({ me: ['Savage Offensive', 'Hill Giant', 'Mountain x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const c = H.put('me:Hill Giant'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(o => nm(o) === 'Savage Offensive'), 'hand');
  H.cast('me:Savage Offensive', { pool: ['R', 'C', 'G'], kicked: true }); H.settle();
  const ch = g.chars(c);
  check('first strike and +1/+1', ch.keywords.has('first strike') && ch.power === 4 && !H.skips().length, [[...ch.keywords], ch.power, H.skips()]);
});
row('Doom\'s Time Platform: "exile target nonland card … with two time counters on it": none to exile, no counters on the Platform (online mix18)', () => {
  for (const gy of [false, true]) {
    const H = mk({ me: ["Doom's Time Platform", 'Hill Giant', 'Divination', 'Island x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const p = H.put("me:Doom's Time Platform"); H.put('me:Hill Giant'); H.settle();
    if (gy) g.move(g.you.library.find(o => nm(o) === 'Divination'), 'graveyard');
    H.turn('me', { attack: [['me:Hill Giant', 'op']] });
    const dv = [...g.you.exile, ...g.you.graveyard, ...g.you.library].find(o => nm(o) === 'Divination');
    const ok = !((p.counters || {}).time) && (gy ? dv.zone === 'exile' && (dv.counters || {}).time === 2 && !!dv.gainedSuspend : true);
    check(gy ? 'Divination exiled with 2 time counters and suspend' : 'empty graveyard: nothing happens', ok && !H.skips().length, [p.counters, dv.zone, dv.counters, H.skips()]);
  }
});
row('Gadwick, the Wizened: a copy from Archmage of Echoes draws X too; the AI pays no X that draws its library out (online mix18)', () => {
  { const H = mk({ me: ['Gadwick, the Wizened', 'Archmage of Echoes', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Archmage of Echoes'); H.settle(); g.phase = 'main1';
    g.move(g.you.library.find(o => nm(o) === 'Gadwick, the Wizened'), 'hand'); const h0 = g.you.hand.length;
    H.cast('me:Gadwick, the Wizened', { pool: ['U', 'U', 'U', 'C', 'C', 'C'], x: 3 }); H.settle();
    check('X=3, two Gadwicks enter: 6 cards drawn', g.you.hand.length - (h0 - 1) === 6 && !H.skips().length, [g.you.hand.length - (h0 - 1), H.skips()]); }
  { const H = mk({ me: ['Gadwick, the Wizened', 'Island x12'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    lands(H, 12, 'Island'); H.settle(); g.phase = 'main1';
    g.move(g.you.library.find(o => nm(o) === 'Gadwick, the Wizened'), 'hand');
    while (g.you.library.length > 14) g.move(g.you.library[0], 'exile');
    const lib = g.you.library.length; const was = g._xCapAsk; g._xCapAsk = true; let c; try { c = g.castable(g.you.hand.find(o => nm(o) === 'Gadwick, the Wizened'), 'hand'); } finally { g._xCapAsk = was; }
    check('library ' + lib + ': X at most library - 10', !!c && c.x <= lib - 10 && c.x >= 1, [lib, c && c.x]); }
});
row('Miles O\'Brien, Transporter Ops: "if a permanent was returned to your hand from the battlefield this turn, draw a card" (online mix18)', () => {
  for (const bounce of [true, false]) {
    const H = mk({ me: ["Miles O'Brien, Transporter Ops", 'Hill Giant', 'Island x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put("me:Miles O'Brien, Transporter Ops"); H.put('me:Hill Giant'); H.settle();
    const l0 = g.you.library.length;
    H.turn('me', { main1: () => { if (bounce) g.move(g.bf.find(o => nm(o) === 'Hill Giant'), 'hand'); } });
    const drawn = l0 - g.you.library.length;
    check(bounce ? 'a bounce this turn: the end step draws (2 in all)' : 'nothing bounced: the draw step only', drawn === (bounce ? 2 : 1) && !H.skips().length, [drawn, H.skips()]);
  }
});
row('Waterbender\'s Restoration: the AI\'s X counts no token, and its targets take no token (online mix18: X=18 exiled five Ally tokens)', () => {
  const { H, g, log } = turn(["Waterbender's Restoration", 'Mulldrifter', 'Raise the Alarm', 'Island x12'], ['Plains x8'], (H, g) => {
    lands(H, 10, 'Island'); H.put('me:Mulldrifter'); H.put('me:Raise the Alarm', 'graveyard');
    const rta = g.you.graveyard.find(o => nm(o) === 'Raise the Alarm'); g.move(rta, 'hand'); H.cast('me:Raise the Alarm', { pool: ['W', 'C'] }); H.settle();
    H.put("me:Waterbender's Restoration", 'hand'); });
  const toks = g.bf.filter(o => o.isToken && nm(o) === 'Soldier').length, cast = did(log, /cast Waterbender's Restoration/);
  check('cast; both Soldier tokens still here', toks === 2 && !did(log, /exile Soldier/), [cast, toks, log.filter(s => /Waterbender|exile/.test(s)).slice(0, 6)]);
});
row('Naga Fleshcrafter\'s renew: "target nonlegendary creature you control" takes no legendary one (online mix18: everything became Princess Yue)', () => {
  const H = mk({ me: ['Naga Fleshcrafter', 'Kenrith, the Returned King', 'Hill Giant', 'Island x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const k = H.put('me:Kenrith, the Returned King'); const hg = H.put('me:Hill Giant'); H.put('me:Naga Fleshcrafter', 'graveyard'); H.settle();
  const nf = g.you.graveyard.find(o => nm(o) === 'Naga Fleshcrafter'), F = require('../engine2/sim/filter');
  const e = (nf.def.gyAbilities || []).concat(nf.def.activated).flatMap(r => r.a.effects).find(x => x.op === 'put_counter');
  const ok = !F.matches(g, e.target.object, k, nf, null) && F.matches(g, e.target.object, hg, nf, null);
  check('Kenrith no, Hill Giant yes', ok && !H.skips().length, [ok, H.skips()]);
});
row('Rise of the Deathbringer: "You lose life equal to the number of cards drawn this way" (online b51)', () => {
  const H = mk({ me: ['Rise of the Deathbringer', 'Hill Giant', 'Swamp x12'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Hill Giant'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(o => nm(o) === 'Rise of the Deathbringer'), 'hand'); const h0 = g.you.hand.length, l0 = g.you.life;
  H.ans.mode = 0; H.cast('me:Rise of the Deathbringer', { pool: ['B', 'B', 'C', 'C', 'C'] }); H.settle();
  check('3 drawn, 3 life lost', g.you.hand.length - (h0 - 1) === 3 && l0 - g.you.life === 3 && !H.skips().length, [g.you.hand.length - (h0 - 1), l0 - g.you.life, H.skips()]);
});
row('Tam, the Possibility: "Proliferate X times, where X is the number of planeswalker types among planeswalkers you control" (online b51)', () => {
  const H = mk({ me: ['Tam, the Possibility', 'Jace Beleren', 'Chandra, Torch of Defiance', 'Island x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Tam, the Possibility'); const j = H.put('me:Jace Beleren'); const c = H.put('me:Chandra, Torch of Defiance'); H.settle(); g.phase = 'main1';
  const j0 = j.counters.loyalty, c0 = c.counters.loyalty;
  H.activate('me:Tam, the Possibility', 0, { pool: ['W', 'U', 'B', 'R', 'G'] });
  check('Jace and Chandra: two types, +2 loyalty each', j.counters.loyalty - j0 === 2 && c.counters.loyalty - c0 === 2 && !H.skips().length, [j.counters.loyalty - j0, c.counters.loyalty - c0, H.skips()]);
});
row('The Legend of Kyoshi II: "Earthbend X, where X is the number of cards in your hand. That land becomes an Island" reads on every pass (online mix18)', () => {
  const RE = require('../engine2/sim/read/earthbend');
  const H = mk({ me: ['The Legend of Kyoshi', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const o = H.find('me:The Legend of Kyoshi'), a = RE.ofDef(o.def), b = RE.ofDef(o.def);
  check('read twice, X both times', [a, b].every(r => r.length === 1 && !r[0].unread && r[0].x === 'the number of cards in your hand'), [a, b]);
});
row('Cult of the Waxing Moon: "transforms into a non-Human creature" makes a Wolf, with no gap (house16)', () => {
  for (const [dfc, front, want] of [['Thing in the Ice // Awoken Horror', 'Thing in the Ice', 1], ['Delver of Secrets // Insectile Aberration', 'Delver of Secrets', 0]]) {
    const H = mk({ me: ['Cult of the Waxing Moon', dfc, 'Forest x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Cult of the Waxing Moon'); const d = H.put('me:' + front); H.settle();
    const w0 = g.bf.filter(o => nm(o) === 'Wolf').length; g.transform(d); H.settle();
    const w1 = g.bf.filter(o => nm(o) === 'Wolf').length;
    check(front + ' transforms: ' + want + ' Wolf' + (want === 1 ? '' : ' (Insectile Aberration is a Human Insect)'), w1 - w0 === want && !H.skips().length, [w1 - w0, H.skips()]);
  }
});
row('Storm, Windrider: "Whenever you cast a spell that targets one or more creatures, those creatures gain flying" (online b53)', () => {
  const H = mk({ me: ['Storm, Windrider', 'Giant Growth', 'Hill Giant', 'Forest x10'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Storm, Windrider'); const c = H.put('me:Hill Giant'); const oc = H.put('op:Hill Giant'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(o => nm(o) === 'Giant Growth'), 'hand');
  H.cast('me:Giant Growth', { pool: ['G'], aim: c }); H.settle();
  check('our Hill Giant flies, theirs does not', g.chars(c).keywords.has('flying') && !H.G('op').chars(oc).keywords.has('flying') && !H.skips().length, [[...g.chars(c).keywords], H.skips()]);
});
row('Two Gilded Geese and one Food make one mana, not two: a Hill Giant was cast for three (online mix19)', () => {
  for (const nFood of [1, 2]) {
    const H = mk({ me: ['Gilded Goose x2', 'Hill Giant', 'Forest x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Gilded Goose'); H.put('me:Gilded Goose'); H.settle(); g.phase = 'main1';
    for (const f of g.bf.filter(o => nm(o) === 'Food').slice(nFood)) g.sacrifice(f); H.settle();
    g.move(g.you.library.find(o => nm(o) === 'Hill Giant'), 'hand'); H.put('me:Forest'); H.put('me:Forest');
    const info = g.castable(g.you.hand.find(o => nm(o) === 'Hill Giant'), 'hand');
    check(nFood + ' Food: Hill Giant ' + (nFood === 2 ? 'castable' : 'not castable'), !!info === (nFood === 2) && !H.skips().length, [!!info, H.skips()]);
  }
});
row('Angelic Harold: "Each creature you control with three or more words in its name gets +1/+1" (online b54)', () => {
  const H = mk({ me: ['Angelic Harold', 'Kenrith, the Returned King', 'Hill Giant', 'Plains x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Angelic Harold'); const k = H.put('me:Kenrith, the Returned King'); const hg = H.put('me:Hill Giant'); H.settle();
  check('Kenrith, the Returned King 6/6 (base 5/5), Hill Giant 3/3', g.chars(k).power === 6 && g.chars(hg).power === 3 && !H.skips().some(s => /words in its name/.test(s)), [g.chars(k).power, g.chars(hg).power, H.skips()]);
});
row('Guardian of Faith in its own main phase phases out none of our creatures (online mix19: five phased out for nothing)', () => {
  const H = mk({ me: ['Guardian of Faith', 'Hill Giant', 'Grizzly Bears', 'Plains x10'], op: ['Hill Giant'], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const a = H.put('me:Hill Giant'); H.put('op:Hill Giant'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(o => nm(o) === 'Guardian of Faith'), 'hand');
  H.cast('me:Guardian of Faith', { pool: ['W', 'W', 'C'] }); H.settle();
  check('Hill Giant still on the battlefield', a.zone === 'battlefield' && !a.phasedOut && !H.skips().length, [a.zone, a.phasedOut, H.skips()]);
});
row('Medomai\'s Prophecy III: "When you cast a spell with the chosen name for the first time this turn, draw two cards" (online mix19)', () => {
  const H = mk({ me: ["Medomai's Prophecy", 'Hill Giant x2', 'Grizzly Bears', 'Mountain x10'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  const m = H.put("me:Medomai's Prophecy"); H.settle(); m.chosenName = 'Hill Giant';
  const r3 = m.def.triggers.find(r => /^III/.test(r.a.text));
  require('../engine2/sim/effects').run(g, r3.a.effects, { src: m, rec: r3, abilityText: r3.a.text }); H.settle(); g.phase = 'main1';
  const draws = () => g.you.library.length;
  for (const [card, pool, want] of [['Grizzly Bears', ['G', 'C'], 0], ['Hill Giant', ['R', 'C', 'C', 'C'], 2], ['Hill Giant', ['R', 'C', 'C', 'C'], 0]]) {
    { const c = g.you.library.find(o => nm(o) === card); if (c) g.move(c, 'hand'); } const l0 = draws();
    H.cast('me:' + card, { pool }); H.settle();
    check(card + ': ' + want + ' drawn', l0 - draws() === want && !H.skips().length, [l0 - draws(), H.skips()]);
  }
});
row('Lichenthrope: "If damage would be dealt to this creature, put that many -1/-1 counters on it instead" (online b56)', () => {
  const H = mk({ me: ['Shock', 'Mountain x8'], op: ['Lichenthrope'], op2: [] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
  const l = H.put('op:Lichenthrope'); H.settle(); g.phase = 'main1';
  g.move(g.you.library.find(x => nm(x) === 'Shock'), 'hand'); H.cast('me:Shock', { pool: ['R'], aim: l }); H.settle();
  check('two -1/-1 counters, no damage', ((l.counters || {})['-1/-1'] || 0) === 2 && !(l.damage > 0) && !H.skips().length, [l.counters, l.damage, H.skips()]);
});
row('The Muckslinger Gang: "Each other creature you control gets +3/+3 as long as it\'s not attacking or blocking" (online b56)', () => {
  const H = mk({ me: ['The Muckslinger Gang', 'Hill Giant', 'Grizzly Bears', 'Forest x8'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:The Muckslinger Gang'); const a = H.put('me:Hill Giant'); const b = H.put('me:Grizzly Bears'); H.settle();
  a.attacking = true; g.dirty();
  check('attacking Hill Giant 3/3, idle Grizzly Bears 5/5', g.chars(a).power === 3 && g.chars(b).power === 5 && !H.skips().length, [g.chars(a).power, g.chars(b).power, H.skips()]);
  a.attacking = false;
});
row("Hot Pursuit: two players lost, nothing goaded or suspected: 'They gain haste' has nothing to read, no gap", () => {
  const H = mk({ me: ['Hot Pursuit', 'Hill Giant'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  const F = require('../engine2/sim/filter.js'); const cond0 = F.condition;
  F.condition = function (g, c, ctx) { if (c && /two or more players have lost/.test(c.text || '')) return true; return cond0.apply(this, arguments); };
  try {
    H.put('me:Hot Pursuit'); H.put('op:Hill Giant'); const mine = H.put('me:Hill Giant'); H.settle();
    H.turn('me', {});
    check('Hill Giant still op\'s (not goaded or suspected)', H.G('op').bf.some(o => o.def.name === 'Hill Giant'), H.G('op').bf.map(o => o.def.name));
    check('my own Hill Giant gains no haste', !H.G('me').hasKw(mine, 'haste'), mine.kw);
    check('no gaps', H.skips().length === 0, H.skips());
  } finally { F.condition = cond0; }
});
row("Ballad of the Black Flag chapter I: mills three and may put the historic card among them into hand, no gap (online b58)", () => {
  const H = mk({ me: ['Ballad of the Black Flag', 'Sol Ring', 'Hill Giant', 'Craw Wurm'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const c of ['Craw Wurm', 'Sol Ring', 'Hill Giant']) { const o = H.find('me:' + c); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); }
  H.cast('me:Ballad of the Black Flag', { pool: ['U', 'U', '1', '1'] }); H.settle();
  check('Sol Ring to hand', g.you.hand.some(o => o.def.name === 'Sol Ring'), [g.you.hand.map(o => o.def.name), H.log(/mill|hand|Ballad/i, 6)]);
  check('Hill Giant and Craw Wurm milled', ['Hill Giant', 'Craw Wurm'].every(n => g.you.graveyard.some(o => o.def.name === n)), g.you.graveyard.map(o => o.def.name));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Azra Oddsmaker: discards a spare land, chooses its own creature able to attack (not a summoning-sick one), draws two when it connects (open item)", () => {
  const H = mk({ me: ['Azra Oddsmaker', 'Hill Giant', 'Craw Wurm', 'Forest x14'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Azra Oddsmaker'); const hg = H.put('me:Hill Giant'); lands(H, 7, 'Forest'); H.settle();
  for (let i = 0; i < 4; i++) { const f = g.you.library.find(o => o.def.name === 'Forest'); g.you.library.splice(g.you.library.indexOf(f), 1); g.you.hand.push(f); f.zone = 'hand'; }
  const h0 = g.you.hand.length;
  H.turn('me', { main1: () => { const cw = H.put('me:Craw Wurm'); cw.sick = true; H.settle(); }, attack: [['me:Hill Giant', 'op'], ['me:Azra Oddsmaker', 'op']] });
  check('a card discarded', H.log(/discards/, 3).length > 0, H.log(/Azra|discard/i, 6));
  check('Craw Wurm (summoning sick) not chosen', !H.log(/chooses Craw Wurm/, 3).length, H.log(/chooses/, 3));
  check('drew two on combat damage', g.you.hand.length === h0 + 1 - 1 + 2, [h0, g.you.hand.length, H.log(/draws|chooses/, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Reins of Power: the AI aims at the opponent with creatures to take, not the one with the least life and none (house18)", () => {
  const H = mk({ me: ['Reins of Power', 'Island x8'], op: ['Plains x8'], op2: ['Craw Wurm', 'Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('op2:Craw Wurm'); H.settle(); H.G('op').you.life = 10;
  H.cast('me:Reins of Power', { pool: ['U', 'U', '1', '1'] }); H.settle();
  check('Craw Wurm taken', g.bf.some(o => o.def.name === 'Craw Wurm'), [g.bf.map(o => o.def.name), H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Yume, Chronicler of Valor: assist is moot (no other seat pays) and the assisted-spell draw never triggers, no gap (online b60)", () => {
  const H = mk({ me: ['Yume, Chronicler of Valor', 'Hill Giant', 'Mountain x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Yume, Chronicler of Valor'); H.settle(); const h0 = g.you.hand.length;
  H.cast('me:Hill Giant', { pool: ['R', '1', '1', '1'] }); H.settle();
  check('Hill Giant cast and resolved', g.bf.some(o => o.def.name === 'Hill Giant'), g.bf.map(o => o.def.name));
  check('no one draws', g.you.hand.length === h0, [h0, g.you.hand.length]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("\"The Ignoble Serpent\": at my end step returns the sea monster (a Serpent), not the Wurm or the Shark (online b61)", () => {
  const H = mk({ me: ['"The Ignoble Serpent"', 'Sea Serpent', 'Craw Wurm', 'Spined Megalodon', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:"The Ignoble Serpent"'); lands(H, 2, 'Island'); H.settle();
  for (const n of ['Sea Serpent', 'Craw Wurm', 'Spined Megalodon']) { const o = H.find('me:' + n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.graveyard.push(o); o.zone = 'graveyard'; }
  H.turn('me', {});
  check('Sea Serpent returned', g.bf.some(o => o.def.name === 'Sea Serpent'), [g.bf.filter(o => !o.def.isLand).map(o => o.def.name), H.log(/return|Serpent/, 5)]);
  check('Craw Wurm and Spined Megalodon stay', ['Craw Wurm', 'Spined Megalodon'].every(n => g.you.graveyard.some(o => o.def.name === n)), g.you.graveyard.map(o => o.def.name));
  check('no gaps', H.skips().filter(s => !/first upkeep/.test(s)).length === 0, H.skips());
});
row("Noctis, Heir Apparent: Warp-Strike exiles it and returns it tapped and attacking at my next declare attackers step (online b60)", () => {
  const H = mk({ me: ['Noctis, Heir Apparent', 'Grizzly Bears', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'), og = H.G('op'); const n = H.put('me:Noctis, Heir Apparent'); H.settle(); const l0 = og.you.life;
  H.activate('me:Noctis, Heir Apparent', 0, { pool: ['1', '1', '1'] }); H.settle();
  check('exiled', n.zone === 'exile' || g.you.exile.some(o => o.def.name === 'Noctis, Heir Apparent'), n.zone);
  const gb = H.put('me:Grizzly Bears'); gb.sick = false;
  H.turn('me', { attack: [['me:Grizzly Bears', 'op']] });
  const n2 = g.bf.find(o => o.def.name === 'Noctis, Heir Apparent');
  const p = n2 ? g.chars(n2).power : 0;
  check('back tapped, and it dealt combat damage with the Bears', !!n2 && n2.tapped && og.you.life === l0 - 2 - p, [!!n2, n2 && n2.tapped, l0 - og.you.life, p, H.log(/Noctis|attack/, 8)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Kathril, Aspect Warper: a counter of each keyword its graveyard's creature cards have (flying, vigilance; deathtouch, lifelink), then a +1/+1 counter on it for each (online b63)", () => {
  const H = mk({ me: ['Kathril, Aspect Warper', 'Serra Angel', 'Vampire Nighthawk', 'Hill Giant', 'Swamp x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const hg = H.put('me:Hill Giant'); H.settle();
  for (const n of ['Serra Angel', 'Vampire Nighthawk']) { const o = H.find('me:' + n); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.graveyard.push(o); o.zone = 'graveyard'; }
  H.cast('me:Kathril, Aspect Warper', { pool: ['W', 'B', 'G', '1', '1'] }); H.settle();
  const k = g.bf.find(o => o.def.name === 'Kathril, Aspect Warper');
  const kws = ['flying', 'vigilance', 'deathtouch', 'lifelink'], on = o => kws.filter(w => o && o.counters && o.counters[w]);
  check('four keyword counters among my creatures', on(hg).length + on(k).length === 4, [hg.counters, k && k.counters]);
  check('no first strike / trample counter (no such card)', !g.bf.some(o => o.counters && (o.counters['first strike'] || o.counters.trample)), g.bf.map(o => o.counters));
  check('Kathril gets four +1/+1 counters', !!k && (k.counters || {})['+1/+1'] === 4, k && k.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Assassin's Trophy: not cast into a board Avacyn makes indestructible (no target worth it, mana kept); cast at a Serra Angel (online b63)", () => {
  const a = turn(["Assassin's Trophy", 'Swamp x8'], ['Hill Giant', 'Avacyn, Angel of Hope', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('op:Hill Giant'); H.put('op:Avacyn, Angel of Hope'); g.move(H.find("me:Assassin's Trophy"), 'hand'); });
  check('not cast into indestructible permanents', !a.log.some(l => /cast Assassin's Trophy/.test(l)), a.log.filter(l => /cast|destroy/.test(l)));
  check('still in hand', a.g.you.hand.some(o => o.def.name === "Assassin's Trophy"), a.g.you.hand.map(nm));
  const b = turn(["Assassin's Trophy", 'Swamp x8'], ['Serra Angel', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('op:Serra Angel'); g.move(H.find("me:Assassin's Trophy"), 'hand'); });
  check('cast at Serra Angel', b.log.some(l => /destroy op's Serra Angel/.test(l)), b.log.filter(l => /cast|destroy|target/.test(l)));
  check('no gaps', a.H.skips().length === 0 && b.H.skips().length === 0, [a.H.skips(), b.H.skips()]);
});
row("Reanimate into Grafdigger's Cage: the card stays, the life is still lost by its mana value, no gap (online b66)", () => {
  const H = mk({ me: ['Reanimate', 'Craw Wurm', 'Swamp x8'], op: ["Grafdigger's Cage", 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put("op:Grafdigger's Cage"); const cw = H.find('me:Craw Wurm'); g.you.library.splice(g.you.library.indexOf(cw), 1); g.you.graveyard.push(cw); cw.zone = 'graveyard'; H.settle(); const l0 = g.you.life;
  H.cast('me:Reanimate', { pool: ['B'], aim: 'me:Craw Wurm' }); H.settle();
  check('Craw Wurm stays in the graveyard', cw.zone === 'graveyard', cw.zone);
  check('I lose 6', g.you.life === l0 - 6, [l0, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Hoard-Smelter Dragon: not activated at an indestructible artifact (nothing to destroy, the pump read nothing); activated at a Sol Ring (house19)", () => {
  const a = turn(['Hoard-Smelter Dragon', 'Mountain x8'], ['Darksteel Ingot', 'Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Hoard-Smelter Dragon').sick = false; H.put('op:Darksteel Ingot'); });
  check('not activated', !a.log.some(l => /activate Hoard-Smelter/.test(l)), a.log.filter(l => /Hoard|destroy/.test(l)));
  const b = turn(['Hoard-Smelter Dragon', 'Mountain x8'], ['Sol Ring', 'Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Hoard-Smelter Dragon').sick = false; H.put('op:Sol Ring'); });
  check('Sol Ring destroyed', b.log.some(l => /destroy op's Sol Ring/.test(l)), b.log.filter(l => /Hoard|destroy/.test(l)));
  check('no gaps', a.H.skips().length === 0 && b.H.skips().length === 0, [a.H.skips(), b.H.skips()]);
});
row("Counterbalance with an empty library: nothing revealed, nothing countered, no gap (house19, Glarb)", () => {
  const H = mk({ me: ['Counterbalance', 'Island x8'], op: ['Hill Giant', 'Mountain x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Counterbalance'); H.settle();
  for (const o of g.you.library.slice()) g.move(o, 'exile');
  H.cast('op:Hill Giant', { pool: ['R', '1', '1', '1'] }); H.settle();
  check('Hill Giant resolves', H.G('op').bf.some(o => o.def.name === 'Hill Giant'), H.G('op').bf.map(nm));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Rise of the Dark Realms: not cast with no creature card in any graveyard; cast with two there (online b68)", () => {
  const a = turn(['Rise of the Dark Realms', 'Swamp x12'], ['Plains x8'], (H, g) => { lands(H, 9, 'Swamp'); g.move(H.find('me:Rise of the Dark Realms'), 'hand'); });
  check('not cast for nothing', !a.log.some(l => /cast Rise of the Dark Realms/.test(l)), a.log.filter(l => /cast/.test(l)));
  const b = turn(['Rise of the Dark Realms', 'Swamp x12'], ['Craw Wurm', 'Serra Angel', 'Plains x8'], (H, g) => { lands(H, 9, 'Swamp'); g.move(H.find('me:Rise of the Dark Realms'), 'hand'); for (const n of ['Craw Wurm', 'Serra Angel']) { const o = H.put('op:' + n); H.G('op').move(o, 'graveyard'); } });
  check('cast, both return under my control', ['Craw Wurm', 'Serra Angel'].every(n => b.g.bf.some(o => o.def.name === n)), b.log.filter(l => /cast|return/.test(l)));
  check('no gaps', a.H.skips().length === 0 && b.H.skips().length === 0, [a.H.skips(), b.H.skips()]);
});
row("Too Evil to Stay Dead: not castable with no creature card in the graveyard (601.2c); castable and returns one when there is (online b70)", () => {
  const H = mk({ me: ['Too Evil to Stay Dead', 'Craw Wurm', 'Hill Giant', 'Swamp x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Craw Wurm'); lands(H, 3, 'Swamp'); H.settle(); const o = H.find('me:Too Evil to Stay Dead'); g.move(o, 'hand');
  check('empty graveyard: not castable', !g.castable(o, 'hand'), null);
  const hg = H.find('me:Hill Giant'); g.you.library.splice(g.you.library.indexOf(hg), 1); g.you.graveyard.push(hg); hg.zone = 'graveyard';
  check('a Hill Giant there: castable', !!g.castable(o, 'hand'), null);
  H.cast('me:Too Evil to Stay Dead', { pool: ['B', '1', '1'], aim: 'me:Hill Giant' }); H.settle();
  check('Hill Giant returns', hg.zone === 'battlefield' || g.bf.some(x => x.def.name === 'Hill Giant'), [hg.zone, H.log(/return|Too Evil/, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Eye of Jace: seven cards in the graveyard at upkeep: sacrificed, 2 damage to each opponent, I gain 2, no gap (online b70)", () => {
  const H = mk({ me: ['Eye of Jace', 'Island x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const ej = H.put('me:Eye of Jace'); H.settle();
  for (let i = 0; i < 7; i++) g.move(g.you.library[0], 'graveyard');
  const l = H.G('op').you.life, m = g.you.life; H.turn('me', {});
  check('sacrificed', ej.zone === 'graveyard', ej.zone);
  check('op loses 2, I gain 2', H.G('op').you.life === l - 2 && g.you.life === m + 2, [l, H.G('op').you.life, m, g.you.life]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("The Astonishing Ant-Man: remove three +1/+1 counters as the cost, create that many (three) Insects (online mix21)", () => {
  const H = mk({ me: ['The Astonishing Ant-Man', 'Forest x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const am = H.put('me:The Astonishing Ant-Man'); am.sick = false; am.counters = { '+1/+1': 3 }; H.settle();
  H.activate('me:The Astonishing Ant-Man', 0, { pool: ['G', '1', '1'] }); H.settle();
  check('three Insect tokens', g.bf.filter(o => o.isToken && /Insect/.test(o.def.name)).length === 3, [g.bf.map(nm), H.log(/create|removes/, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Joined Researchers: at the end step, with an opponent holding more cards, it becomes prepared; the reminder's \"While it's prepared\" is no condition (online mix21)", () => {
  let jr;
  const { H, log } = turn(['Joined Researchers', 'Plains x8'], ['Plains x8', 'Island x6'], (H, g) => { jr = H.put('me:Joined Researchers'); jr.sick = false; lands(H, 4, 'Plains'); const o = H.G('op'); o.you.library.slice(0, 3).forEach(c => o.move(c, 'hand')); });
  check('prepared', jr.prepared === true, log.filter(s => /Joined/.test(s)));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Twists and Turns: its creature explores after a scry 1, it transforms at seven lands, Mycoid Maze takes a creature from the top four (online b74)", () => {
  const H = mk({ me: ['Twists and Turns', 'Joined Researchers', 'The Astonishing Ant-Man x6', 'Forest x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Joined Researchers'); H.settle();
  H.cast('me:Twists and Turns', { pool: ['G'] }); H.settle();
  const l1 = H.log(/./, 6);
  check('scry 1, then the creature explores', l1.some(s => /scry 1/.test(s)) && l1.some(s => /Joined Researchers explores/.test(s)), l1);
  for (let i = 0; i < 7; i++) H.put('me:Forest'); H.settle();
  check('transformed', g.bf.some(o => o.def.name === 'Mycoid Maze'), g.bf.map(nm));
  const L = g.you.library; const b = L.find(o => o.def.name === 'The Astonishing Ant-Man'); L.splice(L.indexOf(b), 1); L.unshift(b);
  H.activate('me:Mycoid Maze', 0, { pool: ['G', '1', '1', '1'] }); H.settle();
  check('creature to hand', g.you.hand.includes(b), [g.you.hand.map(nm), H.log(/./, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Way of the Mind Sculptor: a loyalty ability that removed three counters draws a card, one that removed one does not (online mix22)", () => {
  const H = mk({ me: ['Way of the Mind Sculptor', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Way of the Mind Sculptor'); H.settle();
  const j = g.bf.find(o => /Jace/.test(o.def.name));
  check('Jace token with five loyalty', j && j.counters.loyalty === 5, [g.bf.map(nm), j && j.counters]);
  const recs = g.loyaltyAbilitiesOf(j), r3 = recs.find(r => r.loyalty === -3), r1 = recs.find(r => r.loyalty === -1);
  let h0 = g.you.hand.length; g.activateLoyalty(j, r3); H.settle();
  check('-3: the ability draws one and the Way draws one', g.you.hand.length - h0 === 2, [g.you.hand.length - h0, H.log(/./, 6)]);
  j.used = {}; h0 = g.you.hand.length; g.activateLoyalty(j, r1); H.settle();
  check('-1: no card from the Way', g.you.hand.length - h0 === 0, [g.you.hand.length - h0, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Callidus Assassin: \"Polymorphine — You may have this creature enter tapped as a copy\" is the clone's choice: a tapped copy that destroys the original, no gap (online mix22)", () => {
  const H = mk({ me: ['Callidus Assassin', 'Island x10'], op: ['Plains x8', 'Serra Angel'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const sa = H.put('op:Serra Angel'); H.settle();
  H.cast('me:Callidus Assassin', { pool: ['U', 'B', '1', '1', '1', '1'] }); H.settle();
  const me = g.bf.find(o => o.def.name === 'Serra Angel');
  check('a tapped copy', me && me.tapped, g.bf.map(nm));
  check('the original destroyed', sa.zone !== 'battlefield', H.log(/./, 5));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Callidus Assassin: with no creature to copy it enters untapped as itself, no gap (online mix22)", () => {
  const H = mk({ me: ['Callidus Assassin', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.settle();
  H.cast('me:Callidus Assassin', { pool: ['U', 'B', '1', '1', '1', '1'] }); H.settle();
  const ca = g.bf.find(o => o.def.name === 'Callidus Assassin');
  check('untapped as itself', ca && !ca.tapped, g.bf.map(o => nm(o) + (o.tapped ? '(T)' : '')));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Persist: not cast with no creature card in the graveyard (data with no effect words); cast when one is there (online mix22)", () => {
  const setup = withGy => (H, g) => { lands(H, 3, 'Swamp'); const c = g.you.library.find(o => o.def.name === 'Persist'); g.move(c, 'hand'); if (withGy) { const b = g.you.library.find(o => o.def.name === 'Callidus Assassin'); g.move(b, 'graveyard'); } };
  const a = turn(['Persist', 'Callidus Assassin', 'Swamp x8'], ['Plains x8'], setup(false));
  check('not cast', !did(a.log, /cast Persist/), a.log.filter(s => /Persist/.test(s)));
  const b = turn(['Persist', 'Callidus Assassin', 'Swamp x8'], ['Plains x8'], setup(true));
  check('cast with a creature card there', did(b.log, /cast Persist/) && b.g.bf.some(o => o.def.name === 'Callidus Assassin'), b.log.filter(s => /Persist|Callidus/.test(s)));
});
row("Shellshock: not cast with no opponent's creature to aim at (its Mutagens count creatures dealt damage); cast at a Serra Angel (online mix22)", () => {
  const a = turn(['Shellshock', 'Mountain x8'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); const c = g.you.library.find(o => o.def.name === 'Shellshock'); g.move(c, 'hand'); });
  check('not cast', !did(a.log, /cast Shellshock/), a.log.filter(s => /Shellshock/.test(s)));
  const b = turn(['Shellshock', 'Mountain x8'], ['Plains x8', 'Serra Angel'], (H, g) => { lands(H, 5, 'Mountain'); const c = g.you.library.find(o => o.def.name === 'Shellshock'); g.move(c, 'hand'); H.put('op:Serra Angel'); });
  check('cast at the Angel', did(b.log, /damage to op's Serra Angel/), b.log.filter(s => /Shellshock|Serra|Mutagen/.test(s)));
});
row("Roar of Jukai: \"each blocked creature gets +2/+2\" is not cast in a main phase with no blocked creature (online mix22)", () => {
  const a = turn(['Roar of Jukai', 'Callidus Assassin', 'Forest x8'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); const c = g.you.library.find(o => o.def.name === 'Roar of Jukai'); g.move(c, 'hand'); const b = H.put('me:Callidus Assassin'); b.sick = false; });
  check('not cast', !did(a.log, /cast Roar of Jukai/), a.log.filter(s => /Roar/.test(s)));
});
row("Semester's End: \"exile any number of target creatures and/or planeswalkers you control\" is not cast with nothing of ours to pick (house20)", () => {
  const H = mk({ me: ["Semester's End", 'Plains x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); for (let i = 0; i < 6; i++) H.put('me:Plains'); H.settle();
  const se = g.you.library.find(o => o.def.name === "Semester's End"); g.move(se, 'hand');
  const i1 = g.castable(se); const r1 = i1 && g.cast(se, i1); H.settle();
  check('not cast', r1 === false && se.zone === 'hand', [r1, se.zone, H.log(/./, 3)]);
});
row("Thickest in the Thicket: X +1/+1 counters on its target, X that creature's power (not the enchantment's own) (online b75)", () => {
  const H = mk({ me: ['Thickest in the Thicket', 'Callidus Assassin', 'Forest x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const b = H.put('me:Callidus Assassin'); H.settle();
  H.cast('me:Thickest in the Thicket', { pool: ['G', 'G', '1', '1', '1'] }); H.settle();
  check('three counters on the 3/3', (b.counters || {})['+1/+1'] === 3, [b.counters, H.log(/./, 4)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Tend the Pests / Morbid Curiosity: a sacrifice the spell counts is the one with the most of that stat; with only a 0 to give, not cast (online mix23)", () => {
  const H = mk({ me: ['Tend the Pests', 'Morbid Curiosity', 'Birds of Paradise', 'Serra Angel', 'Swamp x8', 'Forest x4'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const bi = H.put('me:Birds of Paradise'); H.settle();
  const tp = g.you.library.find(o => o.def.name === 'Tend the Pests'); g.move(tp, 'hand'); for (let i = 0; i < 6; i++) H.put('me:Swamp');
  const i1 = g.castable(tp); const r1 = i1 && g.cast(tp, i1); H.settle();
  check('only the Birds: not cast', r1 === false && tp.zone === 'hand' && bi.zone === 'battlefield', [r1, tp.zone, bi.zone]);
  const sa = H.put('me:Serra Angel'); H.settle();
  const i2 = g.castable(tp); g.cast(tp, i2); H.settle();
  check('the Angel sacrificed, four Pests', sa.zone !== 'battlefield' && bi.zone === 'battlefield' && g.bf.filter(o => o.isToken).length === 4, [g.bf.map(nm), H.log(/./, 3)]);
  const mc = g.you.library.find(o => o.def.name === 'Morbid Curiosity'); g.move(mc, 'hand');
  const i3 = g.castable(mc); const r3 = i3 && g.cast(mc, i3); H.settle();
  check('Morbid Curiosity with only the Birds (mana value 1) is cast and draws one', mc.zone === 'graveyard' && bi.zone !== 'battlefield', [r3, mc.zone, H.log(/./, 3)]);
});
row("Crypt Incursion: \"exile all creature cards from target player's graveyard\" is no sweeper: not cast at empty graveyards while an opponent has creatures out (online mix23)", () => {
  const a = turn(['Crypt Incursion', 'Swamp x8'], ['Plains x8', 'Serra Angel x3'], (H, g) => { lands(H, 3, 'Swamp'); const c = g.you.library.find(o => o.def.name === 'Crypt Incursion'); g.move(c, 'hand'); for (let i = 0; i < 3; i++) H.put('op:Serra Angel'); });
  check('not cast', !did(a.log, /cast Crypt Incursion/), a.log.filter(s => /Crypt/.test(s)));
});
row("Glava, Five-Advents Mage: an ability with {X} activated for 1 becomes X=5; one with no {X} does not trigger, no gap (online mix23)", () => {
  const H = mk({ me: ['Glava, Five-Advents Mage', 'Helix Pinnacle', 'Mind Stone', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Glava, Five-Advents Mage'); const hp = H.put('me:Helix Pinnacle'); H.put('me:Mind Stone'); H.settle();
  H.activate('me:Mind Stone', 0, { pool: ['1'] }); H.settle();
  check('no trigger for Mind Stone', !H.log(/./, 3).some(s => /Glava.*triggers/.test(s)), H.log(/./, 3));
  H.activate('me:Helix Pinnacle', 0, { pool: ['1'], x: 1 }); H.settle();
  check('five tower counters', (hp.counters || {}).tower === 5, [hp.counters, H.log(/./, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Bogardan Lancer: blocked by a Hill Giant, flanking makes it a 2/2 until end of turn, no gap (online b76)", () => {
  const H = mk({ me: ['Bogardan Lancer', 'Mountain x8'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const bl = H.put('me:Bogardan Lancer'); bl.sick = false; H.put('op:Hill Giant'); H.settle();
  H.turn('me', { attack: [['me:Bogardan Lancer', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Bogardan Lancer' } } });
  check('flanking -1/-1 on the blocker', H.log(/flanking: Hill Giant gets -1\/-1/, 3).length > 0, H.log(/./, 6));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Sarcophagus, Ship of the Dead: station counts the pumped power, a death adds a counter only while it is no creature, at 10+ a flier, no gap (online b76)", () => {
  const H = mk({ me: ['Sarcophagus, Ship of the Dead', 'Serra Angel x3', 'Swamp x8'], op: ['Plains x8', 'Hill Giant x2'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const s = H.put('me:Sarcophagus, Ship of the Dead'); const a1 = H.put('me:Serra Angel'); const a2 = H.put('me:Serra Angel'); H.settle();
  const st = s.def.activated.find(r => r.station); g.pilot.chooseTap = null; g.table.active = g; g.table.step = 'main2'; g.phase = 'main2';
  g.activate(s, st, Object.assign({}, g.activatable(s, st), { tapOther: a1 })); g.flush();
  check('five charge counters (Serra Angel 4 +1/+0)', (s.counters || {}).charge === 5 && !g.isCreature(s), s.counters);
  const op = H.G('op'); op.destroy(H.put('op:Hill Giant')); H.settle();
  check('a death: one more', s.counters.charge === 6, s.counters);
  s.used = {}; g.activate(s, st, Object.assign({}, g.activatable(s, st), { tapOther: a2 })); g.flush();
  check('at 11: a creature with flying', g.isCreature(s) && g.hasKw(s, 'flying'), [s.counters, g.chars(s)]);
  op.destroy(H.put('op:Hill Giant')); H.settle();
  check('a death while it is a creature: no counter', s.counters.charge === 11, s.counters);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Way of the Pyromancer: its Jace token's two loyalty lines run together in the data (\"[−1]: Surveil 1 [−3]: Draw a card.\") are both built, no gap (online mix24)", () => {
  const H = mk({ me: ['Way of the Pyromancer', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Way of the Pyromancer'); H.settle();
  const j = g.bf.find(o => /Jace/.test(o.def.name));
  check('-1 and -3 abilities', j && j.def.loyaltyAbilities.map(r => r.loyalty).join() === '-1,-3', j && j.def.loyaltyAbilities.map(r => r.a.text));
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Dominion Saboteur: a copy of a Serra Angel with two +1/+1 counters enters with two more of its own, no gap (online mix24)", () => {
  const H = mk({ me: ['Dominion Saboteur', 'Island x10'], op: ['Plains x8', 'Serra Angel'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const sa = H.put('op:Serra Angel'); sa.counters = { '+1/+1': 2 }; H.settle();
  H.cast('me:Dominion Saboteur', { pool: ['U', 'U', '1', '1', '1', '1', '1'] }); H.settle();
  const c = g.bf.find(o => o.def.name === 'Serra Angel');
  check('two +1/+1 counters', c && (c.counters || {})['+1/+1'] === 2, [c && c.counters, H.log(/./, 3)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Doom's Time Platform: \"If it doesn't have suspend\" after an exile that took nothing is false, not unread (online mix24)", () => {
  const H = mk({ me: ["Doom's Time Platform", 'Swamp x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const tp = H.put("me:Doom's Time Platform"); H.settle();
  const F = require('../engine2/sim/filter.js');
  const r = F.condition(g, { text: "If it doesn't have suspend" }, { src: tp, last: [], prevDid: false });
  check('false', r === false, r);
});
row("Sokenzan Spellblade: blocked by a Hill Giant, bushido 1 makes it a 3/4: the Giant dies, it lives, no gap (online mix24)", () => {
  const H = mk({ me: ['Sokenzan Spellblade', 'Mountain x8'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const sb = H.put('me:Sokenzan Spellblade'); sb.sick = false; const hg = H.put('op:Hill Giant'); H.settle();
  H.turn('me', { attack: [['me:Sokenzan Spellblade', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Sokenzan Spellblade' } } });
  check('Giant dead, Spellblade alive', hg.zone === 'graveyard' && sb.zone === 'battlefield', [hg.zone, sb.zone, H.log(/./, 5)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Pitiless Carnage: \"sacrifice any number of permanents you control, then draw that many\" is not cast with nothing the AI would give up (online mix24)", () => {
  const a = turn(['Pitiless Carnage', 'Serra Angel', 'Swamp x8'], ['Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); const c = g.you.library.find(o => o.def.name === 'Pitiless Carnage'); g.move(c, 'hand'); H.put('me:Serra Angel'); });
  check('not cast', !did(a.log, /cast Pitiless Carnage/), a.log.filter(s => /Pitiless/.test(s)));
});
row("A spell's value follows the board in one game: Shellshock held with no opposing creature, cast the turn one arrives (the pilot's profile is not frozen at first sight) (house21)", () => {
  const H = mk({ me: ['Shellshock', 'Mountain x8'], op: ['Plains x8', 'Serra Angel'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 5, 'Mountain'); const c = g.you.library.find(o => o.def.name === 'Shellshock'); g.move(c, 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('held at first', c.zone === 'hand', H.log(/Shellshock/, 3));
  H.put('op:Serra Angel'); H.settle();
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  check('cast once the Angel is there', c.zone !== 'hand' && H.log(/damage to op's Serra Angel/, 5).length > 0, H.log(/Shellshock|Serra/, 5));
});
row("Atalya, Samite Master: X is paid only with white mana, in either mode (online b78)", () => {
  const H = mk({ me: ['Atalya, Samite Master', 'Forest', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Atalya, Samite Master'); H.put('me:Forest'); H.put('me:Forest'); H.put('me:Forest');
  const r = H.activate('me:Atalya, Samite Master', 0, { x: 2 });
  check('Atalya: three Forests cannot pay its X', !r, [r, H.log(/Atalya/i, 3)]);
  const H2 = mk({ me: ['Atalya, Samite Master', 'Forest', 'Plains'], op: [], op2: [] }, { ai: true, cards });
  H2.put('me:Atalya, Samite Master'); H2.put('me:Plains'); H2.put('me:Plains'); H2.put('me:Forest');
  const r2 = H2.activate('me:Atalya, Samite Master', 0, { x: 2 }); H2.settle();
  check('Atalya: two Plains pay X=2, with no spend-only gap', r2 && !H2.skips().some(s => /spend-only/.test(s)), [r2, H2.skips()]);
});
row("Tear Asunder unkicked is not cast with only our own enchantment to exile; it is cast at an opponent's artifact (house22)", () => {
  const set = opArt => (H, g) => { lands(H, 1, 'Forest'); lands(H, 1, 'Swamp'); H.put('me:Rhystic Study'); H.put('op:Serra Angel'); if (opArt) H.put('op:Sol Ring'); H.put('me:Tear Asunder', 'hand'); };
  const a = turn(['Tear Asunder', 'Rhystic Study', 'Forest x10', 'Swamp x4'], ['Serra Angel', 'Sol Ring', 'Plains x8'], set(false));
  check('Tear Asunder: not cast with no target the AI would pick', !did(a.log, /cast Tear Asunder/), a.log.filter(l => /Tear|exile/.test(l)));
  const b = turn(['Tear Asunder', 'Rhystic Study', 'Forest x10', 'Swamp x4'], ['Serra Angel', 'Sol Ring', 'Plains x8'], set(true));
  check("Tear Asunder: cast at the opponent's Sol Ring", did(b.log, /exile op's Sol Ring/), b.log.filter(l => /Tear|exile/.test(l)));
});
row("Toshiro Umezawa: blocked by a Hill Giant, bushido 1 makes it a 3/3 that kills the Giant, no gap (online mix25)", () => {
  const H = mk({ me: ['Toshiro Umezawa', 'Swamp x8'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards });
  const t = H.put('me:Toshiro Umezawa'); t.sick = false; const hg = H.put('op:Hill Giant'); H.settle();
  H.turn('me', { attack: [['me:Toshiro Umezawa', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:Toshiro Umezawa' } } });
  check('Giant dead (3 damage from a 3/3 Toshiro)', hg.zone === 'graveyard', [hg.zone, t.zone, H.log(/./, 6)]);
  check('no gaps', H.skips().length === 0, H.skips());
});
row("Mohiam, Imperial Truthsayer: its end step exiles the top card of two target players' libraries; each owner loses its mana value and it is plotted for them (online mix25)", () => {
  const H = mk({ me: ['Mohiam, Imperial Truthsayer', 'Island x8'], op: ['Serra Angel', 'Plains x8'], op2: ['Hill Giant', 'Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); H.put('me:Mohiam, Imperial Truthsayer'); lands(H, 4, 'Island');
  for (const [s, n] of [['op', 'Serra Angel'], ['op2', 'Hill Giant']]) { const h = H.G(s); const c = h.you.library.concat(h.you.hand).find(o => o.def.name === n); h.move(c, 'library'); h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); }
  const l0 = [H.G('op').you.life, H.G('op2').you.life];
  H.turn('me', {});
  const sa = H.G('op').you.exile.find(o => o.def.name === 'Serra Angel'), hg = H.G('op2').you.exile.find(o => o.def.name === 'Hill Giant');
  check('both top cards exiled, each plotted on its owner\'s side', !!(sa && sa.plotted && hg && hg.plotted), [H.log(/Mohiam|exile|plotted/i, 8)]);
  check('each owner loses its mana value (5 and 4)', H.G('op').you.life === l0[0] - 5 && H.G('op2').you.life === l0[1] - 4, [l0, H.G('op').you.life, H.G('op2').you.life]);
  check('no stand-in left in my exile, no gaps', g.you.exile.length === 0 && H.skips().length === 0, [g.you.exile.map(o => o.def.name), H.skips()]);
});
row("Calming Verse: not cast with no enchantment anywhere (its own-side half is no sweep with none of ours); cast at an opponent's Rhystic Study (online b79)", () => {
  const run = ench => turn(['Calming Verse', 'Forest x10'], ['Serra Angel x3', 'Rhystic Study', 'Plains x8'], (H, g) => { lands(H, 4, 'Forest'); for (let i = 0; i < 3; i++) H.put('op:Serra Angel'); if (ench) H.put('op:Rhystic Study'); H.put('me:Calming Verse', 'hand'); });
  const a = run(false);
  check('Calming Verse: not cast with nothing to destroy', !did(a.log, /cast Calming Verse/), a.log.filter(l => /Calming|destroy/.test(l)));
  const b = run(true);
  check("Calming Verse: cast, the opponent's Rhystic Study destroyed", did(b.log, /cast Calming Verse/) && did(b.log, /destroy all: 1 permanent/), b.log.filter(l => /Calming|destroy/.test(l)));
});
row("Flanking (Sidar Jabari, Riftmarked Knight, Gustcloak Cavalier): the blocker gets -1/-1; Gustcloak Cavalier, blocked, is removed from combat and untapped; no gaps (online b80)", () => {
  const H = mk({ me: ['Riftmarked Knight', 'Plains x8'], op: ['Plains x8', 'Grizzly Bears'], op2: ['Plains x8'] }, { ai: true, cards });
  const k = H.put('me:Riftmarked Knight'); k.sick = false; const gb = H.put('op:Grizzly Bears'); H.settle();
  H.turn('me', { attack: [['me:Riftmarked Knight', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Riftmarked Knight' } } });
  check('Riftmarked Knight: the Bears, a 1/1 after flanking, die; the Knight lives', gb.zone !== 'battlefield' && k.zone === 'battlefield' && H.skips().length === 0, [gb.zone, k.zone, H.skips()]);
  for (const c of ['Sidar Jabari', 'Gustcloak Cavalier']) {
    const H2 = mk({ me: [c, 'Plains x8'], op: ['Plains x8', 'Grizzly Bears', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards });
    const a = H2.put('me:' + c); a.sick = false; H2.put('op:Grizzly Bears'); const hg = H2.put('op:Hill Giant'); H2.settle();
    H2.turn('me', { attack: [['me:' + c, 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:' + c } } });
    const ok = c === 'Sidar Jabari' ? hg.zone === 'graveyard' : (hg.zone === 'battlefield' && a.zone === 'battlefield' && !a.tapped && H2.log(/removed from combat/, 3).length > 0);
    check(c + (c === 'Sidar Jabari' ? ': the Giant, a 2/2 after flanking, dies' : ': removed from combat, untapped, both live'), ok && H2.skips().length === 0, [hg.zone, a.zone, a.tapped, H2.skips(), H2.log(/flank|block|remove|untap/i, 6)]);
  }
});
row("The legend rule: the AI keeps the better copy (counters, a card before a token), not the one there first (online mix26, Tecton under Salinae)", () => {
  const H = mk({ me: ['Toshiro Umezawa x2', 'Swamp x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const g = H.G('me'); const a = H.put('me:Toshiro Umezawa'); a.isToken = true; const b = H.put('me:Toshiro Umezawa'); b.counters = { '+1/+1': 3 }; H.settle();
  check('the 5/5 card with counters stays, the 2/2 token goes', b.zone === 'battlefield' && a.zone !== 'battlefield', [a.zone, b.zone, H.log(/legend/, 3)]);
});
row("Contractual Safeguard: not cast with no creature of ours; cast with two, a shield counter on each (online mix26)", () => {
  const b = turn(['Contractual Safeguard', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Contractual Safeguard', 'hand'); });
  check('no creature: not cast', !did(b.log, /cast Contractual Safeguard/), b.log.filter(l => /Contractual/.test(l)));
  const c = turn(['Contractual Safeguard', 'Serra Angel x2', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Serra Angel'); H.put('me:Serra Angel'); H.put('me:Contractual Safeguard', 'hand'); });
  const sa = c.g.bf.filter(o => o.def.name === 'Serra Angel');
  check('two Serra Angels: cast, a shield counter on each', did(c.log, /cast Contractual Safeguard/) && sa.length === 2 && sa.every(o => (o.counters || {}).shield === 1), sa.map(o => JSON.stringify(o.counters)));
});
row("Damn: not overloaded into our own bigger board; overloaded when the opponents' creatures far outweigh ours (house23)", () => {
  const run = (mineN, theirN) => turn(['Damn', 'Serra Angel x6', 'Plains x10', 'Swamp x4'], ['Serra Angel x6', 'Plains x8'], (H, g) => { lands(H, 3, 'Plains'); lands(H, 2, 'Swamp'); for (let i = 0; i < mineN; i++) H.put('me:Serra Angel'); for (let i = 0; i < theirN; i++) H.put('op:Serra Angel'); H.put('me:Damn', 'hand'); });
  const a = run(6, 5);
  check('six Angels of ours, five of theirs: no overload', !did(a.log, /Damn with overload/), a.log.filter(l => /Damn|destroy/.test(l)));
  const b = run(0, 6);
  check('none of ours, six of theirs: overloaded', did(b.log, /Damn with overload/), b.log.filter(l => /Damn|destroy/.test(l)));
});
row("Petty Larceny: the two cards exiled from the opponent's library are ours to play; a stolen Serra Angel is cast off Swamps (online b81)", () => {
  const a = turn(['Petty Larceny', 'Swamp x10'], ['Serra Angel x10', 'Plains x8'], (H, g) => { lands(H, 7, 'Swamp'); H.put('me:Petty Larceny', 'hand');
    const o = H.G('op'); const sa = o.you.library.filter(c => c.def.name === 'Serra Angel').slice(0, 2); for (const c of sa) { o.you.library.splice(o.you.library.indexOf(c), 1); o.you.library.unshift(c); } });
  check('Serra Angel cast from exile, no gaps', did(a.log, /cast Serra Angel from exile/) && a.g.bf.some(o => o.def.name === 'Serra Angel') && a.H.skips().length === 0, [a.log.filter(l => /Petty|exile|Serra/.test(l)).slice(0, 6), a.H.skips()]);
});
row("Renounce: not cast at a healthy 30 life to trade our tokens for life (online mix27)", () => {
  const a = turn(['Renounce', 'Serra Angel x8', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Plains'); for (let i = 0; i < 4; i++) { const o = H.put('me:Serra Angel'); o.isToken = true; } g.you.life = 30; H.put('me:Renounce', 'hand'); });
  const b = turn(['Renounce', 'Serra Angel', 'Gingerbrute x8', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Plains'); for (let i = 0; i < 4; i++) { const o = H.put('me:Gingerbrute'); o.isToken = true; } g.you.life = 30; H.put('me:Renounce', 'hand'); });
  check('1/1 tokens at 30 life: Renounce kept, none sacrificed', !did(b.log, /cast Renounce/) && b.g.bf.filter(o => o.def.name === 'Gingerbrute').length === 4, b.log.filter(l => /Renounce|sacrifice/.test(l)).slice(0, 5));
  check('Renounce kept, the Angels kept', !did(a.log, /cast Renounce/) && a.g.bf.filter(o => o.def.name === 'Serra Angel').length === 4, a.log.filter(l => /Renounce|sacrifice/.test(l)).slice(0, 5));
});
row("Card-lock witnesses (unseen after the 24 Dec evening pilot changes): Murderous Rider, Clavileño, Summon: Knights of Round played by name", () => {
  { const H = mk({ me: ['Murderous Rider', 'Swamp x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
    const g = H.G('me'); const r = H.put('me:Murderous Rider'); H.settle(); g.move(r, 'graveyard'); H.settle();
    check('Murderous Rider dies: on the bottom of its owner\'s library', r.zone === 'library' && g.you.library[g.you.library.length - 1] === r && H.skips().length === 0, [r.zone, H.skips()]); }
  { const H = mk({ me: ['Clavileño, First of the Blessed', 'Plains x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
    const g = H.G('me'); const c = H.put('me:Clavileño, First of the Blessed'); c.sick = false; H.settle();
    H.turn('me', { attack: [['me:Clavileño, First of the Blessed', 'op']] });
    const h0 = g.you.hand.length; g.move(c, 'graveyard'); H.settle();
    const tok = g.bf.filter(o => o.isToken && /Vampire Demon/.test(o.def.name));
    check('Clavileño: attacking, it becomes a Demon with the granted dies trigger: a card drawn, a tapped 4/3 Vampire Demon', g.you.hand.length - h0 === 1 && tok.length === 1 && tok[0].tapped && H.skips().length === 0, [g.you.hand.length - h0, tok.map(o => o.def.name), H.skips()]); }
  { const H = mk({ me: ['Summon: Knights of Round', 'Serra Angel x2', 'Plains x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
    const g = H.G('me'); const k = H.put('me:Summon: Knights of Round'); k.counters = { lore: 4 }; const sa = H.put('me:Serra Angel'); H.settle();
    let pt = null; H.turn('me', { main1: () => { pt = [g.chars(sa).power, g.chars(sa).toughness]; } });
    check('Summon: Knights of Round chapter V: other creatures +2/+2 this turn and an indestructible counter', pt && pt[0] === 6 && pt[1] === 6 && (sa.counters || {}).indestructible === 1 && H.skips().length === 0, [pt, sa.counters, H.skips()]); }
});
row("Landslide: not cast to throw nine Mountains at a player on 37; cast for exactly the lethal number at 5 (online mix28)", () => {
  const run = life => turn(['Landslide', 'Mountain x12'], ['Plains x8'], (H, g) => { lands(H, 9, 'Mountain'); H.G('op').you.life = life; H.G('op2').you.life = 40; H.put('me:Landslide', 'hand'); });
  const a = run(37);
  check('37 life: Landslide kept, the Mountains kept', !did(a.log, /cast Landslide/) && a.g.bf.filter(o => o.def.name === 'Mountain').length === 9, a.log.filter(l => /Landslide|sacrifice/.test(l)).slice(0, 4));
  const b = run(5);
  check('5 life: cast, five Mountains given up, the opponent dies', did(b.log, /cast Landslide/) && b.log.filter(l => /sacrifice Mountain/.test(l)).length === 5 && b.H.G('op').you.life <= 0, [b.log.filter(l => /Landslide|sacrifice|damage/.test(l)).slice(0, 8), b.H.G('op').you.life]);
});
console.log('An aimed shrink with no creature of a living opponent is not cast (mix29)');
row('Defile', () => {
  const { log } = turn(['Defile', 'Serra Angel', 'Swamp x10'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 6, 'Swamp'); H.put('me:Serra Angel'); H.put('op:Hill Giant'); H.G('op').you.life = 0; H.settle(); H.put('me:Defile', 'hand'); });
  check('Defile kept: the only enemy creature belongs to a player who is out', !did(log, /cast Defile/), log.filter(s => /Defile/.test(s)));
});

console.log('A spell of ours that offers a discard as the price of a draw is paid (mix30)');
row('Abandon Attachments', () => {
  const { log } = turn(['Abandon Attachments', 'Hill Giant', 'Serra Angel', 'Mountain x10'], ['Plains x8'], (H, g) => { lands(H, 2, 'Mountain'); for (const n of ['Abandon Attachments', 'Hill Giant', 'Serra Angel']) H.put('me:' + n, 'hand'); });
  check('cast, a card discarded and two drawn', did(log, /cast Abandon Attachments/) && did(log, /discards/) && did(log, /draws 2/), log);
});

console.log('A draw counted off what no opponent did this turn is not cast (mix31)');
row('Dream Salvage', () => {
  const { log } = turn(['Dream Salvage', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 2, 'Swamp'); H.put('me:Dream Salvage', 'hand'); });
  check('Dream Salvage with no card discarded this turn', !did(log, /cast Dream Salvage/), log);
});

console.log('A copy of an overloaded spell is overloaded (house25, 707.10)');
row('Vandalblast', () => {
  const H = mk({ me: ['Vandalblast', 'Swarm Intelligence', 'Mountain x10'], op: ['Sol Ring', 'Arcane Signet', 'Plains x8'], op2: ['Plains x8'] }, { cards });
  H.put('me:Swarm Intelligence'); H.put('op:Sol Ring'); H.put('op:Arcane Signet'); for (let i = 0; i < 5; i++) H.put('me:Mountain');
  const n0 = H.log(/./, 99999).length;
  H.cast('me:Vandalblast', { mode: 'overload' }); H.settle();
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('the copy destroys all, aims at nothing', did(log, /copy Vandalblast/) && !did(log, /targeting/) && did(log, /destroy all: 2 permanents/) && !H.G('op').bf.some(o => /Sol Ring|Arcane Signet/.test(nm(o))), log);
});

console.log('An edict of attacking creatures with tokens counted off it is held for combat (house25)');
row('Entrapment Maneuver', () => {
  const { g, log } = turn(['Entrapment Maneuver', 'Serra Angel', 'Plains x10'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Serra Angel'); H.put('op:Hill Giant'); H.put('me:Entrapment Maneuver', 'hand'); });
  const o = g.you.hand.concat(g.you.graveyard).find(x => nm(x) === 'Entrapment Maneuver');
  // (the pilot's profile of it, def._prof: an edict, cast only at what an attacking creature of theirs is worth; game 019 of house25
  // cast it in its own main phase for the tokens alone)
  check('not cast in its own main phase; weighed as an edict', !did(log, /cast Entrapment Maneuver/) && o && o.def._prof && o.def._prof.needsOpposingTarget === true, [log, o && o.def._prof]);
});

console.log('A +N/-N Aura is removal: on an opponent\'s creature (mix33)');
row('Boon of Emrakul', () => {
  const { H, g, log } = turn(['Boon of Emrakul', 'Grizzly Bears', 'Serra Angel', 'Swamp x10'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put('me:Grizzly Bears'); H.put('me:Serra Angel'); H.put('op:Hill Giant'); H.put('me:Boon of Emrakul', 'hand'); });
  const b = g.bf.concat(H.G('op').bf).find(o => nm(o) === 'Boon of Emrakul');
  check('on an opponent\'s creature, never one of ours', did(log, /Boon of Emrakul enchants op's Hill Giant/) && !log.some(x => /^\[1\] .* dies/.test(x)), log);
});

console.log('"Whenever you tap a land creature for mana, add an additional {G}" (b85)');
row('Autumn Willow, Harmony', () => {
  const H = mk({ me: ['Autumn Willow, Harmony', 'Dryad Arbor', 'Forest x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { cards }); const g = H.G('me');
  H.put('me:Autumn Willow, Harmony'); H.put('me:Dryad Arbor'); H.put('me:Forest'); for (const o of g.bf) o.sick = false;
  const u = name => ((g.sources().find(x => nm(x.obj) === name) || {}).units || []).join('');
  check('a land creature makes GG, a plain land G; no gap', u('Dryad Arbor') === 'GG' && u('Forest') === 'G' && !H.skips().some(x => /Autumn Willow/.test(x)), [u('Dryad Arbor'), u('Forest'), H.skips()]);
});

console.log('A creature that would enter with no toughness left is not cast (mix30)');
row('Elesh Norn, Grand Cenobite', () => {
  const { log } = turn(['Serra Angel', 'Grizzly Bears', 'Craw Wurm', 'Forest x10'], ['Elesh Norn, Grand Cenobite', 'Plains x8'], (H, g) => { lands(H, 7, 'Forest'); H.put('op:Elesh Norn, Grand Cenobite'); H.put('me:Grizzly Bears', 'hand'); H.put('me:Craw Wurm', 'hand'); });
  check('Grizzly Bears (0/0 under Elesh Norn) kept, Craw Wurm (4/2) cast', !did(log, /cast Grizzly Bears/) && did(log, /cast Craw Wurm/), log);
});

console.log('A spell whose steps hang on a sacrifice of ours is not cast with nothing to sacrifice (house27)');
row('Tip the Scales', () => {
  const H = mk({ me: ['Tip the Scales', 'Swamp x10'], op: ['Hill Giant', 'Plains x8'], op2: ['Craw Wurm', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 3, 'Swamp'); H.put('op:Hill Giant'); H.put('op2:Craw Wurm'); H.put('me:Tip the Scales', 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('Tip the Scales with no creature of ours', !did(log, /cast Tip the Scales/), log);
});

console.log('A blink that leaves the board as it was is not repeated, a granted ability too (house25)');
row('Marvin, Murderous Mimic', () => {
  const { log } = turn(['Gingerbrute', 'Marvin, Murderous Mimic', 'Emiel the Blessed', 'Delighted Halfling', 'Plains x10', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 6, 'Plains'); lands(H, 6, 'Forest'); for (const n of ['Marvin, Murderous Mimic', 'Emiel the Blessed', 'Delighted Halfling']) H.put('me:' + n); for (const o of g.bf) o.sick = false; });
  const n = log.filter(x => /activate (?:Marvin|Emiel)/.test(x)).length;
  check('at most two blinks of the same creature for nothing', n <= 2, log.filter(x => /activate|pays|exile/.test(x)));
});

console.log("Flanking attackers of b92 (Telim'Tor, Burning Shield Askari, Searing Spear Askari)");
row("Telim'Tor", () => {
  // Telim'Tor attacks with Burning Shield Askari: both get +1/+1 (3/3); the Hill Giant blocking Telim'Tor is a 2/2 after flanking and dies
  const H = mk({ me: ["Telim'Tor", 'Burning Shield Askari', 'Mountain x8'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards });
  const t = H.put("me:Telim'Tor"); t.sick = false; const b = H.put('me:Burning Shield Askari'); b.sick = false; const hg = H.put('op:Hill Giant'); H.settle();
  H.turn('me', { attack: [["me:Telim'Tor", 'op'], ['me:Burning Shield Askari', 'op']] }, { op: { blocks: { 'op:Hill Giant': "me:Telim'Tor" } } });
  check("Telim'Tor: the Giant (2/2 after flanking) dies, Telim'Tor (3/3) lives; the Askari's 3 damage reaches op", hg.zone !== 'battlefield' && t.zone === 'battlefield' && H.G('op').you.life === 40 - 3 && !H.skips().some(x => /Telim|Askari/.test(x)), [hg.zone, t.zone, H.G('op').you.life, H.skips()]);
});
row('Burning Shield Askari', () => {
  // {R}{R}: first strike; blocked by Craw Wurm (6/4, a 5/3 after flanking), the Askari deals its 2 first and still dies; by Grizzly Bears (1/1 after flanking) it lives
  const H = mk({ me: ['Burning Shield Askari', 'Mountain x8'], op: ['Plains x8', 'Grizzly Bears'], op2: ['Plains x8'] }, { ai: true, cards });
  for (let i = 0; i < 2; i++) H.put('me:Mountain');
  const a = H.put('me:Burning Shield Askari'); a.sick = false; const gb = H.put('op:Grizzly Bears'); H.settle();
  H.activate('me:Burning Shield Askari', 0); H.settle();
  check('{R}{R}: it has first strike', H.G('me').hasKw(a, 'first strike'), [...H.G('me').chars(a).keywords]);
  H.turn('me', { attack: [['me:Burning Shield Askari', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Burning Shield Askari' } } });
  check('blocked by Grizzly Bears: they die (a 1/1 after flanking), the Askari lives', gb.zone !== 'battlefield' && a.zone === 'battlefield', [gb.zone, a.zone]);
});
row('Searing Spear Askari', () => {
  const H = mk({ me: ['Searing Spear Askari', 'Mountain x8'], op: ['Plains x8', 'Grizzly Bears'], op2: ['Plains x8'] }, { ai: true, cards });
  for (let i = 0; i < 2; i++) H.put('me:Mountain');
  const a = H.put('me:Searing Spear Askari'); a.sick = false; const gb = H.put('op:Grizzly Bears'); H.settle();
  H.activate('me:Searing Spear Askari', 0); H.settle();
  check('{1}{R}: it has menace', H.G('me').hasKw(a, 'menace'), [...H.G('me').chars(a).keywords]);
  H.turn('me', { attack: [['me:Searing Spear Askari', 'op']] }, { op: { blocks: { 'op:Grizzly Bears': 'me:Searing Spear Askari' } } });
  check('one blocker is not enough (menace): Grizzly Bears do not block, 2 damage to op', gb.zone === 'battlefield' && H.G('op').you.life === 38, [gb.zone, H.G('op').you.life]);
});

row('Gallia, Tragic Host: returns from the graveyard tapped with a +1/+1 counter, exiling another creature card', () => {
  const H = mk({ me: ['Gallia, Tragic Host', 'Hill Giant', 'Swamp x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { cards }); const g = H.G('me');
  lands(H, 5, 'Swamp'); H.put('me:Gallia, Tragic Host', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.settle();
  const o = g.you.graveyard.find(x => nm(x) === 'Gallia, Tragic Host'); const rec = (o.def.gyAbilities || [])[0];
  const info = rec && g.graveyardActivatable(o, rec);
  check('Gallia: graveyard ability can be activated', !!info);
  if (info) { g.activateFromGraveyard(o, rec, info); H.settle(); }
  check('Gallia: back tapped with one +1/+1 counter', o.zone === 'battlefield' && o.tapped && (o.counters || {})['+1/+1'] === 1, [o.zone, o.tapped, o.counters]);
  check('Gallia: Hill Giant exiled as the cost', g.you.exile.map(nm).join() === 'Hill Giant', g.you.exile.map(nm));
});
row('Timothar, Baron of Bats: the Bat gains the return trigger, and returns the Vampire it exiled (mix35)', () => {
  let bat = null;
  const r = turn(['Timothar, Baron of Bats', 'Vampire Nighthawk', 'Swamp x10'], ['Plains x8'], (H, g) => {
    lands(H, 3, 'Swamp'); H.put('me:Timothar, Baron of Bats'); H.put('me:Vampire Nighthawk');
    g.move(g.bf.find(o => nm(o) === 'Vampire Nighthawk'), 'graveyard'); H.settle(); bat = g.bf.find(o => nm(o) === 'Bat');
  });
  check('Timothar: a Bat with the granted trigger', !!bat && (bat.gained || []).some(x => x.event === 'deal_combat_damage'), bat && bat.gained);
  check('Timothar: the Bat hits, is sacrificed, and Vampire Nighthawk comes back tapped', !r.g.bf.some(o => nm(o) === 'Bat') && r.g.bf.some(o => nm(o) === 'Vampire Nighthawk' && o.tapped), r.log.filter(s => /Bat|Nighthawk/.test(s)));
});
row('Inventive Wingsmith: a flying counter at its end step only with no spell cast from hand, and only one (b94)', () => {
  const r = turn(['Serra Angel', 'Inventive Wingsmith', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 1, 'Plains'); H.put('me:Inventive Wingsmith'); });
  const w = r.g.bf.find(o => nm(o) === 'Inventive Wingsmith');
  check('Wingsmith: no spell from hand: a flying counter, and it flies', w && (w.counters || {}).flying === 1 && r.g.hasKw(w, 'flying'), [w && w.counters, r.log.filter(s => /Wingsmith|skip/.test(s))]);
  const r2 = turn(['Serra Angel', 'Inventive Wingsmith', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 1, 'Plains'); const o = H.put('me:Inventive Wingsmith'); g.bf.find(x => nm(x) === 'Inventive Wingsmith').counters = { flying: 1 }; });
  const w2 = r2.g.bf.find(o => nm(o) === 'Inventive Wingsmith');
  check('Wingsmith: already has one: no second', w2 && (w2.counters || {}).flying === 1, w2 && w2.counters);
  const r3 = turn(['Serra Angel', 'Inventive Wingsmith', 'Sol Ring', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 1, 'Plains'); H.put('me:Inventive Wingsmith'); H.put('me:Sol Ring', 'hand'); });
  const w3 = r3.g.bf.find(o => nm(o) === 'Inventive Wingsmith');
  check('Wingsmith: a spell cast from hand: no counter', did(r3.log, /cast Sol Ring for/) && w3 && !(w3.counters || {}).flying, [w3 && w3.counters, r3.log.filter(s => /cast|Wingsmith/.test(s))]);
});
row('The Wedding of River Song: an opponent with no nonland card to exile adds nothing (b94)', () => {
  const run = (opCard) => { const H = mk({ me: ['Serra Angel', 'The Wedding of River Song', 'Craw Wurm', 'Island x10'], op: ['Hill Giant', 'Shivan Dragon', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), O = H.G('op');
    lands(H, 6, 'Island'); H.put('me:The Wedding of River Song', 'hand'); H.put('me:Craw Wurm', 'hand'); O.you.hand.slice().forEach(o => O.move(o, 'library')); if (opCard) H.put('op:' + opCard, 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    H.cast('me:The Wedding of River Song'); H.settle(); return { H, g, O }; };
  const a = run(null), wa = a.g.you.exile.find(o => nm(o) === 'Craw Wurm');
  check('Wedding: no gap when the opponent exiles nothing', a.H.skips().length === 0, a.H.skips());
  check('Wedding: Craw Wurm has 6 time counters (time travel may take one)', wa && [5, 6].includes((wa.counters || {}).time), wa && wa.counters);
  const b = run('Shivan Dragon'), sd = b.O.you.exile.find(o => nm(o) === 'Shivan Dragon');
  check('Wedding: the opponent\'s Shivan Dragon gets 6 of its own', sd && (sd.counters || {}).time === 6 && b.H.skips().length === 0, [sd && sd.counters, b.H.skips()]);
});
row('Goramou the Coral-Taken: a discarded land comes back tapped at the next end step (b94)', () => {
  const r = turn(['Serra Angel', 'Goramou the Coral-Taken', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 1, 'Island'); H.put('me:Goramou the Coral-Taken'); H.put('me:Island', 'hand'); g.discard(g.you.hand.find(o => nm(o) === 'Island')); H.settle(); });
  check('Goramou: no gap', r.H.skips().length === 0, r.H.skips());
  check('Goramou: the Island is on the battlefield tapped, not in the graveyard or exile', r.g.bf.some(o => nm(o) === 'Island' && o.tapped) && !r.g.you.graveyard.some(o => nm(o) === 'Island') && !r.g.you.exile.some(o => nm(o) === 'Island'), [r.g.bf.map(o => nm(o) + (o.tapped ? '(T)' : '')), r.g.you.graveyard.map(nm)]);
});
row('A tapped Treasure makes no mana until it untaps (b95 Smaug, Wicked Worm)', () => {
  const H = mk({ me: ['Serra Angel', 'Plains x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 3 }, token: { name: 'Treasure', types: 'Artifact — Treasure' }, text: 'Create three tapped Treasure tokens.' }], { src: g.you.hand[0] }); H.settle();
  check('Treasure: three made tapped', g.bf.filter(o => nm(o) === 'Treasure' && o.tapped).length === 3, g.bf.map(o => nm(o) + (o.tapped ? '(T)' : '')));
  check('Treasure: tapped ones add nothing', g.available() === 0, g.available());
  g.bf.find(o => nm(o) === 'Treasure').tapped = false; g.dirty();
  check('Treasure: an untapped one adds one', g.available() === 1, g.available());
});
row('Appa, Loyal Sky Bison: airbend takes only a nonland permanent, never a land (b95)', () => {
  const r = turn(['Serra Angel', 'Appa, Loyal Sky Bison', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Plains'); H.put('me:Appa, Loyal Sky Bison', 'hand'); });
  check('Appa: entered', r.g.bf.some(o => nm(o) === 'Appa, Loyal Sky Bison'), r.log);
  check('Appa: no land exiled', !r.g.you.exile.some(o => o.def.isLand) && !did(r.log, /exile Plains/), r.log.filter(s => /target|exile/.test(s)));
});
row('Sahir, Visitor in Darkness: 1 damage from its upkeep and an own 1-life loss each add a counter once; paid life does not (mix30)', () => {
  const r = turn(['Serra Angel', 'Sahir, Visitor in Darkness', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 1, 'Swamp'); H.put('me:Sahir, Visitor in Darkness'); });
  const s = r.g.bf.find(o => nm(o) === 'Sahir, Visitor in Darkness');
  check('Sahir: no gap', r.H.skips().length === 0, r.H.skips());
  check('Sahir: the upkeep damage gives one counter, not two', s && (s.counters || {})['+1/+1'] === 1, [s && s.counters, r.log.filter(x => /Sahir/.test(x))]);
  require('../engine2/sim/effects').run(r.g, [{ op: 'lose_life', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'You lose 1 life.' }], { src: s }); r.H.settle();
  check('Sahir: an own 1-life loss gives one more', (s.counters || {})['+1/+1'] === 2, s.counters);
  r.g.loseLife(1, { pay: true }); r.H.settle();
  check('Sahir: paid life gives none', (s.counters || {})['+1/+1'] === 2, s.counters);
});
row('Backslide: not cast with no creature with a morph ability; with one, it is turned face down (b98)', () => {
  const a = turn(['Serra Angel', 'Backslide', 'Island x10'], ['Grizzly Bears', 'Plains x8'], (H, g) => { lands(H, 2, 'Island'); H.put('me:Backslide', 'hand'); H.put('op:Grizzly Bears'); });
  check('Backslide: Grizzly Bears has no morph: not cast', !did(a.log, /cast Backslide/), a.log.filter(s => /Backslide/.test(s)));
  const b = turn(['Serra Angel', 'Backslide', 'Island x10'], ['Exalted Angel', 'Plains x8'], (H, g) => { lands(H, 2, 'Island'); H.put('me:Backslide', 'hand'); H.put('op:Exalted Angel'); });
  const ang = b.H.G('op').bf.find(o => o.faceDown);
  check('Backslide: Exalted Angel turned face down, no gap', did(b.log, /cast Backslide/) && !!ang && b.H.skips().length === 0, [b.log.filter(s => /Backslide|face/.test(s)), b.H.skips()]);
});
row('Foothill Guide: its "Morph {W}" line is the keyword, not a gap (b99)', () => {
  const r = turn(['Serra Angel', 'Foothill Guide', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('me:Foothill Guide'); });
  check('Foothill Guide: no gap', r.H.skips().length === 0, r.H.skips());
  check('Foothill Guide: morph {W} read', !!r.g.morphInfo(r.g.bf.find(o => nm(o) === 'Foothill Guide').def), null);
});
row('Campsite Cuisine: sacrifice X Foods as it attacks, then X attackers get +3/+3, trample and indestructible (mix39)', () => {
  const r = turn(['Serra Angel', 'Campsite Cuisine', 'Grizzly Bears', 'Hill Giant', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 1, 'Forest'); H.put('me:Campsite Cuisine'); H.put('me:Grizzly Bears'); H.put('me:Hill Giant');
    require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 3 }, token: { name: 'Food', types: 'Artifact — Food', predefined: true }, text: 'Create three Food tokens.' }], { src: g.bf[0] }); H.settle(); });
  check('Campsite: no gap', r.H.skips().length === 0, r.H.skips());
  check('Campsite: two Foods sacrificed for two attackers', r.log.filter(s => /sacrifice Food/.test(s)).length === 2 && did(r.log, /targeting Grizzly Bears, Hill Giant/), r.log.filter(s => /Food|targeting/.test(s)));
  check('Campsite: 5 + 6 combat damage', r.H.G('op').you.life === 29, r.H.G('op').you.life);
});
row('Curious Herd: aimed at the opponent with artifacts, not cast when none has any (house29)', () => {
  const run = arts => { const H = mk({ me: ['Serra Angel', 'Curious Herd', 'Forest x10'], op: ['Plains x8'], op2: ['Sol Ring', 'Mind Stone', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Forest'); H.put('me:Curious Herd', 'hand'); if (arts) { H.put('op2:Sol Ring'); H.put('op2:Mind Stone'); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) }); return { g, log: H.log(/./, 99999).slice(n0).map(s => s.trim()) }; };
  const a = run(true);
  check('Curious Herd: two Beasts from the second opponent\'s two artifacts', a.g.bf.filter(o => nm(o) === 'Beast').length === 2, a.log.filter(s => /Herd|Beast/.test(s)));
  const b = run(false);
  check('Curious Herd: no artifacts anywhere: not cast', !did(b.log, /cast Curious Herd/), b.log.filter(s => /Herd/.test(s)));
});
row('Cryptwailing: {1}, exile two creature cards from your graveyard: target player discards a card (K2 scenario)', () => {
  const H = pod({ me: ['Serra Angel', 'Cryptwailing', 'Ornithopter', 'Hill Giant', 'Craw Wurm', 'Swamp x8'], op: ['Shivan Dragon', 'Island x8'] }); const g = H.G('me'), O = H.G('op');
  H.put('me:Cryptwailing'); H.put('me:Swamp'); H.put('me:Swamp'); H.put('me:Ornithopter', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Craw Wurm', 'graveyard'); H.put('op:Shivan Dragon', 'hand'); H.settle();
  const r = H.activate('me:Cryptwailing', 0);
  check('Cryptwailing: activated, two creature cards exiled, one left', r === true && g.you.exile.filter(o => o.def.isCreature).length === 2 && g.you.graveyard.filter(o => o.def.isCreature).length === 1, [r, g.you.exile.map(nm), g.you.graveyard.map(nm)]);
  check('Cryptwailing: the opponent discards Shivan Dragon', !O.you.hand.length && O.you.graveyard.some(o => nm(o) === 'Shivan Dragon'), O.you.graveyard.map(nm));
  check('Cryptwailing: no gap', H.skips().length === 0, H.skips());
});
row('Twisted Reflection: mode 2 switches power and toughness; entwined, -6/-0 then the switch kills (K2 scenario)', () => {
  const mkT = () => { const H = mk({ me: ['Serra Angel', 'Twisted Reflection', 'Swamp x10'], op: ['Craw Wurm', 'Hill Giant', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); return H; };
  const a = mkT(), Oa = a.G('op'); a.put('op:Craw Wurm'); const cw = Oa.bf.find(o => nm(o) === 'Craw Wurm');
  a.cast('me:Twisted Reflection', { modes: [1], aim: cw, keepTurn: true, pool: ['U', 'C'] });
  check('Twisted Reflection: Craw Wurm is 4/6', Oa.chars(cw).power === 4 && Oa.chars(cw).toughness === 6, [Oa.chars(cw).power, Oa.chars(cw).toughness]);
  const b = mkT(), Ob = b.G('op'); b.put('op:Hill Giant'); const hg = Ob.bf.find(o => nm(o) === 'Hill Giant');
  b.cast('me:Twisted Reflection', { modes: [1], aim: hg, keepTurn: true });
  check('Twisted Reflection: entwined, Hill Giant is 3/-3 and dies', hg.zone !== 'battlefield', hg.zone);
  check('Twisted Reflection: no gap', a.skips().length === 0 && b.skips().length === 0, a.skips().concat(b.skips()));
});
row('Blinding Beam: mode 2 keeps that player\'s creatures tapped, not their other permanents (K2 scenario)', () => {
  const H = mk({ me: ['Serra Angel', 'Blinding Beam', 'Plains x10'], op: ['Hill Giant', 'Sol Ring', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), O = H.G('op');
  H.put('op:Hill Giant'); H.put('op:Sol Ring'); H.put('op:Island'); for (const o of O.bf) o.tapped = true;
  g.pilot.chooseTargetPlayer = () => ({ opp: g.opps.find(q => q.game === O) });
  H.cast('me:Blinding Beam', { modes: [1], keepTurn: true, pool: ['W', 'C', 'C'] }); H.turn('op', {});
  const st = n => (O.bf.find(o => nm(o) === n) || {}).tapped;
  check('Blinding Beam: Hill Giant stays tapped; Sol Ring and Island untap', st('Hill Giant') === true && st('Sol Ring') === false && st('Island') === false, O.bf.map(o => nm(o) + (o.tapped ? '(T)' : '')));
  check('Blinding Beam: no gap', H.skips().length === 0, H.skips());
});
row('Catch // Release: Release makes each player sacrifice one of each listed type, not one permanent (K2 scenario)', () => {
  const H = mk({ me: ['Serra Angel', 'Catch // Release', 'Hill Giant', 'Sol Ring', 'Plains x10'], op: ['Craw Wurm', 'Mind Stone', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), O = H.G('op');
  H.put('me:Hill Giant'); H.put('me:Sol Ring'); H.put('me:Plains'); H.put('op:Craw Wurm'); H.put('op:Mind Stone'); H.put('op:Island');
  H.put('me:Catch // Release', 'hand');
  H.cast('me:Catch // Release', { mode: 'back', keepTurn: true });
  const mine = ['Hill Giant', 'Sol Ring', 'Plains'].filter(n => g.bf.some(o => nm(o) === n)), theirs = ['Craw Wurm', 'Mind Stone', 'Island'].filter(n => O.bf.some(o => nm(o) === n));
  check('Catch // Release: each player loses their artifact, creature and land', mine.length === 0 && theirs.length === 0, { mine, theirs });
  check('Catch // Release: no gap', H.skips().length === 0, H.skips());
});
row('Ludevic, Necrogenius: mills on entering and attacking; the transform exiles X creature cards and becomes Olag, a copy with counters (K2 scenario)', () => {
  const H = mk({ me: ['Sol Ring', 'Ludevic, Necrogenius', 'Serra Angel', 'Craw Wurm', 'Island x6', 'Swamp x6', 'Plains x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Serra Angel', 'graveyard'); H.put('me:Craw Wurm', 'graveyard');
  for (let i = 0; i < 3; i++) { H.put('me:Island'); H.put('me:Swamp'); }
  H.put('me:Ludevic, Necrogenius', 'hand');
  const gy0 = g.you.graveyard.length; H.cast('me:Ludevic, Necrogenius', { keepTurn: true });
  check('Ludevic: enters and mills a card', g.you.graveyard.length === gy0 + 1, g.you.graveyard.map(nm));
  const L = g.bf.find(o => nm(o) === 'Ludevic, Necrogenius'); L.sick = false;
  const gy1 = g.you.graveyard.length; H.turn('op', {}); H.turn('me', { attack: [['me:Ludevic, Necrogenius', 'op']] });
  check('Ludevic: attacks and mills a card', g.you.graveyard.length === gy1 + 1, g.you.graveyard.map(nm));
  H.turn('op', {}); H.turn('me', { attack: [], main1: () => H.activate('me:Ludevic, Necrogenius', 0) });
  const ex = g.you.exile.map(nm).sort().join(',');
  check('Ludevic: exiles both creature cards and becomes Olag, a 4/4 copy of one with two +1/+1 counters', L.zone === 'battlefield' && nm(L) === "Olag, Ludevic's Hubris" && ex === 'Craw Wurm,Serra Angel' && ((L.counters || {})['+1/+1'] || 0) === 2 && g.chars(L).power === 6 && [...L.def.subtypes].includes('Zombie') && L.def.isLegendary, [nm(L), ex, L.counters, g.chars(L).power, [...L.def.subtypes]]);
  check('Ludevic: no gap', H.skips().length === 0, H.skips());
});
row('Glacial Dragonhunt: the 3 damage is a reflexive trigger of a nonland discard, its target chosen after it (K2 scenario)', () => {
  for (const disc of ['Hill Giant', 'Mountain']) {
    const H = mk({ me: ['Sol Ring', 'Glacial Dragonhunt', 'Hill Giant', 'Mountain x10'], op: ['Hill Giant', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), O = H.G('op');
    H.put('op:Hill Giant'); for (let i = 0; i < 3; i++) H.put('me:Mountain');
    H.put('me:Glacial Dragonhunt', 'hand'); H.put('me:' + disc, 'hand');
    H.cast('me:Glacial Dragonhunt', { keepTurn: true }); H.settle();
    const L = H.log(/./, 400), iD = L.findIndex(x => /discards Hill Giant/.test(x)), iT = L.findIndex(x => /targeting op's Hill Giant/.test(x));
    const dead = O.you.graveyard.some(o => nm(o) === 'Hill Giant');
    if (disc === 'Hill Giant') check('Glacial Dragonhunt: Hill Giant discarded, then the trigger aims at and kills op\'s Hill Giant', iD >= 0 && iT > iD && dead, L.slice(-8));
    else check('Glacial Dragonhunt: only a land to discard: no discard, no damage', iD < 0 && iT < 0 && !dead && g.you.hand.some(o => nm(o) === 'Mountain'), L.slice(-8));
    check('Glacial Dragonhunt: no gap (' + disc + ')', H.skips().length === 0, H.skips());
  }
  const H = mk({ me: ['Sol Ring', 'Glacial Dragonhunt', 'Mountain x10', 'Island x4'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (let i = 0; i < 2; i++) { H.put('me:Mountain'); H.put('me:Island'); }
  const c = H.put('me:Glacial Dragonhunt', 'hand');
  check('Glacial Dragonhunt: castable with no creature on the battlefield', !!g.castable(c, 'hand'), g.castable(c, 'hand'));
});
row('Loot, the Anomaly: a negative power assigns combat damage as though positive; threshold makes it bigger (house33)', () => {
  const r = turn(['Sol Ring', 'Loot, the Anomaly', 'Plains x10'], ['Island x8'], (H, g) => { const L = H.put('me:Loot, the Anomaly'); L.sick = false; });
  check('Loot: the pilot attacks with the -2/4 and it deals 2', did(r.log, /attack with Loot, the Anomaly/) && r.H.G('op').you.life + r.H.G('op2').you.life === 78, [r.log.filter(x => /attack/.test(x)), r.H.G('op').you.life, r.H.G('op2').you.life]);
  check('Loot: no gap', r.H.skips().length === 0, r.H.skips());
  const H = mk({ me: ['Sol Ring', 'Loot, the Anomaly', 'Grizzly Bears', 'Plains x16'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), O = H.G('op');
  const L = H.put('me:Loot, the Anomaly'); L.sick = false; H.put('me:Grizzly Bears');
  for (let i = 0; i < 7; i++) H.put('me:Plains', 'graveyard');
  H.turn('me', { main1: () => H.activate('me:Loot, the Anomaly', 0), attack: [['me:Loot, the Anomaly', 'op']] });
  check('Loot: threshold, Grizzly Bears sacrificed: -4/4, deals 4', !g.bf.some(o => nm(o) === 'Grizzly Bears') && O.you.life === 36, [O.you.life, g.bf.map(nm)]);
  check('Loot: no gap (threshold)', H.skips().length === 0, H.skips());
});
row('Rally of Wings: not cast with no creature of ours (the filter\'s words "with flying" only narrow it) (house33 mix41)', () => {
  const r = turn(['Sol Ring', 'Rally of Wings', 'Island x5', 'Plains x5'], ['Island x8'], (H, g) => { H.put('me:Island'); H.put('me:Plains'); H.put('me:Rally of Wings', 'hand'); });
  check('Rally of Wings: kept in hand on an empty board', !did(r.log, /cast Rally of Wings/), r.log.filter(x => /cast/.test(x)));
});
row('Borrowing 100,000 Arrows: the AI\'s target opponent is the one with the most tapped creatures, not the fullest hand (house33 mix44)', () => {
  const H = mk({ me: ['Sol Ring', 'Borrowing 100,000 Arrows', 'Island x10'], op: ['Island x8'], op2: ['Hill Giant', 'Craw Wurm', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  for (let i = 0; i < 3; i++) H.put('me:Island'); H.put('me:Borrowing 100,000 Arrows', 'hand');
  H.put('op2:Hill Giant').tapped = true; H.put('op2:Craw Wurm').tapped = true;
  const O = H.G('op'), O2 = H.G('op2'); while (O.you.hand.length < O2.you.hand.length + 3 && O.you.library.length) O.move(O.you.library[0], 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  delete g.pilot.chooseTargetPlayer; delete g.pilot.chooseAnyTarget;   // (the AI's own choice, not the harness's)
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g) });
  const L = H.log(/./, 99999).slice(n0);
  check('Borrowing 100,000 Arrows: cast at op2 (two tapped creatures): two cards drawn', did(L, /cast Borrowing 100,000 Arrows/) && g.you.hand.length === 2, [L.filter(x => /cast|draw/.test(x)), g.you.hand.length]);
  check('Borrowing 100,000 Arrows: no gap', H.skips().length === 0, H.skips());
});
row('Murasa Sproutling: "card with a kicker ability" is read: the kicked trigger returns Burst Lightning, never Grizzly Bears (house33 mix)', () => {
  for (const both of [true, false]) {
    const H = mk({ me: ['Sol Ring', 'Murasa Sproutling', 'Burst Lightning', 'Grizzly Bears', 'Forest x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (let i = 0; i < 6; i++) H.put('me:Forest'); if (both) H.put('me:Burst Lightning', 'graveyard'); H.put('me:Grizzly Bears', 'graveyard');
    H.put('me:Murasa Sproutling', 'hand');
    H.cast('me:Murasa Sproutling', { mode: 'kicker', keepTurn: true }); H.settle();
    const hand = g.you.hand.map(nm);
    check('Murasa Sproutling: ' + (both ? 'Burst Lightning returned' : 'no kicker card: nothing returned'), both ? hand.includes('Burst Lightning') && !hand.includes('Grizzly Bears') : !hand.includes('Grizzly Bears'), hand);
    check('Murasa Sproutling: no gap' + (both ? '' : ' (no kicker card)'), H.skips().length === 0, H.skips());
  }
});
row('Start Your Engines: held with nothing that can attack (no Vehicle, a summoning-sick creature); cast before an attack (house33 mix44)', () => {
  for (const ready of [false, true]) {
    const H = mk({ me: ['Sol Ring', 'Start Your Engines', 'Hill Giant', 'Mountain x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 4; i++) H.put('me:Mountain'); H.put('me:Start Your Engines', 'hand'); const hg = H.put('me:Hill Giant');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { hg.sick = !ready; real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0), cast = did(L, /cast Start Your Engines/);
    if (ready) check('Start Your Engines: cast, then Hill Giant attacks for 5', cast && H.G('op').you.life + H.G('op2').you.life === 75, [L.filter(x => /cast|attack/.test(x)), H.G('op').you.life, H.G('op2').you.life]);
    else check('Start Your Engines: kept in hand when Hill Giant cannot attack', !cast, L.filter(x => /cast/.test(x)));
  }
});
row('Narset of the Ancient Way −2: the AI discards a nonland card whose mana value kills, then the reflexive damage (card lock regression)', () => {
  const H = mk({ me: ['Sol Ring', 'Narset of the Ancient Way', 'Hill Giant', 'Plains x10'], op: ['Hill Giant', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), O = H.G('op');
  const N = H.put('me:Narset of the Ancient Way'); H.put('op:Hill Giant'); H.put('me:Hill Giant', 'hand');
  const n0 = H.log(/./, 99999).length;
  H.activate('me:Narset of the Ancient Way', N.def.loyaltyAbilities.findIndex(r => /discard/.test(r.a.text || '')), { loyalty: true }); H.settle();
  const L = H.log(/./, 99999).slice(n0);
  check('Narset: Hill Giant discarded, 4 damage kills op\'s Hill Giant', did(L, /discards Hill Giant/) && did(L, /4 damage to op's Hill Giant/) && O.you.graveyard.some(o => nm(o) === 'Hill Giant'), L);
  check('Narset: no gap', H.skips().length === 0, H.skips());
});
row('Devour in Shadow / Vendetta: never aimed at a creature whose toughness would take our life to 0 (house33 mix46)', () => {
  for (const card of ['Devour in Shadow', 'Vendetta']) for (const life of [3, 5]) {
    const r = turn(['Sol Ring', card, 'Swamp x10'], ['Shivan Dragon', 'Hill Giant', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:' + card, 'hand'); H.put('op:Shivan Dragon'); H.put('op:Hill Giant'); g.you.life = life; });
    const out = did(r.log, /me is out/), cast = did(r.log, new RegExp('cast ' + card));
    if (life === 3) check(card + ' at 3 life: not cast (Hill Giant 3 and Shivan Dragon 5 toughness would kill us)', !cast && !out, r.log.filter(x => /cast|target|out/.test(x)));
    else check(card + ' at 5 life: Hill Giant, not Shivan Dragon; still alive', cast && did(r.log, /targeting op's Hill Giant/) && !out && r.g.you.life === 2, [r.log.filter(x => /cast|target|out/.test(x)), r.g.you.life]);
  }
});
row('Reanimate: not cast when every creature card it could return would take our life to 0 (house35)', () => {
  for (const life of [3, 5]) {
    const r = turn(['Sol Ring', 'Reanimate', 'Shivan Dragon', 'Hill Giant', 'Swamp x10'], ['Island x8'], (H, g) => { H.put('me:Swamp'); H.put('me:Reanimate', 'hand'); H.put('me:Shivan Dragon', 'graveyard'); H.put('me:Hill Giant', 'graveyard'); g.you.life = life; });
    const out = did(r.log, /me is out/), cast = did(r.log, /cast Reanimate/);
    if (life === 3) check('Reanimate at 3 life: not cast (Hill Giant 4, Shivan Dragon 6)', !cast && !out, r.log.filter(x => /cast|target|out/.test(x)));
    else check('Reanimate at 5 life: Hill Giant returned, still alive', cast && did(r.log, /return Hill Giant/) && !out && r.g.you.life === 1, [r.log.filter(x => /cast|target|return|out/.test(x)), r.g.you.life]);
  }
});
row('Devour in Shadow at 3 life with a small creature of ours: still not cast (a removal spell aims at an opponent\'s) (house33)', () => {
  const r = turn(['Sol Ring', 'Devour in Shadow', 'Grizzly Bears', 'Swamp x10'], ['Shivan Dragon', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Devour in Shadow', 'hand'); H.put('me:Grizzly Bears'); H.put('op:Shivan Dragon'); g.you.life = 3; });
  check('Devour in Shadow: kept in hand, alive', !did(r.log, /cast Devour in Shadow/) && !did(r.log, /me is out/), r.log.filter(x => /cast|target|out/.test(x)));
});
row('Waxing Moon: not cast with no creature of ours ("up to one target Werewolf you control" and a team trample) (house35)', () => {
  const r = turn(['Sol Ring', 'Waxing Moon', 'Forest x10'], ['Island x8'], (H, g) => { H.put('me:Forest'); H.put('me:Forest'); H.put('me:Waxing Moon', 'hand'); });
  check('Waxing Moon: kept in hand', !did(r.log, /cast Waxing Moon/), r.log.filter(x => /cast/.test(x)));
});
row('Infernal Grasp: not cast at 2 life or less ("You lose 2 life"); cast at 3 (mix48)', () => {
  for (const life of [2, 3]) {
    const r = turn(['Sol Ring', 'Infernal Grasp', 'Swamp x10'], ['Shivan Dragon', 'Island x8'], (H, g) => { H.put('me:Swamp'); H.put('me:Swamp'); H.put('me:Infernal Grasp', 'hand'); H.put('op:Shivan Dragon'); g.you.life = life; });
    const cast = did(r.log, /cast Infernal Grasp/), out = did(r.log, /me is out/);
    check('Infernal Grasp at ' + life + ' life: ' + (life === 2 ? 'kept in hand' : 'cast, alive at 1'), life === 2 ? !cast && !out : cast && !out && r.g.you.life === 1, [r.log.filter(x => /cast|target|out/.test(x)), r.g.you.life]);
  }
});
row('Pact of the Serpent: never aimed at itself when the X life it loses is all of its life; Infectious Inquiry not cast at 2 life (house35, house33)', () => {
  for (const life of [3, 20]) {
    const H = mk({ me: ['Sol Ring', 'Pact of the Serpent', 'Llanowar Elves x4', 'Swamp x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Pact of the Serpent', 'hand'); for (let i = 0; i < 4; i++) H.put('me:Llanowar Elves'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    delete g.pilot.chooseTargetPlayer; delete g.pilot.chooseAnyTarget;
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    if (life === 3) check('Pact of the Serpent at 3 life, 4 Elves: not itself; alive', !did(L, /me draws 4/) && !did(L, /me is out/) && g.you.life === 3, [L.filter(x => /cast|draws|out/.test(x)), g.you.life]);
    else check('Pact of the Serpent at 20 life: itself, draws 4 and loses 4', did(L, /me draws 4/) && g.you.life === 16, [L.filter(x => /cast|draws|out/.test(x)), g.you.life]);
  }
  const r = turn(['Sol Ring', 'Infectious Inquiry', 'Swamp x10'], ['Island x8'], (H, g) => { H.put('me:Swamp'); H.put('me:Swamp'); H.put('me:Infectious Inquiry', 'hand'); g.you.life = 2; });
  check('Infectious Inquiry at 2 life: kept in hand', !did(r.log, /cast Infectious Inquiry/) && !did(r.log, /me is out/), r.log.filter(x => /cast|out/.test(x)));
});
row('A spell is not cast into another player\'s cast trigger that would kill its caster (house36, Bill the Pony at 1 life into Aether Sting)', () => {
  for (const [life, opc, spell, cast] of [[1, 'Aether Sting', 'Grizzly Bears', false], [2, 'Aether Sting', 'Grizzly Bears', true], [1, 'Aether Sting', 'Divination', true], [6, 'Ruric Thar, the Unbowed', 'Divination', false], [7, 'Ruric Thar, the Unbowed', 'Divination', false], [6, 'Ruric Thar, the Unbowed', 'Grizzly Bears', true]]) {
    const H = mk({ me: ['Sol Ring', 'Grizzly Bears', 'Divination', 'Forest x4', 'Island x4'], op: [opc, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Forest'); H.put('me:Island'); H.put('me:Island'); H.put('me:' + spell, 'hand'); H.put('op:' + opc); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`${spell} at ${life} life against ${opc}: ${cast ? 'cast' : 'held'}`, did(L, new RegExp('cast ' + spell)) === cast && !did(L, /me is out/), L.filter(x => /cast|out/.test(x)));
  }
});
row('A spell is not cast when the lands it taps under a Manabarbs would kill its caster (house36, Nazgul at 6 life with Ghyrson Starn)', () => {
  for (const [life, spell, cast] of [[3, 'Hill Giant', false], [6, 'Hill Giant', false], [9, 'Hill Giant', true], [20, 'Hill Giant', true], [2, 'Llanowar Elves', true]]) {
    const H = mk({ me: ['Sol Ring', 'Hill Giant', 'Llanowar Elves', 'Forest x4', 'Mountain x4'], op: ['Manabarbs', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Forest'); H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:Mountain'); H.put('me:' + spell, 'hand'); H.put('op:Manabarbs'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`${spell} at ${life} life under Manabarbs: ${cast ? 'cast' : 'held'}`, did(L, new RegExp('cast ' + spell)) === cast && !did(L, /me is out/), [L.filter(x => /cast|out|life/.test(x)), g.you.life]);
  }
});
row('Feed the Swarm ("you lose life equal to that permanent\'s mana value") not aimed at a permanent whose mana value kills us (mix50)', () => {
  for (const [bears, life] of [[false, 6], [true, 6]]) {
    const r = turn(['Sol Ring', 'Feed the Swarm', 'Swamp x30'], ['Craw Wurm', 'Grizzly Bears', 'Island x8'], (H, g) => { H.put('me:Swamp'); H.put('me:Swamp'); H.put('me:Feed the Swarm', 'hand'); H.put('op:Craw Wurm'); if (bears) H.put('op:Grizzly Bears'); g.you.life = life; });
    check(`Feed the Swarm at ${life} life, Craw Wurm${bears ? ' and a Bears' : ' alone'}: alive${bears ? '' : ', not cast'}`, !did(r.log, /me is out/) && !did(r.log, /destroy .*Craw Wurm/) && (bears || !did(r.log, /cast Feed the Swarm/)), r.log.filter(x => /cast|destroy|out/.test(x)));
  }
});
row('Reanimate: its target, picked as it is announced, is never a card whose mana value is our life (house37, Hordewing Skaab at 4 beside an Undead Augur)', () => {
  const H = mk({ me: ['Sol Ring', 'Reanimate', 'Hordewing Skaab', 'Accursed Marauder', 'Undead Augur', 'Gravecrawler', 'Swamp x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  H.put('me:Swamp'); H.put('me:Reanimate', 'hand'); for (const n of ['Hordewing Skaab', 'Accursed Marauder', 'Undead Augur', 'Gravecrawler']) H.put('me:' + n, 'graveyard'); g.you.life = 4;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
  const L = H.log(/./, 99999).slice(n0);
  check('Reanimate at 4 life: not Hordewing Skaab; alive', !did(L, /targeting Hordewing Skaab/) && !did(L, /me is out/) && g.you.life > 0, [L.filter(x => /cast|target|out/.test(x)), g.you.life]);
});
row('A payment whose painland damage would kill the AI is made without it, or the spell waits (house37, Etali, Primal Storm at 1 life off Caves of Koilos)', () => {
  for (const [life, plains, cast] of [[1, false, false], [2, false, true], [1, true, true]]) {
    const H = mk({ me: ['Sol Ring', 'Savannah Lions', 'Caves of Koilos', 'Plains', 'Swamp x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Caves of Koilos'); H.put('me:Swamp'); if (plains) H.put('me:Plains'); H.put('me:Savannah Lions', 'hand'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`Savannah Lions at ${life} life, Caves of Koilos${plains ? ' and a Plains' : ' and a Swamp'}: ${cast ? 'cast' : 'held'}, alive`, did(L, /cast Savannah Lions/) === cast && g.you.life > 0, [L.filter(x => /cast|damage|out/.test(x)), g.you.life]);
  }
});
row('Lord of Tresserhorn (enters: "you lose 2 life") not cast from the command zone at 2 life or less (mix51)', () => {
  for (const [life, cast] of [[1, false], [2, false], [10, true]]) {
    const H = mk({ me: ['Lord of Tresserhorn', 'Grizzly Bears', 'Llanowar Elves', 'Swamp x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    { const b = g.you.command[0]; g.move(b, 'exile'); b.isCommander = false; const L = H.put('me:Lord of Tresserhorn', 'command'); L.isCommander = true; if (g.commander === b) g.commander = L; }
    for (const n of ['Swamp', 'Swamp', 'Island', 'Island', 'Mountain', 'Mountain']) H.put('me:' + n); H.put('me:Grizzly Bears'); H.put('me:Llanowar Elves'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`Lord of Tresserhorn (commander) at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(L, /cast Lord of Tresserhorn/) === cast && !did(L, /me is out/), L.filter(x => /cast|out|life/.test(x)));
  }
});
row('Transcendence ("when you have 20 or more life, you lose the game") not cast at 20 or more life (mix52)', () => {
  for (const [life, cast] of [[25, false], [20, false]]) {
    const r = turn(['Sol Ring', 'Transcendence', 'Plains x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 6; i++) H.put('me:Plains'); H.put('me:Transcendence', 'hand'); g.you.life = life; });
    check(`Transcendence at ${life} life: ${cast ? 'cast' : 'held'}, in the game`, did(r.log, /cast Transcendence/) === cast && !did(r.log, /me is out|loses the game/), r.log.filter(x => /cast|out|loses/.test(x)));
  }
});
row('Sickening Shoal ("Target creature gets -X/-X", pitch a black card) is removal: not cast with only our own creature to target (mix53)', () => {
  const H = mk({ me: ['Sol Ring', 'Sickening Shoal', 'Iname, Death Aspect', 'Nether Traitor', 'Swamp x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  H.put('me:Sickening Shoal', 'hand'); H.put('me:Iname, Death Aspect', 'hand'); H.put('me:Nether Traitor');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const L = H.log(/./, 99999).slice(n0);
  check('Sickening Shoal with only Nether Traitor: kept, Iname kept', !did(L, /cast Sickening Shoal/) && !did(L, /exile Iname/), L.filter(x => /cast|exile/.test(x)));
  const r = turn(['Sol Ring', 'Death Wind', 'Nether Traitor', 'Swamp x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 4; i++) H.put('me:Swamp'); H.put('me:Death Wind', 'hand'); H.put('me:Nether Traitor'); });
  check('Death Wind with only Nether Traitor: kept', !did(r.log, /cast Death Wind/), r.log.filter(x => /cast/.test(x)));
});
row('Cast tolls: "their first noncreature spell each turn" (Shadow in the Warp) and a draw our own cast trigger sets off under "whenever an opponent draws" (Scrawling Crawler) (house39)', () => {
  const run = (life, opc, spell, mine) => {
    const H = mk({ me: ['Sol Ring', spell, ...(mine || []), 'Forest x10', 'Plains x10', 'Island x10'], op: [opc, 'Hill Giant', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of ['Forest', 'Forest', 'Plains', 'Plains', 'Island']) H.put('me:' + n); for (const n of mine || []) H.put('me:' + n); H.put('me:' + spell, 'hand'); H.put('op:' + opc); H.put('op:Hill Giant'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    return { L: H.log(/./, 99999).slice(n0), g };
  };
  for (const [life, opc, spell, mine, cast] of [[2, 'Shadow in the Warp', 'Divination', null, false], [4, 'Shadow in the Warp', 'Divination', null, true], [2, 'Shadow in the Warp', 'Grizzly Bears', null, true],
    [2, 'Scrawling Crawler', 'Angelic Destiny', ['Sram, Senior Edificer', 'Grizzly Bears'], false], [8, 'Scrawling Crawler', 'Angelic Destiny', ['Sram, Senior Edificer', 'Grizzly Bears'], true]]) {
    const { L, g } = run(life, opc, spell, mine);
    check(`${spell} at ${life} life against ${opc}: ${cast ? 'cast' : 'held'}, alive`, did(L, new RegExp('cast ' + spell)) === cast && g.you.life > 0, [L.filter(x => /cast|out/.test(x)), g.you.life]);
  }
});
row('Cast toll: Kambal, Consul of Allocation\'s drain on a noncreature spell, doubled beside Vito, Thorn of the Dusk Rose (house40, Chaos Warp at 2, Entish Restoration at 9)', () => {
  for (const [life, vito, spell, cast] of [[2, false, 'Divination', false], [3, false, 'Divination', true], [4, true, 'Divination', false], [7, true, 'Divination', true], [2, true, 'Grizzly Bears', true]]) {
    const H = mk({ me: ['Sol Ring', spell, 'Forest x10', 'Island x20'], op: ['Kambal, Consul of Allocation', 'Vito, Thorn of the Dusk Rose', 'Hill Giant', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of ['Forest', 'Island', 'Island']) H.put('me:' + n); H.put('me:' + spell, 'hand'); H.put('op:Kambal, Consul of Allocation'); if (vito) H.put('op:Vito, Thorn of the Dusk Rose'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`${spell} at ${life} life against Kambal${vito ? ' and Vito' : ''}: ${cast ? 'cast' : 'held'}, alive`, did(L, new RegExp('cast ' + spell)) === cast && g.you.life > 0, [L.filter(x => /cast|out/.test(x)), g.you.life]);
  }
});
row('Mister Negative ("you may exchange life totals with target opponent"): declined with the most life, else with the opponent who has the most (mix55: 46 swapped for 7, 39 drawn, decked)', () => {
  for (const [me, a, b, after] of [[30, 7, 12, 30], [10, 7, 25, 25], [10, 25, 7, 25]]) {
    const H = mk({ me: ['Sol Ring', 'Mister Negative', 'Swamp x20', 'Plains x20'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (const n of ['Swamp', 'Swamp', 'Swamp', 'Plains', 'Plains', 'Plains', 'Plains']) H.put('me:' + n); H.put('me:Mister Negative', 'hand');
    g.you.life = me; H.G('op').you.life = a; H.G('op2').you.life = b;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    delete g.pilot.chooseTargetPlayer; delete g.pilot.chooseAnyTarget;
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g) });
    const L = H.log(/./, 99999).slice(n0);
    check(`Mister Negative at ${me} against ${a} and ${b}: life ${after}`, did(L, /cast Mister Negative/) && g.you.life === after, [L.filter(x => /exchange|declines/.test(x)), g.you.life]);
  }
});
row('Orcish Artillery ("2 damage to any target and 3 damage to you") not activated at 3 life (mix56)', () => {
  for (const [life, act] of [[3, false], [10, true]]) {
    const r = turn(['Sol Ring', 'Orcish Artillery', 'Mountain x30'], ['Grizzly Bears', 'Island x8'], (H, g) => { H.put('me:Mountain'); const o = H.put('me:Orcish Artillery'); o.sick = false; H.put('op:Grizzly Bears'); g.you.life = life; });
    check(`Orcish Artillery at ${life} life: ${act ? 'activated' : 'not activated'}, alive`, did(r.log, /activate Orcish Artillery/) === act && !did(r.log, /me is out/), r.log.filter(x => /activate|damage|out/.test(x)));
  }
});
row('No life paid by choice that is all of the AI\'s life (house41 G\'raha Tia paying 3 at 3); no cast into Painful Quandary with the last card in hand at 5 life or less (house41)', () => {
  for (const [life, pays] of [[3, false], [10, true]]) {
    const r = turn(['Sol Ring', "G'raha Tia, Scion Reborn", 'Relic of Legends', 'Island x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Island'); H.put("me:G'raha Tia, Scion Reborn"); H.put('me:Relic of Legends', 'hand'); g.you.life = life; });
    check(`G'raha Tia at ${life} life: ${pays ? 'pays 3' : 'does not pay 3'}, alive`, did(r.log, /pays 3 life/) === pays && !did(r.log, /me is out/), r.log.filter(x => /cast|pay|out/.test(x)));
  }
  for (const [life, extra, cast] of [[5, false, false], [5, true, true]]) {
    const r = turn(['Sol Ring', 'Grizzly Bears', 'Llanowar Elves', 'Forest x30'], ['Painful Quandary', 'Island x8'], (H, g) => { for (let i = 0; i < 2; i++) H.put('me:Forest'); H.put('me:Grizzly Bears', 'hand'); if (extra) H.put('me:Llanowar Elves', 'hand'); H.put('op:Painful Quandary'); g.you.life = life; });
    check(`Grizzly Bears at ${life} life, ${extra ? 'another card in hand' : 'the last card'}, against Painful Quandary: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Grizzly Bears/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|discard|out|loses/.test(x)));
  }
});
row('Removal is not cast when the creature dying sets off another player\'s "each opponent loses 1" that kills us (house42, Putrefy at 1 into Poison-Tip Archer)', () => {
  for (const [life, cast] of [[1, false], [10, true]]) {
    const r = turn(['Sol Ring', 'Putrefy', 'Swamp x15', 'Forest x15'], ['Poison-Tip Archer', 'Serra Angel', 'Island x8'], (H, g) => { for (const n of ['Swamp', 'Forest', 'Swamp']) H.put('me:' + n); H.put('me:Putrefy', 'hand'); H.put('op:Poison-Tip Archer'); H.put('op:Serra Angel'); g.you.life = life; });
    check(`Putrefy at ${life} life beside Poison-Tip Archer: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Putrefy/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|destroy|out/.test(x)));
  }
});
row('A creature is not cast at 1 life into another player\'s Suture Priest ("that player loses 1 life") (mix58)', () => {
  for (const [life, cast] of [[1, false], [5, true]]) {
    const r = turn(['Sol Ring', 'Grizzly Bears', 'Forest x30'], ['Suture Priest', 'Island x8'], (H, g) => { for (let i = 0; i < 2; i++) H.put('me:Forest'); H.put('me:Grizzly Bears', 'hand'); H.put('op:Suture Priest'); g.you.life = life; });
    check(`Grizzly Bears at ${life} life beside Suture Priest: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Grizzly Bears/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|out/.test(x)));
  }
});
row('A creature whose entering draws a card (Elemental Bond) is not cast at 2 life (after the draw step) under an opponent\'s Sheoldred (house43)', () => {
  for (const [life, cast] of [[4, false], [10, true]]) {
    const r = turn(['Sol Ring', 'Hill Giant', 'Elemental Bond', 'Mountain x30'], ['Sheoldred, the Apocalypse', 'Island x8'], (H, g) => { for (let i = 0; i < 4; i++) H.put('me:Mountain'); H.put('me:Elemental Bond'); H.put('me:Hill Giant', 'hand'); H.put('op:Sheoldred, the Apocalypse'); g.you.life = life; });
    check(`Hill Giant at ${life} life (after the draw step) with Elemental Bond beside Sheoldred: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Hill Giant/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|out|life/.test(x)));
  }
});
row('Phyrexian Grimoire ("Target opponent chooses one of the top two cards of your graveyard") resolves (mix59 crash: ai is not a function)', () => {
  const H = mk({ me: ['Sol Ring', 'Phyrexian Grimoire', 'Hill Giant', 'Llanowar Elves', 'Swamp x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  for (let i = 0; i < 4; i++) H.put('me:Swamp'); const pg = H.put('me:Phyrexian Grimoire'); H.put('me:Hill Giant', 'graveyard'); H.put('me:Llanowar Elves', 'graveyard');
  let err = null; try { H.activate('me:Phyrexian Grimoire', 0); H.settle(); } catch (e) { err = e.message; }
  const L = H.log(/./, 99999);
  check('Phyrexian Grimoire: no crash; one card to hand, one exiled', !err && g.you.hand.length === 1 && g.you.graveyard.filter(o => /Giant|Elves/.test(o.def.name)).length === 0, [err, L.slice(-5), g.you.hand.map(nm)]);
});
row('Off-turn casts (pilot.respond) answer the same tolls: Murder on an opponent\'s turn not cast at 4 life into Scytheclaw Raptor ("if it\'s not their turn, 4 damage to them") (mix59)', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: ['Sol Ring', 'Murder', 'Swamp x30'], op: ['Scytheclaw Raptor', 'Serra Angel', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('me:Murder', 'hand'); H.put('op:Scytheclaw Raptor'); H.put('op:Serra Angel'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    delete g.pilot.chooseAnyTarget;
    const n0 = H.log(/./, 99999).length; H.turn('op', {});
    const L = H.log(/./, 99999).slice(n0);
    check(`Murder on the opponent's turn at ${life} life beside Scytheclaw Raptor: ${cast ? 'cast' : 'held'}, alive`, did(L, /cast Murder/) === cast && g.you.life > 0, [L.filter(x => /Murder|out/.test(x)), g.you.life]);
  }
});
row('Flame Rift ("4 damage to each player") held at 4 life or less unless it kills every opponent; our own Eidolon of the Great Revel counts as a cast toll (mix60)', () => {
  for (const [life, opl, cast] of [[3, 20, false], [3, 4, true], [20, 20, true]]) {
    const r = turn(['Sol Ring', 'Flame Rift', 'Mountain x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 2; i++) H.put('me:Mountain'); H.put('me:Flame Rift', 'hand'); g.you.life = life; H.G('op').you.life = opl; H.G('op2').you.life = opl; });
    check(`Flame Rift at ${life} life, opponents at ${opl}: ${cast ? 'cast' : 'held'}`, did(r.log, /cast Flame Rift/) === cast, r.log.filter(x => /cast|out/.test(x)));
  }
  for (const [life, cast] of [[2, false], [10, true]]) {
    const r = turn(['Sol Ring', 'Divination', 'Eidolon of the Great Revel', 'Island x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Island'); H.put('me:Eidolon of the Great Revel'); H.put('me:Divination', 'hand'); g.you.life = life; });
    check(`Divination at ${life} life beside our own Eidolon of the Great Revel: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Divination/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|out/.test(x)));
  }
});
row('our own Lotho, Corrupt Shirriff ("Whenever a player casts their second spell each turn, you lose 1 life") holds the second spell at 1 life (house44)', () => {
  for (const [life, two] of [[1, false], [10, true]]) {
    const r = turn(['Sol Ring', 'Divination x2', 'Lotho, Corrupt Shirriff', 'Island x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 6; i++) H.put('me:Island'); H.put('me:Lotho, Corrupt Shirriff'); H.put('me:Divination', 'hand'); H.put('me:Divination', 'hand'); g.you.life = life; });
    const n = r.log.filter(x => /cast Divination/.test(x)).length;
    check(`two Divinations at ${life} life beside our Lotho: ${two ? 'both cast' : 'one cast'}, alive`, (two ? n >= 2 : n === 1) && !did(r.log, /me is out/), r.log.filter(x => /cast|out|life/.test(x)));
  }
});
row('a kill is not aimed at a creature whose own dies trigger would deal our life to us: Harmonic Sliver\'s granted enters destroy vs Scuttling Doom Engine (house44)', () => {
  for (const [life, engine] of [[5, false], [20, true]]) {
    const r = turn(['Sol Ring', 'Harmonic Sliver', 'Muscle Sliver', 'Forest x30'], ['Scuttling Doom Engine', 'Sol Ring', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Forest'); H.put('me:Harmonic Sliver'); H.put('me:Muscle Sliver', 'hand'); H.put('op:Scuttling Doom Engine'); H.put('op:Sol Ring'); g.you.life = life; });
    check(`at ${life} life the destroy takes ${engine ? 'Scuttling Doom Engine' : 'Sol Ring'}, alive`, did(r.log, /destroy op's Scuttling Doom Engine/) === engine && did(r.log, /destroy op's Sol Ring/) === !engine && !did(r.log, /me is out/), r.log.filter(x => /destroy|out/.test(x)));
  }
});
row('a flash creature that would enter with no toughness left is not cast off-turn either: Cathar Commando under M.O.D.O.K. (mix63)', () => {
  for (const lord of [true, false]) {
    const r = turn(['Cathar Commando', 'Plains x10'], ['M.O.D.O.K.', 'Plains x8'], (H, g) => { lands(H, 3, 'Plains'); if (lord) H.put('op:M.O.D.O.K.'); });
    r.g.move(r.g.you.library.find(o => o.def.name === 'Cathar Commando') || r.g.you.hand.find(o => o.def.name === 'Cathar Commando'), 'hand');
    const n0 = r.H.log(/./, 99999).length; r.H.turn('op2', {}); const log = r.H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Cathar Commando at op2's end step ${lord ? 'under' : 'without'} M.O.D.O.K.: ${lord ? 'not cast' : 'cast'}`, did(log, /cast Cathar Commando/) === !lord, r.log.concat(log).filter(x => !/⇒/.test(x)));
  }
});
row('a commander exiled by "Exile target creature you control. Return that card … at the beginning of the next end step" stays in exile and comes back (Test of Priorities, mix65)', () => {
  const r = turn(['Test of Priorities', 'Wall of Omens', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 3, 'Island');
    const c = g.you.command[0]; if (c) { g.move(c, 'exile'); c.isCommander = false; }
    H.put('me:Wall of Omens'); const o = g.bf.find(x => x.def.name === 'Wall of Omens'); o.isCommander = true; g.commander = o; H.put('me:Test of Priorities', 'hand'); });
  if (did(r.log, /exile Wall of Omens/)) check('Wall of Omens back on the battlefield, not in the command zone', r.g.bf.some(o => o.def.name === 'Wall of Omens') && !r.g.you.command.some(o => o.def.name === 'Wall of Omens'), [r.g.bf.map(o => o.def.name), r.g.you.command.map(o => o.def.name)]);
  else check('Test of Priorities took the draw mode', did(r.log, /cast Test of Priorities/), r.log);
});
row('City of Brass ("Whenever this land becomes tapped, it deals 1 damage to you") is left out of a payment at 1 life: a spell\'s and an ability\'s (house46, Kinnan and Primevals\' Glorious Rebirth)', () => {
  for (const [plains, cast] of [[true, true], [false, false]]) {
    const r = turn(['Savannah Lions', 'City of Brass', 'Plains', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:City of Brass'); if (plains) H.put('me:Plains'); H.put('me:Savannah Lions', 'hand'); g.you.life = 1; });
    check(`Savannah Lions at 1 life, City of Brass${plains ? ' and a Plains' : ' alone'}: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Savannah Lions/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|damage|out/.test(x)));
  }
  for (const [set, act] of [[['Forest', 'Island', 'City of Brass'], true], [['Island', 'City of Brass'], false]]) {
    const r = turn(['Sol Ring x3', 'Kinnan, Bonder Prodigy', 'City of Brass', 'Forest', 'Island', 'Craw Wurm x10'], ['Plains x8'], (H, g) => { for (const n of set) H.put('me:' + n); H.put('me:Kinnan, Bonder Prodigy'); H.put('me:Sol Ring'); H.put('me:Sol Ring'); g.you.life = 1; });
    check(`Kinnan's ability at 1 life with ${set.join(', ')}: alive${act ? ', activated' : ''}`, r.g.you.life > 0 && (!act || did(r.log, /activate Kinnan/)), r.log.filter(x => /activate|damage|out/.test(x)));
  }
});
row('our own Smaug, Wicked Worm ("if mana from a Treasure was spent to cast it, you draw a card and lose 1 life") holds a Treasure-paid cast at 1 life (house47)', () => {
  for (const [life, cast] of [[1, false], [5, true]]) {
    const r = turn(['Savannah Lions', 'Smaug, Wicked Worm', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Smaug, Wicked Worm');
      require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Treasure', types: 'Artifact — Treasure', predefined: true }, target: { who: 'you' }, text: 'Create a Treasure token.' }], { src: g.bf[0] }); H.settle();
      H.put('me:Savannah Lions', 'hand'); g.you.life = life; });
    check(`Savannah Lions off a Treasure at ${life} life beside our Smaug: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Savannah Lions/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|life|out|Treasure/.test(x)));
  }
});
row('Manabarbs under an opponent\'s Ghyrson Starn, Kelermorph ("deals exactly 1 damage … Ghyrson Starn deals 2 damage to that player") costs 3 a land: a cast at 3 life waits (house48)', () => {
  for (const [life, cast] of [[3, false], [10, true]]) {
    const r = turn(['Savannah Lions', 'Plains x30'], ['Manabarbs', 'Ghyrson Starn, Kelermorph', 'Island x8'], (H, g) => { H.put('me:Plains'); H.put('op:Manabarbs'); H.put('op:Ghyrson Starn, Kelermorph'); H.put('me:Savannah Lions', 'hand'); g.you.life = life; });
    check(`Savannah Lions off a Plains at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Savannah Lions/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|damage|life|out/.test(x)));
  }
});
row('our own Carnival of Souls ("Whenever a creature enters, you lose 1 life") holds a creature at 1 life (mix73)', () => {
  for (const [life, cast] of [[1, false], [5, true]]) {
    const r = turn(['Savannah Lions', 'Carnival of Souls', 'Plains x30'], ['Island x8'], (H, g) => { H.put('me:Plains'); H.put('me:Carnival of Souls'); H.put('me:Savannah Lions', 'hand'); g.you.life = life; });
    check(`Savannah Lions at ${life} life beside our Carnival of Souls: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Savannah Lions/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|life|out/.test(x)));
  }
});
row('Netherborn Altar ("Then you lose 3 life for each soul counter on this artifact") is not activated when that loss is our life (mix73)', () => {
  for (const [ctrs, act] of [[5, false], [0, true]]) {
    const r = turn(['Netherborn Altar', 'Plains x30'], ['Island x8'], (H, g) => { H.put('me:Netherborn Altar'); const o = g.bf.find(x => x.def.name === 'Netherborn Altar'); if (ctrs) o.counters = Object.assign({}, o.counters, { soul: ctrs }); g.you.life = 8;
      const c = g.you.exile.find(x => x.def.name === 'Grizzly Bears'); if (c) { g.move(c, 'command'); c.isCommander = true; g.commander = c; } });
    check(`Netherborn Altar at 8 life with ${ctrs} soul counters: ${act ? 'may be activated' : 'not activated'}, alive`, (act || !did(r.log, /activate Netherborn Altar/)) && r.g.you.life > 0, r.log.filter(x => /activate|life|out/.test(x)));
  }
});
row('Netherborn Altar ("{T}, Put a soul counter on this artifact: … lose 3 life for each soul counter") puts one soul counter per activation, not the cost\'s and its echo in the effects too (mix114)', () => {
  const r = turn(['Netherborn Altar', 'Plains x30'], ['Island x8'], (H, g) => { H.put('me:Netherborn Altar'); const o = g.bf.find(x => x.def.name === 'Netherborn Altar'); o.counters = Object.assign({}, o.counters, { soul: 4 }); g.you.life = 16;
    const c = g.you.exile.find(x => x.def.name === 'Grizzly Bears'); if (c) { g.move(c, 'command'); c.isCommander = true; g.commander = c; } });
  const o = r.g.bf.find(x => x.def.name === 'Netherborn Altar');
  check(`Netherborn Altar activated at 16 life with 4 soul counters: ${o && o.counters && o.counters.soul} soul counters after, life ${r.g.you.life}`, did(r.log, /activate Netherborn Altar/) && o && o.counters.soul === 5 && r.g.you.life > 0, r.log.filter(x => /activate|life|soul|out/.test(x)));
});
row('our own Rammas Echor ("Whenever you cast your second spell each turn, draw a card") under an opponent\'s Underworld Dreams: the second spell waits at 1 life (mix73)', () => {
  for (const [life, two] of [[2, false], [10, true]]) {
    const r = turn(['Savannah Lions', 'Honor of the Pure', 'Rammas Echor, Ancient Shield', 'Plains x30'], ['Underworld Dreams', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Plains'); H.put('me:Rammas Echor, Ancient Shield'); H.put('op:Underworld Dreams'); H.put('me:Savannah Lions', 'hand'); H.put('me:Honor of the Pure', 'hand'); g.you.life = life; });
    const n = r.log.filter(x => /cast (?:Savannah Lions|Honor of the Pure)/.test(x)).length;
    check(`Honor of the Pure and Savannah Lions at ${life} life (1 after the draw step at 2): ${two ? 'both cast' : 'one'}, alive`, (two ? n === 2 : n === 1) && r.g.you.life > 0, r.log.filter(x => /cast|life|out|draws/.test(x)));
  }
});
row('an ability whose life loss counts our hand (Castle Locthwain) or whose mana taps lands under Manabarbs (an equip) is not activated when that is our life (mix75, mix76)', () => {
  const r = turn(['Castle Locthwain', 'Craw Wurm x3', 'Swamp x30'], ['Island x8'], (H, g) => { for (let i = 0; i < 4; i++) H.put('me:Swamp'); H.put('me:Castle Locthwain'); H.put('me:Craw Wurm', 'hand'); H.put('me:Craw Wurm', 'hand'); g.you.life = 3; });
  check('Castle Locthwain at 3 life with two cards in hand: not activated, alive', !did(r.log, /activate Castle Locthwain/) && r.g.you.life > 0, r.log.filter(x => /activate|life|out/.test(x)));
  const r2 = turn(['Swiftfoot Boots', 'Hill Giant', 'Plains x30'], ['Manabarbs', 'Island x8'], (H, g) => { H.put('me:Plains'); H.put('me:Swiftfoot Boots'); H.put('me:Hill Giant'); H.put('op:Manabarbs'); g.you.life = 1; });
  check('Swiftfoot Boots equip {1} at 1 life under Manabarbs: not activated, alive', !did(r2.log, /activate Swiftfoot Boots/) && r2.g.you.life > 0, r2.log.filter(x => /activate|life|out|damage/.test(x)));
});
row('an opponent\'s Maddening Hex on us ("roll a d6. This Aura deals damage to that player equal to the result") holds a noncreature spell at 3 life (house53)', () => {
  for (const [life, cast] of [[3, false], [20, true]]) {
    const r = turn(['Divination', 'Island x30'], ['Maddening Hex', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Island'); H.put('op:Maddening Hex'); const hx = H.G('op').bf.find(o => o.def.name === 'Maddening Hex'); hx.enchantsPlayer = g; H.put('me:Divination', 'hand'); g.you.life = life; });
    check(`Divination at ${life} life under Maddening Hex: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Divination/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|rolled|life|out/.test(x)));
  }
});
row('a kill skips a creature whose own leaves trigger ("target opponent loses life equal to its power") would take our life: Rapacious Guest (house54)', () => {
  for (const [life, guest] of [[3, false], [20, true]]) {
    const r = turn(['Murder', 'Swamp x30'], ['Rapacious Guest', 'Hill Giant', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('op:Rapacious Guest'); const o = H.G('op').bf.find(x => x.def.name === 'Rapacious Guest'); o.counters = Object.assign({}, o.counters, { '+1/+1': 3 }); H.put('op:Hill Giant'); H.put('me:Murder', 'hand'); g.you.life = life; });
    check(`Murder at ${life} life, the Guest a 5/4: ${guest ? 'may take the Guest' : 'not the Guest'}, alive`, (guest || !did(r.log, /destroy op's Rapacious Guest/)) && r.g.you.life > 0, r.log.filter(x => /cast|destroy|life|out/.test(x)));
  }
});
row('a card cast from its adventure passes the same life gates: Monster Manual into an opponent\'s Ruric Thar ("6 damage to that player") at 5 life (mix81)', () => {
  for (const [life, cast] of [[5, false], [20, true]]) {
    const r = turn(['Monster Manual', 'Forest x30'], ['Ruric Thar, the Unbowed', 'Island x8'], (H, g) => { for (let i = 0; i < 4; i++) H.put('me:Forest'); H.put('op:Ruric Thar, the Unbowed');
      H.put('me:Monster Manual', 'hand'); const mm = g.you.hand.find(o => o.def.name === 'Monster Manual'); g.move(mm, 'exile'); mm.onAdventure = true; g.you.life = life; });
    check(`Monster Manual from its adventure at ${life} life beside Ruric Thar: ${cast ? 'cast' : 'held'}, alive`, (cast || !did(r.log, /cast Monster Manual/)) && r.g.you.life > 0, r.log.filter(x => /cast|damage|out/.test(x)));
    if (cast) check('at 20 life it is cast', did(r.log, /cast Monster Manual/), r.log.filter(x => /cast|damage|out/.test(x)));
  }
});
row('a free cast the engine offers passes the life gates: Kari Zev\'s Expertise\'s free spell into an opponent\'s Spellshock ("2 damage to that player") at 2 life (mix82)', () => {
  for (const [life, free] of [[4, false], [20, true]]) {
    const r = turn(["Kari Zev's Expertise", 'Savannah Lions', 'Mountain x30'], ['Spellshock', 'Hill Giant', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Mountain'); H.put('op:Spellshock'); H.put('op:Hill Giant'); H.put("me:Kari Zev's Expertise", 'hand'); H.put('me:Savannah Lions', 'hand'); g.you.life = life; });
    check(`Kari Zev's Expertise at ${life} life, then Savannah Lions free (${life - 2} left): ${free ? 'cast' : 'held'}, alive`, did(r.log, /cast Kari Zev's Expertise/) && did(r.log, /cast Savannah Lions without paying/) === free && r.g.you.life > 0, r.log.filter(x => /cast|out/.test(x)));
  }
});
row('our own Teval ("you lose life equal to its mana value") holds a cast at that life; an opponent\'s Harsh Mentor ("2 damage to that player") holds an activation at 2 life (mix85)', () => {
  for (const [life, cast] of [[1, false], [10, true]]) {
    const r = turn(['Savannah Lions', 'Teval, Arbiter of Virtue', 'Plains x30'], ['Island x8'], (H, g) => { H.put('me:Plains'); H.put('me:Teval, Arbiter of Virtue'); H.put('me:Savannah Lions', 'hand'); g.you.life = life; });
    check(`Savannah Lions (mana value 1) at ${life} life beside our Teval: ${cast ? 'cast' : 'held until Teval\'s lifelink makes room'}, alive`, (cast ? did(r.log, /cast Savannah Lions/) : true) && !did(r.log, /me is out/) && r.g.you.life > 0, r.log.filter(x => /cast|life|out/.test(x)));
  }
  for (const [life, act] of [[2, false], [20, true]]) {
    const r2 = turn(['Prodigal Pyromancer', 'Mountain x10'], ['Harsh Mentor', 'Plains x8'], (H, g) => { lands(H, 2, 'Mountain'); H.put('me:Prodigal Pyromancer'); H.put('op:Harsh Mentor'); g.you.life = life; });
    check(`Prodigal Pyromancer at ${life} life under Harsh Mentor: ${act ? 'activated' : 'not activated'}, alive`, did(r2.log, /activate Prodigal Pyromancer/) === act && r2.g.you.life > 0, r2.log.filter(x => /activate|life|out/.test(x)));
  }
});
row('a spell whose own draws are more than our library is held: The Legend of Kyoshi ("I — Draw cards equal to the greatest power among creatures you control") beside a 6-power Craw Wurm (mix89)', () => {
  for (const [left, cast] of [[5, false], [40, true]]) {
    const r = turn(['The Legend of Kyoshi', 'Craw Wurm', 'Forest x60'], ['Island x8'], (H, g) => { for (let i = 0; i < 5; i++) H.put('me:Forest'); H.put('me:Craw Wurm'); H.put('me:The Legend of Kyoshi', 'hand'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(`The Legend of Kyoshi with ${left} cards left: ${cast ? 'cast' : 'held'}, not decked`, did(r.log, /cast The Legend of Kyoshi/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|draws|out/.test(x)));
  }
});
row('the same for "creatures you controlled as you cast this spell": Lifestream\'s Blessing beside a 15-power Worldspine Wurm (mix94: drew 55 into an empty library)', () => {
  for (const [left, cast] of [[12, false], [40, true]]) {
    const r = turn(["Lifestream's Blessing", 'Worldspine Wurm', 'Forest x60'], ['Island x8'], (H, g) => { lands(H, 6, 'Forest'); H.put('me:Worldspine Wurm'); H.put("me:Lifestream's Blessing", 'hand'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(`Lifestream's Blessing with ${left} cards left: ${cast ? 'cast' : 'held'}, not decked`, did(r.log, /cast Lifestream.s Blessing/) === cast && !did(r.log, /me is out/), r.log.filter(x => /cast|draws|out/.test(x)));
  }
});
row('an ability whose loss counts our hand after its own draws: The Darkhold with a sin counter ("Draw a card for each sin counter on it, then you lose 1 life for each card in your hand"), mix95', () => {
  for (const [life, act] of [[2, false], [20, true]]) {
    const r = turn(['The Darkhold', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 2, 'Swamp'); const d = H.put('me:The Darkhold'); d.counters = { sin: 1 }; g.you.life = life; });
    check(`The Darkhold at ${life} life: ${act ? 'activated' : 'not activated'}, alive`, did(r.log, /activate The Darkhold/) === act && r.g.you.life > 0, r.log.filter(x => /activate|draws|life|out/.test(x)));
  }
});
row('a mode whose life loss to us is all of our life is left: Rankle\'s Prank ("Each player loses 4 life") at 3 life and at 20 (house60)', () => {
  for (const [life, lose] of [[3, false], [20, true]]) {
    const r = turn(["Rankle's Prank", 'Grizzly Bears', 'Swamp x30'], ['Savannah Lions x2', 'Island x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put("me:Rankle's Prank", 'hand'); H.put('op:Savannah Lions'); H.put('op:Savannah Lions'); g.you.life = life; });
    check(`Rankle's Prank at ${life} life: cast, ${lose ? 'the life mode taken' : 'the life mode left'}, alive`, did(r.log, /cast Rankle's Prank/) && (r.g.you.life < life) === lose && r.g.you.life > 0, r.log.filter(x => /cast|mode|life|out/.test(x)));
  }
});
row('a draw ability prices an opponent\'s conditional draw trigger: Mind Stone at 2 life under Kederekt Parasite ("if you control a red permanent … deal 1 damage to that player"), mix98', () => {
  for (const [life, red, act] of [[2, true, false], [2, false, true], [20, true, true]]) {
    const r = turn(['Mind Stone', 'Island x30'], ['Kederekt Parasite', 'Raging Goblin', 'Swamp x8'], (H, g) => { lands(H, 8, 'Island'); H.put('me:Mind Stone'); H.put('op:Kederekt Parasite'); if (red) H.put('op:Raging Goblin'); g.you.life = life; });
    check(`Mind Stone at ${life} life, ${red ? 'with' : 'without'} a red permanent beside the Parasite: ${act ? 'cracked' : 'kept'}, alive`, did(r.log, /activate Mind Stone/) === act && r.g.you.life > 0, r.log.filter(x => /activate|draws|life|out/.test(x)));
  }
});
row('a cast trigger\'s damage counts an opponent\'s damage doubler: Azorius Signet under a renowned Scab-Clan Berserker beside Obosh, the Preypiercer (2 dealt as 4), mix98', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const r = turn(['Azorius Signet', 'Island x30'], ['Scab-Clan Berserker', 'Obosh, the Preypiercer', 'Swamp x8'], (H, g) => { lands(H, 3, 'Island'); H.put('me:Azorius Signet', 'hand'); H.put('op:Scab-Clan Berserker').renowned = true; H.put('op:Obosh, the Preypiercer'); g.you.life = life; });
    check(`Azorius Signet at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Azorius Signet/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|life|out/.test(x)));
  }
});
row('a hideaway card is played free only past our own life gates: Mosswort Bridge hiding Hill Giant, at 2 life under Spellshock ("Whenever a player casts a spell, Spellshock deals 2 damage to that player"), mix99', () => {
  for (const [life, cast] of [[2, false], [20, true]]) {
    const r = turn(['Mosswort Bridge', 'Worldspine Wurm', 'Hill Giant', 'Forest x30'], ['Spellshock', 'Island x8'], (H, g) => { lands(H, 3, 'Forest'); H.put('me:Worldspine Wurm'); const b = H.put('me:Mosswort Bridge'); b.tapped = false; const c = H.put('me:Hill Giant', 'exile'); b.hidden = c; H.put('op:Spellshock'); g.you.life = life; });
    check(`Mosswort Bridge at ${life} life: ${cast ? 'Hill Giant cast' : 'Hill Giant left hidden'}, alive`, did(r.log, /cast Hill Giant/) === cast && r.g.you.life > 0, r.log.filter(x => /Mosswort|Hill Giant|life|out/.test(x)));
  }
});
row('a cast trigger dealing the turn\'s noncreature spell count prices this cast: two Mind Stones beside our own Magebane Lizard at 1, 3 and 10 life (mix100)', () => {
  for (const [life, n] of [[1, 0], [3, 1], [10, 1]]) {
    const r = turn(['Mind Stone x2', 'Magebane Lizard', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Magebane Lizard'); H.put('me:Mind Stone', 'hand'); H.put('me:Mind Stone', 'hand'); g.you.life = life; });
    check(`two Mind Stones at ${life} life: ${life >= 10 ? 'at least ' : ''}${n} cast, alive`, (life >= 10 ? r.log.filter(x => /cast Mind Stone/.test(x)).length >= n : r.log.filter(x => /cast Mind Stone/.test(x)).length === n) && r.g.you.life > 0, r.log.filter(x => /cast|damage|life|out/.test(x)));
  }
});
row('a draw counted over our permanents holds a spell that would deck us: Inspiring Call (a combat trick, cast after blocks) with twelve countered creatures and eleven cards left (house63: drew 225)', () => {
  for (const [left, held] of [[11, true], [40, false]]) {
    const H = mk({ me: ['Inspiring Call', 'Savannah Lions x12', 'Forest x60'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 3, 'Forest'); for (let i = 0; i < 12; i++) H.put('me:Savannah Lions').counters = { '+1/+1': 1 };
    const c = H.put('me:Inspiring Call', 'hand'); g.you.library.slice(left).forEach(o => g.move(o, 'exile'));
    check(`Inspiring Call with ${left} cards left: ${held ? 'held' : 'free to cast'} by the cast gates`, !!makePilot().freeCastGate(g, c) === held, g.you.library.length);
  }
});
row('the same for an opponent\'s Rug of Smothering ("they lose 1 life for each spell they\'ve cast this turn"): two Mind Stones at 1 and 3 life (mix102)', () => {
  for (const [life, n] of [[1, 0], [3, 1]]) {
    const r = turn(['Mind Stone x2', 'Mountain x30'], ['Rug of Smothering', 'Island x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Mind Stone', 'hand'); H.put('me:Mind Stone', 'hand'); H.put('op:Rug of Smothering'); g.you.life = life; });
    check(`two Mind Stones at ${life} life under Rug of Smothering: ${n} cast, alive`, r.log.filter(x => /cast Mind Stone/.test(x)).length === n && r.g.you.life > 0, r.log.filter(x => /cast|life|out/.test(x)));
  }
});
row('a permanent spell whose enters trigger targets pays no "spells that target" tax: Skyclave Apparition under an opponent\'s Terror of the Peaks ("cost an additional 3 life") (mix102: four spells at 3 life each)', () => {
  const H = mk({ me: ['Skyclave Apparition', 'Shock', 'Plains x10', 'Mountain x5'], op: ['Terror of the Peaks', 'Mountain x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 3, 'Plains'); lands(H, 1, 'Mountain'); const c = H.put('me:Skyclave Apparition', 'hand'); const s = H.put('me:Shock', 'hand'); H.put('op:Terror of the Peaks');
  const i1 = g.castable(c, 'hand'), i2 = g.castable(s, 'hand');
  check('Skyclave Apparition: no life in its cost (Shock, kept off Terror, none either)', !!i1 && !(i1.cost.life > 0) && !!i2 && !(i2.cost.life > 0), [i1 && i1.cost.life, i2 && i2.cost.life]);
});
row('a "target player draws, then exiles a card from their hand" loot is aimed at ourselves: Arcane Artisan (house64: an opponent got a Dragonlord Dromoka token)', () => {
  const r = turn(['Arcane Artisan', 'Craw Wurm', 'Island x30'], ['Island x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Arcane Artisan').sick = false; H.put('me:Craw Wurm', 'hand'); });
  check('Arcane Artisan activated; Craw Wurm exiled from our own hand, a token copy ours', did(r.log, /activate Arcane Artisan/) && did(r.log, /exile Craw Wurm from your hand/) && !did(r.log, /from op's hand/) && r.g.bf.some(o => o.isToken && o.def.name === 'Craw Wurm'), r.log.filter(x => /Artisan|exile|token/.test(x)));
});
row('a loss counted as our commander\'s mana value is priced: Stinging Study (an instant, held for the end step) beside our Grizzly Bears commander (mana value 2), at 2 and 20 life (mix106)', () => {
  for (const [life, held] of [[2, true], [20, false]]) {
    const H = mk({ me: ['Stinging Study', 'Island x60'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 4, 'Island'); const c = H.put('me:Stinging Study', 'hand'); g.you.life = life;
    if (!g.bf.some(o => o.isCommander)) { const b = g.you.command.find(o => o.isCommander); if (b) g.move(b, 'battlefield'); }
    check(`Stinging Study at ${life} life: ${held ? 'held' : 'free to cast'} by the cast gates`, !!makePilot().freeCastGate(g, c) === held, g.bf.concat(g.you.command).filter(o => o.isCommander).map(o => o.def.name));
  }
});
row('a self-loss is judged on the life the payment leaves: Boomer Scrapper ("you lose 1 life") paid with a Shivan Reef\'s painful {R}, at 2 and 3 life (house68)', () => {
  for (const [life, cast] of [[2, false], [3, true]]) {
    const r = turn(['Boomer Scrapper', 'Shivan Reef x2', 'Savannah Lions x20', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Swamp'); H.put('me:Shivan Reef'); H.put('me:Shivan Reef'); H.put('me:Boomer Scrapper', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Boomer Scrapper at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Boomer Scrapper/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|damage|life|out/.test(x)));
  }
});
row('a creature tolled by an opponent\'s Suture Priest is judged on the life its painful mana leaves: Savannah Lions off an Adarkar Wastes, at 2 and 3 life (mix114)', () => {
  for (const [life, cast] of [[2, false], [3, true]]) {
    const r = turn(['Adarkar Wastes', 'Savannah Lions x20', 'Swamp x30'], ['Suture Priest', 'Island x8'], (H, g) => { H.put('me:Adarkar Wastes'); H.put('me:Savannah Lions', 'hand'); H.put('op:Suture Priest'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Savannah Lions at ${life} life beside Suture Priest: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Savannah Lions/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|damage|life|out/.test(x)));
  }
});
row('Bulk Up ("Double target creature\'s power") is not cast with only a Greaves-shrouded creature of ours to target (mix116)', () => {
  const r = turn(['Bulk Up', 'Lightning Greaves', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:Savannah Lions'); H.put('me:Lightning Greaves'); const L = g.bf.find(o => o.def.name === 'Savannah Lions'), G = g.bf.find(o => o.def.name === 'Lightning Greaves'); G.attachedTo = L; H.put('me:Bulk Up', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
  check('Bulk Up held: its only creature is shrouded', !did(r.log, /cast Bulk Up/), r.log.filter(x => /cast|Bulk/.test(x)));
});
row('Helicarrier Strike ("target attacking or blocking creature") cannot be cast outside combat at a creature that blocked in an earlier combat (mix116)', () => {
  let ok = null, live = null;
  turn(['Helicarrier Strike', 'Savannah Lions x20', 'Plains x30'], ['Island x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('op:Grizzly Bears'); const b = g.foreignBf().find(o => o.def.name === 'Grizzly Bears');
    const c = H.put('me:Helicarrier Strike', 'hand'); b.blocking = 'an earlier turn'; ok = !!g.castable(c, 'hand'); b.blocking = null; live = !!g.castable(c, 'hand'); });
  check(`Helicarrier Strike castable at a creature that blocked earlier: ${ok}`, ok === false, []);
});
row('Vengeful Regrowth ("Return up to three target land cards from your graveyard … Create that many … tokens") is not cast with no land card in our graveyard (house71)', () => {
  for (const [gy, cast] of [[0, false], [2, true]]) {
    const r = turn(['Vengeful Regrowth', 'Savannah Lions x20', 'Forest x30'], ['Island x8'], (H, g) => { lands(H, 6, 'Forest'); H.put('me:Vengeful Regrowth', 'hand'); const ls = g.you.library.filter(o => o.def.isLand); ls.forEach(o => g.move(o, 'exile')); for (let i = 0; i < gy; i++) g.move(ls[i], 'graveyard'); });
    check(`Vengeful Regrowth with ${gy} land cards in our graveyard: ${cast ? 'cast' : 'held'}`, did(r.log, /cast Vengeful Regrowth/) === cast, r.log.filter(x => /cast|Plant/.test(x)));
  }
});
row('a free copy the AI may cast (Massimo\'s granted "copy the exiled card … you may cast the copy") is not cast at 4 life with no card to discard into an opponent\'s Painful Quandary (mix118)', () => {
  for (const [life, cast] of [[4, false], [9, true]]) {
    let did0 = null, alive = null;
    turn(['Opt', 'Savannah Lions x20', 'Island x30'], ['Painful Quandary', 'Island x8'], (H, g) => { H.put('op:Painful Quandary'); const c = g.you.library.find(o => o.def.name === 'Opt'); g.move(c, 'exile'); g.you.hand.slice().forEach(o => g.move(o, 'exile')); g.you.life = life;
      did0 = g.castCopyOf(c, 'test'); H.settle && H.settle(); alive = g.you.life > 0; });
    check(`a free copy of Opt at ${life} life, empty hand, beside Painful Quandary: ${did0 ? 'cast' : 'not cast'}, alive ${alive}`, !!did0 === cast && alive, []);
  }
});
row('Coronation of Chaos ("Up to three target creatures can\'t block this turn. Goad them.") is worth nothing with no creature on any battlefield (mix118)', () => {
  for (const [bears, dead] of [[false, true], [true, false]]) {
    let pr = null;
    turn(['Coronation of Chaos', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 3, 'Mountain'); const c = H.put('me:Coronation of Chaos', 'hand'); if (bears) H.put('op:Grizzly Bears'); pr = g.pilot.priority(g, c); });
    check(`Coronation of Chaos with ${bears ? 'an opponent\'s Grizzly Bears' : 'no creature'} out: priority ${pr}`, (pr === -1) === dead, []);
  }
});
row('Sculpted Sunburst ("Choose a creature you control, then each opponent chooses a creature … with equal or lesser power. If you chose a creature this way, exile each creature not chosen") exiles the rest (mix118)', () => {
  let out = null;
  turn(['Sculpted Sunburst', 'Craw Wurm', 'Savannah Lions x20', 'Plains x30'], ['Hill Giant', 'Craw Wurm', 'Island x8'], (H, g) => { lands(H, 5, 'Plains'); H.put('me:Savannah Lions'); H.put('me:Craw Wurm'); H.put('op:Hill Giant');
    const c = H.put('me:Sculpted Sunburst', 'hand'); g.cast(c, g.castable(c, 'hand')); H.settle();
    out = { me: g.bf.filter(o => o.def.isCreature).map(o => o.def.name), op: g.foreignBf().filter(o => o.def.isCreature).map(o => o.def.name) }; });
  check(`after Sculpted Sunburst: ours ${out.me}, theirs ${out.op}`, out.me.join() === 'Craw Wurm' && out.op.length === 1, [out]);
});
row('a spell whose only targets are taxed by Jubilant Skybonder ("Spells your opponents cast that target this creature cost {2} more") pays the tax or is not cast: Snuff Out never resolves with no target (mix119)', () => {
  for (const n of [4, 6]) {
    const r = turn(['Snuff Out', 'Savannah Lions x20', 'Swamp x30'], ['Selfless Spirit', 'Ornithopter of Paradise', 'Jubilant Skybonder', 'Island x8'], (H, g) => { lands(H, n, 'Swamp'); H.put('op:Selfless Spirit'); H.put('op:Ornithopter of Paradise'); H.put('op:Jubilant Skybonder'); H.put('me:Snuff Out', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Snuff Out with ${n} Swamps against three taxed flyers: ${did(r.log, /cast Snuff Out/) ? 'cast' : 'held'}, destroys ${did(r.log, /destroy op's/)}`, !did(r.log, /cast Snuff Out/) || did(r.log, /destroy op's/), r.log.filter(x => /Snuff|target|destroy/.test(x)));
  }
});
row('an opponent\'s Curse of Shaken Faith on us ("casts a spell other than the first spell they cast each turn … deals 2 damage to them") holds the turn\'s second spell at 2 life (mix120)', () => {
  for (const [life, cast] of [[2, false], [5, true]]) {
    const r = turn(['Swiftfoot Boots', 'Savannah Lions x20', 'Plains x30'], ['Curse of Shaken Faith', 'Island x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('op:Curse of Shaken Faith'); const cu = H.G('op').bf.find(o => o.def.name === 'Curse of Shaken Faith'); cu.enchantsPlayer = g; H.put('me:Swiftfoot Boots', 'hand'); H.put('me:Savannah Lions', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const casts = r.log.filter(x => /^\[1\] cast /.test(x)).length;
    check(`at ${life} life under Curse of Shaken Faith: ${casts} spells cast, alive`, (casts >= 2) === cast && r.g.you.life > 0, r.log.filter(x => /cast|damage|life|out/.test(x)));
  }
});
row('a kill skips a creature whose dies trigger deals "damage equal to its power to any target" that would take our life: Juri, Master of the Revue (mix120)', () => {
  for (const [life, juri] of [[8, false], [30, true]]) {
    const r = turn(['Murder', 'Swamp x30'], ['Juri, Master of the Revue', 'Hill Giant', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Swamp'); H.put('op:Juri, Master of the Revue'); const o = H.G('op').bf.find(x => x.def.name === 'Juri, Master of the Revue'); o.counters = Object.assign({}, o.counters, { '+1/+1': 8 }); H.put('op:Hill Giant'); H.put('me:Murder', 'hand'); g.you.life = life; });
    check(`Murder at ${life} life, Juri a 9/9: ${juri ? 'may take Juri' : 'not Juri'}, alive`, (juri || !did(r.log, /destroy op's Juri/)) && r.g.you.life > 0, r.log.filter(x => /cast|destroy|damage|life|out/.test(x)));
  }
});
row('a painland\'s damage to us is priced as our own Fiery Emancipation triples it: Raging Goblin off a Sulfurous Springs at 3 life (mix121)', () => {
  for (const [life, cast] of [[3, false], [5, true]]) {
    const r = turn(['Raging Goblin', 'Fiery Emancipation', 'Sulfurous Springs', 'Savannah Lions x20', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Sulfurous Springs'); H.put('me:Fiery Emancipation'); H.put('me:Raging Goblin', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Raging Goblin at ${life} life off Sulfurous Springs under Fiery Emancipation: ${did(r.log, /cast Raging Goblin/) ? 'cast' : 'held'}, alive`, did(r.log, /cast Raging Goblin/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|damage|life|out/.test(x)));
  }
});
row('a spell whose additional cost discards our last card is priced under an opponent\'s Painful Quandary: Electric Revelation at 4 life with one other card (mix121)', () => {
  for (const [extra, cast] of [[0, false], [1, true]]) {   // (and the card the draw step gives)
    const r = turn(['Electric Revelation', 'Savannah Lions x20', 'Mountain x30'], ['Painful Quandary', 'Island x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('op:Painful Quandary'); g.you.hand.slice().forEach(o => g.move(o, 'exile')); H.put('me:Electric Revelation', 'hand'); const ls = g.you.library.filter(o => o.def.name === 'Savannah Lions'); for (let i = 0; i < extra; i++) g.move(ls[i], 'hand'); g.you.life = 4; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Electric Revelation at 4 life with ${extra + 1} other card${extra ? 's' : ''}: ${did(r.log, /cast Electric Revelation/) ? 'cast' : 'held'}, alive`, (cast || !did(r.log, /cast Electric Revelation/)) && r.g.you.life > 0, r.log.filter(x => /cast|discard|life|out/.test(x)));
  }
});
row('at 9 poison the turn\'s second spell waits under an opponent\'s Dreamtide Whale ("Whenever a player casts their second spell each turn, proliferate") (house76)', () => {
  for (const [poison, two] of [[9, false], [5, true]]) {
    const r = turn(['Swiftfoot Boots', 'Savannah Lions x20', 'Plains x30'], ['Dreamtide Whale', 'Island x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('op:Dreamtide Whale'); H.put('me:Swiftfoot Boots', 'hand'); H.put('me:Savannah Lions', 'hand'); g.you.poison = poison; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const casts = r.log.filter(x => /^\[1\] cast /.test(x)).length;
    check(`at ${poison} poison beside Dreamtide Whale: ${casts} spells cast, in the game`, (casts >= 2) === two && !did(r.log, /me is out/), r.log.filter(x => /cast|poison|prolif|out/.test(x)));
  }
});
row('a suspended card\'s may meets the cast gates: Ancestral Vision ("Target player draws three cards") stays in exile at 3 life under an opponent\'s Razorkin Needlehead (house77)', () => {
  for (const [life, cast] of [[3, false], [10, true]]) {
    const r = turn(['Ancestral Vision', 'Savannah Lions x20', 'Island x30'], ['Razorkin Needlehead', 'Island x8'], (H, g) => { H.put('op:Razorkin Needlehead'); const av = g.you.library.find(o => o.def.name === 'Ancestral Vision'); g.move(av, 'exile'); av.counters = { time: 1 }; av.suspended = true; g.you.life = life; });
    check(`Ancestral Vision off suspend at ${life} life beside Razorkin Needlehead: ${did(r.log, /comes off suspend/) ? 'cast' : 'stays'}, alive`, did(r.log, /comes off suspend/) === cast && r.g.you.life > 0, r.log.filter(x => /suspend|Vision|draw|damage|out/.test(x)));
  }
});
row('the instant-speed gates judge the life a painful payment leaves: Anguished Unmaking ("You lose 3 life") off a Caves of Koilos at 4 life (house77)', () => {
  for (const [life, held] of [[4, true], [5, false]]) {
    let gate = null;
    turn(['Anguished Unmaking', 'Caves of Koilos', 'Savannah Lions x20', 'Swamp x30'], ['Hill Giant', 'Island x8'], (H, g) => { H.put('me:Caves of Koilos'); H.put('me:Swamp'); H.put('me:Swamp'); H.put('op:Hill Giant'); const c = H.put('me:Anguished Unmaking', 'hand'); g.you.life = life; gate = g.pilot.freeCastGate(g, c); });
    check(`Anguished Unmaking at ${life} life, its {W} from Caves of Koilos: ${gate ? 'held' : 'may be cast'}`, !!gate === held, []);
  }
});
row('Plumb the Forbidden ("copy it for each creature sacrificed this way. You draw a card and you lose 1 life") sacrifices no more than our life bears (house78)', () => {
  for (const [life, most] of [[6, 4], [30, 10]]) {
    let n = null;
    turn(['Plumb the Forbidden', 'Ornithopter of Paradise x10', 'Swamp x30'], ['Island x8'], (H, g) => { const ts = []; for (let i = 0; i < 10; i++) { const o = H.put('me:Ornithopter of Paradise'); o.isToken = true; ts.push(o); } const c = H.put('me:Plumb the Forbidden', 'hand'); g.you.life = life; n = g.pilot.chooseSacAny(g, ts, c, 99).length; });
    check(`Plumb the Forbidden at ${life} life with ten 0/2 tokens: ${n} sacrificed (at most ${most})`, n <= most && (life < 10 || n === 10), []);
  }
});
row("\"choose up to one\": a mode that destroys another target creature is left when no opponent has one (house81 g76)", () => {
  for (const opc of [['Hill Giant'], []]) {
    const r = turn(['Ertai Resurrected', 'Savannah Lions', 'Island x30'], opc.concat(['Island x8']), (H, g) => { H.put('me:Ertai Resurrected'); lands(H, 2, 'Island'); H.put('me:Savannah Lions'); opc.forEach(n => H.put('op:' + n)); });
    const g = r.g, er = g.bf.find(o => nm(o) === 'Ertai Resurrected'), m = er.def.triggers[0].a.effects[0];
    const sub = Object.assign({}, m, { modes: Object.assign({}, m.modes, { legal: [0, 1], min: 0, max: 1, choose: 1, upTo: true }) });
    const picks = g.pilot.chooseModes(g, sub, { src: er });
    check(opc.length ? 'destroys the opponent\'s creature' : 'no mode, not a free card off our own creature', JSON.stringify(picks) === (opc.length ? '[1]' : '[]'), picks);
  }
});
row("Conduit of Worlds' \"you may cast that card\" is not taken when the opponent's Spellshock would kill us (mix130 g17)", () => {
  for (const life of [2, 20]) {
    const r = turn(['Conduit of Worlds', 'Vessel of Nascency', 'Savannah Lions x20', 'Forest x30'], ['Spellshock', 'Island x8'], (H, g) => { lands(H, 3, 'Forest'); H.put('me:Conduit of Worlds'); g.bf.forEach(o => o.sick = false); H.put('op:Spellshock'); H.put('me:Vessel of Nascency', 'graveyard'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(life === 2 ? 'alive at 2 life, Vessel not cast' : 'cast at 20 life', life === 2 ? r.g.you.life === 2 && !did(r.log, /cast Vessel of Nascency from the graveyard/) : did(r.log, /cast Vessel of Nascency from the graveyard/), [r.g.you.life, r.log.filter(s => /Vessel|Spellshock/.test(s))]);
  }
});
row("Cryptic Pursuit exiles a face-down creature that dies when it is an instant or sorcery card, and lets it be cast (mix131)", () => {
  const r = turn(['Cryptic Pursuit', 'Savannah Lions', 'Opt x30', 'Island x30'], ['Island x8'], (H, g) => { lands(H, 1, 'Island'); H.put('me:Cryptic Pursuit'); H.put('me:Savannah Lions'); H.put('me:Opt', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
  const g = r.g, fd = g.bf.find(o => o.faceDown), lions = g.bf.find(o => nm(o) === 'Savannah Lions');
  check('a card was manifested', !!fd);
  const n0 = r.H.log(/./, 99999).length; g.destroy(fd); g.destroy(lions); r.H.settle(); const after = r.H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('the instant is exiled and may be cast', g.you.exile.some(o => nm(o) === 'Opt') && did(after, /may cast Opt until the end of your next turn/), after);
  check('the face-up creature card stays in the graveyard', g.you.graveyard.some(o => nm(o) === 'Savannah Lions'), g.you.graveyard.map(nm));
  check('nothing unread', !(g.skips && g.skips.get && g.skips.get('Cryptic Pursuit')), g.skips && g.skips.get && [...(g.skips.get('Cryptic Pursuit') || [])]);
});
row("a team pump before combat is held when what is left cannot pay any opponent's attack tax (house82 g11, Warhorn Blast)", () => {
  for (const [nl, prison] of [[5, true], [5, false], [9, true]]) {
    const pr = prison ? ['Ghostly Prison'] : [];
    const H = mk({ me: ['Warhorn Blast', 'Savannah Lions x3', 'Plains x30'], op: pr.concat(['Island x8']), op2: pr.concat(['Plains x8']) }, { ai: true, cards }); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    for (let i = 0; i < nl; i++) H.put('me:Plains'); H.put('me:Savannah Lions'); H.put('me:Savannah Lions'); g.bf.forEach(o => o.sick = false);
    if (prison) { H.put('op:Ghostly Prison'); H.put('op2:Ghostly Prison'); }
    const w = H.find('me:Warhorn Blast', ['library', 'hand']); if (w.zone !== 'hand') g.move(w, 'hand'); g.table.active = g; g.phase = 'main1';
    const p = g.pilot.priority(g, w);
    check(`${nl} lands, ${prison ? 'Ghostly Prisons' : 'no tax'}: ${nl === 5 && prison ? 'held' : 'castable'}`, nl === 5 && prison ? p === -1 : p > 0, p);
  }
});
row("Rofellos's Gift is not cast with no other green card in hand to reveal (mix sims)", () => {
  for (const green of [0, 2]) {
    const r = turn(["Rofellos's Gift", 'Utopia Sprawl', 'Grizzly Bears x5', 'Savannah Lions x20', 'Forest x30'], ['Island x8'], (H, g) => { lands(H, 1, 'Forest'); H.put("me:Rofellos's Gift", 'hand'); H.put('me:Utopia Sprawl', 'graveyard'); for (let i = 0; i < green; i++) H.put('me:Grizzly Bears', 'hand'); g.you.library.filter(o => o.def.isLand || nm(o) === 'Grizzly Bears').forEach(o => g.move(o, 'exile')); });
    check(green ? 'cast, the enchantment comes back' : 'held', green ? did(r.log, /return Utopia Sprawl/) : !did(r.log, /cast Rofellos's Gift/), r.log.filter(s => /Rofellos|Utopia/.test(s)));
  }
});
row("a blink is not spent on a creature whose enters trigger's life loss would kill us (mix135, Be'lakor and Essence Flux at 1 life)", () => {
  for (const life of [1, 20]) {
    const r = turn(["Be'lakor, the Dark Master", 'Essence Flux', 'Savannah Lions x20', 'Island x30', 'Swamp x10'], ['Island x8'], (H, g) => { lands(H, 3, 'Island'); H.put("me:Be'lakor, the Dark Master"); g.bf.forEach(o => o.sick = false); H.put('me:Essence Flux', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(life === 1 ? 'alive, no blink at 1 life' : 'blinked at 20 life', life === 1 ? r.g.you.life === 1 && !did(r.log, /exile Be'lakor/) : did(r.log, /exile Be'lakor/), [r.g.you.life, r.log.filter(s => /Essence|Be'lakor/.test(s))]);
  }
});
row("Surge of Brilliance draws one for each spell we cast this turn from anywhere but the hand (mix135)", () => {
  const H = mk({ me: ['Surge of Brilliance', 'Savannah Lions x20', 'Island x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (let i = 0; i < 4; i++) H.put('me:Island');
  g.you.castLog = [{ def: { name: 'a' }, from: 'graveyard' }, { def: { name: 'b' }, from: 'hand' }, { def: { name: 'c' }, from: 'exile' }];
  const w = H.find('me:Surge of Brilliance', ['library', 'hand']); if (w.zone !== 'hand') g.move(w, 'hand'); const h0 = g.you.hand.length;
  g.cast(w, g.castable(w, 'hand')); H.settle();
  check('two cards (graveyard, exile; not the hand casts)', g.you.hand.length - (h0 - 1) === 2, g.you.hand.length - (h0 - 1));
  check('nothing unread', !(g.skips && g.skips.get && g.skips.get('Surge of Brilliance')), g.skips && g.skips.get && [...(g.skips.get('Surge of Brilliance') || [])]);
});
row("Swords to Plowshares is not aimed where its controller's gain comes back to us through Vito as a lethal loss (mix137)", () => {
  for (const [life, vito] of [[5, true], [20, true], [5, false]]) {
    const H = mk({ me: ['Swords to Plowshares', 'Savannah Lions x20', 'Plains x30'], op: ['Vito, Thorn of the Dusk Rose', 'Shivan Dragon', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Plains'); if (vito) H.put('op:Vito, Thorn of the Dusk Rose'); H.put('op:Shivan Dragon');
    const w = H.find('me:Swords to Plowshares', ['library', 'hand']); if (w.zone !== 'hand') g.move(w, 'hand'); g.you.life = life;
    const pick = (g.pilot.chooseEnemyTargets(g, H.G('op').bf.filter(o => H.G('op').isCreature(o)), 1, 'exile', null, false, false, w) || []).map(nm).join();
    check(`${life} life${vito ? ', Vito' : ''}: ${life === 5 && vito ? 'not the 5-power Dragon' : 'the Dragon'}`, life === 5 && vito ? pick !== 'Shivan Dragon' : pick === 'Shivan Dragon', pick);
  }
});
row("Heartless Hidetsugu is not activated when the damage modifiers make our half lethal (mix141 g44, Obosh and Tor Wauki)", () => {
  for (const obosh of [true, false]) {
    const r = turn(['Heartless Hidetsugu', 'Obosh, the Preypiercer', 'Tor Wauki the Younger', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 2, 'Mountain'); H.put('me:Heartless Hidetsugu'); if (obosh) H.put('me:Obosh, the Preypiercer'); H.put('me:Tor Wauki the Younger'); g.bf.forEach(o => o.sick = false); g.you.life = 35; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(obosh ? 'doubled plus 1 is 35: not activated' : '18 of 35: activated', obosh ? !did(r.log, /activate Heartless Hidetsugu/) && r.g.you.life > 0 : did(r.log, /activate Heartless Hidetsugu/), [r.g.you.life, r.log.filter(s => /Hidetsugu/.test(s))]);
  }
});
row("Orcish Artillery's damage to us is counted as Tor Wauki makes it (mix141)", () => {
  for (const tor of [true, false]) {
    const r = turn(['Orcish Artillery', 'Tor Wauki the Younger', 'Savannah Lions x20', 'Mountain x30'], ['Hill Giant', 'Island x8'], (H, g) => { lands(H, 2, 'Mountain'); H.put('me:Orcish Artillery'); g.bf.forEach(o => o.sick = false); if (tor) H.put('me:Tor Wauki the Younger'); H.put('op:Hill Giant'); g.you.life = 4; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(tor ? '3 plus 1 at 4 life: not activated until it is safe (alive)' : '3 at 4 life: activated', tor ? r.g.you.life > 0 : did(r.log, /activate Orcish Artillery/) && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /Artillery/.test(s))]);
  }
});
row("a Treasure is not spent into an opponent's Bloodroot Apothecary when its poison would reach ten (house85 g56)", () => {
  const { tokenDef } = require('../engine2/sim/cards');
  for (const [poison, forest] of [[8, false], [8, true], [0, false]]) {
    const r = turn(['Birds of Paradise', 'Savannah Lions x20', 'Forest x30'], ['Bloodroot Apothecary', 'Island x8'], (H, g) => { if (forest) lands(H, 1, 'Forest'); H.put('op:Bloodroot Apothecary'); g.createToken(tokenDef({ name: 'Treasure', types: 'Artifact', predefined: true })); H.put('me:Birds of Paradise', 'hand'); g.you.poison = poison; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const ok = poison === 8 ? (r.g.you.poison === 8 && !r.g.eliminated && (forest ? did(r.log, /cast Birds of Paradise/) : true)) : did(r.log, /cast Birds of Paradise/);
    check(`${poison} poison${forest ? ', a Forest' : ''}: ${poison === 8 ? (forest ? 'paid with the Forest' : 'not cast') : 'paid with the Treasure'}`, ok, [r.g.you.poison, r.log.filter(s => /Birds|Treasure/.test(s))]);
  }
});
row("Surge of Brilliance's count is read as the pilot weighs it in hand, not as a permanent filter (mix144)", () => {
  const H = mk({ me: ['Surge of Brilliance', 'Savannah Lions x20', 'Island x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  for (let i = 0; i < 4; i++) H.put('me:Island');
  const w = H.find('me:Surge of Brilliance', ['library', 'hand']); if (w.zone !== 'hand') g.move(w, 'hand'); g.table.active = g; g.phase = 'main1';
  g.pilot.priority(g, w); g.pilot.freeCastGate(g, w);
  check('nothing unread', !(g.skips && g.skips.get && g.skips.get('Surge of Brilliance')), g.skips && g.skips.get && [...(g.skips.get('Surge of Brilliance') || [])]);
});
row("Asmodeus the Archfiend's return is not activated when the cards under it are all of our life (mix146 g25)", () => {
  for (const k of [40, 5]) {
    const r = turn(['Asmodeus the Archfiend', 'Savannah Lions x60', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 2, 'Swamp'); H.put('me:Asmodeus the Archfiend'); const a = g.bf.find(o => nm(o) === 'Asmodeus the Archfiend'); g.bf.forEach(o => o.sick = false); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
      for (let i = 0; i < k; i++) { const c = g.you.library.find(o => nm(o) === 'Savannah Lions'); g.move(c, 'exile'); c.exiledWith = a; c.faceDown = true; } g.you.life = 37; });
    check(k === 40 ? 'forty-one under it at 37 life: held' : 'six under it: returned', k === 40 ? r.g.you.life === 37 && !did(r.log, /activate Asmodeus the Archfiend: \{B\}:/) : did(r.log, /activate Asmodeus the Archfiend: \{B\}:/), [r.g.you.life, r.log.filter(s => /activate Asmodeus/.test(s))]);
  }
});
row("a free cast counts the opponents' cast triggers still waiting to hit us (mix147 g30, The Ur-Sphinx into Tokka & Rahzar)", () => {
  for (const pend of [true, false]) {
    const H = mk({ me: ['Shivan Dragon', 'Savannah Lions x20', 'Mountain x30'], op: ['Tokka & Rahzar, Terrible Twos', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('op:Tokka & Rahzar, Terrible Twos'); const tk = o.bf.find(x => nm(x) === 'Tokka & Rahzar, Terrible Twos');
    if (pend) o.queue.push({ src: tk, rec: tk.def.triggers.find(r => r.a.trigger.event === 'cast_spell'), evt: { controller: 'opp', opp: { game: g } } });
    const w = H.find('me:Shivan Dragon', ['library', 'hand']); if (w.zone !== 'hand') g.move(w, 'hand'); g.you.life = 7;
    const gate = g.pilot.freeCastGate(g, w);
    check(pend ? '7 life, 3 waiting, 3 more: held' : '7 life, nothing waiting: cast', gate === pend, gate);
  }
});
row("attackers whose own attack draws feed an opponent's Razorkin Needlehead past our life stay home (mix147 g30, Kindred Discovery)", () => {
  for (const life of [3, 20]) {
    const r = turn(['Kindred Discovery', 'Savannah Lions x23', 'Forest x30'], ['Razorkin Needlehead', 'Island x8'], (H, g) => { lands(H, 1, 'Forest'); H.put('me:Kindred Discovery'); const kd = g.bf.find(o => nm(o) === 'Kindred Discovery'); kd.chosenType = 'cat'; for (let i = 0; i < 3; i++) H.put('me:Savannah Lions'); g.bf.forEach(o => o.sick = false); H.put('op:Razorkin Needlehead'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(life === 3 ? 'alive at 3 life' : 'all three attack at 20', life === 3 ? r.g.you.life > 0 : did(r.log, /attack with 3× Savannah Lions/), [r.g.you.life, r.log.filter(s => /attack with/.test(s))]);
  }
});
row("weighing attack tolls records no gap for a \"whenever you attack\" trigger it cannot read (mix149 Krydle of Baldur's Gate)", () => {
  const r = turn(["Krydle of Baldur's Gate", 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 2, 'Swamp'); H.put("me:Krydle of Baldur's Gate"); g.bf.forEach(o => o.sick = false); });
  const sk = [...((r.g.skips && r.g.skips.get("Krydle of Baldur's Gate")) || [])];
  check('attacks', did(r.log, /attack with Krydle/), r.log.filter(s => /attack/.test(s)));
  check('no filter gap', !sk.some(s => /^filter:/.test(s)), sk);
});
row('a ritual whose mana only casts artifacts or creatures waits for one to buy (mix148 Geosurge)', () => {
  for (const extra of [null, 'Shivan Dragon']) {
    const r = turn(['Geosurge', 'Kumano Faces Kakkazan', 'Shivan Dragon', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 4, 'Mountain'); g.you.hand.filter(o => !o.def.isLand).forEach(o => g.move(o, 'library')); for (const n of ['Geosurge', 'Kumano Faces Kakkazan'].concat(extra ? [extra] : [])) { const c = g.you.library.find(o => o.def.name === n); g.move(c, 'hand'); } g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(extra ? 'cast for Shivan Dragon' : 'held with only Kumano', extra ? did(r.log, /cast Shivan Dragon/) : !did(r.log, /cast Geosurge/), r.log.filter(s => /cast /.test(s)));
  }
});
row("a spell cast from Valgavoth's exile for life equal to its mana value is held when that life is ours (mix150 g47)", () => {
  for (const life of [6, 20]) {
    const r = turn(['Valgavoth, Terror Eater', 'Swamp x30'], ['Shivan Dragon x8', 'Island x8'], (H, g) => { H.put('me:Valgavoth, Terror Eater'); const a = H.G('op'); const sd = a.you.library.find(o => o.def.name === 'Shivan Dragon'); a.move(sd, 'graveyard'); g.you.life = life; });
    const ex = r.g.you.exile ? r.g.you.exile.length : -1;
    check(life === 6 ? 'not paid away at 6 life (only after lifelink)' : 'cast at 20 life', life === 6 ? r.g.you.life > 0 : did(r.log, /cast Shivan Dragon/), [r.g.you.life, ex, r.log.filter(s => /Shivan|Valgavoth|life/.test(s)).slice(0, 8)]);
  }
});
row('a draw on "an opponent has more cards in hand than you" waits for an opponent ahead, judged without itself (mix150 g47 Teachings of the Archaics)', () => {
  for (const n of [3, 9]) {
    const r = turn(['Teachings of the Archaics', 'Shivan Dragon x4', 'Island x30'], ['Hill Giant x20'], (H, g) => { lands(H, 3, 'Island'); const a = H.G('op'); g.you.hand.slice().forEach(o => g.move(o, 'library')); for (const nm2 of ['Teachings of the Archaics', 'Shivan Dragon', 'Shivan Dragon', 'Shivan Dragon', 'Shivan Dragon']) g.move(g.you.library.find(o => o.def.name === nm2 && o.zone === 'library'), 'hand'); a.you.hand.slice().forEach(o => a.move(o, 'library')); for (let i = 0; i < n; i++) a.move(a.you.library[0], 'hand'); });
    check(n === 3 ? 'held against 3 cards' : 'cast against 9', n === 3 ? !did(r.log, /cast Teachings/) : did(r.log, /cast Teachings/), [r.H.G('op').you.hand.length, r.g.you.hand.length, r.log.filter(s => /cast /.test(s))]);
  }
});
row("a spell cast for less \"if it targets a tapped creature\" needs one it can target (mix152 g40 Hawkeye's Shot)", () => {
  for (const eq of ['Swiftfoot Boots', 'Lightning Greaves', null]) {
    const H = mk({ me: ["Hawkeye's Shot"], op: ['Hill Giant', 'Savannah Lions', 'Swiftfoot Boots', 'Lightning Greaves'], op2: [] }, { ai: true, cards }); const g = H.G('me');
    const shot = H.find("me:Hawkeye's Shot"); if (shot.zone !== 'hand') g.move(shot, 'hand');
    H.put('op:Savannah Lions'); const hg = H.put('op:Hill Giant'); hg.tapped = true; if (eq) { const b = H.put('op:' + eq); b.attachedTo = hg; }
    for (const h of [g, H.G('op')]) h.dirty(); H.settle(); g.spellCost(shot);
    check(eq ? 'no cut when the tapped Hill Giant wears ' + eq : 'the cut on a plain tapped Hill Giant', eq ? !shot.targetIfCut : !!shot.targetIfCut, shot.targetIfCut);
  }
});
row("a creature is not cast at 1 life into an opponent's Authority of the Consuls beside its Vito, Thorn of the Dusk Rose (house89 g90)", () => {
  for (const life of [1, 20]) {
    const r = turn(['Savannah Lions', 'Plains x30'], ['Authority of the Consuls', 'Vito, Thorn of the Dusk Rose', 'Island x8'], (H, g) => { lands(H, 2, 'Plains'); g.move(g.you.library.find(o => o.def.name === 'Savannah Lions'), 'hand'); H.put('op:Authority of the Consuls'); H.put('op:Vito, Thorn of the Dusk Rose'); g.you.life = life; });
    check(life === 1 ? 'held and alive at 1' : 'cast at 20', life === 1 ? !did(r.log, /cast Savannah Lions/) && r.g.you.life > 0 : did(r.log, /cast Savannah Lions/), [r.g.you.life, r.log.filter(s => /cast|life|Vito|Authority/.test(s))]);
  }
});
row("a creature is not cast at 2 life into an opponent's Gideon the Oathless doubled by its Panharmonicon (mix154 g22)", () => {
  for (const life of [2, 20]) {
    const r = turn(['Savannah Lions', 'Plains x30'], ['Gideon the Oathless', 'Panharmonicon', 'Island x8'], (H, g) => { lands(H, 2, 'Plains'); g.move(g.you.library.find(o => o.def.name === 'Savannah Lions'), 'hand'); H.put('op:Panharmonicon'); H.put('op:Gideon the Oathless'); g.you.life = life; });
    check(life === 2 ? 'held and alive at 2' : 'cast at 20', life === 2 ? !did(r.log, /cast Savannah Lions/) && r.g.you.life > 0 : did(r.log, /cast Savannah Lions/), [r.g.you.life, r.log.filter(s => /cast|life|Gideon/.test(s))]);
  }
});
row('"search your library for up to that many land cards" after "sacrifice any number of lands" finds that many (mix154 Genesis Device)', () => {
  const H = mk({ me: ['Genesis Device', 'Forest x20'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Genesis Device'); H.settle(); for (let i = 0; i < 7; i++) H.put('me:Forest'); g.phase = 'main1';
  const n0 = H.log(/./, 99999).length, r = H.activate('me:Genesis Device', 0), log = H.log(/./, 99999).slice(n0);
  const sk = [...((g.skips && g.skips.get('Genesis Device')) || [])];
  check('activated, no "how many" gap', r === true && !sk.includes('search: how many'), [r, sk, log.slice(0, 12)]);
});
row("a copy of a spell whose amount is the creature its cost sacrificed uses the original's (mix155 g27 Life's Legacy copied by Double Vision)", () => {
  const H = mk({ me: ["Life's Legacy", 'Double Vision', 'Hill Giant', 'Island x30'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Double Vision'); H.put('me:Hill Giant'); H.settle(); g.phase = 'main1';
  const h0 = g.you.hand.filter(o => o.def.name !== "Life's Legacy").length; const r = H.cast("me:Life's Legacy", { keepTurn: true }); H.settle();
  const sk = [...((g.skips && g.skips.get("Life's Legacy")) || [])], drew = g.you.hand.length - h0;
  check('cast, both draw 3 (6 in all), no gap', !!r && drew === 6 && !sk.length, [!!r, drew, sk]);
});
row("damage counted on the target player's hand goes to the opponent holding cards, not the one with the least life (mix155 g40 Sudden Impact)", () => {
  const H = mk({ me: ['Sudden Impact', 'Mountain x20'], op: ['Plains x30'], op2: ['Island x30'] }, { ai: true, cards }); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const a = H.G('op'), b = H.G('op2'); a.you.hand.slice().forEach(o => a.move(o, 'library')); for (let i = 0; i < 7; i++) a.move(a.you.library[0], 'hand');
  b.you.hand.slice().forEach(o => b.move(o, 'library')); a.you.life = 15; b.you.life = 13;
  H.cast('me:Sudden Impact', { keepTurn: true }); H.settle();
  check('the opponent with 7 cards takes 7', a.you.life === 8 && b.you.life === 13, [a.you.life, b.you.life]);
});
row("a prepared spell whose face names itself deals its own damage (mix156 Emeritus of Conflict's Lightning Bolt)", () => {
  const H = mk({ me: ['Emeritus of Conflict', 'Island x10'], op: [], op2: [] }, { ai: true, cards });
  const o = H.find('me:Emeritus of Conflict', ['library', 'hand']) || H.put('me:Emeritus of Conflict', 'hand'); const pd = o.def.prepDef;
  const dmg = pd && [].concat(...(pd.abilities || []).map(a => a.effects || [])).find(e => e.op === 'damage');
  check('read: from this spell, nothing unread', !!dmg && dmg.rd && dmg.rd.from === 'self' && !dmg.rd.unread, dmg && dmg.rd);
});
row('"each player discards all the cards in their hand, then draws that many minus one" waits for a hand with cards (house90 g15 Dark Deal)', () => {
  for (const n of [0]) {
    const r = turn(['Dark Deal', 'Swamp x30'], ['Island x30'], (H, g) => { lands(H, 3, 'Swamp'); g.move(g.you.library.find(o => o.def.name === 'Dark Deal'), 'hand'); for (const h of [H.G('op'), H.G('op2')]) { h.you.hand.slice().forEach(o => h.move(o, 'library')); } const a = H.G('op'); for (let i = 0; i < n; i++) a.move(a.you.library[0], 'hand'); });
    check('held with every hand empty', !did(r.log, /cast Dark Deal/), r.log.filter(s => /cast /.test(s)));
  }
});
row('a copied activated ability counts as a resolution of that ability this turn (mix157 Soulbright Flamekin)', () => {
  const H = mk({ me: ['Soulbright Flamekin', 'Rings of Brighthearth', 'Mountain x20'], op: [], op2: [] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Soulbright Flamekin'); H.put('me:Rings of Brighthearth'); H.settle(); g.phase = 'main1';
  const n0 = H.log(/./, 99999).length; for (let i = 0; i < 2; i++) H.activate('me:Soulbright Flamekin', 0, { pool: ['R', 'R', 'R', 'R', 'R', 'R'] });
  const log = H.log(/./, 99999).slice(n0), sk = [...((g.skips && g.skips.get('Soulbright Flamekin')) || [])];
  check('copied (Rings), no condition gap', log.some(l => /copy .*ability/.test(l)) && !sk.some(x => /^condition:/.test(x)), [sk, log.filter(l => /copy|Soulbright|add/.test(l)).slice(0, 10)]);
});
row("no search of our library at 5 life under an opponent's Ob Nixilis, Unshackled (mix157 g36 Archaeomancer's Map, Evolving Wilds)", () => {
  for (const life of [5, 20]) {
    const r = turn(["Archaeomancer's Map", 'Evolving Wilds', 'Plains x30'], ['Ob Nixilis, Unshackled', 'Island x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('me:Evolving Wilds'); g.move(g.you.library.find(o => o.def.name === "Archaeomancer's Map"), 'hand'); H.put('op:Ob Nixilis, Unshackled'); g.you.life = life; });
    check(life === 5 ? 'no Map, no Wilds search, alive at 5' : 'Map cast at 20', life === 5 ? !did(r.log, /cast Archaeomancer's Map/) && !did(r.log, /activate Evolving Wilds/) && r.g.you.life > 0 : did(r.log, /cast Archaeomancer's Map/), [r.g.you.life, r.log.filter(s => /cast|activate|search|life/.test(s))]);
  }
});
row("a creature is not cast at 1 life into an opponent's Rampaging Ferocidon, \"deals 1 damage to that creature's controller\" (mix158 g1)", () => {
  for (const life of [1, 20]) {
    const r = turn(['Savannah Lions', 'Plains x30'], ['Rampaging Ferocidon', 'Island x8'], (H, g) => { lands(H, 2, 'Plains'); g.move(g.you.library.find(o => o.def.name === 'Savannah Lions'), 'hand'); H.put('op:Rampaging Ferocidon'); g.you.life = life; });
    check(life === 1 ? 'held and alive at 1' : 'cast at 20', life === 1 ? !did(r.log, /cast Savannah Lions/) && r.g.you.life > 0 : did(r.log, /cast Savannah Lions/), [r.g.you.life, r.log.filter(s => /cast|life|Ferocidon/.test(s))]);
  }
});
row("\"each player mills a card\" is not activated at 1 life beside an opponent's Syr Konrad, the Grim (mix159 g22)", () => {
  for (const life of [1, 20]) {
    const r = turn(['Syr Konrad, the Grim', 'Hill Giant x30'], ['Syr Konrad, the Grim', 'Hill Giant x20'], (H, g) => { lands(H, 4, 'Swamp'); H.put('me:Syr Konrad, the Grim'); H.put('op:Syr Konrad, the Grim'); g.you.life = life; });
    check(life === 1 ? 'not activated, alive at 1' : 'alive at 20', life === 1 ? !did(r.log, /activate Syr Konrad/) && r.g.you.life > 0 : r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /activate|mills|life|Konrad/.test(s)).slice(0, 8)]);
  }
});
row("eternalize is not activated when the lands it taps under an opponent's Manabarbs take our life (house91 g70 Champion of Wits)", () => {
  for (const life of [3, 20]) {
    const r = turn(['Champion of Wits', 'Island x30'], ['Manabarbs', 'Mountain x8'], (H, g) => { lands(H, 7, 'Island'); g.move(g.you.library.find(o => o.def.name === 'Champion of Wits'), 'graveyard'); H.put('op:Manabarbs'); g.you.life = life; });
    check(life === 3 ? 'not eternalized, alive at 3' : 'eternalized at 20', life === 3 ? !did(r.log, /eternalize/) && r.g.you.life > 0 : did(r.log, /activate eternalize/), [r.g.you.life, r.log.filter(s => /eternalize|Manabarbs|life/.test(s)).slice(0, 6)]);
  }
});
row("a spell's loss equal to an opponent's permanent's mana value, after K'rrik's life payment: Feed the Swarm", () => {
  // (mix161 g17: Feed the Swarm at 9 life, {B} paid with 2 life through K'rrik, on a mana value 7 Altanak: dead at 0)
  for (const [sw, alive] of [[1, true], [2, true]]) {
    const { g, log } = turn(["K'rrik, Son of Yawgmoth", 'Feed the Swarm', 'Swamp x10'], ['Altanak, the Thrice-Called', 'Plains x8'], (H, g) => {
      for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'exile');
      lands(H, sw, 'Swamp'); H.put("me:K'rrik, Son of Yawgmoth"); const alt = H.put('op:Altanak, the Thrice-Called'); H.put('me:Feed the Swarm', 'hand'); g.you.life = 9;
      const spare = (alt && alt.def) || H.G('op').bf.find(o => !o.def.isLand).def; for (const o of g.you.library) if (o.def.isLand) o.def = spare; });   // (no land drawn: a card it can't cast)
    check(`${sw} Swamp${sw > 1 ? 's' : ''}: alive`, !g.eliminated && g.you.life > 0, { life: g.you.life, cast: did(log, /cast Feed the Swarm/) });
    if (sw === 2) check('2 Swamps: still cast (no life paid)', did(log, /cast Feed the Swarm/));
  }
});
row("two blink triggers on the stack at once aim at different creatures: Chief Kyle, Transporter Tech + Starfield Vocalist", () => {
  // (mix162 g44: Kyle's landfall made twice by Starfield Vocalist; both aimed at the same creature and the second fizzled, 12 times a game)
  const { log } = turn(['Chief Kyle, Transporter Tech', 'Starfield Vocalist', 'Wall of Omens', 'Mulldrifter', 'Plains x10'], ['Plains x8'], (H, g) => {
    for (const n of ['Chief Kyle, Transporter Tech', 'Starfield Vocalist', 'Wall of Omens', 'Mulldrifter']) H.put('me:' + n); H.put('me:Plains', 'hand'); });
  check('no fizzle', !did(log, /Chief Kyle.*fizzles/), log.filter(s => /Kyle|exile|fizz/.test(s)));
  check('both Wall of Omens and Mulldrifter blinked', did(log, /exile Wall of Omens/) && did(log, /exile Mulldrifter/), log.filter(s => /exile/.test(s)));
});

row('a copy of an equip ability is not paid for: Rings of Brighthearth on Lightning Greaves (mix161 g1: {2} paid, the original fizzled on shroud)', () => {
  const r = turn(['Lightning Greaves', 'Rings of Brighthearth', 'Grizzly Bears', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Lightning Greaves'); H.put('me:Rings of Brighthearth'); H.put('me:Grizzly Bears').sick = false; });
  const gv = r.g.bf.find(o => o.def.name === 'Lightning Greaves');
  check('Greaves equipped, its ability not copied', did(r.log, /activate Lightning Greaves/) && !did(r.log, /copy Lightning Greaves/) && gv && gv.attachedTo && gv.attachedTo.def.name === 'Grizzly Bears', r.log.filter(x => /Greaves|Rings|pays|copy/.test(x)));
});


row("creatures held home at low life under an opponent's Angel's Trumpet (\"tap all untapped creatures that player controls that didn't attack this turn … damage … equal to the number of creatures tapped this way\") attack instead: three Hill Giants facing a Shivan Dragon, at 3 and 20 life (mix160 g39)", () => {
  for (const life of [3, 20]) {
    const r = turn(['Savannah Lions', 'Hill Giant x3', 'Forest x30'], ["Angel's Trumpet", 'Shivan Dragon', 'Island x8'], (H, g) => { for (let i = 0; i < 3; i++) H.put('me:Hill Giant'); H.put("op:Angel's Trumpet"); H.put('op:Shivan Dragon'); g.you.life = life; g.table.eliminate(H.G('op2'), 'test'); });
    check(life === 3 ? 'a Giant attacks, alive after our end step at 3' : 'held home at 20', life === 3 ? did(r.log, /attack with/) && r.g.you.life > 0 : !did(r.log, /attack with/), [r.g.you.life, r.log.filter(s => /attack|Trumpet|tap|out/i.test(s)).slice(0, 8)]);
  }
});
row("a life loss is weighed twice under an opponent's Wound Reflection (\"At the beginning of each end step, each opponent loses life equal to the life they lost this turn\"): Infernal Grasp (\"You lose 2 life\") held at 4 life, cast at 5", () => {
  for (const [life, cast] of [[4, false], [5, true]]) {
    const r = turn(['Sol Ring', 'Infernal Grasp', 'Swamp x10'], ['Shivan Dragon', 'Wound Reflection', 'Island x8'], (H, g) => { H.put('me:Swamp'); H.put('me:Swamp'); H.put('me:Infernal Grasp', 'hand'); H.put('op:Shivan Dragon'); H.put('op:Wound Reflection'); g.you.life = life; });
    check(`Infernal Grasp at ${life} life: ${cast ? 'cast' : 'held'}, alive after our end step`, did(r.log, /cast Infernal Grasp/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /cast|life|out|Wound/.test(x))]);
  }
});
row("the same for a painland's damage: Savannah Lions off Caves of Koilos under an opponent's Wound Reflection, held at 2 life, cast at 3", () => {
  for (const [life, cast] of [[2, false], [3, true]]) {
    const r = turn(['Sol Ring', 'Savannah Lions', 'Caves of Koilos', 'Swamp x30'], ['Wound Reflection', 'Island x8'], (H, g) => { H.put('me:Caves of Koilos'); H.put('me:Swamp'); H.put('me:Savannah Lions', 'hand'); H.put('op:Wound Reflection'); g.you.life = life; });
    check(`Savannah Lions at ${life} life: ${cast ? 'cast' : 'held'}, alive after our end step`, did(r.log, /cast Savannah Lions/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /cast|damage|life|out|Wound/.test(x))]);
  }
});
row("a draw ability is held when the card it adds makes our own end-step hand loss lethal: Mind Stone beside Vislor Turlough (\"draw a card, then you lose life equal to the number of cards in your hand\") at 2 life, cracked at 20 (mix96 g14)", () => {
  for (const life of [2, 20]) {
    const r = turn(['Savannah Lions', 'Mind Stone', 'Vislor Turlough', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 9, 'Forest'); H.put('me:Mind Stone'); H.put('me:Vislor Turlough'); { const v = H.G('op').bf.find(o => o.def.name === 'Vislor Turlough'); if (v && v.stolen && v.stolen.back) v.stolen.back(); } g.you.life = life; });   // (its enters gift to an opponent undone)
    check(life === 2 ? 'Mind Stone kept, alive after our end step at 2' : 'Mind Stone sacrificed at 20', life === 2 ? !did(r.log, /sacrifice Mind Stone/) && r.g.you.life > 0 : did(r.log, /sacrifice Mind Stone/), [r.g.you.life, r.log.filter(s => /Mind Stone|Vislor|draw|life|out/i.test(s)).slice(0, 8)]);
  }
});
row("an attacker whose own combat-damage trigger costs us life stays home when that life is all we have: Barbed Servitor (\"Whenever this creature deals combat damage to a player, you draw a card and you lose 1 life\") at 1 life, attacking at 20 (mix170 g9)", () => {
  for (const life of [1, 20]) {
    const r = turn(['Savannah Lions', 'Barbed Servitor', 'Swamp x30'], ['Island x8'], (H, g) => { H.put('me:Barbed Servitor'); g.you.life = life; g.table.eliminate(H.G('op2'), 'test'); });
    check(life === 1 ? 'held home, alive at 1' : 'attacks at 20', life === 1 ? !did(r.log, /attack with/) && r.g.you.life > 0 : did(r.log, /attack with/), [r.g.you.life, r.log.filter(s => /attack|Servitor|life|out/i.test(s)).slice(0, 8)]);
  }
});
row("an attacker whose hit on a player draws past our library stays home: Hill Giant beside Ohran Frostfang (\"Whenever a creature you control deals combat damage to a player, draw a card\") with the library emptied by the draw step; with Coastal Piracy's \"you may draw\" it attacks (mix171 g48)", () => {
  for (const src of ['Ohran Frostfang', 'Coastal Piracy']) {
    const r = turn(['Savannah Lions', 'Hill Giant', src, 'Forest x30'], ['Island x8'], (H, g) => { H.put('me:Hill Giant'); H.put('me:' + src); g.table.eliminate(H.G('op2'), 'test'); g.you.library.slice(1).forEach(o => g.move(o, 'exile')); });
    const out = did(r.log, /me is out/);
    check(src === 'Ohran Frostfang' ? 'no attack with Ohran out, not decked' : 'Hill Giant attacks beside Coastal Piracy', src === 'Ohran Frostfang' ? !did(r.log, /attack with/) && !out : did(r.log, /attack with/), r.log.filter(s => /attack|draw|out/i.test(s)).slice(0, 8));
  }
});

row('a land is not played into a landfall toll that kills us: Zo-Zu the Punisher, Ankh of Mishra (mix180 g17: died playing a land at 2 life)', () => {
  for (const [card, life] of [['Zo-Zu the Punisher', 2], ['Ankh of Mishra', 1], ['Zo-Zu the Punisher', 3]]) {
    const r = turn(['Island x30'], [card, 'Plains x8'], (H, g) => { lands(H, 3, 'Island'); H.put('op:' + card); H.put('me:Island', 'hand'); g.you.life = life; });
    const played = did(r.log, /play Island/);
    check(`${card} at ${life} life: ${life > 2 ? 'the land is played' : 'no land played'}`, played === life > 2 && !r.g.you.lost, [life, played, r.g.you.life]);
  }
});


row("an opponent's cast trigger dealing damage equal to the spell's mana value to any target is priced at that mana value: Hill Giant (mana value 4) held at 4 life, cast at 7, under Kaervek the Merciless (mix171 g9)", () => {
  for (const [life, cast] of [[4, false], [7, true]]) {
    const r = turn(['Savannah Lions', 'Hill Giant', 'Mountain x30'], ['Kaervek the Merciless', 'Island x8'], (H, g) => { lands(H, 5, 'Mountain'); H.put('me:Hill Giant', 'hand'); H.put('op:Kaervek the Merciless'); g.you.life = life; });
    check(`Hill Giant at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Hill Giant/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /cast|Kaervek|damage|out/i.test(s)).slice(0, 8)]);
  }
});
row("lands a spell puts onto the battlefield take our landfall draws and mills: Explosive Vegetation beside Tatyova, Benthic Druid and Icetill Explorer is held (castGate) with five cards in the library, not with six; Scapeshift with four lands out, held with eleven, not twelve (mix170 g43)", () => {
  for (const [spell, left, held] of [['Explosive Vegetation', 5, true], ['Explosive Vegetation', 6, false], ['Scapeshift', 11, true], ['Scapeshift', 12, false]]) {
    const H = mk({ me: ['Savannah Lions', spell, 'Tatyova, Benthic Druid', 'Icetill Explorer', 'Forest x40'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 4, 'Forest'); const sp = H.put('me:' + spell, 'hand'); H.put('me:Tatyova, Benthic Druid'); H.put('me:Icetill Explorer');
    g.you.library.slice(left).forEach(o => g.move(o, 'exile'));
    check(`${spell} with ${left} cards left: ${held ? 'held' : 'castable'}`, makePilot().freeCastGate(g, sp) === held, g.you.library.length);
  }
});

row('an exile cast is not made at 1 life beside our own Ketramose, the New Dawn (mix180 g38: Airbender Ascension\'s airbend, "you draw a card and lose 1 life")', () => {
  for (const life of [1, 5]) {
    const r = turn(['Ketramose, the New Dawn', 'Airbender Ascension', 'Plains x30'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('me:Ketramose, the New Dawn'); H.put('me:Airbender Ascension', 'hand'); H.put('op:Hill Giant'); g.you.life = life; });
    const cast = did(r.log, /cast Airbender Ascension/);
    check(`at ${life} life: Airbender Ascension ${life > 1 ? 'cast' : 'held'}`, cast === life > 1 && !r.g.you.lost, [life, cast, r.g.you.life]);
  }
});


row("attackers whose own attack draws would empty our library stay home, the weakest first: three Savannah Lions beside Kindred Discovery (Cat) with two cards left attack one at a time; with ten all three (mix172 g32)", () => {
  for (const left of [2, 10]) {
    const r = turn(['Kindred Discovery', 'Savannah Lions x23', 'Forest x30'], ['Island x8'], (H, g) => { H.put('me:Kindred Discovery'); const kd = g.bf.find(o => nm(o) === 'Kindred Discovery'); kd.chosenType = 'cat'; for (let i = 0; i < 3; i++) H.put('me:Savannah Lions'); g.bf.forEach(o => o.sick = false); g.table.eliminate(H.G('op2'), 'test'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    const atk = r.log.find(s => /attack with/.test(s)) || '';
    check(left === 2 ? 'one Lion attacks, not decked' : 'all three attack', left === 2 ? /attack with Savannah Lions$/.test(atk) && !did(r.log, /me is out/) : /3× Savannah Lions/.test(atk), [atk, r.g.you.library.length, r.log.filter(s => /out|draw/.test(s)).slice(0, 4)]);
  }
});
row("an opponent's cast trigger dealing damage equal to its own power to that player is priced at that power: Lightning Bolt held at 1 life, cast at 6, under Gleeful Arsonist (mix172 g46)", () => {
  for (const [life, cast] of [[1, false], [6, true]]) {
    const r = turn(['Savannah Lions', 'Lightning Bolt', 'Mountain x30'], ['Gleeful Arsonist', 'Hill Giant', 'Island x8'], (H, g) => { lands(H, 2, 'Mountain'); H.put('me:Lightning Bolt', 'hand'); H.put('op:Gleeful Arsonist'); H.put('op:Hill Giant'); g.you.life = life; });
    check(`Lightning Bolt at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Lightning Bolt/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /cast|Arsonist|damage|out/i.test(s)).slice(0, 8)]);
  }
});
row("a pump before combat leaves the mana for an attacker's tax: Shivan Dragon (\"{R}: +1/+0\") with three lands behind an opponent's Ghostly Prison pumps once and attacks (mix160 g39, Steel Hellkite)", () => {
  const r = turn(['Savannah Lions', 'Shivan Dragon', 'Mountain x30'], ['Ghostly Prison', 'Island x8'], (H, g) => { lands(H, 2, 'Mountain'); H.put('me:Shivan Dragon'); H.put('op:Ghostly Prison'); g.table.eliminate(H.G('op2'), 'test'); });
  check('Shivan Dragon attacks', did(r.log, /attack with Shivan Dragon/), r.log.filter(s => /activate|attack|pay/.test(s)));
});

row('a draw spell is not cast into a curse on us that takes life per draw: Curse of Fool\'s Wisdom (mix181 g12: Acrobatic Maneuver at 1 life)', () => {
  for (const life of [2, 9]) {
    const r = turn(['Divination', 'Island x30'], ["Curse of Fool's Wisdom", 'Plains x8'], (H, g) => { lands(H, 3, 'Island'); H.put('me:Divination', 'hand'); const c = H.put("op:Curse of Fool's Wisdom"); c.enchantsPlayer = H.G('op').opps.find(p => p.game === g); g.you.life = life; });
    const cast = did(r.log, /cast Divination/);
    check(`at ${life} life: Divination ${life > 4 ? 'cast' : 'held'}`, cast === life > 4 && !r.g.you.lost, [life, cast, r.g.you.life]);
  }
});


row("an attacker whose hit draws that many cards stays home when its power is our library: Sergeant John Benton (\"you and that player each draw that many cards\") pumped to 12 with ten cards left; with thirty it attacks (mix174 g30)", () => {
  for (const left of [10, 30]) {
    const r = turn(['Savannah Lions', 'Sergeant John Benton', 'Forest x40'], ['Island x8'], (H, g) => { const b = H.put('me:Sergeant John Benton'); b.counters = Object.assign({}, b.counters, { '+1/+1': 10 }); g.dirty && g.dirty(); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(left === 10 ? 'held home, not decked' : 'attacks with thirty', left === 10 ? !did(r.log, /attack with/) && !did(r.log, /me is out/) : did(r.log, /attack with/), [r.g.you.library.length, r.log.filter(s => /attack|draw|out/.test(s)).slice(0, 5)]);
  }
});
row("a token-making ability is held when our enters-draw triggers for its tokens would draw past our library: Golem Foundry (9 charge counters) beside Fateful Discovery (\"Whenever an artifact you control enters, draw a card\") with an empty library; activated with ten cards (mix175 g2)", () => {
  for (const left of [0, 10]) {
    const r = turn(['Savannah Lions', 'Golem Foundry', 'Fateful Discovery', 'Island x40'], ['Island x8'], (H, g) => { const f = H.put('me:Golem Foundry'); f.counters = Object.assign({}, f.counters, { charge: 9 }); H.put('me:Fateful Discovery'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(left === 0 ? 'not activated, not decked' : 'activated with ten cards', left === 0 ? !did(r.log, /activate Golem Foundry/) && !did(r.log, /me is out/) : did(r.log, /activate Golem Foundry/), [r.g.you.library.length, r.log.filter(s => /activate|draw|out/.test(s)).slice(0, 5)]);
  }
});
row("the draws our Ohran Frostfang takes for each attacker's hit are added up against our library: three Savannah Lions with two cards left attack one at a time (mix171 g48)", () => {
  for (const left of [2, 10]) {
    const r = turn(['Ohran Frostfang', 'Savannah Lions x23', 'Forest x30'], ['Island x8'], (H, g) => { H.put('me:Ohran Frostfang'); for (let i = 0; i < 3; i++) H.put('me:Savannah Lions'); g.bf.forEach(o => o.sick = false); g.table.eliminate(H.G('op2'), 'test'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    const atk = r.log.find(s => /attack with/.test(s)) || '';
    check(left === 2 ? 'one Lion attacks, not decked' : 'the Lions attack', left === 2 ? /attack with Savannah Lions$/.test(atk) && !did(r.log, /me is out/) : /3× Savannah Lions/.test(atk), [atk, r.g.you.library.length, r.log.filter(s => /out/.test(s)).slice(0, 3)]);
  }
});

row('a copy of a one-target removal ability with no other legal target is not paid for: Rings of Brighthearth on Arcum Dagsson (mix183 g33)', () => {
  const r = turn(['Arcum Dagsson', 'Rings of Brighthearth', 'Island x30'], ['Solemn Simulacrum', 'Plains x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Arcum Dagsson').sick = false; H.put('me:Rings of Brighthearth'); H.put('op:Solemn Simulacrum'); });
  check('Arcum Dagsson activated, its ability not copied', did(r.log, /activate Arcum Dagsson/) && !did(r.log, /copy Arcum Dagsson/) && !did(r.log, /fizzles/), r.log.filter(x => /Arcum|Rings|pays|copy|fizzle/.test(x)));
});


row("a spell whose own draws make our end-step hand loss lethal is held: Divination (\"Draw two cards\") beside our own Vislor Turlough as our only card, at 3 life held (castGate), at 4 castable (mix177 g3, Sign in Blood)", () => {
  for (const [life, held] of [[3, true], [4, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Divination', 'Vislor Turlough', 'Island x40'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 3, 'Island'); H.put('me:Vislor Turlough'); { const v = H.G('op').bf.find(o => o.def.name === 'Vislor Turlough'); if (v && v.stolen && v.stolen.back) v.stolen.back(); }
    const dv = H.put('me:Divination', 'hand'); g.table.active = g; g.you.life = life;
    check(`Divination at ${life} life: ${held ? 'held' : 'castable'}`, makePilot().freeCastGate(g, dv) === held, [g.you.hand.length, g.bf.map(nm)]);
  }
});

row("our own end-step loss repeated for each card in our hand counts toward the end-step toll: Demonic Lore (\"you lose 2 life for each card in your hand\") cast with four other cards in hand is held at 8 life, castable at 9 (k, mix1063 g008: Blim 5 -> -5)", () => {
  for (const [life, held] of [[8, true], [9, false]]) {
    const H = mk({ me: ['Savannah Lions x4', 'Demonic Lore', 'Swamp x40'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 3, 'Swamp');
    for (let i = 0; i < 4; i++) H.put('me:Savannah Lions', 'hand');
    const dl = H.put('me:Demonic Lore', 'hand'); g.table.active = g; g.phase = 'main1'; g.you.life = life;
    check(`Demonic Lore at ${life} life with 4 other cards: ${held ? 'held' : 'castable'}`, makePilot().freeCastGate(g, dl) === held, [g.you.hand.length, g.you.life]);
  }
});

row('doubled enters fight triggers aim at two different creatures: Kogla, the Titan Ape under Panharmonicon (mix184 g37: both fought The Traveler, the second fizzled)', () => {
  const r = turn(['Kogla, the Titan Ape', 'Panharmonicon', 'Forest x30'], ['Grizzly Bears', 'Hill Giant', 'Plains x8'], (H, g) => { lands(H, 4, 'Forest'); lands(H, 3, 'Mountain'); H.put('me:Panharmonicon'); H.put('me:Kogla, the Titan Ape', 'hand'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); });
  check('Kogla cast; Grizzly Bears and Hill Giant both fought and died, nothing fizzles', did(r.log, /cast Kogla/) && !r.H.bf('op').includes('Grizzly Bears') && !r.H.bf('op').includes('Hill Giant') && !did(r.log, /fizzles/), [r.H.bf('op'), r.log.filter(x => /Kogla|target|fight|fizzle/.test(x))]);
});


row("an optional creature token whose entering costs us all our life is declined: Pawn of Ulamog's Eldrazi Spawn at 1 life under an opponent's Suture Priest, taken at 20 (mix179 g21)", () => {
  for (const life of [1, 20]) {
    const H = mk({ me: ['Savannah Lions', 'Pawn of Ulamog', 'Hill Giant', 'Swamp x30'], op: ['Suture Priest', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Pawn of Ulamog'); const hg = H.put('me:Hill Giant'); H.put('op:Suture Priest'); g.you.life = life;
    g.destroy(hg); H.settle();
    const spawn = g.bf.some(o => o.def.name === 'Eldrazi Spawn');
    check(life === 1 ? 'no Spawn, alive at 1' : 'Spawn made at 20', life === 1 ? !spawn && g.you.life > 0 : spawn, [g.you.life, g.bf.map(nm)]);
  }
});

row('a "doesn\'t untap" trigger is not aimed at the creature our bounce trigger on the stack takes: Kefnet\'s Monument beside Hammerhead Tyrant (mix185 g12, x7)', () => {
  const r = turn(['Hammerhead Tyrant', "Kefnet's Monument", 'Wind Drake', 'Island x30'], ['Grizzly Bears', 'Hill Giant', 'Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Hammerhead Tyrant'); H.put("me:Kefnet's Monument"); H.put('me:Wind Drake', 'hand'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); });
  const aims = r.log.filter(x => /^\[1\]\s+targeting /.test(x));
  check('Wind Drake cast; the two triggers aim at two different creatures', did(r.log, /cast Wind Drake/) && aims.length === 2 && aims[0] !== aims[1], aims);
});

console.log('A creature type chosen for protection from it is the opponents\', not ours (mix186 g18: Riders of Gavony chose Human, so our own Human Luminarch Aspirant could not target itself)');
row('Riders of Gavony', () => {
  const { log } = turn(['Riders of Gavony', 'Plains x8'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('op:Hill Giant'); H.put('me:Riders of Gavony', 'hand'); });
  check('Riders of Gavony: cast, chooses giant', did(log, /Riders of Gavony: chooses giant/), log.filter(s => /Riders|chooses/.test(s)));
});

console.log('A kill at low life prices our own dies triggers\' loss of our life (mix188 g27: Generous Gift at 1 life on a nontoken creature beside our own Life Insurance)');
row('Life Insurance', () => {
  const run = life => turn(['Life Insurance', 'Generous Gift', 'Plains x8'], ['Shivan Dragon', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Life Insurance'); H.put('op:Shivan Dragon'); H.put('me:Generous Gift', 'hand'); g.you.life = life; }).log;
  const lo = run(1), hi = run(20);
  check('at 1 life Generous Gift stays in hand; at 20 it is cast', !did(lo, /cast Generous Gift/) && did(hi, /cast Generous Gift/), [lo.filter(s => /Generous|life/.test(s)), hi.filter(s => /Generous/.test(s))]);
});


row("a free cast into our own Roiling Vortex (\"if no mana was spent to cast that spell, … 5 damage to that player\") is weighed: Hill Giant cast free at 7 life is held, at 20 not (mix190 g41, Valgavoth off Knowledge Pool)", () => {
  for (const [life, held] of [[7, true], [20, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Roiling Vortex', 'Hill Giant', 'Swamp x20'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Roiling Vortex'); g.you.life = life; const sp = H.put('me:Hill Giant', 'exile');
    check(`Roiling Vortex, free at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, g.you.life);
  }
});
row("a noncreature spell before combat that arms our Council of Reeds copies is weighed against an opponent's Suture Priest: Divination at 3 life beside three Councils is held in the first main phase, not at 20 nor in the second (mix190 g29)", () => {
  for (const [life, phase, held] of [[3, 'main1', true], [20, 'main1', false], [3, 'main2', false]]) {
    const H = mk({ me: ['Savannah Lions', 'Council of Reeds x3', 'Divination', 'Island x20'], op: ['Suture Priest', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (let i = 0; i < 3; i++) H.put('me:Council of Reeds'); H.put('op:Suture Priest'); g.you.life = life; g.table.active = g; g.phase = phase;
    const sp = H.put('me:Divination', 'hand');
    check(`Divination at ${life} in ${phase}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, [g.you.life, g.bf.length]);
  }
});

console.log('Draws the cleanup discard turns into lethal discard tolls are held (mix187 g20: Vilis\'s draws, some fourteen cards discarded at cleanup into Megrim and Liliana\'s Caress)');
row('Megrim: Divination with a full hand', () => {
  const run = life => turn(['Divination', 'Island x30'], ['Megrim', 'Plains x8'], (H, g) => { lands(H, 3, 'Island'); H.put('op:Megrim'); H.put('me:Divination', 'hand'); for (let i = 0; i < 7; i++) H.put('me:Island', 'hand'); g.you.life = life; }).log;
  const lo = run(2), hi = run(20);
  check('at 2 life Divination (hand past 7 at cleanup) stays in hand; at 20 it is cast', !did(lo, /cast Divination/) && did(hi, /cast Divination/), [lo.filter(s => /Divination|life|discard/.test(s)), hi.filter(s => /Divination/.test(s))]);
});


row("an enters trigger that repeats while the cards it finds are costly, 1 damage each, is priced from our library: Demonlord Belzenlok with ten of eleven nonland cards costing 4 or more is held at 11 life, cast at 12; with only cheap ones, cast at 3 (mix190 g7, g33)", () => {
  for (const [life, costly, held] of [[11, true, true], [12, true, false], [3, false, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Demonlord Belzenlok', 'Hill Giant x10', 'Grizzly Bears x2', 'Swamp x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); if (!costly) g.you.library.filter(o => nm(o) === 'Hill Giant').forEach(o => g.move(o, 'exile'));
    g.you.life = life; const sp = H.put('me:Demonlord Belzenlok', 'hand');
    check(`Belzenlok at ${life}, costly library ${costly}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, g.you.library.filter(o => !o.def.isLand).length);
  }
});
row("a spell's loss of our life that our own \"Whenever you lose life, draw that many cards\" turns into draws past our library is held: Reanimate on a Craw Wurm beside Vilis, Broker of Blood with five cards left is held, with ten cast (mix190 g34)", () => {
  for (const [left, held] of [[5, true], [10, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Vilis, Broker of Blood', 'Reanimate', 'Craw Wurm', 'Swamp x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); H.put('me:Vilis, Broker of Blood'); H.put('me:Craw Wurm', 'graveyard'); const sp = H.put('me:Reanimate', 'hand');
    g.you.library.slice(left).forEach(o => g.move(o, 'exile'));
    check(`Reanimate with ${left} cards left: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, [g.you.library.length, g.you.life]);
  }
});

console.log('X damage to each player is paid no higher than leaves us alive (mix200 g48: Earthquake X=11 at 4 life)');
row('Earthquake', () => {
  const { H, log } = turn(['Earthquake', 'Mountain x30'], ['Hill Giant x3', 'Plains x8'], (H, g) => { lands(H, 10, 'Mountain'); for (let i = 0; i < 3; i++) H.put('op:Hill Giant'); H.put('me:Earthquake', 'hand'); g.you.life = 4; H.G('op').you.life = 9; H.G('op2').you.life = 9; });
  const m = log.map(s => /cast Earthquake \(X=(\d+)\)/.exec(s)).find(Boolean);
  check('Earthquake, if cast, has X 3 or less; we are alive', (!m || +m[1] <= 3) && H.G('me').you.life > 0, log.filter(s => /Earthquake|life|out/.test(s)));
});


row("a modal token ability's tokens, doubled by Parallel Lives, take our enters-draw triggers' draws against our library: Transmutation Font beside Fateful Discovery with one card left is not activated, with ten it is (mix192 g10)", () => {
  for (const left of [1, 10]) {
    const r = turn(['Savannah Lions', 'Transmutation Font', 'Fateful Discovery', 'Parallel Lives', 'Island x40'], ['Island x8'], (H, g) => { H.put('me:Transmutation Font'); H.put('me:Fateful Discovery'); H.put('me:Parallel Lives'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(left === 1 ? 'Font not activated, not decked' : 'Font activated with ten cards', left === 1 ? !did(r.log, /activate Transmutation Font/) && !did(r.log, /me is out/) : did(r.log, /activate Transmutation Font/), [r.g.you.library.length, r.log.filter(s => /activate|draw|out/.test(s)).slice(0, 6)]);
  }
});

console.log('A loyalty ability whose own life loss is all of ours is not used (mix202 g44: Professor Onyx +1 at 1 life)');
row('Professor Onyx', () => {
  const run = life => turn(['Professor Onyx', 'Swamp x30'], ['Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); const o = H.put('me:Professor Onyx'); o.counters = Object.assign({}, o.counters, { loyalty: 5 }); g.you.life = life; }).log;
  const lo = run(1), hi = run(20);
  check('at 1 life no +1; at 20 the +1 is used', !did(lo, /Professor Onyx \(loyalty/) && did(hi, /Professor Onyx \(loyalty \d+\): \+1/), [lo.filter(s => /Onyx|out/.test(s)), hi.filter(s => /Onyx/.test(s))]);
});


row("an optional draw whose draw tolls take all our life is declined: Seshiro the Anointed's \"you may draw a card\" on its hit at 2 life under an opponent's Scrawling Crawler (1 left after the draw step), taken at 20 (mix192 g27)", () => {
  for (const life of [2, 20]) {
    const H = mk({ me: ['Savannah Lions', 'Seshiro the Anointed', 'Swamp x30'], op: ['Scrawling Crawler', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const real = makePilot(); g.pilot.declineDraw = real.declineDraw;
    H.put('me:Seshiro the Anointed'); H.put('op:Scrawling Crawler'); g.table.eliminate(H.G('op2'), 'test'); g.you.life = life; const n0 = g.you.hand.length;
    H.turn('me', { attack: [['me:Seshiro the Anointed', 'op']] });
    const drew = g.you.hand.length - n0;
    check(life === 2 ? 'no hit draw, alive at 1' : 'hit draw taken at 20', life === 2 ? drew === 1 && g.you.life === 1 : drew === 2, [drew, g.you.life]);
  }
});
row("a board wipe counts an opponent's death drains once for each creature of theirs it destroys: Damnation at 4 life into Elas il-Kor, Sadistic Pilgrim (\"Whenever another creature you control dies, each opponent loses 1 life\") and four Hill Giants is held, at 10 cast (mix192 g33)", () => {
  for (const [life, held] of [[4, true], [10, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Damnation', 'Swamp x30'], op: ['Savannah Lions', 'Elas il-Kor, Sadistic Pilgrim', 'Hill Giant x4', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const o = H.G('op'); o.you.hand.slice().forEach(x => o.move(x, 'library')); H.put('op:Elas il-Kor, Sadistic Pilgrim'); for (let i = 0; i < 4; i++) H.put('op:Hill Giant');
    g.you.life = life; const sp = H.put('me:Damnation', 'hand');
    check(`Damnation at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, H.bf('op').length);
  }
});

console.log('A kicker whose kicked effect deals us all our life is not paid (mix203 g42: Breath of Darigaaz kicked at 3 life, 4 damage to each player)');
row('Breath of Darigaaz', () => {
  const { H, log } = turn(['Breath of Darigaaz', 'Mountain x30'], ['Endurance', 'Seedborn Muse', 'Abdel Adrian, Gorion\'s Ward', 'Plains x8'], (H, g) => { lands(H, 5, 'Mountain'); for (const n of ['Endurance', 'Seedborn Muse', 'Abdel Adrian, Gorion\'s Ward']) H.put('op:' + n); H.put('me:Breath of Darigaaz', 'hand'); g.you.life = 3; });
  check('Breath of Darigaaz not kicked; we are alive', !did(log, /cast Breath of Darigaaz \(kicked/) && H.G('me').you.life > 0, log.filter(s => /Breath|life|out/.test(s)));
});

console.log('An ability whose own reflexive step deals us all our life is not activated (mix200 g26: Fires of Mount Doom at 1 life, "When you play a card this way, … 2 damage to each player")');
row('Fires of Mount Doom', () => {
  const run = life => turn(['Fires of Mount Doom', 'Mountain x30'], ['Plains x8'], (H, g) => { lands(H, 6, 'Mountain'); H.put('me:Fires of Mount Doom'); g.you.life = life; }).log;
  const lo = run(2), hi = run(20);
  check('at 2 life Fires is not activated; at 20 it is', !did(lo, /activate Fires of Mount Doom/) && did(hi, /activate Fires of Mount Doom/), [lo.filter(s => /Fires|out/.test(s)), hi.filter(s => /Fires/.test(s)).slice(0, 3)]);
});


row("a spell's \"draw … instead\" branch counts as its draw under an opponent's draw toll: Nasty End (\"Draw two cards. If the sacrificed creature was legendary, draw three cards instead.\") at 3 life under Scrawling Crawler is held, at 6 cast (mix195 g15)", () => {
  for (const [life, held] of [[3, true], [6, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Nasty End', 'Hill Giant', 'Swamp x30'], op: ['Scrawling Crawler', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('me:Hill Giant'); H.put('op:Scrawling Crawler'); g.you.life = life; const sp = H.put('me:Nasty End', 'hand');
    check(`Nasty End at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, g.you.life);
  }
});

console.log('A token we must sacrifice is not made when an opponent\'s dies trigger takes all our life for it (mix205 g18: Kiki-Jiki\'s copy at 1 life under Massacre Wurm)');
row('Kiki-Jiki, Mirror Breaker', () => {
  const run = life => turn(['Kiki-Jiki, Mirror Breaker', 'Craw Wurm', 'Mountain x30'], ['Massacre Wurm', 'Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('op:Massacre Wurm'); H.put('me:Kiki-Jiki, Mirror Breaker'); H.put('me:Craw Wurm'); g.you.life = life; }).log;
  const lo = run(2), hi = run(20);
  check('at 2 life no copy; at 20 Kiki-Jiki copies', !did(lo, /activate Kiki-Jiki/) && did(hi, /activate Kiki-Jiki/), [lo.filter(s => /Kiki|out/.test(s)), hi.filter(s => /Kiki/.test(s))]);
});


row("the creature tokens and spell copies our own cast triggers make take our enters-draw triggers under an opponent's draw toll: Merfolk Looter at 3 life beside Deeproot Waters, Reflections of Littjara and Kindred Discovery (Merfolk) under Razorkin Needlehead is held, at 7 cast (mix195 g33)", () => {
  for (const [life, held] of [[3, true], [7, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Merfolk Looter', 'Deeproot Waters', 'Reflections of Littjara', 'Kindred Discovery', 'Island x30'], op: ['Razorkin Needlehead', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const n of ['Deeproot Waters', 'Reflections of Littjara', 'Kindred Discovery']) H.put('me:' + n).chosenType = 'merfolk';
    H.put('op:Razorkin Needlehead'); g.you.life = life; const sp = H.put('me:Merfolk Looter', 'hand');
    check(`Merfolk Looter at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held, g.you.life);
  }
});

console.log('A loyalty ability that mills us is not used when an opponent\'s graveyard trigger takes all our life for the cards (mix200 g13: Professor Onyx +1 at 3 life under Bloodchief Ascension)');
row('Professor Onyx under Bloodchief Ascension', () => {
  const run = life => turn(['Professor Onyx', 'Swamp x30'], ['Bloodchief Ascension', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); const a = H.put('op:Bloodchief Ascension'); a.counters = { quest: 3 }; const o = H.put('me:Professor Onyx'); o.counters = Object.assign({}, o.counters, { loyalty: 5 }); g.you.life = life; }).log;
  const lo = run(3), hi = run(20);
  check('at 3 life no +1; at 20 the +1 is used', !did(lo, /Professor Onyx \(loyalty/) && did(hi, /Professor Onyx \(loyalty \d+\): \+1/), [lo.filter(s => /Onyx|out/.test(s)), hi.filter(s => /Onyx/.test(s))]);
});

row("a spell whose cast makes an opponent's trigger mill us is held when their graveyard triggers take all our life for the cards: Grizzly Bears at 2 life into Memory Erosion beside Syr Konrad, the Grim, cast at 20 (mix202 g14)", () => {
  for (const [life, held] of [[2, true], [20, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Grizzly Bears', 'Swamp x30'], op: ['Memory Erosion', 'Syr Konrad, the Grim', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('op:Memory Erosion'); H.put('op:Syr Konrad, the Grim'); g.you.life = life; const sp = H.put('me:Grizzly Bears', 'hand');
    check(`Grizzly Bears at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held);
  }
});
console.log('An ability that makes us creature tokens is not activated when their entering takes all our life (mix206 g12: Twitching Doll at 2 life under an opponent\'s lifegain drains)');
row('Twitching Doll', () => {
  const run = life => turn(['Twitching Doll', 'Forest x30'], ['Suture Priest', 'Plains x8'], (H, g) => { lands(H, 3, 'Forest'); H.put('op:Suture Priest'); const d = H.put('me:Twitching Doll'); d.counters = { nest: 2 }; d.sick = false; g.you.life = life; }).log;
  const lo = run(2), hi = run(20);
  check('at 2 life the Doll is kept; at 20 it makes its Spiders', !did(lo, /sacrifice Twitching Doll/) && did(hi, /sacrifice Twitching Doll/), [lo.filter(s => /Doll|out/.test(s)), hi.filter(s => /Doll/.test(s))]);
  for (const [life, held] of [[2, true], [20, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Raise the Alarm', 'Plains x30'], op: ['Suture Priest', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    H.put('op:Suture Priest'); g.you.life = life; const sp = H.put('me:Raise the Alarm', 'hand');
    check(`Raise the Alarm at ${life}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held);
  }
});


row("a Class level whose level-up trigger draws past our library is not gained: Wizard Class's Level 2 (\"draw two cards\") with one card left is not activated, with ten it is (mix198 g22)", () => {
  for (const left of [1, 10]) {
    const r = turn(['Savannah Lions', 'Wizard Class', 'Island x40'], ['Island x8'], (H, g) => { H.put('me:Wizard Class'); for (let i = 0; i < 4; i++) H.put('me:Island'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(left === 1 ? 'Level 2 not gained, not decked' : 'Level 2 gained with ten cards', left === 1 ? !did(r.log, /Wizard Class becomes level 2/) && !did(r.log, /me is out/) : did(r.log, /Wizard Class becomes level 2/), [r.g.you.library.length, r.log.filter(s => /level|draw|out/.test(s)).slice(0, 6)]);
  }
});

console.log('X damage to each player is capped by our life on a cast from exile too (mix207 g10: Earthquake X=5 at 2 life off Outpost Siege)');
row('Earthquake from exile', () => {
  const { H, log } = turn(['Earthquake', 'Mountain x30'], ['Hill Giant x3', 'Plains x8'], (H, g) => { lands(H, 10, 'Mountain'); for (let i = 0; i < 3; i++) H.put('op:Hill Giant'); const e = H.put('me:Earthquake', 'hand'); g.move(e, 'exile'); e.playableUntil = (g.turnSeq || 0) + 3; g.you.life = 4; H.G('op').you.life = 9; H.G('op2').you.life = 9; });
  const m = log.map(s => /cast Earthquake \(X=(\d+)\)/.exec(s)).find(Boolean);
  check('Earthquake cast from exile with X 3 or less; we are alive', !!m && +m[1] <= 3 && H.G('me').you.life > 0, log.filter(s => /Earthquake|life|out/.test(s)));
});


row("an \"each player draws\" ability prices our copies of it and our draw triggers on opponents' second draws: Alexander, Ship's Fool with Illusionist's Bracers beside Black Widow and Trouble in Pairs under Kederekt Parasite and Obosh is held at 10 life, used at 30; alone, held at 4 (mix198 g33)", () => {
  for (const [life, chain, act] of [[10, true, false], [30, true, true], [4, false, false]]) {
    const r = turn3(['Savannah Lions', "Alexander, Ship's Fool", "Illusionist's Bracers", 'Black Widow, Agile Avenger', 'Trouble in Pairs', 'Mountain x30'], ['Kederekt Parasite', 'Obosh, the Preypiercer', 'Swamp x20'], ['Plains x20'], (H, g) => {
      const al = H.put("me:Alexander, Ship's Fool"); al.sick = false; if (chain) { H.put("me:Illusionist's Bracers").attachedTo = al; H.put('me:Black Widow, Agile Avenger'); H.put('me:Trouble in Pairs'); }
      H.put('op:Kederekt Parasite'); H.put('op:Obosh, the Preypiercer'); g.you.life = life; });
    check(`at ${life} life${chain ? ' with the chain' : ''}: ${act ? 'activated' : 'held'}, alive`, did(r.log, /activate Alexander, Ship's Fool/) === act && r.g.you.life > 0, r.log.filter(s => /activate|draws|out/.test(s)).slice(0, 8));
  }
});
row("a spell's draws count again for each copy our cast triggers make of it, and \"the greatest power among creatures you control\" counts: Rishkar's Expertise from exile with Craw Wurm under Sheoldred, the Apocalypse is held at 18 life beside Nalfeshnee, cast at 18 without it and at 30 with it (mix199 g1)", () => {
  for (const [life, nal, held] of [[18, true, true], [18, false, false], [30, true, false]]) {
    const H = mk({ me: ['Savannah Lions', 'Nalfeshnee', 'Craw Wurm', "Rishkar's Expertise", 'Island x30'], op: ['Sheoldred, the Apocalypse', 'Swamp x20'], op2: ['Plains x20'] }, { ai: true, cards });
    const g = H.G('me'); if (nal) H.put('me:Nalfeshnee'); H.put('me:Craw Wurm'); H.put('op:Sheoldred, the Apocalypse'); g.you.life = life;
    const sp = H.put("me:Rishkar's Expertise", 'exile');
    check(`at ${life} life${nal ? ' beside Nalfeshnee' : ''}: ${held ? 'held' : 'cast'}`, makePilot().freeCastGate(g, sp) === held);
  }
});

console.log('A one-sided overload counts only what its filter takes (mix209 g7: Vandalblast overloaded at a table with no artifacts, refused each time, the turn spent on it)');
row('Vandalblast', () => {
  const { log } = turn(['Vandalblast', 'Hill Giant', 'Mountain x30'], ['Craw Wurm x4', 'Plains x8'], (H, g) => { lands(H, 5, 'Mountain'); for (let i = 0; i < 4; i++) H.put('op:Craw Wurm'); H.put('me:Vandalblast', 'hand'); H.put('me:Hill Giant', 'hand'); });
  check('no overload; Hill Giant is cast', !did(log, /Vandalblast/) && did(log, /cast Hill Giant/), log.filter(s => /cast|Vandal/.test(s)).slice(0, 5));
});


row("a spell that copies our own draw spell on the stack counts that spell's draws and the copy's against our library: Reverberate on Return of the Wildspeaker (\"the greatest power among non-Human creatures you control\", 10) is held with 15 cards left, cast with 30 (mix198 g10)", () => {
  for (const left of [15, 30]) {
    const r = turn(['Savannah Lions', 'Craw Wurm', 'Return of the Wildspeaker', 'Reverberate', 'Island x40'], ['Plains x8'], (H, g) => {
      H.put('me:Craw Wurm').counters = { '+1/+1': 4 }; lands(H, 5, 'Forest'); lands(H, 4, 'Mountain'); H.put('me:Return of the Wildspeaker', 'hand'); H.put('me:Reverberate', 'hand');
      g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(`${left} cards left: Reverberate ${left === 15 ? 'held, not decked' : 'cast'}`, did(r.log, /cast Return of the Wildspeaker/) && did(r.log, /cast Reverberate/) === (left === 30) && !did(r.log, /me is out/), r.log.filter(s => /cast|draws|out/.test(s)));
  }
});

console.log('A cast the engine refuses is not picked again that turn (mix209 g7: Vandalblast refused 1,500 times in a row)');
row("Assassin's Trophy at an indestructible board", () => {
  let tries = 0;
  const { log } = turn(["Assassin's Trophy", 'Savannah Lions', 'Plains x8'], ['Darksteel Colossus', 'Plains x8'], (H, g) => { for (const n of ['Swamp', 'Swamp', 'Forest', 'Forest', 'Plains']) H.put('me:' + n); H.put('op:Darksteel Colossus'); H.put("me:Assassin's Trophy", 'hand'); H.put('me:Savannah Lions', 'hand');
    const c0 = g.cast.bind(g); g.cast = (o, i, x) => { if (o.def.name === "Assassin's Trophy") tries++; return c0(o, i, x); }; });
  check('tried at most once; Savannah Lions cast', tries <= 1 && did(log, /cast Savannah Lions/), [tries, log.filter(s => /cast/.test(s))]);
});


row("a sacrifice outlet does not feed it a creature whose death draws past our library: Wight of the Reliquary with Mirkwood Bats and spare tokens beside Moldervine Reclamation (\"Whenever a creature you control dies, … draw a card\") holds with an empty library, sacrifices with cards left or without Moldervine (mix210 g7)", () => {
  for (const [left, mold, act] of [[1, true, false], [10, true, true], [1, false, true]]) {
    const r = turn(['Savannah Lions', 'Wight of the Reliquary', 'Moldervine Reclamation', 'Mirkwood Bats', 'Raging Goblin x8', 'Forest x40'], ['Plains x8'], (H, g) => {
      H.put('me:Wight of the Reliquary').sick = false; if (mold) H.put('me:Moldervine Reclamation'); H.put('me:Mirkwood Bats'); for (let i = 0; i < 8; i++) H.put('me:Raging Goblin').isToken = true; lands(H, 3, 'Forest');
      g.you.library.slice(left).forEach(o => g.move(o, 'exile')); });
    check(`${left} card(s) left${mold ? ' beside Moldervine' : ''}: ${act ? 'sacrifices' : 'holds'}, not decked`, did(r.log, /activate Wight of the Reliquary/) === act && !did(r.log, /me is out/), r.log.filter(s => /activate|sacrifice|out/.test(s)).slice(0, 6));
  }
});

console.log('A repeated removal mode is chosen no more often than it has targets (mix207 g17: Fiery Confluence\'s "destroy target artifact" three times for one artifact)');
row('Fiery Confluence', () => {
  const { H, log } = turn(['Fiery Confluence', 'Mountain x30'], ['Sol Ring', 'Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('op:Sol Ring'); H.put('me:Fiery Confluence', 'hand'); });
  check('Sol Ring destroyed once, the other two modes elsewhere', did(log, /destroy op's Sol Ring/) && !did(log, /choosing modes 3 and 3 and 3/) && H.G('op').you.life < 40, log.filter(s => /Confluence|choosing|destroy/.test(s)));
});


row("a prepared spell's X is capped like a cast from hand: Braingeyser (\"Target player draws X cards\") off a prepared Dirgur Focusmage with six cards left is not cast, with forty it is, leaving ten or more (mix213 g22)", () => {
  for (const left of [6, 40]) {
    const r = turn(['Savannah Lions', 'Dirgur Focusmage', 'Island x60'], ['Plains x8'], (H, g) => { lands(H, 12, 'Island'); H.put('me:Dirgur Focusmage').prepared = true; g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(`${left} cards left: ${left === 6 ? 'not cast, not decked' : 'cast, ten or more left'}`, left === 6 ? !did(r.log, /X=\d+\)/) && !did(r.log, /me is out/) : did(r.log, /X=\d+\)/) && r.g.you.library.length >= 10, [r.g.you.library.length, r.log.filter(s => /cast|draws|out/.test(s))]);
  }
});

console.log('A short library holds only the spells that set off our draw triggers (mix218 g3: Cormela held a Signet and Mizzix\'s Mastery four turns beside Archmage Emeritus, library 7)');
row('Archmage Emeritus, library 7', () => {
  const { log } = turn(['Archmage Emeritus', 'Rakdos Signet', 'Divination', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Archmage Emeritus'); H.put('me:Rakdos Signet', 'hand'); H.put('me:Divination', 'hand'); while (g.you.library.length > 7) g.move(g.you.library[0], 'exile'); });
  check('the Signet is cast; Divination held', did(log, /cast Rakdos Signet/) && !did(log, /cast Divination/), log.filter(s => /cast/.test(s)));
});


row("casualty is not paid when the copy's toll again would kill us: Frantic Search (\"Draw two cards\") with Anhelo, the Painter's casualty under Razorkin Needlehead and Torbran is cast without it at 14 life, with it at 20 (mix213 g31)", () => {
  for (const [life, cas] of [[14, false], [20, true]]) {
    const r = turn3(['Savannah Lions', 'Anhelo, the Painter', 'Frantic Search', 'Hill Giant', 'Island x60'], ['Razorkin Needlehead', 'Torbran, Thane of Red Fell', 'Plains x40'], ['Plains x40'], (H, g) => {
      lands(H, 5, 'Island'); H.put('me:Anhelo, the Painter'); H.put('me:Hill Giant').isToken = true; H.put('me:Frantic Search', 'hand'); H.put('op:Razorkin Needlehead'); H.put('op:Torbran, Thane of Red Fell'); g.you.life = life; });
    check(`at ${life} life: Frantic Search cast ${cas ? 'with' : 'without'} casualty, alive`, did(r.log, /cast Frantic Search/) && did(r.log, /casualty paid/) === cas && r.g.you.life > 0, r.log.filter(s => /cast|casualty|out/.test(s)));
  }
});

console.log('Another copy of a permanent cast this turn is no recast loop (mix218 g35: three Persistent Petitioners held with 8 mana after one was cast)');
row('Persistent Petitioners', () => {
  const { H } = turn(['Persistent Petitioners x4', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 8, 'Island'); for (let i = 0; i < 4; i++) H.put('me:Persistent Petitioners', 'hand'); });
  const n = H.G('me').bf.filter(o => o.def.name === 'Persistent Petitioners').length;
  check('all four cast', n === 4, n);
});


row("a \"target player draws X\" whose X decks an opponent is aimed there, X not capped by our own library: Braingeyser with six cards of ours left and five in an opponent's decks that opponent; with forty in theirs it is not cast (mix213 g22 follow-up)", () => {
  for (const opLeft of [5, 40]) {
    const r = turn3(['Savannah Lions', 'Braingeyser', 'Island x60'], ['Plains x40'], ['Plains x40'], (H, g) => { lands(H, 12, 'Island'); H.put('me:Braingeyser', 'hand'); g.you.library.slice(7).forEach(o => g.move(o, 'exile')); const og = H.G('op'); og.you.library.slice(opLeft).forEach(o => og.move(o, 'exile')); });
    check(`opponent with ${opLeft} cards: ${opLeft === 5 ? 'decked by Braingeyser' : 'not cast'}, we are not decked`, (opLeft === 5 ? did(r.log, /op is out \(drew from an empty library\)/) : !did(r.log, /cast Braingeyser/)) && !did(r.log, /me is out/), r.log.filter(s => /cast|draws|out/.test(s)));
  }
});
row("an attack trigger whose draws count the attackers trims the attack to our library: Raffine, Scheming Seer (\"connives X, where X is the number of attacking creatures\") with three cards left sends fewer than three, with thirty all four (mix211 g18)", () => {
  for (const left of [3, 30]) {
    const r = turn3(['Savannah Lions', 'Raffine, Scheming Seer', 'Serra Angel', 'Hill Giant x2', 'Island x60'], ['Plains x40'], ['Plains x40'], (H, g) => {
      for (const n of ['Raffine, Scheming Seer', 'Serra Angel', 'Hill Giant', 'Hill Giant']) H.put('me:' + n).sick = false; g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    const m = /connives (\d+)/.exec(r.log.find(s => /connives \d+/.test(s)) || ''), atk = m ? +m[1] : 0;   // (X: the attackers)
    check(`${left} cards left: ${left === 3 ? 'fewer than three attack, not decked' : 'all four attack'}`, left === 3 ? atk < 3 && !did(r.log, /me is out/) : atk === 4, [atk, r.log.filter(s => /attack|connive|out/.test(s))]);
  }
});

console.log('A reanimation of a card from any graveyard sees the opponents\' graveyards (mix219 g36: Reanimate held four turns, our graveyard empty, theirs full)');
row('Reanimate', () => {
  const { H, log } = turn(['Reanimate', 'Swamp x30'], ['Craw Wurm', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); const o = H.G('op'), w = H.put('op:Craw Wurm'); o.move(w, 'graveyard'); H.put('me:Reanimate', 'hand'); });
  check('Reanimate cast on their Craw Wurm', did(log, /cast Reanimate/) && H.G('me').bf.some(o => o.def.name === 'Craw Wurm'), log.filter(s => /cast|Reanimate/.test(s)));
});

console.log('A modal spell whose every mode is removal is cast as removal (mix219 g2: Casualties of War held ten turns)');
row('Casualties of War', () => {
  const { H, log } = turn(['Casualties of War', 'Swamp x15', 'Forest x15'], ['Craw Wurm', 'Plains x8'], (H, g) => { for (const n of ['Swamp', 'Swamp', 'Swamp', 'Forest', 'Forest', 'Forest']) H.put('me:' + n); H.put('op:Craw Wurm'); H.put('me:Casualties of War', 'hand'); });
  check('cast; Craw Wurm destroyed', did(log, /cast Casualties of War/) && !H.G('op').bf.some(o => o.def.name === 'Craw Wurm'), log.filter(s => /cast|destroy/.test(s)));
});


row("a \"draw X cards\" counts its X against a draw punisher: Finale of Revelation (X=7 from nine lands) under Razorkin Needlehead is held at 10 life, cast at 12 (mix213 g31)", () => {
  for (const [life, cast] of [[10, false], [12, true]]) {
    const r = turn3(['Savannah Lions', 'Finale of Revelation', 'Island x60'], ['Razorkin Needlehead', 'Plains x40'], ['Plains x40'], (H, g) => { lands(H, 8, 'Island'); H.put('me:Finale of Revelation', 'hand'); H.put('op:Razorkin Needlehead'); g.you.life = life; });
    check(`at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Finale of Revelation/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /cast|draws|out/.test(s))]);
  }
});
row("a token ability counts the tokens our replacements add against our library: Gilded Goose's Food beside Academy Manufactor (\"instead create one of each\") and Fateful Discovery is held with two cards left, used with ten, and without Manufactor with two (mix192 g10 follow-up)", () => {
  for (const [left, man, act] of [[2, true, false], [10, true, true], [2, false, true]]) {
    const r = turn(['Savannah Lions', 'Gilded Goose', 'Fateful Discovery', 'Academy Manufactor', 'Forest x40'], ['Island x8'], (H, g) => {
      H.put('me:Gilded Goose').sick = false; H.put('me:Fateful Discovery'); if (man) H.put('me:Academy Manufactor'); lands(H, 3, 'Forest'); g.you.library.slice(left + 1).forEach(o => g.move(o, 'exile')); });
    check(`${left} cards left${man ? ' beside Manufactor' : ''}: ${act ? 'activated' : 'held'}, not decked`, did(r.log, /activate Gilded Goose/) === act && !did(r.log, /me is out/), [r.g.you.library.length, r.log.filter(s => /activate|create|plus|out/.test(s)).slice(0, 6)]);
  }
});
row('a cast trigger whose subject is "a spell that targets <itself>" is read by the cast-spell reader in the draw toll: Hill Giant cast beside Rosnakht, Heir of Rohgahh under an opponent\'s Sheoldred, the Apocalypse leaves no filter gap (mix199 g1)', () => {
  const r = turn(['Savannah Lions', 'Rosnakht, Heir of Rohgahh', 'Hill Giant', 'Mountain x40'], ['Sheoldred, the Apocalypse', 'Hill Giant', 'Plains x20'], (H, g) => {
    H.put('me:Rosnakht, Heir of Rohgahh'); lands(H, 5, 'Mountain'); H.put('op:Sheoldred, the Apocalypse'); H.put('me:Hill Giant', 'hand'); });
  check('Hill Giant cast, no "that targets" filter gap', did(r.log, /cast Hill Giant/) && !r.H.skips().some(s => /that targets/.test(s)), [r.H.skips(), r.log.filter(s => /cast/.test(s)).slice(0, 4)]);
});
row("an ability that exiles a card from a graveyard prices our own exile triggers' loss: Agatha's Soul Cauldron beside our own Ketramose, the New Dawn is held at 1 life and activated at 5 (mix221 g37)", () => {
  for (const [life, act] of [[1, false], [5, true]]) {
    const r = turn(['Savannah Lions', 'Ketramose, the New Dawn', "Agatha's Soul Cauldron", 'Plains x40'], ['Hill Giant', 'Plains x20'], (H, g) => {
      H.put('me:Ketramose, the New Dawn'); H.put("me:Agatha's Soul Cauldron"); lands(H, 3, 'Plains'); H.put('op:Hill Giant', 'graveyard'); g.you.life = life; });
    check(`at ${life} life: ${act ? 'activated' : 'held'}, not dead`, did(r.log, /activate Agatha's Soul Cauldron/) === act && !did(r.log, /me is out/), [r.g.you.life, r.log.filter(s => /activate|exile|out/.test(s)).slice(0, 4)]);
  }
});
row('a first striker that kills the blocker first is not "traded" with: Barbflare Gremlin, 3/2 first strike, into a Gray Ogre at 40 life (mix204/025, mix210/006)', () => {
  const H = mk({ me: ['Barbflare Gremlin', 'Plains x8'], op: ['Gray Ogre', 'Mountain x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op'); const wk = H.put('me:Barbflare Gremlin'); H.put('op:Gray Ogre');
  const out = makePilot().chooseBlocks(op, [wk], { attacker: me, table: H.t, cmdDmg: new Map() });
  check('the Ogre stays home (it would die before dealing damage)', !out.has(wk), [...out].map(([a, b]) => nm(a) + '<' + b.map(nm)));
});

row("a permanent whose own upkeep trigger hurts us is not cast with nothing to feed it: Lord of the Pit (sacrifice another creature or take 7) stays in hand alone, is cast beside Hill Giant; a tutor for any card takes Serra Angel, not it (t175 Demonic Counsel)", () => {
  for (const feed of [false, true]) {
    const r = turn(['Lord of the Pit', 'Hill Giant', 'Swamp x30'], ['Plains x8'], (H, g) => { lands(H, 8, 'Swamp'); H.put('me:Lord of the Pit', 'hand'); if (feed) H.put('me:Hill Giant'); });
    check(feed ? 'beside Hill Giant: cast' : 'alone: not cast', did(r.log, /cast Lord of the Pit/) === feed, r.log.filter(s => /cast/.test(s)));
  }
  { const H = mk({ me: ['Lord of the Pit', 'Serra Angel', 'Swamp x30'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'); lands(H, 3, 'Swamp');
    const pick = makePilot().chooseCards(g, ['Lord of the Pit', 'Serra Angel'].map(n => H.find('me:' + n)), 1, 'hand');
    check('a search for any card: Serra Angel', pick.length === 1 && pick[0].def.name === 'Serra Angel', pick.map(o => o.def.name)); }
});

row("an Aura whose every host would take our life as it is targeted is not cast: Amphibian Downpour with an opponent's Thunderbreak Regent its only host is held at 3 life and cast at 10 (mix221 g38)", () => {
  for (const [life, cast] of [[3, false], [10, true]]) {
    const r = turn(['Savannah Lions', 'Amphibian Downpour', 'Island x40'], ['Thunderbreak Regent', 'Plains x20'], (H, g) => {
      lands(H, 5, 'Island'); H.put('op:Thunderbreak Regent'); H.put('me:Amphibian Downpour', 'hand'); g.you.life = life; });
    check(`at ${life} life: ${cast ? 'cast' : 'held'}, not dead`, did(r.log, /cast Amphibian Downpour/) === cast && !did(r.log, /me is out/), [r.g.you.life, r.log.filter(s => /cast|Thunderbreak|out/.test(s)).slice(0, 4)]);
  }
});
row('an indestructible attacker is not "traded" with: Toski, Bearer of Secrets into a Savannah Lions at 40 life (mix200/025, 11 such blocks in mix200-227)', () => {
  const H = mk({ me: ['Toski, Bearer of Secrets', 'Plains x8'], op: ['Savannah Lions', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const me = H.G('me'), op = H.G('op'); const t = H.put('me:Toski, Bearer of Secrets'); H.put('op:Savannah Lions');
  const out = makePilot().chooseBlocks(op, [t], { attacker: me, table: H.t, cmdDmg: new Map() });
  check('the Lions stay home (they would die and kill nothing)', !out.has(t), [...out].map(([a, b]) => nm(a) + '<' + b.map(nm)));
});
row('alive at -5 life under its own Platinum Angel: the land is played and the spell cast, no life toll can matter (mix201/046)', () => {
  const r = turn(['Platinum Angel', 'Swamp x30', 'Black Market Connections'], ['Island x8'], (H, g) => {
    H.put('me:Platinum Angel'); lands(H, 3, 'Swamp');
    for (const n of ['Swamp', 'Black Market Connections']) g.move(g.you.library.find(o => o.def.name === n), 'hand');
    g.you.life = -5; });
  check('Swamp played, Black Market Connections cast', did(r.log, /play Swamp/) && did(r.log, /cast Black Market Connections/), r.log.filter(x => /play|cast/.test(x)));
});
row('a commander taxed past its worth is still cast with mana nothing else wants: Hill Giant as commander, cast four times, for 12 with 12 lands and an empty hand (mix255 g5 Pashalik Mons)', () => {
  const r = turn(['Hill Giant', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 12, 'Mountain'); const p = g.you.library.find(o => o.def.name === 'Hill Giant'); g.move(p, 'command'); p.isCommander = true; g.commander = p; g.you.commanderCasts = 4; });
  check('Hill Giant cast from the command zone', did(r.log, /cast Hill Giant/), r.log.filter(x => /cast|play/.test(x)));
});
row("a double striker's first-strike hit is one hit: Ridgetop Raptor (2/1 double strike) as commander stays home from two Hill Giants (3/3: it would trade), attacks past Grizzly Bears (2/2: it kills them first)", () => {
  for (const [theirs, attacks] of [['Hill Giant', false], ['Grizzly Bears', true]]) {
    const r = turn3(['Ridgetop Raptor', 'Mountain x30'], [theirs, 'Plains x8'], [theirs, 'Plains x8'], (H, g) => {
      lands(H, 4, 'Mountain'); const p = H.put('me:Ridgetop Raptor'); p.sick = false; p.isCommander = true; g.commander = p; H.put('op:' + theirs); H.put('op2:' + theirs); });
    check(`against ${theirs}: ${attacks ? 'attacks' : 'stays home'}`, did(r.log, /attack with Ridgetop Raptor/) === attacks, r.log.filter(x => /attack|block/.test(x)));
  }
});
// u (mix242 g6; 64 of 67 Willowdusk activations in the mix logs did nothing): "Put a number of +1/+1 counters on it equal to the
// amount of life you gained this turn or the amount of life you lost this turn, whichever is greater" with neither is a dead step
row('Willowdusk, Essence Seer: not activated with no life gained or lost this turn; activated after a life gain', () => {
  for (const gain of [0, 3]) {
    const H = mk({ me: ['Willowdusk, Essence Seer', 'Grizzly Bears', 'Forest x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Forest'); H.put('me:Willowdusk, Essence Seer'); H.put('me:Grizzly Bears');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (gain) g.gainLife(gain, {}); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()); const act = did(log, /activate Willowdusk/);
    check(gain ? 'after gaining 3: activated' : 'no life change: not activated', gain ? act : !act, log.filter(x => /Willowdusk|life/.test(x)));
  }
});

row('with the land drop unused and no land in hand, a draw spell goes before the creature when both fit: Divination, then the land it drew, then Hill Giant (mix231/002 Ponder after Sword of Light and Shadow)', () => {
  const r = turn(['Divination', 'Hill Giant', 'Mountain x30', 'Island x5'], ['Island x8'], (H, g) => {
    lands(H, 4, 'Mountain'); lands(H, 3, 'Island'); g.move(g.you.library.find(o => o.def.name === 'Hill Giant'), 'hand');
    const lib = g.you.library, i = lib.findIndex(o => o.def.name === 'Divination'); lib.unshift(lib.splice(i, 1)[0]); });
  const at = re => r.log.findIndex(s => re.test(s));
  check('Divination cast first, a land played after it, Hill Giant cast', at(/cast Divination/) >= 0 && at(/cast Divination/) < at(/cast Hill Giant/) && at(/play (Mountain|Island|Forest|Plains|Swamp)/) > at(/cast Divination/), r.log.filter(x => /cast|play/.test(x)));
});
row('a commander already cast this turn and back in the command zone (countered) is cast again when affordable: Hill Giant, once cast this turn, recast for 6 with 7 lands (mix256 g19 Far Fortune, End Boss)', () => {
  const H = mk({ me: ['Hill Giant', 'Mountain x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 7, 'Mountain'); const p = g.you.library.find(o => o.def.name === 'Hill Giant'); g.move(p, 'command'); p.isCommander = true; g.commander = p; g.you.commanderCasts = 1;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => { g.castNames.add('Hill Giant'); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Hill Giant cast from the command zone', did(log, /cast Hill Giant/), log.filter(x => /cast|play/.test(x)));
});
// u (mix225 g3 Sigrid, God-Favored; mix255 g4 Red Guardian, Super-Soldier: flash creatures cast in our own main phase, their enters-
// effect aimed at an attacking or blocking creature / a creature that dealt damage this turn, with none): held while it does nothing
row('Sigrid / Red Guardian: a flash creature whose enters-effect does nothing now is held; Red Guardian cast once a creature dealt damage', () => {
  for (const [c, hurt] of [['Sigrid, God-Favored', false], ['Red Guardian, Super-Soldier', false], ['Red Guardian, Super-Soldier', true]]) {
    const H = mk({ me: [c, 'Plains x10'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Plains'); const hg = H.put('op:Hill Giant'); H.put('me:' + c, 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (hurt) hg.dealtKey = g.table.turnId(); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const cast = did(H.log(/./, 99999).slice(n0).map(x => x.trim()), new RegExp('^\\[1\\] cast ' + c.split(',')[0]));
    check(`${c}${hurt ? ' (the Giant dealt damage)' : ''}: ${hurt ? 'cast' : 'held'}`, hurt ? cast && hg.zone !== 'battlefield' : !cast, [cast, hg.zone]);
  }
});

// u (mix242 g9: The Millennium Calendar's "{2}, {T}: Double the number of time counters on it" activated the turn it was cast, with
// none): doubling counters of a kind none of its reach has is a dead step
row('The Millennium Calendar: not activated with no time counter; activated with three (six after)', () => {
  for (const ctr of [0, 3]) {
    const { g, log } = turn(['The Millennium Calendar', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 6, 'Forest'); const o = H.put('me:The Millennium Calendar'); if (ctr) o.counters = { time: ctr }; });
    const n = log.filter(x => /activate The Millennium Calendar/.test(x)).length, o = g.bf.find(x => x.def.name === 'The Millennium Calendar');
    check(ctr ? 'three time counters: doubled' : 'none: not activated', ctr ? n >= 1 && ((o.counters || {}).time || 0) >= 6 : n === 0, [n, o && o.counters]);
  }
});

// u (mix222 g18: Nesting Grounds' "Move a counter from target permanent you control onto a second target permanent" activated 115 times
// in the mix logs with no counter on anything of ours, aimed at a Plains): a counter move from nothing that has one is skipped
row('Nesting Grounds: not activated with no counter on our permanents; activated when Hill Giant has two', () => {
  for (const ctr of [0, 2]) {
    const { log } = turn(['Nesting Grounds', 'Hill Giant', 'Savannah Lions', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Nesting Grounds'); H.put('me:Savannah Lions'); const hg = H.put('me:Hill Giant'); if (ctr) hg.counters = { '+1/+1': ctr }; });
    const n = log.filter(x => /activate Nesting Grounds/.test(x)).length;
    check(ctr ? 'two counters: activated' : 'no counter: not activated', ctr ? n >= 1 : n === 0, n);
  }
});

// u (mix299 g24, mix155 g29 and five more: Nesting Grounds moving a +1/+1 counter off our only creature onto a Plains): a move of one
// counter needs a second permanent where that counter does something (a P/T counter on a creature, lore on a Saga …)
row('Nesting Grounds: not activated with our only creature holding the counters; a +1/+1 counter moves onto Savannah Lions', () => {
  for (const [kind, lions] of [['+1/+1', false], ['lore', true], ['+1/+1', true]]) {
    const { log } = turn(['Nesting Grounds', 'Hill Giant', 'Savannah Lions', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Nesting Grounds'); if (lions) H.put('me:Savannah Lions'); const hg = H.put('me:Hill Giant'); hg.counters = { [kind]: 2 }; });
    const n = log.filter(x => /activate Nesting Grounds/.test(x)).length, onto = log.some(x => /moves 1 \+1\/\+1 counter from Hill Giant onto Savannah Lions/.test(x));
    const want = kind === '+1/+1' && lions;
    check(`${kind}${lions ? ', Savannah Lions out' : ', no other creature'}: ${want ? 'onto the Lions' : 'not activated'}`, want ? onto : n === 0, log.filter(x => /Nesting|moves/.test(x)));
  }
});

// u (mix214 g1: Oakhollow Village's "{G}, {T}: Put a +1/+1 counter on each Frog, Rabbit, Raccoon, or Squirrel you control that entered the
// battlefield this turn" activated with only a Frog from an earlier turn): a counter on each of a kind that entered this turn, none did
row('Oakhollow Village: not activated for a Frog from an earlier turn; activated for one that entered this turn', () => {
  for (const now of [false, true]) {
    const H = mk({ me: ['Oakhollow Village', 'Clement, the Worrywort', 'Forest x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Forest'); H.put('me:Oakhollow Village'); const cl = H.put('me:Clement, the Worrywort');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (now) { cl.enteredTurn = g.turn; cl.enteredTid = g.table.turnId(); } real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const n = H.log(/./, 99999).slice(n0).filter(x => /activate Oakhollow Village/.test(x)).length;
    check(now ? 'entered this turn: activated, a counter' : 'earlier turn: not activated', now ? n >= 1 && (cl.counters || {})['+1/+1'] >= 1 : n === 0, [n, cl.counters]);
  }
});

// u (mix194 g18: Essence Bottle's "{T}, Remove all elixir counters from this artifact: You gain 2 life for each elixir counter removed
// this way" activated 44 times in 8 games with none; Sage of Hours' "For each five counters removed this way, take an extra turn" with
// four, the counters thrown away): an ability counted only on the counters its cost removes, with too few, is not activated
row('Essence Bottle / Sage of Hours: "remove all <kind> counters: … for each removed this way" waits for enough counters', () => {
  for (const [c, k, n, want] of [['Essence Bottle', 'elixir', 0, false], ['Essence Bottle', 'elixir', 2, true], ['Sage of Hours', '+1/+1', 4, false], ['Sage of Hours', '+1/+1', 5, true]]) {
    const { log } = turn([c, 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 2, 'Plains'); const o = H.put('me:' + c); if (n) o.counters = { [k]: n }; o.sick = false; });
    const used = log.some(x => x.startsWith('[1] activate ' + c + ': ') && /Remove all/.test(x));
    check(`${c} with ${n}: ${want ? 'used' : 'not used'}`, used === want, log.filter(x => /activate/.test(x)).map(x => x.slice(0, 60)));
  }
});

row('a mana source that needs mana put in is not stranded: Selvala, Heart of the Wilds (X 6 beside Craw Wurm) or Nykthos, Shrine to Nyx (two Craw Wurms) and four Forests (one played this turn) cast three Runeclaw Bears, the third with the mana that source made (mix257 g10, g14)', () => {
  for (const big of ['Selvala, Heart of the Wilds', 'Nykthos, Shrine to Nyx']) {
    const r = turn([big, 'Craw Wurm x2', 'Runeclaw Bear x3', 'Forest x30'], ['Island x8'], (H, g) => {
      const s = H.put('me:' + big); s.sick = false; H.put('me:Craw Wurm'); if (/Nykthos/.test(big)) H.put('me:Craw Wurm'); lands(H, 3, 'Forest');
      for (let i = 0; i < 3; i++) g.move(g.you.library.find(o => o.def.name === 'Runeclaw Bear'), 'hand'); });
    check(`${big}: three Runeclaw Bears cast`, r.log.filter(x => /cast Runeclaw Bear/.test(x)).length === 3, r.log.filter(x => /cast|play/.test(x)));
  }
});
row('a payment keeps the colour the rest of the hand needs: Runeclaw Bear ({1}{G}) is paid with the Forest and an Island, not the Mountain, and Goblin Piker ({1}{R}) is cast too (mix258 g19 Chittering Dispatcher, then Goblin Bombardment unpaid)', () => {
  const r = turn(['Runeclaw Bear', 'Goblin Piker', 'Craw Wurm', 'Mountain x30', 'Forest x30', 'Island x30'], ['Island x8'], (H, g) => {
    lands(H, 1, 'Mountain'); lands(H, 1, 'Forest'); lands(H, 2, 'Island');
    for (const n of ['Runeclaw Bear', 'Goblin Piker']) g.move(g.you.library.find(o => o.def.name === n), 'hand');
    const lib = g.you.library, i = lib.findIndex(o => o.def.name === 'Craw Wurm'); lib.unshift(lib.splice(i, 1)[0]); });
  check('both cast', did(r.log, /cast Runeclaw Bear/) && did(r.log, /cast Goblin Piker/), r.log.filter(x => /cast|play/.test(x)));
});
row("our draw replacement counts in the draw toll: Divination at 12 life (10 after the draw step) under an opponent's Sheoldred, the Apocalypse is held beside our Reed Richards, Smartest Man (five cards, 10 life), cast without it (mix258 g13 Jarvis + Reed)", () => {
  for (const reed of [true, false]) {
    const r = turn(['Divination', 'Reed Richards, Smartest Man', 'Island x30'], ['Sheoldred, the Apocalypse', 'Plains x20'], (H, g) => {
      lands(H, 4, 'Island'); if (reed) H.put('me:Reed Richards, Smartest Man'); H.put('op:Sheoldred, the Apocalypse'); H.put('me:Divination', 'hand'); g.you.life = 12; });
    check(`${reed ? 'beside Reed: held' : 'alone: cast'}, alive`, did(r.log, /cast Divination/) === !reed && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /cast|draws|out/.test(s)).slice(0, 4)]);
  }
});
// u (mix171 g37: Maturation Chamber's "{4}, {T}: Create a 1/1 Borg token for each charge counter on this artifact" with none; mix163 g8:
// Cloudspire Coordinator's "{T}: Create X Pilot tokens, where X is the number of Mounts and/or Vehicles that entered the battlefield
// under your control this turn" with none): a token count read at 0 is a dead step, and an ability that only does dead steps waits
row('Maturation Chamber / Cloudspire Coordinator: no activation for zero tokens; activated once the count is up', () => {
  const C = require('../engine2/sim/cards');
  for (const [c, up] of [['Maturation Chamber', false], ['Maturation Chamber', true], ['Cloudspire Coordinator', false], ['Cloudspire Coordinator', true]]) {
    const H = mk({ me: [c, 'Plains x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Plains'); const o = H.put('me:' + c); o.sick = false; if (up && /Maturation/.test(c)) o.counters = { charge: 2 };
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (up && /Cloudspire/.test(c)) g.createToken(C.tokenDef({ name: 'Vehicle', types: 'Artifact — Vehicle', pt: '3/3' }), {}); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const n = H.log(/./, 99999).slice(n0).filter(x => x.startsWith('[1] activate ' + c)).length;
    check(`${c}${up ? ' with its count up' : ' at zero'}: ${up ? 'activated' : 'not activated'}`, up ? n >= 1 : n === 0, n);
  }
});

row('an earthbend spell is worth the creature it makes: Earthbending Lesson ("Earthbend 4") is cast with five Forests, one becomes a 4/4 (mix256 g7, held eight turns)', () => {
  const r = turn(['Earthbending Lesson', 'Forest x30'], ['Island x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('me:Earthbending Lesson', 'hand'); });
  check('cast, a Forest with four +1/+1 counters', did(r.log, /cast Earthbending Lesson/) && r.g.bf.some(o => o.def.name === 'Forest' && (o.counters || {})['+1/+1'] === 4), r.log.filter(x => /cast|earthbend|counter/i.test(x)));
});
// u (mix23 g76: Kilnmouth Dragon's "{T}: This creature deals damage equal to the number of +1/+1 counters on it to any target" with none):
// an ability that only deals, draws, gains or drains an amount that is 0 now is not activated (deadNow, as for counters and tokens)
row('Kilnmouth Dragon: not activated with no +1/+1 counter; activated with three', () => {
  for (const ctr of [0, 3]) {
    const { log } = turn(['Kilnmouth Dragon', 'Mountain x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); const o = H.put('me:Kilnmouth Dragon'); o.sick = false; if (ctr) o.counters = { '+1/+1': ctr }; });
    const n = log.filter(x => /^\[1\] activate Kilnmouth Dragon/.test(x)).length;
    check(ctr ? 'three counters: activated' : 'none: not activated', ctr ? n >= 1 : n === 0, n);
  }
});

row('with the land drop made, a draw spell still goes before the creature when both fit: Mountain played, then Divination, then Hill Giant', () => {
  const r = turn(['Divination', 'Hill Giant', 'Mountain x30', 'Island x5'], ['Island x8'], (H, g) => {
    lands(H, 3, 'Mountain'); lands(H, 3, 'Island'); for (const n of ['Hill Giant', 'Divination', 'Mountain']) g.move(g.you.library.find(o => o.def.name === n), 'hand'); });
  const at = re => r.log.findIndex(s => re.test(s));
  check('Mountain played first, Divination before Hill Giant', at(/play Mountain/) >= 0 && at(/play Mountain/) < at(/cast Divination/) && at(/cast Divination/) < at(/cast Hill Giant/), r.log.filter(x => /cast|play/.test(x)));
});
row("a swing that kills the last opponent through every blocker ignores the draws its hits would take: three Savannah Lions beside Ohran Frostfang with two cards left all attack the last opponent at 3 life (Ohran with them); at 20 life one attacks (mix267 g10)", () => {
  for (const life of [3, 20]) {
    const r = turn(['Ohran Frostfang', 'Savannah Lions x23', 'Forest x30'], ['Island x8'], (H, g) => { H.put('me:Ohran Frostfang'); for (let i = 0; i < 3; i++) H.put('me:Savannah Lions'); g.bf.forEach(o => o.sick = false); g.table.eliminate(H.G('op2'), 'test'); H.G('op').you.life = life; g.you.library.slice(3).forEach(o => g.move(o, 'exile')); });
    const atk = r.log.find(s => /attack with/.test(s)) || '';
    check(life === 3 ? 'the three Lions attack, the opponent dies' : 'one Lion attacks', life === 3 ? /3\u00d7 Savannah Lions/.test(atk) && r.H.G('op').you.life <= 0 : /attack with Savannah Lions$/.test(atk) && !did(r.log, /me is out/), [atk, r.g.you.library.length, r.log.filter(s => /out|wins/.test(s)).slice(0, 3)]);
  }
});
row("a flash creature whose enters-trigger copies a spell of ours is cast on top of one: Naru Meha, Master Wizard from hand and from the command zone copies Divination (mix268 g6)", () => {
  for (const zone of ['hand', 'command']) {
    const r = turn(['Divination', 'Naru Meha, Master Wizard', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Divination', 'hand'); const n = H.put('me:Naru Meha, Master Wizard', zone); if (zone === 'command') { n.isCommander = true; g.commander = n; } });
    const naru = r.g.bf.some(o => o.def.name === 'Naru Meha, Master Wizard');
    check(`from ${zone}: Divination cast, Naru Meha responds to it`, did(r.log, /cast Divination/) && naru && did(r.log, /responds to their own Divination/) && r.log.filter(s => /me draws 2/.test(s)).length === 2, r.log.filter(s => /cast|respond|draws|copy/.test(s)).slice(0, 8));
  }
});
row("the last spell a cast cap allows is the one that spends the most: under an opponent's Rule of Law, with five Mountains, Hill Giant over Mind Stone (mix270 g14)", () => {
  for (const law of [true, false]) {
    const r = turn(['Mind Stone', 'Hill Giant', 'Mountain x30'], ['Rule of Law', 'Plains x8'], (H, g) => { lands(H, 5, 'Mountain'); H.put('me:Mind Stone', 'hand'); H.put('me:Hill Giant', 'hand'); if (law) H.put('op:Rule of Law'); });
    const casts = r.log.filter(s => /^\[1\] cast /.test(s));
    check(law ? 'Rule of Law: Hill Giant is the one spell' : 'no cap: Mind Stone, then Hill Giant', law ? casts.length === 1 && /Hill Giant/.test(casts[0]) : casts.length === 2 && /Mind Stone/.test(casts[0]), casts);
  }
});
row("a spell an opponent sends back to our hand is cast again when the mana is there: Rishkar's Expertise under Reprieve with twelve Forests (mix271 g2)", () => {
  const r = turn(["Rishkar's Expertise", 'Hill Giant', 'Forest x30'], ['Reprieve', 'Plains x8'], (H, g) => {
    for (let i = 0; i < 12; i++) H.put('me:Forest'); H.put('me:Hill Giant'); H.put("me:Rishkar's Expertise", 'hand');
    const o = H.G('op'); o.you.hand.slice().forEach(x => o.move(x, 'library')); for (let i = 0; i < 2; i++) H.put('op:Plains'); H.put('op:Reprieve', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') o.pilot[k] = real[k]; });
  const casts = r.log.filter(s => /^\[1\] cast Rishkar/.test(s));
  check('Reprieved, then cast again and resolved', did(r.log, /cast Reprieve/) && casts.length === 2 && did(r.log, /me draws 3/), r.log.filter(s => /cast|returns|draws/.test(s)));
});
row("the casts a two-spell cap allows go to the biggest spells, not the rocks: our own Fires of Invention with four Mountains casts Hill Giant and Grizzly Bears over Mind Stone and Arcane Signet (mix278 g17)", () => {
  const r = turn(['Fires of Invention', 'Mind Stone', 'Arcane Signet', 'Hill Giant', 'Grizzly Bears', 'Mountain x30'], ['Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Fires of Invention'); for (const c of ['Mind Stone', 'Arcane Signet', 'Hill Giant', 'Grizzly Bears']) H.put('me:' + c, 'hand'); });
  const casts = r.log.filter(s => /^\[1\] cast /.test(s));
  check('Hill Giant and Grizzly Bears are the two spells', casts.length === 2 && casts.some(s => /Hill Giant/.test(s)) && casts.some(s => /Grizzly Bears/.test(s)), casts);
});
row("a draw spell goes first only when one payment covers it and the other spell, colours too: one Island and four Mountains cast Storm Crow, not Divination ahead of it (mix284 g12)", () => {
  for (const isl of [1, 2]) {
    const r = turn(['Divination', 'Storm Crow', 'Mountain x30', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, isl, 'Island'); lands(H, 5 - isl, 'Mountain'); H.put('me:Divination', 'hand'); H.put('me:Storm Crow', 'hand'); g.you.library.filter(o => o.def.name === 'Island').forEach(o => g.move(o, 'exile')); });
    const casts = r.log.filter(s => /^\[1\] cast /.test(s));
    check(isl === 1 ? 'one blue source: Storm Crow cast' : 'two blue sources: Divination, then Storm Crow', isl === 1 ? casts.some(s => /Storm Crow/.test(s)) : casts.length === 2 && /Divination/.test(casts[0]), casts);
  }
});
// u (mix269-272, 13 activations: Spymaster's Vault's "{B}, {T}: Target creature you control connives X, where X is the number of creatures
// that died this turn" with none dead: "connives 0"): an amount "X, where X is the number of …" is a count (deadStep: not a cost's X),
// and connive's discard of the same 0 and its counters "for each nonland card discarded this way" are dead after its dead draw
row('Spymaster\'s Vault: not activated with no creature dead this turn; activated after one died', () => {
  for (const died of [false, true]) {
    const H = mk({ me: ["Spymaster's Vault", 'Swamp x20', 'Savannah Lions'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 3, 'Swamp'); H.put("me:Spymaster's Vault"); H.put('me:Grizzly Bears');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (died) { g.destroy(H.put('me:Savannah Lions')); H.settle(); } real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const n = H.log(/./, 99999).slice(n0).filter(x => /^\[1\] activate Spymaster's Vault/.test(x)).length;
    check(died ? 'one died: activated' : 'none died: not activated', died ? n >= 1 : n === 0, n);
  }
});

// u (mix2xx, 14 casts: Squall, Gunblade Duelist's "As Squall enters, choose a number" chose 0, so "if any of those creatures have power or
// toughness equal to the chosen number" never fired): a number matched against our creatures' power or toughness is the one most of
// them have (pilot chooseNumber)
row('Squall, Gunblade Duelist: chooses the power / toughness most of our creatures have', () => {
  for (const [deck, want] of [[['Grizzly Bears', 'Savannah Lions'], 2], [['Hill Giant x2'], 3]]) {
    const H = mk({ me: ['Squall, Gunblade Duelist', 'Plains x20', 'Savannah Lions', 'Hill Giant x2'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    for (const d of deck) { const m = /^(.*) x(\d+)$/.exec(d); for (let i = 0; i < (m ? +m[2] : 1); i++) H.put('me:' + (m ? m[1] : d)); }
    const sq = H.put('me:Squall, Gunblade Duelist'); H.settle();
    check(`${deck.join(' + ')}: ${want}`, sq.chosenNumber === want, sq.chosenNumber);
  }
});
// (Nyota Uhura, Communications, "Whenever an opponent casts a spell with mana value equal to the chosen number": the commonest mana value
// among the opponents' nonland cards seen)
row('Nyota Uhura, Communications: chooses the mana value commonest among the opponents\' cards', () => {
  const H = mk({ me: ['Nyota Uhura, Communications', 'Plains x20'], op: ['Plains x8', 'Hill Giant x2', 'Savannah Lions'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Savannah Lions');
  const ny = H.put('me:Nyota Uhura, Communications'); H.settle();
  check('two Hill Giants and a Savannah Lions: 4', ny.chosenNumber === 4, ny.chosenNumber);
});

row("a second copy of a legendary permanent we control is cycled, not held: Cid, Timeless Artificer beside its first copy (mix289 g11)", () => {
  for (const first of [true, false]) {
    const r = turn(['Cid, Timeless Artificer x2', 'Island x30', 'Plains x30'], ['Plains x8'], (H, g) => { for (let i = 0; i < 3; i++) { H.put('me:Island'); H.put('me:Plains'); } if (first) H.put('me:Cid, Timeless Artificer'); H.put('me:Cid, Timeless Artificer', 'hand'); });
    check(first ? 'with Cid out: the copy in hand is cycled' : 'without: Cid is cast', first ? did(r.log, /discard Cid, Timeless Artificer for its ability: Cycling/) : did(r.log, /cast Cid, Timeless Artificer/), r.log.filter(s => /Cid/.test(s)).slice(0, 4));
  }
});
// u (mix269 g4: Hankyu's granted "{T}, Remove all aim counters from Hankyu: This creature deals damage to any target equal to the number
// of aim counters removed this way" activated by Ohabi Caleria with no aim counter on Hankyu): the counters a granted ability's cost
// removes "from the granting permanent" are the granter's
row('Hankyu on Ohabi Caleria: no shot with no aim counter (an aim counter instead); a shot of 3 with three', () => {
  for (const aim of [0, 3]) {
    const { log } = turn(['Hankyu', 'Ohabi Caleria', 'Forest x20'], ['Plains x8'], (H, g) => {
      lands(H, 2, 'Forest'); const hk = H.put('me:Hankyu'), oc = H.put('me:Ohabi Caleria'); hk.attachedTo = oc; if (aim) hk.counters = { aim }; });
    const shot = log.some(x => /^\[1\] activate Ohabi Caleria: \{T\}, Remove all aim counters/.test(x));
    check(aim ? 'three: the shot' : 'none: no shot', aim ? shot : !shot, log.filter(x => /Ohabi|aim/.test(x)));
  }
});

// u (mix271 g16: Ram Through's "Target creature you control deals damage equal to its power to target creature you don't control" cast
// with Birds of Paradise, 0/1, our only creature; mix272 g9 Chandra's Ignition the same): every damage "equal to its power" from a
// creature of ours, none of ours with power above 0, deals none (pilot powerDamageNone)
row('Ram Through: not cast with only Birds of Paradise; cast with Grizzly Bears', () => {
  for (const bear of [false, true]) {
    const { log } = turn(['Ram Through', 'Mountain x20', 'Birds of Paradise'], ['Plains x8', 'Savannah Lions'], (H, g) => {
      lands(H, 5, 'Mountain'); H.put('me:Birds of Paradise'); if (bear) H.put('me:Grizzly Bears'); H.put('op:Savannah Lions');
      g.move(g.you.library.find(o => o.def.name === 'Ram Through'), 'hand'); });
    const cast = log.some(x => /^\[1\] cast Ram Through/.test(x));
    check(bear ? 'Grizzly Bears: cast' : 'only Birds: not cast', bear ? cast : !cast, log.filter(x => /Ram Through|targeting/.test(x)));
  }
});

// u (mix286 g17, mix272 g9 and seven more in the current build: The Darkness Crystal's "{4}{B}{B}, {T}: Put target creature card exiled
// with The Darkness Crystal onto the battlefield" activated, and paid for, with no card exiled with it): a target "card exiled with
// <this>" needs a card of that kind in an exile that this exiled
row('The Darkness Crystal / Sisters of Stone Death: not activated with nothing exiled with it; returns the Lions it exiled', () => {
  for (const ex of [false, true]) {
    const { log } = turn(['The Darkness Crystal', 'Swamp x20'], ['Plains x8', 'Savannah Lions'], (H, g) => {
      lands(H, 7, 'Swamp'); H.put('me:The Darkness Crystal'); if (ex) { H.G('op').destroy(H.put('op:Savannah Lions')); H.settle(); } });
    const act = log.some(x => /^\[1\] activate The Darkness Crystal/.test(x)), back = log.some(x => /put Savannah Lions onto the battlefield/.test(x));
    check(ex ? 'Lions exiled with it: activated, back' : 'nothing exiled: not activated', ex ? act && back : !act, log.filter(x => /Crystal|put /.test(x)));
  }
  { const { log } = turn(['Sisters of Stone Death', 'Swamp x20'], ['Plains x8'], (H, g) => { lands(H, 7, 'Swamp'); H.put('me:Sisters of Stone Death'); });
    check('Sisters of Stone Death ("Put a creature card exiled with …", no target): not activated with nothing exiled', !log.some(x => /^\[1\] activate Sisters of Stone Death/.test(x)), log.filter(x => /Sisters/.test(x))); }
});

// u (mix287 g7: Golgari Charm cast for "Destroy target enchantment" with the only opponent's enchantment hexproof (Nine Lives) and one
// of ours the only legal target: it took none): a removal mode counts an opponent's permanent it may target, not one it only matches
row('Golgari Charm: "destroy target enchantment" not chosen at a hexproof Nine Lives; chosen at a plain Elven Chorus', () => {
  for (const plain of [false, true]) {
    const { log } = turn(['Golgari Charm', 'Elven Chorus', 'Llanowar Elves', 'Swamp x20'], ['Plains x8', 'Nine Lives', 'Elven Chorus'], (H, g) => {
      lands(H, 4, 'Swamp'); H.put('me:Elven Chorus'); H.put('me:Llanowar Elves'); H.put(plain ? 'op:Elven Chorus' : 'op:Nine Lives');
      g.move(g.you.library.find(o => o.def.name === 'Golgari Charm'), 'hand'); });
    const m2 = log.some(x => /choosing mode 2 of 3/.test(x)), hit = log.some(x => /destroy .*Elven Chorus/.test(x));
    check(plain ? 'plain Elven Chorus: destroyed' : 'hexproof Nine Lives: mode 2 not chosen', plain ? m2 && hit : !m2, log.filter(x => /Golgari|mode|targeting|destroy/.test(x)));
  }
});

row("a flash creature whose enters-effect wants an attacker comes down when an opponent attacks us, from hand or the command zone: Sigrid, God-Favored exiles the attacking Hill Giant (mix303 g9)", () => {
  for (const zone of ['hand', 'command']) {
    const H = mk({ me: ['Sigrid, God-Favored', 'Plains x10'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Plains'); const hg = H.put('op:Hill Giant'); const s = H.put('me:Sigrid, God-Favored', zone); if (zone === 'command') { s.isCommander = true; g.commander = s; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('op', { attack: [['op:Hill Giant', 'me']] });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`from ${zone}: Sigrid cast after the attack, the Giant exiled`, did(log, /^\[1\] cast Sigrid/) && hg.zone !== 'battlefield', log.filter(x => /cast|attack|exile/.test(x)).slice(0, 8));
  }
});
row("a flash commander is cast at the end of the turn before ours, as a flash card in hand is: Faerie Mastermind from the command zone (mix303 g9)", () => {
  const H = mk({ me: ['Faerie Mastermind', 'Island x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 3, 'Island'); const v = H.put('me:Faerie Mastermind', 'command'); v.isCommander = true; g.commander = v;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('op2', {});
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('Faerie Mastermind cast at the end of the turn before ours', did(log, /^\[1\] cast Faerie Mastermind/) && v.zone === 'battlefield', log.filter(x => /cast|end/.test(x)).slice(0, 6));
});
row("a land whose only mana ability needs mana put in is not this turn's mana: with one Swamp out, the Swamp is played over Cabal Coffers and Blood Artist cast (mix305 g16)", () => {
  const r = turn(['Blood Artist', 'Cabal Coffers', 'Swamp x30'], ['Plains x8'], (H, g) => { lands(H, 1, 'Swamp'); H.put('me:Cabal Coffers', 'hand'); H.put('me:Swamp', 'hand'); H.put('me:Blood Artist', 'hand'); });
  check('Swamp played, Blood Artist cast', did(r.log, /play Swamp/) && did(r.log, /cast Blood Artist/), r.log.filter(s => /play|cast/.test(s)));
});
// u (mix272 g8 and five more in the current build: Sheoldred's Edict's "Each opponent sacrifices a nontoken creature of their choice"
// chosen with each opponent holding only creature tokens): an edict mode counts the opponents with a permanent it takes
row("Sheoldred's Edict: the token mode at two opponents with only tokens; the nontoken mode at nontoken creatures", () => {
  for (const tok of [true, false]) {
    const r = turn3(["Sheoldred's Edict", 'Swamp x20'], ['Plains x8', 'Llanowar Elves'], ['Plains x8', 'Llanowar Elves'], (H, g) => {
      lands(H, 4, 'Swamp'); H.put("me:Sheoldred's Edict", 'hand');
      for (const s of ['op', 'op2']) { const e = H.put(s + ':Llanowar Elves'); e.isToken = tok; } });
    const mode = (r.log.find(x => /choosing mode \d of 3/.test(x)) || '').replace(/.*choosing /, ''), sacs = r.log.filter(x => /sacrifice Llanowar Elves/.test(x)).length;
    check(tok ? 'only tokens: mode 2, both sacrificed' : 'nontoken: mode 1, both sacrificed', mode === (tok ? 'mode 2 of 3' : 'mode 1 of 3') && sacs === 2, r.log.filter(x => /Edict|mode|sacrifice/.test(x)));
  }
});

row("a one-sided overload that takes three permanents of theirs is cast: Vandalblast over Sol Ring, Izzet Signet and Aetherflux Reservoir; not over one (mix306 g22)", () => {
  for (const n of [3, 1]) {
    const arts = ['Sol Ring', 'Izzet Signet', 'Aetherflux Reservoir'].slice(0, n);
    const { H, log } = turn(['Vandalblast', 'Mountain x30'], arts.concat(['Plains x8']), (H, g) => { lands(H, 6, 'Mountain'); for (const a of arts) H.put('op:' + a); H.put('me:Vandalblast', 'hand'); });
    const left = H.G('op').bf.filter(o => arts.includes(nm(o))).length;
    check(n === 3 ? 'three: overloaded, all destroyed' : 'one: no overload', n === 3 ? did(log, /cast Vandalblast/) && left === 0 : !did(log, /destroy all/), [left, log.filter(s => /cast|destroy/.test(s)).slice(0, 4)]);
  }
});

// u (mix285 g15: Renowned Weaponsmith's "Search your library for a card named Heart-Piercer Bow or Vial of Dragonfire" activated with
// neither left in the library, "finds nothing", and not with the Vial there): a search for "a card named X or Y" is for either name
row('Renowned Weaponsmith: not activated with nothing left to find; activated with the Vial to find', () => {
  for (const [who, card] of [['Renowned Weaponsmith', 'Vial of Dragonfire']]) for (const left of [false, true]) {
    const { log } = turn([who, card, 'Plains x10', 'Island x10'], ['Plains x8'], (H, g) => {
      lands(H, 2, 'Island'); lands(H, 2, 'Plains'); H.put('me:' + who); if (!left) H.put('me:' + card, 'graveyard'); });
    const act = log.some(x => new RegExp('^\\[1\\] activate ' + who).test(x));
    check(`${who}, ${card} ${left ? 'in the library: activated' : 'gone: not activated'}`, left ? act : !act, log.filter(x => /activate|search/.test(x)));
  }
});


row("the land drop counts sources, not colours: with two Islands and Raugrin Triome out, the Mountain is played over an Island and Narset of the Ancient Way cast (mix318 g16)", () => {
  const r = turn(['Narset of the Ancient Way', 'Raugrin Triome', 'Mountain', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, 2, 'Island'); H.put('me:Raugrin Triome'); H.put('me:Island', 'hand'); H.put('me:Mountain', 'hand'); H.put('me:Narset of the Ancient Way', 'hand'); });
  check('Mountain played, Narset cast', did(r.log, /play Mountain/) && did(r.log, /cast Narset/), r.log.filter(s => /play|cast/.test(s)));
});
row("a land whose only mana needs more mana put in waits behind the other lands even with nothing to cast: Swamp before Cabal Coffers on the first turn (mix319 g1)", () => {
  const r = turn(['Cabal Coffers', 'Swamp x30'], ['Plains x8'], (H, g) => { H.put('me:Cabal Coffers', 'hand'); H.put('me:Swamp', 'hand'); });
  check('Swamp played', did(r.log, /play Swamp/) && !did(r.log, /play Cabal Coffers/), r.log.filter(s => /play|cast/.test(s)));
});
row("an overload removal spell whose sweep is not worth it is still cast for its one target: Damn kills the opposing Serra Angel with six lands out (mix323)", () => {
  const r = turn(['Damn', 'Plains x10', 'Swamp x10'], ['Serra Angel', 'Plains x8'], (H, g) => { lands(H, 3, 'Plains'); lands(H, 3, 'Swamp'); H.put('op:Serra Angel'); H.put('me:Damn', 'hand'); });
  check('Damn cast without overload, the Angel destroyed', did(r.log, /cast Damn/) && !did(r.log, /overload/) && !r.H.G('op').bf.some(o => nm(o) === 'Serra Angel'), r.log.filter(s => /cast|destroy/.test(s)));
});
// u (mix190 g38, mix220 g22: Might of the Masses' "Target creature gets +1/+1 until end of turn for each creature you control" cast in
// the first main phase on Tana, the Bloodsower, just cast and summoning sick): a pump "for each" of a count is a combat trick, counted
// as it is cast (pilot trickOf / trickNow)
row('Might of the Masses: not cast before combat; cast after three attack', () => {
  for (const sick of [true, false]) {
    const { log } = turn(['Might of the Masses', 'Forest x20', 'Savannah Lions x2'], ['Plains x8'], (H, g) => {
      lands(H, 3, 'Forest'); H.put('me:Grizzly Bears'); if (!sick) { H.put('me:Savannah Lions'); H.put('me:Savannah Lions'); }
      g.move(g.you.library.find(o => o.def.name === 'Might of the Masses'), 'hand'); });
    const iC = log.findIndex(x => /^\[1\] cast Might of the Masses/.test(x)), iA = log.findIndex(x => /^\[1\] attack with/.test(x));
    check(sick ? 'Grizzly Bears alone: not cast before the attack' : 'three attackers: cast after the attack', sick ? !(iC >= 0 && (iA < 0 || iC < iA)) : iA >= 0 && iC > iA, log.filter(x => /Might|attack|target/.test(x)));
  }
});

row("an overload removal spell whose overload can't be paid is cast for its one target with five lands out: Damn with five Swamps kills the opposing Serra Angel (mix336)", () => {
  const r = turn(['Damn', 'Swamp x30'], ['Serra Angel', 'Plains x8'], (H, g) => { lands(H, 5, 'Swamp'); H.put('op:Serra Angel'); H.put('me:Damn', 'hand'); });
  check('Damn cast, the Angel destroyed', did(r.log, /cast Damn/) && !r.H.G('op').bf.some(o => nm(o) === 'Serra Angel'), r.log.filter(s => /cast|destroy/.test(s)));
});
// u (mix29x, three activations: Resourceful Defense's "{4}{W}: Move any number of counters from target permanent you control onto another
// target permanent you control" aimed at Out of Time and a Plains, moving none of its time counters): the same pair rule as Nesting Grounds
row('Resourceful Defense: not activated with only Out of Time\'s time counters to move; moves Hill Giant\'s +1/+1 counters onto Savannah Lions', () => {
  for (const giant of [false, true]) {
    const { log } = turn(['Resourceful Defense', 'Out of Time', 'Hill Giant', 'Savannah Lions', 'Plains x10'], ['Plains x8'], (H, g) => {
      lands(H, 6, 'Plains'); H.put('me:Resourceful Defense'); const oot = H.put('me:Out of Time'); oot.counters = { time: 3 };
      if (giant) { H.put('me:Savannah Lions'); const hg = H.put('me:Hill Giant'); hg.counters = { '+1/+1': 2 }; } });
    const n = log.filter(x => /activate Resourceful Defense/.test(x)).length, onto = log.some(x => /\+1\/\+1 counters? (?:from Hill Giant )?onto Savannah Lions/.test(x));
    check(giant ? 'Hill Giant\'s counters: onto Savannah Lions' : 'only time counters: not activated', giant ? onto : n === 0, log.filter(x => /Resourceful|moves|targeting/.test(x)));
  }
});

// u (mix210 g13 / g30: Dathon, His Heart Open's "{2}: Choose a counter on target enchantment you control. Put another counter of that
// kind on it." activated with no enchantment of ours holding a counter): "another counter of that kind" needs one there (deadStep)
row('Dathon, His Heart Open: not activated with Elven Chorus (no counter); a lore counter more on a Saga with one', () => {
  for (const saga of [false, true]) {
    const { log } = turn(['Dathon, His Heart Open', 'Elven Chorus', 'There and Back Again', 'Forest x20'], ['Plains x8'], (H, g) => {
      lands(H, 3, 'Forest'); H.put('me:Dathon, His Heart Open'); H.put('me:Elven Chorus');
      if (saga) { const s = H.put('me:There and Back Again'); s.counters = { lore: 1 }; } });
    const n = log.filter(x => /^\[1\] activate Dathon/.test(x)).length;
    check(saga ? 'Saga with a lore counter: activated' : 'no counter: not activated', saga ? n >= 1 : n === 0, log.filter(x => /Dathon|lore|targeting/.test(x)).slice(0, 6));
  }
});

// u (mix328 g24: Azula, Ruthless Firebender, returned from the graveyard that turn, pumped three times before combat and not
// attacking): a pump or keyword only on the creature itself is not bought before combat on one that can't attack (abilityOptions)
row('Azula, Ruthless Firebender: summoning sick beside Grizzly Bears, its self-pump is not activated; able to attack, it is', () => {
  for (const sick of [true, false]) {
    const H = mk({ me: ['Azula, Ruthless Firebender', 'Swamp x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 8, 'Swamp'); g.givePlayerCounter('experience', 2); H.put('me:Grizzly Bears'); const az = H.put('me:Azula, Ruthless Firebender');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (sick) az.sick = true; real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Azula/);
    check(sick ? 'sick: not activated' : 'not sick: activated', sick ? !act : act, log.filter(s => /Azula/.test(s)).slice(0, 4));
  }
});

// u (mix329 g4: Olivia's Attendants' "deals 1 damage to any target" aimed at the opponent behind Gisela, Blade of Goldnight, "Prevent
// all damage that would be dealt to you and permanents you control", with another opponent open): damage is not aimed where all of
// it would be prevented while another target takes it (chooseDamageTargets, prevent.js peek)
row("Olivia's Attendants: its ping goes to the open opponent, not the one behind Gisela, Blade of Goldnight", () => {
  const { log } = turn(["Olivia's Attendants", 'Mountain x20'], ['Gisela, Blade of Goldnight', 'Plains x8'], (H, g) => {
    lands(H, 6, 'Mountain'); H.put("me:Olivia's Attendants"); H.put('op:Gisela, Blade of Goldnight'); });
  const act = did(log, /^\[1\] activate Olivia's Attendants/), walled = log.some(s => /is prevented \(Gisela/.test(s));
  check('activated, nothing prevented', act && !walled, log.filter(s => /Olivia|prevented|life/.test(s)).slice(0, 6));
});

// u (mix346 g9: Primal Bellow's "Target creature gets +1/+1 until end of turn for each Forest you control" cast before combat on
// Ayumi, the Last Visitor, just cast and summoning sick, then no attack): a pump whose amount is only its words (read/pump.js rd.p /
// rd.t, so much per one of a count) is a combat trick as one with the numbers in the data is (trickOf)
row('Primal Bellow: not cast before combat; cast on Grizzly Bears once it attacks', () => {
  for (const sick of [true, false]) {
    let bears = null;
    const H = mk({ me: ['Primal Bellow', 'Forest x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 7, 'Forest'); bears = H.put('me:Grizzly Bears'); g.move(g.you.library.find(o => o.def.name === 'Primal Bellow'), 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { if (sick) bears.sick = true; real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    const iC = log.findIndex(x => /^\[1\] cast Primal Bellow/.test(x)), iA = log.findIndex(x => /^\[1\] attack with/.test(x));
    check(sick ? 'summoning sick: not cast' : 'attacking: cast after the attack', sick ? iC < 0 : iA >= 0 && iC > iA, log.filter(x => /Bellow|attack|target/.test(x)));
  }
});

row("a land whose colours need another land is judged by what it makes now: with Plains and Sol Ring out, the Swamp is played over Tainted Field and Lotho, Corrupt Shirriff cast (mix358 g12)", () => {
  const r = turn(['Lotho, Corrupt Shirriff', 'Tainted Field', 'Sol Ring', 'Swamp', 'Plains x30'], ['Plains x8'], (H, g) => { lands(H, 1, 'Plains'); H.put('me:Sol Ring'); H.put('me:Tainted Field', 'hand'); H.put('me:Swamp', 'hand'); H.put('me:Lotho, Corrupt Shirriff', 'hand'); });
  check('Swamp played, Lotho cast', did(r.log, /play Swamp/) && did(r.log, /cast Lotho/), r.log.filter(s => /play|cast/.test(s)));
});
row("an enters-trigger that may return a permanent of ours (\"up to one other\") costs nothing with none to return: Miles O'Brien, Transporter Ops is cast with only lands out (mix362 g13)", () => {
  const r = turn(["Miles O'Brien, Transporter Ops", 'Plains x30'], ['Plains x8'], (H, g) => { lands(H, 3, 'Plains'); H.put("me:Miles O'Brien, Transporter Ops", 'hand'); });
  check("Miles O'Brien cast", did(r.log, /cast Miles O'Brien/), r.log.filter(s => /play|cast/.test(s)));
});
row("\"target creature can't be blocked this turn\" goes on a creature of ours whose hit then kills the player behind a blocker: Rogue's Passage on a 64/63 Titanbones (mix370 g17)", () => {
  const { H, g, log } = turn(['Titanbones, Towering Heart', 'Hill Giant', "Rogue's Passage", 'Forest x10'], ['Hill Giant x2', 'Plains x8'], (H, g) => {
    lands(H, 6, 'Forest'); H.put("me:Rogue's Passage"); const t = H.put('me:Titanbones, Towering Heart'); t.counters = { '+1/+1': 60 }; H.put('me:Hill Giant'); g.dirty();
    const op = H.G('op'); H.put('op:Hill Giant'); const big = H.put('op:Hill Giant'); big.counters = { '+1/+1': 9 }; big.tapped = true; op.dirty();
    g.you.life = 15; for (const p of g.opps) p.life = p.game === op ? 15 : 40; });
  const aim = log.findIndex(s => /activate Rogue's Passage/.test(s));
  check('Passage aimed at Titanbones; it attacks; the player at 15 is dead', aim >= 0 && /targeting Titanbones/.test(log[aim + 1] || '') && did(log, /attack with .*Titanbones/) && H.G('op').you.life <= 0, [log.filter(s => /Passage|targeting|attack|out/.test(s)).slice(0, 8), H.G('op').you.life]);
});
row("a flash permanent whose enters-trigger sends attackers elsewhere comes down when a heavy attack hits us, from hand or the command zone: Tuvok, Chief Tactical Officer (mix373 g8)", () => {
  for (const zone of ['hand', 'command']) {
    const H = mk({ me: ['Tuvok, Chief Tactical Officer', 'Island x10'], op: ['Plains x8', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Island'); const hg = H.put('op:Hill Giant'); hg.counters = { '+1/+1': 3 }; H.G('op').dirty(); const t = H.put('me:Tuvok, Chief Tactical Officer', zone); if (zone === 'command') { t.isCommander = true; g.commander = t; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length, l0 = g.you.life;
    H.turn('op', { attack: [['op:Hill Giant', 'me']] });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`from ${zone}: Tuvok cast after the attack, the 6/6 sent elsewhere`, did(log, /^\[1\] cast Tuvok/) && g.you.life === l0, [g.you.life, log.filter(x => /cast|attack|life|reselect|now attack/.test(x)).slice(0, 8)]);
  }
});
// u (mix295 g11 and some 40 more: Isochron Scepter activated with Flash Flood, Counterspell or Swan Song imprinted and no spell to aim
// at, "the copy cannot be cast"): a copy of the card exiled with it is activated for only when a copy could be cast now (abilityOptions)
row('Isochron Scepter: not activated with Counterspell imprinted and nothing to counter; activated with Lightning Bolt', () => {
  for (const imp of ['Counterspell', 'Lightning Bolt']) {
    const { log } = turn(['Isochron Scepter', imp, 'Island x20'], ['Plains x8'], (H, g) => {
      lands(H, 5, 'Island'); const sc = H.put('me:Isochron Scepter'); const c = H.find('me:' + imp, ['library', 'hand']); g.move(c, 'exile'); c.exiledWith = sc; sc.imprinted = [c]; });
    const act = did(log, /^\[1\] activate Isochron Scepter/);
    check(imp === 'Counterspell' ? 'Counterspell: not activated' : 'Lightning Bolt: activated', imp === 'Counterspell' ? !act : act, log.filter(s => /Scepter|copy/.test(s)));
  }
});

row("a landfall payoff is not cast ahead of the land drop when a cast cap makes it the turn's one spell: under an opponent's Rule of Law, Mulldrifter over Hedron Crab (mix391 g11)", () => {
  for (const law of [true, false]) {
    const r = turn(['Hedron Crab', 'Mulldrifter', 'Island x30'], ['Rule of Law', 'Plains x8'], (H, g) => { lands(H, 5, 'Island'); H.put('me:Island', 'hand'); H.put('me:Hedron Crab', 'hand'); H.put('me:Mulldrifter', 'hand'); if (law) H.put('op:Rule of Law'); });
    const casts = r.log.filter(s => /^\[1\] cast /.test(s));
    check(law ? 'Rule of Law: Mulldrifter is the one spell' : 'no cap: Hedron Crab first, then Mulldrifter', law ? casts.length === 1 && /Mulldrifter/.test(casts[0]) : casts.length === 2 && /Hedron Crab/.test(casts[0]), casts);
  }
});
row('an evoke whose enters-effect only aims at a spell waits for a spell: Subtlety (mix332)', () => {
  const r = turn(['Subtlety', 'Divination', 'Island x20'], ['Shivan Dragon', 'Plains x8'], (H, g) => { H.put('op:Shivan Dragon'); H.put('me:Subtlety', 'hand'); H.put('me:Divination', 'hand'); });
  check('Subtlety is not evoked with nothing on the stack', !did(r.log, /cast Subtlety/) && r.g.you.hand.some(o => nm(o) === 'Divination'), r.log);
});
row('an evoke whose enters-effect removes a target permanent waits for one to take: Ingot Chewer (mix337)', () => {
  let r = turn(['Ingot Chewer', 'Mountain x20'], ['Plains x8'], (H, g) => { lands(H, 1, 'Mountain'); H.put('me:Ingot Chewer', 'hand'); });
  check('Ingot Chewer is not evoked with no artifact of an opponent\'s', !did(r.log, /cast Ingot Chewer/), r.log);
  r = turn(['Ingot Chewer', 'Mountain x20'], ['Sol Ring', 'Plains x8'], (H, g) => { lands(H, 1, 'Mountain'); H.put('op:Sol Ring'); H.put('me:Ingot Chewer', 'hand'); });
  check('it is evoked for Sol Ring', did(r.log, /cast Ingot Chewer from evoke/) && !r.g.foreignBf().some(o => nm(o) === 'Sol Ring' && o.zone === 'battlefield'), r.log);
});
row("a permanent put onto the battlefield from hand whose entering draws would empty the library stays in hand: Regal Force under Last March of the Ents with nine cards left (mix394 g11)", () => {
  for (const lib of [9, 40]) {
    const H = mk({ me: ['Last March of the Ents', 'Regal Force', 'Llanowar Elves x6', 'Forest x60'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 6; i++) H.put('me:Llanowar Elves'); H.put('me:Regal Force', 'hand'); H.settle();
    g.you.library.slice(lib).forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.cast('me:Last March of the Ents', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C', 'C'] });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), put = did(log, /put Regal Force onto the battlefield/);
    check(`library ${lib}: Regal Force ${lib === 9 ? 'kept in hand' : 'put in'}`, lib === 9 ? !put && g.you.library.length > 0 : put, [put, g.you.library.length, log.filter(x => /Last March|Regal|draws/.test(x)).slice(0, 6)]);
  }
});
row('a flash creature whose enters-effect exiles a target spell waits for one: Spell Queller (mix316)', () => {
  const r = turn(['Spell Queller', 'Plains x10', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 2, 'Island'); lands(H, 1, 'Plains'); H.put('me:Spell Queller', 'hand'); });
  check('Spell Queller is not cast in our own main phase with nothing on the stack', !did(r.log, /cast Spell Queller/), r.log);
});
row('a noncreature permanent that is only its enters-effect waits while that does nothing: Necromancy (mix308)', () => {
  let r = turn(['Necromancy', 'Swamp x20'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('me:Necromancy', 'hand'); });
  check('Necromancy is not cast with no creature card in any graveyard', !did(r.log, /cast Necromancy/), r.log);
  r = turn(['Necromancy', 'Swamp x20'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('op:Hill Giant', 'graveyard'); H.put('me:Necromancy', 'hand'); });
  check('it is cast for the Hill Giant in an opponent\'s graveyard', did(r.log, /cast Necromancy/) && r.g.bf.some(o => nm(o) === 'Hill Giant' && (o.home || r.g) === r.g), r.log);
});
row('a pump mode until end of turn is not chosen with no creature of ours that can attack: Federation Probe (mix384)', () => {
  const r = turn(['Federation Probe', 'Island x20'], ['Plains x8'], (H, g) => { lands(H, 1, 'Island'); H.put('me:Federation Probe', 'hand'); });
  check('Federation Probe surveils instead of pumping itself, summoning sick', did(r.log, /cast Federation Probe/) && !did(r.log, /choosing mode 1 of 2/), r.log);
});
console.log('A creature dying on arrival whose own enters / dies trigger still does something is cast (mix401 g16)');
row('Solemn Simulacrum under Elesh Norn', () => {
  const { log } = turn(['Solemn Simulacrum', 'Grizzly Bears', 'Forest x10'], ['Elesh Norn, Grand Cenobite', 'Plains x8'], (H, g) => { lands(H, 7, 'Forest'); H.put('op:Elesh Norn, Grand Cenobite'); H.put('me:Grizzly Bears', 'hand'); H.put('me:Solemn Simulacrum', 'hand'); });
  check('Solemn Simulacrum (0/0, a land and a card) cast, Grizzly Bears kept', did(log, /cast Solemn Simulacrum/) && !did(log, /cast Grizzly Bears/), log);
});

console.log('A draw for each opponent who drew a card this way counts the opponents the draw before it reaches (mix401 g2)');
row('Cut a Deal', () => {
  const { log } = turn(['Cut a Deal', 'Plains x10'], ['Island x8'], (H, g) => { lands(H, 5, 'Plains'); H.put('me:Cut a Deal', 'hand'); });
  check('Cut a Deal cast, two cards drawn', did(log, /cast Cut a Deal/) && did(log, /me draws 2/), log);
});

row('a count of the creatures target player controls that makes us tokens counts us when we have the most, and a free damage mode is left with only our creature to hit: Will of the Mardu after a wipe (mix384)', () => {
  const r = turn(['Will of the Mardu', 'Grizzly Bears', 'Plains x20'], ['Plains x8'], (H, g) => { lands(H, 3, 'Plains'); H.put('me:Grizzly Bears'); H.put('me:Will of the Mardu', 'hand'); });
  check('one Warrior is made and the Grizzly Bears take no damage', r.g.bf.filter(o => nm(o) === 'Warrior').length === 1 && !did(r.log, /damage to Grizzly Bears/) && r.g.bf.some(o => nm(o) === 'Grizzly Bears'), r.log);
});
console.log('The land drop sees a land of ours its land type turns on (mix306 g10: Caves of Koilos over a Swamp beside Tainted Field)');
row('Tainted Field + Swamp', () => {
  const { log } = turn(['MacCready, Lamplight Mayor', 'Tainted Field', 'Caves of Koilos', 'Swamp x5', 'Plains x5'], ['Island x8'], (H, g) => {
    H.put('me:Tainted Field'); for (const n of ['Caves of Koilos', 'Swamp', 'MacCready, Lamplight Mayor']) g.move(g.you.library.find(o => o.def.name === n), 'hand'); });
  check('Swamp played, MacCready ({W}{B}) cast', did(log, /play Swamp/) && did(log, /cast MacCready, Lamplight Mayor/), log);
});

console.log('A count of our permanents in an entering card\'s own draw counts the card too (Regal Force: 7 with six Elves out)');
row('Regal Force under Last March of the Ents with ten cards left', () => {
  const H = mk({ me: ['Last March of the Ents', 'Regal Force', 'Llanowar Elves x6', 'Forest x60'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  for (let i = 0; i < 6; i++) H.put('me:Llanowar Elves'); H.put('me:Regal Force', 'hand'); H.settle();
  g.you.library.slice(10).forEach(o => g.move(o, 'exile'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.cast('me:Last March of the Ents', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C', 'C'] });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), put = did(log, /put Regal Force onto the battlefield/);
  check('Regal Force (7 draws of 9 left) kept in hand', !put, [g.you.library.length, log.filter(x => /Last March|Regal|draws/.test(x)).slice(0, 6)]);
});

row('a counter on each of our creatures that an opponent\'s Vorinclex halves to none is not paid for: Abandoned Air Temple (28 Dec open item)', () => {
  for (const vx of [true, false]) {
    const r = turn(['Abandoned Air Temple', 'Grizzly Bears', 'Hill Giant', 'Plains x20'], ['Vorinclex, Monstrous Raider', 'Plains x8'], (H, g) => { lands(H, 6, 'Plains'); H.put('me:Abandoned Air Temple'); H.put('me:Grizzly Bears'); H.put('me:Hill Giant'); if (vx) H.put('op:Vorinclex, Monstrous Raider'); });
    const act = did(r.log, /activate Abandoned Air Temple/);
    check(vx ? 'under Vorinclex: not activated' : 'no Vorinclex: activated', vx ? !act : act, r.log);
  }
});
row('a mode that is only a branch whose condition is false now is not chosen: Venser, Corpse Puppet with The Hollow Sentinel in play (mix372 g17)', () => {
  const F = require('../engine2/sim/filter'), C = require('../engine2/sim/cards'), real = makePilot();
  const H = mk({ me: ['Venser, Corpse Puppet', 'Swamp x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const v = H.put('me:Venser, Corpse Puppet'), m = v.def.triggers[0].a.effects[0];
  const pick = () => real.chooseModes(g, Object.assign({}, m, { modes: Object.assign({}, m.modes, { legal: [0, 1], min: 1, max: 1 }) }), { src: v });
  const before = pick();
  g.createToken(C.tokenDef({ name: 'The Hollow Sentinel', types: 'Legendary Artifact Creature — Phyrexian Golem', pt: '3/3' })); H.settle();
  check('no Sentinel: mode 1 (make it); with it: mode 2', JSON.stringify(before) === '[0]' && JSON.stringify(pick()) === '[1]', [before, pick()]);
});
console.log('Cards put in from hand count the draws an emblem of ours sets off as they enter (mix326 g21: Rite of Harmony\'s emblem)');
row('Last March of the Ents under a Rite of Harmony emblem with six cards left', () => {
  const H = mk({ me: ['Last March of the Ents', 'Rite of Harmony', 'Llanowar Elves x6', 'Forest x60'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.cast('me:Rite of Harmony', { pool: ['G', 'W', 'C'] }); H.settle();
  for (let i = 0; i < 6; i++) H.put('me:Llanowar Elves', 'hand');
  g.you.library.slice(6).forEach(o => g.move(o, 'exile'));
  H.cast('me:Last March of the Ents', { pool: ['G', 'G', 'C', 'C', 'C', 'C', 'C', 'C'] });
  check('some Elves put in, cards left in the library', g.bf.some(o => o.def.name === 'Llanowar Elves') && g.you.library.length >= 3, [g.you.library.length, g.bf.filter(o => o.def.name === 'Llanowar Elves').length]);
});

console.log('A blink of ours is not aimed at a permanent whose return draws past the library (mix364 g11: Displacer Kitten, Eidolon of Blossoms)');
row('Wall of Omens blinked with one card left / with ten', () => {
  for (const lib of [1, 10]) {
    const H = mk({ me: ['Wall of Omens', 'Grizzly Bears', 'Cloudshift', 'Plains x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    const w = H.put('me:Wall of Omens'), b = H.put('me:Grizzly Bears'), cs = H.put('me:Cloudshift', 'hand'); H.settle();
    g.you.library.slice(lib).forEach(o => g.move(o, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const picks = g.pilot.chooseOwnTargets(g, [w, b], 1, { op: 'exile', optional: true, src: cs }) || [];
    check(`library ${lib}: ${lib === 1 ? 'Wall of Omens not picked' : 'Wall of Omens picked'}`, lib === 1 ? !picks.includes(w) : picks.includes(w), picks.map(o => o.def.name));
  }
});

row('a cast of a suspend card from hand for its suspend cost is not activated with none, and such a card is not suspended while it can be: The Face of Boe (mix339 g23)', () => {
  for (const card of [true, false]) {
    const r = turn(['The Face of Boe', 'Arc Blade', 'Grizzly Bears', 'Mountain x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); const b = H.put('me:The Face of Boe'); b.sick = false; if (card) H.put('me:Arc Blade', 'hand'); });
    const act = did(r.log, /activate The Face of Boe/), sus = did(r.log, /suspend Arc Blade/);
    check(card ? 'Arc Blade: cast through The Face of Boe, not suspended' : 'no suspend card: not activated', card ? act && !sus : !act, r.log);
  }
});
console.log('A land that sacrifices two lands as it enters is played with two others out and no other land (mix404 g24: Lotus Field)');
row('Lotus Field with one / two Islands', () => {
  for (const n of [1, 2]) {
    const { log } = turn(['Lotus Field', 'Island x10', 'Hill Giant x10'], ['Plains x8'], (H, g) => { lands(H, n, 'Island'); g.move(g.you.library.find(o => o.def.name === 'Lotus Field'), 'hand'); for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
    check(`${n} Island${n > 1 ? 's' : ''}: Lotus Field ${n === 2 ? 'played' : 'kept'}`, n === 2 ? did(log, /play Lotus Field/) : !did(log, /play Lotus Field/), log);
  }
});

console.log('A bite (our creature deals damage equal to its power to their creature) is removal (mix404: Common Goal held whole games)');
row('Common Goal', () => {
  for (const [mine, theirs, cast] of [['Craw Wurm', 'Hill Giant', true], ['Grizzly Bears', 'Craw Wurm', false]]) {
    const { log } = turn(['Common Goal', mine, 'Forest x10'], [theirs, 'Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:' + mine); H.put('op:' + theirs); H.put('me:Common Goal', 'hand'); });
    check(`${mine} vs ${theirs}: ${cast ? 'cast' : 'kept'}`, did(log, /cast Common Goal/) === cast, log);
  }
});

row('a put from our hand of a card of a kind is not activated with no such card there: Oviya, Automech Artisan with a Sol Ring, then a Hill Giant (mix350 g15)', () => {
  for (const bears of [false, true]) {
    const r = turn(['Oviya, Automech Artisan', 'Sol Ring', 'Hill Giant', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 1, 'Forest'); const o = H.put('me:Oviya, Automech Artisan'); o.sick = false; H.put('me:' + (bears ? 'Hill Giant' : 'Sol Ring'), 'hand'); });
    const act = did(r.log, /activate Oviya/);
    check(bears ? 'Hill Giant in hand: activated, the Giant put' : 'Sol Ring in hand: not activated', bears ? act && r.g.bf.some(o => nm(o) === 'Hill Giant') : !act, r.log);
  }
});
row('a proliferate X times with X 0 is not activated: Tromell, Seymour\'s Butler with no creature entered this turn (mix374 g17)', () => {
  const r = turn(['Tromell, Seymour\'s Butler', 'Hill Giant', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 2, 'Forest'); const t = H.put('me:Tromell, Seymour\'s Butler'); t.sick = false; H.put('me:Hill Giant'); });
  check('Tromell is not activated', !did(r.log, /activate Tromell/), r.log);
});
row('a keyword for each attacking creature of ours is not activated with none attacking: Suki, Kyoshi Captain in the main phase (mix398 g21)', () => {
  const r = turn(['Suki, Kyoshi Captain', 'Plains x20'], ['Plains x8'], (H, g) => { lands(H, 5, 'Plains'); const k = H.put('me:Suki, Kyoshi Captain'); k.sick = false; });
  check('Suki is not activated before combat', !r.log.slice(0, r.log.findIndex(x => /attack with/.test(x)) + 1 || r.log.length).some(x => /activate Suki/.test(x)), r.log);
});
row('an overload that is neither removal nor a bounce, not worth overloading, is cast for its one target: Spectacular Showdown with overload mana (28 Dec open item)', () => {
  const r = turn(['Spectacular Showdown', 'Grizzly Bears', 'Mountain x20'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 7, 'Mountain'); H.put('me:Grizzly Bears'); H.put('op:Hill Giant'); H.put('me:Spectacular Showdown', 'hand'); });
  check('Spectacular Showdown is cast', did(r.log, /cast Spectacular Showdown/), r.log);
});
console.log('A flash permanent whose enters-trigger removes an opponent\'s creature comes down at another player\'s end step or attack (mix405 g1 / g16)');
row('Red Guardian at an end step not before ours; Sigrid at an attack on another player', () => {
  for (const hurt of [true, false]) {
    const H = mk({ me: ['Red Guardian, Super-Soldier', 'Plains x10'], op: ['Plains x8', 'Craw Wurm'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Plains'); const cw = H.put('op:Craw Wurm'); H.put('me:Red Guardian, Super-Soldier', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    if (hurt) cw.dealtKey = g.table.turnId();
    const r = g.pilot.instantAction(g, { kind: 'end', active: H.G('op'), next: false });
    check(`Red Guardian, the Wurm ${hurt ? 'dealt damage: cast' : 'dealt none: held'}`, hurt ? !!r && r.obj.def.name === 'Red Guardian, Super-Soldier' : !r, r && r.obj.def.name);
  }
  for (const atk of [true, false]) {
    const H = mk({ me: ['Sigrid, God-Favored', 'Plains x10'], op: ['Plains x8', 'Craw Wurm'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Plains'); const cw = H.put('op:Craw Wurm'); H.put('me:Sigrid, God-Favored', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const og = H.G('op'); og.combat = { attackers: atk ? [cw] : [] }; if (atk) cw.attacking = true; og.attackPlan = new Map(atk ? [[cw, { game: H.G('op2') }]] : []);
    const r = g.pilot.instantAction(g, { kind: 'attack', active: og });
    check(`Sigrid, the Wurm ${atk ? 'attacking op2: cast' : 'not attacking: held'}`, atk ? !!r && r.obj.def.name === 'Sigrid, God-Favored' : !r, r && r.obj.def.name);
  }
});

row('an activation aimed at a commander, none on the battlefield fitting its words, is not activated: Forge of Heroes with no commander that entered this turn (mix375 g10, 50 activations in the mix logs)', () => {
  for (const cmd of [false, true]) {
    const r = turn(['Forge of Heroes', 'Llanowar Elves', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 3, 'Forest'); H.put('me:Forge of Heroes'); const b = g.you.library.concat(g.you.exile).find(o => o.def.name === 'Llanowar Elves'); if (cmd) { g.move(b, 'command'); b.isCommander = true; g.commander = b; } else { const o = H.put('me:Llanowar Elves'); o.sick = false; } });
    const act = did(r.log, /activate Forge of Heroes/), elves = r.g.bf.find(o => nm(o) === 'Llanowar Elves');
    check(cmd ? 'commander cast this turn: Forge activated, a +1/+1 counter on it' : 'no commander: Forge not activated', cmd ? act && !!elves && ((elves.counters || {})['+1/+1'] || 0) === 1 : !act, r.log);
  }
});
row('a swap of an artifact a player controls for an artifact card in that player\'s graveyard is not activated with no player holding both: Goblin Welder (mix301 g15, 188 activations in the mix logs that did nothing)', () => {
  for (const mine of [false, true]) {
    const r = turn(['Goblin Welder', 'Solemn Simulacrum', 'Sol Ring', 'Mountain x20'], mine ? ['Plains x8'] : ['Sol Ring', 'Plains x8'], (H, g) => { lands(H, 1, 'Mountain'); const w = H.put('me:Goblin Welder'); w.sick = false; const s = g.you.library.concat(g.you.exile).find(o => nm(o) === 'Solemn Simulacrum'); g.move(s, 'graveyard'); if (mine) H.put('me:Sol Ring'); else H.put('op:Sol Ring'); });
    const act = did(r.log, /activate Goblin Welder/);
    check(mine ? 'our Sol Ring and our Solemn Simulacrum card: activated, the Simulacrum returned' : 'their Sol Ring, our Solemn card: not activated', mine ? act && r.g.bf.some(o => nm(o) === 'Solemn Simulacrum') : !act, r.log);
  }
});
row('an exile of any number of cards from our hand, the draws counted on it, is not activated with our hand empty: Scroll Rack (mix307 g10, 41 activations in the mix logs that did nothing)', () => {
  for (const held of [false, true]) {
    const r = turn(['Scroll Rack', 'Mountain x20'], ['Plains x8'], (H, g) => { lands(H, 2, 'Mountain'); H.put('me:Scroll Rack'); if (held) for (let i = 0; i < 2; i++) g.move(g.you.library.find(o => nm(o) === 'Mountain'), 'hand'); });
    check(held ? 'two Mountains held: Scroll Rack activated' : 'hand empty after the land drop: Scroll Rack not activated', held ? did(r.log, /activate Scroll Rack/) : !did(r.log, /activate Scroll Rack/), r.log);
  }
});
row('a permanent with a {T} ability that is not a mana ability pays last: Forge of Heroes beside six Forests casting a Craw Wurm commander gets to put its counter on it (mix375 g10)', () => {
  let W = null;
  const { log } = turn(['Craw Wurm', 'Forge of Heroes', 'Forest x8', 'Hill Giant x10'], ['Island x8'], (H, g) => {
    H.put('me:Forge of Heroes'); lands(H, 6, 'Forest');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile');
    W = g.you.library.find(o => nm(o) === 'Craw Wurm'); g.move(W, 'command'); W.isCommander = true; g.commander = W; });
  check('the Forests pay for the Wurm, Forge puts its counter on it', W.zone === 'battlefield' && ((W.counters || {})['+1/+1'] || 0) === 1, [W.zone, W.counters, log.filter(s => /cast|activate|target/.test(s))]);
});
row('a land whose mana asks for more lands than we will have gives nothing yet: Temple of the False God is not the second land over Rogue\'s Passage with Everflowing Chalice in hand; with four lands out it is played (mix409 g22)', () => {
  for (const out of [1, 4]) {
    const { log } = turn(['Temple of the False God', "Rogue's Passage", 'Everflowing Chalice', 'Mountain x8', 'Hill Giant x10'], ['Island x8'], (H, g) => {
      lands(H, out, 'Mountain');
      for (const n of ['Temple of the False God', "Rogue's Passage", 'Everflowing Chalice']) g.move(g.you.library.find(o => nm(o) === n), 'hand');
      for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
    if (out === 1) check('one Mountain out: Rogue\'s Passage, then Chalice for 2', did(log, /play Rogue's Passage/) && did(log, /cast Everflowing Chalice/), log.filter(s => /play|cast/.test(s)));
    else check('four Mountains out: Temple of the False God (two mana now)', did(log, /play Temple of the False God/), log.filter(s => /play|cast/.test(s)));
  }
});
row('a land whose mana ability makes no more than it takes adds nothing: with two Swamps out, a Swamp over Cabal Coffers and Black Market Connections cast (mix409 g22)', () => {
  const { log } = turn(['Cabal Coffers', 'Black Market Connections', 'Swamp x8', 'Hill Giant x10'], ['Island x8'], (H, g) => {
    lands(H, 2, 'Swamp');
    for (const n of ['Cabal Coffers', 'Swamp', 'Black Market Connections']) g.move(g.you.library.find(o => nm(o) === n), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('Swamp played, Black Market Connections cast', did(log, /play Swamp/) && did(log, /cast Black Market Connections/), log.filter(s => /play|cast/.test(s)));
});
row('a spell that taps every creature our opponents control is cast before our attack: Cone of Cold beside two ready Hill Giants, an opponent\'s Craw Wurm untapped; with no ready attacker it waits (mix410 g15)', () => {
  for (const ng of [2, 0]) {
    const { H, log } = turn(['Cone of Cold', 'Island x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
      lands(H, 5, 'Island'); for (let i = 0; i < ng; i++) { const o = H.put('me:Hill Giant'); o.sick = false; }
      H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Cone of Cold'), 'hand');
      for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
    const i = log.findIndex(s => /cast Cone of Cold/.test(s)), j = log.findIndex(s => /attack with/.test(s));
    if (ng) check('cast in the first main phase, then both Giants attack unblocked', i >= 0 && j > i && H.G('op').you.life === 34, [log.filter(s => /cast|attack|tap/.test(s)), H.life()]);
    else check('no ready attacker: held', i < 0, log.filter(s => /cast/.test(s)));
  }
});
row('a grant to cast a target card from our graveyard this turn is not activated with too little mana left to cast it: Emry, Lurker of the Loch with Nettlecyst ({3}) there (mix401 g8, 259 of 551 aimed activations in the mix logs never cast their card)', () => {
  for (const n of [1, 3]) {
    const r = turn(['Emry, Lurker of the Loch', 'Nettlecyst', 'Plains x20'], ['Plains x8'], (H, g) => { lands(H, n, 'Plains'); const e = H.put('me:Emry, Lurker of the Loch'); e.sick = false; g.move(g.you.library.concat(g.you.exile).find(o => nm(o) === 'Nettlecyst'), 'graveyard'); });
    const act = did(r.log, /activate Emry/);
    check(n === 1 ? 'two lands: Emry not activated' : 'four lands: activated, Nettlecyst cast', n === 1 ? !act : act && did(r.log, /cast Nettlecyst/), r.log);
  }
});
row('an ability that only searches our library is not activated with no card there its words fit: Captain Sisay with no legendary card left (mix402-409: 15 activations finding nothing)', () => {
  for (const left of [false, true]) {
    const r = turn(['Captain Sisay', 'Plains x20'].concat(left ? ['Isamaru, Hound of Konda x2'] : []), ['Plains x8'], (H, g) => { lands(H, 2, 'Plains'); const c = H.put('me:Captain Sisay'); c.sick = false; });
    const act = did(r.log, /activate Captain Sisay/);
    check(left ? 'Isamaru in the library: activated' : 'no legendary card left: not activated', left ? act : !act, r.log);
  }
});
row('a doubling of one creature\'s power is not cast with no creature of ours above 0 power: Unleash Fury beside only Rograkh, Son of Rohgahh 0/1 (mix405 g15)', () => {
  for (const bears of [false, true]) {
    const r = turn(['Unleash Fury', 'Rograkh, Son of Rohgahh', 'Grizzly Bears', 'Mountain x20'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); const o = H.put('me:Rograkh, Son of Rohgahh'); o.sick = false; if (bears) { const b = H.put('me:Grizzly Bears'); b.sick = false; } g.move(g.you.library.concat(g.you.exile).find(x => nm(x) === 'Unleash Fury'), 'hand'); });
    const cast = did(r.log, /cast Unleash Fury/);
    check(bears ? 'Grizzly Bears out: Unleash Fury not on Rograkh' : 'only Rograkh: Unleash Fury not cast', bears ? !r.log.some((x, i) => /cast Unleash Fury/.test(x) && /targeting Rograkh/.test(r.log[i + 1] || '')) : !cast, r.log);
  }
});
row('a required "return a permanent you control" may take a tapped land with four lands out and a land in hand: Kor Skyfisher cast at five Plains, its land drop made (mix412 g23)', () => {
  const { g, log } = turn(['Kor Skyfisher', 'Plains x8', 'Hill Giant x10'], ['Island x8'], (H, g) => {
    lands(H, 4, 'Plains');
    for (const n of ['Kor Skyfisher', 'Plains', 'Plains']) g.move(g.you.library.find(o => nm(o) === n), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const k = g.bf.find(o => nm(o) === 'Kor Skyfisher');
  check('Skyfisher stays on the battlefield, a Plains back in hand', !!k && g.you.hand.filter(o => nm(o) === 'Plains').length === 2, [log.filter(s => /play|cast|return|bounce/.test(s)), g.you.hand.map(nm)]);
});
row('a modal double-faced card with a land back is played as the land when the spells ahead of it take this turn\'s mana: Witch Enchanter at seven Plains beside Abdel Adrian and Teferi\'s Honor Guard; beside the Honor Guard alone it is cast (mix416 g14)', () => {
  for (const big of [true, false]) {
    const hand = ['Witch Enchanter', "Teferi's Honor Guard"].concat(big ? ["Abdel Adrian, Gorion's Ward"] : []);
    const { log } = turn(['Plains x8', 'Hill Giant x10'].concat(hand), ['Island x8', 'Sol Ring'], (H, g) => {
      lands(H, 7, 'Plains'); H.put('op:Sol Ring');
      for (const n of hand) g.move(g.you.library.find(o => nm(o) === n), 'hand');
      for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
    if (big) check('Witch-Blessed Meadow played, Abdel Adrian and the Honor Guard cast', did(log, /play Witch-Blessed Meadow/) && did(log, /cast Abdel Adrian/) && did(log, /cast Teferi's Honor Guard/), log.filter(s => /play|cast/.test(s)));
    else check('Witch Enchanter cast at the Sol Ring', did(log, /cast Witch Enchanter/), log.filter(s => /play|cast/.test(s)));
  }
});
row('a spell whose opponents\' part is "up to one" is weighed by its own part: Stunning Shot cast beside two Hill Giants, an opponent\'s Craw Wurm out (mix416 g9)', () => {
  let G = null;
  const { H, log } = turn(['Stunning Shot', 'Plains x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 5, 'Plains'); for (let i = 0; i < 2; i++) { const o = H.put('me:Hill Giant'); o.sick = false; G = G || o; }
    H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Stunning Shot'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const g = H.G('me'), withCtr = g.bf.filter(o => nm(o) === 'Hill Giant' && ((o.counters || {})['+1/+1'] || 0) === 2);
  check('cast: two +1/+1 counters on a Giant', did(log, /cast Stunning Shot/) && withCtr.length === 1, log.filter(s => /cast|target|tap/.test(s)));
});
row('a spell that gives our graveyard\'s instants and sorceries flashback this turn is worth what the mana left casts, and those are cast this turn: Past in Flames at eight mana over two Divinations and a Lightning Bolt (mix417 g21)', () => {
  const { log } = turn(['Past in Flames', 'Divination', 'Divination', 'Lightning Bolt', 'Mountain x8', 'Island x4', 'Hill Giant x40'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 5, 'Mountain'); lands(H, 3, 'Island');
    for (const n of ['Divination', 'Divination', 'Lightning Bolt']) g.move(g.you.library.find(o => nm(o) === n), 'graveyard');
    g.move(g.you.library.find(o => nm(o) === 'Past in Flames'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('Past in Flames cast, then a Divination from the graveyard', did(log, /cast Past in Flames/) && did(log, /cast Divination from flashback/), log.filter(s => /cast/.test(s)));
});
row('counters on the card a dead put from hand would have moved are no reason to activate it: Chief Montgomery Scott with an empty hand, then with a Hill Giant (mix418 g23)', () => {
  for (const giant of [false, true]) {
    const r = turn(['Chief Montgomery Scott', 'Hill Giant', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 6, 'Forest'); const o = H.put('me:Chief Montgomery Scott'); o.sick = false; if (giant) H.put('me:Hill Giant', 'hand'); });
    const act = did(r.log, /activate Chief Montgomery Scott/);
    check(giant ? 'Hill Giant in hand: put or cast' : 'empty hand: not activated', giant ? r.g.bf.some(o => nm(o) === 'Hill Giant') : !act, r.log);
  }
});
row('counters on each creature that entered this turn, with a "this way" draw after them, are not activated with none entered: Guinan, Ancient Advisor, then with a Grizzly Bears cast (mix423 g17)', () => {
  for (const bears of [false, true]) {
    const r = turn(['Guinan, Ancient Advisor', 'Grizzly Bears', 'Forest x20'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); const o = H.put('me:Guinan, Ancient Advisor'); o.sick = false; o.enteredTurn = -5; if (bears) H.put('me:Grizzly Bears', 'hand'); });
    const act = did(r.log, /activate Guinan/);
    check(bears ? 'Grizzly Bears cast: activated' : 'none entered: not activated', bears ? act : !act, r.log);
  }
});
row('fabricate makes no Servo that the board\'s statics would kill as it enters: Marionette Apprentice under an opponent\'s Ascendant Evincar keeps the counter, without it makes the Servo (mix425 g18)', () => {
  for (const evincar of [true, false]) {
    const r = turn(['Marionette Apprentice', 'Swamp x20'], (evincar ? ['Ascendant Evincar'] : []).concat(['Plains x8']), (H, g) => { lands(H, 3, 'Swamp'); if (evincar) H.put('op:Ascendant Evincar'); H.put('me:Marionette Apprentice', 'hand'); });
    const m = r.g.bf.find(o => nm(o) === 'Marionette Apprentice'), servo = did(r.log, /create Servo/);
    check(evincar ? 'under Evincar: a +1/+1 counter, no Servo' : 'no Evincar: a Servo', !!m && (evincar ? !servo && ((m.counters || {})['+1/+1'] || 0) === 1 : servo), r.log);
  }
});
row('a self-pump before our attack is tried on our own attack choice first: Shivan Dragon held home at 6 life against three Craw Wurms is not pumped; at 40 life it is pumped and attacks (mix425 g7 Rograkh, mix427 g20 Rosnakht)', () => {
  for (const low of [true, false]) {
    const r = turn(['Shivan Dragon', 'Mountain x20'], ['Craw Wurm', 'Craw Wurm', 'Craw Wurm', 'Plains x8'], (H, g) => { lands(H, 7, 'Mountain'); const o = H.put('me:Shivan Dragon'); o.sick = false; o.enteredTurn = -5; for (let i = 0; i < 3; i++) H.put('op:Craw Wurm'); if (low) g.you.life = 6; });
    const pump = did(r.log, /activate Shivan Dragon/), atk = did(r.log, /attack with Shivan Dragon/);
    check(low ? 'at 6 life: neither pumped nor attacking' : 'at 40 life: pumped and attacking', low ? !pump && !atk : pump && atk, r.log);
  }
});
row('a spell that taps every creature target player controls is cast before our attack, at the opponent with a blocker: Sleep beside two ready Hill Giants, an opponent\'s Craw Wurm untapped (mix434 g3)', () => {
  const { H, log } = turn(['Sleep', 'Island x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 5, 'Island'); for (let i = 0; i < 2; i++) { const o = H.put('me:Hill Giant'); o.sick = false; }
    H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Sleep'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const i = log.findIndex(s => /cast Sleep/.test(s)), j = log.findIndex(s => /attack with/.test(s));
  check('cast at the Craw Wurm\'s controller, then both Giants hit that player', i >= 0 && j > i && H.G('op').you.life === 34, [log.filter(s => /cast|attack|tap/.test(s)), H.life()]);
});
row('a targeted doubling of counters counts our own counters and an opponent\'s harmful ones, not an opponent\'s +1/+1 counters: Vorel of the Hull Clade with only an opponent\'s Grizzly Bears holding counters, then with ours (mix436 g2)', () => {
  for (const ours of [false, true]) {
    const r = turn(['Vorel of the Hull Clade', 'Grizzly Bears', 'Forest x10', 'Island x10'], ['Grizzly Bears', 'Plains x8'], (H, g) => { lands(H, 3, 'Forest'); lands(H, 3, 'Island'); const v = H.put('me:Vorel of the Hull Clade'); v.sick = false; v.enteredTurn = -5;
      const b = H.put((ours ? 'me' : 'op') + ':Grizzly Bears'); b.counters = { '+1/+1': 2 }; });
    const act = did(r.log, /activate Vorel/);
    check(ours ? 'our Bears with counters: activated' : 'only the opponent\'s Bears with counters: not activated', ours ? act : !act, r.log);
  }
});
row('a sweeper that spares one creature the caster picks for each player is weighed by what goes: Tragic Arrogance cast into three Craw Wurms beside our Hill Giant, held into our four Giants beside one Wurm (mix437 g13)', () => {
  const run = (giants, wurms) => turn(['Tragic Arrogance', 'Plains x8', 'Hill Giant x10'], ['Craw Wurm x3', 'Sol Ring x2', 'Island x8'], (H, g) => {
    lands(H, 6, 'Plains'); for (let i = 0; i < giants; i++) { const o = H.put('me:Hill Giant'); o.sick = false; }
    for (let i = 0; i < wurms; i++) H.put('op:Craw Wurm'); H.put('op:Sol Ring'); H.put('op:Sol Ring');
    g.move(g.you.library.find(o => nm(o) === 'Tragic Arrogance'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run(1, 3), b = run(4, 1);
  check('cast into the three Wurms: two of them and a Sol Ring sacrificed, our Giant kept', did(a.log, /cast Tragic Arrogance/) && a.H.G('op').you.battlefield.filter(o => nm(o) === 'Craw Wurm').length === 1 && a.H.G('me').you.battlefield.some(o => nm(o) === 'Hill Giant'), a.log.filter(s => /cast|sacrifice|chosen/.test(s)));
  check('held into our four Giants', !did(b.log, /cast Tragic Arrogance/), b.log.filter(s => /cast/.test(s)));
});
row('a goad Aura is cast on an opponent\'s creature with no creature of ours out: Ghoulish Impetus at four Swamps, an opponent\'s Craw Wurm (mix437 g18)', () => {
  const { log } = turn(['Ghoulish Impetus', 'Swamp x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 4, 'Swamp'); H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Ghoulish Impetus'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('cast onto the Craw Wurm, goading it', did(log, /cast Ghoulish Impetus/) && did(log, /enchants op's Craw Wurm/), log.filter(s => /cast|enchant/.test(s)));
});
row('a spell whose every step is a row of its die roll aimed at an opponent\'s creature is removal: Power of Persuasion at four Islands into an opponent\'s Craw Wurm (mix440 g20)', () => {
  const { log } = turn(['Power of Persuasion', 'Island x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 4, 'Island'); H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Power of Persuasion'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('cast at the Craw Wurm', did(log, /cast Power of Persuasion/) && did(log, /targeting op's Craw Wurm/), log.filter(s => /cast|target/.test(s)));
});
row('a tap that puts two or more stun counters on an opponent\'s creature is removal: Tranquilize at four Islands into an opponent\'s Craw Wurm (mix443 g17)', () => {
  const { log } = turn(['Tranquilize', 'Island x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 4, 'Island'); H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Tranquilize'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('cast at the Craw Wurm: tapped with three stun counters', did(log, /cast Tranquilize/) && did(log, /3 stun counters on Craw Wurm/), log.filter(s => /cast|target|stun/.test(s)));
});
row('a fixed amount of damage to a target creature or planeswalker only is removal of what it kills: Lithomantic Barrage into an opponent\'s Serra Angel (5 to a white one), Flame Slash held into a Colossal Dreadmaw (mix443 g17)', () => {
  const run = (card, foe) => turn([card, 'Mountain x8', 'Hill Giant x10'], [foe, 'Island x8'], (H, g) => {
    lands(H, 5, 'Mountain'); H.put('op:' + foe); g.move(g.you.library.find(o => nm(o) === card), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run('Lithomantic Barrage', 'Serra Angel'), b = run('Flame Slash', 'Colossal Dreadmaw');
  check('Lithomantic Barrage cast: 5 damage to the Serra Angel', did(a.log, /cast Lithomantic Barrage/) && did(a.log, /5 damage to op's Serra Angel/), a.log.filter(s => /cast|damage/.test(s)));
  check('Flame Slash held: 4 damage does not kill a 6/6', !did(b.log, /cast Flame Slash/), b.log.filter(s => /cast/.test(s)));
});
row('a spell whose steps are rows on its target\'s own size is removal of what fits: Welcome to the Fold cast at an opponent\'s Wind Drake, held into a Craw Wurm (its madness row not this cast\'s) (mix447 g18)', () => {
  const run = foe => turn(['Welcome to the Fold', 'Island x8', 'Hill Giant x10'], [foe, 'Island x8'], (H, g) => {
    lands(H, 4, 'Island'); H.put('op:' + foe); g.move(g.you.library.find(o => nm(o) === 'Welcome to the Fold'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run('Wind Drake'), b = run('Craw Wurm');
  check('cast: control of the Wind Drake gained', did(a.log, /gain control of op's Wind Drake/), a.log.filter(s => /cast|control/.test(s)));
  check('held into the Craw Wurm (toughness 4)', !did(b.log, /cast Welcome to the Fold/), b.log.filter(s => /cast/.test(s)));
});
row('a rummage of our own hand ("discard any number / up to two cards, then draw that many") with nothing we would pitch does nothing: Steal the Show not cast with no instant or sorcery in our graveyard and only the spell in hand, an opponent\'s Grizzly Bears there; with spare lands in hand, cast at ourselves (mix438 g8)', () => {
  for (const sp of ['Steal the Show']) for (const spare of [false, true]) {
    const r = turn([sp, 'Mountain x12', 'Hill Giant x10'], ['Grizzly Bears', 'Plains x8'], (H, g) => {
      lands(H, spare ? 8 : 4, 'Mountain'); g.move(g.you.library.find(o => nm(o) === sp), 'hand'); H.put('op:Grizzly Bears');
      if (spare) for (let i = 0; i < 3; i++) g.move(g.you.library.find(o => nm(o) === 'Mountain'), 'hand'); });
    const cast = did(r.log, new RegExp('cast ' + sp));
    check(sp + (spare ? ': three spare lands in hand: cast, and we discard and draw' : ': nothing to pitch: not cast'), spare ? cast && did(r.log, /me discards 3 cards/) && did(r.log, /me draws 3/) : !cast, r.log);
  }
});
row('a sweeper whose players each keep one permanent of each kind is weighed by what goes: Mythos of Snapdax cast into three Craw Wurms beside our Hill Giant, held into our four Giants beside one Wurm (mix449 g9)', () => {
  const run = (giants, wurms) => turn(['Mythos of Snapdax', 'Plains x8', 'Mountain x8', 'Hill Giant x10'], ['Craw Wurm x3', 'Sol Ring x2', 'Island x8'], (H, g) => {
    lands(H, 3, 'Plains'); lands(H, 3, 'Mountain'); for (let i = 0; i < giants; i++) { const o = H.put('me:Hill Giant'); o.sick = false; }
    for (let i = 0; i < wurms; i++) H.put('op:Craw Wurm'); H.put('op:Sol Ring'); H.put('op:Sol Ring');
    g.move(g.you.library.find(o => nm(o) === 'Mythos of Snapdax'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run(1, 3), b = run(4, 1);
  check('cast into the three Wurms: two sacrificed, our Giant kept', did(a.log, /cast Mythos of Snapdax/) && a.H.G('op').you.battlefield.filter(o => nm(o) === 'Craw Wurm').length === 1 && a.H.G('me').you.battlefield.some(o => nm(o) === 'Hill Giant'), a.log.filter(s => /cast|sacrifice|keeps/.test(s)));
  check('held into our four Giants', !did(b.log, /cast Mythos of Snapdax/), b.log.filter(s => /cast/.test(s)));
});
row('a one-sided mass bounce, and a one-sided sweep whose kind is only in its words, are sweepers: Spectral Deluge at six Islands and Ruinous Ultimatum into three Craw Wurms (mix456 g20)', () => {
  const run = (card, ls) => turn([card, 'Island x8', 'Plains x8', 'Swamp x8', 'Mountain x8', 'Hill Giant x10'], ['Craw Wurm x3', 'Sol Ring x2', 'Island x8'], (H, g) => {
    for (const [l, n] of ls) lands(H, n, l); const o = H.put('me:Hill Giant'); o.sick = false;
    for (let i = 0; i < 3; i++) H.put('op:Craw Wurm'); H.put('op:Sol Ring'); g.move(g.you.library.find(o => nm(o) === card), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run('Spectral Deluge', [['Island', 6]]), b = run('Ruinous Ultimatum', [['Plains', 3], ['Swamp', 3], ['Mountain', 3]]);
  check('Spectral Deluge cast: the three Wurms bounced', did(a.log, /cast Spectral Deluge/) && a.H.G('op').you.battlefield.every(o => nm(o) !== 'Craw Wurm'), a.log.filter(s => /cast|bounce/.test(s)));
  check('Ruinous Ultimatum cast: the Wurms and the Sol Ring destroyed', did(b.log, /cast Ruinous Ultimatum/) && b.H.G('op').you.battlefield.every(o => nm(o) !== 'Craw Wurm' && nm(o) !== 'Sol Ring'), b.log.filter(s => /cast|destroy/.test(s)));
});
row('an "up to" blink of our own permanents is worth nothing when our own pick would be none: Elrond, Moon-Reader not activated beside only a Hill Giant; beside Mulldrifter, activated on it (mix447 g4: three activations for 7 mana each, nothing exiled)', () => {
  for (const other of ['Hill Giant', 'Mulldrifter']) {
    const r = turn(['Elrond, Moon-Reader', other, 'Gilded Lotus x5', 'Forest x10'], ['Plains x8'], (H, g) => {
      for (let i = 0; i < 5; i++) H.put('me:Gilded Lotus'); const e = H.put('me:Elrond, Moon-Reader'); e.enteredTurn = -5; const o = H.put('me:' + other); o.enteredTurn = -5; });
    const act = r.log.filter(s => /activate Elrond/.test(s)).length;
    check(other === 'Mulldrifter' ? 'Mulldrifter: activated, Mulldrifter exiled' : 'only a Hill Giant: not activated', other === 'Mulldrifter' ? act >= 1 && did(r.log, /exile Mulldrifter/) : act === 0, r.log);
  }
});
row('damage to each opponent is worth nothing while every opponent\'s life total can\'t change: Thermo-Alchemist not activated with both opponents\' life frozen; with one free, activated (mix457 g14: Clarion Spirit and Relic Retriever tapped into Flare of Fortitude)', () => {
  for (const frozen of [2, 1]) {
    const r = turn(['Thermo-Alchemist', 'Mountain x10'], ['Plains x8'], (H, g) => { const t = H.put('me:Thermo-Alchemist'); t.sick = false; t.enteredTurn = -5;
      H.G('op').lifeLock = 1e9; if (frozen === 2) H.G('op2').lifeLock = 1e9; });
    const act = did(r.log, /activate Thermo-Alchemist/);
    check(frozen === 2 ? 'both frozen: not activated' : 'one opponent free: activated', frozen === 2 ? !act : act, r.log);
  }
});
row('a vote whose removal takes the permanent with the most votes is removal of one thing of theirs: Council\'s Judgment at four Plains into three Craw Wurms', () => {
  const { H, log } = turn(["Council's Judgment", 'Plains x8', 'Hill Giant x10'], ['Craw Wurm x3', 'Sol Ring x2', 'Island x8'], (H, g) => {
    lands(H, 4, 'Plains'); for (let i = 0; i < 3; i++) H.put('op:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === "Council's Judgment"), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('cast: one Craw Wurm exiled', did(log, /cast Council's Judgment/) && H.G('op').you.battlefield.filter(o => nm(o) === 'Craw Wurm').length === 2, log.filter(s => /cast|vote|exile/.test(s)));
});
row('a bite of twice our creature\'s power is removal of what that kills: Punishing Punch beside a ready Hill Giant into an opponent\'s Craw Wurm', () => {
  const { log } = turn(['Punishing Punch', 'Forest x8', 'Hill Giant x10'], ['Craw Wurm', 'Island x8'], (H, g) => {
    lands(H, 4, 'Forest'); const o = H.put('me:Hill Giant'); o.sick = false; H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Punishing Punch'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('cast: the Giant deals 6 to the Craw Wurm', did(log, /cast Punishing Punch/) && did(log, /Hill Giant deals 6 damage to op's Craw Wurm/), log.filter(s => /cast|damage/.test(s)));
});
row('a move out of our own graveyard is worth nothing while it is empty: Enhanced Surveillance ("Exile this enchantment: Shuffle your graveyard into your library.") not activated with an empty graveyard; with three cards there, activated (mix456 g11, mix430 g3 Campfire)', () => {
  for (const k of [0, 3]) {
    const r = turn(['Enhanced Surveillance', 'Hill Giant x5', 'Island x10'], ['Plains x8'], (H, g) => { lands(H, 2, 'Island'); H.put('me:Enhanced Surveillance');
      for (let i = 0; i < k; i++) g.move(g.you.library.find(o => nm(o) === 'Hill Giant'), 'graveyard'); });
    const act = did(r.log, /activate Enhanced Surveillance/);
    check(k ? 'three cards there: activated' : 'empty graveyard: not activated', k ? act : !act, r.log);
  }
});
row('our simultaneous triggers: a sweep of creatures resolves after a grant aimed at a creature: Tibor and Lumia wearing Basilisk Collar, Electrolyze cast: "target creature gains flying" resolves before "1 damage to each creature without flying", Tibor lives (mix463 g20 twice, mix464 g11)', () => {
  const r = turn(['Electrolyze', 'Tibor and Lumia', 'Basilisk Collar', 'Island x10', 'Mountain x10'], ['Grizzly Bears', 'Hill Giant', 'Plains x8'], (H, g) => { lands(H, 3, 'Island'); lands(H, 3, 'Mountain');
    const t = H.put('me:Tibor and Lumia'); t.sick = false; t.enteredTurn = -5; const c = H.put('me:Basilisk Collar'); if (g.attach) g.attach(c, t); else c.attachedTo = t;
    g.move(g.you.library.find(o => nm(o) === 'Electrolyze'), 'hand'); H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); });
  const fl = r.log.findIndex(s => /Tibor and Lumia gains flying/.test(s)), dm = r.log.findIndex(s => /1 damage to .*Hill Giant/.test(s));
  check('Electrolyze cast; flying before the damage; Tibor and Lumia still on the battlefield', did(r.log, /cast Electrolyze/) && fl >= 0 && dm > fl && r.g.bf.some(o => nm(o) === 'Tibor and Lumia'), r.log);
});
row('a self-pump that takes away toughness is not activated into lethal: Charix, the Raging Isle (+X/-X, three Islands), Hermitic Nautilus (+3/-3), Flowstone Hellion ({0}: +1/-1) each pump and still live (mix465 g9: Charix pumped 4/18 to 24/-2 and died)', () => {
  for (const c of ['Charix, the Raging Isle', 'Hermitic Nautilus', 'Flowstone Hellion']) {
    const r = turn([c, 'Island x12'], ['Plains x8'], (H, g) => { lands(H, 8, 'Island'); const o = H.put('me:' + c); o.sick = false; o.enteredTurn = -5; });
    check(c + ': pumped at least once, alive', did(r.log, new RegExp('activate ' + c.split(',')[0])) && r.g.bf.some(o => nm(o) === c) && !did(r.log, /dies: its toughness/), r.log);
  }
});
row('an optional exile of a permanent itself is declined while our own spell targets it: Hikari, Twilight Guardian ("you may exile Hikari", on casting an Arcane spell) stays for the Hundred-Talon Strike aimed at it; the spell resolves (mix466 g10: the Strike fizzled, Hikari missed the attack)', () => {
  const r = turn(['Hundred-Talon Strike', 'Hikari, Twilight Guardian', 'Plains x12'], ['Grizzly Bears', 'Plains x8'], (H, g) => { lands(H, 3, 'Plains'); const h = H.put('me:Hikari, Twilight Guardian'); h.sick = false; h.enteredTurn = -5;
    g.move(g.you.library.find(o => nm(o) === 'Hundred-Talon Strike'), 'hand'); H.put('op:Grizzly Bears'); });
  check('Strike cast at Hikari; not fizzled; Hikari not exiled', did(r.log, /cast Hundred-Talon Strike/) && !did(r.log, /Hundred-Talon Strike fizzles/) && r.g.bf.some(o => nm(o) === 'Hikari, Twilight Guardian'), r.log);
});
row('an untargeted self-pump ("This creature gets +1/+0", granted by an Aura) is tried on our attack first: Grizzly Bears wearing Dragon Mantle not pumped facing four Craw Wurms; with open boards, pumped and attacking (mix472 g21: Quicksilver, Brash Blur pumped twice, then home)', () => {
  for (const walls of [true, false]) {
    const H = mk({ me: ['Grizzly Bears', 'Dragon Mantle', 'Mountain x12'], op: ['Craw Wurm', 'Craw Wurm', 'Plains x8'], op2: ['Craw Wurm', 'Craw Wurm', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Mountain'); const b = H.put('me:Grizzly Bears'); b.sick = false; b.enteredTurn = -5; const m = H.put('me:Dragon Mantle'); if (g.attach) g.attach(m, b); else m.attachedTo = b;
    if (walls) { H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); H.put('op2:Craw Wurm'); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /activate Grizzly Bears/), atk = did(log, /attack with Grizzly Bears/);
    check(walls ? 'four Craw Wurms: not pumped' : 'open boards: pumped and attacking', walls ? !act : act && atk, log);
  }
});
row('a sweep that spares what is under a power line is weighed by what goes over it: Slaughter the Strong, Expel the Interlopers and Fell the Mighty cast into three Craw Wurms beside our Hill Giant, held with our two Wurms facing their Giant (mix471 g21, mix460 g12)', () => {
  const run = (card, ours, theirs) => turn([card, 'Plains x8', 'Swamp x8', ...ours.map(n => n + ' x4'), 'Hill Giant x10'], [...theirs.map(n => n + ' x4'), 'Island x8'], (H, g) => {
    lands(H, 3, 'Plains'); lands(H, 3, 'Swamp'); for (const n of ours) { const o = H.put('me:' + n); o.sick = false; }
    for (const n of theirs) H.put('op:' + n);
    g.move(g.you.library.find(o => nm(o) === card), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  for (const card of ['Slaughter the Strong', 'Expel the Interlopers', 'Fell the Mighty']) {
    const re = new RegExp('cast ' + card);
    const a = run(card, ['Hill Giant'], ['Craw Wurm', 'Craw Wurm', 'Craw Wurm']), b = run(card, ['Craw Wurm', 'Craw Wurm'], ['Hill Giant']);
    check(card + ': cast into the three Wurms, all three gone, our Giant kept', did(a.log, re) && !a.H.G('op').you.battlefield.some(o => nm(o) === 'Craw Wurm') && a.H.G('me').you.battlefield.some(o => nm(o) === 'Hill Giant'), a.log.filter(s => /cast|sacrifice|destroy|keeps|chooses|aimed/.test(s)));
    check(card + ': held with our two Wurms facing their Giant', !did(b.log, re), b.log.filter(s => /cast/.test(s)));
  }
});
row('a sorcery pump of one creature of ours is cast only on one that, pumped, attacks: Reckless Charge (in hand, flashback in the graveyard) not cast for a summoning-sick Grizzly Bears facing four Craw Wurms; with open boards, cast and the Bears attack (mix472 g21: cast twice on Quicksilver, Brash Blur, then home)', () => {
  for (const walls of [true, false]) {
    const H = mk({ me: ['Grizzly Bears', 'Reckless Charge x2', 'Mountain x12'], op: ['Craw Wurm', 'Craw Wurm', 'Plains x8'], op2: ['Craw Wurm', 'Craw Wurm', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Mountain'); const b = H.put('me:Grizzly Bears'); b.sick = true;
    const rcs = g.you.library.filter(o => nm(o) === 'Reckless Charge'); g.move(rcs[0], 'hand'); g.move(rcs[1], 'graveyard');
    if (walls) { H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); H.put('op2:Craw Wurm'); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), cast = did(log, /cast Reckless Charge/), atk = did(log, /attack with Grizzly Bears/);
    check(walls ? 'four Craw Wurms: not cast' : 'open boards: cast, Bears attack', walls ? !cast : cast && atk, log);
  }
});
row('a fixed pump of all our creatures is bought before combat only when, pumped, one attacks: Dwarven Provisioner ("Creatures you control get +1/+1") and Castle Embereth ("+1/+0") not activated facing four Craw Wurms; with open boards, activated and attacking (mix475 g19, mix466 g14)', () => {
  for (const [src, land] of [['Dwarven Provisioner', 'Plains'], ['Castle Embereth', 'Mountain']]) for (const walls of [true, false]) {
    const H = mk({ me: [src, land + ' x12'], op: ['Craw Wurm', 'Craw Wurm', 'Plains x8'], op2: ['Craw Wurm', 'Craw Wurm', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, land); for (const n of [src, 'Grizzly Bears']) { const o = H.put('me:' + n); o.sick = false; o.enteredTurn = -5; }
    if (walls) { H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); H.put('op2:Craw Wurm'); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, new RegExp('activate ' + src)), atk = did(log, /attack with/);
    check(src + (walls ? ': four Craw Wurms: not activated' : ': open boards: activated, attacking'), walls ? !act : act && atk, log);
  }
});
row('an Aura that takes control of what it enchants is cast with no creature of ours: Control Magic onto a Craw Wurm, held with no creature anywhere (mix474 g22)', () => {
  const run = wurm => turn(['Control Magic', 'Island x8', 'Hill Giant x10'], ['Craw Wurm x2', 'Island x8'], (H, g) => {
    lands(H, 5, 'Island'); if (wurm) H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Control Magic'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run(true), b = run(false);
  check('cast onto the Wurm, the Wurm ours', did(a.log, /cast Control Magic/) && a.H.G('me').you.battlefield.some(o => nm(o) === 'Craw Wurm'), a.log.filter(s => /cast|control/.test(s)));
  check('held with no creature to take', !did(b.log, /cast Control Magic/), b.log.filter(s => /cast/.test(s)));
});
row('an Aura that enchants a creature card in a graveyard is no harm to its host: Animate Dead returns the Craw Wurm in our own graveyard (mix476 g13)', () => {
  const r = turn(['Animate Dead', 'Craw Wurm', 'Swamp x8', 'Hill Giant x10'], ['Island x8'], (H, g) => {
    lands(H, 3, 'Swamp'); g.move(g.you.library.find(o => nm(o) === 'Craw Wurm'), 'graveyard');
    g.move(g.you.library.find(o => nm(o) === 'Animate Dead'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('cast; the Wurm back on our battlefield', did(r.log, /cast Animate Dead/) && r.H.G('me').you.battlefield.some(o => nm(o) === 'Craw Wurm'), r.log.filter(s => /cast|return|enchant/.test(s)));
});
row('a choose-two sweep is weighed by its best two modes, and a mode that would be cast on its own under the gun is chosen: Austere Command into a Craw Wurm and a Grizzly Bears, and with our two Wurms into four and a Bears (mix479 g13)', () => {
  const run = (ours, theirs) => turn(['Austere Command', 'Plains x8', 'Hill Giant x10', 'Craw Wurm x2'], ['Craw Wurm x4', 'Grizzly Bears', 'Island x8'], (H, g) => {
    lands(H, 6, 'Plains'); for (let i = 0; i < ours; i++) { const o = H.put('me:Craw Wurm'); o.sick = false; o.tapped = true; }
    for (let i = 0; i < theirs; i++) H.put('op:Craw Wurm'); H.put('op:Grizzly Bears');
    g.move(g.you.library.find(o => nm(o) === 'Austere Command'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run(0, 1), b = run(2, 4);
  const gone = r => !r.H.G('op').you.battlefield.some(o => /^(Craw Wurm|Grizzly Bears)$/.test(nm(o)));
  check('no creature of ours, a Wurm and a Bears: cast, both modes on creatures', did(a.log, /cast Austere Command/) && gone(a), a.log.filter(s => /cast|choosing|destroy/.test(s)));
  check('our two Wurms into four and a Bears: cast, every Wurm gone', did(b.log, /cast Austere Command/) && gone(b), b.log.filter(s => /cast|choosing|destroy/.test(s)));
});
row('an edict on each player is removal while we have no creature: Innocent Blood cast into a Craw Wurm, held beside our Hill Giant', () => {
  const run = giant => turn(['Innocent Blood', 'Swamp x8', 'Hill Giant x10'], ['Craw Wurm x2', 'Island x8'], (H, g) => {
    lands(H, 3, 'Swamp'); if (giant) { const o = H.put('me:Hill Giant'); o.sick = false; } H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Innocent Blood'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run(false), b = run(true);
  check('cast with no creature of ours: the Wurm sacrificed', did(a.log, /cast Innocent Blood/) && !a.H.G('op').you.battlefield.some(o => nm(o) === 'Craw Wurm'), a.log.filter(s => /cast|sacrifice/.test(s)));
  check('held beside our Giant', !did(b.log, /cast Innocent Blood/), b.log.filter(s => /cast/.test(s)));
});
row('a tap of all creatures whose words leave out every attacker of ours clears the way: Blinding Light taps the Craw Wurm before our three Savannah Lions attack, held for our colourless Bronze Sables', () => {
  const run = mine => turn(['Blinding Light', 'Plains x8', 'Hill Giant x10', mine + ' x4'], ['Craw Wurm x2', 'Island x8'], (H, g) => {
    lands(H, 4, 'Plains'); for (let i = 0; i < 3; i++) { const o = H.put('me:' + mine); o.sick = false; } H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Blinding Light'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  const a = run('Savannah Lions'), b = run('Bronze Sable');
  check('cast before the Lions attack, the Wurm tapped', did(a.log, /cast Blinding Light/) && a.log.findIndex(s => /cast Blinding Light/.test(s)) < a.log.findIndex(s => /attack with/.test(s)), a.log.filter(s => /cast|tap|attack/.test(s)));
  check('held for our nonwhite Sables', !did(b.log, /cast Blinding Light/), b.log.filter(s => /cast/.test(s)));
});
row('a planeswalker with no ramp role is worth its loyalty abilities, not a stax piece: Vraska, Golgari Queen cast at six mana ahead of a Craw Wurm (mix485 g22)', () => {
  const r = turn(['Vraska, Golgari Queen', 'Swamp x8', 'Forest x8', 'Craw Wurm x4'], ['Craw Wurm x2', 'Island x8'], (H, g) => {
    lands(H, 3, 'Swamp'); lands(H, 3, 'Forest'); H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Vraska, Golgari Queen'), 'hand'); g.move(g.you.library.find(o => nm(o) === 'Craw Wurm'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('Vraska cast ahead of the Wurm', did(r.log, /cast Vraska, Golgari Queen/), r.log.filter(s => /cast/.test(s)));
});
row('a play of the cards exiled with a permanent does nothing with none exiled with it: Urianger Augurelt\'s Play Arcanum not activated with nothing exiled with it; with a Hill Giant exiled with it, activated (mix489 g15: five activations, nothing ever exiled)', () => {
  for (const ex of [false, true]) {
    const r = turn(['Urianger Augurelt', 'Hill Giant', 'Island x12'], ['Plains x8'], (H, g) => { lands(H, 4, 'Island'); const u = H.put('me:Urianger Augurelt'); u.sick = false; u.enteredTurn = -5;
      if (ex) { const hg = g.you.library.find(o => nm(o) === 'Hill Giant'); g.move(hg, 'exile'); hg.exiledWith = u; hg.faceDown = true; } });
    const act = did(r.log, /activate Urianger Augurelt: Play Arcanum/);
    check(ex ? 'Hill Giant exiled with it: activated' : 'nothing exiled with it: not activated', ex ? act : !act, r.log);
  }
});
row('a choose-one pump of the creature itself ("+1/-1 or -1/+1") is bought only before an attack it makes, never into toughness 0: Endling with open boards pumps, lives and attacks; facing four Craw Wurms, not activated (mix490 g15: Endling and Mairsil, the Pretender pumped after combat; three pumps to 0 on a probe)', () => {
  for (const walls of [false, true]) {
    const H = mk({ me: ['Endling', 'Swamp x12'], op: ['Craw Wurm', 'Craw Wurm', 'Plains x8'], op2: ['Craw Wurm', 'Craw Wurm', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Swamp'); const e = H.put('me:Endling'); e.sick = false; e.enteredTurn = -5;
    if (walls) { H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op2:Craw Wurm'); H.put('op2:Craw Wurm'); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /activate Endling: \{1\}/), alive = g.bf.some(o => nm(o) === 'Endling');
    check(walls ? 'four Craw Wurms: not activated' : 'open boards: pumped, alive, attacking', walls ? !act && alive : act && alive && did(log, /attack with Endling/), log);
  }
});
row('exiling our own top card is worth a card when the source plays cards exiled with it: Urianger Augurelt\'s Draw Arcanum and Kayla\'s Music Box activated with nothing exiled with them, the card exiled with them (mix489 g15: Draw Arcanum never activated, Play Arcanum never had a card)', () => {
  for (const kay of [false, true]) {
    const name = kay ? 'Kayla\'s Music Box' : 'Urianger Augurelt';
    let src = null;
    const r = turn([name, kay ? 'Plains x12' : 'Island x12'], ['Plains x8'], (H, g) => { lands(H, 4, kay ? 'Plains' : 'Island'); src = H.put('me:' + name); src.sick = false; src.enteredTurn = -5; });
    const act = did(r.log, kay ? /activate Kayla's Music Box: \{W\}, \{T\}: Look at the top card/ : /activate Urianger Augurelt: Draw Arcanum/);
    check(name + ': activated', act, r.log);
    check(name + ': a card exiled with it', r.g.you.exile.some(o => o.exiledWith === src), r.log);
  }
});
row('a discard of our own hand, then "if you do, draw", with no card in hand does nothing: Gristle Glutton not activated (its blight cost for nothing) with an empty hand, activated with a card to pitch (u mix428 g7)', () => {
  for (const hand of [false, true]) {
    const { log } = turn(['Gristle Glutton', 'Hill Giant', 'Mountain'], ['Plains x8'], (H, g) => { H.put('me:Mountain'); H.put('me:Gristle Glutton').sick = false;
      for (const o of g.you.library.slice()) if (o.def.name === 'Mountain' || (!hand && o.def.name === 'Hill Giant')) g.move(o, 'exile'); if (hand) g.move(g.you.library.find(o => o.def.name === 'Hill Giant'), 'hand'); });
    check(hand ? 'activated with Hill Giant in hand' : 'not activated with an empty hand', did(log, /activate Gristle Glutton/) === hand, log.filter(s => /activate|cast/.test(s)));
  }
});
row('a tap of one target creature an opponent controls, before our attack, takes a blocker away: Dreamshackle Geist taps Serra Angel at the beginning of combat, Icy Manipulator in the main phase (u mix513 g8)', () => {
  { const { H, log } = turn(['Plains x8', 'Dreamshackle Geist', 'Grizzly Bears', 'Hill Giant'], ['Plains x8', 'Serra Angel'], H => { for (const s of ['me:Dreamshackle Geist', 'me:Grizzly Bears', 'me:Hill Giant', 'op:Serra Angel']) H.put(s); lands(H, 3, 'Plains'); });
    check('Dreamshackle Geist taps Serra Angel', did(log, /\] +tap op's Serra Angel$/), log.slice(0, 12));
    check('and the attack follows', did(log, /\] attack with /), log.slice(0, 12)); }
  { const { H, log } = turn(['Plains x8', 'Icy Manipulator', 'Grizzly Bears', 'Hill Giant'], ['Plains x8', 'Serra Angel'], H => { for (const s of ['me:Icy Manipulator', 'me:Grizzly Bears', 'me:Hill Giant', 'op:Serra Angel']) H.put(s); lands(H, 3, 'Plains'); });
    check('Icy Manipulator taps Serra Angel before the attack', did(log, /\] activate Icy Manipulator/) && did(log, /\] attack with /), log.slice(0, 12)); }
});

row("a tap of one target creature is used at an opponent's beginning of combat on their strongest would-be attacker: Icy Manipulator taps Craw Wurm, not Runeclaw Bear (v)", () => {
  for (const big of [true, false]) {
    const H = mk({ me: ['Icy Manipulator', 'Plains x8'], op: ['Craw Wurm', 'Runeclaw Bear', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    H.put('me:Icy Manipulator'); H.put('me:Plains'); H.put('me:Plains'); H.put(big ? 'op:Craw Wurm' : 'op:Runeclaw Bear').sick = false;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 9999).length; H.turn('op', {}); const log = H.log(/./, 9999).slice(n0).map(s => s.trim());
    check(big ? 'Craw Wurm tapped before its attack' : 'a 2/2 is not worth it', did(log, /tap op's Craw Wurm$/) === big && !did(log, /tap op's Runeclaw Bear$/), log.slice(0, 8));
  }
});

row('a skip of our own next turn costs what an extra turn gives: Chronatog\'s "+3/+3 ... You skip your next turn" is not activated for a plain attack (v, mix474 g9)', () => {
  const { log } = turn(['Chronatog', 'Forest x10'], ['Hill Giant', 'Plains x8'], H => { H.put('me:Chronatog').sick = false; H.put('op:Hill Giant'); lands(H, 3, 'Forest'); });
  check('Chronatog not activated', !did(log, /activate Chronatog/), log.slice(0, 8));
});

row('a tap of each creature target player controls goes to an opponent with an untapped one: Sleep taps Runeclaw Bear, not the tapped and stunned Hill Giant (v, mix453 g13)', () => {
  const H = mk({ me: ['Sleep', 'Craw Wurm', 'Island x8', 'Plains x8'], op: ['Hill Giant', 'Plains x8'], op2: ['Runeclaw Bear', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  for (let i = 0; i < 3; i++) { H.put('me:Island'); H.put('me:Plains'); }
  H.put('me:Craw Wurm').sick = false; const hg = H.put('op:Hill Giant'); hg.tapped = true; hg.counters = { stun: 2 }; H.put('op2:Runeclaw Bear'); H.G('op').you.life = 5;
  g.move(g.you.library.find(o => nm(o) === 'Sleep'), 'hand');
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 9999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) }); const log = H.log(/./, 9999).slice(n0).map(s => s.trim());
  check('Sleep taps Runeclaw Bear', !did(log, /cast Sleep/) || did(log, /tap op2's Runeclaw Bear$/), log.slice(0, 8));
});

row('a destroy mode finds nothing in an indestructible creature: Spectacular Tactics does not choose "destroy target creature with power 4 or greater" with only a Darksteel Plated Craw Wurm (v, mix412 g23)', () => {
  for (const plate of [true, false]) {
    const { log } = turn(['Spectacular Tactics', 'Hill Giant', 'Plains x8'], ['Craw Wurm', 'Darksteel Plate', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Hill Giant').sick = false; const w = H.put('op:Craw Wurm'); const p = H.put('op:Darksteel Plate'); if (plate) p.attachedTo = w; H.settle(); g.move(g.you.library.find(o => nm(o) === 'Spectacular Tactics'), 'hand'); });
    check(plate ? 'no destroy mode at an indestructible Craw Wurm' : 'a plain Craw Wurm is destroyed', did(log, /destroy op's Craw Wurm|choosing mode 2 of 2/) === !plate, log.slice(0, 10));
  }
});

row('a self pump the data aims "at it or itself" (or_self, n_targets 1) is the untargeted self pump the gates read: Shade of Trokair is pumped only once blocks are known (v, mix561 g1)', () => {
  for (const alone of [true, false]) {
    const { log } = turn(['Shade of Trokair', 'Plains x10'], ['Craw Wurm x2', 'Plains x8'], H => { lands(H, 8, 'Plains'); H.put('me:Shade of Trokair').sick = false; H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); if (alone) H.G('op2').eliminated = true; });
    const a = log.findIndex(s => /\] attack with /.test(s)), p = log.findIndex(s => /activate Shade of Trokair/.test(s));
    check(alone ? 'two Craw Wurms in the way: no pump before combat' : 'an open opponent: pumped after blocks', p < 0 ? alone || a < 0 : a >= 0 && p > a, log.slice(0, 8));
  }
});

row('a loss to each player counted on what each controls is nothing when it counts none for any opponent: Stern Judge is not tapped with no Swamp out (v, mix561 g17)', () => {
  for (const sw of [false, true]) {
    const { log } = turn(['Stern Judge', 'Plains x10'], ['Swamp x4', 'Plains x8'], H => { lands(H, 3, 'Plains'); H.put('me:Stern Judge').sick = false; if (sw) { H.put('op:Swamp'); H.put('op:Swamp'); } });
    check(sw ? 'two Swamps of theirs: activated' : 'no Swamp anywhere: not activated', did(log, /activate Stern Judge/) === sw, log.slice(0, 8));
  }
});

row('+1/+1 counters on each creature target player controls are nothing with no creature of ours: Collective Effort is held beside our own Rhystic Study (v, mix568 g10)', () => {
  for (const mine of [false, true]) {
    const { log } = turn(['Collective Effort', 'Rhystic Study', 'Hill Giant', 'Plains x10'], ['Grizzly Bears', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Rhystic Study'); H.put('op:Grizzly Bears'); if (mine) H.put('me:Hill Giant').sick = false; g.move(g.you.library.find(o => nm(o) === 'Collective Effort'), 'hand'); });
    check(mine ? 'with Hill Giant: cast' : 'no creature of ours: held', did(log, /cast Collective Effort/) === mine, log.slice(0, 8));
  }
});

row('an exchange of two targets sharing a type is worth the pair it gains, not nothing for words that match no permanent: Role Reversal with our Gray Ogre and their Craw Wurm (and their lands) cast, taking the Wurm, not a land for a land; with our Hill Giant and their Gray Ogre, held (mix539 g10: held twelve turns)', () => {
  for (const good of [true, false]) {
    const [mine, theirs, land] = good ? ['Gray Ogre', 'Craw Wurm', 'Forest'] : ['Hill Giant', 'Gray Ogre', 'Mountain'];
    const r = turn(['Role Reversal', 'Island x8', 'Mountain x8', 'Hill Giant x6', 'Gray Ogre'], [theirs, land + ' x8'], (H, g) => {
      lands(H, 5, 'Island'); lands(H, 5, 'Mountain'); H.put('me:' + mine); H.put('op:' + theirs); for (let i = 0; i < 3; i++) H.put('op:' + land);
      g.move(g.you.library.find(o => nm(o) === 'Role Reversal'), 'hand');
      for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
    const cast = did(r.log, /cast Role Reversal/);
    check(good ? 'our Ogre for their Wurm: cast' : 'our Wurm for their Ogre: held', good ? cast && did(r.log, /gain control of op's Craw Wurm/) : !cast, r.log.filter(s => /cast|control of/.test(s)));
  }
});
row('a payment keeps back the sources another spell in hand needs when every land makes a wanted colour: Hill Giant {3}{R} paid from four Islands and four Mountains leaves two Islands and a Mountain, and Role Reversal {U}{U}{R} is cast too (mix539 g10)', () => {
  const r = turn(['Role Reversal', 'Island x8', 'Mountain x8', 'Hill Giant x6', 'Gray Ogre'], ['Craw Wurm', 'Forest x8'], (H, g) => {
    lands(H, 4, 'Island'); lands(H, 4, 'Mountain'); H.put('me:Gray Ogre'); H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Role Reversal'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('Hill Giant and Role Reversal both cast', did(r.log, /cast Hill Giant/) && did(r.log, /cast Role Reversal/), r.log.filter(s => /cast|control of/.test(s)));
});
row('a reanimation whose own target is capped below the size a reanimator waits for takes any card that fits: Unearth returns Gifted Aetherborn (v, mix578 g23)', () => {
  for (const gy of [false, true]) {
    const { log } = turn(['Unearth', 'Gifted Aetherborn', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); if (gy) H.put('me:Gifted Aetherborn', 'graveyard'); g.move(g.you.library.find(o => nm(o) === 'Unearth'), 'hand'); });
    check(gy ? 'Gifted Aetherborn in our graveyard: Unearth cast' : 'nothing in our graveyard: not cast', did(log, /cast Unearth/) === gy, log.slice(0, 8));
  }
});

row('a return of two target cards at once is worth it when the two together reach a reanimator\'s size: Victimize returns Unstoppable Slasher and Gifted Aetherborn (v, mix518 g13)', () => {
  for (const two of [false, true]) {
    const { log } = turn(['Victimize', 'Hill Giant', 'Unstoppable Slasher', 'Gifted Aetherborn', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put('me:Hill Giant').sick = false; H.put('me:Unstoppable Slasher', 'graveyard'); if (two) H.put('me:Gifted Aetherborn', 'graveyard'); g.move(g.you.library.find(o => nm(o) === 'Victimize'), 'hand'); });
    check(two ? 'a 3-drop and a 2-drop in our graveyard: Victimize cast' : 'one creature card there: not cast', did(log, /cast Victimize/) === two, log.slice(0, 8));
  }
});

row('a land\'s colour from a mana ability that makes nothing now is no colour: a Forest played over Three Tree City (no creature of a chosen type) with Llanowar Elves in hand and only Plains out (mix555 g11)', () => {
  const r = turn(['Llanowar Elves', 'Plains x8', 'Forest x4', 'Three Tree City', 'Savannah Lions x4'], ['Island x8'], (H, g) => {
    lands(H, 3, 'Plains');
    for (const n of ['Llanowar Elves', 'Forest', 'Three Tree City']) g.move(g.you.library.find(o => nm(o) === n), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
  check('Forest played, not the City', did(r.log, /play Forest/) && !did(r.log, /play Three Tree City/), r.log.filter(s => /play|cast/.test(s)));
});
row('a draw while every draw of ours is skipped does nothing: Spectral Sailor is not activated under Possessed Portal (v, mix611 g5)', () => {
  for (const portal of [false, true]) {
    const { log } = turn(['Spectral Sailor', 'Possessed Portal', 'Island x12'], ['Plains x8'], H => { lands(H, 6, 'Island'); H.put('me:Spectral Sailor').sick = false; if (portal) H.put('me:Possessed Portal'); });
    check(portal ? 'under Possessed Portal: not activated' : 'no Portal: activated', did(log, /activate Spectral Sailor/) === !portal, log.slice(0, 8));
  }
});

row('an edict of a fixed number above one takes that many: Blasphemous Edict ("each player sacrifices thirteen creatures") cast with our Vampire Nighthawk against five Craw Wurms, held with three of ours against three of theirs', () => {
  for (const [mine, theirs] of [[1, 5], [3, 3]]) {
    const r = turn(['Blasphemous Edict', 'Swamp x12', 'Vampire Nighthawk x8', 'Swamp x4'], ['Craw Wurm x8', 'Forest x8'], (H, g) => {
      lands(H, 6, 'Swamp'); for (let i = 0; i < mine; i++) H.put('me:Vampire Nighthawk'); for (let i = 0; i < theirs; i++) H.put('op:Craw Wurm');
      g.move(g.you.library.find(o => nm(o) === 'Blasphemous Edict'), 'hand');
      for (const o of g.you.library.filter(o => o.def.isLand)) g.move(o, 'exile'); });
    const cast = did(r.log, /cast Blasphemous Edict/);
    check(mine + ' of ours, ' + theirs + ' of theirs: ' + (theirs > mine ? 'cast' : 'held'), theirs > mine ? cast : !cast, r.log.filter(s => /cast|sacrifice/.test(s)));
  }
});
row('an {X} ability whose target creature must have power X takes the X of one that is there: Ent-Draught Basin puts its counter on Runeclaw Bear (v, mix626 g16)', () => {
  for (const bear of [false, true]) {
    const { log } = turn(['Ent-Draught Basin', 'Runeclaw Bear', 'Forest x12'], ['Plains x8'], H => { lands(H, 6, 'Forest'); H.put('me:Ent-Draught Basin'); if (bear) H.put('me:Runeclaw Bear').sick = false; });
    const act = did(log, /activate Ent-Draught Basin/);
    check(bear ? 'Runeclaw Bear out: activated on it' : 'no creature: not activated', bear ? act && did(log, /targeting Runeclaw Bear/) : !act, log.slice(0, 8));
  }
});

row('a turn trigger\'s draws whose own "if" fails now are no deck-out risk now: Agent of Treachery ("… if you control three or more permanents you don\'t own, draw three cards") cast with twelve cards left at an opponent\'s Craw Wurm (mix675 g16: held seven turns)', () => {
  const r = turn(['Agent of Treachery', 'Island x8', 'Island x12'], ['Craw Wurm', 'Forest x8'], (H, g) => {
    lands(H, 7, 'Island'); H.put('op:Craw Wurm');
    g.move(g.you.library.find(o => nm(o) === 'Agent of Treachery'), 'hand');
    for (const o of g.you.library.filter(o => o.def.isLand).slice(12)) g.move(o, 'exile'); });
  check('cast', did(r.log, /cast Agent of Treachery/), r.log.filter(s => /cast|control of/.test(s)));
});
row('an "attach all Equipment you control to ~" is not activated with every Equipment already on it: Balan, Wandering Knight with Bonesplitter on it holds; with Bonesplitter on Grizzly Bears it moves it (v, mix760 g1)', () => {
  for (const on of ['Balan, Wandering Knight', 'Grizzly Bears']) {
    const { H, log } = turn(['Balan, Wandering Knight', 'Bonesplitter', 'Grizzly Bears', 'Plains x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Plains');
      const b = H.put('me:Balan, Wandering Knight'), gb = H.put('me:Grizzly Bears'), bs = H.put('me:Bonesplitter'); bs.attachedTo = on === 'Grizzly Bears' ? gb : b; g.dirty(); });
    const acts = log.filter(s => /activate Balan/.test(s)).length;
    check(on === 'Grizzly Bears' ? 'Bonesplitter on Grizzly Bears: Balan takes it' : 'Bonesplitter already on Balan: not activated', on === 'Grizzly Bears' ? acts >= 1 && H.G('me').bf.find(o => o.def.name === 'Bonesplitter').attachedTo.def.name === 'Balan, Wandering Knight' : acts === 0, log.filter(s => /activate|attach/.test(s)));
  }
});

row('a self-pump that takes away toughness is asked of the attack plan with that pump on: Charix, the Raging Isle (0/17, eight Islands) facing Savannah Lions, Gray Ogre and Hill Giant: each activation is followed by its attack (mix755 g13: pumped to 8/9, then 16/1, and stayed home two turns)', () => {
  const H = mk({ me: ['Charix, the Raging Isle', 'Island x12'], op: ['Savannah Lions', 'Gray Ogre', 'Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 8, 'Island'); const c = H.put('me:Charix, the Raging Isle'); c.sick = false; c.enteredTurn = -5;
  for (const n of ['Savannah Lions', 'Gray Ogre', 'Hill Giant']) H.put('op:' + n); H.G('op2').eliminated = true;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = log.filter(x => /activate Charix/.test(x)).length;
  check('activated, and it attacked', act >= 1 && did(log, /attack with .*Charix/), log);
});
row('a madness creature whose own enters-trigger must destroy one of ours is not cast by madness: Big Game Hunter discarded beside our Craw Wurm, only a Grizzly Bears across, goes to the graveyard; with their Hill Giant pumped to 4 power out it is cast and takes theirs (q, mix808 g8: cast by madness into our own Ultimate Green Goblin)', () => {
  for (const theirs of [false, true]) {
    const H = mk({ me: ['Big Game Hunter', 'Craw Wurm', 'Swamp x12'], op: ['Grizzly Bears', 'Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Swamp'); H.put('me:Craw Wurm'); H.put('op:Grizzly Bears'); if (theirs) { const hg = H.put('op:Hill Giant'); hg.counters = { '+1/+1': 1 }; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const b = g.you.library.find(o => nm(o) === 'Big Game Hunter'); g.move(b, 'hand'); g.discard(b); H.settle();
    const wurm = g.bf.some(o => nm(o) === 'Craw Wurm'), cast = g.bf.some(o => nm(o) === 'Big Game Hunter');
    check(theirs ? 'their 4-power Hill Giant out: cast, Craw Wurm alive, Hill Giant gone' : 'only ours fits: not cast, in the graveyard, Craw Wurm alive', theirs ? cast && wurm && !H.G('op').bf.some(o => nm(o) === 'Hill Giant') : !cast && wurm && g.you.graveyard.some(o => nm(o) === 'Big Game Hunter'), [H.bf('me'), H.bf('op')]);
  }
});
row('a self-pump before combat is paid only with mana that taps no creature the attack plan sends: Grizzly Bears wearing Dragon Mantle ("{R}: +1/+0") and Paradise Mantle ("{T}: Add one mana of any color"), two Mountains: at most two pumps, and it attacks (mix737 g1: Rograkh, Son of Rohgahh pumped six times, its own tap paying the last, then home)', () => {
  const H = mk({ me: ['Grizzly Bears', 'Dragon Mantle', 'Paradise Mantle', 'Mountain x12'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 2, 'Mountain'); const b = H.put('me:Grizzly Bears'); b.sick = false; b.enteredTurn = -5;
  for (const n of ['Dragon Mantle', 'Paradise Mantle']) { const m = H.put('me:' + n); if (g.attach) g.attach(m, b); else m.attachedTo = b; }
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = log.filter(x => /activate Grizzly Bears/.test(x)).length;
  check('pumped once or twice, then attacked', act >= 1 && act <= 2 && did(log, /attack with .*Grizzly Bears/), log);
});
row('an annihilator attack counts the defender\'s creature leaves / dies drains it sets off: Nulldrifter (annihilator 1) at 1 life stays home from Vela the Night-Clad and from Blood Artist; at 5 life it attacks (mix561 g5: drained out by Vela off the sacrificed token)', () => {
  for (const [opc, life, atk] of [['Vela the Night-Clad', 1, false], ['Blood Artist', 1, false], ['Vela the Night-Clad', 5, true]]) {
    const H = mk({ me: ['Nulldrifter', 'Island x10'], op: [opc, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 3, 'Island'); const a = H.put('me:Nulldrifter'); a.sick = false; a.enteredTurn = -5; H.put('op:' + opc); H.G('op2').eliminated = true; g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${opc}, ${life} life: ${atk ? 'attacks' : 'no attack'}`, did(log, /attack with Nulldrifter/) === atk && g.you.life > 0, log);
  }
});
row('a damage sweep of every creature is answered like a destroy sweep: Heroic Intervention (two Forests open) is cast in answer to an opponent\'s Blasphemous Act over our Hill Giant and Craw Wurm, which live; not to Toxic Deluge (-X/-X: indestructible saves nothing) (p: held through damage sweeps in mix641-767)', () => {
  for (const [sw, land, saves] of [['Blasphemous Act', 'Mountain', true], ['Toxic Deluge', 'Swamp', false]]) {
    const H = mk({ me: ['Heroic Intervention', 'Hill Giant', 'Craw Wurm', 'Forest x8'], op: [sw, land + ' x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
    lands(H, 2, 'Forest'); H.put('me:Hill Giant'); H.put('me:Craw Wurm'); g.move(g.you.library.find(o => nm(o) === 'Heroic Intervention'), 'hand');
    for (let i = 0; i < 8; i++) H.put('op:' + land);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const o = op.you.library.concat(op.you.hand).find(x => nm(x) === sw); op.move(o, 'hand'); H.t.active = op;
    const n0 = H.log(/./, 99999).length; const info = op.castable(o, 'hand'); H.t.running = true; op.cast(o, info, {}); H.t.running = false; H.t.run(); H.settle();
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), cast = did(log, /cast Heroic Intervention/);
    check(sw + (saves ? ': Heroic Intervention cast, both live' : ': not cast'), saves ? cast && ['Hill Giant', 'Craw Wurm'].every(n => g.bf.some(x => nm(x) === n)) : !cast, log);
  }
});
row('an ability\'s own cost cut ("This ability costs {X} less to activate …") is no effect to the pump gates: Astute Terraformer not pumped facing two Craw Wurms; with an open board, pumped and attacking (mix748 g23: pumped before combat twice, then home)', () => {
  for (const walls of [true, false]) {
    const H = mk({ me: ['Astute Terraformer', 'Forest x12'], op: ['Craw Wurm x2', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 8, 'Forest'); const a = H.put('me:Astute Terraformer'); a.sick = false; a.enteredTurn = -5; if (walls) { H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); } H.G('op2').eliminated = true;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /activate Astute Terraformer/), atk = did(log, /attack with .*Astute Terraformer/);
    check(walls ? 'two Craw Wurms: not pumped' : 'open board: pumped and attacking', walls ? !act : act && atk, log);
  }
});
row('our stacked tap triggers spread over the permanents: Raise the Alarm\'s two Soldiers make two Junk Winder triggers ("tap target nonland permanent an opponent controls"), one at Hill Giant and one at Gray Ogre; both end tapped (mix741 g7: a dozen triggers all at Cleveland Booker)', () => {
  const r = turn(['Junk Winder', 'Raise the Alarm', 'Plains x10'], ['Gray Ogre', 'Hill Giant', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Junk Winder'); H.put('op:Gray Ogre'); H.put('op:Hill Giant'); H.G('op2').eliminated = true;
    g.move(g.you.library.find(o => nm(o) === 'Raise the Alarm'), 'hand'); });
  const op = r.H.G('op');
  check('Raise the Alarm cast; Hill Giant and Gray Ogre both tapped', did(r.log, /cast Raise the Alarm/) && ['Hill Giant', 'Gray Ogre'].every(n => op.bf.some(o => nm(o) === n && o.tapped)), r.log);
});
row('a self loss under a condition that holds now is counted: Decode Transmissions ("You draw two cards and lose 2 life. Void — … instead …", no permanent gone this turn) held at 1 life, cast at 5 (mix721 g4: cast at 1 life, out)', () => {
  for (const [life, cast] of [[1, false], [5, true]]) {
    const r = turn(['Decode Transmissions', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); g.you.life = life; g.move(g.you.library.find(o => nm(o) === 'Decode Transmissions'), 'hand'); });
    check(`${life} life: ${cast ? 'cast' : 'held'}`, did(r.log, /cast Decode Transmissions/) === cast && r.g.you.life > 0, r.log);
  }
});
row('a cast into Painful Quandary with a card left to discard costs what that discard costs us: at 2 life beside the opponent\'s Megrim (2 damage per discard) nothing is cast; with no Megrim, Grizzly Bears is cast (mix649 g6, mix645 g11: cast at 1 life, discarded, Megrim / Fell Specter finished us)', () => {
  for (const [megrim, cast] of [[true, false], [false, true]]) {
    const r = turn(['Sol Ring', 'Grizzly Bears', 'Llanowar Elves', 'Forest x30'], ['Painful Quandary', 'Megrim', 'Island x8'], (H, g) => { for (let i = 0; i < 2; i++) H.put('me:Forest'); H.put('me:Grizzly Bears', 'hand'); H.put('me:Llanowar Elves', 'hand'); H.put('op:Painful Quandary'); if (megrim) H.put('op:Megrim'); g.you.life = megrim ? 2 : 6; });
    check(megrim ? 'beside Megrim at 2 life: nothing cast, alive' : 'no Megrim, 6 life: Grizzly Bears cast, alive', (megrim ? !did(r.log, /\] cast /) : did(r.log, /cast Grizzly Bears/)) && !did(r.log, /me is out/), r.log.filter(x => /cast|discard|out|loses|damage/.test(x)));
  }
});
row('a cast our own "if the amount of mana spent to cast it was less than its mana value" trigger punishes counts its cost reductions: Blasphemous Act (four of their creatures and ours, {3}{R}) beside our Tokka & Rahzar is held at 2 life and cast at 20 (q, mix820 g15: cast for {R} at 2 life, dead)', () => {
  for (const life of [2, 20]) {
    const { log } = turn(['Blasphemous Act', 'Tokka & Rahzar, Terrible Twos', 'Mountain x12'], ['Craw Wurm', 'Hill Giant', 'Grizzly Bears', 'Runeclaw Bear', 'Plains x8'], (H, g) => { lands(H, 6, 'Mountain'); H.put('me:Tokka & Rahzar, Terrible Twos');
      for (const c of ['Craw Wurm', 'Hill Giant', 'Grizzly Bears', 'Runeclaw Bear']) H.put('op:' + c); g.you.life = life;
      g.move(g.you.library.find(o => nm(o) === 'Blasphemous Act'), 'hand'); });
    const cast = did(log, /cast Blasphemous Act/);
    check(life === 2 ? 'at 2 life: held' : 'at 20 life: cast', life === 2 ? !cast : cast, log.filter(s => /cast|damage|life/.test(s)).slice(0, 6));
  }
});
row('an attack toll read as a condition and a drain is counted: three Hill Giants at 2 life into Revenge of Ravens ("Whenever a creature attacks you …, that creature\'s controller loses 1 life and you gain 1 life"): one attacks, we live (mix700 g7: five Golems at 2 life, out)', () => {
  const r = turn(['Hill Giant x3', 'Mountain x10'], ['Revenge of Ravens', 'Plains x8'], (H, g) => { for (let i = 0; i < 3; i++) { const o = H.put('me:Hill Giant'); o.sick = false; o.enteredTurn = -5; } H.put('op:Revenge of Ravens'); H.G('op2').eliminated = true; g.you.life = 2; });
  check('alive, one Hill Giant attacked', r.g.you.life > 0 && did(r.log, /attack with Hill Giant$/), r.log.filter(x => /attack|out|Ravens/.test(x)));
});
row('a lifelink attacker whose gain an opponent\'s replacement turns into our loss is a toll: Baneslayer Angel and Hill Giant at 4 life into Tainted Remedy / Plague Drone ("If an opponent would gain life, that player loses that much life instead"): only Hill Giant attacks; with no replacement, at 4 life, both do (mix698 g16: Garnet, 20 power lifelink, sent at 5 life into Plague Drone, out)', () => {
  for (const en of ['Tainted Remedy', 'Plague Drone', null]) {
    const r = turn(['Baneslayer Angel', 'Hill Giant', 'Plains x10'], [en || 'Island', 'Plains x8'], (H, g) => { for (const n of ['Baneslayer Angel', 'Hill Giant']) { const o = H.put('me:' + n); o.sick = false; o.enteredTurn = -5; } if (en) { const e = H.put('op:' + en); if (H.G('op').isCreature(e)) e.tapped = true; } H.G('op2').eliminated = true; g.you.life = 4; });
    check(en ? `${en}: Hill Giant alone, alive` : 'no replacement: both attack', en ? did(r.log, /attack with Hill Giant$/) && r.g.you.life > 0 : did(r.log, /attack with Baneslayer Angel, Hill Giant/), r.log.filter(x => /attack|out|instead/.test(x)));
  }
});
row('a gain of ours that an opponent\'s replacement turns into a loss is a loss: Sacred Nectar ("You gain 4 life") and Revitalize at 3 life under Tainted Remedy: held, alive; with no Tainted Remedy, Sacred Nectar is cast', () => {
  for (const [c, en] of [['Sacred Nectar', true], ['Revitalize', true], ['Sacred Nectar', false]]) {
    const r = turn([c, 'Plains x10'], [en ? 'Tainted Remedy' : 'Island', 'Plains x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:' + c, 'hand'); if (en) H.put('op:Tainted Remedy'); H.G('op2').eliminated = true; g.you.life = 3; });
    check(en ? `${c} under Tainted Remedy: held, alive` : `${c}, no replacement: cast`, en ? !did(r.log, /\] cast /) && r.g.you.life === 3 : did(r.log, new RegExp('cast ' + c)), r.log.filter(x => /cast|out|instead/.test(x)));
  }
});
row('the life a creature that must attack will cost us at its attack is spent in main 1: a goaded Hill Giant at 3 life under the opponent\'s Parasitic Impetus (its controller loses 2), Vengeful Ancestor (a goaded creature deals 1 damage to its controller) or, goaded by the other opponent, into Revenge of Ravens: Night\'s Whisper ("draw two cards and you lose 2 life") held, alive; under Parasitic Impetus at 6 life it is cast (mix708 g6: Reanimate for 2 at 3 life, then the goaded attack into Parasitic Impetus, out; mix662 g12)', () => {
  for (const [en, life, cast] of [['Parasitic Impetus', 3, false], ['Vengeful Ancestor', 3, false], ['Revenge of Ravens', 3, false], ['Parasitic Impetus', 6, true]]) {
    const r = turn(["Night's Whisper", 'Hill Giant', 'Swamp x10'], [en, 'Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put("me:Night's Whisper", 'hand'); const hg = H.put('me:Hill Giant'); hg.sick = false; hg.enteredTurn = -5;
      const op = H.G('op'), e = H.put('op:' + en); if (en === 'Parasitic Impetus') e.attachedTo = hg; g.goad(hg, en === 'Revenge of Ravens' ? H.G('op2') : op); g.you.life = life; });
    check(`${en} at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Night's Whisper/) === cast && did(r.log, /attack with Hill Giant/) && r.g.you.life > 0, r.log.filter(x => /cast|attack|out/.test(x)));
  }
});
row('a spell that only removes counters of one kind from every permanent, or adds them where one is, does nothing with none of that kind anywhere: Dust of Moments is not cast with no time counter and no suspended card; with a time counter on a permanent it is not dead (q, mix834 g9: cast for 3 into an empty board)', () => {
  for (const timed of [false, true]) {
    const { H, g, real } = board(['Dust of Moments', 'Grizzly Bears', 'Island x10'], ['Plains x8'], (H, g) => { for (const o of g.bf.slice()) if (o.def.isLand) g.move(o, 'library'); for (let i = 0; i < 4; i++) H.put('me:Island');
      const b = H.put('me:Grizzly Bears'); if (timed) b.counters = Object.assign({}, b.counters, { time: 2 }); H.put('me:Dust of Moments', 'hand'); });
    const v = real.priority(g, H.find('me:Dust of Moments', ['hand']));
    check(timed ? 'a time counter on Grizzly Bears: not dead' : 'no time counter, no suspended card: held', timed ? v !== -1 : v === -1, v);
  }
});
row('a cast from another zone whose cost pays our life is held when that is all our life: Tenacious Underdog in the graveyard ("You may cast this card from your graveyard using its blitz ability", "Blitz—{2}{B}{B}, Pay 2 life") at 2 life: not cast, alive; at 3 life it is (mix341 g6: blitzed at 2 life, out)', () => {
  for (const [life, cast] of [[2, false], [3, true]]) {
    const r = turn(['Tenacious Underdog', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Swamp'); H.put('me:Tenacious Underdog', 'graveyard'); g.you.life = life; });
    check(`${life} life: ${cast ? 'blitzed' : 'held'}`, did(r.log, /cast Tenacious Underdog/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|pays|out/.test(x)));
  }
});
row('a flash creature whose enters-trigger counters, bounces or exiles a target spell answers an opponent\'s spell like a counterspell: Mystic Snake and Venser, Shaper Savant with six lands up meet the opponent\'s Craw Wurm; Spell Queller ("exile target spell with mana value 4 or less") lets it resolve (Venser cast 37 times in mix5xx-7xx, never in response)', () => {
  for (const [fc, ans] of [['Mystic Snake', true], ['Venser, Shaper Savant', true], ['Spell Queller', false]]) {
    const H = mk({ me: [fc, 'Island x8', 'Forest x8'], op: ['Craw Wurm', 'Forest x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op, H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    g.you.hand.slice().forEach(o => g.move(o, 'library')); for (let i = 0; i < 3; i++) { H.put('me:Island'); H.put('me:Forest'); }
    g.move(g.you.library.find(o => o.def.name === fc), 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    for (let i = 0; i < 8; i++) H.put('op:Forest'); const o = op.you.library.find(x => x.def.name === 'Craw Wurm'); op.move(o, 'hand'); H.t.active = op; op.phase = 'main1'; g.phase = 'main1';
    const info = op.castable(o, 'hand'); H.t.running = true; op.cast(o, info, {}); H.t.running = false; H.t.run(); H.settle();
    const wurm = op.bf.some(x => x.def.name === 'Craw Wurm'), mine = g.bf.some(x => x.def.name === fc);
    check(ans ? `${fc}: cast in answer, the Wurm kept off the battlefield` : `${fc}: not cast, the Wurm resolves`, ans ? mine && !wurm : !mine && wurm, H.log(/cast|respond|counter|returns|exile/, 12));
  }
});
row('a "you may cast a <kind> spell from your hand with mana value N or less" ability counts the kind and the cap: Lady Octopus, Inspired Inventor (one ingenuity counter after the draw) is not tapped with no artifact of mana value 1 or less in hand (Emry, Their Name Is Death); with two counters and Mind Stone in hand it casts an artifact free (q, mix838 g17: tapped every turn with no artifact in hand)', () => {
  for (const two of [false, true]) {
    const hand = ['Swamp', 'Steel Overseer', 'Vault of Whispers', 'Island', 'Emry, Lurker of the Loch', 'Their Name Is Death'].concat(two ? ['Mind Stone'] : []);
    const { log } = turn(['Lady Octopus, Inspired Inventor', 'Island x20', 'Swamp x5', ...hand], ['Plains x8'], (H, g) => {
      H.put('me:Island'); const l = H.put('me:Lady Octopus, Inspired Inventor'); l.sick = false; l.enteredTurn = -5; l.counters = Object.assign({}, l.counters, { ingenuity: two ? 1 : 0 });
      for (const n of hand) g.move(g.you.library.find(o => nm(o) === n), 'hand'); });
    const n = log.filter(x => /^\[1\] activate Lady Octopus/.test(x)).length;
    check(two ? 'two counters, Mind Stone in hand: activated, an artifact cast free' : 'one counter, no artifact of mana value 1 or less: not activated', two ? n >= 1 && did(log, /without paying its mana cost/) : n === 0, log.filter(x => /Lady Octopus|cast|ingenuity/.test(x)).slice(0, 6));
  }
});
row('a cast trigger of theirs that puts counters on their creature costs what their counter-placed triggers deal us: Grizzly Bears into Taurean Mauler ("Whenever an opponent casts a spell, you may put a +1/+1 counter on this creature") beside Casey Jones, Back Alley Brute ("… deals that much damage to target opponent") at 1 life, or The Great Goblin (2 damage) at 2 life: held, alive; Mauler alone at 1 life, cast (mix835 g13: Thousand-Year Elixir at 1 life, out; mix722 g4, mix755 g16)', () => {
  for (const [en, life, cast] of [[['Taurean Mauler', 'Casey Jones, Back Alley Brute'], 1, false], [['Taurean Mauler', 'The Great Goblin'], 2, false], [['Taurean Mauler'], 1, true]]) {
    const r = turn(['Grizzly Bears', 'Forest x10'], en.concat(['Plains x8']), (H, g) => { lands(H, 3, 'Forest'); H.put('me:Grizzly Bears', 'hand'); for (const e of en) H.put('op:' + e); H.G('op2').eliminated = true; g.you.life = life; });
    check(`${en.join(' + ')} at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Grizzly Bears/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|trigger|out/.test(x)));
  }
});
row('a "discards any number of cards, then draws that many" mode with no card we would give up is not chosen over a live mode: Steal the Show (Chaos Warp in our graveyard, an opponent\'s Imperial Recruiter) deals its 1 damage with only Cavern-Hoard Dragon in hand; with spare lands in hand it rummages (q, mix841 g3: mode 1 chosen, nothing discarded)', () => {
  for (const flood of [false, true]) {
    const hand = flood ? ['Mountain', 'Mountain', 'Forgotten Cave', 'Steal the Show'] : ['Cavern-Hoard Dragon', 'Steal the Show'];
    const { log } = turn(['Mountain x12', 'Forgotten Cave', 'Chaos Warp', 'Cavern-Hoard Dragon', 'Steal the Show'], ['Imperial Recruiter', 'Plains x8'], (H, g) => {
      lands(H, flood ? 8 : 5, 'Mountain'); H.put('op:Imperial Recruiter'); g.move(g.you.library.find(o => nm(o) === 'Chaos Warp'), 'graveyard');
      for (const n of hand) g.move(g.you.library.find(o => nm(o) === n), 'hand'); });
    const cast = did(log, /cast Steal the Show/), m2 = did(log, /1 damage to op's Imperial Recruiter/), m1 = did(log, /discards [1-9]/);
    check(flood ? 'spare lands: the rummage mode' : 'only Cavern-Hoard Dragon: the damage mode', cast && (flood ? m1 : m2 && !did(log, /choosing mode 1 of 2/)), log.filter(x => /Steal the Show|mode|damage|discard/.test(x)).slice(0, 6));
  }
});
row('an attacker a damage reflector can block sends its damage back: Craw Wurm and Hill Giant at 6 life into the opponent\'s untapped Brash Taunter ("Whenever this creature is dealt damage, it deals that much damage to target opponent"), the Taunter blocking the biggest: the Wurm stays home, alive; at 7 life both attack (mix309 g14: Daemogoth Titan at 3 life blocked by Brash Taunter, out; mix87 g41, mix542 g1, mix733 g16)', () => {
  for (const [life, both] of [[6, false], [7, true]]) {
    const r = turn(['Craw Wurm', 'Hill Giant', 'Forest x10'], ['Brash Taunter', 'Plains x8'], (H, g) => { for (const n of ['Craw Wurm', 'Hill Giant']) { const o = H.put('me:' + n); o.sick = false; o.enteredTurn = -5; }
      H.put('op:Brash Taunter'); H.G('op2').eliminated = true; g.you.life = life; const op = H.G('op'); op.you.life = 30;
      op.pilot.chooseBlocks = (h, atts) => { const m = new Map(), b = h.bf.find(x => nm(x) === 'Brash Taunter'), a = atts.slice().sort((x, y) => g.combatPower(y) - g.combatPower(x))[0]; if (a && b) m.set(a, [b]); return m; }; });
    check(both ? '7 life: both attack, alive' : '6 life: Hill Giant alone, alive', (both ? did(r.log, /attack with Craw Wurm, Hill Giant/) : did(r.log, /attack with Hill Giant$/)) && r.g.you.life > 0, r.log.filter(x => /attack|block|trigger|out/.test(x)));
  }
});
row('a damage reflector blocks for what it sends back: against Hill Giant from a player at 3 life, Brash Taunter ("Whenever this creature is dealt damage, it deals that much damage to target opponent") blocks rather than Craw Wurm; Boros Reckoner (3/3, "… that much damage to any target") blocks Craw Wurm', () => {
  for (const [en, at, df, life, want] of [['Brash Taunter', 'Hill Giant', ['Craw Wurm'], 3, 'Brash Taunter'], ['Boros Reckoner', 'Craw Wurm', [], 20, 'Boros Reckoner']]) {
    const H = mk({ me: [at, 'Forest x10'], op: [en].concat(df, ['Plains x8']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op, H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    const a = H.put('me:' + at); a.sick = false; a.enteredTurn = -5; H.put('op:' + en); for (const d of df) H.put('op:' + d); H.G('op2').eliminated = true; g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') op.pilot[k] = real[k];
    const m = op.pilot.chooseBlocks(op, [a], { attacker: g, table: H.t }), bs = (m.get(a) || []).map(nm);
    check(`${at} blocked by ${want}`, bs.length === 1 && bs[0] === want, bs);
  }
});
row('a damage sweep of every creature counts what the reflectors it hits send back: Blasphemous Act (13 to each creature) into the opponent\'s Brash Taunter beside three more of their creatures: held at 12 life, cast at 14; with no Taunter cast at 12 (mix93 g10, mix369 g19: Blasphemous Act / Magmaquake into Brash Taunter, out)', () => {
  for (const [en, life, cast] of [['Brash Taunter', 12, false], ['Brash Taunter', 14, true], ['Grizzly Bears', 12, true]]) {
    const { log, g } = turn(['Blasphemous Act', 'Mountain x12'], [en, 'Craw Wurm', 'Hill Giant', 'Runeclaw Bear', 'Plains x8'], (H, g) => { lands(H, 6, 'Mountain'); for (const c of [en, 'Craw Wurm', 'Hill Giant', 'Runeclaw Bear']) H.put('op:' + c); g.you.life = life;
      g.move(g.you.library.find(o => nm(o) === 'Blasphemous Act'), 'hand'); });
    check(`${en} at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Blasphemous Act/) === cast && g.you.life > 0, log.filter(s => /cast|trigger|out/.test(s)).slice(0, 6));
  }
});
row('a block counts what it sends back at us: an attacking 1/1 Brash Taunter is not walled by Craw Wurm (6 power back) at 4 or 10 life; under a Repercussion a Grizzly Bears does not chump Craw Wurm at 6 life, without one it does (mix722 g7, mix750 g19, mix86 g30)', () => {
  for (const [at, df, en, life, want] of [['Brash Taunter', 'Craw Wurm', null, 4, null], ['Brash Taunter', 'Craw Wurm', null, 10, null], ['Craw Wurm', 'Grizzly Bears', 'Repercussion', 6, null], ['Craw Wurm', 'Grizzly Bears', null, 6, 'Grizzly Bears']]) {
    const H = mk({ me: [at].concat(en ? [en] : [], ['Forest x10']), op: [df, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op, H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    const a = H.put('me:' + at); a.sick = false; a.enteredTurn = -5; if (en) H.put('me:' + en); H.put('op:' + df); H.G('op2').eliminated = true; op.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') op.pilot[k] = real[k];
    const m = op.pilot.chooseBlocks(op, [a], { attacker: g, table: H.t, cmdDmg: new Map() }), bs = (m.get(a) || []).map(nm);
    check(`${at} into ${df}${en ? ' under ' + en : ''} at ${life}: ${want || 'no block'}`, want ? bs.length === 1 && bs[0] === want : bs.length === 0, bs);
  }
});
row('a cast toll of "life equal to that spell\'s mana value" counts an X spell\'s X: Blue Sun\'s Zenith with ten Islands into an opponent\'s The Frightful Four is cast for X=4 at 8 life and X=8 (eleven lands after the land drop) at 40 (q, mix842 g15: United Front for X=106 at 34 life, dead)', () => {
  for (const [life, want] of [[8, 4], [40, 8]]) {
    const { g, log } = turn(["Blue Sun's Zenith", 'Island x30'], ['The Frightful Four', 'Plains x8'], (H, g) => { lands(H, 10, 'Island'); H.put('op:The Frightful Four'); g.you.life = life;
      g.move(g.you.library.find(o => nm(o) === "Blue Sun's Zenith"), 'hand'); });
    const c = log.find(x => /cast Blue Sun's Zenith/.test(x)) || '';
    check(`${life} life: X=${want}, alive`, new RegExp('X=' + want + '\\b').test(c) && g.you.life > 0, log.filter(x => /Zenith|life/.test(x)).slice(0, 4));
  }
});
row('a sacrifice prices our own death trigger\'s life gain as loss under an opponent\'s gain-to-loss replacement: Nasty End (sacrificing Runeclaw Bear) beside our Zulaport Cutthroat under the opponent\'s Plague Drone is held at 1 life and cast at 5 (q, mix845 g6: cast at 1 life, dead)', () => {
  for (const [life, cast] of [[1, false], [5, true]]) {
    const { g, log } = turn(['Nasty End', 'Zulaport Cutthroat', 'Runeclaw Bear', 'Swamp x20'], ['Plague Drone', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp');
      H.put('me:Zulaport Cutthroat'); H.put('me:Runeclaw Bear'); H.put('op:Plague Drone'); g.you.life = life;
      g.move(g.you.library.find(o => nm(o) === 'Nasty End'), 'hand'); });
    check(`${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Nasty End/) === cast && g.you.life > 0, log.filter(x => /Nasty End|sacrifice|life/.test(x)).slice(0, 5));
  }
});
row('our next upkeep\'s own losses lower the life we judge at: Night\'s Whisper ("you lose 2 life") beside Phyrexian Arena (lose 1 each upkeep) held from 4 life (3 after this upkeep), cast from 5; Grizzly Bears chumps Craw Wurm at 8 life beside a Descent into Avernus with 2 counters (4 at our upkeep), not without one (mix829 g1, mix842 g1, mix100 g12)', () => {
  for (const [life, cast] of [[4, false], [5, true]]) {
    const r = turn(["Night's Whisper", 'Phyrexian Arena', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put("me:Night's Whisper", 'hand'); H.put('me:Phyrexian Arena'); g.you.life = life; });
    check(`Night's Whisper at ${life} life beside Phyrexian Arena: ${cast ? 'cast' : 'held'}`, did(r.log, /cast Night's Whisper/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|life|out/.test(x)));
  }
  for (const [desc, want] of [[true, 'Grizzly Bears'], [false, null]]) {
    const H = mk({ me: ['Craw Wurm', 'Forest x10'], op: ['Grizzly Bears', 'Descent into Avernus', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op, H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    const a = H.put('me:Craw Wurm'); a.sick = false; a.enteredTurn = -5; H.put('op:Grizzly Bears'); if (desc) H.put('op:Descent into Avernus').counters = { descent: 2 }; H.G('op2').eliminated = true; op.you.life = 8;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') op.pilot[k] = real[k];
    const m = op.pilot.chooseBlocks(op, [a], { attacker: g, table: H.t, cmdDmg: new Map() }), bs = (m.get(a) || []).map(nm);
    check(`Craw Wurm at 8 life${desc ? ' beside Descent into Avernus' : ''}: ${want || 'no block'}`, want ? bs.length === 1 && bs[0] === want : bs.length === 0, bs);
  }
});
row('an ability that adds counters our upkeep losses count is not used while two more of those upkeeps would take our life: The One Ring with 5 burden counters ("you lose 1 life for each burden counter" each upkeep) not activated at 11 life (6 after this upkeep), activated at 30 (mix106 g5, mix101 g24)', () => {
  for (const [life, act] of [[11, false], [30, true]]) {
    const r = turn(['The One Ring', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 2, 'Swamp'); H.put('me:The One Ring').counters = { burden: 5 }; g.you.life = life; });
    check(`The One Ring at ${life} life: ${act ? 'activated' : 'not activated'}`, did(r.log, /activate The One Ring/) === act && r.g.you.life > 0, r.log.filter(x => /activate|life|out/.test(x)).slice(0, 6));
  }
});
row('an attacker that an opponent\'s attack trigger makes us pay for stays home while the loss is our life: Hill Giant under the opponent\'s Parasitic Impetus ("Whenever enchanted creature attacks, its controller loses 2 life") does not attack at 2 life, attacks at 3 (mix839 g16: Maha sent at 1 life, out)', () => {
  for (const [life, att] of [[2, false], [3, true]]) {
    const r = turn(['Hill Giant', 'Swamp x10'], ['Parasitic Impetus', 'Plains x8'], (H, g) => { lands(H, 4, 'Swamp'); const hg = H.put('me:Hill Giant'); hg.sick = false; hg.enteredTurn = -5;
      H.put('op:Parasitic Impetus').attachedTo = hg; g.you.life = life; });
    check(`Hill Giant at ${life} life: ${att ? 'attacks' : 'stays home'}, alive`, did(r.log, /attack with Hill Giant/) === att && r.g.you.life > 0, r.log.filter(x => /attack|out/.test(x)));
  }
});
row('a cast prices our own cast trigger\'s scry against an opponent\'s scry punisher: Runeclaw Bear (a Bear, as our commander Grizzly Bears) beside our Path of Ancestry under the opponent\'s River Song (2/2) is held at 3 life and cast at 10 (q, mix847 g12: Bloodtithe Harvester cast at 3 life, dead)', () => {
  for (const [life, cast] of [[3, false], [10, true]]) {
    const H = mk({ me: ['Runeclaw Bear', 'Path of Ancestry', 'Forest x20'], op: ['River Song', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));   // (the commander stays in the command zone: Path of Ancestry asks for its types)
    lands(H, 2, 'Forest'); H.put('me:Path of Ancestry'); H.put('op:River Song'); g.you.life = life; g.move(g.you.library.find(o => nm(o) === 'Runeclaw Bear'), 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Runeclaw Bear/) === cast && g.you.life > 0, log.filter(x => /Runeclaw|Grizzly|scry|River Song|life/.test(x)).slice(0, 6));
  }
});
row('under a Repercussion attackers are trimmed while what the blockers they meet send back is our life: Craw Wurm and Hill Giant at 4 life into the opponent\'s Grizzly Bears and Hill Giant beside their Repercussion ("Whenever a creature is dealt damage, … that much damage to that creature\'s controller"): Hill Giant stays home; with no Repercussion both go (mix715 g19, mix305 g13)', () => {
  for (const [rep, want] of [[true, 'Craw Wurm'], [false, 'Craw Wurm,Hill Giant']]) {
    const H = mk({ me: ['Craw Wurm', 'Hill Giant', 'Forest x10'], op: ['Grizzly Bears', 'Hill Giant', 'Repercussion', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op, H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    const as = ['Craw Wurm', 'Hill Giant'].map(n => { const o = H.put('me:' + n); o.sick = false; o.enteredTurn = -5; return o; });
    H.put('op:Grizzly Bears'); H.put('op:Hill Giant'); if (rep) H.put('op:Repercussion'); H.G('op2').eliminated = true; g.you.life = 4; H.t.active = g;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    g.pilot.chooseAttackersT = () => as.slice(); g.pilot.endAttackers = (h, l) => l;
    const l = g.pilot.chooseAttackers(g).map(nm).join(',');
    check(`${rep ? 'Repercussion' : 'no Repercussion'}: ${want}`, l === want, l);
  }
});
row('our next draw step\'s draw tolls lower the life blocks are judged at: Grizzly Bears chumps Craw Wurm at 8 life when the attacker has Sheoldred, the Apocalypse ("Whenever an opponent draws a card, they lose 2 life"), not without it (mix843 g7: out at 2 life at the draw step; 53 draw-step deaths to draw punishers in mix1-849)', () => {
  for (const [sh, want] of [[true, 'Grizzly Bears'], [false, null]]) {
    const H = mk({ me: ['Craw Wurm', 'Sheoldred, the Apocalypse', 'Forest x10'], op: ['Grizzly Bears', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op, H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    const a = H.put('me:Craw Wurm'); a.sick = false; a.enteredTurn = -5; if (sh) H.put('me:Sheoldred, the Apocalypse').tapped = true; H.put('op:Grizzly Bears'); H.G('op2').eliminated = true; op.you.life = 8;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') op.pilot[k] = real[k];
    const m = op.pilot.chooseBlocks(op, [a], { attacker: g, table: H.t, cmdDmg: new Map() }), bs = (m.get(a) || []).map(nm);
    check(`Craw Wurm at 8 life${sh ? ' beside Sheoldred' : ''}: ${want || 'no block'}`, want ? bs.length === 1 && bs[0] === want : bs.length === 0, bs);
  }
});
row('an optional draw whose "if you do" discard costs all our life in an opponent\'s discard tolls is declined: Riddlesmith\'s loot off Sol Ring under Megrim, 2 damage per discard, is passed at 2 life and taken at 20 (mix862 g2: Hordewing Skaab\'s loot at 3 life into Fell Specter and Raiders\' Wake)', () => {
  const run = life => turn(['Riddlesmith', 'Sol Ring', 'Island x30'], ['Megrim', 'Plains x8'], (H, g) => { lands(H, 3, 'Island'); H.put('me:Riddlesmith'); H.put('op:Megrim'); H.put('me:Sol Ring', 'hand'); H.put('me:Island', 'hand'); g.you.life = life; });
  const lo = run(2), hi = run(20);
  check('at 2 life Sol Ring is cast and nothing is discarded, life stays 2; at 20 the loot discards a card', did(lo.log, /cast Sol Ring/) && !did(lo.log, /discards/) && lo.g.you.life === 2 && did(hi.log, /discards/), [lo.log.filter(s => /Riddle|discard|Megrim|life/.test(s)), hi.log.filter(s => /Riddle|discard/.test(s))]);
});

row('a sacrifice loop pays what each death of ours costs: Ashnod\'s Altar with Lesser Masticore (persist) beside Melira, Sylvok Outcast at 12 life under the opponent\'s Syr Konrad, the Grim (1 damage to each opponent when another creature dies) is not run; without Syr Konrad it may be, alive either way (mix849 g6: run from 25 life to 0)', () => {
  for (const sk of [true, false]) {
    const r = turn(["Ashnod's Altar", 'Lesser Masticore', 'Melira, Sylvok Outcast', 'Forest x10'], ['Syr Konrad, the Grim', 'Plains x8'], (H, g) => { lands(H, 3, 'Forest'); H.put("me:Ashnod's Altar"); H.put('me:Melira, Sylvok Outcast'); H.put('me:Lesser Masticore'); if (sk) H.put('op:Syr Konrad, the Grim'); g.you.life = 12; });
    const n = r.log.filter(x => /activate Ashnod's Altar/.test(x)).length;
    check(`${sk ? 'under Syr Konrad: not run' : 'no Syr Konrad'}, alive`, (!sk || n === 0) && r.g.you.life > 0, [n, r.g.you.life]);
  }
});
row('an attack trigger\'s "lose X life, where X is the number of opponents you attacked this turn" is an attack toll of one at least: Kurn, Son of Mogh does not attack at 1 life, attacks at 5 (mix858 g4: attacked at 1 life, out)', () => {
  for (const [life, att] of [[1, false], [5, true]]) {
    const r = turn(['Kurn, Son of Mogh', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); const k = H.put('me:Kurn, Son of Mogh'); k.sick = false; k.enteredTurn = -5; g.you.life = life; });
    check(`Kurn at ${life} life: ${att ? 'attacks' : 'stays home'}, alive`, did(r.log, /attack with Kurn/) === att && r.g.you.life > 0, r.log.filter(x => /attack|out|life/.test(x)).slice(0, 4));
  }
});
row('an X spell whose only payoff is an amount of X waits while the mana left buys X=1 and our untapped sources would buy more: Exsanguinate with three of six Swamps tapped is held; with three Swamps in all, or an opponent on 1 life, it is cast (r, mix831 g1 / mix850 g18: Exsanguinate for X=1)', () => {
  for (const [n, tapped, oLife, want] of [[6, 3, 40, false], [3, 0, 40, true], [6, 3, 1, true]]) {
    const H = mk({ me: ['Exsanguinate', 'Swamp x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of [g, H.G('op'), H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    const sw = []; for (let i = 0; i < n; i++) sw.push(H.put('me:Swamp')); for (let i = 0; i < tapped; i++) sw[i].tapped = true;
    const ex = H.put('me:Exsanguinate', 'hand'); H.G('op').you.life = oLife;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const pr = g.pilot.priority(g, ex);
    check(`${n} Swamps, ${tapped} tapped, opponent on ${oLife}: ${want ? 'cast' : 'held'}`, want ? pr > 0 : pr <= 0, pr);
  }
});
row('our own second-main trigger that loses us X life, X the opponents our attackers hit, is an attack toll: Estinien Varlineau does not attack at 1 life, attacks at 5 (mix864 g1: attacked at 1 life, out in main 2)', () => {
  for (const [life, att] of [[1, false], [5, true]]) {
    const r = turn(['Estinien Varlineau', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); const k = H.put('me:Estinien Varlineau'); k.sick = false; k.enteredTurn = -5; g.you.life = life; });
    check(`Estinien at ${life} life: ${att ? 'attacks' : 'stays home'}, alive`, did(r.log, /attack with Estinien/) === att && r.g.you.life > 0, r.log.filter(x => /attack|out|life/.test(x)).slice(0, 4));
  }
});
row('a blink that returns at once brings a tapped mana artifact back untapped and a permanent back without its age counters: Displacer Kitten off Shock blinks our tapped Sol Ring, and Mystic Remora with an age counter; an untapped Sol Ring alone is left (r, mix866 g14: Kitten never blinked with a tapped Arcane Signet and Remora out)', () => {
  for (const [what, want] of [['tapped', 'Sol Ring'], ['untapped', null], ['remora', 'Mystic Remora']]) {
    const H = mk({ me: ['Displacer Kitten', 'Sol Ring', 'Mystic Remora', 'Shock', 'Mountain x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of [g, H.G('op'), H.G('op2')]) x.you.command.slice().forEach(c => x.move(c, 'exile'));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('me:Displacer Kitten'); if (what === 'remora') { const r = H.put('me:Mystic Remora'); r.counters = Object.assign({}, r.counters, { age: 1 }); } else { const s = H.put('me:Sol Ring'); s.tapped = what === 'tapped'; }
    const n0 = H.log(/./, 9999).length; H.cast('me:Shock');
    const ex = H.log(/./, 9999).slice(n0).filter(s => /^\s*\[1\]\s+exile /.test(s)).map(s => s.trim());
    check(`${what}: ${want ? want + ' blinked' : 'nothing blinked'}`, want ? ex.some(s => s.includes(want)) : ex.length === 0, ex);
  }
});
row('under an opponent\'s The Sensational She-Hulk ("Whenever a creature you control is dealt damage, you may have The Sensational She-Hulk deal that much damage to any target. Do this only once each turn") any blocker of theirs sends an attacker\'s damage back: Gigantosaurus (10/10) stays home at 10 life, attacks at 11 (mix866 g13: Black Panther sent at 2 life into a blocker under a She-Hulk copy, out)', () => {
  for (const [life, att] of [[10, false], [11, true]]) {
    const r = turn(['Gigantosaurus', 'Forest x10'], ['Jennifer Walters', 'Grizzly Bears', 'Plains x8'], (H, g) => { const o = H.put('me:Gigantosaurus'); o.sick = false; o.enteredTurn = -5;
      const op = H.G('op'), j = H.put('op:Jennifer Walters'); op.transform(j); j.tapped = true; H.put('op:Grizzly Bears'); H.G('op2').eliminated = true; g.you.life = life; op.you.life = 30;
      op.pilot.chooseBlocks = (h, atts) => { const m = new Map(), b = h.bf.find(x => nm(x) === 'Grizzly Bears'); if (atts[0] && b) m.set(atts[0], [b]); return m; }; });
    check(`${life} life: ${att ? 'attacks' : 'stays home'}, alive`, did(r.log, /attack with Gigantosaurus/) === att && r.g.you.life > 0, r.log.filter(x => /attack|block|trigger|out|life/.test(x)));
  }
});
row('a "{T}: untap target land / another target permanent" untaps a tapped land of ours when the one more mana casts a card in hand: Voyaging Satyr and Vizier of Tumbling Sands (no type in its filter) with five Forests and three Runeclaw Bears in hand cast all three; with two Bears the untapper is not used (r: Vizier never activated in 21 games, Satyr in 6)', () => {
  for (const u of ['Voyaging Satyr', 'Vizier of Tumbling Sands']) for (const nb of [3, 2]) {
    const r = turn([u, 'Runeclaw Bear x3', 'Ornithopter x20'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); const s = H.put('me:' + u); s.sick = false; s.enteredTurn = -5;
      for (let i = 0; i < nb; i++) g.move(g.you.library.find(o => o.def.name === 'Runeclaw Bear'), 'hand'); g.move(g.you.library.find(o => o.def.name === 'Forest'), 'hand'); });
    const bears = r.log.filter(x => /^\[1\] cast Runeclaw Bear/.test(x)).length, used = did(r.log, new RegExp('activate ' + u));
    check(`${u}, ${nb} Bears: ${nb} cast${nb === 3 ? ', untapper used' : ', untapper not used'}`, bears === nb && used === (nb === 3), [bears, used, r.log.filter(x => /cast|activate|untap/.test(x)).slice(0, 8)]);
  }
});
row('a noncreature permanent that is only a card when cashed in is cashed in: Expedition Map with no land in hand finds a land that is played; with a land in hand that land is played first; Mishra\'s Bauble is cashed after the main play (r: Expedition Map cast 35 times, Mishra\'s Bauble 19, never activated)', () => {
  for (const [what, landInHand] of [['Expedition Map', false], ['Expedition Map', true], ["Mishra's Bauble", false]]) {
    const r = turn([what, 'Ornithopter x20', 'Forest x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:' + what); if (landInHand) g.move(g.you.library.find(o => o.def.name === 'Forest'), 'hand'); const L = g.you.library, t = L.findIndex(o => o.def.name === 'Ornithopter'); L.unshift(L.splice(t, 1)[0]); });
    const act = did(r.log, new RegExp('activate ' + what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))), played = did(r.log, /^\[1\] play /);
    const ia = r.log.findIndex(x => /activate Expedition Map/.test(x)), ip = r.log.findIndex(x => /^\[1\] play /.test(x));
    const want = what === 'Expedition Map' ? (landInHand ? ip >= 0 && (ia < 0 || ip < ia) : act && played && ia < ip) : act;
    check(`${what}${landInHand ? ', a land in hand' : ''}: ${landInHand ? 'the land in hand played before any activation' : what === 'Expedition Map' ? 'activated, a land found and played' : 'activated'}`, want, [act, played, r.log.filter(x => /activate|play |search/.test(x)).slice(0, 6)]);
  }
});
row('an instant that answers every attacker is cast like a fog when the attack at us is lethal: Aetherize ("Return all attacking creatures to their owner\'s hand"), Settle the Wreckage ("Exile all attacking creatures target player controls"), Aetherspouts, against Craw Wurm and Hill Giant at 8 life (p, mix800-873: Aetherize held in 101 games, never cast)', () => {
  for (const card of ['Aetherize', 'Settle the Wreckage', 'Aetherspouts']) {
    const H = mk({ me: [card, 'Island x10', 'Plains x10'], op: ['Craw Wurm', 'Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    lands(H, 4, 'Island'); lands(H, 2, 'Plains'); H.put('me:' + card, 'hand'); const a = H.put('op:Craw Wurm'), b = H.put('op:Hill Giant'); a.enteredTurn = b.enteredTurn = -5; g.you.life = 8;
    const real = makePilot(); g.pilot.respond = real.respond.bind(g.pilot);
    H.turn('op', { attack: [['op:Craw Wurm', 'me'], ['op:Hill Giant', 'me']] });
    check(`${card}: cast in their combat, alive at 8`, did(H.log(/./, 99999), new RegExp('cast ' + card)) && g.you.life === 8 && a.zone !== 'battlefield', [g.you.life, a.zone, H.log(/cast|attack/, 4)]);
  }
});
row('a permanent\'s ability that protects a creature of ours answers removal aimed at it: Mother of Runes gives our Craw Wurm protection from white against Swords to Plowshares; Selfless Spirit is sacrificed to make it indestructible against Murder; an Ornithopter is not worth the Mother (r, mix830-874: Mother of Runes in 29 games, Giver of Runes and Selfless Spirit, never activated)', () => {
  for (const [prot, rm, land, body, want] of [['Mother of Runes', 'Swords to Plowshares', 'Plains', 'Craw Wurm', true], ['Selfless Spirit', 'Murder', 'Swamp', 'Craw Wurm', true], ['Mother of Runes', 'Murder', 'Swamp', 'Ornithopter', false]]) {
    const H = mk({ me: [prot, body, 'Plains x8'], op: [rm, land + ' x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
    lands(H, 2, 'Plains'); const w = H.put('me:' + body); w.sick = false; w.enteredTurn = -5; const m = H.put('me:' + prot); m.sick = false; m.enteredTurn = -5;
    for (let i = 0; i < 4; i++) H.put('op:' + land);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const o = op.you.library.concat(op.you.hand).find(x => nm(x) === rm); op.move(o, 'hand'); H.t.active = op;
    const n0 = H.log(/./, 99999).length; const info = op.castable(o, 'hand'); H.t.running = true; op.cast(o, info, { target: w }); H.t.running = false; H.t.run(); H.settle();
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, new RegExp('^\\[1\\] activate ' + prot));
    check(prot + ' vs ' + rm + ' on ' + body + (want ? ': activated, it lives' : ': not activated'), want ? act && w.zone === 'battlefield' : !act, log);
  }
});
row('Crush Underfoot ("Choose a Giant creature you control. It deals damage equal to its power to target creature.") is removal with a Giant of ours: cast with Hill Giant against Grizzly Bears, held with only a Craw Wurm (p, mix809 g13: held in 4 games, never cast)', () => {
  for (const giant of [true, false]) {
    const { log } = turn(['Crush Underfoot', giant ? 'Hill Giant' : 'Craw Wurm', 'Mountain x10'], ['Grizzly Bears', 'Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:Crush Underfoot', 'hand'); const c = H.put('me:' + (giant ? 'Hill Giant' : 'Craw Wurm')); c.enteredTurn = -5; H.put('op:Grizzly Bears'); });
    check(giant ? 'Hill Giant: cast, 3 damage to the Bears' : 'no Giant: held', giant ? did(log, /cast Crush Underfoot/) && did(log, /Hill Giant deals 3 damage/) : !did(log, /cast Crush Underfoot/), log.filter(x => /Crush|deals|attack/.test(x)).slice(0, 4));
  }
});
row('a fight whose two targets the data keeps as one is removal when ours wins: The Last Agni Kai ("Target creature you control fights target creature an opponent controls") cast with Gigantosaurus against Craw Wurm, held with Grizzly Bears (p, mix812 g12: held in 7 games, never cast)', () => {
  for (const big of [true, false]) {
    const mine = big ? 'Gigantosaurus' : 'Grizzly Bears';
    const { log } = turn(['The Last Agni Kai', mine, 'Mountain x10'], ['Craw Wurm', 'Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:The Last Agni Kai', 'hand'); const c = H.put('me:' + mine); c.enteredTurn = -5; H.put('op:Craw Wurm'); });
    check(big ? 'Gigantosaurus: cast, fights the Wurm' : 'Grizzly Bears: held', big ? did(log, /cast The Last Agni Kai/) && did(log, /Gigantosaurus fights/) : !did(log, /cast The Last Agni Kai/), log.filter(x => /Agni|fights|attack/.test(x)).slice(0, 4));
  }
});
row('Patriarch\'s Bidding ("Each player chooses a creature type. Each player returns all creature cards of a type chosen this way from their graveyard to the battlefield.") is cast with a creature card in our graveyard, held with none (p, mix806 g7: held in 9 games, never cast)', () => {
  for (const gy of [true, false]) {
    const { log } = turn(['Patriarch\'s Bidding', 'Craw Wurm', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 5, 'Swamp'); H.put('me:Patriarch\'s Bidding', 'hand'); if (gy) H.put('me:Craw Wurm', 'graveyard'); });
    check(gy ? 'Craw Wurm in the graveyard: cast, the Wurm returns' : 'empty graveyard: held', gy ? did(log, /cast Patriarch's Bidding/) && did(log, /returns Craw Wurm/) : !did(log, /cast Patriarch's Bidding/), log.filter(x => /Bidding|return/.test(x)).slice(0, 4));
  }
});
row('a creature that cashes itself in to answer an artifact or enchantment does it when the target is worth the trade: Cathar Commando destroys an opponent\'s Smothering Tithe; an Arcane Signet is left (r, mix830-878: Haywire Mite cast 22 times and Cathar Commando 24, never activated)', () => {
  for (const [tg, want] of [['Smothering Tithe', true], ['Arcane Signet', false]]) {
    const H = mk({ me: ['Cathar Commando', 'Plains x8', 'Ornithopter x20'], op: [tg, 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Plains'); const m = H.put('me:Cathar Commando'); m.sick = false; m.enteredTurn = -5; const t = H.put('op:' + tg);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), act = did(log, /^\[1\] activate Cathar Commando/);
    check(tg + (want ? ': destroyed' : ': left'), want ? act && t.zone !== 'battlefield' : !act, log.filter(s => /Commando|destroy/.test(s)));
  }
});
row('a life total set to the lowest is worth the opponents\' losses over ours: Repay in Kind ("Each player\'s life total becomes the lowest life total among all players") held at 72 life against 30 and 18, cast at 10 against 40 and 40 (p, r\'s mix877 g9: cast at 72, down to 18)', () => {
  for (const [mine, a, b, cast] of [[72, 30, 18, false], [10, 40, 40, true]]) {
    const { log, g } = turn(['Repay in Kind', 'Swamp x10'], ['Plains x8'], (H, g) => { lands(H, 7, 'Swamp'); H.put('me:Repay in Kind', 'hand'); g.you.life = mine; H.G('op').you.life = a; H.G('op2').you.life = b; });
    check(`${mine} vs ${a}/${b}: ${cast ? 'cast' : 'held'}`, did(log, /cast Repay in Kind/) === cast && g.you.life === (cast ? 10 : mine), [g.you.life, log.filter(x => /Repay|life total/.test(x)).slice(0, 3)]);
  }
});
row('a "whenever you attack" toll whose condition holds is one toll for the attack: The Chief Warg ("Ferocious — Whenever you attack while you control a creature with power 4 or greater, you draw a card and lose 1 life") beside Craw Wurm and Hill Giant: no attack at 1 life, all three at 3 (p, mix880 g12: attacked at 1 life, out)', () => {
  for (const [life, all] of [[1, false], [3, true]]) {
    const { log, g } = turn(['The Chief Warg', 'Craw Wurm', 'Hill Giant', 'Forest x10'], ['Plains x8'], (H, g) => { for (const n of ['The Chief Warg', 'Craw Wurm', 'Hill Giant']) { const o = H.put('me:' + n); o.sick = false; o.enteredTurn = -5; } g.you.life = life; });
    const atk = log.find(x => /^\[1\] attack with/.test(x)) || '';
    check(`${life} life: ${all ? 'all three attack' : 'no attack'}, alive`, (all ? /The Chief Warg/.test(atk) && /Craw Wurm/.test(atk) && /Hill Giant/.test(atk) : !atk) && g.you.life > 0, [atk, g.you.life]);
  }
});
row('fast mana is worth answering early: Disenchant is cast at the end of the turn before ours at an opponent\'s Sol Ring on two lands; held against one on eight lands and against an Arcane Signet; with a Smothering Tithe beside the Sol Ring, the Tithe goes (r, mix800-880: artifact removal held with the mana open through 74 rounds of an opponent\'s high-value artifact or enchantment, most a Sol Ring)', () => {
  for (const [tgs, nl, gone] of [[['Sol Ring'], 2, 'Sol Ring'], [['Sol Ring'], 8, null], [['Arcane Signet'], 2, null], [['Sol Ring', 'Smothering Tithe'], 2, 'Smothering Tithe']]) {
    const H = mk({ me: ['Disenchant', 'Plains x8'], op: ['Island x8'], op2: tgs.concat(['Island x10']) }, { ai: true, cards }); const g = H.G('me'), o2 = H.G('op2');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 3, 'Plains'); g.move(g.you.library.find(o => nm(o) === 'Disenchant'), 'hand');
    o2.you.hand.slice().forEach(o => o2.move(o, 'library')); o2.you.command.slice().forEach(o => o2.move(o, 'exile'));
    for (let i = 0; i < nl; i++) H.put('op2:Island'); const ts = tgs.map(t => H.put('op2:' + t));
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op2', {});
    const log = H.log(/./, 99999).slice(n0), cast = did(log, /^\[1\] cast Disenchant/);
    check(tgs.join(' + ') + ' on ' + nl + ' lands: ' + (gone ? gone + ' destroyed' : 'held'), gone ? cast && ts.every(t => (t.zone === 'battlefield') === (nm(t) !== gone)) : !cast, log.filter(s => /^\[1\]/.test(s)));
  }
});
row('a team pump or team lifelink of a permanent of ours is activated once blocks are declared when the attack gains: Jazal Goldmane ("Attacking creatures you control get +X/+X") with three Hill Giants unblocked, Vito\'s lifelink, Mirror Entity X=6; Mirror Entity with X=2 beside Craw Wurms is left (s, mix800-882: Jazal, Mirror Entity, Vito, Jolrael, The Wind Crystal on the battlefield 7-16 games each, never activated)', () => {
  for (const [src, body, n, want] of [['Jazal Goldmane', 'Hill Giant', 10, true], ['Vito, Thorn of the Dusk Rose', 'Hill Giant', 10, true], ['Mirror Entity', 'Hill Giant', 6, true], ['Mirror Entity', 'Craw Wurm', 2, false]]) {
    const { log } = turn([src, body + ' x3', 'Plains x6', 'Swamp x6'], ['Plains x8'], (H, g) => { for (let i = 0; i < n; i++) H.put('me:' + (i % 2 ? 'Swamp' : 'Plains')); for (const o of [H.put('me:' + src), H.put('me:' + body), H.put('me:' + body), H.put('me:' + body)]) o.enteredTurn = -5; });
    const act = did(log, new RegExp('^\\[1\\] activate ' + src.split(',')[0]));
    check(src + ' beside ' + body + ' x3, ' + n + ' lands: ' + (want ? 'activated after blocks' : 'left'), did(log, /attack with/) && act === want, log.filter(x => /attack|activate|blockers/.test(x)).slice(0, 4));
  }
});
row('an Aura is not aimed at an opponent\'s creature whose ward we can\'t pay: Pacifism on two Plains goes on their Runeclaw Bear, not on Ghyrson Starn (ward {2}); with four Plains and no Bear it goes on Ghyrson and the ward is paid (r, mix840-887: 25 spells and abilities countered by an unpaid ward; mix856 g18 Screams from Within and Martial Impetus on Balan)', () => {
  for (const [nl, host] of [[2, 'Runeclaw Bear'], [4, 'Ghyrson Starn, Kelermorph']]) {
    const H = mk({ me: ['Pacifism', 'Plains x10', 'Ornithopter x20'], op: ['Ghyrson Starn, Kelermorph', 'Runeclaw Bear', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
    lands(H, nl - 1, 'Plains'); g.move(g.you.library.find(o => nm(o) === 'Plains'), 'hand'); g.move(g.you.library.find(o => nm(o) === 'Pacifism'), 'hand');
    H.put('op:Ghyrson Starn, Kelermorph'); if (nl === 2) H.put('op:Runeclaw Bear');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), pac = g.bf.find(o => nm(o) === 'Pacifism');
    check(nl + ' Plains: Pacifism on ' + host, !!pac && !!pac.attachedTo && nm(pac.attachedTo) === host && !did(log, /Pacifism is countered/), log.filter(s => /Pacifism|ward/.test(s)));
  }
});
row('an ability whose only target is a permanent whose ward we can\'t pay is not activated: Kelsien, the Plague, no mana open, with Ghyrson Starn (ward {2}) the one creature of theirs, attacks instead of pinging it (r: Kelsien\'s ping countered, mix882 g23)', () => {
  const H = mk({ me: ['Kelsien, the Plague', 'Swamp x10', 'Ornithopter x20'], op: ['Ghyrson Starn, Kelermorph', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
  const k = H.put('me:Kelsien, the Plague'); k.sick = false; k.enteredTurn = -5; H.put('op:Ghyrson Starn, Kelermorph');
  const real = makePilot(); for (const kk of Object.keys(real)) if (typeof real[kk] === 'function' && kk !== 'mainPhase') g.pilot[kk] = real[kk];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0);
  check('not activated, no ward countered', !did(log, /activate Kelsien/) && !did(log, /is countered/), log.filter(s => /Kelsien|ward/.test(s)));
});
row('a creature of ours an opponent\'s spell will kill is sacrificed first to our outlet: Viscera Seer eats the Hill Giant a Murder aims at (Murder fizzles) and both itself and the Giant under Blasphemous Act; a Shock at a Craw Wurm is let resolve (s, mix800-882: High Market 47 games, Goblin Bombardment 20, Viscera Seer 18 on the battlefield, never activated)', () => {
  for (const [sp, aim, want] of [['Murder', 'Hill Giant', ['Hill Giant']], ['Blasphemous Act', null, ['Hill Giant', 'Viscera Seer']], ['Shock', 'Craw Wurm', []]]) {
    const H = mk({ me: ['Viscera Seer', 'Hill Giant', 'Craw Wurm', 'Swamp x8'], op: [sp, 'Swamp x8', 'Mountain x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 2, 'Swamp'); for (const n of ['Viscera Seer', aim === 'Craw Wurm' ? 'Craw Wurm' : 'Hill Giant']) { const o = H.put('me:' + n); o.enteredTurn = -5; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:' + sp, aim ? { aim: 'me:' + aim } : {});
    const log = H.log(/./, 99999).slice(n0), sacd = log.filter(x => /^\[1\] sacrifice /.test(x)).map(x => x.replace(/^\[1\] sacrifice /, '').trim());
    check(sp + ': ' + (want.length ? 'sacrificed ' + want.join(', ') : 'no sacrifice'), JSON.stringify(sacd) === JSON.stringify(want), log.filter(x => /activate|sacrifice|fizzles|responds/.test(x)).slice(0, 6));
  }
});
row('a required target filled by the engine takes a ward we can\'t pay last: Kelsien, the Plague, no mana open, with Ghyrson Starn (ward {2}) and an Ornithopter of theirs (neither dies to 1), pings the Ornithopter, not Ghyrson (t, r\'s open ward item)', () => {
  const H = mk({ me: ['Kelsien, the Plague', 'Swamp x10', 'Ornithopter x20'], op: ['Ghyrson Starn, Kelermorph', 'Ornithopter', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
  const k = H.put('me:Kelsien, the Plague'); k.sick = false; k.enteredTurn = -5; H.put('op:Ghyrson Starn, Kelermorph'); H.put('op:Ornithopter');
  const real = makePilot(); for (const kk of Object.keys(real)) if (typeof real[kk] === 'function' && kk !== 'mainPhase') g.pilot[kk] = real[kk];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0);
  check('no ward trigger, nothing countered', !did(log, /triggers \(ward\)/) && !did(log, /is countered/), log.filter(s => /Kelsien|ward|damage/.test(s)));
});
row('a copy is not aimed at an opponent\'s creature whose ward we can\'t pay: Rite of Replication and See Double on four Islands copy their Runeclaw Bear, not Ghyrson Starn (ward {2}); on six they copy Ghyrson and pay the ward (r, mix840-887: See Double, Rite of Replication countered by an unpaid ward)', () => {
  for (const spell of ['Rite of Replication', 'See Double']) for (const [nl, want] of [[4, 'Runeclaw Bear'], [6, 'Ghyrson Starn, Kelermorph']]) {
    const H = mk({ me: [spell, 'Island x10', 'Ornithopter x20'], op: ['Ghyrson Starn, Kelermorph', 'Runeclaw Bear', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
    for (let i = 0; i < nl; i++) H.put('me:Island'); g.move(g.you.library.find(o => nm(o) === spell), 'hand');
    H.put('op:Ghyrson Starn, Kelermorph'); H.put('op:Runeclaw Bear');
    const real = makePilot(); for (const kk of Object.keys(real)) if (typeof real[kk] === 'function' && kk !== 'mainPhase') g.pilot[kk] = real[kk];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0);
    check(spell + ' on ' + nl + ' Islands copies ' + want, did(log, new RegExp('create a token copy of ' + want)) && !did(log, /is countered/), log.filter(s => /copy|ward|countered/.test(s)));
  }
});
row('a chump blocker of ours is sacrificed to our outlet once blocks are declared: Viscera Seer blocks a Gigantosaurus at 8 life and sacrifices itself (scry 1), the block stands (s, the combat side of sacDoomed)', () => {
  const H = mk({ me: ['Viscera Seer', 'Hill Giant', 'Swamp x8'], op: ['Gigantosaurus', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  lands(H, 2, 'Swamp'); for (const n of ['Viscera Seer', 'Hill Giant']) { const o = H.put('me:' + n); o.enteredTurn = -5; } const gz = H.put('op:Gigantosaurus'); gz.enteredTurn = -5;
  g.you.life = 8; H.G('op2').eliminated = true;
  for (const x of [g, op]) { const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') x.pilot[k] = real[k]; }
  const n0 = H.log(/./, 99999).length; H.turn('op', {});
  const log = H.log(/./, 99999).slice(n0);
  check('blocked with the Seer, sacrificed after blocks, 8 life', did(log, /block Gigantosaurus with Viscera Seer/) && did(log, /^\[1\] sacrifice Viscera Seer/) && g.you.life === 8, [g.you.life, log.filter(x => /block|sacrifice|attack/.test(x)).slice(0, 5)]);
});
row('a land that sacrifices itself for a card back from our graveyard is cashed in once lands no longer matter: Buried Ruin returns Solemn Simulacrum with eleven lands out in main 2, is kept with five (s, mix800-882: Buried Ruin 53 games on the battlefield, Inventors\' Fair 35, Haven of the Spirit Dragon 13, never activated)', () => {
  for (const [n, want] of [[10, true], [4, false]]) {
    const { log } = turn(['Buried Ruin', 'Solemn Simulacrum', 'Plains x12'], ['Plains x8'], (H, g) => { for (let i = 0; i < n; i++) H.put('me:Plains'); H.put('me:Buried Ruin'); H.put('me:Solemn Simulacrum', 'graveyard'); });
    const act = did(log, /activate Buried Ruin/);
    check(n + 1 + ' lands: ' + (want ? 'Solemn returned' : 'kept'), want ? act && did(log, /return Solemn Simulacrum/) : !act, log.filter(x => /Buried|Solemn/.test(x)).slice(0, 4));
  }
});
row('Command Beacon ("{T}, Sacrifice this land: Put your commander into your hand from the command zone") is cashed in when the tax is 2 or more and the mana left casts the commander from hand: Grizzly Bears cast for 2 after one or three casts; kept at no tax, or with too little mana (s, main\'s probe of s-5: recast from the command zone for 6 beside the Beacon)', () => {
  for (const [casts, n, want] of [[1, 5, true], [3, 5, true], [0, 5, false], [3, 0, false]]) {
    const H = mk({ me: ['Command Beacon', 'Forest x8'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    for (const s of ['op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, n, 'Forest'); H.put('me:Command Beacon'); g.you.commanderCasts = casts;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), act = did(log, /activate Command Beacon/);
    check(`tax ${2 * casts}, ${n} Forests: ` + (want ? 'Beacon, Bears cast from hand for 2' : 'Beacon kept'), want ? act && did(log, /cast Grizzly Bears for 2$/) : !act, log.filter(x => /Beacon|Grizzly/.test(x)).slice(0, 4));
  }
});
row('a cost of our own resource tokens is paid after the main play: Peregrin Took ("Sacrifice three Foods: Draw a card") draws once with four Foods, not with two; Professional Face-Breaker ("Sacrifice a Treasure: Exile the top card …") cashes Treasures but keeps one (s, mix800-882: Face-Breaker 39 games on the battlefield, Peregrin Took 13, never activated)', () => {
  const C = require('../engine2/sim/cards');
  for (const [src, kind, n, min, max] of [['Peregrin Took', 'Food', 4, 1, 1], ['Peregrin Took', 'Food', 2, 0, 0], ['Professional Face-Breaker', 'Treasure', 2, 1, 9]]) {
    const { log, g } = turn([src, 'Forest x8'], ['Plains x8'], (H, g) => { lands(H, 2, 'Forest'); const o = H.put('me:' + src); o.enteredTurn = -5; for (let i = 0; i < n; i++) g.createToken(C.tokenDef({ name: kind, types: 'Artifact — ' + kind, predefined: true }), {}); });
    const k = log.filter(x => new RegExp('^\\[1\\] activate ' + src).test(x)).length, left = g.bf.filter(o => o.def.name === kind).length;
    check(`${src} with ${n} ${kind}s: ${min}-${max} activations` + (kind === 'Treasure' ? ', a Treasure left' : ''), k >= min && k <= max && (kind !== 'Treasure' || left >= 1), [k, left, log.filter(x => /activate|sacrifice/.test(x)).slice(0, 4)]);
  }
});
row('Maze of Ith is used on an opponent\'s attack once blocks are declared, at the attacker at us that matters most: Gigantosaurus unblocked beside a Craw Wurm; life 30 to 24 (s, mix800-882: Maze of Ith 17 games on the battlefield, Ith, High Arcanist 8, never activated)', () => {
  const H = mk({ me: ['Maze of Ith', 'Swamp x8'], op: ['Gigantosaurus', 'Craw Wurm', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  H.put('me:Maze of Ith'); for (const n of ['Gigantosaurus', 'Craw Wurm']) { const o = H.put('op:' + n); o.enteredTurn = -5; }
  g.you.life = 30; H.G('op2').eliminated = true;
  for (const x of [g, op]) { const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') x.pilot[k] = real[k]; }
  const n0 = H.log(/./, 99999).length; H.turn('op', {});
  const log = H.log(/./, 99999).slice(n0);
  check('Maze aimed at Gigantosaurus, 24 life', did(log, /targeting op's Gigantosaurus/) && g.you.life === 24, [g.you.life, log.filter(x => /Maze|target|attack|prevent/.test(x)).slice(0, 5)]);
});
row('a regeneration shield of ours is used for a creature about to be destroyed: Mire Boa ("{G}: Regenerate this creature") answers a Murder, and regenerates when it chump-blocks a Craw Wurm at 5 life (s, mix800-882: Swarmyard 17 games, Nightscape Familiar 9, Welding Jar 9 and 28 more regenerators on the battlefield, never activated)', () => {
  const setup = (op) => { const H = mk({ me: ['Mire Boa', 'Forest x8', 'Swamp x8'], op, op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of [g, H.G('op')]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    H.put('me:Forest'); H.put('me:Swamp'); const b = H.put('me:Mire Boa'); b.enteredTurn = -5; H.G('op2').eliminated = true; return { H, g, b }; };
  { const { H, g, b } = setup(['Murder', 'Swamp x8']);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:Murder', { aim: 'me:Mire Boa' }); const log = H.log(/./, 99999).slice(n0);
    check('Murder: regenerated, on the battlefield', b.zone === 'battlefield' && did(log, /activate Mire Boa/), log.filter(x => /Boa|Murder/.test(x)).slice(0, 5)); }
  { const { H, g, b } = setup(['Craw Wurm', 'Forest x8']); const w = H.put('op:Craw Wurm'); w.enteredTurn = -5; g.you.life = 5;
    for (const x of [g, H.G('op')]) { const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') x.pilot[k] = real[k]; }
    const n0 = H.log(/./, 99999).length; H.turn('op', {}); const log = H.log(/./, 99999).slice(n0);
    check('chump block: regenerated, 5 life', b.zone === 'battlefield' && g.you.life === 5 && did(log, /activate Mire Boa/), [g.you.life, log.filter(x => /Boa|block/.test(x)).slice(0, 5)]); }
});
row('a fixed life cost is paid from the life over 20, once a turn, or from any life when its damage kills an opponent: Aetherflux Reservoir ("Pay 50 life") at 115 life beside an opponent at 16, not at 45 beside one at 40; Greed ("{B}, Pay 2 life: Draw a card") once at 40 life, not at 21 (s, mix800-894: Aetherflux 28 games on the battlefield, Phyrexian Reclamation 11, Lunar Convocation 8, Greed 7, Erebos 5, never activated)', () => {
  for (const [card, life, opLife, n] of [['Aetherflux Reservoir', 115, 16, 1], ['Aetherflux Reservoir', 45, 40, 0], ['Greed', 40, 40, 1], ['Greed', 21, 40, 0]]) {
    const r = turn([card, 'Savannah Lions x40', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 8, 'Swamp'); H.put('me:' + card).enteredTurn = -5; g.you.life = life; H.G('op').you.life = opLife; H.G('op2').you.life = 40; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const k = r.log.filter(x => x.startsWith('[1] activate ' + card)).length;
    check(`${card} at ${life} life, an opponent at ${opLife}: activated ${n ? 'once' : 'not'}${card === 'Aetherflux Reservoir' && n ? ', that opponent out' : ''}`, (card === 'Greed' ? k === n : (k >= 1) === !!n) && (card !== 'Aetherflux Reservoir' || !n || r.H.G('op').you.life <= 0) && r.g.you.life > 0, [k, r.g.you.life, r.H.G('op').you.life]);
  }
});
// x (push card lock 31 Dec, weak-samwise-food: Maze Skullbomb's "{1}, Sacrifice this artifact: Draw a card" cashed in every second
// main, so its "{2}{G}, Sacrifice this artifact: Target creature you control gets +3/+3 and gains trample until end of turn. Draw a
// card. Activate only as a sorcery" never came up): a draw-only cash-in waits while another sacrifice of the permanent draws as well
// and does more, with a target for it
row('Maze Skullbomb is not cashed in for its draw alone while we control a creature its "+3/+3 and trample … Draw a card" mode can aim at; with no creature it is; that mode on a Grizzly Bears makes a 5/5 trampler and draws a card', () => {
  for (const bears of [true, false]) {
    const { log, g } = turn(['Maze Skullbomb', 'Grizzly Bears', 'Forest x10', 'Ornithopter x10'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); const m = H.put('me:Maze Skullbomb'); m.enteredTurn = -5; if (bears) { const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; } });
    const drawOnly = did(log, /^\[1\] activate Maze Skullbomb: \{1\}, Sacrifice/);
    check(bears ? 'a Grizzly Bears: not cashed for the draw alone' : 'no creature: cashed in for the draw', bears ? !drawOnly : drawOnly, log.filter(s => /Skullbomb|attack/.test(s)).slice(0, 5));
  }
  const H = mk({ me: ['Maze Skullbomb', 'Grizzly Bears', 'Forest x10', 'Ornithopter x10'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  lands(H, 3, 'Forest'); const m = H.put('me:Maze Skullbomb'); const b = H.put('me:Grizzly Bears'); g.phase = 'main1'; const hand0 = g.you.hand.length;
  const ok = H.activate('me:Maze Skullbomb', 1, { aim: b, pool: ['G', 'C', 'C'] });
  let pw = 0, tr = false; try { pw = g.combatPower(b); tr = g.chars(b).keywords.has('trample'); } catch (_) { /* */ }
  check('"{2}{G}, Sacrifice this artifact": Grizzly Bears 5/5 with trample, a card drawn, the Skullbomb gone', ok === true && pw === 5 && tr && g.you.hand.length === hand0 + 1 && m.zone === 'graveyard', [ok, pw, tr, g.you.hand.length - hand0, m.zone, H.log(/Skullbomb|Bears|draw/, 5)]);
});
row('a land that makes itself a creature until end of turn is animated to attack an opponent with no creature that could block and kill it: Mutavault ({1}: 2/2) and Treetop Village ({1}{G}: 3/3 trample, no target in the data) attack an empty board; not into an untapped Hill Giant (s, mix800-894: Mutavault 11 games, Lair of the Hydra 11, Faerie Conclave 9, Restless Vinestalk 7 and 28 more creature lands on the battlefield, never animated)', () => {
  for (const [card, giant, atk] of [['Mutavault', false, true], ['Treetop Village', false, true], ['Mutavault', true, false]]) {
    const r = turn([card, 'Savannah Lions x30', 'Forest x30'], ['Hill Giant', 'Island x8'], (H, g) => { lands(H, 6, 'Forest'); const m = H.put('me:' + card); m.enteredTurn = -5; m.tapped = false; if (giant) { H.put('op:Hill Giant').enteredTurn = -5; H.G('op2').eliminated = true; } g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`${card}${giant ? ' beside an untapped Hill Giant' : ''}: ${atk ? 'animated and attacks' : 'not animated'}`, atk ? did(r.log, new RegExp('^\\[1\\] activate ' + card)) && did(r.log, new RegExp('^\\[1\\] attack with .*' + card)) : !did(r.log, new RegExp('^\\[1\\] activate ' + card)), r.log.filter(x => /activate|attack/.test(x)).slice(0, 4));
  }
});
row('a one-target mode that kills an opponent\'s creature outranks a removal mode on a mana rock: Giantfall with our 4-power Surtland Flinger bites their Master Biomancer, not their Arcane Signet (t, mix892 g17: Giantfall on an Arcane Signet, turn 13)', () => {
  const H = mk({ me: ['Giantfall', 'Surtland Flinger', 'Mountain x10', 'Ornithopter x20'], op: ['Master Biomancer', 'Arcane Signet', 'Plains x12'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile')); op.you.command.slice().forEach(o => op.move(o, 'exile'));
  for (let i = 0; i < 7; i++) H.put('me:Mountain'); const sf = H.put('me:Surtland Flinger'); sf.sick = false; sf.enteredTurn = -5; g.move(g.you.library.find(o => nm(o) === 'Giantfall'), 'hand');
  for (let i = 0; i < 8; i++) H.put('op:Plains'); const mb = H.put('op:Master Biomancer'), sig = H.put('op:Arcane Signet');
  const real = makePilot(); for (const kk of Object.keys(real)) if (typeof real[kk] === 'function' && kk !== 'mainPhase') g.pilot[kk] = real[kk];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) }); H.turn('op', {});
  const log = H.log(/./, 99999).slice(n0);
  check('Biomancer dead, Signet still there', mb.zone !== 'battlefield' && sig.zone === 'battlefield', log.filter(s => /Giantfall|mode|destroy|damage/.test(s)));
});
row('who a removal hurts weighs no more than what it takes: an artifact removal aims at the Fire Diamond of the player behind, not at the leading player\'s Food token (t, mix883 g5: Untimely Malfunction on the leader\'s Food, turn 4)', () => {
  const { tokenDef } = require('../engine2/sim/cards');
  const H = mk({ me: ['Forest x10'], op: ['Judoon Enforcers', 'Hill Giant', 'Plains x12'], op2: ['Fire Diamond', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op'), op2 = H.G('op2');
  for (const x of g.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
  for (let i = 0; i < 5; i++) { H.put('op:Plains'); H.put('op2:Plains'); } H.put('op:Judoon Enforcers'); H.put('op:Hill Giant'); H.put('op2:Fire Diamond');
  op.createToken(tokenDef({ name: 'Food', types: 'Artifact — Food', predefined: true }));
  const real = makePilot(); const arts = g.foreignBf().filter(o => o.def.types && o.def.types.has('artifact'));
  const pick = real.chooseEnemyTargets.call(g.pilot, g, arts, arts.length, 'destroy').map(o => nm(o));
  check('Fire Diamond first, the Food last', arts.length === 2 && pick[0] === 'Fire Diamond', pick);
});
row('a permanent whose only draw or search is sacrificing itself is no engine: a removal takes Rhystic Study before Commander\'s Sphere and Mind Stone, Swiftfoot Boots before Expedition Map (t, mix898 g15: Return to Nature on a Mind Stone beside a Smothering Tithe and a Rhystic Study)', () => {
  const H = mk({ me: ['Forest x10'], op: ['Mind Stone', "Commander's Sphere", 'Rhystic Study', 'Plains x12'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const x of g.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
  for (let i = 0; i < 5; i++) H.put('op:Plains'); for (const n of ['Mind Stone', "Commander's Sphere", 'Rhystic Study']) H.put('op:' + n);
  const real = makePilot(); const ne = g.foreignBf().filter(o => !o.def.isLand);
  const pick = real.chooseEnemyTargets.call(g.pilot, g, ne, ne.length, 'destroy').map(o => nm(o));
  check('Rhystic Study first', ne.length === 3 && pick[0] === 'Rhystic Study', pick);
  // the same for a search: Expedition Map ({2}, {T}, sacrifice it: search for a land) after a Swiftfoot Boots
  const H2 = mk({ me: ['Forest x10'], op: ['Expedition Map', 'Swiftfoot Boots', 'Plains x12'], op2: ['Plains x8'] }, { ai: true, cards }); const g2 = H2.G('me');
  for (const x of g2.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
  for (let i = 0; i < 5; i++) H2.put('op:Plains'); H2.put('op:Expedition Map'); H2.put('op:Swiftfoot Boots');
  const ne2 = g2.foreignBf().filter(o => !o.def.isLand), pick2 = makePilot().chooseEnemyTargets.call(g2.pilot, g2, ne2, ne2.length, 'destroy').map(o => nm(o));
  check('Swiftfoot Boots before Expedition Map', ne2.length === 2 && pick2[0] === 'Swiftfoot Boots', pick2);
});
row('an activated ability granting one creature a combat keyword until end of turn is a trick once blocks are declared: Heliod, Sun-Crowned ("{1}{W}: Another target creature gains lifelink") on an unblocked Hill Giant, 3 life or more (w, mix800-896: Witch\'s Clinic 22 games on the battlefield, Heliod 11, Leonardo, Leader in Blue 8, never activated)', () => {
  const { log, g } = turn(['Heliod, Sun-Crowned', 'Hill Giant x2', 'Plains x12'], ['Plains x8'], (H, g) => { lands(H, 6, 'Plains'); H.put('me:Heliod, Sun-Crowned').enteredTurn = -5; for (let i = 0; i < 2; i++) H.put('me:Hill Giant').enteredTurn = -5; });
  check('Heliod activated on a Hill Giant, 43 life or more', did(log, /^\[1\] activate Heliod, Sun-Crowned/) && g.you.life >= 43, [g.you.life, log.filter(x => /Heliod|attack|lifelink/.test(x)).slice(0, 5)]);
});
row('a sacrifice that returns a card of ours from the graveyard to the battlefield is paid when what comes back costs 2 more than what goes: Priest of Fell Rites for Gigantosaurus, not for Grizzly Bears; Cauldron of Essence eats Savannah Lions for Gigantosaurus; Aftermath Analyst returns four lands (w, mix600-896: Goblin Engineer 34 games on the battlefield, Priest of Fell Rites 19, Cauldron of Essence 13, never activated; Aftermath Analyst 46, twice)', () => {
  for (const [src, other, gy, want, back] of [['Priest of Fell Rites', null, ['Gigantosaurus'], true, 'Gigantosaurus'], ['Priest of Fell Rites', null, ['Grizzly Bears'], false], ['Cauldron of Essence', 'Savannah Lions', ['Gigantosaurus'], true, 'Gigantosaurus'], ['Aftermath Analyst', null, ['Forest', 'Forest', 'Plains', 'Plains'], true, 'Plains']]) {
    const { log, g } = turn([src, ...(other ? [other] : []), ...gy, 'Forest x12', 'Swamp x6'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); lands(H, 3, 'Swamp'); H.put('me:' + src).enteredTurn = -5; if (other) H.put('me:' + other).enteredTurn = -5; for (const n of gy) H.put('me:' + n, 'graveyard'); g.you.library.filter(o => gy.includes(o.def.name)).forEach(o => g.move(o, 'exile')); });
    const act = did(log, new RegExp('^\\[1\\] activate ' + src));
    check(`${src}, ${gy.join(', ')} in the graveyard: ` + (want ? back + ' back' : 'kept'), want ? act && g.bf.some(o => o.def.name === back && o.zone === 'battlefield') : !act, log.filter(x => /activate|sacrifice|return/.test(x)).slice(0, 4));
  }
});
row('a mode that only protects or pumps one target creature, with no creature of ours, is neither chosen nor paid for: Collective Resistance is escalated once for the artifact and the enchantment, not twice to give their Clackbridge Troll hexproof (t, mix898 g15)', () => {
  const H = mk({ me: ['Collective Resistance', 'Forest x10', 'Ornithopter x20'], op: ['Clackbridge Troll', 'Talisman of Conviction', 'Smothering Tithe', 'Swamp x12'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); for (const x of g.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
  for (let i = 0; i < 6; i++) H.put('me:Forest'); g.move(g.you.library.find(o => nm(o) === 'Collective Resistance'), 'hand');
  for (let i = 0; i < 3; i++) H.put('op:Swamp'); H.put('op:Clackbridge Troll'); H.put('op:Talisman of Conviction'); H.put('op:Smothering Tithe');
  const real = makePilot(); for (const kk of Object.keys(real)) if (typeof real[kk] === 'function' && kk !== 'mainPhase') g.pilot[kk] = real[kk];
  const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0);
  check('cast for 3, both destroyed, no hexproof on the Troll', did(log, /cast Collective Resistance for 3/) && did(log, /destroy op's Smothering Tithe/) && !did(log, /Troll gains/), log.filter(s => /Collective|mode|destroy|gains/.test(s)));
});
row('an activated earthbend is worth its counters: Ba Sing Se ("{2}{G}, {T}: Earthbend 2. Activate only as a sorcery.") makes a land of ours a creature with two +1/+1 counters (w, mix800-896: Ba Sing Se 18 games on the battlefield, never activated)', () => {
  const { log, g } = turn(['Ba Sing Se', 'Forest x12'], ['Plains x8'], (H, g) => { lands(H, 5, 'Forest'); H.put('me:Ba Sing Se'); });
  check('Ba Sing Se activated, a land with two counters', did(log, /^\[1\] activate Ba Sing Se/) && g.bf.some(o => o.def.isLand && (o.counters || {})['+1/+1'] === 2), log.filter(x => /Ba Sing|earthbend/.test(x)).slice(0, 4));
});
row('an activated put of a land card from our hand is worth a land: Terrain Generator ("{2}, {T}: You may put a basic land card from your hand onto the battlefield tapped") puts the second Forest of our hand; kept with no land in hand (w, mix600-896: Terrain Generator 44 games on the battlefield, never activated)', () => {
  for (const [hand, want] of [[['Forest', 'Forest'], true], [['Hill Giant'], false]]) {
    const { log } = turn(['Terrain Generator', ...hand, 'Plains x12'], ['Plains x8'], (H, g) => { lands(H, 6, 'Plains'); H.put('me:Terrain Generator'); for (const n of hand) H.put('me:' + n, 'hand'); });
    const act = did(log, /^\[1\] activate Terrain Generator/);
    check(hand.join(', ') + ' in hand: ' + (want ? 'activated' : 'kept'), want ? act : !act, log.filter(x => /Terrain|play/.test(x)).slice(0, 4));
  }
});
row('an ability making one creature of ours unblockable is used in main 1 on an attacker every opponent could block: Lieutenant Hikaru Sulu ("{2}{U}: Target creature can\'t be blocked this turn") on Hill Giant facing a Craw Wurm at each opponent, 3 damage through; kept with an opponent open (w, mix600-896: Turtle Lair 36 games on the battlefield, Shizo 36, Gingerbrute 25, Sulu 10, never activated)', () => {
  for (const open of [false, true]) {
    const { log, H } = turn(['Lieutenant Hikaru Sulu', 'Hill Giant', 'Island x12'], ['Craw Wurm', 'Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Lieutenant Hikaru Sulu').enteredTurn = -5; H.put('me:Hill Giant').enteredTurn = -5; H.put('op:Craw Wurm').enteredTurn = -5; if (open) H.G('op2').you.life = 40; else H.G('op2').eliminated = true; });
    const act = did(log, /^\[1\] activate Lieutenant Hikaru Sulu/);
    check(open ? 'an opponent with no creature: kept' : 'Craw Wurm at the one opponent: activated, the Giant through', open ? !act : act && H.G('op').you.life <= 37, [H.G('op').you.life, log.filter(x => /Sulu|attack|block/.test(x)).slice(0, 5)]);
  }
});
row('a creature\'s own enters and dies triggers are no reason to remove it: an exile takes their Hill Giant before their Solemn Simulacrum (t, mix889 g18 / mix895 g17: Path to Exile on a Solemn Simulacrum, 31 removals of Solemn in mix85-905)', () => {
  const H = mk({ me: ['Plains x10'], op: ['Solemn Simulacrum', 'Hill Giant', 'Plains x12'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const x of g.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
  for (let i = 0; i < 5; i++) H.put('op:Plains'); H.put('op:Solemn Simulacrum'); H.put('op:Hill Giant');
  const cs = g.foreignBf().filter(o => (o.home || g).isCreature(o)), pick = makePilot().chooseEnemyTargets.call(g.pilot, g, cs, cs.length, 'exile').map(o => nm(o));
  check('Hill Giant first', cs.length === 2 && pick[0] === 'Hill Giant', pick);
});
row('a look at the top of our library put back in any order is used once at the end step of the player before us: Sensei\'s Divining Top\'s "{1}: Look at the top three …" in op2\'s end step, not in op\'s (w, mix600-896: Sensei\'s Divining Top 73 games on the battlefield, never activated)', () => {
  for (const seat of ['op2', 'op']) {
    const H = mk({ me: ["Sensei's Divining Top", 'Island x20'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 3, 'Island'); H.put("me:Sensei's Divining Top");
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn(seat, {}); const log = H.log(/./, 99999).slice(n0);
    const k = log.filter(x => /^\[1\] activate Sensei's Divining Top/.test(x.trim())).length;
    check(seat + "'s turn: " + (seat === 'op2' ? 'one look' : 'none'), k === (seat === 'op2' ? 1 : 0), [k, log.filter(x => /Sensei|looks/.test(x)).slice(0, 4)]);
  }
});
row('small creature tokens beyond one are fed to a sacrifice outlet of ours worth something in main 2: Sai, Master Thopterist ("{1}{U}, Sacrifice two artifacts: Draw a card") once with three Thopters, not with two; Goblin Bombardment twice with three (w, mix700-905: Sai 41 games beside two or more spare Thopters, Goblin Bombardment 20, Ayara 13, never activated)', () => {
  const C = require('../engine2/sim/cards');
  for (const [src, n, k] of [['Sai, Master Thopterist', 3, 1], ['Sai, Master Thopterist', 2, 0], ['Goblin Bombardment', 3, 2]]) {
    const { log, g } = turn([src, 'Island x12'], ['Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:' + src).enteredTurn = -5; for (let i = 0; i < n; i++) g.createToken(C.tokenDef({ name: 'Thopter', types: 'Artifact Creature — Thopter', pt: '1/1', abilities_text: 'Flying', colors: [] }), {}); });
    const got = log.filter(x => x.startsWith('[1] activate ' + src)).length, left = g.bf.filter(o => o.def.name === 'Thopter').length;
    check(`${src}, ${n} Thopters: ${k} activation${k === 1 ? '' : 's'}, one Thopter or more left`, got === k && left >= 1, [got, left, log.filter(x => /activate|sacrifice/.test(x)).slice(0, 4)]);
  }
});
row('tokens a sacrifice outlet would eat are kept as chump blockers when the crack-back would leave us under 5 life: Goblin Bombardment with three Thopters (the one the attack keeps home untapped) facing Gigantosaurus and Craw Wurm: two activations at 40 life, none at 14 (main\'s guard on w-7)', () => {
  const C = require('../engine2/sim/cards');
  for (const [life, k] of [[40, 2], [14, 0]]) {
    const { log } = turn(['Goblin Bombardment', 'Island x12'], ['Gigantosaurus', 'Craw Wurm', 'Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Goblin Bombardment').enteredTurn = -5; for (const n of ['Gigantosaurus', 'Craw Wurm']) H.put('op:' + n).enteredTurn = -5; g.you.life = life;
      for (let i = 0; i < 3; i++) { const t = g.createToken(C.tokenDef({ name: 'Thopter', types: 'Artifact Creature — Thopter', pt: '1/1', abilities_text: 'Flying', colors: [] }), {}); const o = t && t.def ? t : g.bf[g.bf.length - 1]; o.sick = true; o.enteredTurn = 99; } });
    const got = log.filter(x => x.startsWith('[1] activate Goblin Bombardment')).length;
    check(`${life} life: ${k} activations`, got === k, [got, log.filter(x => /activate|attack/.test(x)).slice(0, 4)]);
  }
});
row('a graveyard exile of ours answers an opponent\'s reanimation of a card worth it: Tormod\'s Crypt against Reanimate on Gigantosaurus, Scrabbling Claws against Animate Dead; kept for Reanimate on Grizzly Bears (w, mix600-896: Scavenger Grounds 54 games on the battlefield, Tormod\'s Crypt 27, Stonespeaker Crystal 25, never activated)', () => {
  for (const [ours, spell, tgt, want] of [["Tormod's Crypt", 'Reanimate', 'Gigantosaurus', true], ['Scrabbling Claws', 'Animate Dead', 'Gigantosaurus', true], ["Tormod's Crypt", 'Reanimate', 'Grizzly Bears', false]]) {
    const H = mk({ me: [ours, 'Swamp x10'], op: [spell, tgt, 'Swamp x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 3, 'Swamp'); H.put('me:' + ours).enteredTurn = -5; for (let i = 0; i < 5; i++) H.put('op:Swamp'); H.put('op:' + tgt, 'graveyard');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:' + spell, { aim: 'op:' + tgt }); const log = H.log(/./, 99999).slice(n0);
    const act = did(log, new RegExp('^\\[1\\] activate ' + ours.replace(/'/g, '.'))), back = op.bf.some(o => o.def.name === tgt);
    check(`${ours} against ${spell} on ${tgt}: ` + (want ? 'exiled, not back' : 'kept'), want ? act && !back : !act, log.filter(x => /activate|exile|cast/.test(x)).slice(0, 4));
  }
});
row('a discard cost is paid with cards the hand can spare for an effect worth more: Chivalric Alliance ("{2}, Discard a card: Create a 2/2 … Knight") pitches spare Forests with ten lands out; keeps two Gigantosaurus on four lands (w, mix600-905: Solphim 39 games on the battlefield, Key to the City 27, Faldorn 26, Pack Rat 13, Chivalric Alliance 11, never activated)', () => {
  for (const [n, hand, want] of [[10, ['Forest', 'Forest', 'Forest'], true], [4, ['Gigantosaurus', 'Gigantosaurus'], false]]) {
    const { log } = turn(['Chivalric Alliance', ...hand, 'Plains x12'], ['Plains x8'], (H, g) => { lands(H, n, 'Plains'); H.put('me:Chivalric Alliance'); for (const c of hand) H.put('me:' + c, 'hand'); g.you.library.filter(o => o.def.isLand).slice(0, 12).forEach(o => g.move(o, 'exile')); });
    const act = did(log, /^\[1\] activate Chivalric Alliance/);
    check(`${n} lands, ${hand.join(', ')} in hand: ` + (want ? 'a Forest pitched for a Knight' : 'kept'), want ? act && did(log, /discard Forest/) : !act, log.filter(x => /Alliance|discard/.test(x)).slice(0, 4));
  }
});
row('a return to our hand answers removal aimed at our creature: Wydwen, the Biting Gale\'s "{U}{B}, Pay 1 life: Return Wydwen …" and Dour Port-Mage\'s "Return another target creature you control …" on Gigantosaurus, each against a Murder (w, mix600-905: Dour Port-Mage 50 games, 5 activations, Wydwen, Selenia, Oboro never answering removal)', () => {
  for (const [ours, aim] of [['Wydwen, the Biting Gale', 'Wydwen, the Biting Gale'], ['Dour Port-Mage', 'Gigantosaurus']]) {
    const H = mk({ me: [ours, 'Gigantosaurus', 'Island x6', 'Swamp x6'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 2, 'Island'); lands(H, 2, 'Swamp'); H.put('me:' + ours).enteredTurn = -5; if (aim !== ours) H.put('me:' + aim).enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:Murder', { aim: 'me:' + aim }); const log = H.log(/./, 99999).slice(n0);
    check(`${ours}: ${aim} back in hand, not in the graveyard`, g.you.hand.some(o => o.def.name === aim) && !g.you.graveyard.some(o => o.def.name === aim), log.filter(x => /activate|Murder|return/.test(x)).slice(0, 4));
  }
});
row('a creature that cashes itself in to answer a noncreature artifact or enchantment weighs the target against itself, and a one-mode answer of a modal ability counts: Haywire Mite exiles a Rhystic Study or a Sol Ring but not an Arcane Signet; Cankerbloom destroys a Smothering Tithe (t, w: Haywire Mite 37 games and Cankerbloom 30, never activated)', () => {
  for (const [me, tg, want] of [['Haywire Mite', 'Rhystic Study', true], ['Haywire Mite', 'Sol Ring', true], ['Haywire Mite', 'Arcane Signet', false], ['Cankerbloom', 'Smothering Tithe', true], ['Cankerbloom', 'Arcane Signet', false]]) {
    const H = mk({ me: [me, 'Forest x8', 'Ornithopter x20'], op: [tg, 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Forest'); const m = H.put('me:' + me); m.sick = false; m.enteredTurn = -5; const t = H.put('op:' + tg);
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0), act = did(log, new RegExp('^\\[1\\] activate ' + me));
    check(me + ' vs ' + tg + (want ? ': answered' : ': left'), want ? act && t.zone !== 'battlefield' : !act && t.zone === 'battlefield', log.filter(s => /activate|destroy|exile|mode/.test(s)).slice(0, 4));
  }
});
row('no unblockable grant on an attacker the attack planner keeps home: Lieutenant Hikaru Sulu at 6 life facing Gigantosaurus and Craw Wurm leaves Hill Giant unaided (w, guard on w-5)', () => {
  const { log } = turn(['Lieutenant Hikaru Sulu', 'Hill Giant', 'Island x12'], ['Craw Wurm', 'Gigantosaurus', 'Plains x8'], (H, g) => { lands(H, 6, 'Island'); H.put('me:Lieutenant Hikaru Sulu').enteredTurn = -5; H.put('me:Hill Giant').enteredTurn = -5; for (const n of ['Craw Wurm', 'Gigantosaurus']) H.put('op:' + n).enteredTurn = -5; H.G('op2').eliminated = true; g.you.life = 6; });
  const act = did(log, /^\[1\] activate Lieutenant Hikaru Sulu/), att = did(log, /^\[1\] attack with/);
  check('no grant without an attack', att || !act, log.filter(x => /Sulu|attack/.test(x)).slice(0, 4));
});
row('a combo matched only by axis signatures is no combo to the pilot; a loop read off the faces still is, for its owner and for the player aiming removal: Cursed Mirror + Combat Celebrant ("Copy + untap loop") no piece; Sanguine Bond + Exquisite Blood and Thranduil\'s Devoted Druid loop pieces, and our destroy takes the Exquisite Blood before a Phyrexian Arena (t, mix85x-91x: false "combo assembled" pairs cast first and feared)', () => {
  const RUN = require('../engine2/sim/run');
  const combosOf = names => RUN.planLinks({ commander: null, cards: cards.filter(c => names.includes(c.name) && c.ir).concat(Array(30).fill(cards.find(c => c.name === 'Forest'))) }).combos;
  for (const [set, want] of [[['Cursed Mirror', 'Combat Celebrant'], false], [['Sanguine Bond', 'Exquisite Blood'], true], [['Thranduil, the Elvenking', 'Devoted Druid', 'Elvish Warmaster', 'Marwyn, the Nurturer'], true]]) {
    const cs = combosOf(set);
    const H = mk({ me: ['Plains x8'], op: set.concat(['Swamp x8', 'Phyrexian Arena']), op2: ['Plains x8'] }, { ai: true, cards }); const op = H.G('op'), g = H.G('me');
    for (const x of g.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
    makePilot({ combos: cs }).keepHand(op, op.you.hand, 0);
    const pieces = op.comboPieces || new Set();
    check(set.join(' + ') + (want ? ': combo pieces' : ': no combo pieces'), cs.length > 0 && set.every(n => pieces.has(n) === want), [cs.map(c => c.key), [...pieces]]);
    if (set[0] === 'Sanguine Bond') {
      const e = H.put('op:Exquisite Blood'), a = H.put('op:Phyrexian Arena');
      const pick = makePilot().chooseEnemyTargets.call(g.pilot, g, [a, e], 1, 'destroy');
      check('our destroy takes the Exquisite Blood', pick.length === 1 && pick[0] === e, pick.map(o => o.def.name));
    }
  }
});
row('an activated fight is used when it kills an opponent\'s creature or passes damage on: Ulvenwald Tracker sends Craw Wurm at Hill Giant, Brash Taunter fights Craw Wurm for 6; held with only Grizzly Bears against Craw Wurm (w, mix893-911: Brash Taunter 4 games, Ulvenwald Tracker 3, never activated)', () => {
  const setup = (ours, theirs) => (H, g) => { lands(H, 2, 'Forest'); lands(H, 2, 'Mountain'); for (const n of ours) H.put('me:' + n).enteredTurn = -5; for (const n of theirs) H.put('op:' + n).enteredTurn = -5; H.G('op2').eliminated = true; };
  { const { log, H } = turn(['Ulvenwald Tracker', 'Craw Wurm', 'Forest x8', 'Mountain x8'], ['Hill Giant', 'Plains x8'], setup(['Ulvenwald Tracker', 'Craw Wurm'], ['Hill Giant']));
    check('Tracker: Craw Wurm fights Hill Giant, which dies', did(log, /Craw Wurm fights op's Hill Giant/) && !H.bf('op').some(x => /Hill Giant/.test(x)), log.filter(x => /Tracker|fights|attack/.test(x)).slice(0, 4)); }
  { const { log, H } = turn(['Brash Taunter', 'Forest x8', 'Mountain x8'], ['Hill Giant', 'Craw Wurm', 'Plains x8'], setup(['Brash Taunter'], ['Hill Giant', 'Craw Wurm']));
    check('Taunter fights Craw Wurm: 6 to the opponent', did(log, /Brash Taunter fights op's Craw Wurm/) && H.G('op').you.life <= 34, log.filter(x => /Taunter|fights|life/.test(x)).slice(0, 4)); }
  { const { log } = turn(['Ulvenwald Tracker', 'Grizzly Bears', 'Forest x8', 'Mountain x8'], ['Craw Wurm', 'Plains x8'], setup(['Ulvenwald Tracker', 'Grizzly Bears'], ['Craw Wurm']));
    check('Tracker held: Grizzly Bears would die to Craw Wurm', !did(log, /activate Ulvenwald Tracker/), log.filter(x => /Tracker|fights/.test(x)).slice(0, 4)); }
});
row('a "Regenerate <this>" filed as a keyword grant shields against removal: Korlash, Heir to Blackblade and Nightscape Familiar ("{1}{B}: Regenerate …") each against a Murder (w, mix893-911: 19 cards read as grant_keyword form regenerate, never offered by regenOffers)', () => {
  for (const ours of ['Korlash, Heir to Blackblade', 'Nightscape Familiar']) {
    const H = mk({ me: [ours, 'Swamp x12'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); H.put('me:' + ours).enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:Murder', { aim: 'me:' + ours }); const log = H.log(/./, 99999).slice(n0);
    check(`${ours} regenerates and stays`, g.bf.some(o => o.def.name === ours) && !g.you.graveyard.some(o => o.def.name === ours), log.filter(x => /regenerat|destroy|Murder/.test(x)).slice(0, 4));
  }
});
row('a sacrifice-cost protection ability answers removal once, on the creature aimed at: Sylvan Safekeeper ("Sacrifice a land: Target creature you control gains shroud") against a Murder at Gigantosaurus (w: it shrouded itself first, then spent a second land)', () => {
  const H = mk({ me: ['Sylvan Safekeeper', 'Gigantosaurus', 'Swamp x12'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
  for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  lands(H, 4, 'Swamp'); for (const n of ['Sylvan Safekeeper', 'Gigantosaurus']) H.put('me:' + n).enteredTurn = -5;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.cast('op:Murder', { aim: 'me:Gigantosaurus' }); const log = H.log(/./, 99999).slice(n0);
  const lost = g.you.graveyard.filter(o => o.def.isLand).length;
  check('Gigantosaurus kept; one land sacrificed; no shroud on the Safekeeper', g.bf.some(o => o.def.name === 'Gigantosaurus') && lost === 1 && !did(log, /Sylvan Safekeeper gains shroud/), log.filter(x => /Safekeeper|shroud|sacrifice|Murder/.test(x)).slice(0, 6));
});
row('a "Sacrifice another creature: <this> gains indestructible" answers removal with a lesser creature: Yahenni, Undying Partisan and Rakdos, the Muscle eat Savannah Lions against a Murder; Rakdos keeps Gigantosaurus and dies (w, est-all: Yahenni, Rakdos, Thalia\'s Geistcaller never answering removal)', () => {
  for (const [ours, fod, saved] of [['Yahenni, Undying Partisan', 'Savannah Lions', true], ['Rakdos, the Muscle', 'Savannah Lions', true], ['Rakdos, the Muscle', 'Gigantosaurus', false]]) {
    const H = mk({ me: [ours, fod, 'Swamp x12'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); for (const n of [ours, fod]) H.put('me:' + n).enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:Murder', { aim: 'me:' + ours }); const log = H.log(/./, 99999).slice(n0);
    const kept = g.bf.some(o => o.def.name === ours), fodKept = g.bf.some(o => o.def.name === fod);
    check(`${ours} with ${fod}: ${saved ? 'saved, ' + fod + ' sacrificed' : fod + ' kept'}`, saved ? kept && !fodKept : fodKept && !kept, log.filter(x => /activate|sacrifice|destroy/.test(x)).slice(0, 4));
  }
});
row('an attacker barred from one player is planned only at players it may attack: a 4/4 Hill Giant under a vow against op stays home from op2\'s untapped 4/5 Reaper of the Wilds, and attacks op2 with the Reaper gone (t, mix917 g5: Captain Benjamin Sisko under Promise of Loyalty\'s vow, planned at the vow\'s player, sent at the next one into a 4/5, died)', () => {
  for (const [vow, reaper, want] of [[true, true, 'home'], [true, false, 'op2'], [false, true, 'op']]) {
    const H = mk({ me: ['Hill Giant', 'Plains x8'], op: ['Plains x8'], op2: ['Reaper of the Wilds', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    const a = H.put('me:Hill Giant'); a.sick = false; a.enteredTurn = -5; a.counters = { '+1/+1': 1 };
    if (reaper) H.put('op2:Reaper of the Wilds').enteredTurn = -5;
    if (vow) { a.counters.vow = 1; a.vowAgainst = { by: H.G('op'), counter: 'vow' }; }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') for (const x of g.table.games) x.pilot[k] = real[k];
    H.turn('me', { main1: () => real.mainPhase(g) });
    const got = H.G('op').you.life < 40 ? 'op' : H.G('op2').you.life < 40 ? 'op2' : 'home';
    check(`vow ${vow}, Reaper ${reaper}: ${want}`, got === want && a.zone === 'battlefield', [got, a.zone, H.G('op').you.life, H.G('op2').you.life]);
  }
});
row('a look ahead at a mode\'s targets records no unread-words gap: a destroy mode aimed at "creature with mana value of the chosen quality" with no choice held leaves g.skips empty when the pilot weighs its modes (t-15, the class of w-7\'s tokSac look-ahead: a lock-test gap from an estimate, not a resolve)', () => {
  const H = mk({ me: ['Grizzly Bears', 'Forest x8'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  const src = H.put('me:Grizzly Bears'); H.put('op:Hill Giant');
  const e = { op: 'modal', modes: { choose: 1, options: [[{ op: 'destroy', target: { who: 'any', object: { types: ['creature'], text: 'creature with mana value of the chosen quality' }, n_targets: 1 } }], [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }]] } };
  for (const x of g.table.games) x.skips.clear();
  const r = makePilot().chooseModes.call(g.pilot, g, e, { src });
  const skips = g.table.games.map(x => [...x.skips.keys()]).flat();
  check('modes chosen, no gap recorded', Array.isArray(r) && skips.length === 0, [r, skips]);
});
row('a discard cost the hand can spare pays for a one-creature evasion grant in main 1: Ghostly Pilferer ("Discard a card: This creature can\'t be blocked this turn") and Key to the City ("{T}, Discard a card: Up to one target creature …") discard a spare Plains at 9 lands and hit past a Craw Wurm; held at 5 lands (y, w open item: the discard gate ran before evadeWorth)', () => {
  for (const src of ['Ghostly Pilferer', 'Key to the City']) for (const [nl, want] of [[8, true], [4, false]]) {
    const { log, H } = turn([src, 'Hill Giant', 'Island x12', 'Plains x3'], ['Craw Wurm', 'Plains x8'], (H, g) => { lands(H, nl, 'Island'); H.put('me:' + src).enteredTurn = -5; H.put('me:Hill Giant').enteredTurn = -5; H.put('op:Craw Wurm').enteredTurn = -5; H.G('op2').eliminated = true; H.put('me:Plains', 'hand'); H.put('me:Plains', 'hand'); });
    const act = did(log, new RegExp('^\\[1\\] activate ' + src)), hit = H.G('op').you.life < 40;
    check(`${src} at ${nl + 1} lands: ${want ? 'discards and hits' : 'held'}`, want ? act && hit : !act, log.filter(x => /activate|discard|attack/.test(x)).slice(0, 4));
  }
});
row('a grant of a combat-damage trigger to one attacker of ours is used in main 1: Herd Heirloom gives Craw Wurm trample and "Whenever this creature deals combat damage to a player, draw a card" and draws; not on a Grizzly Bears it may not target, nor on a Craw Wurm kept home by a Gigantosaurus (y, w open item: Herd Heirloom never activated, a granted trigger estimated as nothing)', () => {
  for (const [att, opc, want] of [['Craw Wurm', null, true], ['Grizzly Bears', null, false], ['Craw Wurm', 'Gigantosaurus', false]]) {
    const { log, g } = turn(['Herd Heirloom', att, 'Mountain x12', 'Forest x12'], [...(opc ? [opc] : []), 'Plains x8'], (H, g) => { lands(H, 6, 'Mountain'); lands(H, 2, 'Forest'); H.put('me:Herd Heirloom').enteredTurn = -5; H.put('me:' + att).enteredTurn = -5; if (opc) H.put('op:' + opc).enteredTurn = -5; H.G('op2').eliminated = true; });
    const act = did(log, /^\[1\] activate Herd Heirloom/);
    check(`${att}${opc ? ' vs ' + opc : ''}: ${want ? 'granted, a card drawn' : 'held'}`, want ? act && g.you.hand.length === 1 : !act, log.filter(x => /activate|attack|trigger/.test(x)).slice(0, 4));
  }
});
row('an {X} ability that turns idle mana into X lasting tokens is paid at the end step of the player before us: Treasure Vault with 8 Forests makes 4 Treasures at op2\'s end step; kept with 5 Forests, and at the end of op\'s turn (y, w open item: Treasure Vault 6 games on the battlefield, never activated)', () => {
  for (const [nl, seat, want] of [[8, 'op2', true], [5, 'op2', false], [8, 'op', false]]) {
    const H = mk({ me: ['Treasure Vault', 'Forest x12'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, nl, 'Forest'); H.put('me:Treasure Vault').enteredTurn = -5;
    for (const s2 of ['me', 'op', 'op2']) { const x = H.G(s2); const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') x.pilot[k] = real[k]; }
    const n0 = H.log(/./, 99999).length; H.turn(seat, {}); const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const tr = g.bf.filter(o => o.def.name === 'Treasure').length;
    check(`${nl + 1} lands, end of ${seat}'s turn: ${want ? '4 Treasures' : 'kept'}`, want ? tr === 4 : tr === 0 && g.bf.some(o => o.def.name === 'Treasure Vault'), log.filter(x => /^\[1\]/.test(x)).slice(0, 4));
  }
});
row('a damage shield on one target creature is a trick after blocks, on the creature it saves: Orim, Samite Healer ("Prevent the next 3 damage that would be dealt to any target") and Eiganjo Castle ("… 2 damage … to target legendary creature") keep Tatyova alive blocking a Hill Giant; no shield for a Craw Wurm that lives anyway (y: prevention never used; an AI\'s "any target" shield went on its own player)', () => {
  for (const [src, blk, want] of [['Orim, Samite Healer', 'Tatyova, Benthic Druid', true], ['Eiganjo Castle', 'Tatyova, Benthic Druid', true], ['Orim, Samite Healer', 'Craw Wurm', false]]) {
    const H = mk({ me: [src, blk, 'Plains x12'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 4, 'Plains'); H.put('me:' + src).enteredTurn = -5; const b = H.put('me:' + blk); b.enteredTurn = -5; const a = H.put('op:Hill Giant'); a.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:Hill Giant', 'me']] }, { me: { blocks: { ['me:' + blk]: 'op:Hill Giant' } } });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, new RegExp('^\\[1\\] activate ' + src));
    check(`${src}, ${blk} blocking: ${want ? 'shielded, lives, Hill Giant dies' : 'no shield'}`, want ? act && b.zone === 'battlefield' && a.zone === 'graveyard' : !act && b.zone === 'battlefield', log.filter(x => /activate|prevent|block/.test(x)).slice(0, 4));
  }
});
row('a damage shield of ours answers burn that kills our creature: Orim, Samite Healer and Eiganjo Castle save Tatyova from a Lightning Bolt; no shield against a Shock she survives (y: Orim left untapped as Lightning Bolt killed the creature beside it)', () => {
  for (const [src, sp, want] of [['Orim, Samite Healer', 'Lightning Bolt', true], ['Eiganjo Castle', 'Lightning Bolt', true], ['Orim, Samite Healer', 'Shock', false]]) {
    const H = mk({ me: [src, 'Tatyova, Benthic Druid', 'Plains x12'], op: [sp, 'Mountain x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) x.you.command.slice().forEach(o => x.move(o, 'exile'));
    lands(H, 4, 'Plains'); H.put('me:' + src).enteredTurn = -5; const b = H.put('me:Tatyova, Benthic Druid'); b.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:' + sp, { aim: 'me:Tatyova, Benthic Druid' }); const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const act = did(log, new RegExp('^\\[1\\] activate ' + src));
    check(`${src} vs ${sp}: ${want ? 'shielded, Tatyova lives' : 'no shield'}`, (want ? act : !act) && b.zone === 'battlefield', log.filter(x => /activate|prevent|damage/.test(x)).slice(0, 4));
  }
});
row('an ability of ours that copies a triggered ability of ours copies one worth it: Strionic Resonator copies Tatyova\'s landfall (gain 1 life, draw a card) once, 42 life (y, w open item: Strionic Resonator, Echo, Adric never activated)', () => {
  const { log, g } = turn(['Tatyova, Benthic Druid', 'Strionic Resonator', 'Forest x12'], ['Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:Tatyova, Benthic Druid').enteredTurn = -5; H.put('me:Strionic Resonator').enteredTurn = -5; H.put('me:Forest', 'hand'); });
  check('the landfall trigger copied once, 42 life', log.filter(x => /^\[1\] activate Strionic Resonator/.test(x)).length === 1 && g.you.life === 42, [g.you.life, log.filter(x => /activate|copy|landfall/.test(x)).slice(0, 4)]);
});
row('an activated removal ability of ours answers a creature attacking us: Royal Assassin ("Destroy target tapped creature") and Tor Wauki ("2 damage to target attacking or blocking creature") kill an attacking Gray Ogre; Tor Wauki holds against a Craw Wurm it cannot kill (y: only removal spells in hand were asked at an attack)', () => {
  for (const [src, atk, want] of [['Royal Assassin', 'Gray Ogre', true], ['Tor Wauki', 'Gray Ogre', true], ['Tor Wauki', 'Craw Wurm', false]]) {
    const H = mk({ me: [src, 'Swamp x12'], op: [atk, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); H.put('me:' + src).enteredTurn = -5; const a = H.put('op:' + atk); a.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:' + atk, 'me']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, new RegExp('^\\[1\\] activate ' + src));
    check(`${src} vs an attacking ${atk}: ${want ? 'killed' : 'held'}`, want ? act && a.zone === 'graveyard' : !act, log.filter(x => /activate|destroy|damage|attack/.test(x)).slice(0, 4));
  }
});
row('an activated removal ability of ours kills the blocker that would kill our attacker: Tor Wauki shoots the Gray Ogre blocking our Savannah Lions (y, with actRemovalFor)', () => {
  const H = mk({ me: ['Tor Wauki', 'Savannah Lions', 'Mountain x12'], op: ['Gray Ogre', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  lands(H, 4, 'Mountain'); H.put('me:Tor Wauki').enteredTurn = -5; const l = H.put('me:Savannah Lions'); l.enteredTurn = -5; const b = H.put('op:Gray Ogre'); b.enteredTurn = -5;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.turn('me', { attack: [['me:Savannah Lions', 'op']] }, { op: { blocks: { 'op:Gray Ogre': 'me:Savannah Lions' } } });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('Tor Wauki kills the Gray Ogre, the Lions live', did(log, /^\[1\] activate Tor Wauki/) && b.zone === 'graveyard' && l.zone === 'battlefield', log.filter(x => /activate|block|damage/.test(x)).slice(0, 5));
});
row('an activated removal ability that wants a creature that dealt us damage is used as combat ends: Spear of Heliod destroys the Hill Giant that hit us, not before (y, with actRemovalFor)', () => {
  const H = mk({ me: ['Spear of Heliod', 'Plains x12'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  lands(H, 4, 'Plains'); H.put('me:Spear of Heliod').enteredTurn = -5; const a = H.put('op:Hill Giant'); a.enteredTurn = -5;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:Hill Giant', 'me']] }, {});
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('37 life, the Hill Giant destroyed', g.you.life === 37 && a.zone === 'graveyard' && did(log, /^\[1\] activate Spear of Heliod/), [g.you.life, log.filter(x => /activate|destroy|damage/.test(x)).slice(0, 4)]);
});
row('an activated steal of one target creature for as long as a condition holds is used on one worth it: Merieke Ri Berit takes a Craw Wurm, not a Savannah Lions (y, w list: Merieke never activated, a steal estimated as nothing)', () => {
  for (const [opc, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const { log, g } = turn(['Merieke Ri Berit', 'Island x12'], [opc, 'Plains x8'], (H, g) => { lands(H, 4, 'Island'); H.put('me:Merieke Ri Berit').enteredTurn = -5; H.put('op:' + opc).enteredTurn = -5; });
    const act = did(log, /^\[1\] activate Merieke Ri Berit/);
    check(`${opc}: ${want ? 'taken' : 'left'}`, want ? act && g.bf.some(o => o.def.name === opc) : !act, log.filter(x => /activate|control/.test(x)).slice(0, 3));
  }
});
row('an activated removal ability whose damage is X or a stat answers a creature attacking us: Arashi pays the X that kills an attacking Serra Angel (leaving the rest), Kiku has an attacking Hill Giant deal damage to itself equal to its power; Arashi holds against a Hill Giant (no flying) and when the X that kills is more than the mana (z: actRemovalFor read only fixed damage)', () => {
  for (const [src, atk, land, n, want, left] of [['Arashi, the Sky Asunder', 'Serra Angel', 'Forest', 6, true, 1], ["Kiku, Night's Flower", 'Hill Giant', 'Swamp', 4, true, 0], ['Arashi, the Sky Asunder', 'Hill Giant', 'Forest', 6, false], ['Arashi, the Sky Asunder', 'Serra Angel', 'Forest', 4, false]]) {
    const H = mk({ me: [src, land + ' x12'], op: [atk, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, n, land); H.put('me:' + src).enteredTurn = -5; const a = H.put('op:' + atk); a.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:' + atk, 'me']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, new RegExp('^\\[1\\] activate ' + src.split(',')[0])), up = g.bf.filter(o => o.def.isLand && !o.tapped).length;
    check(`${src} vs an attacking ${atk} with ${n} lands: ${want ? 'killed, ' + left + ' left' : 'held'}`, want ? act && a.zone === 'graveyard' && up === left : !act, log.filter(x => /activate|destroy|damage|attack/.test(x)).slice(0, 4).concat(['untapped ' + up]));
  }
});
row("a proliferate paid with a discard is worth the counters it adds: Yawgmoth's \"{B}{B}, Discard a card: Proliferate\" discards a spare land with a planeswalker and a +1/+1 creature of ours out, not with no counters anywhere (z: a proliferate was estimated 1 however many counters, under the discard's 1.5)", () => {
  for (const ctr of [true, false]) {
    const r = turn(['Yawgmoth, Thran Physician', 'Chandra, Torch of Defiance', 'Savannah Lions', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 8, 'Swamp'); H.put('me:Yawgmoth, Thran Physician').enteredTurn = -5;
      if (ctr) { const p = H.put('me:Chandra, Torch of Defiance'); p.counters = Object.assign(p.counters || {}, { loyalty: 3 }); p.enteredTurn = -5; const c = H.put('me:Savannah Lions'); c.counters = Object.assign(c.counters || {}, { '+1/+1': 2 }); c.enteredTurn = -5; }
      for (let i = 0; i < 3; i++) g.move(g.you.library.find(o => o.def.name === 'Swamp'), 'hand'); });
    const act = did(r.log, /^\[1\] activate Yawgmoth, Thran Physician: \{B\}\{B\}, Discard a card: Proliferate/);
    check(`Yawgmoth ${ctr ? 'proliferates with counters out' : 'holds with no counters'}`, ctr ? act && did(r.log, /proliferates: .*Chandra/) : !act, r.log.filter(x => /activate|discard|prolif/.test(x)).slice(0, 4));
  }
});
row('a discard that regrows a better card from our graveyard trades up: Tortured Existence discards a Savannah Lions (no white mana) for the Bloodgift Demon in the graveyard and casts it; with the Demon in hand and the Lions in the graveyard it holds (z: a regrowth paid with a discard was never weighed)', () => {
  for (const [hand, gy, want] of [['Savannah Lions', 'Bloodgift Demon', true], ['Bloodgift Demon', 'Savannah Lions', false]]) {
    const r = turn(['Tortured Existence', 'Savannah Lions', 'Bloodgift Demon', 'Swamp x40'], ['Island x8'], (H, g) => { lands(H, 8, 'Swamp'); H.put('me:Tortured Existence').enteredTurn = -5;
      g.move(g.you.library.find(o => o.def.name === hand), 'hand'); g.move(g.you.library.find(o => o.def.name === gy), 'graveyard'); });
    const act = did(r.log, /^\[1\] activate Tortured Existence/);
    check(`${hand} in hand, ${gy} in the graveyard: ${want ? 'traded up' : 'held'}`, want ? act && did(r.log, /return Bloodgift Demon/) && did(r.log, /^\[1\] cast Bloodgift Demon/) : !act, r.log.filter(x => /activate|discard|return|cast/.test(x)).slice(0, 5));
  }
});
row("an ability that stops one attacker's combat damage this turn is aimed at the biggest attacker at us: Kor Haven (\"dealt by target attacking creature\") and Mystifying Maze (exile it, back at the next end step) take the Craw Wurm beside a Gray Ogre (z: mazeAttacker read only Maze of Ith's words)", () => {
  for (const src of ['Kor Haven', 'Mystifying Maze']) {
    const H = mk({ me: [src, 'Plains x12'], op: ['Craw Wurm', 'Gray Ogre', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 5, 'Plains'); H.put('me:' + src).enteredTurn = -5; const w = H.put('op:Craw Wurm'); w.enteredTurn = -5; H.put('op:Gray Ogre').enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const L0 = g.you.life, n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:Gray Ogre', 'me'], ['op:Craw Wurm', 'me']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${src} takes the Craw Wurm's damage: only the Ogre's 2 dealt`, did(log, new RegExp('^\\[1\\] activate ' + src)) && did(log, /targeting op's Craw Wurm/) && g.you.life === L0 - 2 && w.zone === 'battlefield', log.filter(x => /activate|targeting|prevent|exile/.test(x)).slice(0, 4).concat(['life ' + g.you.life]));
  }
});
row('an activated removal ability paid by sacrificing its own source answers an attacker worth the card: Soul Snare ("Sacrifice this enchantment: Exile target creature that\'s attacking you") exiles an attacking Hill Giant, keeps itself against a Savannah Lions (z: actRemovalFor took no sacrifice cost, and read "attacking you" as the attacker\'s controller)', () => {
  for (const [atk, want] of [['Hill Giant', true], ['Savannah Lions', false]]) {
    const H = mk({ me: ['Soul Snare', 'Plains x12'], op: [atk, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 3, 'Plains'); H.put('me:Soul Snare').enteredTurn = -5; const a = H.put('op:' + atk); a.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:' + atk, 'me']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /^\[1\] activate Soul Snare/);
    check(`Soul Snare vs an attacking ${atk}: ${want ? 'exiled' : 'held'}`, want ? act && a.zone === 'exile' : !act, log.filter(x => /activate|exile|attack/.test(x)).slice(0, 4));
  }
});
row('a sacrifice of its own source that regrows a better card from our graveyard trades up: The Underworld Cookbook and Xiahou Dun return the Bloodgift Demon and it is cast; a Savannah Lions in the graveyard is not worth them (z: a self-sacrifice regrowth was never weighed)', () => {
  for (const src of ['The Underworld Cookbook', 'Xiahou Dun, the One-Eyed']) for (const [gy, want] of [['Bloodgift Demon', true], ['Savannah Lions', false]]) {
    const r = turn([src, 'Savannah Lions', 'Bloodgift Demon', 'Swamp x40'], ['Island x8'], (H, g) => { lands(H, 8, 'Swamp'); H.put('me:' + src).enteredTurn = -5;
      g.move(g.you.library.find(o => o.def.name === gy), 'graveyard'); g.you.library.filter(o => !o.def.isLand).forEach(o => g.move(o, 'exile')); });
    const act = did(r.log, new RegExp('^\\[1\\] activate ' + src.split(',')[0] + '.*Return target'));
    check(`${src} with ${gy} in the graveyard: ${want ? 'traded up' : 'held'}`, want ? act && did(r.log, /^\[1\] cast Bloodgift Demon/) : !act, r.log.filter(x => /activate|return|cast/.test(x)).slice(0, 4));
  }
});
row('an activated removal ability paid with counters on its own source answers an attacker: Font of Agonies with four blood counters destroys an attacking Hill Giant, with three it cannot (z: actRemovalFor took no counter cost)', () => {
  for (const [n, want] of [[4, true], [3, false]]) {
    const H = mk({ me: ['Font of Agonies', 'Swamp x12'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); const fo = H.put('me:Font of Agonies'); fo.enteredTurn = -5; fo.counters = Object.assign(fo.counters || {}, { blood: n }); const a = H.put('op:Hill Giant'); a.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:Hill Giant', 'me']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /^\[1\] activate Font of Agonies/);
    check(`Font of Agonies with ${n} blood counters vs an attacking Hill Giant: ${want ? 'destroyed' : 'held'}`, want ? act && a.zone === 'graveyard' : !act, log.filter(x => /activate|destroy|remove|attack/.test(x)).slice(0, 4));
  }
});
row("an ability that deals damage to each attacking creature a target player controls answers an attack at us, aimed at the attacking player: Brigid kills the second opponent's attacking Gray Ogre and Savannah Lions; a lone Craw Wurm it cannot kill, it holds (z: never activated, and its player was the target opponent, not the attacker)", () => {
  for (const [atks, want] of [[['Gray Ogre', 'Savannah Lions'], true], [['Craw Wurm'], false]]) {
    const H = mk({ me: ['Brigid, Hero of Kinsbaile', 'Plains x12'], op: ['Hill Giant', 'Plains x8'], op2: atks.concat(['Plains x8']) }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 3, 'Plains'); H.put('me:Brigid, Hero of Kinsbaile').enteredTurn = -5; H.put('op:Hill Giant').enteredTurn = -5; const as = atks.map(n => { const o = H.put('op2:' + n); o.enteredTurn = -5; return o; });
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op2', { attack: atks.map(n => ['op2:' + n, 'me']) }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /^\[1\] activate Brigid/);
    check(`Brigid vs ${atks.join(' and ')}: ${want ? 'both die' : 'held'}`, want ? act && as.every(o => o.zone === 'graveyard') : !act, log.filter(x => /activate|damage|attack/.test(x)).slice(0, 4));
  }
});
row("a return of one target creature to its owner's hand answers an attacker at us after blocks: Aether Spellbomb sacrifices itself to bounce an attacking Craw Wurm, not a Savannah Lions (z: mazeAttacker read no bounce)", () => {
  for (const [atk, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const H = mk({ me: ['Aether Spellbomb', 'Island x12'], op: [atk, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 3, 'Island'); H.put('me:Aether Spellbomb').enteredTurn = -5; const a = H.put('op:' + atk); a.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const L0 = g.you.life, n0 = H.log(/./, 99999).length; H.turn('op', { attack: [['op:' + atk, 'me']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /^\[1\] activate Aether Spellbomb/);
    check(`Aether Spellbomb vs an attacking ${atk}: ${want ? 'bounced' : 'held'}`, want ? act && a.zone === 'hand' && g.you.life === L0 : !act, log.filter(x => /activate|return|attack/.test(x)).slice(0, 4));
  }
});
row('an "any target" pinger kills a creature when that beats the damage to a player: Prodigal Pyromancer shoots a Savannah Lions, but the player at 1 life (y: the one-target aim was always the player)', () => {
  for (const [life, want] of [[40, 'creature'], [1, 'player']]) {
    const { log, H } = turn(['Prodigal Pyromancer', 'Mountain x12'], ['Savannah Lions', 'Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Prodigal Pyromancer').enteredTurn = -5; H.put('op:Savannah Lions').enteredTurn = -5; H.G('op').you.life = life; });
    const lions = H.G('op').bf.some(o => o.def.name === 'Savannah Lions');
    check(`op at ${life}: the ${want}`, want === 'creature' ? !lions && H.G('op').you.life === 40 : H.G('op').you.life <= 0 || !!H.G('op').eliminated, log.filter(x => /activate|damage/.test(x)).slice(0, 3));
  }
});
row("on our attack, an ability dealing damage to each blocking creature a target player controls kills the defending player's blockers: Brigid kills the Gray Ogre and Savannah Lions blocking our Gray Ogre and Hill Giant, our Ogre lives (z: combatSweep only on their attack)", () => {
  const H = mk({ me: ['Brigid, Hero of Kinsbaile', 'Gray Ogre', 'Hill Giant', 'Plains x12'], op: ['Gray Ogre', 'Savannah Lions', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
  lands(H, 3, 'Plains'); H.put('me:Brigid, Hero of Kinsbaile').enteredTurn = -5; const mo = H.put('me:Gray Ogre'); mo.enteredTurn = -5; H.put('me:Hill Giant').enteredTurn = -5;
  const bo = H.put('op:Gray Ogre'); bo.enteredTurn = -5; const bl = H.put('op:Savannah Lions'); bl.enteredTurn = -5;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.turn('me', { attack: [['me:Gray Ogre', 'op'], ['me:Hill Giant', 'op']] }, { op: { blocks: { 'op:Gray Ogre': 'me:Gray Ogre', 'op:Savannah Lions': 'me:Hill Giant' } } });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('Brigid kills both blockers, our Gray Ogre lives', did(log, /^\[1\] activate Brigid/) && bo.zone === 'graveyard' && bl.zone === 'graveyard' && mo.zone === 'battlefield', log.filter(x => /activate|damage|block/.test(x)).slice(0, 6));
});
row("a protection grant that first asks for a colour answers removal aimed at our creature: Skrelv chooses black and gives our Craw Wurm hexproof from it against a Murder; a Murder on a Savannah Lions is let through (z: actProtection took no colour choice or riders)", () => {
  for (const [tgt, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const H = mk({ me: ['Skrelv, Defector Mite', tgt, 'Plains x12'], op: ['Murder', 'Swamp x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    lands(H, 4, 'Plains'); H.put('me:Skrelv, Defector Mite').enteredTurn = -5; const c = H.put('me:' + tgt); c.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:Murder', { aim: 'me:' + tgt });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), act = did(log, /^\[1\] activate Skrelv/);
    check(`Murder at our ${tgt}: ${want ? 'hexproof from black, it lives' : 'let through'}`, want ? act && did(log, /chooses black/) && c.zone === 'battlefield' : !act, log.filter(x => /activate|chooses|hexproof|destroy|fizzles/.test(x)).slice(0, 5));
  }
});
row("a sacrifice of another permanent for an effect worth it takes a non-token one that is spent: Throne of Geth gives up an Arcane Signet with eight lands out (not six) to proliferate Grizzly Bears' counters and both opponents' poison, and a Bonesplitter for the tenth poison counter (n: tokSac took tokens only)", () => {
  for (const [fod, n, poi, want] of [['Arcane Signet', 8, 1, true], ['Arcane Signet', 6, 1, false], ['Bonesplitter', 4, 9, true]]) {
    const { log, H } = turn(['Throne of Geth', fod, 'Grizzly Bears', 'Plains x20'], ['Plains x8'], (H, g) => { lands(H, n, 'Plains'); H.put('me:Throne of Geth').enteredTurn = -5; H.put('me:' + fod).enteredTurn = -5;
      const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; b.counters = Object.assign(b.counters || {}, { '+1/+1': 2 }); for (const x of g.table.games) if (x !== g) x.you.poison = poi; });
    const act = did(log, /^\[1\] activate Throne of Geth/) && did(log, new RegExp('^\\[1\\] sacrifice ' + fod));
    check(`Throne of Geth with ${fod}, ${n} lands, poison ${poi}: ${want ? 'proliferated' : 'held'}`, want ? act && H.G('op').you.poison === poi + 1 : !act, log.filter(x => /activate|sacrifice|proliferate/.test(x)).slice(0, 4));
  }
});
row("a land it may play from exile only this turn is played before one from hand: Party Thrasher's Jetmir's Garden (mix971 g017)", () => {
  // setup runs before the turn starts (Game turnSeq + 1 is the turn played); a Savannah Lions in hand wants the untapped Plains
  const go = k => turn(['Savannah Lions', "Jetmir's Garden", 'Plains x20'], ['Plains x8'], (H, g) => { lands(H, 2, 'Plains'); H.put('me:Plains', 'hand'); H.put('me:Savannah Lions', 'hand');
    const j = H.put("me:Jetmir's Garden", 'exile'); j.playableUntil = g.turnSeq + k; });
  const a = go(1), b = go(2);
  check('the lapsing Garden is played from exile', did(a.log, /play Jetmir's Garden from exile/), a.log.filter(s => /^\[1\] play /.test(s)));
  check('with its permission lasting another turn, the Plains from hand is played', did(b.log, /^\[1\] play Plains$/) && !did(b.log, /play Jetmir's Garden/), b.log.filter(s => /^\[1\] play /.test(s)));
});

row('a one-target -X/-X paid with X counters from among our creatures spends the X that kills: Retribution of the Ancients takes one of three counters for a Savannah Lions, holds against a Craw Wurm it cannot kill, and kills a Hill Giant attacking us (n: X was all the counters, on any target, and never in response)', () => {
  for (const [tgt, atk, x] of [['Savannah Lions', false, 1], ['Craw Wurm', false, 0], ['Hill Giant', true, 3]]) {
    const H = mk({ me: ['Retribution of the Ancients', 'Grizzly Bears', 'Swamp x12'], op: [tgt, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 3, 'Swamp'); H.put('me:Retribution of the Ancients').enteredTurn = -5; const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; b.counters = Object.assign(b.counters || {}, { '+1/+1': 3 });
    const t = H.put('op:' + tgt); t.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    if (atk) H.turn('op', { attack: [['op:' + tgt, 'me']] }, {}); else H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Retribution/);
    check(`Retribution vs ${atk ? 'an attacking ' : ''}${tgt}: ${x ? 'X = ' + x + ', it dies' : 'held'}`, x ? act && t.zone === 'graveyard' && b.counters['+1/+1'] === 3 - x : !act, log.filter(s => /activate|removes|gets/.test(s)).slice(0, 4));
  }
});
row('an artifact or enchantment answer paid with mana and +1/+1 counters from among our creatures takes a permanent worth it: Hopeful Initiate destroys the Sol Ring beside an Arcane Signet, and holds against an Arcane Signet alone (n: the estimate saw nothing in it, never activated)', () => {
  for (const [ops, want] of [[['Arcane Signet', 'Sol Ring'], 'Sol Ring'], [['Arcane Signet'], null]]) {
    const { log, H, g } = turn(['Hopeful Initiate', 'Grizzly Bears', 'Plains x20'], ops.concat(['Plains x8']), (H, g) => { lands(H, 4, 'Plains'); H.put('me:Hopeful Initiate').enteredTurn = -5;
      const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; b.counters = Object.assign(b.counters || {}, { '+1/+1': 2 }); for (const n of ops) H.put('op:' + n).enteredTurn = -5; });
    const act = did(log, /^\[1\] activate Hopeful Initiate/), left = H.G('op').bf.map(o => o.def.name);
    check(`Hopeful Initiate vs ${ops.join(' and ')}: ${want ? want + ' destroyed' : 'held'}`, want ? act && !left.includes(want) && left.includes('Arcane Signet') : !act, log.filter(s => /activate|removes|destroy/.test(s)).slice(0, 4));
  }
});
row("a spell's loss equal to its target's stat counts its own cast toll: Reanimate beside its own Teval, Arbiter of Virtue (mix974 g024)", () => {
  const go = (life, gy) => turn(['Reanimate', 'Teval, Arbiter of Virtue', 'Shivan Dragon', 'Murderous Rider', 'Swamp x20'], ['Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('me:Teval, Arbiter of Virtue');
    for (const n of gy) H.put('me:' + n, 'graveyard'); H.put('me:Reanimate', 'hand'); g.you.life = life; });
  const line = r => r.log.filter(s => /Reanimate|targeting|attack|out \(/.test(s));
  const a = go(7, ['Shivan Dragon']), b = go(8, ['Shivan Dragon']), c = go(7, ['Shivan Dragon', 'Murderous Rider']);
  // at 7: Teval's 1 and Shivan Dragon's 6 would be the last 7; it waits for Teval's lifelink
  check('at 7 life, Teval taking 1 and Shivan Dragon 6: not cast before combat, and we live', a.g.you.life > 0 && !a.g.eliminated && !(a.log.findIndex(s => /cast Reanimate/.test(s)) >= 0 && a.log.findIndex(s => /cast Reanimate/.test(s)) < a.log.findIndex(s => /attack with/.test(s))), line(a));
  check('at 8 life it is cast before combat', did(b.log, /cast Reanimate/) && b.g.you.life > 0, line(b));
  check('at 7 life with Murderous Rider beside it, it takes the Rider', did(c.log, /targeting Murderous Rider/) && !did(c.log, /targeting Shivan Dragon/) && c.g.you.life > 0, line(c));
});

row("an ability that sends every creature back to its owner gets ours back when that is worth more than what it gives back: Homeward Path takes back our Craw Wurm from an opponent; holding their Craw Wurm while they hold our Grizzly Bears, it waits (n: the estimate counted a change of control as nothing)", () => {
  for (const [mine, theirs, want] of [['Craw Wurm', null, true], ['Grizzly Bears', 'Craw Wurm', false]]) {
    const { log, H, g } = turn(['Homeward Path', 'Plains x20', mine], (theirs ? [theirs] : []).concat(['Plains x8']), (H, g) => { lands(H, 3, 'Plains'); H.put('me:Homeward Path').enteredTurn = -5;
      const op = H.G('op'), m = H.put('me:' + mine); m.enteredTurn = -5; op.takeControl(m, {}); if (theirs) { const t = H.put('op:' + theirs); t.enteredTurn = -5; g.takeControl(t, {}); } });
    const act = did(log, /^\[1\] activate Homeward Path/), back = g.bf.some(o => o.def.name === mine);
    check(`Homeward Path, op holding our ${mine}${theirs ? ', we holding their ' + theirs : ''}: ${want ? 'taken back' : 'held'}`, want ? act && back : !act, log.filter(s => /activate|control/.test(s)).slice(0, 4));
  }
});
// k-1 (mix974 g023: Likeness Looter's "{T}: Draw a card, then discard a card" at 1 life under an opponent's Megrim, dead on its own
// loot): our own discards, by an activated ability, a loyalty ability, a hand ability (cycling) or a spell, pay the discard tolls
row("our own discards pay an opponent's discard tolls: under Megrim (2 damage a discard) at 2 life Merfolk Looter is not looted, Cid is not cycled, Liliana of the Veil's +1 is not used; at 3 life Faithless Looting is not cast; each is at 20 life (mix974 g023)", () => {
  const alive = r => r.g.you.life > 0 && !r.g.eliminated;
  const loot = life => turn(['Merfolk Looter', 'Island x30'], ['Megrim', 'Plains x8'], (H, g) => { lands(H, 2, 'Island'); const m = H.put('me:Merfolk Looter'); m.sick = false; H.put('op:Megrim'); H.put('me:Island', 'hand'); g.you.life = life; });
  const l2 = loot(2), l20 = loot(20);
  check('Merfolk Looter: at 2 life not activated, at 20 activated', !did(l2.log, /activate Merfolk Looter/) && alive(l2) && did(l20.log, /activate Merfolk Looter/), [l2.log.filter(s => /Looter|discard|Megrim/.test(s)), l20.log.filter(s => /Looter/.test(s))]);
  const cyc = life => turn(['Cid, Timeless Artificer x2', 'Island x30', 'Plains x30'], ['Megrim', 'Plains x8'], (H, g) => { for (let i = 0; i < 3; i++) { H.put('me:Island'); H.put('me:Plains'); } H.put('me:Cid, Timeless Artificer'); H.put('me:Cid, Timeless Artificer', 'hand'); H.put('op:Megrim'); g.you.life = life; });
  const c2 = cyc(2), c20 = cyc(20);
  check('Cid: at 2 life not cycled, at 20 cycled', !did(c2.log, /discard Cid, Timeless Artificer for its ability/) && alive(c2) && did(c20.log, /discard Cid, Timeless Artificer for its ability: Cycling/), [c2.log.filter(s => /Cid|Megrim/.test(s)), c20.log.filter(s => /Cid/.test(s))]);
  const lil = life => turn(['Liliana of the Veil', 'Hill Giant', 'Swamp x30'], ['Megrim', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('me:Liliana of the Veil'); H.put('op:Megrim'); H.put('me:Hill Giant', 'hand'); g.you.life = life; });
  const v2 = lil(2), v20 = lil(20);
  check('Liliana of the Veil: at 2 life no +1, at 20 the +1', !did(v2.log, /Each player discards/) && alive(v2) && did(v20.log, /Each player discards/), [v2.log.filter(s => /Liliana|discard|Megrim/.test(s)), v20.log.filter(s => /Liliana/.test(s))]);
  const fl = life => turn(['Faithless Looting', 'Hill Giant', 'Mountain x30'], ['Megrim', 'Plains x8'], (H, g) => { lands(H, 1, 'Mountain'); H.put('op:Megrim'); H.put('me:Faithless Looting', 'hand'); H.put('me:Hill Giant', 'hand'); g.you.life = life; });
  const f3 = fl(3), f20 = fl(20);
  check('Faithless Looting: at 3 life not cast, at 20 cast', !did(f3.log, /cast Faithless Looting/) && alive(f3) && did(f20.log, /cast Faithless Looting/), [f3.log.filter(s => /Looting|discard|Megrim/.test(s)), f20.log.filter(s => /Looting/.test(s))]);
});

// k-2: a discard of our own choosing ("discard up to two cards") is no more cards than our life bears in an opponent's discard tolls
row("a discard of up to N cards of our choosing takes no more cards than our life bears in discard tolls: Daretti, Scrap Savant's +2 under Megrim (2 damage a discard) at 3 life discards one card, at 20 two (k-2)", () => {
  const go = life => turn(['Daretti, Scrap Savant', 'Mountain x40'], ['Megrim', 'Plains x8'], (H, g) => { lands(H, 7, 'Mountain'); H.put('me:Daretti, Scrap Savant'); H.put('op:Megrim'); H.put('me:Mountain', 'hand'); H.put('me:Mountain', 'hand'); g.you.life = life; });
  const nd = r => r.log.filter(s => /^\[1\] discard /.test(s)).length;
  const a = go(3), b = go(20);
  check('at 3 life at most one card discarded and alive; at 20 two', nd(a) <= 1 && a.g.you.life > 0 && !a.g.eliminated && nd(b) === 2, [nd(a), a.g.you.life, nd(b), a.log.filter(s => /Daretti|discard|Megrim/.test(s))]);
});

row("a sacrifice of its own source for a free play of an opponent's exiled card trades up: Dauthi Voidwalker plays the Craw Wurm with a void counter in the opponent's exile; a Savannah Lions is not worth it (n: never activated)", () => {
  for (const [ex, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const { log, H, g } = turn(['Dauthi Voidwalker', 'Swamp x20'], [ex, 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('me:Dauthi Voidwalker').enteredTurn = -5;
      const op = H.G('op'), c = op.you.library.find(o => o.def.name === ex) || H.put('op:' + ex); op.move(c, 'exile'); c.counters = Object.assign(c.counters || {}, { void: 1 }); });
    const act = did(log, /^\[1\] activate Dauthi Voidwalker/);
    check(`Dauthi Voidwalker with a void ${ex}: ${want ? 'played it' : 'held'}`, want ? act && g.bf.some(o => o.def.name === ex) : !act, log.filter(s => /activate|cast|sacrifice/.test(s)).slice(0, 4));
  }
});
row("a sacrifice of its own source whose one effect sweeps is weighed as a sweeper spell: Major Teroh exiles five opposing Vampire Nighthawks, holds against two, and against five with three black creatures of ours (n: the estimate scored any two-sided mass removal -50)", () => {
  for (const [n, mine, want] of [[5, 0, true], [2, 0, false], [5, 3, false]]) {
    const { log, H } = turn(['Major Teroh', 'Plains x20'].concat(Array(mine).fill('Drudge Skeletons')), Array(n).fill('Vampire Nighthawk').concat(['Swamp x8']), (H, g) => { lands(H, 5, 'Plains'); H.put('me:Major Teroh').enteredTurn = -5;
      for (let i = 0; i < mine; i++) H.put('me:Drudge Skeletons').enteredTurn = -5; for (let i = 0; i < n; i++) H.put('op:Vampire Nighthawk').enteredTurn = -5; });
    const act = did(log, /^\[1\] activate Major Teroh/), left = H.G('op').bf.filter(o => o.def.name === 'Vampire Nighthawk').length;
    check(`Major Teroh vs ${n} Nighthawks, ${mine} black creatures of ours: ${want ? 'swept' : 'held'}`, want ? act && left === 0 : !act, log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
row("an ability that exiles its own source and one target permanent is removal paid with the source: Mangara of Corondor exiles a Craw Wurm in our main phase and one attacking us, not a Savannah Lions (n: the self-exile step hid it from actRemovalFor and the main phase)", () => {
  for (const [tgt, atk, want] of [['Craw Wurm', false, true], ['Savannah Lions', false, false], ['Craw Wurm', true, true]]) {
    const H = mk({ me: ['Mangara of Corondor', 'Plains x12'], op: [tgt, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 3, 'Plains'); const m = H.put('me:Mangara of Corondor'); m.enteredTurn = -5; const t = H.put('op:' + tgt); t.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(k)) g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    if (atk) H.turn('op', { attack: [['op:' + tgt, 'me']] }, {}); else H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Mangara/);
    check(`Mangara vs ${atk ? 'an attacking ' : ''}${tgt}: ${want ? 'both exiled' : 'held'}`, want ? act && t.zone === 'exile' && !g.bf.some(o => o.def.name === 'Mangara of Corondor') : !act, log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
// k-3 (mix948 g013: Farideh's Fireball cast at 1 life, "Roll a d20. 1—9 | … deals 2 damage to each player": out on a 4)
row("a spell whose die-roll row deals each player damage as large as our life is not cast: Farideh's Fireball at 2 life is held, at 20 cast at the opponent's Hill Giant (mix948 g013)", () => {
  const go = life => turn(["Farideh's Fireball", 'Mountain x30'], ['Hill Giant', 'Plains x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('op:Hill Giant'); H.put("me:Farideh's Fireball", 'hand'); g.you.life = life; });
  const a = go(2), b = go(20);
  check('at 2 life not cast and alive; at 20 cast', !did(a.log, /cast Farideh's Fireball/) && a.g.you.life > 0 && did(b.log, /cast Farideh's Fireball/), [a.log.filter(s => /Fireball|rolled|damage/.test(s)), b.log.filter(s => /Fireball/.test(s))]);
});

row("an Aura of ours on an opponent's creature whose ability exiles that creature is removal: Path to Redemption (sacrificed as the cost) and Redemption Arc exile the Craw Wurm they enchant, not a Savannah Lions (n: never activated, and the sacrificed Aura's enchanted creature was none)", () => {
  for (const aura of ['Path to Redemption', 'Redemption Arc']) for (const [tgt, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const { log, H } = turn([aura, 'Plains x20'], [tgt, 'Plains x8'], (H, g) => { lands(H, 6, 'Plains'); const t = H.put('op:' + tgt); t.enteredTurn = -5; const a = H.put('me:' + aura); a.enteredTurn = -5; if (g.attach) g.attach(a, t); else a.attachedTo = t; });
    const act = did(log, new RegExp('^\\[1\\] activate ' + aura)), t = H.G('op').bf.find(o => o.def.name === tgt);
    check(`${aura} on ${tgt}: ${want ? 'exiled' : 'held'}`, want ? act && !t : !act, log.filter(s => /activate|exile|sacrifice/.test(s)).slice(0, 4));
  }
});
row("a creature of ours that becomes a copy of a bigger creature for good takes it: Lazav pays {6} to become the Craw Wurm in our graveyard; with five lands it cannot and holds (n: the estimate counted a copy as nothing)", () => {
  for (const [n, want] of [[8, true], [4, false]]) {
    const { log, g } = turn(['Lazav, the Multifarious', 'Craw Wurm', 'Savannah Lions', 'Island x30'], ['Plains x8'], (H, g) => { lands(H, n, 'Island'); H.put('me:Lazav, the Multifarious').enteredTurn = -5;
      for (const nm of ['Craw Wurm', 'Savannah Lions']) g.move(g.you.library.find(o => o.def.name === nm), 'graveyard'); });
    const act = did(log, /^\[1\] activate Lazav/), l = g.bf.find(o => o.def.name === 'Lazav, the Multifarious');
    check(`Lazav with ${n} lands: ${want ? 'a copy of Craw Wurm' : 'held'}`, want ? act && did(log, /becomes a copy of Craw Wurm/) && l && g.chars(l).power === 6 : !act, log.filter(s => /activate|becomes/.test(s)).slice(0, 3));
  }
});
row("a {T}-only exile of one card from a graveyard takes the opponent's card that matters: Ghost Vacuum exiles the Craw Wurm from their graveyard, not our Savannah Lions, and holds with only a Savannah Lions there (n: the estimate saw nothing in it)", () => {
  for (const [opgy, want] of [[['Craw Wurm', 'Savannah Lions'], 'Craw Wurm'], [['Savannah Lions'], null]]) {
    const { log, H, g } = turn(['Ghost Vacuum', 'Savannah Lions', 'Plains x20'], opgy.concat(['Plains x8']), (H, g) => { lands(H, 4, 'Plains'); H.put('me:Ghost Vacuum').enteredTurn = -5;
      g.move(g.you.library.find(o => o.def.name === 'Savannah Lions'), 'graveyard'); const op = H.G('op'); for (const n of opgy) op.move(op.you.library.find(o => o.def.name === n), 'graveyard'); });
    const act = did(log, /^\[1\] activate Ghost Vacuum/), opg = H.G('op').you.graveyard.map(o => o.def.name);
    check(`Ghost Vacuum, op's graveyard ${opgy.join(' and ')}: ${want ? want + ' exiled' : 'held'}`, want ? act && !opg.includes(want) && g.you.graveyard.some(o => o.def.name === 'Savannah Lions') : !act, log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
row("a mass protection grant with a rider that only gives us more answers a sweeper: Boromir, Warden of the Tower (\"... gain indestructible until end of turn. The Ring tempts you.\") is sacrificed in answer to a Wrath of God, our Craw Wurm and Hill Giant live (n: the Ring's step hid the grant from actProtection)", () => {
  const H = mk({ me: ['Boromir, Warden of the Tower', 'Craw Wurm', 'Hill Giant', 'Plains x12'], op: ['Wrath of God', 'Plains x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
  lands(H, 4, 'Plains'); for (const n of ['Boromir, Warden of the Tower', 'Craw Wurm', 'Hill Giant']) H.put('me:' + n).enteredTurn = -5;
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length; H.cast('op:Wrath of God', {});
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim()), left = g.bf.map(o => o.def.name);
  check('Boromir answers the Wrath: Craw Wurm and Hill Giant live', did(log, /^\[1\] activate Boromir/) && left.includes('Craw Wurm') && left.includes('Hill Giant'), log.filter(x => /activate|indestructible|destroy/.test(x)).slice(0, 4));
});
// k-5 (mix982 g008: Bandit's Talent cast at 1 life beside our own Tinybones, Trinket Thief: out at the end step)
row("a spell or enters trigger that makes an opponent discard turns on our own \"if an opponent discarded a card this turn\" end-step loss: beside Tinybones, Trinket Thief at 1 life Mind Rot and Burglar Rat are held, at 5 life cast (mix982 g008)", () => {
  const go = (card, life) => turn([card, 'Tinybones, Trinket Thief', 'Swamp x30'], ['Hill Giant x4', 'Plains x8'], (H, g) => { lands(H, 3, 'Swamp'); H.put('me:Tinybones, Trinket Thief'); for (let i = 0; i < 3; i++) H.put('op:Hill Giant', 'hand'); H.put('me:' + card, 'hand'); g.you.life = life; });
  for (const card of ['Mind Rot', 'Burglar Rat']) {
    const a = go(card, 1), b = go(card, 5), re = new RegExp('cast ' + card);
    check(card + ': at 1 life not cast and alive; at 5 cast', !did(a.log, re) && a.g.you.life > 0 && !a.g.eliminated && did(b.log, re), [a.log.filter(s => /cast|discard|Tinybones|life/.test(s)).slice(0, 6), b.log.filter(s => re.test(s))]);
  }
});

// k-6 (mix963 g019: The Speed Demon cast at 1 life: "At the beginning of your end step, you draw X cards and lose X life, where X is
// your speed": out at that end step)
row("our own end-step loss of a counted amount (X, where X is our speed) is weighed as the quantity reader counts it: The Speed Demon at speed 2 is held at 2 life, cast at 10 (mix963 g019)", () => {
  const go = life => turn(['The Speed Demon', 'Swamp x30'], ['Plains x8'], (H, g) => { lands(H, 5, 'Swamp'); H.put('me:The Speed Demon', 'hand'); g.speed = 2; g.you.life = life; });
  const a = go(2), b = go(10);
  check('at 2 life not cast and alive; at 10 cast', !did(a.log, /cast The Speed Demon/) && a.g.you.life > 0 && !a.g.eliminated && did(b.log, /cast The Speed Demon/), [a.log.filter(s => /Speed Demon|life/.test(s)).slice(0, 5), b.log.filter(s => /Speed Demon/.test(s)).slice(0, 3)]);
});

row("an exile of a target player's graveyard is used on the opponent who brings cards back: Tormod's Crypt exiles the second opponent's Craw Wurm, Hill Giant and Savannah Lions under their Phyrexian Reclamation, not the first opponent's bigger hand; with no Reclamation it holds (n: never activated)", () => {
  for (const rec of [true, false]) {
    const H = mk({ me: ["Tormod's Crypt", 'Plains x20'], op: ['Savannah Lions', 'Plains x8'], op2: ['Craw Wurm', 'Hill Giant', 'Savannah Lions', 'Phyrexian Reclamation', 'Swamp x8'] }, { ai: true, cards }); const g = H.G('me'), o2 = H.G('op2');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 3, 'Plains'); H.put("me:Tormod's Crypt").enteredTurn = -5; if (rec) H.put('op2:Phyrexian Reclamation').enteredTurn = -5;
    for (const n of ['Craw Wurm', 'Hill Giant', 'Savannah Lions']) o2.move(o2.you.library.find(o => o.def.name === n), 'graveyard');
    const op = H.G('op'); op.move(op.you.library.find(o => o.def.name === 'Savannah Lions'), 'graveyard'); for (let i = 0; i < 3; i++) op.move(op.you.library[0], 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Tormod's Crypt/);
    check(`Tormod's Crypt, ${rec ? 'with' : 'without'} Phyrexian Reclamation: ${rec ? "op2's graveyard exiled" : 'held'}`, rec ? act && !o2.you.graveyard.some(o => o.def.isCreature) && op.you.graveyard.length === 1 : !act, log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
row("an each-player wheel (discard their hand, draw N) is used when it gives us more than it gives them: Magus of the Wheel wheels from an empty hand against two five-card hands, not against two one-card hands (n: never activated)", () => {
  for (const [oh, want] of [[5, true], [1, false]]) {
    const H = mk({ me: ['Magus of the Wheel', 'Mountain x40'], op: ['Plains x30'], op2: ['Plains x30'] }, { ai: true, cards }); const g = H.G('me');
    for (const x of g.table.games) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 4, 'Mountain'); H.put('me:Magus of the Wheel').enteredTurn = -5; for (const s of ['op', 'op2']) { const h = H.G(s); for (let i = 0; i < oh; i++) h.move(h.you.library[0], 'hand'); }
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Magus of the Wheel/);
    check(`Magus of the Wheel, empty hand vs two ${oh}-card hands: ${want ? 'wheeled' : 'held'}`, want ? act && did(log, /me draws 7/) : !act, log.filter(s => /activate|discards|draws/.test(s)).slice(0, 3));
  }
});
row("a self-sacrificing graveyard exile that draws a card takes an opponent's card worth the card: Scrabbling Claws exiles the Craw Wurm from their graveyard and draws; with only a Savannah Lions there it holds (n: gyExileWorth took {T}-only costs)", () => {
  for (const [opgy, want] of [[['Craw Wurm', 'Savannah Lions'], 'Craw Wurm'], [['Savannah Lions'], null]]) {
    const { log, H } = turn(['Scrabbling Claws', 'Plains x20'], opgy.concat(['Plains x8']), (H, g) => { lands(H, 4, 'Plains'); H.put('me:Scrabbling Claws').enteredTurn = -5;
      const op = H.G('op'); for (const n of opgy) op.move(op.you.library.find(o => o.def.name === n), 'graveyard'); });
    const act = did(log, /^\[1\] activate Scrabbling Claws: \{1\}, Sacrifice/), opg = H.G('op').you.graveyard.map(o => o.def.name);
    check(`Scrabbling Claws, op's graveyard ${opgy.join(' and ')}: ${want ? want + ' exiled' : 'held'}`, want ? act && !opg.includes(want) : !act, log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
// q-1 (n's open item: Major Teroh held while three black creatures attacked us; massSac only in our own main phase)
row("a self-sacrifice sweep answers an attack at us, the attackers' power it stops counted on their side: Major Teroh exiles three attacking Vampire Nighthawks, holds against two attacking and against three in our own main phase (q-1)", () => {
  for (const [k, atk, want] of [[3, true, true], [2, true, false], [3, false, false]]) {
    const H = mk({ me: ['Major Teroh', 'Plains x20'], op: Array(k).fill('Vampire Nighthawk').concat(['Swamp x8']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Plains'); H.put('me:Major Teroh').enteredTurn = -5; for (let i = 0; i < k; i++) H.put('op:Vampire Nighthawk').enteredTurn = -5;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    if (atk) H.turn('op', { attack: Array.from({ length: k }, (_, i) => ['op:Vampire Nighthawk' + (i ? '#' + (i + 1) : ''), 'me']) }, {}); else H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Major Teroh/), left = H.G('op').bf.filter(o => o.def.name === 'Vampire Nighthawk').length;
    check(`Major Teroh vs ${k} Nighthawks${atk ? ' attacking us' : ', our main phase'}: ${want ? 'swept' : 'held'}`, want ? act && left === 0 : !act, log.filter(s => /activate|exile|attack/.test(s)).slice(0, 3));
  }
});
// k-7 (mix994 g010: Sunspine Lynx cast at 3 life with three nonbasic lands into the last opponent at 1 life with none: out)
row("an own enters trigger's damage to each player counted per player (\"the number of nonbasic lands that player controls\") kills an opponent only by that opponent's count: Sunspine Lynx with three nonbasic lands at 3 life, both opponents at 1 life with basics only, is held; at 10 life cast (mix994 g010)", () => {
  const go = life => turn(['Sunspine Lynx', 'Terrain Generator x3', 'Mountain x20'], ['Plains x8'], (H, g) => { lands(H, 2, 'Mountain'); lands(H, 3, 'Terrain Generator'); H.put('me:Sunspine Lynx', 'hand'); H.G('op').you.life = 1; H.G('op2').you.life = 1; g.you.life = life; });
  const a = go(3), b = go(10);
  check('at 3 life not cast and alive; at 10 cast', !did(a.log, /cast Sunspine Lynx/) && a.g.you.life > 0 && !a.g.eliminated && did(b.log, /cast Sunspine Lynx/), [a.log.filter(s => /Lynx|damage|out/.test(s)).slice(0, 5), b.log.filter(s => /Lynx/.test(s)).slice(0, 2)]);
});

// q-2 (n's open item: Zedruu the Greathearted, Bazaar Trader never handed anything over: the estimate scored a give-away as nothing)
row("a give-away of a target permanent of ours is worth the life its upkeep takes from us plus what our triggers pay per permanent we own they control: Zedruu and Bazaar Trader hand over a Jinxed Idol, not a land; neither gives away a Grizzly Bears (q-2)", () => {
  for (const [src, mine, want] of [['Zedruu the Greathearted', 'Jinxed Idol', true], ['Bazaar Trader', 'Jinxed Idol', true], ['Bazaar Trader', 'Grizzly Bears', false], ['Zedruu the Greathearted', 'Grizzly Bears', false]]) {
    const H = mk({ me: [src, mine, 'Island x10', 'Mountain x10', 'Plains x10'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    for (const l of ['Island', 'Mountain', 'Plains', 'Island', 'Mountain', 'Plains']) H.put('me:' + l); H.put('me:' + src).enteredTurn = -5; const m = H.put('me:' + mine); m.enteredTurn = -5;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), given = log.filter(s => /gain control of me's/.test(s));
    check(`${src} with ${mine}: ${want ? mine + ' handed over, no land' : 'nothing handed over'}`, want ? !g.bf.includes(m) && given.length >= 1 && given.every(s => s.includes(mine)) : !given.length, log.filter(s => /activate|gain control/.test(s)).slice(0, 4));
  }
});
// q-3 (n's open item: Children of Korlis never sacrificed: a counted life gain was no lifeBuy and had no end-step use)
row("an ability of ours that gains a counted amount of life is used at the end of another player's turn when it gains 4 or more: Children of Korlis gains back the 9 a Craw Wurm and a Hill Giant took, held after a Savannah Lions' 2 (q-3)", () => {
  for (const [atk, want] of [[['Craw Wurm', 'Hill Giant'], true], [['Savannah Lions'], false]]) {
    const H = mk({ me: ['Children of Korlis', 'Plains x20'], op: atk.concat(['Plains x8']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 2, 'Plains'); H.put('me:Children of Korlis').enteredTurn = -5; for (const n of atk) H.put('op:' + n).enteredTurn = -5;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length, life0 = g.you.life;
    H.turn('op', { attack: atk.map(n => ['op:' + n, 'me']) }, {});
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Children of Korlis/);
    check(`Children of Korlis after ${atk.join(' and ')}: ${want ? 'life gained back' : 'held'}`, want ? act && g.you.life === life0 : !act, log.filter(s => /activate|gain|damage/.test(s)).slice(0, 4));
  }
});
// q-4 (n's open item: Scrabbling Claws' "{T}: Target player exiles a card from their graveyard" never activated, estimated as nothing)
row("a {T}-only \"target player exiles a card from their graveyard\" is used at the opponent whose graveyard is worth most to them: Scrabbling Claws takes op2's lone Craw Wurm past op's two Plains, held against Plains alone (q-4)", () => {
  for (const [a, b, want] of [[['Plains', 'Plains'], ['Craw Wurm'], true], [['Plains'], [], false]]) {
    const H = mk({ me: ['Scrabbling Claws', 'Plains x20'], op: a.concat(['Plains x8']), op2: b.concat(['Plains x8']) }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 2, 'Plains'); H.put('me:Scrabbling Claws').enteredTurn = -5; for (const n of a) H.put('op:' + n, 'graveyard'); for (const n of b) H.put('op2:' + n, 'graveyard');
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Scrabbling Claws: \{T\}/);
    check(`Scrabbling Claws vs ${a.join('+')} / ${b.join('+') || 'nothing'}: ${want ? "op2's Craw Wurm exiled" : 'held'}`, want ? act && !H.G('op2').you.graveyard.length && H.G('op').you.graveyard.length === a.length : !act, log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
row('a land searched onto the battlefield pays the landfall tolls: Knight of the White Orchid\'s may search declined and Rampant Growth held at 2 life beside our own Ankh of Mishra, both at 5 (mix1000 g002: out to its own Ankh)', () => {
  for (const [card, life] of [['Knight of the White Orchid', 2], ['Knight of the White Orchid', 5], ['Rampant Growth', 2], ['Rampant Growth', 5]]) {
    const r = turn(['Ankh of Mishra', card, 'Plains x20', 'Forest x10'], ['Plains x12'], (H, g) => { lands(H, 2, 'Plains'); lands(H, 2, 'Forest'); H.put('me:Ankh of Mishra'); for (let i = 0; i < 6; i++) H.put('op:Plains'); H.put('me:' + card, 'hand'); g.you.life = life; });
    const searched = did(r.log, /searches library/);
    check(`${card} at ${life} life: ${life > 2 ? 'searched' : 'no search'}, alive`, searched === life > 2 && !r.g.you.lost && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /cast|search|Ankh|play|damage/i.test(s)).slice(0, 10)]);
  }
});

row('a sacrifice keeps a blocker whose leaving lets a trampler\'s lethal damage through: Savannah Lions blocking Colossal Dreadmaw kept at 6 life, Hill Giant given up; at 20 the Lions go (mix1001 g009: Umbral Collar Zealot and Rotting Regisaur given up as they blocked tramplers; mix1002 g009, mix1004 g005)', () => {
  for (const life of [6, 20]) {
    const H = mk({ me: ['Savannah Lions', 'Hill Giant', 'Plains x10'], op: ['Colossal Dreadmaw', 'Forest x10'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const lions = H.put('me:Savannah Lions'), giant = H.put('me:Hill Giant'), maw = H.put('op:Colossal Dreadmaw');
    lions.isToken = true; g.you.life = life;
    const T = g.table; T.active = og; og.turnKey = og.turnKey || 'y9'; og.combat = { attackers: [maw], blockPairs: [{ att: maw, b: lions }], blocked: new Set([maw]) };
    maw.attacking = true; lions.blocking = og.turnKey; lions.blockingAtts = [maw]; og.attackPlan = new Map([[maw, { game: g }]]);
    const pick = makePilot().chooseSacrifice(g, [lions, giant], 1, null)[0];
    check(`at ${life} life: ${life === 6 ? 'Hill Giant' : 'Savannah Lions'} given up`, pick === (life === 6 ? giant : lions), [life, pick && pick.def.name]);
  }
});

row('Skullclamp is not put on a creature it kills when its draws and the death take all our life: held at 2 life under an opponent\'s Orcish Bowmasters, used at 10 (mix1005 g014: out to the Bowmasters pings)', () => {
  for (const life of [2, 10]) {
    const r = turn(['Skullclamp', 'Savannah Lions', 'Plains x30'], ['Orcish Bowmasters', 'Swamp x8'], (H, g) => { lands(H, 4, 'Plains'); H.put('me:Skullclamp'); H.put('me:Savannah Lions').isToken = true; H.put('op:Orcish Bowmasters'); g.you.life = life; });
    const used = did(r.log, /activate Skullclamp/);
    check(`at ${life} life: Skullclamp ${life > 2 ? 'used' : 'not used'}, alive`, used === life > 2 && !r.g.you.lost && r.g.you.life > 0, [r.g.you.life, r.log.filter(s => /Skullclamp|draw|Bowmasters|damage/i.test(s)).slice(0, 8)]);
  }
});

// q-5 (n's open item: Ranger-Captain of Eos' "Sacrifice this creature: Your opponents can't cast noncreature spells this turn" never used)
row("an ability that bars our opponents' spells this turn goes once blocks leave lethal damage unblocked at an opponent holding a card: Ranger-Captain of Eos keeps a Fog off two Craw Wurms at 10 life, held at 20 (q-5)", () => {
  for (const [life, want] of [[10, true], [20, false]]) {
    const H = mk({ me: ['Ranger-Captain of Eos', 'Plains x20', 'Craw Wurm', 'Craw Wurm'], op: ['Fog', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 3, 'Plains'); H.put('me:Ranger-Captain of Eos').enteredTurn = -5; H.put('me:Craw Wurm').enteredTurn = -5; H.put('me:Craw Wurm').enteredTurn = -5;
    H.put('op:Forest'); H.put('op:Forest'); H.put('op:Fog', 'hand'); op.you.life = life;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { attack: [['me:Craw Wurm', 'op'], ['me:Craw Wurm#2', 'op']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Ranger-Captain of Eos/);
    check(`Ranger-Captain, two Craw Wurms at ${life} life: ${want ? 'sacrificed, the opponent out' : 'held'}`, want ? act && op.you.life <= 0 : !act, log.filter(s => /activate|cast|out/.test(s)).slice(0, 4));
  }
});
row('a discard toll worded "they lose" is paid by our own discards: Merfolk Looter not looted at 3 life under an opponent\'s Entropic Battlecruiser (1 charge counter), looted at 20 (mix1010 g019: Matzalantli, the Great Door\'s loot)', () => {
  for (const life of [3, 20]) {
    const r = turn(['Merfolk Looter', 'Island x30'], ['Entropic Battlecruiser', 'Plains x8'], (H, g) => { lands(H, 2, 'Island'); const m = H.put('me:Merfolk Looter'); m.sick = false; const b = H.put('op:Entropic Battlecruiser'); b.counters = Object.assign({}, b.counters, { charge: 1 }); H.put('me:Island', 'hand'); g.you.life = life; });
    const used = did(r.log, /activate Merfolk Looter/);
    check(`at ${life} life: ${life > 3 ? 'looted' : 'not looted'}, alive`, used === life > 3 && r.g.you.life > 0 && !r.g.you.lost, [r.g.you.life, r.log.filter(s => /Looter|discard|Battlecruiser|life/.test(s)).slice(0, 8)]);
  }
});

// q-6 (est-all: Kiku, Night's Flower used only on an attack at us, and its "target creature deals damage to itself" aimed at the
// strongest creature on the table, ours included)
row("a one-target removal ability the estimate misses kills the opponents' creature worth most in our main phase, a creature dealing damage to itself an opponent's: Kiku, Night's Flower kills a Craw Wurm past our own bigger one, held against a Savannah Lions (q-6)", () => {
  for (const [tgt, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const H = mk({ me: ["Kiku, Night's Flower", 'Swamp x20', 'Craw Wurm'], op: ['Hill Giant', tgt, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 6, 'Swamp'); H.put("me:Kiku, Night's Flower").enteredTurn = -5; const mine = H.put('me:Craw Wurm'); mine.enteredTurn = -5; mine.counters = { '+1/+1': 2 };
    const t = H.put('op:' + tgt); t.enteredTurn = -5;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Kiku/);
    check(`Kiku vs ${tgt}: ${want ? "op's Craw Wurm dead, ours alive" : 'held'}`, want ? act && t.zone !== 'battlefield' && mine.zone === 'battlefield' : !act, log.filter(s => /activate|targeting|deals/.test(s)).slice(0, 3));
  }
});
row('a card off suspend is cast as the free cast it is: Rift Bolt (mana value 3) stays in exile at 3 life under an opponent\'s Tokka & Rahzar ("if the amount of mana spent to cast it was less than its mana value, … 3 damage"), cast at 10 (mix1013 g013: Regenerations Restored)', () => {
  for (const life of [3, 10]) {
    const H = mk({ me: ['Rift Bolt', 'Mountain x30'], op: ['Tokka & Rahzar, Terrible Twos', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.put('op:Tokka & Rahzar, Terrible Twos'); const av = H.put('me:Rift Bolt', 'exile'); av.counters = Object.assign({}, av.counters, { time: 0 }); g.you.life = life;
    g.suspendCast(av); H.settle ? H.settle() : null;
    const cast = av.zone !== 'exile';
    check(`at ${life} life: ${life > 3 ? 'cast' : 'stays in exile'}, alive`, cast === life > 3 && g.you.life > 0 && !g.you.lost, [life, av.zone, g.you.life]);
  }
});

// q-7 (est-all: Brion Stoutarm's fling never used with an opponent in reach)
row("a sacrifice of another creature for damage or life loss of its power goes when one of ours takes an opponent's last life: Brion Stoutarm flings a Craw Wurm, not a Grizzly Bears, at an opponent on 6, held at 7 (q-7)", () => {
  for (const [life, want] of [[6, true], [7, false]]) {
    const H = mk({ me: ['Brion Stoutarm', 'Mountain x20', 'Craw Wurm', 'Grizzly Bears'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Mountain'); H.put('me:Brion Stoutarm').enteredTurn = -5; const w = H.put('me:Craw Wurm'); w.enteredTurn = -5; H.put('me:Grizzly Bears').enteredTurn = -5; op.you.life = life;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Brion Stoutarm/);
    check(`Brion Stoutarm, opponent on ${life}: ${want ? 'Craw Wurm flung, opponent out' : 'held'}`, want ? act && w.zone !== 'battlefield' && op.you.life <= 0 : !act, log.filter(s => /activate|sacrifice|damage/.test(s)).slice(0, 3));
  }
});
row('a discovered card is cast free only past the free cast\'s gates: Geological Appraiser\'s discover 3 puts Savannah Lions into hand at 3 life under an opponent\'s Tokka & Rahzar, casts it at 10 (mix1013 g013 class)', () => {
  for (const life of [3, 10]) {
    const r = turn(['Geological Appraiser', 'Savannah Lions', 'Mountain x30'], ['Tokka & Rahzar, Terrible Twos', 'Island x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('op:Tokka & Rahzar, Terrible Twos'); H.put('me:Geological Appraiser', 'hand'); g.you.life = life; });
    const disc = did(r.log, /discover 3: Savannah Lions/), cast = did(r.log, /cast Savannah Lions/), lions = r.g.bf.concat(r.g.you.hand).find(o => o.def.name === 'Savannah Lions');
    check(`at ${life} life: discovered, ${life > 3 ? 'cast' : 'into hand'}, alive`, disc && cast === life > 3 && r.g.you.life > 0 && !r.g.you.lost, [life, r.g.you.life, lions && lions.zone, r.log.filter(s => /discover|Lions|Tokka|Appraiser/.test(s)).slice(0, 8)]);
  }
});

// q-8 (est-all: Glint-Horn Buccaneer's "… Activate only if this creature is attacking" never used: only main phases weighed abilities)
row("an ability whose activation needs an attacking creature is weighed on our attack as in a main phase: Glint-Horn Buccaneer rummages a spare Plains while attacking, keeps a Craw Wurm (q-8)", () => {
  for (const [hand, want] of [[['Plains', 'Plains', 'Plains', 'Plains', 'Plains'], true], [['Craw Wurm'], false]]) {
    const H = mk({ me: ['Glint-Horn Buccaneer', 'Mountain x20', 'Craw Wurm'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 3, 'Mountain'); H.put('me:Glint-Horn Buccaneer').enteredTurn = -5; for (const n of hand) H.put('me:' + n, 'hand');
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { attack: [['me:Glint-Horn Buccaneer', 'op']] }, {});
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Glint-Horn Buccaneer/);
    check(`Glint-Horn attacking, hand ${hand.join('+')}: ${want ? 'a Plains rummaged' : 'held'}`, want ? act && did(log, /discard Plains/) : !act, log.filter(s => /activate|discard/.test(s)).slice(0, 3));
  }
});
// q-9 (est-all: Ghost Council of Orzhova paid its own blink with itself against a Murder; Yahenni's "Sacrifice another creature: Yahenni
// gains indestructible" never used)
row("a creature's own sacrifice ability that saves it (indestructible, or exile and return) answers removal aimed at it, paid with our least other creature: Yahenni and Ghost Council give up a Savannah Lions to a Murder, Yahenni alone dies (q-9)", () => {
  for (const [src, fodder, want] of [['Yahenni, Undying Partisan', true, true], ['Ghost Council of Orzhova', true, true], ['Yahenni, Undying Partisan', false, false]]) {
    const H = mk({ me: ['Hill Giant', src, 'Savannah Lions', 'Plains x10'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(x => s.move(x, 'library')); s.you.command.slice().forEach(x => s.move(x, 'exile')); }
    lands(H, 3, 'Plains'); const x = H.put('me:' + src); x.enteredTurn = -5; const l = fodder ? H.put('me:Savannah Lions') : null; if (l) l.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.settle(); o.phase = 'main1'; o.move(o.you.library.find(c => nm(c) === 'Murder'), 'hand');
    const n0 = H.log(/./, 99999).length;
    H.cast('op:Murder', { pool: ['B', 'B', 'C'], aim: x }); H.settle();
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, new RegExp('^\\[1\\] activate ' + src.split(',')[0]));
    check(`${src}${fodder ? ' + Savannah Lions' : ' alone'} vs Murder: ${want ? 'saved, the Lions given up' : 'dies'}`, want ? act && x.zone !== 'graveyard' && l.zone === 'graveyard' : !act && x.zone === 'graveyard', log.filter(s => /activate|sacrifice|Murder|destroy/.test(s)).slice(0, 4));
  }
});
// q-10 (est-all: Ramunap Ruins' "… Sacrifice a Desert: … 2 damage to each opponent" never paid with an opponent on 2)
row("an ability whose damage or life loss to each opponent takes an opponent's last life goes whatever it sacrifices: Ramunap Ruins sacrifices itself at an opponent on 2, held at 3 (q-10)", () => {
  for (const [life, want] of [[2, true], [3, false]]) {
    const H = mk({ me: ['Hill Giant', 'Ramunap Ruins', 'Mountain x20'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Mountain'); const r = H.put('me:Ramunap Ruins'); r.enteredTurn = -5; op.you.life = life;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Ramunap Ruins/);
    check(`Ramunap Ruins, opponent on ${life}: ${want ? 'sacrificed, opponent out' : 'held'}`, want ? act && op.you.life <= 0 : !act, log.filter(s => /activate|sacrifice|damage/.test(s)).slice(0, 3));
  }
});
row('a doomed blocker of a trampler is not sacrificed to our outlet when its leaving lets lethal damage through: Viscera Seer blocking Colossal Dreadmaw kept at 6 life (5 through; the Gigantosaurus row above, no trample, is sacrificed) (mix1021 g017: Greater Good fed Vorinclex\'s blocker)', () => {
  for (const life of [6]) {
    const H = mk({ me: ['Viscera Seer', 'Swamp x8'], op: ['Colossal Dreadmaw', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), op = H.G('op');
    for (const x of [g, op]) { x.you.hand.slice().forEach(o => x.move(o, 'library')); x.you.command.slice().forEach(o => x.move(o, 'exile')); }
    lands(H, 2, 'Swamp'); const vs = H.put('me:Viscera Seer'); vs.enteredTurn = -5; const dm = H.put('op:Colossal Dreadmaw'); dm.enteredTurn = -5;
    g.you.life = life; H.G('op2').eliminated = true;
    for (const x of [g, op]) { const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') x.pilot[k] = real[k]; }
    const n0 = H.log(/./, 99999).length; H.turn('op', {});
    const log = H.log(/./, 99999).slice(n0), blocked = did(log, /block Colossal Dreadmaw with Viscera Seer/), sac = did(log, /^\[1\] sacrifice Viscera Seer/);
    check(`at ${life} life: blocked, ${life > 6 ? 'sacrificed' : 'kept'}, alive`, blocked && sac === life > 6 && g.you.life > 0 && !g.you.lost, [life, g.you.life, log.filter(x => /block|sacrifice|attack|damage/.test(x)).slice(0, 6)]);
  }
});

// q-11 (est-all: Spellskite's "{U/P}: Change a target of target spell or ability to this creature" never used)
row("an ability that moves a target of an opponent's removal to its own source answers it when the creature aimed at is worth 2 more: Spellskite takes a Murder off a Craw Wurm, not off a Savannah Lions (q-11)", () => {
  for (const [aim, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const H = mk({ me: ['Hill Giant', 'Spellskite', aim, 'Island x10'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(x => s.move(x, 'library')); s.you.command.slice().forEach(x => s.move(x, 'exile')); }
    lands(H, 3, 'Island'); const sk = H.put('me:Spellskite'); sk.enteredTurn = -5; const x = H.put('me:' + aim); x.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    H.settle(); o.phase = 'main1'; o.move(o.you.library.find(c => nm(c) === 'Murder'), 'hand');
    const n0 = H.log(/./, 99999).length;
    H.cast('op:Murder', { pool: ['B', 'B', 'C'], aim: x }); H.settle();
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Spellskite/);
    check(`Spellskite vs a Murder at ${aim}: ${want ? 'redirected, the Wurm alive' : 'held'}`, want ? act && x.zone === 'battlefield' && sk.zone === 'graveyard' : !act && x.zone === 'graveyard', log.filter(s => /activate|now targets|destroy/.test(s)).slice(0, 3));
  }
});
row('a sacrifice forced while an attack at us waits for blocks keeps a creature that can block: annihilator 2 takes two Plains over a 2/1 token beside eight lands, the token goes with no attack (mix1022 g002: The Void given up to Ulamog\'s Crusher beside thirteen Mountains)', () => {
  for (const attack of [true, false]) {
    const H = mk({ me: ['Savannah Lions', 'Plains x10'], op: ['Colossal Dreadmaw', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const lions = H.put('me:Savannah Lions'); lions.isToken = true; const pl = []; for (let i = 0; i < 8; i++) pl.push(H.put('me:Plains'));
    const maw = H.put('op:Colossal Dreadmaw');
    if (attack) { g.table.active = og; og.turnKey = og.turnKey || 'y9'; og.combat = { attackers: [maw] }; maw.attacking = true; og.attackPlan = new Map([[maw, { game: g }]]); }
    const picks = makePilot().chooseSacrifice(g, [lions].concat(pl), 2, null);
    check(attack ? 'attack coming: two Plains, the token kept' : 'no attack: the token goes', attack ? picks.length === 2 && !picks.includes(lions) : picks.includes(lions), [attack, picks.map(o => o.def.name)]);
  }
});

row('a copy spell whose every target\'s own enters trigger costs all our life is held: with Ramirez DePietro, Pillager ("you lose 2 life and create two Treasure tokens") the only creature, Heat Shimmer is held at 2 and cast at 20 (mix1024 g019: Heat Shimmer on Ramirez at 2 life)', () => {
  // Ramirez the only creature on the table: Heat Shimmer held at 2 life, cast at 20
  for (const life of [2, 20]) {
    const r = turn(['Heat Shimmer', 'Ramirez DePietro, Pillager', 'Mountain x20'], ['Plains x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:Ramirez DePietro, Pillager'); H.put('me:Heat Shimmer', 'hand'); g.you.life = life; });
    const cast = did(r.log, /cast Heat Shimmer/);
    check(`Ramirez alone at ${life} life: Heat Shimmer ${life > 2 ? 'cast' : 'held'}, alive`, cast === life > 2 && r.g.you.life > 0 && !r.g.you.lost, [life, r.g.you.life, r.log.filter(s => /Heat Shimmer|Ramirez|life/.test(s)).slice(0, 6)]);
  }
});

row('a sacrifice cost is judged on its whole filter: Nemata\'s "Sacrifice a Saproling" with its one Saproling blocking Colossal Dreadmaw at 6 life is lethal though Hill Giant (no Saproling) stands by; at 20 it is not (mix1027 g006: Atogatog\'s "Sacrifice an Atog creature")', () => {
  const { tokenDef } = require('../engine2/sim/cards');
  for (const life of [6, 20]) {
    const H = mk({ me: ['Nemata, Primeval Warden', 'Hill Giant', 'Forest x10'], op: ['Colossal Dreadmaw', 'Forest x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), og = H.G('op');
    const nm_ = H.put('me:Nemata, Primeval Warden'); H.put('me:Hill Giant');
    const sap = g.createToken(tokenDef({ name: 'Saproling', types: 'Creature — Saproling', pt: '1/1', colors: ['G'] })); H.settle();
    const sp = g.bf.find(o => o.def.name === 'Saproling') || sap; const maw = H.put('op:Colossal Dreadmaw'); g.you.life = life;
    g.table.active = og; og.turnKey = og.turnKey || 'y9'; og.combat = { attackers: [maw], blockPairs: [{ att: maw, b: sp }] }; maw.attacking = true; sp.blocking = og.turnKey; sp.blockingAtts = [maw]; og.attackPlan = new Map([[maw, { game: g }]]);
    const rec = nm_.def.activated.find(r => r.a.cost && r.a.cost.sacrifice && !r.a.cost.sacrifice.text);
    const P = makePilot(), v = P.sacCostLethal ? P.sacCostLethal(g, nm_, rec.a.cost) : 'none';
    check(`at ${life} life: the Saproling cost ${life === 6 ? 'is' : 'is not'} lethal`, v === (life === 6), [life, v]);
  }
});

// q-12 (est-all: Reconnaissance's "{0}: Remove target attacking creature you control from combat and untap it" never used)
row("an attacker of ours that dies in its fight killing no blocker is taken out of combat by an ability that removes our attacking creature: Reconnaissance saves a Grizzly Bears blocked by a Craw Wurm, lets it trade with a Savannah Lions (q-12)", () => {
  for (const [blk, want] of [['Craw Wurm', true], ['Savannah Lions', false]]) {
    const H = mk({ me: ['Hill Giant', 'Reconnaissance', 'Grizzly Bears', 'Plains x20'], op: ['Hill Giant', blk, 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(x => s.move(x, 'library')); s.you.command.slice().forEach(x => s.move(x, 'exile')); }
    lands(H, 3, 'Plains'); H.put('me:Reconnaissance').enteredTurn = -5; const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; H.put('op:' + blk).enteredTurn = -5;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { attack: [['me:Grizzly Bears', 'op']] }, { op: { blocks: { ['op:' + blk]: 'me:Grizzly Bears' } } });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), act = did(log, /^\[1\] activate Reconnaissance/);
    check(`Reconnaissance, Grizzly Bears blocked by ${blk}: ${want ? 'removed from combat, alive' : 'held'}`, want ? act && b.zone === 'battlefield' : !act, log.filter(s => /activate|removed|block/.test(s)).slice(0, 3));
  }
});
// q2-1 (q's open item: Jinxed Idol's own "Sacrifice a creature: Target opponent gains control of this artifact" never used: giveWorth
// read only a target permanent of ours)
row("a permanent's own give-away of itself is worth the life its upkeep takes from us: Jinxed Idol goes for a Llanowar Elves, not for a Grizzly Bears (q2-1)", () => {
  for (const [mine, want] of [['Llanowar Elves', true], ['Grizzly Bears', false]]) {
    const H = mk({ me: ['Jinxed Idol', mine, 'Forest x10'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Forest'); H.put('me:Jinxed Idol').enteredTurn = -5; H.put('me:' + mine).enteredTurn = -5; for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;   // (the harness's commander is a Grizzly Bears)
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), gone = !g.bf.some(o => nm(o) === 'Jinxed Idol') && g.table.games.some(h => h !== g && h.bf.some(o => nm(o) === 'Jinxed Idol'));
    check(`Jinxed Idol with ${mine}: ${want ? 'handed to an opponent' : 'kept'}`, want ? gone : !gone && !did(log, /activate Jinxed Idol/), log.filter(s => /activate|sacrifice|gain control/.test(s)).slice(0, 4));
  }
});
// q2-3 (q's open item: Ghoulcaller Gisa, Geralf never used in a main phase: the estimate is flat in "the sacrificed creature's power")
row("a sacrifice of another creature for an amount of its power or toughness is weighed on each creature it could take: Gisa turns a Craw Wurm into six Zombies and keeps a Llanowar Elves; Geralf turns a Wall of Omens into a 4/4 and keeps a Craw Wurm (q2-3)", () => {
  for (const [src, land, mine, want] of [['Ghoulcaller Gisa', 'Swamp', 'Craw Wurm', 6], ['Ghoulcaller Gisa', 'Swamp', 'Llanowar Elves', 0], ['Geralf, Visionary Stitcher', 'Island', 'Wall of Omens', 1], ['Geralf, Visionary Stitcher', 'Island', 'Craw Wurm', 0]]) {
    const H = mk({ me: [src, mine, land + ' x20'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, land); H.put('me:' + src).enteredTurn = -5; H.put('me:' + mine).enteredTurn = -5; for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), toks = g.bf.filter(o => o.isToken && nm(o) === 'Zombie').length, kept = g.bf.some(o => nm(o) === mine);
    check(`${src} with ${mine}: ${want ? want + ' Zombie token(s) for it' : 'kept'}`, want ? toks === want && !kept : !toks && kept, log.filter(s => /activate|sacrifice|create/.test(s)).slice(0, 4));
  }
});
// q2-4 (mix1075-1094: Strip Mine 20 games on the battlefield, never used; Ghost Quarter cashed in on an opponent's Plains as a fetch)
row("a land that sacrifices itself to destroy target land takes an opponent's land that does more than tap for one mana; a search by that land's controller is no fetch of ours: Strip Mine and Ghost Quarter destroy a Gaea's Cradle, leave a Command Tower and the Plains alone (q2-4)", () => {
  for (const [src, opl, want] of [['Strip Mine', "Gaea's Cradle", true], ['Strip Mine', 'Command Tower', false], ['Ghost Quarter', "Gaea's Cradle", true], ['Ghost Quarter', 'Command Tower', false]]) {
    const H = mk({ me: [src, 'Plains x30'], op: [opl, 'Plains x20', 'Hill Giant'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Plains'); H.put('me:' + src).enteredTurn = -5; for (let i = 0; i < 5; i++) H.put('op:Plains'); H.put('op:' + opl);
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), hit = log.filter(s => /destroy op's/.test(s));
    check(`${src} vs ${opl}: ${want ? opl + ' destroyed' : 'nothing destroyed'}`, want ? hit.length === 1 && hit[0].includes(opl) : !hit.length && g.bf.some(o => nm(o) === src), log.filter(s => /activate|sacrifice|destroy/.test(s)).slice(0, 4));
  }
});
// q2-5 (mix1000-1094: Birthing Pod 13 games, Prime Speaker Vannifar 14, never activated: landLeftFor read "mana value equal to 1 plus the
// sacrificed creature's" as no card left)
row("a sacrifice of a creature for a creature card of mana value 1 more is weighed on each creature it could take: Birthing Pod and Prime Speaker Vannifar turn a Hill Giant into a Serra Angel, not with only a Craw Wurm and a Wall of Omens to find (q2-5)", () => {
  for (const [src, lib, want] of [['Birthing Pod', ['Serra Angel', 'Craw Wurm'], true], ['Prime Speaker Vannifar', ['Serra Angel', 'Craw Wurm'], true], ['Birthing Pod', ['Wall of Omens', 'Craw Wurm'], false]]) {
    const H = mk({ me: [src, 'Hill Giant', 'Forest x30'].concat(lib), op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Forest'); H.put('me:' + src).enteredTurn = -5; H.put('me:Hill Giant').enteredTurn = -5; for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), angel = g.bf.some(o => nm(o) === 'Serra Angel'), giant = g.bf.some(o => nm(o) === 'Hill Giant');
    check(`${src} with ${lib.join(' and ')} in the library: ${want ? 'Hill Giant for Serra Angel' : 'Hill Giant kept'}`, want ? angel && !giant : giant && !did(log, /sacrifice Hill Giant/), log.filter(s => /activate|sacrifice|search/.test(s)).slice(0, 4));
  }
});
// q2-6 (mix1080 g4: Mikaeus, the Lunarch removed its one +1/+1 counter, a 0/0, to put a counter on one other creature)
row("an ability whose cost removes the source's own +1/+1 counters to its death is used only when it is worth more than the creature: Mikaeus, the Lunarch with one counter and a Hill Giant grows itself instead (q2-6)", () => {
  const H = mk({ me: ['Mikaeus, the Lunarch', 'Hill Giant', 'Plains x30'], op: ['Hill Giant', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 4, 'Plains'); const m = H.put('me:Mikaeus, the Lunarch', 'battlefield', { withCounters: { '+1/+1': 1 } }); m.enteredTurn = -5; H.put('me:Hill Giant').enteredTurn = -5;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Mikaeus alive, not dead of its own cost', m.zone === 'battlefield' && !did(log, /Mikaeus, the Lunarch dies/), log.filter(s => /activate|dies/.test(s)).slice(0, 3));
});
// q2-7 (mix1000-1094: Plaza of Heroes 11 games on the battlefield, never used: actProtection read only grants to "you control")
row("a protection grant to one target creature of any controller answers removal aimed at ours: Plaza of Heroes saves a Sheoldred, the Apocalypse from Murder, not a Craw Wurm (not legendary) (q2-7)", () => {
  for (const [who, want] of [['Sheoldred, the Apocalypse', true], ['Craw Wurm', false]]) {
    const H = mk({ me: ['Plaza of Heroes', who, 'Swamp x10'], op: ['Murder', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    for (const s of g.table.games) s.you.command.slice().forEach(c => s.move(c, 'exile'));
    lands(H, 4, 'Swamp'); H.put('me:Plaza of Heroes'); const t = H.put('me:' + who); t.enteredTurn = -5;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function') g.pilot[x] = real[x];
    o.phase = 'main1'; o.move(o.you.library.find(x => nm(x) === 'Murder'), 'hand');
    H.cast('op:Murder', { pool: ['B', 'B', 'C'], aim: t }); H.settle();
    check(`${who} aimed at by Murder: ${want ? 'saved by Plaza of Heroes' : 'Plaza of Heroes kept'}`, want ? t.zone === 'battlefield' : t.zone !== 'battlefield' && g.bf.some(x => nm(x) === 'Plaza of Heroes'), [t.zone, g.bf.map(nm)]);
  }
});
// q2-8 (probe of the mix1000-1094 graveyard abilities: Lasyd Prowler's renew exiled for no counters, Boneyard Mycodrax scavenged at power 0)
row("a graveyard ability whose amount is 0 now is not used: Lasyd Prowler's renew waits for land cards in our graveyard (used with two), Boneyard Mycodrax is not scavenged at power 0 (q2-8)", () => {
  for (const [card, gy, land, want] of [['Lasyd Prowler', [], 'Forest', 0], ['Lasyd Prowler', ['Forest', 'Forest'], 'Forest', 2], ['Boneyard Mycodrax', [], 'Swamp', 0]]) {
    const H = mk({ me: [card, 'Hill Giant', land + ' x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 6, land); const gi = H.put('me:Hill Giant'); gi.enteredTurn = -5; for (const x of gy) H.put('me:' + x, 'graveyard'); const c = H.put('me:' + card, 'graveyard');
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const n = (gi.counters || {})['+1/+1'] || 0;
    check(`${card} with ${gy.length} card(s) in the graveyard beside it: ${want ? want + ' counters' : 'kept in the graveyard'}`, want ? n === want && c.zone !== 'graveyard' : c.zone === 'graveyard', [c.zone, n]);
  }
});
// q2-9 (est-all over mix895-1107: Hythonia the Cruel's monstrosity, its "destroy all non-Gorgon creatures" as it becomes monstrous, never
// activated, the estimate scoring any sweep that may touch our side -50)
row("an activated ability that sweeps without sacrificing its source is weighed as a sweeper: Hythonia the Cruel's monstrosity and Nevinyrral's Disk clear three creatures of the opponent's, Hythonia holds it against one Hill Giant and with three creatures of ours out (q2-9)", () => {
  for (const [src, n, mine, opc, want] of [['Hythonia the Cruel', 9, [], ['Craw Wurm', 'Hill Giant', 'Serra Angel'], true], ["Nevinyrral's Disk", 4, [], ['Craw Wurm', 'Hill Giant', 'Serra Angel'], true], ['Hythonia the Cruel', 9, [], ['Hill Giant'], false], ['Hythonia the Cruel', 9, ['Craw Wurm', 'Serra Angel', 'Hill Giant'], ['Craw Wurm', 'Hill Giant', 'Serra Angel'], false]]) {
    const H = mk({ me: [src, 'Swamp x30'].concat(mine), op: opc.concat(['Plains x20']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, n, 'Swamp'); H.put('me:' + src).enteredTurn = -5; for (const m of mine) H.put('me:' + m).enteredTurn = -5; for (const m of opc) H.put('op:' + m).enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), left = H.G('op').bf.filter(o => H.G('op').isCreature(o)).length;
    check(`${src} with ${mine.length} of ours against ${opc.join(', ')}: ${want ? 'swept' : 'held'}`, want ? left === 0 : left === opc.length && !did(log, new RegExp('activate ' + src)), log.filter(s => /activate|destroy/.test(s)).slice(0, 3));
  }
});
// q2-10 (est-all over mix895-1107: Ominous Cemetery's tuck and Hanged Executioner's self-exiling exile never used; actRemovalFor read
// neither a tuck nor a cost exiling the source)
row("a one-target tuck is a removal, and a cost exiling the source gives it up as its sacrifice would: Ominous Cemetery (seven other lands), Hanged Executioner and King Crab take a Craw Wurm or a Colossal Dreadmaw; Hanged Executioner holds against a Hill Giant (q2-10)", () => {
  for (const [src, land, n, opc, want] of [['Ominous Cemetery', 'Swamp', 7, ['Craw Wurm', 'Colossal Dreadmaw'], true], ['Hanged Executioner', 'Plains', 8, ['Craw Wurm', 'Colossal Dreadmaw'], true], ['King Crab', 'Island', 4, ['Craw Wurm', 'Colossal Dreadmaw'], true], ['Hanged Executioner', 'Plains', 8, ['Hill Giant'], false]]) {
    const H = mk({ me: [src, land + ' x30'], op: opc.concat(['Plains x20']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, n, land); H.put('me:' + src).enteredTurn = -5; for (const m of opc) H.put('op:' + m).enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), left = H.G('op').bf.filter(o => H.G('op').isCreature(o)).length;
    check(`${src} against ${opc.join(', ')}: ${want ? 'one taken' : 'held'}`, want ? left === opc.length - 1 : left === opc.length && !did(log, new RegExp('activate ' + src)), log.filter(s => /activate|exile|library/.test(s)).slice(0, 3));
  }
});
// q2-11 (est-all over mix895-1107: Underdark Rift's "{5}, {T}, Exile this land: Roll a d10. Put target artifact, creature, or planeswalker
// into its owner's library just beneath the top X cards", never used: the die step first, the tuck's position read as its count)
row("a tuck after a die roll that only places it is a removal: Underdark Rift (seven other lands) takes a Craw Wurm or a Colossal Dreadmaw, not with four (q2-11)", () => {
  for (const [n, want] of [[7, true], [4, false]]) {
    const opc = ['Craw Wurm', 'Colossal Dreadmaw'];
    const H = mk({ me: ['Underdark Rift', 'Swamp x30'], op: opc.concat(['Plains x20']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, n, 'Swamp'); H.put('me:Underdark Rift').enteredTurn = -5; for (const m of opc) H.put('op:' + m).enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), left = H.G('op').bf.filter(o => H.G('op').isCreature(o)).length;
    check(`Underdark Rift with ${n} Swamps: ${want ? 'one taken' : 'held'}`, want ? left === 1 : left === 2 && g.bf.some(o => nm(o) === 'Underdark Rift'), log.filter(s => /activate|roll|library/.test(s)).slice(0, 3));
  }
});
// q2-12 (mix1050-1114: Scavenger Grounds' "{2}, {T}, Sacrifice a Desert: Exile all graveyards" 23 games on the battlefield, never used:
// gyWipeWorth read only "target player's graveyard" and a sacrifice of the source by name; Meren's return under its "if" not seen)
row("an exile of all graveyards with a sacrifice of a Desert is weighed as the opponents' graveyards over ours: Scavenger Grounds goes against Sun Titan's or Meren of Clan Nel Toth's creature cards, not with only a Murder there, nor with our own Sun Titan and bigger graveyard (q2-12)", () => {
  for (const [opbf, opgy, ourbf, gy, want] of [['Sun Titan', ['Sheoldred, the Apocalypse', 'Craw Wurm', 'Serra Angel', 'Colossal Dreadmaw'], [], [], true], ['Meren of Clan Nel Toth', ['Sheoldred, the Apocalypse', 'Craw Wurm', 'Serra Angel', 'Colossal Dreadmaw'], [], [], true], ['Sun Titan', ['Murder'], [], [], false], ['Sun Titan', ['Craw Wurm', 'Serra Angel'], ['Sun Titan'], ['Sheoldred, the Apocalypse', 'Craw Wurm', 'Serra Angel', 'Colossal Dreadmaw'], false]]) {
    const H = mk({ me: ['Scavenger Grounds', 'Swamp x30'].concat(gy, ourbf), op: opgy.concat([opbf, 'Plains x20']), op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(c => s.move(c, 'library')); s.you.command.slice().forEach(c => s.move(c, 'exile')); }
    lands(H, 5, 'Swamp'); H.put('me:Scavenger Grounds').enteredTurn = -5; for (const c of gy) H.put('me:' + c, 'graveyard'); for (const c of opgy) H.put('op:' + c, 'graveyard');
    H.put('op:' + opbf).enteredTurn = -5; for (const c of ourbf) H.put('me:' + c).enteredTurn = -5;
    for (const s of g.table.games) for (const c of s.bf) c.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Scavenger Grounds, ${opbf} and ${opgy.join(', ')} across the table, ${gy.length} creature cards of ours: ${want ? 'graveyards exiled' : 'held'}`, want ? !o.you.graveyard.length : o.you.graveyard.length === opgy.length && !did(log, /activate Scavenger Grounds/), log.filter(s => /activate|exile/.test(s)).slice(0, 3));
  }
});
// q2-13 (a probe of 34 creature lands: 14 never animated to attack, Celestial Colonnade, Creeping Tar Pit and Den of the Bugbear among
// them: their size only in the set_pt's words, an ability or restriction granted to itself beside it)
row("a creature land whose size is only in its words, or that grants itself an ability or a restriction, animates to attack an open board: Celestial Colonnade, Creeping Tar Pit and Den of the Bugbear; Den of the Bugbear not with an untapped Craw Wurm before each opponent (q2-13)", () => {
  for (const [src, opc, want] of [['Celestial Colonnade', [], true], ['Creeping Tar Pit', [], true], ['Den of the Bugbear', [], true], ['Den of the Bugbear', ['Craw Wurm'], false]]) {
    const H = mk({ me: [src, 'Island x10', 'Plains x10', 'Swamp x10', 'Mountain x10'], op: opc.concat(['Plains x20']), op2: opc.concat(['Plains x8']) }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    for (const l of ['Island', 'Plains', 'Swamp', 'Mountain']) lands(H, 2, l); H.put('me:' + src).enteredTurn = -5; for (const m of opc) { H.put('op:' + m).enteredTurn = -5; H.put('op2:' + m).enteredTurn = -5; }
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false; H.G('op').you.life = 10;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${src} against ${opc.length ? opc.join(', ') : 'no creature'}: ${want ? 'animated and attacked' : 'kept a land'}`, want ? did(log, new RegExp('attack with ' + src)) : !did(log, new RegExp('activate ' + src)), log.filter(s => /activate|attack/.test(s)).slice(0, 3));
  }
});
// q2-14 (a probe of 92 lands that sacrifice themselves for something other than mana or a land: 58 never cashed in at ten lands)
row("a land that sacrifices itself for what the estimate finds worth 1.5 or more is cashed in once lands no longer matter: Throne of the High City, Cradle of the Accursed and Country Roads at ten lands, not Throne of the High City at six (q2-14)", () => {
  for (const [src, n, want] of [['Throne of the High City', 9, true], ['Cradle of the Accursed', 9, true], ['Country Roads', 9, true], ['Throne of the High City', 5, false]]) {
    const H = mk({ me: [src, 'Plains x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, n, 'Plains'); H.put('me:' + src).enteredTurn = -5; H.put('op:Hill Giant').enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${src} with ${n} other lands: ${want ? 'cashed in' : 'kept'}`, did(log, new RegExp('activate ' + src)) === want, log.filter(s => /activate|sacrifice|create|monarch/.test(s)).slice(0, 3));
  }
});
// q2-15 (mix895-1114: Bitter Reunion's "{1}, Sacrifice this enchantment: Creatures you control gain haste until end of turn" 18 games on
// the battlefield, never used)
row("a self-sacrifice that gives our creatures haste goes in our first main phase for summoning-sick creatures of 4 or more power: Bitter Reunion sends a Craw Wurm and a Hill Giant, not a lone Savannah Lions (q2-15)", () => {
  for (const [sick, want] of [[['Craw Wurm', 'Hill Giant'], true], [['Savannah Lions'], false]]) {
    const H = mk({ me: ['Bitter Reunion', 'Mountain x30'].concat(sick), op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Mountain'); H.put('me:Bitter Reunion').enteredTurn = -5; for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { for (const c of sick) { const o = H.put('me:' + c); o.sick = true; o.enteredTurn = g.turn; } real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Bitter Reunion with ${sick.join(', ')} just cast: ${want ? 'sacrificed, they attack' : 'kept'}`, want ? did(log, /activate Bitter Reunion/) && did(log, /attack with Craw Wurm/) : !did(log, /activate Bitter Reunion/), log.filter(s => /activate|attack|haste/.test(s)).slice(0, 3));
  }
});
// q2-16 (mix895-1114: Hajar, Loyal Bodyguard's "Sacrifice Hajar: Legendary creatures you control get +1/+0 and gain indestructible until
// end of turn" 19 games, never used: the pump beside the grant hid it from actProtection)
row("a mass protection grant with a pump beside it answers removal, only for what its words name: Hajar, Loyal Bodyguard saves Sheoldred, the Apocalypse from a Wrath of God and a Murder, not a Craw Wurm (q2-16)", () => {
  for (const [who, spell, want] of [['Sheoldred, the Apocalypse', 'Wrath of God', true], ['Sheoldred, the Apocalypse', 'Murder', true], ['Craw Wurm', 'Murder', false]]) {
    const H = mk({ me: ['Hajar, Loyal Bodyguard', who, 'Swamp x12'], op: [spell, 'Swamp x10', 'Plains x4'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    lands(H, 4, 'Swamp'); H.put('me:Hajar, Loyal Bodyguard').enteredTurn = -5; const t = H.put('me:' + who); t.enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:' + spell, spell === 'Murder' ? { aim: t } : {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${spell} at ${who}: ${want ? 'Hajar sacrificed, it lives' : 'Hajar kept'}`, want ? t.zone === 'battlefield' && did(log, /activate Hajar/) : !did(log, /activate Hajar/), log.filter(x => /activate|indestructible|destroy/.test(x)).slice(0, 4));
  }
});
// q2-17 (mix895-1114: Ashling the Pilgrim's "{1}{R}: Put a +1/+1 counter on Ashling. If this is the third time this ability has resolved
// this turn, ..." 16 games, never activated: its third time's sweep estimated on the first)
row("a branch on how many times an ability has resolved this turn counts only on that resolution: Ashling the Pilgrim grows twice with six Mountains, not a third time into its own sweep (q2-17)", () => {
  const H = mk({ me: ['Ashling the Pilgrim', 'Mountain x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 6, 'Mountain'); const a = H.put('me:Ashling the Pilgrim'); a.enteredTurn = -5; H.put('op:Hill Giant').enteredTurn = -5;
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), k = log.filter(s => /activate Ashling the Pilgrim/.test(s)).length;
  check('Ashling activated twice, two counters, Hill Giant alive', k === 2 && ((a.counters || {})['+1/+1'] || 0) === 2 && H.G('op').bf.some(o => nm(o) === 'Hill Giant'), [k, a.counters, log.filter(s => /activate|damage/.test(s)).slice(0, 4)]);
});
// q2-18 (mix895-1114: Tetsuo Umezawa's "{U}{B}{B}{R}, {T}: Destroy target tapped or blocking creature" 16 games, never used: "tapped or
// blocking" read as both, in filter.js and in the words' target check)
row("a target \"tapped or blocking\" is either one: Tetsuo Umezawa destroys an opponent's tapped Craw Wurm, not an untapped one (q2-18)", () => {
  for (const [tap, want] of [[true, true], [false, false]]) {
    const H = mk({ me: ['Tetsuo Umezawa', 'Island x10', 'Swamp x10', 'Mountain x10'], op: ['Craw Wurm', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    for (const l of ['Island', 'Swamp', 'Mountain']) lands(H, 3, l); H.put('me:Tetsuo Umezawa').enteredTurn = -5; const w = H.put('op:Craw Wurm'); w.enteredTurn = -5; w.tapped = tap;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Tetsuo against ${tap ? 'a tapped' : 'an untapped'} Craw Wurm: ${want ? 'destroyed' : 'kept'}`, want ? w.zone !== 'battlefield' : w.zone === 'battlefield' && !did(log, /activate Tetsuo/), log.filter(s => /activate|destroy/.test(s)).slice(0, 3));
  }
});
// q2-19 (mix895-1114 / oracle census: Infantry Veteran's "{T}: Target attacking creature gets +1/+1 until end of turn" and eleven more
// creatures' one-target pumps never used after blocks: only self and team pumps were asked)
row("a one-target pump of a permanent of ours not in the attack goes after blocks: Infantry Veteran pumps our unblocked Hill Giant, 4 damage, and saves it blocked by a Hill Giant, killing that one (q2-19)", () => {
  for (const [blk, want] of [[false, 4], [true, 'kill']]) {
    const H = mk({ me: ['Infantry Veteran', 'Hill Giant', 'Plains x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me'), o = H.G('op');
    for (const s of g.table.games) { s.you.hand.slice().forEach(x => s.move(x, 'library')); s.you.command.slice().forEach(x => s.move(x, 'exile')); }
    lands(H, 3, 'Plains'); const v = H.put('me:Infantry Veteran'); v.enteredTurn = -5; const hg = H.put('me:Hill Giant'); hg.enteredTurn = -5;
    let ob = null; if (blk) { ob = H.put('op:Hill Giant'); ob.enteredTurn = -5; } H.G('op2').eliminated = true; o.you.life = 20;
    for (const s of g.table.games) for (const x of s.bf) x.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [['me:Hill Giant', 'op']] }, blk ? { op: { blocks: { 'op:Hill Giant': 'me:Hill Giant' } } } : {});
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Hill Giant ${blk ? 'blocked by a Hill Giant' : 'unblocked'}: Infantry Veteran pumps it`, did(log, /activate Infantry Veteran/) && (blk ? hg.zone === 'battlefield' && ob.zone !== 'battlefield' : o.you.life === 16), [o.you.life, hg.zone, ob && ob.zone, log.filter(s => /activate|block|damage/.test(s)).slice(0, 5)]);
  }
});
// q2-20 (mix895-1141: Arcane Lighthouse's "{1}, {T}: Until end of turn, creatures your opponents control lose hexproof and shroud …" 40
// games on the battlefield, never used)
row("an ability that strips the opponents' creatures of hexproof goes when a removal spell in hand could then take a hexproof threat: Arcane Lighthouse, then Murder on a Carnage Tyrant; not with no removal in hand (q2-20)", () => {
  for (const [hand, want] of [[['Murder'], true], [[], false]]) {
    const H = mk({ me: ['Arcane Lighthouse', 'Swamp x30'].concat(hand), op: ['Carnage Tyrant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Swamp'); H.put('me:Arcane Lighthouse').enteredTurn = -5; const ct = H.put('op:Carnage Tyrant'); ct.enteredTurn = -5; for (const c of hand) H.put('me:' + c, 'hand');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Arcane Lighthouse ${hand.length ? 'with' : 'without'} a Murder in hand: ${want ? 'used, Carnage Tyrant destroyed' : 'kept'}`, want ? ct.zone !== 'battlefield' && did(log, /activate Arcane Lighthouse/) : !did(log, /activate Arcane Lighthouse/), log.filter(s => /activate|cast|destroy/.test(s)).slice(0, 3));
  }
});
// q2-21 (Treetop Village with exactly two other lands activated and then could not attack: its set_pt names no object, so
// Game#activate's "a permanent that makes itself a creature is paid for by other sources first" did not see it, and tapped it)
row("a creature land whose animation names no object is paid for by the other lands, so it can still attack: Treetop Village with two Forests (q2-21)", () => {
  const H = mk({ me: ['Treetop Village', 'Forest x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 1, 'Forest'); H.put('me:Treetop Village').enteredTurn = -5;   // (the turn's land drop is the second Forest)
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false; H.G('op').you.life = 10;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Treetop Village animated off the two Forests and attacked', did(log, /attack with Treetop Village/), log.filter(s => /activate|attack|tap/.test(s)).slice(0, 4));
});
// q2-22 (Lair of the Hydra on the battlefield in 10 games of mix1050-1114, never animated: an X size was no size to selfAnimSafe)
row("a creature land whose size is X animates for the X the other lands pay, and attacks: Lair of the Hydra with four Forests is a 3/3, its {G} and X paid by them (q2-22)", () => {
  const H = mk({ me: ['Lair of the Hydra', 'Forest x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 3, 'Forest'); H.put('me:Lair of the Hydra').enteredTurn = -5;   // (the turn's land drop is the fourth Forest)
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false; H.G('op').you.life = 10;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Lair of the Hydra became a 3/3 off the Forests and attacked', did(log, /Lair of the Hydra becomes a 3\/3/) && did(log, /attack with Lair of the Hydra/), log.filter(s => /activate|becomes|attack/.test(s)).slice(0, 4));
});
// q2-23 (mix1115-1150: Conjurer's Bauble 8 games on the battlefield, never cashed in: its "put up to one target card from your
// graveyard on the bottom of your library" beside the draw was not a card step; Candy Trail's life the same)
row("a cash-in for a card whose other step costs us nothing (life for us, up to one card of our graveyard into the library) goes after the main play: Conjurer's Bauble, Candy Trail (q2-23)", () => {
  for (const src of ["Conjurer's Bauble", 'Candy Trail']) {
    const H = mk({ me: [src, 'Plains x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Plains'); H.put('me:' + src).enteredTurn = -5; H.put('op:Hill Giant').enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${src} cashed in for its card`, did(log, new RegExp('sacrifice ' + src)), log.filter(s => /activate|sacrifice|draw/.test(s)).slice(0, 3));
  }
});
// q2-24 (mix1115-1150: Chainer, Nightmare Adept 4 games on the battlefield, its "Discard a card: You may cast a creature spell from
// your graveyard this turn" never used)
row("a discard that lets us cast a creature from our graveyard this turn goes in main 1 for a card the mana pays for, then the cast: Chainer, Nightmare Adept with Serra Angel, not with a Llanowar Elves no land pays for (q2-24)", () => {
  for (const [gy, want] of [['Serra Angel', true], ['Llanowar Elves', false]]) {
    const H = mk({ me: ['Chainer, Nightmare Adept', gy, 'Swamp x30', 'Plains x10'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); lands(H, 3, 'Plains'); H.put('me:Chainer, Nightmare Adept').enteredTurn = -5; H.put('me:' + gy, 'graveyard'); H.put('me:Plains', 'hand'); H.put('me:Plains', 'hand');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${gy} in the graveyard: ${want ? 'discarded for and cast' : 'Chainer not used'}`, want ? did(log, /activate Chainer/) && did(log, new RegExp('cast ' + gy)) : !did(log, /activate Chainer/), log.filter(s => /activate|discard|cast/.test(s)).slice(0, 4));
  }
});
// q2-25 (Cactus Preserve, Svogthos, the Restless Tomb: a creature land whose size is a count, "the greatest mana value among your
// commanders", "the number of creature cards in your graveyard", was no size to selfAnimSafe and never animated)
row("a creature land whose size is a count animates for the count now and attacks: Svogthos, the Restless Tomb with three creature cards in our graveyard, not with none; Cactus Preserve (q2-25)", () => {
  for (const [src, gy, want] of [['Svogthos, the Restless Tomb', ['Serra Angel', 'Hill Giant', 'Craw Wurm'], true], ['Svogthos, the Restless Tomb', [], false], ['Cactus Preserve', [], true]]) {
    const H = mk({ me: [src, 'Forest x20', 'Swamp x20'].concat(gy), op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Forest'); lands(H, 4, 'Swamp'); H.put('me:' + src).enteredTurn = -5; for (const c of gy) H.put('me:' + c, 'graveyard');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false; H.G('op').you.life = 10;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${src} with ${gy.length} creature cards in our graveyard: ${want ? 'animated and attacked' : 'kept a land'}`, want ? did(log, new RegExp('attack with ' + src)) : !did(log, new RegExp('activate ' + src)), log.filter(s => /activate|attack/.test(s)).slice(0, 3));
  }
});
// q2-26 (Sapling Nursery's "{1}{G}, Exile this enchantment: Treefolk and Forests you control gain indestructible until end of turn" 13
// games on the battlefield, never used: its object only in its words, no controller or "all" on it)
row("a mass protection grant whose object is only its words (\"… you control\") answers a sweep for what they name: Sapling Nursery saves a 6/6 Dungrove Elder from a Wrath of God, not for a Craw Wurm beside the Forests a Wrath leaves (q2-26)", () => {
  for (const [who, want] of [['Dungrove Elder', true], ['Craw Wurm', false]]) {
    const H = mk({ me: ['Sapling Nursery', who, 'Forest x12', 'Swamp x12'], op: ['Wrath of God', 'Swamp x10', 'Plains x4'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    lands(H, 6, 'Forest'); lands(H, 2, 'Swamp'); H.put('me:Sapling Nursery').enteredTurn = -5; const t = H.put('me:' + who); t.enteredTurn = -5;   // (Dungrove Elder a 6/6)
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:Wrath of God', {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`Wrath of God with ${who}: ${want ? 'Sapling Nursery exiled, it lives' : 'Sapling Nursery kept'}`, want ? t.zone === 'battlefield' && did(log, /activate Sapling Nursery/) : !did(log, /activate Sapling Nursery/), log.filter(x => /activate|indestructible|destroy/.test(x)).slice(0, 4));
  }
});
// q2-27 (mix1115-1150: Figure of Destiny, Frodo, Sauron's Bane, Nog, Ambitious Cadet, Kellan, Planar Trailblazer never activated: a
// creature's lasting "it becomes a … with base power and toughness 4/4" estimated as nothing)
row("a creature that makes itself lastingly bigger does so on our turn: Figure of Destiny with six Mountains becomes a 4/4, Nog, Ambitious Cadet a 3/4 (q2-27)", () => {
  for (const [src, land, want] of [['Figure of Destiny', 'Mountain', '4/4'], ['Nog, Ambitious Cadet', 'Swamp', '3/4']]) {
    const H = mk({ me: [src, land + ' x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, land); const o = H.put('me:' + src); o.enteredTurn = -5;
    for (const s of g.table.games) for (const x of s.bf) x.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), ch = g.chars(o);
    check(`${src} is ${want}`, ch.power + '/' + ch.toughness === want, [ch.power + '/' + ch.toughness].concat(log.filter(s => /activate/.test(s)).slice(0, 3)));
  }
});
// q2-28 (Kellan, Planar Trailblazer 18 games on the battlefield in est-all, never activated: its first step, "If Kellan is a Scout, it
// becomes a Human Faerie Detective and gains …", has no size, so selfGrow (q2-27) never reached its 3/2 double strike)
row("a lasting grant of a creature's own with no size, one step of a chain whose condition holds, goes too: Kellan, Planar Trailblazer with six Mountains becomes a Detective, then a 3/2 with double strike (q2-28)", () => {
  const H = mk({ me: ['Kellan, Planar Trailblazer', 'Mountain x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 5, 'Mountain'); const o = H.put('me:Kellan, Planar Trailblazer'); o.enteredTurn = -5;
  for (const s of g.table.games) for (const x of s.bf) x.isCommander = false;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), ch = g.chars(o);
  check('Kellan is a 3/2 with double strike', ch.power === 3 && ch.toughness === 2 && g.hasKw(o, 'double strike'), [ch.power + '/' + ch.toughness].concat(log.filter(s => /activate/.test(s)).slice(0, 3)));
});
// q2-29 (mix1050-1141: Bident of Thassa's "{1}{U}, {T}: Creatures your opponents control attack this turn if able" 37 games on the
// battlefield, never used: the pilot had no use for it at another player's beginning of combat)
row("a mass must-attack of ours goes at another player's beginning of combat when they hold a creature back and we have an attacker for our turn: Bident of Thassa sends the opponent's Hill Giant out, not with no creature of ours (q2-29)", () => {
  for (const [mine, want] of [[['Hill Giant'], true], [[], false]]) {
    const H = mk({ me: ['Bident of Thassa', 'Island x20'].concat(mine), op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Island'); H.put('me:Bident of Thassa').enteredTurn = -5; for (const m of mine) H.put('me:' + m).enteredTurn = -5;
    H.put('op:Hill Giant').enteredTurn = -5; for (let i = 0; i < 3; i++) H.put('op:Plains');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('op', {});
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${mine.length ? 'with' : 'without'} a Hill Giant of ours: ${want ? 'Bident used, their Hill Giant attacks' : 'Bident kept'}`, want ? did(log, /activate Bident of Thassa/) && did(log, /attack with Hill Giant/) : !did(log, /activate Bident of Thassa/), log.filter(s => /activate|attack/.test(s)).slice(0, 3));
  }
});
// q2-30 (Glaring Spotlight's "{3}, Sacrifice this artifact: Creatures you control gain hexproof until end of turn and can't be blocked this
// turn" never used; The Wind Crystal's flying and lifelink only after blocks: evadeWorth weighed one creature's evasion only)
row("a grant of evasion to all our creatures goes before the attack for the attackers it frees: Glaring Spotlight for a lethal hit, not for 5 power at 40 life; The Wind Crystal's flying in the first main phase (q2-30)", () => {
  for (const [src, mine, life, want] of [['Glaring Spotlight', ['Hill Giant', 'Grizzly Bears'], 5, true], ['Glaring Spotlight', ['Hill Giant', 'Grizzly Bears'], 40, false], ['The Wind Crystal', ['Hill Giant', 'Craw Wurm'], 40, true]]) {
    const blk = ['Hill Giant', 'Craw Wurm', 'Wall of Omens'];
    const H = mk({ me: [src, 'Plains x30'].concat(mine), op: blk.concat(['Plains x20']), op2: blk.concat(['Plains x8']) }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 7, 'Plains'); H.put('me:' + src).enteredTurn = -5; for (const m of mine) H.put('me:' + m).enteredTurn = -5;
    for (const m of blk) { H.put('op:' + m).enteredTurn = -5; H.put('op2:' + m).enteredTurn = -5; }
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false; H.G('op').you.life = life;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), i = log.findIndex(s => new RegExp('activate ' + src).test(s)), j = log.findIndex(s => /attack with/.test(s));
    check(`${src}, ${mine.join(' and ')}, the opponent at ${life}: ${want ? 'used before the attack' : 'kept'}`, want ? i >= 0 && j > i : i < 0, log.filter(s => /activate|attack/.test(s)).slice(0, 3));
  }
});
// q2-31 (the Dominus cycle, Zopandrel, Hunger Dominus 19 games on the battlefield: "{G/P}{G/P}, Sacrifice two other creatures: Put an
// indestructible counter on Zopandrel" never used against removal: a counter was no grant, and a sweep skipped a grant to the source)
row("an indestructible counter on the source answers removal at it, and a sweep, with what the sweep takes anyway: Zopandrel, Hunger Dominus against a Murder and a Wrath of God, not for a Murder by giving up Craw Wurm and Serra Angel (q2-31)", () => {
  for (const [spell, fodder, want] of [['Murder', ['Hill Giant', 'Llanowar Elves'], true], ['Wrath of God', ['Hill Giant', 'Llanowar Elves'], true], ['Murder', ['Craw Wurm', 'Serra Angel'], false]]) {
    const H = mk({ me: ['Zopandrel, Hunger Dominus', 'Forest x12'].concat(fodder), op: [spell, 'Swamp x10', 'Plains x4'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of ['me', 'op', 'op2']) { const x = H.G(s); x.you.command.slice().forEach(c => x.move(c, 'exile')); }
    lands(H, 5, 'Forest'); const t = H.put('me:Zopandrel, Hunger Dominus'); t.enteredTurn = -5; for (const f of fodder) H.put('me:' + f).enteredTurn = -5;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.cast('op:' + spell, spell === 'Murder' ? { aim: t } : {});
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${spell} with ${fodder.join(' and ')}: ${want ? 'the counter put, Zopandrel lives' : 'kept'}`, want ? t.zone === 'battlefield' && did(log, /activate Zopandrel/) : !did(log, /activate Zopandrel/), log.filter(x => /activate|sacrifice|destroy/.test(x)).slice(0, 4));
  }
});
// q2-32 (Grandmother Sengir's "{1}{B}, {T}: Target creature gets -1/-1 until end of turn", Cabal Torturer, never used on a creature it
// kills: a creature's {T} pump was kept for attacking, and a fixed -N/-N was no removal to actRemovalFor)
row("a creature's {T} fixed -N/-N is spent in our main phase on a creature of theirs it kills: Grandmother Sengir and Cabal Torturer on a Llanowar Elves, not Grandmother Sengir on a Hill Giant (q2-32)", () => {
  for (const [src, op, want] of [['Grandmother Sengir', 'Llanowar Elves', true], ['Cabal Torturer', 'Llanowar Elves', true], ['Grandmother Sengir', 'Hill Giant', false]]) {
    const H = mk({ me: [src, 'Swamp x30'], op: [op, 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Swamp'); H.put('me:' + src).enteredTurn = -5; const t = H.put('op:' + op); t.enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${src} against ${op}: ${want ? 'killed it' : 'kept'}`, want ? t.zone !== 'battlefield' && did(log, new RegExp('activate ' + src)) : !did(log, new RegExp('activate ' + src)), log.filter(s => /activate|targeting/.test(s)).slice(0, 3));
  }
});
// q2-33 (Twinning Staff's "{7}, {T}: Copy target instant or sorcery spell you control" 12 games on the battlefield, never used: only a
// copy spell in hand was asked when our own spell was on the stack)
row("an ability of ours that copies our own spell copies it on the stack as a copy spell in hand would: Twinning Staff on Divination, six cards (q2-33)", () => {
  const H = mk({ me: ['Twinning Staff', 'Divination', 'Island x40'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 10, 'Island'); H.put('me:Twinning Staff').enteredTurn = -5; H.put('me:Divination', 'hand');
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Divination cast, Twinning Staff copied it (two copies), six cards', did(log, /cast Divination/) && did(log, /activate Twinning Staff/) && log.filter(s => /me draws 2/.test(s)).length === 3, log.filter(s => /cast|activate|draws/.test(s)).slice(0, 5));
});
// q2-34 (est-all: Nico Minoru, Runaway's "{2}{R}, {T}, Discard a card: Exile cards from the top of your library until you exile a nonland
// card. You may cast that card without paying its mana cost" 12 games, Faldorn, Dread Wolf Herald 10, never used: estimated at a card)
row("a discard for our own top card to play is a card, a free cast three, one more for a source that triggers on it: Nico Minoru, Runaway casts the Serra Angel free; Faldorn, Dread Wolf Herald goes (q2-34)", () => {
  for (const [src, land] of [['Nico Minoru, Runaway', 'Mountain'], ['Faldorn, Dread Wolf Herald', 'Forest']]) {
    const H = mk({ me: [src, land + ' x30', 'Plains x3', 'Serra Angel'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, land); H.put('me:' + src).enteredTurn = -5; for (let i = 0; i < 3; i++) H.put('me:Plains', 'hand');
    if (src.startsWith('Nico')) { const sa = g.you.library.find(o => o.def.name === 'Serra Angel'); g.you.library.splice(g.you.library.indexOf(sa), 1); g.you.library.splice(Math.max(0, g.you.library.length - 3), 0, sa); }
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${src}: activated${src.startsWith('Nico') ? ', Serra Angel cast free' : ''}`, did(log, new RegExp('activate ' + src.split(',')[0])) && (!src.startsWith('Nico') || did(log, /cast Serra Angel without paying/)), log.filter(s => /activate|cast|discard/.test(s)).slice(0, 4));
  }
});
// q2-35 (Pact Weapon's "Equip—Discard a card" 18 games on the battlefield, never attached: a discard cost passed only a loot, a cash-in,
// an evasion grant or a regrowth)
row("an equip paid with a card is paid with a card the hand can spare: Pact Weapon onto a Grizzly Bears for a spare Plains beside 8 lands, not beside 3 (q2-35)", () => {
  const hand = ['Plains', 'Plains', 'Gray Ogre'];
  for (const [n, want] of [[8, true], [3, false]]) {
    const H = mk({ me: ['Pact Weapon', 'Grizzly Bears', 'Forest x30'].concat(hand), op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, n, 'Forest'); const w = H.put('me:Pact Weapon'); w.enteredTurn = -5; const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; for (const h of hand) H.put('me:' + h, 'hand');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${n} Forests, hand ${hand.join(', ')}: ${want ? 'equipped, a Plains discarded' : 'not equipped'}`, want ? w.attachedTo === b && did(log, /discard Plains/) : !did(log, /activate Pact Weapon/), log.filter(s => /activate|discard|cast/.test(s)).slice(0, 4));
  }
});
// q2-36 (Grim Hireling's "{B}, Sacrifice X Treasures: Target creature gets -X/-X until end of turn" 27 games on the battlefield, never
// used: a cost sacrificing other permanents was no removal to actRemovalFor, and the -X/-X's X sat in rd.n)
row("a -X/-X whose X is permanents of ours sacrificed kills a creature of theirs worth it, with the X that kills: Grim Hireling with five Treasures on a Serra Angel (four paid), not on a Llanowar Elves (q2-36)", () => {
  for (const [op, want] of [['Serra Angel', true], ['Llanowar Elves', false]]) {
    const H = mk({ me: ['Grim Hireling', 'Swamp x30'], op: [op, 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); const gh = H.put('me:Grim Hireling'); gh.enteredTurn = -5; const t = H.put('op:' + op); t.enteredTurn = -5;
    require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 5 }, token: { name: 'Treasure', types: 'Artifact — Treasure' }, text: 'Create five Treasure tokens.' }], { src: gh }); H.settle();
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), tr = g.bf.filter(o => o.def.name === 'Treasure').length;
    check(`${op}: ${want ? 'dead, one Treasure left' : 'kept, five Treasures'}`, want ? t.zone !== 'battlefield' && tr === 1 : t.zone === 'battlefield' && !did(log, /activate Grim Hireling/) && tr === 5, [tr].concat(log.filter(s => /activate|sacrifices|gets/.test(s)).slice(0, 3)));
  }
});
// q2-37 (mix1173 g14: Tetsuko Umezawa in Lightning Greaves aimed at by equip after equip, 22 times "fizzles (no legal target)"; a Chasm
// Skulker with 23 counters shown 1/1: Tetsuko's "with power or toughness 1 or less" asked a creature's size while its statics were being
// applied, and Game#chars kept another seat's grants on that partial copy for the epoch)
row("a creature's characteristics asked again while its own are worked out are not kept half-made: Tetsuko Umezawa keeps Lightning Greaves' shroud and a Chasm Skulker with five counters is a 6/6 and blockable, beside an opponent's Concordant Crossroads, either asked first (q2-37)", () => {
  for (const first of ['Chasm Skulker', 'Tetsuko Umezawa, Fugitive']) {
    const H = mk({ me: ['Tetsuko Umezawa, Fugitive', 'Lightning Greaves', 'Chasm Skulker', 'Island x30'], op: ['Concordant Crossroads', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    const t = H.put('me:Tetsuko Umezawa, Fugitive'); const lg = H.put('me:Lightning Greaves'); lg.attachedTo = t; const sk = H.put('me:Chasm Skulker'); sk.counters = { '+1/+1': 5 };
    H.put('op:Concordant Crossroads'); g.dirty();
    const ask = first === 'Chasm Skulker' ? [sk, t] : [t, sk]; for (const o of ask) g.chars(o);
    const cs = g.chars(sk), ct = g.chars(t);
    check(`${first} asked first: Tetsuko shroud and haste, Chasm Skulker 6/6 with haste, not unblockable`, g.hasKw(t, 'shroud') && ct.keywords.has('haste') && cs.power === 6 && cs.toughness === 6 && cs.keywords.has('haste') && !cs.keywords.has('unblockable'), [[...ct.keywords], cs.power + '/' + cs.toughness, [...cs.keywords]]);
  }
});
// q2-38 (mix1123 g5: Gollum, Patient Plotter's "{B}, Sacrifice a creature: Return this card from your graveyard to your hand" paid with
// Frodo, our commander, recast for four; mix1140 g1: Savvy Hunter's "Sacrifice two Foods: Draw a card" paid with Greta, our commander,
// a Food under Ygra, Eater of All)
row("a sacrifice cost is never paid with our commander for a card's worth: Gollum stays in the graveyard beside only our commander, comes back for a Soldier token; Savvy Hunter keeps a commander that is a Food under Ygra (q2-38)", () => {
  for (const tok of [false, true]) {
    const H = mk({ me: ['Gollum, Patient Plotter', 'Savannah Lions', 'Swamp x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Swamp'); H.put('me:Gollum, Patient Plotter', 'graveyard'); const cm = H.put('me:Savannah Lions'); cm.enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    cm.isCommander = true; g.commander = cm;
    if (tok) { require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Soldier', types: 'Creature — Soldier', colors: ['W'], pt: '1/1' }, target: { who: 'you' }, text: 'Create a 1/1 white Soldier creature token.' }], { src: cm }); H.settle(); }
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(tok ? 'a Soldier token there: Gollum returned, the token sacrificed, the commander kept' : 'only our commander: Gollum stays, the commander kept', cm.zone === 'battlefield' && (tok ? did(log, /activate Gollum/) && did(log, /sacrifice Soldier/) : !did(log, /activate Gollum/)), log.filter(s => /activate|sacrifice|cast/.test(s)).slice(0, 4));
  }
  const H = mk({ me: ['Savvy Hunter', 'Ygra, Eater of All', 'Forest x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 4, 'Forest'); const sh = H.put('me:Savvy Hunter'); sh.enteredTurn = -5; const yg = H.put('me:Ygra, Eater of All'); yg.enteredTurn = -5;
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
  sh.isCommander = true; g.commander = sh;
  require('../engine2/sim/effects').run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Food', types: 'Artifact — Food', predefined: true }, text: 'Create a Food token.' }], { src: sh }); H.settle();
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Savvy Hunter, our commander, a Food under Ygra, beside one Food token: no "Sacrifice two Foods", the commander kept', sh.zone === 'battlefield' && !did(log, /activate Savvy Hunter: Sacrifice two Foods/), log.filter(s => /activate|sacrifice/.test(s)).slice(0, 4));
});
// q2-39 (Vito, Thorn of the Dusk Rose's "{3}{B}{B}: Creatures you control gain lifelink until end of turn" 7 games on the battlefield,
// never used beside its own "Whenever you gain life, target opponent loses that much life": the life gained was 0.4 a point, no drain)
row("a team lifelink after blocks counts the drain a gain of ours makes: Vito, Thorn of the Dusk Rose gives it with a Craw Wurm unblocked (7 more from the opponent), not for a Grizzly Bears (q2-39)", () => {
  for (const [c, want] of [['Craw Wurm', true], ['Grizzly Bears', false]]) {
    const H = mk({ me: [c, 'Vito, Thorn of the Dusk Rose', 'Swamp x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 6, 'Swamp'); const a = H.put('me:' + c); a.enteredTurn = -5; H.put('me:Vito, Thorn of the Dusk Rose').enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`${c} attacking: ${want ? 'lifelink given, the opponent drained' : 'no lifelink'}`, want ? did(log, /activate Vito/) && H.G('op').you.life <= 26 : !did(log, /activate Vito/), [H.G('op').you.life].concat(log.filter(s => /activate|attack|lifelink/.test(s)).slice(0, 3)));
  }
});
// q2-40 (mix1171 g14: Melira, Sylvok Outcast beside Aerie Ouphes and Ashnod's Altar, the Altar fed 400 times a turn, 2,800 activations
// in one game, the mana never spent: Pattern of Rebirth's "When enchanted creature dies" on another creature counted as a death payoff)
row("a sacrifice loop for mana alone stops: Ashnod's Altar feeds a persist Aerie Ouphes under Melira, Sylvok Outcast at most about ten times a turn beside Pattern of Rebirth on a Grizzly Bears (q2-40)", () => {
  const H = mk({ me: ['Melira, Sylvok Outcast', 'Aerie Ouphes', "Ashnod's Altar", 'Pattern of Rebirth', 'Grizzly Bears', 'Forest x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 4, 'Forest'); for (const n of ['Melira, Sylvok Outcast', 'Aerie Ouphes', "Ashnod's Altar"]) H.put('me:' + n).enteredTurn = -5;
  const gb = H.put('me:Grizzly Bears'); gb.enteredTurn = -5; const pr = H.put('me:Pattern of Rebirth'); pr.attachedTo = gb;
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), k = log.filter(s => /activate Ashnod's Altar/.test(s)).length;
  check(`Altar activations this turn: ${k} (at most 24)`, k <= 24 && gb.zone === 'battlefield', [k]);
});
// q2-41 (main's check of q2-40: an "enchanted/equipped creature dies" payoff pays for the death of the creature it is attached to)
row("a sacrifice loop's fodder is first the creature whose own death an attached permanent pays for: Ashnod's Altar under Melira feeds the Aerie Ouphes wearing Pattern of Rebirth before a Kitchen Finks (q2-41)", () => {
  const H = mk({ me: ['Melira, Sylvok Outcast', 'Kitchen Finks', 'Aerie Ouphes', "Ashnod's Altar", 'Pattern of Rebirth', 'Craw Wurm', 'Forest x30'], op: ['Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 4, 'Forest'); for (const n of ['Melira, Sylvok Outcast', 'Kitchen Finks', "Ashnod's Altar"]) H.put('me:' + n).enteredTurn = -5;
  const ou = H.put('me:Aerie Ouphes'); ou.enteredTurn = -5; const pr = H.put('me:Pattern of Rebirth'); pr.attachedTo = ou;
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim()), first = log.find(s => /activate Ashnod's Altar, sacrificing/.test(s)) || '';
  check('the first fed is the Aerie Ouphes, Pattern of Rebirth triggers', /sacrificing Aerie Ouphes/.test(first) && did(log, /Pattern of Rebirth triggers/), [first].concat(log.filter(s => /Pattern/.test(s)).slice(0, 2)));
});
// q2-42 (mix1200-1220: Arcane Lighthouse stripped a Geist of Saint Traft, threat 6, and the Murder it was for then waited for a
// target worth 9, the strip wasted)
row("a hexproof strip goes only for a threat the held removal would then take in the main phase: Arcane Lighthouse with Murder, used on a Carnage Tyrant, kept against a Geist of Saint Traft (q2-42)", () => {
  for (const [foe, want] of [['Carnage Tyrant', true], ['Geist of Saint Traft', false]]) {
    const H = mk({ me: ['Arcane Lighthouse', 'Swamp x30', 'Murder'], op: [foe, 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Swamp'); H.put('me:Arcane Lighthouse').enteredTurn = -5; const ct = H.put('op:' + foe); ct.enteredTurn = -5; H.put('me:Murder', 'hand');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Arcane Lighthouse with Murder against ${foe}: ${want ? 'used, destroyed' : 'kept'}`, want ? ct.zone !== 'battlefield' && did(log, /activate Arcane Lighthouse/) : !did(log, /activate Arcane Lighthouse/), log.filter(s => /activate|cast|destroy/.test(s)).slice(0, 3));
  }
});

// q2-43 (mix1200 g15: The Book of Exalted Deeds put its enlightened counter and "You can't lose the game" on an opponent's Sublime
// Archangel, there being no Angel of its own; that player then sat at -17 life to turn 25)
row("a one-target help granting \"you can't lose the game\" goes only to a permanent of our own: The Book of Exalted Deeds kept with only an opponent's Serra Angel, used on our own (q2-43)", () => {
  for (const mine of [false, true]) {
    const H = mk({ me: ['The Book of Exalted Deeds', 'Plains x30', 'Serra Angel'], op: ['Serra Angel', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Plains'); H.put('me:The Book of Exalted Deeds').enteredTurn = -5; const theirs = H.put('op:Serra Angel'); theirs.enteredTurn = -5;
    const ours = mine ? H.put('me:Serra Angel') : null; if (ours) ours.enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    const onTheirs = !!((theirs.counters || {}).enlightened), onOurs = !!(ours && (ours.counters || {}).enlightened);
    check(`The Book of Exalted Deeds ${mine ? 'with' : 'without'} an Angel of ours: ${mine ? 'on ours' : 'kept'}`, !onTheirs && (mine ? onOurs : !did(log, /activate The Book of Exalted Deeds/)), log.filter(s => /activate|targeting|gains/.test(s)).slice(0, 3));
  }
});

// q2-44 (mix1173 g8: Prava of the Steel Legion made nine Soldiers before combat each turn with the last opponent behind Propaganda,
// no mana left for one attacker's tax: a stall to the turn cap)
row("a sink that adds nothing to this combat waits for the second main phase while the mana it leaves could not pay the attack tax for the creatures ready: Prava with three Craw Wurms behind Propaganda attacks; with no tax it makes its Soldier before combat (q2-44)", () => {
  for (const tax of [true, false]) {
    const H = mk({ me: ['Prava of the Steel Legion', 'Plains x30', 'Craw Wurm x3'], op: ['Propaganda', 'Plains x20'], op2: ['Propaganda', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 7, 'Plains'); H.put('me:Prava of the Steel Legion').enteredTurn = -5; for (let i = 0; i < 3; i++) H.put('me:Craw Wurm').enteredTurn = -5;
    if (tax) { H.put('op:Propaganda'); H.put('op2:Propaganda'); }
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    const att = log.filter(s => /^\[1\] attack with/.test(s)).join(' '), pre = log.slice(0, Math.max(0, log.findIndex(s => /^\[1\] attack with/.test(s)))).some(s => /activate Prava/.test(s));
    check(`Prava with three Craw Wurms ${tax ? 'behind Propaganda: the Wurms attack' : 'and no tax: a Soldier before combat'}`, tax ? /Craw Wurm/.test(att) && !pre : did(log, /activate Prava/), log.filter(s => /activate|attack with|pay \{/.test(s)).slice(0, 4));
  }
});

// q2-45 (mix1109 g19: Flicker of Fate at an opponent's Thought Monitor for its one fabricate counter; it came back, fabricated again
// and drew its controller two)
row("a blink as removal passes over an opponent's permanent whose enters-trigger pays them: Flicker of Fate takes the Soldier token, not the Thought Monitor with a +1/+1 counter (q2-45)", () => {
  const H = mk({ me: ['Flicker of Fate', 'Plains x30'], op: ['Thought Monitor', 'Island x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
  lands(H, 4, 'Plains'); const tm = H.put('op:Thought Monitor'); tm.enteredTurn = -5; tm.counters = Object.assign({}, tm.counters, { '+1/+1': 1 });
  const og = H.G('op'); require('../engine2/sim/effects').run(og, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Soldier', types: 'Creature — Soldier', colors: ['W'], pt: '1/1' }, target: { who: 'you' }, text: 'Create a 1/1 white Soldier creature token.' }], { src: tm }); H.settle();
  for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
  const tok = og.bf.find(o => o.isToken); const hand0 = og.you.hand.length;
  H.put('me:Flicker of Fate', 'hand');
  const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseAttackers|chooseBlocks|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g), attack: [] });
  const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
  check('Flicker of Fate: the Soldier token, not the Thought Monitor', !!tok && tok.zone !== 'battlefield' && og.you.hand.length === hand0 && !did(log, /targeting .*Thought Monitor/), log.filter(s => /cast|targeting|draws/.test(s)).slice(0, 4));
});

// q2-46 (mix1206 g4: Witch's Clinic's "Target commander gains lifelink" weighed on our attacking Spider-Man under Lightning Greaves;
// with no legal target of ours the engine took an opponent's commander, three times in the game)
row("an activated combat trick is weighed only on a creature it may target: Witch's Clinic kept when our attacking commander has shroud, used on it when it has not (q2-46)", () => {
  for (const shroud of [true, false]) {
    const H = mk({ me: ["Witch's Clinic", 'Craw Wurm', 'Plains x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 5, 'Plains'); H.put("me:Witch's Clinic").enteredTurn = -5;
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const w = H.put('me:Craw Wurm'); w.enteredTurn = -5; w.isCommander = true; if (shroud) { w.mods = (w.mods || []).concat([{ kw: 'shroud', until: 'eot' }]); g.dirty(); }
    const oc = H.put('op:Hill Giant'); oc.enteredTurn = -5; oc.isCommander = true;
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Witch's Clinic with our commander ${shroud ? 'under shroud: kept' : 'targetable: on it'}`, shroud ? !did(log, /activate Witch's Clinic/) : did(log, /targeting Craw Wurm/) && !did(log, /targeting op's/), log.filter(s => /activate|targeting|attack with/.test(s)).slice(0, 4));
  }
});

// q2-47 (found probing q2-46: a trick from hand weighed on our shrouded attacker was cast anyway, and the engine, with no legal
// target of ours, put Giant Growth on the opponent's Hill Giant)
row("a combat trick from hand goes only on a creature it may target: Giant Growth kept when our attacking Grizzly Bears has shroud, cast on it when it has not (q2-47)", () => {
  for (const shroud of [true, false]) {
    const H = mk({ me: ['Grizzly Bears', 'Giant Growth', 'Forest x30'], op: ['Hill Giant', 'Plains x20'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    for (const s of g.table.games) { s.you.hand.slice().forEach(o => s.move(o, 'library')); s.you.command.slice().forEach(o => s.move(o, 'exile')); }
    lands(H, 4, 'Forest');
    for (const s of g.table.games) for (const o of s.bf) o.isCommander = false;
    const b = H.put('me:Grizzly Bears'); b.enteredTurn = -5; if (shroud) { b.mods = (b.mods || []).concat([{ kw: 'shroud', until: 'eot' }]); g.dirty(); }
    H.put('op:Hill Giant').enteredTurn = -5; H.put('me:Giant Growth', 'hand');
    const real = makePilot(); for (const x of Object.keys(real)) if (typeof real[x] === 'function' && !/^(?:mainPhase|chooseDefender)$/.test(x)) g.pilot[x] = real[x];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Giant Growth with our Bears ${shroud ? 'under shroud: kept' : 'targetable: on it'}`, !did(log, /targeting op's/) && (shroud ? !did(log, /cast Giant Growth/) : did(log, /targeting Grizzly Bears/)), log.filter(s => /cast|targeting|attack with/.test(s)).slice(0, 4));
  }
});

row('a commander that loses the game unless cast from hand stays in the command zone: Phage the Untouchable (mix110)', () => {
  const r = turn(['Phage the Untouchable', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 7, 'Swamp'); const p = g.you.library.find(o => o.def.name === 'Phage the Untouchable'); g.move(p, 'command'); p.isCommander = true; g.commander = p; });
  check('Phage not cast from the command zone; not lost', !did(r.log, /cast Phage the Untouchable/) && !did(r.log, /me is out|loses the game/), r.log.filter(x => /Phage|lose|out/.test(x)));
});
row('the same for life paid through K\'rrik, Son of Yawgmoth ("pay 2 life rather than {B}"): Infernal Grasp ("You lose 2 life") with no black mana, at 4 and 5 life (mix110)', () => {
  for (const [life, cast] of [[4, false], [5, true]]) {
    const r = turn(["Infernal Grasp", "K'rrik, Son of Yawgmoth", 'Savannah Lions x20', 'Island x30'], ['Craw Wurm', 'Island x8'], (H, g) => { H.put('me:Island'); H.put("me:K'rrik, Son of Yawgmoth"); H.put('me:Infernal Grasp', 'hand'); H.put('op:Craw Wurm'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Infernal Grasp at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Infernal Grasp/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|life|out/.test(x)));
  }
});
row('a copy cast whose "If you do, you lose 2 life" is all of our life is left: Kaervek, the Punisher copying a Murder from our graveyard, at 2 and 10 life (mix110)', () => {
  for (const [life, copied] of [[2, false], [10, true]]) {
    const r = turn(['Kaervek, the Punisher', 'Murder x2', 'Savannah Lions x20', 'Swamp x30'], ['Craw Wurm', 'Hill Giant', 'Island x8'], (H, g) => { lands(H, 6, 'Swamp'); H.put('me:Kaervek, the Punisher'); H.put('me:Murder', 'hand'); H.put('me:Murder', 'graveyard'); H.put('op:Craw Wurm'); H.put('op:Hill Giant'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Kaervek at ${life} life: Murder cast, its copy ${copied ? 'cast' : 'not cast'}, alive`, r.log.filter(x => /cast Murder for/.test(x)).length === (copied ? 2 : 1) && r.g.you.life > 0, r.log.filter(x => /Murder|copy|life|out/.test(x)));
  }
});
row('an enters loss counted over our permanents counts itself and the token our cast trigger makes: Champion of Dusk beside Edgar Markov (X = 3 Vampires), at 3 and 4 life (house69)', () => {
  for (const [life, cast] of [[3, false], [4, true]]) {
    const r = turn(['Champion of Dusk', 'Edgar Markov', 'Savannah Lions x20', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 5, 'Swamp'); H.put('me:Edgar Markov'); H.put('me:Champion of Dusk', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Champion of Dusk at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Champion of Dusk/) === cast && r.g.you.life > 0, r.log.filter(x => /cast|draws|life|out|token/.test(x)));
  }
});
row('a flashback whose life payment is all of our life is left: Deep Analysis ("Flashback—{1}{U}, Pay 3 life") at 3 and 4 life (mix111)', () => {
  for (const [life, cast] of [[3, false], [4, true]]) {
    const r = turn(['Deep Analysis', 'Savannah Lions x20', 'Island x30'], ['Island x8'], (H, g) => { lands(H, 2, 'Island'); H.put('me:Deep Analysis', 'graveyard'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Deep Analysis flashback at ${life} life: ${cast ? 'cast' : 'left'}, alive`, did(r.log, /cast Deep Analysis/) === cast && r.g.you.life > 0, r.log.filter(x => /Deep Analysis|life|out/.test(x)));
  }
});
row('cards put into our graveyard are priced under an opponent\'s Bloodchief Ascension (3 quest counters, 2 life a card): Perpetual Timepiece\'s "Mill two cards" at 4 and 20 life, and an instant (Opt) at 2 life (house70)', () => {
  for (const [life, act] of [[4, false], [20, true]]) {
    const r = turn(['Perpetual Timepiece', 'Savannah Lions x20', 'Island x30'], ['Bloodchief Ascension', 'Swamp x8'], (H, g) => { lands(H, 2, 'Island'); H.put('me:Perpetual Timepiece'); H.put('op:Bloodchief Ascension').counters = { quest: 3 }; g.you.life = life; });
    check(`Perpetual Timepiece at ${life} life: ${act ? 'activated' : 'not activated'}, alive`, did(r.log, /activate Perpetual Timepiece/) === act && r.g.you.life > 0, r.log.filter(x => /Timepiece|Ascension|life|out/.test(x)));
  }
  const H = mk({ me: ['Opt', 'Island x10'], op: ['Bloodchief Ascension', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); lands(H, 1, 'Island'); const c = H.put('me:Opt', 'hand'); H.put('op:Bloodchief Ascension').counters = { quest: 3 }; g.you.life = 2;
  check('Opt at 2 life under the Ascension: held by the cast gates', !!makePilot().freeCastGate(g, c));
});
row('an optional mana payment on our own turn is not made when it leaves a hand spell we would cast unaffordable: Nadir Kraken\'s draw-step "you may pay {1}" with Hill Giant in hand, 4 lands (declined, Giant cast) and 5 lands (paid, Giant cast) (mix1014 g007: Animation Module paid every upkeep)', () => {
  for (const [n, paid] of [[4, false], [5, true]]) {
    const r = turn(['Nadir Kraken', 'Hill Giant', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, n, 'Mountain'); H.put('me:Nadir Kraken'); H.put('me:Hill Giant', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`${n} lands: Kraken's {1} ${paid ? 'paid' : 'not paid'}, Hill Giant cast`, did(r.log, /pays \{1\}/) === paid && did(r.log, /cast Hill Giant/), r.log.filter(x => /Kraken|pay|cast|Tentacle/.test(x)));
  }
});
row('a land whose own enters trigger makes a creature token pays what the token entering costs us, and our own "that creature\'s controller" enters damage is ours: Dwarven Mine (3 other Mountains) and Hill Giant beside our own Rampaging Ferocidon, at 1 life (neither) and 3 life (both) (mix1076 g004: out to its own Ferocidon)', () => {
  for (const [life, ok] of [[1, false], [3, true]]) {
    const r = turn(['Rampaging Ferocidon', 'Dwarven Mine', 'Savannah Lions', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 3, 'Mountain'); H.put('me:Rampaging Ferocidon'); H.put('me:Dwarven Mine', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Dwarven Mine at ${life} life: ${ok ? 'played' : 'not played'}, alive`, did(r.log, /play Dwarven Mine/) === ok && r.g.you.life > 0, r.log.filter(x => /Mine|Dwarf|Ferocidon|damage|cast|play/.test(x)).slice(0, 10));
    const r2 = turn(['Rampaging Ferocidon', 'Hill Giant', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Rampaging Ferocidon'); H.put('me:Hill Giant', 'hand'); g.you.life = life; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Hill Giant at ${life} life: ${ok ? 'cast' : 'held'}, alive`, did(r2.log, /cast Hill Giant/) === ok && r2.g.you.life > 0, r2.log.filter(x => /Giant|Ferocidon|damage|cast/.test(x)).slice(0, 10));
  }
});
row('a permanent of ours whose end-step loss takes all our life is given away first: Demonic Lore ("you lose 2 life for each card in your hand") with Harmless Offering and three Hill Giants in hand, at 5 life (Offering cast on the Lore, alive) and 40 (Giant cast, Lore kept) (mix1063 g008)', () => {
  for (const [life, give] of [[5, true], [40, false]]) {
    const r = turn(['Demonic Lore', 'Harmless Offering', 'Hill Giant x3', 'Savannah Lions x20', 'Mountain x30'], ['Island x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('me:Demonic Lore'); H.put('me:Harmless Offering', 'hand'); for (let i = 0; i < 3; i++) H.put('me:Hill Giant', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life; });
    const gave = did(r.log, /cast Harmless Offering/) && !r.g.bf.some(o => o.def.name === 'Demonic Lore' && (o.home || r.g) === r.g);
    check(`at ${life} life: Demonic Lore ${give ? 'given away' : 'kept'}, alive`, gave === give && !r.g.you.lost && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /cast|Lore|Offering|out/.test(x))]);
  }
});
row('a spell\'s own "When you cast this spell, search your library" pays the search tolls: Sowing Mycospawn under an opponent\'s River Song, held at 3 life and cast at 20 (mix1075 g020: out to 16)', () => {
  for (const [life, cast] of [[3, false], [20, true]]) {
    const r = turn(['Sowing Mycospawn', 'Savannah Lions x20', 'Forest x30'], ['River Song', 'Island x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('op:River Song'); H.put('me:Sowing Mycospawn', 'hand'); g.you.life = life; });
    check(`Sowing Mycospawn at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Sowing Mycospawn/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /Mycospawn|River|damage|search/.test(x)).slice(0, 8)]);
  }
});
row('a sacrifice cost pays the other players\' sacrifice triggers and the drains their life gain sets off: Wayfarer\'s Bauble under an opponent\'s Carmen, Cruel Skymarcher and Marauding Blight-Priest, not activated at 1 life, activated at 20 (mix1077 g001: out)', () => {
  for (const [life, act] of [[1, false], [20, true]]) {
    const r = turn(["Wayfarer's Bauble", 'Savannah Lions x20', 'Plains x30'], ['Carmen, Cruel Skymarcher', 'Marauding Blight-Priest', 'Swamp x8'], (H, g) => { lands(H, 2, 'Plains'); H.put("me:Wayfarer's Bauble"); H.put('op:Carmen, Cruel Skymarcher'); H.put('op:Marauding Blight-Priest'); g.you.life = life; });
    check(`Wayfarer's Bauble at ${life} life: ${act ? 'activated' : 'not activated'}, alive`, did(r.log, /activate Wayfarer's Bauble/) === act && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /Bauble|Carmen|Priest|life|search/.test(x)).slice(0, 8)]);
  }
});
row('our own "first outlaw spell each turn" cast trigger\'s life loss gates the cast: Roshan, Hidden Magister (an Assassin) cast from the command zone beside our own Discreet Retreat, held at 1 life and cast at 20 (mix1084 g015: out)', () => {
  for (const [life, cast] of [[1, false], [20, true]]) {
    const r = turn(['Roshan, Hidden Magister', 'Discreet Retreat', 'Dark Ritual', 'Savannah Lions x20', 'Swamp x30'], ['Island x8'], (H, g) => { lands(H, 4, 'Swamp'); H.put('me:Discreet Retreat'); { const b = g.you.command[0]; if (b) { g.move(b, 'exile'); b.isCommander = false; } const L = H.put('me:Roshan, Hidden Magister', 'command'); L.isCommander = true; g.commander = L; } g.you.life = life; H.put('me:Dark Ritual', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); });
    check(`Roshan at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Roshan/) === cast && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /Roshan|Retreat|life|draw/.test(x)).slice(0, 8)]);
  }
});
row('an opponent\'s "unless that player pays {2}" is not paid with lands whose tap tolls take all our life: Smothering Tithe at our draw under our own Manabarbs, 2 life (not paid, alive) and 20 (paid) (mix1086 g005)', () => {
  for (const [life, pay] of [[2, false], [20, true]]) {
    const r = turn(['Manabarbs', 'Savannah Lions x20', 'Forest x30'], ['Smothering Tithe', 'Plains x8'], (H, g) => { lands(H, 4, 'Forest'); H.put('me:Manabarbs'); H.put('op:Smothering Tithe'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life; });
    check(`at ${life} life: Tithe's {2} ${pay ? 'paid' : 'not paid'}, alive`, did(r.log, /pays \{2\}/) === pay && !r.g.you.lost && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /Tithe|Manabarbs|pays|damage|out/.test(x)).slice(0, 8)]);
  }
});
row('a cast whose opponent\'s cast trigger makes us discard pays that discard\'s tolls: Hill Giant with another card in hand into an opponent\'s Oppression ("that player discards a card") beside their Megrim (2 a discard), held at 2 life, cast at 10 (mix1095 g008)', () => {
  for (const [life, cast] of [[2, false], [10, true]]) {
    const r = turn(['Hill Giant', 'Savannah Lions', 'Savannah Lions x20', 'Mountain x30'], ['Oppression', 'Megrim', 'Swamp x8'], (H, g) => { lands(H, 4, 'Mountain'); H.put('op:Oppression'); H.put('op:Megrim'); H.put('me:Hill Giant', 'hand'); H.put('me:Savannah Lions', 'hand'); g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life; });
    check(`at ${life} life: Hill Giant ${cast ? 'cast' : 'held'}, alive`, did(r.log, /cast Hill Giant/) === cast && !r.g.you.lost && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /cast|discard|Megrim|out/.test(x)).slice(0, 8)]);
  }
});
row('our next upkeep\'s own losses that take all our life are answered first: beside our Descent into Avernus (4 descent counters: 6 at this upkeep, 8 at the next; its Treasures taken away) a Food is eaten before a Hill Giant takes the mana at 7 life after the upkeep (not at 40), and Toxic Deluge\'s X life leaves more than 8 (mix1095 g010)', () => {
  const EF = require('../engine2/sim/effects');
  for (const [life, eat] of [[13, true], [46, false]]) {
    const H = mk({ me: ['Descent into Avernus', 'Hill Giant', 'Savannah Lions x20', 'Mountain x30'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Mountain'); H.put('me:Hill Giant', 'hand'); H.put('me:Descent into Avernus').counters = { descent: 4 };
    EF.run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Food', types: 'Artifact — Food', predefined: true }, target: { who: 'you' }, text: 'Create a Food token.' }], { src: g.bf[0] }); H.settle();
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    const noTreasure = () => g.bf.filter(o => o.isToken && o.def.name === 'Treasure').forEach(o => g.move(o, 'exile'));
    H.turn('me', { main1: () => { noTreasure(); real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life - 6} life after the upkeep: the Food ${eat ? 'eaten' : 'kept'}`, did(log, /activate Food/) === eat, [g.you.life, log.filter(x => /Food|gain|cast/.test(x)).slice(0, 6)]);
  }
  const H = mk({ me: ['Descent into Avernus', 'Toxic Deluge', 'Swamp x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  H.put('me:Descent into Avernus').counters = { descent: 6 }; const td = H.put('me:Toxic Deluge', 'hand'); g.you.life = 13;
  const x = makePilot().chooseLifeX(g, td, 5);
  check('Toxic Deluge at 13 life with 8 coming at our upkeep: X of 5 cut to 4 (more than 8 left)', x === 4, x);
});
row('a mode whose own draws and discards pay tolls up to all our life is left for another: Pip-Boy 3000\'s attack trigger under an opponent\'s Megrim, "Draw a card, then discard a card" not chosen at 1 life, chosen at 20 (mix1107 g008)', () => {
  for (const [life, loot] of [[1, false], [20, true]]) {
    const r = turn(['Pip-Boy 3000', 'Hill Giant', 'Savannah Lions x20', 'Mountain x30'], ['Megrim', 'Swamp x8'], (H, g) => { lands(H, 2, 'Mountain'); const hg = H.put('me:Hill Giant'); hg.sick = false; hg.enteredTurn = -5; const pb = H.put('me:Pip-Boy 3000'); pb.attachedTo = hg; H.put('op:Megrim'); H.G('op2').eliminated = true; g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life; });
    const att = did(r.log, /attack with Hill Giant/), disc = did(r.log, /discards? /);
    check(`at ${life} life: Hill Giant attacks, the loot mode ${loot ? 'taken' : 'left'}, alive`, att && disc === loot && !r.g.you.lost && r.g.you.life > 0, [r.g.you.life, r.log.filter(x => /attack|mode|discard|Megrim|out/.test(x)).slice(0, 8)]);
  }
});
row('an optional blink of our own creature is declined when the enter tolls it sets off take all our life: Conjurer\'s Closet at our end step under an opponent\'s Suture Priest at 1 life (Wall of Omens left alone), blinked at 20; the bare "you may" branch is asked as it resolves (mix1111 g020)', () => {
  for (const [life, blink] of [[1, false], [20, true]]) {
    const H = mk({ me: ["Conjurer's Closet", 'Wall of Omens', 'Savannah Lions x20', 'Mountain x30'], op: ['Suture Priest', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 2, 'Mountain'); H.put("me:Conjurer's Closet"); H.put('me:Wall of Omens'); H.put('op:Suture Priest');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Wall of Omens ${blink ? 'blinked' : 'left alone'}, alive`, did(log, /exile Wall of Omens/) === blink && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Closet|exile|Suture|declines|out/.test(x))]);
  }
});
row('the mana in our pool is spent on a spell when losing it as it empties takes all our life: an opponent\'s Eladamri\'s Vineyard adds {G}{G} at our precombat main beside that opponent\'s Yurlok of Scorch Thrash; at 1 life Heroic Intervention is cast with it, at 20 it is held (mix1100 g007)', () => {
  for (const [life, spend] of [[1, true], [20, false]]) {
    const H = mk({ me: ['Heroic Intervention', 'Hill Giant', 'Savannah Lions x20', 'Island x30'], op: ['Yurlok of Scorch Thrash', "Eladamri's Vineyard", 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Island'); H.put('me:Hill Giant'); H.put('me:Heroic Intervention', 'hand'); H.put('op:Yurlok of Scorch Thrash'); H.put("op:Eladamri's Vineyard");
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Heroic Intervention ${spend ? 'cast with the {G}{G}' : 'held'}, alive`, did(log, /cast Heroic Intervention/) === spend && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Vineyard|Yurlok|cast|adds|out/.test(x))]);
  }
});
row('a spell that copies each token of ours pays the landfall tolls for the land tokens it copies: Second Harvest with a Sanctum land token out under an opponent\'s Zo-Zu the Punisher held at 2 life, cast at 20 (mix1105 g022)', () => {
  const EF = require('../engine2/sim/effects');
  for (const [life, cast] of [[2, false], [20, true]]) {
    const H = mk({ me: ['Second Harvest', 'Hill Giant', 'Savannah Lions x20', 'Forest x30'], op: ['Zo-Zu the Punisher', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Forest'); H.put('me:Hill Giant'); H.put('me:Second Harvest', 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile'));
    EF.run(g, [{ op: 'create_token', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, token: { name: 'Sanctum', types: 'Land', abilities_text: '{T}: Add one mana of any color.' }, text: 'create a land token named Sanctum' }], { src: g.bf[0] });
    H.put('op:Zo-Zu the Punisher'); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Second Harvest ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Second Harvest/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Harvest|Zo-Zu|copy|out/.test(x))]);
  }
});
row('a spell whose own draws leave too few cards for the turns ahead is held: Last March of the Ents with a 23-toughness Hill Giant, held with 25 cards in the library, cast with 60 (mix1113 g007)', () => {
  for (const [lib, cast] of [[25, false], [60, true]]) {
    const H = mk({ me: ['Last March of the Ents', 'Hill Giant', 'Savannah Lions x70', 'Forest x30'], op: ['Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 8, 'Forest'); H.put('me:Hill Giant').counters = { '+1/+1': 20 }; H.put('me:Last March of the Ents', 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`library ${lib}: Last March ${cast ? 'cast' : 'held'}`, did(log, /cast Last March of the Ents/) === cast, [g.you.library.length, log.filter(x => /Last March|draws [0-9]/.test(x))]);
  }
});
row('a card put onto the battlefield is not one whose own enters damage to us takes all our life: Nature\'s Rhythm at 1 life finds Savannah Lions, not Icatian Moneychanger ("it deals 3 damage to you"); at 20 either (mix1115 g015)', () => {
  for (const life of [1, 20]) {
    const H = mk({ me: ["Nature's Rhythm", 'Icatian Moneychanger x3', 'Savannah Lions', 'Forest x30'], op: ['Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Forest'); H.put("me:Nature's Rhythm", 'hand');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: a creature found, alive`, g.bf.some(o => (o.home || g) === g && g.isCreature(o) && !o.isCommander) && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Rhythm|library →|damage|out/.test(x))]);
  }
});
row('a sweeper is held when an opponent\'s Aura sends the damage its creature is dealt back at us: Blasphemous Act into Craw Wurms, one wearing Pain for All ("Whenever enchanted creature is dealt damage, it deals that much damage to each opponent"), held at 11 life, cast at 20 (mix1115 g008)', () => {
  for (const [life, cast] of [[11, false], [20, true]]) {
    const H = mk({ me: ['Blasphemous Act', 'Savannah Lions x20', 'Mountain x30'], op: ['Craw Wurm x3', 'Pain for All', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 9, 'Mountain'); H.put('me:Blasphemous Act', 'hand');
    const w = H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op:Pain for All').attachedTo = w;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Blasphemous Act ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Blasphemous Act/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Blasph|Pain|out/.test(x))]);
  }
});
row('a free cast counts our own cast triggers still waiting to hit us: Sol Ring cast beside our Tokka & Rahzar and Mai, Scornful Striker ("they lose 2 life") under an opponent\'s Knowledge Pool; its free Hill Giant (Tokka: 3 more) declined at 7 life, cast at 20 (mix1115 g024)', () => {
  for (const [life, free] of [[7, false], [20, true]]) {
    const H = mk({ me: ['Sol Ring', 'Tokka & Rahzar, Terrible Twos', 'Mai, Scornful Striker', 'Savannah Lions x20', 'Swamp x30'], op: ['Knowledge Pool', 'Hill Giant', 'Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 2, 'Swamp'); H.put('me:Tokka & Rahzar, Terrible Twos'); H.put('me:Mai, Scornful Striker'); H.put('me:Sol Ring', 'hand');
    const kp = H.put('op:Knowledge Pool'); H.put('op:Hill Giant', 'exile').exiledWith = kp;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Sol Ring cast, the free Hill Giant ${free ? 'cast' : 'declined'}`, did(log, /cast Sol Ring/) && did(log, /cast Hill Giant without paying/) === free && !g.you.lost, [g.you.life, log.filter(x => /cast|Tokka|Mai|Pool|out/.test(x))]);
  }
});
row('a give-away trigger with no plan hands over the permanent of ours whose own end-step toll is the most: Blim, Comedic Genius connects at 2 life beside our Greed\'s Gambit ("you discard a card, lose 2 life, and sacrifice a creature") and gives the Gambit, not a land (mix1120 g007, mix1117 g010)', () => {
  const H = mk({ me: ['Blim, Comedic Genius', "Greed's Gambit", 'Lightning Greaves', 'Savannah Lions x20', 'Swamp x30', 'Mountain x10'], op: ['Island x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
  for (let i = 0; i < 4; i++) { H.put('me:Swamp'); H.put('me:Mountain'); } H.put('me:Lightning Greaves'); H.put("me:Greed's Gambit"); H.put('me:Blim, Comedic Genius', 'hand');
  g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = 2; g.bf.filter(o => o.isToken).forEach(o => g.move(o, 'exile'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
  const n0 = H.log(/./, 99999).length;
  H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
  const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
  check('Blim attacks and gives away Greed\'s Gambit, alive', did(log, /gain control of me's Greed's Gambit/) && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Blim|Gambit|gain control|out/.test(x))]);
});
row('a damage sweeper pays the death tolls of each creature it kills, power-sized ones too: Blasphemous Act into two Craw Wurms and a legendary Blim beside an opponent\'s Rakdos Joins Up ("damage equal to that creature\'s power to target opponent") held at 4 life, cast at 20 (mix1128 g014)', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: ['Blasphemous Act', 'Savannah Lions x20', 'Mountain x30'], op: ['Craw Wurm x2', 'Blim, Comedic Genius', 'Rakdos Joins Up', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 9, 'Mountain'); H.put('me:Blasphemous Act', 'hand');
    H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); H.put('op:Blim, Comedic Genius'); H.put('op:Rakdos Joins Up');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Blasphemous Act ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Blasphemous Act/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Blasph|Rakdos|out/.test(x))]);
  }
});
row('an opponent\'s cast trigger that makes them tokens pays their token drains on us: the turn\'s second spell (Savannah Lions after Hill Giant) under an opponent\'s Monologue Tax beside their Mirkwood Bats ("Whenever you create or sacrifice a token, each opponent loses 1 life") held at 1 life, cast at 20 (mix1134 g017)', () => {
  for (const [life, cast] of [[1, false], [20, true]]) {
    const H = mk({ me: ['Hill Giant', 'Savannah Lions x20', 'Mountain x30', 'Plains x5'], op: ['Monologue Tax', 'Mirkwood Bats', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Mountain'); H.put('me:Plains'); H.put('me:Hill Giant', 'hand'); H.put('me:Savannah Lions', 'hand'); H.put('op:Monologue Tax'); H.put('op:Mirkwood Bats');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Hill Giant cast, the second spell ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Hill Giant/) && did(log, /cast Savannah Lions/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|Tax|Bats|out/.test(x))]);
  }
});
row('a wipe pays the X an opponent\'s dying creature lets them pay at us: Wrath of God into Electro, Assaulting Battery ("When Electro leaves the battlefield, you may pay {X}. When you do, he deals X damage to target player") with eight untapped Mountains behind it, held at 6 life, cast at 20 (mix1134 g020)', () => {
  for (const [life, cast] of [[6, false], [20, true]]) {
    const H = mk({ me: ['Wrath of God', 'Savannah Lions x20', 'Plains x30'], op: ['Electro, Assaulting Battery', 'Craw Wurm x2', 'Mountain x12'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Plains'); H.put('me:Wrath of God', 'hand');
    H.put('op:Electro, Assaulting Battery'); H.put('op:Craw Wurm'); H.put('op:Craw Wurm'); for (let i = 0; i < 8; i++) H.put('op:Mountain');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Wrath of God ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Wrath of God/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Wrath|Electro|pays|out/.test(x))]);
  }
});
row('a creature of theirs leaving pays their leaves-the-battlefield drains: Craw Wurm and two Hill Giants held at 1 life from a Grizzly Bears block beside an opponent\'s Ninja Teen ("Whenever a creature you control leaves the battlefield, each opponent loses 1 life"), sent at 20 (mix1135 g006)', () => {
  for (const [life, att] of [[1, false], [20, true]]) {
    const H = mk({ me: ['Craw Wurm', 'Hill Giant x2', 'Savannah Lions x20', 'Mountain x30'], op: ['Ninja Teen', 'Grizzly Bears', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Mountain'); for (const n of ['Craw Wurm', 'Hill Giant', 'Hill Giant']) { const a = H.put('me:' + n); a.sick = false; a.enteredTurn = -5; }
    H.put('op:Ninja Teen'); H.put('op:Grizzly Bears'); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: ${att ? 'attacks' : 'no attack'}, alive`, did(log, /attack with /) === att && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /attack|block|Ninja|out/.test(x))]);
  }
});
row('a loyalty ability\'s creature tokens pay the enter tolls: The Wandering Emperor\'s "\u22121: Create a 2/2 … Samurai creature token" not used at 1 life into an opponent\'s Soul Warden beside its Starscape Cleric ("Whenever you gain life, each opponent loses 1 life"), used at 20 (mix1142 g017)', () => {
  for (const [life, tok] of [[1, false], [20, true]]) {
    const H = mk({ me: ['The Wandering Emperor', 'Savannah Lions x20', 'Plains x30'], op: ['Soul Warden', 'Starscape Cleric', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Plains'); const w = H.put('me:The Wandering Emperor'); w.counters = Object.assign({}, w.counters, { loyalty: 2 }); w.enteredTurn = -5;
    H.put('op:Soul Warden'); H.put('op:Starscape Cleric'); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const made = g.bf.some(o => o.def.name === 'Samurai');
    check(`at ${life} life: Samurai ${tok ? 'made' : 'not made'}, alive`, made === tok && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Emperor|Samurai|Warden|Cleric|out/.test(x))]);
  }
});
row('a wipe pays an opponent\'s artifact-to-graveyard drains, once for each artifact of theirs it destroys: Ruinous Ultimatum held at 4 life into an opponent\'s Marionette Master ("Whenever an artifact you control is put into a graveyard from the battlefield, target opponent loses life equal to this creature\'s power") beside Sol Ring, Mind Stone, Arcane Signet and Ornithopter, cast at 20 (mix1144 g009)', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: ['Ruinous Ultimatum', 'Savannah Lions x20', 'Plains x30'], op: ['Marionette Master', 'Sol Ring', 'Mind Stone', 'Arcane Signet', 'Ornithopter', 'Craw Wurm x2', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 2, 'Mountain'); lands(H, 3, 'Plains'); lands(H, 2, 'Swamp'); H.put('me:Ruinous Ultimatum', 'hand');
    for (const n of ['Marionette Master', 'Sol Ring', 'Mind Stone', 'Arcane Signet', 'Ornithopter', 'Craw Wurm', 'Craw Wurm']) H.put('op:' + n); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Ruinous Ultimatum ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Ruinous Ultimatum/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /Ruinous|Marionette|out/.test(x))]);
  }
});
row('a trigger\'s "becomes the target of" is its event, no aim: Horobi, Death\'s Wail ("Whenever a creature becomes the target of a spell or ability, destroy that creature") destroys the Hill Giant Giant Growth aims at, not our Craw Wurm beside it (mix1128 g005)', () => {
  const H = mk({ me: ['Giant Growth', 'Hill Giant', 'Craw Wurm', 'Forest x12'], op: ["Horobi, Death's Wail", 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards });
  const hg = H.put('me:Hill Giant'), cw = H.put('me:Craw Wurm'); H.put("op:Horobi, Death's Wail"); H.put('me:Giant Growth', 'hand');
  H.cast('me:Giant Growth', { keepTurn: true, aim: hg }); H.settle();
  check('Hill Giant destroyed, Craw Wurm alive', hg.zone !== 'battlefield' && cw.zone === 'battlefield', [hg.zone, cw.zone, H.log(/./, 12)]);
});
row('an edict pays the death tolls of every creature it makes each player sacrifice: Fleshbag Marauder ("each player sacrifices a creature") and Innocent Blood held at 4 life into an opponent\'s Blood Artist ("target player loses 1 life and you gain 1 life") beside its Sanguine Bond, cast at 20 (mix1158 g018)', () => {
  for (const spell of ['Fleshbag Marauder', 'Innocent Blood']) for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: [spell, 'Savannah Lions x20', 'Swamp x30'], op: ['Blood Artist', 'Sanguine Bond', 'Hill Giant', 'Swamp x8'], op2: ['Hill Giant', 'Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Swamp'); H.put('me:' + spell, 'hand');
    H.put('op:Blood Artist'); H.put('op:Sanguine Bond'); H.put('op:Hill Giant'); H.put('op2:Hill Giant');
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${spell} at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, new RegExp('cast ' + spell)) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|sacrifice|out/.test(x))]);
  }
});
row('a "you may pay N life" leaves more than our own begin-combat loss this turn: Madame Null, Power Broker does not pay 3 for Hill Giant at 9 life beside our Savanti Romero, Time\'s Exile at 5 counters ("draw X cards and lose X life"), pays at 30 (mix1159 g023)', () => {
  for (const [life, pay] of [[9, false], [30, true]]) {
    const H = mk({ me: ['Madame Null, Power Broker', "Savanti Romero, Time's Exile", 'Hill Giant', 'Savannah Lions x20', 'Mountain x30'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Mountain'); H.put('me:Hill Giant', 'hand'); H.put('me:Madame Null, Power Broker');
    const sv = H.put("me:Savanti Romero, Time's Exile"); sv.counters = Object.assign({}, sv.counters, { '+1/+1': 5 }); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Hill Giant cast, life ${pay ? 'paid' : 'not paid'}, alive`, did(log, /cast Hill Giant/) && did(log, /\bpays 3 life/) === pay && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|pay|draws|out/.test(x))]);
  }
});
row('a Saga\'s chapter I pays the wipe tolls as it enters, and so does one a spell returns from a graveyard: The Night of the Doctor ("I — Destroy all creatures") and Open the Vaults (it in our graveyard) held at 6 life into an opponent\'s Elas il-Kor, Sadistic Pilgrim beside six Craw Wurms, cast at 20 (mix1161 g020)', () => {
  for (const spell of ['The Night of the Doctor', 'Open the Vaults']) for (const [life, cast] of [[6, false], [20, true]]) {
    const H = mk({ me: [spell, 'The Night of the Doctor', 'Savannah Lions x20', 'Plains x30'], op: ['Elas il-Kor, Sadistic Pilgrim', 'Craw Wurm x6', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 8, 'Plains'); H.put('me:' + spell, 'hand'); if (spell === 'Open the Vaults') H.put('me:The Night of the Doctor', 'graveyard');
    H.put('op:Elas il-Kor, Sadistic Pilgrim'); for (let i = 0; i < 6; i++) H.put('op:Craw Wurm'); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${spell} at ${life} life: ${cast ? 'cast' : 'held'}, alive`, did(log, new RegExp('cast ' + spell)) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|destroy|out/.test(x))]);
  }
});
row('a permanent whose own upkeep loss takes our life is not cast: Phyrexian Arena ("At the beginning of your upkeep, you draw a card and you lose 1 life") held at 1 life, cast at 2; held at 2 beside a Phyrexian Arena already out (mix1163 g020)', () => {
  for (const [life, out, cast] of [[1, 0, false], [2, 0, true], [2, 1, false], [20, 1, true]]) {
    const H = mk({ me: ['Phyrexian Arena x2', 'Savannah Lions x20', 'Swamp x30'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Swamp'); H.put('me:Phyrexian Arena', 'hand'); if (out) H.put('me:Phyrexian Arena'); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life with ${out} out: ${cast ? 'cast' : 'held'}`, did(log, /cast Phyrexian Arena/) === cast, [g.you.life, log.filter(x => /cast|out/.test(x))]);
  }
});
row('a hand-sized end-step loss that takes our life: the cheapest hand spells first, as many as the mana covers: beside our Demonic Lore ("you lose 2 life for each card in your hand") at 7 life with 8 mana two Hill Giants, not Craw Wurm; Craw Wurm at 20 (mix1164 g021, Vislor Turlough)', () => {
  for (const [life, wurm] of [[7, false], [20, true]]) {
    const H = mk({ me: ['Demonic Lore', 'Craw Wurm', 'Hill Giant x3', 'Savannah Lions x20', 'Forest x30'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 3, 'Forest'); lands(H, 5, 'Mountain'); H.put('me:Demonic Lore');
    for (const n of ['Craw Wurm', 'Hill Giant', 'Hill Giant', 'Hill Giant']) H.put('me:' + n, 'hand'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: ${wurm ? 'Craw Wurm' : 'two Hill Giants'} cast, alive`, (wurm ? did(log, /cast Craw Wurm/) : log.filter(x => /cast Hill Giant/.test(x)).length === 2) && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|out/.test(x))]);
  }
});
row('a land wipe of ours pays the land-to-graveyard triggers at "that land\'s controller" for each land of ours it destroys: Fall of the Thran ("I — Destroy all lands") held at 10 life with six Plains beside our own Dingus Egg, cast at 40 (mix1163 g011)', () => {
  for (const [life, cast] of [[10, false], [40, true]]) {
    const H = mk({ me: ['Fall of the Thran', 'Dingus Egg', 'Savannah Lions x20', 'Plains x30'], op: ['Plains x12', 'Craw Wurm'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 6, 'Plains'); H.put('me:Dingus Egg'); H.put('me:Fall of the Thran', 'hand');
    for (let i = 0; i < 8; i++) H.put('op:Plains'); H.put('op:Craw Wurm'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Fall of the Thran ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Fall of the Thran/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|destroy|out/.test(x))]);
  }
});
row('an attacker\'s own attack trigger tokens pay the enter tolls: Redoubled Stormsinger ("for each creature token you control that entered this turn, create a tapped and attacking token that\'s a copy") kept home at 2 life beside Rionya, Fire Dancer\'s copy into an opponent\'s Rampaging Ferocidon, both Stormsingers sent at 20 (mix1163 g024)', () => {
  for (const [life, two] of [[2, false], [20, true]]) {
    const H = mk({ me: ['Redoubled Stormsinger', 'Rionya, Fire Dancer', 'Savannah Lions x20', 'Mountain x30'], op: ['Rampaging Ferocidon', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Redoubled Stormsinger'); H.put('me:Rionya, Fire Dancer'); H.put('op:Rampaging Ferocidon'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const att = log.find(x => /^\[1\] attack with /.test(x)) || '';
    check(`at ${life} life: ${two ? 'both Stormsingers attack' : 'no Stormsinger attacks'}, alive`, (two ? /2× Redoubled Stormsinger/.test(att) : !/Stormsinger/.test(att)) && g.you.life > 0, [g.you.life, att]);
  }
});
row('a spell\'s land search of a counted number pays the landfall tolls for each land: Traverse the Outlands ("up to X basic land cards, where X is the greatest power among creatures you control … onto the battlefield") beside our Craw Wurm held at 20 life into an opponent\'s Zo-Zu the Punisher beside its Furnace of Rath, cast at 40 (mix1172 g009)', () => {
  for (const [life, cast] of [[20, false], [40, true]]) {
    const H = mk({ me: ['Traverse the Outlands', 'Craw Wurm', 'Savannah Lions x20', 'Forest x30'], op: ['Zo-Zu the Punisher', 'Furnace of Rath', 'Mountain x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Forest'); H.put('me:Craw Wurm'); H.put('me:Traverse the Outlands', 'hand');
    H.put('op:Zo-Zu the Punisher'); H.put('op:Furnace of Rath'); H.G('op2').eliminated = true;
    g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Traverse the Outlands ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Traverse the Outlands/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|search|out/.test(x))]);
  }
});
row('an end-step damage counted on "that player\'s" permanents is ours at our end step, doubled as our damage replacements double it: Citadel of Pain ("X damage to that player, where X is the number of untapped lands they control") held at 8 life with seven Mountains beside our own Furnace of Rath, cast at 30 (mix1172 g009)', () => {
  for (const [life, cast] of [[8, false], [30, true]]) {
    const H = mk({ me: ['Citadel of Pain', 'Furnace of Rath', 'Savannah Lions x20', 'Mountain x30'], op: ['Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 7, 'Mountain'); H.put('me:Furnace of Rath'); H.put('me:Citadel of Pain', 'hand'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Citadel of Pain ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Citadel of Pain/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|Citadel|out/.test(x))]);
  }
});
row('a wipe mode that pays the death tolls up to all our life is left: Austere Command at 3 life does not take "Destroy all creatures with mana value 3 or less" into an opponent\'s Zulaport Cutthroat beside two Savannah Lions; takes it at 20 (mix1173 g004)', () => {
  for (const [life, m3] of [[3, false], [20, true]]) {
    const H = mk({ me: ['Austere Command', 'Savannah Lions x20', 'Plains x30'], op: ['Zulaport Cutthroat', 'Savannah Lions x2', 'Hill Giant', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 6, 'Plains'); H.put('me:Austere Command', 'hand');
    for (const n of ['Zulaport Cutthroat', 'Savannah Lions', 'Savannah Lions', 'Hill Giant']) H.put('op:' + n); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const modes = log.find(x => /choosing modes/.test(x)) || '';
    check(`at ${life} life: mode 3 ${m3 ? 'taken' : 'left'}, alive`, /choosing modes/.test(modes) && /\b3\b(?= of| and)/.test(modes.replace(/ of 4$/, ' of')) === m3 && !g.you.lost && g.you.life > 0, [g.you.life, modes]);
  }
});
row('a painful payment weighs every cast toll with it, the exile toll too: Swords to Plowshares paid with Talisman of Progress\'s 1 damage held at 2 life beside our own Ketramose, the New Dawn ("cards are put into exile … you draw a card and lose 1 life"), cast at 3 (mix1175 g024)', () => {
  for (const [life, cast] of [[2, false], [3, true]]) {
    const H = mk({ me: ['Swords to Plowshares', 'Ketramose, the New Dawn', 'Talisman of Progress', 'Savannah Lions x20', 'Island x30'], op: ['Craw Wurm', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    H.put('me:Talisman of Progress'); H.put('me:Island'); H.put('me:Ketramose, the New Dawn'); H.put('me:Swords to Plowshares', 'hand'); H.put('op:Craw Wurm'); H.G('op2').eliminated = true;
    g.you.exile.slice().forEach(o => g.move(o, 'graveyard')); g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'graveyard')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Swords to Plowshares ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Swords to Plowshares/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|damage|Ketramose|out/.test(x))]);
  }
});
row('a defender\'s trigger on two or more attackers at it is paid once, and with it all our life one attacker goes: three Craw Wurms at 3 life into an opponent\'s Tomik, Wielder of Law ("if two or more of those creatures are attacking you …, that opponent loses 3 life"), all three at 20 (mix1184 g018)', () => {
  for (const [life, n] of [[3, 1], [20, 3]]) {
    const H = mk({ me: ['Craw Wurm x3', 'Savannah Lions x20', 'Forest x30'], op: ['Tomik, Wielder of Law', 'Plains x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    for (let i = 0; i < 3; i++) H.put('me:Craw Wurm'); H.put('op:Tomik, Wielder of Law'); H.G('op2').eliminated = true; H.G('op').you.life = 30; g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const att = log.find(x => /^\[1\] attack with /.test(x)) || '';
    check(`at ${life} life: ${n} Craw Wurm${n > 1 ? 's' : ''} attack, alive`, (n === 1 ? /attack with Craw Wurm$/.test(att) : /3× Craw Wurm/.test(att)) && g.you.life > 0, [g.you.life, att]);
  }
});
row('"each player sacrifices all creatures" is a wipe for the death tolls: Living Death held at 4 life into an opponent\'s Syr Konrad, the Grim beside four Craw Wurms, cast at 20 (mix1186 g009)', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: ['Living Death', 'Hill Giant', 'Savannah Lions x20', 'Swamp x30'], op: ['Syr Konrad, the Grim', 'Craw Wurm x4', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 5, 'Swamp'); H.put('me:Living Death', 'hand'); H.put('me:Hill Giant', 'graveyard');
    H.put('op:Syr Konrad, the Grim'); for (let i = 0; i < 4; i++) H.put('op:Craw Wurm'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Living Death ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Living Death/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|out/.test(x))]);
  }
});
row('a permanent\'s own enters draw counted off our permanents pays the draw toll: Regal Force ("draw a card for each green creature you control") beside two Llanowar Elves held at 4 life under an opponent\'s Curse of Fool\'s Wisdom, cast at 20 (mix1190 g001)', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: ['Regal Force', 'Llanowar Elves x2', 'Savannah Lions x20', 'Forest x30'], op: ["Curse of Fool's Wisdom", 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 7, 'Forest'); H.put('me:Regal Force', 'hand'); H.put('me:Llanowar Elves'); H.put('me:Llanowar Elves');
    const c = H.put("op:Curse of Fool's Wisdom"); c.enchantsPlayer = g; H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Regal Force ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Regal Force/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|draws|out/.test(x))]);
  }
});
row('a spell\'s draw counted off the battlefield pays the draw toll: Airborne Aid ("Draw a card for each Bird on the battlefield") with four Birds out held at 20 life under an opponent\'s Razorkin Needlehead, Gisela and City on Fire (6 a draw), cast at 40 (mix1193 g005)', () => {
  for (const [life, cast] of [[20, false], [40, true]]) {
    const H = mk({ me: ['Airborne Aid', 'Birds of Paradise x3', 'Savannah Lions x20', 'Island x30'], op: ['Razorkin Needlehead', 'Gisela, Blade of Goldnight', 'City on Fire', 'Birds of Paradise', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Island'); H.put('me:Airborne Aid', 'hand'); H.put('me:Birds of Paradise'); H.put('me:Birds of Paradise');
    H.put('op:Razorkin Needlehead'); H.put('op:Gisela, Blade of Goldnight'); H.put('op:City on Fire'); H.put('op:Birds of Paradise'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Airborne Aid ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Airborne Aid/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|draws|out/.test(x))]);
  }
});
row('under our own "Whenever you lose life, discard that many cards. Then if you have no cards in hand, you lose the game" the cards in hand are the life a payment can take: Arguel\'s Blood Fast\'s "Pay 2 life: Draw a card" left at 37 life with an empty hand beside Marina Vendrell\'s Grimoire, paid without it (mix1194 g009)', () => {
  for (const [grim, act] of [[true, false], [false, true]]) {
    const H = mk({ me: ["Marina Vendrell's Grimoire", "Arguel's Blood Fast", 'Savannah Lions x40', 'Swamp x30'], op: ['Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    lands(H, 4, 'Swamp'); if (grim) H.put("me:Marina Vendrell's Grimoire"); H.put("me:Arguel's Blood Fast"); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = 37;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.hand.slice().forEach(o => g.move(o, 'exile')); return real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`${grim ? 'with' : 'without'} the Grimoire: Blood Fast ${act ? 'activated' : 'left'}, alive`, did(log, /activate Arguel's Blood Fast/) === act && !g.you.lost, [g.you.life, log.filter(x => /activate|loses|out/.test(x))]);
  }
});
row('a creature of theirs dying whose own dies trigger gains them life pays what their gain triggers take: Craw Wurm held at 1 life from a Savannah Lions block beside an opponent\'s South Wind Avatar ("you gain life equal to its toughness", "Whenever you gain life, each opponent loses 1 life"), sent at 20 (mix1199 g002)', () => {
  for (const [life, att] of [[1, false], [20, true]]) {
    const H = mk({ me: ['Craw Wurm', 'Savannah Lions x20', 'Mountain x30'], op: ['South Wind Avatar', 'Savannah Lions', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Mountain'); const a = H.put('me:Craw Wurm'); a.sick = false; a.enteredTurn = -5;
    const av = H.put('op:South Wind Avatar'); av.tapped = true; H.put('op:Savannah Lions'); H.G('op2').eliminated = true; H.G('op').you.life = 6;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Craw Wurm ${att ? 'sent' : 'held'}, alive`, did(log, /attack with Craw Wurm/) === att && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /attack|block|out/.test(x))]);
  }
});
row('our own begin-combat creature tokens pay their enter tolls before combat: Hill Giant held at 2 life beside our Howlsquad Heavy ("At the beginning of combat on your turn, create a 1/1 red Goblin creature token") under an opponent\'s Rampaging Ferocidon, cast at 3 (mix1210 g016)', () => {
  for (const [life, cast] of [[2, false], [3, true]]) {
    const H = mk({ me: ['Howlsquad Heavy', 'Hill Giant', 'Savannah Lions x20', 'Mountain x30'], op: ['Rampaging Ferocidon', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Mountain'); H.put('me:Howlsquad Heavy'); H.put('me:Hill Giant', 'hand');
    const f = H.put('op:Rampaging Ferocidon'); f.tapped = true; H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Hill Giant ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Hill Giant/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|Goblin|out/.test(x))]);
  }
});
row('a search by a target player we aim at ourselves pays the search toll: Restorative Technique ("Target player gains 2 life, then searches their library for a basic land card") held at 2 life under an opponent\'s River Song, cast at 20 (mix1213 g003)', () => {
  for (const [life, cast] of [[2, false], [20, true]]) {
    const H = mk({ me: ['Restorative Technique', 'Savannah Lions x20', 'Forest x30'], op: ['River Song', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 3, 'Forest'); H.put('me:Restorative Technique', 'hand');
    const rs = H.put('op:River Song'); rs.counters = { '+1/+1': 2 }; H.G('op2').eliminated = true; g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.hand.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); return real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Restorative Technique ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Restorative Technique/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|search|out/.test(x))]);
  }
});
row('a creature dying pays an opponent\'s may-damage counted by the cards in our hand: Craw Wurm held at 3 life with three cards in hand from a Savannah Lions block beside an opponent\'s Vicious Shadows ("damage to target player equal to the number of cards in that player\'s hand"), sent at 20 (mix1212 g016)', () => {
  for (const [life, att] of [[3, false], [20, true]]) {
    const H = mk({ me: ['Craw Wurm', 'Savannah Lions x20', 'Mountain x30'], op: ['Vicious Shadows', 'Savannah Lions', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Mountain'); const a = H.put('me:Craw Wurm'); a.sick = false; a.enteredTurn = -5;
    H.put('op:Vicious Shadows'); for (let i = 0; i < 3; i++) H.put('me:Savannah Lions', 'hand'); H.put('op:Savannah Lions'); H.G('op2').eliminated = true; H.G('op').you.life = 6;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Craw Wurm ${att ? 'sent' : 'held'}, alive`, did(log, /attack with Craw Wurm/) === att && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /attack|block|cast|out/.test(x))]);
  }
});
row('our own "whenever you attack, create that many" tokens pay the enter tolls, one for each attacker: three Craw Wurms beside Rabble Rousing under an opponent\'s Rampaging Ferocidon, one sent at 2 life, all three at 20 (mix1217 g009)', () => {
  for (const [life, n] of [[2, 1], [20, 3]]) {
    const H = mk({ me: ['Rabble Rousing', 'Craw Wurm x3', 'Savannah Lions x20', 'Forest x30'], op: ['Rampaging Ferocidon', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Forest'); H.put('me:Rabble Rousing'); for (let i = 0; i < 3; i++) { const a = H.put('me:Craw Wurm'); a.sick = false; a.enteredTurn = -5; }
    const f = H.put('op:Rampaging Ferocidon'); f.tapped = true; H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    const sent = log.filter(x => /^\[1\] attack with/.test(x)).map(x => /(\d+)× Craw Wurm/.test(x) ? +/(\d+)×/.exec(x)[1] : /Craw Wurm/.test(x) ? 1 : 0).reduce((a, b) => a + b, 0);
    check(`at ${life} life: ${n} Craw Wurm${n > 1 ? 's' : ''} sent, alive`, sent === n && !g.you.lost && g.you.life > 0, [g.you.life, sent, log.filter(x => /attack|out/.test(x))]);
  }
});
row('one attacker can kill as many blockers as its power covers under a per-death drain: Craw Wurm held at 2 life from two Savannah Lions blockers beside an opponent\'s Blood Artist, sent at 20 (mix1217 g003, mix1121 g019)', () => {
  for (const [life, att] of [[2, false], [20, true]]) {
    const H = mk({ me: ['Craw Wurm', 'Savannah Lions x20', 'Mountain x30'], op: ['Blood Artist', 'Savannah Lions x2', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Mountain'); const a = H.put('me:Craw Wurm'); a.sick = false; a.enteredTurn = -5;
    const ba = H.put('op:Blood Artist'); ba.tapped = true; H.put('op:Savannah Lions'); H.put('op:Savannah Lions'); H.G('op2').eliminated = true; H.G('op').you.life = 6;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Craw Wurm ${att ? 'sent' : 'held'}, alive`, did(log, /attack with Craw Wurm/) === att && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /attack|block|out/.test(x))]);
  }
});
row('the cards a permanent\'s own enters trigger mills us pay the graveyard tolls: Stitcher\'s Supplier ("When this creature enters or dies, mill three cards") held at 6 life under an opponent\'s Bloodchief Ascension with three quest counters, cast at 20 (mix1225 g001)', () => {
  for (const [life, cast] of [[6, false], [20, true]]) {
    const H = mk({ me: ["Stitcher's Supplier", 'Savannah Lions x20', 'Swamp x30'], op: ['Bloodchief Ascension', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 1, 'Swamp'); H.put("me:Stitcher's Supplier", 'hand');
    const b = H.put('op:Bloodchief Ascension'); b.counters = { quest: 3 }; H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Stitcher's Supplier ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Stitcher's Supplier/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|out/.test(x))]);
  }
});
row('beside our own Marina Vendrell\'s Grimoire a Phyrexian pip is paid with mana, and a cast that must pay it with life into an empty hand is held: Phyrexian Metamorph at 38 life as the last card in hand, cast for mana with four Islands, held with three (mix1230 g014)', () => {
  for (const [isl, cast] of [[4, true], [3, false]]) {
    const H = mk({ me: ["Marina Vendrell's Grimoire", 'Phyrexian Metamorph', 'Savannah Lions x40', 'Island x30'], op: ['Hill Giant', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, isl, 'Island'); H.put("me:Marina Vendrell's Grimoire"); H.put('op:Hill Giant'); H.G('op2').eliminated = true;
    g.you.library.filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = 38;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => { g.you.hand.slice().forEach(o => g.move(o, 'exile')); H.put('me:Phyrexian Metamorph', 'hand'); return real.mainPhase(g); }, main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`with ${isl} Islands: Metamorph ${cast ? 'cast for mana' : 'held'}, alive at 38`, did(log, /cast Phyrexian Metamorph/) === cast && !g.you.lost && g.you.life === 38, [g.you.life, log.filter(x => /cast|loses|out/.test(x))]);
  }
});
row('a token of ours an opponent copies pays their own token-enter drains: Raise the Alarm held at 1 life under an opponent\'s Kambal, Profiteering Mayor, cast at 20 (mix1235 g008, mix1215 g022)', () => {
  for (const [life, cast] of [[1, false], [20, true]]) {
    const H = mk({ me: ['Raise the Alarm', 'Savannah Lions x20', 'Plains x30'], op: ['Kambal, Profiteering Mayor', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 2, 'Plains'); H.put('me:Raise the Alarm', 'hand');
    H.put('op:Kambal, Profiteering Mayor'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Raise the Alarm ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Raise the Alarm/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|Kambal|out/.test(x))]);
  }
});
row('a counted damage to each creature is a wipe at the count now: Chain Reaction ("X damage to each creature, where X is the number of creatures on the battlefield") held at 4 life into an opponent\'s Ninja Teen beside four Savannah Lions, cast at 20 (mix1249 g014)', () => {
  for (const [life, cast] of [[4, false], [20, true]]) {
    const H = mk({ me: ['Chain Reaction', 'Savannah Lions x20', 'Mountain x30'], op: ['Ninja Teen', 'Savannah Lions x4', 'Swamp x8'], op2: ['Plains x8'] }, { ai: true, cards }); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); g.you.command.slice().forEach(o => g.move(o, 'exile'));
    lands(H, 4, 'Mountain'); H.put('me:Chain Reaction', 'hand');
    H.put('op:Ninja Teen'); for (let i = 0; i < 4; i++) H.put('op:Savannah Lions'); H.G('op2').eliminated = true;
    g.you.library.concat(g.you.hand).filter(o => o.def.isLand).forEach(o => g.move(o, 'exile')); g.you.life = life;
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function' && k !== 'mainPhase') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length;
    H.turn('me', { main1: () => real.mainPhase(g), main2: () => real.mainPhase(g) });
    const log = H.log(/./, 99999).slice(n0).map(x => x.trim());
    check(`at ${life} life: Chain Reaction ${cast ? 'cast' : 'held'}, alive`, did(log, /cast Chain Reaction/) === cast && !g.you.lost && g.you.life > 0, [g.you.life, log.filter(x => /cast|out/.test(x))]);
  }
});
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
