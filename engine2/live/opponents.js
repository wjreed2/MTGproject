'use strict';
// engine2/live — choosing the three AI decks for a playtest.
//
// Loading the candidates (the owner's other decks, a house pool of EDHREC-average lists) is the
// caller's job; this only chooses among deck snapshots already loaded.

const { mulberry32 } = require('../sim/run');

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
function identity(fx) {
  const cmd = (fx.cards || []).find(c => c.commander || c.name === fx.commander);
  const ci = cmd && cmd.row && cmd.row.color_identity_json;
  if (Array.isArray(ci) && ci.length) return new Set(ci);
  const out = new Set();
  for (const c of fx.cards || []) for (const k of (c.row && c.row.color_identity_json) || []) out.add(k);
  return out;
}
function distance(a, b) {
  if (!a.size && !b.size) return 0;
  let inter = 0; for (const x of a) if (b.has(x)) inter++;
  return 1 - inter / (a.size + b.size - inter);
}

/**
 * Pick `count` opponent decks for `human`: never the human's own commander (nor the same deck),
 * no commander twice, and as different from each other and from the human's deck in colours as
 * the pool allows. Deterministic for a seed.
 *
 * @param {object} human        the human's deck snapshot ({ commander, cards })
 * @param {object[]} candidates deck snapshots to choose from
 * @param {{ seed?: number, count?: number }} [opts]
 * @returns {object[]} the chosen snapshots (fewer if the pool is small)
 */
function pickOpponents(human, candidates, opts) {
  const o = Object.assign({ seed: 1, count: 3 }, opts);
  const rng = mulberry32((o.seed * 2654435761) >>> 0);
  const hc = norm(human.commander);
  const seen = new Set([hc]);
  const pool = [];
  for (const c of candidates || []) {
    const k = norm(c.commander || c.name);
    if (c === human || !k || seen.has(k) || !(c.cards || []).length) continue;
    seen.add(k);
    pool.push({ fx: c, id: identity(c), noise: rng() });
  }
  const hid = identity(human), out = [];
  while (out.length < o.count && pool.length) {
    let best = -1, bestScore = -Infinity;
    pool.forEach((p, i) => {
      // Far from what is already at the table, with a little chance so the same deck does not always get the same three.
      const others = out.map(x => x.id).concat([hid]);
      const d = Math.min(...others.map(x => distance(p.id, x)));
      const score = d + p.noise * 0.6;
      if (score > bestScore) { bestScore = score; best = i; }
    });
    out.push(pool.splice(best, 1)[0]);
  }
  return out.map(p => p.fx);
}

module.exports = { pickOpponents };
