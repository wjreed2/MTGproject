#!/usr/bin/env node
'use strict';
// Part table test: trigger:draw (P31b; reader engine2/sim/read/trigger_draw.js): WHEN a
// draw trigger fires, on real cards at a two-seat table: whose draw (yours, an opponent's, any player's, the enchanted
// player's), each card drawn, the Nth card a player draws this turn ("your second card each turn", per opponent), "except the
// first one they draw in each of their draw steps", "your first card during each of your draw steps", during your / an
// opponent's / their turn; intervening "if" on trigger and on resolution (603.4); the order of the person's triggers. Draws
// go through Game#draw (the event's one source). What the triggers then do belongs to other parts; here we count them.
// Rows: scripts/fixtures/parts/trigger_draw.json. No DB; CardIRs: scripts/fixtures/parts/trigger_draw-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const TD = require('../engine2/sim/read/trigger_draw');
const fx = require('./fixtures/parts/trigger_draw-cards.json').cards;
const T = require('./fixtures/parts/trigger_draw.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [], order = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && q.rec.a.trigger.event === 'draw' && !q.rec.keyword) seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };
const count = src => seen.filter(s => s === src).length;

function pod(n0, n1, pilots) {
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (pilots && pilots[i]) || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const take = (G, name) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name, zone) => { const ob = take(G, name); G.move(ob, zone || 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], take, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const newTurn = (t, A) => { t.round = (t.round || 1) + 1; t.active = A; for (const x of t.games) { x.turn++; x.turnSeq++; x.turnKey = 'y' + x.turnSeq; x.you.drawnThisTurn = 0; } };


console.log('reader: every draw trigger of the fixture cards is read (T326: Booby Trap\'s "the chosen player … the chosen name" too, whose \'chosen\')');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (r.a.trigger.event === 'draw' && !r.keyword) { const rd = TD.read(r, dd); if (rd.unread) un.push(d.name); }
  check('none is unread (Booby Trap read since T326)', un.length === 0, un);
  check('a made-up "the chosen player draws a card with the chosen color" stays unread', !!TD.read({ a: { text: 'When the chosen player draws a card with the chosen color, draw a card.', trigger: { event: 'draw', condition: null } } }, { name: 'Test Card' }).unread);
}
console.log('reader: wordings');
{
  const R = (text, cond) => TD.read({ a: { text, trigger: { event: 'draw', condition: cond ? { text: cond } : null } } }, { name: 'Test Card' });
  const cases = [
    ['Whenever you draw a card, you gain 1 life.', { whose: 'you' }],
    ['Whenever an opponent draws a card, you gain 1 life.', { whose: 'opp' }],
    ['Whenever a player draws a card, you gain 1 life.', { whose: 'any' }],
    ['Whenever enchanted player draws a card, you gain 1 life.', { whose: 'enchanted' }],
    ['Whenever you draw your second card each turn, you gain 1 life.', { whose: 'you', nth: [2] }],
    ['When you draw your third card in a turn, you gain 1 life.', { whose: 'you', nth: [3] }],
    ['Whenever you draw your first or second card each turn, you gain 1 life.', { whose: 'you', nth: [1, 2] }],
    ['Whenever an opponent draws their second card each turn, you gain 1 life.', { whose: 'opp', nth: [2] }],
    ['When this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, you gain 1 life.', { whose: 'opp', exceptDS: true }],
    ["Whenever you draw a card during an opponent's turn, you gain 1 life.", { whose: 'you', during: 'opp_turn' }],
    ['Whenever an opponent draws a card during your turn, you gain 1 life.', { whose: 'opp', during: 'your_turn' }],
    ['Whenever a player draws their second card during their turn, you gain 1 life.', { whose: 'any', nth: [2], during: 'their_turn' }],
    ['Whenever you draw your first card during each of your draw steps, draw a card.', { whose: 'you', onlyDS: true }],
  ];
  for (const [text, want] of cases) { const rd = R(text); const ok = !rd.unread && Object.keys(want).every(k => JSON.stringify(rd[k]) === JSON.stringify(want[k])); check(`"${text.slice(0, 80)}" -> ${JSON.stringify(want)}`, ok, rd); }
  // (T326: "a creature card" reads now, Primitive Etchings, with its static "Reveal the first card you draw each turn"; the tail stays proven on a kind with no reading)
  check('"you reveal an artifact card this way" -> unread (tail)', !!R('Whenever you reveal an artifact card this way, draw a card.').unread);
}

function act(t, g, o, a) {
  if (a[0] === 'turn') { newTurn(t, a[1] === 'me' ? g : o); return; }
  const G = a[0] === 'me' ? g : o;
  if (a[1] === 'drawstep') { G.draw(1, { drawStep: true }); if (a[2] > 1) G.draw(a[2] - 1); }
  else G.draw(a[2]);
  settle(t);
}

console.log('table: whose draw, which card of the turn, the draw step, whose turn');
for (const r of T.rows) {
  const { t, g, o, put, take } = pod([r.card], []);
  for (let i = 0; i < 3; i++) g.move(g.you.library.find(x => x.def.isLand), 'hand');   // a hand (Psychosis Crawler is 0/0 without one)
  let src;
  if (r.zone === 'graveyard') { src = take(g, r.card); g.move(src, 'graveyard'); } else src = put(g, r.card);
  if (r.setup === 'enchant_opp') src.enchantsPlayer = o;
  g.dirty(); o.dirty(); settle(t);
  for (const x of t.games) x.you.drawnThisTurn = 0;
  seen = [];
  for (const a of r.acts) act(t, g, o, a);
  const sk = [...t.games].flatMap(x => [...((x.skips && x.skips.get(r.card)) || [])]);
  check(`${r.card} — ${r.v}: ${r.acts.map(a => a.join(' ')).join(', ')} → ${r.want}`, count(src) === r.want, { n: count(src), skips: sk });
}

console.log('table: intervening "if" (603.4), Kederekt Parasite "if you control a red permanent": on trigger and on resolution');
{
  const { t, g, o, put } = pod(['Kederekt Parasite'], []);
  const src = put(g, 'Kederekt Parasite'); g.dirty(); settle(t); seen = [];
  o.draw(1); settle(t);
  check('no red permanent: the trigger does not go on the stack', count(src) === 0, count(src));
  const red = put(g, 'Raging Goblin'); g.dirty(); settle(t); seen = [];
  let l = o.you.life; o.draw(1); settle(t);
  check('a red permanent: it triggers and deals 1 damage to that player', count(src) === 1 && o.you.life === l - 1, { n: count(src), d: l - o.you.life });
  // on resolution: the red permanent leaves while the trigger waits on the stack
  seen = []; l = o.you.life;
  const rt = Game.prototype._resolveTrigger;
  Game.prototype._resolveTrigger = function (q, ctx) { if (q.src === src && red.zone === 'battlefield') { g.move(red, 'graveyard'); g.dirty(); } return rt.call(this, q, ctx); };
  o.draw(1); settle(t);
  Game.prototype._resolveTrigger = rt;
  check('the red permanent gone before it resolves: it had triggered, and deals no damage (rechecked on resolution)', count(src) === 1 && o.you.life === l, { n: count(src), d: l - o.you.life });
}

console.log('table: the order of the person\'s simultaneous triggers (their seat orders them: pilot.orderTriggers, human.js twin)');
{
  const run = rev => {
    const pilots = [rev ? { orderTriggers: (G, q) => { q.reverse(); } } : { orderTriggers: () => {} }];
    const { t, g, put } = pod(['Psychosis Crawler', 'Chasm Skulker'], [], pilots);
    for (let i = 0; i < 3; i++) g.move(g.you.library.find(x => x.def.isLand), 'hand');
    put(g, 'Psychosis Crawler'); put(g, 'Chasm Skulker'); g.dirty(); settle(t);
    order = []; g.draw(1); settle(t);
    return order.filter(n => n === 'Psychosis Crawler' || n === 'Chasm Skulker');
  };
  const a = run(false), b = run(true);
  check('two draw triggers of one player both resolve', a.length === 2 && b.length === 2, { a, b });
  check('the player\'s chosen order is the order they resolve in (reversed choice, reversed resolution)', a.join() === b.slice().reverse().join(), { a, b });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
