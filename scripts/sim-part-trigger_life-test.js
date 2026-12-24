#!/usr/bin/env node
'use strict';
// Part table test: trigger:lifegain / lifeloss (P31c; reader engine2/sim/read/trigger_life.js): WHEN a life trigger fires, on
// real cards at a two-seat table: whose life, gained / lost / paid, once per event with the amount passed on (119.9, 119.10),
// the first time each turn, the first time during each of your / their turns, during your turn, a Class's level; the order of
// the person's simultaneous triggers. What the triggers
// then do belongs to other parts; here we count them.
// Rows: scripts/fixtures/parts/trigger_life.json. No DB; CardIRs: scripts/fixtures/parts/trigger_life-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TT = require('../engine2/sim/read/trigger_life');
const fx = require('./fixtures/parts/trigger_life-cards.json').cards;
const T = require('./fixtures/parts/trigger_life.json');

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
let seen = [], order = [], amts = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && TT.EVENTS.has(q.rec.a.trigger.event) && !q.rec.keyword) seen.push(q.src); if (c && q.rec && TT.EVENTS.has(q.rec.a.trigger.event)) amts.push(q.evt && q.evt.amount); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };

function pod(n0, n1, pilots) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name && !x.used_)).find(Boolean);
  const take = (G, name) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };


console.log('reader: every life trigger of the fixture cards is read (e2: Firesong and Sunspeaker\'s spell-source head too)');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (TT.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TT.read(r, dd); if (rd.unread) un.push(d.name); }
  check('none unread', un.length === 0, un);
  const fs = deck.unique.find(d => d.name === 'Firesong and Sunspeaker'), fr = fs && fs.triggers.find(r => TT.EVENTS.has(r.a.trigger.event));
  const frd = fr && TT.read(fr, fs);
  check('Firesong and Sunspeaker ("a white instant or sorcery spell causes you to gain life"): a white instant or sorcery as the source', !!frd && !frd.unread && frd.bySpell && frd.bySpell.colors.join() === 'W' && frd.bySpell.types.join() === 'instant,sorcery', frd);
}
console.log('rows');
for (const r of T.rows) {
  const P = pod([r.card], ['Hill Giant']);
  let S;
  if (r.zone === 'graveyard') { S = P.take(P.g, r.card); P.g.move(S, 'graveyard'); } else S = P.put(P.g, r.card);
  if (r.level) S.level = r.level;
  if (r.active === 'op') P.t.active = P.o;
  settle(P.t); seen = []; amts = [];
  for (const [who, k, n] of r.ev) {
    const G = who === 'me' ? P.g : P.o;
    if (k === 'gain') G.gainLife(n); else G.loseLife(n, k === 'pay' ? { pay: true } : undefined);
  }
  settle(P.t);
  const n = seen.filter(x => x === S).length;
  check(`${r.card}: ${r.v} -> ${r.n}`, n === r.n, { got: n, skips: [...(P.g.skips.get(r.card) || [])] });
  if (r.amounts) check(`${r.card}: amounts passed on ${r.amounts}`, JSON.stringify(amts) === JSON.stringify(r.amounts), amts);
}
console.log('a damage hit is a life loss event: Exquisite Blood hears an opponent dealt 3 damage, once, amount 3');
{
  const P = pod(['Exquisite Blood'], ['Hill Giant']);
  const S = P.put(P.g, 'Exquisite Blood'); settle(P.t); seen = []; amts = [];
  const opp = P.g.opps.find(p => p.game === P.o);
  P.g.damageOpp(opp, 3, {});
  settle(P.t);
  check('once, amount 3', seen.filter(x => x === S).length === 1 && amts[0] === 3, amts);
}
console.log('the order of the person\'s simultaneous triggers (Sanguine Bond and Ajani\'s Pridemate on one gain)');
{
  const P = pod(['Sanguine Bond', "Ajani's Pridemate"], ['Hill Giant']);
  P.put(P.g, 'Sanguine Bond'); P.put(P.g, "Ajani's Pridemate"); settle(P.t); seen = []; order = [];
  P.g.gainLife(2); settle(P.t);
  check('both trigger once and resolve', seen.length === 2 && order.length >= 2, order);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
