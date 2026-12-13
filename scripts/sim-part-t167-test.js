#!/usr/bin/env node
'use strict';
// T167: house-deck cards the card lock held as "never saw this work" (the sparring games rarely reach the line), played by
// name at three seats (me, op, op2: each seat the caster once), plus the silent fault found while playing them.
// Rows: scripts/fixtures/parts/t167-cards.json.
const { mk } = require('./sim-seat-harness');
const cards = require('./fixtures/parts/t167-cards.json').cards;
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' }, N3 = { me: 'op2', op: 'me', op2: 'op' };
const ALL = ['Voidwing Hybrid', 'Hero of Iroas', 'Faramir, Prince of Ithilien', 'Hakbal of the Surging Soul', 'Veil of Summer', 'Kumena, Tyrant of Orazca',
  'Grinding Station', 'Aurora Phoenix', 'Phyrexian Swarmlord', 'Demonic Junker', 'Zurgo Stormrender', 'Galvanic Blast', 'Pyroblast', 'Red Elemental Blast',
  'Inkshield', 'Balemurk Leech', 'Entity Tracker', 'Gremlin Tamer', "Vona's Hunger", 'Season of Growth', 'Topiary Stomper', "Saruman's Trickery",
  'Orcish Medicine', 'Enslaved Dwarf', 'Queen Marchesa', 'Ring of Valkas', 'Soul Rend', 'Roaring Furnace // Steaming Sauna', 'Pacifism',
  'Merfolk Looter x5', 'Bloodbraid Elf', 'Opt', "Tezzeret's Gambit", 'Ornithopter x2', 'Sol Ring', 'Wind Drake', 'Hill Giant', 'Raging Goblin', 'Serra Angel',
  'Giant Growth', 'Lord of the Pit', 'Llanowar Elves', 'Grizzly Bears x2', 'Forest', 'Plains x4'];
