#!/usr/bin/env node
'use strict';
// T152: house-deck cards the card lock held as "never saw this work" (the sparring games rarely reach the line), played by
// name at three seats (me, op, op2: each seat the caster once), plus the silent faults found while playing them.
// Rows: scripts/fixtures/parts/t156-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t156-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const ALL = ['Sunblast Angel', 'Land Tax', 'Emeria, the Sky Ruin', 'Court of Grace', 'Might of the Meek', "Blacksmith's Skill", 'Esper Sentinel', 'Court of Ambition', 'Rakdos, Patron of Chaos', 'Selvala, Heart of the Wilds', 'Heartfire Hero', 'Ornithopter', 'Hill Giant', 'Raging Goblin', 'Lightning Bolt', 'Sol Ring', 'Divination', 'Wind Drake', 'Plains x7', 'Grizzly Bears x2'];
const upkeep = (H, a) => { const g = H.G(a); H.t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); H.settle(); g.phase = 'main1'; };
const endstep = (H, a) => { const g = H.G(a); H.t.active = g; g.phase = 'end'; g.emit('end_step'); H.settle(); g.phase = 'main1'; };
const top = (H, a, name) => { const g = H.G(a); const o = g.you.library.find(x => x.def.name === name); g.you.library.splice(g.you.library.indexOf(o), 1); g.you.library.unshift(o); return o; };
const ROWS = [
  // Sunblast Angel: "When this creature enters, destroy all tapped creatures." (mine too; untapped ones stay)
  ['Sunblast Angel: tapped creatures die, untapped stay', (H, a, d) => { H.put(d + ':Hill Giant').tapped = true; H.put(a + ':Raging Goblin').tapped = true; H.put(d + ':Wind Drake'); H.cast(a + ':Sunblast Angel'); return H.bf(a) + ' | ' + H.bf(d) + ' | ' + H.z(a, 'graveyard') + ' ' + H.z(d, 'graveyard'); }, 'Sunblast Angel | Wind Drake | Raging Goblin Hill Giant'],
  // Land Tax: "At the beginning of your upkeep, if an opponent controls more lands than you, you may search ... up to three basic land cards"
  ['Land Tax: an opponent has more lands: three basics to hand', (H, a, d) => { H.put(a + ':Land Tax'); H.put(d + ':Forest'); upkeep(H, a); return 'hand ' + H.z(a, 'hand'); }, 'hand Forest,Forest,Forest'],
  ['Land Tax: no opponent has more lands: nothing', (H, a) => { H.put(a + ':Land Tax'); H.put(a + ':Forest'); upkeep(H, a); return 'hand ' + H.z(a, 'hand'); }, 'hand '],
  // Emeria, the Sky Ruin: "At the beginning of your upkeep, if you control seven or more Plains, you may return target creature card from your graveyard to the battlefield."
  ['Emeria: seven Plains: a creature card returns', (H, a) => { H.put(a + ':Emeria, the Sky Ruin'); for (let i = 0; i < 7; i++) H.put(a + ':Plains'); H.put(a + ':Hill Giant', 'graveyard'); upkeep(H, a); return H.bf(a).filter(x => !/Plains|Emeria/.test(x)) + ' gy ' + H.z(a, 'graveyard'); }, 'Hill Giant gy '],
  ['Emeria: five Plains: nothing', (H, a) => { H.put(a + ':Emeria, the Sky Ruin'); for (let i = 0; i < 5; i++) H.put(a + ':Plains'); H.put(a + ':Hill Giant', 'graveyard'); upkeep(H, a); return H.bf(a).filter(x => !/Plains|Emeria/.test(x)) + ' gy ' + H.z(a, 'graveyard'); }, ' gy Hill Giant'],
  // Court of Grace: "At the beginning of your upkeep, create a 1/1 white Spirit creature token with flying. If you're the monarch, create a 4/4 white Angel creature token with flying instead."
  ['Court of Grace: the monarch gets a 4/4 Angel', (H, a) => { H.put(a + ':Court of Grace'); upkeep(H, a); return H.G(a).you.monarch + ' ' + H.bf(a) + ' ' + H.pt(a + ':Angel') + ' ' + H.kws(a + ':Angel'); }, 'true Court of Grace,Angel 4/4 flying'],
  ['Court of Grace: not the monarch: a 1/1 Spirit', (H, a, d) => { H.put(a + ':Court of Grace'); H.G(a).you.monarch = false; H.G(d).you.monarch = true; upkeep(H, a); return H.bf(a) + ' ' + H.pt(a + ':Spirit') + ' ' + H.kws(a + ':Spirit'); }, 'Court of Grace,Spirit 1/1 flying'],
  // Might of the Meek: "Target creature gains trample until end of turn. It also gets +1/+0 until end of turn if you control a Mouse. Draw a card."
  ['Might of the Meek: no Mouse: trample only, draw', (H, a) => { H.put(a + ':Hill Giant'); H.cast(a + ':Might of the Meek', { aim: H.ref(a + ':Hill Giant').o }); return H.pt(a + ':Hill Giant') + ' ' + H.kws(a + ':Hill Giant') + ' hand ' + H.z(a, 'hand').length; }, '3/3 trample hand 1'],
  ['Might of the Meek: with a Mouse: +1/+0 too', (H, a) => { H.put(a + ':Heartfire Hero'); H.put(a + ':Hill Giant'); H.cast(a + ':Might of the Meek', { aim: H.ref(a + ':Hill Giant').o }); return H.pt(a + ':Hill Giant') + ' ' + H.kws(a + ':Hill Giant') + ' hand ' + H.z(a, 'hand').length; }, '4/3 trample hand 1'],
  // Blacksmith's Skill: "Target permanent gains hexproof and indestructible until end of turn. If it's an artifact creature, it gets +2/+2."
  // Silent fault fixed: on a noncreature permanent the grant went nowhere (effects.js permWide: a targeted noncreature-type object).
  ["Blacksmith's Skill: a noncreature artifact gains hexproof and indestructible", (H, a) => { const s = H.put(a + ':Sol Ring'); H.cast(a + ":Blacksmith's Skill", { aim: s }); return [...H.G(a).chars(s).keywords].sort() + ' ' + H.G(a).hasKw(s, 'indestructible'); }, 'hexproof,indestructible true'],
  ["Blacksmith's Skill: an artifact creature also +2/+2, a plain creature not", (H, a) => { const s = H.put(a + ':Ornithopter'); const h = H.put(a + ':Hill Giant'); H.cast(a + ":Blacksmith's Skill", { aim: s }); H.cast(a + ":Blacksmith's Skill", { aim: h }); return H.pt(a + ':Ornithopter') + ' ' + H.kws(a + ':Ornithopter') + ' | ' + H.pt(a + ':Hill Giant') + ' ' + H.kws(a + ':Hill Giant'); }, '2/4 flying,hexproof,indestructible | 3/3 hexproof,indestructible'],
  // Esper Sentinel: "Whenever an opponent casts their first noncreature spell each turn, draw a card unless that player pays {X}, where X is this creature's power."
  ['Esper Sentinel: the opponent cannot pay {1}: I draw', (H, a, d) => { H.put(a + ':Esper Sentinel'); const h0 = H.z(a, 'hand').length; H.cast(d + ':Divination', { pool: ['U', 'U', 'U'] }); return 'drew ' + (H.z(a, 'hand').length - h0) + ' op ' + H.z(d, 'hand').length; }, 'drew 1 op 2'],
  ['Esper Sentinel: the opponent pays {1}: no draw', (H, a, d) => { H.put(a + ':Esper Sentinel'); const h0 = H.z(a, 'hand').length; H.cast(d + ':Divination', { pool: ['U', 'U', 'U', 'C'], keepPool: true }); return 'drew ' + (H.z(a, 'hand').length - h0) + ' pool ' + H.G(d).you.pool.length; }, 'drew 0 pool 0'],
  ['Esper Sentinel: my own spell: nothing', (H, a) => { H.put(a + ':Esper Sentinel'); H.cast(a + ':Divination', { pool: ['U', 'U', 'U'] }); return 'hand ' + H.z(a, 'hand').length; }, 'hand 2'],
  // Court of Ambition: "At the beginning of your upkeep, each opponent loses 3 life unless they discard a card. If you're the monarch, instead each opponent loses 6 life unless they discard two cards."
  ['Court of Ambition: monarch, empty hands: each opponent loses 6', (H, a) => { H.put(a + ':Court of Ambition'); upkeep(H, a); return S.map(s => H.G(s).you.life).join(' '); }, null],
  ['Court of Ambition: not the monarch: 3', (H, a, d) => { H.put(a + ':Court of Ambition'); H.G(a).you.monarch = false; H.G(d).you.monarch = true; upkeep(H, a); return S.map(s => H.G(s).you.life).join(' '); }, null],
  // Rakdos, Patron of Chaos: "At the beginning of your end step, target opponent may sacrifice two nonland, nontoken permanents of their choice. If they don't, you draw two cards."
  ['Rakdos, Patron of Chaos: the opponent keeps its permanents: I draw two', (H, a, d) => { H.put(a + ':Rakdos, Patron of Chaos'); H.put(d + ':Hill Giant'); H.put(d + ':Sol Ring'); endstep(H, a); return H.bf(d) + ' hand ' + H.z(a, 'hand').length; }, 'Hill Giant,Sol Ring hand 2'],
  // Selvala, Heart of the Wilds: "Whenever another creature enters, its controller may draw a card if its power is greater than each other creature's power."
  ['Selvala: the biggest creature entering draws its controller a card, a small one not', (H, a, d) => { H.put(a + ':Selvala, Heart of the Wilds'); const h0 = H.z(d, 'hand').length; H.cast(d + ':Hill Giant'); const h1 = H.z(d, 'hand').length; H.cast(d + ':Raging Goblin'); return (h1 - h0) + ' ' + (H.z(d, 'hand').length - h1) + ' mine ' + H.z(a, 'hand').length; }, '1 0 mine 0'],
];
const only = process.env.ROW;
let fails = 0;
for (const [name, act, want0] of ROWS) {
  if (only && !name.includes(only)) continue;
  for (const a of S) {
    let got, want = want0;
    try {
      const H = mk({ me: ALL, op: ALL, op2: ALL }, { ai: true, cards });
      got = String(act(H, a, NX[a]));
      if (H.skips().length) got += ' SKIP ' + H.skips().join('; ');
    } catch (e) { got = 'ERR ' + e.message; }
    if (want === null) { const n = /monarch, empty/.test(name) ? 34 : 37; want = S.map(s => s === a ? 40 : n).join(' '); }
    if (got !== want) { fails++; console.log(`FAIL ${name} [caster ${a}]\n  want: ${want}\n  got:  ${got}`); }
  }
}
console.log(`sim-part-t156: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
