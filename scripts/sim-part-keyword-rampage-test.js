#!/usr/bin/env node
'use strict';
// engine2/sim part keyword:rampage and keyword:dethrone granted (P41). Rampage N (702.23a): "whenever this creature becomes
// blocked, it gets +N/+N until end of turn for each creature blocking it beyond the first" — a granted one carries its N
// (Rapid Fire's "rampage 2"). Dethrone (702.105a): "whenever this creature attacks the player with the most life or tied
// for most life, put a +1/+1 counter on it" — granted by Marchesa to other creatures, each its own trigger. Real cards.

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
const pt = (g, o) => { const c = (o.home || g).chars(o); return c.power + '/' + c.toughness; };
const printed = n => (sim.loadDeck({ name: 'r', commander: 'Ornithopter', cards: [Object.assign({}, row('Ornithopter'), { qty: 1 }), Object.assign({}, row(n), { qty: 1 })] }).unique.find(x => x.name === n));
const rdsOf = (n, kw) => { const d = printed(n); return ['statics', 'triggers', 'activated'].flatMap(k => (d[k] || []).flatMap(rec => (rec.a.effects || []).filter(e => e.op === 'grant_keyword' && String(e.keyword).toLowerCase() === kw).map(e => RD_GK.read(e, rec.a, d)))); };
/** Declare `atts` as seat 0's attackers, each at the seat given (1 or 2), and let the attack triggers resolve. */
const seat = (g, t, s) => g.opps.find(p => p.game === t.games[s]);
function attack(t, g, atts) {
  g.phase = 'combat'; g.combat = { attackers: atts.map(x => x[0]), declared: atts.map(x => x[0]), index: 1, blocked: new Set() };
  g.attackPlan = new Map(atts.map(([o, s]) => [o, seat(g, t, s)])); for (const [o] of atts) { o.attacking = true; o.tapped = true; }
  for (const [o] of atts) g.emit('attack', { obj: o, opp: g.attackPlan.get(o) });
  settle(t);
}


{
  const rds = rdsOf('Rapid Fire', 'rampage');
  check('Rapid Fire: "gains rampage 2" read with its number', rds.length === 1 && rds[0].n === 2 && !rds[0].unread, rds);
  const { t, g } = pod(['Craw Wurm'], [], null, ['Grizzly Bears', 'Hill Giant']);
  const cw = put(g, 'Craw Wurm'), opp = t.games[1], b1 = put(opp, 'Grizzly Bears'), b2 = put(opp, 'Hill Giant');
  g.addMod(cw, { kw: 'rampage', n: 2, until: 'eot' }); g.dirty();
  const p0 = pt(g, cw);
  const pairs = [{ att: cw, b: b1, dg: opp }, { att: cw, b: b2, dg: opp }];
  g.combat = { attackers: [cw], blockPairs: pairs, blocked: new Set([cw]) }; b1.blocking = b2.blocking = true; cw.attacking = true;
  g.dispatchBlocks({ ag: g, pairs }); settle(t);
  check('a creature granted rampage 2, blocked by two: +2/+2', pt(g, cw) === (+p0.split('/')[0] + 2) + '/' + (+p0.split('/')[1] + 2), [p0, pt(g, cw)]);
}
{
  const { t, g } = pod(['Ghor-Clan Bloodscale'], [], null, ['Grizzly Bears', 'Hill Giant']);
  const gc = put(g, 'Ghor-Clan Bloodscale');
  const rds = rdsOf('Gabriel Angelfire', 'rampage');
  check('Gabriel Angelfire ("choose flying, first strike, trample, or rampage 3"): read or flagged, never a bare rampage', rds.every(x => x.unread || x.n === 3 || x.form === 'choice' || (x.choices || x.kws)), rds);
}
{
  const rds = rdsOf('Marchesa, the Black Rose', 'dethrone');
  check('Marchesa: "other creatures you control have dethrone" read', rds.length >= 1 && rds.every(x => !x.unread), rds);
  const { t, g } = pod(['Marchesa, the Black Rose', 'Grizzly Bears']);
  const ma = put(g, 'Marchesa, the Black Rose'), gb = put(g, 'Grizzly Bears');
  seat(g, t, 1).life = 50; seat(g, t, 2).life = 30;
  attack(t, g, [[gb, 1]]);
  check('…a Grizzly Bears attacking the player with the most life gets a +1/+1 counter', ((gb.counters || {})['+1/+1'] || 0) === 1, gb.counters);
  const { t: t2, g: g2 } = pod(['Marchesa, the Black Rose', 'Grizzly Bears']);
  put(g2, 'Marchesa, the Black Rose'); const gb2 = put(g2, 'Grizzly Bears');
  seat(g2, t2, 1).life = 50; seat(g2, t2, 2).life = 30;
  attack(t2, g2, [[gb2, 2]]);
  check('…attacking a player with less life: no counter', !((gb2.counters || {})['+1/+1']), gb2.counters);
  const { t: t3, g: g3 } = pod(['Marchesa, the Black Rose']);
  const ma3 = put(g3, 'Marchesa, the Black Rose');
  seat(g3, t3, 1).life = 50;
  attack(t3, g3, [[ma3, 1]]);
  check('Marchesa herself (printed dethrone, the grant is to others): one counter, not two', ((ma3.counters || {})['+1/+1'] || 0) === 1, ma3.counters);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
