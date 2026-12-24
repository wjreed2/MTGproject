#!/usr/bin/env node
'use strict';
// T176: unverified top-2500 cards with a mechanism of their own (continuing T171 / T174), at three seats (me, op, op2) and the
// person's seat where a choice is asked:
//   Tainted Pact: "Exile the top card of your library. You may put that card into your hand unless it has the same name as
//     another card exiled this way. Repeat this process until you put a card into your hand or you exile two cards with the
//     same name, whichever comes first." (read/repeat_for_each.js form 'until_kept': the exile and the branch before it are
//     the process, claimed with rdBy; pilot.chooseKeepExiled, the person is asked 'keep_exiled')
//   Professor Onyx, -8: "Each opponent may discard a card. If they don't, they lose 3 life. Repeat this process six more times."
//     (read/repeat_for_each.js form 'opp_discard_or_lose': the branch before it claimed; each opponent chooses each time,
//     pilot.chooseDiscardOrLife, the person is asked 'discard_or_life')
// Rows: scripts/fixtures/parts/t176-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t176-cards.json').cards;
const L = require('./playtest-card-lock.js');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Hill Giant', 'Lightning Bolt', 'Divination', 'Craw Wurm', ...names])].map(n => Object.assign({}, row(n), { qty: 1 }))
  .concat(BASICS.map(n => Object.assign({}, row(n), { qty: 8 }))) });
function stubD(answers, asked) {
  const pick = (q, dflt) => { asked.push(q); const k = q.what && Object.prototype.hasOwnProperty.call(answers, q.what) ? q.what : null; return k != null ? answers[k] : dflt; };
  return {
    ref: o => (o && o.def ? o.def.name : o),
    yesno: q => !!pick(q, q.dflt),
    askNumber: q => { const v = pick(q, q.dflt); return Math.max(q.min, Math.min(q.max, +v)); },
    pickOne: q => { const v = pick(q, null); if (v == null) return q.dflt || 0; const i = q.options.indexOf(v); return i < 0 ? q.dflt || 0 : i; },
    ask: (q, map) => { const v = pick(q, null); return map(v == null ? q.default : { choose: [].concat(v) }); },
    choose: q => { const v = pick(q, null); if (v == null) return [].concat(q.dflt || []); return q.cands.filter(c => [].concat(v).some(x => (typeof x === 'function' ? x(c) : x === c))); },
    chooseStack: () => null, chooseAnyTarget: () => null, priority: () => null,
  };
}
// lists: one card list per seat; opts.human: answers for the person's seat (seat 0); opts.active: the active seat
function pod(lists, opts) {
  opts = opts || {};
  const asked = [];
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: i === 0 && opts.human ? makeHumanPilot(stubD(opts.human, asked)) : sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[opts.active || 0];
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => h.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const top = (h, name) => { const ob = h.you.library.find(x => x.def.name === name) || put(h, name, 'library'); const i = h.you.library.indexOf(ob); h.you.library.splice(i, 1); h.you.library.unshift(ob); return ob; };
  return { t, g: t.games, settle, put, top, asked };
}
const gaps = (h, n) => [...(h.skips.get(n) || [])];
const partsOf = n => { const d = sim.loadDeck(deckOf([n])).unique.find(x => x.name === n); return [...L.partsOf(d)].filter(p => /^words:/.test(p)); };

for (const n of ['Tainted Pact', 'Professor Onyx']) check(`${n}: every wording read`, !partsOf(n).length, partsOf(n));

