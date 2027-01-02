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
// P31j (D13): "attacking" / "blocking" the data holds as tapped: true with no attacking / blocking field (Raffine, Scheming
// Seer's "target attacking creature connives X, where X is the number of attacking creatures"; Immolating Glare): a vigilance
// attacker is attacking and untapped, a tapped creature need not attack. f.rdCombat 'attacking' | 'blocking' | 'in_combat'
// tells filter.js to ask combat instead of tapped. Words that also say "tapped" (Sonar Strike) keep tapped; untap is left as is.
function combatWord(f, e, a) {
  if (!f || typeof f !== 'object' || f.tapped !== true || f.attacking != null || f.blocking != null || (e && e.op === 'untap')) return null;
  const words = lc(f.text || (e && e.text) || (a && a.text));
  if (/\btapped\b/.test(words)) return null;
  return /\battacking or blocking\b/.test(words) ? 'in_combat' : /\battacking\b/.test(words) ? 'attacking' : /\bblocking\b/.test(words) ? 'blocking' : null;
}
function combatOf(f, e, a) {
  const v = combatWord(f, e, a);
  if (v && !Object.prototype.hasOwnProperty.call(f, 'rdCombat')) Object.defineProperty(f, 'rdCombat', { value: v, enumerable: false, writable: true });
}
// RF3 (who, 115.1 / 601.2c): "target creature that player controls" / "… they control" names ONE player's objects (the
// trigger's player, the player chosen or targeted); the data's filter says only 'opp' (every opponent's at a table). The
// filter gets a test (f.pred, filter.js matches) that keeps the objects of the player the ability is about when one is bound
// (g.thatBound: effects.js announce / runList); with none bound it passes every object, as before.
const WHO_THAT = /\btarget (?:(?!opponent|player|sacrifices?|the|half)[a-z,'-]+ ){0,4}?(?:creature|permanent|artifact|enchantment|land|planeswalker|card|spell)s? (?:that player|that opponent|they) controls?\b/;   // (T72: 'that opponent', Karmic Justice)
const thatPred = (g, o, f) => (f && f.thatCtl === 'all' && !(g.thatBound && g.thatBound.game)) ? false : !(g.thatBound && !g.thatBound.dead && g.thatBound.game && (o.home || g) !== g.thatBound.game);   // (T83 'all': nobody bound, nothing)
/** The effects of this list whose target is bound to one player's objects (the reading check asks this too). */
function thatHits(effs, a) {
  const at = lc(a && a.text).replace(/\([^)]*\)/g, ' ');
  if (/\bfor each (?:opponent|player)\b/.test(at)) return [];
  // ("up to that many target permanents that player controls": Cephalid Constable, a count with no n_targets)
  const tg = (effs || []).filter(e => e && e.target && e.target.object && (e.target.n_targets || e.target.up_to) && e.target.object.zone !== 'graveyard');
  return tg.filter(e => { const own = lc(e.text); return (own ? WHO_THAT.test(own) : tg.length === 1 && (at.match(new RegExp(WHO_THAT.source, 'g')) || []).length === 1) && !/\b(?:that player|that opponent|they) controls?\b/.test(lc(e.target.object.text)); });
}
function thatBound(effs, a) {
  for (const e of thatHits(effs, a)) {
    const f = e.target.object;
    // (plain data, not a function: card data crosses worker / process boundaries by structured clone; filter.js matches
    // runs thatPred for it. Enumerable, so the engine's Object.assign filter copies keep it.)
    if (!f.pred && !f.thatCtl) { try { f.thatCtl = true; } catch (_) {} }
  }
}
// T83: "… and each creature that player [or that planeswalker's controller] controls" (Lavalanche, Chandra's Fury): an ALL
// object bound to the player an EARLIER effect of the ability targeted (or that planeswalker's controller). The data often
// files it as every creature ('any' / no text): the filter gets thatCtl 'all' (filter.js matches: none when no player is
// bound; effects.js runList binds the earlier pick).
const ALL_THAT = /\b(?:each|all)\b[a-z ,'-]*?\bthat player(?: or that planeswalker's controller)? controls\b/;
// (twin-a3 a2266 game 9, Concussive Bolt: "Metalcraft — If you control three or more artifacts, creatures controlled by that player or by
// that planeswalker's controller can't block this turn", a "filter:" gap): the passive wording, and inside a branch after the target
const BY_THAT = /^creatures controlled by that player(?: or by that planeswalker's controller)?$/;
function thatAll(effs, a) {
  if (/\bfor each (?:opponent|player)\b|\beach player\b/.test(lc(a && a.text))) return;   // (a player per round: not one earlier pick)
  const list = [];
  for (let i = 1; i < (effs || []).length; i++) { const e = effs[i]; list.push(e);
    if (e && e.op === 'branch' && Array.isArray(e.sub)) for (const x of e.sub) if (x && x.target && x.target.object && BY_THAT.test(lc(x.target.object.text))) list.push(x); }
  for (const e of list) { const f = e && e.target && e.target.object;
    if (!f || !f.all || f.thatCtl || e.target.n_targets) continue;
    if (!ALL_THAT.test(lc(e.text)) && !ALL_THAT.test('each ' + lc(f.text)) && !BY_THAT.test(lc(f.text))) continue;
    try { f.thatCtl = 'all'; if (f.controller === 'any' || f.controller === 'opp') delete f.controller; } catch (_) {} }
}
// T344: "Exile target creature that's attacking you if it's controlled by the chosen player" (Stalking Leonin): the data folds the
// effect's resolution "if" into its target's words. The target is chosen by the words before "if" (any creature attacking you);
// the "if" is checked as the effect resolves (608.2c; effects.js run, e.rdIf): false, the effect does nothing. Only an "if" the
// condition reader reads; any other stays in the words (and is unread as before).
function ifTail(e) {
  const f = e && e.target && e.target.object;
  if (!f || !f.text || e.condition || Object.prototype.hasOwnProperty.call(e, 'rdIf') || Object.prototype.hasOwnProperty.call(f, 'rdq') || !(e.target.n_targets || e.target.up_to)) return;
  const m = /^(.*?)\s+(if it'?s .+)$/i.exec(String(f.text).trim()); if (!m) return;
  const c = { text: m[2] }; if (!require('./branch').isRead(c)) return;
  // (f.textHead is enumerable: the engine's Object.assign copies of a filter keep it; filter.js matches reads it before f.text)
  try { f.textHead = m[1]; Object.defineProperty(f, 'rdq', { value: read({ text: m[1] }), enumerable: false, writable: true }); Object.defineProperty(e, 'rdIf', { value: c, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
}
function walk(effs, a) {
  thatBound(effs, a); thatAll(effs, a);
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    ifTail(e);
    combatOf(e.target && e.target.object, e, a); combatOf(e.n && e.n.of, e, a);
    if (e.target && e.target.object) stamp(e.target.object);
    if (e.filter) stamp(e.filter);
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), a);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), a);
  }
}
function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) {
    for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a); }
  }
}

