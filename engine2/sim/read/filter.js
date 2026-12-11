'use strict';
// P34: the free-text qualifiers of a filter (what an effect chooses, counts or affects: "with the chosen name",
// "attacking creature with lesser power", "that's two or more colors"), read ONCE, by one reader.
//
//   read(f)            -> { preds, words, unread }   (cached by text; filter.js interpretText does the eating)
//   qualifierUnread(f) -> the filter's text when a word of it is neither a qualifier filter.js reads nor a subtype, else null
//   parse(def)         -> stamps f.rdq on every effect's target filter (non-enumerable), so filter.js matches from fields
//
// The part readers (destroy, bounce, tuck, tap, untap, sacrifice_forced …) ask qualifierUnread and mark their effect
// e.rd.unread = 'qualifier: <words>' (the lock then keeps the card out: words:<op>). This used to be five private copies.

const lc = s => String(s || '').toLowerCase();
let SUBS = null;
const subs = () => SUBS || (SUBS = new Set(require('../subtypes.json')));
const isSub = w => subs().has(w) || subs().has(w.replace(/s$/, '')) || subs().has(w.replace(/es$/, '')) || subs().has(w.replace(/ves$/, 'f'));

const cache = new Map();
function read(f) {
  if (!f || !f.text) return null;
  const key = lc(f.text).trim();
  if (cache.has(key)) return cache.get(key);
  const t = require('../filter').interpretText(f.text);
  const bad = (t.words || []).filter(w => !isSub(w));
  const out = { preds: t.preds, words: t.words, unread: bad.length ? f.text : null, left: bad };
  cache.set(key, out);
  return out;
}

function qualifierUnread(f) {
  const r = read(f);
  return r ? r.unread : null;
}

// Every target filter of every effect of the card gets its reading (f.rdq), once.
function stamp(f) {
  if (!f || !f.text || Object.prototype.hasOwnProperty.call(f, 'rdq')) return;
  Object.defineProperty(f, 'rdq', { value: read(f), enumerable: false, writable: true });
}
function walk(effs) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    if (e.target && e.target.object) stamp(e.target.object);
    if (e.filter) stamp(e.filter);
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]));
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o));
  }
}
function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) {
    for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects); }
  }
}

// Words left over that are not qualifiers but the effect's own referents ("those creatures", "the exiled card", "defending
// player", "activated abilities"): the effect's reader reads those, not this one.
const REFERENT = /^(?:those|them|they|it|its|exiled|destroyed|created|returned|revealed|chosen|defending|opponent|top|library|graveyard|ability|abilities|activated|triggered|emblem|controller|rest|sacrificed|discarded|milled|copied|way|single|source|sources|next|from|you|choose|entering|targeted|same)$/;
/** The qualifier words of f this reader cannot read, other than referents (null when every one is read). */
function unreadQualifier(f, def) {
  const r = read(f);
  if (!r || !r.unread) return null;
  const t = lc(f.text).trim();
  // a definite referent ("the exploring creature", "that Incubator token", "it (the lone attacker)") is the effect's own
  // object, resolved by its handler; the card's own name is the card itself (filter.js matches)
  if (/^(?:the|that|those|it|its|them|they|this)\b/.test(t)) return null;
  if (def && def.name && (t === lc(def.name) || t === lc(def.name).split(',')[0] || t === lc(def.name).split(' // ')[0])) return null;
  const q = r.left.filter(w => !REFERENT.test(w));
  return q.length === r.left.length ? f.text : null;
}
// After every part reader ran: an effect whose reader wrote e.rd and left it read, but whose target carries a qualifier this
// reader cannot read, is unread (the handler records the gap; the lock gives words:<op>). Never ignored.
// Effect types whose handler picks its objects through filter.js matches() on the target filter's words, and whose own
// reader does not read those words (destroy, bounce, tuck, tap, untap, sacrifice_forced ask qualifierUnread themselves;
// lose_game, restriction, play_from_zone, change_type read their sentence whole).
const VIA_MATCH = new Set(['pump', 'grant_keyword', 'put_counter', 'exile', 'damage', 'grant_ability', 'gain_control', 'phase_out', 'remove_counter', 'goad']);
function mark(def) {
  let ab = null;
  const walkM = effs => { for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    const f = e.target && e.target.object;
    if (!e.rd && f && f.text && VIA_MATCH.has(e.op) && unreadQualifier(f, def)) { try { const R = require('./' + e.op); if (R.read) R.read(e, ab, def); } catch (_) { /* no reader */ } }
    // a reader that read the subject itself (grant_keyword's spell form: "instant and sorcery spells you cast from your hand"; rd.ownQual: P25b gain_control's exchanges) keeps it
    if (e.rd && typeof e.rd === 'object' && !e.rd.unread && !e.rd.spell && !e.rd.ownQual && f && f.text && VIA_MATCH.has(e.op)) { const q = unreadQualifier(f, def); if (q) e.rd.unread = 'qualifier: ' + q; }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walkM([].concat(e[k]));
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walkM([].concat(o));
  } };
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) {
    for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) { ab = a; walkM(a.effects); } }
  }
}

module.exports = { read, qualifierUnread, unreadQualifier, parse, mark, isSub };
