#!/usr/bin/env node
'use strict';
// Part test T322 (14 Dec, batches words:remove_counter and words:reveal of the cards in real users' decks), rows played on the
// three-seat table of scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t322-cards.json.
//   until_mv     read/reveal.js: "reveal cards ... until you reveal a nonland card with mana value 3 or greater" (find.mv, a fixed
//                bound compared by read/reveal.js fits)
//   reveal_hit   read/exile.js (silent-fault class): "Exile that card [with N time counters on it] [and put the rest on the
//                bottom ...]" after a reveal-until exiles the card the reveal stopped on (ctx.revealHit), not the top card
//   rc_tail      read/remove_counter.js: "remove those counters and untap it" (Prize Pig), "remove all +1/+1 counters from
//                Ashling, and it deals that much damage ..." (the legendary short name is ~; "that much" after a remove_counter
//                step is the number removed: read/damage.js muchFrom 'removed')
//   rc_or        read/remove_counter.js: "put a plague counter on this artifact or remove a plague counter from it" (Plague
//                Boiler's choice): the remove half is from this permanent; "remove a +1/+1 counter from Crovax" (short name)
//   until_die    read/reveal.js: "until you reveal a creature card with mana value equal to the result" after "Roll a d8" (Bag of
//                Tricks: ctx.dieResult)
//   until_kw     read/reveal.js: "a Doctor card, a card with doctor's companion, or a Vehicle card" (An Unearthly Child: find.orKw)
//   pick_show    read/reveal.js: "reveal up to one basic land card from among them, then put that card on top ... and the rest on
//                the bottom" (Fertile Thicket): any kind descOf reads
//   hand_x       read/reveal.js: "you may reveal X black cards in your hand. If you do, target creature gets -X/-X" (Nightshade
//                Assassin): X = the number revealed (ctx.x)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t322-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { console.log(label); try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const noGap = H => check('no gaps', H.skips().length === 0, H.skips());
const L = require('./playtest-card-lock.js');
const words = (H, n) => [...L.partsOf(H.def(n))].filter(p => /^words:/.test(p));
// a card of the seat's deck to the top of its library
const top = (H, s) => { const g = H.G(s.split(':')[0]); const o = H.find(s, ['library', 'hand', 'graveyard', 'exile']); g.you[o.zone].splice(g.you[o.zone].indexOf(o), 1); o.zone = 'library'; g.you.library.unshift(o); return o; };

