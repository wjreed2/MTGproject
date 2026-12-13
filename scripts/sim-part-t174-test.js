#!/usr/bin/env node
'use strict';
// T174: unverified top-2500 cards with a mechanism of their own (continuing T171), at three seats (me, op, op2) and the
// person's seat where a choice is asked:
//   Descendants' Path: "reveal the top card of your library. If it's a creature card that shares a creature type with a
//     creature you control, you may cast it without paying its mana cost. If you don't cast it, put it on the bottom of your
//     library." (read/branch.js shares_ctype yours, read/play_from_zone.js top, read/tuck.js rest)
//   Baleful Mastery: "You may pay {1}{B} rather than pay this spell's mana cost. If the {1}{B} cost was paid, an opponent draws a
//     card." (read/cost.js otherManaAlt with no condition, live/legal.js altInfo altCost -> Game#cast obj.altPaid, read/branch.js
//     alt_paid, read/draw.js chosen_opponent: chosen as it resolves, not a target)
//   Powerbalance: "Whenever an opponent casts a spell, you may reveal the top card of your library. If you do, you may cast that
//     card without paying its mana cost if the two spells have the same mana value." (read/play_from_zone.js seen, mvEq)
// Rows: scripts/fixtures/parts/t174-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { makeHumanPilot } = require('../engine2/live/human');
const FX = require('./fixtures/parts/t174-cards.json').cards;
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

const LG = require('../engine2/live/legal');
for (const n of ["Descendants' Path", 'Baleful Mastery', 'Powerbalance']) check(`${n}: every wording read`, !partsOf(n).length, partsOf(n));

// ── Descendants' Path ──
console.log("Descendants' Path: my upkeep, reveal the top card; a creature sharing a type with a creature I control may be cast free; else it goes to the bottom");
for (const seat of [0, 1, 2]) {
  for (const [topName, shares] of [['Elvish Mystic', true], ['Craw Wurm', false], ['Lightning Bolt', false]]) {
    const { g, settle, put, top } = pod([["Descendants' Path", 'Llanowar Elves', 'Elvish Mystic'], ["Descendants' Path", 'Llanowar Elves', 'Elvish Mystic'], ["Descendants' Path", 'Llanowar Elves', 'Elvish Mystic']], { active: seat });
    const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
    put(me, "Descendants' Path"); put(me, 'Llanowar Elves'); put(op, "Descendants' Path"); put(op, 'Llanowar Elves');
    const c = top(me, topName), oc = top(op, 'Elvish Mystic'), o2c = top(op2, 'Elvish Mystic');
    const libN = me.you.library.length;
    me.emit('upkeep'); settle();
    if (shares) check(`seat ${seat} (me): ${topName} shares Elf with my Llanowar Elves -> cast for free, on my battlefield`, c.zone === 'battlefield' && me.bf.includes(c) && me.you.library.length === libN - 1, { z: c.zone });
    else check(`seat ${seat} (me): ${topName} shares no type -> not cast, put on the bottom of my library`, c.zone === 'library' && me.you.library[me.you.library.length - 1] === c && me.you.library.length === libN, { z: c.zone, bottom: me.you.library[me.you.library.length - 1].def.name });
    check(`seat ${seat} (op): op's Descendants' Path does not trigger on my upkeep; op's top card stays on top`, oc.zone === 'library' && op.you.library[0] === oc);
    check(`seat ${seat} (op2): op2's library untouched`, o2c.zone === 'library' && op2.you.library[0] === o2c);
    check(`seat ${seat}: no gap on Descendants' Path`, !gaps(me, "Descendants' Path").length, gaps(me, "Descendants' Path"));
  }
}
{
  const { g, settle, put, top } = pod([["Descendants' Path", 'Changeling Outcast'], [], []]);
  put(g[0], "Descendants' Path"); put(g[0], 'Changeling Outcast'); const c = top(g[0], 'Craw Wurm');
  g[0].emit('upkeep'); settle();
  check("Descendants' Path with a changeling I control: Craw Wurm (Wurm) shares a type -> cast free", c.zone === 'battlefield', { z: c.zone });
}
{
  const { g, settle, put, top } = pod([["Descendants' Path", 'Elvish Mystic'], [], []]);
  put(g[0], "Descendants' Path"); const c = top(g[0], 'Elvish Mystic');
  g[0].emit('upkeep'); settle();
  check("Descendants' Path with no creature I control: Elvish Mystic -> to the bottom", c.zone === 'library' && g[0].you.library[g[0].you.library.length - 1] === c, { z: c.zone });
}
for (const yes of [true, false]) {
  const { g, settle, put, top, asked } = pod([["Descendants' Path", 'Llanowar Elves', 'Elvish Mystic'], [], []], { human: { may_cast: yes } });
  put(g[0], "Descendants' Path"); put(g[0], 'Llanowar Elves'); const c = top(g[0], 'Elvish Mystic');
  g[0].emit('upkeep'); settle();
  check(`person's seat ${yes ? 'casts' : 'declines'}: asked, and Elvish Mystic ${yes ? 'is on my battlefield' : 'goes to the bottom'}`, asked.length > 0 && (yes ? c.zone === 'battlefield' : (c.zone === 'library' && g[0].you.library[g[0].you.library.length - 1] === c)), { z: c.zone, asked: asked.map(q => q.what + ':' + (q.text || q.prompt || '')).slice(0, 4) });
}

