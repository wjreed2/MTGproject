'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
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

const DONE = ['recover', 'flying', 'reach', 'cascade', 'suspend', 'melee', 'undaunted', 'phasing', 'soulshift', 'renown', 'fading', 'exploit',
  // P40
  'compleated', 'riot', 'ravenous', 'fabricate', 'backup', 'mobilize', 'squad', 'offspring', 'outlast', 'partner with', 'plot', 'station',
  // P38b: the evergreen and combat keywords (plain; hexproof from <qualities>)
  'trample', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'menace', 'vigilance', 'haste', 'defender', 'hexproof', 'hexproof from',
  'indestructible', 'flash', 'ward',
  // P38c
  'enchant', 'equip',
  // P39b
  'level up', 'sunburst',
  // P40b
  'role token', 'craft',
  // P46: the keyword actions (SPECIAL actionKw)
  'mill', 'scry', 'surveil', 'fateseal',
  // P55: toxic N (702.164; NUMBERED)
  'toxic',
  // P55e: exalted (702.83), shroud (702.18), storm (702.40), exert (701.43)
  'exalted', 'shroud', 'storm', 'exert',
  // K7: cipher (702.99), freerunning (702.173), blight (keyword action)
  'cipher', 'freerunning', 'blight',
  // K5: split second (702.61, plain; Table#splitSecond reads kw()), vanishing (702.63, SPECIAL), soulbond (702.95, plain), ascend
  // (702.131, plain), bargain (702.166, plain)
  'split second', 'vanishing', 'soulbond', 'ascend', 'bargain',
  // K5: choose a background (702.124k, plain): a deck-building rule (a second commander); nothing in play (Game#audit skips it)
  'choose a background'];
/** Keywords whose printed form carries a number ("Renown 2"): `name N`. */
const NUMBERED = new Set(['soulshift', 'renown', 'fading', 'fabricate', 'toxic']);
// K8: rampage N (702.23), annihilator N (702.86), afterlife N (702.135), hideaway N (702.75) (NUMBERED: rd.param, rd.n the
// printed instances); dethrone (702.105), training (702.149), enlist (702.154) (plain); for mirrodin! (702.163, SPECIAL: its
// line ends in '!'). The code that runs them (Game#kwParams / kwInstances, cards.js keywordTriggers, effects.js hideaway) reads
// rd.param / rd.n only.
const K8_NUMBERED = ['rampage', 'annihilator', 'afterlife', 'hideaway'];
DONE.push(...K8_NUMBERED, 'dethrone', 'training', 'enlist', 'for mirrodin!');
DONE.push('behold', 'increment', 'amplify', 'ripple', 'impending', 'awaken', 'demonstrate', 'champion', 'haunt', 'epic'); NUMBERED.add('amplify'); NUMBERED.add('ripple');   // POOLA (increment: plain, cards.js keyword trigger)
DONE.push('provoke', 'paradigm');   // T4 (paradigm: plain 'Paradigm', Game#castParadigm): plain 'Provoke' (702.39; cards.js keywordTriggers builds the trigger)
DONE.push('ingest', 'spectacle', 'escalate', 'casualty', 'spree', 'harmonize', 'reinforce', 'recruit', 'conspire', 'airbend', 'reconfigure', 'waterbend', 'aura swap', 'fortify');   // K8b (T326: fortify)
for (const k of K8_NUMBERED) NUMBERED.add(k);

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
function readNumbered(def, name, lines) { const sp = SPECIAL[name]; delete SPECIAL[name]; try { return readOne(def, name, lines); } finally { SPECIAL[name] = sp; } }
function readOne(def, name, lines) {
  if (SPECIAL[name]) return SPECIAL[name](def, lines);
  if (/cycling$/.test(name)) return module.exports.cyclingOf(def, lines);   // P50: every cycling keyword of the card reads the same instances
  // "Suspend N—{cost}" (702.62a): `param` = N time counters, `cost`
  if (name === 'suspend') {
    for (const l of lines) { const m = /^suspend (\d+)\s*[\u2014-]\s*((?:\{[^}]+\})+)$/i.exec(l.trim()); if (m) return { param: +m[1], restriction: null, cost: m[2] }; }
    // "Suspend X—{X}{3}{U}. X can't be 0." (Aeon Chronicler): X time counters, the X paid (Game#cast suspend: info.x, at least 1)
    for (const l of lines) { const m = /^suspend x\s*[\u2014-]\s*((?:\{[^}]+\})*\{x\}(?:\{[^}]+\})*)\.\s*x can'?t be 0\.?$/i.exec(l.trim()); if (m) return { param: 'x', xMin: 1, restriction: null, cost: m[1].toUpperCase() }; }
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
  const lines = linesOf(def), rd = Object.assign({}, def.rdKw);   // (tw a15: a derived def (layers.js, a type change) shares the printed def's rdKw: its granted keywords' "(no printed line)" were written into the printed card's and reported at the next seat's audit)
  for (const k of def.keywords.keys()) { const n = String(k).toLowerCase(); if ((DONE.includes(n) || /cycling$/.test(n)) && (!(n in rd) || n === 'double' || n === 'triple' || n === 'heal' || n === 'discover' || n === 'earthbend' || n === 'prepared')) rd[n] = readOne(def, n, lines); }   // P55c: 'double' is read again once the effect readers have run (cards.js)
  def.rdKw = rd;
  return def;
}

/** The printed keyword wordings of `def` this reader leaves unread: [name, words] pairs. */
function unreadOf(def) {
  if (!def) return [];
  if (!def.rdKw) parse(def);
  return Object.entries(def.rdKw || {}).filter(([, v]) => v && v.unread).map(([k, v]) => [k, v.unread]);
}

// ---------------------------------------------------------------------------------------------------------------------
// P40: compleated, riot, ravenous (plain), fabricate N, backup N (+ the abilities below it), mobilize N / X, squad and
// offspring [cost], outlast [cost], partner with [name], plot [cost], station (striations). Every wording decision of these
// keywords is made here; k7c.js / k7d.js / cards.js / game.js read the fields only.
//   fabricate: { param: N }                mobilize: { param: N } | { param: 'X', formula }
//   squad / offspring: { cost: '<words>' } (cards.js parseOptCost pays it)   outlast / plot: { cost: '{1}{W}' } (mana only)
//   partner with: { name }                 backup: { ns: [N…], grants: { kws, trig, acts } } (records of the card itself)
//   station: { creatureAt, tiers: [{ n, text, kws }], recN: Map(record → N) }
// A data record that is the keyword's own spelled-out copy is recognised by ownCopy(name, text) (the code drops those).
const plain = name => (def, lines) => {
  let n = 0;
  for (const l of lines) { const items = keywordItems(l); if (items) n += items.filter(x => x === name).length; }
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(l => l.toLowerCase().includes(name)) || '(no printed line)' };
};
const MANA = /^(?:\{[^}x]+\})+$/i;
/** "Squad {2}", "Squad—{1}, Discard a card.", "Offspring {1}{R}", "Outlast {W}", "Plot {2}{U}": the cost words after the name. */
/** T190: a card with no plot cost whose ability exiles a spell that "becomes plotted" (Aven Interrupter; read/exile.js rd.plot). */
/** trip3 (Fblthp, Lost on the Range): "The top card of your library has plot. The plot cost is equal to its mana cost. / You may plot
 *  nonland cards from the top of your library.": its controller may plot the top card of their library (Game#castable plot_exile) */
function plotTop(def) { const t = String((def && def.text) || '').replace(/\([^)]*\)/g, ' '); return /(?:^|\n)the top card of your library has plot\. the plot cost is equal to its mana cost\.?\s*(?:\n|$)/im.test(t) && /(?:^|\n)you may plot nonland cards from the top of your library\.?\s*(?:\n|$)/im.test(t); }
function plotByExile(def) { return [].concat((def && def.abilities) || []).some(a => a && ((a.effects || []).some(e => e && e.op === 'exile' && /^exile target [a-z ]*spell\. it becomes plotted\.?$/i.test(String(e.text || '').trim()))
  // e2 (Kellan Joins Up): "you may exile a nonland card … from your hand. If you do, it becomes plotted" (read/play_from_zone.js 'plotted')
  || /\byou may exile an? (?:nonland )?card (?:with mana value \d+ or less )?from (?:your hand|among them)\. if you do, it becomes plotted\b/i.test(String(a.text || ''))
  // T326 day A (Jace Reawakened): "You may exile a nonland card … from your hand. If you do, it becomes plotted." (read/grant_keyword.js form 'plotted')
  || ((a.effects || []).some(e => e && e.op === 'exile') && (a.effects || []).some(e => e && e.op === 'grant_keyword' && /^it becomes plotted\.?$/i.test(String(e.text || '').trim())))
  // mix25 (Mohiam, Imperial Truthsayer): "exile the top card of two target players' libraries. For each nonland card exiled this way, …
  // it becomes plotted" (read/play_from_zone.js 'plotted': each for its owner)
  || ((a.effects || []).some(e => e && e.op === 'exile') && (a.effects || []).some(e => e && e.op === 'play_from_zone' && /^it becomes plotted(?:; its owner may cast it as a sorcery on a later turn without paying its mana cost)?\.?$/i.test(String(e.text || '').trim()))))); }   // (e2, Make Your Own Luck: "from among them", read/grant_keyword.js 'plotted')
function costOf(def, lines, name, manaOnly) {
  const p = String(def.keywords.get(name) || '').trim();
  let words = null, line = null;
  for (const l of lines) { const m = new RegExp('^' + name + '(?:\\s*[—–-]\\s*|\\s+)(.+?)\\.?$', 'i').exec(l); if (m) { words = m[1].trim(); line = l; break; } }
  const cost = words || (p && !/^x$/i.test(p) ? p : null);
  if (!cost) return { unread: lines.find(l => l.toLowerCase().includes(name)) || '(no printed line)' };
  if (manaOnly && !MANA.test(cost.replace(/\s+/g, ''))) return { unread: line || cost };
  if (!manaOnly && !MANA.test(cost.replace(/\s+/g, ''))) {
    const pc = require('../cards').parseOptCost(cost);
    if (!pc) return { unread: line || cost };
  }
  return { param: null, restriction: null, cost: manaOnly ? cost.replace(/\s+/g, '').toUpperCase() : cost, n: 1 };
}
const normLine = t => String(t || '').replace(/\s*\([^)]*\)/g, '').replace(/\.$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
const STATION_KW = new Set(['flying', 'first strike', 'double strike', 'trample', 'lifelink', 'vigilance', 'haste', 'menace', 'deathtouch', 'reach', 'hexproof', 'indestructible']);
const normS = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9+{}\/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** The data's own readings of a station symbol as a condition ("9+", "as long as it has 8 or more charge counters"). */
const STATION_COND = /^(?:at )?(\d+)\+?(?: charge counters?)?(?:;.*)?$|^(?:as long as (?:this \w+|it) has )?(\d+) or more charge counters(?: on it)?\b/i;
const stationCondN = c => { const m = c && STATION_COND.exec(String(c.text || '').trim()); return m ? +(m[1] || m[2]) : null; };

// P38b: "Hexproof from <qualities>" (702.11d-e). def.rdKw['hexproof from'].from = the qualities: a colour letter, 'mono',
// 'multi', a card type ('instant', 'planeswalker', 'artifact' …) or 'abilities' (activated and triggered abilities). The card
// data also lists plain 'hexproof' for these cards: rdKw.hexproof = { notPrinted: true } then, and Game#chars leaves it out.
const HEX_Q = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', monocolored: 'mono', multicolored: 'multi', 'each color': ['W', 'U', 'B', 'R', 'G'],
  instants: 'instant', sorceries: 'sorcery', planeswalkers: 'planeswalker', artifacts: 'artifact', creatures: 'creature', enchantments: 'enchantment',
  'activated and triggered abilities': 'abilities' };
const HEX_FROM = /(?:^|[,;]\s*)hexproof from ([a-z ,]+?)\.?$/i;
function hexFromLines(lines) { return lines.map(l => HEX_FROM.exec(l)).filter(Boolean).map(m => ({ line: m[0], q: m[1].trim().toLowerCase() })); }
function hexQualities(q) {
  if (HEX_Q[q]) return [].concat(HEX_Q[q]).map(x => x);
  const parts = q.split(/\s*,\s*(?:and |or )?|\s+and\s+/).map(s => s.trim()).filter(Boolean);
  return parts.length > 1 && parts.every(x => typeof HEX_Q[x] === 'string') ? parts.map(x => HEX_Q[x]) : null;
}

/**
 * P38b's plain keywords. A keyword the card data lists but the card only names inside a sentence ("Other Soldiers you
 * control have vigilance, trample, and haste.", "Create a 6/6 … token with flying, trample, and …", "choose first strike,
 * vigilance, or lifelink") is not the card's own: { notPrinted: true }, and Game#chars leaves it out. One behind a sticker
 * cost or a mode ("{TK}{TK} — Trample", "• 4 — lifelink") stays unread.
 */
