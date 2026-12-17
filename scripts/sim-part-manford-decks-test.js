#!/usr/bin/env node
'use strict';
// Part test (16 Dec): the cards that kept three of Manford's decks (Elfs, Chulane, Xyris) from passing the deck check, played on
// the three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/manford-decks-cards.json.
//   it gains (if)    read/grant_keyword.js: "If it's an artifact creature, it gains trample" (Built to Smash), "If it's legendary,
//                    it also gains trample" (Gimli's Fury): the grant behind a condition on the target goes to that target
//                    (before: nothing gained trample, silently), and only when the condition holds
//   from among them  read/reanimate.js 'revealed' rd.any: "Reveal the top X cards … You may put any number of permanent cards with
//                    mana value X or less from among them onto the battlefield. Then put all cards revealed this way that
//                    weren't put onto the battlefield into your graveyard" (Genesis Wave) (before: the pick looked in the
//                    graveyard, nothing entered and every revealed card was milled)
//   countered        effects.js: Memory Lapse's "If that spell is countered this way, put it on top" — the countered spell on top
//                    of its owner's library (and the deck check's coverage credits the branch: engine2/sim/coverage.js credit)
//   card pass        lib/playtest/card-pass.js (coverage, primed): "target attacking creature" is cast in a combat; the "itIs"
//                    scenario (every creature legendary / an artifact); an artifact on each opponent for "destroy target artifact
//                    that player controls"; X = 3 with a costlier card on top for "mana value X or less from among them"
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/manford-decks-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const attacking = (H, s) => { const { g, o } = H.ref(s); o.attacking = true; g.combat = { attackers: [o], declared: [o], index: 1 }; g.attackPlan = new Map([[o, g.opps[0]]]); return o; };

console.log('Built to Smash: +3/+3, and trample if it is an artifact creature');
row('Built to Smash, artifact', () => {
  const H = mk({ me: ['Built to Smash', 'Ornithopter'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Ornithopter'); attacking(H, 'me:Ornithopter');
  H.cast('me:Built to Smash', { aim: 'me:Ornithopter' });
  check('Smash: Ornithopter 3/5', H.pt('me:Ornithopter') === '3/5', H.pt('me:Ornithopter'));
  check('Smash: Ornithopter gains trample', H.kws('me:Ornithopter').includes('trample'), H.kws('me:Ornithopter'));
  check('Smash: no gap', !H.skips().length, H.skips());
});
row('Built to Smash, not an artifact', () => {
  const H = mk({ me: ['Built to Smash', 'Llanowar Elves'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Llanowar Elves'); attacking(H, 'me:Llanowar Elves');
  H.cast('me:Built to Smash', { aim: 'me:Llanowar Elves' });
  check('Smash (Elves): 4/4', H.pt('me:Llanowar Elves') === '4/4', H.pt('me:Llanowar Elves'));
  check('Smash (Elves): no trample', !H.kws('me:Llanowar Elves').includes('trample'), H.kws('me:Llanowar Elves'));
});

console.log("Gimli's Fury: +3/+2, and trample if it is legendary");
row("Gimli's Fury, legendary", () => {
  const H = mk({ me: ["Gimli's Fury", 'Isamaru, Hound of Konda', 'Llanowar Elves'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Isamaru, Hound of Konda'); H.put('me:Llanowar Elves');
  H.cast("me:Gimli's Fury", { aim: 'me:Isamaru, Hound of Konda' });
  check('Fury: Isamaru 5/4', H.pt('me:Isamaru, Hound of Konda') === '5/4', H.pt('me:Isamaru, Hound of Konda'));
  check('Fury: Isamaru gains trample', H.kws('me:Isamaru, Hound of Konda').includes('trample'), H.kws('me:Isamaru, Hound of Konda'));
  check('Fury: the Elves untouched', H.pt('me:Llanowar Elves') === '1/1' && !H.kws('me:Llanowar Elves').includes('trample'), [H.pt('me:Llanowar Elves'), H.kws('me:Llanowar Elves')]);
});
row("Gimli's Fury, not legendary", () => {
  const H = mk({ me: ["Gimli's Fury", 'Llanowar Elves'], op: ['Walking Corpse'], op2: [] }, { ai: true, cards });
  H.put('me:Llanowar Elves');
  H.cast("me:Gimli's Fury", { aim: 'me:Llanowar Elves' });
  check('Fury (Elves): 4/3, no trample', H.pt('me:Llanowar Elves') === '4/3' && !H.kws('me:Llanowar Elves').includes('trample'), [H.pt('me:Llanowar Elves'), H.kws('me:Llanowar Elves')]);
});

console.log('Genesis Wave: the revealed permanents with mana value X or less enter, the rest go to the graveyard');
row('Genesis Wave', () => {
  const H = mk({ me: ['Genesis Wave', 'Llanowar Elves', 'Craterhoof Behemoth', 'Sol Ring', 'Divination', 'Elvish Mystic', 'Forest'], op: [], op2: [] }, { ai: true, cards });
  const g = H.G('me'), lib = g.you.library, top = ['Llanowar Elves', 'Craterhoof Behemoth', 'Sol Ring', 'Divination'];
  for (const n of top.slice().reverse()) { const o = lib.find(x => x.def.name === n); lib.splice(lib.indexOf(o), 1); lib.unshift(o); }
  H.cast('me:Genesis Wave', { x: 4 });
  const bf = H.bf('me');
  check('Wave: Llanowar Elves and Sol Ring entered', bf.includes('Llanowar Elves') && bf.includes('Sol Ring'), bf);
  check('Wave: Craterhoof (mana value 8) did not', !bf.includes('Craterhoof Behemoth'), bf);
  const gy = H.z('me', 'graveyard');
  check('Wave: Craterhoof and Divination into the graveyard', gy.includes('Craterhoof Behemoth') && gy.includes('Divination'), gy);
  check('Wave: no gap', !H.skips().length, H.skips());
});

console.log('Memory Lapse: the countered spell goes on top of its owner\'s library');
row('Memory Lapse', () => {
  const H = mk({ me: ['Memory Lapse'], op: ['Divination', 'Forest'], op2: [] }, { ai: true, cards });
  H.t.running = true;   // (held on the stack: the table resolves nothing until both are cast)
  const div = H.cast('op:Divination', { hold: true });
  check('Lapse: Divination on the stack', div && div.zone === 'stack', div && div.zone);
  H.cast('me:Memory Lapse', { aim: div, hold: true });
  H.t.running = false; H.settle();
  const lib = H.G('op').you.library;
  check('Lapse: Divination on top of its owner\'s library', lib[0] === div, [div.zone, lib.slice(0, 2).map(o => o.def.name)]);
  check('Lapse: not in the graveyard', !H.z('op', 'graveyard').includes('Divination'), H.z('op', 'graveyard'));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
