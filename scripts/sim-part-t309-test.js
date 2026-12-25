#!/usr/bin/env node
'use strict';
// Part test T309 (14 Dec, words:repeat_for_each in real users' decks): rows played on the three-seat table of
// scripts/sim-seat-harness.js. Real cards; card rows + IR in scripts/fixtures/parts/t309-cards.json.
//   each dealer     "each Dragon you control deals 1 damage to that creature" filed as a repeat over the dealers: the damage
//                   part deals from each of them (from 'each_src'), once (Sarkhan the Masterless)
//   discarded way   "Each opponent sacrifices a creature of their choice for each card discarded this way": the cards the
//                   discard before it discarded, each time every opponent sacrifices one of their own (Malfegor)
//   drawn way       "For each card drawn this way, discard a card unless you sacrifice a permanent": once per card drawn,
//                   the "unless" asked each time (Read the Runes)
//   again         "If you win, repeat this process" / "you may exile three cards from your graveyard. If you do, repeat this
//                 process": the whole ability again while its branch is met; the exile is all three or none (Hoarder's Greed,
//                 Insatiable Frugivore)
//   exiled ctl      "That player investigates for each nontoken creature exiled this way": the exiled creatures'
//                   controller, one Clue each (Declaration in Stone)
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t309-cards.json')).cards;
const RFE = require('../engine2/sim/read/repeat_for_each');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const rfeOf = d => { const out = []; const walk = (es, a) => { for (const e of es || []) { if (!e) continue; if (e.op === 'repeat_for_each') out.push(RFE.read(e, a, d)); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a); } }; for (const a of d.abilities || []) walk(a.effects, a); return out; };
const count = (H, seat, zone, name) => H.z(seat, zone).filter(n => n === name).length;

const ALL = ['Sarkhan the Masterless', 'Malfegor', 'Read the Runes', 'Declaration in Stone', "Hoarder's Greed", 'Insatiable Frugivore'];
console.log('the readers');
row('readers', () => {
  const H = mk({ me: ALL }, { ai: true, cards });
  for (const n of ALL) { const rs = rfeOf(H.def(n)); check(`${n}: the repeat read`, rs.length > 0 && rs.every(r => r && !r.unread), rs.map(r => r && (r.unread || r.form))); }
});

