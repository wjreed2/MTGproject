'use strict';
// T10: keyword actions a card's ability asks its controller to perform, read from the words "you may forage" / "you may
// collect evidence N" (read/branch.js rd.k 'kwact'): whether the player can, and doing it.
//   forage (701.61a): exile three cards from your graveyard or sacrifice a Food. A player who can do both chooses
//     (pilot.chooseForage; the person is asked); the cards / the Food are the player's choice too.
//   collect evidence N (701.59a): exile any number of cards from your graveyard with total mana value N or more
//     (701.59b: a player who can't, can't collect evidence).
const F = require('./filter');

const foods = g => g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && F.hasSub(g, o, 'food'));
const gyMv = g => g.you.graveyard.reduce((s, c) => s + (c.def.mv || 0), 0);

/** Can the player perform the action now? */
function can(g, act) {
  if (act.act === 'forage') return g.you.graveyard.length >= 3 || foods(g).length > 0;
  if (act.act === 'evidence') return gyMv(g) >= act.n;
  return false;
}

/** The AI's pick for collect evidence N: the fewest, cheapest graveyard cards whose mana values add up to N. */
function evidencePick(g, n) {
  const gy = g.you.graveyard.slice().sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));
  const out = []; let s = 0;
  for (const c of gy) { if (s >= n) break; out.push(c); s += c.def.mv || 0; }
  return out;
}

/** Do it; true when it was done (the "if you do" of the words). */
function perform(g, act, src) {
  if (!can(g, act)) return false;
  if (act.act === 'forage') {
    const fs = foods(g), ex = g.you.graveyard.length >= 3;
    const way = ex && fs.length ? (g.pilot.chooseForage ? g.pilot.chooseForage(g, fs, src) : 'exile') : ex ? 'exile' : 'food';
    if (way === 'exile') {
      let picks = (g.pilot.chooseExileFromGraveyard ? g.pilot.chooseExileFromGraveyard(g, g.you.graveyard.slice(), 3) : null) || [];
      picks = picks.filter(c => g.you.graveyard.includes(c)).slice(0, 3);
      if (picks.length < 3) picks = picks.concat(g.you.graveyard.filter(c => !picks.includes(c)).slice(0, 3 - picks.length));
      for (const c of picks) g.move(c, 'exile');
      g.note(`    forages: exiles ${picks.map(c => c.def.name).join(', ')} from the graveyard`);
    } else {
      const [f] = (g.pilot.chooseSacrifice ? g.pilot.chooseSacrifice(g, fs, 1, src) : null) || fs;
      const food = fs.includes(f) ? f : fs[0];
      g.note(`    forages: sacrifices ${food.def.name}`);
      g.sacrifice(food);
    }
    return true;
  }
  if (act.act === 'evidence') {
    let picks = (g.pilot.chooseEvidence ? g.pilot.chooseEvidence(g, act.n) : null) || evidencePick(g, act.n);
    picks = picks.filter(c => g.you.graveyard.includes(c));
    if (picks.reduce((s, c) => s + (c.def.mv || 0), 0) < act.n) picks = evidencePick(g, act.n);   // 701.59a: N or more
    for (const c of picks) g.move(c, 'exile');
    g.note(`    collects evidence ${act.n}: exiles ${picks.map(c => c.def.name).join(', ')}`);
    return true;
  }
  return false;
}

module.exports = { can, perform, foods, evidencePick };
