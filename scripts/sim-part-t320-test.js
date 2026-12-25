#!/usr/bin/env node
'use strict';
// Part test T320 (14 Dec, batch words:gain_control of the cards in real users' decks), rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t320-cards.json.
//   you_gain     read/gain_control.js: "you gain control of target creature / that creature" read as "gain control of",
//                "… and it gains haste" as rd.haste (Grab the Reins)
//   tgt_counter  dur "for as long as it has a shield counter on it" (Shield Broker): control ends when the counter goes;
//                "that creature" after a step that sets no ctx.last is the ability's one target (effects.js case 'it')
//   random_opp   give: "target opponent chosen at random gains control of this enchantment" (Witch Hunt)
//   removed_ctl  give: "exile target … If you do, its controller gains control of this enchantment" (Act of Authority)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t320-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { console.log(label); try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const noGap = H => check('no gaps', H.skips().length === 0, H.skips());
const L = require('./playtest-card-lock.js');
const words = (H, n) => [...L.partsOf(H.def(n))].filter(p => /^words:/.test(p));
const has = (H, seat, n) => H.bf(seat).some(x => x.replace(/\(T\)$/, '') === n);

row('Shield Broker (person aims at op\'s Hill Giant): me controls it with a shield counter; op2 untouched; the counter goes, op gets it back', () => {
  const H = mk({ me: ['Shield Broker'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  check('reading: no words part', words(H, 'Shield Broker').length === 0, words(H, 'Shield Broker'));
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); H.ans.targets = ['Hill Giant'];
  H.cast('me:Shield Broker');
  check('the person chose the target', H.asked.some(q => /Choose a target to put counters on/.test(q)), H.asked);
  check('WHO: me controls Hill Giant, op does not; op2 keeps Gray Ogre', has(H, 'me', 'Hill Giant') && !has(H, 'op', 'Hill Giant') && has(H, 'op2', 'Gray Ogre'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('it has a shield counter', H.ctr('me:Hill Giant', 'shield') === 1, H.ctr('me:Hill Giant', 'shield'));
  const hg = H.ref('me:Hill Giant').o; H.G('me').shieldCounter(hg, 'destroyed'); H.settle();
  check('the counter is gone: control returns to op', has(H, 'op', 'Hill Giant') && !has(H, 'me', 'Hill Giant'), [H.bf('me'), H.bf('op')]);
  noGap(H);
});

row('Shield Broker (AI seat op2 casts it at me\'s creature): op2 gains control, op unaffected', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Gray Ogre'], op2: ['Shield Broker'] }, { cards });
  H.put('me:Hill Giant'); H.put('op:Gray Ogre');
  H.cast('op2:Shield Broker', { aim: 'me:Hill Giant' });
  check('WHO: op2 controls Hill Giant, me lost it, op keeps Gray Ogre', has(H, 'op2', 'Hill Giant') && !has(H, 'me', 'Hill Giant') && has(H, 'op', 'Gray Ogre'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  noGap(H);
});

row('Grab the Reins mode 1 (person): op\'s Hill Giant is mine with haste until end of turn, then goes back to op', () => {
  const H = mk({ me: ['Grab the Reins'], op: ['Hill Giant'], op2: ['Gray Ogre'] }, { cards });
  check('reading: no words part', words(H, 'Grab the Reins').length === 0, words(H, 'Grab the Reins'));
  H.put('op:Hill Giant'); H.put('op2:Gray Ogre'); H.ans.targets = ['Hill Giant']; H.ans.modes = [0];
  H.cast('me:Grab the Reins');
  check('WHO: me controls Hill Giant; op2 keeps Gray Ogre', has(H, 'me', 'Hill Giant') && !has(H, 'op', 'Hill Giant') && has(H, 'op2', 'Gray Ogre'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('it has haste', H.kws('me:Hill Giant').includes('haste'), H.kws('me:Hill Giant'));
  H.turn('me', {});
  check('end of turn: back to op', has(H, 'op', 'Hill Giant') && !has(H, 'me', 'Hill Giant'), [H.bf('me'), H.bf('op')]);
});

row('Grab the Reins mode 1 (AI seat op takes op2\'s creature)', () => {
  const H = mk({ me: ['Hill Giant'], op: ['Grab the Reins'], op2: ['Gray Ogre'] }, { cards });
  H.put('me:Hill Giant'); H.put('op2:Gray Ogre');
  H.cast('op:Grab the Reins', { aim: 'op2:Gray Ogre', modes: [0], pool: ['R', 'C', 'C', 'C'] });   // (not enough mana to entwine)
  check('WHO: op controls Gray Ogre, op2 lost it, me keeps Hill Giant', has(H, 'op', 'Gray Ogre') && !has(H, 'op2', 'Gray Ogre') && has(H, 'me', 'Hill Giant'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
});

for (const seed of [5, 11, 23]) row('Witch Hunt (seed ' + seed + '): 4 damage to me at upkeep; at end step a random opponent gains control, never me', () => {
  const H = mk({ me: ['Witch Hunt'], op: [], op2: [] }, { cards, seed });
  check('reading: no words part', words(H, 'Witch Hunt').length === 0, words(H, 'Witch Hunt'));
  H.put('me:Witch Hunt');
  H.turn('me', {});
  check('me took 4', H.life() === 'me=36 op=40 op2=40', H.life());
  const at = ['op', 'op2'].filter(s => has(H, s, 'Witch Hunt'));
  check('WHO: exactly one opponent controls it, me does not', at.length === 1 && !has(H, 'me', 'Witch Hunt'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  check('the choice is logged as random', H.log(/at random/).length >= 1, H.log(null, 8));
  noGap(H);
});

row('Act of Authority (person exiles op2\'s Sol Ring at upkeep): op2 gains control of it; op keeps Pacifism', () => {
  const H = mk({ me: ['Act of Authority'], op: ['Pacifism'], op2: ['Sol Ring'] }, { cards });
  check('reading: no words part', words(H, 'Act of Authority').length === 0, words(H, 'Act of Authority'));
  H.put('me:Act of Authority'); H.put('op2:Sol Ring'); H.put('op:Pacifism'); H.ans.targets = ['Sol Ring']; H.ans.may = true;
  H.turn('me', {});
  check('Sol Ring exiled', H.z('op2', 'exile').includes('Sol Ring'), H.z('op2', 'exile'));
  check('WHO: op2 controls Act of Authority; me and op do not; op keeps Pacifism', has(H, 'op2', 'Act of Authority') && !has(H, 'me', 'Act of Authority') && !has(H, 'op', 'Act of Authority') && has(H, 'op', 'Pacifism'), [H.bf('me'), H.bf('op'), H.bf('op2')]);
  noGap(H);
});

row('Act of Authority (person declines the exile): it stays mine', () => {
  const H = mk({ me: ['Act of Authority'], op: ['Pacifism'], op2: [] }, { cards });
  H.put('me:Act of Authority'); H.put('op:Pacifism'); H.ans.targets = ['Pacifism']; H.ans.may = false;
  H.turn('me', {});
  check('nothing exiled, still mine', has(H, 'me', 'Act of Authority') && has(H, 'op', 'Pacifism'), [H.bf('me'), H.bf('op')]);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
