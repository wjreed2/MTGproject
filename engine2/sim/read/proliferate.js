'use strict';
// Reader for the part proliferate (P26b, 10 Dec): how many times, read once when the card is loaded (701.34). effects.js
// OPS.proliferate reads e.rd only:
//
//   form   'proliferate'  choose any number of permanents and/or players that have a counter; each gets one more counter
//                         of each kind already there (701.34a). Also "choose any number of permanents and/or players, then
//                         give each another counter of each kind already there" (Xavier Sal: the same words written out).
//          'by'           words another part reads (rd.by: 'replacement' for "proliferate twice instead")
//   n      a number (1, "twice" 2, "N times") | 'data' (the data's count: "a number of times equal to …", X)
//   unread the words, when not understood (the handler records a gap and does nothing): time travel, "add or remove a time
//          counter", one target's counters.

const { lc } = require('./clauses');
const NUM = { once: 1, twice: 2, two: 2, three: 3, four: 4, five: 5 };

function wordsOf(e, a) {
  const own = lc(e.text).replace(/\.$/, '').trim();
  if (own) return own;
  const ss = lc(a && a.text).replace(/\([^)]*\)/g, '').split(/(?<=\.)\s+|\n/).map(s => s.replace(/\.$/, '').trim()).filter(s => /\bproliferate\b/.test(s));
  return ss.length === 1 ? ss[0] : ss.length ? 'proliferate' : '';
}

function readWords(s, e) {
  let m;
  s = s.replace(/^.*?\b(?=proliferate\b)/, m0 => (/\b(?:time travel|add or remove)\b/.test(m0) ? m0 : '')).replace(/^then /, '').trim();
  if (/^proliferate$/.test(s)) return { form: 'proliferate', n: 1 };
  if ((m = /^proliferate (once|twice|two|three|four|five|\d+) times?$/.exec(s)) || (m = /^proliferate (twice)$/.exec(s))) return { form: 'proliferate', n: NUM[m[1]] || +m[1] };
  // "proliferate, then proliferate again" (Roalesk): the data files two proliferate effects, each once
  if (/^proliferate, then proliferate again$/.test(s)) return { form: 'proliferate', n: 1 };
  if (/^proliferate x times, where x is .+$/.test(s) && e.n && e.n.kind !== 'fixed') return { form: 'proliferate', n: 'data' };
  if (/^proliferate twice instead$/.test(s)) return { form: 'by', by: 'replacement' };
  if (/^proliferate (?:x times|a number of times equal to .+)$/.test(s) && e.n && e.n.kind !== 'fixed') return { form: 'proliferate', n: 'data' };
  if (/^choose any number of permanents and\/or players, then give each another counter of each kind already there$/.test(s)) return { form: 'proliferate', n: 1 };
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
