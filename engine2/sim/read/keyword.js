'use strict';
// P38: the evergreen and combat keywords PRINTED on a card, read once into def.rdKw (a field per keyword).
//   def.rdKw[name] = { param, restriction, cost }   the keyword as printed and what qualifies it
//   def.rdKw[name] = { unread: '<the words>' }      a wording this reader does not understand
// Combat (table.js canBlock / cantBlockWhy) and the state-based checks read the keyword set from Game#chars, which this
// reader vouches for: a printed keyword whose wording is unread is recorded as a gap (Game#audit) and the card lock gives it
// the part words:keyword:<name>, so it is never verified. Keywords GRANTED by another card are read/grant_keyword.js's.
// Done so far: flying, reach (each a plain keyword: no parameter, no variant wording in the catalogue).

const DONE = ['flying', 'reach', 'cascade', 'suspend', 'melee', 'undaunted', 'phasing'];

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
  for (const l of lines) {
    const items = keywordItems(l);
    if (items && items.includes(name)) return { param: null, restriction: null, cost: null };
  }
  const where = lines.find(l => l.toLowerCase().includes(name)) || '(no printed line)';
  return { unread: where };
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

module.exports = { parse, unreadOf, DONE, keywordItems };
