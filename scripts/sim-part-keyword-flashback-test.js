#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:flashback granted (P41, 702.34): "the flashback cost is equal to its mana cost" — a static to
// the graveyard (Lier), "each instant and sorcery card in your graveyard gains flashback until end of turn" (Past in
// Flames), "target instant or sorcery card in your graveyard gains flashback until end of turn" (Sphinx of Forgotten Lore).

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
const toGy = (g, n) => { const o = g.you.library.find(x => x.def.name === n); g.move(o, 'graveyard'); g.dirty(); return o; };
const fbOk = (g, o) => { for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty(); return !!g.castable(o, 'flashback'); };
const seat = (g, t, s) => g.opps.find(p => p.game === t.games[s]);
function attack(t, g, atts) {
  g.phase = 'combat'; g.combat = { attackers: atts.map(x => x[0]), declared: atts.map(x => x[0]), index: 1, blocked: new Set() };
  g.attackPlan = new Map(atts.map(([o, s]) => [o, seat(g, t, s)])); for (const [o] of atts) { o.attacking = true; o.tapped = true; }
  for (const [o] of atts) g.emit('attack', { obj: o, opp: g.attackPlan.get(o) });
  settle(t);
}



{
  const { t, g } = pod(['Lier, Disciple of the Drowned', 'Divination', 'Grizzly Bears']);
  const dv = toGy(g, 'Divination');
  check('no Lier: Divination in the graveyard has no flashback', !g.hasFlashback(dv));
  put(g, 'Lier, Disciple of the Drowned');
  check('Lier: Divination in the graveyard has flashback', g.hasFlashback(dv));
  check('…castable from there for its mana cost', fbOk(g, dv));
  const gb = toGy(g, 'Grizzly Bears');
  check('…a creature card does not', !g.hasFlashback(gb));
}
{
  const { t, g } = pod(['Past in Flames', 'Divination', 'Grizzly Bears', 'Lightning Bolt']);
  const dv = toGy(g, 'Divination'), gb = toGy(g, 'Grizzly Bears');
  const o = g.you.library.find(x => x.def.name === 'Past in Flames'); g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty();
  g.cast(o, g.castable(o, 'hand')); settle(t);
  check('Past in Flames resolved: Divination in the graveyard has flashback this turn', g.hasFlashback(dv));
  check('…Grizzly Bears does not', !g.hasFlashback(gb));
  const lb = toGy(g, 'Lightning Bolt');
  check('…a card put there after it resolved does not (611.2c)', !g.hasFlashback(lb));
  g.turnKey = 'y6'; if (t.turnId) { const f = t.turnId.bind(t); t.turnId = () => 'next:' + f(); }
  check('…next turn: gone', !g.hasFlashback(dv));
}
{
  const { t, g } = pod(['Sphinx of Forgotten Lore', 'Divination', 'Lightning Bolt']);
  const sp = put(g, 'Sphinx of Forgotten Lore'), dv = toGy(g, 'Divination'), lb = toGy(g, 'Lightning Bolt');
  attack(t, g, [[sp, 1]]); settle(t);
  const got = [dv, lb].filter(o => g.hasFlashback(o));
  check('Sphinx of Forgotten Lore attacks: one target card gains flashback', got.length === 1, got.map(o => o.def.name));
}
{
  const { t, g } = pod(['Return the Past', 'Divination']);
  put(g, 'Return the Past'); const dv = toGy(g, 'Divination');
  t.active = g;
  check('Return the Past, during your turn: Divination in the graveyard has flashback', g.hasFlashback(dv));
  t.active = t.games[1];
  check('…during another player\'s turn: it does not', !g.hasFlashback(dv));
}
{
  const { t, g } = pod(['Recoup', 'Divination']);
  const dv = toGy(g, 'Divination');
  const o = g.you.library.find(x => x.def.name === 'Recoup'); g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty();
  g.cast(o, g.castable(o, 'hand')); settle(t);
  check('Recoup: the target sorcery card gains flashback this turn', g.hasFlashback(dv));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
