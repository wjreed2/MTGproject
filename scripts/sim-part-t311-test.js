#!/usr/bin/env node
'use strict';
// Part test T311 (14 Dec, T303's play-only gaps on statically verified cards in real users' decks), rows played on the
// three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t311-cards.json.
//   first spell      filter.js interpretText: "a player's first spell each turn" (The Lord of Pain), "noncreature, first each
//                    turn" (Valeria Richards) = the caster's first (noncreature) spell this turn
//   cast or copy     "instant or sorcery spell you cast or copy" (Deekah): the "you" is the trigger's own (before: 'filter: …' gap
//                    wherever the subject reached filter.js matches)
//   didn't enter     "each creature that didn't enter this turn" (Let the Galaxy Burn) (before: a gap, no damage)
//   put there        "creature cards in your graveyard that were put there from anywhere this turn" (Garna, the Bloodflame):
//                    Game#move obj.gyKey (before: a gap, nothing returned)
//   cast from        "cast from anywhere other than your hand" (Fortune Teller's Talent) (before: 'cast' unread)
//   detectors        scripts/playtest-card-lock.js filterWordGaps: an effect's target object / a trigger's subject whose words
//                    filter.js does not read (Endless Detour, King Solomon's Frogs, Selective Obliteration) was a gap found only
//                    while playing: words:filter
const path = require('path');
const { mk } = require('./sim-seat-harness');
const L = require('./playtest-card-lock');
const F = require('../engine2/sim/filter');
const cards = require(path.join(__dirname, 'fixtures/parts/t311-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };

console.log('The Lord of Pain / Valeria Richards: first spell each turn');
row('The Lord of Pain', () => {
  const H = mk({ me: ['The Lord of Pain'], op: ['Opt', 'Brainstorm'], op2: [] }, { ai: true, cards });
  H.put('me:The Lord of Pain');
  H.cast('op:Opt');
  check('Lord of Pain: first spell (MV 1) deals 1 to another player', H.life() === 'me=40 op=40 op2=39', H.life());
  H.cast('op:Brainstorm');
  check('Lord of Pain: the second spell does not trigger', H.life() === 'me=40 op=40 op2=39', H.life());
  check('Lord of Pain: no gap', !H.skips().length, H.skips());
});
row('Valeria Richards', () => {
  const H = mk({ me: ['Valeria Richards, Precocious', 'Grizzly Bears', 'Opt', 'Brainstorm'], op: [], op2: [] }, { ai: true, cards });
  H.put('me:Valeria Richards, Precocious'); const hand = () => H.z('me', 'hand').length;
  H.cast('me:Grizzly Bears'); const h1 = hand();
  H.cast('me:Opt');
  check('Valeria: first noncreature spell draws one more (Opt 1 + Valeria 1)', hand() === h1 + 2, [h1, hand()]);
  const h2 = hand(); H.cast('me:Brainstorm');
  check('Valeria: second noncreature spell draws nothing more (Brainstorm +1)', hand() === h2 + 1, [h2, hand()]);
  check('Valeria: no gap', !H.skips().length, H.skips());
});

console.log('Deekah: you cast or copy');
row('Deekah', () => {
  const H = mk({ me: ['Deekah, Fractal Theorist', 'Opt', 'Grizzly Bears'], op: ['Opt'], op2: [] }, { ai: true, cards });
  H.put('me:Deekah, Fractal Theorist');
  H.cast('op:Opt');
  check('Deekah: an opponent\'s instant makes nothing', !H.bf('me').includes('Fractal'), H.bf('me'));
  H.cast('me:Opt');
  check('Deekah: my instant makes a Fractal', H.bf('me').includes('Fractal'), H.bf('me'));
  const g = H.G('me'), f = { text: 'instant or sorcery spell you cast or copy' };
  let sk = 0; const s0 = g.skip; g.skip = () => { sk++; };
  F.matches(g, f, H.ref('me:Deekah, Fractal Theorist').o, H.ref('me:Deekah, Fractal Theorist').o); g.skip = s0;
  check('Deekah: the subject words are read', sk === 0 && F.interpretText(f.text).words.length === 0, F.interpretText(f.text).words);
  check('Deekah: no gap', !H.skips().length, H.skips());
});

console.log("Let the Galaxy Burn: each creature that didn't enter this turn");
row('Let the Galaxy Burn', () => {
  const H = mk({ me: ['Let the Galaxy Burn', 'Grizzly Bears'], op: ['Walking Corpse', 'Llanowar Elves'], op2: ['Walking Corpse'] }, { ai: true, cards });
  H.put('op:Walking Corpse'); H.put('op2:Walking Corpse');
  H.turn('me', {});
  H.put('op:Llanowar Elves'); H.put('me:Grizzly Bears');
  H.cast('me:Let the Galaxy Burn', { x: 1 });
  check('Galaxy Burn: the creatures that were there die (op, op2)', !H.bf('op').includes('Walking Corpse') && !H.bf('op2').includes('Walking Corpse'), [H.bf('op'), H.bf('op2')]);
  check('Galaxy Burn: the ones that entered this turn live', H.bf('op').includes('Llanowar Elves') && H.bf('me').includes('Grizzly Bears'), [H.bf('me'), H.bf('op')]);
  check('Galaxy Burn: no gap', !H.skips().length, H.skips());
});

console.log('Garna, the Bloodflame: put there from anywhere this turn');
row('Garna', () => {
  const H = mk({ me: ['Garna, the Bloodflame', 'Opt', 'Walking Corpse', 'Llanowar Elves'], op: ['Grizzly Bears'], op2: [] }, { ai: true, cards });
  H.put('me:Walking Corpse', 'graveyard');
  H.turn('op', {});
  H.turn('me', {});
  H.put('me:Llanowar Elves'); H.G('me').move(H.ref('me:Llanowar Elves').o, 'graveyard'); H.settle();
  H.cast('me:Garna, the Bloodflame');
  check('Garna: the creature put there this turn returns', H.z('me', 'hand').includes('Llanowar Elves'), H.z('me', 'hand'));
  check('Garna: the one put there an earlier turn stays', H.z('me', 'graveyard').includes('Walking Corpse'), H.z('me', 'graveyard'));
  check('Garna: no gap', !H.skips().length, H.skips());
});

console.log("Fortune Teller's Talent: cast from anywhere other than your hand");
row('Fortune Teller', () => {
  const H = mk({ me: ["Fortune Teller's Talent", 'Opt', 'Brainstorm'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), f = { text: 'cast from anywhere other than your hand' };
  const o = g.you.library.find(c => c.def.name === 'Opt'), b = g.you.library.find(c => c.def.name === 'Brainstorm');
  o.castFrom = 'library'; b.castFrom = 'hand'; o.zone = 'stack'; b.zone = 'stack';   // (T326: spells cast: on the stack; a card not yet cast is asked from the zone it is in, filter.js castZone)
  let sk = 0; const s0 = g.skip; g.skip = () => { sk++; };
  const src = g.you.library.find(c => c.def.name === "Fortune Teller's Talent");
  const a = F.matches(g, f, o, src), c = F.matches(g, f, b, src); g.skip = s0;
  check('Fortune Teller: cast from the library fits, from the hand does not', a && !c, [a, c]);
  check('Fortune Teller: no gap', sk === 0, sk);
});

console.log('Lock detectors: filter words read nowhere');
row('detectors', () => {
  const H = mk({ me: ['Endless Detour', "King Solomon's Frogs", 'Selective Obliteration', 'Lightning Bolt', 'Garna, the Bloodflame', 'Let the Galaxy Burn'], op: [], op2: [] }, { ai: true, cards });
  // T326: Endless Detour is read whole now (read/tuck.js spell_or_permanent gyCard, ownQual; rows in sim-part-t326): no filter gap
  { const u = L.useGaps(H.def('Endless Detour')); check('Endless Detour: no words:filter (read whole: T326)', !u.some(x => x.part === 'words:filter'), u); }
  // T326: Selective Obliteration is read whole now (read/exile.js 'colour_keep', rows in sim-part-t326): no filter gap
  { const u = L.useGaps(H.def('Selective Obliteration')); check('Selective Obliteration: no words:filter (read whole: T326)', !u.some(x => x.part === 'words:filter'), u); }
  { const u = L.useGaps(H.def("King Solomon's Frogs")); check("King Solomon's Frogs: read whole by read/exile.js eachOpp (T326)", !u.some(x => x.part === 'words:filter'), u); }
  for (const n of ['Lightning Bolt', 'Garna, the Bloodflame', 'Let the Galaxy Burn']) { const u = L.useGaps(H.def(n)); check(n + ': no filter gap', !u.some(x => x.part === 'words:filter'), u); }
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
