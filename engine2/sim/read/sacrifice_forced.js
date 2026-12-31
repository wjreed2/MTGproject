'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part sacrifice_forced (P16, 9 Dec): every wording decision about an effect that makes a player sacrifice is
// made here, once, when the card is loaded. The handler (effects.js OPS.sacrifice_forced and the sacrifice cases of runList)
// reads only the fields written under `e.rd`. (Sacrifice as a COST is not this part: activated abilities' costs are P11,
// additional costs P32.)
//
//   key      the words it was read from (an effect copied with other words is read again)
//   words    the clause it was read from (its own text, or the ability's clause when the data gave it none)
//   form     'self'       the source itself ("sacrifice this creature", "sacrifice ~", "sacrifice it" with nothing before it)
//            'that'       an object named by an anaphor: `of` 'last' (what this ability just made / put onto the battlefield /
//                         took: ctx.last), 'target' (the target this ability chose), 'evt' (the trigger's object), 'host'
//                         (the creature this Aura enchanted, Animate Dead), 'source_ctl' ("its controller sacrifices it" of a
//                         target: the target, by its controller)
//            'choose'     a player sacrifices N permanents of a kind of their choice (an edict); who / n / f / gm below
//            'all'        a player sacrifices every permanent of a kind ("sacrifice all lands you control")
//            'each_ctl'   "Each blocking creature is sacrificed by its controller": every permanent that fits, by whoever controls it
//            'rest'       "… chooses …, then sacrifices the rest": `keep` says what each chooser keeps (kinds: one of each kind;
//                         n/upTo: N of the kind; power: total power N or less; vowed: the vow counter's creature;
//                         fewest: as many as the player with the fewest of the kind, T326 Balance)
//            'braids'     Braids, Arisen Nightmare's whole ability (effects.js braidsEnd)
//            'by'         another part's code does it (`by`: the keyword whose reminder text this is)
//            'unread'     not understood: the handler records a gap and does nothing
//   who      'you' | 'each_player' | 'each_opponent' | 'target_player' | 'target_opponent' | 'that_player' (the player the
//            ability is about: its chosen player, the trigger's player) | 'defending' | 'controller' (the controller of the
//            object named, "that creature's controller") | 'source_ctl' (a damage source's controller, Phyrexian Obliterator)
//            | 'any_opp' ("any opponent may", first who does) | 'any_player' | 'you_and_chosen' (you and the opponent "Choose an opponent." named) | 'chosen_opp' (that opponent alone)
//   may      the player may decline ("you may sacrifice", "target opponent may sacrifice")
//   n        how many: a number, or null when the data's `e.n` is the amount (X, "that many", "for each …"); `any` "any
//            number of"; `half` 'up' | 'down' ("half the creatures they control, rounded up")
//   f        the filter of what may be sacrificed (the data's object, or one built from the noun when the data has none)
//   other    "another …" / "other than this": never the source
//   gm       "with the greatest/least power/mana value among <kind> they control": { stat: 'power' | 'mv', least, pool }
//   when     'now' | 'end' (the next end step) | 'yourEnd' (your next end step) | 'combat' (end of combat) | 'upkeep' |
//            'yourUpkeep' | 'cleanup' (the next cleanup step)
//   condRead the effect's data condition is the timing read here (runList runs it without that condition)
//   unread   the words when they are not understood

const lc = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);
let SUBS = null;
const subs = () => SUBS || (SUBS = new Set(require('../subtypes.json')));

const TYPES = ['creature', 'land', 'permanent', 'artifact', 'enchantment', 'planeswalker', 'battle'];
const SELF_NOUN = /^(?:this (?:creature|enchantment|artifact|aura|land|permanent|equipment|vehicle|saga|planeswalker|token|spacecraft|card)|~)$/;

// What filter.js cannot read in a filter's free text (interpretText leaves words it does not know). The reader marks such a
// filter unread instead of letting it fail at the table.
function qualifierUnread(f) {
  return require('./filter').qualifierUnread(f);   // P34: one reader for qualifiers
}

// "creature", "nontoken creature", "artifact or enchantment", "artifact, creature, or land", "nonland permanent", "Forest",
// "Food", "creature or planeswalker" → a filter F.matches reads. null when a word is not known.
function nounFilter(n0) {
  let n = lc(n0).replace(/\b(?:of their choice|they control|that player controls|you control|of your choice)\b/g, '').replace(/\s+/g, ' ').trim();
  const out = {};
  const pre = [];
  for (;;) {
    const m = /^(nontoken|nonland|noncreature|nonartifact|non-[a-z]+|untapped|tapped|attacking|blocking|legendary|basic|nonbasic|white|blue|black|red|green|colorless) (.+)$/.exec(n);
    if (!m) break;
    if (m[1] === 'nontoken') out.token = false; else pre.push(m[1]);
    n = m[2].replace(/^, /, '');
  }
  if (/^(?:nontoken, )/.test(n)) { out.token = false; n = n.replace(/^nontoken, /, ''); }
  const words = n.split(/,\s*(?:or\s+)?|\s+or\s+/).map(w => w.trim()).filter(Boolean);
  const types = [], sub = [];
  for (let w of words) {
    { const w1 = w.replace(/(?<!s)s$/, ''); w = subs().has(w1) ? w1 : w.replace(/ies$/, 'y').replace(/(?<!s)s$/, ''); }   // (T217: "zombies" is a Zombie, not "zomby")
    if (w === 'token') { out.token = true; continue; }
    { const tk = /^([a-z]+) token$/.exec(w); if (tk) { const c = tk[1].charAt(0).toUpperCase() + tk[1].slice(1); if (subs().has(c) || subs().has(tk[1])) { sub.push(subs().has(c) ? c : tk[1]); out.token = true; continue; } } }   // (T217: subtypes.json is lower case: Blood tokens)
    if (TYPES.includes(w)) { types.push(w); continue; }
    const cap = w.charAt(0).toUpperCase() + w.slice(1);
    if (subs().has(cap) || subs().has(w)) { sub.push(subs().has(cap) ? cap : w); continue; }
    return null;
  }
  // T226: "a land or Lander": the words are alternatives, and filter.js matches types AND subtypes; a card type in the sub
  // list matches by type (matches: d.types.has), so a mixed list is held as subtypes only (any one of them)
  if (types.length && sub.length && !types.some(t => t === 'permanent' || t === 'creature')) { sub.push(...types); types.length = 0; }
  if (types.length) out.types = types;
  if (sub.length) out.sub = sub;
  if (!types.length && !sub.length && out.token == null) return null;
  if (!types.length && !sub.length && out.token) out.types = ['permanent'];
  if (pre.length) out.text = pre.join(' ');
  return out;
}

// The clauses of an ability's text that sacrifice something (not an activation cost).
function clausesOf(at) {
  const body = lc(at).replace(/\([^)]*\)/g, '');
  const sents = body.split(/(?<=\.)\s+|(?<=\.")\s+(?=[a-z])|\s*•\s*|\n/).map(s => s.trim()).filter(Boolean);
  const out = [];
  for (let s of sents) {
    // an activation cost ("Sacrifice a creature: …") is not this part's; take only what follows the colon
    // (u mix409 g6, Dathon and Picard at El-Adrel: "• Shaka, When the Walls Fell — Each opponent sacrifices …": a mode's name may hold a
    // comma: read/mode_name.js)
    if (/^[^"]*?:\s/.test(s) && MN.strip(s) === s) s = s.replace(/^[^"]*?:\s+/, '');
    if (!/\bsacrific/.test(s)) continue;
    // a mode's or ability's name before its dash; (a337 g12, Dathon and Picard at El-Adrel: "• Shaka, When the Walls Fell — Each opponent
    // sacrifices …"): a name with a comma in it too
    s = MN.strip(s.replace(/^[ivx]+(?:, [ivx]+)* — /, '')).replace(/^([a-z'][a-z', -]*?) — /, (m, x) => /\bsacrific/.test(x) ? m : '').trim();
    out.push(s);
  }
  return out;
}

function listOf(effs, out) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out);
    if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out);
  }
  return out;
}

