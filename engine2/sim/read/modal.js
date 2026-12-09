'use strict';
// Reader for modal effects ("Choose one — • … • …"): each mode's own words, read ONCE from the ability's text as the
// card is loaded, and what those words say about the mode's targets. The data keeps a mode's effects but often loses
// the words around its target ("up to one other target nonland permanent" is filed as one required permanent; "target
// player's graveyard" as a card in a graveyard), and whether a mode can be chosen at all turns on exactly that
// (601.2c, 602.2b, 603.3c: a mode with a required target and no legal one cannot be chosen).
//
// e.rd.modes[i] (one per mode, only when the text's bullets line up with the data's modes):
//   words     the mode's sentence(s)
//   targets   false: the words name no target at all (always choosable)
//   optional  every target in the words is "up to N target …" (always choosable: zero targets is legal)
//   another   "another target …" / "other target …": the card itself is not a legal target for it
//   player    the only thing targeted is a player ("target player's graveyard", "target opponent …"): always choosable
// The game asks legal(e, i): true (choosable whatever is on the table), or null (go and look for the targets).

const lc = s => String(s == null ? '' : s).toLowerCase();

/** The modes' words from an ability's text: the bullets after "choose …", or null when they do not line up with `n` modes. */
function modeWords(text, n) {
  const t = String(text || '');
  const parts = t.split(/\s*•\s*/);
  if (parts.length - 1 !== n) return null;
  return parts.slice(1).map(s => s.replace(/\s+/g, ' ').trim());
}
function readMode(words) {
  const w = lc(words).replace(/\([^)]*\)/g, ' ');
  const all = w.match(/\btargets?\b/g) || [];
  // "that target" / "those targets" refer back; "can't be the target", "becomes the target", "change the target" name none of their own
  const own = (w.replace(/\b(?:that|those|the|its|new|a new|each|any|same|their) targets?\b/g, ' ').match(/\btargets?\b/g) || []).length;
  const upTo = (w.match(/\bup to (?:one|two|three|four|five|six|seven|eight|nine|ten|x|\d+) (?:other |another |more )?targets?\b/g) || []).length
    + (w.match(/\bany number of (?:other )?targets?\b/g) || []).length;
  const pl = (w.match(/\btarget (?:player|opponent)s?\b/g) || []).length + (w.match(/\bany target\b/g) || []).length
    + (w.match(/\btarget (?:[a-z-]+ (?:or |and\/or ))+(?:player|opponent)\b/g) || []).length + (w.match(/\btarget (?:player|opponent) or [a-z]+\b/g) || []).length;
  return { words, targets: all.length > 0, optional: own > 0 && upTo >= own, player: own > 0 && pl >= own, another: /\b(?:another|other) targets?\b/.test(w) };
}
/** Read one modal effect (once). `text`: the ability's text. */
function readModal(e, text) {
  if (!e || !e.modes || !Array.isArray(e.modes.options)) return null;
  if (e.rd && e.rd.modes !== undefined) return e.rd.modes;
  const ws = modeWords(e.text && /•/.test(e.text) ? e.text : text, e.modes.options.length);
  const modes = ws ? ws.map(readMode) : null;
  try { e.rd = Object.assign(e.rd || {}, { modes }); } catch (_) { /* frozen: read again next time */ }
  return modes;
}
/** True: mode `i` can be chosen whatever is on the table. Null: it has a required target of its own (or was not read): look. */
/** The words of mode `i`, or '' when the modes were not read. */
function wordsOf(e, i) { const m = e && e.rd && e.rd.modes && e.rd.modes[i]; return m ? m.words : ''; }
/** True when mode `i` says "another target": its own card is not a target for it. */
function another(e, i) { const m = e && e.rd && e.rd.modes && e.rd.modes[i]; return !!(m && m.another); }
function legal(e, i) {
  const m = e && e.rd && e.rd.modes && e.rd.modes[i];
  if (!m) return null;
  return !m.targets || m.optional || m.player ? true : null;
}
function parse(def) {
  const walk = (effs, text) => {
    for (const e of effs || []) {
      if (!e || typeof e !== 'object') continue;
      if (e.op === 'modal') { readModal(e, text); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o], text); }
      for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) walk(e[k], text);
    }
  };
  for (const a of (def && def.abilities) || []) if (a) walk(a.effects, a.text || '');
}

module.exports = { modeWords, readMode, readModal, legal, another, wordsOf, parse };