const lost = (H, s) => 40 - H.G(s).you.life;
const lives = (H, a, d) => `me ${lost(H, a)} next ${lost(H, d)} other ${lost(H, N3[a])}`;
const upkeep = (H, a) => { const g = H.G(a); H.t.active = g; g.phase = 'upkeep'; g.emit('upkeep'); H.settle(); g.phase = 'main1'; };
const noLand = xs => xs.filter(x => !/^(Plains|Forest|Island|Swamp|Mountain)/.test(x));
const room = (H, a) => { const g = H.G(a); H.put(a + ':Roaring Furnace'); const r1 = `lost ${lost(H, NX[a])} hand ${g.you.hand.length} bf ${g.bf.length}`; for (const m of 'RRRRUUUUCC') g.you.pool.push(m); const op = g.unlockOptions()[0]; if (!op) return 'no unlock'; g.unlock(op); g.you.pool.length = 0; H.settle(); return `${r1} -> lost ${lost(H, NX[a])} hand ${g.you.hand.length} bf ${g.bf.length}`; };
const ROWS = [
  // Voidwing Hybrid: "When you proliferate, return this card from your graveyard to your hand."
  ['Voidwing Hybrid: my proliferate returns it to my hand', (H, a) => { H.put(a + ':Voidwing Hybrid', 'graveyard'); H.put(a + ':Ornithopter'); H.cast(a + ":Tezzeret's Gambit"); return 'in hand ' + H.z(a, 'hand').includes('Voidwing Hybrid') + ' gy ' + H.z(a, 'graveyard'); }, "in hand true gy Tezzeret's Gambit"],
  // Hero of Iroas: "Heroic — Whenever you cast a spell that targets this creature, put a +1/+1 counter on this creature."
  ['Hero of Iroas: my Giant Growth on it adds a counter', (H, a) => { const c = H.put(a + ':Hero of Iroas'); H.cast(a + ':Giant Growth', { aim: c }); return H.pt(a + ':Hero of Iroas') + ' ' + H.ctr(a + ':Hero of Iroas'); }, '6/6 1'],
  ["Hero of Iroas: an opponent's spell on it adds none", (H, a, d) => { const c = H.put(a + ':Hero of Iroas'); H.cast(d + ':Giant Growth', { aim: c }); return H.pt(a + ':Hero of Iroas') + ' ' + H.ctr(a + ':Hero of Iroas'); }, '2/2 0'],
  // Faramir: "At the beginning of your end step, choose an opponent. At the beginning of that player's next end step, you draw a card if they didn't attack you that turn. Otherwise, create three 1/1 white Human Soldier creature tokens."
  ['Faramir: the chosen opponent does not attack, I draw one', (H, a, d) => { H.put(a + ':Faramir, Prince of Ithilien'); H.turn(a, {}); const h = H.G(a).you.hand.length; H.turn(d, {}); H.turn(N3[a], {}); return 'drew ' + (H.G(a).you.hand.length - h) + ' ' + H.bf(a); }, 'drew 1 Faramir, Prince of Ithilien'],
  ['Faramir: the chosen opponent attacks me, three Soldiers; the other one attacking adds none', (H, a, d) => { H.put(a + ':Faramir, Prince of Ithilien'); H.put(d + ':Hill Giant'); H.put(N3[a] + ':Hill Giant'); H.turn(a, {}); const h = H.G(a).you.hand.length; H.turn(d, { attack: [[d + ':Hill Giant', a]] }); const r = H.bf(a).join(); H.turn(N3[a], { attack: [[N3[a] + ':Hill Giant', a]] }); return 'drew ' + (H.G(a).you.hand.length - h) + ' ' + r + ' then ' + H.bf(a).length; }, 'drew 0 Faramir, Prince of Ithilien,Human Soldier,Human Soldier,Human Soldier then 4'],
  // Hakbal: "At the beginning of combat on your turn, each Merfolk creature you control explores. Whenever Hakbal attacks, you may put a land card from your hand onto the battlefield. If you don't, draw a card."
  ['Hakbal: explore a land to hand, then that land onto the battlefield', (H, a, d) => { H.put(a + ':Hakbal of the Surging Soul'); H.put(a + ':Forest', 'hand'); H.turn(a, { attack: [[a + ':Hakbal of the Surging Soul', d]] }); return noLand(H.bf(a)).concat(H.bf(a).filter(x => x === 'Forest')) + ' ' + lives(H, a, d); }, 'Hakbal of the Surging Soul(T),Forest me 0 next 3 other 0'],
  ['Hakbal: explore a Giant (counter), no land in hand, so a card drawn', (H, a, d) => { H.put(a + ':Hakbal of the Surging Soul'); let h; const g = H.G(a); H.turn(a, { main1: () => { for (const c of g.you.hand.filter(x => x.def.isLand)) g.move(c, 'graveyard'); const lib = g.you.library; lib.unshift(lib.splice(lib.findIndex(x => x.def.name === 'Hill Giant'), 1)[0]); h = g.you.hand.length; }, attack: [[a + ':Hakbal of the Surging Soul', d]] }); return 'hand +' + (g.you.hand.length - h) + ' counters ' + H.ctr(a + ':Hakbal of the Surging Soul') + ' gy ' + noLand(H.z(a, 'graveyard')); }, 'hand +1 counters 1 gy Hill Giant'],
  // Veil of Summer: "Draw a card if an opponent has cast a blue or black spell this turn. ..."
  ['Veil of Summer: an opponent cast Opt this turn, a card', (H, a, d) => { H.t.active = H.G(a); H.cast(d + ':Opt', { keepTurn: true }); const h = H.G(a).you.hand.length; H.cast(a + ':Veil of Summer', { keepTurn: true }); return 'drew ' + (H.G(a).you.hand.length - h); }, 'drew 1'],
  ['Veil of Summer: only a green spell from them, or my own Opt: none', (H, a, d) => { H.t.active = H.G(a); H.cast(d + ':Giant Growth', { keepTurn: true, aim: H.put(d + ':Hill Giant') }); H.cast(a + ':Opt', { keepTurn: true }); const h = H.G(a).you.hand.length; H.cast(a + ':Veil of Summer', { keepTurn: true }); return 'drew ' + (H.G(a).you.hand.length - h); }, 'drew 0'],
  // Kumena: "Tap five untapped Merfolk you control: Put a +1/+1 counter on each Merfolk you control."
  ["Kumena: five Merfolk tapped, a counter on each of mine, not the opponent's", (H, a, d) => { H.put(a + ':Kumena, Tyrant of Orazca'); for (let i = 0; i < 4; i++) H.put(a + ':Merfolk Looter'); H.put(d + ':Merfolk Looter'); const r = H.activate(a + ':Kumena, Tyrant of Orazca', 2); return r + ' ' + H.pt(a + ':Kumena, Tyrant of Orazca') + ' ' + H.pt(a + ':Merfolk Looter#4') + ' opp ' + H.pt(d + ':Merfolk Looter') + ' tapped ' + H.G(a).bf.filter(o => o.tapped && !o.def.isLand).length; }, 'true 3/5 2/2 opp 1/1 tapped 5'],
  ['Kumena: four Merfolk cannot pay it', (H, a) => { H.put(a + ':Kumena, Tyrant of Orazca'); for (let i = 0; i < 3; i++) H.put(a + ':Merfolk Looter'); return H.activate(a + ':Kumena, Tyrant of Orazca', 2) + ' ' + H.pt(a + ':Kumena, Tyrant of Orazca'); }, 'null 2/4'],
  // Grinding Station: "Whenever an artifact enters, you may untap this artifact."
  ["Grinding Station: untaps when my artifact enters and when an opponent's does", (H, a, d) => { const s = H.put(a + ':Grinding Station'); s.tapped = true; H.put(a + ':Ornithopter'); const r = s.tapped; s.tapped = true; H.put(d + ':Ornithopter'); return 'own ' + !r + ' opp ' + !s.tapped; }, 'own true opp true'],
  // Aurora Phoenix: "Whenever you cast a spell with cascade, return this card from your graveyard to your hand."
  ['Aurora Phoenix: casting Bloodbraid Elf returns it', (H, a) => { H.put(a + ':Aurora Phoenix', 'graveyard'); H.cast(a + ':Bloodbraid Elf'); return 'in hand ' + H.z(a, 'hand').includes('Aurora Phoenix') + ' gy ' + H.z(a, 'graveyard'); }, 'in hand true gy '],
  // Phyrexian Swarmlord: "At the beginning of your upkeep, create a 1/1 ... Insect ... for each poison counter your opponents have."
  ["Phyrexian Swarmlord: opponents' 2 + 1 poison make three Insects (my own 3 do not count)", (H, a, d) => { H.put(a + ':Phyrexian Swarmlord'); H.G(d).you.poison = 2; H.G(N3[a]).you.poison = 1; H.G(a).you.poison = 3; upkeep(H, a); return H.bf(a).filter(x => /Insect/.test(x)).length; }, '3'],
  // Demonic Junker: "When this Vehicle enters, for each player, destroy up to one target creature that player controls. If a creature you controlled was destroyed this way, put two +1/+1 counters on this Vehicle."
  ['Demonic Junker: one creature of each player destroyed, two counters for my own', (H, a, d) => { H.put(a + ':Hill Giant'); H.put(d + ':Serra Angel'); H.put(N3[a] + ':Raging Goblin'); H.cast(a + ':Demonic Junker'); return noLand(H.bf(a)) + ' | ' + H.bf(d) + ' | ' + H.bf(N3[a]) + ' ' + H.ctr(a + ':Demonic Junker'); }, 'Demonic Junker |  |  2'],
  // Zurgo Stormrender: "Mobilize 1. Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life."
  ['Zurgo: the Warrior sacrificed at the end step (not attacking): each opponent loses 1', (H, a, d) => { H.put(a + ':Zurgo Stormrender'); const g = H.G(a); let h; H.turn(a, { main1: () => { h = g.you.hand.length; }, attack: [[a + ':Zurgo Stormrender', d]] }); return lives(H, a, d) + ' hand +' + (g.you.hand.length - h); }, 'me 0 next 5 other 1 hand +0'],
  ['Zurgo: the Warrior dies blocked while attacking: a card, no life loss', (H, a, d) => { H.put(a + ':Zurgo Stormrender'); H.put(d + ':Hill Giant'); const g = H.G(a); let h; H.turn(a, { main1: () => { h = g.you.hand.length; }, attack: [[a + ':Zurgo Stormrender', d]] }, { [d]: { blocks: { [d + ':Hill Giant']: a + ':Warrior' } } }); return lives(H, a, d) + ' hand +' + (g.you.hand.length - h); }, 'me 0 next 3 other 0 hand +1'],
  // Galvanic Blast: "deals 2 damage to any target. Metalcraft — 4 damage instead if you control three or more artifacts."
  ['Galvanic Blast: 2 to an opponent', (H, a, d) => { H.cast(a + ':Galvanic Blast', { aim: 'player:' + d }); return lives(H, a, d); }, 'me 0 next 2 other 0'],
  ['Galvanic Blast: 4 with three artifacts', (H, a, d) => { H.put(a + ':Ornithopter'); H.put(a + ':Ornithopter'); H.put(a + ':Sol Ring'); H.cast(a + ':Galvanic Blast', { aim: 'player:' + d }); return lives(H, a, d); }, 'me 0 next 4 other 0'],
  // Pyroblast: "• Counter target spell if it's blue. • Destroy target permanent if it's blue."
  // Fixed on the way: "if it's blue" asked about Pyroblast itself (red), so both modes did nothing (filter.js W(113): the target).
  ['Pyroblast: destroys a blue Wind Drake', (H, a, d) => { H.put(d + ':Wind Drake'); H.put(d + ':Hill Giant'); H.cast(a + ':Pyroblast', { modes: [1], aim: H.ref(d + ':Wind Drake').o }); return H.bf(d).join(); }, 'Hill Giant'],
  ['Pyroblast: counters a blue spell', (H, a, d) => { H.respondWith(a, 'Pyroblast'); H.G(a).pilot.chooseModes = () => [0]; H.cast(d + ':Wind Drake'); H.resp[a] = null; return H.bf(d) + ' gy ' + H.z(d, 'graveyard'); }, ' gy Wind Drake'],
  ['Pyroblast: a red spell resolves', (H, a, d) => { H.respondWith(a, 'Pyroblast'); H.G(a).pilot.chooseModes = () => [0]; H.cast(d + ':Hill Giant'); H.resp[a] = null; return H.bf(d) + ' gy ' + H.z(d, 'graveyard'); }, 'Hill Giant gy '],
  // Soul Rend: "Destroy target creature if it's white. A creature destroyed this way can't be regenerated. Draw a card." (same fault)
  ['Soul Rend: destroys Serra Angel, not Hill Giant', (H, a, d) => { H.put(d + ':Serra Angel'); H.cast(a + ':Soul Rend', { aim: H.ref(d + ':Serra Angel').o }); const r = H.bf(d).join(); H.put(d + ':Hill Giant'); H.cast(a + ':Soul Rend', { aim: H.ref(d + ':Hill Giant').o }); return r + ' / ' + H.bf(d); }, ' / Hill Giant'],
  // Ring of Valkas: "At the beginning of your upkeep, put a +1/+1 counter on equipped creature if it's red." (same fault: the Ring is colorless)
  ['Ring of Valkas: a red wearer gets the counter, a green one not', (H, a) => { const r = H.put(a + ':Ring of Valkas'); r.attachedTo = H.put(a + ':Raging Goblin'); upkeep(H, a); const x = H.ctr(a + ':Raging Goblin'); r.attachedTo = H.put(a + ':Llanowar Elves'); upkeep(H, a); return x + ' ' + H.ctr(a + ':Llanowar Elves'); }, '1 0'],
  // Red Elemental Blast: "• Destroy target blue permanent."
  ['Red Elemental Blast: destroys Wind Drake; Hill Giant is no target', (H, a, d) => { H.put(d + ':Wind Drake'); H.put(d + ':Hill Giant'); H.cast(a + ':Red Elemental Blast', { modes: [1], aim: H.ref(d + ':Wind Drake').o }); const r = H.bf(d).join(); const c = H.cast(a + ':Red Elemental Blast', { modes: [1], aim: H.ref(d + ':Hill Giant').o }); return r + ' then ' + !!c; }, 'Hill Giant then false'],
  // Inkshield: "Prevent all combat damage that would be dealt to you this turn. For each 1 damage prevented this way, create a 2/1 ... Inkling ..."
  ['Inkshield: 4 combat damage prevented, four Inklings', (H, a, d) => { H.put(d + ':Hill Giant'); H.put(d + ':Raging Goblin'); H.turn(d, { main1: () => { H.cast(a + ':Inkshield', { keepTurn: true }); }, attack: [[d + ':Hill Giant', a], [d + ':Raging Goblin', a]] }); return lives(H, a, d) + ' ' + noLand(H.bf(a)); }, 'me 0 next 0 other 0 Inkling,Inkling,Inkling,Inkling'],
  // Eerie — "Whenever an enchantment you control enters and whenever you fully unlock a Room, ..."
  ['Balemurk Leech: my Pacifism, each opponent loses 1; their Pacifism nothing', (H, a, d) => { H.put(a + ':Balemurk Leech'); H.cast(a + ':Pacifism', { aim: H.put(d + ':Hill Giant') }); const r = lives(H, a, d); H.cast(d + ':Pacifism', { aim: H.put(a + ':Hill Giant') }); return r + ' / ' + lives(H, a, d); }, 'me 0 next 1 other 1 / me 0 next 1 other 1'],
  ['Balemurk Leech: the Room enters, then unlocked: 1 and 1', (H, a) => { H.put(a + ':Balemurk Leech'); return room(H, a); }, 'lost 1 hand 0 bf 2 -> lost 2 hand 0 bf 2'],
  ['Entity Tracker: my Pacifism draws one', (H, a, d) => { H.put(a + ':Entity Tracker'); const h = H.G(a).you.hand.length; H.cast(a + ':Pacifism', { aim: H.put(d + ':Hill Giant') }); return 'drew ' + (H.G(a).you.hand.length - h); }, 'drew 1'],
  ['Entity Tracker: the Room enters, then unlocked: a card each', (H, a) => { H.put(a + ':Entity Tracker'); return room(H, a); }, 'lost 0 hand 1 bf 2 -> lost 0 hand 2 bf 2'],
  ['Gremlin Tamer: my Pacifism makes a Gremlin for me', (H, a, d) => { H.put(a + ':Gremlin Tamer'); H.cast(a + ':Pacifism', { aim: H.put(d + ':Hill Giant') }); return noLand(H.bf(a)) + ' | ' + H.bf(d); }, 'Gremlin Tamer,Pacifism,Gremlin | Hill Giant'],
  ['Gremlin Tamer: the Room enters, then unlocked: a Gremlin each', (H, a) => { H.put(a + ':Gremlin Tamer'); return room(H, a); }, 'lost 0 hand 0 bf 3 -> lost 0 hand 0 bf 4'],
  // Vona's Hunger: "Each opponent sacrifices a creature of their choice. ..."
  ["Vona's Hunger: each opponent sacrifices one (the Goblin), mine stays", (H, a, d) => { H.put(d + ':Hill Giant'); H.put(d + ':Raging Goblin'); H.put(N3[a] + ':Serra Angel'); H.put(a + ':Wind Drake'); H.cast(a + ":Vona's Hunger"); return noLand(H.bf(a)) + ' | ' + H.bf(d) + ' | ' + H.bf(N3[a]); }, 'Wind Drake | Hill Giant | '],
  // Season of Growth: "Whenever you cast a spell that targets a creature you control, draw a card."
  ['Season of Growth: my Giant Growth on my creature draws one; their Giant Growth on it draws none', (H, a, d) => { H.put(a + ':Season of Growth'); const g = H.G(a); const c = H.put(a + ':Hill Giant'); H.put(a + ':Giant Growth', 'hand'); let h = g.you.hand.length; H.cast(a + ':Giant Growth', { aim: c }); const r1 = g.you.hand.length - h + 1; h = g.you.hand.length; H.cast(d + ':Giant Growth', { aim: c }); return r1 + ' ' + (g.you.hand.length - h); }, '1 0'],
  ["Season of Growth: my Giant Growth on an opponent's creature draws none", (H, a, d) => { H.put(a + ':Season of Growth'); const g = H.G(a); H.put(a + ':Giant Growth', 'hand'); const h = g.you.hand.length; H.cast(a + ':Giant Growth', { aim: H.put(d + ':Hill Giant') }); return 'drew ' + (g.you.hand.length - h + 1); }, 'drew 0'],
  // Topiary Stomper: "This creature can't attack or block unless you control seven or more lands."
  ['Topiary Stomper: six lands, no attack; seven, 4 damage', (H, a, d) => { H.put(a + ':Topiary Stomper'); const g = H.G(a); for (const x of g.bf.filter(o => o.def.isLand)) g.move(x, 'graveyard'); for (let i = 0; i < 4; i++) H.put(a + ':Plains'); H.put(a + ':Forest'); H.put(a + ':Island'); H.turn(a, { attack: [[a + ':Topiary Stomper', d]] }); const r = lives(H, a, d); H.put(a + ':Swamp'); H.turn(a, { attack: [[a + ':Topiary Stomper', d]] }); return r + ' / ' + lives(H, a, d); }, 'me 0 next 0 other 0 / me 0 next 4 other 0'],
  // Saruman's Trickery: "Counter target spell. Amass Orcs 1."
  ["Saruman's Trickery: counters Serra Angel, a 1/1 Orc Army for me", (H, a, d) => { H.respondWith(a, "Saruman's Trickery"); H.cast(d + ':Serra Angel'); H.resp[a] = null; return noLand(H.bf(a)) + ' ' + H.pt(a + ':Orc Army') + ' | ' + H.bf(d) + ' gy ' + H.z(d, 'graveyard'); }, 'Orc Army 1/1 |  gy Serra Angel'],
  // Orcish Medicine: "Target creature gains your choice of lifelink or indestructible until end of turn. Amass Orcs 1."
  ['Orcish Medicine: lifelink on my Giant, a 1/1 Orc Army', (H, a) => { const c = H.put(a + ':Hill Giant'); H.cast(a + ':Orcish Medicine', { aim: c }); return noLand(H.bf(a)) + ' ' + H.pt(a + ':Orc Army') + ' ' + H.kws(a + ':Hill Giant'); }, 'Hill Giant,Orc Army 1/1 lifelink'],
  // Enslaved Dwarf: "{R}, Sacrifice this creature: Target black creature gets +1/+0 and gains first strike until end of turn."
  ['Enslaved Dwarf: Lord of the Pit (black) +1/+0 and first strike, the Dwarf gone', (H, a) => { H.put(a + ':Enslaved Dwarf'); const k = H.put(a + ':Lord of the Pit'); const r = H.activate(a + ':Enslaved Dwarf', 0, { pool: ['R'], aim: k }); return r + ' ' + noLand(H.bf(a)) + ' ' + H.pt(a + ':Lord of the Pit') + ' ' + H.kws(a + ':Lord of the Pit'); }, 'true Lord of the Pit 8/7 flying,trample,first strike'],
  // Queen Marchesa: "When Queen Marchesa enters, you become the monarch. At the beginning of your upkeep, if an opponent is the monarch, create a 1/1 ... Assassin ..."
  ['Queen Marchesa: I become the monarch; an Assassin only while an opponent is', (H, a, d) => { H.cast(a + ':Queen Marchesa'); const m = H.G(a).you.monarch && !H.G(d).you.monarch; for (const g of H.t.games) g.you.monarch = false; H.G(d).you.monarch = true; upkeep(H, a); const r = noLand(H.bf(a)).join(); for (const g of H.t.games) g.you.monarch = false; H.G(a).you.monarch = true; upkeep(H, a); return m + ' ' + r + ' / ' + noLand(H.bf(a)); }, 'true Queen Marchesa,Assassin / Queen Marchesa,Assassin'],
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
console.log(`sim-part-t167: ${ROWS.length} rows x 3 seats, ${fails} failures`);
process.exit(fails ? 1 : 0);
