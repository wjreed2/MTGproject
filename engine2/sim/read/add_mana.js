'use strict';
// Reader for add_mana (P9; docs/30-playtest-vs-ai.md, "Card lock, parts"). Every wording decision about the mana an
// "Add …" effect makes is taken here, ONCE, as the card is loaded (cards.js castOptions → parse(def)), into plain fields on
// the effect (`e.rd`) and on the ability (`a.rdMana`). The mana code (game.js sources / manaEnv, effects.js OPS.add_mana,
// mana.js, pilot.js, rules.js grants) reads these fields and never the words.
//
// e.rd (one add_mana effect):
//   colours        what colours a unit can be:
//     'fixed'          spelled out ("{G}", "{U} or {B}", "{C}{C}", "B and G"): rd.once is the units of one repetition
//     'any'            any of the five colours                                        → 'WUBRG'
//     'identity'       any colour in your commander's colour identity                 → the deck's identity
//     'choose'         "Choose a color. Add … of that color": a colour chosen as the ability resolves (any of the five;
//                      every unit that one colour)
//     'chosen'         the colour chosen for this permanent as it entered (obj.chosenColor); rd.orFixed: "{W} or one mana
//                      of the chosen color" (Thriving lands)
//     'could_produce'  a colour (rd.what 'color') or type ('type': colourless too) that a land (rd.of: land / basic / gate)
//                      you (rd.whose 'you') or an opponent ('opp') controls could produce
//     'among'          one mana of any colour among rd.among {zone, legendary, types} (Mox Amber, Plaza of Heroes,
//                      The Grey Havens, Meteor Crater)
//     'each_among'     one mana of EACH colour among rd.among (Bloom Tender, Faeburrow Elder)
//     'imprinted'      any of the colours of the card(s) exiled with it (Chrome Mox, Pit of Offerings)
//     'own_colours'    any of this permanent's own colours (Katilda's grant)
//     'combo'          any combination of the colours in rd.once ("{U}, {B}, and/or {R} in any combination")
//     'type'           "any type that land produced" (a tapped-for-mana rider: Game#manaBonusFor reads bonus())
//     'double_pool'    "double the amount of each type of unspent mana you have" (T342, Doubling Cube): a copy of each pool unit
//     'unread'         none of the above: rd.unread holds the words; the mana code records a gap and makes nothing
//   once           fixed / combo: the units of one repetition (['B','B','B'], ['UB'] for "{U} or {B}")
//   oneColour      every unit is the same colour, chosen as the mana is made ("three mana of any ONE color"; 'choose')
//   different      "two mana of different colors"
//   n              the amount when the data's own n is missing and the words spell it ("three mana of any one color")
//   lasts          'combat': "this mana lasts until end of combat" / 'turn': "until end of turn, you don't lose this mana"
//   unread         the words nobody could read
//
// a.rdMana (an ability holding an add_mana): { only, onlyText, rider } — the spending restriction ("Spend this mana only to
// cast …") as fields (spend()), and whether a "when you spend this mana" rider rides on it (its condition is read by
// branch.js, W(72)/W(73)).

const ANY = 'WUBRG';
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C' };
const lc = s => String(s == null ? '' : s).toLowerCase();
const FIXED = /^(?:\s*\{[wubrgcs]\}\s*|\s*\b[wubrgc]\b\s*|\s*(?:,|or|and|and\/or|\/)\s*)+$/i;

