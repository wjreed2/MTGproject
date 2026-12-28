#!/usr/bin/env node
'use strict';
// Real public Commander decks (Archidekt, 24 Dec 2026) played at four-player tables (twin batches a203/a205): what their logs
// showed the engine misread or the AI misplay. Each row sets a board on the three-seat table of scripts/sim-seat-harness.js and
// checks the outcome the rules give. Card rows + IR: scripts/fixtures/parts/twin-a2-cards.json.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const { makePilot } = require('../engine2/sim/pilot');
const cards = require(path.join(__dirname, 'fixtures/parts/twin-a2-cards.json')).cards.filter(c => c && c.row);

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

console.log('An evasion rider ("can\'t be blocked except by ...") on our own creatures is part of a pump (a203 game 15)');
row('Agility Bobblehead', () => {
  for (const withCreature of [false, true]) {
    const { H, log } = turn(['Agility Bobblehead', 'Grizzly Bears', 'Island x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Island', 4); H.put('me:Agility Bobblehead'); if (withCreature) { const b = H.put('me:Grizzly Bears'); if (b) b.sick = true; } });
    const act = log.some(s => /activate Agility Bobblehead: \{3\}/.test(s));
    check(`creature ${withCreature}: ${withCreature ? 'activated for the sick Bears' : 'not activated with no creature'}`, act === withCreature, log.filter(s => /Bobblehead|attack/.test(s)));
    check(`creature ${withCreature}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"For each Aura and Equipment you control, you may attach it to a creature you control" with no creature (a203 game 33)');
row('Inventory Management', () => {
  for (const withCreature of [false, true]) {
    const H = table(['Inventory Management', "Commander's Plate", 'Grizzly Bears', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library')); puts(H, 'me', 'Plains', 2); H.put("me:Commander's Plate"); if (withCreature) H.put('me:Grizzly Bears');
    const im = H.put('me:Inventory Management', 'hand'); const pr = makePilot().priority(g, im);
    check(`creature ${withCreature}: ${withCreature ? 'worth casting' : 'nothing to attach to: not worth casting'}`, withCreature ? pr > 0 : pr <= 0, pr);
  }
});

console.log('"… each creature target player controls" aimed at the opponent with creatures, not the lowest-life one with none (a205 game 10)');
row('Contagion Engine', () => {
  const H = table(['Contagion Engine', 'Grizzly Bears', 'Swamp x20'], ['Plains x8'], ['Savannah Lions', 'Hill Giant', 'Plains x8']);
  H.put('op2:Savannah Lions'); H.put('op2:Hill Giant'); H.put('me:Grizzly Bears'); H.G('op').you.life = 20;
  H.cast('me:Contagion Engine');
  const cn = s => H.G(s).bf.filter(o => H.G(s).isCreature(o)).map(o => (o.counters || {})['-1/-1'] || 0);
  check('the -1/-1 counters on op2\'s creatures (Lions dead, Giant 2/2), none on ours', !H.bf('op2').includes('Savannah Lions') && cn('op2').join() === '1' && cn('me').join() === '0', [H.bf('op2'), cn('op2'), cn('me')]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A required target of an enters-trigger\'s destroy with only our own permanent to take (603.3d; a205 game 2)');
row('Viridian Corrupter', () => {
  { const H = table(['Viridian Corrupter', 'Sol Ring', 'Forest x20']); H.put('me:Sol Ring'); H.cast('me:Viridian Corrupter');
    check('only our Sol Ring: the trigger destroys it', !H.bf('me').includes('Sol Ring') && H.z('me', 'graveyard').includes('Sol Ring'), [H.bf('me'), H.log(/Corrupter|Sol Ring/, 5)]);
    check('no gap', H.skips().length === 0, H.skips()); }
  for (const opArt of [false, true]) {
    const H = table(['Viridian Corrupter', 'Sol Ring', 'Forest x20'], ['Sol Ring', 'Plains x8']); const g = H.G('me');
    H.put('me:Sol Ring'); if (opArt) H.put('op:Sol Ring'); const v = H.put('me:Viridian Corrupter', 'hand'); const pr = makePilot().priority(g, v);
    check(`op's artifact ${opArt}: ${opArt ? 'worth casting' : 'not cast to destroy our own Sol Ring'}`, opArt ? pr > 0 : pr <= 0, pr);
  }
});