row('Sibylline Soothsayer: reveals past a 1-drop to Shivan Dragon, exiles THAT card with three time counters and suspend; the rest to the bottom', () => {
  const H = mk({ me: ['Sibylline Soothsayer', 'Llanowar Elves', 'Shivan Dragon'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Sibylline Soothsayer').length === 0, words(H, 'Sibylline Soothsayer'));
  top(H, 'me:Shivan Dragon'); top(H, 'me:Llanowar Elves');
  H.cast('me:Sibylline Soothsayer');
  const me = H.G('me'), sh = me.you.exile.find(o => o.def.name === 'Shivan Dragon');
  check('Shivan Dragon exiled with 3 time counters, suspended', !!sh && (sh.counters || {}).time === 3 && me.suspendedNow(sh), [H.z('me', 'exile'), sh && sh.counters]);
  check('Llanowar Elves (mana value 1) not exiled: at the bottom of the library', !H.z('me', 'exile').includes('Llanowar Elves') && H.z('me', 'library').slice(-1)[0] === 'Llanowar Elves', [H.z('me', 'exile'), H.z('me', 'library').slice(-2)]);
  check('WHO: no other seat lost a card to exile', H.z('op', 'exile').length === 0 && H.z('op2', 'exile').length === 0);
  noGap(H);
});

row('Creative Technique: the land on top is skipped, the nonland card found is exiled and cast free; the lands go to the bottom', () => {
  const H = mk({ me: ['Creative Technique', 'Shivan Dragon'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  H.ans.may = false; H.ans.may_cast = true;
  const me = H.G('me'); me.shuffle = a => a;   // the library stays in this order
  top(H, 'me:Shivan Dragon'); const fs = me.you.library.filter(o => o.def.name === 'Forest').slice(0, 2); for (const o of fs) { me.you.library.splice(me.you.library.indexOf(o), 1); me.you.library.unshift(o); }
  H.cast('me:Creative Technique');
  check('Shivan Dragon (not the Forest on top) was exiled and cast free', H.bf('me').includes('Shivan Dragon') && !H.z('me', 'exile').includes('Forest'), [H.bf('me'), H.z('me', 'exile')]);
  check('the two Forests revealed went to the bottom', fs.every(o => me.you.library.slice(-2).includes(o)), H.z('me', 'library').slice(-3));
  noGap(H);
});

row('Prize Pig: 3 life gained = 3 ribbon counters, then all removed and the Pig untaps', () => {
  const H = mk({ me: ['Prize Pig', 'Healing Salve'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Prize Pig').length === 0, words(H, 'Prize Pig'));
  H.put('me:Prize Pig'); const p = H.ref('me:Prize Pig').o; p.tapped = true; H.G('me').dirty();
  H.ans.target_player = 'me'; H.cast('me:Healing Salve', { modes: [0] });
  check('no ribbon counters left, untapped, 43 life', !(p.counters || {}).ribbon && !p.tapped && H.life() === 'me=43 op=40 op2=40', [p.counters, p.tapped, H.life()]);
  noGap(H);
});

row('Prize Pig: 2 life gained = 2 counters stay, the Pig stays tapped', () => {
  const H = mk({ me: ['Prize Pig', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  H.put('me:Prize Pig'); const p = H.ref('me:Prize Pig').o; p.tapped = true; H.G('me').dirty();
  H.G('me').gainLife(2); H.settle();
  check('2 ribbon counters, still tapped', (p.counters || {}).ribbon === 2 && p.tapped, [p.counters, p.tapped]);
  noGap(H);
});

row('Ashling the Pilgrim: the third activation removes its three +1/+1 counters and deals 3 to each creature and each player', () => {
  const H = mk({ me: ['Ashling the Pilgrim', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Shivan Dragon'] }, { cards });
  check('reading: no words part', words(H, 'Ashling the Pilgrim').length === 0, words(H, 'Ashling the Pilgrim'));
  H.put('me:Ashling the Pilgrim'); H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Shivan Dragon');
  H.activate('me:Ashling the Pilgrim', 0, { pool: ['R', 'R'] }); H.activate('me:Ashling the Pilgrim', 0, { pool: ['R', 'R'] });
  check('two activations: two counters, nobody hurt', H.ctr('me:Ashling the Pilgrim') === 2 && H.life() === 'me=40 op=40 op2=40', [H.ctr('me:Ashling the Pilgrim'), H.life()]);
  H.activate('me:Ashling the Pilgrim', 0, { pool: ['R', 'R'] });
  check('WHO: every player took 3, its controller too', H.life() === 'me=37 op=37 op2=37', H.life());
  check('Ashling (1/1 again), Gray Ogre and Hill Giant died; Shivan Dragon lives with 3 damage', !H.bf('me').length && !H.bf('op').some(n => /Hill Giant/.test(n)) && H.bf('op2').includes('Shivan Dragon') && H.ref('op2:Shivan Dragon').o.damage === 3, [H.bf('me'), H.bf('op'), H.bf('op2')]);
  noGap(H);
});

row('Plague Boiler (the person): chooses to remove a plague counter: one fewer, nothing destroyed', () => {
  const H = mk({ me: ['Plague Boiler'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Plague Boiler').length === 0, words(H, 'Plague Boiler'));
  H.put('me:Plague Boiler'); H.put('op:Hill Giant'); const b = H.ref('me:Plague Boiler').o; b.counters = { plague: 2 };
  H.ans.modes = [1];
  H.activate('me:Plague Boiler', 0, { pool: ['C', 'B', 'G'] });
  check('the person was asked which', H.asked.some(q => /Plague Boiler: choose one mode/.test(q)), H.asked);
  check('1 plague counter, Hill Giant alive', b.counters.plague === 1 && H.bf('op').includes('Hill Giant'), [b.counters, H.bf('op')]);
  noGap(H);
});

row('Plague Boiler (the person): chooses to put the third counter: it is sacrificed and every nonland permanent destroyed', () => {
  const H = mk({ me: ['Plague Boiler'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  H.put('me:Plague Boiler'); H.put('op:Hill Giant'); const b = H.ref('me:Plague Boiler').o; b.counters = { plague: 2 };
  H.ans.modes = [0];
  H.activate('me:Plague Boiler', 0, { pool: ['C', 'B', 'G'] });
  check('Boiler gone and Hill Giant destroyed', !H.bf('me').includes('Plague Boiler') && !H.bf('op').includes('Hill Giant'), [H.bf('me'), H.bf('op')]);
  noGap(H);
});

row('Crovax the Cursed: upkeep, the person declines to sacrifice: one +1/+1 counter removed', () => {
  const H = mk({ me: ['Crovax the Cursed', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Crovax the Cursed').length === 0, words(H, 'Crovax the Cursed'));
  H.put('me:Crovax the Cursed'); H.put('me:Llanowar Elves'); const c = H.ref('me:Crovax the Cursed').o; c.counters = { '+1/+1': 2 };
  H.ans.may = false; H.turn('me', {});
  check('asked; 1 counter left; Elves kept', H.asked.some(q => /Crovax the Cursed: you may sacrifice a creature/.test(q)) && c.counters['+1/+1'] === 1 && H.bf('me').includes('Llanowar Elves'), [H.asked, c.counters, H.bf('me')]);
  noGap(H);
});

row('Crovax the Cursed: upkeep, the person sacrifices Llanowar Elves: one +1/+1 counter put', () => {
  const H = mk({ me: ['Crovax the Cursed', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  H.put('me:Crovax the Cursed'); H.put('me:Llanowar Elves'); const c = H.ref('me:Crovax the Cursed').o; c.counters = { '+1/+1': 2 };
  H.ans.may = true; H.ans.sacrifice = ['Llanowar Elves']; H.turn('me', {});
  check('3 counters; Elves gone', c.counters['+1/+1'] === 3 && !H.bf('me').includes('Llanowar Elves'), [c.counters, H.bf('me')]);
  noGap(H);
});

row('Bag of Tricks: rolls a 3, reveals past Llanowar Elves (1) to Gray Ogre (3), puts it onto the battlefield; Elves to the bottom', () => {
  const H = mk({ me: ['Bag of Tricks', 'Llanowar Elves', 'Shivan Dragon', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Bag of Tricks').length === 0, words(H, 'Bag of Tricks'));
  H.put('me:Bag of Tricks'); top(H, 'me:Shivan Dragon'); top(H, 'me:Gray Ogre'); top(H, 'me:Llanowar Elves');
  H.t.rng = () => 0.3; H.G('me').rng = () => 0.3;   // d8 = 3
  H.activate('me:Bag of Tricks', 0, { pool: ['C', 'C', 'C', 'C', 'G'] });
  check('rolled 3', H.log(/rolled/).some(l => /rolled 3 \(d8\)/.test(l)), H.log(/rolled/));
  check('Gray Ogre on the battlefield, Shivan Dragon still in the library, Elves at the bottom', H.bf('me').includes('Gray Ogre') && H.z('me', 'library').includes('Shivan Dragon') && H.z('me', 'library').slice(-1)[0] === 'Llanowar Elves', [H.bf('me'), H.z('me', 'library').slice(-2)]);
  noGap(H);
});

row('An Unearthly Child: chapter I reveals past Llanowar Elves to Rose Tyler (doctor\'s companion), into the hand', () => {
  const H = mk({ me: ['An Unearthly Child', 'Llanowar Elves', 'Rose Tyler', "Smuggler's Copter"], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'An Unearthly Child').length === 0, words(H, 'An Unearthly Child'));
  top(H, "me:Smuggler's Copter"); top(H, 'me:Rose Tyler'); top(H, 'me:Llanowar Elves');
  H.cast('me:An Unearthly Child');
  check('Rose Tyler in hand, Copter next on top, Elves at the bottom', H.z('me', 'hand').includes('Rose Tyler') && H.z('me', 'library')[0] === "Smuggler's Copter" && H.z('me', 'library').slice(-1)[0] === 'Llanowar Elves', [H.z('me', 'hand'), H.z('me', 'library').slice(0, 1), H.z('me', 'library').slice(-1)]);
  noGap(H);
});

row('An Unearthly Child: a Vehicle is found as well (Smuggler\'s Copter)', () => {
  const H = mk({ me: ['An Unearthly Child', 'Llanowar Elves', "Smuggler's Copter"], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  top(H, "me:Smuggler's Copter"); top(H, 'me:Llanowar Elves');
  H.cast('me:An Unearthly Child');
  check("Smuggler's Copter in hand", H.z('me', 'hand').includes("Smuggler's Copter"), H.z('me', 'hand'));
  noGap(H);
});

row('Fertile Thicket: the person looks at five, reveals a Forest: it stays on top, the other four go to the bottom', () => {
  const H = mk({ me: ['Fertile Thicket', 'Llanowar Elves', 'Shivan Dragon'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Fertile Thicket').length === 0, words(H, 'Fertile Thicket'));
  const me = H.G('me'); top(H, 'me:Shivan Dragon'); top(H, 'me:Llanowar Elves');
  const five = me.you.library.slice(0, 5);
  H.ans.may = true; H.ans.search = ['Forest']; H.put('me:Fertile Thicket'); H.settle();
  const kept = five.filter(o => !me.you.library.slice(-4).includes(o));
  check('one Forest kept on top, four at the bottom', kept.length === 1 && kept[0].def.name === 'Forest' && me.you.library[0] === kept[0], [H.z('me', 'library').slice(0, 2), H.z('me', 'library').slice(-4)]);
  noGap(H);
});

row('Fertile Thicket: no basic land among the five: all five go to the bottom', () => {
  const H = mk({ me: ['Fertile Thicket', 'Llanowar Elves', 'Shivan Dragon', 'Gray Ogre', 'Hill Giant', 'Prize Pig'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  const me = H.G('me'); for (const n of ['Prize Pig', 'Hill Giant', 'Gray Ogre', 'Shivan Dragon', 'Llanowar Elves']) top(H, 'me:' + n);
  H.ans.may = true; H.put('me:Fertile Thicket'); H.settle();
  check('the five are the bottom five', ['Prize Pig', 'Hill Giant', 'Gray Ogre', 'Shivan Dragon', 'Llanowar Elves'].every(n => H.z('me', 'library').slice(-5).includes(n)), H.z('me', 'library').slice(-5));
  noGap(H);
});

row('Nightshade Assassin (the person): reveals two black cards, op\'s Hill Giant gets -2/-2; op2\'s untouched', () => {
  const H = mk({ me: ['Nightshade Assassin', 'Gravedigger', 'Vampire Nighthawk', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Nightshade Assassin').length === 0, words(H, 'Nightshade Assassin'));
  H.put('op:Hill Giant'); H.put('op2:Hill Giant');
  for (const n of ['Gravedigger', 'Vampire Nighthawk', 'Llanowar Elves']) H.put('me:' + n, 'hand');
  H.ans.may = true; H.ans.search = ['Gravedigger', 'Vampire Nighthawk'];
  H.cast('me:Nightshade Assassin', { aim: 'op:Hill Giant' });
  check('the person chose which black cards (Elves not offered)', H.asked.some(q => /^search: .*\[Gravedigger, Vampire Nighthawk\]$/.test(q)), H.asked);
  check('WHO: op\'s Hill Giant 1/1, op2\'s 3/3', H.pt('op:Hill Giant') === '1/1' && H.pt('op2:Hill Giant') === '3/3', [H.pt('op:Hill Giant'), H.pt('op2:Hill Giant')]);
  check('the revealed cards stay in hand', ['Gravedigger', 'Vampire Nighthawk'].every(n => H.z('me', 'hand').includes(n)), H.z('me', 'hand'));
  noGap(H);
});

row('Nightshade Assassin (the person): reveals one of two: -1/-1 only', () => {
  const H = mk({ me: ['Nightshade Assassin', 'Gravedigger', 'Vampire Nighthawk'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  H.put('op:Hill Giant');
  for (const n of ['Gravedigger', 'Vampire Nighthawk']) H.put('me:' + n, 'hand');
  H.ans.may = true; H.ans.search = ['Gravedigger'];
  H.cast('me:Nightshade Assassin', { aim: 'op:Hill Giant' });
  check('op\'s Hill Giant 2/2', H.pt('op:Hill Giant') === '2/2', H.pt('op:Hill Giant'));
  noGap(H);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
