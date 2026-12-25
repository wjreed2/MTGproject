#!/usr/bin/env node
'use strict';
// Part table test: trigger:state_trigger, P31i (reader engine2/sim/read/trigger_state_trigger.js readEvent). Event heads the data
// files under "state_trigger": the monarch (becomes_monarch, Game#becomeMonarch, forwarded), the Ring tempts you / you choose a
// Ring-bearer (ring_tempts), dice (die_roll: "one or more dice" once per roll with the total as "the result"; "a die's highest
// natural result" per die), coin flips won (coin_flip, filter.js flipCoins; forwarded) and completing a dungeon.
// Three seats throughout: every row that names a player asserts which seat triggered and that the others did not.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const RD = require('../engine2/sim/read/trigger_state_trigger');
const F = require('../engine2/sim/filter');
const DG = require('../engine2/sim/dungeons');

const fx = require('./fixtures/parts/trigger_state_trigger-p31i-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name || x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, 'Ornithopter', ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'state_trigger' && !q.rec.keyword) seen.push(q.src); return c; };

function pod(n0, n1, n2) {
  const seats = [n0, n1, n2 || []].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name || (x.def.name || '').split(' // ')[0] === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], o2: t.games[2], take, put };
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } for (const x of t.games) x.flush(); };
const n = S => seen.filter(x => x === S).length;
const sk = (G, name) => [...(G.skips.get(name) || [])];
const stRec = S => (S.def.triggers || []).find(r => r.a.trigger.event === 'state_trigger');

console.log('== reader');
for (const [name, form] of [['Custodi Lich', 'monarch'], ['Garland, Royal Kidnapper', 'monarch'], ['Knights of the Black Rose', 'monarch'], ['Starscream, Power Hungry', 'monarch'],
  ['Nazgûl', 'ring'], ['Gandalf, Friend of the Shire', 'ring'], ['Sméagol, Helpful Guide', 'ring'], ['Call of the Ring', 'ring'],
  ['Vexing Puzzlebox', 'dice'], ['Barbarian Class', 'dice'], ['Wyll, Blade of Frontiers', 'dice'], ['Netherese Puzzle-Ward', 'dice'],
  ['Okaun, Eye of Chaos', 'coin'], ['Zndrsplt, Eye of Wisdom', 'coin'], ['Tavern Scoundrel', 'coin'],
  ['Sefris of the Hidden Ways', 'dungeon'], ['Loot Dispute', 'dungeon'], ['Varis, Silverymoon Ranger', 'dungeon']]) {
  const d = sim.loadDeck(deckOf([name])).unique.find(x => x.name === name || x.name.split(' // ')[0] === name); const df = stRec({ def: d }) ? d : d.backDef; const rd = RD.read(stRec({ def: df }), df);
  check(`${name}: read as ${form}`, rd.form === form && !rd.unread && rd.condRead, rd);
}

