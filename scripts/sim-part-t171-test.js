#!/usr/bin/env node
'use strict';
// T171: unverified top-2500 cards with a mechanism of their own, at three seats (me, op, op2):
//   Necromancy: its "if you cast it any time a sorcery couldn't have been cast" branch is the flash grant's own sacrifice
//     (read/branch.js rdBy, read/grant_keyword.js sacLate) and "it becomes an Aura with …" is the attach's (read/change_type.js)
//   Arid Archway: "If another Desert was returned this way" (read/branch.js way 'returned', filter.js)
//   Mnemonic Betrayal, Glimpse the Impossible: "At the beginning of the next end step, if any of those cards remain exiled, …"
//     (read/branch.js rdRemain, effects.js runList)
//   Selfless Squire: "Whenever damage that would be dealt to you is prevented, put that many +1/+1 counters" (read/
//     trigger_state_trigger.js form 'prevented'; prevent.js apply emits damage_prevented)
//   Delay: "If the spell is countered this way, exile it with three time counters … If it doesn't have suspend, it gains
//     suspend" (read/counter_spell.js 'the spell', read/grant_ability.js card_suspend)
// Rows: scripts/fixtures/parts/t171-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const FX = require('./fixtures/parts/t171-cards.json').cards;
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
function pod(lists, active) {
  const seats = lists.map((names, i) => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[active || 0];
  const settle = () => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
  const put = (h, name, zone) => { const ob = ['library', 'hand', 'command', 'graveyard', 'exile'].map(z => h.you[z].find(x => x.def.name === name && x.zone !== (zone || 'battlefield'))).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); h.move(ob, zone || 'battlefield'); h.flush(); ob.sick = false; ob.tapped = false; return ob; };
  const cast = (h, name, aim) => { h.you.pool.length = 0; for (let i = 0; i < 10; i++) h.you.pool.push('WUBRG'); const o = h.you.hand.find(x => x.def.name === name) || put(h, name, 'hand');
    const one = c => (aim && c.includes(aim) ? [aim] : c.slice(0, 1)); h.pilot.chooseOwnTargets = (gg, c) => one(c); h.pilot.chooseEnemyTargets = (gg, c, n, why, legal) => one(legal ? legal() : c); h.pilot.chooseCreatures = (gg, c) => one(c); h.pilot.chooseGraveyardTargets = (gg, c) => one(c); h.pilot.chooseCards = (gg, c, n) => (aim && c.includes(aim) ? [aim] : c.slice(0, n || 1));
    const info = h.castable(o, 'hand'); if (info) { h.cast(o, info); settle(); } h.you.pool.length = 0; return { o, info }; };
  return { t, g: t.games, settle, put, cast };
}
const gaps = (h, n) => [...(h.skips.get(n) || [])];
const partsOf = n => { const d = sim.loadDeck(deckOf([n])).unique.find(x => x.name === n); return [...L.partsOf(d)].filter(p => /^words:/.test(p)); };

// ── reading: no words: part left ──
for (const n of ['Necromancy', 'Arid Archway', 'Mnemonic Betrayal', 'Glimpse the Impossible', 'Selfless Squire', 'Delay']) check(`${n}: every wording read`, !partsOf(n).length, partsOf(n));

// ── Necromancy ──
console.log('Necromancy: returns a creature card from any graveyard under my control, attached; leaves -> it is sacrificed; cast late -> sacrificed at cleanup');
for (const seat of [0, 1, 2]) {
  const { g, t, settle, put, cast } = pod([['Necromancy'], ['Necromancy'], ['Necromancy']], seat);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const wurm = put(op, 'Craw Wurm', 'graveyard'), giant2 = put(op2, 'Hill Giant', 'graveyard');
  const { o: nec, info } = cast(me, 'Necromancy', wurm);
  check(`seat ${seat} (me): Necromancy cast in my main phase`, !!info);
  const wOn = () => me.bf.find(o => o.def.name === 'Craw Wurm');
  check(`seat ${seat} (op): op's Craw Wurm is on my battlefield, Necromancy attached to it`, !!wOn() && !op.you.graveyard.includes(wurm) && nec.zone === 'battlefield' && nec.attachedTo === wOn(), { wurm: wurm.zone, mine: me.bf.includes(wurm), at: nec.attachedTo && nec.attachedTo.def.name });
  check(`seat ${seat} (op2): op2's Hill Giant stays in its graveyard`, giant2.zone === 'graveyard' && op2.you.graveyard.includes(giant2));
  t.cleanup(); settle();
  check(`seat ${seat}: cast in my main phase, it stays past cleanup`, nec.zone === 'battlefield' && !!wOn());
  me.move(nec, 'graveyard'); settle();
  check(`seat ${seat}: Necromancy leaves -> the Wurm is sacrificed to its owner's graveyard`, op.you.graveyard.includes(wurm) && !wOn(), { z: wurm.zone });
  check(`seat ${seat}: no gap on Necromancy`, !gaps(me, 'Necromancy').length, gaps(me, 'Necromancy'));
}
{
  const { g, t, settle, put, cast } = pod([['Necromancy'], [], []]);
  const giant = put(g[1], 'Hill Giant', 'graveyard');
  g[0].phase = 'end'; const { o: nec } = cast(g[0], 'Necromancy', giant);
  const back = g[0].bf.some(o => o.def.name === 'Hill Giant');
  t.cleanup(); settle();
  check('Necromancy cast in my end step (as though it had flash): returns op\'s Hill Giant, then at cleanup is sacrificed and the Giant with it', back && nec.zone === 'graveyard' && g[1].you.graveyard.includes(giant), { back, nec: nec.zone, giant: giant.zone });
}

