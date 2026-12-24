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
//          'unread'    not understood (the handler records a gap and does nothing)
//   unread  the words, when not understood
//   key, words   what it was read from

const { lc, listOf, assign } = require('./clauses');

const SUBJ = { '': 'you', you: 'you', 'target player': 'target_player', 'target opponent': 'target_opponent', 'each player': 'each_player', 'each opponent': 'each_opponent', 'that player': 'that', they: 'that' };

function readWords(w, op, e, a) {
  const verb = op === 'scry' ? 'scr(?:y|ies)' : 'surveils?';
  // the one clause that scries / surveils ("draw a card, then scry 2"; "you gain 2 life and scry 2"; "if you do, scry 2" under
  // its branch): read/mill.js clauseOf
  // T344: "you and each opponent who voted for a choice you voted for may scry 2" (Model of Unity, after a vote: read/vote.js),
  // the whole sentence (the clause split below would cut it at "and")
  { const vm = new RegExp('^you and each opponent who voted for a choice you (?:didn\'?t vote|voted) for (may )?' + verb + ' (\\d+|one|two|three|four|five)$').exec(String(w || '').trim().replace(/\.$/, ''));
    if (vm) return { form: op, who: 'you_and_voted', voted: require('./vote').votedWords(w), n: 'data', may: !!vm[1] }; }
  // e2 (Boing!): "scry a number of cards equal to the result": the die just rolled (filter.js the result, ctx.dice)
  if (op === 'scry' && /^scry a number of cards equal to the result$/.test(String(w || '').trim().replace(/\.$/, ''))) return { form: op, who: 'you', n: 'data', may: false };
  // T326 (Sphinx of Foresight): "You may reveal this card from your opening hand. If you do, scry 3 at the beginning of your first
  // upkeep.": a delayed scry made before the game (Game#openingHandActions: its branch's sub at your first upkeep)
  if (op === 'scry' && /^if you do, scry (?:\d+|one|two|three|four|five) at the beginning of your first upkeep$/.test(String(w || '').trim().replace(/\.$/, '')) && /^you may reveal this card from your opening hand\. if you do, scry \w+ at the beginning of your first upkeep\.?$/.test(lc(a && a.text).trim())) return { form: op, who: 'you', n: 'data', may: false, opening: true };
  let s = require('./mill').clauseOf(w, new RegExp('\\b' + verb + '\\b'), e, a);
  if (s == null) return null;
  s = s.replace(/,$/, '');
  // T213: the trigger's own head left in the clause by the data's split ("bats, birds, and/or mice you control enter, scry 1",
  // Valley Questcaller): the words before the last comma are the tail of the ability's "Whenever …" head
  if (a && a.kind === 'triggered') { const h = new RegExp('^([^.]+?), ((?:may )?' + verb + ' \\w+(?:, where x is [^.]+)?)$').exec(s), at = lc(a.text).replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[a-z' -]+ — /, '');
    // (T319: with its "where X is …" tail, and the whole head when the clause starts with it: "when you spend this mana to cast your
    // commander, scry x, where x is …", Study Hall)
    if (h && !/\b(?:target|each|that)\b/.test(h[1]) && new RegExp('^(?:when(?:ever)? [^.]*?)?' + h[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ', ' + h[2] + '(?:[.]|$)').test(at)) s = h[2]; }
  const m = new RegExp('^(?:(.*?) )?(may )?' + verb + ' (\\w+)(?:, where x is (.+))?$').exec(s);
  if (!m) return null;
  const who = SUBJ[(m[1] || '').trim()];
  if (!who) return null;
  // T326: "… then an opponent creates two Treasure tokens and they scry 2" (Ingenious Mastery): "they" are the opponent chosen
  // as it resolves for the clause before (read/create_token.js who 'chosen_opp'; effects.js thatSeat -> chooseOppNow reuses it)
  if (who === 'that' && /^they$/.test((m[1] || '').trim()) && a && /\ban opponent creates [^.]*? and they scry\b/.test(lc(a.text)) && !/\btarget\b/.test(lc(a.text))) return { form: op, who, thatIs: 'chosen', n: 'data', may: !!m[2] };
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
  let words = (vre.test(own) ? own : lc(cl || own)).replace(/\.$/, '');
  // mix17 (Way of the Healer: 'Planeswalkers you control have "[−2]: … Surveil 1."'): the last clause of a quoted grant keeps its closing quote
  if (/^[^"]*\.?"$/.test(words) && vre.test(words)) words = words.replace(/\.?"$/, '');
  // e2 (Victor, Valgavoth's Seneschal): "surveil 2 if this is the first time this ability has resolved this turn": the trailing
  // words are the effect's own condition (e.condition, read and checked by the branch reader / runList), not the surveil's
  { const ct = lc(e.condition && e.condition.text).replace(/\.$/, '').trim(); if (ct && /^if /.test(ct) && words.endsWith(' ' + ct)) words = words.slice(0, -ct.length - 1); }
  // T326 (Candlestick: 'Equipped creature gets +1/+1 and has "Whenever this creature attacks, surveil 2."'): the effect under the
  // static's grant is the quoted ability's; with the verb only inside the quotes, its words are that ability's, past its trigger head
  { const q = /"([^"]*)"/.exec(words); if (q && vre.test(q[1]) && !vre.test(words.replace(/"[^"]*"/g, ' '))) { let w2 = q[1].replace(/\.$/, ''); const h = /^when(?:ever)? [^,]+, (.+)$/.exec(w2); if (h) w2 = h[1]; words = w2; } }
  // T326 (Tocasia, Dig Site Mentor: 'Creatures you control have … "{T}: Surveil 1."'): the effect under a granted activated
  // ability: its words past the granted ability's cost (the cost is the grant's, read/grant_ability.js)
  if (a && Array.isArray(a.effects) && listOf(a.effects, []).some(x => x && x.op === 'grant_ability' && x.granted && x.granted.kind === 'activated' && (x.sub || []).includes(e))) words = words.replace(/^(?:\{[^}]+\}(?:, )?)+: /, '');
  // e2 (Boing!): the scry under a branch whose condition leads its words ("if the result is 3 or less, scry a number of cards equal
  // to the result"): the branch checks the condition (runList), the scry is the rest
  if (a && Array.isArray(a.effects)) { const par = listOf(a.effects, []).find(x => x && x.op === 'branch' && Array.isArray(x.sub) && x.sub.includes(e) && x.condition);
    const ct = par && lc(par.condition.text).replace(/\.$/, '').trim(); if (ct && /^if /.test(ct) && words.startsWith(ct + ', ') && vre.test(words.slice(ct.length + 2).split(/[ ,]/).slice(0, 2).join(' '))) words = words.slice(ct.length + 2);
    // T326 (Plan the Heist: "Surveil 3 if you have no cards in hand."): the branch's condition trails the words
    else if (ct && /^if /.test(ct) && words.endsWith(' ' + ct) && vre.test(words.slice(0, -ct.length - 1))) words = words.slice(0, -ct.length - 1); }
  // T326 (Precognitive Perception: "Draw three cards. / Addendum — If you cast this spell during your main phase, instead scry 3,
  // then draw three cards."): the branch replaces the effect before it (effects.js runList "instead"); the scry, then that
  // effect again (rd.thenPrev: effects.js scryLike)
  let thenPrev = false;
  if (a && Array.isArray(a.effects)) { const bi = a.effects.findIndex(x => x && x.op === 'branch' && Array.isArray(x.sub) && x.sub.length === 1 && x.sub[0] === e && x.condition);
    const prev = bi > 0 ? a.effects[bi - 1] : null, im = new RegExp('^instead (' + (op === 'scry' ? 'scry' : 'surveil') + ' (?:\\d+|one|two|three|four|five)), then (.+)$').exec(words);
    if (im && prev && prev.op !== 'branch' && lc(prev.text).replace(/\.$/, '').trim() === im[2]) { words = im[1]; thenPrev = true; } }
  const rd = { key, words, form: null };
  Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true });
  let r = words ? readWords(words, op, e, a) : null;
  if (r && thenPrev) r = Object.assign({}, r, { thenPrev: true });
  // e2 (Cryptic Annelid): "scry 1, then scry 2, then scry 3": one sentence over three scry effects of the ability, each its own
  // number in order (the data's n)
  if (!r && op === 'scry' && /^scry (\w+)(?:, then scry \w+)+$/.test(words) && a && Array.isArray(a.effects)) {
    const ns = words.split(/, then /).map(x => x.replace(/^scry /, '')), NW = { one: 1, two: 2, three: 3, four: 4, five: 5 }, val = x => NW[x] || (/^\d+$/.test(x) ? +x : null);
    const sc = a.effects.filter(x => x && x.op === 'scry');
    if (sc.length === ns.length && sc.every((x, i) => x.n && x.n.kind === 'fixed' && x.n.value === val(ns[i]))) r = { form: op, who: 'you', n: 'data', may: false };
  }
  // no words of its own and none in the ability (an older IR effect): the data's fields only
  if (!r && !own && !(cl && vre.test(cl)) && (!e.target || e.target.who === 'you' || !e.target.who) && e.n && (e.n.kind === 'fixed' || e.n.kind === 'x')) r = { form: op, who: 'you', n: 'data', may: false, fieldsOnly: true };
  // T224: "You may look at an additional two cards each time you surveil" (Enhanced Surveillance): a static of a permanent;
  // effects.js scryCards looks at that many more for its controller's surveils (the surveil's own number is unchanged)
  { const m = op === 'surveil' && a && a.kind === 'static' && /^you may look at an additional (one|two|three|four|\d+) cards? each time you surveil$/.exec(words);
    if (!r && m) r = { form: 'more', who: 'you', more: require('./clauses').num(m[1]) }; }
  // T224: "Look at the top X cards of your library, then put them back in any order" filed as a scry (Soothsaying): no scry
  // (701.22), the look-at reader's 'top' with back 'any' (read/reveal.js); effects.js scryLike runs it as that look (peek)
  if (!r && op === 'scry' && /^look at the top \w+ cards? of your library,? then put them back in any order$/.test(words)) {
    const le = { op: 'look_at', text: e.text, n: e.n, target: e.target };
    const lr = require('./reveal').read(le, a, def);
    if (lr && lr.form === 'top' && lr.back === 'any' && !lr.unread) { r = { form: 'look', who: 'you' }; Object.defineProperty(rd, 'lookE', { value: le, enumerable: false, writable: true, configurable: true }); }
  }
  // T326: "you may look at the top X cards of your library … If you do, put one of those cards on top of your library and the
  // rest on the bottom of your library in any order" (Cream of the Crop): of the cards that look saw (ctx.revealed), one chosen
  // stays on top, the others go to the bottom (no scry, 701.22); effects.js scryLike 'keep_one'
  if (!r && op === 'scry' && /^put one of (?:those cards|them) on top of your library and the rest on the bottom of your library in any order$/.test(words)
    && a && /\blook at the top (?:\w+) cards of your library\b/.test(lc(a.text))) r = { form: 'keep_one', who: 'you' };
  // e2 (Gutless Plunderer): "look at the top three cards of your library. You may put one of those cards back on top of your
  // library. Put the rest into your graveyard." filed as a surveil: no surveil (701.25), the look's cards (ctx.revealed), one of
  // them may stay on top and the others go to the graveyard (effects.js scryLike 'keep_one' with rest 'graveyard')
  if (!r && op === 'surveil' && /^you may put one of (?:those cards|them) back on top of your library\. put the rest into your graveyard$/.test(words)
    && a && /\blook at the top (?:\w+) cards of your library\b/.test(lc(a.text))) r = { form: 'keep_one', who: 'you', may: true, rest: 'graveyard' };
  // T326: "then an opponent creates two Treasure tokens and they scry 2" (Ingenious Mastery, the scry filed with no words and the
  // data's target opponent): "they" are the opponent the clause before chose (effects.js announce: the same player, tpChain)
  if (!r && op === 'scry' && !own && e.target && e.target.who === 'target_opponent' && a && /\ban opponent creates [^.]*? and they scry (?:\d+|one|two|three)\b/.test(lc(a.text))) r = { form: op, who: 'target_opponent', n: 'data', may: false };
  // T326: "If that spell targets a commander you control, instead counter that spell, scry 2, then draw a card" (Bane's Contingency):
  // the branch's words, the scry its middle clause (the counter is the one before; read/branch.js insteadOf)
  if (!r && op === 'scry' && !own && /^if [^,]+, instead counter that spell, scry (?:\d+|one|two|three), then draw (?:a card|two cards)$/.test(words)) r = { form: op, who: 'you', n: 'data', may: false };
  // T326 (Twists and Turns): the scry of an explore replacement (read/explore.js SCRY_FIRST): effects.js explore scries
  if (!r && op === 'scry' && a && a.kind === 'replacement' && require('./explore').SCRY_FIRST.test(String(a.text || '').trim())) r = { form: 'by', by: 'explore' };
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
//   opp true: an opponent's (River Song); search true: their search of their own library too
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
  else if (/^whenever you (scry|surveil) for the first time each turn$/.test(head)) r = { kinds: [head.split(' ')[2]], first: true };   // T326 batch 11 (Whispering Snitch: Game#_emit, effects.js h.scryTurn)
  // "Whenever an opponent scries, surveils, or searches their library" (River Song): an opponent's own (opp), and their search of
  // their own library (event 'searches_library', Game#_emit)
  else if (/^whenever an opponent scries$/.test(head) && /^(?:[^—]*— )?whenever an opponent scries, surveils, or searches their library,/.test(lc(a.text).trim())) r = { kinds: ['scry', 'surveil'], opp: true, search: true };
  else if (/^whenever you choose to put one or more cards on the bottom of your library while scrying$/.test(head)) r = { kinds: ['scry'], bottom: true };
  else r = { unread: head || '(no words)' };
  Object.defineProperty(a, '_rdScryT', { value: r, enumerable: false, writable: true, configurable: true });
  return r;
}

module.exports = { read, parse: def => parse(def, 'scry'), parseOp: parse, readWords, trigger };
