#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:melee (P41, 702.121): "whenever this creature attacks, it gets +1/+1 until end of turn for each
// opponent you attacked with a creature this combat" — printed and granted (statics to others / a type / all, an ability
// until end of turn), each instance its own trigger (a granted one too). Real cards at a three-seat table; no DB.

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
const LANDS = ['Forest', 'Mountain', 'Island', 'Swamp'];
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
const inGy = (g, n) => g.you.graveyard.some(o => o.def.name === n);


const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); t.run(); } for (const x of t.games) x.flush(); };
const upkeep = (t, g) => { t.active = g; g._phase('upkeep'); g.suspendUpkeep(); settle(t); };
const tc = o => (o.counters || {}).time || 0;



const pt = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
/** Declare `atts` as seat 0's attackers, each at the seat given (1 or 2), and let the attack triggers resolve. */
function attack(t, g, atts) {
  g.phase = 'combat'; g.combat = { attackers: atts.map(x => x[0]), declared: atts.map(x => x[0]), index: 1, blocked: new Set() };
  g.attackPlan = new Map(atts.map(([o, s]) => [o, t.games[s]])); for (const [o] of atts) { o.attacking = true; o.tapped = true; }
  for (const [o] of atts) g.emit('attack', { obj: o, opp: g.attackPlan.get(o) });
  settle(t);
}

{
  const { t, g } = pod(['Adriana, Captain of the Guard', 'Hill Giant'], []);
  const ad = put(g, 'Adriana, Captain of the Guard'), hg = put(g, 'Hill Giant');
  const p0 = pt(g, ad);
  attack(t, g, [[ad, 1], [hg, 2]]);
  check('Adriana (melee) attacks one opponent, Hill Giant the other: two opponents attacked, +2/+2', pt(g, ad) === (+p0.split('/')[0] + 2) + '/' + (+p0.split('/')[1] + 2), [p0, pt(g, ad)]);
  check('…Hill Giant has melee from Adriana ("other creatures you control have melee"): 3/3 → 5/5', pt(g, hg) === '5/5', pt(g, hg));
}
{
  const { t, g } = pod(['Adriana, Captain of the Guard', 'Hill Giant'], []);
  const ad = put(g, 'Adriana, Captain of the Guard'), hg = put(g, 'Hill Giant');
  const p0 = pt(g, ad);
  attack(t, g, [[ad, 1], [hg, 1]]);
  check('…both at the same opponent: one opponent attacked, +1/+1 each', pt(g, hg) === '4/4' && pt(g, ad) === (+p0.split('/')[0] + 1) + '/' + (+p0.split('/')[1] + 1), [pt(g, hg), pt(g, ad)]);
}
{
  const { t, g } = pod(['Adriana, Captain of the Guard', 'Titania, Proud Pummeler', 'Hill Giant'], []);
  put(g, 'Adriana, Captain of the Guard'); put(g, 'Titania, Proud Pummeler'); const hg = put(g, 'Hill Giant');
  attack(t, g, [[hg, 1]]);
  check('two "other creatures you control have melee" (Adriana, Titania): Hill Giant has two instances, each triggers: one opponent, +2/+2', pt(g, hg) === '5/5', pt(g, hg));
}
{
  const { t, g } = pod(['Glory to the Empire!', 'Hill Giant', 'Ornithopter'], []);
  put(g, 'Glory to the Empire!'); const hg = put(g, 'Hill Giant');
  attack(t, g, [[hg, 1]]);
  check('Glory to the Empire! ("creatures you control have melee"): Hill Giant attacking one opponent, 4/4', pt(g, hg) === '4/4', pt(g, hg));
}
{
  const { t, g } = pod(['Drogskol Reinforcements', 'Hill Giant'], []);
  const dr = put(g, 'Drogskol Reinforcements'), hg = put(g, 'Hill Giant');
  attack(t, g, [[hg, 1], [dr, 2]]);
  check('Drogskol Reinforcements ("other Spirits you control have melee"): a non-Spirit (Hill Giant) gets nothing', pt(g, hg) === '3/3', pt(g, hg));
}
{
  const { t, g } = pod(["Vivien's Stampede", 'Hill Giant'], []);
  const hg = put(g, 'Hill Giant');
  const o = g.you.library.find(x => x.def.name === "Vivien's Stampede"); g.move(o, 'hand');
  const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t); }
  attack(t, g, [[hg, 1]]);
  check("Vivien's Stampede: creatures you control gain melee until end of turn (Hill Giant +1/+1 attacking one opponent)", !!info && pt(g, hg) === '4/4', [!!info, pt(g, hg)]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