// ── Arid Archway ──
console.log('Arid Archway: returns a land I control; surveil 1 only if another Desert was returned');
for (const seat of [0, 1, 2]) {
  for (const which of ['Desert', 'Forest']) {
    const { g, put } = pod([['Arid Archway', 'Desert'], ['Arid Archway', 'Desert'], ['Arid Archway', 'Desert']], seat);
    const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
    const ret = put(me, which); const opD = put(op, 'Desert'), op2D = put(op2, 'Desert');
    let surveils = 0; const em = me.emit.bind(me); me.emit = (ev, d) => { if (ev === 'scry_or_surveil' && d && d.kind === 'surveil') surveils++; return em(ev, d); };
    me.pilot.chooseBounce = (gg, c) => [c.find(o => o === ret) || c[0]];
    me.pilot.chooseOwnTargets = (gg, c) => [c.find(o => o === ret) || c[0]];
    const aa = put(me, 'Arid Archway', 'hand'); const lib0 = me.you.library.length, gy0 = me.you.graveyard.length;
    me.move(aa, 'battlefield'); for (const x of g) x.flush();
    const backHome = me.you.hand.includes(ret);
    check(`seat ${seat} (me): Archway returns my ${which} to my hand`, backHome, { z: ret.zone });
    const looked = surveils === 1;
    check(`seat ${seat} (me): ${which === 'Desert' ? 'another Desert returned -> surveil 1' : 'a Forest returned -> no surveil'}`, which === 'Desert' ? looked : surveils === 0, { surveils, lib: me.you.library.length - lib0, gy: me.you.graveyard.length - gy0 });
    check(`seat ${seat} (op/op2): their Deserts stay on the battlefield`, opD.zone === 'battlefield' && op2D.zone === 'battlefield');
    check(`seat ${seat}: no gap on Arid Archway`, !gaps(me, 'Arid Archway').length, gaps(me, 'Arid Archway'));
  }
}

// ── Mnemonic Betrayal ──
console.log('Mnemonic Betrayal: exiles every opponent\'s graveyard; I may cast spells from among them this turn; at the next end step the rest go back to their owners\' graveyards');
for (const seat of [0, 1, 2]) {
  const { g, t, settle, put, cast } = pod([['Mnemonic Betrayal'], ['Mnemonic Betrayal'], ['Mnemonic Betrayal']], seat);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const mine = put(me, 'Divination', 'graveyard'), a = put(op, 'Lightning Bolt', 'graveyard'), b = put(op, 'Craw Wurm', 'graveyard'), c = put(op2, 'Hill Giant', 'graveyard');
  const { o: mb, info } = cast(me, 'Mnemonic Betrayal');
  check(`seat ${seat} (me): cast; Mnemonic Betrayal exiles itself; my own graveyard stays`, !!info && mb.zone === 'exile' && mine.zone === 'graveyard');
  check(`seat ${seat} (op/op2): their graveyard cards are exiled`, a.zone === 'exile' && b.zone === 'exile' && c.zone === 'exile', [a.zone, b.zone, c.zone]);
  // cast op's Craw Wurm from exile (any type of mana)
  me.you.pool.length = 0; for (let i = 0; i < 7; i++) me.you.pool.push('C');
  const sb = me.you.exile.find(o => o === b || (o.stolen && o.stolen.card === b));
  const ci = sb && me.castable(sb, 'exile');
  check(`seat ${seat} (me): op's Craw Wurm may be cast from exile with colourless mana`, !!ci, { sb: !!sb, ex: me.you.exile.map(o => o.def.name) });
  if (ci) { me.cast(sb, ci); settle(); }
  const wurmOn = () => me.bf.find(o => o.def.name === 'Craw Wurm');
  check(`seat ${seat} (me): …and it is on my battlefield`, !!wurmOn(), b.zone);
  me.you.pool.length = 0;
  t.active = me; for (const x of g) x.phase = 'end';
  for (const f of me.endStep.splice(0)) f(); settle();
  check(`seat ${seat} (op): at the end step op's Lightning Bolt (still exiled) goes back to op's graveyard; the cast Wurm stays on the battlefield`, op.you.graveyard.includes(a) && !!wurmOn() && !op.you.graveyard.includes(b), { a: a.zone, b: b.zone });
  check(`seat ${seat} (op2): op2's Hill Giant back in op2's graveyard`, op2.you.graveyard.includes(c), c.zone);
  check(`seat ${seat}: Mnemonic Betrayal stays exiled`, mb.zone === 'exile');
  check(`seat ${seat}: no gap on Mnemonic Betrayal`, !gaps(me, 'Mnemonic Betrayal').length, gaps(me, 'Mnemonic Betrayal'));
}