// ── Tainted Pact ──
console.log('Tainted Pact: exile from the top until a card is kept or two cards with the same name are exiled');
const castPact = (me, put) => { const o = put(me, 'Tainted Pact', 'hand'); me.you.pool.length = 0; me.you.pool.push('B', 'B'); const info = me.castable(o, 'hand'); me.cast(o, info); return o; };
for (const seat of [0, 1, 2]) {
  { // the AI keeps the first nonland card: Island passed (a land already in hand), Lightning Bolt kept, the loop stops there
    const { g, settle, put, top } = pod([['Tainted Pact'], ['Tainted Pact'], ['Tainted Pact']], { active: seat });
    const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
    put(me, 'Forest', 'hand');
    const div = top(me, 'Divination'), bolt = top(me, 'Lightning Bolt'), isl = top(me, 'Island');
    const ot = op.you.library[0], o2t = op2.you.library[0], on = op.you.library.length, o2n = op2.you.library.length;
    castPact(me, put); settle();
    check(`seat ${seat} (me): Island exiled and not kept, Lightning Bolt put into my hand, Divination still on top`, isl.zone === 'exile' && bolt.zone === 'hand' && me.you.hand.includes(bolt) && me.you.library[0] === div, { isl: isl.zone, bolt: bolt.zone, top: me.you.library[0].def.name });
    check(`seat ${seat} (op, op2): their libraries untouched`, op.you.library[0] === ot && op2.you.library[0] === o2t && op.you.library.length === on && op2.you.library.length === o2n && !op.you.exile.length && !op2.you.exile.length);
    check(`seat ${seat}: no gap on Tainted Pact`, !gaps(me, 'Tainted Pact').length, gaps(me, 'Tainted Pact'));
  }
  { // two cards with the same name: the second Island ends it; nothing put into the hand
    const { g, settle, put, top } = pod([['Tainted Pact'], ['Tainted Pact'], ['Tainted Pact']], { active: seat });
    const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
    put(me, 'Forest', 'hand');
    const bolt = top(me, 'Lightning Bolt'); const i2 = me.you.library.find(x => x.def.name === 'Island' && x !== me.you.library[0]); me.you.library.splice(me.you.library.indexOf(i2), 1); me.you.library.unshift(i2);
    const i1 = me.you.library.find(x => x.def.name === 'Island' && x !== i2); me.you.library.splice(me.you.library.indexOf(i1), 1); me.you.library.unshift(i1);
    const hand0 = me.you.hand.length;
    castPact(me, put); settle();
    check(`seat ${seat} (me): Island, Island exiled -> stop; Lightning Bolt stays on top, no card put into my hand`, i1.zone === 'exile' && i2.zone === 'exile' && me.you.library[0] === bolt && me.you.hand.length === hand0, { top: me.you.library[0].def.name, d: me.you.hand.length - hand0 });
    check(`seat ${seat} (op, op2): nothing of theirs exiled`, !op.you.exile.length && !op2.you.exile.length);
  }
}
{ // the person's seat: asked for each card; says no each time -> it runs until the second Island
  const { g, settle, put, top, asked } = pod([['Tainted Pact'], [], []], { human: { keep_exiled: false } });
  const me = g[0];
  const i2 = me.you.library.filter(x => x.def.name === 'Island')[1]; me.you.library.splice(me.you.library.indexOf(i2), 1); me.you.library.unshift(i2);
  const div = top(me, 'Divination');
  const i1 = me.you.library.find(x => x.def.name === 'Island' && x !== i2); me.you.library.splice(me.you.library.indexOf(i1), 1); me.you.library.unshift(i1);
  castPact(me, put); settle();
  const ks = asked.filter(q => q.what === 'keep_exiled');
  check(`person's seat says no: Island, Divination, Island all exiled; asked twice (not for the second Island)`, i1.zone === 'exile' && div.zone === 'exile' && i2.zone === 'exile' && ks.length === 2, { asked: ks.map(q => q.text), z: [i1.zone, div.zone, i2.zone] });
}
{ // the person keeps the first card, even a land with a land in hand
  const { g, settle, put, asked } = pod([['Tainted Pact'], [], []], { human: { keep_exiled: true } });
  const me = g[0]; put(me, 'Forest', 'hand');
  const i1 = me.you.library.find(x => x.def.name === 'Island'); me.you.library.splice(me.you.library.indexOf(i1), 1); me.you.library.unshift(i1);
  const next = me.you.library[1];
  castPact(me, put); settle();
  check(`person's seat says yes: the Island goes to the hand at once; the next card stays on top`, i1.zone === 'hand' && me.you.library[0] === next && asked.filter(q => q.what === 'keep_exiled').length === 1);
}
{ // an empty library ends it
  const { g, settle, put } = pod([['Tainted Pact'], [], []]);
  const me = g[0]; const o = put(me, 'Tainted Pact', 'hand'); me.you.library.length = 0;
  me.you.pool.length = 0; me.you.pool.push('B', 'B'); me.cast(o, me.castable(o, 'hand')); settle();
  check('empty library: nothing exiled, no gap, the game goes on', o.zone === 'graveyard' && !gaps(me, 'Tainted Pact').length && !me.eliminated, { z: o.zone, gaps: gaps(me, 'Tainted Pact') });
}

