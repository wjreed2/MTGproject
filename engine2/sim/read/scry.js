'use strict';
// Reader for the parts scry (701.22) and surveil (701.25) (P46, 10 Dec): every wording decision about an effect the card
// data files as op `scry` or `surveil` is made here, once, when the card is loaded (read/surveil.js is this reader for op
// surveil). The handler (effects.js scryLike) reads only the fields under `e.rd`:
//
//   form   'scry' | 'surveil'  each player `who` (read/draw.js's vocabulary: 'you' | 'target_player' | 'target_opponent' |
//                      'each_player' | 'each_opponent' | 'that') looks at the top `n` cards of their library ('data': the
//                      data's amount, filter.js quantity) and puts any number of them on the bottom in any order and the
//                      rest on top in any order (scry), or into their graveyard and the rest on top in any order
//                      (surveil). `may`: each such player chooses whether to (the person is asked)
//          'arrange'   (T243) "look at the top N cards of your library, then put them back in any order": no scry; the
//                      looker orders them on top (effects.js scryLike)
//          'unread'    not understood (the handler records a gap and does nothing)
//   unread  the words, when not understood
//   key, words   what it was read from

const { lc, listOf, assign, num } = require('./clauses');

const SUBJ = { '': 'you', you: 'you', 'target player': 'target_player', 'target opponent': 'target_opponent', 'each player': 'each_player', 'each opponent': 'each_opponent', 'that player': 'that', they: 'that' };

function readWords(w, op, e, a) {
  const verb = op === 'scry' ? 'scr(?:y|ies)' : 'surveils?';
  // the one clause that scries / surveils ("draw a card, then scry 2"; "you gain 2 life and scry 2"; "if you do, scry 2" under
  // its branch): read/mill.js clauseOf
  let s = require('./mill').clauseOf(w, new RegExp('\\b' + verb + '\\b'), e, a);
  if (s == null) return null;
  s = s.replace(/,$/, '');
  // T213: the trigger's own head left in the clause by the data's split ("bats, birds, and/or mice you control enter, scry 1",
  // Valley Questcaller): the words before the last comma are the tail of the ability's "Whenever …" head
  if (a && a.kind === 'triggered') { const h = new RegExp('^([^.]+), ((?:may )?' + verb + ' \\w+)$').exec(s), at = lc(a.text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[a-z' -]+ — /, '');
    if (h && !/\b(?:target|each|that)\b/.test(h[1]) && new RegExp('^when(?:ever)? [^.]*?' + h[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ', ' + h[2] + '(?:[.]|$)').test(at)) s = h[2]; }
  const m = new RegExp('^(?:(.*?) )?(may )?' + verb + ' (\\w+)(?:, where x is (.+))?$').exec(s);
  if (!m) return null;
  const who = SUBJ[(m[1] || '').trim()];
  if (!who) return null;
  if (m[3] !== 'x' && !/^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)$/.test(m[3])) return null;
  return { form: op, who, n: 'data', may: !!m[2] };
}

function read(e, a, def) {
  if (!e || (e.op !== 'scry' && e.op !== 'surveil')) return null;
  const op = e.op, own = lc(e.text).replace(/\.$/, '');
  const key = own + '|' + lc(a && a.text).length + '|' + ((e.target && e.target.who) || '') + '|' + lc(e.condition && e.condition.text);
  if (e.rd && e.rd.key === key) return e.rd;
  const vre = op === 'scry' ? /\bscr(?:y|ies)\b/ : /\bsurveils?\b/;
  let cl = null;
  if (!vre.test(own) && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) { const got = assign(a, op, vre).get(e); cl = got ? got.clause : null; }
  const words = (vre.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  const rd = { key, words, form: null };
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  // T243: "look at the top N / X cards of your library, then put them back in any order" filed as op scry (Sage Owl,
  // Soothsaying): no scry (701.22: nothing goes to the bottom, no scry event); the looker orders them on top (401.4). form
  // 'arrange' (effects.js scryLike, op scry only)
  let m2 = null;
  let r = op === 'scry' && /^(?:you may )?look at the top (?:\w+ cards|card) of your library,? (?:then )?put (?:them|it) back in any order$/.test(words)
    ? { form: 'arrange', who: 'you', n: 'data', may: /^you may\b/.test(words) } : null;
  // T243: "You may look at an additional two cards each time you surveil" (Enhanced Surveillance, a permanent's static): each
  // surveil of its controller looks at that many more (701.25a: any number of them go to the graveyard, the rest back on top;
  // looking at more never takes a choice away, so the AI and the person both take it). form 'more' (effects.js scryLike)
  if (!r && op === 'surveil' && a && a.kind === 'static' && (m2 = /^you may look at an additional (\w+) cards? each time you surveil$/.exec(words)) && num(m2[1]))
    r = { form: 'more', who: 'you', more: num(m2[1]), may: false };
  if (!r) r = words ? readWords(words, op, e, a) : null;
  // no words of its own and none in the ability (an older IR effect): the data's fields only
  if (!r && !own && !(cl && vre.test(cl)) && (!e.target || e.target.who === 'you' || !e.target.who) && e.n && (e.n.kind === 'fixed' || e.n.kind === 'x')) r = { form: op, who: 'you', n: 'data', may: false, fieldsOnly: true };
  Object.assign(rd, r || { form: 'unread', unread: words || '(no words)' });
  return rd;
}

function parse(def, op) {
  if (!def) return def;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    for (const e of listOf(a.effects, [])) if (e.op === (op || 'scry')) read(e, a, def);
  }
  return def;
}

// The triggers on event 'scry_or_surveil' (Game#_emit reads these fields only, P46):
//   kinds  ['scry'] | ['surveil'] | ['scry', 'surveil']   "whenever you scry", "whenever you surveil", "… scry or surveil"
//   bottom true: "whenever you choose to put one or more cards on the bottom of your library while scrying" (The Temporal Anchor)
//   unread the words, when not understood
function trigger(rec) {
  const a = rec && (rec.a || rec); if (!a) return null;
  if (a._rdScryT !== undefined) return a._rdScryT;
  const head = lc(a.text).replace(/^[^—]*— /, '').split(',')[0].trim();
  let r;
  if (/^whenever you scry or surveil$/.test(head)) r = { kinds: ['scry', 'surveil'] };
  else if (/^whenever you scry$/.test(head)) r = { kinds: ['scry'] };
  else if (/^whenever you surveil$/.test(head)) r = { kinds: ['surveil'] };
  else if (/^whenever you choose to put one or more cards on the bottom of your library while scrying$/.test(head)) r = { kinds: ['scry'], bottom: true };
  else r = { unread: head || '(no words)' };
  Object.defineProperty(a, '_rdScryT', { value: r, enumerable: false, writable: true, configurable: true });
  return r;
}

module.exports = { read, parse: def => parse(def, 'scry'), parseOp: parse, readWords, trigger };