// ── Glimpse the Impossible ──
console.log('Glimpse the Impossible: exiles my top three; I may play them this turn; at the next end step the rest go to my graveyard, one Eldrazi Spawn per card');
for (const seat of [0, 1, 2]) {
  const { g, t, settle, put, cast } = pod([['Glimpse the Impossible'], ['Glimpse the Impossible'], ['Glimpse the Impossible']], seat);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const top = me.you.library.slice(-3).concat(me.you.library.slice(0, 3));
  put(me, 'Glimpse the Impossible', 'hand'); const lib0 = me.you.library.length, opLib = op.you.library.length, op2Lib = op2.you.library.length;
  const { info } = cast(me, 'Glimpse the Impossible');
  const ex = me.you.exile.filter(o => o.def.name !== 'Glimpse the Impossible');
  check(`seat ${seat} (me): cast; three cards of my library exiled`, !!info && ex.length === 3 && me.you.library.length === lib0 - 3, { ex: ex.length, top: top.length });
  check(`seat ${seat} (op/op2): their libraries untouched`, op.you.library.length === opLib && op2.you.library.length === op2Lib);
  const land = ex.find(o => o.def.isLand);
  let played = null;
  if (land) { const pi = me.castable ? null : null; me.landsPlayed = 0; if (me.playLand && me.canPlayLand && me.canPlayLand(land, 'exile')) { me.playLand(land, 'exile'); played = land; } }
  const keep = ex.filter(o => o !== played);
  t.active = me; for (const x of g) x.phase = 'end';
  const tok0 = me.bf.filter(o => o.isToken).length;
  for (const f of me.endStep.splice(0)) f(); settle();
  const spawns = me.bf.filter(o => o.isToken && /Eldrazi Spawn/.test(o.def.name)).length - 0;
  check(`seat ${seat} (me): at the end step the cards still exiled go to my graveyard`, keep.every(o => me.you.graveyard.includes(o)), keep.map(o => o.zone));
  check(`seat ${seat} (me): one Eldrazi Spawn per card put into my graveyard (${keep.length})`, me.bf.filter(o => o.isToken).length - tok0 === keep.length && spawns === keep.length, { spawns, want: keep.length });
  check(`seat ${seat} (op/op2): no tokens for them`, !op.bf.some(o => o.isToken) && !op2.bf.some(o => o.isToken));
  check(`seat ${seat}: no gap on Glimpse the Impossible`, !gaps(me, 'Glimpse the Impossible').length, gaps(me, 'Glimpse the Impossible'));
}
{
  // a card that left exile meanwhile (cast from it) is a new object: not put into the graveyard, no Spawn for it
  const { g, t, settle, put, cast } = pod([['Glimpse the Impossible'], [], []]);
  const me = g[0];
  cast(me, 'Glimpse the Impossible');
  const ex = me.you.exile.filter(o => o.def.name !== 'Glimpse the Impossible');
  const moved = ex[0]; me.move(moved, 'hand'); me.move(moved, 'exile');
  for (const x of g) x.phase = 'end';
  for (const f of me.endStep.splice(0)) f(); settle();
  check('a card that left exile and came back is not one of "those cards": it stays exiled, two Spawns', moved.zone === 'exile' && me.bf.filter(o => o.isToken).length === 2, { z: moved.zone, n: me.bf.filter(o => o.isToken).length });
}

