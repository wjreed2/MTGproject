#!/usr/bin/env node
'use strict';
// Part test T316 (14 Dec, batch words:replacement of the cards in real users' decks), rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t316-cards.json.
//   choose_player  read/replacement.js: "As <card> enters, choose a player" read by read/choose.js (def.rdChoose, Game#_entered
//                  obj.chosenPlayer), now also when the line names a legendary card by its short name before " the "
//                  (Saskia the Unyielding) and when the line goes on "~ has protection from the chosen player" (True-Name
//                  Nemesis: read/grant_keyword.js protChosenPlayer)
//   prevent_host   read/prevent_damage.js: "If equipped creature would be dealt damage, prevent that damage and put that many +1/+1
//                  counters on it" (Panther Habit): "it" is the damaged host, never the Equipment; the self form (Anti-Venom) unchanged
//   remove_enter   read/replacement.js: "As ~ enters, remove all counters from all permanents. ~ enters with a +1/+1 counter on it
//                  for each counter removed this way" (Thief of Blood): every seat's counters go, the count carries (Game#_entered)
//   die_rider      read/replacement.js RIDER: "If a creature an opponent controls would die, instead exile it and put a number of
//                  +1/+1 counters equal to that creature's power on ~" (Ravenous Slime): power as it last existed (ctx.evt.obj)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t316-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { console.log(label); try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const noGap = H => check('no gaps', H.skips().length === 0, H.skips());
const L = require('./playtest-card-lock.js');
const words = (H, n) => [...L.partsOf(H.def(n))].filter(p => /^words:/.test(p));

