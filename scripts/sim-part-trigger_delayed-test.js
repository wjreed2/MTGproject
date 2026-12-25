#!/usr/bin/env node
'use strict';
// Part table test: the DELAYED step triggers (P31h; reader engine2/sim/read/trigger_phase.js rd.delayed, armed by
// Game#armLater / Game#armStep). "At the beginning of your next upkeep, …" / "… at the beginning of the next end step" that
// the card's data files as a trigger of its own: never fires from the card's own scan; the spell or the ability just before
// it makes it as that resolves (603.7a), once, at that step only (603.7c), on the stack with what the maker knew. The Pacts'
// pay-or-lose rides the same reading (read/lose_game.js pact), asked of the caster only, on the person's seat and an AI seat.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { Game } = require('../engine2/sim/game');
const UP = require('../engine2/sim/read/trigger_upkeep'), END = require('../engine2/sim/read/trigger_end_step');

const fx = require('./fixtures/parts/trigger_delayed-cards.json').cards;
let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = fx.find(x => x.name === name); if (!c) throw new Error('no fixture row: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const EXTRA = ['Hill Giant', 'Raging Goblin', 'Llanowar Elves'];
const deckOf = names => {
  const ns = [...new Set(['Grizzly Bears', 'Command Tower', ...EXTRA, ...names.filter(n => !BASICS.includes(n))])];
  return { name: 'T', commander: 'Grizzly Bears', cards: ns.map(n => Object.assign({}, row(n), { qty: EXTRA.includes(n) ? 4 : 1 })).concat(BASICS.map(b => Object.assign({}, row(b), { qty: 8 }))) };
};
let seen = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.delayed) seen.push({ g: this, src: q.src, text: q.rec.a.text }); return c; };

