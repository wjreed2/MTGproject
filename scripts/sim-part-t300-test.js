#!/usr/bin/env node
'use strict';
// Part test T300 (words:condition cards in real users' decks), each a general rule:
//  - read/branch.js unlessPick: "unless you sacrifice a Pegasus" (a subtype that ends in s) is the picked-cost "unless" (Sacred Mesa).
//  - card lock: the "when you do" trigger of "you may exert ... as it attacks" filed with the exert as its condition (Anep).
//  - card lock: "if <option> gets more votes" on an ability that votes is answered by that vote (Tyrant's Choice).
//  - read/branch.js control_kw: first strike / double strike / hexproof / indestructible / shroud / fear / intimidate (Majestic Myriarch).
//  - game.js restatedCond: a scry / surveil trigger whose condition is its head again, "Whenever you surveil" (Thoughtbound Phantasm).
//  - card lock: the data's spelled-out awaken clause is the keyword's (cards.js awakenClause; Ruinous Path).
//  - read/exile.js gy_turn: an ability's "If a card would be put into your graveyard from anywhere this turn, exile that card
//    instead" sets the rest-of-turn replacement (Magus of the Will; before, the exile op returned and did nothing).
//  - read/branch.js hurt_by: "if <this creature> dealt damage to it this turn" (Hawkeye, Avenging Archer: Game hurtBy).
//  - read/reanimate.js whenDies (as RB.flow 27): "When target creature other than this creature dies this turn, return that card to
//    the battlefield under your control" (Adarkar Valkyrie): any player's creature, chosen on announce.
//  - read/branch.js died_yours_mod: "if a modified creature died under your control this turn" (Game#move turnLog died .mod, 700.9),
//    behind the Class's "Level 3;" (Intermediate Chirography).
//  - read/branch.js milled named: "if a card with the chosen name was milled this way" (Predict: ctx.chosenName).
//  - read/grant_keyword.js whileCtr: "… has flying for as long as it has a feather counter on it" is about the step before's object,
//    no target of its own, and lasts while the counter stays (Aven Mimeomancer).
//  - read/play_from_zone.js: the data's condition "until you exile another card with this enchantment" is the untilNext duration
//    (Furious Rise).
//  - read/branch.js parse: a branch whose condition is its whole sentence "<effect> if <condition>." reads the "if" clause; filter.js
//    'pt' who 'that' after a step that acted on / targeted a creature is that creature, not the trigger's own (Eagle of Deliverance:
//    before, it compared the Eagle and silently drew nothing).
//  - read/branch.js excess_way without "to a permanent" (Orbital Plunge); discarded "if a <kind> card was discarded this way" (Mog);
//    ctr_removed_way "if no counters were removed this way" (Bounty of the Luxa: effects.js ctx.removedCounters).
//  - read/fight.js dieExile: "If that creature would die this turn, exile it instead" after a fight (Mawloc: o.exileIfDies).
// Rows run on each seat as the active one (a; the others d and e) where the seats matter.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t300-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'], NX = { me: 'op', op: 'op2', op2: 'me' };
const BASICS = ['Island', 'Swamp', 'Mountain', 'Plains', 'Forest', 'Grizzly Bears'];
const ALL = cards.map(c => c.name).filter(n => !BASICS.includes(n));
const DECK = ALL.map(n => (n === 'Hill Giant' ? 'Hill Giant x3' : n));
function row(label, fn) {
  for (const a of S) {
    const d = NX[a], e = NX[d];
    try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards }); fn(H, a, d, e, `${label} [${a}]`); }
    catch (err) { check(`${label} [${a}]: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
  }
}
const noGap = (H, L) => check(L + ': no gap recorded', H.skips().length === 0, H.skips());
const count = (H, s, n) => H.G(s).bf.filter(o => o.def.name === n).length;
const has = (H, s, n) => count(H, s, n) > 0;

// -- Sacred Mesa: "At the beginning of your upkeep, sacrifice this enchantment unless you sacrifice a Pegasus." --
row('Sacred Mesa with a Pegasus: the Pegasus is sacrificed, the Mesa stays', (H, a, d, e, L) => {
  H.put(a + ':Sacred Mesa');
  check(L + ': made a Pegasus', H.activate(a + ':Sacred Mesa', 0, { pool: ['W', 'W'] }) === true && has(H, a, 'Pegasus'), H.bf(a));
  H.turn(a, {});
  check(L + ': Sacred Mesa stays', has(H, a, 'Sacred Mesa'), H.bf(a));
  check(L + ': the Pegasus is gone', !has(H, a, 'Pegasus'), H.bf(a));
  noGap(H, L);
});
row('Sacred Mesa with no Pegasus: the Mesa is sacrificed', (H, a, d, e, L) => {
  H.put(a + ':Sacred Mesa'); H.put(a + ':Hill Giant');
  H.turn(a, {});
  check(L + ': Sacred Mesa is in the graveyard', !has(H, a, 'Sacred Mesa') && H.z(a, 'graveyard').includes('Sacred Mesa'), [H.bf(a), H.z(a, 'graveyard')]);
  check(L + ': the other creature stays', has(H, a, 'Hill Giant'), H.bf(a));
  noGap(H, L);
});

// -- Anep, Vizier of Hazoret: "You may exert Anep as it attacks. When you do, exile the top two cards of your library. Until the
//    end of your next turn, you may play those cards." --
row('Anep exerted as it attacks: the top two cards are exiled and playable', (H, a, d, e, L) => {
  H.put(a + ':Anep, Vizier of Hazoret'); H.G(a).pilot.exertWanted = () => true;
  const top = H.G(a).you.library.slice(1, 3).map(o => o.def.name);   // (index 0 is the draw step's card)
  H.turn(a, { attack: [[a + ':Anep, Vizier of Hazoret', d]] });
  const ex = H.z(a, 'exile');
  check(L + ': those two cards are in exile', top.length === 2 && top.every(n => ex.includes(n)) && ex.length === 2, { top, ex });
  check(L + ': Anep is exerted', !!H.ref(a + ':Anep, Vizier of Hazoret').o.exerted, null);
  check(L + ': nothing exiled for the others', H.z(d, 'exile').length === 0 && H.z(e, 'exile').length === 0, [H.z(d, 'exile'), H.z(e, 'exile')]);
  noGap(H, L);
});
row('Anep not exerted: nothing is exiled', (H, a, d, e, L) => {
  H.put(a + ':Anep, Vizier of Hazoret'); H.G(a).pilot.exertWanted = () => false;
  H.turn(a, { attack: [[a + ':Anep, Vizier of Hazoret', d]] });
  check(L + ': no card exiled', H.z(a, 'exile').length === 0, H.z(a, 'exile'));
  check(L + ': Anep is not exerted', !H.ref(a + ':Anep, Vizier of Hazoret').o.exerted, null);
  noGap(H, L);
});

// -- Tyrant's Choice: "Will of the council — ... votes for death or torture. If death gets more votes, each opponent sacrifices a
//    creature of their choice. If torture gets more votes or the vote is tied, each opponent loses 4 life." --
row('Tyrant\'s Choice: the vote decides, only the opponents are hit', (H, a, d, e, L) => {
  for (const s of S) H.put(s + ':Hill Giant');
  H.cast(a + ':Tyrant\'s Choice');
  const v = H.log(/votes for (death|torture)/, 99), death = v.filter(x => /death/.test(x)).length, tort = v.filter(x => /torture/.test(x)).length;
  check(L + ': three votes', death + tort === 3, v);
  const L0 = H.G(a).you.life;
  if (death > tort) {
    check(L + ': death won, each opponent sacrificed the Giant', !has(H, d, 'Hill Giant') && !has(H, e, 'Hill Giant'), [H.bf(d), H.bf(e)]);
    check(L + ': no life lost', H.G(d).you.life === 40 && H.G(e).you.life === 40, H.life());
  } else {
    check(L + ': torture won, each opponent lost 4', H.G(d).you.life === 36 && H.G(e).you.life === 36, H.life());
    check(L + ': no creature sacrificed', has(H, d, 'Hill Giant') && has(H, e, 'Hill Giant'), [H.bf(d), H.bf(e)]);
  }
  check(L + ': the caster is untouched', L0 === 40 && has(H, a, 'Hill Giant'), [H.life(), H.bf(a)]);
  noGap(H, L);
});
for (const [want, n] of [['death', 0], ['torture', 1]]) row(`Tyrant's Choice: every vote for ${want}`, (H, a, d, e, L) => {
  for (const s of S) { H.put(s + ':Hill Giant'); const P = H.G(s).pilot; P.chooseVote = (g, src, v) => v.opts[n]; }
  H.cast(a + ':Tyrant\'s Choice');
  const v = H.log(/votes for (death|torture)/, 99);
  check(L + ': every vote for ' + want, v.length === 3 && v.every(x => x.includes(want)), v);
  if (want === 'death') check(L + ': each opponent sacrificed a creature, no life lost', !has(H, d, 'Hill Giant') && !has(H, e, 'Hill Giant') && H.G(d).you.life === 40, [H.bf(d), H.bf(e), H.life()]);
  else check(L + ': each opponent lost 4 life, no creature lost', H.G(d).you.life === 36 && H.G(e).you.life === 36 && has(H, d, 'Hill Giant'), [H.bf(d), H.life()]);
  noGap(H, L);
});