console.log('A steal and a removal of ours on the stack together aim at different creatures (a205 game 7)');
row('Coercive Recruiter + Hostage Taker', () => {
  const H = table(['Hostage Taker', 'Coercive Recruiter', 'Island x20'], ['Craw Wurm', 'Hill Giant', 'Plains x8']);
  H.put('me:Coercive Recruiter'); H.put('op:Craw Wurm'); H.put('op:Hill Giant');
  H.cast('me:Hostage Taker');
  const fiz = H.log(/fizzles|no legal target/, 20);
  check('both triggers do something: one creature exiled, the other stolen', fiz.length === 0 && H.bf('op').length === 0 && H.z('op', 'exile').length === 1, [fiz, H.bf('op'), H.bf('me'), H.z('op', 'exile')]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"you may pay that much life. If you do, draw that many cards": an offer, not a loss; no draw the library can\'t give (a203 game 29)');
row('Niv-Mizzet, Ghost Counsel', () => {
  for (const lib of [2, 20]) {
    const H = table(['Niv-Mizzet, Ghost Counsel', 'Revitalize', 'Plains x30']); const g = H.G('me');
    H.put('me:Niv-Mizzet, Ghost Counsel'); puts(H, 'me', 'Plains', 4);
    while (g.you.library.length > lib) g.move(g.you.library[0], 'exile');
    const l0 = g.you.life, h0 = g.you.hand.length;
    H.cast('me:Revitalize');
    if (lib === 2) check('2 cards left: declined (3 life kept, no deck-out)', !g.over && g.you.life === l0 + 3 && g.you.hand.length === h0 + 1, [g.over, g.you.life - l0, g.you.hand.length - h0, H.log(/Niv|pays|draw/, 6)]);
    else check('20 cards left at 40 life: pays 3, draws 3', g.you.life === l0 && g.you.hand.length === h0 + 4, [g.you.life - l0, g.you.hand.length - h0, H.log(/Niv|pays|draw/, 6)]);
    check(`library ${lib}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('A proliferate with nothing the pilot would give a counter to is worth no activation (a205 game 2)');
row('Viral Drake', () => {
  for (const poison of [0, 1]) {
    const { H, log } = turn(['Viral Drake', 'Island x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Island', 4); H.put('me:Viral Drake'); { const d = g.bf.find(o => o.def.name === 'Viral Drake'); d.tapped = true; d.counters = { stun: 1 }; } if (poison) H.G('op').you.poison = poison; });
    const act = log.some(s => /activate Viral Drake: \{3\}\{U\}: Proliferate/.test(s));
    check(`op poison ${poison}: ${poison ? 'proliferated' : 'not activated with nothing to proliferate'}`, act === !!poison, log.filter(s => /Viral|prolif/i.test(s)));
    check(`op poison ${poison}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"noncreature land you control" passes over a land that is a creature now (earthbent; a209 game 22)');
row('Nissa, Who Shakes the World', () => {
  const H = table(['Nissa, Who Shakes the World', 'Earth Rumble', 'Forest x20']); const g = H.G('me');
  puts(H, 'me', 'Forest', 4); H.cast('me:Earth Rumble');
  const bent = g.bf.find(o => o.def.name === 'Forest' && g.isCreature(o));
  H.put('me:Nissa, Who Shakes the World'); H.activate('me:Nissa, Who Shakes the World', 0, { loyalty: true });
  const got = g.bf.filter(o => o.def.name === 'Forest' && o !== bent && ((o.counters || {})['+1/+1'] || 0) === 3);
  check('the counters go on a noncreature Forest, not the earthbent one', !!bent && (bent.counters || {})['+1/+1'] === 2 && got.length === 1, [bent && bent.counters, g.bf.filter(o => o.def.name === 'Forest').map(o => o.counters)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('A creature that exiles itself as any spell is cast is no target for a removal spell (Norin the Wary; a209 game 21)');
row('Norin the Wary', () => {
  for (const other of [false, true]) {
    const H = table(['Path to Exile', 'Plains x20'], ['Norin the Wary', 'Plains x8'], ['Grizzly Bears', 'Plains x8']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    { const nn = H.put('op:Norin the Wary'); nn.isCommander = true; } if (other) H.put('op2:Grizzly Bears'); puts(H, 'me', 'Plains', 2); H.put('me:Path to Exile', 'hand');
    const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
    const n0 = H.log(/./, 99999).length; H.turn('op', {});
    const log = H.log(/./, 99999).slice(n0).map(s => s.trim());
    check(`Bears ${other}: ${other ? 'Path exiles the Bears' : 'Path held'}`, !log.some(s => /fizzles|targeting op's Norin/.test(s)) && (other ? !H.bf('op2').includes('Grizzly Bears') : g.you.hand.some(o => o.def.name === 'Path to Exile')), log.filter(s => /Path|Norin|exile/i.test(s)));
    check(`Bears ${other}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"Target permanent becomes an artifact in addition to its other types" by itself is worth no activation (a209 game 19)');
row('Liquimetal Coating', () => {
  const { H, log } = turn(['Liquimetal Coating', "Smuggler's Copter", 'Swamp x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Swamp', 3); H.put('me:Liquimetal Coating'); H.put("me:Smuggler's Copter"); });
  check('not activated', !log.some(s => /activate Liquimetal Coating/.test(s)), log.filter(s => /Liquimetal|is now/.test(s)));
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Put your commander into your hand from the command zone" with no commander there is worth nothing (Road of Return; a209 game 26)');
row('Road of Return', () => {
  for (const k of ['none', 'command', 'graveyard']) {
    const H = table(['Road of Return', 'Grizzly Bears', 'Hill Giant', 'Plains x20']); const g = H.G('me');
    g.you.hand.slice().forEach(o => g.move(o, 'library'));
    if (k !== 'command') g.you.command.slice().forEach(o => g.move(o, 'exile'));
    if (k === 'graveyard') H.put('me:Hill Giant', 'graveyard');
    puts(H, 'me', 'Plains', 4); const r = H.put('me:Road of Return', 'hand'); const pr = makePilot().priority(g, r);
    check(`${k}: ${k === 'none' ? 'not worth casting' : 'worth casting'}`, k === 'none' ? pr <= 0 : pr > 0, pr);
    if (k === 'graveyard') { H.cast('me:Road of Return'); check('graveyard: Hill Giant returned to hand', g.you.hand.some(o => o.def.name === 'Hill Giant'), H.log(/Road|Giant|mode/, 5)); }
    check(`${k}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('The AI\'s miracle cast of an X spell keeps its X cap; "mill twice X cards" counts two per X (The Master of Keys; a213 game 2)');
row('The Master of Keys', () => {
  const H = table(['The Master of Keys', 'Aminatou, Veil Piercer', 'Plains x20', 'Island x20', 'Swamp x20']); const g = H.G('me');
  g.you.hand.slice().forEach(o => g.move(o, 'library'));
  const real = makePilot(); for (const k of Object.keys(real)) if (typeof real[k] === 'function') g.pilot[k] = real[k];
  H.put('me:Aminatou, Veil Piercer'); for (let i = 0; i < 7; i++) { H.put('me:Plains'); H.put('me:Island'); H.put('me:Swamp'); }
  while (g.you.library.length > 24) g.move(g.you.library.find(o => o.def.name !== 'The Master of Keys'), 'exile');
  const m = g.you.library.find(o => o.def.name === 'The Master of Keys'); g.you.library.splice(g.you.library.indexOf(m), 1); g.you.library.unshift(m);
  g.you.drawnThisTurn = 0; g.draw(1); H.settle();
  check('miracled for X=6 with 23 cards left: ten kept after milling 12', g.bf.some(o => o === m) && (m.counters || {})['+1/+1'] === 6 && g.you.library.length === 11 && !g.over, [m.zone, m.counters, g.you.library.length, H.log(/Master|miracle/, 4)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log('"Copy the exiled card" with nothing exiled with it is worth no activation (Isochron Scepter; a209 game 4)');
row('Isochron Scepter', () => {
  for (const imp of [false, true]) {
    const { H, log } = turn(['Isochron Scepter', 'Opt', 'Island x20'], ['Plains x8'], (H, g) => { puts(H, 'me', 'Island', 4); if (imp) { H.put('me:Opt', 'hand'); H.cast('me:Isochron Scepter'); } else H.put('me:Isochron Scepter'); });
    const act = log.some(s => /activate Isochron Scepter/.test(s)), cast = log.some(s => /casts a copy of Opt/.test(s));
    check(`imprinted ${imp}: ${imp ? 'activated, the copy of Opt cast' : 'not activated'}`, imp ? act && cast : !act, log.filter(s => /Isochron|copy/.test(s)));
    check(`imprinted ${imp}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('"Put a creature card from your hand onto the battlefield" with no such card in hand is worth no activation (a213 game 6)');
row('Sneak Attack', () => {
  for (const withCr of [false, true]) {
    const { H, log } = turn(['Sneak Attack', 'Hill Giant', 'Mountain x20'], ['Plains x8'], (H) => { puts(H, 'me', 'Mountain', 2); H.put('me:Sneak Attack'); if (withCr) H.put('me:Hill Giant', 'hand'); });
    const act = log.some(s => /activate Sneak Attack/.test(s));
    check(`Sneak Attack, Giant in hand ${withCr}: ${withCr ? 'activated' : 'not activated'}`, act === withCr, log.filter(s => /Sneak|Giant/.test(s)));
    check(`Sneak Attack ${withCr}: no gap`, H.skips().length === 0, H.skips());
  }
});

console.log('A cumulative upkeep whose refusal exiles our whole library is paid while the library covers it (Thought Lash; a213 game 27)');
row('Thought Lash', () => {
  const H = table(['Thought Lash', 'Island x20']); const g = H.G('me');
  const t = H.put('me:Thought Lash'); t.counters = { age: 3 };
  const l0 = g.you.library.length; H.turn('me', {});
  check('four age counters: the top 4 exiled, Thought Lash kept, not decked', !g.over && t.zone === 'battlefield' && (t.counters || {}).age === 4 && g.you.library.length === l0 - 5, [g.over, t.zone, t.counters, l0, g.you.library.length, H.log(/Thought|cumulative/, 4)]);
  check('no gap', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