// Keyword reminder texts whose sacrifice the keyword's own code does (cards.js keywordTriggers, k7c.js, game.js).
const BY_KEYWORD = [
  [/\bcumulative upkeep\b|\bfor each age counter on it\b/, 'cumulative upkeep'], [/\bunless you pay its echo cost\b|^echo\b/, 'echo'],
  [/\bwhen the last (?:time|fade) counter is removed\b|\bif you can'?t, sacrifice it\b.*\bfade\b|\bfading\b/, 'fading'],
  [/\bexploit\b/, 'exploit'], [/\bmobilize\b/, 'mobilize'], [/\bcasualty\b/, 'casualty'], [/\bemerge\b/, 'emerge'],
  [/\bbargain\b/, 'bargain'], [/\bdevour\b/, 'devour'], [/\bprototype\b/, 'prototype'],
];

const SWAP = /^(?:[^:"]*:\s+)?choose target (artifact|creature|enchantment|permanent) a player controls and target \1 card in that player'?s graveyard\. if both targets are still legal as this ability resolves, that player simultaneously sacrifices the \1 and returns the \1 card to the battlefield\.?$/;
function nm0(def) { return def && def.name ? lc(String(def.name).split(' // ')[0]) : null; }
function read(e, a, def, cl) {
  if (!e || e.op !== 'sacrifice_forced') return null;
  // e3 (Waterspout Djinn: "sacrifice this creature unless you return an untapped Island you control to its owner's hand"): the return
  // filed as the step's sub is the "unless" payment, which effects.js runList offers from the condition (read/branch.js unlessPick)
  if (e.condition && /^unless you return /i.test(String(e.condition.text || '').trim()) && require('./branch').read(e.condition).k === 'unless_pick')
    for (const x of [].concat(e.sub || [])) if (x && x.op === 'bounce' && !String(x.text || '').trim()) try { Object.defineProperty(x, 'rdBy', { value: 'sacrifice_forced', enumerable: false, configurable: true, writable: true }); } catch (_) {}
  const own = lc(e.text).replace(/\.$/, '');
  const at = lc(a && a.text);
  const f0 = (e.target && e.target.object) || null;
  const key = own + '|' + at.length + '|' + ((e.target && e.target.who) || '') + '|' + JSON.stringify(f0 || null).length + '|' + String((e.condition && e.condition.text) || '').length + '|' + JSON.stringify(e.n || null);
  if (e.rd && (e.rd.key === key || (e.rd.form && e.rd.own === own && own))) return e.rd;
  // c5c34c (Demonic Hordes): one "unless you pay {B}{B}{B}" for both the tap and the sacrifice of a land an opponent chooses
  // (effects.js sacrifice_forced 'hordes'; the tap is this one's: read/tap.js by 'hordes')
  if (/^at the beginning of your upkeep, unless you pay \{b\}\{b\}\{b\}, tap this creature and sacrifice a land of an opponent's choice\.?$/.test(at.trim())) return (e.rd = { key, own, form: 'hordes', condRead: true });
  // T326 (Nettlevine Blight: Enchanted permanent has "At the beginning of your end step, sacrifice this permanent and attach Nettlevine
  // Blight to a creature or land you control."): the holder sacrificed, then the Aura granting it moved onto one of that player's
  // creatures or lands (chosen, not targeted: 303.4f) before it would go to the graveyard (effects.js 'self_move_grantor'; the attach
  // under it is this reading's)
  { const w0 = own || at.trim().replace(/^at the beginning of your end step, /, '').replace(/\.$/, '');
    const m = /^sacrifice this permanent and attach (?!it\b|this\b)([a-z0-9' ,-]+?) to an? (creature or land|creature|land|permanent) you control$/.exec(w0);
    if (m && a && Array.isArray(a.effects) && def && lc(def.name) === m[1].trim()) {
      for (const x of a.effects) if (x && x !== e && x.op === 'attach') try { Object.defineProperty(x, 'rdBy', { value: 'sacrifice_forced', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      e.rd = { key, own, words: w0, form: 'self_move_grantor', onto: m[2].split(' or ') }; return e.rd; } }
  // c5c34c (Rite of Ruin): "Choose an order for artifacts, creatures, and lands. Each player sacrifices one permanent of their choice of
  // the first type, sacrifices two of their choice of the second type, then sacrifices three of their choice of the third type.": the
  // first effect does it all (effects.js sacrifice_forced 'rite_order'); the data's other two are its own
  if (/^choose an order for artifacts, creatures, and lands\. each player sacrifices one permanent of their choice of the first type, sacrifices two of their choice of the second type, then sacrifices three of their choice of the third type\.?$/.test(at.trim()) && a && Array.isArray(a.effects)) {
    const L = a.effects.filter(x => x && x.op === 'sacrifice_forced');
    e.rd = L[0] === e ? { key, own, words: own, form: 'rite_order', n: [1, 2, 3], types: ['artifact', 'creature', 'land'] } : { key, own, words: own, form: 'by', by: 'sacrifice_forced' }; return e.rd; }
  // T82: words another part's reader plays (read/copy_permanent.js: the quoted ability of a token copy's exception, Electroduplicate)
  if (e.rdBy) { e.rd = { key, own, words: own, form: 'by', by: e.rdBy }; return e.rd; }
  // c5c34c (Structural Collapse): "Target player sacrifices an artifact and a land of their choice." filed as two sacrifices, the second
  // with no words: the first reads both kinds (eachKinds, effects.js), this one is its
  if (!own && a && e.target && e.target.object && (e.target.object.types || []).length === 1) { const L = (a.effects || []), i = L.indexOf(e), pv = i > 0 ? L[i - 1] : null, ek = /\bsacrifices? an? ([a-z]+) and an? ([a-z]+) of their choice\b/.exec(lc(a.text || ''));
    if (pv && pv.op === 'sacrifice_forced' && ek && ek[2] === e.target.object.types[0] && pv.target && pv.target.object && (pv.target.object.types || [])[0] === ek[1]) { e.rd = { key, own, words: own, form: 'by', by: 'sacrifice_forced' }; return e.rd; } }
  // e2 (Whims of the Fates): "Starting with you, each player separates all permanents they control into three piles. Then each player
  // chooses one of their piles at random and sacrifices those permanents.": effects.js 'three_piles'
  if (/\bstarting with you, each player separates all permanents they control into three piles\. then each player chooses one of their piles at random and sacrifices those permanents\b/.test(lc(a && a.text)) && e.target && e.target.who === 'each_player') {
    e.rd = { key, own, words: own, form: 'three_piles' }; return e.rd; }
  // e2 (Tyrant of Discord): "target opponent chooses a permanent they control at random and sacrifices it. If a nonland permanent
  // is sacrificed this way, repeat this process.": one random permanent of theirs at a time, again while each was a nonland one
  // (effects.js 'random_repeat': the last one sacrificed is ctx.sacrificedAll); the branch after it is this loop's own words (its sub rdBy)
  if (/^target opponent chooses a permanent they control at random and sacrifices it$/.test(lc(own)) && a && Array.isArray(a.effects)) {
    const br = a.effects.find(x => x && x !== e && x.op === 'branch' && /^if a nonland permanent is sacrificed this way$/i.test(String((x.condition && x.condition.text) || '').trim()) && Array.isArray(x.sub) && x.sub.length === 1 && x.sub[0] && x.sub[0].op === 'sacrifice_forced' && /^repeat this process\.?$/i.test(String(x.sub[0].text || '').trim()));
    if (br) { try { Object.defineProperty(br.sub[0], 'rdBy', { value: 'sacrifice_forced', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      e.rd = { key, own, words: own, form: 'random_repeat', who: 'target_opponent' }; return e.rd; }
  }
  // e2 (The Long Reach of Night): "Each opponent sacrifices a creature of their choice unless they discard a card." filed as two modes
  // (the sacrifice and the discard): each opponent chooses which (effects.js 'sac_unless_discard'); the modal runs this one only
  // (read/discard.js: the discard is its words)
  if (/(?:^|— )each opponent sacrifices an? (creature|artifact|enchantment|nonland permanent|permanent) of their choice unless they discard a card\.?$/.test(at.trim()) && e.target && e.target.who === 'each_opponent') {
    const k = /each opponent sacrifices an? ([a-z ]+?) of their choice unless/.exec(at)[1];
    e.rd = { key, own, words: own, form: 'sac_unless_discard', who: 'each_opponent', kind: k }; return e.rd; }
  // e3 (Rishadan Brigand): "each opponent sacrifices a permanent of their choice unless they pay {3}.": each opponent chooses which
  // (effects.js 'sac_unless_discard' with rd.payN: the mana tax in place of the discard)
  if (/(?:^|, )each opponent sacrifices an? (creature|artifact|enchantment|nonland permanent|permanent) of their choice unless they pay \{(\d+)\}\.?$/.test(at.trim()) && e.target && e.target.who === 'each_opponent') {
    const m = /each opponent sacrifices an? ([a-z ]+?) of their choice unless they pay \{(\d+)\}/.exec(at);
    e.rd = { key, own, words: own, form: 'sac_unless_discard', who: 'each_opponent', kind: m[1], payN: +m[2], condRead: true }; return e.rd; }
  // e3 (Oath of Lim-Dûl): "Whenever you lose life, for each 1 life you lost, sacrifice a permanent other than this enchantment unless
  // you discard a card.": once each time the repeat runs (read/repeat_for_each.js 'count'), you choose: a permanent other than
  // this one, or a card discarded (effects.js 'sac_unless_discard', rd.who 'you', notSrc)
  if (!own && /^whenever you lose life, for each 1 life you lost, sacrifice a permanent other than (?:this enchantment|~) unless you discard a card\.?$/.test(at.trim())) {
    e.rd = { key, own, words: own, form: 'sac_unless_discard', who: 'you', kind: 'permanent', notSrc: true, condRead: true }; return e.rd; }
  // T326 (Possessed Portal): "At the beginning of each end step, each player sacrifices a permanent of their choice unless they
  // discard a card.": every player, the same choice (rd.who 'each_player')
  if (/^at the beginning of each end step, each player sacrifices an? (creature|artifact|enchantment|nonland permanent|permanent) of their choice unless they discard a card\.?$/.test(at.trim()) && e.target && e.target.who === 'each_player') {
    const k = /each player sacrifices an? ([a-z ]+?) of their choice unless/.exec(at)[1];
    e.rd = { key, own, words: own, form: 'sac_unless_discard', who: 'each_player', kind: k, condRead: true }; return e.rd; }
  // e2 (Malik, Grim Manipulator): "you and target opponent each secretly choose a creature that player controls. Then those choices
  // are revealed, and that player sacrifices those creatures.": the data splits it into a 'you' part and a 'target_opponent' part;
  // the target opponent's part does both choices (effects.js 'secret_pair'), the other is its words ('by')
  if (/\byou and target opponent each secretly choose a creature that player controls\. then those choices are revealed, and that player sacrifices those creatures\b/.test(at) && e.target && (e.target.who === 'you' || e.target.who === 'target_opponent')) {
    e.rd = e.target.who === 'you' ? { key, own, words: own, form: 'by', by: 'sacrifice_forced' } : { key, own, words: own, form: 'secret_pair', who: 'target_opponent' }; return e.rd; }
  // T326 (Hold for Ransom: an Aura's granted '{7}: Hold for Ransom's controller sacrifices it and draws a card'): "it" is the Aura,
  // sacrificed by its own controller whoever activates it (effects.js: ctx.granter); the data says "this Aura, sacrificed by its controller"
  { const nm = lc(def && def.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (nm && f0 && f0.or_self && /^this aura, sacrificed by its controller$/.test(lc(f0.text).trim()) && new RegExp('(?:^|: )' + nm + "'s controller sacrifices it,? (?:and|then) draws\\b").test(at)) {
      e.rd = { key, own, words: own || (nm + "'s controller sacrifices it"), form: 'granter', who: 'granter_ctl' }; return e.rd; } }
  /* c5c34c (Gargantuan Gorilla): "If you don't sacrifice a Forest, sacrifice this creature and it deals 7 damage to you.": the data gave this
     sacrifice no words of its own; its clause is that one (the damage after it is the data's own damage) */
  if (!own && e.target && e.target.object && e.target.object.or_self && /^if you don'?t sacrifice an? [a-z]+$/i.test(String((e.condition && e.condition.text) || '').trim()) && /\bif you don'?t sacrifice an? [a-z]+, sacrifice this creature and it deals \d+ damage to you\b/.test(lc(at))) {
    cl = 'sacrifice this creature';
    const dm = /\bif you don'?t sacrifice an? [a-z]+, sacrifice this creature and it deals (\d+) damage to you\b/.exec(lc(at)), cw = lc(e.condition.text).trim();
    const dx = ((a && a.effects) || []).find(x => x && x !== e && x.op === 'damage' && x.condition && lc(x.condition.text).trim() === cw);
    if (dx) { try { Object.defineProperty(dx, 'rdBy', { value: 'sacrifice_forced', enumerable: false, writable: true, configurable: true }); Object.defineProperty(e, 'rdThenDmg', { value: +dm[1], enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
  }
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  const words = (/\bsacrific/.test(own) ? own : lc(cl || own)).replace(/\.$/, '')
    .replace(/^(sacrifice \S.*?) when that token leaves the battlefield$/, (m, x) => a && a.trigger && a.trigger.event === 'ltb' ? x : m);   // T326 (Stangg): the head at the end (read/trigger_leave.js)
  const rd = { key, own, words, form: null };
  e.rd = rd;
  classify(e, rd, words, at, def, a);
  return rd;
}

const own0 = e => /\bsacrific/.test(lc(e.text));
function classify(e, rd, w0, at, def, a) {
  let w = w0;
  // c5c34c (Nim Devourer): "Return this card from your graveyard to the battlefield, then sacrifice a creature.": the return is the
  // reanimate beside it (read/reanimate.js thenSacBeside); this is the sacrifice
  { const nm = /^return this card from your graveyard to the battlefield, then (sacrifice an? (?:creature|artifact|land|permanent))$/.exec(w); if (nm && a && (a.effects || []).some(x => x && x !== e && x.op === 'reanimate')) w = nm[1]; }
  // c5c34c (Soul Echo): "sacrifice this enchantment if there are no echo counters on it": the "if" is the branch's condition around it
  // (read/branch.js counters); this is the sacrifice of the source
  { const sm = /^(?:at the beginning of your upkeep, )?(sacrifice this (?:enchantment|creature|artifact|permanent)) if there are no ([a-z]+) counters on it$/.exec(w);
    if (sm && lc(e.condition && e.condition.text).trim() === '' && new RegExp('^at the beginning of your upkeep, sacrifice this [a-z]+ if there are no ' + sm[2] + ' counters on it\\. otherwise, ').test(lc(at).trim())) w = sm[1]; }
  // e3 (Lord of Tresserhorn): "you lose 2 life, you sacrifice two creatures, and target opponent draws two cards": a list of clauses,
  // each its own effect's (lose_life, draw): this one is the sacrifice
  { const wb = w.replace(/^when [^,]+ enters, /, ''), parts = /^[^,]+(?:, [^,]+)+$/.test(wb) ? wb.split(/, (?:and )?/) : null, sp = parts && parts.filter(x => /\bsacrific/.test(x));
    if (sp && sp.length === 1 && parts.length >= 3 && !own0(e) && parts.every(x => x === sp[0] || /^(?:you|target opponent|target player|each opponent) (?:lose|loses|draw|draws|gain|gains|discard|discards)\b/.test(x))) w = sp[0]; }
  const f0 = (e.target && e.target.object) || null, who0 = (e.target && e.target.who) || null;
  const cond = lc(e.condition && e.condition.text);
  const set = (form, extra) => { if (rd.mvIf && form !== 'that' && form !== 'unread') { rd.unread = 'mana value condition: ' + w; form = 'unread'; } rd.form = form; Object.assign(rd, extra || {}); if (form === 'choose' && /^you may sacrifice x [a-z ]+$/.test(w) && /\. when you do, /.test(lc(at))) rd.xChoose = true; return rd; };   // (mix39 Campsite Cuisine xChoose: "you may sacrifice X Foods. When you do, …": X is chosen as it resolves)   // (T326 mvIf: read for the anaphor only)
  const unread = why => { rd.unread = why || w || '(no words)'; return set('unread'); };
  // c5 (Perilous Predicament): "Each opponent sacrifices an artifact creature and a nonartifact creature of their choice": two effects with no
  // words of their own, the first the artifact creature, the second the nonartifact one
  if (/^each opponent sacrifices an artifact creature and a nonartifact creature of their choice\.?$/.test(lc(at).trim()) && e.target && e.target.who === 'each_opponent' && !lc(e.text).trim()) {
    const art = !!(e.target.object && e.target.object.typesAll);
    return set('choose', { who: 'each_opponent', n: 1, any: false, half: null, f: art ? { types: ['artifact', 'creature'], typesAll: true, controller: null } : { types: ['creature'], text: 'nonartifact', controller: null } }); }
  // t326 (Krovikan Vampire, Seraph): "Sacrifice it / the creature when you lose control of this creature" after the ability puts a card
  // onto the battlefield: a link from this creature to that one (effects.js lose_ctl, Game#emit fireCtlLinks: control lost or it leaves)
  // (only where the card put there is the dies trigger's own creature: Krovikan Vampire's end-step "that card" comes from a condition not read)
  if (/^sacrifice (?:it|the creature|that creature) when you lose control of (?:this creature|~)$/.test(w) && a && a.trigger && (a.trigger.event === 'dies' || (a.trigger.event === 'end_step' && /^if a creature dealt damage by this creature this turn died$/i.test(String((a.trigger.condition && a.trigger.condition.text) || '').trim()))) && (a.effects || []).some(x => x && x.op === 'reanimate')) return set('lose_ctl', { condRead: true });   // (c5c34c: Krovikan Vampire's end step, "that card" the creature it dealt damage to that died: read/reanimate.js)
  // e3 (Global Ruin): "Each player chooses from the lands they control a land of each basic land type, then sacrifices the rest":
  // each keeps at most one land per basic land type (one land may stand for several), the rest go (effects.js keep_basic_types)
  if (/^each player chooses from the lands they control a land of each basic land type, then sacrifices the rest$/.test(w)) return set('keep_basic_types', { who: 'each_player' });
  // e3 (World Queller): "you may choose a card type. If you do, each player sacrifices a permanent of their choice of that type": the
  // choice is this effect's (effects.js chosen_type_each: the AI picks a type its opponents have and it lacks, else none)
  if (/^each player sacrifices a permanent of their choice of that type$/.test(w) && /\byou may choose a card type\. if you do, each player sacrifices a permanent of their choice of that type\b/.test(at)) return set('chosen_type_each', { who: 'each_player' });
  rd.when = 'now';
  // e2 (Pox): "… then sacrifices a third of the creatures they control of their choice, then sacrifices a third of the lands they control
  // of their choice. Round up each time.": each player, a third of that kind, rounded up (effects.js amount rd.third)
  { const ty = f0 && (f0.types || [])[0];
    if ((ty === 'creature' || ty === 'land') && who0 === 'each_player' && /^each player loses a third of their life, then discards a third of the cards in their hand, then sacrifices a third of the creatures they control of their choice, then sacrifices a third of the lands they control of their choice\. round up each time\.?$/.test(String(at || '').trim()) && e.n && new RegExp('^a third of the ' + ty + 's they control$').test(lc(e.n.formula || ''))) return set('choose', { who: 'each_player', n: null, any: false, half: null, third: 'up', f: { types: [ty], controller: null } }); }

  // T187: "Choose target artifact a player controls and target artifact card in that player's graveyard. If both targets are
  // still legal as this ability resolves, that player simultaneously sacrifices the artifact and returns the artifact card to the
  // battlefield." (Goblin Welder): both targets this effect's own (effects.js 'swap'); the reanimate beside it is this one's
  { const m = SWAP.exec(at.replace(/\s+/g, ' ').trim()); if (m) return set('swap', { type: m[1] }); }
  // T326 (Shape Anew): "The controller of target artifact sacrifices it, then reveals cards … until they reveal an artifact card": the
  // reveal is the next step's own (read/reveal.js another player's until)
  if (a && Array.isArray(a.effects) && (a.effects[a.effects.indexOf(e) + 1] || {}).op === 'reveal') w = w.replace(/^the controller of target ([a-z]+) sacrifices it, then reveals cards from the top of their library until they reveal an? [a-z]+ card$/, "target $1's controller sacrifices it");
  // c5 (Tyrannical Pitlord): "When this creature leaves the battlefield, sacrifice the chosen creature." the creature chosen as it
  // entered ("As this creature enters, choose another creature you control": Game#_entered obj.chosenPerm), if still that object
  if (/^(?:when this creature leaves the battlefield, )?sacrifice the chosen creature$/.test(w) && def && require('./choose').enterChoices(def).some(c => c && c.kind === 'own_creature')) return set('chosen_perm');
  // T326 (Fatal Grudge): "each opponent chooses a permanent they control that … and sacrifices it": the same as "each opponent sacrifices a permanent that …"
  w = w.replace(/^each opponent chooses (an? [a-z]+) they control( that shares a card type with the sacrificed permanent) and sacrifices it$/, 'each opponent sacrifices $1$2');
  // T326 (Goblin Assassin): "each player flips a coin. each player whose coin comes up tails sacrifices a creature of their choice":
  // every player flips (F.flipCoins, their own), those who lose sacrifice (effects.js rd.coinTails)
  if (/\beach player flips a coin\. each player whose coin comes up tails sacrifices a creature of their choice$/.test(w)) return set('choose', { who: 'each_player', n: 1, any: false, half: null, f: { types: ['creature'], controller: null }, coinTails: true, condRead: true });
  // T326 (Desolation): "each player who tapped a land for mana this turn sacrifices a land of their choice": only those players
  // (effects.js rd.landMana: Game#manaTapped landManaKey)
  // c5 (Tectonic Hellion): "Whenever this creature attacks, each player who controls the most lands sacrifices two lands of their
  // choice": only those players, counted as it resolves (effects.js rd.mostLands)
  if (/^(?:whenever this creature attacks, )?each player who controls the most lands sacrifices two lands of their choice$/.test(w)) return set('choose', { who: 'each_player', n: 2, any: false, half: null, f: { types: ['land'], controller: null }, mostLands: true, condRead: true });
  // c5c34c (Natural Balance): "Each player who controls six or more lands chooses five lands they control and sacrifices the rest.": each
  // player keeps five lands (one with five or fewer keeps them all, so the condition is the keep's own: condRead)
  if (/^chooses five lands they control and sacrifices the rest\.?$/.test(w) && /^each player who controls six or more lands chooses five lands they control and sacrifices the rest\. each player who controls four or fewer lands may search\b/.test(at.trim()) && e.condition && /^each player who controls six or more lands$/i.test(String(e.condition.text || '').trim())) return set('rest', { who: 'each_player', keep: { n: 5 }, f: { types: ['land'] }, condRead: true });
  if (/^each player who tapped a land for mana this turn sacrifices a land of their choice$/.test(w)) return set('choose', { who: 'each_player', n: 1, any: false, half: null, f: { types: ['land'], controller: null }, landMana: true, condRead: true });
  // T326 (Greed's Gambit): "… you discard a card, lose 2 life, and sacrifice a creature" / "you discard three cards, lose 6
  // life, and sacrifice three creatures": the sacrifice is the list's last part (the discard and the life loss are their own effects)
  { const gm = who0 === 'you' && /\byou discard (?:a card|[a-z]+ cards), lose \d+ life, and sacrifice (a creature|(two|three|four|five) creatures)$/.exec(w);
    if (gm) return set('choose', { who: 'you', n: gm[2] ? ({ two: 2, three: 3, four: 4, five: 5 })[gm[2]] : 1, any: false, half: null, f: { types: ['creature'], controller: 'you' } }); }
  // T326 (Political Triumph): "When the fourth plan counter is put on this enchantment, sacrifice it, draw a card, and …": the
  // sacrifice's clause is "sacrifice it" (the draw and the counters are their own effects); "it" is this permanent
  if (who0 === 'you' && /^when the (?:first|second|third|fourth|fifth|sixth) [a-z]+ counter is put on (?:this [a-z]+|~), sacrifice it, draw a card\b/.test(w)) return set('self', { who: 'you' });
  // T326 (Blood Spatter Analysis): "… put a bloodstain counter on this enchantment. Then sacrifice it if it has five or more
  // bloodstain counters on it.": a branch's lone step, the words with its condition; "it" is this permanent (the branch gates it)
  if (who0 === 'you' && /^(?:then )?sacrifice it if it has (?:two|three|four|five|six|seven|\d+) or more [a-z]+ counters on it$/.test(w) && /\bput an? [a-z]+ counter on this (?:enchantment|artifact|creature)\. then sacrifice it if it has\b/.test(at)) return set('self', { who: 'you' });
  // T326 (Journey to the Lost City): "Put all permanent cards exiled with this enchantment onto the battlefield, then sacrifice it":
  // "it" is this permanent (the put's cards are "them")
  if (who0 === 'you' && /^(?:then )?sacrifice it$/.test(w) && /\bput all permanent cards exiled with this (enchantment|artifact|creature) onto the battlefield, then sacrifice it\b/.test(at)) return set('self', { who: 'you' });
  // c5 (Lunar Force): "sacrifice this enchantment and counter that spell": the sacrifice half (the counter is read/counter_spell.js 'that')
  if (who0 === 'you' && /^(?:when(?:ever)? an opponent casts a spell, )?sacrifice this enchantment and counter that spell$/.test(w) && /^when(?:ever)? an opponent casts a spell, sacrifice this enchantment and counter that spell\.?$/.test(lc(at).trim())) return set('self', { who: 'you' });
  // trip3 (Second Chance): "sacrifice this enchantment and take an extra turn after this one": the source; the turn is the
  // extra_turn beside it (its own words), as the data files it
  if (who0 === 'you' && /^(?:(?:at the beginning of|when|whenever) [^.]*?, )?sacrifice (?:this (?:enchantment|artifact|creature)|~) and take an extra turn after this one$/.test(w) && ((a && a.effects) || []).some(x => x && x.op === 'extra_turn')) return set('self', { who: 'you' });
  // T326 (Doom Foretold): "If that player can't, they discard a card, …, then you sacrifice this enchantment": the list's last part
  if (/^if that player can'?t, they discard a card, [^.]*, then you sacrifice this enchantment$/.test(w)) return set('self', { who: 'you' });
  // c5 (Kathari Bomber): "When this creature deals combat damage to a player, create two … tokens and sacrifice this creature"
  if (who0 === 'you' && /^(?:when(?:ever)? [^,.]*, )?create [^.]*? tokens? and sacrifice (?:this creature|~)$/.test(w) && ((a && a.effects) || []).some(x => x && x.op === 'create_token')) return set('self', { who: 'you' });
  // Braids, Arisen Nightmare (effects.js braidsEnd reads the whole ability)
  if (/each opponent may sacrifice a permanent (?:of their choice )?that shares a card type with it/.test(at)) return set('braids');
  // T40: "Separate all permanents target player controls into two piles. That player sacrifices all permanents in the pile of
  // their choice" (Liliana of the Veil): you separate, the target player chooses the pile they sacrifice (effects.js 'piles')
  { const m = /^separate all permanents target (player|opponent) controls into two piles\. that player sacrifices all permanents in the pile of their choice$/.exec(w);
    if (m) return set('piles', { who: 'target_' + m[1] }); }
  // "Each opponent separates the creatures they control into two piles. For each opponent, you choose one of their piles. Each
  // opponent sacrifices the creatures in their chosen pile." (Make an Example): each opponent separates their own, you choose
  // the pile they sacrifice (effects.js 'piles' oppSplit)
  if (/^each opponent separates the creatures they control into two piles\. for each opponent, you choose one of their piles\. each opponent sacrifices the creatures in their chosen pile$/.test(w))
    return set('piles', { who: 'each_opp', oppSplit: true, types: ['creature'] });
  // T99: the data's copy of a printed "Ward—Sacrifice two permanents." line (a ward_like record): ward.js pays that cost from the
  // printed keyword (def.ward), as read/counter_spell.js does for the counter half
  if (a && a.kind === 'ward_like' && /^ward—sacrifice\b/.test(at.trim()) && require('./ward').printedLines(String(def && def.text || '')).length) return set('by', { by: 'ward' });
  // a keyword's own reminder text
  for (const [re, k] of BY_KEYWORD) if (re.test(w) || ((!w || (a && a.kind === 'replacement')) && re.test(at))) return set('by', { by: k });
  // e3 (Land Equilibrium): the replacement's sacrifice is Game#_entered's (read/replacement.js land_equilibrium)
  if (a && a.kind === 'replacement' && require('./replacement').LAND_EQ.test(lc(at).trim().replace(/\.$/, ''))) return set('by', { by: 'land_equilibrium' });
  // e3e415 (Wood Elemental, Dracoplasm): "As this creature enters, sacrifice any number of untapped Forests / creatures": chosen and
  // sacrificed as it enters (Game#_entered entersSacAny, what was sacrificed kept as obj.sacEntered for its size)
  if (a && a.kind === 'replacement' && entersSacAny(def) && /^as (?:this creature|~) enters, sacrifice any number of /.test(lc(at).trim())) return set('by', { by: 'enters_sac_any' });
  // e3 (Overlaid Terrain): "As this enchantment enters, sacrifice all lands you control.": run as it enters (read/replacement.js
  // enters_sac_all, Game#_simpleReplacement), the plain sacrifice of all of them
  { const m = a && a.kind === 'replacement' ? /^as (?:this (?:enchantment|artifact|creature|permanent)|~) enters, (sacrifice all (?:lands|creatures|artifacts|enchantments) you control)\.?$/.exec(lc(at).trim()) : null;
    if (m) return classify(e, rd, m[1], m[1], def, null); }
  // e3 (Crackling Emergence, Harmonious Emergence): "If enchanted land would be destroyed, instead sacrifice this Aura and that land
  // gains indestructible until end of turn": Game#umbraSave (auraSaveOf), the grant_keyword beside it that replacement's too
  if (a && a.kind === 'replacement' && auraSaveOf(def)) { for (const x of (a.effects || [])) if (x && x.op === 'grant_keyword' && /^that (?:land|creature|permanent) gains indestructible until end of turn$/.test(lc(x.text).trim())) x.rdBy = 'sacrifice_forced'; return set('by', { by: 'aura_save' }); }
  // a replacement's "instead" (rules.js) is not a sacrifice that runs
  // c5c34c (Devouring Hellion, Shimatsu the Bloodcloaked): "As ~ enters, [you may] sacrifice any number of <kind>. [If you do,] it enters
  // with [twice] that many +1/+1 counters on it.": devour's play (Game#_entered sacAnyEnter, read/replacement.js enters_sac_any)
  if (a && a.kind === 'replacement' && SAC_ANY.test(lc(at).trim())) { for (const x of a.effects || []) if (x && x !== e && x.op === 'put_counter') try { Object.defineProperty(x, 'rdBy', { value: 'sacrifice_forced', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } rd.form = 'by'; rd.by = 'enters_sac_any'; return rd; }
  if (a && a.kind === 'replacement') return unread('replacement: ' + (w || at));

  // e2 (Winnowing): "For each player, you choose a creature that player controls. Then each player sacrifices all other creatures
  // they control that don't share a creature type with the chosen creature they control.": a choice (not a target) for each
  // player, then each sacrifices at once the rest that share no creature type with theirs (effects.js 'winnow')
  if (/^for each player, you choose a creature that player controls\. then each player sacrifices all other creatures they control that don'?t share a creature type with the chosen creature they control\.?$/.test(at.trim())) return set('winnow', { who: 'each_player' });
  // T326: Balance / Magus of the Balance: "Each player chooses a number of lands they control equal to the number of lands
  // controlled by the player who controls the fewest, then sacrifices the rest. Players discard cards and sacrifice creatures the
  // same way.": each keeps as many as the player with the fewest has (keep.fewest, counted before anyone sacrifices); the lands
  // first, the creatures after the discard (read/discard.js keep 'fewest')
  // e3 (Balancing Act): the same with permanents ("… a number of permanents they control equal to the number of permanents controlled
  // by the player who controls the fewest, then sacrifices the rest. Each player discards cards the same way."): every permanent
  if (/^each player chooses a number of permanents they control equal to the number of permanents controlled by the player who controls the fewest, then sacrifices the rest\.?$/.test(w)) return set('rest', { who: 'each_player', keep: { fewest: true }, f: { types: ['permanent'] } });
  if (/\beach player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest\b/.test(at)) {
    if (/^each player chooses a number of lands they control (?:equal to the number of lands controlled by the player who controls the fewest, then|and) sacrifices the rest\.?$/.test(w)) return set('rest', { who: 'each_player', keep: { fewest: true }, f: { types: ['land'] } });
    if (/^players (?:discard cards and )?sacrifice creatures the same way\.?$|^players sacrifice creatures and discard cards the same way\.?$/.test(w)) return set('rest', { who: 'each_player', keep: { fewest: true }, f: { types: ['creature'] } });
  }
  // T179: "Each player sacrifices all other nonland permanents they control" / "Each player sacrifices all creatures they control
  // not chosen this way" after a "For each player, (you) choose ..." in the same ability (read/choose.js form 'spared'): the
  // choice is the keep (effects.js ctx.spared)
  { const m = /^(?:then )?each player sacrifices all (other nonland permanents|creatures) they control( not chosen this way)?$/.exec(w);
    if (m && (m[1] === 'creatures') === !!m[2] && a && (a.effects || []).some(x => x && x !== e && x.op === 'choose' && /^for each player, (?:you )?choose\b/i.test(String(x.text || '').trim())
      && (require('./choose').read(x, a, def) || {}).form === 'spared'))
      return set('spared_rest', { who: 'each_player', f: m[2] ? { types: ['creature'] } : { types: ['permanent'], text: 'nonland' } });
  }
  // "each player sacrifices all other creatures they control" with no choice before it (Bringer of the Last Gift): every creature
  // but this one (rd.other), each player's own
  if (/^(?:then )?each player sacrifices all other creatures they control$/.test(w) && !/\bchooses?\b/.test(at)) return set('all', { who: 'each_player', n: null, any: false, half: false, f: { types: ['creature'], controller: null }, other: true });
  // ---- "… then sacrifices the rest" (each chooser keeps something, the rest of the kind goes) ----
  // T326 (Mythos of Snapdax): "If {B}{R} was spent to cast this spell, you choose the permanents for each player instead": the
  // same sacrifice, you choosing what each player keeps (the branch runs it in place of the one before)
  const yourChoice = /^you choose the permanents for each player instead$/.test(w) && /\beach player chooses (?:an? [a-z, ]+?) from among the nonland permanents they control, then sacrifices the rest\b/.test(at);
  { const src = yourChoice ? at : /\bthe rest\b|\ball other creatures they control\b/.test(w) ? (/\bchooses?\b/.test(w) ? w : at) : null;
    const n = e.n && e.n.formula && /^the rest$/i.test(String(e.n.formula).trim());
    if (src || n) {
      const s = src || at;
      let m;
      if ((m = /each player chooses any number of creatures they control with total power (\d+) or less, then sacrifices all other creatures they control/.exec(s)))
        return set('rest', { who: 'each_player', keep: { power: +m[1] }, f: { types: ['creature'] } });
      // (trip3 Ajani, Nacatl Avenger: "Each opponent chooses …": each opponent)
      if ((m = /(each player|each opponent) chooses (an? [a-z, ]+?) from among the nonland permanents they control, then sacrifices the rest/.exec(s))) {
        const kinds = m[2].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.replace(/^an?\s+/, '').trim()).filter(Boolean);
        if (!kinds.every(k => TYPES.includes(k))) return unread(s);
        return set('rest', { who: m[1].replace(' ', '_'), keep: { kinds, chooser: yourChoice ? 'you' : undefined }, f: { types: ['permanent'], text: 'nonland' } });
      }
      // T326 (Cataclysm): "each player chooses from among the permanents they control an artifact, a creature, an enchantment, and a
      // land, then sacrifices the rest": one of each kind kept, every other permanent sacrificed
      if ((m = /each player chooses from among the permanents they control (an? [a-z, ]+?), then sacrifices the rest/.exec(s))) {
        const kinds = m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.replace(/^an?\s+/, '').trim()).filter(Boolean);
        if (!kinds.every(k => TYPES.includes(k))) return unread(s);
        return set('rest', { who: 'each_player', keep: { kinds }, f: { types: ['permanent'] } });
      }
      if ((m = /each player chooses an? (creature|planeswalker)(?: or (creature|planeswalker))? they control, then sacrifices the rest/.exec(s)))
        return set('rest', { who: 'each_player', keep: { n: 1, oneOf: true }, f: { types: [m[1], m[2]].filter(Boolean) } });
      // T326 (Global Ruin): "each player chooses from the lands they control a land of each basic land type, then sacrifices the rest":
      // as a party's, one land per basic land type kept (a land of two types keeps one place)
      if (/\beach player chooses from the lands they control a land of each basic land type, then sacrifices the rest/.test(s))
        return set('rest', { who: 'each_player', keep: { subs: ['plains', 'island', 'swamp', 'mountain', 'forest'] }, f: { types: ['land'] } });
      if (/\beach player chooses a party from among creatures they control, then sacrifices the rest/.test(s))
        return set('rest', { who: 'each_player', keep: { subs: ['cleric', 'rogue', 'warrior', 'wizard'] }, f: { types: ['creature'] } });
      if ((m = /\b(that player|target player|target opponent|each player|each opponent) chooses (up to )?(\w+) ([a-z ]+?) they control,? then sacrifices the rest/.exec(s))) {
        const k = num(m[3]), f = nounFilter(m[4]);
        if (!k || !f) return unread(s);
        const who = { 'that player': 'that_player', 'target player': 'target_player', 'target opponent': 'target_opponent', 'each player': 'each_player', 'each opponent': 'each_opponent' }[m[1]];
        return set('rest', { who, keep: { n: k, upTo: !!m[2] }, f });
      }
      if ((m = /\b(each opponent|each player|target opponent|target player) chooses a permanent they control of each permanent type and sacrifices the rest/.exec(s)))
        return set('rest', { who: m[1].replace(' ', '_'), keep: { kinds: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'] }, f: { types: ['permanent'] } });
      if (/puts? a vow counter on a creature they control and sacrifices the rest/.test(s)) return set('rest', { who: 'each_player', keep: { vowed: true }, f: { types: ['creature'] } });
      return unread(s);
    } }
  // "Each blocking creature is sacrificed by its controller" (Tide of War)
  if (who0 === 'any' && f0 && f0.all && /\bis sacrificed by its controller\b/.test(w + ' ' + at)) return set('each_ctl', { f: Object.assign({}, f0, { controller: null }) });
  // (e3 City in a Bottle: "Whenever one or more other nontoken permanents with a name originally printed in the Arabian Nights expansion are
  // on the battlefield, their controllers sacrifice them.": every such permanent, by its controller (state-triggers.js reads the state))
  { const om = /^whenever one or more other nontoken permanents (with a name originally printed in the (?:arabian nights|antiquities|homelands) expansion) are on the battlefield, their controllers sacrifice them$/.exec(w);
    if (om) return set('each_ctl', { f: { types: ['permanent'], token: false, other: true, text: om[1] } }); }
  // (e3 Golgothian Sylex: "Each nontoken permanent with a name originally printed in the Antiquities expansion is sacrificed by its controller": the data names each player)
  if (who0 === 'each_player' && f0 && /^each [^.]+ is sacrificed by its controller$/.test(w)) return set('each_ctl', { f: Object.assign({}, f0, { controller: null, all: true }) });

  // ---- a granted ability's quoted text (All creatures have "At the beginning of your upkeep, sacrifice this creature unless
  // you pay {1}."): the ability belongs to the permanent that has it, so "this creature" is that permanent (its source)
  { const qm = /\b(?:ha(?:s|ve)|gains?) "(.+?)"?\.?$/.exec(w); if (qm && /\bsacrific/.test(qm[1]) && !/\bsacrific/.test(w.slice(0, qm.index))) { w = qm[1].replace(/"$/, '').replace(/\.$/, ''); rd.granted = w; } }
  // a die-roll row ("1—9 | …") or an ability word ("Antimagic Cone — …")
  w = w.replace(/^\d+(?:—\d+)? \| /, '').replace(MN.HEAD, MN.cut);
  // "Choose an opponent. That player sacrifices …" (Myrkul's Edict): the chosen opponent is "that player"
  w = w.replace(/^choose an opponent\. (?=that player )/, '');
  // "Choose target creature that player controls. The player sacrifices that creature" (Ashling, Vaevictis, Star Athlete): the
  // target was chosen by the ability's targets; the sentence that sacrifices names it
  w = w.replace(/^(?:for each player, )?choose (?:up to one |two )?targets? [a-z ]+?(?: that player controls| controlled by the same player)?\. (?=(?:the player|those players|its controller|that player) )/, '');
  // "you may have target opponent sacrifice …" (Predatory Nightstalker): that player sacrifices, if you choose
  { const hm = /^you may have (target opponent|target player|each opponent|that player) sacrifice /.exec(w); if (hm) { w = hm[1] + ' sacrifices ' + w.slice(hm[0].length); rd.youMay = true; } }
  // "that player chooses and sacrifices one of those creatures" (Retribution, Barrin's Spite)
  w = w.replace(/ chooses and sacrifices /, ' sacrifices ');
  // "Any number of target players each lose 2 life and sacrifice a creature of their choice" (Priest of Forgotten Gods): a bare
  // "and / then sacrifice" continues its sentence's subject; only a sentence with no subject (an instruction) is "you".
  // A subject no row reads stays unread ("any number of target players": no multi-player choice for this part).
  { const cm = /^(?:and|then|, then) (may )?sacrifice (.+)$/.exec(w);
    const i = cm ? at.indexOf(w) : -1;
    if (cm && i > 0) {
      const sent = at.slice(0, i).split(/[.:\n]\s*/).pop().replace(/^(?:when|whenever|at the beginning of|if)\b[^,]*, /, '').trim();
      const sm = /^(each player|each opponent|target player|target opponent|that player|defending player|any number of target opponents each|any number of target players each|two target players each|each of up to \w+ target \w+|up to \w+ target \w+ each)\b/.exec(sent);
      if (sm) w = sm[1] + ' ' + (cm[1] || '') + 'sacrifices ' + cm[2];
    } }
  // T326: "you may sacrifice a Blood token. If you do, it gets +2/+2 until end of turn" filed as one sacrifice whose "if you do"
  // part is its sub (Bloodcrazed Socialite): the sacrifice is the first sentence (runList runs the sub after it)
  if (Array.isArray(e.sub) && e.sub.length && /\. if you do, [^.]+$/.test(w)) { w = w.replace(/\. if you do, [^.]+$/, ''); rd.ifDoSub = true; }
  // ---- lead-ins the flow reads, and timing ----
  w = w.replace(/^(?:if you do|if they do|when you do|then|and|if you lose the flip|if you win the flip|otherwise),? /, '').replace(/^(?:then )/, '');
  // T326 (To the Slaughter): "Delirium — If …, instead that player sacrifices …": the branch's sacrifice in place of the one before it (runList's instead)
  if (/^instead (?:that player|each player|each opponent|target player|target opponent) sacrifices\b/.test(w)) { w = w.slice(8); rd.instead = true; }
  // (and "sacrifices a creature and a planeswalker of their choice": one of each kind, effects.js eachKinds)
  // (Release: "an artifact, a creature, an enchantment, a land, and a planeswalker of their choice": a comma list, one of each)
  { const ek = /\bsacrifices? (an? [a-z]+(?:, an? [a-z]+)*,? and an? [a-z]+) of their choice$/.exec(w);
    const ks = ek ? ek[1].split(/,? and |, /).map(x => x.replace(/^an? /, '')) : [];
    if (ks.length >= 2 && new Set(ks).size === ks.length && ks.every(k => TYPES.includes(k))) rd.eachKinds = ks; }
  if (/^if [^,]+, (?:you may )?(?:[a-z' ]+ )?sacrific/.test(w)) { w = w.replace(/^if [^,]+, /, ''); rd.branchLead = true; }
  // b70 (Eye of Jace: "… sacrifice this artifact, it deals 2 damage to each opponent, and you gain 2 life"): the clause after the
  // sacrifice is the data's next step (a damage); the sacrifice is the words before it
  { const dm = /^(sacrifice (?:this (?:artifact|creature|enchantment|permanent|land)|~)), (?:then )?it deals \d+ damage to .+$/.exec(w);
    if (dm && a && Array.isArray(a.effects) && a.effects.flatMap(y => [y].concat((y && y.sub) || [])).some(y => y && y !== e && y.op === 'damage')) w = dm[1]; }
  // a trigger head left in the clause ("at the beginning of your upkeep, sacrifice this creature")
  w = w.replace(/^(?:when|whenever|at the beginning of(?! (?:the|your) next (?:end step|upkeep|cleanup step), )|at end of)\b[^,]*, (?:if [^,]*, )?(?=(?:you may |then )?(?:sacrific\w*|each|target|that|its|any|defending|you|enchanted)\b)/, '');
  // T326: "Sacrifice it at the beginning of the next end step if it has mana value 3 or less" (Angrath, the Flame-Chained):
  // the condition is checked as it is sacrificed (rd.mvIf { op, n }: effects.js, the anaphor form)
  { const mm = / if it has mana value (\d+) or (less|greater|more)$/.exec(w);
    if (mm) { rd.mvIf = { op: mm[2] === 'less' ? '<=' : '>=', n: +mm[1] }; w = w.slice(0, mm.index); } }
  { const tm = /(?:^| )at (end of combat|the beginning of (?:the|your) next (?:end step|upkeep|cleanup step)|the beginning of the end step|end of turn)$/.exec(w)
      || /^at (end of combat|the beginning of (?:the|your) next (?:end step|upkeep|cleanup step)), /.exec(w);
    const tc = /^(?:at )?(end of combat|the beginning of (?:the|your) next (?:end step|upkeep|cleanup step))$/.exec(cond);
    const t = (tm && tm[1]) || (tc && tc[1]);
    if (t) {
      rd.when = /combat/.test(t) ? 'combat' : /cleanup/.test(t) ? 'cleanup' : /upkeep/.test(t) ? (/your/.test(t) ? 'yourUpkeep' : 'upkeep') : /your next/.test(t) ? 'yourEnd' : 'end';
      if (tc && (!tm || tm[1] === tc[1])) rd.condRead = true;   // (c5c34c Gemini Engine: the words and the data's condition both say the timing)
      if (tm) w = (tm.index === 0 ? w.slice(tm[0].length) : w.slice(0, tm.index)).trim();
    } else if (e.duration === 'eot' && /\bnext end step\b/.test(at) && !/\bat the beginning of\b/.test(w)) rd.when = 'end';
  }
  // "Each opponent loses 3 life unless that player sacrifices a nonland permanent of their choice or discards a card"
  // (Torment of Hailfire): this effect is the sacrifice the punisher names (the data made it an option of its own)
  { const pm = /^(?:each opponent|target opponent|each player|target player)\b[^,]*? unless (?:that player|they) sacrifices? (.+?)(?: or (?:discards?|loses?|pays?)\b.*)?$/.exec(w);
    const WW = { each_opponent: 'each opponent', target_opponent: 'target opponent', each_player: 'each player', target_player: 'target player' };
    if (pm && !own0(e) && WW[who0]) { w = WW[who0] + ' sacrifices ' + pm[1]; rd.punisher = true; }
    // the effect's own words are only the punisher's alternative ("unless that player sacrifices a creature of their choice")
    const um0 = /^unless (?:that player|they) sacrifices? (.+?)(?: or (?:discards?|loses?|pays?)\b.*)?$/.exec(w);
    // (which of the two happens is the punished player's choice; no part makes that choice yet: a punisher part)
    if (um0) return unread('punisher: ' + w); }
  // "unless …" is the flow's (runList reads the condition / oppTax); keep the clause before it
  { const um = / unless (.+)$/.exec(w); if (um) { rd.unless = um[1]; w = w.slice(0, um.index); } }
  // T326 (Tariff): "… unless they pay that creature's mana cost": the chosen creature's own cost, paid by its controller instead (effects.js
  // sacrifice_forced rd.payOwnCost; the AI pays when it can)
  if (rd.unless && /^they pay that creature'?s mana cost$/.test(rd.unless.trim())) { rd.payOwnCost = true; rd.condRead = true; delete rd.unless; }
  if (rd.unless && /\bthat creature'?s mana cost\b/.test(rd.unless)) return unread('punisher: ' + w + ' unless ' + rd.unless);   // Tariff: the sacrificed creature's own cost (P33)
  if (/\bunless\b/.test(cond) && !rd.unless) rd.unless = cond.replace(/^unless /, '');
  // e3e415 (Elder Spawn): "At the beginning of your upkeep, unless you sacrifice an Island, sacrifice this creature and it deals 6 damage to you."
  // filed as an unless_pick branch holding this sacrifice: the clause left is the trigger's head and the "unless" the rest; this one is
  // "sacrifice this creature" (the branch asks for the Island)
  { const um = /^(?:at the beginning of [^,]+|when(?:ever)? [^,]+),?$/.test(w.trim()) && rd.unless && /^you sacrifice an? [a-z ]+?, (sacrifice this (?:creature|permanent|artifact|enchantment))\b/.exec(rd.unless);
    if (um) { w = um[1]; delete rd.unless; } }
  // e3e415 (Phantasmal Sphere): "At the beginning of your upkeep, put a +1/+1 counter on this creature, then sacrifice this creature …" taken
  // whole as this effect's clause: the trigger's words and the effect before it (the ability's own put_counter) are not this one's
  { const lm = !lc(e.text) && /^(?:at the beginning of [^,]+|when(?:ever)? [^,]+), (put|draw|gain|create|untap|tap)\b[^,]*, then (sacrifice .+)$/.exec(w);
    const OPV = { put: 'put_counter', draw: 'draw', gain: 'gain_life', create: 'create_token', untap: 'untap', tap: 'tap' };
    if (lm && listOf(a && a.effects, []).some(x => x && x !== e && x.op === OPV[lm[1]])) w = lm[2]; }
  // a second action the data holds as its own effect ("sacrifice it and draw two cards", "…, then draw a card")
  w = w.replace(/,? (?:and|then) (?:you )?(?:draw|gain|create|destroy|return|put|it deals|deals|exile|search|scry|mill|untap|tap|lose)\b.*$/, '');
  // "Target player loses 1 life, discards a card, then sacrifices a permanent" (Undercity Plague): a third-person verb with
  // no subject continues the sentence's subject, which the data names.
  { const SUBJ = { each_opponent: 'each opponent', target_opponent: 'target opponent', each_player: 'each player', target_player: 'target player' };
    if (/^(?:may )?sacrifices /.test(w) && SUBJ[who0]) w = SUBJ[who0] + ' ' + w; }
  // "Each opponent who lost life this turn sacrifices …" (Papalymo Totolymo): only those players (Game#lostThisTurn, read
  // as it resolves); the data's condition "who lost life this turn" is these words
  { const lm = /^(each opponent|each player) who lost life this turn /.exec(w);
    if (lm) { w = lm[1] + ' ' + w.slice(lm[0].length); rd.lostLife = true; if (/^who lost life this turn$/.test(cond)) rd.condRead = true; } }
  rd.words = w;
  // T326 (Killing Wave): "For each creature, its controller sacrifices it unless they pay X life.": each controller, creature by
  // creature, pays X life or sacrifices it (effects.js 'each_unless_life'); the unless is this reading's own
  if (/^for each creature, its controller sacrifices it$/.test(w) && rd.unless && /^they pay (x|\d+) life$/.test(rd.unless)) {
    const lm = /^they pay (x|\d+) life$/.exec(rd.unless); rd.condRead = true; return set('each_unless_life', { life: lm[1] === 'x' ? 'x' : +lm[1], who: 'each_player' }); }

  // ---- who ----
  const WHO = [
    [/^(?:you )?(may )?sacrifices? /, 'you'],
    [/^each player (may )?sacrifices? /, 'each_player'],
    [/^(?:choose an opponent\. )?you and that (?:player|opponent) each (may )?sacrifices? /, 'you_and_chosen'],   // Infernal Offering
    [/^(?:each opponent|each other player|each foe) (may )?sacrifices? /, 'each_opponent'],
    [/^target player (may )?sacrifices? /, 'target_player'],
    [/^target opponent (may )?sacrifices? /, 'target_opponent'],
    [/^any number of target opponents each (may )?sacrifices? /, 'target_opponents'],
    // T112: "Any number of target players each lose 2 life and sacrifice a creature of their choice" (Priest of Forgotten Gods):
    // the players the lose_life just before it chose on announcement (effects.js tpOf; e.rdTpOf set below), nobody else
    [/^any number of target players each (may )?sacrifices? /, 'target_players_of'],
    [/^(?:that player|they|the player|that opponent|the chosen player|those players) (may )?sacrifices? /, 'that_player'],
    [/^defending player (may )?sacrifices? /, 'defending'],
        [/^(?:its controller|that creature'?s controller|that permanent'?s controller|that land'?s controller|the creature'?s controller|enchanted (?:creature|permanent|land)'?s controller|the controller of [a-z' ]+?|this (?:aura|creature)'?s controller|their controller) (may )?sacrifices? /, 'controller'],
    [/^target (?:creature|permanent|artifact|land|artifact creature|nonland permanent|enchantment)'?s controller (may )?sacrifices? /, 'controller'],
    [/^that source'?s controller (may )?sacrifices? /, 'source_ctl'],
    [/^that spell or ability'?s controller (may )?sacrifices? /, 'targeter'],   // T326 (Lava Runner): a becomes_target trigger's targeting player (evt.caster; effects.js runList)
    [/^(?:any|an) opponent (may )?sacrifices? /, 'any_opp'],
    [/^any player (may )?sacrifices? /, 'any_player'],
  ];
  let who = null, rest = null;
  for (const [re, k] of WHO) { const m = re.exec(w); if (m) { who = k; rd.may = !!m[1]; rest = w.slice(m[0].length); break; } }
  // e2 (Canoptek Wraith): "you may pay {3} and sacrifice it" on the creature's own trigger: the mana is paid, then it is sacrificed
  // (effects.js sacrifice_forced 'self' payFirst); "if you do" after it holds only when both were done
  // T326 (Three Dog, Galaxy News DJ): "Whenever you attack, you may pay {2} and sacrifice an Aura attached to ~. When you sacrifice an
  // Aura this way, …": the mana, then one Aura attached to this permanent (effects.js sacrifice_forced 'attached_aura'; ctx.sacAura for the
  // reflexive part, read/repeat_for_each.js sac_aura_each)
  { const pm = /^(?:you may )?(?:pay ((?:\{[0-9wubrgc]\})+) and )?sacrifice an aura attached to ([^.]+)$/.exec(w);
    const cm = a && a.trigger && /^whenever you attack, you may pay ((?:\{[0-9wubrgc]\})+) and sacrifice an aura attached to ([^.]+)\. when you sacrifice an aura this way, /.exec(at);
    if (pm && cm && (pm[2] === cm[2]) && [nm0(def), nm0(def) && nm0(def).split(/,| the | of /)[0].trim(), '~', 'this creature'].includes(pm[2])) return set('attached_aura', { who: 'you', may: true, payFirst: cm[1].toUpperCase() }); }
  { const pm = /^(?:you may )?pay ((?:\{[0-9wubrgc]\})+) and sacrifice (?:it|this creature)$/.exec(w); if (pm && a && a.trigger && /\byou may pay /.test(lc(a.text))) return set('self', { who: 'you', may: true, payFirst: pm[1].toUpperCase() }); }
  // T217: "you may sacrifice two Blood tokens. If you do, …" (Strefan): an optional sacrifice of more than one is done whole or not
  // at all (with one Blood token you can't choose to sacrifice two, so "if you do" is false): rd.whole
  { const wm = /^you may sacrifice (two|three|four|five|six|seven) /.exec(w) || (who === 'you' && /^sacrifice (two|three|four|five|six|seven) /.test(w) && new RegExp('\\byou may ' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(lc(a && a.text)) ? [] : null);
    if (wm) rd.whole = true; }
  if (who === 'that_player' && /^choose an opponent\. (?:that player|they|that opponent) /.test(String(rd.own || ''))) who = 'chosen_opp';   // T25: "Choose an opponent. That player sacrifices" (Myrkul's Edict): chosen as it resolves
  // "sacrifice it" with no words at all: the data's own fields
  if (!who && !w) {
    if (f0 && f0.or_self && !f0.types && !f0.sub && !f0.text) return set('self', { who: 'you' });
    return unread('(no words)');
  }
  if (!who) return unread(w);
  if (who === 'target_players_of') {
    const effs = (a && Array.isArray(a.effects)) ? a.effects : [], i = effs.indexOf(e), prev = i > 0 ? effs[i - 1] : null;
    if (!(prev && prev.op === 'lose_life' && /^any number of target players each lose\b/i.test(String(prev.text || '').trim()) && /^and sacrifice /i.test(String(e.text || '').trim()))) return unread(w);
    Object.defineProperty(e, 'rdTpOf', { value: prev, enumerable: false, configurable: true, writable: true });
  }
  if (/^target (?:creature|permanent|artifact|land|artifact creature|nonland permanent|enchantment)'?s controller/.test(w)) rd.targetCtl = true;

  // ---- what ----
  rest = rest.replace(/ (?:of their choice|of his or her choice)\b/, '').replace(/,$/, '').trim();
  // T326 (Labyrinth Raptor): "defending player sacrifices a creature of their choice that's blocking it": one of the creatures
  // blocking the trigger's attacker (effects.js candsOf rd.blockingEvt)
  if (who === 'defending' && /^a creature that'?s blocking it$/.test(rest) && a && a.trigger && /blocked/.test(String(a.trigger.event || ''))) return set('choose', { who, n: 1, any: false, half: null, f: { types: ['creature'], controller: null }, blockingEvt: true });
  // the source / an anaphor
  const nm = def && def.name ? lc(String(def.name).split(' // ')[0]) : null, short = nm ? nm.split(/,| the | of /)[0].trim() : null;
  if (SELF_NOUN.test(rest) || /^(?:her|him)$/.test(rest) || (nm && (rest === nm || rest === short))) return set('self', { who });
  // "sacrifice enchanted creature" / "equipped creature": the permanent this Aura or Equipment is attached to
  if (/^(?:enchanted|equipped) (?:creature|permanent|land|artifact)$/.test(rest)) return set('that', { who, of: 'host' });
  { const am = /^(it|them|that creature|that token|those tokens|the token|the tokens|the creature|those creatures|that permanent|those permanents|that land|those lands|that artifact|the copy|that card|all tokens created this way)$/.exec(rest);   // (T326 Stangg, Echo Warrior: "all tokens created this way", the ability's tokens, ctx.last)
    if (am) {
      const base = rd.granted || at, before = base.slice(0, Math.max(0, base.indexOf(w.slice(0, 14))));
      const made = /\bcreates?\b|\bputs? [^.]*onto the battlefield\b|\breturns? [^.]*to the battlefield\b|\bgains? control\b|\bexchange control\b/.test(before) && !/\bthis aura leaves\b|\bthis enchantment leaves\b/.test(before);
      // the trigger's head: "When this creature becomes the target …" / "When the sixth plan counter is put on this enchantment"
      // is about this permanent, so "it" is this permanent
      const head = (/^(?:when|whenever|at)\b[^,]*(?:, if [^,]*)?/.exec(before) || [''])[0];
      const selfHead = /^(?:when|whenever) (?:this (?:creature|enchantment|artifact|aura|land|permanent|equipment|vehicle)|~)(?!\w)/.test(head) || /\bon this (?:creature|enchantment|artifact|land|permanent)$/.test(head)
        || (nm && (head.startsWith('when ' + nm) || head.startsWith('whenever ' + nm) || (short && (head.startsWith('when ' + short + ' ') || head.startsWith('whenever ' + short + ' ')))));
      const body = before.slice(head.length);
      let of = made ? 'last' : /\btarget\b/.test(body) ? 'target' : 'evt';
      const otherSubj = /\b(?:another|an? (?!opponent|player)|one or more|enchanted|equipped|each)\b/.test(head.replace(/^(?:when|whenever|at)\b/, ''));
      if (!made && /\b(?:enchanted|equipped) creature\b/.test(head) && /^(?:it|that creature)$/.test(am[1])) return set('that', { who, of: 'host' });
      // T175: "Whenever this Equipment becomes unattached from a permanent, sacrifice that permanent" (Grafted Exoskeleton): the
      // permanent it left (the event's object), not the Equipment
      if (!made && /\bbecomes unattached from an? (?:permanent|creature)$/.test(head) && /^(?:that permanent|that creature|it)$/.test(am[1])) return set('that', { who, of: 'evt' });
      if (!made && !/\btarget\b/.test(body) && (selfHead || (/\bthis (?:creature|enchantment|artifact|aura|land|permanent|equipment|vehicle)\b|~/.test(head) && !otherSubj)) && who === 'you' && /^(?:it|that creature|that permanent)$/.test(am[1])) return set('self', { who });
      if (/^the controller of the permanent it becomes$/.test((/^(.*?) (?:may )?sacrifices /.exec(w) || [])[1] || '')) return set('self', { who });
      if (who === 'controller' && (/\b(?:this aura|this enchantment) leaves the battlefield\b/.test(before + ' ' + at) || /^enchanted /.test(w))) of = 'host';
      if (who === 'controller' && rd.targetCtl) of = 'target';
      // "sacrifice it" in an ability with nothing before it that "it" could be: the source (the data says so too)
      if (am[1] === 'it' && !made && !/\btarget\b/.test(before) && f0 && f0.or_self && who === 'you') return set('self', { who });
      if (am[1] === 'it' && of === 'evt' && who === 'you' && !(a && a.kind === 'triggered')) return set('self', { who });
      // T162: "This Aura's controller sacrifices it" (Soul Ransom: an ability its opponents activate): the source, by its controller
      if (am[1] === 'it' && of === 'evt' && who === 'controller' && !made && !(a && a.kind === 'triggered') && /^this (?:aura|creature|artifact|enchantment|permanent)'s controller (?:may )?sacrifices it$/.test(w.trim())) return set('self', { who });
      // e3e415 (Goblin Ski Patrol): "{1}{R}: This creature gets +2/+0 and gains flying. Its controller sacrifices it at the beginning of
      // the next end step.": an activated ability about this creature: "it" is the source, by its controller
      if (am[1] === 'it' && of === 'evt' && who === 'controller' && !made && a && a.kind === 'activated' && /^its controller sacrifices it\b/.test(w.trim()) && /^(?:\{[^}]*\}[^:]*: )?this creature gets\b/.test(before.trim())) return set('self', { who });
      return set('that', { who, of, plural: /^(them|those|the tokens)/.test(am[1]) });
    } }
  // "one of them" of two targets (Incriminate, Retribution, Barrin's Spite): their controller sacrifices one of the targets
  if (/^one of (?:them|those creatures|those permanents)$/.test(rest) && /\btarget\b/.test(at)) return set('that', { who, of: 'target', plural: true, oneOf: true });
  // "the creature they control with the greatest mana value" (Tariff): an edict of one with the greatest of its kind
  rest = rest.replace(/^the (creature|land|artifact|permanent) (?:they control |you control )?with the (greatest|least|highest|lowest) (power|mana value)$/, 'a $1 with the $2 $3 among $1s they control');
  // "sacrifice all lands you control" / "each player sacrifices all creatures they control"
  let n = null, any = false, half = null, all = false;
  let m;
  if ((m = /^(?:all|each) (other )?(.+)$/.exec(rest))) { all = true; rest = m[2]; if (m[1]) rd.other = true; }
  else if ((m = /^any number of (.+)$/.exec(rest))) { any = true; rest = m[1]; }
  else if ((m = /^up to (one|two|three|four|five|\d+) (.+)$/.exec(rest)) && who === 'you') { any = true; rd.upTo = num(m[1]); rest = m[2]; }   // T217: "you may sacrifice up to three Zombies" (Ravenous Rotbelly): any number up to N
  else if ((m = /^half (?:the|of the)? ?(.+?)(?:,)? rounded (up|down)$/.exec(rest)) || (m = /^half (?:the|of the)? ?(.+?)$/.exec(rest))) { half = m[2] || (/\bround (?:each |all halves )?up\b|\bround up each time\b/.test(at) ? 'up' : 'down'); rest = m[1].replace(/,? rounded (?:up|down)$/, ''); }   // (b35 Fraying Omnipotence: "Round up each time." a sentence of its own)
  else if ((m = /^(a|an|one|another|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|\d+|x|that many) (.+)$/.exec(rest))) {
    n = m[1] === 'x' || m[1] === 'that many' ? null : num(m[1]); rest = m[2]; if (m[1] === 'another') rd.other = true;
    // "… a permanent of their choice for each soot counter on this artifact" (Smokestack): the data split the count off this
    // clause and holds it as the effect's amount
    if (n === 1 && e.n && e.n.kind !== 'fixed' && /\bfor each\b/.test(String(e.n.formula || '')) && /\bfor each\b/.test(at)) n = null;
    if (n == null && !e.n) return unread(w);
  } else return unread(w);
  rest = rest.replace(/ (?:of their choice|of his or her choice)\b/, '').replace(/^other /, () => { rd.other = true; return ''; });
  // "for each soot counter on this artifact" (Smokestack): the data's count is the amount
  { const fm = / for each (.+)$/.exec(rest); if (fm) { if (!e.n || e.n.kind === 'fixed') return unread(w); rest = rest.slice(0, fm.index); n = null; } }
  // "with the greatest power among creatures they control" (Myrkul's Edict, Crackling Doom); "least power"
  { const gm = / (?:they control )?with the (greatest|least|highest|lowest) (power|mana value|toughness) among ([a-z ]+?) (?:they control|that player controls|they controlled)$/.exec(rest);
    if (gm) {
      const pool = gm[3].replace(/ and /g, ' or ').split(/ or /).map(x => x.trim().replace(/s$/, ''));
      if (!pool.every(p => TYPES.includes(p)) || gm[2] === 'toughness') return unread(w);
      rd.gm = { stat: gm[2] === 'power' ? 'power' : 'mv', least: /least|lowest/.test(gm[1]), pool };
      rest = rest.slice(0, gm.index);
    } }
  rest = rest.replace(/ (?:they|you|that player) controls?$/, '').replace(/ (?:they|you) control (?:but don'?t own)$/, () => { rd.notOwn = true; return ''; }).trim();
  if (/ that are one or more colors$/.test(rest) && f0 && (f0.colors || []).length === 5) rest = rest.replace(/ that are one or more colors$/, '');
  if (/ that shares a card type with it$/.test(rest)) { rd.sharesWith = 'evt'; rest = rest.replace(/ that shares a card type with it$/, ''); }
  // T326 (Fatal Grudge): "… that shares a card type with the sacrificed permanent": the permanent sacrificed to cast it (sacrificedFor)
  // T326 (Spirit-Sister's Call): "a permanent that shares a card type with the chosen card" (the ability's target, a card in a graveyard)
  if (/ that shares a card type with the chosen card$/.test(rest) && /\bchoose target [a-z ]*card in your graveyard\b/.test(at)) { rd.sharesWith = 'chosen'; rest = rest.replace(/ that shares a card type with the chosen card$/, ''); }
  if (/ that shares a card type with the sacrificed permanent$/.test(rest)) { rd.sharesWith = 'sac'; rest = rest.replace(/ that shares a card type with the sacrificed permanent$/, ''); }
  if (/ other than /.test(rest)) {
    // e2 (Dire Blunderbuss): an ability an Equipment grants, "… other than Dire Blunderbuss": by a face's own name, neither the
    // object it is on nor the card that grants it (ctx.grantor: Game queues a granted trigger with its granting object)
    { const names = def && def.name ? [...new Set([def.name, def.frontName].concat(String(def.name).split(' // ')).filter(Boolean).map(x => lc(x)))] : [];
      const nmHit = names.find(n => rest.endsWith(' other than ' + n));
      if (nmHit) { rd.notGrantor = true; rest = rest.slice(0, rest.length - (' other than ' + nmHit).length); } }
    const om = !rd.notGrantor && / other than (this creature|this artifact|~|it|enchanted creature|that creature or this equipment)$/.exec(rest);
    if (!rd.notGrantor && !om) return unread(w);
  }
  if (!rd.notGrantor && / other than /.test(rest)) {
    const om = / other than (this creature|this artifact|~|it|enchanted creature|that creature or this equipment)$/.exec(rest);
    // (T326, Saw: "other than that creature or this Equipment": neither the equipped creature the trigger is about nor the Equipment)
    if (om[1] === 'that creature or this equipment') { if (!(a && a.trigger && /\bequipped creature\b/.test(at))) return unread(w); rd.notHost = true; rd.other = true; }
    else if (om[1] === 'enchanted creature') rd.notHost = true; else rd.other = true;
    rest = rest.slice(0, om.index);
  }
  // c5 (Exile into Darkness): "a creature of their choice with mana value 3 or less": the data's own mv_cmp (F.matches), the words
  // only repeat it
  { const mm = / with mana value (\d+) or (less|greater)$/.exec(rest);
    if (mm && f0 && f0.mv_cmp && f0.mv_cmp.n === +mm[1] && f0.mv_cmp.op === (mm[2] === 'less' ? '<=' : '>=')) rest = rest.slice(0, mm.index); }
  if (/\b(?:at random|chosen|named|with the same|that shares?|that'?s blocking|blocking it|with flying|with power|with mana value|with toughness|that (?:was|were|is|are|attacked|dealt|entered))\b/.test(rest)) {
    // only the qualifiers filter.js reads on the data's own filter text
    if (!(f0 && f0.text && rest.includes(lc(f0.text).replace(/ (?:of their choice|of his or her choice)\b/, '').replace(/^(?:a|an) /, '')) && !qualifierUnread(f0))) return unread(w);   // (P30: Witch-king's "of their choice" is cut from rest above)
  }
  // "a Plains or a white permanent" (Omen of Fire): either kind, `anyOf`; a count "for each white permanent they control" is
  // each sacrificing player's own (`nPer`)
  { const om = /^([a-z]+) or an? (white|blue|black|red|green) permanent$/.exec(rest);
    const cap = om && om[1].charAt(0).toUpperCase() + om[1].slice(1);
    if (om && (subs().has(cap) || ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(cap))) {
      const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[om[2]];
      if (n == null && !(/\bfor each\b[^.]*\bthey control\b/.test(w) && e.n && e.n.kind === 'count' && e.n.of)) return unread(w);
      return set(all ? 'all' : 'choose', { who, n, any, half, f: { types: ['permanent'], controller: null }, anyOf: [{ sub: [cap] }, { colors: [C] }], nPer: n == null && e.n && e.n.kind === 'count' && e.n.of ? Object.assign({}, e.n.of, { text: undefined, controller: null }) : null });
    } }
  // T3: "any number of artifacts, enchantments, and/or tokens" (Lich-Knights' Conquest): a permanent of any of those kinds
  // (`anyOf`; a token is any token permanent)
  // (T326 Wave of Vitriol: "all artifacts, enchantments, and nonbasic lands": a nonbasic land among them; the data's own text
  // "nonbasic lands (artifacts and enchantments unrestricted)" only says the same)
  { const lm = /^((?:[a-z]+s, )+)(?:and\/or|or|and) ((?:nonbasic )?[a-z]+s)$/.exec(rest);
    const K = { artifacts: { types: ['artifact'] }, enchantments: { types: ['enchantment'] }, creatures: { types: ['creature'] }, lands: { types: ['land'] }, 'nonbasic lands': { types: ['land'], text: 'nonbasic' }, planeswalkers: { types: ['planeswalker'] }, tokens: { token: true } };
    const ws = lm ? lm[1].split(/,\s*/).filter(Boolean).concat([lm[2]]) : null;
    if (ws && ws.length >= 3 && ws.every(x => K[x]) && (!f0 || !f0.text || /sacrific|,|\bunrestricted\)/.test(lc(f0.text)) || !f0.types)) return set(all ? 'all' : 'choose', { who, n, any, half, f: { types: ['permanent'], controller: who === 'you' ? 'you' : null }, anyOf: ws.map(x => K[x]) }); }
  // trip3 (West Wind Avatar): "a token or a land": a permanent of either kind (anyOf, the K kinds above)
  { const tm = /^(token|land|creature|artifact|enchantment|planeswalker) or an? (token|land|creature|artifact|enchantment|planeswalker)$/.exec(rest);
    const K1 = { token: { token: true }, land: { types: ['land'] }, creature: { types: ['creature'] }, artifact: { types: ['artifact'] }, enchantment: { types: ['enchantment'] }, planeswalker: { types: ['planeswalker'] } };
    if (tm && tm[1] !== tm[2] && n != null) return set(all ? 'all' : 'choose', { who, n, any, half, f: { types: ['permanent'], controller: who === 'you' ? 'you' : null }, anyOf: [K1[tm[1]], K1[tm[2]]] }); }
  // the filter: the data's object when it says what kind, else the noun
  let f;
  const fromNoun = nounFilter(rest);
  if (f0 && (f0.types || f0.sub) && !f0.or_self) {
    f = Object.assign({}, f0);
    if (fromNoun && fromNoun.token === false && f.token == null) f.token = false;
    if (fromNoun && fromNoun.text && !f.text) f.text = fromNoun.text;
    // the data's own text that only repeats the choice ("of their choice", "that player's choice") is not a qualifier
    if (f.text && /^(?:of their choice|that player'?s choice|their choice|attacking creature of their choice)$/.test(lc(f.text))) f.text = /^attacking/.test(lc(f.text)) ? 'attacking' : null;
    if (f.text && /\bsacrific/.test(lc(f.text))) f.text = fromNoun ? fromNoun.text || null : null;
    if (f.text && fromNoun && lc(f.text).replace(/ of their choice$/, '') === lc(rest)) f.text = fromNoun.text || null;   // ("nonland permanent of their choice")
    if (f.text && rd.sharesWith && /shares a card type/.test(lc(f.text))) f.text = null;
  } else if (fromNoun) f = fromNoun;
  else return unread(w);
  if (f0 && (f0.colors || []).length === 5 && !f.colors) f.colors = f0.colors;
  if (f.text && rd.gm && /\b(?:with )?the (?:greatest|least)\b/.test(lc(f.text))) f.text = null;   // (T217: the data drops "with": Gix's Command)
  // T219: the data files "base power or toughness 1 or less" as a power comparison too; the words (filter.js) are the whole test
  if (f.text && f.power_cmp && /\bwith base power or toughness \d+ or less\b/.test(lc(f.text))) { f = Object.assign({}, f); delete f.power_cmp; }
  if (f.text) { const q = qualifierUnread(f); if (q) return unread('qualifier: ' + q); }
  if (who !== 'you') f.controller = null;
  if (f.or_self) delete f.or_self;
  return set(all ? 'all' : 'choose', { who, n, any, half, f });
}

function walkAbility(a, def) {
  const list = listOf(a.effects, []);
  const ss = list.filter(e => e.op === 'sacrifice_forced');
  if (!ss.length) return;
  const cl = clausesOf(a.text), used = new Set();
  for (const e of ss) { const own = lc(e.text).replace(/\.$/, ''); if (!own || !/\bsacrific/.test(own)) continue; const i = cl.findIndex((c, k) => !used.has(k) && c.includes(own.slice(0, 16))); if (i >= 0) used.add(i); }
  let k = 0;
  for (const e of ss) {
    let c = null;
    // T217: the effect's own words that only end the clause ("a creature of their choice", Savra): the clause that holds them
    // (not the trigger's own "whenever you sacrifice …" sentence before it)
    { const own = lc(e.text).replace(/\.$/, ''); const j = own && !/\bsacrific/.test(own) ? cl.findIndex((x, q) => !used.has(q) && x.includes(own) && /\bsacrifices? /.test(x.split(own)[0].split(/, /).pop() || '')) : -1; if (j >= 0) { used.add(j); c = cl[j]; } }
    // T326 (Ashling, the Limitless): an effect with no words whose next clause is the trigger's own "whenever you sacrifice …, <no
    // sacrifice>" sentence: the first later clause that does sacrifice ("… sacrifice it unless you pay {W}{U}{B}{R}{G}")
    if (c == null && !/\bsacrific/.test(lc(e.text))) { while (k < cl.length && used.has(k)) k++;
      const body = x => x.replace(/^(?:when|whenever)\b[^,]*, /, '');
      if (k < cl.length && /^whenever you sacrifice\b/.test(cl[k]) && !/\bsacrific/.test(body(cl[k]))) { const j = cl.findIndex((x, q) => q > k && !used.has(q) && /\bsacrific/.test(body(x))); if (j >= 0) { used.add(j); c = cl[j]; } }
      if (c == null && k < cl.length) { used.add(k); c = cl[k++]; } }
    read(e, a, def, c);
    // "Each player chooses …, then sacrifices the rest": the choose before it is this sacrifice's (it says what is kept)
    const rd = e.rd, pv = list[list.indexOf(e) - 1];
    if (rd && rd.form === 'rest' && pv && pv.op === 'choose') pv.rdBy = 'sacrifice_forced';
  }
  // T226: "<player> sacrifices a creature of their choice. If they can't, …. Then repeat this process for an enchantment and a
  // planeswalker." (Invoke Despair): the data unrolls the repeats as sacrifice_forced ops (the first with the repeat words, the
  // rest with none) whose object names the card type, each followed by its own copy of the branch: each is the first
  // sacrifice read again for its own card type
  if (/\bthen repeat this process for an? [a-z]+(?:, an? [a-z]+)*,? and an? [a-z]+\b/.test(lc(a.text)) && ss[0].rd && !ss[0].rd.unread && ss[0].rd.form === 'choose') {
    const base = ss[0], bt = base.target || {}, rep = ss.slice(1);
    if (rep.length && rep.every(e => (!e.text || /^then repeat this process\b/i.test(e.text)) && e.target && e.target.who === bt.who && e.target.object && Array.isArray(e.target.object.types) && e.target.object.types.length === 1 && TYPES.includes(e.target.object.types[0])))
      for (const e of rep) e.rd = Object.assign({}, base.rd, { key: e.rd ? e.rd.key : base.rd.key, own: lc(e.text), words: lc(e.text) || 'repeat: ' + e.target.object.types[0], f: { types: e.target.object.types.slice() }, repeatOf: true, unread: undefined });
  }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities', 'cmdAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
  def.rdSac = protectOf(def);
}

// The rules a permanent prints about being sacrificed (read once, def.rdSac; Game#sacrifice reads it):
//   self      "This artifact can't be sacrificed" / "<Name> … can't be sacrificed" (Hithlain Rope, Alexios)
//   fromOpps  "Spells and abilities your opponents control can't cause you to sacrifice permanents" (Sigarda, Tajuru Preserver)
//   trigTokens "Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control" (The Master, Multiplied)
const PROTECT = [
  [/^(?:this (?:artifact|creature|permanent|enchantment|land)|~) can'?t be sacrificed\.?$/, () => ({ self: true })],
  [/\bcan'?t be sacrificed\b/, (s, nm) => (nm && [nm, short(nm)].some(x => x && new RegExp('^' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b[^."]*\\bcan\'?t be sacrificed\\b').test(s)) ? { self: true } : null)],
  [/^spells and abilities your opponents control can'?t cause you to sacrifice permanents\.?$/, () => ({ fromOpps: true })],
  // trip3 (Tamiyo, Collector of Tales): "… can't cause you to discard cards or sacrifice permanents" (Game#discard: noOppDiscard)
  [/^spells and abilities your opponents control can'?t cause you to discard cards or sacrifice permanents\.?$/, () => ({ fromOpps: true, noOppDiscard: true })],
  // T326 (Quark, Humble Proprietor): "You can't sacrifice Treasure tokens." (Game#cantSacYours: neither as a cost nor to an effect)
  [/^you can'?t sacrifice treasure tokens\.?$/, () => ({ yourTreasures: true })],
  // T36: "Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control." (The Master,
  // Multiplied): Game#trigTokenSafe (Game#sacrifice, Game#move to exile, myriad's end-of-combat exile)
  [/^triggered abilities you control can'?t cause you to sacrifice or exile creature tokens you control\.?$/, () => ({ trigTokens: true })],
  // T33: Assault Suit, "Equipped creature gets +2/+2, has haste, can't attack you …, and can't be sacrificed" (Game#sacProtected:
  // the creature this Equipment is attached to)
  [/^equipped creature\b[^."]*\bcan'?t be sacrificed\.?$/, () => ({ equipped: true })],
  // T326 (Garland, Royal Kidnapper): "Creatures you control but don't own get +2/+2 and can't be sacrificed." (Game#sacProtected:
  // a creature its controller took from its owner, o.stolen)
  [/^creatures you control but don'?t own\b[^."]*\bcan'?t be sacrificed\.?$/, () => ({ notOwned: true })],
];
function protectOf(def) {
  const out = {};
  const nm = def && def.name ? lc(String(def.name).split(' // ')[0]) : null;
  const lines = String((def && (def.faceText || def.text)) || '').replace(/\([^)]*\)/g, '').split(/\n/).map(lc).filter(Boolean);
  for (const s of lines) {
    // e2 (Zurgo, Thunder's Decree): "During your end step, Warrior tokens you control have "This token can't be sacrificed."":
    // Game#sacProtected, while its controller's end step lasts
    { const zm = END_TOKENS.exec(s); if (zm) { out.endTokens = zm[1]; continue; } }
    if (/"/.test(s)) continue;                       // a granted ability's quoted text is not this permanent's
    for (const [re, fn] of PROTECT) if (re.test(s)) { const r = fn(s, nm, short(nm)); if (r) Object.assign(out, r); }
  }
  return Object.keys(out).length ? out : null;
}
const short = nm => (nm ? nm.split(/,| the | of /)[0].trim() : null);
// restriction.js: a static restriction line this part reads (its own reader leaves it to this one)
const END_TOKENS = /^during your end step, ([a-z]+) tokens you control have "this token can'?t be sacrificed\.?"\.?$/;
function protectLine(text, def) {
  const s = lc(text).replace(/\.$/, '');
  if (END_TOKENS.test(s) || (/^this token can'?t be sacrificed$/.test(s) && def && (protectOf(def) || {}).endTokens)) return true;   // (e2: Zurgo)
  const nm = def && def.name ? lc(String(def.name).split(' // ')[0]) : null;
  if (/"/.test(s)) return false;
  return PROTECT.some(([re, fn]) => re.test(s) && !!fn(s, nm));
}

/** e3: the Aura's "If enchanted <land/creature/permanent> would be destroyed, instead sacrifice this Aura and that <noun> gains
 *  indestructible until end of turn" replacement (Game#umbraSave), or null. */
const AURA_SAVE = /^if enchanted (land|creature|permanent) would be destroyed, instead sacrifice (?:this aura|~) and that (?:land|creature|permanent) gains indestructible until end of turn\.?$/;
function auraSaveOf(def) { for (const r of (def && def.replacements) || []) { const m = r && r.a && AURA_SAVE.exec(lc(r.a.text).trim()); if (m) return { noun: m[1] }; } return null; }
/** e3e415: "As this creature enters, sacrifice any number of untapped Forests." with "~'s power and toughness are each equal to the number
 * of Forests sacrificed as it entered." (Wood Elemental: { kind: 'untapped_forest', size: 'count' }), "As this creature enters, sacrifice
 * any number of creatures. This creature's power becomes the total power of those creatures and its toughness becomes their total
 * toughness." (Dracoplasm: { kind: 'creature', size: 'total' }); else null. */
function entersSacAny(def) {
  if (!def) return null;
  const nm = lc(String(def.name || '').split(' // ')[0]);
  const t = lc(String(def.text || '')).split(nm).join('~').replace(/\s+/g, ' ');
  if (/\bas (?:this creature|~) enters, sacrifice any number of untapped forests\. (?:~|this creature)'s power and toughness are each equal to the number of forests sacrificed as it entered\./.test(t)) return { kind: 'untapped_forest', size: 'count' };
  if (/\bas (?:this creature|~) enters, sacrifice any number of creatures\. (?:~|this creature)'s power becomes the total power of those creatures and its toughness becomes their total toughness\./.test(t)) return { kind: 'creature', size: 'total' };
  return null;
}
const SAC_ANY = /^as (?:this creature|~|[a-z][a-z' -]*?) enters, (you may )?sacrifice any number of (creatures and\/or planeswalkers|permanents)\. (?:if you do, )?(?:it|~|[a-z][a-z' -]*?) enters with (twice that many|that many) \+1\/\+1 counters on it\.?$/;
module.exports = { entersSacAny, SAC_ANY, SWAP, parse, read, clausesOf, nounFilter, protectOf, protectLine, END_TOKENS, auraSaveOf };
