#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:outlast granted (P41, 702.107a): "[cost], {T}: put a +1/+1 counter on this creature; activate
// only as a sorcery" — given by Enduring Sliver ("other Sliver creatures you control have outlast {2}") and Arcus Acolyte
// ("each other creature you control without a +1/+1 counter on it has outlast {G/W}"). Real cards; no DB.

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
const outl = (g, o) => g.grantedAbilities(o).filter(r => r.outlast);
const p1 = o => (o.counters || {})['+1/+1'] || 0;
function act(t, g, o, rec) { for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty(); t.active = g; const info = g.activatable(o, rec); if (!info) return false; g.activate(o, rec, info); settle(t); return true; }

{
  const { t, g } = pod(['Enduring Sliver', 'Muscle Sliver', 'Grizzly Bears']);
  const es = put(g, 'Enduring Sliver'), ms = put(g, 'Muscle Sliver'), gb = put(g, 'Grizzly Bears');
  const a = outl(g, ms);
  check('Enduring Sliver: Muscle Sliver has outlast {2}', a.length === 1 && a[0].a.cost.mana === '{2}', a.map(r => r.a.text));
  check('…a non-Sliver does not', outl(g, gb).length === 0);
  check('…Enduring Sliver itself: its own printed outlast only, none granted', outl(g, es).length === 0 && es.def.activated.filter(r => r.outlast).length === 1);
  const c0 = p1(ms);
  check('…activated: Muscle Sliver gets a +1/+1 counter and taps', act(t, g, ms, a[0]) && p1(ms) === c0 + 1 && ms.tapped, [p1(ms), ms.tapped]);
  g.phase = 'combat'; ms.tapped = false;
  check('…only as a sorcery: not in combat', !g.activatable(ms, outl(g, ms)[0]));
}
{
  const { t, g } = pod(['Arcus Acolyte', 'Grizzly Bears']);
  put(g, 'Arcus Acolyte'); const gb = put(g, 'Grizzly Bears');
  const a = outl(g, gb);
  check('Arcus Acolyte: a creature without a +1/+1 counter has outlast {G/W}', a.length === 1 && a[0].a.cost.mana === '{G/W}', a.map(r => r.a.text));
  act(t, g, gb, a[0]);
  check('…used once: now it has a counter, it no longer has outlast', p1(gb) === 1 && outl(g, gb).length === 0, [p1(gb), outl(g, gb).length]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
