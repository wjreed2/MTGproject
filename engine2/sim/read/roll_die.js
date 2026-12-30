'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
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
const MOD = { 'the greatest power among creatures you control': 'max_power', "that spell's mana value": 'that_mv', 'the number of cards in your hand': 'hand' };
const VERB = /\brolls? (?:a|one|two|three|\d+) (?:d\d+|(?:four|six|eight|ten|twelve|twenty)-sided di(?:e|ce))\b|\broll (?:one or more|that many) (?:planar )?dice\b|\bplanar die\b|\breroll one or more dice\b|\bincrease or decrease the result by 1\b|\bwould roll one or more dice this turn\b/;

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
  if ((m = /^roll (a|one|two|three|\d+) (?:d(\d+)|(four|six|eight|ten|twelve|twenty)-sided di(?:e|ce))( and ignore the lower roll)?(?: and (add|subtract) (.+?)| and (?!add |subtract ).+)?$/.exec(s))) {
    const n = NUM[m[1]] || +m[1], sides = m[2] ? +m[2] : SIDES[m[3]];
    if (m[4] && n !== 2) return null;
    const rd = { form: 'roll', n, sides, keep: m[4] ? 'high' : null };
    // "and add the greatest power among creatures you control" (Wyll's Reversal), "and add that spell's mana value" (Gale's
    // Redirection), "and subtract the number of cards in your hand" (The Deck of Many Things): the result is the roll changed (706.2)
    if (m[5]) { const what = MOD[m[6]]; if (!what) return null; rd.mod = { sign: m[5] === 'add' ? 1 : -1, what }; }
    return rd;
  }
  // "each player rolls a d20" (Chaos Dragon): every player rolls; who had the highest result is remembered for what follows
  if ((m = /^each player rolls a d(\d+)$/.exec(s))) return { form: 'each', n: 1, sides: +m[1] };
  // "you may pay {1} to reroll one or more dice you rolled" (Monitor Monitor, once each turn): def.diceReroll
  if (/^reroll one or more dice you rolled$/.test(s)) return { form: 'reroll' };
  // "increase or decrease the result by 1" after removing a +1/+1 counter (Xenosquirrels): def.diceAdjust
  if (/^increase or decrease the result by 1$/.test(s)) return { form: 'adjust' };
  // (T326 Night Shift of the Living Dead: "after you roll a die, you may pay 1 life. if you do, …" once each turn: def.diceLifeAdjust)
  if (/^after you roll a die, you may pay 1 life\. if you do, increase or decrease the result by 1\. do this only once each turn$/.test(s)) return { form: 'adjust_life' };
  // Squid Fire Knight: one more die for that player's next roll this turn; the Knight's controller ignores one (T326 Bamboozling Beeble: "… plus one and you choose …")
  if (/^the next time target player would roll one or more dice this turn, instead they roll that many dice plus one,? (?:then|and) you choose one of those rolls to ignore$/.test(s)) return { form: 'next_extra' };
  return null;
}

