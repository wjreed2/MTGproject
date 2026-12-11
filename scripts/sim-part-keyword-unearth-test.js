#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:unearth granted to graveyard cards (P41, 702.84a): "Each Sliver creature card in your graveyard
// has unearth {2}" (Dregscape Sliver), "Each creature card in your graveyard has unearth {2}{B}" (Sedris). Only while the
// granting permanent is on the battlefield. Real cards; no DB.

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
const kinds = (g, o) => g.graveyardKeywordOptions().filter(x => x.obj === o);
const toGy = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'graveyard'); g.dirty(); return o; };

{
  const { t, g } = pod(['Dregscape Sliver', 'Muscle Sliver', 'Grizzly Bears']);
  const ms = toGy(g, 'Muscle Sliver'), gb = toGy(g, 'Grizzly Bears');
  check('no Dregscape Sliver on the battlefield: Muscle Sliver in the graveyard has no unearth', kinds(g, ms).length === 0);
  put(g, 'Dregscape Sliver');
  const k = kinds(g, ms);
  check('Dregscape Sliver: Muscle Sliver in the graveyard has unearth {2}', k.length === 1 && k[0].kind === 'unearth' && k[0].cost.generic === 2, k.map(x => [x.kind, x.cost]));
  check('…a non-Sliver creature card does not', kinds(g, gb).length === 0);
  g.useGraveyardKeyword(k[0]); g.flush(); t.run(); g.flush();   // (P50: unearth goes on the stack)
  check('…unearthed: on the battlefield, can attack (haste), marked to be exiled', ms.zone === 'battlefield' && g.chars(ms).keywords.has('haste') && ms.unearthed, [ms.zone, ms.sick, ms.unearthed]);
}
{
  const { t, g } = pod(['Sedris, the Traitor King', 'Grizzly Bears', 'Opt']);
  put(g, 'Sedris, the Traitor King');
  const gb = toGy(g, 'Grizzly Bears'), op = toGy(g, 'Opt');
  const k = kinds(g, gb);
  check('Sedris: Grizzly Bears in the graveyard has unearth {2}{B}', k.length === 1 && k[0].cost.generic === 2 && k[0].cost.pips.join('') === 'B', k.map(x => x.cost));
  check('…a noncreature card does not', kinds(g, op).length === 0);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