const SENTENCE = /[.!]["\u201d]?\s*$/;
const evergreen = name => (def, lines) => {
  const r = plain(name)(def, lines);
  if (!r.unread || def.kwStub) return r;
  if (!lines.length) return { param: null, restriction: null, cost: null, n: 1 };   // no printed text at all (a face-down or test card): the data's keyword
  const re = new RegExp('\\b' + name + '\\b', 'i');
  const named = lines.filter(l => re.test(l));
  if (named.length && named.every(l => SENTENCE.test(l) && !/\{TK\}|^\s*[\u2022•]/i.test(l))) return { param: null, restriction: null, cost: null, n: 0, notPrinted: true };
  return r;
};

const SPECIAL = {
  // ward [cost] (702.21): the instances and costs from read/ward.js (mana, life, discard, sacrifice, …); ward.js plays them
  ward(def, lines) {
    const ws = require('./ward').printed(def);
    if (ws.length) { const u = ws.find(w => w.unread); return u ? { unread: 'ward—' + u.text } : { param: null, restriction: null, cost: ws[0].text, costs: ws, n: ws.length }; }
    if (def.kwStub || !lines.length) return { param: null, restriction: null, cost: null, n: 1 };
    const named = lines.filter(l => /\bward\b/i.test(l));
    if (named.length && named.every(l => SENTENCE.test(l))) return { param: null, restriction: null, cost: null, n: 0, notPrinted: true, granted: true };
    return { unread: named[0] || '(no printed line)' };
  },
  // (T326 Goddric, Cloaked Reveler: "Celebration — As long as …, ~ is a Dragon with base power and toughness 4/4, flying, and …":
  // flying named only in "as long as" sentences is what that change gives (read/change_type.js sp.kws, layers.js), not printed.
  // Any other unread flying stays unread: a token's "Flying, devour 2." is its own keyword line.)
  flying(def, lines) {
    const r = plain('flying')(def, lines);
    if (!r.unread || def.kwStub || !lines.length) return r;
    const named = lines.filter(l => /\bflying\b/i.test(l));
    return named.length && named.every(l => /^(?:[a-z' ]{3,30} — )?as long as\b[^.]*\bflying\b/i.test(l) && SENTENCE.test(l)) ? evergreen('flying')(def, lines) : r;
  },
  trample: evergreen('trample'), 'first strike': evergreen('first strike'), 'double strike': evergreen('double strike'),
  deathtouch: evergreen('deathtouch'), lifelink: evergreen('lifelink'), menace: evergreen('menace'), vigilance: evergreen('vigilance'),
  haste: evergreen('haste'), defender: evergreen('defender'), indestructible: evergreen('indestructible'), flash: evergreen('flash'),
  hexproof(def, lines) {
    const r = plain('hexproof')(Object.assign(Object.create(def), { kwStub: false }), lines);
    if (!r.unread) return r;
    if (hexFromLines(lines).length) return { param: null, restriction: null, cost: null, n: 0, notPrinted: true };   // only "hexproof from …"
    if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
    return evergreen('hexproof')(def, lines);
  },
  'hexproof from'(def, lines) {
    const hs = hexFromLines(lines);
    if (!hs.length) return { unread: lines.find(l => /hexproof from/i.test(l)) || '(no printed line)' };
    const from = [];
    for (const h of hs) { const q = hexQualities(h.q); if (!q) return { unread: h.line }; from.push(...q); }
    return { param: null, restriction: null, cost: null, from, n: hs.length };
  },
  compleated: plain('compleated'), riot: plain('riot'), ravenous: plain('ravenous'),
  mobilize(def, lines) {
    const p = String(def.keywords.get('mobilize') || '').trim();
    for (const l of lines) {
      const m = /^mobilize (\d+)$/i.exec(l); if (m) return { param: +m[1], restriction: null, cost: null, n: 1 };
      const x = /^mobilize x, where x is (.+?)\.?$/i.exec(l); if (x) return { param: 'X', formula: x[1], restriction: null, cost: null, n: 1 };
    }
    if (/^\d+$/.test(p)) return { param: +p, restriction: null, cost: null, n: 1 };
    return { unread: lines.find(l => /mobilize/i.test(l)) || '(no printed line)' };
  },
  squad: (def, lines) => costOf(def, lines, 'squad', false),
  offspring: (def, lines) => costOf(def, lines, 'offspring', false),
  outlast: (def, lines) => costOf(def, lines, 'outlast', true),   // the printed one; "… have outlast {2}" is granted (grant_keyword, P41)
  plot: (def, lines) => { const c = costOf(def, lines, 'plot', true); return c.unread && plotByExile(def) ? { param: null, restriction: null, cost: null, n: 1, by: 'exile' } : c.unread && plotTop(def) ? { param: null, restriction: null, cost: null, n: 1, by: 'top' } : c; },   // (trip3 'top': Fblthp)   // (T190: no plot cost; "exile target spell. It becomes plotted.")
  'partner with'(def, lines) {
    const p = String(def.keywords.get('partner with') || '').trim();
    const l = lines.find(x => /^partner with\s+\S/i.test(x));
    const nm = (p || (l ? l.replace(/^partner with\s+/i, '') : '')).replace(/\.$/, '').trim();
    if (!nm) return { unread: l || '(no printed line)' };
    return { param: null, name: /^itself$/i.test(nm) ? (def.frontName || def.name) : nm, restriction: null, cost: null, n: 1 };
  },
  backup(def) {
    const raw = String(def.faceText || def.text || '').split('\n');
    const i = raw.findIndex(l => /^\s*backup \d+/i.test(l));
    if (i < 0) return { unread: '(no printed backup line)' };
    const ns = [...raw[i].replace(/\([^)]*\)/g, '').matchAll(/\bbackup (\d+)/gi)].map(m => +m[1]);
    const grants = { kws: [], trig: [], acts: [] }, unread = [];
    for (const r0 of raw.slice(i + 1)) {
      const line = normLine(r0); if (!line) continue;
      const words = line.split(/,\s*/);
      if (words.every(w => def.keywords.has(w))) { grants.kws.push(...words); continue; }
      const same = r => { const t = normLine(r.a && r.a.text); return t === line || t.replace(/^[a-z' -]+ — /, '') === line.replace(/^[a-z' -]+ — /, ''); };
      const tr = (def.triggers || []).find(same), ac = (def.activated || []).find(same);
      // a static line granted as a keyword-like flag until end of turn: "can't be blocked by creatures with power 2 or less"
      // (Chomping Kavu: the blim: key table.js reads), "assigns combat damage equal to its toughness rather than its power"
      // (Streetwise Negotiator: Game#combatPower reads 'by_toughness')
      const bl = !tr && !ac && /^this creature can'?t be blocked\b/.test(line) ? require('./restriction').blockLimit(line) : null;
      if (bl) { grants.kws.push(bl); continue; }
      if (!tr && !ac && /^this creature assigns combat damage equal to its toughness rather than its power$/.test(line)) { grants.kws.push('by_toughness'); continue; }
      if (tr) grants.trig.push(tr); else if (ac) grants.acts.push(ac); else unread.push(r0.replace(/\s*\([^)]*\)/g, '').trim());
    }
    if (unread.length) return { unread: 'granting: ' + unread.join(' / ') };
    return { param: ns[0], ns, grants, restriction: null, cost: null, n: ns.length };
  },
  station(def) {
    const printed = String(def.faceText || def.text || '');
    if (!/(^|\n)\s*station\b/i.test(printed)) return { unread: '(no printed station line)' };
    const at = /it'?s an artifact creature at (\d+)\+/i.exec(printed);
    let creatureAt = at ? +at[1] : null; const tiers = []; let cur = null;
    for (const raw of printed.split('\n')) {
      const line = raw.trim(); if (!line) continue;
      const m = /^(\d+)\+\s*\|\s*(.*)$/.exec(line);
      if (m) { cur = +m[1]; tiers.push({ n: cur, text: m[2], key: normS(m[2]) }); continue; }
      if (cur != null) tiers.push({ n: cur, text: line, key: normS(line) });
    }
    // T326 (S.S. Botany Bay): no reminder text: a printed power and toughness is the box beside the highest striation (721.2b), the
    // artifact creature at that many charge counters
    if (creatureAt == null && tiers.length && def.basePower != null && def.baseToughness != null && def.types && def.types.has('artifact')) creatureAt = Math.max(...tiers.map(t => t.n));
    if (creatureAt != null && !tiers.some(t => t.n === creatureAt)) tiers.push({ n: creatureAt, text: '', key: '', pt: true });
    const recN = new Map(), seen = new Set();
    for (const k of ['triggers', 'statics', 'activated', 'replacements', 'manaAbilities']) for (const r of def[k] || []) {
      const t = String((r.a && r.a.text) || '').trim();
      if (/^\s*station\b/i.test(t)) continue;
      const pm = /^(\d+)\+\s*\|\s*(.*)$/.exec(t), key = normS(pm ? pm[2] : t);
      const tier = tiers.find(x => x.key && (x.key === key || (key && x.key.startsWith(key)) || (key && key.startsWith(x.key))));
      if (!tier && !pm) continue;
      if (tier) seen.add(tier);
      recN.set(r, tier ? tier.n : +pm[1]);
    }
    const unread = [];
    for (const t of tiers) {
      if (t.pt || seen.has(t)) continue;
      const kws = t.text.replace(/\.$/, '').split(/,\s*|\s+and\s+/).map(s => s.trim().toLowerCase()).filter(Boolean);
      if (kws.length && kws.every(k => STATION_KW.has(k))) { t.kws = kws; continue; }
      unread.push(t.n + '+ | ' + t.text.slice(0, 60));
    }
    if (unread.length) return { unread: unread.join(' / ') };
    return { param: null, creatureAt, tiers, recN, restriction: null, cost: null, n: 1 };
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// P38c: Enchant [object] (702.5, 303.4). Read from the PRINTED "Enchant …" line (the data's keyword parameter is
// sometimes shorter than the card: Super State's is "creature", its line "Enchant creature you control"):
//   rdKw.enchant = { player: true, opp }                       "Enchant player" / "Enchant opponent"
//                | { card: true, types: ['creature'] }        "Enchant creature card in a graveyard" (in any graveyard)
//                | { alts: [ALT…], who }                       a permanent: one of the alternatives, under `who`
//   ALT = { type: card type | null, sub: subtype | null, also: [card types], not: { types, subs, colors, basic, commander },
//           colors: [letters], sup: ['legendary'|'snow'|'basic'], tapped, modified, withoutKw, powerMax, mvMax, otherAura }
//   who = 'you' | 'opp' | 'notyou' | null.
// Game#enchantOk / #enchantHosts, the state-based check (704.5m), cards.js (auraNeedsHost, enchantLand), pilot.js and
// human.js read these fields only (enchantFits below).
const COLW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const CARD_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'battle', 'instant', 'sorcery']);
const ENCHANT_LINE = /^enchant (.+?)\.?$/i;
function enchantPhrase(ph) {
  let s = ph.trim().toLowerCase();
  if (s === 'player') return { player: true, opp: false };
  if (s === 'opponent') return { player: true, opp: true };
  let m = /^([a-z]+) card in a graveyard$/.exec(s);
  if (m && CARD_TYPES.has(m[1])) return { card: true, types: [m[1]] };
  let who = null;
  if ((m = / (you control|an opponent controls|you don't control)$/.exec(s))) { who = m[1] === 'you control' ? 'you' : m[1] === 'an opponent controls' ? 'opp' : 'notyou'; s = s.slice(0, m.index); }
  const tail = {};
  if ((m = / without (flying)$/.exec(s))) { tail.withoutKw = m[1]; s = s.slice(0, m.index); }
  else if ((m = / with power (\d+) or less$/.exec(s))) { tail.powerMax = +m[1]; s = s.slice(0, m.index); }
  else if ((m = / with mana value (\d+) or less$/.exec(s))) { tail.mvMax = +m[1]; s = s.slice(0, m.index); }
  else if ((m = / with another aura attached to it$/.exec(s))) { tail.otherAura = true; s = s.slice(0, m.index); }
  let colors = null;
  if ((m = /^((?:white|blue|black|red|green)(?:,? or (?:white|blue|black|red|green))+) /.exec(s))) { colors = m[1].split(/,? or /).map(c => COLW[c]); s = s.slice(m[0].length); }
  const alts = [];
  for (const part of s.split(/,? or |, /)) {
    const w = part.trim().split(/\s+/), noun = w.pop();
    if (!noun || !/^[a-z'-]+$/.test(noun)) return null;
    const alt = Object.assign({ type: null, sub: null, also: [], not: { types: [], subs: [], colors: [], basic: false, commander: false }, colors: colors ? colors.slice() : [], sup: [], tapped: false, modified: false }, tail);
    if (CARD_TYPES.has(noun)) alt.type = noun; else alt.sub = noun;
    for (const x of w) {
      let n;
      if (x === 'tapped') alt.tapped = true;
      else if (x === 'modified') alt.modified = true;
      else if (x === 'legendary' || x === 'snow' || x === 'basic') alt.sup.push(x);
      else if (COLW[x]) alt.colors.push(COLW[x]);
      else if (CARD_TYPES.has(x)) alt.also.push(x);
      else if ((n = /^non-?([a-z]+)$/.exec(x))) {
        if (COLW[n[1]]) alt.not.colors.push(COLW[n[1]]);
        else if (n[1] === 'basic') alt.not.basic = true;
        else if (n[1] === 'commander') alt.not.commander = true;
        else if (CARD_TYPES.has(n[1])) alt.not.types.push(n[1]);
        else alt.not.subs.push(n[1]);
      } else return null;
    }
    alts.push(alt);
  }
  return alts.length ? { alts, who } : null;
}
SPECIAL.enchant = (def, lines) => {
  const ls = lines.map(l => ENCHANT_LINE.exec(l)).filter(Boolean);
  if (!ls.length) {
    // an Aura made by the engine with no printed line (a Role, a bestowed creature): the data's parameter
    const p = String(def.keywords.get('enchant') || '').trim();
    // (no printed line names enchant at all: a synthetic card, a Role token, a bestowed creature — the data's parameter is all there is)
    const r = p && (def.kwStub || !lines.some(l => /\benchant\b/i.test(l)) || def.bestowed) ? enchantPhrase(p) : null;
    return r ? Object.assign(r, { param: p, restriction: null, cost: null, n: 1 }) : { unread: lines.find(l => /enchant/i.test(l)) || '(no printed enchant line)' };
  }
  const r = enchantPhrase(ls[0][1]);
  if (!r || ls.length > 1 && ls.some(x => x[1].toLowerCase() !== ls[0][1].toLowerCase())) return { unread: ls[0][0] };
  return Object.assign(r, { param: ls[0][1], restriction: null, cost: null, n: 1 });
};
/** The read enchant line of an Aura def, or null (none, or unread: Game#audit records that). */
function enchantOf(def) {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('enchant')) return null;
  if (!def.rdKw || !('enchant' in def.rdKw)) {   // only this keyword: cards.js asks before the card's other records exist
    // (tw a31 game 51: a def made from another (Necromancy's "becomes an Aura with enchant …", Object.create of the card) inherits the
    // card's rdKw: its own copy is written, never the card's, or the card itself reads as having an unread enchant line)
    const own = !!def.rdKw && Object.prototype.hasOwnProperty.call(def, 'rdKw');
    const rd = own ? def.rdKw : Object.assign({}, def.rdKw || {}); rd.enchant = readOne(def, 'enchant', linesOf(def));
    if (!own) try { Object.defineProperty(def, 'rdKw', { value: rd, writable: true, enumerable: true, configurable: true }); } catch (_) { def.rdKw = rd; }
  }
  const r = def.rdKw.enchant;
  return r && !r.unread ? r : null;
}
/**
 * Does permanent `o` fit Aura `aura`'s enchant line (its controller `g`; 303.4a)? Characteristics only: targeting
 * (hexproof, shroud, protection) is the caster's check (Game#enchantOk). null when the line is not a permanent one.
 */
function enchantFits(g, aura, o, rd) {
  rd = rd || enchantOf(aura.def);
  if (!rd || !rd.alts) return null;
  if (!o || o === aura || o.zone !== 'battlefield') return false;
  const h = o.home || g;
  if ((rd.who === 'you' && h !== g) || ((rd.who === 'opp' || rd.who === 'notyou') && h === g)) return false;
  const F = require('../filter');
  const isT = t => t === 'permanent' || (t === 'creature' ? h.isCreature(o) : t === 'land' ? !!(h.isLandObj ? h.isLandObj(o) : o.def.isLand) : o.def.types.has(t));
  const cols = o.def.colors || [];
  return rd.alts.some(a => (!a.type || isT(a.type)) && (!a.sub || F.hasSub(h, o, a.sub)) && a.also.every(isT)
    && !a.not.types.some(isT) && !a.not.subs.some(s => F.hasSub(h, o, s)) && !a.not.colors.some(c => cols.includes(c))
    && !(a.not.basic && o.def.supertypes && o.def.supertypes.has('basic')) && !(a.not.commander && o.isCommander)
    && (!a.colors.length || a.colors.some(c => cols.includes(c))) && a.sup.every(s => o.def.supertypes && o.def.supertypes.has(s))
    && (!a.tapped || !!o.tapped) && (!a.modified || h.isModified(o)) && (!a.withoutKw || !h.hasKw(o, a.withoutKw))
    && (a.powerMax == null || h.chars(o).power <= a.powerMax) && (a.mvMax == null || (o.def.mv || 0) <= a.mvMax)
    && (!a.otherAura || h.bf.concat(g.bf).some(x => x !== aura && x.attachedTo === o && x.def.isAura)));
}
/** Does card `c` in a graveyard fit an "Enchant <type> card in a graveyard" line? null for any other line. */
function enchantCardFits(aura, c, rd) {
  rd = rd || enchantOf(aura.def);
  if (!rd || !rd.card) return null;
  return !!c && c !== aura && c.zone === 'graveyard' && rd.types.every(t => t === 'creature' ? !!c.def.isCreature : c.def.types.has(t));
}
/** "Enchant Forest" / "Enchant land you control" …: the land word for cards.js def.enchantLand ('land', 'basic land', a land subtype), or null. */
const LAND_SUBS = new Set(['forest', 'plains', 'island', 'swamp', 'mountain']);
function enchantLandWord(def) {
  const rd = enchantOf(def);
  if (!rd || !rd.alts || rd.alts.length !== 1) return null;
  const a = rd.alts[0];
  if (a.type === 'land' && !a.not.types.length && !a.not.subs.length && !a.not.basic) return a.sup.includes('basic') ? 'basic land' : a.sup.length ? null : 'land';
  return a.sub && LAND_SUBS.has(a.sub) ? a.sub : null;
}

// P38c: Equip [quality] [cost] (702.6). "[Cost]: Attach this Equipment to target [quality] creature you control. Activate
// only as a sorcery." Read from each printed equip line:
//   rdKw.equip = { inst: [{ line, cost, qual }], n }   cost = the cost words ('{2}', '{B/P}{B/P}', 'Sacrifice a creature', …)
//   qual = { legendary, commander, token, subs: ['halfling', …] }   (an empty qual: any creature you control)
// The ability's cost is paid by the activated part (read/activated.js reads the record; a cost it cannot read leaves the
// equip unread). Game#activatable (offered only with a creature it may go on), effects.js attach and the state-based check
// (704.5n) read these fields.
// "Equip {2}", "Equip legendary creature {3}", "Equip Shaman, Warlock, or Wizard {1}", "Equip—Pay 3 life.", "Equip {0}. Activate only once each turn."
const EQUIP_LINE = /^equip(?:\s+([a-z][a-z ,'-]*?))?\s*(?:[—–-]\s*)?((?:\{[^}]+\})+(?:,\s*(?:pay|sacrifice|discard)\b[^.]*)?|(?:pay|sacrifice|discard|remove|exile|tap|return)\b[^.]*)\.?(?:\s+(.*))?$/i;
function equipQual(words) {
  const q = { legendary: false, commander: false, token: false, subs: [] };
  if (!words) return q;
  let s = words.trim().toLowerCase();
  if (s === 'commander') { q.commander = true; return q; }
  // T76: "Equip planeswalker {1}" (Luxior, Giada's Gift): the target is a planeswalker you control, not a creature (equipHost)
  if (s === 'planeswalker') { q.type = 'planeswalker'; return q; }
  if (/^legendary creature$/.test(s)) { q.legendary = true; return q; }
  if (/^creature token$/.test(s)) { q.token = true; return q; }
  const subs = s.split(/,? or |, /).map(x => x.trim());
  if (subs.every(x => /^[a-z'-]+$/.test(x) && !CARD_TYPES.has(x))) { q.subs = subs; return q; }
  return null;
}
SPECIAL.equip = (def, lines) => {
  const inst = [];
  for (const l0 of lines) {
    const l = l0.replace(/^[A-Z][^—.]{0,40} — (?=equip\b)/i, '');   // a flavor word before it ("Murasame — Equip {5}", 207.2d)
    if (!/^equip\b/i.test(l) || /^equipped\b|^equip abilities\b/i.test(l)) continue;
    const m = EQUIP_LINE.exec(l);
    if (!m) return { unread: l };
    let qual = equipQual(m[1]);
    if (qual && qual.subs.length) qual = equipDefined(def, qual);
    if (!qual) return { unread: l };
    // a cost that is not mana alone must be one the activated part reads (the record that spells this line out)
    const cost = m[2].trim();
    const flav = t => normLine(t).replace(/^[^—.]{0,40} — (?=equip\b)/, '').replace(/\.$/, '');
    const orSplit = (/^pay (?:\{[^}]+\})+ or [a-z]/i.test(cost) || /^(?:\{[^}]+\})+ or (?:\{[^}]+\})+$/i.test(cost + (m[3] ? ' ' + m[3].trim() : ''))) && (def.activated || []).filter(r => r.a && r.a.orCost && flav(r.a.text) === flav(l)).length === 2;   // e2: cards.js one ability per cost
    if (!orSplit && (/\bor\b/i.test(cost) || /^or\b/i.test(m[3] || ''))) return { unread: l };                                  // "Equip {2} or {B}", "Pay {3} or discard a card"
    const rec = (def.activated || []).find(r => flav(r.a && r.a.text) === flav(l));
    if (rec) { const RA = require('./activated'); if ((def.activated || []).filter(r => r.a && flav(r.a.text) === flav(l)).some(r => { const ra = RA.read(r.a, def); return ra && ra.unread; })) return { unread: l }; }
    else if (!MANA.test(cost.replace(/\s+/g, '')) && (def.activated || []).length) return { unread: l };
    inst.push({ line: l, cost, qual, rider: m[3] || null });
  }
  if (inst.length) return { param: inst[0].cost, restriction: null, cost: inst[0].cost, inst, n: inst.length };
  // the keyword named with no printed line (a granted stub, a token): its cost as given, any creature you control
  const p = String(def.keywords.get('equip') || '').trim();
  if ((def.kwStub || !lines.length) && /^(?:\{[^}]+\})+$/.test(p)) return { param: p, restriction: null, cost: p, inst: [{ line: 'Equip ' + p, cost: p, qual: equipQual(null) }], n: 1 };
  return { unread: lines.find(l => /\bequip\b/i.test(l)) || '(no printed equip line)' };
};
/**
 * The qualifier of the equip ability with printed text `text` on Equipment `def` (rdKw.equip): { legendary, commander,
 * token, subs }; an empty one for an equip the card does not print (granted: Astor); null when its equip wording is unread.
 */
function equipQualOf(def, text) {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('equip')) { const m = EQUIP_LINE.exec(String(text || '').trim()); const q = m ? equipQual(m[1]) : equipQual(null); return q && q.subs.length && def ? equipDefined(def, q) : q; }
  if (!def.rdKw || !('equip' in def.rdKw)) parse(def);
  const r = def.rdKw && def.rdKw.equip;
  if (!r || r.unread) return null;
  const t = normLine(text).replace(/\.$/, '');
  const i0 = r.inst.find(x => normLine(x.line).replace(/\.$/, '') === t) || r.inst.find(x => t.startsWith(normLine(x.line).replace(/\.$/, '').split(/\.\s/)[0]));
  // e2 (Syr Gwyn, Hero of Ashvale): a granted equip line the card does not print ("equip Knight {0}" on Bonesplitter): its own qualifier
  const gm = !i0 && EQUIP_LINE.exec(String(text || '').trim());
  if (gm) { const gq = equipQual(gm[1]); const q0 = gq && gq.subs.length ? equipDefined(def, gq) : gq; if (q0) { const ao0 = require('./attach').attachOnly(def); return ao0 ? Object.assign({}, q0, { only: ao0 }) : q0; } }
  const i = i0 || (r.inst.length === 1 ? r.inst[0] : null);
  const q = i ? i.qual : equipQual(null);
  const ao = require('./attach').attachOnly(def);   // T215: "This Equipment can be attached only to …" (O-Naginata)
  return ao ? Object.assign({}, q, { only: ao }) : q;
}
/** Is `text` an equip line ("Equip {2}", "Equip legendary creature {3}", "Murasame — Equip {5}")? */
function isEquipLine(text) { return EQUIP_LINE.test(String(text || '').trim().replace(/^[A-Z][^—.]{0,40} — (?=equip\b)/i, '')); }
/** T76: may an Equipment with qualifier `q` be attached to permanent `o` (a creature, or a planeswalker for "Equip planeswalker")? */
// T287: "Equip worthy {1} (A creature is worthy if it's a legendary non-Villain that's red and/or white.)": a qualifier word that is
// not a creature type is the quality the card's own reminder defines (Mjölnir, Hammer of Thor); read as q.def { legendary,
// notSubs, colors }. A word that is neither a creature type nor defined that way is unread (it was a subtype no creature has).
const DEF_COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
function equipDefined(def, q) {
  const words = q.subs.filter(w => !require('./words_only').isCreatureType(w));
  if (!words.length) return q;
  if (q.subs.length !== 1) return null;
  const d = definedQuality(def, words[0]);
  return d ? Object.assign({}, q, { subs: [], def: d }) : null;
}
/** The quality word `w` as the card's own reminder defines it ("(A creature is worthy if it's …)"): { legendary, notSubs, colors }, or null. */
function definedQuality(def, w) {
  const esc = String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp('\\(a creature is ' + esc + " if it(?:'s| is) (an? )?(.+?)\\.\\)", 'i').exec(String((def.faceText || '') + '\n' + (def.text || '')));
  if (!m) return null;
  const d = { legendary: false, notSubs: [], colors: null };
  let rest = m[2].toLowerCase().trim(), k;
  for (;;) {
    if ((k = /^legendary\s+/.exec(rest))) { d.legendary = true; rest = rest.slice(k[0].length); continue; }
    if ((k = /^non-?([a-z]+)\s*/.exec(rest)) && !DEF_COL[k[1]] && !CARD_TYPES.has(k[1]) && k[1] !== 'legendary') { d.notSubs.push(k[1]); rest = rest.slice(k[0].length); continue; }
    break;
  }
  rest = rest.replace(/^(?:creature\s*)?/, '');
  if (/^that(?:'s| is) (white|blue|black|red|green)(?:(?:,| and\/or| or) (white|blue|black|red|green))*$/.test(rest)) { d.colors = (rest.match(/white|blue|black|red|green/g) || []).map(c => DEF_COL[c]); rest = ''; }
  return rest ? null : d;
}
/** Does creature `o` of `g` have the defined quality `d` (definedQuality)? */
function definedFits(g, d, o) {
  const F = require('../filter');
  return (!d.legendary || !!(o.def.supertypes && o.def.supertypes.has('legendary'))) && !d.notSubs.some(s => F.hasSub(g, o, s))
    && (!d.colors || d.colors.some(c => (((o.home || g).chars(o) || {}).colors || o.def.colors || []).includes(c)));
}
function equipHost(g, q, o) {
  if (!q) return false;
  const ok = q.type === 'planeswalker' ? o.zone === 'battlefield' && o.def.types.has('planeswalker') : g.isCreature(o);
  return ok && equipFits(g, q, o);
}
/** May an Equipment with qualifier `q` be attached to creature `o` of `g` (beyond "creature you control")? */
function equipFits(g, q, o) {
  if (!q) return false;
  const F = require('../filter');
  if (require('./attach').cantEquip(o)) return false;                 // "~ can't be equipped" (P25)
  if (q.only && !require('./attach').aoFits(g, q.only, o)) return false;   // T215 (O-Naginata)
  return (!q.legendary || !!(o.def.supertypes && o.def.supertypes.has('legendary'))) && (!q.commander || !!o.isCommander) && (!q.token || !!o.isToken)
    && (!q.subs.length || q.subs.some(s => F.hasSub(g, o, s)))
    && (!q.def || definedFits(g, q.def, o));
}

// ---------------------------------------------------------------------------------------------------------------------
// P40b: Role tokens (111.10j-r, 303.4i, 704.5y) and craft (702.167). Every wording decision is made here; roles.js,
// read/create_token.js, read/attach.js and k7d.js read the fields only.
//   role token: { roles: [{ kind, host: 'target' | 'that', upTo, other, whose }], n }   (rdKw['role token'])
//   craft:      { cost: '{2}{W}', spec: matSpec(materials), n }                         (rdKw.craft)
const ROLE_KINDS = ['cursed', 'monster', 'royal', 'sorcerer', 'virtuous', 'wicked', 'young hero'];
const ROLE_SENT = /\bcreate an? (cursed|monster|royal|sorcerer|virtuous|wicked|young hero) role token attached to ([^.;"]+)/i;
const ROLE_TARGET = /^(up to one )?(another |other )?target (attacking )?creature( you control| an opponent controls| you don't control)?$/;   // e2 (Giant Inheritance): attacking
/**
 * One sentence that makes a Role: { kind, host, ... } or { kind, unread }; null when the sentence makes no Role.
 *   host 'target'  "attached to [up to one] [another] target creature [you control | an opponent controls]": chosen as the
 *                  spell or ability goes on the stack
 *   host 'that'    "attached to it / that creature": the creature the ability names (the trigger's, the one just acted on)
 * Unread: one Role for each of several creatures ("For each creature your opponents control, …", "For each of those
 * creatures, … attached to it"), and any other creature ("up to one target attacking creature", "that Rat").
 */
function roleSentence(s) {
  s = String(s || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const m = ROLE_SENT.exec(s);
  if (!m) return null;
  const kind = m[1], to = m[2].trim(), before = s.slice(0, m.index);
  // T222: "Then for each Rat you control, create a Wicked Role token attached to that Rat" (Twisted Sewer-Witch): one Role on each of
  // the creatures you control of that kind, counted as it resolves (read/repeat_for_each.js roles_each; effects.js runList)
  { const fe = /(?:^|\.["”]? |, )(?:then )?for each ([a-z]+) you control, $/.exec(before); if (fe && to === 'that ' + fe[1]) return { kind, host: 'each', noun: fe[1] }; }
  if (/(?:^|\.["”]? |, )(?:then )?for each creature your opponents control, $/.test(before) && to === 'that creature') return { kind, host: 'each', noun: 'creature', whose: 'opp' };   // e2 (Asinine Antics)
  if (/(?:^|\.["”]? |, )for each of those creatures, $/.test(before) && to === 'it') return { kind, host: 'each', noun: 'creature', aims: true };   // T326 (Become Brutes: read/repeat_for_each.js roles_aims)
  if (/\bfor each\b/.test(before)) return { kind, unread: 'one Role for each: ' + s.slice(0, 110) };
  const t = ROLE_TARGET.exec(to);
  if (t) { const r = { kind, host: 'target', upTo: !!t[1], other: !!t[2], whose: !t[4] ? 'any' : t[4] === ' you control' ? 'you' : 'opp' }; if (t[3]) r.attacking = true; return r; }
  if (/^(?:it|that creature)$/.test(to)) return { kind, host: 'that' };
  return { kind, unread: 'the creature the Role is attached to: ' + to };
}
/** The Role a token description names (name "Monster Role" / "Wicked" with type Role / "Monster Role token"), else null. */
function roleKindOf(tok, words) {
  if (!tok) return null;
  const name = String(tok.name || '').toLowerCase(), nm = name.replace(/\s+token$/, '').replace(/\s+role$/, '').trim();
  if (ROLE_KINDS.includes(nm) && (/\brole\b/i.test(String(tok.types || '')) || /\brole\b/.test(name))) return nm;
  const m = ROLE_SENT.exec(String(words || ''));
  return m && /\brole\b/i.test(String(tok.types || '') + ' ' + name) ? m[1].toLowerCase() : null;
}
// P46: the keyword actions mill / scry / surveil. The data names the keyword on every card whose text does the action; the
// action itself is the effect op of the same name (read/mill.js, read/scry.js). The keyword is read when every such effect
// is read, every trigger on the action is one those readers read, and no printed line does the action some other way
// (a granted ability in quotes, a line with no effect of its own). A line that only pays it as a cost ("{T}, Mill a card:")
// is read/activated.js's. Reminder text naming it (dredge, a Role's reminder) is no use of it.
function actionKw(name) {
  const verb = name === 'mill' ? /\bmills?\b|\bmilled\b/i : name === 'scry' ? /\bscr(?:y|ies)\b/i : /\bsurveils?\b/i;
  return (def) => {
    const { listOf } = require('./clauses');
    const R = name === 'mill' ? require('./mill') : require('./scry');
    const lines = linesOf(def).filter(l => verb.test(l));
    let n = 0;
    for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
      const a = rec && (rec.a || rec); if (!a) continue;
      for (const e of listOf(a.effects, [])) if (e.op === name) { const rd = e.rd || R.read(e, a, def); n++; if (!rd || rd.unread) return { unread: (rd && rd.unread) || String(e.text || a.text || name) }; }
      if (k === 'triggers' && a.trigger && (a.trigger.event === 'mill' ? name === 'mill' : a.trigger.event === 'scry_or_surveil' && name !== 'mill')) {
        const head = String(a.text || '').split(',')[0];
        if (!verb.test(head) && !/from (?:your|their|a) library/i.test(head)) continue;   // the data's event label for another head ("from anywhere")
        // (T326, Lo and Li: a mill head the trigger reader reads beyond P46's forms, read/trigger_mill.js: "discards a card or mills one or more cards")
        const t = R.trigger(rec, def); if ((!t || t.unread) && !(name === 'mill' && (() => { const tm = require('./trigger_mill').read(rec); return tm && !tm.unread; })())) return { unread: head };
        n++;
      }
    }
    if (!lines.length) return { param: null, restriction: null, cost: null, n };
    // e2 (Mole Man, Moloid Master): a line whose only such words are a created token's quoted ability, when that token's own
    // ability reads (cards.js tokenDef: the token carries it, not this card)
    const tokTexts = []; for (const k of ['statics', 'replacements', 'triggers', 'activated', 'loyaltyAbilities']) for (const rec of def[k] || []) { const a = rec && (rec.a || rec); for (const e of listOf((a && a.effects) || [], [])) if (e.op === 'create_token' && e.token && e.token.abilities_text && verb.test(e.token.abilities_text)) tokTexts.push(e.token); }
    // (c5, Falcon, Winged Wonder: "Flying. Whenever Redwing attacks, surveil 1.": the quote may be one sentence of the token's text)
    const tokOk = l => { const outside = l.replace(/"[^"]*"/g, ''); if (verb.test(outside)) return false; const qs = (l.match(/"[^"]*"/g) || []).map(q => q.slice(1, -1).replace(/[.,]$/, '').trim()).filter(q => verb.test(q)); if (!qs.length) return false;
      return qs.every(q => tokTexts.some(tk => { const at = String(tk.abilities_text).replace(/[.,]$/, '').trim(); if (at !== q && !String(tk.abilities_text).split(/(?<=\.)\s+/).some(x => x.replace(/[.,]$/, '').trim() === q)) return false; let td = null; try { td = require('../cards').tokenDef(tk); } catch (_) { td = null; } if (!td) return false; let ok = 0;
        for (const k of ['statics', 'triggers', 'activated']) for (const rec of td[k] || []) for (const e of listOf((rec.a && rec.a.effects) || [], [])) if (e.op === name) { const rd = R.read(e, rec.a, td); if (!rd || rd.unread) return false; ok++; }
        return ok > 0; })); };
    const loose = lines.filter(l => !n && !tokOk(l) && (/"/.test(l) || !/^[^:"]*\bmill (?:a card|\w+ cards)\b[^:"]*:/i.test(l)));   // (with effects of its own all read, a quoted line is the granted ability's read effect)
    if (loose.length) return { unread: loose[0] };
    return { param: null, restriction: null, cost: null, n };
  };
}
SPECIAL.explore = (def) => require('./explore').keywordOf(def);   // P55: keyword:explore (read/explore.js)

// ---------------------------------------------------------------------------------------------------------------------
// P55e: exalted (702.83a), shroud (702.18a), storm (702.40a): a plain keyword line ("Exalted", "Trample; haste; shroud").
// A sentence that only names it ("Other creatures you control have exalted", "Enchanted creature has shroud") is a grant
// (notPrinted: read/grant_keyword.js's); any other line naming it ("{TK}{TK} — Exalted, exalted": a sticker's cost) is
// unread. Game#chars / Game#kwInstances (exalted, shroud) and Game#cast (storm, through kw()) read only what this vouches for.
const strictKw = name => (def, lines) => {
  const r = evergreen(name)(def, lines);
  if (r.unread || r.notPrinted || def.kwStub) return r;
  const re = new RegExp('\\b' + name + '\\b', 'i');
  const odd = lines.find(l => re.test(l) && !SENTENCE.test(l) && !(keywordItems(l) || []).every(x => x === name || !re.test(x)));
  return odd ? { unread: odd } : r;
};
SPECIAL.exalted = strictKw('exalted'); SPECIAL.shroud = strictKw('shroud'); SPECIAL.storm = strictKw('storm');
// K3: extort (702.101a), myriad (702.116a), mentor (702.134a), living weapon (702.92a): a plain keyword line ("Extort",
// "Trample, myriad", "Myriad, myriad": rd.n instances). "Other creatures you control have extort" is a grant (notPrinted);
// "{TK}{TK} — Mentor" (a sticker's cost) is unread. Devour (702.82a): "Devour N" / "Devour <quality> N" (land, Food,
// artifact): rd.param = N, rd.what = the quality ('creature' when none); "Devour X, where X is the number of creatures
// devoured this way" (Thromok): rd.param = 'devoured'. Any other wording is unread. cards.js (extort), Game#_entered
// (living weapon, devour) and Game#combatPhase (myriad, mentor) read only these fields.
// K8b: spectacle (702.137a): "Spectacle <mana cost>" (rd.cost). Game#castable's mode 'spectacle' pays the data's alternative
// cost of that name: a card whose data cost is not the printed one is unread.
SPECIAL.spectacle = (def, lines) => {
  const r = costOf(def, lines, 'spectacle', true); if (r.unread) return r;
  const alt = (def.alternative || []).find(a => a.name === 'spectacle');
  const dc = alt && String(alt.cost || '').replace(/\s+/g, '').toUpperCase();
  return alt && dc === r.cost ? r : { unread: lines.find(l => /^spectacle\b/i.test(l)) || '(no spectacle cost in the data)' };
};
// POOLA: surge (702.117a): "Surge <mana cost>" (rd.cost), read as spectacle is; Game#castable's mode 'surge' pays the data's
// alternative cost once you cast another spell this turn.
SPECIAL.surge = (def, lines) => {
  // e2 (Fall of the Titans): "Surge {X}{R}": an X in the surge cost is the spell's X, chosen as it is cast (601.2b, 107.3)
  const xs = lines.map(l => /^surge\s+((?:\{[^}]+\})+)\.?$/i.exec(l)).find(Boolean), withX = xs && /\{x\}/i.test(xs[1]) && MANA.test(xs[1].replace(/\{x\}/ig, ''));
  const r = withX ? { param: null, restriction: null, cost: xs[1].toUpperCase(), n: 1, x: true } : costOf(def, lines, 'surge', true); if (r.unread) return r;
  const alt = (def.alternative || []).find(a => a.name === 'surge');
  const dc = alt && String(alt.cost || '').replace(/\s+/g, '').toUpperCase();
  return alt && dc === r.cost ? r : { unread: lines.find(l => /^surge\b/i.test(l)) || '(no surge cost in the data)' };
};
DONE.push('surge');
// POOLA: web-slinging (702.188a) "Web-slinging <mana cost>": cast it for that cost and return a tapped creature you control to
// its owner's hand; beam me up "Beam me up <mana cost>": cast it from your graveyard for that cost and return a creature you
// control to its owner's hand, then exile it. rd = { cost, parts (the return, Game#optPartsOk / payOptParts), zone }; the
// data's alternative cost (named 'other') must be the printed one. Game#castable / #spellCost / #cast read only these fields.
for (const [nm, tapped, zone] of [['web-slinging', true, 'hand'], ['beam me up', false, 'graveyard']]) SPECIAL[nm] = (def, lines) => {
  const r = costOf(def, lines, nm, true); if (r.unread) return r;
  const bag = c => (String(c || '').match(/\{[^}]+\}/g) || []).sort().join('');   // the same symbols in any order ({R}{G} / {G}{R})
  const alt = (def.alternative || []).find(a => { const t = String(a.text || '').toLowerCase(); return t.startsWith(nm) || (a.name === 'other' && bag(String(a.cost || '').toUpperCase()) === bag(r.cost) && new RegExp('return a ' + (tapped ? 'tapped ' : '') + 'creature you control to its owner').test(t)); });
  const dc = alt && String(alt.cost || '').replace(/\s+/g, '').toUpperCase();
  if (!alt || !dc || bag(dc) !== bag(r.cost)) return { unread: lines.find(l => l.toLowerCase().startsWith(nm)) || '(no ' + nm + ' cost in the data)' };
  return Object.assign(r, { zone, parts: [{ kind: 'return', n: 1, what: Object.assign({ types: ['creature'], controller: 'you' }, tapped ? { tapped: true } : {}), text: 'return a ' + (tapped ? 'tapped ' : '') + 'creature you control to its owner\'s hand' }] });
};
DONE.push('web-slinging', 'beam me up');
// POOLA: time travel (701.55a) is a keyword action: read when the card has an effect that does it (op proliferate, read by
// read/proliferate.js as 'time_travel'; cards.js turns the data's "Time travel." put_counter into it). A card whose data has
// no such effect (All of History, All at Once: no spell effect at all) is unread.
SPECIAL['time travel'] = (def, lines) => {
  const all = [def, def.backDef].filter(Boolean).flatMap(d => ['statics', 'triggers', 'activated'].flatMap(z => (d[z] || []).flatMap(r => (r.a && r.a.effects) || [])));
  const deep = e => !!e && typeof e === 'object' && ((e.op === 'proliferate' && (/time travel/i.test(String(e.text || '') + ' ' + String(e.keyword || '')) || e.counter_kind === 'time')) || (e.op === 'remove_counter' && /^time travel(?:, then time travel)+\.?$/i.test(String(e.text || '').trim())) || Object.keys(e).some(k => k !== 'rd' && !k.startsWith('_') && (Array.isArray(e[k]) ? e[k].some(deep) : e[k] && typeof e[k] === 'object' && deep(e[k]))));   // (a repeat around it: The Tenth Doctor)
  return all.some(deep) ? { param: null, restriction: null, cost: null, n: 1 } : { unread: lines.find(l => /time travel/i.test(l)) || '(no time travel effect in the data)' };
};
DONE.push('time travel');
// K8b: escalate (702.120a): "Escalate {1}" / "Escalate—Discard a card." (one printed line); its cost is def.opt.escalate (cards.js
// parseOptCost, the K2 optional-cost reading Game#castable pays once per extra mode). No cost read there: unread.
SPECIAL.escalate = (def, lines) => {
  const ls = lines.filter(l => /^escalate\b/i.test(l));
  if (ls.length === 1 && def.opt && def.opt.escalate) return { param: null, restriction: null, cost: def.opt.escalate.text || null, n: 1 };
  if (!ls.length && def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: ls[0] || lines.find(l => /escalate/i.test(l)) || '(no printed line)' };
};
// T326: teamwork N ("Teamwork 5"): the data's additional cost "you may tap any number of creatures you control with total power N
// or more" read by read/cost.js as opt_kw 'teamwork' with the same N (Game#cast taps them, obj.addPaid; branch.js 'paid'
// reads "if this spell was cast using teamwork"). Any other wording, or no such cost line, is unread.
SPECIAL.teamwork = (def, lines) => {
  const ls = lines.filter(l => /^teamwork\b/i.test(l.trim()));
  const m = ls.length === 1 && /^teamwork (\d+)\.?(?:\s*\(.*\))?$/i.exec(ls[0].trim());
  const RC = require('./cost');
  const ok = m && (def.additional || []).some(ac => { const r = RC.additional(ac, def); return r && r.kind === 'opt_kw' && r.act === 'teamwork' && r.n === +m[1]; });
  return ok ? { param: +m[1], restriction: null, cost: null, n: 1 } : { unread: ls[0] || lines.find(l => /teamwork/i.test(l)) || '(no printed line)' };
};
DONE.push('teamwork');
// K8b: casualty (702.153a): "Casualty N" (rd.param N), or Ob Nixilis's "Casualty X. The copy isn't legendary and has starting
// loyalty X." (rd.param 'X'); it must agree with def.casualty (cards.js spliceCipherCasualty, which Game#castable / cast run).
SPECIAL.casualty = (def, lines) => {
  const ls = lines.filter(l => /^casualty\b/i.test(l)), c = def.casualty;
  if (!ls.length && def.kwStub && c) return { param: c.n, restriction: null, cost: null, n: 1 };
  if (ls.length !== 1 || !c) return { unread: ls[0] || lines.find(l => /casualty/i.test(l)) || '(no printed line)' };
  const m = /^casualty (\d+)\.?$/i.exec(ls[0]);
  if (m && c.n === +m[1]) return { param: +m[1], restriction: null, cost: null, n: 1 };
  if (/^casualty x\. the copy isn't legendary and has starting loyalty x\.?$/i.test(ls[0]) && c.n === 'X' && c.obx) return { param: 'X', restriction: null, cost: null, n: 1 };
  return { unread: ls[0] };
};
// K8b: spree (702.172a): a "Spree" line and a "+ {cost} — <mode>" line per mode. Read when the data holds one modal effect
// read as spree (read/modal.js rd.cost 'spree') with exactly as many options as printed "+" lines, each "+" cost mana only
// (Game#spreeCosts / castable pay them). Branches "if the {2} additional cost was paid" (Insatiable Avarice) are unread.
SPECIAL.spree = (def, lines) => {
  const ls = lines.filter(l => /^spree$/i.test(l.trim())), plus = lines.filter(l => /^\+\s*(?:\{[^}]+\})+\s*[\u2014-]/.test(l.trim()));
  if (!ls.length && def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  if (ls.length !== 1 || !plus.length) return { unread: ls[0] || lines.find(l => /spree/i.test(l)) || '(no printed line)' };
  const ms = [];
  for (const a of def.abilities || []) for (const e of (a && a.effects) || []) if (e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) ms.push(e);
  if (ms.length !== 1) return { unread: 'spree: ' + (ms.length ? 'more than one modal effect' : 'no modal effect in the data') };
  const RM = require('./modal'); const rm = ms[0].rd || RM.read(ms[0], null, def);
  if (!rm || rm.unread || rm.cost !== 'spree' || ms[0].modes.options.length !== plus.length) return { unread: 'spree: ' + (plus[0] || '').slice(0, 60) };
  return { param: null, restriction: null, cost: null, n: 1, modes: plus.length };
};
// K8b: harmonize (702.180a): "Harmonize <mana cost>" (X allowed); must agree with def.harmonize (cards.js altKeywordOptions,
// which Game#castable's mode 'harmonize' pays).
SPECIAL.harmonize = (def, lines) => {
  const ls = lines.filter(l => /^harmonize\b/i.test(l));
  if (!ls.length && def.kwStub && def.harmonize) return { param: null, restriction: null, cost: def.harmonize, n: 1 };
  const m = ls.length === 1 && /^harmonize\s*((?:\{[^}]+\})+)\.?$/i.exec(ls[0].trim());
  return m && def.harmonize && m[1].toUpperCase() === def.harmonize ? { param: null, restriction: null, cost: def.harmonize, n: 1 } : { unread: ls[0] || lines.find(l => /harmonize/i.test(l)) || '(no printed line)' };
};
// K8b: reinforce (702.77a): "Reinforce N—<mana>" (N a number or X). Read when the data holds the hand ability it is (its text
// starts "Reinforce", that mana cost, a discard-this-card cost and a put_counter of N +1/+1 counters, or X): Game#handActivatable
// / activateFromHand run that ability.
SPECIAL.reinforce = (def, lines) => {
  const ls = lines.filter(l => /^reinforce\b/i.test(l));
  const m = ls.length === 1 && /^reinforce (\d+|x)\s*[\u2014\u2013-]\s*((?:\{[^}]+\})+)\.?$/i.exec(ls[0].trim());
  if (!m) return { unread: ls[0] || lines.find(l => /reinforce/i.test(l)) || '(no printed line)' };
  const n = /^x$/i.test(m[1]) ? 'X' : +m[1], mana = m[2].toUpperCase();
  const i = (def.handAbilities || []).findIndex(r => { const a = r.a || r, c = a.cost || {}, e = (a.effects || [])[0];
    return /^reinforce\b/i.test(String(a.text || '')) && String(c.mana || '').toUpperCase() === mana && (c.discard || /discard this card/i.test(String(c.other || ''))) && (a.effects || []).length === 1 && e.op === 'put_counter' && (e.counter_kind || '+1/+1') === '+1/+1'
      && (n === 'X' ? e.n && e.n.kind === 'x' : e.n && e.n.kind === 'fixed' && e.n.value === n); });
  return i >= 0 ? { param: n, restriction: null, cost: mana, n: 1, idx: i } : { unread: ls[0] };
};
// K8b: recruit (a keyword action: draw a card, then discard a card; a nonland card discarded: a 1/1 white Human Soldier token).
// Read when every ability whose words recruit holds it as read/draw.js form 'recruit' (its discard and token rdBy), or spelled
// out as draw + discard + a branch whose condition read/branch.js reads making the token (The Queen of Dale).
SPECIAL.recruit = (def, lines) => {
  const ls = lines.filter(l => /\brecruits?\b/i.test(l));
  if (!ls.length) return def.kwStub ? { param: null, restriction: null, cost: null, n: 1 } : { unread: '(no printed line)' };
  const RB = require('./branch'), RDR = require('./draw');
  let n = 0;
  for (const a of def.abilities || []) {
    if (!a || !/\brecruits?\b/i.test(String(a.text || '').replace(/\([^)]*\)/g, ' '))) continue;
    const effs = [];
    const walk = es => { for (const e of es || []) { if (!e) continue; effs.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
    walk(a.effects);
    const rd = e => e.rd || (RDR.read ? RDR.read(e, a, def) : null);
    const act = effs.find(e => e.op === 'draw' && rd(e) && rd(e).form === 'recruit' && !rd(e).unread);
    const spelled = !act && effs.some(e => e.op === 'draw' && rd(e) && !rd(e).unread) && effs.some(e => e.op === 'discard')
      && effs.some(e => e.op === 'branch' && RB.isRead({ text: String((e.condition && e.condition.text) || '') }) && [].concat(e.sub || []).some(x => x && x.op === 'create_token'));
    if (!act && !spelled) return { unread: String(a.text || '').replace(/\([^)]*\)/g, '').trim().slice(0, 100) };
    n++;
  }
  return n ? { param: null, restriction: null, cost: null, n } : { unread: ls[0] };
};
// K8b: conspire (702.78a), a plain line ("Conspire"; rd.n instances): as it is cast its controller may tap two untapped
// creatures they control that share a color with it; when they do, a copy (new targets may be chosen). Game#castable
// (pilot.chooseConspire, the person: driver castIntent 'conspire'), Game#cast (the copy trigger) read kw() only.
SPECIAL.conspire = (def, lines) => strictKw('conspire')(def, lines);
// K8b: airbend (a keyword action: exile it; while it's exiled, its owner may cast it for {2}). Read when every ability whose
// words airbend holds an exile effect read/exile.js reads as form 'airbend' (none unread), and some ability does.
SPECIAL.airbend = (def, lines) => {
  const ls = lines.filter(l => /\bairbend/i.test(l));
  if (!ls.length) return def.kwStub ? { param: null, restriction: null, cost: null, n: 1 } : { unread: '(no printed line)' };
  const RX = require('./exile');
  let n = 0;
  for (const a of def.abilities || []) {
    if (!a || !/\bairbend/i.test(String(a.text || '').replace(/\([^)]*\)/g, ' '))) continue;
    // (e2: "airbend … target creature or spell", Aang, Swift Savior: a spell is played too, effects.js exilePermanents)
    const effs = [];
    const walk = es => { for (const e of es || []) { if (!e) continue; effs.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o)); } };
    walk(a.effects);
    const ex = effs.filter(e => e.op === 'exile').map(e => e.rd || RX.read(e, a, def)).filter(r => r && r.form === 'airbend');
    if (!ex.length || ex.some(r => r.unread)) return { unread: String(a.text || '').replace(/\([^)]*\)/g, '').trim().slice(0, 100) };
    n++;
  }
  return n ? { param: null, restriction: null, cost: null, n } : { unread: ls[0] };
};
// K8b: waterbend (TLA keyword action: "while paying a waterbend cost, you can tap your untapped artifacts and creatures to
// help; each pays for {1}"). Every printed line that waterbends must be a form the game pays: an activated cost "[Exhaust —]
// Waterbend {N}[, {T}]: …" (read/activated.js rd.waterbend, Game#activatable / #planActivation), "Ward—Waterbend {N}"
// (read/ward.js, ward.js), or "… unless you waterbend {N}" (effects.js). An additional cost to cast ("As an additional cost
// to cast this spell, [you may] waterbend {N}", paid on resolution today, or never) and Hama's "by waterbending {X} rather
// than paying its mana cost" are unread.
SPECIAL.waterbend = (def, lines) => {
  const raw = String((def.faceText || '') + '\n' + (def.text || '')).split('\n').map(l => l.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
  const ls = raw.filter(l => /\bwaterbend/i.test(l));
  if (!ls.length) return def.kwStub ? { param: null, restriction: null, cost: null, n: 1 } : { unread: '(no printed line)' };
  const norm = x => String(x || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, '');
  const RA = require('./activated');
  const forms = [];
  for (const l of ls) {
    if (/^(?:exhaust — )?waterbend \{(?:\d+|x)\}(?:, \{t\})?:/i.test(l)) {   // (e2: Waterbend {X}, Katara: Game#activatable counts the helpers in X's reach)
      const rec = (def.activated || []).find(r => r && r.a && norm(r.a.text) === norm(l));
      const rd = rec && RA.read(rec.a, def);
      if (!rd || rd.unread || !rd.waterbend) return { unread: l };
      forms.push('activated'); continue;
    }
    if (/^ward—waterbend \{\d+\}\.?$/i.test(l)) { forms.push('ward'); continue; }
    if (/\bunless you waterbend \{\d+\}\.?$/i.test(l)) { forms.push('unless'); continue; }
    // e2 (Water Whip): "As an additional cost to cast this spell, waterbend {N}." (read/cost.js 'waterbend'; Game#castable / #cast)
    if (/^as an additional cost to cast this spell, waterbend \{(?:\d+|x)\}\.?$/i.test(l) && (def.additional || []).some(ac => { const r = require('./cost').additional(ac, def); return r && r.kind === 'waterbend'; })) { forms.push('addl'); continue; }   // (e2 Crashing Wave: {X}, Game#castable)
    // T326 (Ruinous Waterbending): "As an additional cost to cast this spell, you may waterbend {N}." (read/cost.js opt_kw waterbend:
    // Game#cast pays it with Game#payWaterbend as the spell is cast, 601.2h)
    if (/^as an additional cost to cast this spell, you may waterbend \{\d+\}\.?$/i.test(l) && (def.additional || []).some(ac => { const r = require('./cost').additional(ac, def); return r && r.kind === 'opt_kw' && r.act === 'waterbend'; })) { forms.push('opt_cost'); continue; }
    // T326 (Benevolent River Spirit): "As an additional cost to cast this spell, waterbend {N}." (read/cost.js 'waterbend', Game#castable)
    if (/^as an additional cost to cast this spell, waterbend \{\d+\}\.?$/i.test(l) && (def.additional || []).some(ac => { const r = require('./cost').additional(ac, def); return r && r.kind === 'waterbend'; })) { forms.push('cost'); continue; }
    // T326 (Hama, the Bloodbender): "… you may cast the exiled card during your turn by waterbending {X} rather than paying its mana
    // cost, where X is its mana value." (read/play_from_zone.js permit rd.water; Game#spellCost playWater, Game#castable waterN)
    if (/\bby waterbending \{x\} rather than paying its mana cost, where x is its mana value\.?$/i.test(l) && (def.triggers || []).some(r => (r.a.effects || []).some(e => e && e.op === 'play_from_zone' && e.rd && e.rd.water))) { forms.push('permit'); continue; }
    return { unread: l };
  }
  return { param: null, restriction: null, cost: null, n: 1, forms };
};
// K8b: reconfigure (702.151a): "Reconfigure <mana>" (rd.cost); cards.js makes both its abilities from it. "Reconfigure—Pay
// {2} or {E}{E}{E}" (Razorfield Ripper): rd.alt, the energy cost (c5c34c).
// T326 (Arcanum Wings): aura swap (702.65a): "Aura swap <mana>" (rd.cost): "[Cost]: You may exchange this Aura with an Aura card in
// your hand." The data keeps that ability as its own record (read/attach.js aura_swap; effects.js the exchange, 702.65b / 701.12b)
SPECIAL['aura swap'] = (def, lines) => {
  const ls = lines.map(l => l.replace(/\([^)]*\)/g, '').trim()).filter(l => /^aura swap\b/i.test(l));
  const m = ls.length === 1 && /^aura swap\s*((?:\{[^}]+\})+)\.?$/i.exec(ls[0]);
  const ok = m && (def.activated || []).some(r => r && r.a && /^aura swap\b/i.test(String(r.a.text || '').trim()) && (r.a.effects || []).length === 1 && /^exchange this aura with an aura card in your hand\.?$/i.test(String(r.a.effects[0].text || '').trim()));
  return ok ? { param: null, restriction: null, cost: m[1].toUpperCase(), n: 1 } : { unread: ls[0] || '(no printed line)' };
};
// T326 (Darksteel Garrison): fortify (702.67a): "Fortify <mana>" (rd.cost): "[Cost]: Attach this Fortification to target land you
// control. Activate only as a sorcery." The data keeps it as its own activated record, a land you control its target
// (read/attach.js 'fortify'; effects.js attach)
SPECIAL.fortify = (def, lines) => {
  const ls = lines.map(l => l.replace(/\([^)]*\)/g, '').trim()).filter(l => /^fortify\b/i.test(l));
  const m = ls.length === 1 && /^fortify\s*((?:\{[^}]+\})+)\.?$/i.exec(ls[0]);
  const ok = m && (def.activated || []).some(r => r && r.a && /^fortify\b/i.test(String(r.a.text || '').trim()) && r.a.activation_limit === 'sorcery_only' && (r.a.effects || []).length === 1 && r.a.effects[0].op === 'attach' && r.a.effects[0].target && r.a.effects[0].target.object && (r.a.effects[0].target.object.types || []).join() === 'land' && r.a.effects[0].target.object.controller === 'you');
  return ok ? { param: null, restriction: null, cost: m[1].toUpperCase(), n: 1 } : { unread: ls[0] || '(no printed line)' };
};
SPECIAL.reconfigure = (def, lines) => {
  const ls = lines.filter(l => /^reconfigure\b/i.test(l));
  const m = ls.length === 1 && /^reconfigure\s*((?:\{[^}]+\})+)\.?$/i.exec(ls[0].trim());
  // c5c34c (Razorfield Ripper): "Reconfigure—Pay {2} or {E}{E}{E}": either cost, each a pair of abilities (cards.js: alt, an energy payment)
  const m2 = !m && ls.length === 1 && /^reconfigure\s*[—–-]\s*pay ((?:\{\d+\})+) or ((?:\{e\})+)\.?$/i.exec(ls[0].replace(/\([^)]*\)/g, '').trim());
  if (m2) return { param: null, restriction: null, cost: m2[1].toUpperCase(), alt: 'Pay ' + m2[2].toUpperCase(), n: 1 };
  return m ? { param: null, restriction: null, cost: m[1].toUpperCase(), n: 1 } : { unread: ls[0] || lines.find(l => /reconfigure/i.test(l)) || '(no printed line)' };
};
// K8b: ingest (702.115a), plain ("Ingest"); cards.js ingestTriggers gives the card one rule-worded trigger per instance.
SPECIAL.ingest = strictKw('ingest');
// POOLA awaken (702.113a): cards.js reads "Awaken N—{cost}" into def.awakenDef / def.awakenN (the spell also puts N +1/+1
// counters on target land you control, which becomes a 0/0 Elemental creature with haste, still a land); read when set.
SPECIAL.awaken = (def, lines) => def.awakenDef && def.awakenN > 0 ? { param: def.awakenN, restriction: null, cost: null, n: 1 } : { unread: lines.find(l => /^awaken\b/i.test(l)) || '(no printed line)' };
// POOLA champion (702.72a): "Champion a Goblin", "Champion a Goblin or Shaman", "Champion a creature", "Champion an Elf":
// param = { types: ['creature'] } or { subs: ['goblin', 'shaman'] } (cards.js keywordTriggers 'Champion' reads it).
SPECIAL.champion = (def, lines) => {
  const ls = lines.filter(l => /^champion\b/i.test(l));
  if (ls.length !== 1) return { unread: ls[0] || lines.find(l => /\bchampion\b/i.test(l)) || '(no printed line)' };
  const m = /^champion (?:an? )?([a-z]+)(?: or (?:an? )?([a-z]+))?\.?$/i.exec(ls[0].trim());
  if (!m) return { unread: ls[0] };
  const ws = [m[1], m[2]].filter(Boolean).map(w => w.toLowerCase());
  return { param: ws.length === 1 && ws[0] === 'creature' ? { types: ['creature'] } : ws.includes('creature') ? null : { subs: ws }, restriction: null, cost: null, n: 1 };
};
// POOLA impending (702.176a): cards.js readAltKeywords reads "Impending N—{cost}" into def.impending (Game#castable mode
// 'impending', Game#_resolveSpell time counters, the IMPENDING end-step trigger, Game#isCreature); read when that is set.
SPECIAL.impending = (def, lines) => def.impending ? { param: def.impending.n, restriction: null, cost: def.impending.cost, n: 1 } : { unread: lines.find(l => /^impending\b/i.test(l)) || '(no printed line)' };
// POOLA behold (701.66a): "As an additional cost to cast this spell, behold a <quality> [and exile it]" (read/cost.js BEHOLD;
// Game#beholdPick pays it: the AI's pick, the person's choice among the permanents they control and the cards in their hand;
// the exiled card is obj.beheld, which "return the exiled card" returns: read/bounce.js 'beheld'). Read when every printed
// line that beholds is that cost and the data holds it as an additional cost; any other behold ("you may behold", an effect's
// "You may behold an Elf. If you do") is unread. (T326: "behold a Kithkin or pay {2}" is that cost, Game beholdCost orPay; a
// "Flashback—{1}{R}, Behold three Elementals" line is the flashback's own cost, cards.js parseOptCost kind 'behold')
// An effect's "You may behold a <quality>. If you do, …" (Sarkhan, Dragon Ascendant; Elven Passage): the data files it as a may
// condition on the effect (or on a branch). beholdMay(e) -> { sub } (effects.js runList: no such permanent / card, nothing; the
// AI's pick or the person's choice, then the effect) | null.
const BEHOLD_MAY = /^you may behold (?:a|an) ([a-z]+)\. if you do$/i;
function beholdMay(e) {
  const t = e && e.condition && String(e.condition.text || '').trim();
  const m = t && BEHOLD_MAY.exec(t);
  return m ? { sub: m[1].toLowerCase(), exile: false } : null;
}
function hasBeholdMay(def) {
  const walk = es => (es || []).some(e => e && (beholdMay(e) || (e.sub && walk(e.sub))));
  return ['triggers', 'activated', 'statics'].some(k => (def[k] || []).some(r => r && r.a && walk(r.a.effects)));
}
SPECIAL.behold = (def, lines) => {
  const RC = require('./cost');
  const ls = lines.filter(l => /\bbeh[oe]ld\b/i.test(l));
  if (!ls.length) return { unread: '(no printed line)' };
  for (const l of ls) {
    if (/\byou may behold (?:a|an) [a-z]+\. if you do\b/i.test(l) && !/\bbeh[oe]ld\b[^.]*\bbeh[oe]ld\b/i.test(l.replace(/you may behold/i, '')) && hasBeholdMay(def)) continue;
    // e2 (Dispelling Exhale): a line that only asks whether one was beheld ("If a Dragon was beheld, …": read/branch.js, the effect's own reading)
    if (/\bif an? [a-z]+ was beheld\b/i.test(l) && !/\bbehold\b/i.test(l)) continue;
    if (/^as this land enters, you may behold an? [a-z]+\. if you don'?t, this land enters tapped\.?/i.test(l.replace(/\s*\([^)]*\)/g, ''))) continue;   // t326 (Theorist's Sanctum: read/restriction.js entersTapped 'behold')
    // T326 (Molten Exhale): flash for beholding (read/restriction.js timingCard flashBehold, the cast_timing entry's own reading)
    if (/^you may cast this spell as though it had flash if you behold an? [a-z]+ as an additional cost to cast it\b/i.test(l) && (def.restrictions || []).some(r => r.kind === 'cast_timing' && (require('./restriction').cardRead(r, def) || {}).flashBehold)) continue;
    if (/^flashback\b/i.test(l)) { const fb = require('../cards').parseOptCost(l.replace(/^flashback\s*[—–-]?\s*/i, '')); if (fb && fb.parts.some(p => p.kind === 'behold')) continue; return { unread: l }; }
    if (!RC.BEHOLD.test(l)) return { unread: l };
    if (!(def.additional || []).some(ac => RC.BEHOLD.test(String(ac.text || '').trim()))) return { unread: l };
  }
  return { param: null, restriction: null, cost: null, n: 1 };
};
const INGEST_TEXT = 'Whenever this creature deals combat damage to a player, that player exiles the top card of their library.';
function ingestTriggers(def) {
  const r = kw(def, 'ingest'); if (!r || r.notPrinted) return;
  const own = (def.triggers || []).filter(t => !t.keyword && /^ingest\b/i.test(String(t.a.text || '').trim()));
  def.triggers = (def.triggers || []).filter(t => !own.includes(t));
  for (let i = 0; i < (r.n || 1); i++) def.triggers.push({ a: { kind: 'triggered', text: INGEST_TEXT,
    trigger: { event: 'deal_combat_damage', subject: { or_self: true }, controller_scope: 'you' },
    effects: [{ op: 'exile', zone_from: 'library', zone_to: 'exile', n: { kind: 'fixed', value: 1 }, target: { who: 'target_player' }, text: 'that player exiles the top card of their library' }] } });
}
SPECIAL.extort = strictKw('extort'); SPECIAL.myriad = strictKw('myriad'); SPECIAL.mentor = strictKw('mentor'); SPECIAL['living weapon'] = strictKw('living weapon');
SPECIAL.devour = (def, lines) => {
  let out = null;
  for (const l of lines) for (const it of keywordItems(def.isToken ? l.replace(/\.$/, '') : l) || []) {   // (T247: a token's "Flying, devour 2.")
    if (!/^devour\b/.test(it)) continue;
    const m = /^devour (?:(land|food|artifact|creature) )?(\d+)$/.exec(it);
    const r = m ? { param: +m[2], what: m[1] || 'creature', restriction: null, cost: null, n: 1 } : null;
    if (!r || out) return { unread: l };
    out = r;
  }
  if (out) return out;
  const x = lines.find(l => /^devour x, where x is the number of creatures devoured this way\.?$/i.test(l.trim()));
  if (x) return { param: 'devoured', what: 'creature', restriction: null, cost: null, n: 1 };
  if (def.kwStub || !lines.length) { const m = /^(?:(land|food|artifact) )?(\d+)$/i.exec(String(def.keywords.get('devour') || '').trim()); if (m) return { param: +m[2], what: m[1] ? m[1].toLowerCase() : 'creature', restriction: null, cost: null, n: 1 }; }
  return { unread: lines.find(l => /\bdevour/i.test(l)) || '(no printed line)' };
};
DONE.push('extort', 'myriad', 'mentor', 'living weapon', 'devour');

// K3: the keyword actions bolster (701.39a), support (701.41a), adapt (701.46a), populate (701.36a). The data files each as an
// effect of another op (put_counter, copy_permanent / create_token / clone) and does not always give the action's own shape:
// a bolster with no "least toughness" filter, a "support 6" as six counters on each of six targets, a support on an Aura with
// "who: you". actions(def) (cards.js buildDef, before the effect readers) reads the printed sentence once and writes that
// shape onto the effect it belongs to (e.kwAct = { name, n }):
//   bolster N  the put_counter: N +1/+1 counters on a creature with the least toughness among creatures you control (chosen,
//              not targeted; filter.js reads that qualifier); "bolster X, where X is …" keeps the data's amount
//   support N  the put_counter: one +1/+1 counter on each of up to N [other, on a permanent] target creatures
// SPECIAL.bolster / support / adapt / populate then vouch for the keyword: every sentence naming the action has its effect,
// in that shape, read by its effect reader. Anything else (support X, "Convert Jetfire, then adapt 3" with no effect, a
// sticker's cost) is unread.
const ACT_RE = { bolster: /\bbolster (\d+|x)\b/i, support: /\bsupport (\d+|x)\b/i, adapt: /\badapt (\d+)\b/i, populate: /\bpopulate\b/i };
const BOLSTER_TEXT = 'with the least toughness among creatures you control (chosen, not targeted)';
function walkEffs(es, fn) { for (const e of es || []) { if (!e || typeof e !== 'object') continue; fn(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walkEffs([].concat(e[k]), fn); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walkEffs([].concat(o), fn); } }
const noRem = t => String(t || '').replace(/\([^)]*\)/g, ' ');
function actions(def) {
  if (!def || !def.keywords || typeof def.keywords.has !== 'function') return def;
  const perm = !!(def.types && ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle'].some(t => def.types.has(t)));
  for (const a of def.abilities || []) {
    const txt = noRem(a && a.text);
    for (const name of ['bolster', 'support']) {
      if (!def.keywords.has(name)) continue;
      const m = ACT_RE[name].exec(txt); if (!m) continue;
      const pcs = []; walkEffs(a.effects, e => { if (e.op === 'put_counter' && !e.kwAct) pcs.push(e); });
      const e = name === 'bolster' ? (pcs.find(x => /least toughness/i.test((x.target && x.target.object && x.target.object.text) || '') || ACT_RE.bolster.test(noRem(x.text))) || (pcs.length === 1 ? pcs[0] : null))
        : (pcs.find(x => x.target && x.target.up_to) || (pcs.length === 1 ? pcs[0] : null));
      if (!e) continue;
      const N = m[1].toLowerCase() === 'x' ? 'x' : +m[1];
      if (name === 'bolster') {
        e.target = { who: 'you', object: { types: ['creature'], controller: 'you', text: BOLSTER_TEXT } };
        if (N !== 'x') e.n = { kind: 'fixed', value: N };
        e.counter_kind = '+1/+1';
      } else {
        // support X: up to X targets, X as paid (107.3a; effects.js counts them from the X paid)
        e.n = { kind: 'fixed', value: 1 }; e.counter_kind = '+1/+1';
        e.target = Object.assign({ who: 'any', object: Object.assign({ types: ['creature'] }, perm ? { other: true } : {}), up_to: true }, N === 'x' ? {} : { n_targets: N });
      }
      delete e.rd;
      e.kwAct = { name, n: N };
    }
    // adapt N (701.46a) is conditional by definition: a put_counter of N on itself the data gives without the condition
    // (Knighted Myr, Skatewing Spy) gets it
    if (def.keywords.has('adapt')) {
      const m = ACT_RE.adapt.exec(txt);
      if (m) {
        const pcs = []; let branched = false;
        walkEffs(a.effects, e => { if (e.op === 'put_counter') pcs.push(e); if (e.op === 'branch' && /no \+1\/\+1 counters? on it/i.test((e.condition && e.condition.text) || '')) branched = true; });
        if (pcs.length === 1 && !branched && !(pcs[0].condition && pcs[0].condition.text) && pcs[0].n && pcs[0].n.kind === 'fixed' && pcs[0].n.value === +m[1]) { pcs[0].condition = { text: 'If this creature has no +1/+1 counters on it' }; delete pcs[0].rd; }
      }
    }
    // populate (701.36a) filed as "Create a token that's a copy of a creature token you control" (Xavier Sal): the action
    if (def.keywords.has('populate') && ACT_RE.populate.test(txt)) walkEffs(a.effects, e => { if (e.op === 'copy_permanent' && !e.keyword && /^create a token that'?s a copy of a creature token you control\.?$/i.test(String(e.text || '').trim())) { e.keyword = 'Populate'; delete e.rd; } });
    // T172: endure N (701.63a: put N +1/+1 counters on it or create an N/N white Spirit creature token, chosen as it resolves)
    // the data holds as ONE +1/+1 put_counter (Warden of the Grove: no Spirit, no choice): written as the two options read/modal.js
    // reads as an endure choice (the Spirit's X/X is the put_counter's own "where X is" words). Only one endure in the line.
    if (def.keywords.has('endure')) {
      const em = /\bendures? (\d+|x)\b/i.exec(txt);
      const ms = [], pcs = []; walkEffs(a.effects, e => { if (e.op === 'modal') ms.push(e); if (e.op === 'put_counter') pcs.push(e); });
      if (em && !ms.length && pcs.length === 1 && pcs[0].counter_kind === '+1/+1' && /\bendures? (?:\d+|x)\b/i.test(String(pcs[0].text || '')) && !/\bendures?\b[^.]*\bendures?\b/i.test(txt)) {
        const pc = pcs[0], N = em[1].toLowerCase();
        const nOk = N === 'x' ? !!(pc.n && (pc.n.kind === 'variable' || pc.n.kind === 'x')) : !!(pc.n && pc.n.kind === 'fixed' && pc.n.value === +N);
        const swap = list => { for (let i = 0; list && i < list.length; i++) { const e = list[i]; if (!e) continue; if (e === pc) {
          const tok = { op: 'create_token', n: { kind: 'fixed', value: 1 }, token: { name: 'Spirit', types: 'Creature — Spirit', colors: ['W'], pt: N === 'x' ? 'X/X' : N + '/' + N }, target: { who: 'you' }, text: pc.text };
          delete pc.rd; list[i] = { op: 'modal', text: pc.text, modes: { choose: 1, options: [[pc], [tok]] } }; return true; }
          if (swap(e.sub)) return true; } return false; };
        if (nOk) swap(a.effects);
      }
    }
  }
  if (def.rdKw) for (const k of ['bolster', 'support', 'adapt', 'populate', 'endure']) delete def.rdKw[k];   // read again with the shapes written
  return def;
}
function recsNaming(def, name) {
  const out = [];
  for (const a of def.abilities || []) if (a && ACT_RE[name].test(noRem(a.text))) out.push(a);
  return out;
}
const actRead = (e, a, def) => { let rd = null; try { rd = require('./' + e.op).read(e, a, def); } catch (_) { try { rd = require('./' + e.op).of(e, a, def); } catch (_) { rd = null; } } return rd; };
const kwAction = name => (def, lines) => {
  const named = lines.filter(l => ACT_RE[name].test(l));
  if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  if (named.some(l => /\{TK\}/i.test(l))) return { unread: named.find(l => /\{TK\}/i.test(l)) };
  const recs = recsNaming(def, name);
  if (!recs.length) return lines.length ? { unread: named[0] || '(no printed line)' } : { param: null, restriction: null, cost: null, n: 1 };
  let n = 0;
  for (const a of recs) {
    const hits = [];
    walkEffs(a.effects, e => {
      if (name === 'bolster' || name === 'support') { if (e.kwAct && e.kwAct.name === name) { if (e.kwAct.unread) return void hits.push(null); hits.push(e); } }
      else if (name === 'adapt') { if (e.op === 'put_counter') hits.push(e); }
      else if (['copy_permanent', 'clone', 'create_token'].includes(e.op)) { const rd = actRead(e, a, def); if (rd && rd.form === 'populate') hits.push(e); }
    });
    const m = ACT_RE[name].exec(noRem(a.text));
    if (!hits.length) return { unread: (m && noRem(a.text).trim()) || name };
    if (hits.includes(null)) return { unread: noRem(a.text).trim() };
    for (const e of hits) {
      const rd = actRead(e, a, def);
      if (!rd || rd.unread) return { unread: (rd && rd.unread) || noRem(a.text).trim() };
      if (name === 'adapt') {
        // 701.46a: "If this permanent has no +1/+1 counters on it, put N +1/+1 counters on it": the condition on the effect or its branch
        let cond = e.condition && e.condition.text;
        if (!cond) walkEffs(a.effects, b => { if (b.op === 'branch' && [].concat(b.sub || []).includes(e)) cond = b.condition && b.condition.text; });
        const N = +m[1], v = e.n && e.n.kind === 'fixed' ? e.n.value : null;
        if (!/no \+1\/\+1 counters? on it/i.test(cond || '') || v !== N || (rd.kind && rd.kind !== '+1/+1')) return { unread: noRem(a.text).trim() };
      }
    }
    n++;
  }
  return { param: null, restriction: null, cost: null, n };
};
SPECIAL.bolster = kwAction('bolster'); SPECIAL.support = kwAction('support'); SPECIAL.adapt = kwAction('adapt'); SPECIAL.populate = kwAction('populate');
DONE.push('bolster', 'support', 'adapt', 'populate');
// P55e: exert (701.43). The card's lines that name it, each one of:
//   attack  "[If this creature hasn't been exerted this turn, ]you may exert <this creature | it | its name> as <it | he |
//           she> attacks. [When you do, <words>.]": rd.attack, rd.once (the "hasn't been exerted" form), rd.does (the words
//           after "When you do", shown to the person), rd.rec (the card's attack trigger that is that "when you do")
//   cost    "<costs>, Exert <this creature | this land | its name>: …": the activated ability's cost (read/activated.js
//           costPart 'exert' pays it); rd.cost. A cost line with no ability record in the card data is unread.
// "Whenever you exert a creature, …" (an exert event the engine does not have) and any other wording are unread.
SPECIAL.exert = (def, lines) => {
  const r = exertRead(def, lines);
  // an unread wording: the card's triggers that name exert do nothing and record the gap (Game#_exertGate: r.recs)
  if (r.unread) Object.defineProperty(r, 'recs', { value: (def.triggers || []).filter(t => /\bexert/i.test(String((t.a && t.a.text) || ''))), enumerable: false });
  return r;
};
function exertRead(def, lines) {
  if (def.kwStub || !lines.length) return { param: null, restriction: null, cost: null, n: 1 };
  const nm = String(def.name || '').toLowerCase().split(' // ')[0], first = nm.split(/[ ,]/)[0];
  const self = '(?:this creature|this land|this artifact|this permanent|it|' + [nm, first].filter(Boolean).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')';
  const ATT = new RegExp('^(if this creature hasn\'?t been exerted this turn, )?you may exert ' + self + ' as (?:it|he|she|they) attacks?\\.(?:\\s+when you do, (.+?)\\.?)?$');
  const COST = new RegExp('^(?:(?:\\{[^}]+\\})+,\\s*)*exert ' + self + '(?:,\\s*[^:]+)?:\\s');
  const recs = def.activated || def.mana ? (def.activated || []).concat(def.mana || [], def.manaAbilities || []) :   // (T326 Oasis Ritualist: a mana ability's exert cost, Game#manaExtra)
    (def.abilities || []).filter(a => a && (a.kind === 'activated' || a.kind === 'mana')).map(a => ({ a })),   // the built records (what plays), else the data's
    out = { param: null, restriction: null, cost: null, n: 1, attack: false, once: false, does: null, rec: null };
  for (const l of lines) {
    const lc = l.toLowerCase().trim();
    if (!/\bexert/.test(lc)) continue;
    let m = ATT.exec(lc);
    if (m) {
      out.attack = true; out.once = !!m[1]; out.does = m[2] ? l.trim().replace(/^.*?when you do,\s*/i, '').replace(/\.\s*$/, '') : null;
      // the card's own attack trigger that holds this line (its "when you do"): the data files it as an attack trigger
      const tr = (def.triggers || []).filter(r => r.a && r.a.trigger && r.a.trigger.event === 'attack' && String(r.a.text || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() === lc.replace(/\s+/g, ' '));
      if (m[2] && tr.length !== 1) return { unread: l.trim() };
      out.rec = tr[0] || null;
      // "you may exert …" with nothing of its own: only a "whenever you exert" watcher uses it (T326, Rohirrim Chargers: its own such
      // watcher, read/trigger_state_trigger.js exerts): exerted as it attacks when its pilot wants (Game#_plainExerts), else unread
      if (!m[2] && !m[1] && (def.triggers || []).some(r => r.a && /^whenever you exert a creature, /i.test(String(r.a.text || '').trim()))) { out.plain = true; continue; }
      if (!m[2]) return { unread: l.trim() };
      continue;
    }
    if (/^whenever you exert a creature, /.test(lc)) continue;   // T326 (Rohirrim Chargers): the watcher, read/trigger_state_trigger.js exerts
    if (COST.test(lc)) {
      const head = lc.split(':')[0];
      if (!recs.some(r => String((r.a && r.a.text) || '').toLowerCase().split(':')[0].trim() === head.trim())) return { unread: l.trim() };   // the ability is missing from the card data
      out.cost = 'exert'; continue;
    }
    return { unread: l.trim() };
  }
  return out.attack || out.cost ? out : { unread: lines.find(l => /\bexert/i.test(l)) || '(no printed line)' };
}
/** P55e: an unread exert wording's trigger (rdKw.exert.recs): it records a gap and does nothing. */
function exertUnreadRec(def, rec) { if (!def || !def.keywords || !def.keywords.has('exert')) return false; if (!def.rdKw || !('exert' in def.rdKw)) parse(def); const r = def.rdKw && def.rdKw.exert; return !!(r && r.unread && (r.recs || []).some(t => t === rec || (t.idx != null && t.idx === rec.idx && t.a === rec.a))); }
/** P55e: is trigger record `rec` of `def` the "when you do" of its "you may exert … as it attacks" (rdKw.exert.rec)? */
function exertRec(def, rec) { const r = kw(def, 'exert'); return !!(r && r.attack && r.rec && rec && (r.rec === rec || (r.rec.idx != null && r.rec.idx === rec.idx && r.rec.a === rec.a))); }
DONE.push('explore');
// K5 vanishing (702.63a): "Vanishing N" = enters with N time counters, an upkeep trigger removing one, and "when the last is
// removed, sacrifice it"; a bare "Vanishing" (Out of Time, Tidewalker) has only the last two (702.63a). { param: N | null, n }:
// every instance separately (702.63b). Two instances with different numbers, or a number that is not a digit, are unread.
SPECIAL.vanishing = (def, lines) => {
  let param, n = 0;
  for (const l of lines) for (const it of keywordItems(l) || []) {
    const m = /^vanishing(?: (\d+))?$/.exec(it); if (!m) continue;
    const p = m[1] == null ? null : +m[1];
    if (n && p !== param) return { unread: l };
    param = p; n++;
  }
  if (n) return { param, restriction: null, cost: null, n };
  if (def.kwStub) { const v = String(def.keywords.get('vanishing') == null ? '' : def.keywords.get('vanishing')).trim(); if (/^\d*$/.test(v)) return { param: v ? +v : null, restriction: null, cost: null, n: 1 }; }
  return { unread: lines.find(l => /\bvanishing\b/i.test(l)) || '(no printed line)' };
};
// K5 soulbond (702.95): the pair as it stands. pairedMate(o): o's partner while both are on the battlefield under the
// controller that paired them (o.pairCtl), else null (702.95e: they stay paired only while that player controls both;
// Game#sbaPass unpairs a creature that stopped being a creature). filter.js reads the pair through it.
function pairedMate(o) {
  const m = o && o.pairedWith, g = o && o.pairCtl;
  if (!m || !g) return null;
  // (a304 game 43: Eluge blinked by Deadeye Navigator's granted ability comes back as the same object, unpaired (Game#move, 400.7);
  // the Navigator's pointer to it is no pair: the pair is mutual)
  return o.zone === 'battlefield' && m.zone === 'battlefield' && m.pairedWith === o && g.bf.includes(o) && g.bf.includes(m) ? m : null;
}
// The pair's statics ("As long as this creature is paired with another creature, each of those creatures gets +4/+4" /
// "both creatures have lifelink"): their subject is the pair. The data holds it as free words ("each of those creatures",
// "this creature and the creature paired with it") or as no subject at all; soulbondStatics(def) sets it to the pair
// (filter.js: "this creature and the creature it's paired with", read through pairedMate). Run by cards.js.
const PAIR_STATIC = /^as long as (.+?) is paired with another creature, (?:each of those creatures|both creatures) (?:has|have|gets?)\b/i;
function soulbondStatics(def) {
  if (!def || !def.keywords || !def.keywords.has('soulbond') || readOne(def, 'soulbond', linesOf(def)).unread) return;   // (not cached: run before the effect readers)
  const nm = String(def.name || '').split(' // ')[0].toLowerCase();
  for (const r of def.statics || []) {
    const m = PAIR_STATIC.exec(String(r.a.text || '').trim());
    if (!m || !(/^this creature$/i.test(m[1]) || m[1].toLowerCase() === nm)) continue;
    // in place: the record is also def.abilities' (the lock and every reader see the same subject)
    r.a.applies_to = { text: "this creature and the creature it's paired with" };
    for (const e of r.a.effects || []) {
      if (e.target && !(e.target.object && e.target.object.n_targets)) { delete e.target; delete e.rd; }   // "both creatures" / "paired creatures": the pair, not a target (read again)
      if (e.condition && /paired with another creature/i.test(e.condition.text || '')) e.condition.text = 'As long as this creature is paired with another creature';
    }
  }
}
// K5 bargain (702.166a): "You may sacrifice an artifact, enchantment, or token as you cast this spell" (an optional additional
// cost, cards.js def.opt.bargain) and the card's "This spell costs {N} less to cast if it's bargained" (601.2f): { n, cut: N }.
// bargainLine(text): 'cut' (that sentence) | 'own' (the keyword line or its spelled-out cost) | null: the data records cards.js
// drops because the keyword runs them.
const BARGAIN_CUT = /^this spell costs \{(\d+)\} less to cast if it'?s bargained\.?$/i;
const BARGAIN_OWN = /^bargain\b|sacrifice an artifact, enchantment,? or token as you cast/i;
function bargainLine(text) { const t = String(text || '').trim(); return BARGAIN_CUT.test(t) ? 'cut' : BARGAIN_OWN.test(t) ? 'own' : null; }
SPECIAL.bargain = (def, lines) => {
  const r = plain('bargain')(def, lines);
  if (r.unread) return r;
  let cut = 0;
  for (const l of lines) { const m = BARGAIN_CUT.exec(l); if (m) cut += +m[1]; }
  return Object.assign(r, { cut });
};
SPECIAL.mill = actionKw('mill'); SPECIAL.scry = actionKw('scry'); SPECIAL.surveil = actionKw('surveil');
// T326 (Mesmeric Sliver): the keyword action fateseal (701.29): read when every look the data files under it ("fateseal N: look at the
// top … of an opponent's library", in a granted ability too) is read (read/reveal.js), and the tuck beside it
SPECIAL.fateseal = (def) => {
  const { listOf } = require('./clauses'); let n = 0;
  const walk = (a, effs) => { for (const e of listOf(effs, [])) { if (!e) continue;
    if (e.op === 'look_at' && /^fateseal /i.test(String(e.text || ''))) { const rd = e.rd || require('./look_at').read(e, a, def); if (!rd || rd.unread) return { unread: String(e.text) }; n++; }
    if (e.sub) { const r = walk(a, e.sub); if (r) return r; } } return null; };
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue; const r = walk(a, a.effects); if (r) return r; }
  return n ? { param: null, restriction: null, cost: null, n } : { unread: 'fateseal with no look in the data' };
};
SPECIAL['role token'] = (def, lines) => {
  const roles = [];
  for (const l of lines) for (const s of l.split(/(?<=[.!])\s+/)) {
    if (!/\brole token\b/i.test(s)) continue;
    const r = roleSentence(s);
    if (!r) return { unread: s };
    if (r.unread) return { unread: r.unread };
    roles.push(r);
  }
  if (!roles.length) return def.kwStub ? { roles, n: 0 } : { unread: '(no printed line)' };
  return { param: null, restriction: null, cost: null, roles, n: roles.length };
};

// Craft (702.167a): "Craft with [materials] [cost]" means "[Cost], Exile this permanent, Exile [materials] from among
// permanents you control and/or cards in your graveyard: Return this card to the battlefield transformed under its owner's
// control. Activate only as a sorcery." Materials named by a type or subtype alone are permanents or cards (702.167b);
// "cards" are graveyard cards only.
//   spec: { n, orMore, cardsOnly, share, preds: [{ type } | { sub }], color, nonland, activated } | { each: [subtype…] }
const CRAFT_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const CRAFT_COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const CRAFT_TYPES = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle'];
function matSpec(text) {
  const t = String(text || '').trim().toLowerCase();
  // "a Dinosaur, a Merfolk, a Pirate, and a Vampire": one of each
  if (/^an? [a-z]+(?:, an? [a-z]+)*,? and an? [a-z]+$/.test(t)) return { each: t.split(/,\s*(?:and\s+)?|\s+and\s+/).map(w => w.replace(/^an?\s+/, '').trim()), n: 0, text: t };
  const m = /^(a|an|one|two|three|four|five|six|seven|eight)( or more)?(?:\s+(.*))?$/.exec(t) || ['', 'one', '', t];
  const n = CRAFT_NUM[m[1]] || 1, orMore = !!m[2]; let rest = (m[3] || '').trim();
  const spec = { n, orMore, text: t, cardsOnly: false, share: false, preds: [] };
  if (/^that share a card type$/.test(rest)) { spec.share = true; return spec; }
  if (/\bcards?$/.test(rest)) { spec.cardsOnly = true; rest = rest.replace(/\s*\bcards?$/, ''); }
  const wa = /\s*with activated abilities$/.exec(rest); if (wa) { spec.activated = true; rest = rest.slice(0, wa.index); }
  const col = /^(white|blue|black|red|green)\s+/.exec(rest); if (col) { spec.color = CRAFT_COL[col[1]]; rest = rest.slice(col[0].length); }
  if (!rest) return spec;
  const words = rest.split(/\s+and\/or\s+|\s+or\s+/).map(w => w.replace(/s$/, '').trim());
  for (const w of words) { if (w === 'nonland') spec.nonland = true; else if (CRAFT_TYPES.includes(w)) spec.preds.push({ type: w }); else if (/^[a-z]+$/.test(w)) spec.preds.push({ sub: w }); else return null; }
  return spec;
}
const CRAFT_LINE = /^craft with (.+?) ((?:\{[^}]+\})+)$/i;
SPECIAL.craft = (def, lines) => {
  const ls = lines.filter(l => /^craft with\b/i.test(l));
  if (!ls.length) return { unread: lines.find(l => /\bcraft\b/i.test(l)) || '(no printed line)' };
  const m = CRAFT_LINE.exec(ls[0]);
  const spec = m && matSpec(m[1]);
  if (!spec) return { unread: ls[0] };
  return { param: null, restriction: null, cost: m[2].toUpperCase(), spec, n: 1 };
};
/** A card-data record that is craft's own spelled-out ability (k7d.js drops it; the keyword's record runs instead). */
function craftOwnRecord(a) {
  return !!a && (/^\s*craft with\b/i.test(String(a.text || '')) || /^exile this artifact[,.] exile\b/i.test(String((a.cost && a.cost.other) || '').trim()));
}
/** Is ability `a` of `def` a keyword's own copy the engine never runs (the card lock counts it under keyword:<name>)? */
function ownRecord(def, a) {
  // c5 (Blitzwing, Cruel Tormentor): the data's static copy of the read "More Than Meets the Eye {cost}" line (Game#castable 'mtmte' casts it)
  if (def && a && a.kind === 'static' && /^more than meets the eye\b/i.test(String(a.text || '').trim()) && def.keywords && def.keywords.has && def.keywords.has('more than meets the eye') && kw(def, 'more than meets the eye')) return true;
  if (def && def.keywords && def.keywords.has && def.keywords.has('craft') && craftOwnRecord(a)) return true;
  // c5c34c (Vital Surge): the data's spelled-out splice line ("Splice onto Arcane {1}{G}" as a play_from_zone): the keyword's
  // (cards.js def.splice; Game#castable offers it as an Arcane spell is cast)
  if (def && a && a.kind === 'static' && def.splice && /^splice onto (?:arcane|instant or sorcery)\b/i.test(String(a.text || '').trim()) && (a.effects || []).every(x => x && x.op === 'play_from_zone')) return true;
  if (module.exports.eternalizeOwnRecord(def, a) || module.exports.replicateOwnRecord(def, a) || (module.exports.fuseOwnRecord(a) && !!kw(def, 'fuse'))) return true;   // K6   // K6: the data's spelled-out eternalize (Game#graveyardKeywordOptions runs the keyword's)
  // K6b: the data's spelled-out 'Start your engines!' (speed starts at 1 / goes up): Game#_entered and Game#damageOpp run the keyword's
  if (a && /^start your engines!?\s*(\([^)]*\))?\s*$/i.test(String(a.text || '').trim()) && def && def.keywords && def.keywords.has && def.keywords.has('start your engines!') && kw(def, 'start your engines!')) return true;
  // K3: the data's own spelled-out copy of a read extort / myriad / mentor / living weapon (the rules' record runs instead:
  // cards.js keywordTriggers, Game#combatPhase, Game#_entered)
  // c5 (Craw Giant): a read rampage's spelled-out trigger ("Rampage 2"; Game#dispatchBlocks queues the keyword's, cards.js drops the copy)
  if (def && def.keywords && def.keywords.has && a && a.kind === 'triggered' && def.keywords.has('rampage') && /^rampage \d+\s*(?:\([^)]*\))?$/i.test(String(a.text || '').trim()) && kw(def, 'rampage')) return true;
  if (def && def.keywords && def.keywords.has && a && a.kind === 'triggered') for (const k of ['extort', 'myriad', 'mentor', 'living weapon']) if (def.keywords.has(k) && new RegExp('^' + k + '\\b', 'i').test(String(a.text || '').trim()) && kw(def, k)) return true;
  // T326 (Lukka, Bound to Ruin): the data's spelled-out compleated replacement ("Compleated" + "If life was paid, this planeswalker
  // enters with two fewer loyalty counters"): Game#_entered runs the keyword's (obj.phyLife, 702.150a)
  if (def && a && a.kind === 'replacement' && /^compleated\b/i.test(String(a.text || '').trim()) && kw(def, 'compleated') && (a.effects || []).every(x => x && x.op === 'remove_counter')) return true;
  // T326 (Arcane Heist): the data's spelled-out cipher trigger ("Cipher (Then you may exile this spell card encoded on a creature you
  // control. Whenever that creature deals combat damage …)"): cards.js spliceCipherCasualty drops it and def.cipher runs the keyword's own
  if (def && def.cipher && a && a.kind === 'triggered' && /^cipher\b/i.test(String(a.text || '').trim())) return true;
  // trip3 (Arcbound Wanderer): the data's spelled-out "Modular—Sunburst" dies trigger: cards.js drops it and def.modular (0: sunburst's
  // counters, 702.43b) runs the keyword's own (effects.js OPS.modular)
  if (def && def.modular != null && a && a.kind === 'triggered' && /^modular\s*[\u2014-]\s*sunburst\b/i.test(String(a.text || '').trim())) return true;
  // K5: the data's own spelled-out cumulative upkeep (cards.js keywordTriggers drops it and runs the keyword's record from
  // rdKw; keyword:cumulative upkeep)
  if (def && def.keywords && def.keywords.has && def.keywords.has('cumulative upkeep') && a && a.kind === 'triggered' && /^cumulative upkeep\b/i.test(String(a.text || '').trim()) && kw(def, 'cumulative upkeep')) return true;
  // POOLB: the data's static spelled out from the 'Doctor's companion' line (a deck-building rule, 702.124m: run.js pairs them)
  if (def && def.keywords && def.keywords.has && def.keywords.has("doctor's companion") && a && a.kind === 'static' && /^doctor's companion\b/i.test(String(a.text || '').trim()) && kw(def, "doctor's companion")) return true;
  // T25: the data's static spelled out from the 'Choose a Background' line (a deck-building rule, 702.124k: nothing in play;
  // keyword:choose a background), Shadowheart, Dark Justiciar
  if (def && def.keywords && def.keywords.has && def.keywords.has('choose a background') && a && a.kind === 'static' && !(a.effects || []).length && /^choose a background\.?$/i.test(String(a.text || '').trim()) && kw(def, 'choose a background')) return true;
  // T10: the data's own 'Companion — <condition>' line (a static restriction; cards.js drops it, keyword:companion)
  if (def && def.keywords && def.keywords.has && def.keywords.has('companion') && a && /^companion\s*[\u2014-]/i.test(String(a.text || '').trim()) && kw(def, 'companion')) return true;
  // T4: the data's own 'Provoke' trigger (Deftblade Elite: untap + restriction, both unread); cards.js keywordTriggers runs the rule's
  if (def && def.keywords && def.keywords.has && def.keywords.has('provoke') && a && a.kind === 'triggered' && /^provoke\b/i.test(String(a.text || '').trim()) && kw(def, 'provoke')) return true;
  // T4: the data's own 'Paradigm (…)' static (Restoration Seminar: exile + copy_spell 'After you first resolve …'); Game#castParadigm runs the rule
  if (def && def.keywords && def.keywords.has && def.keywords.has('paradigm') && a && /^paradigm\b/i.test(String(a.text || '').trim()) && kw(def, 'paradigm')) return true;
  // T31: the data's own spelled-out unearth (cards.js drops it: Game#graveyardKeywordOptions runs the printed keyword; keyword:unearth)
  if (def && def.keywords && def.keywords.has && def.keywords.has('unearth') && a && /^unearth\b/i.test(String(a.text || '').trim()) && kw(def, 'unearth')) return true;
  // K8b: the data's own reconfigure record (cards.js runs the keyword's two records instead; keyword:reconfigure)
  if (def && def.keywords && def.keywords.has && def.keywords.has('reconfigure') && a && a.kind === 'activated' && /^reconfigure\b/i.test(String(a.text || '').trim()) && kw(def, 'reconfigure')) return true;
  // P50: the data's own copy of a read cycling instance (cards.js runs the keyword's records instead; keyword:cycling)
  // T247: an empty static record that is only the printed keyword line ("Ravenous", "Flying, soulbond", "Web-slinging {1}{G}{W}"
  // with its reminder: Exocrine, Breathkeeper Seraph, Silk): each item a keyword of the card that this reader reads (the keyword's
  // own part runs it), so the record says nothing more
  if (def && def.keywords && def.keywords.has && a && a.kind === 'static' && !(a.effects || []).length) {
    const items = keywordItems(String(a.text || '').replace(/\s*\([^)]*\)/g, '').trim());
    if (items && items.every(it => { const k = [...def.keywords.keys()].find(n => it === n || it.startsWith(n + ' ') || it.startsWith(n + '\u2014')); return !!k && !!kw(def, k); })) return true;
  }
  if (def && def.keywords && [...def.keywords.keys()].some(k => /cycling$/.test(k)) && module.exports.isCyclingRecord(a)) { const r = module.exports.cyclingOf(def, linesOf(def)); return !r.unread && !!(r.inst && r.inst.length); }
  return false;
}

/** Is a card-data record with this text the keyword's own spelled-out copy (dropped: the rules' version runs)? */
const OWN = {
  offspring: /^\s*offspring\b|^when this creature enters, (?:if its offspring cost was paid, )?create a 1\/1 token copy of it/i,
  // T209: the reminder's own cost sentence (702.157a), which the data sometimes files as an additional cost of its own (Securitron Squadron)
  squad: /^\s*squad\b|^when this creature enters, create that many tokens that are copies of it|^as an additional cost to cast this spell, you may pay (?:\{[^}]+\})+ any number of times\.?$/i,
  ravenous: /^ravenous\b|^(?:when this creature enters, )?if x is 5 or more, draw a card\.?$/i,
  // T326: the reminder spelled out alone (Chakram Retriever's "When this creature enters, target player may put Chakram Slinger into
  // their hand from their library, then shuffle."), 702.124j
  'partner with': /^\s*partner with\b|^when this (?:creature|permanent) enters, target player may put [^.]+ into their hand from their library, then shuffle\.?$/i,
};
function ownCopy(name, text) { const t = String(text || '').trim(); return (OWN[name] || new RegExp('^\\s*' + name + '\\b', 'i')).test(t); }
/** "When this card becomes plotted, …" (a trigger on the event 'plotted'); "Whenever you activate this creature's outlast ability". */
const PLOTTED = /^when this card becomes plotted\b/i, OUTLAST_TRIG = /^whenever you activate this creature'?s outlast ability\b/i;
const isPlottedTrigger = t => PLOTTED.test(String(t || '').trim());
const isOutlastTrigger = t => OUTLAST_TRIG.test(String(t || '').trim());

/** The qualities a permanent's printed "hexproof from" names (P38b): [] when none or unread. */
function hexFrom(def) { const r = kw(def, 'hexproof from'); return r ? r.from : []; }
/** Printed flash (702.8a), read: a flash the data lists from a sentence ("… has flash as long as") is unread and gives none. */
function hasFlash(def) { const r = def && def.keywords && def.keywords.has('flash') ? kw(def, 'flash') : null; return !!(r && !r.notPrinted); }
/** Is a printed keyword of the card data not really the card's (rdKw[k].notPrinted: a "hexproof from" card's plain hexproof)? */
function notPrinted(def, k) { const r = def && def.rdKw && def.rdKw[k]; return !!(r && r.notPrinted); }

// ---------------------------------------------------------------------------------------------------------------------
// P39b: level up and sunburst. Every wording decision is made here; k7e.js (level up), cards.js keywordTriggers and
// Game#_entered (sunburst) read the fields only.
//   level up: { cost: '{1}{W}', tiers: [{ lo, hi, pt: { p, t } | null, lines: [{ text, key, kws }] }] }   (702.87, 711)
//     a striation "LEVEL N1-N2" / "LEVEL N3+", then its P/T box, then its ability lines; kws = the keywords a line lists
//     (LEVEL_KW) or null for an ability line (k7e.js matches it to the card data's record of that line)
//   sunburst: { n, modular }   (702.44; "Modular—Sunburst", 702.43b: modular's counters come from sunburst)
const LEVEL_KW = new Set(['flying', 'first strike', 'double strike', 'trample', 'lifelink', 'vigilance', 'haste', 'menace', 'deathtouch', 'reach',
  'indestructible', 'shroud', 'hexproof', 'islandwalk', 'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'defender']);
const LEVEL_BAND = /^level (\d+)(?:\s*-\s*(\d+)|\+)$/i;
const levelNorm = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[“”]/g, '"').replace(/[^a-z0-9+{}\/" -]+/g, ' ').replace(/\s+/g, ' ').trim();
/** A striation line that is a keyword list ("Flying, trample", "This creature can't be blocked."): the keywords, or null. */
function levelKwLine(line) {
  const t = String(line || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[’]/g, "'").replace(/\.\s*$/, '').replace(/\s+/g, ' ').trim();
  if (t === "this creature can't be blocked") return ['unblockable'];
  if (t === "this creature can't be blocked except by black creatures") return ['blocked_only_by_black'];
  const ws = t.split(/\s*,\s*|\s+and\s+/).filter(Boolean);
  return ws.length && ws.every(w => LEVEL_KW.has(w)) ? ws : null;
}
SPECIAL['level up'] = (def) => {
  const lines = String(def.faceText || def.text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const lu = lines.findIndex(l => /^level up\b/i.test(l));
  const cm = lu >= 0 && /^level up ((?:\{[^}]+\})+)(?:\s*\(|$)/i.exec(lines[lu]);
  if (!cm) return { unread: lines[lu] || '(no printed line)' };
  const tiers = []; let cur = null;
  for (const line of lines.slice(lu + 1)) {
    const m = LEVEL_BAND.exec(line);
    if (m) { cur = { lo: +m[1], hi: m[2] != null ? +m[2] : Infinity, pt: null, lines: [] }; tiers.push(cur); continue; }
    if (!cur) continue;   // an ability above the striations is the card's own (Under-Construction Skyscraper's "{T}: Add {C}.")
    const pt = /^(\d+)\/(\d+)$/.exec(line);
    if (pt && !cur.pt && !cur.lines.length) { cur.pt = { p: +pt[1], t: +pt[2] }; continue; }
    // protection in a striation (702.16) is not run by the gated keyword static
    // (e2 Hexdrinker: "protection from instants / everything" is a line of its own: the data's protection static, kept gated by k7e.js)
    // (only with the data's own protection static for that line, which k7e.js keeps gated: a card with words only stays unread)
    if (/^protection from /i.test(line) && !(/^protection from (?:instants|sorceries|creatures|artifacts|enchantments|planeswalkers|everything|white|blue|black|red|green|multicolored|monocolored)\.?$/i.test(line)
      && (def.statics || []).concat(def.abilities || []).some(r => { const a = (r && r.a) || r; return a && String(a.text || '').toLowerCase().includes(line.toLowerCase().replace(/\.$/, '')) && (a.effects || []).some(e => e && e.op === 'grant_keyword' && /^protection$/i.test(String(e.keyword || ''))); }))) return { unread: line };
    cur.lines.push({ text: line, key: levelNorm(line).replace(/\.$/, ''), kws: levelKwLine(line) });
  }
  // two striations, ascending and not overlapping, the last open-ended (711.2)
  if (tiers.length !== 2 || !(tiers[0].hi < tiers[1].lo) || tiers[1].hi !== Infinity) return { unread: lines.slice(lu).join(' / ').slice(0, 120) };
  return { param: null, restriction: null, cost: cm[1].toUpperCase(), tiers, n: 1 };
};
SPECIAL.sunburst = (def, lines) => {
  let n = 0, modular = false;
  for (const l of lines) for (const it of keywordItems(l) || []) {
    if (it === 'sunburst') n++;
    else if (/^modular\s*[—-]\s*sunburst$/.test(it)) { n++; modular = true; }
  }
  if (n) return { param: null, restriction: null, cost: null, n, modular };
  if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1, modular: false };
  return { unread: lines.find(l => /sunburst/i.test(l)) || '(no printed line)' };
};
/** Sunburst's count (702.44a): the colours of mana spent to cast it (Game#settleSpent obj.spentAs), 0 if it was not cast
 * (702.44b) or cast without paying mana. Kept here until P35's read/amount.js counts "colors of mana spent". */
function coloursSpent(obj) {
  if (!obj || !obj.wasCast || !Array.isArray(obj.spentAs)) return 0;
  return new Set(obj.spentAs.filter(c => /^[WUBRG]$/.test(c))).size;
}

module.exports = { definedQuality, definedFits, plotByExile, plotTop, beholdMay, ingestTriggers, bargainLine, soulbondStatics, pairedMate, exertRec, exertUnreadRec, coloursSpent, levelNorm, levelKwLine, roleSentence, roleKindOf, ROLE_KINDS, matSpec, craftOwnRecord, ownRecord, equipQualOf, equipFits, equipHost, isEquipLine, enchantOf, enchantFits, enchantCardFits, enchantLandWord, enchantPhrase, parse, hexFrom, hasFlash, notPrinted, HEX_FROM, unreadOf, DONE, keywordItems, kw, renownTriggers, ownCopy, isPlottedTrigger, isOutlastTrigger, stationCondN, STATION_KW };


// ---------------------------------------------------------------------------------------------------------------------
// P49: the predefined-token keywords (the card data names them for cards that make or use the token): treasure, food,
// investigate (the Clue), amass (the Army), incubate (the Incubator). The keyword is not a line of its own: it is every
// SENTENCE of the card that names the token, and each such sentence must be one of the forms below, each run by a part of
// its own (create_token, sacrifice, the trigger readers, the count reader, replacement). A sentence in no form is unread.
//   rd = { forms: ['make' | 'sacrifice' | 'sac_trigger' | 'count' | 'replace' | 'spent'], amass: [{ n, sub }], incubate: [n] }
// The token's own abilities are fixed by the rules (111.10) and built by cards.js tokenDef; amass (701.47a) runs from
// amassOf(e) below (effects.js runList), which reads its N and subtype here, once per effect.
const TOKEN_WORD = { treasure: /\btreasures?\b/, food: /\bfoods?\b/, investigate: /\binvestigat\w*|\bclues?\b/, amass: /\bamass\w*|\barm(?:y|ies)\b/, incubate: /\bincubat\w*/ };
const TOKEN_NOUN = { treasure: 'treasure', food: 'food', investigate: 'clue', amass: 'army', incubate: 'incubator' };
const NUMWORD = '(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|x|\\d+|that many|twice that many|another|any number of|a number of|one or more|each)';
function tokenAbilityHas(def, fn) {
  for (const k of ['statics', 'triggers', 'activated', 'manaAbilities', 'abilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && fn(a)) return true; }
  return false;
}
function tokenForms(name, s, def) {
  const noun = TOKEN_NOUN[name], N = '(?:' + noun + '|' + noun.replace(/y$/, 'ie') + ')s?';
  const out = [];
  if (/\bif (?:you|an opponent|a player|one or more [a-z ]+) would (?:create|investigate)|\btokens? would be created\b|\bwould be put onto the battlefield\b/.test(s)) out.push('replace');
  if (new RegExp('^whenever (?:you|a player|an opponent|one or more players?) sacrifices? (?:a|an|one or more|another|your first)? ?(?:nontoken )?(?:(?:clue|treasure|food|blood|map|gold|powerstone|incubator|junk) or )?(?:artifact|permanent|' + N + ')').test(s)) out.push('sac_trigger');   // (T213: "a Clue or Food", Astrid Peth)
  if (new RegExp('\\bcreates? ' + NUMWORD + '?\\s?(?:tapped )?(?:[a-z ,]+ )?' + N + '(?: tokens?)?\\b').test(s) || new RegExp('\\b' + N + ' tokens?\\b').test(s) && /\bcreates?\b/.test(s)) out.push('make');
  // T25: a token of the kind with a size and more types ("create a 1/1 colorless Sculpture Treasure artifact creature token
  // with \"{T}, Sacrifice this token: …\"", Vraska, Soul of Stone): create_token's own (its tokenDef reads the types and the
  // quoted ability)
  else if (new RegExp('\\bcreates? ' + NUMWORD + '?\\s?(?:tapped )?\\d+/\\d+ (?:[a-z ,]+ )?' + N + ' (?:artifact )?(?:creature )?tokens?\\b').test(s)) out.push('make');
  // T25: "Gift a Treasure" / "Gift a Food" (702.174e / 702.174d): the gift part's (gift.js give: the promised opponent creates it)
  if (new RegExp('^gift an? ' + noun + '$').test(s.replace(/\.$/, '')) && require('../gift').kindOf(noun)) out.push('gift');
  if (name === 'investigate' && /\binvestigates?\b(?: (?:once|twice|three times|x times|that many times|for each\b[^.]*))?/.test(s)) out.push('make');
  if (name === 'amass' && /\bamass(?:es)? (?:[a-z]+ )?(?:\d+|x)\b/.test(s)) out.push('make');
  if (name === 'incubate' && /\bincubates? (?:\d+|x)\b/.test(s)) out.push('make');
  // T326: "When you do, … deals X damage …, where X is the amassed Army's power" (Foray of Orcs): the Army the amass before it put
  // counters on (amount.js 'amassed', effects.js ctx.amassed), not a token of its own
  if (name === 'amass' && /\bwhere x is the amassed army'?s power\b/.test(s)) out.push('amassed');
  // (Grishnákh: "… target … with power less than or equal to the amassed Army's power": read/gain_control.js rd.army, filter.js)
  if (name === 'amass' && /\bwith power less than or equal to the amassed army'?s power\b/.test(s)) out.push('amassed');
  if (new RegExp('\\bsacrific(?:e|es|ed|ing) ' + NUMWORD + '?\\s?(?:untapped |tapped )?(?:[a-z]+ )?' + N + '\\b').test(s)) out.push('sacrifice');
  // e2 (Skullport Merchant): "Sacrifice another creature or a Treasure": the cost's filter takes either (filter.js interpretText)
  else if (new RegExp('\\bsacrific(?:e|es|ed|ing) (?:another |an? )?(?:creature|artifact|enchantment|land|planeswalker) or an? ' + N + '\\b').test(s)) out.push('sacrifice');
  // T326 batch K (Courier of Comestibles): "you may search your library for a Food card, reveal it, put it into your hand": a card
  // with that subtype (search_library's own filter), not a token
  if (new RegExp('\\bsearch(?:es)? (?:your|their) library for an? ' + noun + ' card\\b').test(s) && tokenAbilityHas(def, a => (a.effects || []).some(e => e && e.op === 'search_library'))) out.push('search');
  if (new RegExp('\\b(?:for each|number of|the number of) (?:[a-z]+ )?' + N + '\\b').test(s)) out.push('count');
  if (new RegExp('\\bif you sacrificed (?:one|two|three|four|five|\\d+) or more ' + N + ' this turn\\b').test(s)) out.push('count');   // e2 (Havengul Laboratory): the trigger's condition (read/branch.js) counts them
  if (new RegExp('\\bif you control (?:\\w+ or more|at least \\w+) ' + N + '\\b').test(s)) out.push('count');
  // (P47: 'incubate 3 X times' (Progenitor Exarch) was unread, X not carried to the trigger; T326 day B: effects.js repeat_for_each
  //  takes the X paid to cast it, 107.3m, read as 'make')
  if (name === 'incubate' && /\btransform (?:target|all|each) incubator tokens?\b/.test(s)) out.push('transform');   // P47: transform_flip turns it (an Incubator's back face, P49)
  if (name === 'treasure' && /\bfor each mana from a treasure spent to cast (?:it|them|that spell)\b/.test(s)) out.push('spent');   // T185 (Kalain: filter.js quantity, Game#cast obj.treasureMana)
  if (name === 'treasure' && /\bif mana from a treasure was spent to cast (?:it|that spell|this spell)(?=[,.])/.test(s)) out.push('spent');
  if (name === 'treasure' && /^the first spell you cast each turn that mana from a treasure was spent to cast has [a-z]+\.?$/.test(s)) out.push('spent');
  if (name === 'treasure' && /\bif mana from a treasure was spent to activate this ability(?=[,.])/.test(s)) out.push('spent');
  if (name === 'treasure' && /\bif mana from a treasure was spent to cast it or activate it(?=[,.])/.test(s)) out.push('spent');   // T326 (Vazi, Keen Negotiator: read/branch.js treasure_evt)
  if (name === 'treasure' && /\bfor each mana from treasures spent to activate this ability(?=[,.])/.test(s)) out.push('spent');   // T326 (Mr. House: read/reveal.js roll_treasure, ctx.treasureMana)   // T326 (Forsworn Paladin: Game#activate ctx.treasureMana, filter.js treasure_act)   // T180 (Rain of Riches: read/grant_keyword.js treasureFirst)
  // T23 (Goldspan Dragon): "Treasures you control have "{T}, Sacrifice this artifact: Add two mana of any one color."": read by
  // read/grant_ability.js (st 'treasure_double'; Game#sources rules.treasureDouble)
  if (name === 'treasure' && /^treasures you control have ["“]\{t\}, sacrifice this artifact: add two mana of any one color\.?["”]\.?$/.test(s)) out.push('grant');
  // T41: "Foods you control have "{T}: Add {G}."" (Night of the Sweets' Revenge, Ninja Pizza): a standing grant to the group,
  // read by read/grant_ability.js (its own unread keeps the card out); "Tap two untapped Foods you control: Add …" (The Cabbage
  // Merchant): an activated cost, read by read/activated.js (ACT-UNREAD otherwise)
  // Only where the card data holds that grant / that cost (a sentence no ability carries stays unread: the stub in playtest-lock-test).
  { const g = new RegExp('^' + N + ' you control have ["“](.+)["”]\\.?$').exec(s);
    if (!out.length && g && def && tokenAbilityHas(def, x => x.effects && x.effects.some(e => e && e.op === 'grant_ability' && String(e.text || '').toLowerCase().replace(/\.$/, '') === g[1].replace(/\.$/, '')))) out.push('grant'); }
  // T190: "Foods you control have all activated abilities of all creature cards exiled with this creature" (Hazel's Brewmaster): the
  // holders of an inherit (read/grant_ability.js inheritOf holders.sub), only where that reading holds
  // T213: "Clues you control have exalted." (Merchant of Truth): a keyword grant to the group, only where the card data holds that
  // grant to permanents of the kind and read/grant_keyword.js reads it (form plain)
  { const g = new RegExp('^' + N + ' you control have ([a-z ,]+)\\.?$').exec(s);
    if (!out.length && g && def && tokenAbilityHas(def, x => x.effects && x.effects.some(e => e && e.op === 'grant_keyword' && e.rd && !e.rd.unread && e.rd.form === 'plain' && g[1].includes(String(e.rd.kw || '-')) && ((x.applies_to && x.applies_to.controller === 'you' && x.applies_to.sub) || (e.target && e.target.object && e.target.object.sub) || []).some(u => String(u).toLowerCase() === noun)))) out.push('grant'); }
  // T213: a token copy that is also of the kind ("create a token that's a copy of that creature, except it's a 1/1 Food Golem
  // artifact creature in addition to its other types", Brenard): create_token's own copy form, where it reads it
  if (!out.length && new RegExp("\\bcreate a token that['\u2019]?s a copy of [^,]+, except it['\u2019]?s an? (?:\\d+/\\d+ )?(?:[a-z]+ )*?" + N + " ").test(s) && def) {
    const ct = []; const walk = es => { for (const e of es || []) { if (!e) continue; if (e.op === 'create_token') ct.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
    tokenAbilityHas(def, x => { walk(x.effects); return false; });
    if (ct.length && ct.every(e => e.rd && !e.rd.unread && e.rd.form === 'copy')) out.push('make');
  }
  // T213: a static's group named by the kind ("Each creature you control that's a Food or a Golem gets +2/+2 and has trample.",
  // Brenard, Ginger Sculptor): the static's own subject, where the card data holds that group (applies_to sub)
  if (!out.length && new RegExp("^each creature you control that['’]?s an? (?:[a-z]+ or an? )?" + N + "(?: or an? [a-z]+)? (?:gets|has)\\b").test(s) && def && tokenAbilityHas(def, x => x.kind === 'static' && x.applies_to && x.applies_to.controller === 'you' && (x.applies_to.sub || []).some(u => String(u).toLowerCase() === noun))) out.push('subject');
  // e2 (Armed with Proof): "Clues you control are Equipment in addition to their other types and have "…" and equip {2}.": a static
  // over the group read by read/change_type.js (shape) and the grant readers, only where every effect of that static is read
  if (!out.length && new RegExp('^' + N + ' you control are [a-z ]+ in addition to their other types\\b').test(s) && def && tokenAbilityHas(def, x => x.kind === 'static' && String(x.text || '').toLowerCase().replace(/\.$/, '') === s.replace(/\.$/, '') && (x.effects || []).some(e => e && e.op === 'change_type' && e.rd && !e.rd.unread && e.rd.form === 'shape') && (x.effects || []).every(e => e && e.rd && !e.rd.unread))) out.push('grant');
  if (!out.length && new RegExp('^' + N + ' you control have all activated abilities of ').test(s) && def && def.inherits && def.inherits.holders && def.inherits.holders.sub === noun) out.push('grant');
  { const c = new RegExp('^(?:(?:\\{[^}]+\\})+, (?:\\{t\\}, )?|\\{t\\}, )?(tap (?:a|an|one|two|three|four|five|x|\\d+) untapped ' + N + ' you control): ').exec(s);   // (e2: after the mana and {T}, Apothecary White)
    if (!out.length && c && def && tokenAbilityHas(def, x => x.cost && String(x.cost.other || '').toLowerCase() === c[1])) out.push('cost_tap'); }
  // T181: a trigger head about the kind ("Whenever an Army you control deals combat damage to a player", Sauron, the Dark Lord):
  // the trigger reader's subject (its own unread keeps the card out), not a token the keyword makes or counts
  if (!out.length && new RegExp('^when(?:ever)? (?:a|an|one or more|another) ' + N + ' you control (?:deals|attacks|dies|enters|becomes|is put into a graveyard from the battlefield)\\b').test(s)) out.push('subject');   // (T222: '… is put into a graveyard from the battlefield', Teysa, Opulent Oligarch: the dies reader's subject)
  // T247: "Activated abilities of Foods you control cost {1} less to activate." (Sam, Loyal Attendant): read/cost.js's group cut
  // (types 'sub:food'), only where the card data holds that cost reduction and the reader reads it
  if (!out.length && new RegExp('^activated abilities of ' + N + ' you control cost \\{\\d+\\} less to activate\\.?$').test(s) && def && tokenAbilityHas(def, x => x.kind === 'static' && (x.effects || []).some(e => { if (!e || e.op !== 'cost_reduction') return false; let r = null; try { r = require('./cost').read(e, x, def); } catch (_) { r = null; } return !!r && !r.unread && r.by === 'group' && (r.types || []).includes('sub:' + noun); }))) out.push('cut');
  // T326 (Discerning Financier): "… gains control of target Treasure you control": read/gain_control.js give's noun
  if (!out.length && new RegExp('\\bgains? control of target ' + N + ' you control\\b').test(s) && def && tokenAbilityHas(def, x => (x.effects || []).some(e => e && e.op === 'gain_control' && e.rd && !e.rd.unread && e.rd.noun === noun))) out.push('give');
  if (new RegExp('\\b(?:target|the|that|an?|your|each|another) ' + N + '\\b|\\b' + N + ' (?:you control|token)').test(s) && !out.length) out.push('refer');
  return out;
}
function tokenSentences(def, name) {
  const re = TOKEN_WORD[name], out = [];
  for (const l of linesOf(def)) for (const s0 of l.split(/(?<=[.!])\s+(?=[A-Z"“])/)) {
    const s = s0.toLowerCase().replace(/^[a-z' -]+ — /, '').replace(/^(?:[ivx]+(?:, [ivx]+)*|\d+\+?) [—|-] /, '').trim();
    if (re.test(s)) out.push({ s, raw: s0.trim() });
  }
  return out;
}
for (const name of Object.keys(TOKEN_WORD)) {
  DONE.push(name);
  SPECIAL[name] = (def) => {
    const ss = tokenSentences(def, name), forms = new Set(), amass = [], incubate = [];
    if (!ss.length) return def.kwStub ? { param: null, forms: [], n: 1 } : { unread: '(no sentence names the ' + TOKEN_NOUN[name] + ')' };
    for (const { s, raw } of ss) {
      const fs = tokenForms(name, s, def);
      if (!fs.length || fs.includes('refer')) return { unread: raw };
      for (const f of fs) forms.add(f);
      if (name === 'amass') for (const m of s.matchAll(/\bamass(?:es)? (?:([a-z]+) )?(\d+|x)\b/g)) amass.push({ n: m[2] === 'x' ? 'x' : +m[2], sub: m[1] ? m[1].replace(/s$/, '') : null });
      if (name === 'incubate') for (const m of s.matchAll(/\bincubates? (\d+|x)\b/g)) incubate.push(m[1] === 'x' ? 'x' : +m[1]);
    }
    return { param: null, forms: [...forms], amass, incubate, n: ss.length };
  };
}
/** Amass (701.47a) in an effect's words: { n: number | 'x', sub: 'orc' | null } or null. Read once per effect. */
const AMASS_SEEN = new WeakMap();
// T88: an effect with no words of its own (Commence the Endgame: "Draw two cards, then amass Zombies X, where X is …" filed as
// draw + "if you don't control an Army" branch + Army counters, none with a text) reads the ability's words, when they hold
// exactly one amass and the effect is that amass's own shape (the Army counters or the no-Army branch).
const AMASS_RE = /\bamass(?:es)? (?:([a-z]+) )?(\d+|x)\b/i;
// (also the reminder text filed in its place: "If you don't control an Army, create a 0/0 black Orc Army creature token first." as a
// branch or a create_token, then "Put two +1/+1 counters on an Army you control. It's also an Orc." (Dunland Crebain))
function amassShape(e) {
  if (/^amass$/i.test(String(e.keyword || ''))) return true;   // "II — Amass Goblins 1." filed as put_counter { keyword: 'Amass' } with no target
  if (e.op === 'put_counter') { const o = e.target && e.target.object; return !!o && !o.all && (o.sub || []).some(x => /^army$/i.test(x)); }
  const NOARMY = /^if you don'?t control an army\b/i;
  // (T216: Sauron's create_token carries the condition "amass Orcs 5: if you don't control an Army, first create …")
  if (e.op === 'create_token' && /^amass [a-z]+ (?:\d+|x): if you don'?t control an army\b/i.test(String((e.condition && e.condition.text) || '').trim())) return true;
  return (e.op === 'branch' && NOARMY.test(String((e.condition && e.condition.text) || '').trim())) || ((e.op === 'branch' || e.op === 'create_token') && NOARMY.test(String(e.text || '').trim()));
}
function amassOf(e, a) {
  if (!e || typeof e !== 'object') return null;
  if (AMASS_SEEN.has(e)) return AMASS_SEEN.get(e);
  const at = !AMASS_RE.test(e.text || '') && a && amassShape(e) && String(a.text || '').match(new RegExp(AMASS_RE.source, 'gi'));
  const m = AMASS_RE.exec(e.text || '') || (at && at.length === 1 ? AMASS_RE.exec(at[0]) : null);
  const r = m ? { n: /x/i.test(m[2]) ? 'x' : +m[2], sub: m[1] ? m[1].toLowerCase().replace(/s$/, '') : null } : null;
  AMASS_SEEN.set(e, r);
  return r;
}
module.exports.amassOf = amassOf;
module.exports.TOKEN_KW = new Set(Object.keys(TOKEN_WORD));
module.exports.tokenForms = tokenForms;
module.exports.tokenSentences = tokenSentences;

// ---------------------------------------------------------------------------------------------------------------------
// P50: the keywords that are another way to cast or use a card. Every wording decision is made here; cards.js, game.js,
// pilot.js and live/legal.js read the fields only.
//   cycling and every <kind>cycling (702.29): rdKw[<each cycling keyword of the card>] = the same { inst, n }
//     inst: [{ line, kind: null | { words, types, sub, basic }, cost: { mana: '{2}', life: N } }]  kind null = draw a card;
//     a kind = "search your library for a <kind> card, reveal it, put it into your hand, then shuffle" (702.29f)
//     cyclingRecords(def) replaces the data's own cycling records with one hand ability per instance (castOptions)
//   kicker (702.33): { cost: '{2}' | '{X}' }      multikicker (702.33c): { cost }
//   flashback (702.34), madness (702.35), unearth (702.84), foretell (702.143): { cost: '{1}{R}', parts: [optional
//     non-mana parts, parseOptCost's shape] }      buyback (702.27): { cost: '<words>' } (cards.js parseOptCost pays it)
// A cost in any other words (X, "or", a rider that changes it, a payment parseOptCost does not read) is unread.
const P50_KW = ['kicker', 'multikicker', 'flashback', 'buyback', 'madness', 'unearth', 'foretell'];
for (const k of P50_KW) DONE.push(k);
const CYC_KW = /cycling$/;
/** A printed line's keyword items: "Madness {R}, cycling {1}{R}, kicker {2}{R}, flashback {3}{R}, buyback {4}{R}" (Blast from
 * the Past) is five; a line with one keyword is itself. */
const P50_ITEM = /,\s*(?=(?:madness|kicker|multikicker|flashback|buyback|unearth|foretell|basic land|artifact land|[a-z]*cycling)\b)/i;
const kwItems = lines => lines.flatMap(l => l.split(P50_ITEM).map(x => x.trim()).filter(Boolean));
const CYC_LINE = /^(?:(basic land|artifact land|[a-z]+))?cycling(?:\s*[—–-]\s*|\s+)(.+?)\.?$/i;
const NUMX = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const cap = w => w[0].toUpperCase() + w.slice(1);
/** "{2}{U}" -> "{2}{U}"; "Pay six {C}" -> "{C}{C}{C}{C}{C}{C}"; else null. */
function manaWords(s) {
  const t = String(s || '').trim().replace(/\.$/, '');
  if (/^(?:\{[^}]+\})+$/.test(t.replace(/\s+/g, ''))) return t.replace(/\s+/g, '').toUpperCase();
  const m = /^pay (two|three|four|five|six|seven|eight|nine|ten) (\{[^}]+\})$/i.exec(t);
  return m && !/^\{E\}$/i.test(m[2]) ? m[2].toUpperCase().repeat(NUMX[m[1].toLowerCase()]) : null;   // ("Pay eight {E}" is energy, not mana)
}
function cycKind(w) {
  if (!w) return null;
  w = w.toLowerCase();
  if (w === 'basic land') return { words: 'basic land', types: ['land'], basic: true };
  if (w === 'artifact land') return { words: 'artifact land', types: ['artifact', 'land'] };
  if (w === 'land') return { words: 'land', types: ['land'] };
  if (w === 'type') return undefined;
  return /^[a-z]+$/.test(w) ? { words: cap(w), sub: cap(w) } : undefined;
}
function cyclingOf(def, lines) {
  if (def.rdKwCyc) return def.rdKwCyc;
  const inst = [];
  let bad = null;
  for (const l of kwItems(lines)) {
    if (!/^(?:basic land|artifact land|[a-z]+)?cycling\b/i.test(l)) continue;
    for (const item of [l]) {
      const m = CYC_LINE.exec(item.trim());
      const kind = m ? cycKind(m[1]) : undefined;
      if (!m || kind === undefined) { bad = bad || item; continue; }
      const mana = manaWords(m[2]), life = /^pay (\d+) life$/i.exec(m[2].trim());
      // T326: "Cycling—Sacrifice a land." (Edge of Autumn): a sacrifice in place of mana, read as read/cost.js's gerund cost parts
      const sac = !mana && !life && /^sacrifice (?:a|an) [a-z ]+$/i.test(m[2].trim()) ? require('./cost').gyExtraParts(m[2].trim().replace(/^sacrifice/i, 'sacrificing'), def.name) : null;
      if (!mana && !life && !(sac && !sac.unread && sac.every(p => p.k === 'sac'))) { bad = bad || item; continue; }
      inst.push({ line: item.trim().replace(/\.$/, ''), kind, cost: mana ? { mana } : life ? { life: +life[1] } : { parts: sac } });
    }
  }
  let r;
  if (bad) r = { unread: bad };
  else if (inst.length) r = { param: null, restriction: null, cost: inst[0].cost.mana || null, inst, n: inst.length };
  else if (def.kwStub || !lines.some(l => /cycl/i.test(l))) {   // a granted stub, or a card with no printed line naming it (a test card): the data's parameter
    const p = manaWords(def.keywords.get('cycling'));
    r = p ? { param: null, restriction: null, cost: p, inst: [{ line: 'Cycling ' + p, kind: null, cost: { mana: p } }], n: 1 } : { unread: '(granted cycling with no cost)' };
  } else {
    // the data lists cycling for a card that only names it in a sentence ("Cycling abilities you activate cost {1} less",
    // "When you cycle this card", "each card in your hand has cycling"): not the card's own
    const named = lines.filter(l => /cycl/i.test(l));
    r = named.length && named.every(l => SENTENCE.test(l)) ? { param: null, restriction: null, cost: null, inst: [], n: 0, notPrinted: true } : { unread: named[0] || '(no printed cycling line)' };
  }
  try { Object.defineProperty(def, 'rdKwCyc', { value: r, writable: true, configurable: true, enumerable: false }); } catch (_) { /* frozen */ }
  return r;
}
/** Is a card-data record the data's own spelled-out copy of a cycling instance ("Cycling {2}", "Islandcycling {2}, …")? */
const isCyclingRecord = a => !!a && /^(?:basic land|artifact land|[a-z]+)?cycling(?:\s*[—–-]|\s+\{|\s+pay\b)/i.test(String(a.text || '').trim());
/**
 * castOptions: one hand ability per read cycling instance (cost + discard this card: draw a card / search for its kind), in
 * place of the data's own records (which file several instances as one, search for the wrong kind, or are missing). An
 * unread cycling keeps the data's records (play unchanged; the lock keeps the card out of verified).
 */
function cyclingRecords(def) {
  if (!def || !def.keywords || ![...def.keywords.keys()].some(k => CYC_KW.test(k))) return;
  const r = cyclingOf(def, linesOf(def));
  if (r.unread || !r.inst || !r.inst.length) return;
  for (const z of ['handAbilities', 'activated']) def[z] = (def[z] || []).filter(rec => !isCyclingRecord(rec.a));
  r.inst.forEach((it, i) => {
    const art = it.kind && /^[aeiou]/i.test(it.kind.words) ? 'an' : 'a';
    const eff = it.kind
      ? { op: 'search_library', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: Object.assign(it.kind.types ? { types: it.kind.types.slice() } : {}, it.kind.sub ? { sub: [it.kind.sub] } : {}, { text: it.kind.words + ' card' }) }, zone_from: 'library', zone_to: 'hand', text: `Search your library for ${art} ${it.kind.words} card, reveal it, put it into your hand, then shuffle.` }
      : { op: 'draw', n: { kind: 'fixed', value: 1 }, target: { who: 'you' }, text: 'Draw a card.' };
    const cost = Object.assign({ discard: 1 }, it.cost.mana ? { mana: it.cost.mana } : {}, it.cost.life ? { other: 'Pay ' + it.cost.life + ' life' } : {});   // (T326: a sacrifice part is paid by Game#activateFromHand from cycInst, as the life is)
    def.handAbilities.push({ a: { kind: 'activated', cost, activation_limit: 'any_time', effects: [eff], text: it.line + (it.cost.life || it.cost.parts ? '.' : '') }, idx: 'cyc' + i, cycInst: it });
  });
}

/** The cost after a keyword on its printed line: { cost: mana, parts } or { unread }. */
function kwCost(def, lines, name, opts) {
  const o = opts || {};
  const re = new RegExp('^' + name + '(?:\\s*[—–-]\\s*|\\s+)(.+?)\\.?$', 'i');
  const ls = kwItems(lines).filter(l => new RegExp('^' + name + '\\b', 'i').test(l) && !new RegExp('^' + name + '(?:ing|ed|s)\\b', 'i').test(l));
  if (!ls.length) {
    const p = String(def.keywords.get(name) || '').trim();
    // a granted stub, or a card with no printed line naming the keyword (a test card): the data's parameter
    if ((def.kwStub || !lines.some(l => l.toLowerCase().includes(name))) && manaWords(p)) return { param: null, restriction: null, cost: manaWords(p), parts: [], n: 1 };
    return { unread: lines.find(l => l.toLowerCase().includes(name)) || '(no printed ' + name + ' line)' };
  }
  if (ls.length > 1) return { unread: ls.join(' / ') };
  const m = re.exec(ls[0]);
  if (!m) return { unread: ls[0] };
  // the line goes on after its cost ("Flashback {3}{R}. This spell costs {X} less to cast this way, …")
  let words = m[1].trim();
  // T326 (Light Up the Night): "…, Remove X loyalty counters from among planeswalkers you control. If you cast this spell this
  // way, X can't be 0": the second sentence is the card's restriction (read/restriction.js x_min_alt, xAltMinOf)
  if (o.parts && /\b(?:remove|exile) x\b[^.]*\.\s+if you cast this spell this way, x can'?t be 0$/i.test(words)) words = words.replace(/\.\s+if you cast this spell this way, x can'?t be 0$/i, '');
  if (/\.\s+\S/.test(words)) return { unread: ls[0] };
  const mana = manaWords(words);
  if (mana) {
    if (/\{X\}/.test(mana) && !o.x) return { unread: ls[0] };
    return { param: null, restriction: null, cost: mana, parts: [], n: 1, line: ls[0] };
  }
  if (!o.parts) return { unread: ls[0] };
  const pc = require('../cards').parseOptCost(words, { x: !!o.x && name === 'flashback' });   // (T326: an X part only where Game#cast chooses it and rows play it: flashback)
  if (!pc) return { unread: ls[0] };
  const ms = words.split(/,\s*/).filter(s => /^(?:\{[^}]+\})+$/.test(s.trim())).join('');
  return { param: null, restriction: null, cost: ms ? ms.toUpperCase() : '{0}', parts: pc.parts, n: 1, line: ls[0] };
}
SPECIAL.kicker = (def, lines) => {
  // "Kicker {X}. X can't be 0." (Thieving Skydiver): Game#castable kicks only with an X of 1 or more
  const sky = lines.find(l => /^kicker \{x\}\. x can'?t be 0\.?$/i.test(l));
  if (sky) return { param: null, restriction: null, cost: '{X}', parts: [], n: 1, line: sky, xMin: 1 };
  const r = kwCost(def, lines, 'kicker', { x: true });
  // two kicker costs (702.33b, "Kicker {1}{U} and/or {B}"): each may be paid (Game#castable, the person: engine2/live), and
  // which were is on obj.kickedWith for "if it was kicked with its {B} kicker" (read/branch.js). `cost` stays the first.
  const two = r.unread && /^kicker\s+((?:\{[^}]+\})+)\s+and\/or\s+((?:\{[^}]+\})+)(?:\s*\(you may pay an additional [^)]*\))?\.?$/i.exec(r.unread);
  if (two) return { param: null, restriction: null, cost: two[1].toUpperCase(), costs: [two[1].toUpperCase(), two[2].toUpperCase()], parts: [], n: 1, line: r.unread };
  // T326: a kicker that is not mana ("Kicker—Sacrifice a creature", "Kicker—Tap an untapped Vampire you control", "Kicker—Return
  // a land you control to its owner's hand"): its parts (cards.js parseOptCost), paid as it is cast (Game#castable / #cast)
  if (r.unread) { const p = kwCost(def, lines, 'kicker', { parts: true }); if (!p.unread && (p.parts || []).length) return p; }
  return r;
};
SPECIAL.multikicker = (def, lines) => kwCost(def, lines, 'multikicker');
SPECIAL.flashback = (def, lines) => {
  // the Visions cycle (Visions of Glory …): "Flashback {8}{W}{W}. This spell costs {X} less to cast this way, where X is the
  // greatest mana value of a commander you own on the battlefield or in the command zone." -> cut: 'commanderMv' (Game#spellCost)
  const vis = lines.map(l => /^flashback ((?:\{[^}]+\})+)\. this spell costs \{x\} less to cast this way, where x is the greatest mana value of a commander you own on the battlefield or in the command zone\.?$/i.exec(l)).find(Boolean);
  if (vis) return { param: null, restriction: null, cost: vis[1].toUpperCase(), parts: [], cut: 'commanderMv', n: 1, line: vis[0] };
  return kwCost(def, lines, 'flashback', { parts: true, x: true });
};
// K8: "For Mirrodin!" (702.163a): a line that is exactly the keyword (keywordItems takes a line ending in "!" for a sentence)
SPECIAL['for mirrodin!'] = (def, lines) => {
  const n = lines.filter(l => /^for mirrodin!$/i.test(l.trim())).length;
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(l => /for mirrodin/i.test(l)) || '(no printed line)' };
};
// POOLB job select (702.182a): a line that is exactly the keyword (Game#_entered: JOB_SELECT_REC unless the data spells it out)
SPECIAL['job select'] = (def, lines) => {
  const n = lines.filter(l => /^job select$/i.test(l.replace(/\([^)]*\)/g, '').trim())).length;
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(l => /job select/i.test(l)) || '(no printed line)' };
};
DONE.push('job select');
// K7: cipher (702.99a): a plain "Cipher" line on an instant or sorcery (cards.js spliceCipherCasualty sets def.cipher from it;
// Game#_resolveSpell encodes, Game#encodedCopy casts the copy). On anything else: unread.
SPECIAL.cipher = (def, lines) => {
  const r = plain('cipher')(def, lines);
  if (r.unread) return r;
  return def.types && (def.types.has('instant') || def.types.has('sorcery')) ? r : { unread: 'cipher on a card that is not an instant or sorcery' };
};
// K7: freerunning (702.173a): "Freerunning [mana cost]" (rd.cost; cards.js def.freerunning, Game#castable mode 'freerunning'
// once an Assassin or commander of ours dealt combat damage to a player this turn). A cost that is not mana ("Freerunning—Return
// a blue creature you control to its owner's hand", Escape Detection) is read by cards.js parseOptCost (rd.parts: def.freerunParts,
// paid by Game#cast; Game#castable checks they can be).
SPECIAL.freerunning = (def, lines) => kwCost(def, lines, 'freerunning', { x: true, parts: true });
// K7: blight (keyword action: that player puts N -1/-1 counters on a creature they control). Each printed line naming it is
//   a cost  "As an additional cost to cast this spell, [you may] blight N[ or pay {c}]." (read/cost.js, part cost:additional),
//           "<costs>, Blight N[, …]: …" (read/activated.js, part activated), "Ward—Blight N." (read/ward.js, keyword:ward):
//           each read by its own part, which marks it unread there if it cannot;
//   an effect: one of the card's put_counter effects read by read/put_counter.js as form 'blight' (rd.players who blights,
//           effects.js OPS.put_counter runs it). An effect line with no such effect (or an unread one) is unread here.
SPECIAL.blight = (def, lines) => {
  const ls = lines.filter(l => /\bblights?\b/i.test(l));
  if (!ls.length) return def.kwStub ? { param: null, restriction: null, cost: null, n: 1 } : { unread: '(no printed blight line)' };
  const { listOf } = require('./clauses'); const RPC = require('./put_counter');
  let n = 0, bad = null;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const walk = es => { for (const e of listOf(es, [])) { if (!e || typeof e !== 'object' || /\badditional cost\b/i.test(String(e.text || ''))) continue; if (e.op === 'put_counter') { const rd = e.rd || RPC.read(e, a, def); if (rd && rd.form === 'blight') n++; else if (/\bblights?\b/i.test(String(e.text || '')) && !bad) bad = String(e.text); } if (e.sub) walk(e.sub); if (e.then) walk(e.then); if (e.else) walk(e.else); } };
    walk(a.effects);
  }
  if (bad) return { unread: bad };
  const costLine = l => /^as an additional cost to cast this spell, (?:you may )?blight \d+(?: or pay (?:\{[^}]+\})+)?\.?$/i.test(l) || /^ward\s*[\u2014-]\s*blight \d+\.?$/i.test(l)
    || /^[^:"]*\bblight \d+\b[^:"]*:/i.test(l) && !/\bblights? \d+\b/i.test(l.slice(l.indexOf(':') + 1));
  const eff = ls.filter(l => !costLine(l));
  if (eff.length && !n) return { unread: eff[0] };
  return { param: null, restriction: null, cost: null, n: Math.max(1, n) };
};
SPECIAL.madness = (def, lines) => kwCost(def, lines, 'madness', { parts: true, x: true });
// T326 (Salvation Colossus): "Unearth—Pay eight {E}." an energy cost (107.14), paid from its controller's energy (Game#useGraveyardKeyword)
SPECIAL.unearth = (def, lines) => { const r = kwCost(def, lines, 'unearth'); if (!r.unread) return r;
  const m = /^unearth\s*[—–-]\s*pay (one|two|three|four|five|six|seven|eight|nine|ten|\d+) \{e\}\.?$/i.exec(String(r.unread).trim());
  const W = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }, n = m ? (W[m[1].toLowerCase()] || +m[1]) : 0;
  return n ? { param: null, restriction: null, cost: '{0}', energy: n, parts: [], n: 1, line: r.unread } : r; };
SPECIAL.foretell = (def, lines) => {
  const own = lines.filter(l => /^foretell\b/i.test(l));
  return own.length ? kwCost(def, own, 'foretell', { x: true }) : kwCost(def, lines, 'foretell', { x: true });   // e2 (Starnheim Unleashed): "Foretell {X}{X}{W}", X chosen as it is cast from exile
};
SPECIAL.buyback = (def, lines) => {
  const r = kwCost(def, lines, 'buyback', { parts: true });
  if (r.unread) return r;
  return Object.assign(r, { cost: r.parts.length ? /^buyback\s*[—–-]?\s*(.+?)\.?$/i.exec(r.line)[1] : r.cost });
};
/** The read cost of an alternative-cost keyword ({ mana, parts }) or null when the card does not have it or it is unread. */
function altCost(def, name) { const r = kw(def, name); return r ? { mana: r.cost, parts: r.parts || [], cut: r.cut || null } : null; }
// P1b: 702.183 tiered: each mode line "• <name> — {cost} — <words>" has a name; the data files those names as keywords
// (Thunder Magic: thunder / thundara / thundaga). They are the modes' names (read/modal.js plays them), not keywords.
function tierNames(def, text) {
  const out = new Set();
  for (const l of String(text || (def && (def.faceText || def.text)) || '').split(/\n/)) { const m = /^\s*•\s*([^—–{}]+?)\s*[—–]\s*(?:\{[^}]+\})+\s*[—–]/.exec(l); if (m) out.add(m[1].trim().toLowerCase()); }
  return out;
}
function dropTierNames(def, text) {
  if (!def || !def.keywords || typeof def.keywords.has !== 'function' || !def.keywords.has('tiered')) return def;
  for (const n of tierNames(def, text)) def.keywords.delete(n);   // the param the data gives is the tier's cost
  return def;
}
module.exports.tierNames = tierNames;
module.exports.dropTierNames = dropTierNames;
module.exports.cyclingOf = cyclingOf;
module.exports.cyclingRecords = cyclingRecords;
module.exports.isCyclingRecord = isCyclingRecord;
module.exports.altCost = altCost;
module.exports.manaWords = manaWords;
/** P50: an unread wording of these keywords is not an audit gap: the code that runs the keyword records the gap where it
 * refuses (Game#spellCost: never cast this way), or keeps its old play (two kicker costs); the lock's words:keyword:<name>
 * keeps the card out of verified. */
module.exports.P50_PLAYED = k => P50_KW.includes(k) || /cycling$/.test(k);
// P47: the double-faced and face-down keywords. Every wording decision of them is made here; game.js (castable 'facedown',
// faceUpCost, transform), table.js (day / night) and effects.js read the fields only.
//   morph / megamorph / disguise: { cost: '{2}{U}', kind }   the cost to turn it face up (702.37, 702.168); a cost that is
//       not plain mana ("Morph—Reveal a blue card", "Morph {X}{B}{B}", Fugitive Codebreaker's reduced cost) is unread: the
//       card is never cast face down.
//   transform: { back: '<back face name>', layout }   a double-faced card (712.1, 701.28); a card with no back face that
//       the data calls "transform" (it transforms other things: Incubators, Equipment) is { back: null } (701.28c: a
//       single-faced permanent never transforms).
//   daybound / nightbound: plain (702.145; table.js applies day and night).
//   manifest / manifest dread / cloak: { forms: ['manifest'] }   every ability that names the keyword must carry an effect
//       a reader reads as that keyword (play_from_zone / create_token rd.form 'manifest', read/exile.js 'x_creatures', read/reanimate.js 'manifest_exiled'); an
//       ability that names it with no such effect (the data dropped it, or filed it as look_at) is unread.
const FACE_KW = ['morph', 'megamorph', 'disguise'];
for (const name of FACE_KW) {
  DONE.push(name);
  SPECIAL[name] = (def, lines) => {
    for (const l of lines) for (const it of keywordItems(l) || [l.toLowerCase()]) {
      if (!it.startsWith(name)) continue;
      // T326 (Fugitive Codebreaker): "Disguise {5}{R}. This cost is reduced by {1} for each instant and sorcery card in your
      // graveyard." The second sentence is the line's cost_reduction effect (read/cost.js by 'face_up'; Game#faceUpCost)
      const cutS = /^(.+?)\. this cost is reduced by \{\d+\} for each [a-z ]+ card in your graveyard\.?$/.exec(it);
      if (cutS && (def.abilities || []).some(a => (a.effects || []).some(e => e && e.op === 'cost_reduction' && (() => { try { const r = require('./cost').read(e, a, def); return r && r.by === 'face_up'; } catch (_) { return false; } })()))) {
        const mc = new RegExp('^' + name + ' ((?:\\{[^}x]+\\})+)$').exec(cutS[1]);
        if (mc) return { param: null, restriction: null, cost: mc[1].toUpperCase(), kind: name, n: 1 };
      }
      const m = new RegExp('^' + name + ' ((?:\\{[^}x]+\\})+)$').exec(it);
      if (m) return { param: null, restriction: null, cost: m[1].toUpperCase(), kind: name, n: 1 };
      // trip3 (Bane of the Living): "Morph {X}{B}{B}": X chosen as it is turned face up (107.3; Game#faceUpOptions), the face-up trigger's X
      // (T326 Warbreak Trumpeter: "Morph {X}{X}{R}": X twice, paid as 2X generic: Game#faceUpOptions u.cost.x)
      const mx = new RegExp('^' + name + ' ((?:\\{x\\})+(?:\\{[^}x]+\\})+)$').exec(it);
      if (mx) return { param: null, restriction: null, cost: mx[1].toUpperCase(), kind: name, n: 1, x: true };
      // T326 (Fathom Seer: "Morph—Return two Islands you control to their owner's hand"): a cost of parts other than mana (cards.js
      // parseOptCost; Game#faceUpOptions / #payFaceUp pay them), no {X}
      const mw = new RegExp('^' + name + '\\s*[—–-]\\s*(.+?)\\.?$').exec(it), pc = mw && !/\{x\}/i.test(mw[1]) ? require('../cards').parseOptCost(mw[1]) : null;
      if (pc && pc.parts.length && !pc.mana.x) return { param: null, restriction: null, cost: pc.mana.raw ? String(pc.mana.raw).toUpperCase() : '{0}', parts: pc.parts, kind: name, n: 1 };
      return { unread: l };
    }
    // no printed line names it (a granted stub, or a card built from data only): the data's plain-mana parameter
    if (/^(?:\{[^}x]+\})+$/i.test(String(def.keywords.get(name) || ''))) return { param: null, cost: String(def.keywords.get(name)).toUpperCase(), kind: name, n: 1 };
    return { unread: lines.find(l => l.toLowerCase().startsWith(name)) || '(no printed line)' };
  };
}
// a card with no printed text at all (a card built from data only: the engine's own test cards) is read from its keyword data
const bare = def => !String((def.faceText || '') + (def.text || '')).trim();
DONE.push('daybound', 'nightbound');
SPECIAL.daybound = (def, lines) => (bare(def) ? { param: null, n: 1 } : plain('daybound')(def, lines));
SPECIAL.nightbound = (def, lines) => (bare(def) ? { param: null, n: 1 } : plain('nightbound')(def, lines));
DONE.push('transform');
SPECIAL.transform = (def) => {
  const b = def.backDef;
  if (!b || def.layout !== 'transform') return { param: null, back: null, layout: def.layout || 'normal', n: 1 };
  // (a back face's "*" power or toughness is its characteristic-defining ability: set_pt's part, read/set_pt.js rdCda)
  // A back face's colour indicator (204, 712.8): the card data has none. A colour of the card's identity that neither face's
  // colours nor any mana symbol of either face explains is that indicator's (Avacyn, the Purifier is red): unread.
  if (Array.isArray(def.identity)) {
    const seen = new Set([].concat(def.colors || [], b.colors || []));
    for (const m of String((def.text || '') + ' ' + (b.text || '') + ' ' + ((def.cost && def.cost.raw) || '')).matchAll(/\{([^}]+)\}/g)) for (const c of m[1].toUpperCase().split('/')) seen.add(c);
    const lost = def.identity.filter(c => !seen.has(c));
    if (lost.length) return { unread: 'back face ' + b.name + ': its colour indicator (' + lost.join('') + ') is not in the card data' };
  }
  return { param: null, back: b.name, layout: 'transform', n: 1 };
};
const MANIFEST_KW = { manifest: /\bmanifest/, 'manifest dread': /\bmanifests? dread\b/, cloak: /\bcloak/ };
const manifestEffect = e => !!(e && e.rd && !e.rd.unread && (e.rd.form === 'manifest' || e.rd.form === 'x_creatures' || e.rd.form === 'manifest_exiled' || e.rd.form === 'manifest_looked' || e.rd.form === 'disguise_pile' || (e.rd.form === 'by' && /manifest|cloak/.test(e.rd.by || '')) || (e.op === 'repeat_for_each' && (e.rd.form === 'removed_ctl_manifest' || e.rd.form === 'dread_times'))));
function anyManifest(effs) { for (const e of effs || []) { if (!e) continue; if (manifestEffect(e)) return true; for (const k of ['sub', 'then', 'else']) if (e[k] && anyManifest([].concat(e[k]))) return true; if (e.modes && Array.isArray(e.modes.options) && e.modes.options.some(o => anyManifest([].concat(o)))) return true; } return false; }
for (const name of Object.keys(MANIFEST_KW)) {
  DONE.push(name);
  SPECIAL[name] = (def) => {
    const re = MANIFEST_KW[name];
    let n = 0, watch = 0;
    for (const a of def.abilities || []) {
      const t = String(a.text || '').replace(/\([^)]*\)/g, ' ').toLowerCase();
      if (!re.test(t)) continue;
      // e2 (Paranormal Analyst): "Whenever you manifest dread, …" only watches for it (read/trigger_discard.js dread)
      if (/^whenever you manifest dread,/.test(t.trim()) && !/,.*\bmanifests? dread\b/.test(t.trim().replace(/^whenever you manifest dread,/, ''))) { watch++; continue; }
      if (name === 'manifest' && !/\bmanifests?(?! dread)\b/.test(t) && def.keywords.has('manifest dread')) continue;   // the data names "manifest" for manifest dread too
      if (!anyManifest(a.effects)) return { unread: String(a.text || '').replace(/\([^)]*\)/g, '').trim().slice(0, 160) };
      n++;
    }
    if (!n && def.spell && anyManifest(def.spell.effects)) n = 1;
    if (!n && name === 'manifest' && def.keywords.has('manifest dread')) return SPECIAL['manifest dread'](def);
    if (!n && watch) return { param: null, forms: ['watch'], n: 0 };
    return n ? { param: null, forms: ['manifest'], n } : { unread: '(no ability of the card manifests: ' + (linesOf(def).find(l => re.test(l.toLowerCase())) || 'no printed line') + ')' };
  };
}
// e2 (Borg Cube, Death Is Irrelevant): "assimilate <card>": each ability that says it has a return read/reanimate.js reads as such
// (rd.assimilate: +1/+1 counter, Borg artifact creature; effects.js)
DONE.push('assimilate');
SPECIAL.assimilate = (def) => {
  const RA = require('./reanimate');
  // (e3 Gift of Perfection: a reveal that assimilates one of the cards it found, read/reveal.js 'opp_until_assim'; The Best of Both
  // Worlds: a control change that assimilates its target, read/gain_control.js rd.borg)
  const RV = require('./reveal');
  const has = (effs, a) => (effs || []).some(e => e && ((e.op === 'reanimate' || e.op === 'return_from_gy') && (RA.read(e, a, def) || {}).assimilate || (e.op === 'reveal' && (RV.read(e, a, def) || {}).form === 'opp_until_assim') || (e.op === 'gain_control' && (require('./gain_control').read(e, a, def) || {}).borg) || ['sub', 'then', 'else'].some(k => e[k] && has([].concat(e[k]), a))));
  let n = 0;
  for (const a of (def.abilities || []).concat(def.spell ? [def.spell] : [])) {
    const t = String(a.text || '').replace(/\([^)]*\)/g, ' ').toLowerCase();
    if (!/\bassimilate\b/.test(t)) continue;
    if (!has(a.effects, a)) return { unread: String(a.text || '').replace(/\([^)]*\)/g, '').trim().slice(0, 160) };
    n++;
  }
  return n ? { param: null, n } : { unread: '(no ability of the card assimilates)' };
};
/** The P47 keywords whose unread wording the effect or the cast itself reports (Game#audit does not record them twice). */
module.exports.FACE_KW = new Set(FACE_KW.concat(['transform', 'daybound', 'nightbound'], Object.keys(MANIFEST_KW)));
/** Morph / megamorph / disguise of `def`: { kind, cost: '{2}{U}' } read above, or null. */
module.exports.faceUpKw = function faceUpKw(def) { for (const k of FACE_KW) { const r = def && def.keywords && def.keywords.has(k) ? kw(def, k) : null; if (r) return Object.assign({ kind: k, cost: r.cost }, r.parts && r.parts.length ? { parts: r.parts } : {}); } return null; };
/**
 * P47: "Manifest dread" (701.62) as the card data files it: the reminder spelled out as look_at / reveal / mill steps, a
 * look_at it leaves unread, a create_token, or nothing at all beside "then attach this Equipment to that creature". When the
 * ability's printed words (reminder removed, trigger head removed) are exactly "Manifest dread." or "Manifest dread, then
 * attach this Equipment to that creature.", its effects are the keyword's own: one manifest dread effect (play_from_zone,
 * read as form 'manifest' dread), then the attach the data kept. Any other wording keeps the data's effects (and the
 * keyword is unread when none of them manifests). Runs before the effect readers (cards.js buildDef).
 */
const MD_EFFECT = () => ({ op: 'play_from_zone', keyword: 'Manifest dread', text: 'Manifest dread.', zone_from: 'library', zone_to: 'battlefield', target: { who: 'you' } });
const M_EFFECT = text => ({ op: 'play_from_zone', keyword: null, text, zone_from: 'library', zone_to: 'battlefield', target: { who: 'you' } });
// an effect whose own words are a manifest (the data filed it as create_token, look_at, reanimate …), and the spelled-out
// reminder steps of a manifest dread the data split off after it
const M_HEAD = /^(?:then )?(?:you )?(manifest dread|manifest the top (?:card|two cards) of (?:your|that player's) library|manifest those cards)\.?$/;   // (e2 Ghastly Conscription: 'manifest those cards', the cards exiled before it)
const MD_TAIL = /^(?:put )?(?:one|it|them) onto the battlefield face down as a 2\/2 creature\.?$|^(?:put )?the other into your graveyard\.?$/;
function manifestDreadEffects(def) {
  if (!def || !def.keywords || !def.keywords.has || !['manifest dread', 'manifest'].some(k => def.keywords.has(k))) return def;
  for (const a of def.abilities || []) {
    if (!a || a.rdMd) continue;
    let t = String(a.text || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    if (a.kind === 'triggered') t = t.replace(MN.head(/(?:when|whenever|at)\b[^,]*, /), '');
    // (T326, Defiant Survivor: "…, if this creature is tapped, manifest dread": the intervening if is the trigger's own condition)
    if (a.kind === 'triggered' && a.trigger && a.trigger.condition) { const ci = /^if ([^,]+), (?=manifest dread\.?$)/.exec(t); if (ci && String(a.trigger.condition.text || '').toLowerCase().includes('if ' + ci[1])) t = t.slice(ci[0].length); }
    const effs = a.effects || [];
    // T213: a mode "• Manifest dread." whose option the data spelled out as the reminder's steps (look at the top two, put one
    // face down as a 2/2, the other into the graveyard: Twist Reality, Break Down the Door): the keyword's own effect
    if (/(?:^|\n|\s)• manifest dread\.?(?:\s|$)/.test(t) || /• manifest dread\b/.test(String(a.text || '').toLowerCase())) {
      const lc0 = e => String((e && e.text) || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, '');
      const steps = o => { const l = [].concat(o || []).map(lc0); return l.length >= 2 && l[0] === 'look at the top two cards of your library' && l.slice(1).every(x => /^(?:then )?(?:put )?(?:one|it) onto the battlefield face down as a 2\/2 creature$|^(?:and |then )?(?:put )?the other into your graveyard$/.test(x)); };
      for (const e of effs) if (e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options)) e.modes.options = e.modes.options.map(o => (steps(o) ? [MD_EFFECT()] : o));
    }
    // (e2 Turn Inside Out: also "When it dies this turn, manifest dread.", the delayed trigger's: read/branch.js flow 27)
    // e2 (Zimone, Mystery Unraveler): "manifest dread if this is the first time this ability has resolved this turn": a branch
    // whose sub the data spelled out as the reminder's steps: the keyword's own effect under the branch's condition
    { const lc1 = e => String((e && e.text) || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, '');
      const steps1 = o => { const l = [].concat(o || []).map(lc1); return l.length >= 2 && l[0] === 'look at the top two cards of your library' && l.slice(1).every(x => /^(?:then )?(?:put )?(?:one|it) onto the battlefield face down as a 2\/2 creature$|^(?:and |then )?(?:put )?the other into your graveyard$/.test(x)); };
      for (const e of effs) if (e && e.op === 'branch' && (/^manifest dread if /.test(lc1(e)) || /^when (?:it|that creature) dies this turn, manifest dread$/.test(lc1(e))) && steps1(e.sub)) { e.sub = [MD_EFFECT()]; try { Object.defineProperty(a, 'rdMd', { value: true, enumerable: false }); } catch (_) { /* frozen */ } } }
    if (a.rdMd) continue;
    if (/^manifest dread\.?$/.test(t)) a.effects = [MD_EFFECT()];
    // e2 (They Came from the Pipes): "manifest dread twice": the keyword action, done two times in a row (701.62)
    else if (/^manifest dread twice\.?$/.test(t)) a.effects = [MD_EFFECT(), MD_EFFECT()];
    else if (/^manifest dread, then attach this equipment to that creature\.?$/.test(t)) { const at = effs.find(e => e && e.op === 'attach'); if (!at) continue; a.effects = [MD_EFFECT(), Object.assign({}, at, { keyword: null, text: 'then attach this Equipment to that creature' })]; }
    else if (/^manifest the top (card|two cards) of your library\.?$/.test(t) && effs.length === 1) a.effects = [M_EFFECT(t)];
    else {
      // effect by effect: a manifest filed under another op becomes the keyword's own effect; its split-off reminder steps go
      const lcT = e => String((e && e.text) || '').replace(/\([^)]*\)/g, ' ').replace(/:.*$/, '').replace(/\s+/g, ' ').trim().toLowerCase();
      let hit = false; const out = [];
      for (const e of effs) {
        const m = e && e.op !== 'play_from_zone' && M_HEAD.exec(lcT(e));
        // (T326 Jeskai Infiltrator: "… in a face-down pile, shuffle that pile, then manifest those cards": the pile's cards, read/reanimate.js manifest_exiled)
        if (m && e.op === 'reanimate' && /\bexile it and the top (?:card|two cards|three cards) of your library in a face-down pile, shuffle that pile, then manifest those cards\b/.test(t) && effs.filter(x => x && x.op === 'exile').length >= 2) { out.push(e); continue; }
        if (m) { hit = true; out.push(m[1] === 'manifest dread' ? MD_EFFECT() : M_EFFECT(m[1])); continue; }
        if (hit && e && MD_TAIL.test(lcT(e))) continue;
        out.push(e);
      }
      if (!hit) continue;
      a.effects = out;
    }
    try { Object.defineProperty(a, 'rdMd', { value: true, enumerable: false }); } catch (_) { /* frozen */ }
  }
  return def;
}
module.exports.manifestDreadEffects = manifestDreadEffects;

// ---------------------------------------------------------------------------------------------------------------------
// P52: evasion, protection, regenerate, infect / wither, partner, prowess. Every wording decision of these keywords is
// made here; table.js (canBlock, protTexts), game.js (damage, prowess) and run.js (two commanders) read the fields only.
//   fear, intimidate, shadow, horsemanship, infect, wither, prowess, and each named landwalk: plain (evergreen: a keyword
//       only named in a sentence is notPrinted, and Game#chars drops it)
//   landwalk (the data's umbrella over every landwalk, 702.14): { walks: [WALK…] } from the printed landwalk items
//       WALK = { sub: 'swamp' } | { sup: 'snow' | 'legendary' } | { nonbasic: true }
//   protection: { from: ['black', 'red'] } the qualities of each printed "Protection from X [and from Y]" (702.16a);
//       a quality protKnown does not know (table.js protHits) is unread
//   regenerate (the data's tag on any card that names regeneration): every ability that names it must hold an effect a
//       reader reads as a regeneration shield, "can't be regenerated", or "if ~ would be destroyed, regenerate it"
//   partner: { variant: null | 'friends forever' | 'character select' | … } ("Partner", "Partner—Friends forever", 702.124);
//       a "Partner with X" card is the 'partner with' keyword's (P40): { with: true }
const WALKS = { swampwalk: { sub: 'swamp' }, islandwalk: { sub: 'island' }, forestwalk: { sub: 'forest' }, mountainwalk: { sub: 'mountain' },
  plainswalk: { sub: 'plains' }, desertwalk: { sub: 'desert' }, 'nonbasic landwalk': { nonbasic: true }, 'snow landwalk': { sup: 'snow' },
  'legendary landwalk': { sup: 'legendary' } };
const WALK_PARAM = { swamp: 'swampwalk', island: 'islandwalk', forest: 'forestwalk', mountain: 'mountainwalk', plains: 'plainswalk', desert: 'desertwalk', snow: 'snow landwalk', legendary: 'legendary landwalk', nonbasic: 'nonbasic landwalk' };
const P52_PLAIN = ['fear', 'intimidate', 'shadow', 'horsemanship', 'infect', 'wither', 'prowess', 'swampwalk', 'islandwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'desertwalk', 'nonbasic landwalk', 'snow landwalk', 'legendary landwalk'];
for (const k of P52_PLAIN) { DONE.push(k); SPECIAL[k] = evergreen(k); }
DONE.push('landwalk', 'protection', 'regenerate', 'partner');
SPECIAL.landwalk = (def, lines) => {
  const walks = [];
  for (const l of lines) for (const it of keywordItems(l) || []) if (/walk$/.test(it)) { if (!WALKS[it]) return { unread: l }; walks.push(Object.assign({ name: it }, WALKS[it])); }
  if (walks.length) return { param: null, restriction: null, cost: null, walks, n: walks.length };
  const p = String(def.keywords.get('landwalk') || '').trim().toLowerCase(), w = WALKS[p] ? p : WALK_PARAM[p];
  if ((def.kwStub || !lines.length) && w) return { param: null, restriction: null, cost: null, walks: [Object.assign({ name: w }, WALKS[w])], n: 1 };
  const named = lines.filter(l => /walk\b/i.test(l));
  if (named.length && named.every(l => SENTENCE.test(l))) return { param: null, restriction: null, cost: null, walks: [], n: 0, notPrinted: true };
  return { unread: named[0] || '(no printed line)' };
};
/** The landwalks keyword `k` of a permanent with def `def` gives (702.14): [WALK…]; the umbrella 'landwalk' reads the card's own items. */
function walksOf(def, k) {
  if (WALKS[k]) return [WALKS[k]];
  if (k !== 'landwalk') return [];
  const r = def && def.keywords && def.keywords.has && def.keywords.has('landwalk') ? kw(def, 'landwalk') : null;
  return r ? r.walks : [];
}
/** Is land `o` (controlled by g) one that WALK `w` names? */
function walkLand(g, o, w) {
  if (!o.def.isLand && !(g.isLandObj && g.isLandObj(o))) return false;
  const sup = o.def.supertypes || new Set();
  if (w.sub) return require('../filter').hasSub(g, o, w.sub);
  if (w.sup) return sup.has(w.sup);
  if (w.nonbasic) return !sup.has('basic');
  return false;
}
/** Is an attacker with keyword set `kws` (def `def`) unblockable because the defending player `dg` controls a land it walks (702.14c)? */
function walkBlocked(dg, def, kws, ok) {
  // P54j: `ok(name)` true = this landwalk is ignored ("can be blocked as though they didn't have islandwalk": Table lock walk_ok)
  for (const k of kws) for (const w of walksOf(def, k)) if (!(ok && ok(k === 'landwalk' ? (w.name || k) : k)) && dg.bf.some(o => o.zone === 'battlefield' && walkLand(dg, o, w))) return k === 'landwalk' ? (w.name || k) : k;
  return null;
}
// Protection (702.16): the qualities table.js protHits judges. A quality it does not know is unread.
const PROT_Q = [/^(?:white|blue|black|red|green)$/, /^(?:everything|creatures|artifacts|enchantments|instants|sorceries|planeswalkers|lands|battles|multicolored|monocolored|colorless|each color|all colors|snow|arcane)$/,
  /^mana value \d+ or (?:less|greater)$/, /^(?:odd|even) mana values$/, /^non-[a-z]+ creatures$/, /^(?:legendary|[a-z]+) creatures$/, /^[a-z-]+$/];
const PROT_NOT = new Set(['spells', 'permanents', 'players', 'abilities', 'tokens', 'sources']);
// T190: "from spells" (a spell on the stack) and "from permanents that were cast this turn" (Emrakul, the World Anew): table.js protHits
const PROT_SPECIAL = new Set(['spells', 'spells that are one or more colors', 'permanents that were cast this turn', 'permanents with corruption counters on them']);   // (a669: Emrakul, the Aeons Torn, table.js protHits)   // (T326 day B: Geyadrone Dihada, table.js protHits)
function protKnown(q) { return PROT_SPECIAL.has(q) || (!PROT_NOT.has(q) && PROT_Q.some(re => re.test(q))); }
/** "protection from black and from red" → ['black', 'red'], or null when a quality is not known. */
function protQualities(words) {
  const qs = String(words).toLowerCase().replace(/\.$/, '').split(/,?\s*(?:and\s+)?from\s+/).map(s => s.trim()).filter(Boolean);
  return qs.length && qs.every(protKnown) ? qs : null;
}
SPECIAL.protection = (def, lines) => {
  const from = []; let n = 0;
  // e2 (Hexdrinker): a protection line below a level band is that striation's (711.2; k7e.js keeps the data's static, gated):
  // not the card's own. Only striation lines: the card's own protection is whatever is printed above the first band.
  { const lb = lines.findIndex(l => LEVEL_BAND.test(String(l).trim())); if (lb >= 0 && def.keywords.has('level up')) {
    const own = lines.slice(0, lb), rest = lines.slice(lb);
    if (rest.some(l => /^protection from /i.test(String(l).trim())) && !own.some(l => /\bprotection from\b/i.test(l))) return { param: null, restriction: null, cost: null, from: [], n: 0, notPrinted: true, striation: true };
    lines = own; } }
  for (const l0 of lines) {
    const l = l0.replace(/^[A-Z][^—.{}]{0,40} — (?=protection from\b)/i, '');   // a flavor word before it ("Void Shields — Protection from …", 207.2d)
    const items = keywordItems(l);
    if (!items) continue;
    for (const it of items) {
      if (!/^protection from /.test(it)) continue;
      const qs = protQualities(it.slice('protection from '.length));
      if (!qs) return { unread: l0 };
      from.push(...qs); n++;
    }
  }
  if (n) return { param: null, restriction: null, cost: null, from, n };
  if (def.kwStub || !lines.length) {
    const qs = protQualities(String(def.keywords.get('protection') || '').replace(/^from\s+/i, ''));
    if (qs) return { param: null, restriction: null, cost: null, from: qs, n: 1 };
  }
  const named = lines.filter(l => /\bprotection\b/i.test(l));
  if (named.length && named.every(l => SENTENCE.test(l) && !/\{TK\}|^\s*[••]/i.test(l))) return { param: null, restriction: null, cost: null, from: [], n: 0, notPrinted: true };
  return { unread: named[0] || '(no printed line)' };
};
/** The qualities of `def`'s own printed protection (702.16a): [] when none; null when unread or not read (no keyword data). */
function protFrom(def) {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('protection')) return null;
  if (!def.rdKw || !('protection' in def.rdKw)) parse(def);
  const r = def.rdKw && def.rdKw.protection;
  return r && !r.unread ? (r.from || []) : [];
}
// Regenerate: an ability naming regeneration is read when an effect in it is one a reader reads as that.
const REGEN_WORD = /\bregenerat/i;
function regenEffects(effs, out) { for (const e of effs || []) { if (!e || typeof e !== 'object') continue; out.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) regenEffects([].concat(e[k]), out); if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) regenEffects([].concat(o), out); } return out; }
function regenRead(e, a, def) {
  if (e.op === 'regenerate' && !e.rd) require('./regenerate').read(e, a, def);
  if (e.op === 'grant_keyword' && !e.rd) require('./grant_keyword').read(e, a, def);   // T213: read before the grant reader ran (Dimir House Guard)
  const rd = e.rd;
  if (e.op === 'regenerate') return rd && !rd.unread ? 'yes' : 'no';
  if (e.op === 'grant_keyword' && rd && rd.form === 'regenerate') return 'yes';
  if (e.op === 'destroy' && rd && rd.noRegen) return rd.unread ? 'no' : 'yes';
  if (e.op === 'restriction' && REGEN_WORD.test(String(e.text || ''))) return rd && !rd.unread ? 'yes' : 'no';
  return null;
}
SPECIAL.regenerate = (def) => {
  let n = 0;
  const recs = [];
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) recs.push(rec);
  for (const rec of recs) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const t = String(a.text || '').replace(/\([^)]*\)/g, ' ');
    if (!REGEN_WORD.test(t)) continue;
    // T326 (Spiny Starfish): "if this creature regenerated this turn … for each time it regenerated this turn" only counts it (read/branch.js
    // self_regen, read/amount.js self_regen_n): no regeneration of its own
    if (!REGEN_WORD.test(t.replace(/\b(?:it|this creature) regenerated this turn\b/gi, ' '))) continue;
    if (a.rdRep && a.rdRep.form === 'regen_auto') { n++; continue; }
    // t326 (Skeletonize, Drudge Spell): the regeneration is the token's own ("a … Skeleton creature token with \"{B}: Regenerate this token.\""):
    // read when the token is built with that ability (cards.js tokenDef: no unmodelled text) and the card's own words name it nowhere else
    { const toks = regenEffects(a.effects, []).filter(e => e.op === 'create_token' && e.token && /\bregenerate this token\b/i.test(String(e.token.abilities_text || '')));
      if (toks.length && !REGEN_WORD.test(t.replace(/"[^"]*"/g, ' ')) && toks.every(e => { try { const d = require('../cards').tokenDef(e.token); return !d.unmodelledText && (d.activated || []).some(r => (r.a.effects || []).some(x => x.op === 'regenerate')); } catch (_) { return false; } })) { n++; continue; } }
    const vs = regenEffects(a.effects, []).map(e => regenRead(e, a, def)).filter(Boolean);
    if (vs.includes('no') || !vs.includes('yes')) return { unread: t.replace(/\s+/g, ' ').trim().slice(0, 160) };
    n++;
  }
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub || !String(def.text || '').trim()) return { param: null, restriction: null, cost: null, n: 0 };
  return { unread: linesOf(def).find(l => REGEN_WORD.test(l)) || '(no ability names regeneration)' };
};
// T326 (Sulu, Heroic Helmsman): the data's keyword 'triple' tags "~ stations Spacecraft and crews Vehicles as though his power were
// tripled": read by read/restriction.js tripleCrew (Game#crewPower, filter.js station's "its power")
const TRIPLE_CREW = /^(?:[a-z][a-z' ,.-]*?|~|this creature) stations spacecraft and crews vehicles as though (?:his|her|its|their) power were tripled\.?$/i;
module.exports.TRIPLE_CREW = TRIPLE_CREW;
// K4: the data's keyword 'heal' is not a keyword or a keyword action: it tags every card whose text (reminder included)
// says "heal" / "healed". On a regeneration ability it is regeneration's own reminder (701.19a: "remove all damage marked
// on it"), read and played by keyword:regenerate. An ability naming heal is read when it names regeneration and the
// regenerate reading above reads it; any other (Wolverine, Fierce Fighter's "all other damage already dealt to him is
// healed", a damage removal of its own) is unread: the lock gives the card words:keyword:heal.
const HEAL_WORD = /\bheal(?:s|ed)?\b/i;
SPECIAL.heal = (def) => {
  // every printed line (reminder text included) naming heal: a regeneration line, and the card's regeneration is read
  const ls = String((def.faceText || '') + '\n' + (def.text || '')).split('\n').map(l => l.trim()).filter(l => HEAL_WORD.test(l));
  if (!ls.length) return def.kwStub || !String(def.text || '').trim() ? { param: null, restriction: null, cost: null, n: 0 } : { unread: '(no printed line names healing)' };
  const regen = def.keywords && def.keywords.has('regenerate') && !SPECIAL.regenerate(def).unread;   // read now, as heal is (parse)
  // (T326 Wolverine, Fierce Fighter: its damage replacement is read/replacement.js dmg_heal, Game#markDamage)
  const HEAL_REP = /^if damage would be dealt to [^,]+, instead that damage is dealt, but all other damage already dealt to (?:him|her|it|them) is healed\.?$/i;
  const SAVE = require('./remove_counter');   // c5c34c (Dr. McCoy, Surly Surgeon: Game#counterSave heals it)
  for (const l of ls) if (!HEAL_REP.test(l) && !(SAVE.SAVE_RE.test(l.toLowerCase()) && SAVE.counterSaveOf(def)) && !(regen && REGEN_WORD.test(l.replace(/\([^)]*\)/g, ' ')) && !HEAL_WORD.test(l.replace(/\([^)]*\)/g, ' ')))) return { unread: l.slice(0, 160) };
  return { param: null, restriction: null, cost: null, n: ls.length };
};
DONE.push('heal');
// c5c34c: the data's keyword 'face a dilemma' (Star Trek) is the reminder "(You face a dilemma as you choose one or more modes for a
// spell or ability.)": Game#faceDilemma counts it; the abilities that care ("whenever you face a dilemma", "if you faced a dilemma this
// turn") are read by their own parts. Read when every printed line naming it is one of those or the reminder.
SPECIAL['face a dilemma'] = (def) => {
  const ls = String(def.text || '').split('\n').map(l => l.trim()).filter(l => /\bdilemma\b/i.test(l));
  const ok = l => { const x = l.replace(/\s*\(you face a dilemma as you choose one or more modes for a spell or ability\.\)/i, '').trim(); return !x || /^whenever you face a dilemma, /i.test(x) || /^at the beginning of each end step, if you faced a dilemma this turn, /i.test(x) || /^at the beginning of your end step, create [^.]+ for each dilemma you've faced this turn\.$/i.test(x); };
  if (!ls.length || !ls.every(ok)) return { unread: ls.find(l => !ok(l)) || '(no printed line)' };
  return { param: null, restriction: null, cost: null, n: ls.length };
};
DONE.push('face a dilemma');
// K4: firebending N (702.189? "Whenever this creature attacks, add N {R}. This mana lasts until end of combat."): rd.param N,
// or "Firebending X, where X is <amount>" rd.x the amount's words (read/amount.js must read them; filter.quantity counts
// them as the trigger resolves). Game#kwParams reads rd.param / rd.x only. Any other wording is unread.
SPECIAL.firebending = (def, lines) => {
  let param = null, x = null, n = 0;
  for (const l of lines) {
    const mx = /^firebending x, where x is (.+?)\.?$/i.exec(l.trim());
    if (mx) { const a = require('./amount').read({ kind: 'variable', formula: mx[1] }); if (!a || a.unread || a.what === 'probe') return { unread: l }; x = mx[1]; n++; continue; }
    for (const it of keywordItems(l) || []) { const m = /^firebending (\d+)$/.exec(it); if (m) { if (param != null && +m[1] !== param) return { unread: l }; param = +m[1]; n++; } else if (/^firebending\b/.test(it)) return { unread: l }; }
  }
  if (n && param != null && x != null) return { unread: lines.find(l => /firebending/i.test(l)) };
  if (n) return { param, x, restriction: null, cost: null, n: 1 };
  if (def.kwStub && /^\d+$/.test(String(def.keywords.get('firebending') || '').trim())) return { param: +String(def.keywords.get('firebending')).trim(), x: null, restriction: null, cost: null, n: 1 };
  if (!lines.some(l => /firebending/i.test(l)) && /^\d+$/.test(String(def.keywords.get('firebending') || '').trim())) return { param: +String(def.keywords.get('firebending')).trim(), x: null, restriction: null, cost: null, n: 1 };   // a card built from data only
  return { unread: lines.find(l => /firebending/i.test(l)) || '(no printed line)' };
};
DONE.push('firebending');
// K4: saddle N (702.171a): rd.param N (Game#saddleOf); rd.wants: the card has an ability that asks whether it is saddled
// ("attacks while saddled", "if it's saddled", "becomes saddled"), the AI's reason to saddle it (pilot.js saddle).
SPECIAL.saddle = (def, lines) => {
  let param = null, n = 0;
  for (const l of lines) for (const it of keywordItems(l) || []) {
    const m = /^saddle (\d+)$/.exec(it);
    if (m) { if (param != null && +m[1] !== param) return { unread: l }; param = +m[1]; n++; } else if (/^saddle\b/.test(it)) return { unread: l };
  }
  if (!n && /^\d+$/.test(String(def.keywords.get('saddle') || '').trim()) && (def.kwStub || !lines.some(l => /^saddle\b/i.test(l)))) { param = +String(def.keywords.get('saddle')).trim(); n = 1; }
  if (!n) return { unread: lines.find(l => /\bsaddle\b/i.test(l)) || '(no printed line)' };
  const wants = lines.some(l => !/^saddle \d+$/i.test(l.trim()) && /\bsaddled\b/i.test(l));
  // "a creature that saddled it this turn" (Giant Beaver, Fortune, Calamity, The Gitrog, Rambling Possum): Game#saddle keeps
  // mount.saddledBy; filter.js reads the words (e2), and each line's own effect reader says what it can't read
  return { param, restriction: null, cost: null, n, wants };
};
DONE.push('saddle');
// K4: discover N (701.57): the data's keyword on every card whose text discovers. The discovering itself is played by the
// effect that holds it (effects.js run: play_from_zone rd.by 'discover' / search_library rd.form 'discover', rd.n N or 'x'
// with the amount's words in e.n, rd.nOf 'evt_toughness'; or the three steps spelled out, read/exile.js rd.runs). An ability naming discover is read when it holds such an effect, read, with an amount the engine counts; any
// other ("that player discovers": a player the handler does not take, an X no reader
// counts, a discover filed as a reveal or an exile) is unread: the lock gives the card words:keyword:discover.
const DISC_WORD = /\bdiscover(?:s|ed)?\b/i;
function discRead(a, def) {
  const es = regenEffects(a.effects, []), t = String(a.text || '').replace(/\([^)]*\)/g, ' ');
  if (/\b(?:that player|each player|target player|they) discovers?\b/i.test(t) && !(/^[^.]*\. then that player discovers x, where x is its mana value\.?$/i.test(t.trim()) && es.some(e => e && e.op === 'play_from_zone' && require('./play_from_zone').of(e, a, def).who === 'tucked_owner'))) return false;   // (e2: Zoyowa's Justice, the owner of the shuffled card)   // ("you may discover" is asked by runList: read/optional.js)
  const RPZ = require('./play_from_zone');
  const disc = es.filter(e => !e.rdBy && (e.op === 'play_from_zone' && RPZ.of(e, a, def).by === 'discover') || (e.op === 'search_library' && e.rd && e.rd.form === 'discover') || (e.op === 'exile' && (require('./exile').read(e, a, def) || {}).runs) || (e.op === 'reveal' && (require('./reveal').read(e, a, def) || {}).form === 'discover'));   // (T175: filed as a reveal, Hit the Mother Lode)
  if (disc.length) return disc.every(e => { const rd = e.rd || {}; if (rd.unread) return false; if (rd.n !== 'x') return Number.isFinite(rd.n); if (rd.nOf) return true; const x = require('./amount').read(e.n || {}); return !!(x && !x.unread && x.what !== 'probe'); });
  return false;
}
SPECIAL.discover = (def) => {
  let n = 0;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const t = String(a.text || '').replace(/\([^)]*\)/g, ' ');
    if (!DISC_WORD.test(t)) continue;
    // (T175: "If the discovered card's mana value is less than N, … equal to the difference": the amount read/amount.js reads
    // as discoverGap, effects.js discover keeps ctx.discovered)
    const gapRead = /\bif the discovered card'?s mana value is less than \d+, [^.]*\bequal to the difference\b/i.test(t) && (function has(es) { return (es || []).some(e => e && ((e.n && /^(?:equal to )?the difference$/i.test(String(e.n.formula || '').trim())) || has([].concat(e.sub || [], e.then || [], e.else || [])))); })(a.effects);   // the same words read/amount.js reads as discoverGap (that reader may run after this one)
    if ((/\bdiscover(?:ed)? card\b|\bdiscover again\b(?! for the same value)/i.test(t) && !gapRead) || !discRead(a, def)) return { unread: t.replace(/\s+/g, ' ').trim().slice(0, 160) };
    n++;
  }
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub || !String(def.text || '').trim()) return { param: null, restriction: null, cost: null, n: 0 };
  return { unread: linesOf(def).find(l => DISC_WORD.test(l)) || '(no ability names discover)' };
};
DONE.push('discover');
// K4: exhaust (702.177a: "Exhaust — [Cost]: [Effect]" means "[Cost]: [Effect]. Activate this ability only once."): every
// printed "Exhaust — " line is an activated ability read/activated.js reads with rd.exhaust (Game#activatable refuses a
// second activation by the same object, 400.7; Game#activate marks it). Lines that only name exhaust abilities ("whenever
// you activate an exhaust ability", Elvish Refueler, Boom Scholar) are their own parts' (trigger, restriction, cost_reduction).
SPECIAL.exhaust = (def) => {
  // (trip3 Avatar Kuruk: a back face's faceText and text hold the same line: each printed line once, by its cost)
  const printed = new Set(String((def.faceText || '') + '\n' + (def.text || '')).split('\n').map(l => l.trim()).filter(l => /^exhaust\s*[\u2014-]/i.test(l)).map(l => l.split(':')[0].toLowerCase())).size;   // (the cost head: a faceText line may be cut short)
  const RA = require('./activated');
  const recs = (def.abilities || []).filter(a => a && a.kind === 'activated' && RA.read(a, def).exhaust);
  if (printed && recs.length >= printed) return { param: null, restriction: null, cost: null, n: printed };
  if (!printed && (def.kwStub || !String(def.text || '').trim())) return { param: null, restriction: null, cost: null, n: 0 };
  if (!printed && !/\bexhaust\b/i.test(String(def.text || ''))) return { param: null, restriction: null, cost: null, n: 0 };
  return { unread: String(def.text || '').split('\n').find(l => /\bexhaust\b/i.test(l)) || '(no printed line)' };
};
DONE.push('exhaust');
// K4: gift (702.174): "Gift a card / a Food / a Treasure / a tapped Fish / an extra turn / an Octopus": rd.kind the gift
// (gift.js kindOf; gift.js parse puts it on def.gift, Game#cast asks for the promise and the opponent, gift.js give() gives
// it). A gift line naming anything else is unread. "If the gift was promised" is read/branch.js's.
SPECIAL.gift = (def, lines) => {
  const G = require('../gift');
  let kind = null, n = 0;
  for (const l of lines) { const m = /^gift\s+(.+?)\.?$/i.exec(l.trim()); if (!m) continue; const k = G.kindOf(m[1]); if (!k || (kind && k !== kind)) return { unread: l }; kind = k; n++; }
  if (!n) { const k = G.kindOf(def.keywords.get('gift')); if (k && (def.kwStub || !lines.some(l => /^gift\b/i.test(l)))) return { param: null, restriction: null, cost: null, kind: k, n: 1 }; }
  if (n) return { param: null, restriction: null, cost: null, kind, n };
  return { unread: lines.find(l => /\bgift\b/i.test(l)) || '(no printed line)' };
};
DONE.push('gift');
// K4: power-up ("Power-up — [cost]: [effect]": activate each power-up ability only once; reduce the cost by its mana cost if it
// entered this turn): every printed "Power-up — " line is an activated ability read/activated.js reads with rd.powerup
// (Game#activatable / #activate read it). Any other line naming power-up abilities (Wonder Man's 'an additional time', Hulk's
// 'cost {3} less', Kang's 'can't be activated') is not played: unread.
SPECIAL['power-up'] = (def) => {
  const ls = String((def.faceText || '') + '\n' + (def.text || '')).split('\n').map(l => l.trim()).filter(l => /\bpower-up\b/i.test(l.replace(/\([^)]*\)/g, ' ')));
  const RA = require('./activated');
  const printed = ls.filter(l => /^power-up\s*[\u2014-]/i.test(l));
  // T326: the lines about power-up abilities the engine plays: Hulk's cut (read/activated.js othersCuts 'power-up', Game#abilityCut),
  // Wonder Man's extra activation (read/activated.js powerUpMore, Game#activatable), Kang's ban in its extra turn (read/restriction.js
  // powerup_ban_extra, Table#seatTurn)
  const PU_READ = [/^power-up abilities of other creatures you control cost \{\d+\} less to activate\.?$/i, /^each power-up ability of permanents you control can be activated an additional time\.?$/i, /^power-up\s*[\u2014-][^:]*:.*\bduring that turn, power-up abilities can'?t be activated\.?$/i];
  const other = ls.map(l => l.replace(/\s*\([^)]*\)/g, '').trim()).find(l => !PU_READ.some(re => re.test(l)) && (!/^power-up\s*[\u2014-]/i.test(l) || /power-up abilit/i.test(l)));
  if (other) return { unread: other.replace(/\s*\([^)]*\)/g, '').slice(0, 160) };
  const recs = (def.abilities || []).filter(a => a && a.kind === 'activated' && RA.read(a, def).powerup);
  if (printed.length && recs.length >= printed.length) return { param: null, restriction: null, cost: null, n: printed.length };
  if (!printed.length && (def.kwStub || !String(def.text || '').trim())) return { param: null, restriction: null, cost: null, n: 0 };
  return { unread: printed[0] || '(no printed line)' };
};
DONE.push('power-up');
// K4: warp (702.185): "Warp {cost}" / "Warp—{cost}, Pay N life" (rd.cost, rd.life): cast from hand for it (read/cost.js reads
// the alternative cost, live/legal.js altOf offers it; the AI: driver aiAltCasts / pilot.warpWanted), exiled at the next end
// step and castable from exile after this turn (Game#_resolve, Game#castFromOptions, legal.js). Any other line naming warp
// ("You may cast this card from your graveyard using its warp ability", Timeline Culler) is unread.
// K4: earthbend N (701.66a): read/earthbend.js marks, per ability, the head effect (rdEb { n, x }) and claims the pieces the
// data cut the reminder into (rdBy); effects.js earthbend reads those fields. Unread: any earthbend it cannot place.
// K4: prepared (722.3a): "~ enters prepared" (cards.js def.entersPrepared; read/replacement.js 'by'), "~ becomes prepared" read by
// read/grant_keyword.js form 'prepared' on the card itself (effects.js: only a card with a prepare spell, not already
// prepared). Unread: "target creature becomes [un]prepared" (another creature's designation) and any other line.
// T326: recover (702.59): "Recover—<cost>" (Garza's Assassin, Grim Harvest): rd.recover { mana, life, half } the cost read; the
// data's trigger (cards.js: a 'dies' trigger that works from the graveyard) is run whole by effects.js recoverRun: pay the cost,
// the card to its owner's hand, else exiled. A cost other than mana and / or life is unread.
SPECIAL.recover = (def, lines) => {
  const ls = lines.map(l => l.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()).filter((l, i, a) => /^recover\b/i.test(l) && a.indexOf(l) === i);
  if (ls.length !== 1) return { unread: ls[0] || '(no printed line)' };
  const c = ls[0].replace(/^recover\s*[\u2014—-]\s*|^recover\s+(?=\{)/i, '').replace(/\.$/, '').trim().toLowerCase();
  let m, rc = null;
  if ((m = /^((?:\{[0-9wubrgcx]+\})+)$/.exec(c)) && !/\{x\}/.test(c)) rc = { mana: m[1].toUpperCase() };
  else if (/^pay half your life, rounded up$/.test(c)) rc = { half: true };
  else if ((m = /^pay (\d+) life$/.exec(c))) rc = { life: +m[1] };
  return rc ? { param: null, restriction: null, cost: c, recover: rc, n: 1 } : { unread: ls[0] };
};
SPECIAL.prepared = (def, lines) => {
  const ls0 = lines.map(l => l.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()).filter((l, i, a) => /\b(?:un)?prepared\b/i.test(l) && a.indexOf(l) === i);   // (twin a5 Infinite Coursework: "unprepared" only)
  // T8: a line that is two printed lines run together (Stensian Sanguinist's data) is not a second "becomes prepared"
  const ls = ls0.filter(l => !ls0.some(x => x !== l && x.length < l.length && l.endsWith(x)));
  let self = 0;
  const recs = ['triggers', 'statics', 'activated'].flatMap(k => def[k] || []);
  const flat = es => (es || []).flatMap(e => (e && e.op === 'branch' && e.sub ? [e].concat(flat(e.sub)) : e && e.op === 'modal' && e.modes && Array.isArray(e.modes.options) ? [e].concat(flat(e.modes.options.flat())) : [e]));   // "If you do, this creature becomes prepared" (e3e415: a mode's too)
  let tgtPrep = 0;
  for (const r of recs.length ? recs : (def.abilities || [])) for (const e of flat((r.a || r).effects)) {
    if (!e) continue;
    // e3e415 (Biblioplex Tomekeeper: "• Target creature becomes prepared." / "• Target creature becomes unprepared."): another creature's
    // designation, filed as change_type: e.rdPrepT (effects.js change_type: only a creature with a prepare spell becomes prepared, 722.3a)
    // twin a5 (Infinite Coursework: "When this Aura enters, tap enchanted creature. It becomes unprepared."): the enchanted creature
    if (e.op === 'change_type' && /^it becomes unprepared\.?$/i.test(String(e.text || '').trim()) && /^enchanted creature$/i.test(String((e.target && e.target.object && e.target.object.text) || '').trim())) { e.rdPrepHost = 'off'; tgtPrep++; continue; }
    // twin a5 (Codie, Ravenous Codex: "{W}{U}{B}{R}{G}, {T}: Each creature you control becomes prepared."): each of ours that can
    if (e.op === 'grant_ability' && /^each creature you control becomes prepared\.?$/i.test(String(e.text || '').trim())) { e.rdPrepAll = true; tgtPrep++; continue; }
    { const pm = e.op === 'change_type' && e.target && e.target.n_targets === 1 && ((e.target.object && e.target.object.types) || []).join() === 'creature' && /^target creature becomes (un)?prepared\.?(?: \(choose up to one\))?$/i.exec(String(e.text || '').trim());
      if (pm) { e.rdPrepT = pm[1] ? 'off' : 'on'; tgtPrep++; continue; } }
    if (e.op === 'grant_keyword' && /prepared/i.test(String(e.keyword || ''))) { let rd = e.rd; try { rd = rd || require('./grant_keyword').read(e, r.a || r, def); } catch (_) { rd = null; } if (rd && rd.form === 'prepared' && !/\btarget\b/i.test(String(e.text || ''))) self++; continue; }
    // the data's other spellings of "this creature becomes prepared": a copy_spell holding the reminder (read/copy_spell.js
    // 'by' prepared) or a grant_ability "it becomes prepared": marked e.rdPrep, effects.js prepares the source
    let cr = null; if (e.op === 'copy_spell') { try { cr = e.rd || require('./copy_spell').read(e, r.a || r, def); } catch (_) { cr = null; } }
    if ((cr && cr.form === 'by' && cr.by === 'prepared' && def.prepDef) || (e.op === 'grant_ability' && /^prepared$/i.test(String(e.keyword || '')) && /^(?:it|this creature|~) becomes prepared\.?$/i.test(String(e.text || '').trim()))) { e.rdPrep = true; self++;
      // mix21 (Joined Researchers: "… this creature becomes prepared. (While it's prepared, you may cast a copy of its spell. …)"): the
      // data's condition "While it's prepared" is the reminder's, not the effect's: the source becomes prepared regardless
      if (e.op === 'copy_spell' && e.condition && /^while it'?s prepared$/i.test(String(e.condition.text || '').trim())) delete e.condition; }
    // T8: a transform_flip "this creature becomes prepared[. While it's prepared, … / (reminder)]" (Grave Researcher, Scheming
    // Silvertongue, Stensian Sanguinist): the same, read/transform_flip.js files it 'by' keyword
    else if (e.op === 'transform_flip' && def.prepDef && /^(?:it|this creature|~) becomes prepared(?:\.?$|\. while it'?s prepared, you may cast a copy of its spell\. doing so unprepares it\.?$| \(while prepared, you may cast a copy of its spell; doing so unprepares it\)\.?$|; while it'?s prepared, you may cast a copy of its spell, and doing so unprepares it\.?$)/i.test(String(e.text || '').trim())) { e.rdPrep = true; self++; }   // (twin Stingerquill Voxmancer: the reminder after a semicolon)
  }
  let need = 0;
  for (const l0 of ls) {
    const l = l0.replace(/\. activate only as a sorcery\.?$/i, '.');   // (T326 Lluwen: the activated ability's timing is read/activated.js's)
    // T39: "Target creature becomes prepared." read by read/grant_keyword.js (rd.target; effects.js prepares the target)
    if (/^(?:\{[^}]+\}(?:, )?)+: target creature (?:that attacked this turn )?becomes prepared\.?$/i.test(l) && recs.some(r => ((r.a || r).effects || []).some(e => e && e.op === 'grant_keyword' && (() => { try { const x = e.rd || require('./grant_keyword').read(e, r.a || r, def); return x && x.form === 'prepared' && x.target; } catch (_) { return false; } })()))) continue;
    if (tgtPrep && /^(?:• )?target creature becomes (?:un)?prepared\.?$/i.test(l)) continue;   // (e3e415: e.rdPrepT above)
    if (tgtPrep && /^when this creature enters, choose up to one —$/i.test(l)) continue;
    if (tgtPrep && /^(?:when this aura enters, tap enchanted creature\. it becomes unprepared|(?:\{[^}]+\}(?:, )?)+: each creature you control becomes prepared)\.?$/i.test(l)) continue;   // (twin a5: e.rdPrepHost / e.rdPrepAll above)
    if (/^whenever you cast a prepared spell, /i.test(l) && recs.some(r => (r.a || r).trigger && (r.a || r).trigger.event === 'cast_spell' && /\bprepared spell\b/i.test(String(((r.a || r).trigger.subject || {}).text || '')))) continue;   // (twin a5 Codie: read/trigger_cast_spell.js adj prepared)
    if (/\btarget creature becomes (?:un)?prepared\b|\bunprepared\b/i.test(l)) return { unread: l };
    if (/\benters prepared\.?$/i.test(l) && def.prepDef && def.entersPrepared) continue;
    if (/\bbecomes prepared\.?$/i.test(l) && def.prepDef) { need++; continue; }
    return { unread: l };
  }
  if (need > self) return { unread: ls.find(l => /becomes prepared/i.test(l)) || '(becomes prepared not read)' };
  if (!ls.length && !def.prepDef) return { unread: '(no printed line)' };
  return { param: null, restriction: null, cost: null, n: ls.length };
};
DONE.push('prepared');
SPECIAL.earthbend = (def) => {
  const all = require('./earthbend').ofDef(def);
  const bad = all.find(r => r.unread);
  if (bad) return { unread: bad.unread };
  if (!all.length) return { unread: '(no ability holds the earthbend)' };
  return { param: null, restriction: null, cost: null, n: all.length };
};
DONE.push('earthbend');
SPECIAL.warp = (def, lines) => {
  let cost = null, life = 0, n = 0;
  for (const l of lines) {
    if (!/\bwarp\b/i.test(l)) continue;
    if (/^you may cast this card from your graveyard using its warp ability\.?$/i.test(l.trim()) && def.castSelfVia === 'warp') continue;   // e2: read/cost.js castSelf (Timeline Culler)
    const m = /^warp\s*(?:[\u2014-]\s*)?((?:\{[^}]+\})+)(?:,\s*pay (\d+) life)?\.?$/i.exec(l.trim());
    if (!m) return { unread: l };
    cost = m[1].toUpperCase(); life = m[2] ? +m[2] : 0; n++;
  }
  if (n) return { param: null, restriction: null, cost, life, n };
  if (def.kwStub && /^(\{[^}]+\})+$/.test(String(def.keywords.get('warp') || '').trim())) return { param: null, restriction: null, cost: String(def.keywords.get('warp')).trim(), life: 0, n: 1 };
  return { unread: '(no printed line)' };
};
DONE.push('warp');
SPECIAL.partner = (def, lines) => {
  for (const l of lines) for (const it of keywordItems(l) || []) {
    if (it === 'partner') return { param: null, restriction: null, cost: null, variant: null, n: 1 };
    const m = /^partner\s*[—–-]\s*(.+)$/.exec(it); if (m) return { param: null, restriction: null, cost: null, variant: m[1].trim(), n: 1 };
    if (/^partner with\s+\S/.test(it)) return { param: null, restriction: null, cost: null, with: true, n: 1 };
  }
  for (const l of lines) { const m = /^partner\s*[—–-]\s*(.+?)\.?$/i.exec(l); if (m) return { param: null, restriction: null, cost: null, variant: m[1].trim().toLowerCase(), n: 1 }; }
  if (lines.some(l => /^partner with\s+\S/i.test(l))) return { param: null, restriction: null, cost: null, with: true, n: 1 };
  if (def.kwStub || !lines.length) { const p = String(def.keywords.get('partner') || '').trim().toLowerCase(); return { param: null, restriction: null, cost: null, variant: p || null, n: 1 }; }
  return { unread: lines.find(l => /\bpartner\b/i.test(l)) || '(no printed line)' };
};
// POOLB endure (701.63, a keyword action): every ability that says "endures N" must hold the data's two options as a modal
// read/modal.js reads as form 'choice' (endure: +1/+1 counters or a white N/N Spirit, its controller chooses as it resolves).
// An ability that holds only one of them (Warden of the Grove: the counters, no Spirit) is unread.
SPECIAL.endure = (def) => {
  const RM = require('./modal'); let n = 0;
  for (const a of def.abilities || []) {
    if (!/\bendures?\b/i.test(String((a && a.text) || ''))) continue;
    // (T326 batch K, Descendant of Storms: "you may pay {1}{W}. If you do, it endures 1.": the modal under the branch's)
    const flat = []; (function walk(xs) { for (const e of xs || []) { if (!e) continue; flat.push(e); if (e.op === 'branch') walk([].concat(e.sub || [], e.then || [], e.else || [])); } })(a.effects);
    const ms = flat.filter(e => e && e.op === 'modal');
    if (ms.length !== 1) return { unread: String(a.text).slice(0, 120) };
    const rd = RM.read(ms[0], a, def);
    if (!rd || rd.form !== 'choice' || !rd.endure) return { unread: String(a.text).slice(0, 120) };
    n++;
  }
  if (!n && !def.kwStub) return { unread: '(no ability that endures)' };
  return { param: null, restriction: null, cost: null, n: n || 1 };
};
DONE.push('endure');
// POOLB doctor's companion (702.124m): "You can have two commanders if the other is the Doctor": the other is a legendary
// creature card whose creature types are exactly Time Lord Doctor. A deck-building rule only: { n: 1 } from the printed line.
SPECIAL["doctor's companion"] = (def, lines) => {
  if (lines.some(l => /^doctor's companion\.?$/i.test(l.replace(/\([^)]*\)/g, '').trim()))) return { param: null, restriction: null, cost: null, n: 1 };
  if (def.kwStub || !lines.length) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(l => /doctor's companion/i.test(l)) || '(no printed line)' };
};
DONE.push("doctor's companion");
// T10 companion (702.139a): "Companion — <condition>" works only OUTSIDE the game (a chosen companion waits in the sideboard;
// 702.139c's {3} special action puts it into its owner's hand). Playtest decks have no sideboard, so no card is ever a chosen
// companion: in the library, hand or command zone the keyword does nothing. rd.param = the deck condition (never checked).
// The data's own copy of the line (a static restriction: Jegantha, Yorion; a card restriction: Kaheera) is dropped by
// cards.js keywordTriggers (kwOwnCopies) and claimed here by ownRecord.
SPECIAL.companion = (def, lines) => {
  const l = lines.find(x => /^companion\s*[\u2014-]\s*\S/i.test(x));
  if (l) return { param: l.replace(/^companion\s*[\u2014-]\s*/i, ''), restriction: null, cost: null, n: 1 };
  if (def.kwStub || !lines.length) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(x => /\bcompanion\b/i.test(x)) || '(no printed line)' };
};
DONE.push('companion');
DONE.push('gravestorm');
// T10 forage (701.61a) / collect evidence N (701.59a): keyword actions, done by engine2/sim/kwaction.js. Each printed line that
// names one is read only in a form the engine performs: a cost before ':' of an activated or mana ability (read/activated.js
// costPart 'kwact'), "you may <action>. If / When you do, …" whose data branch read/branch.js reads as 'kwact', or a ward cost
// (ward.js). Any other line (an additional or alternative cost, "if evidence was collected", "whenever you forage", a lone
// "you may forage.", "exile it and collect evidence") is unread: words:keyword:<name>; play goes on as before (KEEP_PLAY_KW).
function kwActLines(name) {
  const word = name === 'forage' ? 'forage' : 'collect evidence';
  const act = name === 'forage' ? 'forage' : 'evidence';
  return (def, lines) => {
    const named = lines.filter(l => new RegExp('\\b' + word + '\\b|\\bevidence was collected\\b|\\byou forage\\b', 'i').test(l));
    if (!named.length) return def.kwStub || !lines.length ? { param: null, restriction: null, cost: null, n: 1 } : { unread: '(no printed line)' };
    let RB = null;
    const branches = [];
    const walk = effs => { for (const e of effs || []) { if (!e) continue; if (e.op === 'branch' && e.condition) branches.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
    for (const z of ['triggers', 'activated', 'statics']) for (const r of def[z] || []) walk(r.a && r.a.effects);
    for (const l of named) {
      const t = l.trim().toLowerCase().replace(/[—–]/g, '—');
      const head = t.split(':')[0];
      if (t.includes(':') && new RegExp('^(?:[^:—"]*,\\s*)?' + word + '(?: \\d+)?(?:,[^:]*)?$').test(head) && !/\bas an additional cost\b|\brather than\b/.test(head)) continue;   // a cost
      if (name === 'collect evidence' && /^ward\s*—\s*collect evidence \d+\.?$/.test(t)) continue;   // ward.js pays it
      // T326 day A (Feed the Cycle): "As an additional cost to cast this spell, forage or pay {B}." one way of an "or" line (read/cost.js
      // orAlts 'forage'; Game#addlPayable, Game#cast)
      if (name === 'forage' && /^as an additional cost to cast this spell, forage or pay (?:\{[^}]+\})+\.?$/.test(t) && (def.additional || []).some(ac => ac && ac.kind === 'forage' && ac.alt)) continue;
      // T246: the optional additional cost "As an additional cost to cast this spell, you may collect evidence N." (read/cost.js
      // 'opt_kw', paid in Game#cast) and a spell line whose only mention is "if evidence was collected" (read/branch.js 'additional')
      if (name === 'collect evidence') {
        const optEv = (def.additional || []).some(ac => { const r = require('./cost').additional(ac, def); return r && r.kind === 'opt_kw' && r.act === 'evidence'; });
        if (optEv && /^as an additional cost to cast this spell, you may collect evidence \d+\.?$/.test(t)) continue;
        // e3e415 (Bite Down on Crime): "… you may collect evidence 6. This spell costs {2} less to cast if evidence was collected.": the cut
        // is its static cost_reduction's, planned with the evidence (Game#castable obj.evPlan)
        if (optEv && /^as an additional cost to cast this spell, you may collect evidence \d+\. this spell costs \{\d+\} less to cast if evidence was collected\.?$/.test(t.replace(/\s*\([^)]*\)\s*$/, ''))) continue;
        if (/^bestow\s*—\s*(?:\{[^}]+\})+, collect evidence \d+\.?(?: \([^)]*\))?$/.test(t) && (def.alternative || []).some(a => a && a.name === 'bestow' && /, collect evidence \d+/i.test(String(a.text || '')))) continue;   // c5c34c (Detective's Phoenix): the bestow cost's
        if (optEv && !/\bcollect evidence\b/.test(t.replace(/\bif evidence was collected\b/g, '')) && /\bif evidence was collected\b/.test(t)) continue;
        // T326 (Conspiracy Unraveler): "You may collect evidence N rather than pay the mana cost for spells you cast." (read/cost.js
        // by 'granted' evidence: Game#grantedAlts)
        if (/^you may collect evidence \d+ rather than pay the mana cost for spells you cast\b/.test(t) && (def.statics || []).some(r => r && r.a && (r.a.effects || []).some(e => e && e.op === 'cost_reduction' && (require('./cost').read(e, r.a, def) || {}).evidence))) continue;
      }
      // T326 (Corpseberry Cultivator): "whenever you forage, …" (read/trigger_gains_ability_word_bonus.js hears 'forages') and a lone
      // "<head>, you may forage." the data files as a modal (read/modal.js 'kwact')
      if (name === 'forage' && /^whenever you forage, /.test(t)) continue;
      // t326 (Evidence Examiner, Surveillance Monitor, Sample Collector): "whenever you collect evidence, …" (kwaction.js emits
      // 'collects_evidence'; read/trigger_state_trigger.js 'evidence') and "<head>, you may collect evidence N." / "… N. When you do, …"
      // whose data effect is the lone exile read/exile.js reads as form 'evidence' (effects.js asks, kwaction.js performs; the "When
      // you do" step is the reflexive one effects.js reflexLeaf queues)
      if (name === 'collect evidence' && /^whenever you collect evidence, /.test(t)) continue;
      if (name === 'collect evidence') { const lm = /(?:^|, )you may collect evidence (\d+)\.(?: when you do, [^.]+\.)?(?: \([^)]*\))?$/.exec(t);
        if (lm) { const RX = require('./exile'); let ok = false;
          for (const z of ['triggers', 'activated']) for (const r of def[z] || []) for (const e of (r.a && r.a.effects) || []) { if (!e || e.op !== 'exile') continue; try { const rd = e.rd && e.rd.form ? e.rd : RX.read(e, r.a, def); if (rd && rd.form === 'evidence' && rd.n === +lm[1]) ok = true; } catch (_) {} }
          if (ok) continue; } }
      if (name === 'forage' && /(?:^|, )you may forage\.?(?: \([^)]*\))?\.?$/.test(t)) { const ms = []; const w2 = effs => { for (const e of effs || []) { if (!e) continue; if (e.op === 'modal' && /^you may forage\.?$/i.test(String(e.text || '').trim())) ms.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) w2([].concat(e[k])); } }; for (const r of def.triggers || []) w2(r.a && r.a.effects); if (ms.length) continue; }
      const m = new RegExp('\\byou may (?:exile it and )?(' + word + '(?: (\\d+))?)\\. (?:if|when) you do\\b').exec(t);   // (T326: Lamplight Phoenix's "exile it and")
      if (m && !/\bevidence was collected\b|\bwhenever you (?:forage|collect evidence)\b/.test(t)) {
        RB = RB || require('./branch');
        if (branches.some(e => { const rd = RB.read(e.condition); return rd && rd.k === 'kwact' && rd.act === act && (act === 'forage' || rd.n === +m[2]); })) continue;
      }
      return { unread: l.slice(0, 120) };
    }
    return { param: null, restriction: null, cost: null, n: 1 };
  };
}
SPECIAL.forage = kwActLines('forage'); SPECIAL['collect evidence'] = kwActLines('collect evidence');
DONE.push('forage', 'collect evidence');
DONE.push('storied');   // T10: plain 'Storied' (Game#storyCheck; read/branch.js 'story')   // T10 (702.69a, plain): Game#cast queues the trigger; the data's own 'Gravestorm (…)' cast trigger is dropped (cards.js)
const isTheDoctor = d => !!(d && d.isLegendary && d.types && d.types.has('creature') && (d.subLc || []).length === 2 && d.subLc.includes('time lord') && d.subLc.includes('doctor'));
/** Two commanders by partner (702.124c / 702.124h-i): both "Partner", or both the same "Partner—[text]"; or a "Doctor's
 * companion" and the Doctor (702.124m). */