row('Saskia the Unyielding (person chooses op2): op is hit by a creature, op2 takes that much again; its controller nothing', () => {
  const H = mk({ me: ['Saskia the Unyielding', 'Gray Ogre'], op: ['Wind Drake'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Saskia the Unyielding').length === 0, words(H, 'Saskia the Unyielding'));
  H.put('me:Gray Ogre'); H.ans.targets = 'player:2';
  H.cast('me:Saskia the Unyielding');
  check('the person was asked to choose a player', H.asked.some(q => /Saskia the Unyielding: choose a player/.test(q)), H.asked);
  const l0 = H.life();
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('WHO: op took 2 combat, op2 took 2 from Saskia, me unchanged', H.life() === 'me=40 op=38 op2=38', [l0, H.life()]);
  noGap(H);
});

row('Saskia the Unyielding (person chooses op): damage to op is dealt to op again, op2 untouched', () => {
  const H = mk({ me: ['Saskia the Unyielding', 'Gray Ogre'], op: ['Wind Drake'], op2: ['Hill Giant'] }, { cards });
  H.put('me:Gray Ogre'); H.ans.targets = 'player:1';
  H.cast('me:Saskia the Unyielding');
  H.turn('me', { attack: [['me:Gray Ogre', 'op']] });
  check('WHO: op took 2 + 2, op2 and me unchanged', H.life() === 'me=40 op=36 op2=40', H.life());
  noGap(H);
});

row('True-Name Nemesis (person chooses op2): op2 cannot block it, op can', () => {
  const H = mk({ me: ['True-Name Nemesis'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'True-Name Nemesis').length === 0, words(H, 'True-Name Nemesis'));
  H.put('op:Hill Giant'); H.put('op2:Hill Giant'); H.ans.targets = 'player:2';
  H.cast('me:True-Name Nemesis'); H.ref('me:True-Name Nemesis').o.sick = false;
  H.turn('me', { attack: [['me:True-Name Nemesis', 'op2']] }, { op2: { blocks: { 'op2:Hill Giant': 'me:True-Name Nemesis' } } });
  check('WHO: op2 (chosen) could not block: took 3', H.life() === 'me=40 op=40 op2=37' && H.bf('op2').some(n => /^Hill Giant/.test(n)), [H.life(), H.bf('op2')]);
  H.t.round++;
  for (const o of H.G('me').bf) { o.tapped = false; o.sick = false; } H.G('me').dirty && H.G('me').dirty();
  H.turn('me', { attack: [['me:True-Name Nemesis', 'op']] }, { op: { blocks: { 'op:Hill Giant': 'me:True-Name Nemesis' } } });
  check('WHO: op (not chosen) blocked it: no damage to op', H.life() === 'me=40 op=40 op2=37', H.life());
  noGap(H);
});

row('True-Name Nemesis (AI): it chooses an opponent, never itself', () => {
  const H = mk({ me: ['True-Name Nemesis'], op: ['Wind Drake'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.cast('me:True-Name Nemesis');
  const p = H.ref('me:True-Name Nemesis').o.chosenPlayer;
  check('chose an opponent', !!p && p !== H.G('me') && [H.G('op'), H.G('op2')].includes(p.game || p), p && (p.game || p).name);
  noGap(H);
});

row('Panther Habit: damage to the equipped creature becomes +1/+1 counters on it; the Equipment and the source get none', () => {
  const H = mk({ me: ['Panther Habit', 'Gray Ogre'], op: ['Lightning Bolt'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Panther Habit').length === 0, words(H, 'Panther Habit'));
  H.put('me:Panther Habit'); H.put('me:Gray Ogre'); H.put('op2:Hill Giant');
  check('equip', H.activate('me:Panther Habit', 0, { aim: 'me:Gray Ogre', pool: ['C', 'C'] }) === true);
  H.aim(H.G('op'), 'me:Gray Ogre'); H.cast('op:Lightning Bolt', { aim: 'me:Gray Ogre' });
  check('Gray Ogre lives with three +1/+1 counters (5/5)', H.ctr('me:Gray Ogre') === 3 && H.pt('me:Gray Ogre') === '5/5', [H.ctr('me:Gray Ogre'), H.pt('me:Gray Ogre'), H.log(/Ogre|Bolt|Habit/)]);
  check('WHO: no counter on Panther Habit nor on op2\'s creature', !(H.ref('me:Panther Habit').o.counters || {})['+1/+1'] && H.ctr('op2:Hill Giant') === 0, [H.ctr('me:Panther Habit'), H.ctr('op2:Hill Giant')]);
  noGap(H);
});

row('Panther Habit: unequipped creatures take damage as usual', () => {
  const H = mk({ me: ['Panther Habit', 'Gray Ogre'], op: ['Lightning Bolt'], op2: ['Hill Giant'] }, { cards });
  H.put('me:Panther Habit'); H.put('me:Gray Ogre');
  H.aim(H.G('op'), 'me:Gray Ogre'); H.cast('op:Lightning Bolt', { aim: 'me:Gray Ogre' });
  check('Gray Ogre died', H.z('me', 'graveyard').includes('Gray Ogre'), [H.bf('me'), H.z('me', 'graveyard')]);
  noGap(H);
});

row('Anti-Venom (self form unchanged): damage to it becomes counters on it', () => {
  const H = mk({ me: ['Anti-Venom, Horrifying Healer'], op: ['Lightning Bolt'], op2: [] }, { cards });
  H.put('me:Anti-Venom, Horrifying Healer');
  H.aim(H.G('op'), 'me:Anti-Venom, Horrifying Healer'); H.cast('op:Lightning Bolt', { aim: 'me:Anti-Venom, Horrifying Healer' });
  check('three +1/+1 counters on Anti-Venom', H.ctr('me:Anti-Venom, Horrifying Healer') === 3, H.ctr('me:Anti-Venom, Horrifying Healer'));
  noGap(H);
});

row('Thief of Blood: every seat\'s counters are removed; it enters with that many +1/+1 counters', () => {
  const H = mk({ me: ['Thief of Blood', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Wind Drake'] }, { cards });
  check('reading: no words part', words(H, 'Thief of Blood').length === 0, words(H, 'Thief of Blood'));
  H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Wind Drake');
  const add = (s, k, n) => { const { g, o } = H.ref(s); g.addCounter(o, k, n); H.settle(); };
  add('me:Gray Ogre', '+1/+1', 1); add('op:Hill Giant', '+1/+1', 2); add('op2:Wind Drake', '-1/-1', 1);
  H.cast('me:Thief of Blood');
  check('Thief of Blood has four +1/+1 counters (5/5)', H.ctr('me:Thief of Blood') === 4 && H.pt('me:Thief of Blood') === '5/5', [H.ctr('me:Thief of Blood'), H.pt('me:Thief of Blood')]);
  check('WHO: no counters left on any seat\'s creature', H.ctr('me:Gray Ogre') === 0 && H.ctr('op:Hill Giant') === 0 && H.ctr('op2:Wind Drake', '-1/-1') === 0, [H.ctr('me:Gray Ogre'), H.ctr('op:Hill Giant'), H.ctr('op2:Wind Drake', '-1/-1')]);
  noGap(H);
});

row('Thief of Blood: no counters anywhere, it enters with none', () => {
  const H = mk({ me: ['Thief of Blood', 'Gray Ogre'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Gray Ogre'); H.put('op:Hill Giant');
  H.cast('me:Thief of Blood');
  check('1/1, no counters', H.ctr('me:Thief of Blood') === 0 && H.pt('me:Thief of Blood') === '1/1', [H.ctr('me:Thief of Blood'), H.pt('me:Thief of Blood')]);
  noGap(H);
});

row('Ravenous Slime: an opponent\'s dying creature is exiled; Slime gets counters equal to its last power; its controller\'s own dies normally', () => {
  const H = mk({ me: ['Ravenous Slime', 'Lightning Bolt x3', 'Wind Drake'], op: ['Gray Ogre'], op2: ['Wind Drake'] }, { cards });
  check('reading: no words part', words(H, 'Ravenous Slime').length === 0, words(H, 'Ravenous Slime'));
  H.put('me:Ravenous Slime'); H.put('me:Wind Drake'); H.put('op:Gray Ogre'); H.put('op2:Wind Drake');
  { const { g, o } = H.ref('op:Gray Ogre'); g.addCounter(o, '+1/+1', 1); H.settle(); }   // 3/3
  H.cast('me:Lightning Bolt', { aim: 'op:Gray Ogre' });
  check('op: Gray Ogre exiled, not in the graveyard', H.z('op', 'exile').includes('Gray Ogre') && !H.z('op', 'graveyard').includes('Gray Ogre'), [H.z('op', 'exile'), H.z('op', 'graveyard')]);
  check('Slime has three +1/+1 counters (its last power, counter included)', H.ctr('me:Ravenous Slime') === 3, H.ctr('me:Ravenous Slime'));
  H.cast('me:Lightning Bolt', { aim: 'op2:Wind Drake' });
  check('WHO: op2 is an opponent too: exiled, +2', H.z('op2', 'exile').includes('Wind Drake') && H.ctr('me:Ravenous Slime') === 5, [H.z('op2', 'exile'), H.ctr('me:Ravenous Slime')]);
  H.cast('me:Lightning Bolt', { aim: 'me:Wind Drake' });
  check('WHO: its controller\'s creature dies to the graveyard, no counters', H.z('me', 'graveyard').includes('Wind Drake') && H.ctr('me:Ravenous Slime') === 5, [H.z('me', 'graveyard'), H.ctr('me:Ravenous Slime')]);
  noGap(H);
});

row('Kalitas (the rider form unchanged): an opponent\'s creature is exiled and its controller gets a Zombie', () => {
  const H = mk({ me: ['Kalitas, Traitor of Ghet', 'Lightning Bolt'], op: ['Gray Ogre'], op2: [] }, { cards });
  H.put('me:Kalitas, Traitor of Ghet'); H.put('op:Gray Ogre');
  H.cast('me:Lightning Bolt', { aim: 'op:Gray Ogre' });
  check('exiled, a Zombie for me, none for op', H.z('op', 'exile').includes('Gray Ogre') && H.bf('me').filter(n => /Zombie/.test(n)).length === 1 && !H.bf('op').some(n => /Zombie/.test(n)), [H.z('op', 'exile'), H.bf('me'), H.bf('op')]);
  noGap(H);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
