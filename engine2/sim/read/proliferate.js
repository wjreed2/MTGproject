'use strict';
// Reader for the part proliferate (P26b, 10 Dec): how many times, read once when the card is loaded (701.34). effects.js
// OPS.proliferate reads e.rd only:
//
//   form   'proliferate'  choose any number of permanents and/or players that have a counter; each gets one more counter
//                         of each kind already there (701.34a). Also "choose any number of permanents and/or players, then
//                         give each another counter of each kind already there" (Xavier Sal: the same words written out).
//          'by'           words another part reads (rd.by: 'replacement' for "proliferate twice instead")
//   n      a number (1, "twice" 2, "N times") | 'data' (the data's count: "a number of times equal to …", X)
//          'one'          one target permanent or player gets one more counter of each kind it has (Powerful Broker)
//          'time_travel'  701.55a: each suspended card you own and each permanent you control with a time counter: add one,
//                         remove one, or leave it (pilot.chooseTimeTravel / human.js twin)
//   unread the words, when not understood (the handler records a gap and does nothing).

const { lc } = require('./clauses');
const NUM = { once: 1, twice: 2, two: 2, three: 3, four: 4, five: 5 };

function wordsOf(e, a) {
  const own = lc(e.text).replace(/\.$/, '').trim();
  if (own) return own;
  const ss = lc(a && a.text).replace(/\([^)]*\)/g, '').split(/(?<=\.)\s+|\n/).map(s => s.replace(/\.$/, '').trim()).filter(s => /\bproliferate\b/.test(s));
  if (ss.length) return ss.length === 1 ? ss[0] : 'proliferate';
  // no "proliferate" sentence (Powerful Broker: "for each kind of counter on target permanent or player, …"): the ability's words
  return lc(a && a.text).replace(/\([^)]*\)/g, '').replace(/^\{t\}: /, '').replace(/\.? activate only as a sorcery\.?$/, '').replace(/\.$/, '').trim();
}

function readWords(s, e) {
  let m;
  // a granted loyalty ability "[0]: Proliferate" (Ichormoon Gauntlet): the ability's own words are "proliferate"
  if (/^planeswalkers you control have "\[[^\]]*\]: proliferate"/.test(s)) return { form: 'proliferate', n: 1 };
  s = s.replace(/^.*?\b(?=proliferate\b)/, m0 => (/\b(?:time travel|add or remove)\b/.test(m0) ? m0 : '')).replace(/^then /, '').trim();
  if (/^proliferate$/.test(s)) return { form: 'proliferate', n: 1 };
  if ((m = /^proliferate (once|twice|two|three|four|five|\d+) times?$/.exec(s)) || (m = /^proliferate (twice)$/.exec(s))) return { form: 'proliferate', n: NUM[m[1]] || +m[1] };
  // "proliferate, then proliferate again" (Roalesk): the data files two proliferate effects, each once
  if (/^proliferate, then proliferate again$/.test(s)) return { form: 'proliferate', n: 1 };
  if (/^proliferate x times, where x is .+$/.test(s) && e.n && e.n.kind !== 'fixed') return { form: 'proliferate', n: 'data' };
  if (/^proliferate twice instead$/.test(s)) return { form: 'by', by: 'replacement' };
  if (/^proliferate (?:x times|a number of times equal to .+)$/.test(s) && e.n && e.n.kind !== 'fixed') return { form: 'proliferate', n: 'data' };
  if (/^choose any number of permanents and\/or players, then give each another counter of each kind already there$/.test(s)) return { form: 'proliferate', n: 1 };
  // "For each kind of counter on target permanent or player, give that permanent or player another counter of that kind"
  // (Powerful Broker, Skyship Plunderer): proliferate for one target, chosen as it goes on the stack (form 'one')
  if (/^for each kind of counter on target permanent or player, give that permanent or player another counter of that kind$/.test(s)) return { form: 'one' };
  // Time travel (701.55a): "for each suspended card you own and each permanent you control with a time counter on it, you may
  // add or remove a time counter" (Rotating Fireplace; The Tenth Doctor's "Time travel three times" is a repeat around it)
  if (/^time travel$/.test(s) || (/^you may add or remove a time counter$/.test(s) && e && e.counter_kind === 'time')) return { form: 'time_travel' };
  return null;
}

function read(e, a, def) {
  if (!e || e.op !== 'proliferate') return null;
  const s = wordsOf(e, a);
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = readWords(s, e) || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'proliferate') read(e, a, def);
  }
  return def;
}
module.exports = { read, parse, readWords, wordsOf };
