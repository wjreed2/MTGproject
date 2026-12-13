#!/usr/bin/env node
'use strict';
// T180: unverified top-2500 cards with a mechanism of their own (continuing T177), at three seats (me, op, op2) and the
// person's seat where a choice is asked:
//   Insatiable Avarice: spree whose data files each "+ {cost} —" line as an "if the {cost} additional cost was paid" branch
//     (cards.js spreeBranches: rewritten into the modal shape every spree card has; read/search_library.js splits the one-line
//     spree text into its modes)
//   Vraska, Betrayal's Sting: −2 'becomes a Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color"
//     and loses all other card types and abilities' (read/change_type.js sp.treasure, layers.js def.tokenMana); −9 "If target
//     player has fewer than nine poison counters, they get a number of poison counters equal to the difference"
//     (read/branch.js tp_counters_lt, read/amount.js tpCounters)
// Rows: scripts/fixtures/parts/t180-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t180-cards.json').cards;
const L = require('./playtest-card-lock.js');

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const BASICS = ['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set(['Grizzly Bears', 'Raging Goblin', 'Hill Giant', 'Lightning Bolt', 'Divination', 'Craw Wurm', ...names])].map(n => Object.assign({}, row(n), { qty: Math.max(1, names.filter(x => x === n).length) }))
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
    chooseTargetPlayer: (g, ctx, e) => { const v = pick({ what: 'target_player', text: String((e && e.text) || '') }, null); return typeof v === 'function' ? v(g) : null; },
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

const pool = (h, n) => { h.you.pool.length = 0; for (let i = 0; i < n; i++) h.you.pool.push('WUBRG'); };
const spreeAs = (h, picks) => { h.pilot.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e), cost = { generic: 0, pips: [] }; for (const i of picks) { cost.generic += cs[i].generic; cost.pips.push(...cs[i].pips); } return { picks: picks.slice(), cost }; }; };

for (const n of ['Insatiable Avarice', "Vraska, Betrayal's Sting", 'Talion, the Kindly Lord', 'Palantír of Orthanc', 'Coveted Jewel', 'Kozilek, the Broken Reality', 'Rain of Riches']) check(`${n}: every wording read`, !partsOf(n).length, partsOf(n));

