'use strict';
/**
 * Coverage-balanced pods for the judge: `games` pods of four drawn from `pool` so that every deck sits
 * in as equal a number of games as possible (each deck at least floor(4 × games / pool) times, at most
 * one more). Each pod takes the four least-seated decks, ties broken by `rng`; no deck sits twice in
 * one pod. Returns an array of pods (arrays of pool members).
 */
function coverPods(pool, games, rng) {
  if (pool.length < 4) throw new Error('coverPods: need at least four decks');
  const seated = new Map(pool.map(d => [d, 0]));
  const pods = [];
  for (let k = 0; k < games; k++) {
    // Shuffle, then a stable sort by seat count: the least-seated first, ties in random order.
    const order = pool.slice();
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    order.sort((a, b) => seated.get(a) - seated.get(b));
    const pod = order.slice(0, 4);
    for (const d of pod) seated.set(d, seated.get(d) + 1);
    pods.push(pod);
  }
  return pods;
}

module.exports = { coverPods };
