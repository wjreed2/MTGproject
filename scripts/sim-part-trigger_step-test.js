#!/usr/bin/env node
'use strict';
// Part table test: trigger:upkeep, trigger:draw_step, trigger:begin_combat, trigger:end_step (P31; readers
// engine2/sim/read/trigger_<event>.js over read/trigger_phase.js): WHOSE step a step trigger hears, on real cards at a two-seat
// table. What the triggers then do belongs to other parts; here we assert how many times each trigger goes on the stack, with
// the life change where it shows whose step it heard; intervening "if" (603.4) on trigger and on resolution; the order of the
// person's simultaneous triggers.
// Rows: scripts/fixtures/parts/trigger_step.json. No DB; CardIRs: scripts/fixtures/parts/trigger_step-cards.json.

const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const P = require('../engine2/sim/read/trigger_phase');
const STEP = { upkeep: require('../engine2/sim/read/trigger_upkeep'), draw_step: require('../engine2/sim/read/trigger_draw_step'), begin_combat: require('../engine2/sim/read/trigger_begin_combat'), end_step: require('../engine2/sim/read/trigger_end_step') };
const fx = require('./fixtures/parts/trigger_step-cards.json').cards;
const T = require('./fixtures/parts/trigger_step.json');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name) || fx.find(x => x.name.split(' // ')[0] === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 12 }))) };
};
// Step triggers that really went on the stack (Game#_triggerCtx gave them a context: the "if" held).
let seen = [], order = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger && STEP[q.rec.a.trigger.event]) seen.push(q.src); return c; };
const rt0 = Game.prototype._resolveTrigger;
Game.prototype._resolveTrigger = function (q, ctx) { order.push(q.src.def.name); return rt0.call(this, q, ctx); };
const count = src => seen.filter(s => s === src).length;

function pod(n0, n1, opts) {
  opts = opts || {};
  const seats = [n0, n1].map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: Object.assign(sim.makePilot({ interaction: 'fire' }), (opts.pilots || [])[i] || {}) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; for (let k = 0; k < 7; k++) if (x.you.library.length) x.move(x.you.library[x.you.library.length - 1], 'hand'); }
  t.active = t.games[0];
  const find = (G, name, zones) => zones.map(z => G.you[z].find(x => x.def.name === name || x.def.name.split(' // ')[0] === name)).find(Boolean);
  const put = (G, name, zone, mo) => { const ob = find(G, name, ['library', 'hand', 'graveyard', 'command', 'exile']); if (!ob) throw new Error('not in deck: ' + name); G.move(ob, zone || 'battlefield', mo); ob.sick = false; ob.tapped = false; return ob; };
  return { t, g: t.games[0], o: t.games[1], find, put };
}
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
/** The step `ev` of player G: G is the active player; the event reaches the other seat as an opponent's. */
function step(t, G, ev, keep) { t.active = G; if (!keep) { t.round = (t.round || 0) + 1; G.turnKey = 'y' + t.round; } G.emit(ev); settle(t); }

