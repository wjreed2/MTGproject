#!/usr/bin/env node
'use strict';
// Part table test: trigger:discard (P31d; reader engine2/sim/read/trigger_discard.js): WHEN a discard trigger fires, on real
// cards at a two-seat table: whose discard (you / an opponent / a player), cycling (702.29) or any discard, the card itself or
// another, made by an opponent's spell or ability, the kind of card, "one or more cards" once per batch with that many passed
// on, the first time each turn, an intervening "if" (603.4) as it triggers and as it resolves, and the order of the person's
// simultaneous triggers. What the triggers then do belongs to other parts; here we count them.
// Rows: scripts/fixtures/parts/trigger_discard.json. No DB; CardIRs: scripts/fixtures/parts/trigger_discard-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TD = require('../engine2/sim/read/trigger_discard');
const RA = require('../engine2/sim/read/activated');
const fx = require('./fixtures/parts/trigger_discard-cards.json').cards;
const T = require('./fixtures/parts/trigger_discard.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin', 'Mind Rot', 'Sol Ring', 'Fractured Sanity'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 3 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [], amts = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) {
  const c = tc0.call(this, q);
  if (c && q.rec && q.rec.a && q.rec.a.trigger && TD.EVENTS.has(q.rec.a.trigger.event) && !q.rec.keyword) { seen.push(q.src); amts.push(c.evt && c.evt.amount); }
  return c;
};
let beforeResolve = null;
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); if (beforeResolve) beforeResolve(q); return rt0.call(this, q, ctx); };

function pod(n0, n1) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name && !x.taken_)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); ob.taken_ = true; return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  const inHand = (G, name) => { const ob = take(G, name); if (ob.zone !== 'hand') G.move(ob, 'hand'); return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put, inHand };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
function cycle(G, ob) {
  const cyc = ob.def.keywords.get('cycling');
  if (cyc && !ob.def.handAbilities.length) { const cost = require('../engine2/sim/mana').parseCost(cyc), plan = G.planPay(cost); if (!plan) throw new Error('cannot pay cycling: ' + ob.def.name); G.cycle(ob, cost, plan); return; }
  const rec = ob.def.handAbilities.find(r => RA.read(r.a, ob.def).cycling);
  if (!rec) throw new Error('no cycling: ' + ob.def.name);
  const info = G.handActivatable(ob, rec);
  if (!info) throw new Error('cannot cycle: ' + ob.def.name);
  G.activateFromHand(ob, rec, info);
}

console.log('reader: every discard trigger of the fixture cards is read (Shipwreck Sifters: read since c5c34c, "a Spirit card or a card with disturb")');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (TD.EVENTS.has(r.a.trigger.event) && !r.keyword) { const rd = TD.read(r, dd); if (rd.unread) un.push(d.name); }
  check('none unread (Shipwreck Sifters: "a Spirit card or a card with disturb" read)', un.length === 0, un);
}
console.log('rows');
for (const r of T.rows) {
  const P = pod([r.card], []);
  const S = r.zone === 'hand' ? P.inHand(P.g, r.card) : P.put(P.g, r.card);
  const cycles = r.ev.some(e => e.c);
  if (cycles) for (const G of [P.g, P.o]) for (const l of ['Island', 'Island', 'Swamp', 'Swamp', 'Mountain', 'Forest']) P.put(G, l);
  if (r.plains) P.put(P.g, 'Plains');
  settle(P.t); seen = []; amts = [];
  for (const e of r.ev) {
    const G = e.w === 'me' ? P.g : P.o;
    if (e.c) cycle(G, e.c === '$S' ? S : P.inHand(G, e.c));
    else { const cs = e.d.map(n => n === '$S' ? S : P.inHand(G, n)); G.discardAll(cs, e.by ? { by: e.by === 'me' ? G : (G === P.g ? P.o : P.g) } : undefined); }
    settle(P.t);
    for (const G of [P.g, P.o]) for (const o of G.bf) if (o.def.isLand) o.tapped = false;   // mana for the next cycle
  }
  const n = seen.filter(x => x === S).length;
  check(`${r.card}: ${r.v} -> ${r.n}`, n === r.n, { got: n, skips: [...(P.g.skips.get(r.card) || [])] });
  if (r.amounts) check(`${r.card}: that many passed on ${r.amounts}`, JSON.stringify(amts.filter((a, i) => seen[i] === S)) === JSON.stringify(r.amounts), amts);
}
console.log("603.4: Ajani's Last Stand's 'if you control a Plains' is checked again as it resolves (the Plains gone: nothing)");
{
  const P = pod(["Ajani's Last Stand"], []);
  const S = P.inHand(P.g, "Ajani's Last Stand"); const pl = P.put(P.g, 'Plains'); settle(P.t);
  seen = []; order = [];
  const tokens0 = P.g.bf.filter(o => o.isToken).length;
  beforeResolve = q => { if (q.src === S && pl.zone === 'battlefield') P.g.move(pl, 'graveyard'); };
  P.g.discardAll([S], { by: P.o }); settle(P.t);
  beforeResolve = null;
  check('triggered (Plains then), made no Avatar (no Plains on resolution)', seen.includes(S) && P.g.bf.filter(o => o.isToken).length === tokens0, { seen: seen.length, tokens: P.g.bf.filter(o => o.isToken).length });
}
console.log("the order of the person's simultaneous triggers: Sangromancer and Geth's Grimoire on one opponent discard, the seat's chosen order");
{
  const P = pod(['Sangromancer', "Geth's Grimoire"], []);
  P.put(P.g, 'Sangromancer'); P.put(P.g, "Geth's Grimoire"); settle(P.t);
  for (const want of [['Sangromancer', "Geth's Grimoire"], ["Geth's Grimoire", 'Sangromancer']]) {
    // the controller orders its triggers (603.3b; the person's seat: human.js orderTriggers sorts the queue in place, the first
    // in the queue goes on the stack first and resolves last)
    P.g.pilot.orderTriggers = (g, qs) => { qs.sort((a, b) => want.indexOf(b.src.def.name) - want.indexOf(a.src.def.name)); };
    order = [];
    P.o.discardAll([P.inHand(P.o, 'Hill Giant')]); settle(P.t);
    const got = order.filter(n => want.includes(n));
    check(`resolves ${want.join(' then ')}`, JSON.stringify(got) === JSON.stringify(want), got);
  }
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