function read(e, a, def) {
  if (!e || e.op !== 'roll_die') return null;
  const own = lc(e.text).replace(/\.$/, '').replace(/\.\s+\d+\s*[—|].*$/, '');   // (e2 Six-Sided Die: the result rows filed in the roll's own words)
  let s = own && VERB.test(own) ? own : '';
  if (!s && a && a.text) { const hit = sentences(String(a.text).split('\n')[0]).map(x => x.replace(/\.$/, '')).filter(x => VERB.test(x)); if (hit.length === 1) s = hit[0]; }
  if (a && a.kind === 'replacement' && a.text) s = lc(a.text).replace(MN.HEAD, MN.cut).replace(/\.$/, '');
  if (!s && !lc(a && a.text) && !own && e.sides > 0) s = 'roll a d' + e.sides;   // no words anywhere: the data's fields alone
  const key = s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  let rd = (s && readWords(s)) || { unread: s || lc(a && a.text) || '(no words)' };
  if (rd.form === 'roll') {
    const opts = e.modes && e.modes.options;
    if (opts && opts.length) { const t = opts.map(o => rangeOf((o && o[0] && o[0].text) || '')); rd.table = e.rdTable || (t.every(Boolean) ? t : tableOf(a && a.text, opts.length)); if (!rd.table) rd = { unread: 'die result table: ' + s }; }
    else rd.table = null;
  }
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

// T326 (Contact Other Plane, Arcane Investigator, Herald of Hadar): "Roll a d20." with its result table, which the data filed as a
// modal with one option per row (most of the rows' words lost): the ability's own lines give the rows, one per option, in order.
// fromModal makes it the roll it is (op roll_die, e.sides; read below takes the rows from tableOf when the options carry none).
function tableOf(at, n) {
  const ls = String(at || '').split('\n').map(x => x.trim());
  if (!ls.length || !/(?:^|[.:]\s|—\s)roll a (?:d(\d+)|six-sided die)\.?$/i.test(ls[0])) return null;   // (e2 Six-Sided Die: "roll a six-sided die", a d6)
  const rows = ls.slice(1).map(rangeOf);
  return rows.length === n && rows.every(Boolean) ? rows : null;
}
function fromModal(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  for (const k of ['statics', 'triggers', 'activated', 'loyaltyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a || !a.text) continue;
    for (const e of listOf(a.effects, [])) {
      if (!e || e.op !== 'modal' || !e.modes || !Array.isArray(e.modes.options) || e.sides) continue;
      const m = /roll a (?:d(\d+)|(six)-sided die)\.?$/i.exec(String(a.text).split('\n')[0].trim());
      if (m && tableOf(a.text, e.modes.options.length)) { e.op = 'roll_die'; e.sides = m[2] ? 6 : +m[1]; }
    }
    // the rows' "1—9 | " is the table's, not the words of the steps under it (Scion of Stygia's "1—9 | Tap that creature.",
    // Mathise's "20 | Copy that spell."): the table is kept on the roll (e.rdTable) and each step reads its own words
    for (const e of listOf(a.effects, [])) {
      if (!e || e.op !== 'roll_die' || !e.modes || !Array.isArray(e.modes.options) || Object.prototype.hasOwnProperty.call(e, 'rdTable')) continue;
      const opts = e.modes.options.map(o => [].concat(o));
      const fromOpts = opts.map(o => { const x = o.find(y => y && y.text && rangeOf(y.text)); return x ? rangeOf(x.text) : null; });
      const t = fromOpts.every(Boolean) ? fromOpts : tableOf(a.text, opts.length);
      Object.defineProperty(e, 'rdTable', { value: t, enumerable: false, writable: true, configurable: true });
      if (!t) continue;
      for (const o of opts) for (const y of o) if (y && typeof y.text === 'string' && ROW.test(y.text)) y.text = y.text.replace(ROW, '');
    }
  }
  return def;
}
const ROW = /^\s*(?:\d+\s*[—–-]\s*\d+|\d+ or \d+|\d+ or (?:less|more|greater)|\d+\+?)\s*\|\s*/;

const DIE_REVEAL = /^whenever you roll a die, you may reveal the top card of your library\. do this only once each turn\.?$/i;
const DIE_REVEAL_PLAY = /^whenever you reveal a card with mana value less than the result this way, you may exile it\. if you do, you may play it this turn\.?$/i;
function byRoll(a) { for (const e of (a && a.effects) || []) if (e && ['reveal', 'exile', 'play_from_zone'].includes(e.op)) { Object.defineProperty(e, 'rdBy', { value: 'roll_die', enumerable: false, writable: true, configurable: true }); Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'roll_die' }, enumerable: false, writable: true, configurable: true }); } }
function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  def.diceAdvantage = false; def.planarAdvantage = false; def.diceReroll = false; def.diceAdjust = false;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    // T326 (Priority Boarding): "Whenever you roll a die, you may reveal the top card of your library. Do this only once each turn." and
    // "Whenever you reveal a card with mana value less than the result this way, you may exile it. If you do, you may play it this turn."
    // filed as two statics: the roll's own once-a-turn reveal (def.dieRevealPlay; effects.js rollDiceN)
    if (k === 'statics' && DIE_REVEAL.test(String(a.text || '').trim()) && (def.statics || []).some(r => r && r.a && DIE_REVEAL_PLAY.test(String(r.a.text || '').trim()))) { def.dieRevealPlay = true; byRoll(a); for (const r of def.statics) if (r && r.a && DIE_REVEAL_PLAY.test(String(r.a.text || '').trim())) byRoll(r.a); }
    for (const e of listOf(a.effects, [])) if (e.op === 'roll_die') { const rd = read(e, a, def); if (rd && rd.form === 'advantage') def.diceAdvantage = true; if (rd && rd.form === 'planar_advantage') def.planarAdvantage = true; if (rd && rd.form === 'reroll') def.diceReroll = true; if (rd && rd.form === 'adjust') def.diceAdjust = true; if (rd && rd.form === 'adjust_life') def.diceLifeAdjust = true; }
  }
  return def;
}
module.exports = { read, parse, readWords, rangeOf, fromModal, tableOf };