// ── Professor Onyx −8 ──
console.log('Professor Onyx -8: seven times, each opponent may discard a card; one who does not loses 3 life');
const onyxUlt = (me, put) => { const o = put(me, 'Professor Onyx'); o.counters = Object.assign({}, o.counters, { loyalty: 8 }); const rec = o.def.loyaltyAbilities.find(r => r.loyalty === -8); me.activateLoyalty(o, rec); return o; };
const handOf = (h, put, names) => { for (const c of h.you.hand.slice()) h.move(c, 'library'); return names.map(n => put(h, n, 'hand')); };
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([['Professor Onyx'], ['Professor Onyx'], ['Professor Onyx']], { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  handOf(me, put, ['Hill Giant']); handOf(op, put, ['Forest', 'Island']); handOf(op2, put, ['Lightning Bolt', 'Divination', 'Craw Wurm', 'Raging Goblin', 'Hill Giant']);
  const life = g.map(x => x.you.life);
  onyxUlt(me, put); settle();
  check(`seat ${seat} (op): 40 life and two cards: keeps both, loses 3 life seven times (21)`, op.you.hand.length === 2 && op.you.life === life[op.seat] - 21, { hand: op.you.hand.length, d: op.you.life - life[op.seat] });
  check(`seat ${seat} (op2): five cards: discards three (the AI keeps its last two at high life), then 3 life four times (12)`, op2.you.hand.length === 2 && op2.you.graveyard.length >= 3 && op2.you.life === life[op2.seat] - 12, { hand: op2.you.hand.length, d: op2.you.life - life[op2.seat] });
  check(`seat ${seat} (me): my life and hand untouched; no gap`, me.you.life === life[me.seat] && me.you.hand.length === 1 && !gaps(me, 'Professor Onyx').length, { d: me.you.life - life[me.seat], gaps: gaps(me, 'Professor Onyx') });
}
for (const discard of [false, true]) { // the person's seat is the opponent (Onyx on seat 1): none -> 3 life each time; a card each time -> no life lost
  const { g, settle, put, asked } = pod([[], ['Professor Onyx'], []], { human: { discard_or_life: discard ? (c => true) : [] }, active: 1 });
  handOf(g[0], put, ['Lightning Bolt', 'Divination', 'Craw Wurm', 'Raging Goblin', 'Hill Giant', 'Forest', 'Island']); handOf(g[2], put, []);
  const life = g.map(x => x.you.life);
  onyxUlt(g[1], put); settle();
  const qs = asked.filter(q => q.what === 'discard_or_life');
  if (discard) check(`person's seat discards each time: seven cards gone, no life lost; asked seven times`, g[0].you.hand.length === 0 && g[0].you.life === life[0] && qs.length === 7, { hand: g[0].you.hand.length, d: g[0].you.life - life[0], n: qs.length });
  else check(`person's seat chooses none each time: loses 21 life, keeps seven cards; asked seven times`, g[0].you.hand.length === 7 && g[0].you.life === life[0] - 21 && qs.length === 7, { hand: g[0].you.hand.length, d: g[0].you.life - life[0], n: qs.length });
  check(`(op2, empty hand): not asked, loses 21 life; Onyx's controller untouched`, g[2].you.life === life[2] - 21 && g[1].you.life === life[1], g.map((x, i) => x.you.life - life[i]));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
