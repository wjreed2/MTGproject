'use strict';
// Does a step's player come from "that player" (the player its trigger's event is about) and not from a target of its own?
// House playtest 23 Dec (A13, Bloodchief Ascension: "Whenever a card is put into an opponent's graveyard …, you may have that
// player lose 2 life"): the data files that player as a target opponent. When the event's player had left the game, the step
// chose another opponent, who lost the life in their place. With these words nobody stands in for a player who is gone.
//   says(e, a) -> true when the step's own words (else its ability's) name "that player" / "that opponent" / "they" / "the
//   player" and name no "target player" / "target opponent" / "an opponent" / "each" of their own.
const lc = s => String(s || '').toLowerCase();
const CACHE = new WeakMap();
function says(e, a) {
  if (!e || typeof e !== 'object') return false;
  if (CACHE.has(e)) return CACHE.get(e);
  const own = lc(e.text).replace(/\([^)]*\)/g, ' ');
  const t = own.trim() ? own : lc(a && a.text).replace(/\([^)]*\)/g, ' ');
  const r = /\bthat (?:player|opponent)\b|\bthe player\b/.test(t) && !/\btarget (?:player|opponent)\b|\ban opponent of your choice\b|\beach (?:other )?(?:player|opponent)\b/.test(own);
  CACHE.set(e, r);
  return r;
}
// mix1034 g005 (Havoc Festival, "At the beginning of each player's upkeep, that player loses half their life, rounded up", filed
// as each player with no words of the step's own: every player lost half on every upkeep): a step of a trigger at the beginning of
// each player's upkeep / draw step / end step whose ability names "that player" after the step's words is about the player whose
// step it is, unless the step's own words name a target player or each player of their own.
//   stepSays(e, a) -> true for such a step.
const STEP_HEAD = /^at the beginning of each player'?s (?:upkeep|draw step|end step|precombat main phase)\b[^,]*,\s*(.*)$/;
function stepSays(e, a) {
  if (!e || typeof e !== 'object' || !a) return false;
  const m = STEP_HEAD.exec(lc(a.text).replace(/\([^)]*\)/g, ' ').trim()); if (!m) return false;
  const own = lc(e.text);
  return /\bthat player\b/.test(m[1]) && !/\btarget (?:player|opponent)\b|\beach (?:other )?(?:player|opponent)\b/.test(own);
}
module.exports = { says, stepSays };