// ── Selfless Squire ──
console.log('Selfless Squire: enters -> all damage to me this turn is prevented; each prevention puts that many +1/+1 counters on it; damage to op / op2 or to creatures does not');
for (const seat of [0, 1, 2]) {
  const { g, settle, put } = pod([['Selfless Squire'], ['Selfless Squire'], ['Selfless Squire']], seat);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const bolt = op.you.library.find(o => o.def.name === 'Lightning Bolt'), gob = put(me, 'Raging Goblin');
  const sq = put(me, 'Selfless Squire'); settle();
  const c = () => (sq.counters && sq.counters['+1/+1']) || 0;
  const l0 = me.you.life;
  me.damageYou(3, bolt); settle();
  check(`seat ${seat} (me): 3 damage to me from op's Bolt is prevented, Squire gets 3 +1/+1 counters`, me.you.life === l0 && c() === 3, { life: me.you.life - l0, n: c() });
  me.damageYou(2, bolt); settle();
  check(`seat ${seat} (me): a second prevention adds 2 more (5)`, me.you.life === l0 && c() === 5, { n: c() });
  const o0 = op2.you.life; op2.damageYou(2, bolt); settle();
  check(`seat ${seat} (op2): damage to op2 is dealt, no counters`, op2.you.life === o0 - 2 && c() === 5, { life: op2.you.life - o0, n: c() });
  const p0 = op.you.life; op.damageYou(1, bolt); settle();
  check(`seat ${seat} (op): damage to op is dealt, no counters`, op.you.life === p0 - 1 && c() === 5);
  me.damageCreature(gob, 1, bolt); settle();
  check(`seat ${seat}: damage to my creature is not prevented, no counters`, gob.zone === 'graveyard' && c() === 5, { gob: gob.zone, n: c() });
  check(`seat ${seat}: no gap on Selfless Squire`, !gaps(me, 'Selfless Squire').length, gaps(me, 'Selfless Squire'));
}
{
  // without its shield nothing is prevented: no trigger
  const { g, settle, put } = pod([['Selfless Squire'], [], []]);
  const sq = put(g[0], 'Selfless Squire', 'hand'); g[0].move(sq, 'battlefield');
  require('../engine2/sim/prevent').clear(g[0]); for (const h of g) require('../engine2/sim/prevent').clear(h);
  const l0 = g[0].you.life; g[0].damageYou(2, g[1].you.library[0]); settle();
  check('no shield (cleared): the damage is dealt and Squire gets no counter', g[0].you.life === l0 - 2 && !((sq.counters || {})['+1/+1']), { life: g[0].you.life - l0, c: sq.counters });
}

// ── Delay ──
console.log('Delay: counters op\'s spell; it is exiled with three time counters and gains suspend (op2 and me untouched)');
for (const seat of [0, 1, 2]) {
  const { g, t, settle, put } = pod([['Delay'], ['Delay'], ['Delay']], seat);
  const me = g[seat], op = g[(seat + 1) % 3], op2 = g[(seat + 2) % 3];
  const sp = put(op, 'Divination', 'hand'), d = put(me, 'Delay', 'hand'); op.move(sp, 'stack');
  const item = { kind: 'spell', g: op, obj: sp, label: sp.def.name, ctx: {}, resolve: () => { op.move(sp, 'graveyard'); } };
  t.stack.push(item);
  me.you.pool.length = 0; for (let i = 0; i < 6; i++) me.you.pool.push('WUBRG');
  const was = t.active; t.active = me; const info = me.castable(d, 'hand');
  check(`seat ${seat} (me): Delay can be cast at op's Divination`, !!info);
  if (info) { me.cast(d, info, { aim: item }); me.you.pool.length = 0; settle(); }
  t.active = was;
  check(`seat ${seat} (op): Divination countered and exiled in op's exile with three time counters`, sp.zone === 'exile' && op.you.exile.includes(sp) && (sp.counters || {}).time === 3, { z: sp.zone, c: sp.counters });
  check(`seat ${seat} (op): …and it has suspend (Game#hasSuspend)`, op.hasSuspend(sp) && op.suspendedNow(sp));
  check(`seat ${seat} (me): Delay goes to my graveyard`, d.zone === 'graveyard' && me.you.graveyard.includes(d));
  check(`seat ${seat} (op2): op2 untouched (no exile)`, !op2.you.exile.length);
  check(`seat ${seat}: no gap on Delay`, !gaps(me, 'Delay').length, gaps(me, 'Delay'));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
