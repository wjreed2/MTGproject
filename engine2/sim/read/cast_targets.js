'use strict';
// The targets a spell (or an activated ability) must be able to choose before it can be cast or activated (601.2c, 602.2b),
// read from its own words. House playtest 23 Dec, A8 / A32 / A75 / A91 / A71.
// The card data often leaves a target out of its effects (Ram Through's "target creature you control" is only in the words),
// files it under a later step with a condition (Victimize's "two target creature cards in your graveyard" under "If you do"),
// or files a number of targets as one (Hex). Game#castable asked only the data's plain targets, so those spells were cast
// with nothing to target and did part of their text.
//   read(words) -> [{ n, zone: 'battlefield' | 'graveyard' | 'stack', whose: 'you' | 'opp' | 'notyou' | 'yourgy' | 'any',
//                     types: [..] (any of), not: [..], subs: [..], flags: { attacking, blocking, tapped, untapped, token,
//                     nontoken, legendary, basic, nonbasic }, cols, notCols,
//                     either: true when a type OR a subtype fits ("creature, planeswalker, or Vehicle") }, …]
//   Only phrases whose every word is read are returned; a phrase with words this reader does not know ("with flying", "that
//   attacked this turn", "with mana value X or less") asks nothing, as before. "Up to N target", "any number of target", "X
//   target", a target named after "if" / "when you do" / "instead" / inside quotes, modal lists, and players are never asked.
const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'battle', 'instant', 'sorcery'];
const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const FLAGS = new Set(['attacking', 'blocking', 'tapped', 'untapped', 'token', 'nontoken', 'legendary', 'nonlegendary', 'basic', 'nonbasic']);   // (a305 g81, Kiki-Jiki: "target nonlegendary creature you control")
const STOP_UNKNOWN = new Set(['with', 'without', 'that', 'of', 'named', 'whose', 'other', 'it', 'which', 'who', 'not', 'except', 'this', 'equipped', 'enchanted', 'attached', 'dealt', 'blocked', 'controlled', 'owned', 'in', 'from', 'on', 'card', 'cards', 'spell', 'spells', 'ability', 'source', 'you', 'an', 'a', 'the', 'your', 'his', 'her', 'their', 'defending']);
let SUBS_LC = null;   // (D4f Cryoclasm: "Plains" is a subtype as it stands; "Zombies" is "zombie")
const subKnown = w => (SUBS_LC = SUBS_LC || new Set(require('../subtypes.json').map(x => String(x).toLowerCase()))).has(w);
const sing = w => (subKnown(w) ? w : w.endsWith('ies') && !subKnown(w.slice(0, -1)) ? w.slice(0, -3) + 'y' : w.endsWith('s') && !/(?:ss|us|is)$/.test(w) ? w.slice(0, -1) : w);

