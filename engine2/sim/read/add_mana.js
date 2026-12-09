'use strict';
// Reader for add_mana (docs/30-playtest-vs-ai.md, "Card lock, parts"): which colours an "Add …" effect can make, read
// ONCE from the card's words as the card is loaded, into a field the mana code reads (e.rd.colours). The handlers do
// not look at the words again.
//
// The data's `mana` is free text ("any color", "one mana of any color", "any", "chosen color", "{G} or {W}", null …),
// and until now every non-fixed kind was treated alike: clamped to the deck's commander colour identity. That is the
// rule only for "any color in your commander's color identity" (Command Tower, Arcane Signet). "One mana of any color"
// (Birds of Paradise, City of Brass, a Treasure) is any of the five colours, whatever the deck is: it pays an
// off-identity cost (a card taken from another player, a hybrid or Phyrexian pip, an activated ability of a stolen
// permanent).
//
// e.rd.colours:
//   'fixed'          the mana field spells the symbols out ("{G}", "{U} or {B}", "{C}{C}"): mana.js parseProduced reads them
//   'any'            any of the five colours                                                    → the unit 'WUBRG'
//   'identity'       any colour in your commander's colour identity                             → the deck's identity
//   'chosen'         the colour chosen for this permanent / "that colour"                       → as before (kernel)
//   'could_produce'  a colour a land (yours, an opponent's) could produce                       → as before (kernel)
//   'type'           "any type" / the type a land produced                                      → as before (kernel)
//   'among'          a colour among / shared with something ("among legendary creatures you control") → as before
//   'unread'         none of the above could be told from the words                             → as before (identity)
// e.rd.oneColour: "two / three mana of any ONE color" (Gilded Lotus, Lion's Eye Diamond): every unit is the same colour,
// chosen as the mana is made; not set for "in any combination of colors".
// e.rd.n: the amount, when the data left `n` out and the words spell it ("three mana of any one color" with no n: Coveted
// Jewel was making one mana). Null when the data has its own n.
// Only 'any' changes what is produced here; the other kinds are named so the rest of the part (P9) can take them one by one.

const ANY = 'WUBRG';
const NUM = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const lc = s => String(s == null ? '' : s).toLowerCase();
const FIXED = /^(?:\s*\{[wubrgcs]\}\s*|\s*\b[wubrgc]\b\s*|\s*(?:,|or|and|and\/or|\/)\s*)+$/i;

/** The kind of colours an add_mana effect makes, from its mana field and the words it is read from. */
function colours(mana, words) {
  const m = lc(mana).trim();
  if (m && (FIXED.test(m) || /^[wubrgc]+$/.test(m))) return 'fixed';
  const s = m + ' ' + lc(words);
  if (/commander'?s?'? colou?r identity/.test(s)) return 'identity';
  if (/could produce/.test(s)) return 'could_produce';
  if (/\bany type\b|type that land produced/.test(s)) return 'type';
  if (/chosen colou?r|of that colou?r|\bthat colou?r\b|colou?r of your choice from/.test(s)) return 'chosen';
  if (/colou?rs? among|shares? a colou?r|colou?rs? of (?:the|that|an?|target|those|enchanted|equipped)\b/.test(s)) return 'among';
  if (/\bany (?:one )?colou?rs?\b|any combination of colou?rs|\bdifferent colou?rs\b/.test(s)) return 'any';
  if (m === 'any') return 'any';
  return 'unread';
}

/** The kind for an effect, read once and kept on it. `words`: the ability's text, when the effect has none of its own. */
function kindOf(e, words) {
  if (!e) return 'unread';
  if (e.rd && e.rd.colours) return e.rd.colours;
  const k = colours(e.mana, e.text || words || '');
  const one = k === 'any' && /\bany one colou?r\b/.test(lc(e.mana) + ' ' + lc(e.text || words)) && !/any combination/.test(lc(e.mana) + ' ' + lc(e.text || words));
  let n = null;
  if (e.n == null) { const m = /\b(two|three|four|five|six|seven|eight|nine|ten) mana (?:of|in) any\b/.exec(lc(e.mana) + ' ' + lc(e.text || words)); if (m) n = NUM[m[1]]; }
  try { e.rd = Object.assign(e.rd || {}, { colours: k, oneColour: one, n }); } catch (_) { /* a frozen record: read again next time */ }
  return k;
}
/** True when every unit this effect makes must be one colour ("three mana of any one color"). */
function oneColour(e, words) { kindOf(e, words); return !!(e && e.rd && e.rd.oneColour); }
/** The unit an "any colour" effect makes ('WUBRG'), or null for every other kind (the caller's own rule applies). */
function anyUnit(e, words) { return kindOf(e, words) === 'any' ? ANY : null; }

/** The amount to make when the data gives none: the number the words spell, else 1. */
function count(e, words) { kindOf(e, words); return (e && e.rd && e.rd.n) || 1; }

/** Read every add_mana effect of a card definition as it is loaded (cards.js castOptions). */
function parse(def) {
  const walk = (effs, words) => {
    for (const e of effs || []) {
      if (!e || typeof e !== 'object') continue;
      if (e.op === 'add_mana') kindOf(e, words);
      for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) walk(e[k], e.text || words);
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o], e.text || words);
    }
  };
  for (const a of (def && def.abilities) || []) if (a) walk(a.effects, a.text || '');
}

module.exports = { ANY, colours, kindOf, anyUnit, oneColour, count, parse };