// ── Insatiable Avarice ──
console.log('Insatiable Avarice: spree; + {2} search for a card, shuffle, put it on top; + {B}{B} target player draws three and loses 3 life');
for (const seat of [0, 1, 2]) for (const picks of [[0], [1], [0, 1]]) {
  const { g, t, settle, put } = pod([0, 1, 2].map(() => ['Insatiable Avarice', 'Craw Wurm']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  spreeAs(me, picks);
  const o = put(me, 'Insatiable Avarice', 'hand');
  const life = g.map(x => x.you.life), hand = g.map(x => x.you.hand.length - (x === me ? 1 : 0)), lib = g.map(x => x.you.library.length);
  me.chooseSearch = null;
  const cost = 1 + (picks.includes(0) ? 2 : 0) + (picks.includes(1) ? 2 : 0);
  pool(me, cost - 1);
  const short = me.castable(o, 'hand');
  pool(me, cost); const info = me.castable(o, 'hand'); if (info) me.cast(o, info); me.you.pool.length = 0; settle();
  const tag = `seat ${seat} modes ${picks.join('+')}`;
  check(`${tag}: castable for {B} plus the chosen "+" costs (${cost} mana), not for one less`, !!info && !short, [!!info, !!short]);
  const drew = picks.includes(1) ? 3 : 0;
  if (picks.includes(0)) check(`${tag}: + {2}: my library searched, shuffled, the found card on top (the library loses only what I drew after)`, me.you.library.length === lib[seat] - drew, me.you.library.length);
  else check(`${tag}: no + {2}: my library loses only what I drew`, me.you.library.length === lib[seat] - drew);
  // (the AI targets itself with "Target player draws three cards and loses 3 life": cards for life; another player is the person's choice, below)
  if (picks.includes(1)) check(`${tag}: + {B}{B}: the target player (the AI caster itself) draws three and loses 3 life; op and op2 do not`, me.you.hand.length === hand[seat] + 3 && me.you.life === life[seat] - 3 && [op, op2].every(x => x.you.life === life[g.indexOf(x)] && x.you.hand.length === hand[g.indexOf(x)]), g.map(x => [x.you.hand.length, x.you.life]));
  else check(`${tag}: no + {B}{B}: no one draws or loses life`, g.every((x, i) => x.you.life === life[i] && x.you.hand.length === hand[i]), g.map(x => [x.you.hand.length, x.you.life]));
  check(`${tag}: Avarice in my graveyard; no gap`, o.zone === 'graveyard' && !gaps(me, 'Insatiable Avarice').length, [o.zone, gaps(me, 'Insatiable Avarice')]);
}
for (const who of [1, 2]) { // the person's seat casts with + {B}{B} and targets op (seat 1) or op2 (seat 2): that player draws and loses life
  const { g, settle, put, asked } = pod([0, 1, 2].map(() => ['Insatiable Avarice']), { active: 0, human: { target_player: h => ({ opp: h.opps.find(o => o.game === g[who]) }) } });
  const me = g[0];
  me.pilot.chooseSpree = (gg, obj, e) => { const cs = gg.spreeCosts(obj.def, e); return { picks: [1], cost: { generic: cs[1].generic, pips: cs[1].pips.slice() } }; };
  const o = put(me, 'Insatiable Avarice', 'hand'); const life = g.map(x => x.you.life), hand = g.map(x => x.you.hand.length);
  pool(me, 3); const info = me.castable(o, 'hand'); if (info) me.cast(o, info); me.you.pool.length = 0; settle();
  const other = g[3 - who];
  check(`person's seat targets seat ${who}: asked for the target player; seat ${who} draws three and loses 3 life; I and seat ${3 - who} do not`, asked.some(q => q.what === 'target_player') && g[who].you.hand.length === hand[who] + 3 && g[who].you.life === life[who] - 3 && me.you.life === life[0] && me.you.hand.length === hand[0] - 1 && other.you.life === life[3 - who] && other.you.hand.length === hand[3 - who], g.map(x => [x.you.hand.length, x.you.life]));
}

// ── Vraska, Betrayal's Sting ──
console.log("Vraska, Betrayal's Sting: −9 tops a target player up to nine poison counters; −2 turns a creature into a Treasure");
const vraska = (me, put, loy) => { const o = put(me, "Vraska, Betrayal's Sting"); o.counters = Object.assign({}, o.counters, { loyalty: 9 }); const rec = o.def.loyaltyAbilities.find(r => r.loyalty === loy); return { o, rec }; };
for (const seat of [0, 1, 2]) for (const had of [0, 3, 9]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ["Vraska, Betrayal's Sting"]), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  op.you.poison = had; op2.you.poison = 2; for (const x of g) x.you.life = x === op ? 5 : 40;   // (the AI targets the lowest life opponent)
  const { o, rec } = vraska(me, put, -9); me.activateLoyalty(o, rec); settle();
  check(`seat ${seat}, op had ${had} poison: op now has ${Math.max(had, 9)}; op2 keeps 2; I get none; no gap`, op.you.poison === Math.max(had, 9) && op2.you.poison === 2 && !(me.you.poison || 0) && !gaps(me, "Vraska, Betrayal's Sting").length, { op: op.you.poison, op2: op2.you.poison, me: me.you.poison, gaps: gaps(me, "Vraska, Betrayal's Sting") });
}
for (const who of [1, 2]) { // the person targets a player: that one is topped up, the other not
  const { g, settle, put, asked } = pod([0, 1, 2].map(() => ["Vraska, Betrayal's Sting"]), { active: 0, human: { target_player: h => ({ opp: h.opps.find(o => o.game === g[who]) }) } });
  const me = g[0]; g[1].you.poison = 4; g[2].you.poison = 1;
  const { o, rec } = vraska(me, put, -9); me.activateLoyalty(o, rec); settle();
  check(`person's seat targets seat ${who}: seat ${who} has 9 poison, the other keeps its own`, asked.some(q => q.what === 'target_player') && g[who].you.poison === 9 && g[3 - who].you.poison === (who === 1 ? 1 : 4), g.map(x => x.you.poison));
}
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([0, 1, 2].map(() => ["Vraska, Betrayal's Sting", 'Craw Wurm']), { active: seat });
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const wurm = put(op, 'Craw Wurm'), mine = put(op2, 'Craw Wurm');
  const { o, rec } = vraska(me, put, -2); me.activateLoyalty(o, rec); settle();
  const hit = [wurm, mine].find(x => !x.home.isCreature(x)), other = hit === wurm ? mine : wurm;
  const c = hit && hit.home.chars(hit);
  check(`seat ${seat}: −2 on an opponent's Craw Wurm: it is an artifact — Treasure, no longer a creature, no other abilities; its controller keeps it; the other Wurm untouched`, !!hit && hit.zone === 'battlefield' && !hit.home.isCreature(hit) && hit.def.types.has('artifact') && hit.def.subLc.includes('treasure') && other.home.isCreature(other) && hit.home !== me, hit && [hit.def.name, [...hit.def.types], hit.def.subLc]);
  check(`seat ${seat}: the Treasure has "{T}, Sacrifice this artifact: Add one mana of any color" (a one-shot mana source of any colour)`, !!(hit && hit.def.tokenMana && hit.def.tokenMana.oneShot && hit.def.tokenMana.units == null), hit && hit.def.tokenMana);
  { // its controller pays for Lightning Bolt with it (no other mana): the Treasure is sacrificed (Craw Wurm to its owner's graveyard)
    const h = hit && hit.home; const bolt = h && put(h, 'Lightning Bolt', 'hand'); h.you.pool.length = 0;
    const was = h && h.table.active; if (h) h.table.active = h; const info = h && h.castable(bolt, 'hand'); if (info) h.cast(bolt, info); if (h) h.table.active = was; settle();
    check(`seat ${seat}: its controller casts Lightning Bolt with the Treasure's mana; the Treasure (Craw Wurm) is sacrificed to its graveyard`, !!info && bolt.zone === 'graveyard' && hit.zone === 'graveyard', [!!info, bolt && bolt.zone, hit && hit.zone]);
  }
  check(`seat ${seat}: no gap`, !gaps(me, "Vraska, Betrayal's Sting").length, gaps(me, "Vraska, Betrayal's Sting"));
}