console.log('== the monarch (three seats: who becomes it, who hears it)');
for (const name of ['Custodi Lich', 'Starscream, Power Hungry']) {
  const P = pod([name], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name); P.put(P.o, 'Hill Giant'); P.put(P.o2, 'Hill Giant'); settle(P.t);
  if (name.startsWith('Starscream')) { P.g.transform(S); settle(P.t); }   // its monarch trigger is the back face's (Starscream, Seeker Leader)
  if (name === 'Custodi Lich') { P.g.you.monarch = false; P.o.you.monarch = false; P.o2.you.monarch = false; }
  seen = [];
  P.o.becomeMonarch(); settle(P.t); check(`${name}: an opponent becomes the monarch -> none`, n(S) === 0, n(S));
  P.g.becomeMonarch(); settle(P.t); check(`${name}: you become the monarch -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name.split(',')[0]) });
  P.g.becomeMonarch(); settle(P.t); check(`${name}: already the monarch -> no new trigger`, n(S) === 1, n(S));
}
// Custodi Lich enters as the monarch itself ("When this creature enters, you become the monarch"): its own trigger hears that
{ const P = pod(['Custodi Lich'], ['Hill Giant'], ['Hill Giant']); P.put(P.o, 'Hill Giant'); P.put(P.o2, 'Hill Giant'); settle(P.t); seen = [];
  const S = P.put(P.g, 'Custodi Lich'); settle(P.t);
  check('Custodi Lich: enters, you become the monarch -> its trigger, 1', n(S) === 1 && P.g.you.monarch, { got: n(S), mon: P.g.you.monarch }); }
{ const P = pod(['Hill Giant'], ['Garland, Royal Kidnapper'], ['Hill Giant']); P.put(P.o, 'Hill Giant'); P.put(P.o2, 'Hill Giant'); settle(P.t);
  const S = P.put(P.o, 'Garland, Royal Kidnapper'); P.o.you.monarch = false; settle(P.t); for (const x of P.t.games) x.you.monarch = false; seen = [];
  P.o.becomeMonarch(); settle(P.t); check('Garland (seat 2): its controller becomes the monarch -> none', n(S) === 0, n(S));
  P.g.becomeMonarch(); settle(P.t); check('Garland (seat 2): seat 1 becomes the monarch -> 1', n(S) === 1, { got: n(S), skips: sk(P.o, 'Garland, Royal Kidnapper') });
  P.o2.becomeMonarch(); settle(P.t); check('Garland (seat 2): seat 3 becomes the monarch -> 2', n(S) === 2, n(S)); }
{ const P = pod(['Knights of the Black Rose'], ['Hill Giant'], ['Hill Giant']); settle(P.t);
  const S = P.put(P.g, 'Knights of the Black Rose'); settle(P.t); for (const x of P.t.games) x.you.monarch = false;
  P.g.you.monarch = true; P.t.monarchAtTurn = P.g; seen = []; const l = P.t.games.map(x => x.you.life);
  P.o.becomeMonarch(); settle(P.t);
  check('Knights of the Black Rose: you were the monarch as the turn began, seat 2 becomes it -> 1', n(S) === 1, { got: n(S), skips: sk(P.g, 'Knights of the Black Rose') });
  check('Knights of the Black Rose: seat 2 loses 2, you gain 2, seat 3 unchanged (WHO)', P.o.you.life === l[1] - 2 && P.g.you.life === l[0] + 2 && P.o2.you.life === l[2], P.t.games.map(x => x.you.life));
  P.t.monarchAtTurn = P.o; P.o2.becomeMonarch(); settle(P.t);
  check('Knights of the Black Rose: you were NOT the monarch as the turn began -> none (intervening if)', n(S) === 1, n(S)); }

console.log('== the Ring tempts you');
for (const name of ['Nazgûl', 'Sméagol, Helpful Guide', 'Gandalf, Friend of the Shire']) {
  const P = pod([name], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name); P.put(P.o, 'Hill Giant'); P.put(P.o2, 'Hill Giant'); settle(P.t); seen = [];
  P.o.emit('ring_tempts', { obj: P.o.bf.find(x => P.o.isCreature(x)), controller: 'you' }); settle(P.t);
  check(`${name}: the Ring tempts an opponent -> none`, n(S) === 0, n(S));
  P.g.emit('ring_tempts', { obj: S, controller: 'you' }); settle(P.t);
  if (name.startsWith('Gandalf')) {
    check('Gandalf: you chose Gandalf as your Ring-bearer -> none (intervening if)', n(S) === 0, n(S));
    const H = P.put(P.g, 'Hill Giant'); settle(P.t); const h0 = P.g.you.hand.length;
    P.g.emit('ring_tempts', { obj: H, controller: 'you' }); settle(P.t);
    check('Gandalf: you chose another creature -> 1, draws a card', n(S) === 1 && P.g.you.hand.length === h0 + 1, { got: n(S), hand: P.g.you.hand.length - h0 });
  } else check(`${name}: the Ring tempts you -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
}
{ const P = pod(['Nazgûl'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Nazgûl'); settle(P.t); seen = [];
  const c0 = (S.counters || {})['+1/+1'] || 0;   // its own enters trigger tempted you once already
  require('../engine2/sim/effects').ringTempts(P.g); settle(P.t);
  check('Nazgûl: the engine\'s ringTempts -> 1 trigger, a +1/+1 counter on each Wraith you control (itself)', n(S) === 1 && ((S.counters || {})['+1/+1'] || 0) === c0 + 1, { got: n(S), c: S.counters, c0 }); }
{ const P = pod(['Call of the Ring'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Call of the Ring'); settle(P.t); seen = [];
  P.g.emit('ring_tempts', { obj: undefined, controller: 'you' }); settle(P.t);
  check('Call of the Ring: tempted with no creature to choose -> none', n(S) === 0, n(S));
  const H = P.put(P.g, 'Hill Giant'); settle(P.t);
  P.g.emit('ring_tempts', { obj: H, controller: 'you' }); settle(P.t);
  check('Call of the Ring: you choose a creature as your Ring-bearer -> 1', n(S) === 1, { got: n(S), skips: sk(P.g, 'Call of the Ring') });
  P.o.emit('ring_tempts', { obj: P.put(P.o, 'Hill Giant'), controller: 'you' }); settle(P.t);
  check('Call of the Ring: an opponent chooses one -> none', n(S) === 1, n(S)); }

console.log('== dice');
const roll = (G, rolls, sides) => { const batch = { rolls, sum: rolls.reduce((a, b) => a + b, 0), sides }; for (const r of rolls) G.emit('die_roll', { amount: r, sides, controller: 'you', batch }); };
for (const name of ['Vexing Puzzlebox', 'Wyll, Blade of Frontiers', 'Barbarian Class']) {
  const P = pod([name], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name); P.put(P.g, 'Hill Giant'); settle(P.t); if (name === 'Barbarian Class') S.level = 2; seen = [];
  roll(P.o, [3], 6); settle(P.t); check(`${name}: an opponent rolls -> none`, n(S) === 0, n(S));
  roll(P.g, [2, 5, 4], 6); settle(P.t); check(`${name}: you roll three dice at once -> 1 (one or more dice)`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
  roll(P.g, [1], 20); settle(P.t); check(`${name}: another roll -> 2`, n(S) === 2, n(S));
}
{ const P = pod(['Barbarian Class'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Barbarian Class'); settle(P.t); S.level = 1; seen = [];
  roll(P.g, [4], 6); settle(P.t); check('Barbarian Class: level 1 -> none (the level 2 ability)', n(S) === 0, n(S)); }
{ const P = pod(['Vexing Puzzlebox'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Vexing Puzzlebox'); settle(P.t); seen = [];
  roll(P.g, [2, 5], 6); settle(P.t);
  check('Vexing Puzzlebox: rolls 2 and 5 -> 7 charge counters (the total)', ((S.counters || {}).charge || 0) === 7, S.counters); }
{ const P = pod(['Vexing Puzzlebox'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Vexing Puzzlebox'); settle(P.t); seen = []; S.counters = {};
  const OPS = require('../engine2/sim/effects').OPS; const ctx = { src: S, abilityText: 'Roll two six-sided dice.' };
  OPS.roll_die(P.g, { op: 'roll_die', text: 'Roll two six-sided dice.' }, ctx); settle(P.t);
  const tot = (ctx.dice || []).reduce((a, b) => a + b, 0);
  check('Vexing Puzzlebox: the engine\'s own roll of two dice -> 1 trigger, counters = their total', n(S) === 1 && (ctx.dice || []).length === 2 && ((S.counters || {}).charge || 0) === tot, { got: n(S), dice: ctx.dice, c: S.counters, skips: sk(P.g, 'Vexing Puzzlebox') }); }
{ const P = pod(['Netherese Puzzle-Ward'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Netherese Puzzle-Ward'); settle(P.t); seen = [];
  roll(P.g, [5], 6); settle(P.t); check('Netherese Puzzle-Ward: a 5 on a d6 -> none', n(S) === 0, n(S));
  roll(P.g, [6, 6], 6); settle(P.t); check('Netherese Puzzle-Ward: two 6s on d6s -> 2 (each die)', n(S) === 2, { got: n(S), skips: sk(P.g, 'Netherese Puzzle-Ward') });
  roll(P.g, [20], 20); settle(P.t); check('Netherese Puzzle-Ward: a 20 on a d20 -> 3', n(S) === 3, n(S));
  roll(P.g, [6], 20); settle(P.t); check('Netherese Puzzle-Ward: a 6 on a d20 -> still 3', n(S) === 3, n(S));
  roll(P.o, [6], 6); settle(P.t); check('Netherese Puzzle-Ward: an opponent rolls a 6 -> still 3', n(S) === 3, n(S)); }

console.log('== coin flips (the real flip: filter.js flipCoins)');
const flip = (G, wins) => { const r = G.rng; G.rng = () => (wins ? 0 : 0.99); F.flipCoins(G, {}, null, { until: false }); G.rng = r; };
for (const name of ['Okaun, Eye of Chaos', 'Zndrsplt, Eye of Wisdom']) {
  const P = pod(['Hill Giant'], [name], ['Hill Giant']); const S = P.put(P.o, name); settle(P.t); seen = [];
  flip(P.g, false); settle(P.t); check(`${name} (seat 2): seat 1 loses a flip -> none`, n(S) === 0, n(S));
  flip(P.g, true); settle(P.t); check(`${name} (seat 2): seat 1 wins a flip -> 1 (a player)`, n(S) === 1, { got: n(S), skips: sk(P.o, name) });
  flip(P.o, true); settle(P.t); check(`${name} (seat 2): its controller wins -> 2`, n(S) === 2, n(S));
}
{ const P = pod(['Hill Giant'], ['Zndrsplt, Eye of Wisdom'], ['Hill Giant']); const S = P.put(P.o, 'Zndrsplt, Eye of Wisdom'); settle(P.t); seen = [];
  const h = P.t.games.map(x => x.you.hand.length);
  flip(P.o2, true); settle(P.t);
  check('Zndrsplt (seat 2): seat 3 wins -> seat 2 draws, seats 1 and 3 do not (WHO)', P.o.you.hand.length === h[1] + 1 && P.g.you.hand.length === h[0] && P.o2.you.hand.length === h[2], P.t.games.map((x, i) => x.you.hand.length - h[i])); }
{ const P = pod(['Okaun, Eye of Chaos'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Okaun, Eye of Chaos'); settle(P.t); seen = [];
  P.g.rng = (() => { const v = [0.1, 0.2, 0.9]; let i = 0; return () => v[i++ % 3]; })(); F.flipCoins(P.g, {}, null, { until: true }); settle(P.t);
  check('Okaun: "flip until you lose": two wins -> 2 triggers', n(S) === 2, n(S)); }
{ const P = pod(['Tavern Scoundrel'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Tavern Scoundrel'); settle(P.t); seen = [];
  const tr = G => G.bf.filter(x => /Treasure/.test(x.def.name)).length;
  flip(P.o, true); settle(P.t); check('Tavern Scoundrel: an opponent wins a flip -> none', n(S) === 0 && tr(P.g) === 0, n(S));
  flip(P.g, false); settle(P.t); check('Tavern Scoundrel: you lose a flip -> none', n(S) === 0, n(S));
  flip(P.g, true); settle(P.t); check('Tavern Scoundrel: you win a flip -> 1, two Treasures for you only (WHO)', n(S) === 1 && tr(P.g) === 2 && tr(P.o) === 0 && tr(P.o2) === 0, { got: n(S), t: P.t.games.map(tr) }); }

// T285: the data files "Whenever you win a coin flip" under counter_placed (Chance Encounter); it was heard on every counter
// (its own luck counter re-triggered it until the loop cap) and never on a real flip. game.js hears it through this reader.
{ const P = pod(['Chance Encounter'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Chance Encounter'); const H = P.put(P.g, 'Hill Giant'); settle(P.t);
  let ce = 0; const tc1 = Game.prototype._triggerCtx; Game.prototype._triggerCtx = function (q) { const c = tc1.call(this, q); if (c && q.src === S && q.rec && q.rec.a && /win a coin flip/i.test(q.rec.a.text || '')) ce++; return c; };
  const luck = () => (S.counters && S.counters.luck) || 0;
  try {
    P.g.addCounter(H, '+1/+1', 1); settle(P.t); check('Chance Encounter: a +1/+1 counter put on your creature -> none (not a counter trigger)', ce === 0 && luck() === 0, { ce, luck: luck() });
    P.g.addCounter(S, 'charge', 1); settle(P.t); check('Chance Encounter: a counter put on it -> none (once looped to the cap)', ce === 0 && luck() === 0, { ce, luck: luck() });
    flip(P.o, true); settle(P.t); check('Chance Encounter: an opponent wins a flip -> none', ce === 0 && luck() === 0, { ce, luck: luck() });
    flip(P.g, false); settle(P.t); check('Chance Encounter: you lose a flip -> none', ce === 0, ce);
    flip(P.g, true); settle(P.t); check('Chance Encounter: you win a flip -> 1, one luck counter (its own counter does not re-trigger it)', ce === 1 && luck() === 1, { ce, luck: luck() });
    flip(P.g, true); settle(P.t); check('Chance Encounter: a second win -> 2 luck counters', ce === 2 && luck() === 2, { ce, luck: luck() });
  } finally { Game.prototype._triggerCtx = tc1; } }

console.log('== completing a dungeon');
for (const name of ['Varis, Silverymoon Ranger', 'Loot Dispute', 'Sefris of the Hidden Ways']) {
  const P = pod([name], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, name); P.put(P.g, 'Hill Giant'); settle(P.t); seen = [];
  P.o.dungeon = { name: 'Lost Mine of Phandelver' }; DG.complete ? DG.complete(P.o) : P.o.emit('dungeon_completed', { controller: 'you' }); settle(P.t);
  check(`${name}: an opponent completes a dungeon -> none`, n(S) === 0, n(S));
  P.g.dungeon = { name: 'Lost Mine of Phandelver' }; DG.complete ? DG.complete(P.g) : P.g.emit('dungeon_completed', { controller: 'you' }); settle(P.t);
  check(`${name}: you complete a dungeon -> 1`, n(S) === 1, { got: n(S), skips: sk(P.g, name) });
}
{ const P = pod(['Varis, Silverymoon Ranger'], ['Hill Giant'], ['Hill Giant']); const S = P.put(P.g, 'Varis, Silverymoon Ranger'); settle(P.t); seen = [];
  const wolves = G => G.bf.filter(x => /Wolf/.test(x.def.name)).length;
  P.g.dungeon = { name: 'Tomb of Annihilation' }; (DG.complete || (() => {}))(P.g); settle(P.t);
  check('Varis: a 2/2 Wolf for you only (WHO)', wolves(P.g) === 1 && wolves(P.o) === 0 && wolves(P.o2) === 0, P.t.games.map(wolves)); }

console.log('== simultaneous triggers on the person\'s seat: they choose the order');
{ const P = pod(['Wyll, Blade of Frontiers', 'Vexing Puzzlebox'], ['Hill Giant'], ['Hill Giant']); const W = P.put(P.g, 'Wyll, Blade of Frontiers'); const V = P.put(P.g, 'Vexing Puzzlebox'); settle(P.t); seen = [];
  let asked = null; P.g.isHuman = true; const pl = P.g.pilot; const ot = pl.orderTriggers;
  pl.orderTriggers = (g, qs) => { asked = qs.map(q => q.src.def.name); qs.reverse(); };
  roll(P.g, [3], 6); settle(P.t); pl.orderTriggers = ot;
  check('Wyll + Vexing Puzzlebox: both trigger from one roll', n(W) === 1 && n(V) === 1, { w: n(W), v: n(V) });
  check('the person\'s pilot was asked to order the two triggers', !!asked && asked.length === 2, asked); }

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
