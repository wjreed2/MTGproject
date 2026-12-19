'use strict';
// Reader for the part extra_combat (P26c, 10 Dec): additional combat phases and where they go (500.8, 505.1a), read once
// when the card is loaded. effects.js OPS.extra_combat reads e.rd only; Game#addPhases puts them in the turn:
//
//   n       how many additional combat phases (one, "two additional combat phases")
//   main    "followed by an additional main phase"
//   where   'now'                 right after the phase this happens in ("after this phase", "after this main phase", "after
//                                 this combat phase", "there is an additional combat phase after this phase")
//           'after_first_combat'  "after the first combat phase this turn"
//           'after_main2'         "after the second main phase this turn"
//   onlyIn  'main' | 'combat' | 'first_combat': "if it's your main phase, …", "if it's your combat phase, …", "if it's the
//           first combat phase of the turn, …" (nothing happens otherwise)
//   unread  the words, when not understood (the handler records a gap and does nothing).

const { lc, num, sentences } = require('./clauses');
const VERB = /\badditional combat phases?\b/;

function readWords(s) {
  let m, onlyIn = null;
  s = s.replace(/^then /, '').replace(/^if you (?:do|pay), /, '').replace(/^.*?\band (?=after this phase\b)/, '').trim();
  let yours = false, untapSelf = false;
  // T326 (The Incredible Hulk): "If he's attacking, untap him and there is an additional combat phase after this phase.": the branch's
  // condition is the attack test; this effect untaps the source too (rd.untapSelf; effects.js OPS.extra_combat)
  if ((m = /^if (?:he|she|it)(?:'s| is) attacking, untap (?:him|her|it) and (?=there is )/.exec(s))) { untapSelf = true; s = s.slice(m[0].length); }
  if ((m = /^if it'?s (your main phase|your combat phase|the first combat phase of (?:the|your) turn), /.exec(s))) { onlyIn = /main/.test(m[1]) ? 'main' : /first/.test(m[1]) ? 'first_combat' : 'combat'; yours = /\byour\b/.test(m[1]); s = s.slice(m[0].length); }
  const r = readWords2(s, onlyIn); if (r && yours) r.yours = true; if (r && untapSelf) r.untapSelf = true;   // (T5: "your" phase: the controller's own turn)
  return r;
}
function readWords2(s, onlyIn) {
  let m;
  const tail = '(an|one|two|three) additional combat phases?(,? followed by an additional main phase)?';
  if ((m = new RegExp('^after this (?:main |combat )?phase, there(?: is| are|\'s) ' + tail + '$').exec(s))) return { n: num(m[1]), main: !!m[2], where: 'now', onlyIn };
  if ((m = new RegExp('^there(?: is| are|\'s) ' + tail.replace('(,? followed', ' after this phase(,? followed') + '$').exec(s))) return { n: num(m[1]), main: !!m[2], where: 'now', onlyIn };
  if ((m = new RegExp('^after the first combat phase this turn, there(?: is|\'s) ' + tail + '$').exec(s))) return { n: num(m[1]), main: !!m[2], where: 'after_first_combat', onlyIn };
  if ((m = new RegExp('^after the second main phase this turn, there(?: is|\'s) ' + tail + '$').exec(s))) return { n: num(m[1]), main: !!m[2], where: 'after_main2', onlyIn };
  return null;
}

function read(e, a, def) {
  if (!e || e.op !== 'extra_combat') return null;
  const own = lc(e.text).replace(/\.$/, '');
  let s = own && VERB.test(own) ? own : '';
  if (a && a.text) { const hit = sentences(a.text).map(x => x.replace(/\.$/, '')).filter(x => VERB.test(x) && !/"/.test(x)); if (hit.length === 1 && (!s || hit[0].includes(s) || s.includes('after this'))) s = hit[0]; }
  // an emblem's quoted ability (Zariel, Archduke of Avernus: "… After this phase, there is an additional combat phase."): the
  // words inside the quotes; the emblem itself is grant_ability's
  if (!s && a && a.text && e.inGrant !== false) { const q = /"([^"]+)"/.exec(String(a.text)); const hit = q ? sentences(q[1]).map(x => x.replace(/\.$/, '')).filter(x => VERB.test(x)) : []; if (hit.length === 1) s = hit[0]; }
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = (s && readWords(s)) || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  // T5: the data filed the phase test as the effect's condition too ("If it's your combat phase", Great Train Heist): the reader's
  // onlyIn (effects.js extra_combat) is that test
  if (rd.onlyIn && e.condition && /^if it'?s (?:your main phase|your combat phase|the first combat phase of (?:the|your) turn)\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'extra_combat') read(e, a, def);
  }
  return def;
}
module.exports = { read, parse, readWords };
