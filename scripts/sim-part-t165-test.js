#!/usr/bin/env node
'use strict';
// T165: house-deck and owner-deck cards the card lock held as "never saw this work" (the sparring games rarely reach the
// line), played by name at three seats (me, op, op2: each seat the caster once), plus the silent faults found while playing them.
// Rows: scripts/fixtures/parts/t165-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t165-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Luminarch Ascension', 'Akroan Crusader', 'Phalanx Leader', 'Psychotic Fury', 'Reya Dawnbringer', 'Kaalia of the Vast', 'Mana Drain', 'Emeria Shepherd',
  'Moment of Valor', 'Reroute Systems', 'Amy Rose', 'Goro-Goro, Disciple of Ryusei', 'Knuckles the Echidna', 'Phelia, Exuberant Shepherd', 'Salvation Swan',
  'Bonesplitter', 'Hill Giant', 'Raging Goblin', 'Serra Angel', 'Wind Drake', 'Lord of the Pit', 'Shivan Dragon', 'Giant Growth', 'Divination', 'Ornithopter x30', 'Sol Ring',
  'Lightning Bolt', 'Forest', 'Plains x4', 'Grizzly Bears x2'];
const upkeep = (H, a) => { const g = H.G(a); H.t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); H.settle(); g.phase = 'main1'; };
// an activation on my own turn at a combat step (priority hook)
const ownResp = (H, a, name, k, step) => { let used = false; H.resp[a] = (gg) => { if (used || gg.table.step !== step) return null; const ob = H.ref(a + ':' + name).o; const rec = ob.def.activated[k]; for (const m of 'RRRRRCC') gg.you.pool.push(m); const info = gg.activatable(ob, rec); if (!info) { H.asked.push('not activatable'); gg.you.pool.length = 0; return null; } used = true; return { obj: ob, rec, info, ability: true }; }; };
const landfall = (H, a, land) => { H.put(a + ':Serra Angel', 'graveyard'); const g = H.G(a); const p = H.put(a + ':' + land, 'hand'); H.put(a + ':Emeria Shepherd'); H.t.active = g; g.playLand(p); H.settle(); return H.bf(a) + ' hand ' + H.z(a, 'hand') + ' gy ' + H.z(a, 'graveyard'); };
const ROWS = [
  // Akroan Crusader: "Heroic — Whenever you cast a spell that targets this creature, create a 1/1 red Soldier creature token with haste."
  ['Akroan Crusader: my spell on it makes a Soldier', (H, a) => { const c = H.put(a + ':Akroan Crusader'); H.cast(a + ':Giant Growth', { aim: c }); return H.bf(a) + ' ' + H.pt(a + ':Akroan Crusader'); }, 'Akroan Crusader,Soldier 4/4'],
  // Phalanx Leader: "Heroic — ... put a +1/+1 counter on each creature you control."
  ['Phalanx Leader: my spell on it, a counter on each of my creatures, not the opponent\'s', (H, a, d) => { const c = H.put(a + ':Phalanx Leader'); H.put(a + ':Hill Giant'); H.put(d + ':Wind Drake'); H.cast(a + ':Giant Growth', { aim: c }); return H.pt(a + ':Phalanx Leader') + ' ' + H.pt(a + ':Hill Giant') + ' ' + H.pt(d + ':Wind Drake'); }, '5/5 4/4 2/2'],
  // Psychotic Fury: "Target multicolored creature gains double strike until end of turn. Draw a card."
  ['Psychotic Fury: Kaalia (multicolored) strikes twice, a card drawn', (H, a, d) => { const k = H.put(a + ':Kaalia of the Vast'); const before = H.G(a).you.hand.length; H.cast(a + ':Psychotic Fury', { aim: k }); const drew = H.G(a).you.hand.length - before; H.turn(a, { attack: [[a + ':Kaalia of the Vast', d]] }); return 'drew ' + drew + ' opp lost ' + (40 - H.G(d).you.life); }, 'drew 1 opp lost 4'],
  ['Psychotic Fury: no legal target with only monocolored creatures', (H, a, d) => { H.put(a + ':Hill Giant'); H.put(d + ':Grizzly Bears'); const g = H.G(a), f = H.put(a + ':Psychotic Fury', 'hand'); return 'targets ' + g.targetsAvailable(f.def.statics[0].a.effects, f); }, 'targets false'],
  // Reya Dawnbringer: "At the beginning of your upkeep, you may return target creature card from your graveyard to the battlefield."
  ['Reya Dawnbringer: upkeep returns a creature card', (H, a) => { H.put(a + ':Reya Dawnbringer'); H.put(a + ':Serra Angel', 'graveyard'); upkeep(H, a); return H.bf(a) + ' gy ' + H.z(a, 'graveyard'); }, 'Reya Dawnbringer,Serra Angel gy '],
  // Luminarch Ascension: "At the beginning of each opponent's end step, if you didn't lose life this turn, you may put a quest counter on this enchantment. {1}{W}: Create a 4/4 white Angel ... Activate only if this enchantment has four or more quest counters on it."
  ['Luminarch Ascension: a quest counter at the end of an opponent\'s turn', (H, a, d) => { const l = H.put(a + ':Luminarch Ascension'); H.turn(d, {}); return JSON.stringify(l.counters); }, '{"quest":1}'],
  ['Luminarch Ascension: none in a turn its Giant hit me; none at my own end step', (H, a, d) => { const l = H.put(a + ':Luminarch Ascension'); H.put(d + ':Hill Giant'); H.turn(d, { attack: [[d + ':Hill Giant', a]] }); const r = JSON.stringify(l.counters); H.turn(a, {}); return r + ' ' + JSON.stringify(l.counters) + ' life ' + H.G(a).you.life; }, 'null null life 37'],
  ['Luminarch Ascension: four counters make an Angel, three cannot', (H, a) => { const l = H.put(a + ':Luminarch Ascension'); l.counters = { quest: 3 }; const r3 = H.activate(a + ':Luminarch Ascension', 0, { pool: ['W', 'C'] }); l.counters = { quest: 4 }; const r4 = H.activate(a + ':Luminarch Ascension', 0, { pool: ['W', 'C'] }); return r3 + ' ' + r4 + ' ' + H.bf(a); }, 'null true Luminarch Ascension,Angel'],
  // Kaalia of the Vast: "Whenever Kaalia attacks an opponent, you may put an Angel, Demon, or Dragon creature card from your hand onto the battlefield tapped and attacking that opponent."
  // Fixed on the way: "tapped and attacking" from hand put it in play tapped but never attacking (read/play_from_zone.js rd.attacking, effects.js putOf).
  ['Kaalia of the Vast: the Demon comes in attacking the same opponent (2 + 7)', (H, a, d) => { H.put(a + ':Kaalia of the Vast'); H.put(a + ':Lord of the Pit', 'hand'); H.put(a + ':Shivan Dragon', 'hand'); H.turn(a, { attack: [[a + ':Kaalia of the Vast', d]] }); return H.bf(a) + ' opp lost ' + (40 - H.G(d).you.life) + ' other lost ' + (40 - H.G(N3[a]).you.life); }, 'Kaalia of the Vast(T),Lord of the Pit(T) opp lost 9 other lost 0'],
  ['Kaalia of the Vast: a Giant stays in hand', (H, a, d) => { H.put(a + ':Kaalia of the Vast'); H.put(a + ':Hill Giant', 'hand'); H.turn(a, { attack: [[a + ':Kaalia of the Vast', d]] }); return H.bf(a) + ' opp lost ' + (40 - H.G(d).you.life); }, 'Kaalia of the Vast(T) opp lost 2'],
  // Mana Drain: "Counter target spell. At the beginning of your next main phase, add an amount of {C} equal to that spell's mana value."
  ['Mana Drain: counters a five-drop, five {C} at my next main phase', (H, a, d) => { let used = false; H.put(a + ':Mana Drain', 'hand'); H.resp[a] = (gg, v) => { if (used || !v.top || v.top.g === gg) return null; const ob = H.find(a + ':Mana Drain', ['hand']); gg.you.pool.push('U', 'U'); const info = gg.castable(ob, 'hand'); if (!info) return null; used = true; return { obj: ob, info }; }; H.cast(d + ':Serra Angel'); H.resp[a] = null; let pool; H.turn(a, { main1: () => { pool = H.G(a).you.pool.join(''); } }); return H.bf(d) + ' gy ' + H.z(d, 'graveyard') + ' pool ' + pool; }, ' gy Serra Angel pool CCCCC'],
  // Emeria Shepherd: "Landfall — ... you may return target nonland permanent card from your graveyard to your hand. If that land is a Plains, you may return that nonland permanent card to the battlefield instead."
  // Fixed on the way: "If that land is a Plains" asked about the targeted card (read/branch.js 'is' rd.of, filter.js), and the
  // replacement's "that nonland permanent card" was not the card the first clause targeted (effects.js SAME_GY_CARD).
  ['Emeria Shepherd: a Plains puts the card onto the battlefield', (H, a) => landfall(H, a, 'Plains'), 'Emeria Shepherd,Plains,Serra Angel hand  gy '],
  ['Emeria Shepherd: a Forest puts it in hand', (H, a) => landfall(H, a, 'Forest'), 'Emeria Shepherd,Forest hand Serra Angel gy '],
  // Moment of Valor: "• Untap target creature. It gets +1/+0 and gains indestructible until end of turn. • Destroy target creature with power 4 or greater."
  // Fixed on the way: after "Untap target creature", "It gets +1/+0 and gains indestructible" did nothing (effects.js tapUntap
  // ctx.aimed, read/grant_keyword.js afterPump).
  ['Moment of Valor: untap, +1/+0 and indestructible (survives destroy)', (H, a) => { const c = H.put(a + ':Hill Giant'); c.tapped = true; H.cast(a + ':Moment of Valor', { modes: [0], aim: c }); const r = H.pt(a + ':Hill Giant') + ' tapped ' + c.tapped; H.G(a).destroy(c); H.settle(); return r + ' ' + H.bf(a); }, '4/3 tapped false Hill Giant'],
  ['Moment of Valor: destroys a power 5 creature; a power 3 one is no target', (H, a, d) => { const s = H.put(d + ':Shivan Dragon'); H.put(d + ':Hill Giant'); H.cast(a + ':Moment of Valor', { modes: [1], aim: s }); const g = H.G(a), f = H.put(a + ':Moment of Valor', 'hand'); return H.bf(d) + ' then targets ' + g.targetsAvailable(f.def.statics[0].a.effects[0].modes.options[1], f); }, 'Hill Giant then targets false'],
  // Reroute Systems: "• Target artifact or creature gains indestructible until end of turn. • Reroute Systems deals 2 damage to target tapped creature."
  // Fixed on the way: a noncreature artifact was no target of "artifact or creature" (effects.js permWide).
  ['Reroute Systems: Sol Ring indestructible survives destroy', (H, a) => { const c = H.put(a + ':Sol Ring'); H.cast(a + ':Reroute Systems', { modes: [0], aim: c }); H.G(a).destroy(c); H.settle(); return H.bf(a); }, 'Sol Ring'],
  ['Reroute Systems: 2 damage kills a tapped Bears', (H, a, d) => { const c = H.put(d + ':Grizzly Bears'); c.tapped = true; H.put(d + ':Hill Giant'); H.cast(a + ':Reroute Systems', { modes: [1], aim: c }); return H.bf(d); }, 'Hill Giant'],
  // Amy Rose: "Whenever Amy Rose attacks, attach up to one target Equipment to her. Then up to one other target attacking creature gets +X/+0 ..., where X is Amy Rose's power."
  ['Amy Rose: Bonesplitter on Amy (5), the Giant +5 (8)', (H, a, d) => { H.put(a + ':Amy Rose'); H.put(a + ':Bonesplitter'); H.put(a + ':Hill Giant'); H.turn(a, { attack: [[a + ':Amy Rose', d], [a + ':Hill Giant', d]] }); return 'opp lost ' + (40 - H.G(d).you.life); }, 'opp lost 13'],
  // Goro-Goro: "{3}{R}{R}: Create a 5/5 red Dragon Spirit creature token with flying. Activate only if you control an attacking modified creature."
  ['Goro-Goro: a Dragon while a creature with a counter attacks', (H, a, d) => { H.put(a + ':Goro-Goro, Disciple of Ryusei'); const c = H.put(a + ':Hill Giant'); c.counters = { '+1/+1': 1 }; ownResp(H, a, 'Goro-Goro, Disciple of Ryusei', 1, 'attackers'); H.turn(a, { attack: [[a + ':Hill Giant', d]] }); return H.bf(a) + ' ' + H.asked.join(';'); }, 'Goro-Goro, Disciple of Ryusei,Hill Giant(T),Dragon Spirit '],
  ['Goro-Goro: not with an unmodified attacker', (H, a, d) => { H.put(a + ':Goro-Goro, Disciple of Ryusei'); H.put(a + ':Hill Giant'); ownResp(H, a, 'Goro-Goro, Disciple of Ryusei', 1, 'attackers'); H.turn(a, { attack: [[a + ':Hill Giant', d]] }); return H.bf(a) + ' ' + H.asked.join(';'); }, 'Goro-Goro, Disciple of Ryusei,Hill Giant(T) not activatable'],
  // Knuckles the Echidna: "At the beginning of your upkeep, if you control thirty or more artifacts, you win the game."
  ['Knuckles: thirty artifacts win at my upkeep, twenty-nine do not', (H, a) => { H.put(a + ':Knuckles the Echidna'); for (let i = 0; i < 29; i++) H.put(a + ':Ornithopter'); upkeep(H, a); const r = 'at 29 ' + !!H.t.winner; H.put(a + ':Ornithopter'); upkeep(H, a); return r + ' at 30 ' + (H.t.winner && H.t.winner.name === H.G(a).name); }, 'at 29 false at 30 true'],
  // Phelia: "Whenever Phelia attacks, exile up to one other target nonland permanent. At the beginning of the next end step, return that card to the battlefield under its owner's control. If it entered under your control, put a +1/+1 counter on Phelia."
  ['Phelia: the opponent\'s Angel goes and comes back to its owner, no counter', (H, a, d) => { H.put(a + ':Phelia, Exuberant Shepherd'); const s = H.put(d + ':Serra Angel'); H.aim(H.G(a), s); H.turn(a, { attack: [[a + ':Phelia, Exuberant Shepherd', d]] }); return H.bf(a) + ' | ' + H.bf(d) + ' ' + H.pt(a + ':Phelia, Exuberant Shepherd'); }, 'Phelia, Exuberant Shepherd(T) | Serra Angel 2/2'],
  ['Phelia: my own Angel comes back under me, a counter on Phelia', (H, a, d) => { H.put(a + ':Phelia, Exuberant Shepherd'); const s = H.put(a + ':Serra Angel'); H.aim(H.G(a), s); H.turn(a, { attack: [[a + ':Phelia, Exuberant Shepherd', d]] }); return H.bf(a) + ' ' + H.pt(a + ':Phelia, Exuberant Shepherd'); }, 'Phelia, Exuberant Shepherd(T),Serra Angel 3/3'],
  // Salvation Swan: "Whenever this creature or another Bird you control enters, exile up to one target creature you control without flying. Return it ... with a flying counter on it at the beginning of the next end step."
  ['Salvation Swan: the Giant blinks and returns at the end step with a flying counter', (H, a) => { const c = H.put(a + ':Hill Giant'); let r1; H.turn(a, { main1: () => { H.cast(a + ':Salvation Swan', { aim: c, keepTurn: true }); r1 = H.bf(a) + ' exile ' + H.z(a, 'exile'); } }); const o = H.ref(a + ':Hill Giant').o; return r1 + ' then ' + H.bf(a) + ' ' + JSON.stringify(o && o.counters) + ' flying ' + (o && H.G(a).hasKw(o, 'flying')); }, 'Salvation Swan exile Hill Giant then Salvation Swan,Hill Giant {"flying":1} flying true'],
];
const only = process.env.ROW;
let fails = 0;
for (const [name, act, want] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t165: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