// ── Baleful Mastery ──
console.log('Baleful Mastery: exile target creature or planeswalker; cast for {1}{B} instead, an opponent (chosen, not targeted) draws a card');
for (const seat of [0, 1, 2]) {
  for (const alt of [true, false]) {
    const { g, settle, put } = pod([['Baleful Mastery'], ['Baleful Mastery'], ['Baleful Mastery']], { active: seat });
    const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
    const wurm = put(op, 'Craw Wurm'); const giant = put(op2, 'Hill Giant');
    const o = put(me, 'Baleful Mastery', 'hand');
    const hands = g.map(x => x.you.hand.length);
    me.you.pool.length = 0; for (const c of alt ? 'BB' : 'BBBB') me.you.pool.push(c);
    const info = alt ? LG.altInfo(me, o, 'alt') : me.castable(o, 'hand');
    check(`seat ${seat}: castable ${alt ? 'for {1}{B} (the alternative cost)' : 'for {3}{B}'}`, !!info && (alt ? info.cost.generic === 1 && info.cost.pips.length === 1 : info.cost.generic === 3), info && info.cost);
    if (!info) continue;
    me.pilot.chooseEnemyTargets = (gg, c) => [c.includes(wurm) ? wurm : c[0]]; me.pilot.chooseOwnTargets = (gg, c) => [c.includes(wurm) ? wurm : c[0]];
    me.pilot.chooseNamedOpp = (gg, opps) => opps.find(p => p.game === op2) || opps[0];
    me.cast(o, info); settle();
    check(`seat ${seat} (op): op's Craw Wurm exiled`, wurm.zone === 'exile', { z: wurm.zone });
    check(`seat ${seat} (op2): op2's Hill Giant stays`, giant.zone === 'battlefield');
    if (alt) check(`seat ${seat} (op2): paid {1}{B}: the opponent I chose (op2) draws a card; op and I do not`, op2.you.hand.length === hands[op2.seat] + 1 && op.you.hand.length === hands[op.seat] && me.you.hand.length === hands[me.seat] - 1, g.map((x, i) => x.you.hand.length - hands[i]));
    else check(`seat ${seat}: paid {3}{B}: nobody draws`, op2.you.hand.length === hands[op2.seat] && op.you.hand.length === hands[op.seat], g.map((x, i) => x.you.hand.length - hands[i]));
    check(`seat ${seat}: no gap on Baleful Mastery`, !gaps(me, 'Baleful Mastery').length, gaps(me, 'Baleful Mastery'));
  }
}
for (const pickSeat of [1, 2]) {
  const { g, settle, put, asked } = pod([['Baleful Mastery'], [], []], { human: { targets: ['player:' + pickSeat] } });
  const wurm = put(g[1], 'Craw Wurm'); const o = put(g[0], 'Baleful Mastery', 'hand');
  const hands = g.map(x => x.you.hand.length);
  g[0].you.pool.length = 0; g[0].you.pool.push('B', 'B');
  const info = LG.altInfo(g[0], o, 'alt');
  g[0].pilot.chooseEnemyTargets = (gg, c) => [c.includes(wurm) ? wurm : c[0]];
  g[0].cast(o, info); settle();
  check(`person's seat pays {1}{B}: asked which opponent draws, picks seat ${pickSeat}; only that seat draws`, asked.some(q => /choose an opponent/.test(q.text || '')) && g[pickSeat].you.hand.length === hands[pickSeat] + 1 && g[3 - pickSeat].you.hand.length === hands[3 - pickSeat] && wurm.zone === 'exile', { d: g.map((x, i) => x.you.hand.length - hands[i]), asked: asked.map(q => q.what + ':' + (q.text || '')) });
}
{ // the opponent who draws is chosen, not targeted: an opponent with hexproof (Leyline of Sanctity) can still be chosen
  const { g, settle, put } = pod([['Baleful Mastery'], ['Leyline of Sanctity'], []]);
  put(g[1], 'Leyline of Sanctity'); const wurm = put(g[2], 'Craw Wurm'); const o = put(g[0], 'Baleful Mastery', 'hand');
  const h1 = g[1].you.hand.length; g[0].you.pool.length = 0; g[0].you.pool.push('B', 'B');
  g[0].pilot.chooseEnemyTargets = (gg, c) => [c.includes(wurm) ? wurm : c[0]]; g[0].pilot.chooseNamedOpp = (gg, opps) => opps.find(p => p.game === g[1]);
  g[0].cast(o, LG.altInfo(g[0], o, 'alt')); settle();
  check('Baleful Mastery: an opponent with hexproof (Leyline of Sanctity) is chosen and draws: not a target', g[1].you.hand.length === h1 + 1 && wurm.zone === 'exile', { d: g[1].you.hand.length - h1 });
}

