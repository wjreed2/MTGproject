#!/usr/bin/env node
'use strict';
// T159: group activated-ability cost cuts beyond creatures / artifacts / lands (read/cost.js g3, Game#groupAbilityCut):
// "Activated abilities of artifact tokens you control cost {1} less to activate" (Mutagen Man) and "As long as you control your
// commander, activated abilities of cards in your graveyard cost {2} less to activate. This effect can't reduce the mana in
// that ability's activation cost to less than one mana." (Convergence of Dominion), at three seats (me, op, op2).
// Rows: scripts/fixtures/parts/t159-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { tokenDef } = require('../engine2/sim/cards');
const RC = require('../engine2/sim/read/cost');
const FX = require('./fixtures/parts/t159-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Hill Giant', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }))
  .concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 12 }))) });
function pod(lists) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, zone || 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const lands = (g, name, n) => { for (let i = 0; i < n; i++) put(g, name); };
  return { t, g: t.games, put, lands };
}
const gaps = (g, n) => [...(g.skips.get(n) || [])];
const clue = g => g.createToken(tokenDef({ name: 'Clue', types: 'Artifact — Clue', abilities_text: '{2}, Sacrifice this artifact: Draw a card.' }), { tapped: false });
const recOf = (o, re) => o.def.activated.find(r => re.test(r.a.text || ''));
const gen = (g, o, re) => { const r = recOf(o, re); const i = r && g.activatable(o, r); return i ? i.cost.generic : null; };

// ── reading ──
for (const [n, want] of [['Mutagen Man, Living Ooze', { types: ['artifact'], token: true, n: 1, floor: 0 }], ['Convergence of Dominion', { types: ['gycard'], cond: true, n: 2, floor: 1 }]]) {
  const d = sim.loadDeck(deckOf([n])).unique.find(x => x.name === n);
  const rds = []; for (const r of d.statics) for (const e of r.a.effects || []) if (e.op === 'cost_reduction') rds.push(RC.read(e, r.a, d));
  check(`${n}: read as a group ability cut ${JSON.stringify(want)}`, rds.some(rd => rd.by === 'group' && !rd.unread && Object.keys(want).every(k => JSON.stringify(rd[k]) === JSON.stringify(want[k]))), rds);
}

// ── Mutagen Man: my artifact tokens only ──
console.log('Mutagen Man ("Activated abilities of artifact tokens you control cost {1} less to activate"): my Clue costs {1}; my Mind Stone, op\'s / op2\'s Clue unchanged');
for (const seat of [0, 1, 2]) {
  const all = ['Mutagen Man, Living Ooze', 'Mind Stone'];
  const { g, put, lands } = pod([all, all, all]);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  for (const x of g) lands(x, 'Island', 3);
  put(me, 'Mutagen Man, Living Ooze');
  const c0 = clue(me), c1 = clue(op), c2 = clue(op2), ms = put(me, 'Mind Stone');
  check(`seat ${seat} (me): my Clue's {2} costs {1}`, gen(me, c0, /draw/i) === 1, gen(me, c0, /draw/i));
  check(`seat ${seat} (me): my nontoken Mind Stone's {1} stays {1}`, gen(me, ms, /draw/i) === 1, gen(me, ms, /draw/i));
  check(`seat ${seat} (op): op's Clue stays {2}`, gen(op, c1, /draw/i) === 2, gen(op, c1, /draw/i));
  check(`seat ${seat} (op2): op2's Clue stays {2}`, gen(op2, c2, /draw/i) === 2, gen(op2, c2, /draw/i));
  // (put onto the battlefield, not cast: its "create X Mutagen tokens" has no X here and notes that, not a cost gap)
  check(`seat ${seat}: no cost gap on Mutagen Man`, !gaps(me, 'Mutagen Man, Living Ooze').some(x => /cost/i.test(x)), gaps(me, 'Mutagen Man, Living Ooze'));
}
{
  const { g, put, lands } = pod([['Mutagen Man, Living Ooze'], ['Mind Stone'], ['Mind Stone']]);
  const me = g[0]; lands(me, 'Island', 1); put(me, 'Mutagen Man, Living Ooze'); const c = clue(me);
  const r = recOf(c, /draw/i), info = me.activatable(c, r), hand0 = me.you.hand.length;
  check('real activation: one Island pays my Clue (sacrificed, a card drawn)', !!info && (me.activate(c, r, info), me.table.settle && me.table.settle(), (() => { while (me.table.stack.length) { me.table.stack.pop().resolve(); } })(), c.zone !== 'battlefield' && me.you.hand.length === hand0 + 1), [!!info, c.zone, me.you.hand.length - hand0]);
}

