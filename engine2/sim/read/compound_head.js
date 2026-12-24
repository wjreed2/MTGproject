'use strict';
// T115: a trigger head with one subject and several verbs, "whenever an opponent attacks you with two or more creatures, draws
// their second card each turn, or casts their second spell each turn" (one record per event in the data). Each event's reader
// takes its own clause with the shared subject: clause(line, /^draws? /) -> "whenever an opponent draws their second card each
// turn". Every clause must start with a verb of its own (no clause is borrowed by another), and the list ends with ", or" /
// ", and" before the last clause; otherwise null (the reader keeps its own reading).
const SUBJ = /^(whenever|when) (you|an opponent|a player|each opponent|target opponent|enchanted player|enchanted opponent) /;
const VERB = /^(?:attacks?|draws?|casts?|plays?|gains?|loses?|sacrifices?|discards?|activates?|searches|search|mills?|cycles?|creates?|commits?|scry|scries|surveils?|shuffles?)\b/;
function clause(line, want) {
  const l = String(line || '').toLowerCase().trim();
  const s = SUBJ.exec(l);
  if (!s) return null;
  const rest = l.slice(s[0].length);
  // the clauses run to the comma before the effect: "A, B, or C, <effect>"
  const m = /^(.+?), (?:or|and) ([^,]+?)(?:, |$)/.exec(rest);
  if (!m) return null;
  const parts = m[1].split(/, /).concat([m[2]]);
  if (parts.length < 2 || !parts.every(p => VERB.test(p))) return null;
  const verbs = parts.map(p => VERB.exec(p)[0].replace(/e?s$/, ''));
  if (new Set(verbs).size !== verbs.length) return null;
  const hit = parts.filter(p => want.test(p));
  if (hit.length !== 1) return null;
  return s[1] + ' ' + s[2] + ' ' + hit[0];
}
module.exports = { clause };
