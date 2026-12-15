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
//   among_own    read/remove_counter.js: "you may remove three quest counters from among permanents you control. When you do, ..."
//                (Overseer of Vault 76): exactly three, split as the person chooses; fewer in all or declined: nothing, no reflexive
//   susp_own     read/remove_counter.js: "choose a suspended card you own and remove that many time counters from it" (Amy Pond):
//                the person chooses; the last counter off casts it (702.62a)
//   among_any    read/remove_counter.js: "Remove any number of counters from among permanents on the battlefield. You draw cards
//                and lose life equal to the number of counters removed this way." (Eventide's Shadow): the person chooses which and
//                how many; the AI takes opponents' good counters, keeping a life margin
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

const ovRow = (label, yes, q, expect) => row(label, () => {
  const H = mk({ me: ['Overseer of Vault 76', 'Gray Ogre', 'Llanowar Elves'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Overseer of Vault 76').length === 0, words(H, 'Overseer of Vault 76'));
  H.put('me:Overseer of Vault 76'); H.put('me:Gray Ogre'); H.put('me:Llanowar Elves'); H.put('op:Hill Giant');
  const ov = H.ref('me:Overseer of Vault 76').o, og = H.ref('me:Gray Ogre').o; ov.counters = { quest: q - 1 }; og.counters = { quest: 1 };
  H.ans.may = yes;
  H.turn('me', {});
  const p1 = o => (o.counters || {})['+1/+1'] || 0;
  if (expect) {
    check('three quest counters gone (2 from the Overseer, 1 from Gray Ogre)', ov.counters.quest === 0 && og.counters.quest === 0, [ov.counters, og.counters]);
    check('WHO: a +1/+1 counter on each of its creatures, none on op\'s', [ov, og, H.ref('me:Llanowar Elves').o].every(o => p1(o) === 1) && p1(H.ref('op:Hill Giant').o) === 0, [ov.counters, og.counters, H.ref('op:Hill Giant').o.counters]);
    check('they gained vigilance this turn', H.log(/vigilance/).some(l => /Overseer of Vault 76, Gray Ogre, Llanowar Elves gain vigilance/.test(l)), H.log(/vigilance/));
  } else {
    check('no quest counter removed, no +1/+1 counter', ov.counters.quest === q - 1 && og.counters.quest === 1 && [ov, og].every(o => p1(o) === 0), [ov.counters, og.counters]);
  }
  noGap(H);
});
ovRow('Overseer of Vault 76 (the person): removes three quest counters from two permanents: +1/+1 counters and vigilance', true, 3, true);
ovRow('Overseer of Vault 76 (the person): declines: nothing removed, no reflexive trigger', false, 3, false);
ovRow('Overseer of Vault 76: only two quest counters among its permanents: none removed, no reflexive trigger', true, 2, false);

// (Amy Pond's "Partner with Rory Williams" enters trigger records the K7c keyword gap of ANOTHER part, partner with; it is left out
// of these rows' gap check, every other gap still fails them)
const amyGaps = H => check('no gaps (beside partner with)', H.skips().filter(x => !/K7c keyword \(partner with\)/.test(x)).length === 0, H.skips());
row('Amy Pond (the person): 2 combat damage, chooses Ancestral Vision: two time counters off it, Rift Bolt untouched', () => {
  const H = mk({ me: ['Amy Pond', 'Ancestral Vision', 'Rift Bolt'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  check('reading: no words part', words(H, 'Amy Pond').length === 0, words(H, 'Amy Pond'));
  H.put('me:Amy Pond'); const g = H.G('me');
  for (const [n, k] of [['Ancestral Vision', 4], ['Rift Bolt', 3]]) { const o = H.find('me:' + n); g.move(o, 'exile'); o.counters = { time: k }; }
  H.ans.cards = ['Ancestral Vision'];
  H.turn('me', { attack: [['me:Amy Pond', 'op']] });   // (the upkeep takes one counter off each first: 3 and 2)
  const tc = n => g.you.exile.find(o => o.def.name === n).counters.time;
  check('the person chose among the suspended cards', H.asked.some(q => /^cards: Amy Pond: choose a suspended card to remove 2 time counters from \[Ancestral Vision, Rift Bolt\]$/.test(q)), H.asked);
  check('Ancestral Vision 1 left, Rift Bolt 2 left', tc('Ancestral Vision') === 1 && tc('Rift Bolt') === 2, [tc('Ancestral Vision'), tc('Rift Bolt')]);
  check('WHO: op took 2', H.life() === 'me=40 op=38 op2=40', H.life());
  amyGaps(H);
});

row('Amy Pond (the person): the last time counter off Rift Bolt: it is cast free', () => {
  const H = mk({ me: ['Amy Pond', 'Ancestral Vision', 'Rift Bolt'], op: ['Hill Giant'], op2: ['Hill Giant'] }, { cards });
  H.put('me:Amy Pond'); const g = H.G('me');
  for (const [n, k] of [['Ancestral Vision', 4], ['Rift Bolt', 2]]) { const o = H.find('me:' + n); g.move(o, 'exile'); o.counters = { time: k }; }
  H.ans.cards = ['Rift Bolt']; H.ans.may_cast = true;
  H.turn('me', { attack: [['me:Amy Pond', 'op']] });
  check('Rift Bolt was cast (now in the graveyard), Ancestral Vision still suspended', H.z('me', 'graveyard').includes('Rift Bolt') && H.log(/Rift Bolt/).some(l => /cast Rift Bolt without paying/.test(l)) && g.suspendedNow(g.you.exile.find(o => o.def.name === 'Ancestral Vision')), [H.z('me', 'graveyard'), H.log(/Rift Bolt/)]);
  amyGaps(H);
});

row('Eventide\'s Shadow (the person): removes 2 from op\'s Hill Giant and 1 from op2\'s Shivan Dragon: draws 3, loses 3', () => {
  const H = mk({ me: ['Eventide\'s Shadow', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Shivan Dragon'] }, { cards });
  check('reading: no words part', words(H, 'Eventide\'s Shadow').length === 0, words(H, 'Eventide\'s Shadow'));
  H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Shivan Dragon');
  H.ref('me:Gray Ogre').o.counters = { '+1/+1': 2 }; H.ref('op:Hill Giant').o.counters = { '+1/+1': 3 }; H.ref('op2:Shivan Dragon').o.counters = { '+1/+1': 2 };
  H.ans.cards = ['Hill Giant', 'Shivan Dragon']; H.ans.remove_counters = { seq: [2, 1] };
  const hand0 = H.G('me').you.hand.length;
  H.cast('me:Eventide\'s Shadow');
  check('the person chose the permanents and how many', H.asked.filter(q => /^remove_counters: Eventide's Shadow: remove how many \+1\/\+1 counters from (Hill Giant|Shivan Dragon)/.test(q)).length === 2, H.asked);
  check('Hill Giant 1 left, Shivan Dragon 1 left, Gray Ogre 2 kept', H.ctr('op:Hill Giant') === 1 && H.ctr('op2:Shivan Dragon') === 1 && H.ctr('me:Gray Ogre') === 2, [H.ctr('op:Hill Giant'), H.ctr('op2:Shivan Dragon'), H.ctr('me:Gray Ogre')]);
  check('WHO: its caster drew 3 and lost 3; the opponents nothing', H.G('me').you.hand.length - hand0 === 3 && H.life() === 'me=37 op=40 op2=40', [H.G('me').you.hand.length - hand0, H.life()]);
  noGap(H);
});

row('Eventide\'s Shadow (AI): takes every good counter off the opponents, none of its own +1/+1 counters; draws and loses that many', () => {
  const H = mk({ me: ['Eventide\'s Shadow', 'Gray Ogre'], op: ['Hill Giant'], op2: ['Shivan Dragon'] }, { cards, ai: true });
  H.put('me:Gray Ogre'); H.put('op:Hill Giant'); H.put('op2:Shivan Dragon');
  H.ref('me:Gray Ogre').o.counters = { '+1/+1': 2 }; H.ref('op:Hill Giant').o.counters = { '+1/+1': 3 }; H.ref('op2:Shivan Dragon').o.counters = { '+1/+1': 2 };
  const hand0 = H.G('me').you.hand.length;
  H.cast('me:Eventide\'s Shadow');
  check('5 removed from the opponents, its own kept', H.ctr('op:Hill Giant') === 0 && H.ctr('op2:Shivan Dragon') === 0 && H.ctr('me:Gray Ogre') === 2, [H.ctr('op:Hill Giant'), H.ctr('op2:Shivan Dragon'), H.ctr('me:Gray Ogre')]);
  check('drew 5, lost 5', H.G('me').you.hand.length - hand0 === 5 && H.life() === 'me=35 op=40 op2=40', [H.G('me').you.hand.length - hand0, H.life()]);
  noGap(H);
});

row('Eventide\'s Shadow (AI) at 12 life: removes at most 2 (a 10-life margin)', () => {
  const H = mk({ me: ['Eventide\'s Shadow'], op: ['Hill Giant'], op2: ['Shivan Dragon'] }, { cards, ai: true });
  H.put('op:Hill Giant'); H.ref('op:Hill Giant').o.counters = { '+1/+1': 3 }; H.G('me').you.life = 12;
  H.cast('me:Eventide\'s Shadow');
  check('2 removed, 10 life', H.ctr('op:Hill Giant') === 1 && H.G('me').you.life === 10, [H.ctr('op:Hill Giant'), H.G('me').you.life]);
  noGap(H);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