// ── Talion, the Kindly Lord ──
console.log('Talion, the Kindly Lord: a number chosen as it enters; an opponent casting a spell with that mana value, power or toughness loses 2 life and Talion\'s controller draws');
const castBy = (P, h, name, n) => { const o = P.put(h, name, 'hand'); pool(h, n); const was = P.t.active; P.t.active = h; const info = h.castable(o, 'hand'); if (info) h.cast(o, info); h.you.pool.length = 0; P.t.active = was; P.settle(); return !!info; };
for (const seat of [0, 1, 2]) {
  const P = pod([0, 1, 2].map(() => ['Talion, the Kindly Lord', 'Hill Giant', 'Divination', 'Lightning Bolt']), { active: seat });
  const { g, put } = P, me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const tal = put(me, 'Talion, the Kindly Lord');
  check(`seat ${seat}: Talion entered with a number between 1 and 10 chosen by its controller; no gap`, tal.chosenNumber >= 1 && tal.chosenNumber <= 10 && !gaps(me, 'Talion, the Kindly Lord').length, [tal.chosenNumber, gaps(me, 'Talion, the Kindly Lord')]);
  tal.chosenNumber = 3;
  const snap = () => g.map(x => [x.you.life, x.you.hand.length]);
  let b = snap(); castBy(P, op, 'Hill Giant', 4);   // mana value 4, power 3: the power matches
  let a = snap();
  check(`seat ${seat}, number 3: op casts Hill Giant (mana value 4, 3/3): op loses 2 life, I draw a card; op2 untouched`, a[g.indexOf(op)][0] === b[g.indexOf(op)][0] - 2 && a[seat][1] === b[seat][1] + 1 && a[seat][0] === b[seat][0] && a[g.indexOf(op2)].join() === b[g.indexOf(op2)].join(), { b, a });
  b = snap(); castBy(P, op2, 'Divination', 3);      // mana value 3
  a = snap();
  check(`seat ${seat}, number 3: op2 casts Divination (mana value 3): op2 loses 2 life, I draw; op untouched`, a[g.indexOf(op2)][0] === b[g.indexOf(op2)][0] - 2 && a[seat][1] === b[seat][1] + 1 && a[g.indexOf(op)].join() === b[g.indexOf(op)].join(), { b, a });
  b = snap(); castBy(P, op, 'Lightning Bolt', 1);   // mana value 1: no match
  a = snap();
  check(`seat ${seat}, number 3: op casts Lightning Bolt (mana value 1): nothing; my life and hand unchanged`, a[g.indexOf(op)][0] === b[g.indexOf(op)][0] && a[seat].join() === b[seat].join(), { b, a });
  b = snap(); castBy(P, me, 'Divination', 3);       // my own spell: "an opponent casts"
  a = snap();
  check(`seat ${seat}, number 3: my own Divination (mana value 3) does not trigger (I draw only Divination's two, lose no life)`, a[seat][0] === b[seat][0] && a[seat][1] === b[seat][1] + 2, { b, a });
  check(`seat ${seat}: no gap`, g.every(x => !gaps(x, 'Talion, the Kindly Lord').length));
}
for (const n of [4, 2]) { // the person's Talion: asked for the number; op's Hill Giant (mana value 4, 3/3) matches 4, not 2
  const P = pod([['Talion, the Kindly Lord'], ['Hill Giant'], []], { active: 0, human: { chosen_number: n } });
  const { g, put, asked } = P, me = g[0], op = g[1];
  const tal = put(me, 'Talion, the Kindly Lord');
  const b = g.map(x => [x.you.life, x.you.hand.length]); castBy(P, op, 'Hill Giant', 4); const a = g.map(x => [x.you.life, x.you.hand.length]);
  const hit = n === 4;
  check(`person's seat: asked "choose a number between 1 and 10", answered ${n}; op's Hill Giant ${hit ? 'triggers (op loses 2, I draw)' : 'does not trigger'}`, asked.some(q => q.what === 'chosen_number' && q.min === 1 && q.max === 10) && tal.chosenNumber === n && (hit ? a[1][0] === b[1][0] - 2 && a[0][1] === b[0][1] + 1 : a[1][0] === b[1][0] && a[0][1] === b[0][1]), { asked: asked.map(q => q.what), n: tal.chosenNumber, b, a });
}