// ── the colours ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Each entry: [pattern on "<mana field> <words>", builder → fields]. Order matters: the first that matches wins.
const KINDS = [
  // T342: "Double the amount of each type of unspent mana you have" (Doubling Cube; 701.10f): one more of each unit in the pool
  // (Game#sources reads the pool; the amount is the pool's, not a number)
  [/\bdouble the amount of each type of unspent mana you have\b/, () => ({ colours: 'double_pool' })],
  // T326 (Drain Power): "Target player activates a mana ability of each land they control. Then that player loses all unspent mana
  // and you add the mana lost this way": that player's lands tapped for mana, their whole pool moved to yours (effects.js)
  [/\bthen that player loses all unspent mana and you add the mana lost this way\b/, () => ({ colours: 'drain_lands' })],
  [/commander'?s?'? colou?r identity/, () => ({ colours: 'identity' })],
  [/either of the circled colou?rs/, () => ({ colours: 'circled' })],   // Cryptic Spires (Game#manaEnv: two of the deck's colours)
  [/exiled cards?'?s? colou?rs|colou?rs of the exiled card/, () => ({ colours: 'imprinted' })],
  [/any of this (?:creature|permanent|artifact)'?s colou?rs/, () => ({ colours: 'own_colours' })],
  [/for each colou?r among the exiled cards used to craft (?:this creature|it|~)/, () => ({ colours: 'each_among', among: { zone: 'crafted' } })],   // c5c34c (Sunbird Effigy): its craft materials (Game: obj.craftedWith)
  [/for each colou?r among (monocolou?red )?(permanents|creatures) you control/, m => ({ colours: 'each_among', among: { zone: 'battlefield', mono: !!m[1], types: m[2] === 'creatures' ? ['creature'] : null } })],
  [/any colou?r among legendary creatures and planeswalkers you control/, () => ({ colours: 'among', among: { zone: 'battlefield', legendary: true, types: ['creature', 'planeswalker'] } })],
  [/any colou?r among legendary permanents you control/, () => ({ colours: 'among', among: { zone: 'battlefield', legendary: true } })],
  [/any colou?r among legendary creature cards in your graveyard/, () => ({ colours: 'among', among: { zone: 'graveyard', legendary: true, types: ['creature'] } })],
  [/choose a colou?r of a permanent you control/, () => ({ colours: 'among', among: { zone: 'battlefield' } })],
  [/a colou?r of a card in your graveyard/, () => ({ colours: 'among', among: { zone: 'graveyard' } })],
  [/any (colou?r|type) that an? (basic land|land|gate) (you|an opponent) controls? could produce/, m => ({ colours: 'could_produce', what: m[1].startsWith('type') ? 'type' : 'color', of: m[2] === 'basic land' ? 'basic' : m[2], whose: m[3] === 'you' ? 'you' : 'opp' })],
  [/any type the sacrificed land could produce/, () => ({ colours: 'could_produce', what: 'type', of: 'sacrificed', whose: 'you' })],
  [/any type that land could produce/, () => ({ colours: 'could_produce', what: 'type', of: 'untapped', whose: 'opp' })],   // c5c34c (Benthic Explorers): the opponent's land the cost untapped (Game#manaEnv)   // e2 (Squandered Resources): the land the cost sacrificed (Game#manaEnv)
  [/\bthis (?:artifact|permanent)'s last noted type and amount of mana\b/, () => ({ colours: 'noted_all' })],   // e3 (Ice Cauldron): each unit it noted (Game#activate obj.notedUnits)
  [/\bthis (?:artifact|permanent)'s last noted type\b/, () => ({ colours: 'noted' })],   // T76: Jeweled Amulet (Game#activate notes obj.notedMana)
  [/\bany type that (?:land|permanent|creature|artifact token) produced\b/, () => ({ colours: 'type' })],
  [/enters(?: the battlefield)?, choose a colou?r[\s\S]*\bchosen colou?r\b/, () => ({ colours: 'chosen' })],             // chosen as it entered (Coldsteel Heart)
  [/\bchoose a colou?r\b/, () => ({ colours: 'choose', oneColour: true })],
  [/\{([wubrg])\} or (?:one mana of )?(?:the )?chosen colou?r/, m => ({ colours: 'chosen', orFixed: m[1].toUpperCase() })],
  [/\bchosen colou?r\b|colou?r of your choice from/, () => ({ colours: 'chosen' })],
  [/\bfor each colou?red mana symbol in the milled card'?s mana cost, add one mana of that colou?r\b/, () => ({ colours: 'milled_symbols' })],   // t326 (Charmed Pendant): effects.js add_mana, the card the cost milled (Game#activate obj.costMilled)
  [/\badd mana equal to enchanted permanent'?s mana cost\b/, () => ({ colours: 'host_cost', hostCost: true })],   // trip3 (Elemental Resonance): effects.js add_mana, the host's printed cost
  [/\bin any combination of its colou?rs\b/, () => ({ colours: 'looked_card' })],   // T326 (Omnath, Locus of All): the card the ability looked at (effects.js add_mana, ctx.last)
  [/((?:\{[wubrg]\},? (?:and\/or |or )?)+\{[wubrg]\}),? in any combination|in any combination of ((?:\{[wubrg]\},? ?(?:and\/or |or )?)+)/, m => ({ colours: 'combo', once: [((m[1] || m[2]).match(/\{([wubrg])\}/g) || []).map(x => x[1].toUpperCase()).join('')] })],
  [/\bany (?:one )?colou?rs?\b|any combination of colou?rs|\bdifferent colou?rs\b/, () => ({ colours: 'any' })],
];
/** The units of one repetition of a spelled-out mana field ("{B}{B}{B}", "{U} or {B}", "B and G"), or null. */
function fixedOnce(mana) {
  const s = String(mana == null ? '' : mana).trim();
  if (/^[WUBRGC](\s+and\s+[WUBRGC])+$/i.test(s)) return s.toUpperCase().match(/\b[WUBRGC]\b/g);
  // (P9c) "{B}{B}, {B}{G}, or {G}{G}" (Twilight Mire and the other filter lands): a choice among groups of k symbols that is
  // every mix of k of those colours: k units, each any of them. A choice among groups that is not every mix is not read.
  const groups = s.split(/\s*,\s*(?:or\s+)?|\s+or\s+/).map(x => (x.match(/\{([WUBRGC])\}/gi) || []).map(t => t[1].toUpperCase()));
  if (groups.length > 1 && groups.some(gr => gr.length > 1)) {
    const k = groups[0].length, cs = [...new Set([].concat(...groups))];
    // e3e415 (Adarkar Unicorn): "{U} or {C}{U}": groups of different sizes where one holds every other (as a multiset) is that one
    // (more mana of the same kinds is never worse: unspent mana just empties, 500.4); any other mix of sizes is not read
    if (!groups.every(gr => gr.length === k)) {
      const big = groups.slice().sort((x, y) => y.length - x.length)[0], has = (sup, sub) => { const r = sup.slice(); return sub.every(c => { const i = r.indexOf(c); if (i < 0) return false; r.splice(i, 1); return true; }); };
      return groups.every(gr => has(big, gr)) ? big : null;
    }
    const key = gr => gr.slice().sort().join(''), have = new Set(groups.map(key));
    const mixes = n => (n === 0 ? [[]] : [].concat(...cs.map((c, i) => mixes(n - 1).filter(m => !m.length || cs.indexOf(m[0]) >= i).map(m => [c].concat(m)))));
    const all = new Set(mixes(k).map(key));
    return all.size === have.size && [...all].every(x => have.has(x)) ? Array(k).fill(cs.join('')) : null;
  }
  const braced = (s.match(/\{([WUBRGCS])\}/gi) || []).map(t => t[1].toUpperCase());
  let letters = braced.length ? braced : (/^[WUBRGC]+$/i.test(s) ? s.toUpperCase().split('') : []);
  if (!letters.length && /^[WUBRGC](\s*(,|or|,\s*or)\s*[WUBRGC])+$/i.test(s)) letters = s.toUpperCase().match(/\b[WUBRGC]\b/g);
  if (!letters.length) return null;
  const norm = letters.map(l => (l === 'S' ? 'C' : l));
  // "{U}, {B}, or {R}" and "{U}/{B}/{R}" are a choice of one; "{C}{C}{C}" is all three.
  return /\bor\b|,|\}\s*\/\s*\{/i.test(s) ? [[...new Set(norm)].join('')] : norm;
}

/** Read one add_mana effect: the fields above (no caching; see kindOf). */
function read(e, words) {
  const m = lc(e && e.mana).trim(), w = lc(e && e.text) || lc(words);
  // the ability's words too, when the effect's own are only part of it ("Choose a color of a permanent you control. Add one mana of that color.")
  const s = m + ' ' + w + (words && lc(words) !== w ? ' ' + lc(words) : '');
  const rd = { colours: 'unread', once: null, oneColour: false, different: false, n: null, lasts: null, unread: null };
  // T326: "Mana of any type can be spent to cast spells this way." (Black Cat, Cunning Thief) filed as an add: the rider of the
  // ability's play permission (read/play_from_zone.js anyMana, from the ability's words); it adds nothing itself
  if (!m && /^mana of any type can be spent to cast (?:spells this way|those spells|them)\.?$/.test(w)) { rd.colours = 'by'; rd.by = 'play_from_zone'; return rd; }
  // T326 (Omnath, Locus of All): "If you would lose unspent mana, that mana becomes black instead." filed as an add: the
  // replacement's own (read/replacement.js mana_persists into; Game rules().manaInto), it adds nothing itself
  if (!m && /^that mana becomes (?:colorless|white|blue|black|red|green) instead\.?$/.test(w)) { rd.colours = 'by'; rd.by = 'replacement'; return rd; }
  // c5c34c (Pulse of Llanowar): "it produces mana of a color of your choice instead of any other type": the table lock's (read/restriction.js
  // land_mana basic; Game#sources), it adds nothing itself
  if (!m && /^it produces mana of a colou?r of your choice instead of any other type\.?$/.test(w)) { rd.colours = 'by'; rd.by = 'restriction'; return rd; }
  // e3e415 (Pale Moon): "Until end of turn, if a player taps a nonbasic land for mana, it produces colorless mana instead of any other type.":
  // the spell's turn-long replacement (read/replacement.js nonbasic_c_turn; Game#sources), it adds nothing itself
  if (!m && /^it produces colorless mana instead of any other type\.?$/.test(w.trim()) && /^until end of turn, if a player taps a nonbasic land for mana, it produces colorless mana instead of any other type\.?$/.test(lc(words).trim())) { rd.colours = 'by'; rd.by = 'replacement'; return rd; }
  if (!m && /^(?:(?:and )?[a-z]+ produce \{[wubrgc]\}(?:, )?)+ instead of any other type\.?$/.test(w)) { rd.colours = 'by'; rd.by = 'restriction'; return rd; }   // t326 (Reality Twist): the table lock's (read/restriction.js land_mana subMap)
  // e3e415 (Piracy): "Until end of turn, you may tap lands you don't control for mana. Spend this mana only to cast spells.": this turn
  // the other players' lands are its controller's sources too, for spells only (effects.js add_mana 'foreign_lands_turn', Game#sources)
  if (/^(?:until end of turn, )?you may tap lands you don'?t control for mana\.?$/.test(w.trim()) && /\buntil end of turn, you may tap lands you don'?t control for mana\. spend this mana only to cast spells\.?$/.test(lc(words).trim())) {
    rd.colours = 'foreign_lands_turn'; rd.n = 0; rd.only = 'spend this mana only to cast spells'; return rd; }
  // e3e415 (Deep Water): "Until end of turn, if you tap a land you control for mana, it produces {U} instead of any other type.": a
  // replacement of this turn's land mana of yours (effects.js add_mana 'land_turn', Game#sources landTypeTurn), no mana added now
  { const lm = /^it produces \{([wubrgc])\} instead of any other type\.?$/.exec(w.trim());
    if (lm && /^if you tap a land you control for mana$/.test(lc(e && e.condition && e.condition.text).trim().replace(/[.,]$/, '')) && /\buntil end of turn, if you tap a land you control for mana, it produces \{[wubrgc]\} instead of any other type\b/.test(lc(words))) { rd.colours = 'land_turn'; rd.unit = lm[1].toUpperCase(); rd.condRead = true; return rd; } }
  // c5c34c (Harvest Mage: "Until end of turn, if you tap a land for mana, it produces one mana of a color of your choice instead of any
  // other type and amount."): Deep Water's replacement, one mana of any colour (effects.js add_mana 'land_turn' amount, Game#sources)
  if (/^if you tap a land for mana, it produces one mana of a colou?r of your choice instead of any other type and amount\.?$/.test(w.trim()) && /\buntil end of turn, if you tap a land for mana, it produces one mana of a colou?r of your choice instead of any other type and amount\b/.test(lc(words))) { rd.colours = 'land_turn'; rd.unit = 'WUBRG'; rd.amount = true; return rd; }
  if (m && (FIXED.test(m) || /^[wubrgc]+$/.test(m)) && !/in any combination/.test(w)) { rd.colours = 'fixed'; rd.once = fixedOnce(e.mana); }
  else {
    let hit = null;
    // "…add three mana of that type instead" (Incubation Druid): parse() copies the add before it (its own words only)
    if (/^that type\b|\bmana of that type\b/.test(m + ' ' + w)) hit = { colours: 'same_as_before' };
    if (!hit) for (const [re, build] of KINDS) { const x = re.exec(s); if (x) { hit = build(x); break; } }
    if (!hit && m === 'any') hit = { colours: 'any' };
    // No mana field: the words may spell it ("{T}: Add {G}." with mana null)
    if (!hit && !m) { const am = /\badd ((?:\{[wubrgcs]\})+(?: or \{[wubrgcs]\})*)/.exec(w); if (am) hit = { colours: 'fixed', once: fixedOnce(am[1]) }; }
    if (hit) Object.assign(rd, hit);
  }
  if (rd.colours === 'any') {
    rd.oneColour = /\bany one colou?r\b/.test(s) && !/any combination/.test(s);
    rd.different = /\bdifferent colou?rs\b/.test(s);
  }
  // e3 (Cadaverous Bloom): "Add {B}{B} or {G}{G}": groups of k of one colour each, a choice among them: k units of the same colour,
  // that colour one of those (oneColour; effects.js)
  if (rd.colours === 'fixed' && !(rd.once && rd.once.length && rd.once[0])) {
    const gs = String((e && e.mana) || '').trim().split(/\s*,\s*(?:or\s+)?|\s+or\s+/).map(x => (x.match(/\{([WUBRGC])\}/gi) || []).map(t => t[1].toUpperCase()));
    if (gs.length > 1 && gs.every(gr => gr.length > 1 && gr.length === gs[0].length && gr.every(c => c === gr[0])) && new Set(gs.map(gr => gr[0])).size === gs.length) { rd.once = Array(gs[0].length).fill(gs.map(gr => gr[0]).join('')); rd.oneColour = true; }
  }
  if ((rd.colours === 'fixed' || rd.colours === 'combo') && !(rd.once && rd.once.length && rd.once[0])) rd.colours = 'unread';
  if (e && e.n == null) { const x = /\b(two|three|four|five|six|seven|eight|nine|ten) mana (?:of|in) any\b/.exec(s); if (x) rd.n = NUM[x[1]]; }
  // "At the beginning of your next main phase, add …" (Mana Drain): a delayed trigger made as the spell resolves.
  rd.delay = /^at the beginning of your next (?:precombat )?main phase\b/.test(lc(e && e.condition && e.condition.text).trim()) ? 'next_main' : null;
  if (rd.delay) rd.condRead = true;
  // e3 (Pygmy Hippo): "… and at the beginning of your next main phase this turn, you add …" in the effect's own words: the same delay (this turn's postcombat main)
  if (!rd.delay && !(e && e.condition) && /^(?:and )?at the beginning of your next main phase this turn, you add\b/.test(lc(e && e.text).trim())) rd.delay = 'next_main';
  // T5: the data filed the ability's spend restriction as the add's condition ("Spend this mana only to cast a creature spell.",
  // Mudflat Village): it is the ability's (ability() reads it from the ability's words; Game#sources does not ask it)
  if (e && e.condition && isSpendOnly(e.condition.text) && /^(?:spend this mana only|this mana can'?t be spent)\b[^.]*\.?$/i.test(String(e.condition.text).trim())) rd.condRead = true;   // (T5: the condition IS the delay; effects.js runList's next_main path runs it and never asks it)
  // T31: "Add one mana of that color unless any player pays {1}" (Rhystic Cave): a mana ability does not use the stack and
  // Game#sources never asks a payment of other players; the condition reads (read/branch.js any_pay) only where runList asks it
  // e3e415: the payment is asked as its mana ability is activated, just before the spell or ability it pays for (Game#rhysticFirst):
  // a player who pays leaves it tapped with no mana, and that cost is planned again without it
  { const rp = e && e.condition && /^unless any player pays (\{\d+\})\.?$/i.exec(String(e.condition.text || '').trim());
    if (rp && /^\{t\}: choose a colou?r\. add one mana of that colou?r unless any player pays \{\d+\}\./i.test(lc(words).trim())) { rd.rhystic = rp[1]; rd.condRead = true; }
    else if (e && e.condition && /^unless any player pays\b/i.test(String(e.condition.text || '').trim())) rd.unread = 'mana ability unless any player pays: ' + e.condition.text; }
  // T34: "A player of your choice adds {C}" (Victory Chimes), "Choose a player. That player adds …" (Valleymaker, Spectral
  // Searchlight): the controller chooses who gets the mana as the ability resolves (no target, 605.1a: still a mana ability).
  // Paying your own costs you choose yourself (Game#sources); tapped by hand (live/legal.js tapForMana) the person is asked.
  if (/(?:^|[.:] )(?:a player of your choice adds|choose a player\. that player adds)\b/.test(w)) rd.to = 'chosen';   // (set only when so: other readings unchanged)
  rd.instead = /\binstead\b/.test(w) && !/\bit produces\b/.test(w);              // "…add three mana of that type instead"
  if (/this mana lasts until end of combat/.test(w)) rd.lasts = 'combat';
  else if (/until end of turn, you don'?t lose this mana/.test(w)) rd.lasts = 'turn';
  // T326 (Zuko, Seeking Honor's firebending): the data's condition "until end of combat" only restates how long the mana lasts
  if (rd.lasts === 'combat' && e && e.condition && /^until end of combat\.?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  if (rd.colours === 'same_as_before') rd.unread = 'mana of that type (no add before it)';
  if (rd.colours === 'unread') rd.unread = (String((e && e.mana) || '') + ' ' + String((e && e.text) || words || '')).trim().slice(0, 160) || 'add_mana';
  return rd;
}

/** The kind for an effect, read once and kept on it. `words`: the ability's text, when the effect has none of its own. */
function kindOf(e, words) {
  if (!e) return 'unread';
  if (e.rd && e.rd.colours) return e.rd.colours;
  const rd = read(e, words);
  try { e.rd = Object.assign(e.rd || {}, rd); } catch (_) { return rd.colours; }      // a frozen record: read again next time
  return rd.colours;
}
/** The kind from a mana field and words alone (no effect object): the table test and rules.js grants. */
function colours(mana, words) { return read({ mana, text: words }, '').colours; }
const rdOf = (e, words) => { kindOf(e, words); return (e && e.rd && e.rd.colours) ? e.rd : read(e || {}, words); };
/** True when every unit this effect makes must be one colour ("three mana of any one color", "choose a color"). */
function oneColour(e, words) { return !!rdOf(e, words).oneColour; }
/** The unit an "any colour" effect makes ('WUBRG'), or null for every other kind. */
function anyUnit(e, words) { return kindOf(e, words) === 'any' ? ANY : null; }
/** twin (Open the Omenpaths): "Add two mana of any one color and two mana of any other color": how many of the other colour (0: none). */
function andOther(e) { const m = /^(?:one|two|three|four) mana of any one color and (one|two|three|four) mana of any other color\.?$/.exec(lc(e && e.mana).trim()); return m ? { one: 1, two: 2, three: 3, four: 4 }[m[1]] : 0; }
/** The amount to make when the data gives none: the number the words spell, else 1. */
function count(e, words) { return rdOf(e, words).n || 1; }

/**
 * The units an effect makes, `n` repetitions, given what the game knows (`env`, Game#manaEnv): { identity, chosen (the
 * permanent's chosen colour), imprinted (colours of its exiled cards), own (its own colours), among (colours among the
 * objects rd.among names), could (colours / types a land could produce) }. Null = unread. [] = nothing to make now.
 * No words are read here: only rd.
 */
function units(rd, n, env) {
  env = env || {};
  const k = Math.max(0, Math.floor(n == null ? 1 : n));
  const id = env.identity && env.identity.length ? env.identity : 'C';
  const set = cs => [...new Set(String(cs || '').split('').filter(c => /[WUBRGC]/.test(c)))].join('');
  let once;
  switch (rd && rd.colours) {
    case 'fixed': case 'combo': once = rd.once; break;
    case 'any': once = rd.different ? [ANY, ANY] : [ANY]; break;
    case 'identity': once = [id]; break;
    case 'choose': once = [ANY]; break;
    case 'chosen': { const c = env.chosen || ''; const u = set((rd.orFixed || '') + c); if (!u) return []; once = [u]; break; }
    case 'circled': { const u = set(String(env.circled || '').replace(/C/g, '')); if (!u) return []; once = [u]; break; }
    case 'noted': { const u = set(env.noted); if (!u) return []; once = [u]; break; }   // T76
    case 'noted_all': return (env.notedAll || []).filter(c => /^[WUBRGC]$/.test(c));   // e3 (Ice Cauldron): the units noted, one each (the data's n is that amount)
    case 'imprinted': { const u = set(env.imprinted); if (!u) return []; once = [u]; break; }
    case 'own_colours': { const u = set(String(env.own || '').replace(/C/g, '')); if (!u) return []; once = [u]; break; }
    case 'among': { const u = set(String(env.among || '').replace(/C/g, '')); if (!u) return []; once = [u]; break; }
    case 'each_among': return set(String(env.among || '').replace(/C/g, '')).split('').filter(Boolean);     // one of each colour (the data's n counts the colours too)
    case 'could_produce': { const u = set(rd.what === 'type' ? env.could : String(env.could || '').replace(/C/g, '')); if (!u) return []; once = [u]; break; }
    default: return null;
  }
  // Some IR writes "{B}{R}" with n = 2, counting the symbols rather than repeats: that is one {B}{R}.
  const reps = once.length > 1 && k === once.length ? 1 : k;
  const out = [];
  for (let i = 0; i < reps; i++) out.push(...once);
  return out;
}

/**
 * The string form (mana.js parseProduced): a mana field alone ("{G}", "any color", "two mana of different colors", "").
 * For callers that only have a string (rules.js grants, the pilot's estimates). Not fixed → one unit of `anyUnit` (else
 * the identity) per repetition, two for "different colors". Null when it can't be read.
 */
function produced(mana, n, identity, anyUnitArg) {
  const rd = read({ mana }, '');
  if (rd.colours === 'fixed') return units(rd, n, { identity });
  if (String(mana == null ? '' : mana).trim() && rd.colours === 'unread') return null;
  const u = anyUnitArg || (identity && identity.length ? identity : 'C');
  return units({ colours: 'fixed', once: rd.different ? [u, u] : [u] }, n, { identity });
}
/** Mana units per repetition of an effect, for estimates (pilot): 1 for a choice of colours. */
function perRep(e, words) { const rd = rdOf(e, words); return rd.colours === 'fixed' ? (rd.once || []).length || 1 : rd.different ? 2 : 1; }
/** Is it a choice of colours rather than spelled-out symbols (pilot / combo estimates)? */
function anyish(e, words) { const k = kindOf(e, words); return k !== 'fixed' && k !== 'unread'; }

// ── spending restrictions ("Spend this mana only to cast …") ────────────────────────────────────────────────────────────
const CARD_TYPES = ['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'land', 'battle', 'kindred', 'tribal'];
const COLOUR_WORDS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
let _SUBT = null; const SUBTYPES = () => _SUBT || (_SUBT = new Set(require('../subtypes.json')));   // D2 (DET)
const sing = w => w.replace(/ies$/, 'y').replace(/(?<=[^s])s$/, '');
/**
 * One noun phrase naming spells or sources ("colorless Eldrazi spells", "a creature spell of the chosen type", "instant and
 * sorcery spells", "artifacts", "an ability of an artifact source") → { any, types, notTypes, subs, colorless, multi, mono,
 * legendary, chosen, mvMin, orX, ofColour } or null when a word is not understood.
 */
function nounOf(phrase) {
  let t = phrase.trim().replace(/^(?:an?|the)\s+/, '');
  const f = { any: false, types: [], notTypes: [], subs: [], colorless: false, multi: false, mono: false, legendary: false, chosen: false, mvMin: null, orX: false, ofColour: false };
  let m;
  if ((m = /\s+with mana value (\d+) or greater(?: or (?:creature )?spells with \{x\} in their mana costs?)?$/.exec(t))) { f.mvMin = +m[1]; f.orX = /\{x\}/.test(m[0]); t = t.slice(0, m.index); }
  if ((m = /\s+from (your graveyard|a graveyard|exile|anywhere other than your hand)$/.exec(t))) { f.from = /graveyard/.test(m[1]) ? 'graveyard' : m[1] === 'exile' ? 'exile' : 'not_hand'; t = t.slice(0, m.index); }
  // T241: "a spell that has freerunning" (Brotherhood Headquarters): the keyword, as "with flash"; "a spell that's one or more
  // colors without {X} in its mana cost" (Titans' Nest): coloured (105.2) and no {X} in its cost
  if ((m = /\s+that (?:has|have) (freerunning|flash|flying|devoid|foretell)$/.exec(t))) { f.kw = m[1]; t = t.slice(0, m.index); }   // (T342: "spells that have foretell", Niko Defies Destiny)
  // T342: "creature spells with no abilities" (Jasmine Boreal of the Seven: no abilities at all, keywords included, 113.1),
  // "spells with exactly three colors" (Meeting of the Five: 105.2)
  if ((m = /\s+with no abilities$/.exec(t))) { f.noAbil = true; t = t.slice(0, m.index); }
  if ((m = /\s+with exactly (two|three|four|five) colou?rs$/.exec(t))) { f.nColours = NUM[m[1]]; t = t.slice(0, m.index); }
  if ((m = /\s+that(?:'s| is) one or more colou?rs without \{x\} in its mana cost$/.exec(t))) { f.colored = true; f.noX = true; t = t.slice(0, m.index); }
  if ((m = /\s+with (devoid|flash|flying|flashback)$/.exec(t))) { f.kw = m[1]; t = t.slice(0, m.index); }   // (T342: "spells with flashback from a graveyard", Altar of the Lost)
  if (/^your commanders?$/.test(t)) { f.commander = true; f.any = true; return f; }   // T342: "cast your commander" (Queen's Diamond; 903.3: a commander you own)
  if ((m = /\s+you don'?t own$/.exec(t))) { f.notOwn = true; t = t.slice(0, m.index); }
  if ((m = /\s+of the chosen type$/.exec(t))) { f.chosen = true; t = t.slice(0, m.index); }
  if ((m = /\s+of that colou?r$/.exec(t))) { f.ofColour = true; t = t.slice(0, m.index); }
  if ((m = /^kicked\s+/.exec(t))) { f.kicked = true; t = t.slice(m[0].length); }   // T157: "kicked spells" (Game spendOnly: the plan's kick count)
  f.join = /,|\b(?:and|or|and\/or)\b/.test(t) ? 'or' : 'and';                 // "instant and sorcery spells": either; "elf creature spell": both
  const words = t.replace(/,/g, ' ').split(/\s+/).filter(w => w && !/^(?:and|or|and\/or)$/.test(w));
  if (!words.length) return null;
  const head = words.pop();
  if (!/^(?:spells?|sources?|permanents?|artifacts?|creatures?|eldrazi|dragons?|[a-z]+s?)$/.test(head)) return null;
  const h = sing(head);
  if (h === 'spell' || h === 'source' || h === 'permanent') { if (!words.length) f.any = true; }
  else words.push(head);                                                        // "abilities of artifacts / Dragons / colorless Eldrazi"
  for (const w0 of words) {
    const w = sing(w0);
    if (w === 'colorless') f.colorless = true;
    else if (w === 'multicolored') f.multi = true;
    else if (w === 'monocolored') f.mono = true;
    else if (w === 'legendary') f.legendary = true;
    else if (CARD_TYPES.includes(w)) f.types.push(w === 'tribal' ? 'kindred' : w);
    else if (/^non/.test(w) && CARD_TYPES.includes(w.slice(3))) f.notTypes.push(w.slice(3));
    // D2 (DET): "outlaw" is a batch of subtypes (Assassin, Mercenary, Pirate, Rogue, Warlock: Discreet Retreat); a word that is
    // no subtype at all is not understood (null: the restriction is unread, the lock gives words:add_mana), never a subtype nothing has.
    else if (w === 'outlaw') f.subs.push('assassin', 'mercenary', 'pirate', 'rogue', 'warlock');
    else if (/^[a-z][a-z'-]+$/.test(w) && !SUBTYPES().has(w) && !/^(?:with|from|that|has|have|no|exactly|three|colors|kicked|anywhere|other|than|your|hand|graveyard|exile|last|card|exiled|this|devoid|flashback|freerunning|cost|costs|contain|abilities|ability|equip|door|face|up|turn|unlock|pay|mana|on|you|don't|own|one|more|without|its|in|their|face-down)$/.test(w)) return null;
    else if (/^[a-z][a-z'-]+$/.test(w) && !/^(?:with|from|that|has|have|no|exactly|three|colors|kicked|anywhere|other|than|your|hand|graveyard|exile|last|card|exiled|this|devoid|flashback|freerunning|cost|costs|contain|abilities|ability|equip|door|face|up|turn|unlock|pay|mana|on|you|don't|own|one|more|without|its|in|their|face-down)$/.test(w)) f.subs.push(w);
    else return null;
  }
  return f;
}
/**
 * The restriction as fields: { cast: [noun …] (spells it may pay for), ability: [noun …] (sources whose abilities it may pay
 * for; any: every ability), unread: the part not understood, or false }. An unread part is a gap (Game#sources records it)
 * and pays for nothing; the parts read still pay.
 */
function spend(text) {
  let t = lc(text).replace(/\.$/, '').trim();
  const sp = { cast: [], ability: [], unread: false };   // (T157: also faceUp [{ kinds }] and unlock, for those special actions)
  let m;
  if ((m = /^this mana can'?t be spent to cast (?:an? )?(non[a-z]+) spells?$/.exec(t))) { const n = nounOf(m[1].slice(3) + ' spells'); if (n) sp.cast.push(n); else sp.unread = t; return sp; }
  if (/^this mana can'?t be spent to cast spells$/.test(t)) { sp.ability.push({ any: true, types: [], subs: [], notTypes: [] }); return sp; }                    // Thran Turbine
  if (/^this mana can'?t be spent to cast spells from your hand$/.test(t)) { sp.cast.push(Object.assign(nounOf('spells'), { from: 'not_hand' })); sp.ability.push({ any: true, types: [], subs: [], notTypes: [] }); return sp; }
  // Rosheen, Nexos, Elementalist's Palette: spells with {X} in their cost, and (T8) abilities with {X} in their activation cost
  // (Game spendOnly: the ability's record is handed over with its source, { abilityOf, rec })
  if (/^spend this mana only on costs that contain \{x\}$/.test(t)) { sp.cast.push(Object.assign(nounOf('spells'), { xCost: true })); sp.ability.push({ xAbility: true, types: [], subs: [], notTypes: [] }); return sp; }
  if (!(m = /^spend this mana only (?:to )?(.+)$/.exec(t))) { sp.unread = t; return sp; }
  t = m[1].replace(/,? and (?:that spell|it) can'?t be countered$/, '');           // the rider (Cavern of Souls): read with the ability (grant)
  // alternatives: "cast X spells or activate abilities of Y", "cast X, Y, or Z spells"
  const parts = t.split(/,? (?:or|and) (?:to )?(?=activate |cast |pay |turn |unlock |foretell |gain )|, (?=activate |cast |pay |turn |unlock |foretell |gain )/);
  for (const p0 of parts) {
    const p = p0.trim().replace(/^to /, '');
    if (/^turn (?:an? )?(?:permanents?|creatures?) face up$/.test(p)) (sp.faceUp = sp.faceUp || []).push({ kinds: null });   // T157: any face-down permanent (Game#faceUpOptions)
    else if (/^pay a mana cost to turn a manifested creature face up$/.test(p)) (sp.faceUp = sp.faceUp || []).push({ kinds: ['manifest'] });
    else if (/^pay (?:an? )?morph costs?$/.test(p)) (sp.faceUp = sp.faceUp || []).push({ kinds: ['morph', 'megamorph'] });   // (702.37b: a megamorph cost is a morph cost)
    else if (/^unlock (?:(?:a|that) door|doors)$/.test(p)) sp.unlock = true;                       // T157: Game#unlockOptions
    // T342: foretelling is a special action (702.143a: Game#castable 'foretell_exile', spendOn obj.planMode), not a cast
    else if (/^foretell (?:cards|a card(?: from your hand)?)$/.test(p)) sp.foretell = true;
    // T342: "pay a disturb cost" (Unblinking Observer): the spell cast with disturb (702.146a, Game#castable 'disturb')
    else if (/^pay (?:a|its) disturb cost$/.test(p)) sp.cast.push(Object.assign(nounOf('spells'), { disturb: true }));
    // T342: "pay cumulative upkeep costs" (Adarkar Unicorn): the upkeep payment (702.24a; cards.js payOrSacrifice spendOn upkeepOf)
    else if (/^pay cumulative upkeep costs?$/.test(p)) sp.upkeep = 'cumulative';
    // T342: "pay a cost that contains {C}" (Cultivator Drone): a spell whose mana cost or an ability whose activation cost has {C}
    else if (/^pay a cost that contains \{c\}$/.test(p)) { sp.cast.push(Object.assign(nounOf('spells'), { cCost: true })); sp.ability.push({ cCost: true, types: [], subs: [], notTypes: [] }); }
    // T342: "activate power-up abilities" (Quinjet Technician): read/activated.js rd.powerup
    else if (/^activate power-up abilities$/.test(p)) sp.ability.push({ powerup: true, types: [], subs: [], notTypes: [] });
    else if ((m = /^cast (.+?)$/.exec(p))) {
      const alts = m[1].split(/,? or (?=an? |[a-z]+ spells?$)/);                // "a dragon spell or an omen spell"
      for (const a of alts) { if (/^the last card exiled with (?:this artifact|this permanent|~)$/.test(a.trim())) { sp.cast.push(Object.assign(nounOf('spells'), { lastExiledWith: true })); continue; }   // e3 (Ice Cauldron): Game spendOnly
        if (/^(?:an? )?face-down (?:creature )?spells?$/.test(a.trim())) { sp.cast.push(Object.assign(nounOf('spells'), { faceDown: true })); continue; }   // T157: cast face down (Game#castable 'facedown': planFaceDown)
        const n = nounOf(a.replace(/\bspells?\b(?= |$)/, 'spells').trim()); if (n) sp.cast.push(n); else sp.unread = (sp.unread ? sp.unread + '; ' : '') + 'cast ' + a; }
    } else if (/^gain a class level$/.test(p)) {
      sp.ability.push({ levelUp: true, types: [], subs: [], notTypes: [] });           // T282: a Class's level-up ability (716.2a; Sorcerer Class)
    } else if (/^activate (?:an? )?equip abilit(?:y|ies)$/.test(p)) {
      sp.ability.push({ equip: true, types: [], subs: [], notTypes: [] });             // T8: Freya Crescent (an equip ability, 702.6)
    } else if ((m = /^activate (?:an? )?abilit(?:y|ies)(?: of (.+))?$/.exec(p))) {
      if (!m[1]) sp.ability.push({ any: true, types: [], subs: [], notTypes: [] });
      else { const n = nounOf(m[1]); if (n) sp.ability.push(n); else sp.unread = (sp.unread ? sp.unread + '; ' : '') + p; }
    } else sp.unread = (sp.unread ? sp.unread + '; ' : '') + p;
  }
  if (!sp.cast.length && !sp.ability.length && !(sp.faceUp || []).length && !sp.unlock && !sp.foretell && !sp.upkeep && !sp.unread) sp.unread = t;
  return sp;
}
/** Is this sentence a spending restriction on the mana? */
const isSpendOnly = text => /spend this mana only|this mana can'?t be spent/i.test(String(text || ''));
/** The restriction sentence inside a longer text, or null. */
const spendSentence = text => { const m = /(spend this mana only[^.]*|this mana can'?t be spent[^.]*)/i.exec(String(text || '')); return m ? m[1] : null; };

// ── tapped-for-mana riders (Utopia Sprawl, Mirari's Wake, Mana Flare, Mana Reflection) ─────────────────────────────────
/**
 * A "tapped for mana → add mana" trigger as a rule: { attached, sub, basic, permanent, whose: you|opp|any, kind:
 * same|chosen|any|fixed, units, n, ofChosen, freeze, anyColour, sameName }. Null when it is not read (the trigger then
 * stays an ordinary trigger, flagged by Game#audit).
 */
// T14 (11 Dec): the head of a mana-adding "tapped for mana" trigger, read strictly (a qualifier the old reading dropped made
// Kinnan's "nonland permanent" add to LANDS, Regal Behemoth add without the monarch, Roxanne add for any land): every head
// this does not read leaves the trigger unread (Game#audit records the gap; the lock gives words:trigger:tapped_for_mana).
//   what   'land' | 'nonland' (a nonland permanent) | 'permanent' | 'creature' | 'artifact_token'
//   sub    a basic land type;  basic, snow: the land's supertype;  attached: the permanent this Aura enchants
//   whose  'you' | 'opp' | 'any' (who taps it / controls it);  monarch: only while this card's controller is the monarch
//   forC   "for {C}" (Forsaken Monument): only a tap that made colorless mana;  ofChosen / landAbility / sameName as before
const BASIC_SUB = '(?:forest|plains|island|swamp|mountain)';
function bonusHead(t) {
  // e2 (Keeper of Progenitus): "Whenever a player taps a Mountain, Forest, or Plains for mana": any of those basic land types
  { const lm = new RegExp('^whenever (you|a player|an opponent) taps? an? (' + BASIC_SUB + '(?:, ' + BASIC_SUB + ')*,? or ' + BASIC_SUB + ') for mana,').exec(lc(t).trim());
    if (lm) return { whose: lm[1] === 'you' ? 'you' : lm[1] === 'an opponent' ? 'opp' : 'any', what: 'land', subs: lm[2].split(/,? or |, /).map(x => x.trim()) }; }
  const h = lc(t).trim().split(/,\s*/)[0].replace(/^whenever /, '');
  const nounOf = (w, out) => {
    let m;
    if (/^(?:a |an )?land$/.test(w)) return Object.assign(out, { what: 'land' });
    if (/^(?:a |an )?land creature$/.test(w)) return Object.assign(out, { what: 'land', creature: true });   // b85 (Autumn Willow, Harmony)
    if ((m = /^(?:a |an )?(basic|snow) land$/.exec(w))) return Object.assign(out, { what: 'land', [m[1]]: true });
    if ((m = new RegExp('^(?:a |an )?(' + BASIC_SUB + ')$').exec(w))) return Object.assign(out, { what: 'land', sub: m[1] });
    if (/^(?:a )?permanent$/.test(w)) return Object.assign(out, { what: 'permanent' });
    if (/^(?:a )?nonland permanent$/.test(w)) return Object.assign(out, { what: 'nonland' });
    if (/^(?:a )?creature$/.test(w)) return Object.assign(out, { what: 'creature' });
    // T326: "an artifact token" (Roxanne): a Treasure tapped and sacrificed for its mana is tapped for mana (Game#sources sacSelf)
    if (/^(?:an? )?artifact token$/.test(w)) return Object.assign(out, { what: 'artifact_token' });
    return null;
  };
  let m;
  if ((m = /^(you|a player|an opponent) taps? (.+?) for (mana|\{c\})( while you're the monarch)?$/.exec(h))) {
    const out = { whose: m[1] === 'you' ? 'you' : m[1] === 'an opponent' ? 'opp' : 'any' };
    if (m[3] !== 'mana') out.forC = true;
    if (m[4]) out.monarch = true;
    return nounOf(m[2], out);
  }
  if ((m = new RegExp('^enchanted (land|' + BASIC_SUB + ') is tapped for mana$').exec(h))) return Object.assign({ whose: 'any', what: 'land', attached: true }, m[1] !== 'land' ? { sub: m[1] } : {});
  if ((m = new RegExp('^(an? (?:basic |snow )?land|an? ' + BASIC_SUB + ')( you control)? is tapped for mana( of the chosen colou?r)?$').exec(h))) {
    const out = nounOf(m[1], { whose: m[2] ? 'you' : 'any' }); if (!out) return null;
    if (m[3]) out.ofChosen = true;
    return out;
  }
  if (/^a land's ability causes you to add one or more mana of the chosen colou?r$/.test(h)) return { whose: 'you', what: 'land', ofChosen: true, landAbility: true };
  if (/^a land with the same name as the exiled card is tapped for mana$/.test(h)) return { whose: 'any', what: 'land', sameName: true };
  return null;
}
function bonus(def, a) {
  const t = a.text || '', sub = (a.trigger.subject || {});
  // c5c34c (Snowfall): "Whenever an Island is tapped for mana, its controller may add an additional {U}. If that Island is snow, its
  // controller may add an additional {U}{U} instead. Spend this mana only to pay cumulative upkeep costs.": mana only a cumulative
  // upkeep payment can use, so it is counted there (cards.js payOrSacrifice cuBonus), never in Game#sources (Game#manaBonusFor skips it)
  if (/^whenever an island is tapped for mana, its controller may add an additional \{u\}\. if that island is snow, its controller may add an additional \{u\}\{u\} instead\. spend this mana only to pay cumulative upkeep costs\.?$/i.test(t.trim()))
  { const mark = y => { if (y && typeof y === 'object') try { Object.defineProperty(y, 'rdBy', { value: 'add_mana', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } };
    for (const x of a.effects || []) if (x && x.op === 'branch') { mark(x); for (const y of [].concat(x.sub || [])) mark(y); }
    return { text: t, cuOnly: true, sub: 'island', whose: 'any', kind: 'fixed', units: ['U'], snowUnits: ['U', 'U'], n: 1 }; }
  const hd = bonusHead(t);
  if (!hd) return null;
  const sp = { text: t, attached: /\benchanted (land|forest|plains|island|swamp|mountain)\b/i.test(t) || /^enchanted /i.test(sub.text || ''),
    sub: null, basic: /\bbasic land\b/i.test(t), permanent: /\btaps? a permanent\b|\bpermanent is tapped\b/i.test(t), whose: 'any', n: 1, units: null, kind: null,
    ofChosen: /(tapped for|add one or more) mana of the chosen colou?r/i.test(t), sameName: /same name as the exiled card/i.test(t) };
  const sm = !hd.subs && /\b(?:a|an|enchanted) (forest|plains|island|swamp|mountain)\b/i.exec(t);
  if (sm) sp.sub = lc(sm[1]);
  if (hd.subs) sp.subs = hd.subs;   // (e2: any of these, Game#manaBonusFor)
  if (/^whenever you tap\b|^whenever a land'?s ability causes you\b/i.test(t) || a.trigger.controller_scope === 'you' && !sp.attached) sp.whose = 'you';
  else if (/^whenever an opponent taps\b/i.test(t) || a.trigger.controller_scope === 'opponent') sp.whose = 'opp';
  // online b11 (Barbflare Gremlin: "Whenever a player taps a land for mana, if this creature is tapped, that player adds an additional one
  // mana of any type that land produced. Then that land deals 1 damage to that player."): only while its source is tapped (srcTapped),
  // and the land's damage to the player who tapped it (pain: Game#manaBonusFor, the tap's pain)
  const srcTapped = /^if (?:this creature|~) is tapped$/.test(lc((a.trigger.condition && a.trigger.condition.text) || '').trim().replace(/[.,]$/, ''));
  let pain = 0, painSelf = false;
  // twin / online mix23 (Overabundance: "… that player adds one mana of any type that land produced, and this enchantment deals 1 damage
  // to the player."): the same pain, dealt by this permanent itself (painSelf: Game#manaBonusFor painSrc)
  const selfPain = /, and (?:this (?:enchantment|artifact|creature)|~) deals (\d+) damage to (?:the|that) player\.?$/i.exec(t.trim());
  const effs = (a.effects || []).filter(x => { if (x && x.op === 'damage' && x.n && x.n.kind === 'fixed' && /^then that land deals \d+ damage to that player\.?$/i.test(String(x.text || '').trim())) { pain = +x.n.value; return false; }
    if (x && x.op === 'damage' && x.n && x.n.kind === 'fixed' && !x.text && selfPain && +selfPain[1] === +x.n.value) { pain = +x.n.value; painSelf = true; return false; } return true; });
  // Vorinclex's other half: "that land doesn't untap during its controller's next untap step".
  if (effs.length && effs.every(e => e.op !== 'add_mana') && /doesn'?t untap during its controller'?s next untap step/i.test(t)) { sp.freeze = true; return sp; }
  const e = effs.length === 1 && effs[0].op === 'add_mana' ? effs[0] : null;
  if (!e) return null;
  const m = String(e.mana || '') + ' ' + (e.text || '') + ' ' + t.replace(/^[^,]*,\s*/, '');
  const n = e.n && e.n.kind === 'fixed' ? +e.n.value : null;
  if (/any type that (?:land|permanent|artifact token|creature) produced/i.test(m)) { sp.kind = 'same'; sp.n = n || 1; }   // (T14: Kinnan's permanent, Roxanne's artifact token)
  else if (/(of )?the chosen colou?r|of that colou?r/i.test(m)) { sp.kind = 'chosen'; sp.n = n || 1; }
  else if (/any combination of colou?rs|any colou?r|\bany\b/i.test(m)) { sp.kind = 'any'; sp.anyColour = colours(e.mana, (e.text || '') + ' ' + t) === 'any'; sp.n = n || (/\btwo\b/i.test(m) ? 2 : 1); }
  else {
    // the pips may be in the mana field, as a bare letter, or only in the text: counted once, from the first that has them
    const pipsOf = x => (String(x || '').match(/\{([WUBRGC])\}/gi) || []).map(y => y[1].toUpperCase());
    const once = pipsOf(e.mana).length ? pipsOf(e.mana) : /^[WUBRGC]$/i.test(String(e.mana || '').trim()) ? [String(e.mana).trim().toUpperCase()] : pipsOf(e.text).length ? pipsOf(e.text) : pipsOf(t.replace(/^[^,]*,/, ''));
    if (!once.length) return null;
    sp.kind = 'fixed'; sp.units = once; sp.n = once.length;
  }
  if (sp.sameName && sp.kind !== 'same') return null;     // Extraplanar Lens: "one mana of any type that land produced", for the imprinted land's name
  // T14: the head's own reading wins over the loose one above (bonusHead)
  Object.assign(sp, { what: hd.what, attached: !!hd.attached, sub: hd.sub || null, basic: !!hd.basic, snow: !!hd.snow, whose: hd.whose, monarch: !!hd.monarch, forC: !!hd.forC,
    ofChosen: !!hd.ofChosen || sp.ofChosen, sameName: !!hd.sameName, permanent: hd.what !== 'land' });
  if (hd.creature) sp.creature = true;
  if (sp.attached) sp.whose = 'any';
  if (srcTapped) sp.srcTapped = true;
  if (pain) sp.pain = pain;
  if (painSelf) sp.painSelf = true;
  return sp;
}
/** "If you tap a permanent for mana, it produces twice / three times as much of that mana instead": the factor (1 = none). */
function mult(def, what = 'permanent') {
  let k = 1;
  for (const m of String((def && def.text) || '').matchAll(/if you tap a (permanent|basic land) for mana, it produces (twice|three times) as much of that mana instead/gi)) if (m[1].toLowerCase() === what) k *= m[2].toLowerCase() === 'twice' ? 2 : 3;
  return k;
}
/** The same for "If you tap a basic land for mana, ..." (Virtue of Strength): only a basic land's mana is multiplied. */
const multBasic = def => mult(def, 'basic land');
/** The replacement sentence mult() reads (rules.js files it as read elsewhere). */
const isMultLine = text => /^if you tap a (?:permanent|basic land) for mana, it produces (twice|three times) as much of that mana instead\.?$/.test(lc(text).trim());
/** The printed "Whenever you tap a land for mana, add one mana of any type that land produced" line (rows whose data lost it). */
const isLandSameLine = line => /^whenever (you tap a land|a player taps a land) for mana, (that player )?adds? (one|an additional) mana of any type that land produced\.?$/i.test(String(line || '').trim());
/** Does a tapped-for-mana trigger's text say it adds mana (so one not read as a rider is a gap, not an ordinary trigger)? */
const addsMana = text => /\badds?\b[^.]*\bmana\b|\badd \{|\badds? (?:an additional |one additional )\{/i.test(String(text || '').replace(/^[^,]*,/, ''));   // (T14: "add an additional {C}", Forsaken Monument)

// ── mana that is not lost ──────────────────────────────────────────────────────────────────────────────────────────────
/**
 * "You don't lose unspent green mana as steps and phases end" / "If you would lose unspent mana, that mana becomes colorless
 * instead": { colors (null = every colour), into (the colour lost mana becomes instead, or null) } | null.
 */
function persists(text, kind) {
  const t = lc(text);
  if (!(kind === 'mana_persists' || /don'?t lose (this|unspent [a-z ]*)?\s*mana as steps and phases end|would lose unspent mana/.test(t))) return null;
  const into = /becomes? (colorless|white|blue|black|red|green)(?: instead)?/.exec(t);
  if (into) return { colors: null, into: COL[into[1]] };
  if (/converts?/.test(t)) return null;
  const m = /don'?t lose unspent ([a-z]+) mana/.exec(t) || /unspent ([a-z]+) mana/.exec(t);
  return { colors: m && COL[m[1]] && m[1] !== 'colorless' ? [COL[m[1]]] : null, into: null };
}

// ── abilities ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The ability-level reading of an ability holding an add_mana: { only, onlyText, rider }. */
function ability(a) {
  if (!a) return null;
  if (a.rdMana) return a.rdMana;
  const txt = String(a.text || '');
  const sentence = spendSentence(txt) || (a.effects || []).map(e => spendSentence(e && e.text)).find(Boolean) || a.rdSpendText || null;
  const effs = a.effects || [];
  // "Until end of turn, you don't lose this mana as steps and phases end" (Rousing Refrain, Sakura-Tribe Springcaller): THIS
  // mana is kept until the turn ends (a restriction beside the add, or the add's own words).
  const lasts = effs.some(e => e && e.op === 'add_mana' && e.rd && e.rd.lasts === 'turn') || effs.some(e => e && e.op === 'restriction' && e.restriction_kind === 'mana_persists' && (e.duration === 'eot' || /this mana/i.test(e.text || ''))) || /until end of turn, you don'?t lose this mana/i.test(txt) ? 'turn'
    : /this mana lasts until end of combat/i.test(txt) ? 'combat' : null;
  // "If that mana is spent on a creature spell, it gains haste" (Hall of the Bandit Lord): a branch on the mana's own spell.
  let grant = null;
  // (T23: "If that mana is spent on an instant or sorcery spell, that spell can't be countered", Boseiju, Who Shelters All: kw
  //  'uncounterable', Game#cast sets the spell's own obj.uncounterable; `on` may name two types)
  // (T25: a subtype too ("a Dragon creature spell", Carnelian Orb of Dragonkind): `sub`)
  for (const e of effs) if (e && e.op === 'branch' && e.condition && /^if that mana is spent on an? (?:([a-z]+) )?(creature|artifact|instant|sorcery|enchantment)(?: or (instant|sorcery))? spell$/i.test(String(e.condition.text || '').trim()) && (e.sub || []).length === 1
    && ((e.sub[0].op === 'grant_keyword' && ((e.sub[0].rd && e.sub[0].rd.kw) || e.sub[0].keyword)) || (e.sub[0].op === 'restriction' && /^(?:that spell|it) can'?t be countered\.?$/i.test(String(e.sub[0].text || '').trim())))) {
    const om = /spent on an? (?:([a-z]+) )?(creature|artifact|instant|sorcery|enchantment)(?: or ([a-z]+))? spell/i.exec(e.condition.text);
    grant = { on: om[2].toLowerCase(), on2: om[3] ? om[3].toLowerCase() : null, sub: om[1] ? om[1].toLowerCase() : null, kw: e.sub[0].op === 'restriction' ? 'uncounterable' : lc((e.sub[0].rd && e.sub[0].rd.kw) || e.sub[0].keyword), branch: e };
    try { Object.defineProperty(e, 'rdBy', { value: 'add_mana', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }   // K5: the branch is this rider (the lock passes it; Game#cast runs it)
  }
  // (T23) the same rider filed as the restriction itself under the condition (Boseiju, Who Shelters All)
  if (!grant) for (const e of effs) if (e && e.op === 'restriction' && e.condition && /^if that mana is spent on an? (creature|artifact|instant|sorcery|enchantment)(?: or (instant|sorcery))? spell$/i.test(String(e.condition.text || '').trim()) && /^(?:that spell|it) can'?t be countered\.?$/i.test(String(e.text || '').trim())) {
    const om = /spent on an? ([a-z]+)(?: or ([a-z]+))? spell/i.exec(e.condition.text);
    grant = { on: om[1].toLowerCase(), on2: om[2] ? om[2].toLowerCase() : null, kw: 'uncounterable', branch: e };
    try { Object.defineProperty(e, 'rdBy', { value: 'add_mana', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
  }
  // e2: the same rider filed as the grant itself under the condition: "+1: Add {R} or {G}. If that mana is spent on a creature spell,
  // it gains riot." (Domri, Chaos Bringer; Game#_entered: obj.manaKw before riot is asked)
  if (!grant) for (const e of effs) if (e && e.op === 'grant_keyword' && e.condition && /^if that mana is spent on an? (creature|artifact|instant|sorcery|enchantment) spell$/i.test(String(e.condition.text || '').trim()) && ((e.rd && e.rd.kw) || e.keyword) && /^(?:it|that spell|that creature)? ?gains? [a-z]+\.?$|^$/i.test(String(e.text || '').trim())) {
    const om = /spent on an? ([a-z]+) spell/i.exec(e.condition.text);
    grant = { on: om[1].toLowerCase(), on2: null, kw: lc((e.rd && e.rd.kw) || e.keyword), branch: e };
    try { Object.defineProperty(e, 'rdBy', { value: 'add_mana', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
  }
  // T183: "If you spend this mana to cast your commander, it enters with a number of additional +1/+1 counters on it equal to
  // the number of times it's been cast from the command zone this game" (Opal Palace): a rider on the mana's own spell, kw
  // 'cmd_counters' (Game#cast: your commander paid with this mana gets castCounters = its command-zone casts, this one included)
  if (!grant) for (const e of effs) if (e && e.op === 'branch' && e.condition && /^if you spend this mana to cast your commander$/i.test(String(e.condition.text || '').trim()) && (e.sub || []).length === 1 && e.sub[0].op === 'put_counter') {
    const cm = /^if you spend this mana to cast your commander, (?:it|that creature) enters with a number of additional (\+1\/\+1|[a-z]+) counters on it equal to the number of times it'?s been cast from the command zone this game\.?$/i.exec(String(e.text || '').trim());
    if (!cm) continue;
    grant = { commander: true, kw: 'cmd_counters', counter: cm[1].toLowerCase(), branch: e };
    try { Object.defineProperty(e, 'rdBy', { value: 'add_mana', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
  }
  // T241: "If that mana is spent on a multicolored creature spell, that creature enters with an additional +1/+1 counter on it"
  // (Guildmages' Forum; "If this mana is spent to cast a creature spell", Biophagus): a rider on the mana's own spell, kw
  // 'enter_counter' (Game#cast: one counter for each such unit spent on it; it enters with them, 614.1c, 122.6)
  if (!grant) for (const e of effs) if (e && e.op === 'branch' && e.condition && (e.sub || []).length === 1 && e.sub[0].op === 'put_counter') {
    // (t326 Animal Attendant: "a non-Human creature spell": notSub, the spell not of that subtype)
    const cm = /\bif (?:that|this) mana is spent (?:on|to cast) an? (multicolou?red |non-?([a-z]+) )?creature spell, (?:that creature|it) enters with an additional \+1\/\+1 counter on it\.?(?:$|\n)/i.exec(txt);
    if (!cm || !/^if (?:that|this) mana is spent (?:on|to cast) an? (?:multicolou?red |non-?[a-z]+ )?creature spell$/i.test(String(e.condition.text || '').trim())) continue;
    grant = Object.assign({ on: 'creature', multi: !!cm[1] && !cm[2], kw: 'enter_counter', counter: '+1/+1', branch: e }, cm[2] ? { notSub: cm[2].toLowerCase() } : {});
    try { Object.defineProperty(e, 'rdBy', { value: 'add_mana', configurable: true, enumerable: false, writable: true }); } catch (_) { /* frozen */ }
  }
  // T122: "Spend this mana only to cast a legendary spell, and that spell can't be countered" (Delighted Halfling, Cavern of Souls):
  // the rider goes with the mana (Game#cast: every spell it pays for; the restriction already says which spells may take it)
  if (!grant && sentence && /,? and (?:that spell|it) can'?t be countered\.?$/i.test(String(sentence).trim())) grant = { any: true, kw: 'uncounterable' };
  // T40: "This mana can't be spent to pay generic mana costs" (Jegantha, the Wellspring) limits what part of a cost it pays, not
  // which spell: rd.noGeneric (Game#sources marks each unit with NO_GENERIC; mana.js never spends such a unit on generic).
  const noGeneric = !!sentence && /^this mana can'?t be spent to pay generic mana costs\.?$/i.test(String(sentence).trim());
  const out = { only: sentence && !noGeneric ? spend(sentence) : null, onlyText: sentence, lasts, grant, rider: /\b(?:when(?:ever)?|if) you spend this mana\b|\b(?:that|this) mana is spent\b/i.test(txt) };
  if (noGeneric) out.noGeneric = true;
  { const rh = revealHand(txt); if (rh) out.revealHand = rh; }
  Object.assign(out, extras(a, out));
  try { a.rdMana = out; } catch (_) { /* frozen */ }
  return out;
}

// ── what else a mana ability does as it resolves (605.3) ────────────────────────────────────────────────────────────
// P9c. `branches`: "If you control an Urza's Mine and an Urza's Power-Plant, add {C}{C}{C} instead" (Urza's lands, River of
// Tears, Ilysian Caryatid, Leafkin Druid): [{ e, instead }], a branch whose effects are all adds, its condition read by
// read/branch.js (Game#sources asks filter.condition; true: its mana replaces (instead) or adds to what came before).
// `riders`: the other effects that happen as the mana is made (The Great Henge's "You gain 2 life", Twitching Doll's nest
// counter, the Eggs' draw, Grove of the Burnwillows' "Each opponent gains 1 life", depletion lands' "If there are no depletion
// counters on this land, sacrifice it"): run by Game#pay / legal.js tapForMana with the source as `src`. Only ops that do what
// their words say at once (RIDER_OPS) with no condition or an "If …" one branch.js reads. `unreadRider`: the words of an effect
// that is neither (a delayed "at the beginning of the next turn's upkeep", "when you next cast", "doesn't untap", a lose_life
// whose words say damage): Game#sources makes the mana and records a gap for it; the card lock keeps the card out of verified.
// (T40: 'roll_die', a plain roll with no target and no result table: Vexing Puzzlebox's "Roll a d20"; its "whenever you roll" is a trigger)
// (T67: 'remove_counter', "Add {U}. Remove a time counter from this land.", Temple of Cyclical Time: the counter it names, from the
// source itself; read/remove_counter.js reads it, a form it leaves unread records its own gap)
const RIDER_OPS = new Set(['gain_life', 'lose_life', 'put_counter', 'draw', 'mill', 'sacrifice_forced', 'roll_die', 'remove_counter']);
const DELAYED = /\b(?:at the beginning of the next|when you next|until (?:your next|end of)|next untap step|when you do\b)/i;
function plainRoll(e, a) {
  if (e.target || (e.sub || []).length || e.then || e.else) return false;
  let r = e.rd; if (!r) { try { r = require('./roll_die').read(e, a, null); } catch (_) { r = null; } }
  return !!r && !r.unread && r.form === 'roll' && !r.keep && !(r.table || []).length;
}
const FREEZE_SELF = /^this (?:land|artifact|creature|permanent) doesn'?t untap during (?:your|its controller'?s) next untap step\.?$/i;
// T76: "{T}: Reveal any number of artifact cards in your hand. Add {C}{C} for each card revealed this way." (Metalworker,
// Sacellum Godspeaker): { words, units: ['C','C'], types: [...], minPower }. Game#sources makes the mana for as many matching
// cards as are in the hand (revealing more than needed costs nothing: the planner spends only what it uses) and reveals them.
const REVEAL_HAND = /^\{T\}: reveal any number of ((artifact|creature|land|enchantment|instant|sorcery|legendary) cards?(?: with power (\d+) or greater)?) (?:in|from) your hand\. add ((?:\{[WUBRGC]\})+) for each card revealed this way\.?$/i;
// c5c34c (Rosheen, Roaring Prophet): "{T}: Reveal any number of cards with {X} in their mana cost in your hand. Add {C}{C} for each card
// revealed this way. Spend this mana only on costs that contain {X}.": type 'xcost' (the restriction is the ability's own sentence, a.rdMana.only)
const REVEAL_X = /^\{T\}: reveal any number of cards with \{x\} in their mana costs? (?:in|from) your hand\. add ((?:\{[WUBRGC]\})+) for each card revealed this way\.(?: spend this mana only on costs that contain \{x\}\.?)?$/i;
function revealHand(txt) {
  { const x = REVEAL_X.exec(String(txt || '').trim()); if (x) return { words: 'cards with {x} in their mana cost', type: 'xcost', minPower: null, units: x[1].match(/[WUBRGC]/g) }; }
  const m = REVEAL_HAND.exec(String(txt || '').trim());
  if (!m) return null;
  return { words: m[1].toLowerCase(), type: m[2].toLowerCase(), minPower: m[3] != null ? +m[3] : null, units: m[4].match(/[WUBRGC]/g) };
}
/** T76: the cards in `hand` (game objects) a revealHand reading counts. */
function revealHandCards(rh, hand) {
  return (hand || []).filter(o => { const d = o.def; if (!d) return false;
    if (o.planMode) return false;   // c5c34c (Rosheen): the card being cast is on the stack as its costs are paid (601.2a, 601.2g), not in the hand
    if (rh.type === 'xcost') return /\{x\}/i.test(String((d.cost && d.cost.raw) || ''));
    const typed = rh.type === 'legendary' ? !!(d.supertypes && d.supertypes.has('legendary')) : d.types.has(rh.type);
    return typed && (rh.minPower == null || (d.types.has('creature') && Number(d.basePower) >= rh.minPower)); });
}
/** T76: "Note the type of mana spent to pay this activation cost" (Jeweled Amulet): Game#activate keeps it as obj.notedMana. */
const NOTES_MANA = /\bnote the type (?:and amount )?of mana spent to pay this activation cost\b/i;   // (e3 Ice Cauldron: "type and amount", Game#activate obj.notedUnits)
function notesMana(text) { return NOTES_MANA.test(String(text || '')); }
// T241: "This land deals 1 damage to you." filed as lose_life (Cabal Pit): the words say damage (120.3), so it is played as the
// damage effect a painland's own line is (Game#sources hurts; Game#pay runs it); null for any other lose_life.
const PAIN_WORDS = /(?:^|[.:] )this (?:land|artifact|creature|permanent) deals (\d+) damage to you\./i;
function painDamage(e, a) {
  if (!e || e.op !== 'lose_life' || e.condition || (e.sub || []).length || !(e.n && e.n.kind === 'fixed') || (e.target && e.target.who !== 'you')) return null;
  const m = PAIN_WORDS.exec(String((a && a.text) || ''));
  if (!m || +m[1] !== +e.n.value || (String((a && a.text) || '').match(/damage to you/gi) || []).length !== 1) return null;
  if (!e.rdPain) try { Object.defineProperty(e, 'rdPain', { value: { op: 'damage', text: m[0].replace(/^[.:] /, ''), sub: [], n: e.n, target: { who: 'you' } }, configurable: true, enumerable: false, writable: true }); } catch (_) { return null; }
  return e.rdPain;
}
function extras(a, rd) {
  let RB = null; try { RB = require('./branch'); } catch (_) { RB = null; }
  const txt = lc(a.text), branches = [], riders = [];
  let unreadRider = null, freeze = false;
  const condOk = c => !c || (/^if\b/i.test(String(c.text || '').trim()) && !DELAYED.test(c.text || '') && !!RB && RB.isRead(c));
  // (T181: "When you next cast a creature spell this turn, that creature enters with … counters" is set up at once: read/put_counter.js next_cast)
  const nextCast = e => { if (e.op !== 'put_counter') return false; const r = require('./put_counter').read(e, a, null) || {}; return r.form === 'next_cast' && (!e.condition || !!r.condRead); };
  const plain = e => RIDER_OPS.has(e.op) && (nextCast(e) || (!DELAYED.test(e.text || '') && condOk(e.condition))) && !(e.op === 'lose_life' && /\bdeals? \d+ damage\b/.test(txt)) && !(e.op === 'roll_die' && !plainRoll(e, a));
  for (const e of a.effects || []) {
    if (!e || !e.op || e.op === 'add_mana' || e.op === 'damage' || e.op === 'choose' || e.op === 'modal') continue;
    if (e.op === 'restriction' && (rd.only || rd.noGeneric || rd.lasts || e.restriction_kind === 'mana_persists')) continue;
    if (e.op === 'branch' && rd.grant && rd.grant.branch === e) continue;
    if (e.op === 'reveal' && rd.revealHand) continue;   // c5c34c (Rosheen): the reveal Game#sources makes with the mana (revealHand)
    // T259: "When you next cast a spell with {X} in its mana cost this turn, …" (Brass Infiniscope, Chocobo Camp): a delayed
    // trigger the mana ability makes as it resolves (603.7c; read/branch.js turn_when, effects.js turnWhen); its effects are
    // read by their own readers when it triggers
    if (e.condition && RB && RB.read(e.condition).k === 'turn_when' && RB.read(e.condition).once && RB.read(e.condition).event === 'cast_spell') { riders.push(e); continue; }
    if (painDamage(e, a)) continue;                           // T241: damage, played by Game#sources (hurts)
    // T58: "This land doesn't untap during your next untap step." (Cinder Marsh, Rootwater Depths, Cloudcrest Lake): the source
    // itself, frozen as it is tapped (rd.freeze; Game#manaTapped sets obj.frozen, as for Vorinclex's bonus)
    if (e.op === 'restriction' && !e.condition && FREEZE_SELF.test(String(e.text || '').trim()) && FREEZE_SELF.test((txt.match(/[^.:]*doesn'?t untap during [^.]*\./) || [''])[0].trim())) { freeze = true; continue; }
    if (e.op === 'branch' && e.condition && (e.sub || []).length && e.sub.every(x => x && x.op === 'add_mana')) {
      if (RB && RB.flow(e.condition, 35)) continue;          // the counter form ("If it has a luck counter on it"): Game#sources reads it
      if (!condOk(e.condition)) { unreadRider = unreadRider || ('mana condition: ' + (e.condition.text || '')); continue; }
      const c = lc(e.condition.text).trim(), i = c ? txt.indexOf(c) : -1, sent = i >= 0 ? txt.slice(i, (txt.indexOf('.', i) + 1 || txt.length + 1) - 1) : lc(e.text);
      branches.push({ e, instead: /\binstead\b/.test(sent) || /\binstead\b/.test(lc(e.text)) });
      continue;
    }
    // T342: "When you next cast an artifact spell this turn, that spell gains sunburst." (Solar Array): a delayed cast trigger set up
    // as the mana is made (read/grant_keyword.js next_gains; effects.js pushes it onto g.delayedCast)
    if (e.op === 'grant_keyword' && !e.condition) { let gr = null; try { gr = require('./grant_keyword').read(e, a, null); } catch (_) { gr = null; } if (gr && !gr.unread && gr.form === 'next_gains') { riders.push(e); continue; } }
    // T326 (Foraging Wickermaw): "This creature becomes that color until end of turn": the colour the mana was made in (read/
    // change_type.js manaColourOf; Game#pay / #tapForMana pass it to Game#manaRiders as ctx.chosenColor)
    if (e.op === 'change_type' && require('./change_type').manaColourOf(a) && (require('./change_type').read(e, a, null) || {}).form === 'shape') { riders.push(e); continue; }
    if (rd.rider) continue;                                  // "when you spend this mana": read by branch.js W(72)/W(73), not a rider
    // e2 (Shaun & Rebecca, Agents): "{T}: Add {C}. When you do, mill two cards.": a reflexive trigger the mana ability makes (603.12;
    // not a mana ability itself: Game#manaRiders puts it on the queue, it goes on the stack)
    if (RIDER_OPS.has(e.op) && /^when you do, /i.test(String(e.text || '').trim()) && !e.condition && !DELAYED.test(String(e.text || '').trim().replace(/^when you do, /i, ''))) { riders.push(e); continue; }
    if (e.op === 'branch' && condOk(e.condition) && (e.sub || []).length && e.sub.every(plain)) { riders.push(e); continue; }
    // T326 (Initiates of the Ebon Hand): "If this ability has been activated four or more times this turn, sacrifice this creature at
    // the beginning of the next end step": the count is Game#manaRiders' (filter.js act_times manaActN); the sacrifice a delayed one
    // (read/sacrifice_forced.js self, when 'end')
    if (e.op === 'branch' && e.condition && RB && RB.isRead(e.condition) && RB.read(e.condition).k === 'act_times' && (e.sub || []).length === 1 && e.sub[0].op === 'sacrifice_forced'
      && /^sacrifice (?:this creature|this permanent|~) at the beginning of the next end step\.?$/i.test(String(e.sub[0].text || '').trim())) { riders.push(e); continue; }
    if (plain(e)) { riders.push(e); continue; }
    // T326 (Rainbow Vale; cards.js manaDelayTail): "At the beginning of the next end step, an opponent gains control of this land.": a
    // delayed trigger the mana ability makes (effects.js runList delays it; read/gain_control.js give, chosen_opp)
    if (e.op === 'gain_control' && !e.condition && /^at the beginning of the next end step, an opponent gains control of this land\.?$/i.test(String(e.text || '').trim())) { riders.push(e); continue; }
    // e3e415 (Witch Engine: "{T}: Add {B}{B}{B}{B}. Target opponent gains control of this creature."): the creature goes to the opponent as
    // the mana is made (read/gain_control.js give, target_opp)
    if (e.op === 'gain_control' && !e.condition && /^target opponent gains control of (?:this creature|~)\.?$/i.test(String(e.text || '').trim())) { riders.push(e); continue; }
    // T326 (Barbed Sextant: "Add one mana of any color. Draw a card at the beginning of the next turn's upkeep."): a delayed draw
    // set up as the mana is made (effects.js runList's delayed effect, as Mishra's Bauble's) (c5: Astrolabe's data keeps "draw a card" in the text)
    if (e.op === 'draw' && !e.condition && /^(?:draw a card )?at the beginning of the next turn'?s upkeep\.?$/i.test(String(e.text || '').trim()) && /\bdraw a card at the beginning of the next turn'?s upkeep\.?$/.test(txt)) { riders.push(e); continue; }
    unreadRider = unreadRider || (e.op + ': ' + String(e.text || a.text || '').slice(0, 120));
  }
  return { branches, riders, unreadRider, freeze };
}

/** Read every add_mana effect of a card definition as it is loaded (cards.js castOptions). */
function parse(def) {
  const walk = (effs, words) => {
    let any = false;
    for (const e of effs || []) {
      if (!e || typeof e !== 'object') continue;
      if (e.op === 'add_mana') { kindOf(e, words); any = true; }
      for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k]) && walk(e[k], e.text || words)) any = true;
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) if (walk(Array.isArray(o) ? o : [o], e.text || words)) any = true;
    }
    return any;
  };
  // The mana's spend rider filed apart, as a card-level restriction ("{T}: Add {C}{C}. This mana can't be spent to cast
  // nonartifact spells.": The Mightstone and Weakstone): given back to the one mana ability it is printed right after.
  { const lcs = x => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const riders = ((def && def.restrictions) || []).filter(r => r && (r.kind || 'other') === 'other' && spendSentence(r.text));
    const mas = ((def && def.abilities) || []).filter(a => a && a.kind === 'mana' && !spendSentence(a.text) && !(a.effects || []).some(e => spendSentence(e && e.text)));
    if (riders.length === 1 && mas.length === 1) {
      const sen = spendSentence(riders[0].text), at = lcs(mas[0].text).replace(/\.$/, '');
      if (lcs((def && def.text) || '').includes(at + '. ' + lcs(sen))) Object.defineProperty(mas[0], 'rdSpendText', { value: sen, enumerable: false, configurable: true, writable: true });
    } }
  for (const a of (def && def.abilities) || []) {
    if (!a || !walk(a.effects, a.text || '')) continue;
    ability(a);
    // "…of that type instead": the kind of the add before it in the same ability, every unit one type.
    const adds = []; const all = l => { for (const e of l || []) { if (!e) continue; if (e.op === 'add_mana') adds.push(e); for (const k of ['sub', 'then', 'else']) if (Array.isArray(e[k])) all(e[k]); } }; all(a.effects);
    for (let i = 1; i < adds.length; i++) if (adds[i].rd && adds[i].rd.colours === 'same_as_before' && adds[i - 1].rd && adds[i - 1].rd.colours !== 'same_as_before')
      adds[i].rd = Object.assign({}, adds[i - 1].rd, { n: adds[i].rd.n, oneColour: true, unread: null, instead: adds[i].rd.instead });
    // "If you tap a permanent for mana, it produces twice / three times as much" (Mana Reflection): read as def.manaMult (mult()).
    if (a.kind === 'replacement' && isMultLine(a.text)) for (const e of adds) e.rd = Object.assign(e.rd || {}, { colours: 'mult', unread: null });
  }
}

module.exports = { andOther, FREEZE_SELF, bonusHead, ANY, COL, read, colours, kindOf, anyUnit, oneColour, count, units, produced, perRep, anyish, spend, isSpendOnly, spendSentence, persists, bonus, mult, multBasic, isMultLine, isLandSameLine, addsMana, ability, parse, revealHand, revealHandCards, notesMana, painDamage };