// -- Majestic Myriarch: "At the beginning of each combat, this creature gains flying until end of turn if you control a creature
//    with flying. The same is true for first strike, double strike, ... hexproof, indestructible, ..." --
row('Majestic Myriarch with a first striker: gains first strike, not flying', (H, a, d, e, L) => {
  H.put(a + ':Majestic Myriarch'); H.put(a + ':White Knight'); H.put(d + ':Hill Giant');
  let kws = null;
  H.turn(a, { main2: () => { kws = H.kws(a + ':Majestic Myriarch'); } });
  check(L + ': first strike', !!kws && kws.includes('first strike'), kws);
  check(L + ': no flying, no double strike, no hexproof', !!kws && !kws.includes('flying') && !kws.includes('double strike') && !kws.includes('hexproof'), kws);
  check(L + ': an opponent\'s creature does not count', !!kws && !kws.includes('reach'), kws);
  noGap(H, L);
});
row('Majestic Myriarch alone: nothing gained', (H, a, d, e, L) => {
  H.put(a + ':Majestic Myriarch'); H.put(d + ':White Knight');
  let kws = null;
  H.turn(a, { main2: () => { kws = H.kws(a + ':Majestic Myriarch'); } });
  check(L + ': no first strike from an opponent\'s White Knight', !!kws && !kws.includes('first strike'), kws);
  noGap(H, L);
});