function partnersPlain(a, b) {
  if (a !== b && ((kw(a, "doctor's companion") && isTheDoctor(b)) || (kw(b, "doctor's companion") && isTheDoctor(a)))) return true;
  const ra = kw(a, 'partner'), rb = kw(b, 'partner');
  return !!(ra && rb && !ra.with && !rb.with && (ra.variant || null) === (rb.variant || null) && a !== b);
}
/** T49: a lost walk ("loses forestwalk") also takes the data's umbrella 'landwalk' when every walk it stands for is lost (Shanodin
 *  Dryads' forestwalk is held as landwalk {walks: [forestwalk]}). `lost`: the walk names removed. */
function dropLostWalks(def, ch, lost) {
  if (!lost.length || !ch.keywords.has('landwalk')) return;
  const ws = walksOf(def, 'landwalk'); if (ws.length && ws.every(w => lost.includes(w.name))) ch.keywords.delete('landwalk');
}
Object.assign(module.exports, { walksOf, walkLand, walkBlocked, WALKS, dropLostWalks, protKnown, protQualities, protFrom, partnersPlain });
// P51: devoid (702.114), changeling (702.73), crew N (702.122), echo (702.30), cumulative upkeep (702.24). Every wording
// decision of these keywords is made here; cards.js / game.js read the fields only.
//   devoid, changeling: plain ({ n })                 crew: { param: N, once: true|undefined } ("Activate only once each turn.")
//   echo: { cost: '{2}{R}' } (mana only; "Echo—Discard a card." is unread)
//   cumulative upkeep: { cost: '{1}' } | { life: N } ("Cumulative upkeep—Pay N life.") | { act } (T192, below); any other payment is unread
// a synthetic card (sim-kernel tests, an engine-made face) whose printed text never names the keyword: the data's keyword (P47 (7))
const unnamed = (lines, re) => !lines.some(l => re.test(l));
SPECIAL.devoid = (def, lines) => (unnamed(lines, /\bdevoid\b/i) ? { param: null, restriction: null, cost: null, n: 1 } : plain('devoid')(def, lines));
SPECIAL.changeling = (def, lines) => (unnamed(lines, /\bchangeling\b/i) ? { param: null, restriction: null, cost: null, n: 1 } : plain('changeling')(def, lines));
SPECIAL.crew = (def, lines) => {
  let param = null, n = 0, once = false, bad = null;
  for (const l of lines) {
    let m = /^crew (\d+)(\.\s*activate only once each turn\.?)?$/i.exec(l.trim());
    // T192: a keyword list naming crew among others ("flying, crew 3": a Vehicle token's text)
    if (!m && /\bcrew \d/i.test(l)) { const its = keywordItems(l.trim()) || []; const ci = its.filter(x => /^crew\b/.test(x)); if (ci.length === 1) m = /^crew (\d+)()$/.exec(ci[0]); }
    if (!m) { if (/^crew\b/i.test(l.trim()) || /(?:^|[,;]\s*)crew\b/i.test(l.trim())) bad = l; continue; }
    if (param != null && +m[1] !== param) return { unread: l };
    param = +m[1]; n++; if (m[2]) once = true;
  }
  if (bad) return { unread: bad };
  if (n) return { param, restriction: null, cost: null, n: 1, once: once || undefined };
  const p = String(def.keywords.get('crew') || '').trim();
  if ((def.kwStub || unnamed(lines, /\bcrew\b/i)) && /^\d+$/.test(p)) return { param: +p, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(l => /\bcrew\b/i.test(l)) || '(no printed line)' };
};
SPECIAL.echo = (def, lines) => {
  for (const l of lines) {
    const m = /^echo\s*((?:\{[^}x]+\})+)\.?$/i.exec(l.trim());
    if (m) return { param: null, restriction: null, cost: m[1].toUpperCase(), n: 1 };
  }
  // T326 (Rakdos Headliner): "Echo—Discard a card." (cards.js: the upkeep's payment is a discard)
  for (const l of lines) if (/^echo\s*[—–-]\s*discard a card\.?$/i.test(l.trim().replace(/\s*\(.*\)\s*$/, ''))) return { param: null, restriction: null, cost: null, discard: 1, n: 1 };
  // e3e415 (Skizzik Surger): "Echo—Sacrifice two lands": paid with that many lands of yours (cards.js keywordTriggers echo sacLands)
  for (const l of lines) { const sm = /^echo\s*[—–-]\s*sacrifice (two|three) lands\.?$/i.exec(l.trim().replace(/\s*\(.*\)\s*$/, '')); if (sm) return { param: null, restriction: null, cost: null, sacLands: sm[1].toLowerCase() === 'two' ? 2 : 3, n: 1 }; }
  const p = String(def.keywords.get('echo') || '').trim();
  if ((def.kwStub || unnamed(lines, /^echo\b/i)) && MANA.test(p)) return { param: null, restriction: null, cost: p.toUpperCase(), n: 1 };
  return { unread: lines.find(l => /^echo\b/i.test(l)) || '(no printed line)' };
};
SPECIAL['cumulative upkeep'] = (def, lines) => {
  for (const l of lines) {
    const t = l.trim();
    let m = /^cumulative upkeep\s*((?:\{[^}x]+\})+)\.?$/i.exec(t);
    if (m) return { param: null, restriction: null, cost: m[1].toUpperCase(), n: 1 };
    // T194: "Cumulative upkeep {W} or {U}" (Jötun Owl Keeper, Krovikan Whispers, Arctic Nishoba, Earthen Goo): each payment is one
    // of the two, a hybrid pip (mana.js parseCost '{W/U}')
    m = /^cumulative upkeep\s*\{([wubrg])\} or \{([wubrg])\}\.?$/i.exec(t);
    if (m) return { param: null, restriction: null, cost: '{' + m[1].toUpperCase() + '/' + m[2].toUpperCase() + '}', n: 1 };
    // T326 batch K (Infernal Darkness): "Cumulative upkeep—Pay {B} and 1 life.": both, once for each age counter (cards.js lifeEach)
    m = /^cumulative upkeep\s*[—–-]\s*pay ((?:\{[wubrgc0-9]\})+) and (\d+) life\.?$/i.exec(t);
    if (m) return { param: null, restriction: null, cost: m[1].toUpperCase(), lifeEach: +m[2], n: 1 };
    m = /^cumulative upkeep\s*[—–-]\s*pay (\d+) life\.?$/i.exec(t);
    if (m) return { param: null, restriction: null, cost: null, life: +m[1], n: 1 };
    // T192: a payment that is an action, once for each age counter (702.24a; cards.js keywordTriggers pays it): act 'sac'
    // (kind), 'discard', 'opp_life' (num: an opponent of your choice gains it, each payment), 'self_m1' (a -1/-1 counter on it)
    const pay = (/^cumulative upkeep\s*[—–-]\s*(.+?)\.?$/i.exec(t) || [])[1];
    if (!pay) continue;
    if ((m = /^sacrifice an? (creature|land|artifact|enchantment|permanent)$/i.exec(pay))) return { param: null, restriction: null, cost: null, act: 'sac', kind: m[1].toLowerCase(), n: 1 };
    if (/^discard a card$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'discard', n: 1 };
    if ((m = /^an opponent gains (\d+) life$/i.exec(pay))) return { param: null, restriction: null, cost: null, act: 'opp_life', num: +m[1], n: 1 };
    // T326: "Put two cards from a single graveyard on the bottom of their owner's library" (Jötun Grunt): 'gy_bottom', each
    // payment two cards of one player's graveyard, any graveyard, each payment its own choice
    if (/^put two cards from a single graveyard on the bottom of their owner'?s library$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'gy_bottom', num: 2, n: 1 };
    // T326: "Have an opponent create a 1/1 red Survivor creature token" (Varchild's War-Riders): 'opp_token', an opponent of your
    // choice creates it, each payment
    if ((m = /^have an opponent create an? (\d+)\/(\d+) (white|blue|black|red|green|colorless) ([a-z]+) creature token$/i.exec(pay))) { const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: null }[m[3].toLowerCase()], nm = m[4][0].toUpperCase() + m[4].slice(1).toLowerCase(); return { param: null, restriction: null, cost: null, act: 'opp_token', token: { name: nm, types: 'Creature — ' + nm, pt: m[1] + '/' + m[2], colors: C ? [C] : [] }, n: 1 }; }
    // e2 (Herald of Leshrac): "Gain control of a land you don't control": 'steal_land', each payment one land another player
    // controls, yours for good (cards.js keywordTriggers)
    // e2 (Sheltering Ancient): "Put a +1/+1 counter on a creature an opponent controls": 'opp_p1', each payment one such creature
    if (/^put a \+1\/\+1 counter on a creature an opponent controls$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'opp_p1', n: 1 };
    if (/^gain control of a land you don'?t control$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'steal_land', n: 1 };
    if (/^put a -1\/-1 counter on (?:this creature|this permanent|it)$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'self_m1', n: 1 };
    // T194: 'draw' (Psychic Vortex), 'add' (Braid of Fire: one fixed mana symbol, into its controller's pool), 'exile_top'
    // (Thought Lash: the top card of your library, exiled), 'coin' (Karplusan Minotaur: a coin flipped, filter.js flipCoins)
    if (/^draw a card$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'draw', n: 1 };
    if ((m = /^add \{([wubrgc])\}$/i.exec(pay))) return { param: null, restriction: null, cost: null, act: 'add', colour: m[1].toUpperCase(), n: 1 };
    if (/^exile the top card of your library$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'exile_top', n: 1 };
    if (/^flip a coin$/i.test(pay)) return { param: null, restriction: null, cost: null, act: 'coin', n: 1 };
  }
  const p = String(def.keywords.get('cumulative upkeep') || '').trim();
  if ((def.kwStub || unnamed(lines, /^cumulative upkeep\b/i)) && MANA.test(p)) return { param: null, restriction: null, cost: p.toUpperCase(), n: 1 };
  return { unread: lines.find(l => /^cumulative upkeep\b/i.test(l)) || '(no printed line)' };
};
DONE.push('devoid', 'changeling', 'crew', 'echo', 'cumulative upkeep');
// P51 (2): bestow (702.103), prototype (702.160), emerge (702.119), evoke (702.74): the printed line, read once.
//   bestow: { cost: '{2}{W}{W}' }                   ("Bestow—{1}{R}, Collect evidence 6." is unread)
//   prototype: { cost: '{1}{W}{W}', power: 3, toughness: 3 }   (cards.js formDefs builds protoDef from these)
//   emerge: { cost: '{5}{U}{U}' } | { cost, from: 'artifact' } ("Emerge from artifact {5}{B}{B}")
//   evoke: { cost: '{2}{U}' } | { pitch: 'G', words } ("Evoke—Exile a green card from your hand.": read/cost.js pays it)
// The cost itself is paid by the cast code from the card's alternative cost (read/cost.js); these vouch for the line.
const COLOUR_W = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const costKw = (name, extra) => (def, lines) => {
  const re = new RegExp('^' + name + '\\s*((?:\\{[^}]+\\})+)\\.?$', 'i');
  for (const l of lines) {
    const t = l.trim(), m = re.exec(t);
    if (m) return { param: null, restriction: null, cost: m[1].toUpperCase(), n: 1 };
    const x = extra && extra(t);
    if (x) return x;
  }
  const p = String(def.keywords.get(name) || '').trim();
  if ((def.kwStub || unnamed(lines, new RegExp('^' + name + '\\b', 'i'))) && /^(?:\{[^}]+\})+$/.test(p)) return { param: null, restriction: null, cost: p.toUpperCase(), n: 1 };
  return { unread: lines.find(l => new RegExp('^' + name + '\\b', 'i').test(l.trim())) || '(no printed line)' };
};
// c5c34c (Detective's Phoenix): "Bestow—{R}, Collect evidence 6.": the mana and collect evidence N, both paid for bestow (Game#castable /
// Game#cast bestow evidence; read/cost.js 'bestow_evidence' the data's additional record)
SPECIAL.bestow = costKw('bestow', t => { const m = /^bestow\s*[—–-]\s*((?:\{[^}]+\})+), collect evidence (\d+)\.?$/i.exec(t.replace(/\s*\([^)]*\)\s*$/, '').trim()); return m ? { param: null, restriction: null, cost: m[1].toUpperCase(), evidence: +m[2], n: 1 } : null; });
SPECIAL.emerge = costKw('emerge', t => { const m = /^emerge from (artifact)\s*((?:\{[^}]+\})+)\.?$/i.exec(t); return m ? { param: null, restriction: null, cost: m[2].toUpperCase(), n: 1, from: m[1].toLowerCase() } : null; });   // (e2 Crabomination: live/legal.js emergeFrom sacrifices an artifact)
SPECIAL.evoke = costKw('evoke', t => {
  const m = /^evoke\s*[—–-]\s*exile an? (white|blue|black|red|green) card from your hand\.?$/i.exec(t);
  return m ? { param: null, restriction: null, cost: null, pitch: COLOUR_W[m[1].toLowerCase()], words: t.replace(/^evoke\s*[—–-]\s*/i, ''), n: 1 } : null;
});
SPECIAL.prototype = (def, lines) => {
  for (const l of lines) {
    const m = /^prototype\s*((?:\{[^}]+\})+)\s*[—–-]\s*(\d+)\/(\d+)$/i.exec(l.trim());
    if (m) return { param: null, restriction: null, cost: m[1].toUpperCase(), power: +m[2], toughness: +m[3], n: 1 };
  }
  const m = /^((?:\{[^}]+\})+)\s*[—–-]\s*(\d+)\/(\d+)$/.exec(String(def.keywords.get('prototype') || '').trim());
  if (m && (def.kwStub || unnamed(lines, /^prototype\b/i))) return { param: null, restriction: null, cost: m[1].toUpperCase(), power: +m[2], toughness: +m[3], n: 1 };
  return { unread: lines.find(l => /^prototype\b/i.test(l.trim())) || '(no printed line)' };
};
DONE.push('bestow', 'prototype', 'emerge', 'evoke');
/** P51: keywords whose unread payment keeps its old play (cards.js keywordTriggers): the unread wording only keeps the card
 * out of verified (the lock's words:keyword:<name>), it is not a new gap in play (P32's rule for unread cost lines). */