// One item of a target's noun list: its adjectives and its noun ("attacking or blocking creature", "nonland permanent",
// "Vehicle", "green creature"). Returns null when a word of it is not read.
function item(words, raw, p) {
  let noun = false, afterOr = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i], s = sing(w);
    if (w === 'or' || w === 'and' || w === 'and/or') { if (i === 0 || i === words.length - 1) return null; afterOr = true; continue; }
    if (FLAGS.has(w)) { if (noun) return null; if (afterOr && i >= 2 && FLAGS.has(words[i - 2])) p.flagOr = true; p.flags[w] = true; continue; }   // ("tapped or blocking": either one, Game#wordTargetsOk)
    if (COL[w]) { if (noun) return null; p.cols.push(COL[w]); continue; }
    if (/^non/.test(w) && COL[w.slice(3)]) { if (noun) return null; p.notCols.push(COL[w.slice(3)]); continue; }
    if (/^non-?/.test(w) && TYPES.includes(sing(w.replace(/^non-?/, '')))) { if (noun) return null; p.not.push(sing(w.replace(/^non-?/, ''))); continue; }
    if (p.spell && noun) return null;   // "target spell or creature": two zones, not asked
    if (TYPES.includes(s)) { if (p.subs.length && (afterOr || p.listed)) p.either = true; p.types.push(s); noun = true; afterOr = false; continue; }
    if (w === 'card' || w === 'cards') { p.card = true; noun = true; continue; }
    if (w === 'spell' || w === 'spells') { if (afterOr) return null; p.spell = true; noun = true; continue; }
    // a subtype, written with a capital ("target Goblin", "target Aura or Equipment", "creature or Vehicle")
    if (/^[A-Z][a-z'-]+$/.test(raw[i]) && !STOP_UNKNOWN.has(w)) { if (p.types.length && (afterOr || p.listed)) p.either = true; else if (noun && !afterOr) return null; p.subs.push(s); noun = true; afterOr = false; continue; }
    return null;
  }
  // a307 game 43 (For the Common Good, "copies of target token you control", cast with no token): "token" as the noun is a token permanent
  if (!noun && p.flags.token && words[words.length - 1] === 'token' && !p.types.length && !p.subs.length) { p.types.push('permanent'); return p; }
  return noun ? p : null;
}
/** `segs`: the comma-separated pieces of the noun list (token arrays, as written); `tail`: the lower-case words after it. */
function phrase(segs, tail) {
  const p = { n: 1, zone: 'battlefield', whose: 'any', types: [], not: [], subs: [], flags: {}, cols: [], notCols: [], either: false };
  for (let k = 0; k < segs.length; k++) {
    let seg = segs[k];
    if (k > 0 && /^(?:or|and|and\/or)$/i.test(seg[0] || '')) seg = seg.slice(1);
    if (!seg.length) return null;
    p.listed = k > 0;
    if (!item(seg.map(lc), seg, p)) return null;
  }
  const card = p.card, spell = p.spell; delete p.card; delete p.spell; delete p.listed;
  if (spell && (p.types.length > 0 || p.subs.length) && segs.length > 1) return null;   // "target spell, nonland permanent, or card …": two zones, not asked
  let t = tail.join(' '), m;
  if ((m = /^you control\b/.exec(t))) { p.whose = 'you'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:an opponent controls|your opponents control)\b/.exec(t))) { p.whose = 'opp'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^you don'?t control\b/.exec(t))) { p.whose = 'notyou'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:in|from) your graveyard\b/.exec(t))) { if (!card) return null; p.zone = 'graveyard'; p.whose = 'yourgy'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:in|from) (?:an opponent's|your opponents'?) graveyards?\b/.exec(t))) { if (!card) return null; p.zone = 'graveyard'; p.whose = 'oppgy'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:in|from) (?:(?:a|any) graveyard|that player's graveyard|a single graveyard)\b/.exec(t))) { if (!card) return null; p.zone = 'graveyard'; p.whose = 'any'; t = t.slice(m[0].length).trim(); }
  if (card && p.zone !== 'graveyard') return null;       // a card somewhere else (exile, a hand): not read here
  if (spell) { if (p.zone !== 'battlefield' || p.subs.length || Object.keys(p.flags).length) return null; p.zone = 'stack'; }
  // what follows must not narrow the target further in words this reader does not know
  const next = t.split(/\s+/)[0] || '';
  if (/^except it(?:'s| has| is| isn'?t| doesn'?t)\b/.test(t)) return p;   // (a305 g81, Kiki-Jiki: "a copy of target … you control, except it has haste": the copy's exception)
  if (STOP_UNKNOWN.has(next) || /^(?:and\/or|or)$/.test(next)) return null;
  return p;
}
const VERBISH = /^(?:then|and|put|return|destroy|exile|draw|you|it|its|that|create|gain|gains|gets|untap|tap|sacrifice|if|where|until|this|each|target|deals?|loses?|becomes?|fights?|can't|is|are|has|have|to|under|onto|into|from|on|at|unless|except|for|as|instead|search|scry|surveil|mill|shuffle|they|their|those|counter|copy|reveal|look|choose|prevent|regenerate|attach|goad|detain|transform|investigate|proliferate|populate|by|with|without|whose|which|who|of|named|in|a|an|the|your|\d+)$/;
/** After "target": the noun list's comma pieces and the words after it. */
function split(after) {
  // mix116 (Bulk Up: "Double target creature's power until end of turn", cast with only a Greaves-shrouded creature of ours): a
  // possessive noun ends the list ("creature's power"): the target is that creature; the words after it are the tail
  const raw = after.replace(/^((?:[A-Za-z-]+ )*?(?:creature|artifact|enchantment|land|planeswalker|permanent))'s\b/i, '$1 \u2019s').replace(/[.;:!?]+(?=\s|$)/g, ' . ').replace(/,(?=\s|$)/g, ' , ').split(/\s+/).filter(Boolean);
  const segs = [[]]; let i = 0;
  for (; i < raw.length; i++) {
    const w = raw[i], l = lc(w);
    if (w === '.') break;
    if (w === ',') {
      const nx = lc(raw[i + 1] || '');
      if (!nx || nx === 'target' || (VERBISH.test(nx) && !/^(?:or|and)$/.test(nx))) break;
      if (/^(?:or|and)$/.test(nx)) { const n2 = lc(raw[i + 2] || ''); if (!n2 || n2 === 'target' || VERBISH.test(n2)) break; }
      segs.push([]); continue;
    }
    const cur = segs[segs.length - 1];
    const known = FLAGS.has(l) || COL[l] || /^non/.test(l) || TYPES.includes(sing(l)) || l === 'card' || l === 'cards' || l === 'spell' || l === 'spells' || (/^[A-Z][a-z'-]+$/.test(w) && !STOP_UNKNOWN.has(l) && !(VERBISH.test(l)));
    if (/^(?:or|and|and\/or)$/.test(l)) { const nx = lc(raw[i + 1] || ''); if (nx === 'target' || !cur.length && segs.length === 1) break; const nxKnown = FLAGS.has(nx) || COL[nx] || /^non/.test(nx) || TYPES.includes(sing(nx)) || /^[A-Z][a-z'-]+$/.test(raw[i + 1] || '') && !STOP_UNKNOWN.has(nx) && !VERBISH.test(nx); if (!nxKnown) break; cur.push(w); continue; }
    if (!known) break;
    cur.push(w);
  }
  return { segs, tail: raw.slice(i).filter(w => w !== ',' && w !== '.').map(lc) };
}

const CACHE = new Map();
function read(text) {
  const key = String(text || '');
  if (CACHE.has(key)) return CACHE.get(key);
  const out = [];
  let t = key.replace(/\([^)]*\)/g, ' ').replace(/"[^"]*"/g, ' ').replace(/“[^”]*”/g, ' ');
  const modal = /\bchoose (?:one|two|three|four|any number|up to|one or (?:both|more))\b[^.]*[—-]|•|\bentwine\b|\bescalate\b|\bstrive\b|\bspree\b|\btiered\b/i.test(t);
  // a second target that stands in for the first ("If this spell was kicked, exile target nonland permanent instead"): not asked
  const swapped = t.split(/(?<=[.!?])\s+|\n+/).some(x => /\btarget\b.*\binstead\b|\binstead\b.*\btarget\b/i.test(x));
  if (!modal && !swapped) {
    for (const line of t.split(/\n+/)) {
      if (/^(?:kicker|multikicker|flashback|overload|buyback|replicate|cycling|[a-z]+cycling|madness|suspend|splice|bestow|awaken|surge|spectacle|emerge|escape|jump-start|retrace|foretell|cleave|casualty|demonstrate|conspire|storm|cascade|rebound|convoke|delve|affinity|improvise|undaunted|assist|gift|offspring|bargain|plot|harmonize|freerunning|miracle|disturb|evoke|prototype|ninjutsu|equip|enchant|reconfigure|crew|saddle|station|warp|mayhem|web-slinging|sneak|impending|aftermath|fuse)\b/i.test(line.trim())) continue;
      if (/:\s/.test(line)) continue;   // an ability printed on the card ("Forecast — {2}{W}, Reveal this card from your hand: Tap target …"): its own
      for (const sent of line.split(/(?<=[.!?])\s+/)) {
        const re = /\btarget\b/gi; let m;
        while ((m = re.exec(sent))) {
          const before = sent.slice(0, m.index), after = sent.slice(m.index + m[0].length).trim();
          const lb = lc(before);
          // named only under a condition, a later trigger, a choice or a replacement: not asked as the spell is cast
          if (/\b(?:if|when|whenever|unless|instead|otherwise|as long as|for each|rather than|at the beginning|where)\b/.test(lb)) continue;
          const cm = /\b(up to|any number of)?\s*(a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\d+)?\s*(other|another)?\s*$/.exec(lb);
          if (cm && cm[1]) continue;                                   // "up to two target", "any number of target"
          let n = 1;
          if (cm && cm[2]) { if (cm[2] === 'x') continue; n = NUM[cm[2]] || +cm[2] || 1; }
          if (/\bone or (?:two|more|both)\s*$|\bone, two, or three\s*$|\bone or two or three\s*$/.test(lb)) n = 1;   // "one or two target creatures": one is enough
          if (/\beach of\s*$/.test(lb.replace(/\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)?\s*(?:other|another)?\s*$/, ''))) { /* "each of two target creatures": still two */ }
          const sp = split(after);
          const p = phrase(sp.segs, sp.tail);
          if (!p) continue;
          p.n = n; p.other = !!(cm && cm[3]);
          out.push(p);
        }
      }
    }
  }
  CACHE.set(key, out);
  return out;
}
module.exports = { read };