console.log('reader: every step trigger of the fixture cards is read');
{
  const deck = sim.loadDeck({ name: 'x', commander: 'Grizzly Bears', cards: fx.map(c => Object.assign({}, c, { qty: 1 })) });
  const un = [];
  for (const d of deck.unique) for (const dd of [d, d.backDef].filter(Boolean)) for (const r of dd.triggers) if (STEP[r.a.trigger.event] && !r.keyword) { const rd = STEP[r.a.trigger.event].read(r, dd); if (rd.unread) un.push(d.name + ': ' + rd.unread); }
  check(`${fx.length} cards, no step trigger unread`, !un.length, un);
}
console.log('reader: wordings');
{
  const R = (ev, text, cond) => STEP[ev].read({ a: { text, trigger: { event: ev, condition: cond ? { text: cond } : null } } }, { name: 'Test Card' });
  const cases = [
    ['upkeep', 'At the beginning of your upkeep, draw a card.', 'you'],
    ['upkeep', 'At the beginning of each upkeep, draw a card.', 'each'],
    ['upkeep', "At the beginning of each player's upkeep, that player draws a card.", 'each'],
    ['upkeep', "At the beginning of each opponent's upkeep, that player loses 1 life.", 'opp'],
    ['upkeep', "At the beginning of enchanted player's upkeep, that player loses 1 life.", 'enchanted_player'],
    ['upkeep', "At the beginning of the upkeep of enchanted creature's controller, that player loses 1 life.", 'attached_ctrl'],
    ['upkeep', "At the beginning of enchanted creature's controller's upkeep, that player loses 1 life.", 'attached_ctrl'],
    ['upkeep', "At the beginning of the chosen player's upkeep, this artifact deals 1 damage to that player.", 'chosen'],
    ['upkeep', 'When this creature enters and at the beginning of your upkeep, scry 1.', 'you'],
    ['upkeep', 'At the beginning of your upkeep and whenever you cast a red spell, put a charge counter on this artifact.', 'you'],
    ['draw_step', "At the beginning of each other player's draw step, that player draws an additional card.", 'opp'],
    ['begin_combat', 'At the beginning of combat on your turn, create a 1/1 token.', 'you'],
    ['begin_combat', 'At the beginning of each combat, create a 1/1 token.', 'each'],
    ['begin_combat', "At the beginning of combat on each opponent's turn, tap target creature.", 'opp'],
    ['begin_combat', "At the beginning of combat on each player's turn, tap target creature.", 'each'],
    ['begin_combat', "At the beginning of combat on enchanted opponent's turn, tap target creature.", 'enchanted_player'],
    ['begin_combat', '2+ | At the beginning of combat on your turn, create a 1/1 token.', 'you'],
    ['end_step', 'At the beginning of the end step, sacrifice this.', 'each'],
    ['end_step', "At the beginning of the monarch's end step, draw.", 'monarch'],
    ['end_step', 'Raid — At the beginning of your end step, if you attacked this turn, draw.', 'you'],
    ['end_step', 'At the beginning of each end step and when this enchantment leaves the battlefield, destroy all Zombies.', 'each'],
  ];
  for (const [ev, text, w] of cases) { const rd = R(ev, text); check(`${ev}: "${text.slice(0, 70)}" -> ${w}`, rd.whose === w && !rd.unread, rd); }
  const un = [
    ['upkeep', 'At the beginning of your next upkeep, pay {3}{U}{U}. If you don\'t, you lose the game.'],
    ['upkeep', 'Whenever you win a coin flip, this creature deals 1 damage to any target.'],
    ['end_step', 'At end of combat, exile all creatures blocked by this creature.'],
    ['end_step', 'Exile them at the beginning of the next end step.'],
    ['end_step', 'To solve — You control three or more artifacts.'],
  ];
  const fu = R('upkeep', 'You may reveal this card from your opening hand. If you do, at the beginning of your first upkeep, draw.');
  check('"at the beginning of your first upkeep" (opening-hand reveal) is this player\'s own first upkeep (Devourer of Destiny)', fu.whose === 'you' && fu.opening === 'own' && !fu.unread, fu);
  for (const [ev, text] of un) check(`${ev}: "${text.slice(0, 60)}" -> unread (tail)`, !!R(ev, text).unread, R(ev, text));
  const ph = R('upkeep', "At the beginning of enchanted player's first upkeep each turn, that player gets an additional upkeep step after this step.", "enchanted player's first upkeep each turn");
  check('Paradox Haze: enchanted player, first each turn, the condition restates the head', ph.whose === 'enchanted_player' && ph.first && ph.condRead, ph);
  const st = R('end_step', 'At the beginning of each end step, if three or more cards were put into your graveyard this turn, draw a card.', 'three or more cards were put into your graveyard this turn');
  check('a real "if" the data holds without its "if" is kept (Dimir Strandcatcher)', !st.condRead, st);
  const ms = R('upkeep', 'Max speed — At the beginning of your upkeep, exile the top card of your library.', 'Max speed');
  check('an ability word condition ("Max speed") is kept', !ms.condRead, ms);
}

