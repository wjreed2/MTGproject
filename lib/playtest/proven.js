'use strict';
// Cards proven by a play test (engine2/fixtures/card-lock-proven.json): a card whose only problem is "the deck check never
// saw this work" is answered by a test in `npm test` that plays it by name. Read by the card lock
// (scripts/playtest-card-lock.js) and, since 17 Dec (Will: "cards proven by tests shouldn't block decks"), by the deck check
// (lib/playtest/deck-check.js): such a card no longer blocks a deck. Any other kind of problem is never cleared this way.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PROVEN = path.join(ROOT, 'engine2', 'fixtures', 'card-lock-proven.json');
const UNSEEN = /^the deck check never saw this work/;

/** The cards whose "never saw this work" is answered by a table test: Map card -> test script, only entries that hold up. */
function provenCards(file, root) {
  const out = new Map(); let j = {}, chain = '';
  try { j = JSON.parse(fs.readFileSync(file || PROVEN, 'utf8')).cards || {}; chain = JSON.parse(fs.readFileSync(path.join(root || ROOT, 'package.json'), 'utf8')).scripts.test || ''; } catch (_) { return out; }
  // `npm test` is the runner (scripts/run-tests.js): what it runs is the runner's list.
  if (/\brun-tests\.js\b/.test(chain)) { try { chain = require(path.join(root || ROOT, 'scripts', 'run-tests.js')).TESTS.map(t => 'node scripts/' + t).join(' && '); } catch (_) { return out; } }
  for (const [card, e] of Object.entries(j)) {
    const t = e && e.test, f = e && e.fixture; if (!t || !chain.includes('node ' + t) || (f && !chain.includes(f))) continue;
    let src = ''; try { src = fs.readFileSync(path.join(root || ROOT, f || t), 'utf8'); } catch (_) { continue; }
    if (src.includes(card.split(' // ')[0])) out.set(card, t);
  }
  return out;
}

/** Problems ({ card: reasons }) with a proven card's "never saw this work" reasons taken out (a card left with none is clean). */
function dropProven(prob, proven) {
  const out = {};
  for (const [card, reasons] of Object.entries(prob)) { const r = proven.has(card) ? reasons.filter(x => !UNSEEN.test(x)) : reasons; if (r.length) out[card] = r; }
  return out;
}

let _cached = null;
/** provenCards() for the repo, read once per process (the deck check's; the file is part of its engine revision). */
function proven() { if (!_cached) _cached = provenCards(); return _cached; }

module.exports = { provenCards, dropProven, proven, UNSEEN, PROVEN, _reset: () => { _cached = null; } };
