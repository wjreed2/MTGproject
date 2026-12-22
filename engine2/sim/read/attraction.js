'use strict';
// trip3 (20 Dec): Attractions (Unfinity; 701.51 open, 701.52 roll to visit, 717 the Attraction deck).
// No deck in this simulator has an Attraction deck (a Commander deck brings none), and no card puts an Attraction onto the
// battlefield another way, so for every player:
//   - "open an Attraction" / "open two Attractions" (and its reminder "put the top card of your Attraction deck onto the
//     battlefield") does nothing: there is no top card to put (701.51a). "Whenever you open an Attraction" never fires.
//   - "roll to visit your Attractions" still rolls a six-sided die (701.52a): the roll is a die roll ("whenever you roll a 6",
//     rerolls), "whenever you roll to visit your Attractions" fires, and no Attraction is visited.
//   - "Attractions you control", "an Attraction you've visited this turn" count 0; "destroy target Attraction" has no target.
// Every reader that meets one of these wordings asks this file, so the decision lives in one place.

const lc = s => String(s || '').toLowerCase().replace(/[’‘]/g, "'").trim();
const NUM = '(?:an|a|one|two|three|four|\\d+)';
// the reminder alone, or the open with or without its reminder
const REMIND = `\\(?put the top (?:card|${NUM} cards) of your attraction deck onto the battlefield\\.?\\)?`;
const OPEN_RE = new RegExp(`^(?:open ${NUM} attractions?\\.?(?: ${REMIND})?|${REMIND})$`);

/** True when the words are only "open N Attraction(s)" (with or without the reminder), or only the reminder. */
function isOpen(words) { return OPEN_RE.test(lc(words).replace(/\.$/, '').replace(/\s+/g, ' ')); }

const VISIT_RE = /^roll to visit your attractions\.?$/;
/** True when the words are only "roll to visit your Attractions". */
function isVisit(words) { return VISIT_RE.test(lc(words)); }

module.exports = { isOpen, isVisit, OPEN_RE, VISIT_RE };