console.log('table: whose step each trigger hears (own turn, then the opponent\'s)');
for (const r of T.rows) {
  // a fresh table for each side: a trigger may remove its own source (Underworld Breach)
  const side = isOwn => {
    const { t, g, o, put } = pod([r.card, 'Hill Giant'], ['Hill Giant']);
    let host = null;
    if (r.setup === 'attach_opp') host = put(o, 'Hill Giant');
    if (r.setup === 'attach_own') host = put(g, 'Hill Giant');
    const src = put(g, r.card, 'battlefield', host ? { attachTo: host } : undefined);
    if (r.setup === 'enchant_opp') src.enchantsPlayer = o;
    if (r.setup === 'choose_opp') src.chosenPlayer = o;
    if (r.setup === 'monarch_opp') o.you.monarch = true;
    if (r.setup === 'monarch_me') g.you.monarch = true;
    g.dirty(); o.dirty(); settle(t);
    const life0 = [g.you.life, o.you.life];
    seen = []; step(t, isOwn ? g : o, r.event);
    return { n: count(src), life: [g.you.life - life0[0], o.you.life - life0[1]] };
  };
  const a = side(true), b = side(false);
  check(`${r.card} — ${r.v}: own ${r.own}, opp ${r.opp}`, a.n === r.own && b.n === r.opp, { own: a.n, opp: b.n });
  if (r.life) { const l = [a.life[0] + b.life[0], a.life[1] + b.life[1]]; check(`${r.card}: life change ${r.life.join(' / ')}`, l[0] === r.life[0] && l[1] === r.life[1], l); }
}

console.log('table: "first upkeep each turn" (Paradox Haze): an extra upkeep the same turn does not trigger it again');
{
  const { t, g, o, put } = pod(['Paradox Haze'], []);
  const src = put(g, 'Paradox Haze'); src.enchantsPlayer = o; settle(t);
  seen = []; step(t, o, 'upkeep'); step(t, o, 'upkeep', true);
  check('two upkeeps in one turn: one trigger', count(src) === 1, count(src));
  seen = []; step(t, o, 'upkeep');
  check('the next turn: triggers again', count(src) === 1, count(src));
}

