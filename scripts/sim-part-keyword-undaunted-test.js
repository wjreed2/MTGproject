#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:undaunted (P41, 702.125): "this spell costs {1} less to cast for each opponent" — printed, and
// granted by an ability to the next spells of a kind (Võx). Real cards at a three-seat table (two opponents); no DB.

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
const hand = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'hand'); return o; };
const gen = (g, o) => g.spellCost(o, 'hand').generic;
const printed = n => (sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n));

{
  const { g } = pod(["Curtains' Call", 'Solemn Simulacrum']);
  const cc = hand(g, "Curtains' Call"), base = printed("Curtains' Call").cost.generic;
  check("Curtains' Call (printed undaunted) with two opponents: {2} less", gen(g, cc) === base - 2, [base, gen(g, cc)]);
  const ss = hand(g, 'Solemn Simulacrum');
  check('a spell without undaunted costs what it says', gen(g, ss) === printed('Solemn Simulacrum').cost.generic, gen(g, ss));
}
{
  const { t, g } = pod(['Võx, Child of the Collective', 'Solemn Simulacrum', 'Dawnsire, Sunstar Dreadnought', "Curtains' Call"]);
  const vox = printed('Võx, Child of the Collective');
  const rds = ['statics', 'triggers'].flatMap(k => (vox[k] || []).flatMap(rec => rec.a.effects.filter(e => e.op === 'grant_keyword').map(e => RD_GK.read(e, rec.a, vox)))).filter(x => x.kw === 'undaunted');
  check('Võx: "the next artifact creature spell and the next Spacecraft spell": one next-spell grant each (both abilities)', rds.length === 4 && rds.every(x => x.form === 'spell_next' && x.spells.length === 1) && rds.filter(x => x.spell.sub === 'spacecraft').length === 2 && rds.filter(x => x.spell.all).length === 2, rds);
  const ss = hand(g, 'Solemn Simulacrum'), dw = hand(g, 'Dawnsire, Sunstar Dreadnought');
  const s0 = gen(g, ss), d0 = gen(g, dw);
  put(g, 'Võx, Child of the Collective'); settle(t);
  check('Võx enters: the next artifact creature spell costs {2} less', gen(g, ss) === s0 - 2, [s0, gen(g, ss)]);
  check('…looked at again (the AI weighing it): still {2} less, the grant not used up by looking', gen(g, ss) === s0 - 2, [s0, gen(g, ss)]);
  check('…and the next Spacecraft spell costs {2} less', gen(g, dw) === d0 - 2, [d0, gen(g, dw)]);
  for (const l of g.bf) if (l.def.isLand) l.tapped = false;
  g.dirty();
  const info = g.castable(ss, 'hand'); g.cast(ss, info); settle(t);
  check('Solemn Simulacrum cast: its grant is used up (the Spacecraft one stays)', (g.spellNext || []).filter(x => x.kw === 'undaunted').length === 1, g.spellNext);
  check('…the Spacecraft is still {2} less', gen(g, dw) === d0 - 2, [d0, gen(g, dw)]);
  g.turnKey = 'y6'; if (t.turnId) { const f = t.turnId.bind(t); t.turnId = () => 'next:' + f(); }
  check('next turn: the grant is gone', gen(g, dw) === d0, [d0, gen(g, dw)]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
