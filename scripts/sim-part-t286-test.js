#!/usr/bin/env node
'use strict';
// Part test T286 (14 Dec): one-shot grants with no duration last indefinitely (611.2a). Rows on the three-seat table of
// scripts/sim-seat-harness.js; real cards, rows + IR in scripts/fixtures/parts/t286-cards.json.
//   lasting      read/grant_keyword.js lasting(e, a): a spell / activated / triggered / as-enters replacement ability with no
//                duration words outside its quotation marks gives its keyword or ability for good. The data leaves e.duration
//                off for both "none" and some "until end of turn" it missed, so the ability's own words decide.
//   keywords     Figure of Destiny's "becomes an 8/8 … with flying and first strike" (activated) and Cetavolver's "enters with
//                … and with first strike" (replacement) keep the keyword after the turn ends (were 'eot').
//   abilities    read/grant_ability.js formOf held: Vraska, the Silencer's Treasure keeps '{T}, Sacrifice this artifact: Add one
//                mana of any color' on later turns (mana_target was 'eot').
//   not lasting  a grant whose ability says "until end of turn" (anywhere outside the quotes) still ends at cleanup.
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/t286-cards.json')).cards;
const GK = require('../engine2/sim/read/grant_keyword');

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); } };
const row = (label, f) => { try { f(); } catch (e) { check(label + ': ran', false, e.stack.split('\n').slice(0, 3).join(' ')); } };
const SEATS = ['me', 'op', 'op2'];
const others = s => SEATS.filter(x => x !== s);
const seatDecks = (s, mine, theirs) => Object.fromEntries(SEATS.map(x => [x, x === s ? mine : theirs]));

console.log('the reader');
row('lasting()', () => {
  const L = GK.lasting;
  check('activated, no duration words: lasting', L({}, { kind: 'activated', text: '{R/W}{R/W}{R/W}{R/W}{R/W}{R/W}: If this creature is a Warrior Avatar, it becomes an 8/8 Kithkin Spirit Warrior Avatar with flying and first strike.' }));
  check('triggered "It gains haste. Sacrifice it at the beginning of the next end step.": lasting', L({}, { kind: 'triggered', text: 'Create a token that\'s a copy of it. It gains haste. Sacrifice it at the beginning of the next end step.' }));
  check('"until end of turn" outside the quotes: not lasting', !L({}, { kind: 'activated', text: '{1}: Target creature gains flying until end of turn.' }));
  check('"this turn": not lasting', !L({}, { kind: 'spell', text: 'Creatures you control gain trample this turn.' }));
  check('"until end of turn" only inside the quotes: lasting', L({}, { kind: 'triggered', text: 'It gains "{T}: This creature gets +1/+1 until end of turn."' }));
  check('a duration in the data: not this rule', !L({ duration: 'eot' }, { kind: 'activated', text: 'It gains flying.' }));
  check('static ability: not this rule', !L({}, { kind: 'static', text: 'Creatures you control have flying.' }));
});

console.log('Figure of Destiny: flying and first strike stay (activated, no duration)');
for (const s of SEATS) row(`Figure of Destiny on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Figure of Destiny', 'Grizzly Bears'], ['Hill Giant']), { ai: true, cards });
  H.put(s + ':Figure of Destiny');
  const P = { pool: Array(30).fill('R') };
  for (const k of [0, 1, 2]) check(`${s}: level ${k} activated`, H.activate(s + ':Figure of Destiny', k, P) === true);
  check(`${s}: 8/8 flying, first strike`, H.pt(s + ':Figure of Destiny') === '8/8' && H.kws(s + ':Figure of Destiny').includes('flying') && H.kws(s + ':Figure of Destiny').includes('first strike'), [H.pt(s + ':Figure of Destiny'), H.kws(s + ':Figure of Destiny')]);
  for (const o of others(s)) H.turn(o);
  H.turn(s);
  const k = H.kws(s + ':Figure of Destiny');
  check(`${s}: after three turns still 8/8 with flying and first strike`, H.pt(s + ':Figure of Destiny') === '8/8' && k.includes('flying') && k.includes('first strike'), [H.pt(s + ':Figure of Destiny'), k]);
});

console.log('Cetavolver: kicked keywords stay (as-enters replacement)');
for (const s of SEATS) row(`Cetavolver on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Cetavolver', 'Grizzly Bears'], ['Hill Giant']), { ai: true, cards });
  check(`${s}: cast kicked`, !!H.cast(s + ':Cetavolver', { kicked: true }));
  const k0 = H.kws(s + ':Cetavolver');
  check(`${s}: enters with first strike and trample`, k0.includes('first strike') && k0.includes('trample'), k0);
  for (const o of others(s)) H.turn(o);
  H.turn(s);
  const k1 = H.kws(s + ':Cetavolver');
  check(`${s}: after three turns still first strike and trample`, k1.includes('first strike') && k1.includes('trample'), k1);
  check(`${s}: no "until end of turn" in the grant note`, !H.log(/Cetavolver gains/).some(l => /until end of turn/.test(l)), H.log(/Cetavolver gains/));
});

console.log('Vraska, the Silencer: the Treasure keeps its mana ability (triggered, no duration)');
for (const s of SEATS) row(`Vraska on seat ${s}`, () => {
  const opp = others(s)[0];
  const H = mk(Object.assign(seatDecks(s, ['Vraska, the Silencer', 'Island', 'Island'], ['Grizzly Bears']), { [opp]: ['Hill Giant'] }), { ai: true, cards });
  H.put(s + ':Vraska, the Silencer'); H.put(s + ':Island');
  const gi = H.put(opp + ':Hill Giant'); H.G(opp).move(gi, 'graveyard', { cause: 'destroy' }); H.settle();
  check(`${s}: Hill Giant returned under ${s}'s control`, H.bf(s).some(n => /^Hill Giant/.test(n)), H.bf(s));
  for (const o of others(s)) H.turn(o);
  H.turn(s);
  const src = H.src(s);
  check(`${s}: after three turns Hill Giant still makes one mana of any color`, src.some(x => /^Hill Giant:\["WUBRG"\]/.test(x)), src);
});

console.log('not lasting: Jump, "gains flying until end of turn", still ends at cleanup')
for (const s of SEATS) row(`Jump on seat ${s}`, () => {
  const H = mk(seatDecks(s, ['Jump', 'Grizzly Bears'], ['Hill Giant']), { ai: true, cards });
  const b = H.put(s + ':Grizzly Bears');
  check(`${s}: Jump cast`, !!H.cast(s + ':Jump', { aim: [b], keepTurn: false }));
  check(`${s}: Grizzly Bears has flying`, H.kws(s + ':Grizzly Bears').includes('flying'), H.kws(s + ':Grizzly Bears'));
  H.turn(others(s)[0]);
  check(`${s}: flying gone after the turn`, !H.kws(s + ':Grizzly Bears').includes('flying'), H.kws(s + ':Grizzly Bears'));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
