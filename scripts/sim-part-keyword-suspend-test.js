#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:suspend (P41, 702.62): paid from hand, exiled with N time counters (real counters); at each of its
// owner's upkeeps a trigger removes one; when the last is removed a trigger lets them cast it free (may), and a creature cast
// this way has haste. And suspend GAINED by a card in exile (read/grant_keyword.js form 'card_suspend', read/branch.js
// 'no_suspend', time counters put on the exiled card): Suspend, Epochrasite, Kang Prime. Real cards at a small table; no DB.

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
const LANDS = ['Forest', 'Mountain', 'Island'];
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

console.log('printed suspend');
{
  const { t, g } = pod(['Rift Bolt'], []);
  const o = g.you.library.find(x => x.def.name === 'Rift Bolt'); g.move(o, 'hand');
  const info = g.castable(o, 'suspend');
  check('Rift Bolt: suspend 1 is offered from hand ({R})', !!info);
  if (info) { g.cast(o, info); settle(t); }
  check('…exiled with one time counter (a real counter), suspended', o.zone === 'exile' && tc(o) === 1 && g.suspendedNow(o), [o.zone, o.counters]);
  const life = t.games[1].you.life;
  upkeep(t, g);
  check('…at its owner\'s upkeep the counter comes off and it is cast free: 3 damage', o.zone === 'graveyard' && t.games[1].you.life <= life - 3, [o.zone, life, t.games[1].you.life]);
}
{
  const { t, g } = pod(['Durkwood Baloth'], []);
  const o = g.you.library.find(x => x.def.name === 'Durkwood Baloth'); g.move(o, 'hand');
  const info = g.castable(o, 'suspend'); if (info) { g.cast(o, info); settle(t); }
  check('Durkwood Baloth: suspend 5, five time counters', o.zone === 'exile' && tc(o) === 5, [o.zone, o.counters]);
  for (let i = 0; i < 4; i++) upkeep(t, g);
  check('…four upkeeps: one counter left, still exiled', o.zone === 'exile' && tc(o) === 1, [o.zone, tc(o)]);
  upkeep(t, g);
  check('…the fifth: cast free, and the creature has haste (702.62a)', o.zone === 'battlefield' && g.hasKw(o, 'haste'), [o.zone]);
}
{
  const { t, g } = pod(['Durkwood Baloth'], []);
  g.pilot.castSuspended = () => false;
  const o = g.you.library.find(x => x.def.name === 'Durkwood Baloth'); g.move(o, 'hand');
  const info = g.castable(o, 'suspend'); if (info) { g.cast(o, info); settle(t); }
  for (let i = 0; i < 5; i++) upkeep(t, g);
  check('…the cast is a "may": declined, it stays in exile with no counters (no longer suspended)', o.zone === 'exile' && tc(o) === 0 && !g.suspendedNow(o), [o.zone, tc(o)]);
}
{
  const { t, g } = pod(['Ancestral Vision'], []);
  const o = g.you.library.find(x => x.def.name === 'Ancestral Vision'); g.move(o, 'hand');
  check('Ancestral Vision (no mana cost): only suspend casts it', !g.castable(o, 'hand') && !!g.castable(o, 'suspend'));
  const info = g.castable(o, 'suspend'); if (info) { g.cast(o, info); settle(t); }
  const hand0 = g.you.hand.length;
  for (let i = 0; i < 4; i++) upkeep(t, g);
  check('…after four upkeeps it is cast and draws three', o.zone === 'graveyard' && g.you.hand.length === hand0 + 3, [o.zone, g.you.hand.length - hand0]);
}
{
  const { t, g } = pod(['Rift Bolt'], []);
  const o = g.you.library.find(x => x.def.name === 'Rift Bolt'); g.move(o, 'hand');
  const info = g.castable(o, 'suspend'); if (info) { g.cast(o, info); settle(t); }
  upkeep(t, t.games[1]);
  check('only its OWNER\'s upkeep removes a counter (another player\'s does not)', o.zone === 'exile' && tc(o) === 1, [o.zone, tc(o)]);
}

console.log('suspend gained in exile');
{
  const { t, g } = pod(['Suspend'], [], null, ['Hill Giant']);
  const opp = t.games[1], gb = put(opp, 'Hill Giant');
  g.pilot.chooseEnemyTargets = (gg, c) => [gb]; g.pilot.chooseCreatures = (gg, c) => [gb];
  const o = g.you.library.find(x => x.def.name === 'Suspend'); g.move(o, 'hand');
  const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t); }
  check('Suspend on an opponent\'s creature (Hill Giant): exiled with two time counters and it gains suspend', gb.zone === 'exile' && tc(gb) === 2 && opp.suspendedNow(gb), [gb.zone, gb.counters, !!gb.gainedSuspend]);
  upkeep(t, opp); upkeep(t, opp);
  check('Hill Giant: two of its owner\'s upkeeps later it is cast free by its owner, with haste', gb.zone === 'battlefield' && (gb.home || opp) === opp && opp.hasKw(gb, 'haste'), [gb.zone]);
}
{
  const { t, g } = pod(['Epochrasite'], []);
  const ep = put(g, 'Epochrasite');
  g.move(ep, 'graveyard'); settle(t);
  check('Epochrasite dies: exiled with three time counters, it gains suspend', ep.zone === 'exile' && tc(ep) === 3 && g.suspendedNow(ep), [ep.zone, ep.counters]);
  for (let i = 0; i < 3; i++) upkeep(t, g);
  check('…three upkeeps: cast free (not from hand: it enters with three +1/+1 counters), with haste', ep.zone === 'battlefield' && (ep.counters || {})['+1/+1'] === 3 && g.hasKw(ep, 'haste'), [ep.zone, ep.counters]);
}
{
  const { t, g } = pod(['Kang Prime'], ['Hill Giant']);
  put(g, 'Kang Prime'); settle(t);
  const hg = g.you.exile.find(x => x.def.name === 'Hill Giant');
  check('Kang Prime enters: the top nonland card (Hill Giant) is exiled with two time counters and gains suspend', !!hg && tc(hg) === 2 && g.suspendedNow(hg), hg && [hg.zone, hg.counters]);
}
{
  const { t, g } = pod(['Suspend', 'Durkwood Baloth'], []);
  const db = put(g, 'Durkwood Baloth');
  g.pilot.chooseEnemyTargets = () => [db]; g.pilot.chooseCreatures = () => [db]; g.pilot.chooseOwnTargets = () => [db];
  const o = g.you.library.find(x => x.def.name === 'Suspend'); g.move(o, 'hand');
  const info = g.castable(o, 'hand'); if (info) { g.cast(o, info); settle(t); }
  check('"If it doesn\'t have suspend": Durkwood Baloth has it printed, gains nothing, and is suspended with two counters', db.zone === 'exile' && tc(db) === 2 && !db.gainedSuspend && g.suspendedNow(db), [db.zone, db.counters, !!db.gainedSuspend]);
}

{
  const r = sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row('Sinister Concierge'), { qty: 1 })] }).unique.find(x => x.name === 'Sinister Concierge');
  const rds = r.triggers.flatMap(rec => rec.a.effects.filter(e => e.op === 'grant_keyword').map(e => RD_GK.read(e, rec.a, r)));
  // (T326 day C, 17 Dec: read as card_suspend 'way' (read/grant_keyword.js), the cards that ability exiled; played in
  // scripts/sim-part-t326-test.js, Sinister Concierge)
  check('Sinister Concierge ("each card exiled this way … gains suspend"): read as the cards exiled this way', rds.length > 0 && rds.every(x => !x.unread && x.form === 'card_suspend' && x.way === true), rds);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