module.exports.KEEP_PLAY_KW = new Set(['forage', 'collect evidence', 'echo', 'cumulative upkeep', 'bestow', 'emerge', 'evoke', 'prototype']);   // the last four: their cost line is read/cost.js's (words:cost:alternative)
/** P51: the reading of keyword `name` alone, for code that runs before the card is fully built (cards.js finishDef): it
 * does not parse (and so fix) the card's other keywords early. */
function kw1(def, name) {
  if (!def || !def.keywords || !def.keywords.has(name)) return null;
  const rd = def.rdKw || (def.rdKw = {});
  if (!(name in rd)) rd[name] = readOne(def, name, linesOf(def));
  return rd[name] && !rd[name].unread ? rd[name] : null;
}
module.exports.kw1 = kw1;
// P55: ninjutsu / commander ninjutsu {cost} (702.49): "Ninjutsu {1}{U}" printed as a keyword line; rd.cost the mana cost
// (cards.js finishDef builds def.ninjutsu from it; Game#ninjutsuOptions / #ninjutsu play it). A cost that is not plain mana
// or a line in another form is unread.
const ninjaKw = name => (def, lines) => {
  let cost = null, n = 0;
  for (const l of lines) for (const it of keywordItems(l) || []) {
    const m = new RegExp('^' + name + '\\s*[\u2014-]?\\s*((?:\\{[^}]+\\})+)$').exec(it);
    if (m) { cost = m[1].toUpperCase(); n++; }
  }
  if (n) return { param: null, restriction: null, cost, n };
  if (def.kwStub && MANA.test(String(def.keywords.get(name) || '').replace(/\s+/g, ''))) return { param: null, restriction: null, cost: String(def.keywords.get(name)).replace(/\s+/g, '').toUpperCase(), n: 1 };
  return { unread: lines.find(l => new RegExp('\\b' + name + '\\b', 'i').test(l)) || '(no printed line)' };
};
SPECIAL.ninjutsu = ninjaKw('ninjutsu'); SPECIAL['commander ninjutsu'] = ninjaKw('commander ninjutsu');
DONE.push('ninjutsu', 'commander ninjutsu');
// P55b: rebound (702.88a): a plain keyword line "Rebound" (n instances, redundant: 702.88b); Game#resolve reads rdKw.rebound.
// A card whose text never names rebound (one built from data only: the engine's own test cards) is read from its keyword
// data; a line that names it in any other way is unread.
DONE.push('rebound');
SPECIAL.rebound = (def, lines) => { const r = plain('rebound')(def, lines); return r.unread && (def.kwStub || !lines.some(l => /\brebound\b/i.test(l))) ? { param: null, restriction: null, cost: null, n: 1 } : r; };
/**
 * P51: "Whenever this Vehicle becomes crewed, …" (Mobilizer Mech, Ghost Ark's "Repair Barge —") triggers on
 * 'becomes_crewed' (Game#crew emits it as the crew ability resolves); the card data files it on other events.
 * "Whenever a creature crews a Vehicle" and the like are not this head (read/trigger_tap.js's tail).
 */
