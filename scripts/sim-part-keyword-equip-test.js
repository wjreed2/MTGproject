#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:equip granted (P41, 702.6a): "Equipment you control have equip {1}" (Astor, Bearer of Blades) —
// a second equip ability, attach to target creature you control, only as a sorcery. Tokens made Equipment by the same static
// (Armed with Proof's Clues, T326) get it too. Real cards; no DB.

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
const eq = (g, o) => g.grantedAbilities(o).filter(r => /^Equip /.test(r.a.text || ''));
function act(t, g, o, rec, aim) { for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty(); t.active = g; g.pilot.chooseOwnTargets = (gg, c) => (c.includes(aim) ? [aim] : c.slice(0, 1)); const info = g.activatable(o, rec); if (!info) return false; g.activate(o, rec, info); settle(t); return true; }
const printed = n => (sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n));
const rdsOf = (n, kw) => { const d = printed(n); return ['statics', 'triggers'].flatMap(k => (d[k] || []).flatMap(rec => (rec.a.effects || []).filter(e => e.op === 'grant_keyword' && String(e.keyword).toLowerCase() === kw).map(e => RD_GK.read(e, rec.a, d)))); };
{
  const { t, g } = pod(['Astor, Bearer of Blades', 'Bonesplitter', 'Grizzly Bears']);
  const bs = put(g, 'Bonesplitter'), gb = put(g, 'Grizzly Bears');
  check('no Astor: Bonesplitter has only its own equip', eq(g, bs).length === 0);
  put(g, 'Astor, Bearer of Blades');
  const a = eq(g, bs);
  check('Astor: Bonesplitter has equip {1}', a.length === 1 && a[0].a.cost.mana === '{1}', a.map(r => r.a.text));
  check('…a creature does not', eq(g, gb).length === 0);
  check('…activated for {1}: Bonesplitter is attached to a creature of yours', act(t, g, bs, a[0], gb) && !!bs.attachedTo && bs.attachedTo.def.isCreature && g.bf.includes(bs.attachedTo), bs.attachedTo && bs.attachedTo.def.name);
  g.phase = 'combat';
  check('…only as a sorcery', !g.activatable(bs, eq(g, bs)[0]));
}
// T326: what the same static makes Equipment ("Clues you control are Equipment in addition to their other types and have … equip
// {2}") gets the equip (read/grant_keyword.js: the static's change_type adds the subtype, layers.js def.isEquipment): read, and played
{
  const r = rdsOf('Armed with Proof', 'equip');
  check('Armed with Proof (Clues become Equipment with equip {2}): read', r.length > 0 && r.every(x => !x.unread && x.n === '{2}'), r);
  const { t, g } = pod(['Armed with Proof', 'Grizzly Bears']);
  const gb = put(g, 'Grizzly Bears'); put(g, 'Armed with Proof'); settle(t);
  const clues = g.bf.filter(o => o.def.name === 'Clue');
  check('…two Clues, each an Equipment with equip {2}', clues.length === 2 && clues.every(o => o.def.isEquipment && eq(g, o).length === 1 && eq(g, o)[0].a.cost.mana === '{2}'), clues.map(o => [o.def.isEquipment, eq(g, o).map(r => r.a.text)]));
  const rec = clues[0] && eq(g, clues[0])[0];
  check('…equipped to Grizzly Bears for {2}: 4/2', !!rec && act(t, g, clues[0], rec, gb) && clues[0].attachedTo === gb && g.chars(gb).power === 4, [clues[0] && clues[0].attachedTo && clues[0].attachedTo.def.name, g.chars(gb).power]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
