#!/usr/bin/env node
'use strict';
// Part table test: trigger:main_phase / trigger:turn_begins (P31e; reader engine2/sim/read/trigger_main_phase.js): WHEN a
// main phase trigger fires, on real cards at a two-seat table: your first main phase (the data files it under turn_begins
// too: it no longer fires at the start of the turn), your second main phase (not a third after an extra combat), each of
// your postcombat main phases, each postcombat main phase, each player's first main phase, an intervening "if" checked on
// trigger and on resolution (603.4), the order of the person's simultaneous triggers. What the triggers do belongs to other
// parts; here we count them. Rows: scripts/fixtures/parts/trigger_main_phase.json (CardIRs: trigger_main_phase-cards.json).
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TM = require('../engine2/sim/read/trigger_main_phase');
const fx = require('./fixtures/parts/trigger_main_phase-cards.json').cards;
const T = require('./fixtures/parts/trigger_main_phase.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [], hook = null;
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && TM.EVENTS.has(q.rec.a.trigger.event) && !q.rec.keyword) seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); if (hook) hook(q); return rt0.call(this, q, ctx); };

function pod(n0, n1) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const EV = { turn: 'turn_begins', pre: 'precombat_main', post: 'postcombat_main' };
function fire(P, who, k, nth) {
  const G = who === 'me' ? P.g : P.o;
  P.t.active = G;
  if (k === 'pre') G._mainNth = 1;
  G.emit(EV[k], k === 'post' ? { mainNth: nth || 2 } : undefined);
  settle(P.t);
}

console.log('reader: every main phase trigger of the fixture cards is read (Chancellor of the Tangle: tail; Carpet of Flowers read since T115, rows in sim-part-t115-test.js)');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (TM.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TM.read(r, dd); if (rd.unread) un.push(d.name); }
  check('only Chancellor of the Tangle is unread', [...new Set(un)].sort().join() === 'Chancellor of the Tangle', un);
  // T115: Carpet of Flowers: each of your main phases (precombat and postcombat), its intervening "if" kept for read/branch.js
  { const cf = deck.unique.find(d => d.name === 'Carpet of Flowers'), rd = cf && TM.read(cf.triggers[0], cf);
    check('Carpet of Flowers: each of your main phases, both of them', !!rd && !rd.unread && rd.whose === 'you' && rd.which === 'any' && [].concat(rd.hear).sort().join() === 'postcombat_main,precombat_main', rd);
    check('Carpet of Flowers: the condition is read (ability_mana_none)', !!rd && rd.cond && require('../engine2/sim/read/branch').read(rd.cond).what === 'ability_mana_none', rd && rd.cond); }
  const iv = deck.unique.find(d => d.name === 'Ivorytusk Fortress');
  check('Ivorytusk Fortress\'s untap rule is not a trigger', !iv.triggers.some(r => TM.EVENTS.has(r.a.trigger.event) && !TM.read(r, iv).staticRule));
}
console.log('rows');
for (const r of T.rows) {
  const P = pod([r.card], ['Hill Giant']);
  const S = P.put(P.g, r.card);
  if (r.tapped) S.tapped = true;
  if (r.attacked) { P.g.attackedThisTurn = true; P.g.attackedKey = P.g.turnKey; P.g.stats = P.g.stats || {}; }
  settle(P.t); seen = [];
  for (const [who, k, nth] of r.ev) fire(P, who, k, nth);
  const n = seen.filter(x => x === S).length;
  check(`${r.card}: ${r.v} -> ${r.n}`, n === r.n, { got: n, skips: [...(P.g.skips.get(r.card) || [])] });
}

console.log('603.4: Kona tapped when its trigger goes on the stack, untapped before it resolves: it does nothing');
{
  const P = pod(['Kona, Rescue Beastie'], ['Hill Giant']);
  const S = P.put(P.g, 'Kona, Rescue Beastie'); S.tapped = true; settle(P.t);
  const lib0 = P.g.you.battlefield.length; let resolved = 0;
  hook = q => { if (q.src === S) { S.tapped = false; resolved++; } };
  seen = []; fire(P, 'me', 'post', 2); hook = null;
  check('it triggered', seen.filter(x => x === S).length === 1);
  check('and put nothing onto the battlefield on resolution', P.g.you.battlefield.length === lib0, P.g.you.battlefield.map(o => o.def.name));
}
console.log('a real turn: Hulking Raptor triggers in the first main phase, after the draw step, not at the start of the turn');
{
  const P = pod(['Hulking Raptor', 'Neheb, the Eternal'], ['Hill Giant']);
  const S = P.put(P.g, 'Hulking Raptor'); settle(P.t);
  const steps = [];
  const em0 = P.g.emit; P.g.emit = function (ev, e) { if (['turn_begins', 'draw_step', 'precombat_main'].includes(ev)) steps.push(ev); if (ev === 'precombat_main') steps.push('raptor:' + seen.filter(x => x === S).length); return em0.call(this, ev, e); };
  seen = []; P.t.active = P.g;
  try { P.g.yourTurn(); } catch (e) { steps.push('threw ' + e.message); }
  P.g.emit = em0;
  check('Raptor triggered once, after draw step', seen.filter(x => x === S).length === 1 && steps.join() === 'turn_begins,draw_step,precombat_main,raptor:0', steps);
}
console.log('the order of the person\'s simultaneous triggers: Hulking Raptor and Klothys at the first main phase, both on the stack');
{
  const P = pod(['Hulking Raptor', 'Klothys, God of Destiny'], ['Hill Giant']);
  P.put(P.g, 'Hulking Raptor'); P.put(P.g, 'Klothys, God of Destiny'); P.o.move(P.take(P.o, 'Hill Giant'), 'graveyard'); settle(P.t);
  let asked = null;
  P.g.pilot.orderTriggers = (g, qs) => { asked = qs.map(q => q.src.def.name); qs.reverse(); };
  order = []; fire(P, 'me', 'pre');
  check('both triggered and resolved', order.includes('Hulking Raptor') && order.includes('Klothys, God of Destiny'), order);
  check('the seat was asked to order them (603.3b), and its order decides: the one it put first resolves last', asked && asked.length === 2 && order[order.length - 1] === asked[asked.length - 1], { asked, order });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