// ── Palantír of Orthanc ──
console.log('Palantír of Orthanc: end step: an influence counter, scry 2; target opponent may have you draw; if not, you mill X (X influence counters) and that player loses life equal to their total mana value');
const endStep = (P, h) => { const was = P.t.active; P.t.active = h; h.emit('end_step', {}); P.settle(); P.t.active = was; };
const PAL = 'Palantír of Orthanc';
for (const seat of [0, 1, 2]) for (const lets of [true, false]) {
  const P = pod([0, 1, 2].map(() => [PAL, 'Hill Giant', 'Craw Wurm', 'Divination']), { active: seat });
  const { g, put, top } = P, me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  op.you.life = 20;   // (the AI targets the opponent with the least life)
  for (const x of [op, op2]) x.pilot.letOppDraw = () => lets;
  const pal = put(me, PAL); pal.counters = Object.assign({}, pal.counters, { influence: 1 });
  me.pilot.chooseScry = null;
  // after scry 2 (the AI may reorder), my top cards: whatever they are, the milled ones are counted by their mana value
  const s0 = g.map(x => [x.you.life, x.you.hand.length, x.you.graveyard.length, x.you.library.length]);
  endStep(P, me);
  const milled = me.you.graveyard.slice(s0[seat][2]);
  const mv = milled.reduce((a, o) => a + (o.def.mv || 0), 0);
  check(`seat ${seat}, op ${lets ? 'lets me draw' : 'refuses'}: Palantír has 2 influence counters`, (pal.counters.influence || 0) === 2, pal.counters);
  if (lets) check(`seat ${seat}: op let me draw: I drew one card, milled nothing; op and op2 lose no life`, me.you.hand.length === s0[seat][1] + 1 && milled.length === 0 && op.you.life === 20 && op2.you.life === s0[g.indexOf(op2)][0], { hand: me.you.hand.length, milled: milled.length, op: op.you.life });
  else check(`seat ${seat}: op refused: I drew nothing, milled 2 (the influence counters); op (the target) lost their total mana value (${mv}); op2 and I lose no life`, me.you.hand.length === s0[seat][1] && milled.length === 2 && op.you.life === 20 - mv && op2.you.life === s0[g.indexOf(op2)][0] && me.you.life === s0[seat][0], { hand: me.you.hand.length, milled: milled.map(o => o.def.name), op: op.you.life, op2: op2.you.life });
  check(`seat ${seat}: no gap`, !gaps(me, PAL).length, gaps(me, PAL));
}
{ // milled cards with a known mana value: my library topped with Hill Giant (4) and Craw Wurm (6) after a scry that keeps them
  const P = pod([[PAL, 'Hill Giant', 'Craw Wurm'], [], []], { active: 0 });
  const { g, put, top } = P, me = g[0], op = g[1], op2 = g[2];
  op.you.life = 20; op.pilot.letOppDraw = () => false; op2.pilot.letOppDraw = () => false;
  const pal = put(me, PAL); pal.counters = Object.assign({}, pal.counters, { influence: 1 });
  top(me, 'Craw Wurm'); top(me, 'Hill Giant'); me.pilot.chooseScry = (h, cards) => ({ top: cards.slice(), bottom: [] });
  endStep(P, me);
  const milled = me.you.graveyard.map(o => o.def.name);
  check(`op refuses with Hill Giant and Craw Wurm on my top: both milled, op loses 10`, milled.includes('Hill Giant') && milled.includes('Craw Wurm') && op.you.life === 10, { milled, op: op.you.life });
}
for (const yes of [true, false]) { // the person is the targeted opponent (the AI's only opponent here): asked whether to let Palantír's controller draw
  const P = pod([[], [PAL]], { active: 1, human: { may_draw: yes } });
  const { g, put, asked } = P, me = g[0], ai = g[1], op2 = { you: { life: 40 } };
  me.you.life = 20;
  const pal = put(ai, PAL); pal.counters = Object.assign({}, pal.counters, { influence: 2 });
  P.top(ai, 'Hill Giant'); ai.pilot.chooseScry = (h, cards) => ({ top: cards.slice(), bottom: [] });   // (a milled Hill Giant: 4 life)
  const h0 = ai.you.hand.length, gy0 = ai.you.graveyard.length;
  endStep(P, ai);
  const milled = ai.you.graveyard.slice(gy0), mv = milled.reduce((a, o) => a + (o.def.mv || 0), 0);
  check(`the person is the target and answers ${yes ? 'yes' : 'no'}: asked "have ... draw a card?"; ${yes ? 'the AI drew one, I lost nothing' : 'the AI milled 3 and I lost their total mana value'}`, asked.some(q => q.what === 'may_draw') && (yes ? ai.you.hand.length === h0 + 1 && milled.length === 0 && me.you.life === 20 : ai.you.hand.length === h0 && milled.length === 3 && me.you.life === 20 - mv && mv >= 4) && op2.you.life === 40, { asked: asked.map(q => q.what), hand: ai.you.hand.length - h0, milled: milled.length, me: me.you.life });
}