// -- Thoughtbound Phantasm: "Whenever you surveil, put a +1/+1 counter on this creature." / three counters: attacks despite defender --
row('Thoughtbound Phantasm: a surveil adds a counter, a scry does not', (H, a, d, e, L) => {
  H.put(a + ':Thoughtbound Phantasm');
  H.cast(a + ':Consider');
  check(L + ': one counter after Consider (surveil)', H.ctr(a + ':Thoughtbound Phantasm') === 1, H.ctr(a + ':Thoughtbound Phantasm'));
  H.cast(a + ':Opt');
  check(L + ': still one after Opt (scry)', H.ctr(a + ':Thoughtbound Phantasm') === 1, H.ctr(a + ':Thoughtbound Phantasm'));
  H.cast(d + ':Consider');
  check(L + ': another player\'s surveil does not count', H.ctr(a + ':Thoughtbound Phantasm') === 1, H.ctr(a + ':Thoughtbound Phantasm'));
  noGap(H, L);
});
row('Thoughtbound Phantasm attacks with three counters, not with two', (H, a, d, e, L) => {
  const o = H.put(a + ':Thoughtbound Phantasm'); o.counters = { '+1/+1': 2 }; H.G(a).dirty();
  H.turn(a, { attack: [[a + ':Thoughtbound Phantasm', d]] });
  check(L + ': two counters: no damage', H.G(d).you.life === 40, H.life());
  o.counters = { '+1/+1': 3 }; o.tapped = false; o.sick = false; H.G(a).dirty();
  H.turn(a, { attack: [[a + ':Thoughtbound Phantasm', d]] });
  check(L + ': three counters: 5 damage (a 2/2 with three counters) to that player only', H.G(d).you.life === 35 && H.G(e).you.life === 40, H.life());
  noGap(H, L);
});

// -- Ruinous Path: "Destroy target creature or planeswalker. Awaken 4—{5}{B}{B}" --
row('Ruinous Path cast for its awaken cost: destroys, and a land becomes a 4/4', (H, a, d, e, L) => {
  H.put(a + ':Swamp'); H.put(d + ':Hill Giant');
  H.cast(a + ':Ruinous Path', { mode: 'awaken', aim: d + ':Hill Giant' });
  check(L + ': the Giant is destroyed', !has(H, d, 'Hill Giant'), H.bf(d));
  const sw = H.ref(a + ':Swamp').o;
  check(L + ': the Swamp has four +1/+1 counters and is a creature with haste', !!sw && H.ctr(a + ':Swamp') === 4 && H.G(a).isCreature(sw) && H.kws(a + ':Swamp').includes('haste'), [H.ctr(a + ':Swamp'), H.pt(a + ':Swamp')]);
  noGap(H, L);
});
row('Ruinous Path cast normally: destroys only', (H, a, d, e, L) => {
  H.put(a + ':Swamp'); H.put(d + ':Hill Giant');
  H.cast(a + ':Ruinous Path', { aim: d + ':Hill Giant' });
  check(L + ': the Giant is destroyed', !has(H, d, 'Hill Giant'), H.bf(d));
  check(L + ': the Swamp is no creature', H.ctr(a + ':Swamp') === 0 && !H.G(a).isCreature(H.ref(a + ':Swamp').o), H.ctr(a + ':Swamp'));
  noGap(H, L);
});

