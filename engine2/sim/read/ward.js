'use strict';
// P38b: ward's printed wording, read once (moved here from ward.js, which plays it). "Ward {2}", "Flying, ward {1}",
// "Ward—Pay 3 life.", "Ward—{2}, Pay 2 life.", "Ward—Discard a card.", "Ward—Sacrifice a creature." …: printed(def) gives the
// instances [{ text, alts: [[part …] …] }] (an unread cost: { text, unread: true }), cached on def.ward; read/keyword.js
// puts them on def.rdKw.ward.costs. Cost parts: mana, manaX (formula), life, lifePower, discard, sacrifice, poison,
// evidence, blight.
const F = require('../filter');

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = w => (/^\d+$/.test(w) ? +w : NUM[String(w).toLowerCase()]);

/** A sacrifice filter ("a creature", "two permanents", "three nonland permanents", "a Food", "a legendary artifact or
 * legendary creature", "a permanent with mana value 1 or greater"): { n, what, fits(g, o) } or null. */
function sacFilter(t) {
  let m = /^(a|an|one|two|three|four|five) (.+)$/i.exec(t.trim());
  if (!m) return null;
  const n = num(m[1]), what = m[2].toLowerCase().replace(/s$/, '');
  const TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'];
  if (what === 'permanent') return { n, what: n > 1 ? m[2] : 'permanent', fits: () => true };
  if (what === 'nonland permanent') return { n, what: m[2], fits: (g, o) => !o.def.isLand };
  if (TYPES.includes(what)) return { n, what, fits: (g, o) => (what === 'creature' ? g.isCreature(o) : o.def.types.has(what)) };
  if (/^legendary artifact or legendary creature$/.test(what)) return { n, what, fits: (g, o) => o.def.isLegendary && (o.def.types.has('artifact') || g.isCreature(o)) };
  const mv = /^permanent with mana value (\d+) or greater$/.exec(what);
  if (mv) { const k = +mv[1]; return { n, what, fits: (g, o) => (o.def.mv || 0) >= k }; }
  if (/^[a-z]+$/.test(what) && !/^(card|spell|player)$/.test(what)) return { n, what: m[2], fits: (g, o) => F.hasSub(g, o, what) };   // "a Food"
  return null;
}
/** A discard filter ("a card", "a card at random", "an enchantment, instant, or sorcery card"). */
function discardSpec(t) {
  t = t.trim().toLowerCase();
  if (t === 'a card') return { kind: 'discard', n: 1 };
  if (t === 'a card at random') return { kind: 'discard', n: 1, random: true };
  const m = /^an? ((?:[a-z]+, )*[a-z]+,? or [a-z]+) card$/.exec(t);
  if (m) {
    const types = m[1].split(/,\s*(?:or\s+)?|\s+or\s+/).map(s => s.trim()).filter(Boolean);
    if (types.every(x => /^(artifact|creature|enchantment|instant|sorcery|land|planeswalker)$/.test(x))) return { kind: 'discard', n: 1, types, what: m[1] + ' card' };
  }
  return null;
}
/** One cost part ("{2}", "Pay 3 life", "Discard a card", "Sacrifice two permanents", …) or null. */
function part(t, where) {
  t = String(t || '').trim().replace(/\.$/, '');
  let m;
  if ((m = /^((?:\{\d+\})+)$/.exec(t))) return { kind: 'mana', mana: m[1] };
  if (/^\{x\}$|^x$/i.test(t)) {
    const w = /where x is (.+?)\.?$/i.exec(where || '');
    return w ? { kind: 'manaX', formula: w[1].trim() } : null;
  }
  if ((m = /^pay (\d+) life$/i.exec(t))) return { kind: 'life', n: +m[1] };
  if (/^pay life equal to (?:this creature|[a-z0-9 ,'-]+?)'s power$/i.test(t)) return { kind: 'lifePower' };
  if ((m = /^discard (.+)$/i.exec(t))) return discardSpec(m[1]);
  if ((m = /^sacrifice (.+)$/i.exec(t))) { const s = sacFilter(m[1]); return s ? Object.assign({ kind: 'sacrifice' }, s) : null; }
  if ((m = /^get (\w+) poison counters?$/i.exec(t)) && num(m[1])) return { kind: 'poison', n: num(m[1]) };
  if ((m = /^collect evidence (\d+)$/i.exec(t))) return { kind: 'evidence', n: +m[1] };
  if ((m = /^blight (\d+)$/i.exec(t))) return { kind: 'blight', n: +m[1] };
  if ((m = /^waterbend \{(\d+)\}$/i.exec(t))) return { kind: 'waterbend', n: +m[1] };   // The Unagi of Kyoshi Island: mana, or tap artifacts / creatures for {1} each (Game#payWaterbend)
  return null;
}
/**
 * A ward cost from the words after "ward" ("{2}", "—Pay 3 life.", "Pay 2 life", "—{2}, Pay 2 life.", "—Discard a card
 * or pay {2}."). `where`: the sentence, for "where X is …". Returns { text, alts: [[part, …], …] } (one alternative unless
 * the cost says "or"), or null when it is not read.
 */
function parseCost2(raw, where) {
  let t = String(raw || '').replace(/^\s*[—–-]\s*/, '').replace(/^"|"$/g, '').trim().replace(/[."]+$/, '').trim();
  if (!t) return null;
  const text = t;
  // "Discard a card or pay {2}": two ways to pay (the payer picks one).
  const orM = /^(discard a card) or (pay (?:\{\d+\})+)$/i.exec(t);
  const alts = orM ? [[orM[1]], [orM[2].replace(/^pay /i, '')]] : [t.split(/,\s*(?=pay\b|\{)/i)];
  const out = [];
  for (const words of alts) {
    const parts = words.map(w => part(w.replace(/^pay (\{)/i, '$1'), where));
    if (parts.some(p => !p)) return null;
    out.push(parts);
  }
  return { text, alts: out };
}

/**
 * The printed ward instances of one face: from its keyword lines ("Ward {2}", "Flying, ward {1}", "Ward—Pay 3 life.",
 * "Menace, ward {2}, haste"), reminder text removed. [{ text, alts } | { text, unread: true }].
 */
const KW_SEG = /^[a-z][a-z' -]*?(?: (?:\{[^}]+\})+| \d+)?$/i;
function printedLines(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const l = line.replace(/\s*\([^)]*\)/g, '').trim();
    const m = /(^|,\s*)ward(?=\s*[{—–-]|\s+\d)/i.exec(l);
    if (!m) continue;
    const pre = l.slice(0, m.index).split(/,\s*/).filter(Boolean);
    if (!pre.every(s => KW_SEG.test(s.trim()) && !/\b(has|have|gets?|gains?|is|are|with)\b/i.test(s))) continue;
    let rest = l.slice(m.index + m[0].length).trim();
    let cost;
    if (/^[—–-]/.test(rest)) { cost = rest; rest = ''; }
    else { const c = /^((?:\{[^}]+\})+|\d+)(.*)$/.exec(rest); if (!c) continue; cost = /^\d+$/.test(c[1]) ? '{' + c[1] + '}' : c[1]; rest = c[2].trim(); }
    if (rest && !rest.replace(/^,\s*/, '').split(/,\s*/).every(s => KW_SEG.test(s.trim().replace(/\.$/, '')))) continue;
    out.push(cost);
  }
  return out;
}
function printed(def) {
  if (def.ward !== undefined) return def.ward;
  const text = def.faceText || def.text || '';
  let raws = printedLines(text);
  // A def with no printed text but the keyword (a face-down permanent's ward {2}, a token "with ward {2}").
  if (!raws.length && def.keywords && def.keywords.has('ward') && (!text || def.isToken)) {
    const p = def.keywords.get('ward') || (/\bward (\{\d+\})/i.exec(text) || [])[1];
    if (p) raws = [p];
  }
  def.ward = raws.map(r => parseCost2(r, text) || { text: String(r).replace(/^\s*[—–-]\s*/, ''), unread: true });
  return def.ward;
}

module.exports = { printed, printedLines, parseCost: parseCost2, num };