// ── Coveted Jewel ──
console.log('Coveted Jewel: when creatures an opponent controls attack you and are not blocked, that player draws three and gains control of it; untap it');
// one combat: the attackers attack that seat; blocks: Map attacker -> [blockers]
const fight = (P, ag, atks, dg, blocks) => {
  const p = ag.opps.find(q => q.game === dg);
  for (const y of P.t.games) y.pilot.chooseBlocks = () => new Map(blocks || []);
  let once = true;
  ag.pilot.chooseAttackers = h => { if (!once) return []; once = false; h.attackPlan = new Map(atks.map(o => [o, p])); return atks.slice(); };
  ag.pilot.chooseDefender = (h, o) => h.attackPlan && h.attackPlan.get(o);
  for (const o of atks) { o.sick = false; o.tapped = false; }
  const was = P.t.active; P.t.active = ag; ag.extraCombats = 0; ag.phase = 'combat'; ag.combatPhase(0); P.settle(); ag.phase = 'main1'; P.t.active = was;
};
const jewelOf = g => { for (const h of g) { const o = h.bf.find(x => x.def.name === 'Coveted Jewel'); if (o) return { o, h }; } return {}; };   // (a change of control: Game#takeControl's object on the new side)
for (const seat of [0, 1, 2]) {
  const P = pod([0, 1, 2].map(() => ['Coveted Jewel', 'Raging Goblin', 'Hill Giant', 'Grizzly Bears']), { active: seat });
  const { g, put } = P, me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const jw = put(me, 'Coveted Jewel'); jw.tapped = true; me.dirty();
  const gob = put(op, 'Raging Goblin'), giant = put(op, 'Hill Giant');
  const h0 = g.map(x => x.you.hand.length);
  fight(P, op, [gob, giant], me, []);
  let J = jewelOf(g);
  check(`seat ${seat}: op's two attackers attack me unblocked: the trigger once; op draws three (not six), gains control of the Jewel, and it is untapped`, op.you.hand.length === h0[g.indexOf(op)] + 3 && J.h === op && !J.o.tapped, { hand: op.you.hand.length - h0[g.indexOf(op)], ctl: J.h && J.h.name, tapped: J.o && J.o.tapped });
  check(`seat ${seat}: I and op2 draw nothing`, me.you.hand.length === h0[seat] && op2.you.hand.length === h0[g.indexOf(op2)], g.map(x => x.you.hand.length));
  check(`seat ${seat}: no gap`, g.every(x => !gaps(x, 'Coveted Jewel').length), g.map(x => gaps(x, 'Coveted Jewel')));
  // now op controls it: op2 attacks op unblocked with Hill Giant: op2 takes it
  const g2 = put(op2, 'Hill Giant'); const h1 = op2.you.hand.length;
  fight(P, op2, [g2], op, []);
  J = jewelOf(g);
  check(`seat ${seat}: then op2 attacks op (the Jewel's new controller) unblocked: op2 draws three and gains control`, J.h === op2 && op2.you.hand.length === h1 + 3, { ctl: J.h && J.h.name, hand: op2.you.hand.length - h1 });
  // and me (its owner) gets it back the same way: I attack op2 unblocked
  const g3 = put(me, 'Hill Giant'); const h2 = me.you.hand.length;
  fight(P, me, [g3], op2, []);
  J = jewelOf(g);
  check(`seat ${seat}: then I attack op2 unblocked: I draw three and control it again`, J.h === me && me.you.hand.length === h2 + 3, { ctl: J.h && J.h.name, hand: me.you.hand.length - h2 });
}
for (const seat of [0, 1, 2]) { // blocked, or attacking someone else: nothing
  const P = pod([0, 1, 2].map(() => ['Coveted Jewel', 'Raging Goblin', 'Hill Giant', 'Craw Wurm']), { active: seat });
  const { g, put } = P, me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const jw = put(me, 'Coveted Jewel');
  const gob = put(op, 'Raging Goblin'), wall = put(me, 'Craw Wurm');
  const h0 = op.you.hand.length;
  fight(P, op, [gob], me, [[gob, [wall]]]);
  check(`seat ${seat}: op's only attacker blocked: no trigger; I keep the Jewel`, jewelOf(g).h === me && op.you.hand.length === h0, { ctl: jw.home && jw.home.name, hand: op.you.hand.length - h0 });
  const giant = put(op, 'Hill Giant'); const h1 = op.you.hand.length;
  fight(P, op, [giant], op2, []);
  check(`seat ${seat}: op attacks op2 (not me) unblocked: no trigger; I keep the Jewel`, jewelOf(g).h === me && op.you.hand.length === h1, { ctl: jw.home && jw.home.name });
}

