'use strict';
// Reader for the parts become_monarch and take_initiative (P26c, 10 Dec): who becomes the monarch (724) or takes the
// initiative (725), read once when the card is loaded. effects.js OPS.become_monarch / OPS.take_initiative read e.rd only:
//
//   who    'you' | 'target_player' | 'target_opponent' (chosen as it goes on the stack)
//   unread the words, when not understood (the handler records a gap and does nothing): "an opponent becomes the monarch"
//          (chosen, not targeted), granted abilities in quotes, "you can't become the monarch".
// A condition before it ("if there is no monarch, …") is the branch part's (e.condition); "and" / "then" joins are cut.

const { lc, sentences } = require('./clauses');

const PART = {
  become_monarch: { verb: /\bmonarch\b/, re: /^(you|target player|target opponent) (?:become|becomes) the monarch$/ },
  take_initiative: { verb: /\binitiative\b/, re: /^(you|target player|target opponent) (?:take|takes) the initiative(?:, .*| and .*)?$/ },
};

function readWords(op, s) {
  const P = PART[op];
  s = s.replace(/^then /, '').replace(/^(?:if [^,]*|when you do), /, '').replace(/^.*?(?:\band|,) (?=(?:you|target player|target opponent) (?:become|becomes|take|takes) the (?:monarch|initiative)\b)/, '').trim();
  const m = P.re.exec(s);
  if (!m) return null;
  return { who: m[1] === 'you' ? 'you' : m[1] === 'target player' ? 'target_player' : 'target_opponent' };
}

function read(e, a, def) {
  if (!e || !PART[e.op]) return null;
  const P = PART[e.op];
  const own = lc(e.text).replace(/\.$/, '');
  let s = own && P.verb.test(own) ? own : '';
  // its own words or the ability: the one sentence that makes someone the monarch / gives the initiative ("you can't become
  // the monarch this turn" is a restriction, not this)
  const pick = t => sentences(t).map(x => x.replace(/\.$/, '')).filter(x => P.verb.test(x) && !/"/.test(x) && !/\bcan'?t\b/.test(x));
  if (s && /\.\s/.test(s)) { const h = pick(s); s = h.length === 1 ? h[0] : s; }
  if (!s && a && a.text) { const hit = pick(a.text); if (hit.length === 1) s = hit[0]; }
  // no words anywhere (an effect built from the data's fields alone): the fields say it
  if (!s && !lc(a && a.text) && (!e.target || !e.target.who || e.target.who === 'you')) s = e.op === 'take_initiative' ? 'you take the initiative' : 'you become the monarch';
  const key = e.op + '|' + s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = (s && readWords(e.op, s)) || { unread: s || lc(a && a.text) || '(no words)' };
  rd.key = key;
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}

function parse(def) {
  if (!def) return def;
  const { listOf } = require('./clauses');
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (PART[e.op]) read(e, a, def);
  }
  return def;
}
module.exports = { read, parse, readWords };