console.log('table: intervening "if" (603.4), checked as it triggers and again as it resolves');
{
  // Ophiomancer: "At the beginning of each upkeep, if you control no Snakes, create a 1/1 black Snake creature token with deathtouch."
  const { t, g, o, put } = pod(['Ophiomancer', 'Sakura-Tribe Elder'], []);
  const src = put(g, 'Ophiomancer'); settle(t);
  const snakes = () => g.bf.filter(x => x.def.subLc.includes('snake')).length;
  seen = []; step(t, g, 'upkeep');
  check('Ophiomancer, no Snake: triggers, a Snake is made', count(src) === 1 && snakes() === 1, { n: count(src), snakes: snakes() });
  seen = []; step(t, o, 'upkeep');
  check('Ophiomancer, a Snake: does not trigger (the opponent\'s upkeep too)', count(src) === 0 && snakes() === 1, { n: count(src), snakes: snakes() });
  for (const x of g.bf.filter(x => x.def.subLc.includes('snake'))) g.move(x, 'graveyard');
  seen = []; t.active = g; t.round++; g.turnKey = 'y' + t.round; g.emit('upkeep'); t.collect();
  check('Ophiomancer on the stack with no Snake', count(src) === 1 && t.stack.length >= 1, { n: count(src), stack: t.stack.length });
  put(g, 'Sakura-Tribe Elder'); settle(t);
  check('a Snake arrives before it resolves: no Snake token (rechecked on resolution)', g.bf.filter(x => x.isToken).length === 0, g.bf.map(x => x.def.name));
}
{
  // Howling Mine: "At the beginning of each player's draw step, if this artifact is untapped, that player draws an additional card."
  const { t, g, o, put } = pod(['Howling Mine'], []);
  const src = put(g, 'Howling Mine'); settle(t);
  let h = o.you.hand.length; seen = []; step(t, o, 'draw_step');
  check('Howling Mine untapped: the opponent\'s draw step, that player draws one', count(src) === 1 && o.you.hand.length === h + 1, { n: count(src), drew: o.you.hand.length - h });
  src.tapped = true; seen = []; step(t, g, 'draw_step');
  check('Howling Mine tapped: does not trigger', count(src) === 0, count(src));
  src.tapped = false; h = g.you.hand.length; seen = []; t.active = g; t.round++; g.turnKey = 'y' + t.round; g.emit('draw_step'); t.collect();
  check('Howling Mine on the stack', count(src) === 1, count(src));
  src.tapped = true; settle(t);
  check('tapped before it resolves: no card (rechecked on resolution)', g.you.hand.length === h, g.you.hand.length - h);
}
{
  // Mana Vault: "At the beginning of your draw step, if this artifact is tapped, it deals 1 damage to you."
  const { t, g, o, put } = pod(['Mana Vault'], []);
  const src = put(g, 'Mana Vault'); settle(t);
  let l = g.you.life; seen = []; step(t, g, 'draw_step');
  check('Mana Vault untapped: does not trigger', count(src) === 0 && g.you.life === l, { n: count(src) });
  src.tapped = true; l = g.you.life; seen = []; step(t, g, 'draw_step');
  check('Mana Vault tapped: 1 damage to you', count(src) === 1 && g.you.life === l - 1, { n: count(src), life: g.you.life - l });
  seen = []; step(t, o, 'draw_step');
  check('Mana Vault tapped, the opponent\'s draw step: does not trigger', count(src) === 0, count(src));
  l = g.you.life; seen = []; t.active = g; t.round++; g.turnKey = 'y' + t.round; g.emit('draw_step'); t.collect();
  check('Mana Vault on the stack', count(src) === 1, count(src));
  src.tapped = false; settle(t);
  check('untapped before it resolves: no damage (rechecked on resolution)', g.you.life === l, g.you.life - l);
}

console.log('table: the order of the person\'s simultaneous triggers (their seat orders them: pilot.orderTriggers, human.js twin)');
{
  const run = rev => {
    const pilots = [rev ? { orderTriggers: (G, q) => { q.reverse(); } } : { orderTriggers: () => {} }];
    const { t, g, put } = pod(['Phyrexian Arena', 'Bitterblossom', 'Sylvan Library'], [], { pilots });
    put(g, 'Phyrexian Arena'); put(g, 'Bitterblossom'); settle(t);
    order = []; step(t, g, 'upkeep');
    return order.filter(n => n === 'Phyrexian Arena' || n === 'Bitterblossom');
  };
  const a = run(false), b = run(true);
  check('two upkeep triggers of one player both resolve', a.length === 2 && b.length === 2, { a, b });
  check('the player\'s chosen order is the order they resolve in (reversed choice, reversed resolution)', a.join() === b.slice().reverse().join(), { a, b });
}

console.log('lock witness: Fresh Start (an Aura: enchanted creature loses all abilities; and gets -5/-0)');
{
  const { t, g, o, put } = pod(['Fresh Start'], ['Legion Warboss']);
  const w = put(o, 'Legion Warboss'); settle(t);
  const p0 = o.chars(w).power;
  const fs = put(g, 'Fresh Start', 'hand'); g.move(fs, 'battlefield'); g._auraLand(fs, { auraPick: { host: w } }); g.dirty(); o.dirty(); settle(t);
  check('Fresh Start on Legion Warboss: it loses all abilities', !!w.neutered, w.neutered);
  check('and gets -5/-0', o.chars(w).power === p0 - 5, { was: p0, now: o.chars(w).power });
  seen = []; step(t, o, 'begin_combat');
  check('it has lost its beginning-of-combat trigger', count(w) === 0, count(w));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
