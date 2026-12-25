#!/usr/bin/env node
'use strict';
// Part table test: trigger:landfall (P31; reader engine2/sim/read/trigger_landfall.js): WHEN a land-entering trigger fires,
// on real cards at a two-seat table: whose land, played (305.1) or put onto the battlefield, its subtype, basic or not,
// tapped, from exile, during your turn, an enchanted player's, two lands at once (one trigger each). What the triggers then
// do belongs to other parts; here we count how many times each trigger goes on the stack.
// Rows: scripts/fixtures/parts/trigger_landfall.json. No DB; CardIRs: scripts/fixtures/parts/trigger_landfall-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TL = require('../engine2/sim/read/trigger_landfall');
const fx = require('./fixtures/parts/trigger_landfall-cards.json').cards;
const T = require('./fixtures/parts/trigger_landfall.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: n === 'Command Tower' ? 1 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'landfall') seen.push(q.src); return c; };
const count = src => seen.filter(s => s === src).length;

function pod(n0, n1) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const take = (G, name) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name, zone) => { const ob = take(G, name); G.move(ob, zone || 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };

console.log('reader: every landfall trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (r.a.trigger.event === 'landfall' && !r.keyword) { const rd = TL.read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check(`${fx.length} cards, no landfall trigger unread`, !un.length, un);
}
console.log('reader: wordings');
{
  const R = (text, cond) => TL.read({ a: { text, trigger: { event: 'landfall', condition: cond ? { text: cond } : null } } }, { name: 'Test Card' });
  const cases = [
    ['Landfall — Whenever a land you control enters, draw a card.', { whose: 'you' }],
    ['Whenever a land enters, draw a card.', { whose: 'any' }],
    ["Whenever a land an opponent controls enters, draw a card.", { whose: 'opp' }],
    ["Whenever a land enters under an opponent's control, draw a card.", { whose: 'opp' }],
    ['Whenever an opponent plays a land, draw a card.', { whose: 'opp', played: true }],
    ['When an opponent plays a nonbasic land, draw a card.', { whose: 'opp', played: true, basic: false }],
    ['Whenever a player plays a land, draw a card.', { whose: 'any', played: true }],
    ['Whenever you play a card, draw a card.', { whose: 'you', played: true }],
    ['Whenever you play a land or cast a spell, draw a card.', { whose: 'you', played: true, pair: true }],
    ['Whenever a Forest you control enters, draw a card.', { whose: 'you', subs: ['forest'] }],
    ['Whenever a player puts a Forest onto the battlefield, draw a card.', { whose: 'any', subs: ['forest'] }],
    ['Whenever this land or another land you control enters, draw a card.', { whose: 'you', other: 'orSelf' }],
    ['Whenever a land you control enters tapped, untap it.', { whose: 'you', tapped: true }],
    ['Whenever a land enters during your turn, draw a card.', { whose: 'any', during: 'your_turn' }],
    ['Whenever a land enchanted player controls enters, draw a card.', { whose: 'enchanted' }],
    ['Whenever you cast a red spell or a Mountain you control enters, draw a card.', { whose: 'you', subs: ['mountain'], pair: true }],
    ['{TK}{TK} — Landfall — Whenever a land enters under your control, draw a card.', { whose: 'you' }],
  ];
  for (const [text, want] of cases) { const rd = R(text); const ok = !rd.unread && Object.keys(want).every(k => JSON.stringify(rd[k]) === JSON.stringify(want[k])); check(`"${text.slice(0, 70)}" -> ${JSON.stringify(want)}`, ok, rd); }
  { const r = R("Whenever one or more lands enter under an opponent's control without being played, draw."); check('"one or more lands enter under an opponent\'s control without being played" -> opp, not played, once per group', !r.unread && r.whose === 'opp' && r.notPlayed && r.some, r); }
}

console.log('table: whose land, played or put, which land');
for (const r of T.rows) for (const [who, how, land, want] of r.acts) {
  const { t, g, o, take, put } = pod([r.card, 'Hill Giant'], ['Hill Giant']);
  const src = put(g, r.card, r.zone || 'battlefield');
  if (r.setup === 'enchant_opp') src.enchantsPlayer = o;
  g.dirty(); o.dirty(); settle(t);
  const G = who === 'me' ? g : o;
  t.active = G;
  seen = [];
  if (how === 'play') { const l = take(G, land); if (l.zone !== 'hand') G.move(l, 'hand'); G.playLand(l); }
  else if (how === 'put') { G.move(take(G, land), 'battlefield'); }
  else if (how === 'put_tapped') { G.move(take(G, land), 'battlefield', { tapped: true }); }
  else if (how === 'exile') { const l = take(G, land); G.move(l, 'exile'); G.move(l, 'battlefield'); }
  else if (how === 'two') { const a = take(G, land); G.move(a, 'exile'); const b = take(G, land); G.enterTogether(() => { G.move(a, 'battlefield'); G.move(b, 'battlefield'); }); }
  settle(t);
  const sk = [...t.games].flatMap(x => [...((x.skips && x.skips.get(r.card)) || [])]);
  check(`${r.card} — ${r.v}: ${who === 'me' ? 'its controller' : 'an opponent'} ${how === 'two' ? 'gets two' : how + 's'} ${land} → ${want}`, count(src) === want, { n: count(src), skips: sk });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