const BECOMES_CREWED = /^(?:[a-z' ,-]+ — )?whenever this vehicle becomes crewed(?: for the first time each turn)?,/i;   // (e2 Mighty Servant of Leuk-o: the first time; the data's once_each_turn and condition are kept)
function crewedTriggers(def) {
  for (const r of def.triggers || []) {
    if (!BECOMES_CREWED.test(String(r.a.text || '').trim())) continue;
    const first = /becomes crewed for the first time each turn,/i.test(String(r.a.text || '')), t0 = r.a.trigger || {};
    r.a = Object.assign({}, r.a, { trigger: Object.assign({ event: 'becomes_crewed', controller_scope: 'you', subject: { or_self: true } }, first ? { once_each_turn: true, condition: t0.condition || null } : {}) });
  }
}
module.exports.crewedTriggers = crewedTriggers;
module.exports.BECOMES_CREWED = BECOMES_CREWED;
// ---------------------------------------------------------------------------------------------------------------------
// P51b: the payment keywords convoke (702.51), improvise (702.126), delve (702.66) and affinity (702.41). Every wording
// decision is made here; Game#spellCost / Game#castable / the person's castIntent read the fields only.
//   convoke, improvise, delve: plain ({ n })  ("Convoke, delve" on one line: Hogaak)
//   affinity: { param: '<words>', of: <filter spec for F.matches>, n } ("Affinity for artifacts", "for snow lands",
//             "for historic permanents", "for outlaws", "for Elves"); words naming nothing it can count are unread.
// A line that refers back to what paid ("each creature that convoked it", "exiled with this creature's delve ability") is read
// only in the forms the engine plays: a put_counter on ALL the creatures that convoked it (filter.js 'that convoked it') and
// "each creature that convoked this spell connives" (read/draw.js). Any other (an amount, "shares a creature type with a
// creature that convoked it", a target the data keeps as one) leaves the keyword unread: the card is never verified.
function effectsOf(def) {
  const out = [], walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; out.push(e); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
  for (const k of ['triggers', 'statics', 'replacements', 'activated', 'abilities']) for (const r of [].concat(def[k] || [])) { const a = r && (r.a || r); if (a) walk(a.effects); }
  return out;
}
function convokedRefsRead(def, lines) {
  const refs = lines.filter(l => /\bconvoked\b/i.test(l));
  if (!refs.length) return null;
  const effs = effectsOf(def);
  for (const l of refs) {
    if (/\beach creature that convoked this spell connives\b/i.test(l)) continue;
    // T326 (Knight-Errant of Eos): "… with mana value X or less …, where X is the number of creatures that convoked this creature" (read/reveal.js convoke_pick)
    if (/\bwhere x is the number of creatures that convoked this creature\b/i.test(l) && effs.some(e => e.op === 'reveal' && e.rd && e.rd.form === 'convoke_pick')) continue;
    if (/\bexile all creatures except those that share a creature type with a creature that convoked this spell\b/i.test(l) && effs.some(e => require('./exile').convokeShare(e))) continue;   // T195: read/exile.js, filter.js
    // T213: "This creature enters with two +1/+1 counters on it for each creature that convoked it." (Ancient Imperiosaur): the
    // amount reader's 'convoked' count (filter.js, obj.convokedWith), where the data's put_counter carries that amount
    if (/^this creature enters with (?:a|one|two|three|\d+) \+1\/\+1 counters? on it for each creature that convoked it\.?$/i.test(l) && effs.some(e => e.op === 'put_counter' && e.n && e.n.kind === 'variable' && (() => { const r = require('./amount').read(e.n); return r && !r.unread && r.count === 'convoked'; })())) continue;
    const ok = /\bput an? [a-z0-9+\/ ]+ counters? on each creature that convoked it\.?$/i.test(l) && effs.some(e => e.op === 'put_counter' && e.target && e.target.object && e.target.object.all && /that convoked it/i.test(e.target.object.text || ''));
    if (!ok) return l;
  }
  return null;
}
SPECIAL.convoke = (def, lines) => {
  const r = unnamed(lines, /\bconvoke\b/i) ? { param: null, restriction: null, cost: null, n: 1 } : plain('convoke')(def, lines);
  const bad = !r.unread && convokedRefsRead(def, lines);
  return bad ? { unread: bad } : r;
};
SPECIAL.improvise = (def, lines) => (unnamed(lines, /\bimprovise\b/i) ? { param: null, restriction: null, cost: null, n: 1 } : plain('improvise')(def, lines));
SPECIAL.delve = (def, lines) => {
  const r = unnamed(lines, /\bdelve\b/i) ? { param: null, restriction: null, cost: null, n: 1 } : plain('delve')(def, lines);
  // "exiled with this creature's delve ability" (e3, Soulflayer): played only as "If a creature card with <kw> was exiled with this
  // creature's delve ability, this creature has <kw>. The same is true for …", each branch's condition read (read/branch.js delved_kw)
  const soul = l => /^if a creature card with flying was exiled with this creature's delve ability, this creature has flying\. the same is true for [a-z ,]+\.?$/i.test(l.trim())
    && effectsOf(def).filter(e => e.op === 'branch' && e.condition && /delve ability/i.test(String(e.condition.text || ''))).every(e => (require('./branch').read(e.condition) || {}).k === 'delved_kw');
  const bad = !r.unread && lines.find(l => /\bdelve ability\b/i.test(l) && !soul(l));
  return bad ? { unread: bad } : r;
};
const AFF_TYPES = { artifacts: 'artifact', creatures: 'creature', enchantments: 'enchantment', planeswalkers: 'planeswalker', lands: 'land', permanents: 'permanent' };
const AFF_QUAL = { artifact: { types: ['artifact'] }, snow: { sub: ['snow'] }, legendary: { sub: ['legendary'] }, historic: { historic: true } };
const OUTLAWS = ['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'];   // 700.16
const IRREG = { elves: 'elf', dwarves: 'dwarf', wolves: 'wolf', allies: 'ally', plains: 'plains', fishes: 'fish', foxes: 'fox' };
let SUBS = null;
/** "artifacts", "snow lands", "Elves", "outlaws", "tokens" → a filter spec for F.matches (always "you control"), or null. */
function affinityOf(words) {
  const ws = String(words || '').toLowerCase().trim().split(/\s+/), head = ws.pop(), f = { controller: 'you', types: [], sub: [] };
  for (const q of ws) { const x = AFF_QUAL[q]; if (!x) return null; if (x.types) f.types.push(...x.types); if (x.sub) f.sub.push(...x.sub); if (x.historic) f.historic = true; }
  if (AFF_TYPES[head]) f.types.push(AFF_TYPES[head]);
  else if (head === 'tokens' && !ws.length) f.token = true;
  else if (head === 'outlaws' && !ws.length) f.sub = OUTLAWS.slice();
  else {
    if (ws.length) return null;
    SUBS = SUBS || new Set(require('../subtypes.json'));
    const s = IRREG[head] || (SUBS.has(head) ? head : head.replace(/s$/, ''));
    if (!SUBS.has(s)) return null;
    f.sub.push(s);
  }
  if (f.historic && f.types.length === 1 && f.types[0] === 'permanent') f.types = [];
  if (f.types.length > 1) f.typesAll = true;
  if (!f.types.length) delete f.types;
  if (!f.sub.length) delete f.sub;
  return f;
}
SPECIAL.affinity = (def, lines) => {
  let n = 0, param = null, of = null;
  for (const l of lines) for (const it of keywordItems(l) || []) {
    const m = /^affinity for (.+)$/.exec(it);
    if (!m) continue;
    const f = affinityOf(m[1]);
    if (!f || (param != null && m[1] !== param)) return { unread: l };
    param = m[1]; of = f; n++;
  }
  if (!n && (def.kwStub || unnamed(lines, /\baffinity\b/i))) {
    const p = String(def.keywords.get('affinity') || '').toLowerCase().replace(/^for\s+/, '').trim(), f = p && affinityOf(p);
    if (f) return { param: p, restriction: null, cost: null, of: f, n: 1 };
  }
  if (n) return { param, restriction: null, cost: null, of, n };
  return { unread: lines.find(l => /\baffinity\b/i.test(l)) || '(no printed line)' };
};
/** P51b: does `o` count for an affinity reading `rd` (rd.of)? */
function affinityCounts(g, F, o, rd) {
  if (rd.of.historic && !(o.def.types.has('artifact') || (o.def.supertypes && o.def.supertypes.has('legendary')) || F.hasSub(g, o, 'saga'))) return false;
  return F.matches(g, rd.of, o, null);
}
module.exports.affinityOf = affinityOf;
module.exports.affinityCounts = affinityCounts;
DONE.push('convoke', 'improvise', 'delve', 'affinity');
for (const k of ['convoke', 'improvise', 'delve']) module.exports.KEEP_PLAY_KW.add(k);   // an unread line about what paid keeps the payment
// P55c: the data's keyword 'double' (701.10, doubling; 701.11 tripling) is not printed: the card data names it on every card
// whose text doubles something. The doubling itself is read and played by the part of the effect that holds it:
//   pump rd.double (power / toughness, 701.10a-b), put_counter rd.form 'double' (counters, 701.10e), gain_life rd.form
//   'double' (a life total, 701.10d), damage rd.form 'replace' / a replacement's rdRep 'damage_mod' with mult 2 ("deals
//   double that damage instead", 614.1a), set_pt read 'by' pump (its doubling sentence).
// An ability naming doubling is read when one of its effects is such a reading and none that names doubling is anything
// else; the keyword is read when every ability naming doubling is. Anything else (double the value of X, mana, a doubling
// inside a granted or chosen ability no reader reads) is unread: the lock gives the card words:keyword:double.
const DOUBLE_WORD = /\bdoubl(?:e|ed|es|ing)\b(?! strike|-faced| team)/i;
// T259: an ability word in front of the words ("II — Double — When you next cast …", Summon: G.F. Cerberus) has no rules
// meaning (207.2c): the doubling / tripling is looked for in the words after it
const noAw = t => String(t || '').replace(/^\s*(?:[^—.:(]{1,40}\s—\s)+/, '');
function dblRead(e, a, def) {
  const rd = e.rd, own = DOUBLE_WORD.test(String(e.text || ''));
  if (e.op === 'pump') return rd && !rd.unread && rd.double ? 'yes' : own ? 'no' : null;
  if (e.op === 'set_pt') return rd && rd.form === 'by' && rd.by === 'pump' && !rd.unread ? 'yes' : own ? 'no' : null;
  if (e.op === 'put_counter') return rd && !rd.unread && rd.form === 'double' ? 'yes' : (own || (rd && /double/i.test(String(rd.key || '')))) ? 'no' : null;
  if (e.op === 'gain_life') return rd && !rd.unread && rd.form === 'double' ? 'yes' : own ? 'no' : null;
  if (e.op === 'damage') {
    if (a.kind === 'replacement' && a.rdRep) return a.rdRep.form === 'damage_mod' && a.rdRep.cls && a.rdRep.cls.mult === 2 && !a.rdRep.unread ? 'yes' : 'no';
    if (rd && !rd.unread && rd.doubleIfHit) return 'yes';   // T326 (Goblin Charbelcher: read/damage.js doubleIfHit; the branch's damage is 'by' it)
    if (rd && !rd.unread && rd.form === 'by' && rd.by === 'damage' && /double that damage instead/i.test(String(rd.key || ''))) return null;
    return rd && !rd.unread && (rd.form === 'replace' || rd.form === 'next_mod') && rd.mod && rd.mod.mult === 2 ? 'yes' : (own || (rd && /double/i.test(String(rd.key || '')))) ? 'no' : null;
  }
  if (e.op === 'choose') { const r = rd || require('./choose').read(e, a, def); return r && !r.unread && r.form === 'double_x' ? 'yes' : own ? 'no' : null; }   // e2: "double the value of X" (read/choose.js, Unbound Flourishing)
  if (e.op === 'add_mana') return rd && !rd.unread && rd.colours === 'double_pool' ? 'yes' : own ? 'no' : null;   // T342: mana (701.10f, Doubling Cube: read/add_mana.js)
  // (T326 batch 12, Overblaze: a granted damage replacement that doubles, read/grant_ability.js target_damage_mod / that_damage_mod)
  if (e.op === 'grant_ability') { let r = null; try { r = require('./grant_ability').of(e, a, def); } catch (_) { r = null; } if (r && !r.unread && /^(?:target|that)_damage_mod$/.test(r.form || '') && r.mod && r.mod.mult === 2) return 'yes'; }
  if (e.op === 'grant_ability' || e.op === 'branch' || e.op === 'modal') return null;   // the effects inside are walked
  return own ? 'no' : null;
}
SPECIAL.double = (def) => {
  let n = 0;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const t = noAw(String(a.text || '').replace(/\([^)]*\)/g, ' '));
    if (!DOUBLE_WORD.test(t)) continue;
    if (a.rdRep && a.rdRep.form === 'damage_mod' && a.rdRep.cls && a.rdRep.cls.mult === 2) { n++; continue; }
    // trip3 (Game of Chaos): "Double the life stakes with each flip." after its two flip branches: effects.js chaosLoop doubles them
    if (/\bdouble the life stakes with each flip\.?$/i.test(t.trim()) && (a.effects || []).filter(e => e && e.op === 'branch' && /^if you (?:win|lose) the flip, you (?:gain|lose) 1 life and (?:target|that) opponent (?:loses|gains) 1 life, and (?:you decide|that player decides) whether to flip again\.?$/i.test(String(e.text || '').trim())).length === 2) { n++; continue; }
    const vs = regenEffects(a.effects, []).map(e => dblRead(e, a, def)).filter(Boolean);
    if (vs.includes('no') || !vs.includes('yes')) return { unread: t.replace(/\s+/g, ' ').trim().slice(0, 160) };
    n++;
  }
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub || !String(def.text || '').trim()) return { param: null, restriction: null, cost: null, n: 0 };
  { const ls = linesOf(def); if (ls.some(l => DOUBLE_WORD.test(l)) && !ls.some(l => DOUBLE_WORD.test(noAw(l)))) return { param: null, restriction: null, cost: null, n: 0 }; }   // (T259: only an ability word names it)
  return { unread: linesOf(def).find(l => DOUBLE_WORD.test(l)) || '(no ability names doubling)' };
};
DONE.push('double');
// T4: the data's keyword 'triple' (701.11, tripling) works as 'double' above: the tripling is read and played by the part of the
// effect that holds it (a damage replacement's rdRep 'damage_mod' with mult 3, damage rd.form 'replace' mult 3, pump rd.double
// with k 2: +2X, 701.11b). An ability naming tripling is read when one of its effects is such a reading and none naming it is
// anything else; otherwise unread (words:keyword:triple).
const TRIPLE_WORD = /\btripl(?:e|ed|es|ing)\b/i;
function tplRead(e, a, def) {
  const rd = e.rd, own = TRIPLE_WORD.test(String(e.text || ''));
  if (e.op === 'pump') return rd && !rd.unread && rd.double && rd.double.k === 2 ? 'yes' : own ? 'no' : null;
  if (e.op === 'damage') {
    if (a.kind === 'replacement' && a.rdRep) return a.rdRep.form === 'damage_mod' && a.rdRep.cls && a.rdRep.cls.mult === 3 && !a.rdRep.unread ? 'yes' : 'no';
    return rd && !rd.unread && rd.form === 'replace' && rd.mod && rd.mod.mult === 3 ? 'yes' : (own || (rd && /triple/i.test(String(rd.key || '')))) ? 'no' : null;
  }
  if (e.op === 'add_mana') return rd && !rd.unread && rd.colours === 'double_pool' ? 'yes' : own ? 'no' : null;   // T342: mana (701.10f, Doubling Cube: read/add_mana.js)
  if (e.op === 'restriction' && require('./restriction').tripleCrew(def) && TRIPLE_CREW.test(String(a.text || '').trim())) return 'yes';   // T326 (Sulu, Heroic Helmsman: TRIPLE_CREW above)
  if (e.op === 'grant_ability' || e.op === 'branch' || e.op === 'modal') return null;   // the effects inside are walked
  return own ? 'no' : null;
}
SPECIAL.triple = (def) => {
  let n = 0;
  for (const k of ['statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec); if (!a) continue;
    const t = noAw(String(a.text || '').replace(/\([^)]*\)/g, ' '));
    if (!TRIPLE_WORD.test(t)) continue;
    if (a.rdRep && a.rdRep.form === 'damage_mod' && a.rdRep.cls && a.rdRep.cls.mult === 3 && !a.rdRep.unread) { n++; continue; }
    const vs = regenEffects(a.effects, []).map(e => tplRead(e, a, def)).filter(Boolean);
    if (vs.includes('no') || !vs.includes('yes')) return { unread: t.replace(/\s+/g, ' ').trim().slice(0, 160) };
    n++;
  }
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub || !String(def.text || '').trim()) return { param: null, restriction: null, cost: null, n: 0 };
  { const ls = linesOf(def); if (ls.some(l => TRIPLE_WORD.test(l)) && !ls.some(l => TRIPLE_WORD.test(noAw(l)))) return { param: null, restriction: null, cost: null, n: 0 }; }   // (T259: only an ability word names it)
  return { unread: linesOf(def).find(l => TRIPLE_WORD.test(l)) || '(no ability names tripling)' };
};
DONE.push('triple');