// ── Convergence of Dominion: abilities of cards in my graveyard, while I control my commander ──
console.log('Convergence of Dominion: Reassembling Skeleton\'s {1}{B} from my graveyard costs {B} with my commander out, {1}{B} without; op\'s / op2\'s unchanged');
for (const seat of [0, 1, 2]) {
  const all = ['Convergence of Dominion', 'Reassembling Skeleton'];
  const { g, put, lands } = pod([all, all, all]);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  for (const x of g) lands(x, 'Swamp', 3);
  put(me, 'Convergence of Dominion');
  const sk = [me, op, op2].map(x => put(x, 'Reassembling Skeleton', 'graveyard'));
  const c = (x, o) => { for (const r of o.def.gyAbilities || []) { const i = x.graveyardActivatable(o, r); if (i) return i.cost.generic + i.cost.pips.length; } return null; };
  check(`seat ${seat} (me): no commander out: my Skeleton costs 2 mana`, c(me, sk[0]) === 2, c(me, sk[0]));
  put(me, 'Grizzly Bears');
  check(`seat ${seat} (me): commander out: my Skeleton costs 1 mana ({B}: never below one)`, c(me, sk[0]) === 1, c(me, sk[0]));
  check(`seat ${seat} (op): op's Skeleton still 2 mana`, c(op, sk[1]) === 2, c(op, sk[1]));
  check(`seat ${seat} (op2): op2's Skeleton still 2 mana`, c(op2, sk[2]) === 2, c(op2, sk[2]));
  check(`seat ${seat}: no gap on Convergence of Dominion`, !gaps(me, 'Convergence of Dominion').length, gaps(me, 'Convergence of Dominion'));
}

// ── "Whenever you get one or more {E}" (read/trigger_counter_placed.js hear 'energy', Game#givePlayerCounter emits it) ──
const resolveAll = t => { t.settle && t.settle(); for (const x of t.games) x.flush(); while (t.stack.length) { t.stack.pop().resolve(); t.settle && t.settle(); for (const x of t.games) x.flush(); } };
const lifeAll = g => g.map(x => x.you.life);
console.log('Aether Revolt ("Whenever you get one or more {E}, this enchantment deals that much damage to any target"): my energy only, that much');
for (const seat of [0, 1, 2]) {
  const all = ['Aether Revolt'];
  const { t, g, put } = pod([all, all, all]);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  t.active = me; put(me, 'Aether Revolt');
  const before = lifeAll(g), dmg0 = g.flatMap(x => x.bf).reduce((n, o) => n + (o.damage || 0), 0);
  op.givePlayerCounter('energy', 3); op2.givePlayerCounter('energy', 1); resolveAll(t);
  const mid = lifeAll(g);
  check(`seat ${seat}: op / op2 getting energy does not trigger my Aether Revolt`, JSON.stringify(mid) === JSON.stringify(before), [before, mid]);
  me.givePlayerCounter('energy', 2); resolveAll(t);
  const after = lifeAll(g), lost = before.reduce((n, l, i) => n + (l - after[i]), 0), dmg1 = g.flatMap(x => x.bf).reduce((n, o) => n + (o.damage || 0), 0);
  check(`seat ${seat}: I get {E}{E}: 2 damage dealt (that much), not to me`, lost + (dmg1 - dmg0) === 2 && after[seat] === before[seat], [before, after, dmg1 - dmg0]);
  check(`seat ${seat}: my energy is 2 (the counters stay)`, (me.you.pcounters || {}).energy === 2, me.you.pcounters);
  check(`seat ${seat}: no gap on Aether Revolt`, !gaps(me, 'Aether Revolt').length, gaps(me, 'Aether Revolt'));
}
console.log('Brotherhood Scribe ("Whenever you get one or more {E} during your turn, creatures you control get +1/+1 until end of turn"): my turn only, my creatures only');
for (const seat of [0, 1, 2]) {
  const all = ['Brotherhood Scribe'];
  const { t, g, put } = pod([all, all, all]);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const sc = put(me, 'Brotherhood Scribe'), mine = put(me, 'Hill Giant'), theirs = put(op, 'Hill Giant'), th2 = put(op2, 'Hill Giant');
  const P = (x, o) => { const c = x.chars(o); return c.power + '/' + c.toughness; };
  t.active = op; me.givePlayerCounter('energy', 1); resolveAll(t);
  check(`seat ${seat}: I get {E} on op's turn: no pump (Hill Giant 3/3)`, P(me, mine) === '3/3', P(me, mine));
  t.active = me; op.givePlayerCounter('energy', 1); resolveAll(t);
  check(`seat ${seat}: op gets {E} on my turn: no pump`, P(me, mine) === '3/3', P(me, mine));
  me.givePlayerCounter('energy', 1); resolveAll(t);
  check(`seat ${seat}: I get {E} on my turn: my Hill Giant 4/4, op's / op2's 3/3`, P(me, mine) === '4/4' && P(op, theirs) === '3/3' && P(op2, th2) === '3/3', [P(me, mine), P(op, theirs), P(op2, th2)]);
  void sc;
  check(`seat ${seat}: no gap on Brotherhood Scribe`, !gaps(me, 'Brotherhood Scribe').length, gaps(me, 'Brotherhood Scribe'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
