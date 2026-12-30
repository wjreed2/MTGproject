'use strict';
// A mode's or an ability word's name before its " — " at the head of a line: "Coven — ", "Strange new worlds — ", and names holding
// a comma, an apostrophe, a hyphen or a digit ("• Shaka, When the Walls Fell — ", "• Plain, Simple Garak — ", "Beeeeeeep, Beeeeeeep,
// Beeeeeeep — ", a Saga's "I, II — "). Lower-cased words, a "•" before it allowed.
// (u mix409 g6, Dathon and Picard at El-Adrel: the readers' own "[a-z' ]+ — " stopped at the comma, the mode read nothing)
// A head with a comma that is a sentence of rules, not a name, is not one: a trigger or condition before a comma ("whenever this
// creature attacks, choose one — ", "at the beginning of combat on your turn, each opponent faces a villainous choice — "), or a
// "choose …" ("target creature's owner …, then faces a villainous choice — ").
const SRC = "[a-z0-9'\u2019-]+(?: [a-z0-9'\u2019-]+)*(?:, [a-z0-9'\u2019-]+(?: [a-z0-9'\u2019-]+)*)*";
const HEAD = new RegExp('^(?:[\u2022*] *)?(' + SRC + ') \u2014 ');
const RULES = /^(?:when|whenever|at|if|as|until|during|target|each|for each|choose|you|then)\b|\b(?:choose|chooses|faces a villainous choice|target)\b/;
const isName = n => !n.includes(',') || !RULES.test(n);
/** The replacer for s.replace(HEAD, cut): the head taken off when it is a name, kept when it is rules. */
const cut = (m, n) => (isName(n) ? '' : m);
/** s without its head's name. */
const strip = s => String(s).replace(HEAD, cut);
// A reader's own pattern with an optional name before it: head(/rest/, 'i') is /^(?:<name> — )?rest/i (cached).
const _c = new Map();
function head(rest, flags) {
  const k = rest.source + '/' + (flags || '');
  let r = _c.get(k); if (!r) { r = new RegExp('^(?:' + SRC + ' \u2014 )?' + rest.source, flags || ''); _c.set(k, r); }
  return r;
}
module.exports = { SRC, HEAD, cut, strip, head, isName };