// K1 (11 Dec): bushido N (702.45), flanking (702.25), persist (702.79), undying (702.93), modular N / Modular—Sunburst
// (702.43), evolve (702.100), bloodthirst N / X (702.54). Each printed item is read here into rd.param (the number, 'X'
// for bloodthirst X, 0 with rd.sunburst for Modular—Sunburst) and rd.n (the instances); Game#kwParams (bushido),
// cards.js (modular, bloodthirst: def.modular / def.bloodthirst from rd only) and Game#hasKw (flanking, persist, undying,
// evolve) read nothing else. A keyword the card only names in a sentence ("Undying Vengeance — Whenever …") is notPrinted;
// any other line ("{TK}{TK} — Bushido 2", a sticker's cost) is unread (words:keyword:<name>).
const numKw = (name, extra) => (def, lines) => {
  let param = null, n = 0, sunburst = false;
  const re = new RegExp('^' + name + ' (\\d+' + (extra === 'x' ? '|x' : '') + ')$');
  for (const l of lines) for (const it of keywordItems(l) || []) {
    if (extra === 'sunburst' && /^modular\s*[—-]\s*sunburst$/.test(it)) { sunburst = true; n++; continue; }
    const m = re.exec(it); if (!m) continue;
    const v = m[1] === 'x' ? 'X' : +m[1];
    if (param != null && v !== param) return { unread: l };
    param = v; n++;
  }
  if (sunburst && param != null) return { unread: lines.find(l => /modular/i.test(l)) };
  if (n) return { param: sunburst ? 0 : param, restriction: null, cost: null, n, sunburst };
  const k = def.keywords.get(name), p = String(k == null ? '' : k).trim().toLowerCase();
  if ((def.kwStub || !lines.length) && (/^\d+$/.test(p) || (extra === 'x' && p === 'x'))) return { param: p === 'x' ? 'X' : +p, restriction: null, cost: null, n: 1, sunburst: false };
  const named = lines.filter(l => new RegExp('\\b' + name + '\\b', 'i').test(l));
  if (named.length && named.every(l => SENTENCE.test(l) && !/\{TK\}|^\s*[••]/i.test(l))) return { param: null, restriction: null, cost: null, n: 0, notPrinted: true };
  return { unread: named[0] || '(no printed line)' };
};
SPECIAL.bushido = numKw('bushido');
SPECIAL.modular = numKw('modular', 'sunburst');
SPECIAL.bloodthirst = numKw('bloodthirst', 'x');
SPECIAL.flanking = evergreen('flanking'); SPECIAL.persist = evergreen('persist'); SPECIAL.undying = evergreen('undying'); SPECIAL.evolve = evergreen('evolve');
DONE.push('bushido', 'flanking', 'persist', 'undying', 'modular', 'evolve', 'bloodthirst');
// ---------------------------------------------------------------------------------------------------------------------
// K6: miracle (702.94), assist (702.132), retrace (702.81), replicate (702.56), boast (702.142), umbra armor (702.89),
// dredge (702.52), bloodrush (an ability word, 207.2c), battle cry (702.91), eternalize (702.129), fuse (702.102). Every
// wording decision of them is made here; game.js, pilot.js, cards.js and live/legal.js read the fields only.
//   miracle { cost }                 the printed "Miracle {cost}" (X allowed: Entreat the Angels); Game#spellCost (P50_ALT)
//   replicate { cost, parts }        "Replicate {cost}" / "Replicate—Tap an untapped Dalek you control." (parseOptCost parts)
//   eternalize { cost, parts }       "Eternalize {cost}" / "Eternalize—{2}{W}{W}, Discard a card."
//   dredge { param: N }              "Dredge N" (NUMBERED)
//   assist, retrace, umbra armor (also printed "totem armor"), battle cry, fuse: plain (strictKw: a sticker / mode line unread)
//   boast { recs }                   each printed "Boast — <cost>: <effect>" line is one of the card's activated abilities
//                                    read/activated.js reads as boast (rd.boast); a line with no such record is unread
//   bloodrush { recs }               each printed "Bloodrush — <cost>, Discard this card: <effect>" line is one of the
//                                    card's hand abilities; a line with no such record is unread
const K6_PLAIN = ['assist', 'retrace', 'umbra armor', 'totem armor', 'battle cry', 'fuse'];
// a card with no printed line naming the keyword at all (a test card, a granted stub): the data's keyword (P55b's rule)
const bareOk = (k, f) => (def, lines) => { const r = f(def, lines); return r.unread && !lines.some(l => l.toLowerCase().includes(k)) ? { param: null, restriction: null, cost: null, n: 1 } : r; };
for (const k of K6_PLAIN) SPECIAL[k] = bareOk(k, strictKw(k));
SPECIAL.dredge = (def, lines) => { const p = String(def.keywords.get('dredge') || '').trim(); if (/^\d+$/.test(p) && !lines.some(l => /dredge/i.test(l))) return { param: +p, restriction: null, cost: null, n: 1 }; return readNumbered(def, 'dredge', lines); };
SPECIAL.miracle = (def, lines) => kwCost(def, lines, 'miracle', { x: true });
SPECIAL.replicate = (def, lines) => {
  const r = kwCost(def, lines, 'replicate', { parts: true });
  if (r.unread) return r;
  return Object.assign(r, { words: r.line ? /^replicate\s*[—–-]?\s*(.+?)\.?$/i.exec(r.line)[1] : r.cost });
};
SPECIAL.eternalize = (def, lines) => kwCost(def, lines, 'eternalize', { parts: true });
NUMBERED.add('dredge');
/** The card's records of an ability-word / ability keyword line ("Boast — …", "Bloodrush — …") in `zones`, matched to the
 * printed lines that start with the word; a printed line with no record (or a record `ok` refuses) is unread. */
