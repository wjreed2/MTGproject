'use strict';
// The targets a spell (or an activated ability) must be able to choose before it can be cast or activated (601.2c, 602.2b),
// read from its own words. House playtest 23 Dec, A8 / A32 / A75 / A91 / A71.
// The card data often leaves a target out of its effects (Ram Through's "target creature you control" is only in the words),
// files it under a later step with a condition (Victimize's "two target creature cards in your graveyard" under "If you do"),
// or files a number of targets as one (Hex). Game#castable asked only the data's plain targets, so those spells were cast
// with nothing to target and did part of their text.
//   read(words) -> [{ n, zone: 'battlefield' | 'graveyard' | 'stack', whose: 'you' | 'opp' | 'notyou' | 'yourgy' | 'any',
//                     types: [..] (any of), not: [..], subs: [..], flags: { attacking, blocking, tapped, untapped, token,
//                     nontoken, legendary, basic, nonbasic }, cols, notCols }, …]
//   Only phrases whose every word is read are returned; a phrase with words this reader does not know ("with flying", "that
//   attacked this turn", "with mana value X or less") asks nothing, as before. "Up to N target", "any number of target", "X
//   target", a target named after "if" / "when you do" / "instead" / inside quotes, modal lists, and players are never asked.
const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'battle', 'instant', 'sorcery'];
const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const FLAGS = new Set(['attacking', 'blocking', 'tapped', 'untapped', 'token', 'nontoken', 'legendary', 'basic', 'nonbasic']);
const STOP_UNKNOWN = new Set(['with', 'without', 'that', 'of', 'named', 'whose', 'other', 'it', 'which', 'who', 'not', 'except', 'this', 'equipped', 'enchanted', 'attached', 'dealt', 'blocked', 'controlled', 'owned', 'in', 'from', 'on', 'card', 'cards', 'spell', 'spells', 'ability', 'source', 'you', 'an', 'a', 'the', 'your', 'his', 'her', 'their', 'defending']);
const sing = w => (w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

function phrase(words, raw) {   // words: lower-case tokens after "target"; raw: the same tokens as written (capitals)
  const p = { n: 1, zone: 'battlefield', whose: 'any', types: [], not: [], subs: [], flags: {}, cols: [], notCols: [] };
  let i = 0, sawNoun = false, card = false, spell = false, afterOr = false;
  const tail = () => words.slice(i).join(' ');
  for (; i < words.length; i++) {
    const w = words[i], s = sing(w);
    if (w === 'or' || w === 'and' || w === 'and/or') { if (!sawNoun && !p.cols.length && !Object.keys(p.flags).length) return null; if (words[i + 1] === 'target') break; afterOr = true; continue; }
    if (FLAGS.has(w)) { if (sawNoun) return null; p.flags[w] = true; continue; }
    if (COL[w]) { if (sawNoun) return null; p.cols.push(COL[w]); continue; }
    if (/^non/.test(w) && COL[w.slice(3)]) { p.notCols.push(COL[w.slice(3)]); continue; }
    if (w === 'colorless' || w === 'multicolored' || w === 'monocolored') return null;
    if (/^non-?/.test(w) && TYPES.includes(sing(w.replace(/^non-?/, '')))) { p.not.push(sing(w.replace(/^non-?/, ''))); continue; }
    if (TYPES.includes(s)) { p.types.push(s); sawNoun = true; continue; }
    if (w === 'player' || w === 'players' || w === 'opponent' || w === 'opponents') return null;   // a player: always there
    if (w === 'card' || w === 'cards') { card = true; sawNoun = true; continue; }
    if (w === 'spell' || w === 'spells') { spell = true; sawNoun = true; continue; }
    // a subtype, written with a capital ("target Goblin", "target Aura", "target Equipment")
    if (/^[A-Z][a-z'-]+$/.test(raw[i]) && !STOP_UNKNOWN.has(w) && (!sawNoun || (afterOr && p.subs.length && !p.types.length))) { p.subs.push(s); sawNoun = true; afterOr = false; continue; }
    break;
  }
  if (!sawNoun) return null;
  let t = tail();
  // where and whose
  let m;
  if ((m = /^you control\b/.exec(t))) { p.whose = 'you'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:an opponent controls|your opponents control)\b/.exec(t))) { p.whose = 'opp'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^you don'?t control\b/.exec(t))) { p.whose = 'notyou'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:in|from) your graveyard\b/.exec(t))) { if (!card) return null; p.zone = 'graveyard'; p.whose = 'yourgy'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:in|from) (?:an opponent's|your opponents'?) graveyards?\b/.exec(t))) { if (!card) return null; p.zone = 'graveyard'; p.whose = 'oppgy'; t = t.slice(m[0].length).trim(); }
  else if ((m = /^(?:in|from) (?:(?:a|any) graveyard|that player's graveyard|a single graveyard)\b/.exec(t))) { if (!card) return null; p.zone = 'graveyard'; p.whose = 'any'; t = t.slice(m[0].length).trim(); }
  if (card && p.zone !== 'graveyard') return null;       // a card somewhere else (exile, a hand): not read here
  if (spell) { if (p.zone !== 'battlefield' || p.subs.length || Object.keys(p.flags).length) return null; p.zone = 'stack'; }
  // what follows must not narrow the target further in words this reader does not know
  const next = t.split(/\s+/)[0] || '', next2 = t.split(/\s+/)[1] || '';
  if (STOP_UNKNOWN.has(next) || (/^(?:and\/or|or|and)$/.test(next) && next2 !== 'target' && !/^(?:put|return|destroy|exile|draw|you|it|its|that|then|create|gain|untap|tap)$/.test(next2))) return null;
  return p;
}

const CACHE = new Map();
function read(text) {
  const key = String(text || '');
  if (CACHE.has(key)) return CACHE.get(key);
  const out = [];
  let t = key.replace(/\([^)]*\)/g, ' ').replace(/"[^"]*"/g, ' ').replace(/“[^”]*”/g, ' ');
  const modal = /\bchoose (?:one|two|three|four|any number|up to|one or (?:both|more))\b[^.]*[—-]|•|\bentwine\b|\bescalate\b|\bstrive\b|\bspree\b|\btiered\b/i.test(t);
  if (!modal) {
    for (const line of t.split(/\n+/)) {
      if (/^(?:kicker|multikicker|flashback|overload|buyback|replicate|cycling|[a-z]+cycling|madness|suspend|splice|bestow|awaken|surge|spectacle|emerge|escape|jump-start|retrace|foretell|cleave|casualty|demonstrate|conspire|storm|cascade|rebound|convoke|delve|affinity|improvise|undaunted|assist|gift|offspring|bargain|plot|harmonize|freerunning|miracle|disturb|evoke|prototype|ninjutsu|equip|enchant|reconfigure|crew|saddle|station|warp|mayhem|web-slinging|sneak|impending|aftermath|fuse)\b/i.test(line.trim())) continue;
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
          if (/\beach of\s*$/.test(lb.replace(/\b(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+)?\s*(?:other|another)?\s*$/, ''))) { /* "each of two target creatures": still two */ }
          const rawWords = after.replace(/[.,;:!?]+(?=\s|$)/g, ' , ').split(/\s+/).filter(Boolean);
          const stop = rawWords.findIndex(w => w === ',');
          const use = stop >= 0 ? rawWords.slice(0, stop) : rawWords;
          // a list "artifact, creature, or enchantment": keep reading across its commas
          let full = use;
          if (stop >= 0 && /^(?:or|and)$/.test(lc(rawWords[stop + 1] || '')) ) { const rest = rawWords.slice(stop + 1); const s2 = rest.findIndex(w => w === ','); full = use.concat(s2 >= 0 ? rest.slice(0, s2) : rest); }
          else if (stop >= 0 && use.length === 1 && TYPES.includes(sing(lc(use[0]))) && lc(rawWords[stop + 1] || '') !== 'target' && TYPES.includes(sing(lc(rawWords[stop + 1] || '')))) { const rest = rawWords.slice(stop + 1).filter(w => w !== ','); full = use.concat(rest); }
          const p = phrase(full.map(lc), full);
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