// -- Magus of the Will: "{2}{B}, {T}, Exile this creature: Until end of turn, you may play lands and cast spells from your
//    graveyard. If a card would be put into your graveyard from anywhere this turn, exile that card instead." --
row('Magus of the Will: this turn, its controller\'s cards go to exile instead of the graveyard', (H, a, d, e, L) => {
  H.put(a + ':Magus of the Will'); H.put(a + ':Hill Giant'); H.put(d + ':Hill Giant');
  H.t.active = H.G(a);
  check(L + ': activated', H.activate(a + ':Magus of the Will', 0, { pool: ['B', 'B', 'B'], keepTurn: true }) === true, null);
  check(L + ': the Magus is exiled (its cost)', H.z(a, 'exile').includes('Magus of the Will'), H.z(a, 'exile'));
  H.cast(a + ':Lightning Bolt', { aim: a + ':Hill Giant', keepTurn: true });
  H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant', keepTurn: true, from: 'exile' });
  check(L + ': its own Giant and the Bolt went to exile', H.z(a, 'exile').includes('Hill Giant') && H.z(a, 'exile').includes('Lightning Bolt') && !H.z(a, 'graveyard').length, [H.z(a, 'exile'), H.z(a, 'graveyard')]);
  noGap(H, L);
});
row('Magus of the Will: an opponent\'s card still goes to their graveyard', (H, a, d, e, L) => {
  H.put(a + ':Magus of the Will'); H.put(d + ':Hill Giant');
  H.t.active = H.G(a);
  H.activate(a + ':Magus of the Will', 0, { pool: ['B', 'B', 'B'], keepTurn: true });
  H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant', keepTurn: true });
  check(L + ': the opponent\'s Giant is in their graveyard', H.z(d, 'graveyard').includes('Hill Giant') && !H.z(d, 'exile').length, [H.z(d, 'graveyard'), H.z(d, 'exile')]);
  check(L + ': the Bolt is exiled', H.z(a, 'exile').includes('Lightning Bolt'), H.z(a, 'exile'));
  noGap(H, L);
});

// -- Hawkeye, Avenging Archer: "Whenever a creature an opponent controls dies, if Hawkeye dealt damage to it this turn, draw a card."
//    "{T}: Hawkeye deals 1 damage to any target." --
row('Hawkeye pings an opponent\'s creature that dies: draw a card', (H, a, d, e, L) => {
  H.put(a + ':Hawkeye, Avenging Archer'); H.put(d + ':Llanowar Elves');
  const h0 = H.G(a).you.hand.length;
  H.activate(a + ':Hawkeye, Avenging Archer', 0, { aim: d + ':Llanowar Elves' });
  check(L + ': the Elves died', !has(H, d, 'Llanowar Elves'), H.bf(d));
  check(L + ': Hawkeye\'s controller drew one', H.G(a).you.hand.length === h0 + 1, H.G(a).you.hand.length - h0);
  noGap(H, L);
});
row('Hawkeye damaged it, another spell kills it this turn: draw a card', (H, a, d, e, L) => {
  H.put(a + ':Hawkeye, Avenging Archer'); H.put(d + ':Hill Giant');
  H.activate(a + ':Hawkeye, Avenging Archer', 0, { aim: d + ':Hill Giant' });
  const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant' });
  check(L + ': the Giant died', !has(H, d, 'Hill Giant'), H.bf(d));
  check(L + ': drew one', H.G(a).you.hand.length === h0 + 1, H.G(a).you.hand.length - h0);
  noGap(H, L);
});
row('An opponent\'s creature Hawkeye never damaged dies: no draw', (H, a, d, e, L) => {
  H.put(a + ':Hawkeye, Avenging Archer'); H.put(d + ':Llanowar Elves');
  const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Lightning Bolt', { aim: d + ':Llanowar Elves' });
  check(L + ': the Elves died', !has(H, d, 'Llanowar Elves'), H.bf(d));
  check(L + ': no draw', H.G(a).you.hand.length === h0, H.G(a).you.hand.length - h0);
  noGap(H, L);
});