const abilityLines = (word, zones, ok) => (def, lines) => {
  const raw = String((def.faceText || '') + '\n' + (def.text || '')).split('\n').map(l => l.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
  const own = raw.filter(l => new RegExp('^' + word + '\\s*[—–-]', 'i').test(l));
  if (!own.length) {
    if (def.kwStub || !lines.length) return { param: null, restriction: null, cost: null, n: 1, recs: [] };
    const named = lines.filter(l => new RegExp('\\b' + word + '\\b', 'i').test(l));
    return named.length && named.every(l => SENTENCE.test(l)) ? { param: null, restriction: null, cost: null, n: 0, notPrinted: true, recs: [] } : { unread: named[0] || '(no printed ' + word + ' line)' };
  }
  const norm = s => String(s || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, '');
  const recs = [];
  for (const l of own) {
    const rec = zones.flatMap(z => def[z] || []).find(r => r && r.a && norm(r.a.text) === norm(l));
    if (!rec || !ok(rec, def)) return { unread: l };
    recs.push(rec);
  }
  const r = { param: null, restriction: null, cost: null, n: recs.length };
  Object.defineProperty(r, 'recs', { value: recs, enumerable: false });   // (records: not part of the reading's fields)
  return r;
};
SPECIAL.boast = abilityLines('boast', ['activated'], (rec, def) => { const rd = require('./activated').read(rec.a, def); return !!(rd && rd.boast); });
SPECIAL.bloodrush = abilityLines('bloodrush', ['handAbilities'], (rec, def) => { const rd = require('./activated').read(rec.a, def); return !!(rd && rd.zone === 'hand'); });
for (const k of ['miracle', 'assist', 'retrace', 'replicate', 'boast', 'umbra armor', 'totem armor', 'dredge', 'bloodrush', 'battle cry', 'eternalize', 'fuse']) if (!DONE.includes(k)) DONE.push(k);
/** K6: the data's own copy of fuse ("Fuse", or its reminder filed as a permission "You may cast one or both halves of this card
 * from your hand."): cards.js drops it from both halves (the fuse cast mode is the keyword's). */
module.exports.fuseOwnRecord = a => /^(fuse\s*(?:[—–-]\s*)?)?\(?(?:you may )?cast one or both halves of this card from your hand\.?\)?$/i.test(String((a && a.text) || '').trim()) || /^fuse$/i.test(String((a && a.text) || '').trim());
/** K6: the data's own spelled-out eternalize ability ("Eternalize {2}{G}{G}" filed as a graveyard ability) of a card whose
 * eternalize keyword is read: dropped (cards.js castOptions); Game#graveyardKeywordOptions runs the keyword from rdKw. */
module.exports.eternalizeOwnRecord = (def, a) => (!!a && /^\s*eternalize\b/i.test(String(a.text || '')) && !!kw(def, 'eternalize'))
  // T3: the data's own spelled-out encore ("Encore {12} ({12}, Exile this card from your graveyard: …)", Phyrexian Triniform):
  // Game#graveyardKeywordOptions runs the keyword from its read cost (k2Cost)
  || (!!a && a.kind === 'activated' && /^\s*encore\b/i.test(String(a.text || '')) && !!(def && def.keywords && def.keywords.has && def.keywords.has('encore')) && !!module.exports.k2Cost(def, 'encore'));
/** K6: the data's own copy of a read replicate ("Replicate—Pay {E}{E}{E}." filed as a cast trigger or an alternative cost):
 * Game#cast copies the spell from rdKw (cards.js castOptions drops the copy). */
module.exports.replicateOwnRecord = (def, a) => !!a && /^\s*replicate\b/i.test(String(a.text || '')) && !!kw(def, 'replicate');
/** K6: an alternative-cost record that is only a K6 keyword's reminder or line on a card whose keyword is read (read/cost.js
 * alternative: the keyword's own part runs it): retrace's reminder ("You may cast this card from your graveyard by
 * discarding a land card in addition to paying its other costs."), "Fuse (…)", "Replicate—…". Returns the keyword or null. */
module.exports.k6AltKeyword = (a, def) => {
  const t = String((a && a.text) || '').trim();
  if (/^(?:retrace\s*\(?)?you may cast this card from your graveyard by discarding a land card in addition to paying its other costs\.?\)?$/i.test(t) && kw(def, 'retrace')) return 'retrace';
  if (module.exports.fuseOwnRecord(a) && kw(def, 'fuse')) return 'fuse';
  if (module.exports.replicateOwnRecord(def, a)) return 'replicate';
  return null;
};
// ---------------------------------------------------------------------------------------------------------------------
// K2 (11 Dec): the cast / graveyard keywords entwine (702.42), splice (702.47), overload (702.96), escape (702.138),
// disturb (702.146), dash (702.109), encore (702.141), embalm (702.128), blitz (702.152). Every wording decision is made
// here; cards.js, game.js, pilot.js and live/legal.js read the fields only.
//   rdKw[name] = { cost: '{2}{R}' (the mana part, '{0}' when none), parts: [parseOptCost parts], n: 1, line }
//   escape also: exileN (the "Exile N other cards from your graveyard" part, 702.138a)
//   splice also: onto: 'arcane' | 'instant or sorcery' (702.47a), words: the cost words (cards.js parseOptCost)
// A keyword the data lists for a card that only names it in sentences ("Dash costs you pay cost {2} less", "has encore {X}")
// and has no line of its own is { notPrinted: true }. Any other wording (a cost part parseOptCost does not read, X, two
// lines) is unread: the card keeps its old play, the lock gives it words:keyword:<name> and never counts it.
const K2_KW = ['entwine', 'splice', 'overload', 'escape', 'disturb', 'dash', 'encore', 'embalm', 'blitz'];
const K2_NUMW = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** "{2}{R}" or "{2}{B}{B}, Pay 2 life" -> { cost, parts } (parts read by cards.js parseOptCost); null when not read. */
function k2Cost(words, name) {
  const w = String(words || '').trim().replace(/\.$/, '').trim();
  if (!w) return null;
  const mana = manaWords(w);
  // (T326: an overload cost may hold X, "Overload {X}{X}{R}{R}" (Street Spasm): X as the spell's own, chosen as it is cast; 601.2f)
  if (mana) return /\{X\}/i.test(mana) && name !== 'overload' ? null : { cost: mana, parts: [] };
  const bits = w.split(/,\s*/), ms = bits.filter(s => /^(?:\{[^}]+\})+$/.test(s.trim())), rest = bits.filter(s => !/^(?:\{[^}]+\})+$/.test(s.trim()));
  if (ms.some(s => /\{X\}/i.test(s))) return null;
  let exileN = null, exileTypes = null;
  const other = [];
  for (const p of rest) {
    const m = name === 'escape' && /^exile (\w+) other cards? from your graveyard$/i.exec(p.trim());
    if (m && (K2_NUMW[m[1].toLowerCase()] || /^\d+$/.test(m[1])) && exileN == null) { exileN = K2_NUMW[m[1].toLowerCase()] || +m[1]; continue; }
    // e2 (Nethergoyf): "Exile any number of other cards from your graveyard with four or more card types among them" (Game#escapeTypesPick)
    const mt = name === 'escape' && /^exile any number of other cards from your graveyard with (\w+) or more card types among them$/i.exec(p.trim());
    if (mt && K2_NUMW[mt[1].toLowerCase()] && exileN == null) { exileN = 0; exileTypes = K2_NUMW[mt[1].toLowerCase()]; continue; }
    other.push(p.trim());
  }
  let parts = [];
  if (other.length) { const pc = require('../cards').parseOptCost(other.join(', ')); if (!pc || pc.mana.generic || pc.mana.pips.length) return null; parts = pc.parts; }
  if (name === 'escape' && exileN == null) return null;   // 702.138a: an escape cost always exiles other cards
  return Object.assign({ cost: ms.length ? ms.join('').toUpperCase() : '{0}', parts }, exileN != null ? { exileN } : {}, exileTypes ? { exileTypes } : {});
}
function k2Read(name) {
  return (def, lines) => {
    const head = name === 'splice' ? /^splice onto (arcane|instant or sorcery)(?:\s*[—–-]\s*|\s+)(.+)$/i : new RegExp('^' + name + '(?:\\s*[—–-]\\s*|\\s+(?=\\{))(.+)$', 'i');   // ("Dash costs you pay cost {2} less" is a sentence)
    const own = lines.filter(l => head.test(l.trim()));
    if (own.length > 1) return { unread: own.join(' / ') };
    if (own.length) {
      const l = own[0].trim(), m = head.exec(l), words = name === 'splice' ? m[2] : m[1];
      if (/\.\s+\S/.test(words.trim())) return { unread: l };   // the line goes on after its cost
      const c = k2Cost(words, name);
      if (!c) return { unread: l };
      return Object.assign({ param: null, restriction: null, n: 1, line: l.replace(/\.$/, '') }, c, { words: words.trim().replace(/\.$/, '') }, name === 'splice' ? { onto: m[1].toLowerCase() } : {});
    }
    const named = lines.filter(l => l.toLowerCase().includes(name));
    // a granted stub, or a card with no printed text (a test card): the data's parameter
    if (def.kwStub || !named.length) {
      const c = name === 'splice' ? null : k2Cost(def.keywords.get(name), name);
      return c ? Object.assign({ param: null, restriction: null, n: 1, line: name + ' ' + c.cost, words: String(def.keywords.get(name)).trim() }, c) : { unread: '(' + name + ' with no printed line and no readable cost)' };
    }
    // the card only names the keyword in sentences: not its own
    if (named.every(l => SENTENCE.test(l))) return { param: null, restriction: null, cost: null, parts: [], n: 0, notPrinted: true };
    return { unread: named[0] };
  };
}
/**
 * A disturb back face the card data does not carry whole, or that this engine would play wrongly: the card is never cast
 * with disturb (Game#audit names it). Sinner's Judgment ("…enchanted player loses the game" is missing from its effects),
 * Ghastly Mimicry (a token copy of enchanted creature), Spectral Binding (an Aura that weakens what it enchants: an
 * opponent's creature would be played as one that cannot attack or block).
 */