// Words left over that are not qualifiers but the effect's own referents ("those creatures", "the exiled card", "defending
// player", "activated abilities"): the effect's reader reads those, not this one.
const REFERENT = /^(?:those|them|they|it|its|exiled|destroyed|created|returned|revealed|chosen|defending|opponent|top|library|graveyard|ability|abilities|activated|triggered|emblem|controller|rest|sacrificed|discarded|milled|copied|way|single|source|sources|next|from|you|choose|entering|targeted|same)$/;
/** The qualifier words of f this reader cannot read, other than referents (null when every one is read). */
function unreadQualifier(f, def) {
  const r = f.textHead ? read({ text: f.textHead }) : read(f);   // (T344: a target whose "if" tail ifTail split off)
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
    // T326 (Torrent of Souls: "Creatures target player controls get +2/+0 and gain haste"): the words only name the data's own
    // target player (who target_player / target_opponent, all of that player's): no qualifier left (Great Oak Guardian's data has none)
    const tpOwn = f && f.all && e.target && /^target_(?:player|opponent)$/.test(e.target.who || '') && (/^(?:all )?(?:creatures|permanents|artifacts|lands) target (?:player|opponent) controls$/.test(lc(f.text).trim()) || (/^each (?:other )?(?:creature|permanent|artifact|land) target (?:player|opponent) controls$/.test(lc(f.text).trim()) && !!f.other === /^each other /.test(lc(f.text).trim()))) && (e.target.who === 'target_player') === /target player/.test(lc(f.text));
    // e3e415 (Splinter & Leo: "each other creature target player controls"): the same, singular; "other" is the data's own f.other
    // (a2403 game 81: Mogg Infestation, "Destroy all creatures target player controls": with "all", the same)
    if (tpOwn) f.text = null;   // (the handler aims at that player's creatures, as with no words)
    if (e.rd && typeof e.rd === 'object' && !e.rd.unread && e.rd.form !== 'by' && !e.rd.spell && !e.rd.ownQual && f && f.text && VIA_MATCH.has(e.op)) { const q = unreadQualifier(f, def); if (q) e.rd.unread = 'qualifier: ' + q; }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walkM([].concat(e[k]));
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walkM([].concat(o));
  } };
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) {
    for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) { ab = a; walkM(a.effects); } }
  }
}

module.exports = { thatPred, read, qualifierUnread, unreadQualifier, parse, mark, isSub, combatWord, thatHits };