// -- Adarkar Valkyrie: "{T}: When target creature other than this creature dies this turn, return that card to the battlefield
//    under your control." --
row('Adarkar Valkyrie: an opponent\'s targeted creature dies this turn and returns under its controller', (H, a, d, e, L) => {
  H.put(a + ':Adarkar Valkyrie'); H.put(d + ':Hill Giant');
  check(L + ': activated', H.activate(a + ':Adarkar Valkyrie', 0, { aim: d + ':Hill Giant' }) === true, null);
  H.cast(a + ':Lightning Bolt', { aim: d + ':Hill Giant' });
  check(L + ': the Giant is back under the Valkyrie\'s controller', has(H, a, 'Hill Giant') && !has(H, d, 'Hill Giant'), [H.bf(a), H.bf(d)]);
  check(L + ': not in a graveyard', !H.z(d, 'graveyard').includes('Hill Giant'), H.z(d, 'graveyard'));
  noGap(H, L);
});
row('Adarkar Valkyrie: another creature dying does not return', (H, a, d, e, L) => {
  H.put(a + ':Adarkar Valkyrie'); H.put(d + ':Hill Giant'); H.put(e + ':Llanowar Elves');
  H.activate(a + ':Adarkar Valkyrie', 0, { aim: d + ':Hill Giant' });
  H.cast(a + ':Lightning Bolt', { aim: e + ':Llanowar Elves' });
  check(L + ': the Elves stay in their owner\'s graveyard', H.z(e, 'graveyard').includes('Llanowar Elves') && !has(H, a, 'Llanowar Elves'), [H.z(e, 'graveyard'), H.bf(a)]);
  check(L + ': the Giant is untouched', has(H, d, 'Hill Giant'), H.bf(d));
  noGap(H, L);
});
row('Adarkar Valkyrie: the target dies on a later turn: no return', (H, a, d, e, L) => {
  H.put(a + ':Adarkar Valkyrie'); H.put(d + ':Llanowar Elves');
  H.activate(a + ':Adarkar Valkyrie', 0, { aim: d + ':Llanowar Elves' });
  H.turn(d, {});
  H.cast(a + ':Lightning Bolt', { aim: d + ':Llanowar Elves' });
  check(L + ': the Elves stay in the graveyard', H.z(d, 'graveyard').includes('Llanowar Elves') && !has(H, a, 'Llanowar Elves'), [H.z(d, 'graveyard'), H.bf(a)]);
  noGap(H, L);
});

// -- Intermediate Chirography (Level 3): "At the beginning of each end step, if a modified creature died under your control this
//    turn, create a 2/1 white and black Inkling creature token with flying." --
const inklings = (H, s) => count(H, s, 'Inkling');
row('Intermediate Chirography level 3: a modified creature of yours died this turn: an Inkling at the end step', (H, a, d, e, L) => {
  const c = H.put(a + ':Intermediate Chirography'); c.level = 3; H.G(a).dirty();
  const i0 = inklings(H, a);
  const el = H.put(a + ':Llanowar Elves'); el.counters = { '+1/+1': 1 }; H.G(a).dirty();
  H.turn(a, { main1: () => H.cast(a + ':Lightning Bolt', { aim: a + ':Llanowar Elves', keepTurn: true }) });
  check(L + ': the Elves died', !has(H, a, 'Llanowar Elves'), H.bf(a));
  check(L + ': one Inkling made', inklings(H, a) === i0 + 1, inklings(H, a) - i0);
  check(L + ': none for the others', inklings(H, d) === 0 && inklings(H, e) === 0, [H.bf(d), H.bf(e)]);
  noGap(H, L);
});
row('Intermediate Chirography level 3: an unmodified creature died: no Inkling', (H, a, d, e, L) => {
  const c = H.put(a + ':Intermediate Chirography'); c.level = 3; H.G(a).dirty();
  const i0 = inklings(H, a);
  H.put(a + ':Llanowar Elves');
  H.turn(a, { main1: () => H.cast(a + ':Lightning Bolt', { aim: a + ':Llanowar Elves', keepTurn: true }) });
  check(L + ': the Elves died', !has(H, a, 'Llanowar Elves'), H.bf(a));
  check(L + ': no Inkling', inklings(H, a) === i0, inklings(H, a) - i0);
  noGap(H, L);
});
row('Intermediate Chirography level 3: an opponent\'s modified creature died: no Inkling', (H, a, d, e, L) => {
  const c = H.put(a + ':Intermediate Chirography'); c.level = 3; H.G(a).dirty();
  const i0 = inklings(H, a);
  const el = H.put(d + ':Llanowar Elves'); el.counters = { '+1/+1': 1 }; H.G(d).dirty();
  H.turn(a, { main1: () => H.cast(a + ':Lightning Bolt', { aim: d + ':Llanowar Elves', keepTurn: true }) });
  check(L + ': no Inkling', inklings(H, a) === i0, inklings(H, a) - i0);
  noGap(H, L);
});
row('Intermediate Chirography level 2: a modified creature died: no Inkling (level 3 ability)', (H, a, d, e, L) => {
  const c = H.put(a + ':Intermediate Chirography'); c.level = 2; H.G(a).dirty();
  const i0 = inklings(H, a);
  const el = H.put(a + ':Llanowar Elves'); el.counters = { '+1/+1': 1 }; H.G(a).dirty();
  H.turn(a, { main1: () => H.cast(a + ':Lightning Bolt', { aim: a + ':Llanowar Elves', keepTurn: true }) });
  check(L + ': no Inkling', inklings(H, a) === i0, inklings(H, a) - i0);
  noGap(H, L);
});

