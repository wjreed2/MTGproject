#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:vanishing granted (P41, 702.63): "at the beginning of your upkeep, remove a time counter from
// it; when the last is removed, sacrifice it" — Maelstrom Djinn "put two time counters on it and it gains vanishing".
// Flesh Duplicate's copy exception ("vanishing 3 if that creature doesn't have vanishing") is the clone's (T178). Real cards.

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
const upkeep = (t, g) => { t.active = g; g._phase('upkeep'); g.emit('upkeep'); settle(t); };
const printed = n => (sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n));
const rdsOf = (n, kw) => { const d = printed(n); return ['statics', 'triggers', 'replacements'].flatMap(k => (d[k] || []).flatMap(rec => (rec.a.effects || []).filter(e => e.op === 'grant_keyword' && String(e.keyword).toLowerCase() === kw).map(e => RD_GK.read(e, rec.a, d)))); };

{
  const r = rdsOf('Maelstrom Djinn', 'vanishing');
  check('Maelstrom Djinn: "it gains vanishing" read (for good)', r.length === 1 && !r[0].unread && r[0].until === 'permanent', r);
  const { t, g } = pod(['Maelstrom Djinn']);
  const dj = put(g, 'Maelstrom Djinn');
  g.addCounter(dj, 'time', 2); g.addMod(dj, { kw: 'vanishing' }); g.dirty();
  upkeep(t, g);
  check('…with two time counters, its upkeep: one comes off', dj.zone === 'battlefield' && dj.counters.time === 1, [dj.zone, dj.counters]);
  upkeep(t, g);
  check('…the next: the last comes off and it is sacrificed', dj.zone === 'graveyard', dj.zone);
}
{
  // T178: the copy's exception is read by read/copy_permanent.js (except.kwIfNot), not as a bare vanishing grant; played:
  // a copy of a creature without vanishing has vanishing 3 (three time counters, one off each upkeep)
  const r = rdsOf('Flesh Duplicate', 'vanishing');
  check('Flesh Duplicate (copy "except it has vanishing 3 if …"): read by the clone, not a bare vanishing', r.length > 0 && r.every(x => !x.unread && x.form === 'read_elsewhere' && x.where === 'clone'), r);
  const { t, g } = pod(['Flesh Duplicate', 'Maelstrom Djinn']);
  put(g, 'Maelstrom Djinn');
  const fd = put(g, 'Flesh Duplicate');
  check('…enters as Maelstrom Djinn with vanishing and three time counters', fd.def.name === 'Maelstrom Djinn' && fd.def.keywords.has('vanishing') && (fd.counters || {}).time === 3, [fd.def.name, fd.counters]);
  upkeep(t, g);
  check('…its upkeep: one comes off', fd.zone === 'battlefield' && fd.counters.time === 2, [fd.zone, fd.counters]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
