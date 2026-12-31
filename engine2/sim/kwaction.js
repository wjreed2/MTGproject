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
const sacCands = (g, act, src) => g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && !(act.other && o === src) && !(act.nonCreature && g.isCreature(o)) && !(act.mvIn && !act.mvIn.has(o.def.mv || 0)) && act.types.some(t => (t === 'permanent' || (t === 'creature' ? g.isCreature(o) : (g.chars(o).types || o.def.types).has(t)))));   // (c5c34c nonCreature: Iron Man)
function can(g, act, src) {
  if (act.act === 'sac') return sacCands(g, act, src).length > 0;   // T202
  if (act.act === 'forage') return g.you.graveyard.filter(c => c !== act.not).length >= 3 || foods(g).length > 0;   // (e2: act.not, a card being cast from there)
  // T326 (Lamplight Phoenix): "exile it and collect evidence N": it must still be in the graveyard, and is not evidence itself
  if (act.act === 'evidence' && act.exileIt) return !!src && g.you.graveyard.includes(src) && gyMv(g) - (src.def.mv || 0) >= act.n;
  if (act.act === 'evidence') return gyMv(g) - (act.skip && g.you.graveyard.includes(act.skip) ? (act.skip.def.mv || 0) : 0) >= act.n;
  return false;
}

/** The AI's pick for collect evidence N: the fewest, cheapest graveyard cards whose mana values add up to N. */
function evidencePick(g, n, not) {
  const gy = g.you.graveyard.filter(c => c !== not).sort((a, b) => (b.def.mv || 0) - (a.def.mv || 0));
  const out = []; let s = 0;
  for (const c of gy) { if (s >= n) break; out.push(c); s += c.def.mv || 0; }
  return out;
}

/** Do it; true when it was done (the "if you do" of the words). */
function perform(g, act, src) {
  if (!can(g, act, src)) return false;
  if (act.act === 'sac') {   // T202: "you may sacrifice an artifact or creature" (the player's choice of which)
    const cs = sacCands(g, act, src);
    const [o] = (g.pilot.chooseSacrifice ? g.pilot.chooseSacrifice(g, cs, 1, src) : null) || cs;
    const pick = cs.includes(o) ? o : cs[0];
    g.lastKwSac = pick;   // (c5c34c Iron Man: "the sacrificed artifact's mana value": effects.js runList puts it in ctx.sacrificed)
    return g.sacrifice(pick);
  }
  if (act.act === 'forage') {
    const gy = g.you.graveyard.filter(c => c !== act.not), fs = foods(g), ex = gy.length >= 3;
    const way = ex && fs.length ? (g.pilot.chooseForage ? g.pilot.chooseForage(g, fs, src) : 'exile') : ex ? 'exile' : 'food';
    if (way === 'exile') {
      let picks = (g.pilot.chooseExileFromGraveyard ? g.pilot.chooseExileFromGraveyard(g, gy.slice(), 3) : null) || [];
      picks = picks.filter(c => gy.includes(c)).slice(0, 3);
      if (picks.length < 3) picks = picks.concat(gy.filter(c => !picks.includes(c)).slice(0, 3 - picks.length));
      for (const c of picks) g.move(c, 'exile');
      g.note(`    forages: exiles ${picks.map(c => c.def.name).join(', ')} from the graveyard`);
    } else {
      const [f] = (g.pilot.chooseSacrifice ? g.pilot.chooseSacrifice(g, fs, 1, src) : null) || fs;
      const food = fs.includes(f) ? f : fs[0];
      g.note(`    forages: sacrifices ${food.def.name}`);
      g.sacrifice(food);
    }
    g.emit('forages', { controller: 'you' });   // T326 (Corpseberry Cultivator: "whenever you forage")
    return true;
  }
  if (act.act === 'evidence') {
    const not = act.exileIt ? src : null, skip = not || act.skip || null;   // (c5c34c: act.skip, the card being cast, never its own evidence)
    let picks = (g.pilot.chooseEvidence ? g.pilot.chooseEvidence(g, act.n, skip) : null) || evidencePick(g, act.n, skip);
    picks = picks.filter(c => g.you.graveyard.includes(c) && c !== skip);
    if (picks.reduce((s, c) => s + (c.def.mv || 0), 0) < act.n) picks = evidencePick(g, act.n, skip);   // 701.59a: N or more
    if (not) { g.move(not, 'exile'); g.note(`    exiles ${not.def.name}`); }
    for (const c of picks) { g.move(c, 'exile'); if (act.link && src && c.zone === 'exile') c.exiledWith = src; }   // c5c34c (Kylox's Voltstrider): an activated ability's cost: "cards exiled with it"
    g.note(`    collects evidence ${act.n}: exiles ${picks.map(c => c.def.name).join(', ')}`);
    g.emit('collects_evidence', { controller: 'you' });   // t326 (Surveillance Monitor, Evidence Examiner: "whenever you collect evidence")
    return true;
  }
  return false;
}

module.exports = { can, perform, foods, evidencePick, sacCands };
