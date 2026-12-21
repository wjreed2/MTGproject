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
  s = s.replace(/^then /, '').replace(/^(?:if [^,]*|when you do|otherwise), /, '').replace(/^.*?(?:\band|,) (?=(?:you|target player|target opponent) (?:become|becomes|take|takes) the (?:monarch|initiative)\b)/, '').trim();
  const m = P.re.exec(s);
  if (!m) return null;
  return { who: m[1] === 'you' ? 'you' : m[1] === 'target player' ? 'target_player' : 'target_opponent' };
}
// c5c34c (Starscream, Seeker Leader): "Whenever ~ deals combat damage to a player, [if there is no monarch,] that player becomes the
// monarch": who 'that', the damaged player (effects.js crownWho: ctx.evt.opp)
const THAT_DAMAGED = /^whenever [^,]*\bdeals? combat damage to a player, (?:if there is no monarch, )?that player becomes the monarch\.?$/;

function read(e, a, def) {
  if (!e || !PART[e.op]) return null;
  const P = PART[e.op];
  const own = lc(e.text).replace(/\.$/, '');
  let s = own && P.verb.test(own) ? own : '';
  // its own words or the ability: the one sentence that makes someone the monarch / gives the initiative ("you can't become
  // the monarch this turn" is a restriction, not this)
  const pick = t => sentences(t).map(x => x.replace(/\.$/, '')).filter(x => P.verb.test(x) && !/"/.test(x) && !/\bcan'?t\b/.test(x));
  // several such sentences ("... if you're the monarch. Otherwise, you become the monarch."): the one that reads
  const one = h => { if (h.length === 1) return h[0]; const r = h.filter(x => readWords(e.op, x)); return r.length === 1 ? r[0] : null; };
  if (s && /\.\s/.test(s)) { const h = one(pick(s)); s = h || s; }
  if (!s && a && a.text) { const hit = one(pick(a.text)); if (hit) s = hit; }
  // no words anywhere (an effect built from the data's fields alone): the fields say it
  if (!s && !lc(a && a.text) && (!e.target || !e.target.who || e.target.who === 'you')) s = e.op === 'take_initiative' ? 'you take the initiative' : 'you become the monarch';
  const key = e.op + '|' + s + '|' + ((def && def.name) || '');
  if (e.rd && e.rd.key === key) return e.rd;
  const rd = (s && readWords(e.op, s)) || (e.op === 'become_monarch' && s === 'that player becomes the monarch' && THAT_DAMAGED.test(lc(a && a.text)) ? { who: 'that' } : null) || { unread: s || lc(a && a.text) || '(no words)' };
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
    // a granted ability in quotes ('Slivers you control have "When this creature enters, ... you become the monarch."'):
    // its effects are read against the granted ability's own words, the grant's text
    for (const g of listOf(a.effects, [])) if (g.op === 'grant_ability' && g.text && g.sub) for (const e of listOf(g.sub, [])) if (PART[e.op]) read(e, { text: g.text }, def);
  }
  return def;
}
module.exports = { read, parse, readWords };
