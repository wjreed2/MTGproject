#!/usr/bin/env node
'use strict';
// T295: words:quantity "<N> life for each <noun> target opponent / player controls" (Starlight, Honorable Scout, Renewing
// Dawn, Divine Congregation): read/amount.js 'tpPerms'; that player is a target of its own, chosen as the spell or trigger
// goes on the stack (effects.js handCountKey; the AI picks the player with the most of the noun), and only that player's
// permanents of the noun (colour, type or subtype) are counted on resolution (filter.js quantity). The words say who gains:
// the data's target player on the gain is the amount's (effects.js lifeSeats). Played at three seats (me, op, op2).
// Rows: scripts/fixtures/parts/t295-cards.json.
const { mk } = require('./sim-seat-harness');
const sim = require('../engine2/sim');
const L = require('./playtest-card-lock.js');
const cards = require('./fixtures/parts/t295-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const SEATS = ['me', 'op', 'op2'];
const defOf = name => sim.loadDeck({ name: 'T', commander: 'Hill Giant', cards: [Object.assign({}, cards.find(c => c.name === 'Hill Giant'), { qty: 1 }), Object.assign({}, cards.find(c => c.name === name), { qty: 1 })] }).unique.find(d => d.name === name);
const qGaps = name => L.useGaps(defOf(name)).filter(u => u.part === 'words:quantity');
const others = seat => SEATS.filter(s => s !== seat);
const noGap = H => check('no amount gap', !H.skips().some(x => /amount|formula|not read/.test(x)), H.skips());
const lives = H => SEATS.map(s => H.G(s).you.life);
// a: two black creatures and a white one, two Mountains; b: one black, one red creature, three Mountains; the caster: one black
const board = (seat, card) => {
  const [a, b] = others(seat), d = {};
  d[seat] = [card, 'Vampire Nighthawk']; d[a] = ['Vampire Nighthawk', 'Hypnotic Specter', 'Serra Angel', 'Mountain x2']; d[b] = ['Vampire Nighthawk', 'Hill Giant', 'Mountain x3'];
  const H = mk(d, { ai: true, cards });
  for (const x of [a + ':Vampire Nighthawk', a + ':Hypnotic Specter', a + ':Serra Angel', a + ':Mountain', a + ':Mountain', b + ':Vampire Nighthawk', b + ':Hill Giant', b + ':Mountain', b + ':Mountain', b + ':Mountain', seat + ':Vampire Nighthawk']) H.put(x);
  return { H, a, b };
};
const gained = (H, seat, fn) => { const l0 = lives(H); fn(); const l1 = lives(H); return SEATS.map((s, i) => l1[i] - l0[i]); };
const at = s => SEATS.indexOf(s);

const ROWS = [
  ['Starlight: you gain 3 life for each black creature target opponent controls', seat => {
    let { H, a, b } = board(seat, 'Starlight');
    let d = gained(H, seat, () => H.cast(seat + ':Starlight', { aim: 'player:' + a, pool: ['W', 'C'] }));
    check(`${seat}: aimed at ${a} (two black of three): ${seat} gains 6, nobody else gains`, d[at(seat)] === 6 && d[at(a)] === 0 && d[at(b)] === 0, d);
    noGap(H);
    ({ H, a, b } = board(seat, 'Starlight'));
    d = gained(H, seat, () => H.cast(seat + ':Starlight', { aim: 'player:' + b, pool: ['W', 'C'] }));
    check(`${seat}: aimed at ${b} (one black): gains 3 (not ${a}'s, not its own Nighthawk)`, d[at(seat)] === 3, d);
    ({ H, a, b } = board(seat, 'Starlight'));
    for (const x of [a + ':Vampire Nighthawk', a + ':Hypnotic Specter']) H.G(a).move(H.find(x, ['battlefield']), 'graveyard');
    d = gained(H, seat, () => H.cast(seat + ':Starlight', { aim: 'player:' + a, pool: ['W', 'C'] }));
    check(`${seat}: ${a} has no black creature left (a white one): gains 0`, d[at(seat)] === 0, d); }],
  ['Renewing Dawn: you gain 2 life for each Mountain target opponent controls', seat => {
    let { H, a, b } = board(seat, 'Renewing Dawn');
    let d = gained(H, seat, () => H.cast(seat + ':Renewing Dawn', { aim: 'player:' + a, pool: ['W', 'C'] }));
    check(`${seat}: aimed at ${a} (two Mountains): gains 4 (${b}'s three not counted)`, d[at(seat)] === 4 && d[at(a)] === 0, d);
    ({ H, a, b } = board(seat, 'Renewing Dawn'));
    d = gained(H, seat, () => H.cast(seat + ':Renewing Dawn', { aim: 'player:' + b, pool: ['W', 'C'] }));
    check(`${seat}: aimed at ${b} (three Mountains): gains 6`, d[at(seat)] === 6, d); noGap(H); }],
  ['Divine Congregation: you gain 2 life for each creature target player controls', seat => {
    let { H, a, b } = board(seat, 'Divine Congregation');
    let d = gained(H, seat, () => H.cast(seat + ':Divine Congregation', { aim: 'player:' + a, pool: ['W', 'C', 'C', 'C'] }));
    check(`${seat}: aimed at ${a} (three creatures): ${seat} gains 6, ${a} (the target) gains nothing`, d[at(seat)] === 6 && d[at(a)] === 0 && d[at(b)] === 0, d);
    noGap(H);
    ({ H, a, b } = board(seat, 'Divine Congregation'));
    d = gained(H, seat, () => H.cast(seat + ':Divine Congregation', { aim: 'player:' + seat, pool: ['W', 'C', 'C', 'C'] }));
    check(`${seat}: aimed at itself (target player: one creature): gains 2`, d[at(seat)] === 2 && d[at(a)] === 0 && d[at(b)] === 0, d); }],
  ['Honorable Scout: enters, you gain 2 life for each black and/or red creature target opponent controls', seat => {
    let { H, a, b } = board(seat, 'Honorable Scout');
    let d = gained(H, seat, () => H.cast(seat + ':Honorable Scout', { pool: ['W'] }));
    check(`${seat}: the AI aims at the opponent with the most (${a}: two black, ${b}: one black + one red, both 2): gains 4`, d[at(seat)] === 4 && d[at(a)] === 0 && d[at(b)] === 0, d);
    noGap(H);
    ({ H, a, b } = board(seat, 'Honorable Scout'));
    H.G(b).move(H.find(b + ':Hill Giant', ['battlefield']), 'graveyard'); H.G(a).move(H.find(a + ':Vampire Nighthawk', ['battlefield']), 'graveyard');
    d = gained(H, seat, () => H.cast(seat + ':Honorable Scout', { pool: ['W'] }));
    check(`${seat}: one black/red creature each (the white Serra Angel not counted): gains 2`, d[at(seat)] === 2, d); }],
];

for (const [title, fn] of ROWS) for (const seat of SEATS) { console.log(`seat ${seat}: ${title}`); try { fn(seat); } catch (e) { check(`${seat}: ran`, false, String(e && e.stack || e).slice(0, 400)); } }

console.log('the lock check: no words:quantity left on the cards these rows play');
for (const name of ROWS.map(r => r[0].split(':')[0])) check(`${name}: no words:quantity`, !qGaps(name).length, qGaps(name));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
