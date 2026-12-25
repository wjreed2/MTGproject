#!/usr/bin/env node
'use strict';
// T51: a condition led by an ability word ("Corrupted — if its controller has three or more poison counters", Anoint with
// Affliction) made engine2/sim/read/branch.js readText throw (the "A and/or B" split matched on norm(text), which drops the
// ability word, then exec'd "if" on the raw text and read null[0]), so any deck holding the card failed to load and the
// catalogue count silently lost a chunk of 400 cards. Rows: the card loads in a deck (fixture, no DB); the wording reads
// without throwing (whether the ability-word form reads
// to fields is a reader gap left for a part agent: today it stays words, as before the crash).
const sim = require('../engine2/sim');
const RB = require('../engine2/sim/read/branch');
const fx = require('./fixtures/parts/t51-cards.json').cards;

let passed = 0, failed = 0;
function check(label, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${label}`); }
  else { failed++; console.log(`  ✗ ${label}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ''}`); }
}
const tryIt = f => { try { return { v: f() }; } catch (e) { return { e: e.message }; } };

console.log('part: t51 (ability-word conditions load)');
const d = tryIt(() => sim.loadDeck({ name: 't51', commander: fx[0].name, cards: fx.map(c => Object.assign({ qty: 1 }, c)) }));
check('Anoint with Affliction: a deck holding it loads', !d.e && d.v.unique.some(u => u && u.name === 'Anoint with Affliction' && !u.noIR), d.e);
for (const [w, plain] of [
  ['Corrupted — if its controller has three or more poison counters', 'if its controller has three or more poison counters'],
  ['Corrupted — if its controller has three or more poison counters and you control an artifact', 'if its controller has three or more poison counters and you control an artifact'],
]) {
  const a = tryIt(() => RB.readText(w)), b = tryIt(() => RB.readText(plain));
  check(`"${w}" reads without throwing`, !a.e, a.e);
  check(`"${plain}" (without the ability word) reads without throwing`, !b.e, b.e);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
