#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:firebending granted (P41): "whenever this creature attacks, add N {R}; this mana lasts until end
// of combat" — granted with its N (Fire Nation Palace "gains firebending 4", Sozin's Comet "each creature you control gains
// firebending 5"), each instance its own. Real cards, through Game#combatPhase.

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

const fired = g => { const out = []; const n0 = g.note.bind(g); g.note = s => { const m = /firebending (\d+): add/.exec(s); if (m) out.push(+m[1]); return n0(s); }; return out; };
{
  const { t, g } = pod(['Grizzly Bears']);
  const gb = put(g, 'Grizzly Bears'); g.addMod(gb, { kw: 'firebending', n: 4, until: 'eot' }); g.dirty();
  const f = fired(g);
  attackWith(t, g, [[gb, t.games[1]]]); settle(t);
  check('a creature granted firebending 4 attacks: {R}{R}{R}{R}', f.join() === '4', f);
}
{
  const { t, g } = pod(["Sozin's Comet", 'Grizzly Bears', 'Hill Giant']);
  const gb = put(g, 'Grizzly Bears'), hg = put(g, 'Hill Giant');
  const o = g.you.library.find(x => x.def.name === "Sozin's Comet"); g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty();
  g.cast(o, g.castable(o, 'hand')); settle(t);
  const f = fired(g);
  attackWith(t, g, [[gb, t.games[1]], [hg, t.games[2]]]); settle(t);
  check("Sozin's Comet, two creatures attack: firebending 5 each", f.join() === '5,5', f);
}
{
  const { t, g } = pod(['Grizzly Bears']);
  const gb = put(g, 'Grizzly Bears'); g.addMod(gb, { kw: 'firebending', n: 4, until: 'eot' }); g.addMod(gb, { kw: 'firebending', n: 2, until: 'eot' }); g.dirty();
  const f = fired(g);
  attackWith(t, g, [[gb, t.games[1]]]); settle(t);
  check('two grants (4 and 2): each instance on its own', f.sort().join() === '2,4', f);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