// ── Powerbalance ──
const castBy = (h, settle, put, name) => { h.you.pool.length = 0; for (let i = 0; i < 6; i++) h.you.pool.push('WUBRG'); const o = h.you.hand.find(x => x.def.name === name) || put(h, name, 'hand'); const info = h.castable(o, 'hand'); if (info) { h.cast(o, info); settle(); } h.you.pool.length = 0; return o; };
console.log('Powerbalance: an opponent casts a spell; I may reveal my top card and cast it free if the mana values match');
for (const seat of [0, 1, 2]) {
  for (const [topName, same] of [['Divination', true], ['Lightning Bolt', false]]) {
    const { g, t, settle, put, top } = pod([['Powerbalance'], ['Powerbalance'], ['Powerbalance']], { active: (seat + 1) % 3 });
    const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
    put(me, 'Powerbalance'); put(op2, 'Powerbalance');
    const c = top(me, topName), o2c = top(op2, 'Lightning Bolt'), oc = top(op, 'Divination');
    const hands = g.map(x => x.you.hand.length);
    castBy(op, settle, put, 'Divination'); settle();
    if (same) check(`seat ${seat} (me): op casts Divination (3); my revealed Divination (3) is cast free: in my graveyard, I drew 2`, c.zone === 'graveyard' && me.you.graveyard.includes(c) && me.you.hand.length === hands[me.seat] + 2, { z: c.zone, d: me.you.hand.length - hands[me.seat] });
    else check(`seat ${seat} (me): op casts Divination (3); my revealed Lightning Bolt (1) is not cast and stays on top`, c.zone === 'library' && me.you.library[0] === c);
    check(`seat ${seat} (op2): op2's Powerbalance also hears op's spell; its Lightning Bolt (1) is not cast, stays on top`, o2c.zone === 'library' && op2.you.library[0] === o2c);
    check(`seat ${seat} (op): op's own spell does not trigger anything for op; op drew 2 from Divination`, op.you.hand.length === hands[op.seat] + 2, op.you.hand.length - hands[op.seat]);
    check(`seat ${seat}: no gap on Powerbalance`, !gaps(me, 'Powerbalance').length && !gaps(op2, 'Powerbalance').length, gaps(me, 'Powerbalance'));
  }
  { // my own spell does not trigger my Powerbalance
    const { g, settle, put, top } = pod([['Powerbalance'], ['Powerbalance'], ['Powerbalance']], { active: seat });
    const me = g[seat]; put(me, 'Powerbalance'); const c = top(me, 'Lightning Bolt');
    castBy(me, settle, put, 'Raging Goblin'); settle();
    check(`seat ${seat}: my own Raging Goblin (1) does not trigger my Powerbalance: my Lightning Bolt (1) stays on top`, c.zone === 'library' && me.you.library[0] === c, { z: c.zone });
  }
}
for (const [reveal, cast] of [[true, true], [true, false], [false, false]]) {
  const { g, settle, put, top, asked } = pod([['Powerbalance'], ['Powerbalance'], []], { human: { may_cast: cast, may: reveal, reveal: reveal, yesno: reveal }, active: 1 });
  put(g[0], 'Powerbalance'); const c = top(g[0], 'Divination');
  castBy(g[1], settle, put, 'Divination'); settle();
  check(`person's seat: reveal ${reveal}, cast ${cast}: ${cast ? 'Divination cast free' : 'not cast, stays on top'}`, asked.length > 0 && (cast ? c.zone === 'graveyard' : c.zone === 'library' && g[0].you.library[0] === c), { z: c.zone, asked: asked.map(q => q.what + ':' + (q.text || '')) });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
