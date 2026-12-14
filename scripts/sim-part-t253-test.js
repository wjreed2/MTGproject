#!/usr/bin/env node
'use strict';
// T253 (ported from T157 6b2c529e, held with t163): mana-payment shapes several cards share, each a general rule (rows at three
// seats: me, op, op2; the seat paying uses its own permanents, the other seats' copies are untouched).
//  2. "Spend this mana only to cast kicked spells" (Elfhame Druid, Throne of Makindi, Volshe Tideturner): the spell is kicked
//     only once cast, so the plan's kick count (obj.planKicks) decides; never for the spell unkicked.
//  3. "Spend this mana only to turn permanents face up / pay a morph cost / pay a mana cost to turn a manifested creature face
//     up / cast face-down spells / unlock a door" (Overgrown Zealot, Creeping Peeper, Tin Street Gossip, Qarsi Deceiver).
//  5. trigger:dies / put into a graveyard with two alternatives joined by "or", each with its own controller and qualifiers
//     (read/trigger_leave.js readOr, rd.anyOf): Death Tyrant, One with the Kami, Dreadhound, Long Feng, Ultron the Annihilator,
//     Ultron's Auxiliary.
//  4. Game#pay uses the restricted-mana ability the plan counted (Throne's charge counter is removed), not the free one.
// Rows: scripts/fixtures/parts/t253-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { parseCost } = require('../engine2/sim/mana');
const L = require('./playtest-card-lock.js');
const { Game } = require('../engine2/sim/game');
const TL = require('../engine2/sim/read/trigger_leave');
const FX = require('./fixtures/parts/t253-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const row = name => { const c = FX.find(x => x.name === name); if (!c) throw new Error('not in the fixtures: ' + name); return c; };
const BASE = ['Grizzly Bears', 'Raging Goblin', 'Wind Drake', 'Ornithopter', 'Lightning Bolt', 'Hill Giant', 'Kavu Titan', 'Llanowar Elves', 'Exalted Angel', 'Bottomless Pool // Locker Room'];
const deckOf = names => ({ name: 'T', commander: 'Grizzly Bears', cards: [...new Set([...BASE, ...names])].map(n => Object.assign({}, row(n), { qty: 1 })).concat(['Forest', 'Plains', 'Island', 'Swamp', 'Mountain'].map(n => Object.assign({}, row(n), { qty: 8 }))) });
function pod(names) {
  const seats = [0, 1, 2].map(i => ({ deck: sim.loadDeck(deckOf(names)), name: 'P' + (i + 1), pilot: sim.makePilot({ interaction: 'fire' }) }));
  const t = new Table(seats, { rng: sim.mulberry32(5), trace: true });
  for (const x of t.games) { x.turn = 1; x.turnSeq = 1; x.turnKey = 'y1'; x.phase = 'main1'; }
  t.active = t.games[0];
  const put = (g, name) => { const ob = ['library', 'hand', 'command', 'graveyard'].map(z => g.you[z].find(x => x.def.name === name)).find(Boolean); if (!ob) throw new Error('not in deck: ' + name); g.move(ob, 'battlefield'); ob.sick = false; g.flush(); return ob; };
  const hand = (g, name) => { const ob = g.you.library.find(x => x.def.name === name); g.move(ob, 'hand'); return ob; };
  return { t, g: t.games, put, hand };
}
// the same board at every seat; returns the seat's own objects and every other seat's
function board(P, seat, names) {
  const mine = names.map(n => P.put(P.g[seat], n));
  const others = P.g.filter((x, i) => i !== seat).map(x => names.map(n => P.put(x, n))).flat();
  return { mine, others, g: P.g[seat] };
}
const untouched = os => os.every(o => o.zone === 'battlefield' && !o.tapped);

// 2. kicked-only mana
const kickRows = [
  // [card, lands, setup]
  ['Elfhame Druid', ['Forest', 'Forest', 'Forest'], null],
  ['Throne of Makindi', ['Forest', 'Forest', 'Forest'], (g, o) => g.addCounter(o, 'charge', 1)],
  ['Volshe Tideturner', ['Forest', 'Forest', 'Forest', 'Forest'], null],
];
for (const [card, lands, setup] of kickRows) {
  console.log(`${card}: mana only for kicked spells pays a kicked Kavu Titan`);
  const d = sim.loadDeck(deckOf([card])).unique.find(x => x.name === card);
  check(`${card}: no words:add_mana gap`, !L.partsOf(d).has('words:add_mana'), L.useGaps(d));
  for (const seat of [0, 1, 2]) {
    const P = pod([card]); const B = board(P, seat, [card, ...lands]); const src = B.mine[0];
    for (const x of P.g) if (setup) setup(x, x.bf.find(o => o.def.name === card));
    const kt = P.hand(B.g, 'Kavu Titan');
    const info = B.g.castable(kt, 'hand');
    check(`seat ${seat}: Kavu Titan is cast kicked`, !!info && info.kicks === 1, info && info.kicks);
    if (info) B.g.cast(kt, info);
    check(`seat ${seat}: it resolved kicked (two +1/+1 counters... kicked 1) and ${card} paid`, kt.kicked === 1 && src.tapped);
    if (card === 'Throne of Makindi') check(`seat ${seat}: its charge counter was removed (the ability the plan counted)`, !(src.counters && src.counters.charge));
    check(`seat ${seat}: the other seats untouched`, untouched(B.others));
  }
}
// never for the spell unkicked: Volshe's {U} + one Forest cannot cast Kavu Titan ({1}{G}) unkicked
for (const seat of [0, 1, 2]) {
  const P = pod(['Volshe Tideturner']); const B = board(P, seat, ['Volshe Tideturner', 'Forest']);
  const kt = P.hand(B.g, 'Kavu Titan');
  check(`seat ${seat}: Volshe's mana does not pay an unkicked Kavu Titan`, !B.g.castable(kt, 'hand'));
  // ...but pays an instant (Lightning Bolt with a Mountain? Volshe's {U} is generic only: Bolt is {R}, so a Wind Drake is not, Bolt via Mountain)
}
{ const P = pod(['Elfhame Druid']); const B = board(P, 1, ['Elfhame Druid']); const le = P.hand(B.g, 'Llanowar Elves');
  const info = B.g.castable(le, 'hand'); check('op: Elfhame Druid\'s plain {G} still casts Llanowar Elves', !!info); }
{ const P = pod(['Throne of Makindi']); const B = board(P, 2, ['Throne of Makindi', 'Forest']); B.g.addCounter(B.mine[0], 'charge', 1);
  const kt = P.hand(B.g, 'Kavu Titan'); const info = B.g.castable(kt, 'hand');
  check('op2: Throne + Forest cast Kavu Titan unkicked with its {C}, the counter kept', !!info && info.kicks === 0 && (B.g.cast(kt, info), B.mine[0].counters.charge === 1)); }

// 3. face-up / face-down / unlock mana
console.log('face-up mana');
for (const seat of [0, 1, 2]) {
  // Overgrown Zealot: two of one colour, only to turn permanents face up: Exalted Angel's morph {2}{W}{W} with two Plains
  { const P = pod(['Overgrown Zealot']); const B = board(P, seat, ['Overgrown Zealot', 'Plains', 'Plains']);
    const ea = P.hand(B.g, 'Exalted Angel'); B.g.putFaceDown(ea, 'morph'); B.g.move(ea, 'battlefield'); ea.sick = false; B.g.dirty();
    if (ea.zone !== 'battlefield' || !ea.faceDown) { const fi = B.g.castable(ea, 'facedown'); }
    const opts = B.g.faceUpOptions();
    check(`seat ${seat}: Overgrown Zealot pays Exalted Angel's morph cost with two Plains`, opts.length === 1 && opts[0].kind === 'morph', opts.map(o => o.kind));
    if (opts.length) B.g.payFaceUp(opts[0]);
    check(`seat ${seat}: Exalted Angel is face up, Zealot and both Plains tapped`, !ea.faceDown && B.mine.every(o => o.tapped));
    check(`seat ${seat}: the other seats untouched`, untouched(B.others));
    const Q = pod(['Overgrown Zealot']); const C = board(Q, seat, ['Overgrown Zealot', 'Mountain', 'Mountain']); const hg = Q.hand(C.g, 'Hill Giant');
    check(`seat ${seat}: Zealot's face-up mana does not cast Hill Giant (3 mana only)`, !C.g.castable(hg, 'hand')); }
  // Creeping Peeper: {U} to turn a permanent face up or unlock a door, not for Hill Giant
  { const P = pod(['Creeping Peeper']); const B = board(P, seat, ['Creeping Peeper', 'Plains', 'Plains', 'Plains']);
    const ea = P.hand(B.g, 'Exalted Angel'); B.g.putFaceDown(ea, 'morph'); B.g.move(ea, 'battlefield'); ea.sick = false; B.g.dirty();
    const opts = B.g.faceUpOptions();
    check(`seat ${seat}: Creeping Peeper + three Plains turn Exalted Angel face up`, opts.length === 1 && opts[0].plan.tap.length === 4, opts.map(o => o.plan.tap));
    const Q = pod(['Creeping Peeper']); const C = board(Q, seat, ['Creeping Peeper', 'Island', 'Island', 'Island', 'Island', 'Bottomless Pool // Locker Room']);
    const un = C.g.unlockOptions();
    check(`seat ${seat}: Creeping Peeper + four Islands unlock Locker Room ({4}{U})`, un.length === 1 && un[0].plan.tap.length === 5, un.map(u => u.locked.name));
    if (un.length) C.g.unlock(un[0]);
    check(`seat ${seat}: Locker Room unlocked at that seat only`, C.mine[5].unlocked === true && C.others.filter(o => o.def.isRoom || o.frontDef).every(o => !o.unlocked));
    const R = pod(['Creeping Peeper']); const D = board(R, seat, ['Creeping Peeper', 'Mountain', 'Mountain', 'Mountain']); const hg = R.hand(D.g, 'Hill Giant');
    check(`seat ${seat}: Peeper's {U} does not cast Hill Giant`, !D.g.castable(hg, 'hand')); }
  // Tin Street Gossip: {R}{G} to cast face-down spells or turn creatures face up
  { const P = pod(['Tin Street Gossip']); const B = board(P, seat, ['Tin Street Gossip', 'Plains']);
    const ea = P.hand(B.g, 'Exalted Angel'); const fi = B.g.castable(ea, 'facedown');
    check(`seat ${seat}: Tin Street Gossip + a Plains cast Exalted Angel face down ({3})`, !!fi);
    if (fi) B.g.cast(ea, fi);
    check(`seat ${seat}: Exalted Angel is a face-down permanent`, ea.zone === 'battlefield' && !!ea.faceDown);
    check(`seat ${seat}: the other seats untouched`, untouched(B.others));
    const Q = pod(['Tin Street Gossip']); const C = board(Q, seat, ['Tin Street Gossip']); const le = Q.hand(C.g, 'Llanowar Elves');
    check(`seat ${seat}: Gossip's mana does not cast Llanowar Elves face up`, !C.g.castable(le, 'hand')); }
  // Qarsi Deceiver: {C} for a morph cost, a manifested creature's face-up cost, a face-down creature spell; not Hill Giant
  { const P = pod(['Qarsi Deceiver']); const B = board(P, seat, ['Qarsi Deceiver', 'Plains', 'Plains', 'Plains']);
    const ea = P.hand(B.g, 'Exalted Angel'); B.g.putFaceDown(ea, 'morph'); B.g.move(ea, 'battlefield'); ea.sick = false; B.g.dirty();
    check(`seat ${seat}: Qarsi Deceiver pays Exalted Angel's morph cost`, B.g.faceUpOptions().length === 1);
    const Q = pod(['Qarsi Deceiver']); const C = board(Q, seat, ['Qarsi Deceiver', 'Mountain', 'Mountain', 'Mountain']);
    const hg = Q.g[seat].you.library.find(o => o.def.name === 'Hill Giant'); const m = C.g.manifest(hg); if (m) m.sick = false;
    const fo = C.g.faceUpOptions();
    check(`seat ${seat}: Qarsi Deceiver + three Mountains turn a manifested Hill Giant face up`, fo.length === 1 && fo[0].kind === 'manifest', fo.map(o => o.kind));
    const R = pod(['Qarsi Deceiver']); const D = board(R, seat, ['Qarsi Deceiver', 'Mountain', 'Mountain']);
    check(`seat ${seat}: Deceiver + two Mountains cast Exalted Angel face down`, !!D.g.castable(R.hand(D.g, 'Exalted Angel'), 'facedown'));
    const S = pod(['Qarsi Deceiver']); const E = board(S, seat, ['Qarsi Deceiver', 'Mountain', 'Mountain', 'Mountain']);
    check(`seat ${seat}: Deceiver's {C} does not cast Hill Giant`, !E.g.castable(S.hand(E.g, 'Hill Giant'), 'hand')); }
}
for (const card of ['Overgrown Zealot', 'Creeping Peeper', 'Tin Street Gossip', 'Qarsi Deceiver']) {
  const d = sim.loadDeck(deckOf([card])).unique.find(x => x.name === card);
  check(`${card}: no words:add_mana gap`, !L.partsOf(d).has('words:add_mana'), L.useGaps(d));
}

// 5. "or" heads (T253)
let seen = [];
const tc0 = Game.prototype._triggerCtx;
Game.prototype._triggerCtx = function (q) { const c = tc0.call(this, q); if (c && q.rec && q.rec.a && q.rec.a.trigger) seen.push(q.src); return c; };
const fired = src => seen.filter(x => x === src).length;
const settle = t => { for (const x of t.games) x.flush(); t.settle(); if (t.run) t.run(); for (const x of t.games) x.flush(); };
const die = (g, o) => { g.destroy(o); g.flush(); };
const zombies = g => g.bf.filter(o => o.isToken && /zombie/i.test(o.def.name)).length;
for (const card of ['Death Tyrant', 'One with the Kami', 'Dreadhound', 'Long Feng, Grand Secretariat', 'Ultron the Annihilator', "Ultron's Auxiliary"]) {
  const d = sim.loadDeck(deckOf([card])).unique.find(x => x.name === card);
  check(`${card}: no words:trigger gap`, ![...L.partsOf(d)].some(p => /^words:trigger/.test(p)), [...L.partsOf(d)]);
}
{ const rd = TL.readHead('Whenever an attacking creature you control or a blocking creature an opponent controls dies, draw a card.', { name: 'X' }, 'dies');
  check('readOr: each half keeps its controller and qualifier', rd.anyOf && rd.anyOf[0].whose === 'you' && rd.anyOf[0].adj.attacking && rd.anyOf[1].whose === 'opp' && rd.anyOf[1].adj.blocking, rd);
  const r3 = TL.readHead('Whenever a creature or an artifact or a land dies, draw a card.', { name: 'X' }, 'dies');
  check('readOr: three alternatives stay unread', !!r3.unread || !r3.anyOf, r3);
  const r4 = TL.readHead('Whenever one or more creatures you control or a land you control die, draw a card.', { name: 'X' }, 'dies');
  check('readOr: a half with a batch count ("one or more") stays unread', !!r4.unread, r4); }
for (const seat of [0, 1, 2]) {
  const opp = (seat + 1) % 3, opp2 = (seat + 2) % 3;
  // Death Tyrant: my attacking creature dies -> yes; my non-attacking -> no; opponent's blocking -> yes; opponent's attacking -> no
  { const P = pod(['Death Tyrant']); const g = P.g[seat], o = P.g[opp]; const dt = P.put(g, 'Death Tyrant');
    const a = P.put(g, 'Grizzly Bears'), b = P.put(g, 'Hill Giant'), c = P.put(o, 'Grizzly Bears'), e = P.put(o, 'Hill Giant'); settle(P.t); seen = [];
    a.attacking = true; die(g, a); settle(P.t);
    check(`seat ${seat}: Death Tyrant: my attacking creature dies -> one Zombie for me`, fired(dt) === 1 && zombies(g) === 1 && zombies(o) === 0, [fired(dt), zombies(g)]);
    die(g, b); settle(P.t); check(`seat ${seat}: my creature not attacking -> nothing`, fired(dt) === 1);
    e.attacking = true; die(o, e); settle(P.t); check(`seat ${seat}: an opponent's attacking creature -> nothing`, fired(dt) === 1);
    c.blocking = true; die(o, c); settle(P.t); check(`seat ${seat}: an opponent's blocking creature dies -> a second Zombie for me`, fired(dt) === 2 && zombies(g) === 2 && zombies(o) === 0, [fired(dt), zombies(g)]);
    const f = P.put(g, 'Raging Goblin'); f.blocking = true; die(g, f); settle(P.t); check(`seat ${seat}: my own blocking creature -> nothing`, fired(dt) === 2); }
  // One with the Kami: enchanted creature (no counters) dies -> yes; another creature with a +1/+1 counter -> yes; plain other -> no;
  // an opponent's modified creature -> no
  { const P = pod(['One with the Kami']); const g = P.g[seat], o = P.g[opp]; const hg = P.put(g, 'Hill Giant');
    const ok = g.you.library.find(x => x.def.name === 'One with the Kami'); g.move(ok, 'battlefield', { attachTo: hg }); g.flush();
    const gb = P.put(g, 'Grizzly Bears'), rg = P.put(g, 'Raging Goblin'), ob = P.put(o, 'Grizzly Bears'); g.addCounter(gb, '+1/+1', 1); o.addCounter(ob, '+1/+1', 1); settle(P.t); seen = [];
    const sp = () => g.bf.filter(x => x.isToken && /spirit/i.test(x.def.name + ' ' + (x.def.subLc || []).join(' '))).length;
    die(g, rg); settle(P.t); check(`seat ${seat}: One with the Kami: an unmodified creature of mine -> nothing`, fired(ok) === 0);
    die(o, ob); settle(P.t); check(`seat ${seat}: an opponent's modified creature -> nothing`, fired(ok) === 0);
    die(g, gb); settle(P.t); check(`seat ${seat}: my creature with a +1/+1 counter dies -> three Spirits (its power)`, fired(ok) === 1 && sp() === 3, [fired(ok), sp(), [...g.skips.entries()].map(([k, v]) => k + ': ' + [...v].join('|'))]);
    die(g, hg); settle(P.t); check(`seat ${seat}: the enchanted Hill Giant dies -> three more Spirits`, fired(ok) === 2 && sp() === 6, [fired(ok), sp()]); }
  // Dreadhound: any creature dying (anyone's) and a creature card milled from any library; not a land milled
  { const P = pod(['Dreadhound']); const g = P.g[seat], o = P.g[opp], o2 = P.g[opp2]; const dh = P.put(g, 'Dreadhound');
    const x = P.put(o2, 'Grizzly Bears'); settle(P.t); seen = []; const L0 = () => [o.you.life, o2.you.life, g.you.life], l0 = L0();
    die(o2, x); settle(P.t); check(`seat ${seat}: Dreadhound: an opponent's creature dies -> each opponent loses 1`, fired(dh) === 1 && L0()[0] === l0[0] - 1 && L0()[1] === l0[1] - 1 && L0()[2] === l0[2], [fired(dh), L0()]);
    const top = o.you.library; const hg = top.find(c => c.def.name === 'Hill Giant'); top.splice(top.indexOf(hg), 1); top.unshift(hg); o.mill(1); settle(P.t);
    check(`seat ${seat}: a creature card milled from an opponent's library -> fires`, fired(dh) === 2 && L0()[0] === l0[0] - 2, [fired(dh), L0()]);
    const fo = top.find(c => c.def.isLand); top.splice(top.indexOf(fo), 1); top.unshift(fo); o.mill(1); settle(P.t);
    check(`seat ${seat}: a land milled -> nothing`, fired(dh) === 2);
    const hb = g.you.hand.concat(g.you.library).find(c => c.def.types.has('creature')); if (hb.zone !== 'hand') g.move(hb, 'hand'); g.move(hb, 'graveyard'); settle(P.t);
    check(`seat ${seat}: a creature card put into a graveyard from elsewhere (not a library) -> nothing`, fired(dh) === 2, fired(dh)); }
  // Long Feng: another creature I control or a land I control to a graveyard from the battlefield; not an opponent's
  { const P = pod(['Long Feng, Grand Secretariat']); const g = P.g[seat], o = P.g[opp]; const lf = P.put(g, 'Long Feng, Grand Secretariat');
    const gb = P.put(g, 'Grizzly Bears'), fo = P.put(g, 'Forest'), of = P.put(o, 'Forest'), ob = P.put(o, 'Grizzly Bears'); settle(P.t); seen = [];
    die(o, of); die(o, ob); settle(P.t); check(`seat ${seat}: Long Feng: an opponent's land and creature -> nothing`, fired(lf) === 0);
    die(g, fo); settle(P.t); check(`seat ${seat}: my land destroyed -> fires`, fired(lf) === 1);
    die(g, gb); settle(P.t); check(`seat ${seat}: another creature of mine dies -> fires`, fired(lf) === 2); }
  // Ultron's Auxiliary: another artifact of mine to my graveyard from the battlefield, or an artifact card into my graveyard from elsewhere
  for (const card of ["Ultron's Auxiliary", 'Ultron the Annihilator']) {
    const P = pod([card, 'Mind Stone', 'Sol Ring']); const g = P.g[seat], o = P.g[opp]; const u = P.put(g, card);
    const ms = P.put(g, 'Mind Stone'), oms = P.put(o, 'Mind Stone'); settle(P.t); seen = [];
    die(o, oms); settle(P.t); check(`seat ${seat}: ${card}: an opponent's artifact -> nothing`, fired(u) === 0);
    die(g, ms); settle(P.t); check(`seat ${seat}: my Mind Stone destroyed -> fires`, fired(u) === 1, fired(u));
    const sr = g.you.library.concat(g.you.hand).find(c => c.def.name === 'Sol Ring'); if (sr.zone !== 'hand') g.move(sr, 'hand'); g.move(sr, 'graveyard'); settle(P.t);
    check(`seat ${seat}: an artifact card put into my graveyard from my hand -> fires`, fired(u) === 2, fired(u));
    const hb = g.you.library.concat(g.you.hand).find(c => c.def.name === 'Hill Giant'); g.move(hb, 'graveyard'); settle(P.t);
    check(`seat ${seat}: a creature card -> nothing`, fired(u) === 2); }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
