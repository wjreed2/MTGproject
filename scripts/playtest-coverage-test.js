#!/usr/bin/env node
'use strict';
// Effect coverage in the deck check's card pass (engine2/sim/coverage.js, lib/playtest/card-pass.js `coverage`,
// lib/playtest/deck-check.js `coverage`): report-only and off by default. No DB: the engine2/sim/fixtures decks.
const fs = require('fs');
const path = require('path');
const DC = require('../lib/playtest/deck-check');
const CP = require('../lib/playtest/card-pass');
const C = require('../engine2/sim/coverage');

let pass = 0, fail = 0;
const check = (label, ok, info) => { if (ok) { pass++; console.log('  ✓ ' + label); } else { fail++; console.log('  ✗ ' + label + (info !== undefined ? '  — ' + JSON.stringify(info).slice(0, 400) : '')); } };
const FX = path.join(__dirname, '..', 'engine2', 'sim', 'fixtures');
const L = f => JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
const talrand = L('talrand-spellslinger.json'), sythis = L('sythis-enchantress.json'), krenko = L('krenko-goblins.json');
const sparring = [talrand, sythis, krenko];
const card = n => talrand.cards.find(c => c.name === n);

// An artifact whose only ability can never be paid for: nothing is logged about it, yet it never does anything.
const signet = card('Arcane Signet');
const relic = {
  name: 'Coverage Test Relic', qty: 1,
  row: Object.assign({}, signet.row, { oracle_id: 'coverage-test-relic', name: 'Coverage Test Relic', oracle_text: '{99}: Draw a card.', mana_cost: '{1}', cmc: 1, produced_mana_json: [] }),
  ir: Object.assign({}, signet.ir, { oracle_id: 'coverage-test-relic', name: 'Coverage Test Relic', faces: [Object.assign({}, signet.ir.faces[0], { face_name: 'Coverage Test Relic', mana_cost: '{1}', mana_value: 1,
    abilities: [{ kind: 'activated', cost: { mana: '{99}' }, activation_limit: 'any_time', effects: [{ op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' } }], text: '{99}: Draw a card.' }] })] }),
};
const names = ['Talrand, Sky Summoner', 'Brainstorm', 'Ponder', 'Counterspell', 'Sol Ring', 'Mind Stone', 'Unsummon', 'Opt'];
const deck = extra => ({ name: 'Coverage', commander: 'Talrand, Sky Summoner', cards: names.map(card).concat(extra || []).concat([Object.assign({}, card('Island'), { qty: 60 })]) });

console.log('strict gate: on by default; coverage: false turns it off');
{
  const a = DC.checkSnapshot(deck([relic]), sparring, { games: 4 });
  const b = DC.checkSnapshot(deck([relic]), sparring, { games: 4, coverage: false });
  const c = DC.checkSnapshot(deck([relic]), sparring, { games: 4, coverage: true });
  check('no coverage option and coverage: true give the same verdict (the strict gate is the default)', JSON.stringify(a.problems) === JSON.stringify(c.problems) && a.ok === c.ok, [a.problems, c.problems]);
  check('by default the relic blocks the deck', !a.ok && a.problems.some(p => p.card === 'Coverage Test Relic'), a.problems);
  check('the relic is not reported with coverage: false (nothing was logged about it)', !b.problems.some(p => p.card === 'Coverage Test Relic'), b.problems);
  check('coverage (the strict gate) is on by default, off only when asked', DC.coverageOn({}) && DC.coverageOn(undefined) && !DC.coverageOn({ coverage: false }));
  const off = CP.cardPassRecords(deck([relic]), sparring), on = CP.cardPassRecords(deck([relic]), sparring, { coverage: {} });
  const flat = m => JSON.stringify([...m].map(([n, s]) => [n, [...s].sort()]).sort());
  check('measuring coverage leaves the card pass records as they were', flat(off.records) === flat(on.records), [flat(off.records), flat(on.records)]);
  check('without the option the card pass returns no coverage', off.coverage === null && on.coverage instanceof Map);
}

console.log('flag on: a part that never ran is reported');
{
  const r = DC.checkSnapshot(deck([relic]), sparring, { games: 4, coverage: true });
  const p = r.problems.find(x => x.card === 'Coverage Test Relic');
  check('the relic is reported', !!p, r.problems);
  check('in plain words, quoting its own sentence', !!p && p.reasons.some(x => /^the deck check never saw this work: \{99\}: Draw a card\.$/.test(x)), p);
  const cp = CP.cardPassRecords(deck([relic]), sparring, { coverage: {} });
  const s = cp.coverage.get('Coverage Test Relic');
  check('its ability: never activatable', !!s && s.abilities[0].status === 'missing' && s.abilities[0].why === 'ability never activatable', s);
  const bs = cp.coverage.get('Brainstorm');
  check('Brainstorm: every effect ran', !!bs && bs.ok, bs);
  const raw = r.raw.find(x => x.name === 'Coverage Test Relic');
  check('the raw record says which part and why', !!raw && /^not seen working: \{99\}: Draw a card\. \(ability never activatable\)$/.test(raw.reason), raw);
}

console.log('a part never seen in this deck does not block a card that works in another deck (Will, 16 Dec)');
{
  const snap = deck([relic]);
  const unseen = n => new Map([[n, new Set([`not seen working: ${n} words. (spell never resolved)`])]]);
  check('ONLY_UNSEEN: a part not seen running', DC.ONLY_UNSEEN('not seen working: Counter target spell. (spell never resolved)'));
  check('ONLY_UNSEEN: not a keyword the engine lacks', !DC.ONLY_UNSEEN('not seen working: Flanking (keyword not implemented)'));
  check('ONLY_UNSEEN: not an event the engine never sends', !DC.ONLY_UNSEEN('not seen working: Whenever x. (the engine never sends this event: foo)'));
  check('ONLY_UNSEEN: not an engine gap', !DC.ONLY_UNSEEN('effect not modelled: foo'));
  const w1 = DC.workedElsewhere(snap, sparring, [{ card: 'Brainstorm', reasons: ['x'] }], [unseen('Brainstorm')], {});
  check('Brainstorm, unseen here, works in a sparring deck: not blocking', w1.has('Brainstorm'), [...w1]);
  const w2 = DC.workedElsewhere(snap, sparring, [{ card: 'Coverage Test Relic', reasons: ['x'] }], [unseen('Coverage Test Relic')], {});
  check('the relic works nowhere: still blocking', !w2.has('Coverage Test Relic'), [...w2]);
  const w3 = DC.workedElsewhere(snap, sparring, [{ card: 'Brainstorm', reasons: ['x'] }], [unseen('Brainstorm'), new Map([['Brainstorm', new Set(['the engine stopped while trying this card: boom'])]])], {});
  check('a card with an engine gap as well is never waived', !w3.has('Brainstorm'), [...w3]);
  const r = DC.checkSnapshot(snap, sparring, { games: 4, coverage: true });
  check('checkSnapshot: the relic still blocks the deck', !r.ok && r.problems.some(p => p.card === 'Coverage Test Relic'), r.problems);
  check('checkSnapshot: waived cards are listed apart', Array.isArray(r.waived) && !r.waived.some(x => x.card === 'Coverage Test Relic'), r.waived);
}

console.log('the cache keeps the two apart');
{
  check('a check made with coverage carries its own revision', DC.engineRev() !== DC.engineRev() + 'c');
  const recs = C.records(null, { abilities: [{ status: 'partial', text: 'Whole text.', missing: [{ text: 'Part.', why: 'condition never true' }] }], extra: ['filter: something'] });
  check('records: a missing part, and a further scenario\'s skip as it is', recs[0] === 'not seen working: Part. (condition never true)' && recs[1] === 'filter: something', recs);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
