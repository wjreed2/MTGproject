'use strict';
// engine2/live — choosing the AI decks for a playtest.
//
// Loading the candidates (the owner's other decks, a house pool of EDHREC-average lists) is the
// caller's job; this only chooses among deck snapshots already loaded.

const { mulberry32 } = require('../sim/run');

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * A deck's bracket from what a decklist shows of the WotC limits on Game Changers
 * (docs/bracket-estimation-plan.md): none → 2, one to three → 3, four or more → 4. A house list
 * weakened on purpose (`weak: true`, engine2/fixtures/decks/weak-*.json) with none is a 1.
 * Mass land denial, chained extra turns and early combos are not read, so this is a floor.
 *
 * @param {object} snap          a deck snapshot ({ cards: [{ name }], weak? })
 * @param {Set<string>} gc       Game Changer names, lower case (either face of a double-faced card)
 * @returns {number|null}        1–4, or null when the Game Changer list is not known
 */
function bracketOf(snap, gc) {
  if (!gc || !gc.size) return null;
  let n = 0;
  for (const c of snap.cards || []) {
    const name = norm(c.name);
    if (gc.has(name) || gc.has(name.split(' // ')[0])) n++;
  }
  if (!n) return snap.weak ? 1 : 2;
  return n <= 3 ? 3 : 4;
}

/**
 * Pick `count` opponent decks for `human` at random: never the human's own commander (nor the same
 * deck), no commander twice. With a `bracket`, decks of that bracket first (each candidate's
 * `bracket` field, see bracketOf), then the nearest brackets when there are not enough.
 * Deterministic for a seed.
 *
 * @param {object} human        the human's deck snapshot ({ commander, cards })
 * @param {object[]} candidates deck snapshots to choose from
 * @param {{ seed?: number, count?: number, bracket?: number|null }} [opts]
 * @returns {object[]} the chosen snapshots (fewer if the pool is small)
 */
function pickOpponents(human, candidates, opts) {
  const o = Object.assign({ seed: 1, count: 3, bracket: null }, opts);
  const rng = mulberry32((o.seed * 2654435761) >>> 0);
  const seen = new Set([norm(human.commander)]);
  const pool = [];
  for (const c of candidates || []) {
    const k = norm(c.commander || c.name);
    if (c === human || !k || seen.has(k) || !(c.cards || []).length) continue;
    seen.add(k);
    pool.push({ fx: c, r: rng() });
  }
  // (a deck whose bracket is not known goes after every known one when a bracket is asked for)
  const off = p => (!o.bracket ? 0 : p.fx.bracket ? Math.abs(p.fx.bracket - o.bracket) : 9);
  pool.sort((a, b) => off(a) - off(b) || a.r - b.r);
  return pool.slice(0, Math.max(0, o.count)).map(p => p.fx);
}

module.exports = { pickOpponents, bracketOf };