console.log('each Dragon you control deals 1 damage to the attacker (Sarkhan the Masterless)');
for (const n of [2, 3]) row(`Sarkhan with ${n} Dragons`, () => {
  const H = mk({ me: ['Sarkhan the Masterless', 'Shivan Dragon x3'], op: ['Hill Giant', 'Shivan Dragon'], op2: ['Shivan Dragon'] }, { ai: true, cards });
  H.put('me:Sarkhan the Masterless'); for (let i = 0; i < n; i++) H.put('me:Shivan Dragon');
  H.put('op:Hill Giant'); H.put('op:Shivan Dragon'); H.put('op2:Shivan Dragon');
  H.turn('op', { attack: [['op:Hill Giant', 'me']] });
  if (n >= 3) check('3 Dragons: the 3/3 attacker dies', count(H, 'op', 'graveyard', 'Hill Giant') === 1, { bf: H.bf('op'), log: H.log(/damage|Hill Giant/, 12) });
  const hits = H.log(/Shivan Dragon deals 1 damage to op's Hill Giant/);
  check(`${n} Dragons: one 1-damage hit from each Dragon`, hits.length === n, H.log(/damage|Hill Giant/, 12));
  check('WHO: no Dragon of another seat dealt damage', !H.log(/deals? 1 damage/).some(l => /op2|op's Shivan/.test(l)), H.log(/deals? 1 damage/));
  check('WHO: the Dragons took no damage', H.t.games.every(g => g.bf.filter(o => o.def.name === 'Shivan Dragon').every(o => !o.damage)), null);
  check('no gaps', !H.skips().some(s => /repeat|Sarkhan/.test(s)), H.skips());
});

console.log('Malfegor: each opponent sacrifices a creature for each card discarded');
for (const seat of ['me', 'op']) row(`Malfegor on seat ${seat}`, () => {
  const A = seat, B = seat === 'me' ? 'op' : 'me';
  const H = mk({ [A]: ['Malfegor', 'Lightning Bolt', 'Divination', 'Savannah Lions'], [B]: ['Hill Giant', 'Llanowar Elves', 'Savannah Lions', 'Craw Wurm'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put(A + ':Lightning Bolt', 'hand'); H.put(A + ':Divination', 'hand'); H.put(A + ':Savannah Lions');
  for (const n of ['Hill Giant', 'Llanowar Elves', 'Savannah Lions', 'Craw Wurm']) H.put(B + ':' + n);
  H.put('op2:Hill Giant');
  H.cast(A + ':Malfegor');
  check('Malfegor on the battlefield', H.bf(A).some(n => /^Malfegor/.test(n)), H.bf(A));
  check('the hand discarded (2 cards)', H.z(A, 'hand').length === 0 && H.z(A, 'graveyard').includes('Lightning Bolt') && H.z(A, 'graveyard').includes('Divination'), { hand: H.z(A, 'hand'), gy: H.z(A, 'graveyard') });
  const bCre = H.G(B).bf.filter(o => H.G(B).isCreature(o) && o.def.name !== 'Grizzly Bears').length;
  check(`${B} sacrificed 2 of 4 creatures`, bCre === 2, H.bf(B));
  check('op2 sacrificed its only creature (it had 1)', !H.bf('op2').includes('Hill Giant') && H.z('op2', 'graveyard').includes('Hill Giant'), H.bf('op2'));
  check(`WHO: ${A} sacrificed nothing`, H.bf(A).includes('Savannah Lions'), H.bf(A));
  check('no gaps', !H.skips().some(s => /repeat|Malfegor/.test(s)), H.skips());
});

console.log('Read the Runes: for each card drawn, discard unless you sacrifice a permanent');
for (const x of [2, 3]) row(`Read the Runes X=${x}`, () => {
  const H = mk({ me: ['Read the Runes', 'Ornithopter', 'Hill Giant x4'], op: ['Hill Giant'], op2: [] }, { ai: true, cards });
  H.put('me:Ornithopter'); H.put('op:Hill Giant');
  const g = H.G('me'), hand0 = g.you.hand.length, bf0 = g.bf.length, lib0 = g.you.library.length;
  H.cast('me:Read the Runes', { x });
  const drew = lib0 - g.you.library.length - 1;     // (the harness takes Read the Runes from the library to cast it)
  const discarded = g.you.graveyard.filter(o => o.def.name !== 'Read the Runes').length;
  const lost = bf0 - g.bf.length;     // permanents sacrificed (the mana lands it tapped are its own)
  check(`drew ${x}`, drew === x, drew);
  check(`${x} answers: discards + sacrifices = ${x}`, discarded === x, { discarded, lost, gy: H.z('me', 'graveyard'), bf: H.bf('me'), hand0, hand: H.z('me', 'hand') });
  check('WHO: the opponent lost nothing', H.bf('op').includes('Hill Giant') && !H.z('op', 'graveyard').length, H.bf('op'));
  check('no gaps', !H.skips().some(s => /repeat|Read the Runes|unless/.test(s)), H.skips());
});

row('Read the Runes X=2 on the person\'s seat: sacrifice once, then discard', () => {
  const H = mk({ me: ['Read the Runes', 'Ornithopter', 'Hill Giant x4'], op: ['Hill Giant'], op2: [] }, { cards });
  H.put('me:Ornithopter'); H.put('op:Hill Giant');
  H.cast('me:Read the Runes', { x: 2 });
  check('asked "unless" for each card drawn', H.asked.filter(q => /^unless: Read the Runes/.test(q)).length >= 1, H.asked);
  check('Ornithopter sacrificed for the first card', H.z('me', 'graveyard').includes('Ornithopter') && !H.bf('me').includes('Ornithopter'), H.bf('me'));
  check('a card discarded for the second', H.asked.some(q => /^discard:/.test(q)) && H.z('me', 'graveyard').length === 3, H.z('me', 'graveyard'));
  check('WHO: op untouched', H.bf('op').includes('Hill Giant'), H.bf('op'));
});

console.log('Declaration in Stone: that player investigates for each nontoken creature exiled');
row('Declaration in Stone', () => {
  const H = mk({ me: ['Declaration in Stone'], op: ['Hill Giant x2', 'Llanowar Elves'], op2: ['Hill Giant'] }, { ai: true, cards });
  H.put('op:Hill Giant'); H.put('op:Hill Giant'); H.put('op:Llanowar Elves'); H.put('op2:Hill Giant');
  H.cast('me:Declaration in Stone', { aim: 'op:Hill Giant' });
  check('both of op\'s Hill Giants exiled', count(H, 'op', 'exile', 'Hill Giant') === 2 && !H.bf('op').includes('Hill Giant'), { bf: H.bf('op'), ex: H.z('op', 'exile') });
  check('op investigates twice (2 Clues)', H.bf('op').filter(n => /^Clue/.test(n)).length === 2, H.bf('op'));
  check('WHO: the caster gets no Clue', !H.bf('me').some(n => /^Clue/.test(n)), H.bf('me'));
  check('WHO: op2\'s Hill Giant stays, no Clue', H.bf('op2').includes('Hill Giant') && !H.bf('op2').some(n => /^Clue/.test(n)), H.bf('op2'));
  check('Llanowar Elves stays', H.bf('op').includes('Llanowar Elves'), H.bf('op'));
  check('no gaps', !H.skips().some(s => /repeat|Declaration/.test(s)), H.skips());
});

console.log('repeat this process (Insatiable Frugivore, Hoarder\'s Greed)');
row('Insatiable Frugivore, 7 cards in the graveyard', () => {
  const H = mk({ me: ['Insatiable Frugivore', 'Hill Giant x7'], op: ['Hill Giant x3'], op2: [] }, { ai: true, cards });
  for (let i = 0; i < 7; i++) H.put('me:Hill Giant', 'graveyard');
  for (let i = 0; i < 3; i++) H.put('op:Hill Giant', 'graveyard');
  H.cast('me:Insatiable Frugivore');
  check('3 Foods (twice three exiled, then only one card left: stop)', H.bf('me').filter(n => n === 'Food').length === 3, H.bf('me'));
  check('6 exiled, 1 left in the graveyard', H.z('me', 'exile').length === 6 && H.z('me', 'graveyard').length === 1, { ex: H.z('me', 'exile'), gy: H.z('me', 'graveyard') });
  check("WHO: op's graveyard untouched, no Food", H.z('op', 'graveyard').length === 3 && !H.bf('op').includes('Food'), H.z('op', 'graveyard'));
  check('no gaps', !H.skips().length, H.skips());
});
row('Insatiable Frugivore on the person\'s seat, declined', () => {
  const H = mk({ me: ['Insatiable Frugivore', 'Hill Giant x7'], op: [], op2: [] }, { cards });
  for (let i = 0; i < 7; i++) H.put('me:Hill Giant', 'graveyard');
  H.ans.may = false;
  H.cast('me:Insatiable Frugivore');
  check('one Food, nothing exiled', H.bf('me').filter(n => n === 'Food').length === 1 && H.z('me', 'exile').length === 0, { bf: H.bf('me'), asked: H.asked });
});
for (const win of [false, true]) row(`Hoarder's Greed, clash ${win ? 'won once' : 'lost'}`, () => {
  const H = mk({ me: ["Hoarder's Greed", 'Hill Giant x6', 'Craw Wurm'], op: ['Craw Wurm', 'Ornithopter x3'], op2: [] }, { ai: true, cards });
  const g = H.G('me'), o = H.G('op');
  const top = (h, n) => { const c = h.you.library.slice(1).find(x => x.def.name === n) || h.you.library.find(x => x.def.name === n); h.you.library.splice(h.you.library.indexOf(c), 1); h.you.library.unshift(c); };
  H.put("me:Hoarder's Greed", 'hand');
  // me: Hill Giant, Hill Giant drawn, then the clash card; op reveals Ornithopter (0) or Craw Wurm (6)
  if (win) { top(g, 'Craw Wurm'); top(o, 'Ornithopter'); } else { top(g, 'Hill Giant'); top(o, 'Craw Wurm'); }
  top(g, 'Hill Giant'); top(g, 'Hill Giant');
  if (win) { /* the second round's clash: op's next card is a Craw Wurm */ const rest = o.you.library.filter(x => x.def.name === 'Craw Wurm'); for (const c of rest) { o.you.library.splice(o.you.library.indexOf(c), 1); o.you.library.splice(1, 0, c); } }
  const life0 = g.you.life, hand0 = g.you.hand.length - 1, olife = o.you.life;
  H.cast("me:Hoarder's Greed");
  const lost = life0 - g.you.life, drew = g.you.hand.length - hand0;
  if (win) check('won: the process twice (4 life, 4 cards) at least', lost >= 4 && drew >= 4 && lost / 2 === drew / 2, { lost, drew, log: H.log(/clash|repeat/) });
  else check('lost: once (2 life, 2 cards)', lost === 2 && drew === 2, { lost, drew, log: H.log(/clash|repeat/) });
  check('WHO: the opponent lost no life and drew nothing', o.you.life === olife, o.you.life);
  check('no gaps', !H.skips().length, H.skips());
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