// ── Kozilek, the Broken Reality ──
console.log('Kozilek, the Broken Reality: on cast, up to two target players each manifest two cards from their hands; its caster draws one for each');
const KOZ = 'Kozilek, the Broken Reality';
const castKoz = (P, me) => { const o = P.put(me, KOZ, 'hand'); me.you.pool.length = 0; for (let i = 0; i < 9; i++) me.you.pool.push('WUBRG'); const was = P.t.active; P.t.active = me; const info = me.castable(o, 'hand'); if (info) me.cast(o, info); me.you.pool.length = 0; P.t.active = was; P.settle(); return { o, info }; };
const faceDown = h => h.bf.filter(o => o.faceDown);
for (const seat of [0, 1, 2]) { // the AI targets only itself
  const P = pod([0, 1, 2].map(() => [KOZ, 'Hill Giant', 'Divination']), { active: seat });
  const { g } = P, me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  P.put(me, 'Hill Giant', 'hand'); P.put(me, 'Divination', 'hand');
  const h0 = g.map(x => x.you.hand.length);
  const { o, info } = castKoz(P, me);
  check(`seat ${seat}: Kozilek cast; I manifest two cards from my hand (face-down 2/2s, +3/+2 from Kozilek: 5/4) and draw two`, !!info && faceDown(me).length === 2 && me.you.hand.length === h0[seat] - 2 + 2 && faceDown(me).every(x => me.chars(x).power === 5 && me.chars(x).toughness === 4), { info: !!info, fd: faceDown(me).length, hand: me.you.hand.length - h0[seat], pt: faceDown(me).map(x => me.chars(x).power + '/' + me.chars(x).toughness) });
  check(`seat ${seat}: op and op2 untouched; no gap`, !faceDown(op).length && !faceDown(op2).length && op.you.hand.length === h0[g.indexOf(op)] && !gaps(me, KOZ).length, gaps(me, KOZ));
}
{ // the person targets themself and op: each manifests two from their own hand (op's face-down 2/2s get no bonus); I draw four
  const P = pod([[KOZ, 'Hill Giant', 'Divination'], ['Hill Giant', 'Divination', 'Craw Wurm'], []], { active: 0, human: { targets: ['player:0', 'player:1'] } });
  const { g, asked } = P, me = g[0], op = g[1], op2 = g[2];
  P.put(me, 'Hill Giant', 'hand'); P.put(me, 'Divination', 'hand'); P.put(op, 'Hill Giant', 'hand'); P.put(op, 'Divination', 'hand');
  const h0 = g.map(x => x.you.hand.length);
  castKoz(P, me);
  check('the person is asked for the target players and picks themself and op: two face-down 2/2s each under their own control; I draw four; op2 untouched; op\'s are 2/2', asked.some(q => q.what === 'targets') && faceDown(me).length === 2 && faceDown(op).length === 2 && !faceDown(op2).length && me.you.hand.length === h0[0] - 2 + 4 && op.you.hand.length === h0[1] - 2 && faceDown(op).every(x => op.chars(x).power === 2), { me: faceDown(me).length, op: faceDown(op).length, hand: me.you.hand.length - h0[0], asked: asked.map(q => q.what), koz: (me.bf.concat(me.you.hand).find(x => x.def.name === KOZ) || {}).zone });
}

