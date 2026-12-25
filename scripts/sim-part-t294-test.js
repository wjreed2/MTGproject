#!/usr/bin/env node
'use strict';
// Part test T294 (14 Dec, T289's undecided cards probed with a board state that really meets them), rows played on the
// three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t294-cards.json.
//   damage as infect  read/grant_keyword.js form 'player_infect_static': "[As long as …,] all damage is dealt to you as though
//                     its source had infect" (Phyrexian Unlife) makes damage to that player poison counters (120.3b) while its
//                     condition holds (Game#damageYou / #damageOpp through Game#playerStatic) (before: read as a plain keyword
//                     grant to a player that nothing applied: a 0-life player kept losing life, no poison)
//   amass credit      effects.js amass: "Amass Orcs 1. (… If you don't control an Army, create a 0/0 … first.)" filed as the
//                     counters with the reminder's token as their sub (Orcish Medicine): the Army made is that sub done (the
//                     deck check said "never reached"; the card worked)
//   granted on a copy effects.js grant_ability static_now: the grant done on a copy of the sub (Restless Spire's "During your
//                     turn, this creature has first strike") is credited to the sub (the deck check said "never reached")
const path = require('path');
const { mk } = require('./sim-seat-harness');
const C = require('../engine2/sim/coverage');
const cards = require(path.join(__dirname, 'fixtures/parts/t294-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const cov = (H, name, f) => {
  const g = H.G('me'), o = H.find('me:' + name, ['library', 'hand', 'graveyard']) || H.ref('me:' + name).o, d = o.frontDef || o.def;
  C.reset(); C.begin(d, g);
  try { f(); } finally { C.end(); }
  const recs = C.records(d, C.summarize(d, { hits: C.COV.hits, statics: C.COV.statics, listed: C.COV.listed, attempts: C.COV.notes.attempts }));
  C.reset(); return recs;
};

console.log('Phyrexian Unlife: at 0 or less life, damage to you is poison counters');
row('Unlife', () => {
  const H = mk({ me: ['Phyrexian Unlife'], op: ['Lightning Bolt'], op2: ['Lightning Bolt'] }, { ai: true, cards });
  H.put('me:Phyrexian Unlife'); H.G('me').you.life = 2;
  const recs = cov(H, 'Phyrexian Unlife', () => {
    H.cast('op:Lightning Bolt', { aim: 'player:me' });
    check('at 2 life the first Bolt is life loss (the condition is false)', H.G('me').you.life === -1 && !H.G('me').you.poison, [H.G('me').you.life, H.G('me').you.poison]);
    check('and the player is still in (cant_lose)', !H.G('me').over);
    H.cast('op2:Lightning Bolt', { aim: 'player:me' });
  });
  check('at -1 life the second Bolt is 3 poison counters, no life lost', H.G('me').you.poison === 3 && H.G('me').you.life === -1, [H.G('me').you.life, H.G('me').you.poison]);
  check('WHO: the opponents are untouched', H.G('op').you.life === 40 && H.G('op2').you.life === 40 && !H.G('op').you.poison && !H.G('op2').you.poison);
  check('the deck check sees every part working', recs.length === 0, recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Phyrexian Unlife: an opponent\'s Unlife does not change damage you are dealt; combat damage to its owner is poison');
row('Unlife opp', () => {
  const H = mk({ me: ['Phyrexian Unlife', 'Lightning Bolt'], op: ['Phyrexian Unlife', 'Lightning Bolt'], op2: [] }, { ai: true, cards });
  H.put('op:Phyrexian Unlife'); H.G('me').you.life = 5; H.G('op').you.life = 0;
  H.cast('me:Lightning Bolt', { aim: 'player:op' });
  check('my Bolt at the opponent with Unlife at 0 life: 3 poison (Game#damageOpp)', H.G('op').you.poison === 3 && H.G('op').you.life === 0, [H.G('op').you.life, H.G('op').you.poison]);
  H.cast('op:Lightning Bolt', { aim: 'player:me' });
  check('their Bolt at me (no Unlife): life loss', H.G('me').you.life === 2 && !H.G('me').you.poison, [H.G('me').you.life, H.G('me').you.poison]);
  check('WHO: op2 untouched', H.G('op2').you.life === 40 && !H.G('op2').you.poison);
});

console.log('Orcish Medicine: no Army -> a 0/0 Orc Army with a counter; the deck check credits the reminder');
row('Orcish', () => {
  const H = mk({ me: ['Orcish Medicine', 'Walking Corpse'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  H.put('me:Walking Corpse'); H.put('op:Hill Giant'); H.put('op2:Grizzly Bears');
  const recs = cov(H, 'Orcish Medicine', () => H.cast('me:Orcish Medicine', { aim: 'me:Walking Corpse' }));
  const army = H.G('me').bf.find(o => /Army/.test(o.def.name));
  check('an Orc Army 1/1 with one +1/+1 counter', !!army && army.counters['+1/+1'] === 1 && H.G('me').chars(army).power === 1, army && army.counters);
  const kw = H.kws('me:Walking Corpse');
  check('the creature gained lifelink or indestructible', kw.includes('lifelink') || kw.includes('indestructible'), kw);
  check('WHO: the opponents have no Army', H.bf('op').join() === 'Hill Giant' && H.bf('op2').join() === 'Grizzly Bears', [H.bf('op'), H.bf('op2')]);
  check('the reminder\'s no-Army token is not "never reached"', !recs.some(r => /If you don't control an Army/.test(r)), recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log('Restless Spire: "During your turn, this creature has first strike" on its controller\'s turn only');
row('Spire', () => {
  const H = mk({ me: ['Restless Spire'], op: ['Hill Giant'], op2: ['Grizzly Bears'] }, { ai: true, cards });
  H.put('me:Restless Spire'); H.put('op:Hill Giant'); H.put('op2:Grizzly Bears'); const o = H.ref('me:Restless Spire').o; o.tapped = false;
  const recs = cov(H, 'Restless Spire', () => {
    check('activated', H.activate('me:Restless Spire', 0, { pool: ['U', 'R'] }));
    H.t.active = H.G('me'); H.G('me').dirty();
    check('a 2/1 with first strike on my turn', H.pt('me:Restless Spire') === '2/1' && H.kws('me:Restless Spire').includes('first strike'), [H.pt('me:Restless Spire'), H.kws('me:Restless Spire')]);
    H.t.active = H.G('op'); H.G('me').dirty();
    check('no first strike on an opponent\'s turn', !H.kws('me:Restless Spire').includes('first strike'), H.kws('me:Restless Spire'));
  });
  check('WHO: the opponents\' creatures have no first strike', !H.kws('op:Hill Giant').includes('first strike') && !H.kws('op2:Grizzly Bears').includes('first strike'));
  check('"During your turn" is not "never reached"', !recs.some(r => /During your turn \(never reached\)/.test(r)), recs);
  check('no gaps', H.skips().length === 0, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
