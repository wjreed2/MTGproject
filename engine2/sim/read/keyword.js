'use strict';
// P38: the evergreen and combat keywords PRINTED on a card, read once into def.rdKw (a field per keyword).
//   def.rdKw[name] = { param, restriction, cost }   the keyword as printed and what qualifies it
//   def.rdKw[name] = { unread: '<the words>' }      a wording this reader does not understand
// Combat (table.js canBlock / cantBlockWhy) and the state-based checks read the keyword set from Game#chars, which this
// reader vouches for: a printed keyword whose wording is unread is recorded as a gap (Game#audit) and the card lock gives it
// the part words:keyword:<name>, so it is never verified. Keywords GRANTED by another card are read/grant_keyword.js's.
// Done so far: flying, reach (each a plain keyword: no parameter, no variant wording in the catalogue).
// P39: soulshift N, renown N, fading N (rd.param the number), exploit (plain); rd.n = the printed instances ("Soulshift 4,
// soulshift 4": two). A number that is not a plain digit ("soulshift X, where X is …") is unread. The code that runs them
// (cards.js keywordTriggers, Game#_entered) reads rd.param / rd.n only.

const DONE = ['flying', 'reach', 'cascade', 'suspend', 'melee', 'undaunted', 'phasing', 'soulshift', 'renown', 'fading', 'exploit'];
/** Keywords whose printed form carries a number ("Renown 2"): `name N`. */
const NUMBERED = new Set(['soulshift', 'renown', 'fading']);

/** The card's own printed lines, reminder text removed. */
function linesOf(def) {
  return String((def.faceText || '') + '\n' + (def.text || '')).replace(/\([^)]*\)/g, ' ').split('\n').map(l => l.trim()).filter(Boolean);
}

/**
 * A line's comma- or semicolon-separated items in lower case ("Flying, vigilance", "Defender; reach"). A keyword is
 * printed plainly when one item is exactly its name; a sentence that mentions it ("is a 4/4 Dragon with flying") is not.
 */
function keywordItems(line) {
  if (/[.!]["\u201d]?\s*$/.test(line)) return null;   // a sentence
  const items = line.toLowerCase().split(/\s*[,;]\s*/).map(s => s.trim()).filter(Boolean);
  // every item a keyword: a few words, or a keyword with a long parameter ("protection from spells and from …", "ward—pay …")
  return items.length && items.every(s => s.split(/\s+/).length <= 4 || /^(?:protection from|hexproof from|ward|equip|enchant)\b/.test(s)) ? items : null;
}

/** Read one printed keyword of `def`. */
function readOne(def, name, lines) {
  // "Suspend N—{cost}" (702.62a): `param` = N time counters, `cost`; "Suspend X—…" (Aeon Chronicler) is not read
  if (name === 'suspend') {
    for (const l of lines) { const m = /^suspend (\d+)\s*[\u2014-]\s*((?:\{[^}]+\})+)$/i.exec(l.trim()); if (m) return { param: +m[1], restriction: null, cost: m[2] }; }
    return { unread: lines.find(l => /^suspend\b/i.test(l)) || '(no printed line)' };
  }
  if (NUMBERED.has(name)) {
    // "Soulshift 3", "Renown 1", "Fading 5": every item that is the name and a plain number is one instance
    let param = null, n = 0;
    for (const l of lines) for (const it of keywordItems(l) || []) {
      const m = new RegExp('^' + name + ' (\\d+)$').exec(it);
      if (!m) continue;
      if (param != null && +m[1] !== param) return { unread: l };   // two instances with different numbers: not in the catalogue
      param = +m[1]; n++;
    }
    if (n) return { param, restriction: null, cost: null, n };
    // a keyword the card data names with no printed line (a granted-keyword stub, keywordTriggerRecs): its number as given
    if (def.kwStub && /^\d+$/.test(String(def.keywords.get(name) || '').trim())) return { param: +String(def.keywords.get(name)).trim(), restriction: null, cost: null, n: 1 };
  } else {
    let n = 0;
    for (const l of lines) { const items = keywordItems(l); if (items) n += items.filter(x => x === name).length; }
    if (n) return { param: null, restriction: null, cost: null, n };
    if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  }
  const where = lines.find(l => l.toLowerCase().includes(name)) || '(no printed line)';
  return { unread: where };
}

/** The reading of keyword `name` on `def` (parsing the card if it has not been yet): the field set, or null when the card
 * does not have the keyword or its wording is unread (Game#audit records that). */
function kw(def, name) {
  if (!def || !def.keywords || !def.keywords.has(name)) return null;
  if (!def.rdKw || !(name in def.rdKw)) parse(def);
  const r = def.rdKw && def.rdKw[name];
  return r && !r.unread ? r : null;
}

/**
 * P39: "When this creature becomes renowned, …" (Relic Seeker) and "Whenever a creature you control becomes renowned, …"
 * (Valeron Wardens) trigger on 'becomes_renowned' (cards.js renown emits it); the card data files them on other events.
 */
const BECOMES_RENOWNED = /^when(?:ever)? (this creature|a creature you control) becomes renowned,/i;
function renownTriggers(def) {
  for (const r of def.triggers || []) {
    const m = BECOMES_RENOWNED.exec(String(r.a.text || '').trim());
    if (!m) continue;
    r.a = Object.assign({}, r.a, { trigger: { event: 'becomes_renowned', controller_scope: 'you',
      subject: /^this/i.test(m[1]) ? { or_self: true } : { types: ['creature'], controller: 'you' } } });
  }
}

function parse(def) {
  if (!def || !def.keywords || typeof def.keywords.keys !== 'function') return def;
  const lines = linesOf(def), rd = {};
  for (const k of def.keywords.keys()) { const n = String(k).toLowerCase(); if (DONE.includes(n)) rd[n] = readOne(def, n, lines); }
  def.rdKw = rd;
  return def;
}

/** The printed keyword wordings of `def` this reader leaves unread: [name, words] pairs. */
function unreadOf(def) {
  if (!def) return [];
  if (!def.rdKw) parse(def);
  return Object.entries(def.rdKw || {}).filter(([, v]) => v && v.unread).map(([k, v]) => [k, v.unread]);
}

module.exports = { parse, unreadOf, DONE, keywordItems, kw, renownTriggers };