function disturbFaceUnread(back) {
  if (!back) return null;
  // (e2: a lose_game under a branch counts when read/lose_game.js reads it: Sinner's Judgment's "enchanted player loses the game")
  const loseIn = (rec, es) => (es || []).some(e => e && ((e.op === 'lose_game' && (() => { const rd = require('./lose_game').read(e, rec.a, back, !!e.condition); return !!rd && !rd.unread; })()) || loseIn(rec, e.sub)));
  for (const rec of back.triggers || []) if (/\bloses the game\b/i.test(rec.a.text || '') && !loseIn(rec, rec.a.effects)) return 'disturb face not read (never cast with disturb): "' + rec.a.text + '"';
  // (T191: unless the face's create_token is read as a copy of enchanted creature, read/create_token.js copy.of 'enchanted' with
  // an except it reads: Ghastly Mimicry, played on three seats in scripts/sim-part-t191-test.js)
  if (/token that'?s a copy of enchanted creature/i.test(back.faceText || back.text || '')) {
    const ctRead = e => { let rd = e.rd; if (!rd) try { rd = require('./create_token').read(e, rec0.a, back); } catch (_) { rd = null; } return !!rd && !rd.unread && rd.form === 'copy' && rd.copy && rd.copy.of === 'enchanted' && !(rd.copy.except && rd.copy.except.unread); };
    let rec0 = null; const copies = [];
    for (const rec of back.triggers || []) for (const e of rec.a.effects || []) if (e && e.op === 'create_token' && /copy of enchanted creature/i.test(String(e.text || '') + ' ' + String((e.token && e.token.abilities_text) || '') + ' ' + String(rec.a.text || ''))) { rec0 = rec; copies.push(ctRead(e)); }
    if (!copies.length || copies.includes(false)) return 'disturb face not read (never cast with disturb): a token copy of enchanted creature';
  }
  // (e3e415 Binding Geist: Spectral Binding is aimed as a harmful Aura is, at an opponent's creature: scripts/sim-part-trip3-test.js)
  return null;
}
module.exports.disturbFaceUnread = disturbFaceUnread;
// Overload (702.96a): "target" becomes "each" (game.js overloaded: target.object.all). Read only when every targeted
// effect of the spell is an effect type whose 'each' form the K2 table proves (scripts/fixtures/parts/keyword_overload.json);
// damage proven T3 (Mizzium Mortars, Electrickery: every opponent's); any other (tap, 'each player' discards, doubling,
// become-a-creature, token copies of each) is unread: words:keyword:overload, never verified.
const OVERLOAD_OK = new Set(['tap', 'discard', 'damage', 'bounce', 'destroy', 'exile', 'pump', 'grant_keyword', 'counter_spell', 'play_from_zone', 'copy_spell', 'put_counter', 'restriction', 'search_library', 'set_pt', 'change_type']);   // T247: set_pt / change_type shapes (game.js overloaded: scope 'each')
// T326 (March of Progress): a token copy of one target, read so (read/copy_permanent.js form 'token' multi 1): "each" makes one copy
// of each permanent that fits (effects.js copy_permanent multi with target.object.all)
function overloadCopyOk(e) { if (e.op !== 'copy_permanent') return false; try { const r = require('./copy_permanent').of(e, null, null); return !!(r && r.form === 'token' && r.multi === 1 && r.copy && r.copy.of === 'target'); } catch (_) { return false; } }
function overloadWhy(def) {
  const bad = [];
  const walk = es => { for (const e of es || []) { if (!e) continue; if (e.target && (e.target.n_targets || /\btarget\b/i.test(String(e.text || ''))) && (!(OVERLOAD_OK.has(e.op) || overloadCopyOk(e) || (e.op === 'copy_permanent' && (() => { try { const r = require('./copy_permanent').read(e, null, def); return !!r && !r.unread && r.copy && r.copy.of === 'target' && !r.copy.except; } catch (_) { return false; } })())) || ((DOUBLE_WORD.test(String(e.text || '')) || (e.rd && (e.rd.form === 'double' || e.rd.double))) && !(e.rd && e.rd.thisWay)))) bad.push(e.op + ': ' + String(e.text || '').slice(0, 80)); walk(e.sub); } };
  // T20: "then double the number of +1/+1 counters on each creature that had a +1/+1 counter put on it this way" (Fangs of
  // Kalonia): the doubling follows the counters the put made (put_counter rd.thisWay, ctx.counterPut), one target or each
  const thisWayDbl = a => (a.effects || []).some(x => x && x.op === 'put_counter' && x.rd && x.rd.form === 'double' && x.rd.thisWay) && (a.effects || []).filter(x => x && x.op === 'put_counter').length === 2;
  for (const r of def.statics || []) { walk(r.a && r.a.effects); if (r.a && DOUBLE_WORD.test(String(r.a.text || '').replace(/\([^)]*\)/g, '')) && !thisWayDbl(r.a)) bad.push('doubling: ' + String(r.a.text).slice(0, 80)); }
  return bad.length ? 'overload: the each form of ' + bad.join(' / ') + ' is not proven' : null;
}
module.exports.overloadWhy = overloadWhy;
// Splice (702.47a): the spliced text is the card's statics added to the host (Game#cast splicedDef). T175: a spliced "Add
// {R}{R}{R}." (Desperate Ritual) runs as the host's effect and adds the mana (sim-playtest-k3-test.js, sim-part-t175-test.js
// rows at three seats), so it is no longer held unread.
function spliceWhy(def) { return null; }
for (const k of K2_KW) { DONE.push(k); SPECIAL[k] = k2Read(k); if (k === 'splice') { const b1 = SPECIAL[k]; SPECIAL[k] = (def, lines) => { const r = b1(def, lines), why = !r.unread && !r.notPrinted && spliceWhy(def); return why ? { unread: why } : r; }; } if (k === 'overload') { const b0 = SPECIAL[k]; SPECIAL[k] = (def, lines) => { const r = b0(def, lines), why = !r.unread && !r.notPrinted && overloadWhy(def); return why ? { unread: why } : r; }; } if (k === 'disturb') { const base = SPECIAL[k]; SPECIAL[k] = (def, lines) => { const r = base(def, lines), why = !r.unread && !r.notPrinted && disturbFaceUnread(def.backDef); return why ? { unread: why } : r; }; } module.exports.KEEP_PLAY_KW.add(k); }
// c5c34c (20 Dec): the Transformers keywords. "More Than Meets the Eye {cost}" (702.162a: cast this card converted, its back
// face up, for that cost rather than its mana cost; Game#castable mode 'mtmte'): rd.cost, read as K2's costs are (mana only,
// one line). "Convert" (701.50a: transform, said of a converting card) on a transforming double-faced card: its sentences
// are read/transform_flip.js's ("convert: each face"). "Living metal" (702.161a: as long as it's your turn, this Vehicle is
// also a creature; Game#isCreature): plain, and only on a Vehicle.
DONE.push('more than meets the eye', 'convert', 'living metal');
SPECIAL['more than meets the eye'] = (def, lines) => {
  const r = k2Read('more than meets the eye')(def, [...new Set(lines)]);   // (the data repeats the line in faceText and text: Blitzwing)
  if (r.unread || r.notPrinted) return r;
  return def.layout === 'transform' && !def.isBack && def.backDef ? r : { unread: r.line + ' (not the front face of a transforming card)' };
};
SPECIAL.convert = (def) => (def.layout === 'transform' ? { param: null, restriction: null, cost: null, n: 1 } : { unread: 'convert on a card with no other face (' + (def.layout || 'normal') + ')' });
SPECIAL['living metal'] = (def, lines) => {
  const r = plain('living metal')(def, lines);
  if (r.unread) return r;
  return (def.subLc || []).includes('vehicle') && def.hasPT ? r : { unread: 'living metal on a permanent that is not a Vehicle with power and toughness' };
};
// Offering (702.48, c5): "[Quality] offering" (Patron of the Moon's Moonfolk, Blast-Furnace Hellkite's artifact): param, the
// quality in lower case (a creature type or a card type). Cast from hand any time you could cast an instant by sacrificing a
// permanent with it, the spell's total cost reduced by that permanent's mana cost, color included (live/legal.js altInfo 'offering')
DONE.push('offering');
SPECIAL.offering = (def, lines) => {
  const CT = require('../data/creature-types.json'), types = new Set((Array.isArray(CT) ? CT : Object.keys(CT)).map(t => String(t).toLowerCase()));
  const hits = [...new Set(lines)].map(l => /^([a-z][a-z' -]*?) offering$/i.exec(l.trim())).filter(Boolean);
  if (hits.length !== 1) return { unread: lines.find(l => /\boffering\b/i.test(l)) || '(no printed line)' };
  const q = hits[0][1].toLowerCase();
  return types.has(q) || q === 'artifact' ? { param: q, restriction: null, cost: null, n: 1 } : { unread: hits[0][0] };
};
module.exports.offeringOf = def => { const r = def && def.keywords && def.keywords.has && def.keywords.has('offering') ? kw(def, 'offering') : null; return r ? r.param : null; };
module.exports.livingMetal = def => !!(def && def.keywords && def.keywords.has && def.keywords.has('living metal') && kw(def, 'living metal'));
/** K2: the read cost of one of these keywords, { mana, parts, exileN?, onto? }, or null (absent, unread, or not the card's own). */
module.exports.k2Cost = function (def, name) { const r = kw(def, name); return r && !r.notPrinted && r.cost ? { mana: r.cost, parts: r.parts || [], exileN: r.exileN, exileTypes: r.exileTypes, onto: r.onto, words: r.words } : null; };
module.exports.K2_KW = K2_KW;
module.exports.actions = actions;   // K3
// ---------------------------------------------------------------------------------------------------------------------
// K5 group 2: skulk (702.118, plain; Table#canBlock reads kw()), unleash (702.98, plain; Game#_entered asks the controller,
// Table#canBlock reads kw()), afflict N (702.130, NUMBERED; Game#combatPhase reads rd.param), graft N (702.58, NUMBERED;
// cards.js: the enters-with counters and the move trigger), scavenge {cost} (702.97, mana; the data's graveyard ability is the
// keyword's), transmute {cost} (702.53, mana; transmuteRecords makes the hand ability).
//   transmute: { cost, mv: 'same' | N }   the reminder's search ("with the same mana value as this card" / "with mana value 0")
DONE.push('skulk', 'unleash', 'afflict', 'graft', 'scavenge', 'transmute');
NUMBERED.add('afflict'); NUMBERED.add('graft');
SPECIAL.scavenge = (def, lines) => kwCost(def, lines, 'scavenge');
const TRANSMUTE_MV = /\(\s*(?:\{[^}]+\})+,\s*discard this card: search your library for a card with (the same mana value as this card|mana value (\d+)), reveal it, put it into your hand, then shuffle\. transmute only as a sorcery\.\s*\)/i;
SPECIAL.transmute = (def, lines) => {
  const r = kwCost(def, lines, 'transmute');
  if (r.unread) return r;
  const m = TRANSMUTE_MV.exec(String(def.text || ''));
  if (!m) return def.kwStub ? Object.assign(r, { mv: 'same' }) : { unread: r.line || 'transmute (no reminder read)' };
  return Object.assign(r, { mv: m[2] != null ? +m[2] : 'same' });
};
/** The search sentence of a read transmute (read/search_library.js reads it). */
const transmuteSearch = r => 'search your library for a card with ' + (r.mv === 'same' ? 'the same mana value as this card' : 'mana value ' + r.mv) + ', reveal it, put it into your hand, then shuffle.';
/** One hand ability for a read transmute: "{cost}, Discard this card: search …. Activate only as a sorcery." */
function transmuteRecords(def) {
  const r = def && def.keywords && def.keywords.has('transmute') ? kw(def, 'transmute') : null;
  if (!r) return;
  def.handAbilities = (def.handAbilities || []).filter(rec => !/^transmute\b/i.test(String(rec.a.text || '').trim()));
  def.handAbilities.push({ a: { kind: 'activated', cost: { mana: r.cost, discard: 1 }, activation_limit: 'sorcery_only',
    effects: [{ op: 'search_library', n: { kind: 'fixed', value: 1 }, target: { who: 'you', object: { text: 'card' } }, zone_from: 'library', zone_to: 'hand', text: transmuteSearch(r) }],
    text: 'Transmute ' + r.cost }, idx: 'transmute', transmute: true });
}
/** Graft's own copies in the card data: the move trigger spelled out ("Whenever another creature enters, you may move …"). */
const graftCopy = t => /^(?:graft\b|whenever (?:another )?creature enters, you may move a \+1\/\+1 counter from this (?:creature|land|permanent) onto it)/i.test(String(t || '').trim());
module.exports.transmuteRecords = transmuteRecords;
module.exports.transmuteSearch = transmuteSearch;
module.exports.graftCopy = graftCopy;
// K5 group 3: jump-start (702.133, plain; Game#castable / pilot.js read kw()), tribute N (702.104, NUMBERED; Game#_entered:
// the controller names an opponent (pilot.chooseTributeOpp), who may put N +1/+1 counters on it (pilot.chooseTribute);
// obj.tributePaid answers read/branch.js's "if tribute wasn't paid").
DONE.push('jump-start', 'tribute');
NUMBERED.add('tribute');
/** The data's own copy of tribute (a replacement "an opponent of your choice may put N +1/+1 counters on it"). */
const tributeCopy = r => /^tribute \d+\b/i.test(String((r.a || r).text || '').trim()) || ((r.a || r).effects || []).some(e => e && e.condition && /^an opponent of your choice may put\b/i.test(String(e.condition.text || '')));
module.exports.tributeCopy = tributeCopy;

// ---------------------------------------------------------------------------------------------------------------------
// K6b: start your engines! (702.179) and max speed (702.178).
//   start your engines! { n }   a plain printed line; Game#_entered gives its controller speed 1 if they have none (702.179a)
//   max speed { recs }          each printed "Max speed — <ability>" line is one of the card's records: an activated or mana
//                               ability (Game#activatable / Game#sources refuse it while its controller's speed is below 4:
//                               keyword.maxSpeedOff), or a static / triggered / replacement ability whose data already
//                               carries the max-speed condition (filter.condition reads it: speed 4). A line with no record,
//                               or a static / trigger / replacement record without that condition, is unread.
SPECIAL['start your engines!'] = (def, lines) => {
  const n = lines.filter(l => /^start your engines!?$/i.test(l)).length;
  if (n) return { param: null, restriction: null, cost: null, n };
  if (def.kwStub || !lines.some(l => /start your engines/i.test(l))) return { param: null, restriction: null, cost: null, n: 1 };
  return { unread: lines.find(l => /start your engines/i.test(l)) };
};
const MS_COND = /\bmax speed\b/i;
SPECIAL['max speed'] = (def, lines) => {
  const raw = String((def.faceText || '') + '\n' + (def.text || '')).split('\n').map(l => l.replace(/\s*\([^)]*\)/g, '').trim()).filter(Boolean);
  const own = raw.filter(l => /^max speed\s*[—–-]/i.test(l));
  if (!own.length) {
    if (def.kwStub || !lines.some(l => /max speed/i.test(l))) return { param: null, restriction: null, cost: null, n: 1 };
    const named = lines.filter(l => /max speed/i.test(l));
    return named.every(l => SENTENCE.test(l)) ? { param: null, restriction: null, cost: null, n: 0, notPrinted: true } : { unread: named[0] };
  }
  const norm = s => String(s || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/\.$/, '');
  const body = s => norm(s).replace(/^max speed\s*[—–-]\s*/, '');
  const recs = [];
  // c5c34c (Tsagan, Raider Warlord: "Max speed — Tsagan has deathtouch. Other creatures you control have first strike."): one printed
  // line the data files as one record per sentence, each carrying the max speed condition: each sentence its own line here
  const own0 = own.slice(); own.length = 0;
  const findRec = s => ['activated', 'manaAbilities', 'gyAbilities', 'handAbilities', 'statics', 'triggers', 'replacements'].some(z => (def[z] || []).some(r => r && r.a && (norm(r.a.text) === norm(s) || body(r.a.text) === body(s))));
  for (const l of own0) { const parts = body(l).split(/(?<=\.)\s+(?=[a-z])/).map(x => x.replace(/\.$/, '')); if (!findRec(l) && parts.length > 1 && parts.every((p, i) => findRec(i ? p : 'max speed — ' + p))) parts.forEach((p, i) => own.push(i ? p : 'max speed — ' + p)); else own.push(l); }
  for (const l of own) {
    let hit = null;
    for (const z of ['activated', 'manaAbilities', 'gyAbilities', 'handAbilities', 'statics', 'triggers', 'replacements']) for (const r of def[z] || []) if (!hit && r && r.a && (norm(r.a.text) === norm(l) || body(r.a.text) === body(l))) hit = { r, z };
    if (!hit) return { unread: l };
    if (!['activated', 'manaAbilities', 'gyAbilities', 'handAbilities'].includes(hit.z)) {
      const a = hit.r.a, tc = a.trigger && a.trigger.condition, effs = (a.effects || []).filter(Boolean);
      const gated = (a.condition && MS_COND.test(a.condition.text || '')) || (tc && MS_COND.test(tc.text || '')) || (effs.length && effs.every(e => e.condition && MS_COND.test(e.condition.text || '')));
      if (!gated) return { unread: l };
    }
    recs.push(hit.r);
  }
  const r = { param: null, restriction: null, cost: null, n: recs.length };
  Object.defineProperty(r, 'recs', { value: recs, enumerable: false });
  return r;
};
for (const k of ['start your engines!', 'max speed']) if (!DONE.includes(k)) DONE.push(k);
/** K6b: is record `rec` of `def` a max speed ability (702.178a) whose controller `g` does not have max speed now? */
module.exports.maxSpeedOff = (g, def, rec) => {
  if (!def || !def.keywords || !def.keywords.has || !def.keywords.has('max speed')) return false;
  const r = kw(def, 'max speed');
  if (!r || !r.recs || !r.recs.some(x => x === rec || (x.idx != null && x.idx === rec.idx && x.a === rec.a))) return false;
  return (g.speed || 0) < 4;
};
// ---------------------------------------------------------------------------------------------------------------------
// K6b: sneak (702.190) and mayhem (702.191). "Sneak {cost}" / "Mayhem {cost}": the cost, read here (kwCost); a line with
// other words, a bare "Mayhem" (Oscorp Industries: a land played from the graveyard) is unread. Game#ninjutsuOptions casts a
// sneak card from rdKw; Game#castable mode 'mayhem' casts from the graveyard a card discarded this turn (obj.discardKey).
SPECIAL.sneak = (def, lines) => kwCost(def, lines, 'sneak');
// T326 (Oscorp Industries): a bare "Mayhem" on a land (702.191a: "You may play this card from your graveyard if you discarded it
// this turn"): no cost; Game#gyLands offers it as the land drop (Game#mayhemLandOk)
SPECIAL.mayhem = (def, lines) => { if (def && def.isLand) { const ls = kwItems(lines).filter(l => /^mayhem\b/i.test(l)); if (ls.length === 1 && /^mayhem\.?$/i.test(ls[0].replace(/\s*\([^)]*\)\s*$/, '').trim())) return { param: null, restriction: null, cost: null, parts: [], n: 1, land: true, line: ls[0] }; } return kwCost(def, lines, 'mayhem'); };
for (const k of ['sneak', 'mayhem']) if (!DONE.includes(k)) DONE.push(k);
{ const k6a = module.exports.k6AltKeyword;
  /** K6b: the data's "Sneak {…}" / "Mayhem {…}" alternative-cost record of a card whose keyword is read is the keyword's line. */
  module.exports.k6AltKeyword = (a, def) => { const t = String((a && a.text) || '').trim(), m = /^(sneak|mayhem)\b/i.exec(t);
    if (m && kw(def, m[1].toLowerCase())) return m[1].toLowerCase();
    // a record with no words, only the keyword's cost (Leonardo, Big Brother: {W}): that keyword's
    if (!t && a && a.cost && def && def.keywords && def.keywords.has) for (const k of ['sneak', 'mayhem']) { const r = def.keywords.has(k) && kw(def, k); if (r && r.cost && String(r.cost).toUpperCase().replace(/\s/g, '') === String(a.cost).toUpperCase().replace(/\s/g, '')) return k; }
    return k6a(a, def); }; }
// T145: a keyword's reminder text the data files as its own alternative-cost record, on a card whose keyword this reader
// reads (the keyword plays it): web-slinging (702.188a, same cost) and morph / megamorph / disguise (702.37c / 702.168a:
// face down for {3} as a 2/2 creature [with ward {2}]). Any other wording stays unread.
{ const k6b = module.exports.k6AltKeyword;
  const norm = s => String(s || '').toUpperCase().replace(/\s/g, '');
  module.exports.k6AltKeyword = (a, def) => { const t = String((a && a.text) || '').trim().replace(/\.$/, '');
    let m = /^you may cast this spell for ((?:\{[^}]+\})+) if you also return a tapped creature you control to its owner's hand$/i.exec(t);
    if (m) { const r = kw(def, 'web-slinging'); if (r && !r.unread && !r.notPrinted && norm(r.cost) === norm(m[1])) return 'web-slinging'; }
    m = /^you may cast this card face down (?:as a 2\/2 creature for \{3\}|for \{3\} as a 2\/2 creature)( with ward \{2\})?(?:\. turn it face up any time for its (morph|megamorph|disguise) cost)?$/i.exec(t);
    if (m && def) { const r = module.exports.faceUpKw(def); if (r && r.cost && (!m[2] || r.kind === m[2].toLowerCase()) && (!!m[1] === (r.kind === 'disguise'))) return r.kind; }
    return k6b(a, def); }; }
// K6b: mutate (702.140): "Mutate {cost}" read here (kwCost); Game#castable / #spellCost mode 'mutate' use it (unread: never
// cast that way); the target (pilot.chooseMutateHost) and over / under (pilot.chooseMutateOnTop) are the controller's.
SPECIAL.mutate = (def, lines) => { const r = kwCost(def, lines, 'mutate');
  // a card with no printed 'Mutate …' line (a test card): the data's mutate alternative cost, plain mana
  if (r.unread && !lines.some(l => /^mutate\b/i.test(l))) { const a = (def.alternative || []).find(x => x.name === 'mutate'); const m = a && manaWords(String(a.cost || '').trim()); if (m) return { param: null, restriction: null, cost: m, parts: [], n: 1 }; }
  return r; };
if (!DONE.includes('mutate')) DONE.push('mutate');
// K7 on K5's scavenge (kwCost): the card data's graveyard ability must be there with the printed cost (Boneyard Mycodrax has
// none: it did nothing), and a '*' power (Dodgy Jalopy, a characteristic-defining ability) is not counted from the graveyard.
{ const k5 = SPECIAL.scavenge;
  SPECIAL.scavenge = (def, lines) => {
    const r = k5(def, lines);
    if (!r || r.unread) return r;
    const ok = (def.abilities || []).some(a => a && /^scavenge\b/i.test(String(a.text || '').trim()) && a.cost && String(a.cost.mana || '').toUpperCase() === r.cost && (a.effects || []).some(e => e.op === 'put_counter'));
    if (!ok && (def.abilities || []).length) return { unread: r.line + ' (no graveyard ability in the card data)' };
    if (def.basePower !== undefined && typeof def.basePower !== 'number' && !(def.rdCda && def.rdCda.p)) return { unread: r.line + " (this card's power is not a printed number)" };   // (T326: a characteristic-defining power counts from the graveyard: Game#move lastPower)
    return r;
  }; }
