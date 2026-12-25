#!/usr/bin/env node
'use strict';
// Train rows: cards the card lock stopped with only "the deck check never saw this work" after other cards of their sparring
// deck changed (engine2/fixtures/card-lock-proven.json). Three seats (me, op, op2).
//   Eater of the Dead: "{0}: If this creature is tapped, exile target creature card from a graveyard and untap this creature."
const path = require('path');
const { mk } = require('./sim-seat-harness');
const cards = require(path.join(__dirname, 'fixtures/parts/train-proof-cards.json')).cards;

let passed = 0, failed = 0;
const check = (label, ok, detail) => { if (ok) passed++; else { failed++; console.log(`  x ${label}${detail !== undefined ? ' - ' + JSON.stringify(detail) : ''}`); } };
const S = ['me', 'op', 'op2'];
const DECK = ['Eater of the Dead', 'Hill Giant'];

for (const a of S) for (const d of S.filter(x => x !== a)) {
  const L = `Eater of the Dead (${a}, card in ${d}'s graveyard)`;
  try {
    const H = mk({ me: DECK, op: DECK, op2: DECK }, { ai: true, cards });
    const g = H.G(a), owner = H.G(d);
    H.put(a + ':Eater of the Dead'); H.put(d + ':Hill Giant', 'graveyard');
    const eater = H.ref(a + ':Eater of the Dead').o;
    H.activate(a + ':Eater of the Dead', 0);
    check(L + ': untapped: the card stays', owner.you.graveyard.some(o => o.def.name === 'Hill Giant'));
    eater.tapped = true;
    H.activate(a + ':Eater of the Dead', 0);
    check(L + ': tapped: the card is exiled from its owner\'s graveyard', owner.you.exile.some(o => o.def.name === 'Hill Giant') && !owner.you.graveyard.some(o => o.def.name === 'Hill Giant'));
    check(L + ': and the Eater untaps', !eater.tapped);
    check(L + ': the Eater is still a permanent of its controller', g.bf.includes(eater));
    check(L + ': no gap recorded', H.skips().length === 0, H.skips());
  } catch (err) { check(`${L}: ran`, false, err.stack.split('\n').slice(0, 3).join(' ')); }
}

console.log(`sim-train-proof: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