// ── Rain of Riches ──
console.log('Rain of Riches: two Treasures; the first spell each turn paid with Treasure mana has cascade');
for (const seat of [0, 1, 2]) for (const first of ['treasure', 'pool']) {
  const P = pod([0, 1, 2].map(() => ['Rain of Riches', 'Divination', 'Hill Giant', 'Raging Goblin', 'Ornithopter']), { active: seat });
  const { g, put, top } = P, me = g[seat];
  put(me, 'Rain of Riches');
  const trs = me.bf.filter(o => (o.def.subLc || []).includes('treasure'));
  const gob = top(me, 'Raging Goblin');
  const cast = (name, pool) => { const o = put(me, name, 'hand'); me.you.pool.length = 0; for (let i = 0; i < pool; i++) me.you.pool.push('WUBRG'); const was = P.t.active; P.t.active = me; const info = me.castable(o, 'hand'); if (info) me.cast(o, info); me.you.pool.length = 0; P.t.active = was; P.settle(); return !!info; };
  check(`seat ${seat}: Rain of Riches made two Treasures`, trs.length === 2, trs.length);
  if (first === 'pool') {
    cast('Ornithopter', 0);   // mana value 0: no Treasure spent
    check(`seat ${seat}: Ornithopter (no Treasure mana): no cascade, Raging Goblin still on top`, me.you.library[0] === gob);
  }
  cast('Divination', 1);   // {2}{U}: one from the pool, two from the Treasures
  check(`seat ${seat} (${first} first): Divination paid with Treasure mana cascades: Raging Goblin cast free onto my battlefield`, gob.zone === 'battlefield' && me.bf.includes(gob), gob.zone);
  const g2 = top(me, 'Hill Giant');   // (mana value 4: Divination 2 would not hit it anyway; the next Treasure spell)
  check(`seat ${seat}: no gap`, !gaps(me, 'Rain of Riches').length, gaps(me, 'Rain of Riches'));
}
{ // a second Treasure-paid spell the same turn: no cascade
  const P = pod([['Rain of Riches', 'Divination', 'Raging Goblin', 'Lightning Bolt'], [], []], { active: 0 });
  const { g, put, top } = P, me = g[0];
  put(me, 'Rain of Riches'); put(me, 'Rain of Riches'.length ? 'Divination' : '', 'hand');
  const o1 = put(me, 'Lightning Bolt', 'hand'); me.you.pool.length = 0; let info = me.castable(o1, 'hand'); P.t.active = me; if (info) me.cast(o1, info); P.settle();
  const gob = top(me, 'Raging Goblin');
  const o2 = me.you.hand.find(x => x.def.name === 'Divination'); me.you.pool.length = 0; me.you.pool.push('WUBRG', 'WUBRG'); info = me.castable(o2, 'hand'); if (info) me.cast(o2, info); me.you.pool.length = 0; P.settle();
  check('Lightning Bolt paid with a Treasure first (cascade, nothing cheaper hit or not), then Divination paid with the other Treasure: no second cascade (Raging Goblin not cast: drawn by Divination)', !!info && gob.zone !== 'battlefield', [!!info, gob.zone]);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