// -- Predict: "Choose a card name, then target player mills a card. If a card with the chosen name was milled this way, you draw
//    two cards. Otherwise, you draw a card." --
for (const hit of [true, false]) row(`Predict: the named card ${hit ? 'is' : 'is not'} milled`, (H, a, d, e, L) => {
  const lib = H.G(d).you.library, top = lib.find(o => o.def.name === 'Hill Giant'); lib.splice(lib.indexOf(top), 1); lib.unshift(top);
  H.G(a).pilot.chooseCardName = () => (hit ? 'Hill Giant' : 'Opt');
  const h0 = H.G(a).you.hand.length, hd = H.G(d).you.hand.length;
  H.cast(a + ':Predict', { aim: 'player:' + d });
  check(L + ': the target player milled the Giant', H.z(d, 'graveyard').includes('Hill Giant'), H.z(d, 'graveyard'));
  check(L + ': the caster drew ' + (hit ? 'two' : 'one'), H.G(a).you.hand.length === h0 + (hit ? 2 : 1), H.G(a).you.hand.length - h0);
  check(L + ': the target player drew nothing', H.G(d).you.hand.length === hd, H.G(d).you.hand.length - hd);
  noGap(H, L);
});

// -- Aven Mimeomancer: "At the beginning of your upkeep, you may put a feather counter on target creature. If you do, that creature
//    has base power and toughness 3/1 and has flying for as long as it has a feather counter on it." --
function me(label, fn) {
  try { const H = mk({ me: DECK, op: DECK, op2: DECK }, { cards }); fn(H, label); }
  catch (err) { check(`${label}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}
me('Aven Mimeomancer (person\'s seat): the feathered opponent\'s creature is a 3/1 flier while the counter stays', (H, L) => {
  H.put('me:Aven Mimeomancer'); H.put('op:Hill Giant'); H.put('op2:Hill Giant');
  H.aim(H.G('me'), 'op:Hill Giant'); H.ans.may = true;
  H.turn('me', {});
  check(L + ': one target question', H.asked.filter(q => /^targets:/.test(q)).length === 1, H.asked);
  check(L + ': a feather counter on op\'s Giant', H.ctr('op:Hill Giant', 'feather') === 1, H.ctr('op:Hill Giant', 'feather'));
  check(L + ': 3/1 with flying', H.pt('op:Hill Giant') === '3/1' && H.kws('op:Hill Giant').includes('flying'), [H.pt('op:Hill Giant'), H.kws('op:Hill Giant')]);
  check(L + ': op2\'s Giant untouched', H.pt('op2:Hill Giant') === '3/3' && !H.kws('op2:Hill Giant').includes('flying'), [H.pt('op2:Hill Giant'), H.kws('op2:Hill Giant')]);
  const o = H.ref('op:Hill Giant').o; o.counters = {}; H.G('op').dirty(); H.settle();
  check(L + ': counter gone: back to 3/3, no flying', H.pt('op:Hill Giant') === '3/3' && !H.kws('op:Hill Giant').includes('flying'), [H.pt('op:Hill Giant'), H.kws('op:Hill Giant')]);
  noGap(H, L);
});
me('Aven Mimeomancer (person\'s seat): declined: nothing changes', (H, L) => {
  H.put('me:Aven Mimeomancer'); H.put('op:Hill Giant');
  H.aim(H.G('me'), 'op:Hill Giant'); H.ans.may = false;
  H.turn('me', {});
  check(L + ': no counter, still 3/3 without flying', H.ctr('op:Hill Giant', 'feather') === 0 && H.pt('op:Hill Giant') === '3/3' && !H.kws('op:Hill Giant').includes('flying'), [H.pt('op:Hill Giant'), H.kws('op:Hill Giant')]);
  noGap(H, L);
});
row('Aven Mimeomancer (AI): whatever it feathers is a 3/1 flier', (H, a, d, e, L) => {
  H.put(a + ':Aven Mimeomancer'); H.put(a + ':Hill Giant');
  H.turn(a, {});
  const f = H.t.games.flatMap(g => g.bf).filter(o => o.counters && o.counters.feather > 0);
  check(L + ': one creature has a feather counter', f.length === 1, f.map(o => o.def.name));
  if (f[0]) { const g = f[0].home || H.G(a), c = g.chars(f[0]); check(L + ': it is 3/1 with flying', c.power === 3 && c.toughness === 1 && c.keywords.has('flying'), [c.power, c.toughness]); }
  noGap(H, L);
});

// -- Furious Rise: "At the beginning of your end step, if you control a creature with power 4 or greater, exile the top card of your
//    library. You may play that card until you exile another card with this enchantment." --
row('Furious Rise: each exile ends the permission of the card before', (H, a, d, e, L) => {
  H.put(a + ':Furious Rise'); H.put(a + ':Colossal Dreadmaw');
  H.turn(a, {});
  const ex1 = H.G(a).you.exile.slice();
  check(L + ': one card exiled at the end step', ex1.length === 1, ex1.map(o => o.def.name));
  const c1 = ex1[0];
  check(L + ': it is playable', !!c1 && !!H.G(a).exilePlayable(c1), c1 && c1.def.name);
  H.turn(a, {});
  const ex2 = H.G(a).you.exile.filter(o => o !== c1);
  check(L + ': a second card exiled', ex2.length === 1, ex2.map(o => o.def.name));
  check(L + ': the first is no longer playable, the second is', !!c1 && !H.G(a).exilePlayable(c1) && !!ex2[0] && !!H.G(a).exilePlayable(ex2[0]), null);
  noGap(H, L);
});
row('Furious Rise without a 4-power creature: nothing exiled', (H, a, d, e, L) => {
  H.put(a + ':Furious Rise'); H.put(a + ':Hill Giant'); H.put(d + ':Colossal Dreadmaw');
  H.turn(a, {});
  check(L + ': no card exiled', H.G(a).you.exile.length === 0, H.z(a, 'exile'));
  noGap(H, L);
});

// -- Eagle of Deliverance: "When this creature enters, put an indestructible counter on another target creature you control. Draw a
//    card if that creature's power is 2 or less." --
for (const [who, n] of [['Llanowar Elves', 1], ['Hill Giant', 0]]) row(`Eagle of Deliverance on ${who}: ${n ? 'draws' : 'no draw'}`, (H, a, d, e, L) => {
  H.put(a + ':' + who);
  const h0 = H.G(a).you.hand.length;
  H.cast(a + ':Eagle of Deliverance', { aim: a + ':' + who });
  check(L + ': an indestructible counter on it', H.ctr(a + ':' + who, 'indestructible') === 1, H.ctr(a + ':' + who, 'indestructible'));
  check(L + ': drew ' + n, H.G(a).you.hand.length === h0 + n, H.G(a).you.hand.length - h0);
  noGap(H, L);
});

// -- Orbital Plunge: "deals 6 damage to target creature. If excess damage was dealt this way, create a Lander token." --
for (const [who, n] of [['Hill Giant', 1], ['Colossal Dreadmaw', 0]]) row(`Orbital Plunge on ${who}: ${n ? 'a Lander' : 'no Lander'}`, (H, a, d, e, L) => {
  H.put(d + ':' + who);
  H.cast(a + ':Orbital Plunge', { aim: d + ':' + who });
  check(L + ': the creature died', !has(H, d, who), H.bf(d));
  check(L + ': Landers for the caster: ' + n, count(H, a, 'Lander') === n, H.bf(a));
  check(L + ': none for the others', count(H, d, 'Lander') === 0 && count(H, e, 'Lander') === 0, [H.bf(d), H.bf(e)]);
  noGap(H, L);
});

// -- Mawloc: "When this creature enters, it fights up to one target creature an opponent controls. If that creature would die this
//    turn, exile it instead." --
row('Mawloc fights a creature it kills: exiled, not in the graveyard', (H, a, d, e, L) => {
  H.put(d + ':Hill Giant');
  H.cast(a + ':Mawloc', { aim: d + ':Hill Giant', x: 4 });
  check(L + ': the Giant is in exile', H.z(d, 'exile').includes('Hill Giant') && !H.z(d, 'graveyard').includes('Hill Giant'), [H.z(d, 'exile'), H.z(d, 'graveyard')]);
  noGap(H, L);
});
row('Mawloc fights a creature that survives; it dies later this turn: exiled', (H, a, d, e, L) => {
  H.put(d + ':Colossal Dreadmaw');
  H.cast(a + ':Mawloc', { aim: d + ':Colossal Dreadmaw', x: 2 });
  check(L + ': the Dreadmaw survived the fight', has(H, d, 'Colossal Dreadmaw'), H.bf(d));
  H.cast(a + ':Lightning Bolt', { aim: d + ':Colossal Dreadmaw' });
  check(L + ': then dies: exiled', H.z(d, 'exile').includes('Colossal Dreadmaw') && !H.z(d, 'graveyard').includes('Colossal Dreadmaw'), [H.z(d, 'exile'), H.z(d, 'graveyard')]);
  check(L + ': Mawloc (it died in the fight) is in its graveyard, not exiled', H.z(a, 'graveyard').includes('Mawloc') && !H.z(a, 'exile').includes('Mawloc'), [H.z(a, 'graveyard'), H.z(a, 'exile')]);
  noGap(H, L);
});

// -- Mog, Moogle Warrior: "At the beginning of your end step, each player may discard a card. Each player who discarded a card this way
//    draws a card. If a creature card was discarded this way, you create a 1/2 white Moogle creature token with lifelink. Then if a
//    noncreature card was discarded this way, put a +1/+1 counter on each Moogle you control." --
for (const [hand, mog, ctr] of [['Hill Giant', 1, 0], ['Lightning Bolt', 0, 1]]) row(`Mog: everyone discards a ${hand}`, (H, a, d, e, L) => {
  H.put(a + ':Mog, Moogle Warrior');
  for (const s of S) { const g = H.G(s); for (const o of g.you.hand.slice()) g.move(o, 'library'); H.put(s + ':' + hand, 'hand'); g.pilot.wantsDiscard = () => true; }
  H.turn(a, {});
  const dis = S.filter(s => H.z(s, 'graveyard').includes(hand));
  check(L + ': someone discarded', dis.length > 0, S.map(s => H.z(s, 'graveyard')));
  const moogles = H.G(a).bf.filter(o => (o.def.subtypes || []).includes('Moogle') || /Moogle/.test(o.def.typeLine || ''));
  check(L + ': Moogle tokens: ' + mog, H.G(a).bf.filter(o => o.isToken).length === mog, H.bf(a));
  check(L + ': +1/+1 counters on Mog: ' + ctr, H.ctr(a + ':Mog, Moogle Warrior') === ctr, H.ctr(a + ':Mog, Moogle Warrior'));
  check(L + ': no tokens for the others', !H.G(d).bf.some(o => o.isToken) && !H.G(e).bf.some(o => o.isToken), [H.bf(d), H.bf(e)]);
  noGap(H, L);
});

// -- Bounty of the Luxa: "At the beginning of your first main phase, remove all flood counters from this enchantment. If no counters
//    were removed this way, put a flood counter on this enchantment and draw a card. Otherwise, add {C}{G}{U}." --
row('Bounty of the Luxa alternates: a flood counter and a card, then the mana', (H, a, d, e, L) => {
  H.put(a + ':Bounty of the Luxa');
  const h0 = H.G(a).you.hand.length;
  H.turn(a, {});
  check(L + ': a flood counter', H.ctr(a + ':Bounty of the Luxa', 'flood') === 1, H.ctr(a + ':Bounty of the Luxa', 'flood'));
  check(L + ': drew the draw step\'s card and one more', H.G(a).you.hand.length === h0 + 2, H.G(a).you.hand.length - h0);
  const n0 = H.log(null, 9999).length, h1 = H.G(a).you.hand.length;
  let pool = null;
  H.turn(a, { main1: () => { pool = H.G(a).you.pool.slice().sort().join(''); } });
  const lines = H.log(null, 9999).slice(n0);
  check(L + ': next turn: the counter is removed', H.ctr(a + ':Bounty of the Luxa', 'flood') === 0, H.ctr(a + ':Bounty of the Luxa', 'flood'));
  check(L + ': no extra card', H.G(a).you.hand.length <= h1 + 1, H.G(a).you.hand.length - h1);
  check(L + ': {C}{G}{U} in the pool in the main phase', pool === 'CGU', [pool, lines.filter(l => /Bounty|add/i.test(l))]);
  noGap(H, L);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
