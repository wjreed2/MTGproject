#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:suspect (P41, 701.60): "suspect it / target creature / enchanted creature", which the data files as a
// keyword grant (read/grant_keyword.js form 'suspect'): the creature is suspected (menace, can't block), on itself as it
// enters, on a target, on a creature taken or returned, on an enchanted creature. Real cards at a small table; no DB.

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
  const t = new Table([0, 1].map(i => ({ deck: deck(i ? oppNames || [] : names.concat(top || []), i ? null : commander), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) })), { rng: sim.mulberry32(7), trace: true });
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


const isSus = (g, o) => !!o.suspected && (o.home || g).hasKw(o, 'menace');
const cantBlock = (t, h, o, att, ag) => !t.canBlock(h, o, ag, att);

{
  const { t, g } = pod(['Barbed Servitor'], [], null, ['Hill Giant']);
  const bs = put(g, 'Barbed Servitor'); settle(t);
  check('Barbed Servitor enters: suspect it (itself): suspected, with menace', isSus(g, bs), !!bs.suspected);
  const opp = t.games[1], hg = put(opp, 'Hill Giant');
  check('…and it can\'t block', cantBlock(t, g, bs, hg, opp));
}
{
  const { t, g } = pod(['J. Jonah Jameson'], [], null, ['Hill Giant']);
  const opp = t.games[1], hg = put(opp, 'Hill Giant');
  g.pilot.chooseEnemyTargets = () => [hg]; g.pilot.chooseCreatures = () => [hg];
  const o = g.you.library.find(x => x.def.name === 'J. Jonah Jameson'); g.move(o, 'hand');
  for (const l of g.bf) if (l.def.isLand) l.tapped = false; g.dirty();
  const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t); }
  check('J. Jonah Jameson: suspect up to one target creature (an opponent\'s Hill Giant)', isSus(opp, hg), !!hg.suspected);
  check('…it can\'t block', cantBlock(t, opp, hg, o, g));
}
{
  const { t, g } = pod(['Caught Red-Handed'], [], null, ['Hill Giant']);
  const opp = t.games[1], hg = put(opp, 'Hill Giant'); hg.tapped = true;
  g.pilot.chooseEnemyTargets = () => [hg]; g.pilot.chooseCreatures = () => [hg];
  const o = g.you.library.find(x => x.def.name === 'Caught Red-Handed'); g.move(o, 'hand');
  const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t); }
  const mine = g.bf.find(x => x.def.name === 'Hill Giant');
  check('Caught Red-Handed: "Untap that creature" untaps the creature taken', !!mine && !mine.tapped, mine && mine.tapped);
  check('Caught Red-Handed: the creature taken has haste and is suspected', !!mine && g.hasKw(mine, 'haste') && isSus(g, mine), mine && [!!mine.suspected]);
}
{
  const { t, g } = pod(['Convenient Target'], [], null, ['Hill Giant']);
  const opp = t.games[1], hg = put(opp, 'Hill Giant');
  g.pilot.chooseAuraHost = () => hg;
  const o = g.you.library.find(x => x.def.name === 'Convenient Target'); g.move(o, 'hand');
  const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t); }
  check('Convenient Target enters attached to Hill Giant: suspect enchanted creature', o.zone === 'battlefield' && isSus(opp, hg), [o.zone, o.attachedTo && o.attachedTo.def.name, !!hg.suspected]);
}
{
  const { t, g } = pod(["It Doesn't Add Up", 'Hill Giant'], []);
  const hg = g.you.library.find(x => x.def.name === 'Hill Giant'); g.move(hg, 'graveyard');
  const o = g.you.library.find(x => x.def.name === "It Doesn't Add Up"); g.move(o, 'hand');
  const info = g.castable(o, 'hand'); if (!info) console.log('    (not castable)', JSON.stringify([...(g.skips.get("It Doesn't Add Up") || [])])); if (info) { g.cast(o, info); settle(t); }
  check("It Doesn't Add Up: the creature returned to the battlefield is suspected", hg.zone === 'battlefield' && isSus(g, hg), [hg.zone, !!hg.suspected]);
}
{
  // Agrus Kos: "choose up to one target creature. If it's suspected, exile it. Otherwise, suspect it."
  const { t, g } = pod(['Agrus Kos, Spirit of Justice'], [], null, ['Hill Giant']);
  const opp = t.games[1], hg = put(opp, 'Hill Giant');
  g.pilot.chooseEnemyTargets = () => [hg]; g.pilot.chooseCreatures = () => [hg];
  const ak = put(g, 'Agrus Kos, Spirit of Justice'); settle(t);
  check('Agrus Kos enters: Hill Giant is not suspected, so it is suspected', hg.zone === 'battlefield' && isSus(opp, hg), [hg.zone, !!hg.suspected]);
  g.queue.push({ src: ak, rec: ak.def.triggers.find(r => r.a.trigger.event === 'attack'), evt: { obj: ak, controller: 'you' } }); settle(t);
  check('…it attacks: Hill Giant is suspected, so it is exiled', hg.zone === 'exile', hg.zone);
}
{
  // Frantic Scapegoat: suspected as it enters; another creature enters: it may suspect that one, and is no longer suspected
  const { t, g } = pod(['Frantic Scapegoat', 'Hill Giant'], []);
  const fs = put(g, 'Frantic Scapegoat'); settle(t);
  check('Frantic Scapegoat enters suspected', isSus(g, fs), !!fs.suspected);
  g.pilot.chooseCreatures = (gg, c) => c.filter(x => x.def.name === 'Hill Giant');
  const hg = put(g, 'Hill Giant'); settle(t);
  check('…Hill Giant enters: Hill Giant is suspected and Frantic Scapegoat no longer is', isSus(g, hg) && !fs.suspected, [!!hg.suspected, !!fs.suspected]);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
