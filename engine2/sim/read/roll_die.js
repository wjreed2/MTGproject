'use strict';
// Reader for the part roll_die (P26c, 10 Dec): how many dice of how many sides, which result counts, and the result table
// (706), read once when the card is loaded. effects.js OPS.roll_die and rollDiceN read e.rd / def.diceAdvantage only:
//
//   form   'planar'     "roll the planar die" (901.3a, 901.9: no plane in a Commander game, so no face does anything;
//                       abilities that trigger on rolling dice still trigger, 706.7 / 901.9d, with no number)
//          'planar_advantage'  Ichor Elixir (def.planarAdvantage)
//          'roll'       "roll a d20", "roll a six-sided die", "roll two d20 and ignore the lower roll" (rd.keep 'high')
//          'advantage'  "if you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll"
//                       (Barbarian Class, Wyll, Pixie Guide: def.diceAdvantage)
//   sides, n, keep
//   table  the result table: [[lo, hi], …] one per mode option ("1—9 |", "20 |", "1 or 2 —", "9 or less |", "10 or more |"),
//          or null (the result is read by what follows: "equal to the result", "where X is the result")
//   unread the words, when not understood (the handler records a gap and does nothing): results with something
//          added or subtracted, each player rolls, rerolls and changed results, "the next time … would roll".

const { lc, sentences } = require('./clauses');
const SIDES = { four: 4, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 };
const NUM = { a: 1, one: 1, two: 2, three: 3 };
const VERB = /\brolls? (?:a|one|two|three|\d+) (?:d\d+|(?:four|six|eight|ten|twelve|twenty)-sided di(?:e|ce))\b|\broll (?:one or more|that many) (?:planar )?dice\b|\bplanar die\b/;

function rangeOf(t) {
  const s = lc(t);
  let m;
  if ((m = /^(\d+)\s*[—–-]\s*(\d+)\s*[|—]/.exec(s))) return [+m[1], +m[2]];
  if ((m = /^(\d+) or (\d+)\s*[|—]/.exec(s))) return [+m[1], +m[2]];
  if ((m = /^(\d+) or less\s*[|—]/.exec(s))) return [-Infinity, +m[1]];
  if ((m = /^(\d+)(?:\+| or (?:more|greater))\s*[|—]/.exec(s))) return [+m[1], Infinity];
  if ((m = /^(\d+)\s*[|—]/.exec(s))) return [+m[1], +m[1]];
  return null;
}

function readWords(s) {
  let m;
  s = s.replace(/^.*?(?:,? then|, and) (?=roll )/, '').replace(/^then /, '').trim();
  if (/^if you would roll one or more dice, instead roll that many dice plus one and ignore the lowest roll$/.test(s)) return { form: 'advantage' };
  // the planar die (901.3a: one Planeswalker face, one chaos face, four blank); Ichor Elixir's replacement rolls one more
  // and ignores one (706.6: an ignored roll never happened)
  if (/^roll the planar die$/.test(s)) return { form: 'planar', n: 1 };
  if (/^if you would roll one or more planar dice, instead roll that many planar dice plus one and ignore one$/.test(s)) return { form: 'planar_advantage' };
  if ((m = /^roll (a|one|two|three|\d+) (?:d(\d+)|(four|six|eight|ten|twelve|twenty)-sided di(?:e|ce))( and ignore the lower roll)?(?: and (?!add |subtract ).+)?$/.exec(s))) {
    const n = NUM[m[1]] || +m[1], sides = m[2] ? +m[2] : SIDES[m[3]];
    if (m[4] && n !== 2) return null;
    return { form: 'roll', n, sides, keep: m[4] ? 'high' : null };
  }
  return null;
}

function read(e, a, def) {
  if (!e || e.op !== 'roll_die') return null;
  const own = lc(e.text).replace(/\.$/, '');
  let s = own && VERB.test(own) ? own : '';
  if (!s && a && a.text) { const hit = sentences(String(a.text).split('\n')[0]).map(x => x.replace(/\.$/, '')).filter(x => VERB.test(x)); if (hit.length === 1) s = hit[0]; }
  if (a && a.kind === 'replacement' && a.text) s = lc(a.text).replace(/^[a-z' ]+ — /, '').replace(/\.$/, '');
  if (!s && !lc(a && a.text) && !own && e.sides > 0) s = 'roll a d' + e.sides;   // no words anywhere: the data's fields alone
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  let rd = (s && readWords(s)) || { unread: s || lc(a && a.text) || '(no words)' };
  if (rd.form === 'roll') {
    const opts = e.modes && e.modes.options;
    if (opts && opts.length) { const t = opts.map(o => rangeOf((o && o[0] && o[0].text) || '')); rd.table = t.every(Boolean) ? t : null; if (!rd.table) rd = { unread: 'die result table: ' + s }; }
    else rd.table = null;
  }
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  def.diceAdvantage = false; def.planarAdvantage = false;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === 'roll_die') { const rd = read(e, a, def); if (rd && rd.form === 'advantage') def.diceAdvantage = true; if (rd && rd.form === 'planar_advantage') def.planarAdvantage = true; }
  }
  return def;
}
module.exports = { read, parse, readWords, rangeOf };
