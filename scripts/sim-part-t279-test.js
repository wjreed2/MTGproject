#!/usr/bin/env node
'use strict';
// T279: amounts T274 left counted as nothing in play, made to work by general rules and played here at three seats (me, op,
// op2): per-creature amounts (read/pump.js perObj: the player THAT creature attacks, the order chosen, the group; a creature's
// own keyword number / creature types), step records (read/bounce.js anyOwn ctx.returnedWay; read/pump.js payE ctx.energyPaid;
// the cost's chosen X, Game#activate xChosen), amounts inside granted abilities (counted as the granted trigger), "twice -X/-X",
// "each other <kind> creature" reaching every seat (read/pump.js eachAll). Also the lock check's own rows: a creature's
// power / toughness formula it cannot read is still flagged (synthetic).
// Rows: scripts/fixtures/parts/t279-cards.json.
const { mk } = require('./sim-seat-harness');
const sim = require('../engine2/sim');
const L = require('./playtest-card-lock.js');
const cards = require('./fixtures/parts/t279-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const SEATS = ['me', 'op', 'op2'];
const defOf = name => sim.loadDeck({ name: 'T', commander: 'Hill Giant', cards: [Object.assign({}, cards.find(c => c.name === 'Hill Giant'), { qty: 1 }), Object.assign({}, cards.find(c => c.name === name), { qty: 1 })] }).unique.find(d => d.name === name);
const qGaps = name => L.useGaps(defOf(name)).filter(u => u.part === 'words:quantity');
const deckFor = (seat, mine, theirs) => { const d = {}; for (const s of SEATS) d[s] = s === seat ? mine : theirs; return d; };
const others = seat => SEATS.filter(s => s !== seat);
const noGap = (H, seat, re) => check(`${seat}: no amount gap`, !H.skips().some(x => (re || /amount|formula|not read/).test(x)), H.skips());
// a library's cards of a name moved to its top
const toTop = (H, seat, name) => { const Lb = H.G(seat).you.library; Lb.sort((a, b) => (b.def.name === name) - (a.def.name === name)); };
const MANA = n => Array(n).fill('C');

const ROWS = [
  ['Magmablood Archaic: you cast an instant, creatures you control get +1/+0 for each color spent to cast it', seat => {
    const [a, b] = others(seat), H = mk(deckFor(seat, ['Magmablood Archaic', 'Lightning Bolt', 'Hill Giant'], ['Hill Giant', 'Lightning Bolt']), { ai: true, cards });
    H.cast(seat + ':Magmablood Archaic', { pool: ['R', 'G', 'C', 'C', 'C', 'C'] }); for (const s of SEATS) H.put(s + ':Hill Giant');
    check(`${seat}: cast with R and G (converge): two +1/+1 counters`, H.ctr(seat + ':Magmablood Archaic') === 2, H.ctr(seat + ':Magmablood Archaic'));
    H.cast(seat + ':Lightning Bolt', { aim: a + ':Hill Giant', pool: ['R'] });
    check(`${seat}: one colour (R) spent: its Hill Giant is 4/3`, H.pt(seat + ':Hill Giant') === '4/3', H.pt(seat + ':Hill Giant'));
    check(`${seat}: ${a}'s Giant took 3 and died`, H.ref(a + ':Hill Giant').o == null);
    H.cast(b + ':Lightning Bolt', { aim: 'player:' + a, pool: ['R'] });
    check(`${seat}: ${b} casting an instant pumps nothing of ${seat}'s (still 4/3)`, H.pt(seat + ':Hill Giant') === '4/3', H.pt(seat + ':Hill Giant'));
    noGap(H, seat); }],
  ['Winter, Cursed Rider: exhaust with X = 2 (two artifact cards exiled): each other nonartifact creature, every seat\'s, gets -2/-2', seat => {
    const [a, b] = others(seat), H = mk(deckFor(seat, ['Winter, Cursed Rider', 'Sol Ring x3', 'Hill Giant', 'Ornithopter'], ['Hill Giant']), { ai: true, cards });
    H.put(seat + ':Winter, Cursed Rider'); H.put(seat + ':Ornithopter'); for (const s of SEATS) H.put(s + ':Hill Giant');
    const g = H.G(seat); for (let i = 0; i < 2; i++) g.move(H.find(seat + ':Sol Ring', ['library']), 'graveyard');
    g.pilot.chooseGyX = (gg, o, ab, x) => x;
    check(`${seat}: activated`, H.activate(seat + ':Winter, Cursed Rider', 0, { pool: ['U', 'B', 'C', 'C'] }) === true);
    check(`${seat}: two Sol Rings exiled from its graveyard`, H.z(seat, 'exile').filter(n => n === 'Sol Ring').length === 2 && !H.z(seat, 'graveyard').includes('Sol Ring'), [H.z(seat, 'exile'), H.z(seat, 'graveyard')]);
    for (const s of SEATS) check(`${seat}: ${s}'s Hill Giant is 1/1`, H.pt(s + ':Hill Giant') === '1/1', H.pt(s + ':Hill Giant'));
    check(`${seat}: Winter itself (other) 3/2 and Ornithopter (an artifact) 0/2 unchanged`, H.pt(seat + ':Winter, Cursed Rider') === '3/2' && H.pt(seat + ':Ornithopter') === '0/2', [H.pt(seat + ':Winter, Cursed Rider'), H.pt(seat + ':Ornithopter')]);
    g.move(H.find(seat + ':Sol Ring', ['library']), 'graveyard'); const r = H.ref(seat + ':Winter, Cursed Rider'); r.o.tapped = false;
    check(`${seat}: exhaust: not again`, H.activate(seat + ':Winter, Cursed Rider', 0, { pool: ['U', 'B', 'C', 'C'] }) !== true);
    noGap(H, seat); }],
  ['Nuclear Fallout (X = 1): each creature gets twice -X/-X; each player gets X rad counters', seat => {
    const H = mk(deckFor(seat, ['Nuclear Fallout', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Hill Giant');
    H.cast(seat + ':Nuclear Fallout', { x: 1, pool: ['B', 'B', 'C'] });
    for (const s of SEATS) check(`${seat}: ${s}'s Hill Giant is 1/1 (-2/-2)`, H.pt(s + ':Hill Giant') === '1/1', H.pt(s + ':Hill Giant'));
    noGap(H, seat); }],
  ['Tavern Brawler: its owner\'s commander exiles the top card in upkeep and gets +X/+0, X that card\'s mana value', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Tavern Brawler', 'Hill Giant x3'], ['Hill Giant x3']), { ai: true, cards });
    for (const s of [seat, v]) { const g = H.G(s), c = g.you.command[0]; g.move(c, 'battlefield'); c.sick = false; } H.settle();
    H.put(seat + ':Tavern Brawler'); toTop(H, seat, 'Hill Giant'); toTop(H, v, 'Hill Giant');
    let got = null; H.turn(seat, { main1: () => { got = [H.pt(seat + ':Grizzly Bears'), H.pt(v + ':Grizzly Bears')]; } });
    check(`${seat}: Hill Giant (mana value 4) exiled: ${seat}'s commander Grizzly Bears 6/2; ${v}'s commander 2/2`, got && got[0] === '6/2' && got[1] === '2/2' && H.z(seat, 'exile').includes('Hill Giant'), [got, H.z(seat, 'exile')]);
    noGap(H, seat); }],
  ['Field-Tested Frying Pan: the equipped Halfling gets +X/+X when its controller gains X life', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Field-Tested Frying Pan'], []), { ai: true, cards });
    H.put(seat + ':Field-Tested Frying Pan');
    check(`${seat}: a Halfling with the Pan on it`, H.pt(seat + ':Halfling') === '1/1' && H.ref(seat + ':Field-Tested Frying Pan').o.attachedTo === H.ref(seat + ':Halfling').o);
    H.G(v).gainLife(5); H.settle();
    check(`${seat}: ${v} gaining 5 life: still 1/1`, H.pt(seat + ':Halfling') === '1/1', H.pt(seat + ':Halfling'));
    H.G(seat).gainLife(3); H.settle();
    check(`${seat}: ${seat} gains 3 life: the Halfling is 4/4`, H.pt(seat + ':Halfling') === '4/4', H.pt(seat + ':Halfling'));
    noGap(H, seat); }],
  ['Takeno, Samurai General: other Samurai get +1/+1 per point of bushido each has; Bushido 2 when it blocks', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Takeno, Samurai General', 'Kitsune Blademaster', 'Hill Giant'], ['Kitsune Blademaster', 'Hill Giant']), { ai: true, cards });
    H.put(seat + ':Takeno, Samurai General'); H.put(seat + ':Kitsune Blademaster'); H.put(seat + ':Hill Giant'); H.put(v + ':Kitsune Blademaster'); H.put(v + ':Hill Giant');
    check(`${seat}: Kitsune Blademaster (bushido 1) 3/3; Takeno 3/3, Hill Giant 3/3; ${v}'s Blademaster 2/2`, [H.pt(seat + ':Kitsune Blademaster'), H.pt(seat + ':Takeno, Samurai General'), H.pt(seat + ':Hill Giant'), H.pt(v + ':Kitsune Blademaster')].join(' ') === '3/3 3/3 3/3 2/2',
      [H.pt(seat + ':Kitsune Blademaster'), H.pt(seat + ':Takeno, Samurai General'), H.pt(seat + ':Hill Giant'), H.pt(v + ':Kitsune Blademaster')]);
    let got = null; H.turn(v, { attack: [[v + ':Hill Giant', seat]], main2: () => { got = H.pt(seat + ':Takeno, Samurai General'); } }, { [seat]: { blocks: { [seat + ':Takeno, Samurai General']: v + ':Hill Giant' } } });
    check(`${seat}: Takeno blocked ${v}'s Hill Giant: bushido 2, 5/5 (the Giant died)`, got === '5/5' && H.ref(v + ':Hill Giant').o == null, [got, H.log(/Takeno|bushido/i, 5)]);
    noGap(H, seat); }],
  ['Diligent Zookeeper: each non-Human creature you control gets +1/+1 for each of its creature types', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Diligent Zookeeper', 'Mirri, Cat Warrior', 'Hill Giant'], ['Mirri, Cat Warrior']), { ai: true, cards });
    H.put(seat + ':Diligent Zookeeper'); H.put(seat + ':Mirri, Cat Warrior'); H.put(seat + ':Hill Giant'); H.put(v + ':Mirri, Cat Warrior');
    const got = [H.pt(seat + ':Mirri, Cat Warrior'), H.pt(seat + ':Hill Giant'), H.pt(seat + ':Diligent Zookeeper'), H.pt(v + ':Mirri, Cat Warrior')].join(' ');
    check(`${seat}: Mirri (Cat Warrior) 4/5, Hill Giant (Giant) 4/4, the Zookeeper (Human) 4/4, ${v}'s Mirri 2/3`, got === '4/5 4/4 4/4 2/3', got);
    noGap(H, seat); }],
  ['General Tazri: Ally creatures you control get +X/+X, X the colors among those creatures', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['General Tazri', 'Diligent Zookeeper', 'Hill Giant'], ['Diligent Zookeeper']), { ai: true, cards });
    H.put(seat + ':General Tazri'); H.put(seat + ':Diligent Zookeeper'); H.put(seat + ':Hill Giant'); H.put(v + ':Diligent Zookeeper');
    check(`${seat}: activated`, H.activate(seat + ':General Tazri', 0, { pool: ['W', 'U', 'B', 'R', 'G'] }) === true);
    const got = [H.pt(seat + ':General Tazri'), H.pt(seat + ':Diligent Zookeeper'), H.pt(seat + ':Hill Giant'), H.pt(v + ':Diligent Zookeeper')].join(' ');
    check(`${seat}: two colors among its Allies (white Tazri, green Zookeeper): Tazri 5/6, Zookeeper 6/6; Hill Giant (no Ally) 4/4 (Zookeeper); ${v}'s Zookeeper 4/4`, got === '5/6 6/6 4/4 4/4', got);
    noGap(H, seat); }],
  ['Jurin, Leading the Charge: each attacker gets +1/+0 for each creature THE PLAYER IT ATTACKS controls', seat => {
    const [a, b] = others(seat), H = mk(deckFor(seat, ['Jurin, Leading the Charge', 'Hill Giant', 'Savannah Lions'], ['Hill Giant', 'Savannah Lions', 'Ornithopter']), { ai: true, cards });
    H.put(seat + ':Jurin, Leading the Charge'); H.put(seat + ':Hill Giant'); H.put(seat + ':Savannah Lions'); H.put(a + ':Hill Giant'); H.put(a + ':Savannah Lions'); H.put(b + ':Ornithopter');
    let got = null;
    H.turn(seat, { attack: [[seat + ':Jurin, Leading the Charge', a], [seat + ':Hill Giant', b], [seat + ':Savannah Lions', b]], main2: () => { got = [H.pt(seat + ':Jurin, Leading the Charge'), H.pt(seat + ':Hill Giant'), H.pt(seat + ':Savannah Lions')].join(' '); } });
    check(`${seat}: Jurin at ${a} (two creatures) 6/6; Hill Giant and Lions at ${b} (one creature) 4/3, 3/1`, got === '6/6 4/3 3/1', [got, H.log(/Jurin|attack/, 5)]);
    noGap(H, seat); }],
  ['Starlight Spectacular: at combat, each creature gets +1/+1 for each creature chosen before it', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Starlight Spectacular', 'Hill Giant', 'Savannah Lions', 'Llanowar Elves'], ['Hill Giant']), { ai: true, cards });
    H.put(seat + ':Starlight Spectacular'); for (const n of ['Hill Giant', 'Savannah Lions', 'Llanowar Elves']) H.put(seat + ':' + n); H.put(v + ':Hill Giant');
    let got = null; H.turn(seat, { attack: [], main2: () => { const g = H.G(seat); got = { bon: ['Hill Giant', 'Savannah Lions', 'Llanowar Elves'].map(n => { const o = H.ref(seat + ':' + n).o, c = g.chars(o); return [c.power - o.def.basePower, c.toughness - o.def.baseToughness]; }), opp: H.pt(v + ':Hill Giant') }; } });
    const bon = got ? got.bon.map(x => x[0]).sort().join(',') : null;
    check(`${seat}: the three get +0, +1, +2 (each its own), ${v}'s Hill Giant 3/3`, bon === '0,1,2' && got.bon.every(x => x[0] === x[1]) && got.opp === '3/3', got);
    noGap(H, seat); }],
  ['Charge Across the Araba (sweep): two tapped Plains returned, creatures you control get +2/+2', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Charge Across the Araba', 'Hill Giant', 'Plains x4'], ['Hill Giant']), { ai: true, cards });
    for (const s of [seat, v]) H.put(s + ':Hill Giant'); for (let i = 0; i < 3; i++) H.put(seat + ':Plains');
    H.G(seat).bf.filter(o => o.def.name === 'Plains').slice(0, 2).forEach(o => { o.tapped = true; });
    H.cast(seat + ':Charge Across the Araba', { pool: ['W'].concat(MANA(4)) });
    check(`${seat}: two Plains returned to the hand, one stays`, H.bf(seat).filter(n => n === 'Plains').length === 1 && H.z(seat, 'hand').filter(n => n === 'Plains').length >= 2, [H.bf(seat), H.z(seat, 'hand')]);
    check(`${seat}: Hill Giant 5/5, ${v}'s 3/3`, H.pt(seat + ':Hill Giant') === '5/5' && H.pt(v + ':Hill Giant') === '3/3', [H.pt(seat + ':Hill Giant'), H.pt(v + ':Hill Giant')]);
    noGap(H, seat); }],
  ['Plow Through Reito (sweep): the tapped Plains returned, target creature gets +1/+1 for each', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Plow Through Reito', 'Hill Giant', 'Plains x3'], ['Hill Giant']), { ai: true, cards });
    for (const s of [seat, v]) H.put(s + ':Hill Giant'); for (let i = 0; i < 2; i++) H.put(seat + ':Plains');
    H.G(seat).bf.find(o => o.def.name === 'Plains').tapped = true;
    H.cast(seat + ':Plow Through Reito', { aim: seat + ':Hill Giant', pool: ['W'] });
    const k = H.z(seat, 'hand').filter(n => n === 'Plains').length, want = (3 + k) + '/' + (3 + k);
    check(`${seat}: ${k} tapped Plains returned (none left untapped); Hill Giant ${want}, ${v}'s 3/3`, k >= 1 && !H.G(seat).bf.some(o => o.def.name === 'Plains' && o.tapped) && H.pt(seat + ':Hill Giant') === want && H.pt(v + ':Hill Giant') === '3/3', [H.bf(seat), H.pt(seat + ':Hill Giant'), H.pt(v + ':Hill Giant')]);
    noGap(H, seat); }],
  ['Die Young: you get {E}{E}, pay any amount; the creature gets -1/-1 for each {E} paid', seat => {
    const v = others(seat)[1], H = mk(deckFor(seat, ['Die Young', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    for (const s of SEATS) H.put(s + ':Hill Giant');
    H.cast(seat + ':Die Young', { aim: v + ':Hill Giant', pool: ['B', 'C'] });
    const e = (H.G(seat).you.pcounters || {}).energy || 0;
    check(`${seat}: paid both energy (${e} left): ${v}'s Hill Giant 1/1; ${seat}'s 3/3`, e === 0 && H.pt(v + ':Hill Giant') === '1/1' && H.pt(seat + ':Hill Giant') === '3/3', [e, H.pt(v + ':Hill Giant'), H.log(/energy|Die Young/, 5)]);
    noGap(H, seat); }],
  ['Song of Blood: mill four; this turn each attacker gets +1/+0 for each creature card milled', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Song of Blood', 'Hill Giant x4'], []), { ai: true, cards });
    H.put(seat + ':Hill Giant'); toTop(H, seat, 'Hill Giant');
    let got = null, gy = null;
    H.turn(seat, { main1: () => { H.cast(seat + ':Song of Blood', { pool: ['R', 'C'], keepTurn: true }); gy = H.z(seat, 'graveyard'); }, attack: [[seat + ':Hill Giant', v]], main2: () => { got = H.pt(seat + ':Hill Giant'); } });
    const k = gy ? gy.filter(n => n === 'Hill Giant').length : -1;
    check(`${seat}: ${k} Hill Giants milled (and two Forests); the attacking Giant is ${3 + k}/3`, k >= 1 && got === (3 + k) + '/3', [gy, got]);
    noGap(H, seat); }],
  ['Ellywick Tumblestrum (-7): emblem, creatures you control get +2/+2 for each differently named dungeon completed', seat => {
    const v = others(seat)[0], H = mk(deckFor(seat, ['Ellywick Tumblestrum', 'Hill Giant'], ['Hill Giant']), { ai: true, cards });
    H.put(seat + ':Ellywick Tumblestrum'); for (const s of [seat, v]) H.put(s + ':Hill Giant');
    H.ref(seat + ':Ellywick Tumblestrum').o.counters.loyalty = 8;
    H.G(seat).dungeonsCompleted = ['Tomb of Annihilation', 'Lost Mine of Phandelver', 'Tomb of Annihilation']; H.G(v).dungeonsCompleted = ['Dungeon of the Mad Mage'];
    check(`${seat}: -7`, H.activate(seat + ':Ellywick Tumblestrum', 2, { loyalty: true }) === true);
    check(`${seat}: two differently named (three completed): Hill Giant 7/7 with trample and haste; ${v}'s 3/3`, H.pt(seat + ':Hill Giant') === '7/7' && H.kws(seat + ':Hill Giant').includes('trample') && H.pt(v + ':Hill Giant') === '3/3', [H.pt(seat + ':Hill Giant'), H.kws(seat + ':Hill Giant'), H.pt(v + ':Hill Giant')]);
    noGap(H, seat); }],
];

for (const [title, fn] of ROWS) for (const seat of SEATS) { console.log(`seat ${seat}: ${title}`); try { fn(seat); } catch (e) { check(`${seat}: ran`, false, String(e && e.stack || e).slice(0, 400)); } }

const NAMES = ROWS.map(r => r[0].split(/:| \(/)[0]);
console.log('the lock check: no words:quantity left on the cards these rows play');
for (const name of NAMES)
  check(`${name}: no words:quantity`, !qGaps(name).length, qGaps(name));

// T274 noted this lost: a creature's power / toughness formula (read/set_pt.js def.rdCda) the reader cannot count is flagged
// (Game#_chars records 'set_pt: amount not read: …' in play). Synthetic: a Diligent Zookeeper whose CDA counts words no reader knows.
console.log('the lock check: an unreadable characteristic-defining power / toughness is flagged');
{ const d0 = defOf('Diligent Zookeeper');
  const bad = Object.assign(Object.create(Object.getPrototypeOf(d0)), d0, { rdCda: { p: { kind: 'variable', formula: 'the number of zorbles you have glimbed' } } });
  bad.rdCda.t = bad.rdCda.p;
  const gs = L.useGaps(bad).filter(u => u.part === 'words:quantity' && /set_pt: amount not read: the number of zorbles/.test(u.reason));
  check('unreadable CDA power: words:quantity "set_pt: amount not read"', gs.length === 1, L.useGaps(bad));
  const ok = Object.assign(Object.create(Object.getPrototypeOf(d0)), d0, { rdCda: { p: { kind: 'variable', formula: 'the number of cards in your hand' } } });
  check('a readable CDA power ("the number of cards in your hand"): no such gap', !L.useGaps(ok).some(u => /set_pt: amount not read/.test(u.reason)), L.useGaps(ok)); }

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