function pod(lists, pays) {
  const seats = lists.map((l, i) => ({ deck: sim.loadDeck(deckOf(l)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(7), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const take = (G, name) => { const ob = ['library', 'hand', 'graveyard', 'command', 'exile'].map(z => G.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); return ob; };
  const put = (G, name) => { const ob = take(G, name); G.move(ob, 'battlefield'); ob.sick = false; ob.tapped = false; return ob; };
  const hand = (G, name) => { const ob = take(G, name); G.move(ob, 'hand'); return ob; };
  return { t, g: t.games[0], o: t.games[1], o2: t.games[2], take, put, hand };
}
const settle = t => { for (let i = 0; i < 4; i++) { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); } for (const x of t.games) x.flush(); };
// A seat's upkeep / end step as the turn loop runs them (Game#takeTurn): the event, then what waits for that moment.
let tk = 1;
function upkeep(P, G) { P.t.active = G; tk++; for (const x of P.t.games) { x.turnKey = 'y' + tk; } G.turnSeq = (G.turnSeq || 0) + 1; G.phase = 'upkeep'; G.emit('upkeep'); if (G.atUpkeep && G.atUpkeep.length) G.runAt(G.atUpkeep); if (P.t.nextUpkeep.length) G.runAt(P.t.nextUpkeep); settle(P.t); }
function endStep(P, G) { P.t.active = G; G.phase = 'end'; G.emit('end_step'); G.runAt(G.endStep); settle(P.t); }
const fired = (G, src) => seen.filter(x => x.g === G && (!src || x.src === src)).length;

console.log('== reader: "your next upkeep" / "the next end step" read as a delayed trigger with the ability that makes it');
{
  const U = sim.loadDeck(deckOf(['Casey Jones, Vigilante', 'Firecat Blitz', 'Pact of Negation', 'Intervention Pact', 'Summoner\'s Pact', 'Slaughter Pact', 'Pact of the Titan'])).unique;
  const d = n => U.find(x => x.name === n);
  const trig = (n, ev) => d(n).abilities.find(a => a.kind === 'triggered' && a.trigger && a.trigger.event === ev);
  for (const [n, R, ev, whose] of [['Casey Jones, Vigilante', UP, 'upkeep', 'you'], ['Pact of Negation', UP, 'upkeep', 'you'], ['Intervention Pact', UP, 'upkeep', 'you'], ['Firecat Blitz', END, 'end_step', 'next']]) {
    const a = trig(n, ev); const rd = a ? R.read({ a }, d(n)) : null;
    check(`${n}: ${ev} read as delayed (${whose})`, !!rd && !rd.unread && rd.delayed && rd.delayed.whose === whose, rd);
  }
  // no ability makes it: the same words on a def without the making ability stay unread (the lock gives words:trigger:upkeep)
  const a = trig('Casey Jones, Vigilante', 'upkeep');
  const rd = UP.read({ a: Object.assign({}, a, { trigger: Object.assign({}, a.trigger) }) }, { name: 'x', types: new Set(['creature']), abilities: [a], text: a.text });
  check('a "next upkeep" trigger no ability makes: unread', !!rd.unread, rd);
}

console.log('== Casey Jones: "When ~ enters, draw three cards. At the beginning of your next upkeep, discard three cards at random."');
for (const order of ['opp first', 'own next']) {
  const P = pod([['Casey Jones, Vigilante'], [], []]);
  const C = P.put(P.g, 'Casey Jones, Vigilante'); settle(P.t);
  const h0 = P.g.you.hand.length;
  check(`${order}: drew three on entering`, h0 === 3, h0);
  seen = [];
  check(`${order}: the delayed trigger does not fire from the card's own scan at once`, fired(P.g) === 0);
  endStep(P, P.g);
  if (order === 'opp first') { upkeep(P, P.o); check('an opponent\'s upkeep: not "your next upkeep" (0)', fired(P.g) === 0 && fired(P.o) === 0 && P.g.you.hand.length === h0, { f: fired(P.g), h: P.g.you.hand.length }); upkeep(P, P.o2); }
  upkeep(P, P.g);
  check(`${order}: your next upkeep: fires once, three cards discarded`, fired(P.g, C) === 1 && P.g.you.hand.length === h0 - 3 && P.g.you.graveyard.length >= 3, { f: fired(P.g, C), h: P.g.you.hand.length });
  check(`${order}: only Casey's controller discards (WHO)`, P.o.you.graveyard.length === 0 && P.o2.you.graveyard.length === 0);
  seen = [];
  upkeep(P, P.g);
  check(`${order}: the upkeep after: not again (603.7c, once)`, fired(P.g) === 0, fired(P.g));
  check(`${order}: no gap recorded`, ![...(P.g.skips.get('Casey Jones, Vigilante') || [])].some(r => /step trigger/.test(r)), [...(P.g.skips.get('Casey Jones, Vigilante') || [])]);
}
{ // made at an opponent's end step, "your next upkeep" is still this player's own next one
  const P = pod([['Casey Jones, Vigilante'], []]);
  P.t.active = P.o; const C = P.put(P.g, 'Casey Jones, Vigilante'); settle(P.t); const h0 = P.g.you.hand.length; seen = [];
  upkeep(P, P.g);
  check('made on an opponent\'s turn: fires at your next upkeep', fired(P.g, C) === 1 && P.g.you.hand.length === h0 - 3, { f: fired(P.g, C), h: P.g.you.hand.length });
}

console.log('== Firecat Blitz: "Create X 1/1 Elemental Cat tokens with haste. Exile them at the beginning of the next end step."');
for (const X of [1, 2, 3]) {
  const P = pod([['Firecat Blitz'], []]);
  for (let i = 0; i < X + 2; i++) P.put(P.g, "Mountain");
  const B = P.hand(P.g, 'Firecat Blitz');
  const info = P.g.castable(B, 'hand');
  check(`X=${X}: castable`, !!info, info);
  if (!info) continue;
  info.x = X; P.g.cast(B, info); settle(P.t);
  const cats = P.g.you.battlefield.filter(o => o.def.isToken);
  check(`X=${X}: ${X} tokens`, cats.length === X, cats.length);
  const bear = P.put(P.g, 'Raging Goblin');
  seen = [];
  endStep(P, P.g);
  check(`X=${X}: at the next end step those tokens are exiled, nothing else`, P.g.you.battlefield.filter(o => o.def.isToken).length === 0 && bear.zone === 'battlefield', P.g.you.battlefield.map(o => o.def.name));
  check(`X=${X}: no gap recorded`, ![...(P.g.skips.get('Firecat Blitz') || [])].length, [...(P.g.skips.get('Firecat Blitz') || [])]);
}

console.log('== the Pacts: "At the beginning of your next upkeep, pay {cost}. If you don\'t, you lose the game." (the caster only)');
for (const [name, lands, pay, mk] of [['Summoner\'s Pact', 'Forest', '{2}{G}{G}', P => { P.put(P.g, 'Llanowar Elves'); }], ['Slaughter Pact', 'Swamp', '{2}{B}', P => { P.put(P.o, 'Hill Giant'); }], ['Pact of Negation', 'Island', '{3}{U}{U}', null], ['Intervention Pact', 'Plains', '{1}{W}{W}', null], ['Pact of the Titan', 'Mountain', '{4}{R}', null]]) {
  for (const answer of [true, false]) {
    const P = pod([[name], [], []]);
    for (let i = 0; i < 5; i++) P.put(P.g, lands);
    if (mk) mk(P);
    const S = P.hand(P.g, name); let asked = [];
    for (const G of P.t.games) { const pl = G.pilot; pl.chooseMayPay = (g, c) => { asked.push(g); return answer; }; }
    if (name === 'Pact of Negation') { // counter a spell of the opponent on the stack
      const bolt = P.take(P.o, 'Raging Goblin'); P.o.move(bolt, 'stack');
      const item = { kind: 'spell', g: P.o, obj: bolt, label: bolt.def.name, ctx: {}, resolve: () => {} }; P.t.stack.push(item);
      P.g.cast(S, P.g.castable(S, 'hand'), { aim: item });
    } else { const info = P.g.castable(S, 'hand'); if (!info) { check(`${name}: castable`, false); continue; } P.g.cast(S, info); }
    settle(P.t);
    for (const x of P.g.you.battlefield) x.tapped = false; P.g.dirty();
    upkeep(P, P.o);
    check(`${name} (${answer ? 'pays' : 'declines'}): not at an opponent's upkeep`, asked.length === 0 && !P.g.eliminated, asked.length);
    upkeep(P, P.g);
    check(`${name} (${answer ? 'pays' : 'declines'}): asked at your next upkeep, the caster only (WHO)`, asked.length === 1 && asked[0] === P.g, asked.map(x => x.name));
    check(`${name}: ${answer ? 'paid ' + pay + ', still in' : 'did not pay: loses the game'}`, answer ? !P.g.eliminated && !P.g.over : (P.g.eliminated || P.g.over), { el: P.g.eliminated, over: P.g.over });
    check(`${name}: the opponents are untouched`, !P.o.eliminated && !P.o2.eliminated);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
