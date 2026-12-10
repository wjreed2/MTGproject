#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:poisonous (P41, 702.70a): "whenever this creature deals combat damage to a player, that player
// gets N poison counters" — printed (Pit Scorpion) and granted with its N (Virulent Sliver to Slivers, Snake Cult
// Initiation's "poisonous 3"), one trigger per instance. Real cards at a three-seat table, through Game#combatPhase.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const RD_GK = require('../engine2/sim/read/grant_keyword');
const fx = require('./fixtures/parts/p41-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = n => { const r = fx.find(x => x.name === n); if (!r) throw new Error('no fixture row: ' + n); return r; };
const LANDS = ['Forest', 'Mountain', 'Island', 'Swamp', 'Plains'];
function deck(names, commander) {
  const cards = [...new Set([commander || 'Ornithopter', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }));
  for (const l of LANDS) cards.push(Object.assign({}, row(l), { qty: 12 }));
  return sim.loadDeck({ name: 'T', commander: commander || 'Ornithopter', cards });
}
/** A two-seat table, seat 0 with `names` and 12 lands in play; `top` = its library's top cards in order. */
function pod(names, top, commander, oppNames) {
  const t = new Table([0, 1, 2].map(i => ({ deck: deck(i ? oppNames || [] : names.concat(top || []), i ? null : commander), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 5; x.turnSeq = 5; x.turnKey = 'y5'; x.phase = 'main1'; for (const c of x.you.hand.slice()) x.move(c, 'library'); }
  const g = t.games[0]; t.active = g;
  if (process.env.DBG) for (const x of t.games) { const n0 = x.note.bind(x); x.note = s => { console.log('      [' + x.name + '] ' + s); return n0(s); }; }
  for (const l of LANDS) for (let i = 0; i < 4; i++) g.move(g.you.library.find(o => o.def.name === l), 'battlefield');
  // library: `top` in order, then lands only (a cascade with no hit among `top` finds nothing)
  const lib = g.you.library, want = (top || []).map(n => lib.find(o => o.def.name === n));
  const rest = lib.filter(o => !want.includes(o) && o.def.isLand);
  const others = lib.filter(o => !want.includes(o) && !o.def.isLand);
  lib.length = 0; lib.push(...want, ...rest, ...others.filter(o => !names.includes(o.def.name)));
  for (const o of others.filter(o => names.includes(o.def.name))) lib.push(o);
  g.cascades = 0; const c0 = g.cascade.bind(g); g.cascade = function (o) { this.cascades++; return c0(o); };
  g.flush();
  return { t, g };
}
const put = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'battlefield'); o.sick = false; g.flush(); return o; };
function cast(t, g, n, zone) {
  const o = (zone === 'command' ? g.you.command : g.you.library).find(x => x.def.name === n);
  if (zone !== 'command') g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false;
  g.dirty();
  const info = g.castable(o, zone === 'command' ? 'command' : 'hand');
  if (!info) { check('cast ' + n, false, 'not castable'); return 0; }
  const before = g.cascades; g.cast(o, info);
  for (const x of t.games) x.flush(); t.settle(); t.run(); for (const x of t.games) x.flush();
  return g.cascades - before;
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const putOn = (g, n, host) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'battlefield'); o.attachedTo = host; g.dirty(); g.flush(); return o; };
const poison = (g, t, s) => g.opps.find(p => p.game === t.games[s]).poison || 0;
/** Combat: `ag` attacks with each [attacker, defending game] pair; no blocks (as scripts/sim-playtest-c2-test.js). */
function attackWith(t, ag, pairs) {
  const pOf = h => ag.opps.find(p => p.game === h);
  for (const x of t.games) x.pilot.chooseBlocks = () => new Map();
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(pairs.map(([a, d]) => [a, pOf(d)])); return pairs.map(x => x[0]); };
  ag.pilot.chooseDefender = (h, a) => h.attackPlan && h.attackPlan.get(a);
  for (const [a] of pairs) a.sick = false;
  t.active = ag; ag.extraCombats = 0; ag.phase = 'combat';
  ag.combatPhase(0);
  ag.flush(); t.settle(); ag.flush();
  ag.phase = 'main2';
}

{
  const { t, g } = pod(['Pit Scorpion']);
  const ps = put(g, 'Pit Scorpion');
  attackWith(t, g, [[ps, t.games[1]]]); settle(t);
  check('Pit Scorpion (printed poisonous 1) connects: one poison counter', poison(g, t, 1) === 1, poison(g, t, 1));
}
{
  const { t, g } = pod(['Virulent Sliver', 'Muscle Sliver']);
  const vs = put(g, 'Virulent Sliver'), ms = put(g, 'Muscle Sliver');
  attackWith(t, g, [[ms, t.games[2]]]); settle(t);
  check('Virulent Sliver gives Muscle Sliver poisonous 1: one poison counter', poison(g, t, 2) === 1, poison(g, t, 2));
}
{
  const { t, g } = pod(['Snake Cult Initiation', 'Pit Scorpion']);
  const ps = put(g, 'Pit Scorpion'); putOn(g, 'Snake Cult Initiation', ps);
  attackWith(t, g, [[ps, t.games[1]]]); settle(t);
  check('Snake Cult Initiation on Pit Scorpion: poisonous 3 and its own poisonous 1, two triggers: four counters', poison(g, t, 1) === 4, poison(g, t, 1));
}
{
  // granted renown N (P39's keyword, granted: Aragorn "attacking creatures you control have first strike and renown 1")
  const { t, g } = pod(['Aragorn, Hornburg Hero', 'Grizzly Bears']);
  put(g, 'Aragorn, Hornburg Hero'); const gb = put(g, 'Grizzly Bears');
  attackWith(t, g, [[gb, t.games[1]]]); settle(t);
  check('Aragorn: an attacking Grizzly Bears has renown 1; it connects: a +1/+1 counter, renowned', ((gb.counters || {})['+1/+1'] || 0) >= 1 && !!gb.renowned, [gb.counters, gb.renowned]);
}
// frenzy N (702.68a): no catalogue card prints it; granted by Frenzy Sliver ("all Sliver creatures have frenzy 1")
{
  const { t, g } = pod(['Frenzy Sliver', 'Muscle Sliver']);
  put(g, 'Frenzy Sliver'); const ms = put(g, 'Muscle Sliver');
  const seen = []; { const n0 = g.note.bind(g); g.note = s => { if (/frenzy \d+:/.test(s)) seen.push(s); return n0(s); }; }
  attackWith(t, g, [[ms, t.games[1]]]); settle(t);
  check('Frenzy Sliver gives Muscle Sliver frenzy 1: unblocked, one trigger', seen.length === 1 && /Muscle Sliver/.test(seen[0]), seen);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
