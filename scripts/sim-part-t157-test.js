#!/usr/bin/env node
'use strict';
// T157: mana-payment shapes several cards share, each a general rule (rows at three seats: me, op, op2; the seat paying uses its
// own permanents, the other seats' copies are untouched).
//  1. Ramos artifacts: "{T}: Add {R}" and "Sacrifice this artifact: Add {R}" (no {T}): one payment taps it, then sacrifices it
//     (Game#sources '<id>:sac', Game#pay uses it after the tap).
//  2. "Spend this mana only to cast kicked spells" (Elfhame Druid, Throne of Makindi, Volshe Tideturner): the spell is kicked
//     only once cast, so the plan's kick count (obj.planKicks) decides; never for the spell unkicked.
//  3. "Spend this mana only to turn permanents face up / pay a morph cost / pay a mana cost to turn a manifested creature face
//     up / cast face-down spells / unlock a door" (Overgrown Zealot, Creeping Peeper, Tin Street Gossip, Qarsi Deceiver).
//  4. Game#pay uses the restricted-mana ability the plan counted (Throne's charge counter is removed), not the free one.
// Rows: scripts/fixtures/parts/t157-cards.json.
const sim = require('../engine2/sim');
const { Table } = require('../engine2/sim/table');
const { parseCost } = require('../engine2/sim/mana');
const L = require('./playtest-card-lock.js');
const FX = require('./fixtures/parts/t157-cards.json').cards;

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

// 1. Ramos
for (const [card, c] of [['Heart of Ramos', 'R'], ['Eye of Ramos', 'U'], ['Skull of Ramos', 'B'], ['Tooth of Ramos', 'W'], ['Horn of Ramos', 'G']]) {
  console.log(`${card}: tap and sacrifice in one payment`);
  const d = sim.loadDeck(deckOf([card])).unique.find(x => x.name === card);
  check(`${card}: no words:add_mana gap`, !L.partsOf(d).has('words:add_mana'), L.useGaps(d));
  for (const seat of [0, 1, 2]) {
    const P = pod([card]); const B = board(P, seat, [card]); const [src] = B.mine;
    const plan = B.g.planPay(parseCost(`{${c}}{${c}}`), null);
    check(`seat ${seat}: {${c}}{${c}} is paid by ${card} alone`, !!plan && plan.tap.length === 2, plan && plan.tap);
    if (plan) B.g.pay(plan);
    check(`seat ${seat}: ${card} is in its owner's graveyard`, src.zone === 'graveyard' && B.g.you.graveyard.includes(src));
    check(`seat ${seat}: the other seats' ${card} untouched`, untouched(B.others));
    // one mana: the tap only, the artifact stays
    const Q = pod([card]); const C = board(Q, seat, [card]); const p1 = C.g.planPay(parseCost('{1}'), null); C.g.pay(p1);
    check(`seat ${seat}: {1} taps it and keeps it`, C.mine[0].zone === 'battlefield' && C.mine[0].tapped);
    const p2 = C.g.planPay(parseCost(`{${c}}`), null);
    check(`seat ${seat}: tapped, it can still be sacrificed for {${c}}`, !!p2 && (C.g.pay(p2), C.mine[0].zone === 'graveyard'));
  }
}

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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
