#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:convoke granted to spells (P41): "Multicolored spells you cast have convoke" (Fallaji Wayfarer),
// "Legendary creature spells you cast have convoke" (We Ride at Dawn) — Game#spellKw / spellFits. Peri Brown's "the first
// historic spell you cast each turn" stays flagged (it is weighed before the spell is cast). Real cards; no DB.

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
const printed = n => (sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n));
const rdsOf = (n, kw) => { const d = printed(n); return ['statics', 'triggers', 'spell', 'replacements'].flatMap(k => [].concat(d[k] || []).flatMap(rec => ((rec.a || rec).effects || []).filter(e => e.op === 'grant_keyword' && String(e.keyword).toLowerCase() === kw).map(e => RD_GK.read(e, rec.a || rec, d)))); };
const hand = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'hand'); return o; };
{
  const { t, g } = pod(['Fallaji Wayfarer', 'Lightning Helix', 'Lightning Bolt']);
  const lh = hand(g, 'Lightning Helix'), lb = hand(g, 'Lightning Bolt');
  check('no Fallaji Wayfarer: Lightning Helix has no convoke', !g.spellKw(lh, 'convoke'));
  put(g, 'Fallaji Wayfarer');
  check('Fallaji Wayfarer: Lightning Helix (multicolored) has convoke', g.spellKw(lh, 'convoke'));
  check('…Lightning Bolt (one colour) does not', !g.spellKw(lb, 'convoke'));
}
{
  const { t, g } = pod(['We Ride at Dawn', 'Isamaru, Hound of Konda', 'Grizzly Bears']);
  put(g, 'We Ride at Dawn');
  const is = hand(g, 'Isamaru, Hound of Konda'), gb = hand(g, 'Grizzly Bears');
  check('We Ride at Dawn: Isamaru (a legendary creature spell) has convoke', g.spellKw(is, 'convoke'));
  check('…Grizzly Bears does not', !g.spellKw(gb, 'convoke'));
}
{
  const r = rdsOf('Peri Brown', 'convoke');
  check('Peri Brown ("the first historic spell you cast each turn"): flagged', r.length > 0 && r.every(x => x.unread), r);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
