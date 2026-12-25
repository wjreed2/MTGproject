'use strict';
// T262: how many targets a wording allows (601.2c: the number of targets is chosen as the spell or ability is put on the
// stack). The data keeps n_targets (the most) and up_to, but "one or two target creatures" is filed as "up to two" (none
// allowed) or with no count at all (Terrific Team-Up: one only). This reads the count from the words, for every effect:
//   "one or two <...> target"         -> { min: 1, max: 2 }
//   "one, two, or three <...> target" -> { min: 1, max: 3 }
//   "up to N <...> target"            -> { min: 0, max: N }   (N a number word or digits; X is left to the effect)
// Null when the words name no such count.
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const n = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
// the words between the count and "target" ("one or two other target", "one or two target", "up to two other target")
const GAP = '(?:(?:other|another|untapped|tapped|nonland) )?';
const ONE_OR_TWO = new RegExp('\\bone or two ' + GAP + 'target\\b', 'i');
const ONE_TWO_THREE = new RegExp('\\bone, two, or three ' + GAP + 'target\\b', 'i');
const UP_TO = new RegExp('\\bup to (\\w+) ' + GAP + 'target\\b', 'i');

function range(words) {
  const w = String(words || '');
  if (ONE_OR_TWO.test(w)) return { min: 1, max: 2 };
  if (ONE_TWO_THREE.test(w)) return { min: 1, max: 3 };
  const m = UP_TO.exec(w);
  if (m && n(m[1].toLowerCase()) != null) return { min: 0, max: n(m[1].toLowerCase()) };
  return null;
}

module.exports = { range };
