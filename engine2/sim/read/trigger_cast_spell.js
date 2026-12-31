'use strict';
// P29 trigger:cast_spell. Every wording decision about WHEN a cast trigger fires ("whenever you cast …", "when you cast this
// spell", "whenever an opponent casts …", "whenever you cast or copy …") is read here, once, into fields on the trigger
// (rec.a.trigger.rdCast); Game#_emit decides from those fields only (fits()).
//
//   rd = {
//     self      "when you cast this spell / ~": the spell's own casting (it triggers from the stack, 601.2i / 603.2)
//     who       'you' | 'opp' | 'any' | 'other' (another player) | 'enchanted' (enchanted player) | 'chosen' (the chosen player)
//     copy      "cast or copy", "casts or copies": a copy put on the stack hears it too (707.10: a copy is not cast)
//     alts      what was cast, any of: [{ noun: 'spell' | 'permanent' | <card type> | <subtype>, all: [also required], adj }]
//     adj       qualifiers on every alternative: colours (any of) / both (all of) / notColours / colourless / multicolour /
//               nColours {op, n} / notTypes / notSubs / historic / legendary / outlaw / kicked / mv {op, n} / mvOdd / mvEven /
//               power {op, n} / xCost ("with {X} in its mana cost") / kws (has flying / convoke / flash …) /
//               chosenColour / chosenType / notOwned ("you don't own") / other ("another spell": not this card)
//     nth       { n, not, f: { alts, adj } }: "your second spell each turn",
//               "their first noncreature spell each turn", "your first spell during each opponent's turn",
//               "a spell other than your first spell each turn" (not)
//     from      'hand' | 'not_hand' | 'graveyard' | 'exile' | 'library' | 'not_exile': the zone it was cast from (601.2a)
//     during    'your_turn' | 'opp_turn' | 'their_turn' | 'combat' | 'your_main'
//     targets   { k: 'self' | 'own_creature' | 'creature' | 'not_own_creature' | 'perm_types', types, only, single, min }:
//               "that targets this creature", "that targets only ~", "that targets only a single creature you control"
//     kw        the keyword whose trigger this is (storm, ripple, cascade, extort, demonstrate, gravestorm, increment, prowess …)
//     pair      the other event of a "when this enters and whenever you cast …" head (that half is another record)
//     paidBySrc "when you spend this mana to cast …": the source's own mana paid for the spell (obj.paidWith)
//     alias     another event the data filed as a cast trigger (countered_spell, play_from_exile): Game#_emit's aliasOf decides
//     copyWatch "whenever you copy a spell" (read/copy_spell.js): never from a cast
//     condRead  the data's trigger condition only restates the head ("your second spell each turn"): not evaluated again
//     unread    the words not understood: the trigger never fires and Game#skip records the gap
//   }
//
// The doubling static is read here too: Veyran's "If you casting or copying an instant or sorcery spell causes a triggered
// ability of a permanent you control to trigger, that ability triggers an additional time" (extraOf: rules.js, grant_ability.js).

const SUBS = new Set(require('../subtypes.json'));
const F0 = { hasSub: (...a) => require('../filter').hasSub(...a) };   // (lazy: filter.js requires this file)
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
const TYPES = new Set(['creature', 'artifact', 'enchantment', 'planeswalker', 'battle', 'instant', 'sorcery', 'kindred', 'tribal', 'land']);
const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const SPELL_KWS = new Set(['flying', 'flash', 'convoke', 'cascade', 'infect', 'trample', 'haste', 'deathtouch', 'lifelink', 'storm', 'affinity', 'delve', 'improvise', 'kicker', 'flashback']);
// Keyword cast triggers: what the keyword means (702.*); the game runs most of them by their own code (Game#cast).
const KW = {
  storm: { self: true }, gravestorm: { self: true }, ripple: { self: true }, cascade: { self: true }, demonstrate: { self: true },
  conspire: { self: true }, replicate: { self: true }, casualty: { self: true }, 'myriad': null,
  extort: { who: 'you', alts: [{ noun: 'spell', all: [] }] },
  increment: { who: 'you', alts: [{ noun: 'spell', all: [] }] },
  prowess: { who: 'you', alts: [{ noun: 'spell', all: [] }], adj: { notTypes: ['creature'] } },
};

const lc = s => String(s || '').toLowerCase();
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
function sing(w) {
  if (TYPES.has(w) || SUBS.has(w)) return w;
  for (const c of [w.replace(/ies$/, 'y'), w.replace(/ves$/, 'f'), w.replace(/es$/, ''), w.replace(/s$/, '')]) if (c && (TYPES.has(c) || SUBS.has(c))) return c;
  return null;
}
function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.faceName, def && def.copyName].concat(String((def && def.name) || '').split(' // '))) {
    if (!n) continue; const l = lc(n).trim(); if (!l) continue;
    out.add(l); out.add(l.split(',')[0].trim()); out.add(l.split(' of ')[0].trim());   // T236: "Hraesvelgr" (Hraesvelgr of the First Brood), as trigger_etb.js
  }
  return [...out].filter(x => x.length > 2).sort((a, b) => b.length - a.length);
}
const esc = x => x.replace(/[.*+?^${}()|[\]\\!]/g, '\\$&');

// ---------------------------------------------------------------------------------------------------- the spell's words
// "multicolored instant or sorcery", "white or blue", "noncreature", "Spirit or Arcane", "Beast or Bird creature",
// "phyrexian creature or artifact creature" → { alts, adj } or { unread }
const ADJ = {
  legendary: a => { a.legendary = true; }, nonlegendary: a => { a.legendary = false; }, historic: a => { a.historic = true; }, modal: a => { a.modal = true; },
  outlaw: a => { a.outlaw = true; }, colorless: a => { a.colourless = true; }, multicolored: a => { a.multicolour = true; },
  monocolored: a => { a.mono = true; }, kicked: a => { a.kicked = true; }, prepared: a => { a.prepared = true; }, teamwork: a => { a.teamwork = true; }, permanent: a => { a.permanent = true; }, snow: a => { a.snow = true; },
  another: a => { a.other = true; }, other: a => { a.other = true; }, adventure: a => { a.adventure = true; },
};
function readSpellWords(s0) {
  let s = lc(s0).replace(/\s+/g, ' ').trim();
  // e3e415 (Rose Noble: "a Doctor spell or creature spell with doctor's companion"): the keyword is the second alternative's only
  { const m = /^(an? [a-z]+ spell) or ([a-z]+ spell) with (doctor's companion)$/.exec(s);
    if (m) { const L = readSpellWords(m[1]), R = readSpellWords(m[2]);
      if (!L.unread && !R.unread && L.alts.length === 1 && R.alts.length === 1 && !Object.keys(L.adj).length && !Object.keys(R.adj).length) return { alts: [L.alts[0], Object.assign({}, R.alts[0], { adj: { kws: [m[3]] } })], adj: {} }; } }
  const out = { alts: [], adj: {} };
  // after the noun
  for (let guard = 0; guard < 6; guard++) {
    let m;
    // (twin-a1 a733, Kozilek's Unsealing: "a creature spell with mana value 4, 5, or 6", read as mana value 4): a list of them
    if ((m = /\s+with mana value (\d+), (\d+),? or (\d+)$/.exec(s))) out.adj.mvIn = [+m[1], +m[2], +m[3]];
    else if ((m = /\s+with mana value (\d+|x) or (greater|less)$/.exec(s))) out.adj.mv = { op: m[2] === 'greater' ? '>=' : '<=', n: +m[1] };
    else if ((m = /\s+with mana value (\d+)$/.exec(s))) out.adj.mv = { op: '=', n: +m[1] };
    else if ((m = /\s+with an? (odd|even) mana value$/.exec(s))) out.adj[m[1] === 'odd' ? 'mvOdd' : 'mvEven'] = true;
    // (twin-a1 a821, Sarkhan's Unsealing: "a creature spell with power 4, 5, or 6", a gap): a list of powers
    else if ((m = /\s+with power (\d+), (\d+),? or (\d+)$/.exec(s))) out.adj.powIn = [+m[1], +m[2], +m[3]];
    else if ((m = /\s+with power (\d+) or (greater|less)$/.exec(s))) out.adj.power = { op: m[2] === 'greater' ? '>=' : '<=', n: +m[1] };
    else if ((m = /\s+with power (\d+)$/.exec(s))) out.adj.power = { op: '=', n: +m[1] };
    else if ((m = /\s+with \{x\} in its mana cost$/.exec(s))) out.adj.xCost = true;
    // e3e415 (Rage Extractor: "with {H} in its mana cost"; {H} is the oracle's generic Phyrexian symbol): one or more Phyrexian pips (d.cost.phy)
    else if ((m = /\s+with \{h\} in its mana cost$/.exec(s))) out.adj.phyPip = true;
    // T326 day D (Namor the Sub-Mariner): "with one or more blue mana symbols in its mana cost" (hybrid / Phyrexian of that colour count)
    else if ((m = /\s+with one or more (white|blue|black|red|green) mana symbols in its mana cost$/.exec(s))) out.adj.pipCol = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]];
    // T223 (Chalice of the Void): "with mana value equal to the number of charge counters on this artifact": the source's counters now
    else if ((m = /\s+with mana value equal to the number of ([a-z+\/0-9-]+) counters on (?:this [a-z]+|~)$/.exec(s))) out.adj.mvSrcCtr = m[1];
    // T223 (Dragonlord Kolaghan): "with the same name as a card in their graveyard": the caster's graveyard as it is cast
    // T223 (Mizzix of the Izmagnus): "with mana value greater than the number of experience counters you have": the caster's counters
    else if ((m = /\s+with mana value greater than the number of ([a-z]+) counters you have$/.exec(s))) out.adj.mvGtPctr = m[1];
    else if ((m = /\s+(?:with|that has) the same name as a card in (?:their|your|that player'?s) graveyard$/.exec(s))) out.adj.nameInGy = true;   // (T326 batch 11: "that has", Pyromancer Ascension)
    // c5c34c (Circle of Confinement): "with the same name as a card exiled with this enchantment": the source's exile (exiledWith / exileUntil) as it is cast
    else if ((m = /\s+with the same name as a card exiled with (?:this [a-z]+|~)$/.exec(s))) out.adj.nameExiledSrc = true;
    else if ((m = /\s+with a mana cost that contains \{x\}$/.exec(s))) out.adj.xCost = true;
    else if ((m = /\s+(?:with|that has) ([a-z]+)$/.exec(s)) && SPELL_KWS.has(m[1])) (out.adj.kws = out.adj.kws || []).push(m[1]);
    else if ((m = /\s+that has an adventure$/.exec(s))) out.adj.hasAdventure = true;   // T148: a card with an Adventure (715.1; Edgewall Innkeeper)
    else if ((m = /\s+of the chosen colou?r$/.exec(s))) out.adj.chosenColour = true;
    else if ((m = /\s+of the chosen type$/.exec(s))) out.adj.chosenType = true;
    else if ((m = /\s+with mana value of the chosen quality$/.exec(s))) out.adj.chosenParity = true;   // T326 (Gollum, Riddle Master): odd or even, chosen as it entered (src.chosenParity)
    else if ((m = /\s+with the chosen name$/.exec(s))) out.adj.chosenName = true;   // e2 (Curse of Silence): the name its source chose (src.chosenName)
    // T180 (Talion, the Kindly Lord): "a spell with mana value, power, or toughness equal to the chosen number" (the source's
    // number chosen as it entered, Game#_entered obj.chosenNumber; power and toughness only a creature spell has, 208.1)
    else if ((m = /\s+with mana value, power, or toughness equal to the chosen number$/.exec(s))) out.adj.chosenNumStat = true;
    // T326 (Nyota Uhura, Communications): "a spell with mana value equal to the chosen number" (the source's number, chosen as it entered)
    else if ((m = /\s+with mana value equal to the chosen number$/.exec(s))) out.adj.chosenNumMv = true;
    else if ((m = /\s+with power, toughness, or mana value (\d+)$/.exec(s))) out.adj.anyStatN = +m[1];   // T326 batch 11 (The Fantastic Four)
    else if ((m = /\s+(?:you|they) don'?t own$/.exec(s))) out.adj.notOwned = true;
    else if ((m = /\s+that doesn'?t share a creature type with a creature you control or a creature card in your graveyard$/.exec(s))) out.adj.newType = true;
    // (a837: Invoke Prejudice, "Whenever an opponent casts a creature spell that doesn't share a color with a creature you control"):
    // the source's controller's creatures as the spell is cast (a colourless spell shares a colour with none)
    else if ((m = /\s+that doesn'?t share a colou?r with a creature you control$/.exec(s))) out.adj.noColYours = true;
    else if ((m = /\s+that'?s both ([a-z]+) and ([a-z]+)$/.exec(s)) && COLOURS[m[1]] && COLOURS[m[2]]) out.adj.both = [COLOURS[m[1]], COLOURS[m[2]]];
    else if ((m = /\s+that'?s (\w+) or more colou?rs$/.exec(s)) && num(m[1])) out.adj.nColours = { op: '>=', n: num(m[1]) };
    else if ((m = /\s+that'?s exactly (\w+) colou?rs$/.exec(s)) && num(m[1])) out.adj.nColours = { op: '=', n: num(m[1]) };
    else if ((m = /\s+that'?s (white|blue|black|red|green)$/.exec(s))) (out.adj.colours = out.adj.colours || []).push(COLOURS[m[1]]);
    else if ((m = /\s+that shares a colou?r or mana value with the exiled card$/.exec(s))) out.adj.sharesImprint = true;   // T326 (Thought Prison): the card the source imprinted (src.imprinted)
    else break;
    s = s.slice(0, s.length - m[0].length).trim();
  }
  s = s.replace(/^(?:an?|another) /, w => { if (/another/.test(w)) out.adj.other = true; return ''; });
  if (/\s+cards?$/.test(s) || s === 'card') out.adj.card = true;   // T326 (Eye of the Storm: "casts an instant or sorcery card"): a card, never a copy (707.12)
  s = s.replace(/\s+(?:spells?|cards?)$/, '');
  if (s === 'spell' || s === 'card' || s === '') { out.alts.push({ noun: 'spell', all: [] }); return out; }
  if (/\b(?:with|that|whose|named|exiled|chosen|same|equal|than|using|shares?)\b/.test(s)) return { unread: s0 };
  const items = s.split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim().replace(/^(?:an?)\s+/, '').replace(/\s+(?:spells?|cards?)$/, '')).filter(Boolean);
  let colours = [];
  const alts = [];
  for (const it of items) {
    const ws = it.split(' ');
    if (ws.every(w => COLOURS[w])) { colours = colours.concat(ws.map(w => COLOURS[w])); continue; }      // "white or blue …"
    const alt = { noun: null, all: [], adj: {} };
    if (colours.length) { alt.adj.colours = colours; colours = []; }
    for (let i = 0; i < ws.length; i++) {
      const w = ws[i], last = i === ws.length - 1;
      if (ADJ[w]) { ADJ[w](alt.adj); if (last && !alt.noun) alt.noun = 'spell'; }
      else if (COLOURS[w]) { (alt.adj.colours = alt.adj.colours || []).push(COLOURS[w]); if (last && !alt.noun) alt.noun = 'spell'; }
      else if (/^non-?/.test(w)) {
        const x = w.replace(/^non-?/, '');
        if (COLOURS[x]) (alt.adj.notColours = alt.adj.notColours || []).push(COLOURS[x]);
        else if (TYPES.has(x)) (alt.adj.notTypes = alt.adj.notTypes || []).push(x);
        else if (sing(x)) (alt.adj.notSubs = alt.adj.notSubs || []).push(sing(x));
        else return { unread: s0 };
        if (last && !alt.noun) alt.noun = 'spell';
      } else if (sing(w)) { if (alt.noun) alt.all.push(alt.noun); alt.noun = sing(w); }
      else return { unread: s0 };
    }
    if (!alt.noun) return { unread: s0 };
    alts.push(alt);
  }
  if (colours.length) alts.push({ noun: 'spell', all: [], adj: { colours } });
  if (!alts.length) return { unread: s0 };
  // "multicolored instant or sorcery", "adventure instant or sorcery": adjectives of the first alternative carry to bare card
  // types after it; "Beast or Bird creature": a trailing card type carries back to bare subtypes before it.
  const bare = a => !Object.keys(a.adj).length && !a.all.length;
  for (let i = 1; i < alts.length; i++) if (bare(alts[i]) && TYPES.has(alts[i].noun) && Object.keys(alts[0].adj).length && TYPES.has(alts[0].noun) && alts.slice(1, i).every(bare)) alts[i].adj = Object.assign({}, alts[0].adj);
  { const L = alts[alts.length - 1]; if (alts.length > 1 && L.all.length === 0 && TYPES.has(L.noun) && !Object.keys(L.adj).length) {} else if (alts.length > 1 && L.all.length && L.all.every(x => !TYPES.has(x)) && TYPES.has(L.noun)) for (const a of alts.slice(0, -1)) if (bare(a) && !TYPES.has(a.noun)) a.all.push(L.noun); }
  // the subtype half of "creature spell of type X": "Faerie or Wizard permanent": a trailing 'permanent' carries back too
  out.alts = alts;
  const key = a => JSON.stringify(a.adj);
  if (alts.every(a => key(a) === key(alts[0]))) { Object.assign(out.adj, alts[0].adj); for (const a of alts) delete a.adj; }
  if (out.adj.other && alts.some(a => a.adj && a.adj.other)) return { unread: s0 };
  for (const a of alts) if (a.adj && !Object.keys(a.adj).length) delete a.adj;
  return out;
}

// "their first noncreature spell each turn", "your second spell each turn", "your first spell during each opponent's turn"
function readNth(s) {
  let m;
  if ((m = /^the (first|second|third) ([a-z ]+?) spell of a turn$/.exec(s))) { const f = readSpellWords(m[2].trim()); if (f.unread) return { unread: s }; return { nth: { n: ORD[m[1]], f, table: true } }; }
  if ((m = /^(?:your|their) (first|second|third|fourth|fifth) (.*?)\s*(?:spells?)?( from your graveyard)? (?:each turn|in a turn)$/.exec(s))) {
    const f = readSpellWords((m[2] || '').trim() || 'spell');
    if (f.unread) return { unread: s };
    // "your first instant or sorcery spell from your graveyard each turn" (Sevinne): only spells cast from there are counted
    return { nth: Object.assign({ n: ORD[m[1]], f }, m[3] ? { from: 'graveyard' } : {}) };
  }
  // "a spell other than your first spell each turn", "a spell other than the first spell they cast each turn"
  if ((m = /^(.+?) other than (?:your|their|the) first (?:([a-z ]+?) )?spell (?:they cast |that player casts )?each turn$/.exec(s))) {
    const f = readSpellWords(m[1]); if (f.unread) return { unread: s };
    return { spell: f, nth: { n: 1, not: true, f: m[2] ? readSpellWords(m[2]) : { alts: [{ noun: 'spell', all: [] }], adj: {} } } };
  }
  return null;
}

// "that targets this creature", "that targets only ~", "that targets a creature you control", "that targets only a single creature"
function readTargets(s) {
  let m;
  if ((m = /^that targets (only )?(?:this creature|this permanent|~)$/.exec(s))) return { k: 'self', only: !!m[1] };
  if ((m = /^with a single target$/.exec(s))) return { k: 'any', single: true, only: true };
  if ((m = /^with (\w+) or more targets$/.exec(s)) && num(m[1])) return { k: 'any', min: num(m[1]) };
  // e2 (Ivy, Gleeful Spellthief): "… a single creature other than ~": not this permanent (rd notSelf)
  { const os = /^(that targets .+?) other than (?:~|this creature)$/.exec(s); if (os) { const r = readTargets(os[1]); return r && r.k !== 'self' ? Object.assign(r, { notSelf: true }) : null; } }
  // T326 (Reparations): "that targets you or a creature you control": a creature of yours, or you as a target player (rd.you)
  if ((m = /^that targets you or an? (creature|permanent|planeswalker|artifact|enchantment) you control$/.exec(s))) return { k: 'own', types: [m[1]], you: true, only: false, single: false };
  // b48 (Danitha, Spear of Agony): "that targets an opponent or a creature an opponent controls": a creature of theirs, or an
  // opponent as a target player (rd.oppP)
  if ((m = /^that targets an opponent or an? (creature|permanent|planeswalker|artifact|enchantment) an opponent controls$/.exec(s))) return { k: 'not_own', types: [m[1]], oppP: true, only: false, single: false };
  // "that targets [only] [a single | one or more | N or more] <nouns> [you control | you don't control | an opponent controls]"
  if (!(m = /^that targets (only )?(a single |one or more |an? |(\w+) or more )?(.+?)( you control| you don'?t control| an opponent controls?)?$/.exec(s))) return null;
  if (m[3] && !num(m[3])) return null;
  const nouns = m[4].replace(/\b(\w+?)s\b/g, (w, b) => (sing(w) ? sing(w) : w)).split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim());
  const types = [], notTypes = [];
  // T67 (Pearl-Ear, Imperial Advisor): "that targets a modified permanent you control" (700.9: counters, Equipment, its
  // controller's Auras): every noun of the list must say it
  let modified = null;
  for (const n of nouns) {
    let ws = n.split(' ');
    { const md = ws[0] === 'modified'; if (modified !== null && modified !== md) return null; modified = md; if (md) ws = ws.slice(1); }
    const last = sing(ws[ws.length - 1]) || (/^permanents?$/.test(ws[ws.length - 1]) ? 'permanent' : null);   // (T244: "one or more permanents", Dack Fayden's emblem)
    if (!last || !ws.length || ws.length > 2) return null;
    if (ws.length === 2) { const x = /^non-?(\w+)$/.exec(ws[0]); if (!x || !TYPES.has(x[1])) return null; notTypes.push(x[1]); }
    types.push(last);
  }
  const k = !m[5] ? 'perm' : /don|opponent/.test(m[5]) ? 'not_own' : 'own';
  return { k, types, notTypes: notTypes.length ? notTypes : undefined, only: !!m[1], single: /single/.test(m[2] || ''), min: m[3] ? num(m[3]) : undefined, modified: modified || undefined };
}

const TAILS = [
  [/ from anywhere other than (your hand|their hand|exile)$/, (rd, m) => { rd.from = m[1] === 'exile' ? 'not_exile' : 'not_hand'; }],
  [/ from (?:your|their) hand$/, rd => { rd.from = 'hand'; }],
  [/ from (?:your|a|their) graveyard$/, rd => { rd.from = 'graveyard'; }],
  [/ from exile$/, rd => { rd.from = 'exile'; }],
  [/ from your library$/, rd => { rd.from = 'library'; }],
  [/ during your main phase$/, rd => { rd.during = 'your_main'; }],
  [/ during your turn$/, rd => { rd.during = 'your_turn'; }],
  [/ during (?:an|each) opponent'?s turn$/, rd => { rd.during = 'opp_turn'; }],
  [/ during their turn$/, rd => { rd.during = 'their_turn'; }],
  [/ during combat$/, rd => { rd.during = 'combat'; }],
  [/ this turn$/, rd => { rd.thisTurn = true; }],
  // trip3 (Social Snub): "when you cast this spell while you control a creature": the data's trigger condition (Game#_triggerCtx;
  // filter.js condition reads "while you control a …" as its "if")
  [/ while you control an? [a-z]+$/, rd => { rd.whileCtl = true; }],
  // T23 (Fire Lord Azula): "whenever you cast a spell while ~ is attacking": the trigger's own permanent is attacking as it is cast
  [/ while (?:~|this creature) is attacking$/, rd => { rd.srcAttacking = true; }],
  [/ while you control your commander$/, rd => { rd.ctlCommander = true; }],   // T326 batch 11 (Ancestral Communion)
  // T326 batch 11 (Pyromancer Ascension): "while this enchantment has two or more quest counters on it": the source's counters as it is cast
  [/ while (?:~|this [a-z]+) has (\w+) or more ([a-z+\/0-9-]+) counters on it$/, (rd, m) => { if (num(m[1]) != null) rd.srcCtr = { n: num(m[1]), kind: m[2] }; }],
  // T23 (Pollywog Prodigy): "a noncreature spell with mana value less than this creature's power": the source's power now
  [/ with mana value less than or equal to (?:this creature'?s|~'?s) power$/, rd => { rd.mvVsPower = '<='; }],   // T326 (Loki Laufeyson's delayed trigger: read/branch.js turn_when powerSrc)
  [/ with mana value (less|greater) than (?:this creature'?s|~'?s) power$/, (rd, m) => { rd.mvVsPower = m[1] === 'less' ? '<' : '>'; }],
  [/ with mana value equal to (?:this creature'?s|~'?s) power$/, rd => { rd.mvVsPower = '='; }],   // T326 batch 11 (Jackal, Genius Geneticist)
  // "a spell that shares a creature type with this creature" (Folk Hero's granted trigger): the trigger's source, as it is now
  [/ that shares a creature type with (?:this creature|~)$/, rd => { rd.adj.sharesSrc = true; }],
  // T67 (Tecutlan, the Searing Rift; Barracks of the Thousand): "whenever you cast a permanent spell using mana produced by ~": the
  // trigger's own permanent's mana paid for the spell (obj.paidWith, as "when you spend this mana to cast")
  [/ using mana (?:produced by|from) (?:~|this (?:land|artifact|creature|permanent))$/, rd => { rd.paidBySrc = true; }],
];
const WHO = [[/^you$/, 'you'], [/^an opponent$/, 'opp'], [/^each opponent$/, 'opp'], [/^a player$/, 'any'], [/^another player$/, 'other'],
  [/^enchanted player$/, 'enchanted'], [/^the chosen player$/, 'chosen']];

function headLine(text, def) {
  let t = String(text || '').replace(/\s*\((?![^)]*\bwhen)[^)]*\)/g, '').trim();
  { const ls = t.split('\n'); t = ls.find(x => /\bwhen(?:ever)?\b/i.test(x)) || ls[0]; }
  let l = lc(t).replace(/^•\s*/, '');
  // T73: a station striation's "N+ |" in front of its trigger (Uthros Research Craft): k7d.js gates the record (rec.stationN)
  if (def && def.keywords && def.keywords.has && def.keywords.has('station')) l = l.replace(/^\d+\+ \|\s*/, '');
  for (let i = 0; i < 3; i++) l = l.replace(/^[^—|]{1,60}—\s*(?=[^—]*\bwhen)/, '');      // ability words ("{TK}{TK}{TK} — Magecraft — Whenever …")
  // T326 batch 11 (The Fantastic Four): "When ~ enter and whenever you cast …": the enters half is the etb record's (read/trigger_etb.js)
  if (def && def.name) { const nm = lc(def.name.split(' // ')[0]); l = l.replace(new RegExp('^when (?:' + esc(nm) + '|~|this [a-z]+) enters? and (?=whenever )'), ''); }
  return l;
}
// "whenever you cast an Aura, Equipment, or Vehicle spell, draw a card": the head runs to the comma after the list
// (T180: the list "mana value, power, or toughness" is not a comma of the head)
function cutHead(l) { const ps = l.replace(/\b(mana value|power) (\d+), (\d+)(,?) or (\d+)\b/g, (_, w, a, b, c, d) => `${w} ${a}\u0001 ${b}${c ? '\u0001' : ''} or ${d}`).replace(/\bmana value, power, or toughness\b/g, 'mana value\u0001 power\u0001 or toughness').replace(/\bpower, toughness, or mana value\b/g, 'power\u0001 toughness\u0001 or mana value').split(/,\s/).map(p => p.replace(/\u0001/g, ',')); let k = 0; for (let j = 1; j <= 3 && j < ps.length; j++) if (/^or (?:an? )?[a-z'-]+(?: [a-z'-]+)? spells?\b/.test(ps[j]) && ps.slice(1, j).every(p => /^(?:an? )?[a-z'-]+$/.test(p))) { k = j; break; }
  return (k ? ps.slice(0, k).join(', ') + ', ' + ps[k] : ps[0]).replace(/[.:]$/, '').trim(); }
function headOf(text, def) { let l = headLine(text, def); for (const n of names(def)) l = l.replace(new RegExp('(^|\\s)' + esc(n) + '(?![a-z])', 'g'), '$1~'); l = require('./compound_head').clause(l, /^casts? /) || l; return cutHead(l); }
function readHead(text, def) {
  let l = headLine(text, def);
  // a keyword's own trigger ("Storm", "Ripple 4", "Extort", "Cascade (When you cast this spell, …)")
  { const k = Object.keys(KW).find(k => l === k || new RegExp('^' + k + '(?:\\s+\\d+)?\\s*(?:\\(|$|,)').test(l)); if (k && KW[k]) { const v = KW[k]; return Object.assign({ kw: k, who: 'you' }, v, { alts: v.alts ? v.alts.map(a => Object.assign({}, a)) : undefined, adj: Object.assign({}, v.adj || {}) }); } }
  for (const n of names(def)) l = l.replace(new RegExp('(^|\\s)' + esc(n) + '(?![a-z])', 'g'), '$1~');
  // D4e (Shanid, Sleepers' Scourge): "whenever you play a legendary land or cast a legendary spell": one record, a land played of that
  // kind heard too (Game#playLand 'play_card', rd.playCard); the clause cut below kept only the cast half
  { const m = /^whenever you play an? (legendary|snow) land or cast an? \1 spell(?=,|$)/.exec(l); if (m) { const f = readSpellWords('a ' + m[1] + ' spell'); if (f.unread) return { unread: m[0] }; const r = { adj: {}, who: 'you', alts: f.alts, playCard: true }; Object.assign(r.adj, f.adj); return r; } }
  l = require('./compound_head').clause(l, /^casts? /) || l;   // T115: "whenever an opponent attacks …, draws …, or casts …"
  let head = cutHead(l);
  const rd = { adj: {} };
  // "when this creature enters and whenever you cast …", "at the beginning of your upkeep and whenever you cast …"
  let x;
  if ((x = /^(?:when ~ enters|when this [a-z]+ enters|when the [a-z ]+ enters?|at the beginning of your upkeep) and (whenever .+)$/.exec(head))) { rd.pair = /upkeep/.test(head) ? 'upkeep' : 'etb'; head = x[1]; }
  // "when you cast this spell and whenever this creature attacks / and when this creature dies"
  // "when you cast this spell and whenever this creature attacks", "whenever an opponent casts a spell during your turn and when
  // this creature dies": the other half is its own record
  if ((x = /^(.+?) and (?:whenever|when) (?:this creature|~) (attacks|dies)$/.exec(head))) { rd.pair = x[2] === 'attacks' ? 'attack' : 'dies'; head = x[1]; }
  // "whenever you cast a black spell or a Swamp you control enters", "… and whenever a permanent you control enters from exile"
  if ((x = /^(whenever you cast .+?) (?:or|and whenever) (?:an?|another) [a-z ]+ you control enters(?: from exile)?$/.exec(head))) { rd.pair = 'etb'; head = x[1]; }
  // "whenever you play a land or cast a spell", "whenever a player plays a land from exile or casts a spell from exile"
  // "whenever you cast an instant or sorcery spell or activate an ability" (Unbound Flourishing): the activation half is the data's
  // activates_ability record of the same words (read/trigger_activates_ability.js)
  if ((x = /^(whenever you cast .+?) or activate an ability(?: with \{x\} in its activation cost(?: that isn'?t a mana ability)?)?$/.exec(head))) { rd.pair = 'activates_ability'; head = x[1]; }   // (b32 Glava, Five-Advents Mage: "… with {X} in its activation cost that isn't a mana ability")
  // T326 (Neerdiv, Devious Diver): "… or activate an ability of a card in your graveyard": that half is heard from Game#actEvent (rd.gyAct)
  if ((x = /^(whenever you cast a spell from your graveyard) or activate an ability of a card in your graveyard$/.exec(head))) { rd.gyAct = true; head = x[1]; }
  // T326 (Vazi, Keen Negotiator): "whenever an opponent casts a spell or activates an ability": one record (the data's cast_spell); the
  // activation half is heard from an opponent's activates_ability event (Game#_emit rd.oppAct)
  if ((x = /^(whenever an opponent casts a spell) or activates an ability$/.exec(head))) { rd.oppAct = true; head = x[1]; }
  // e3e415 (Kai Winn, Faithless Leader): "… casts a spell with the chosen name or activates an ability of a source with the chosen name":
  // the activation half is the data's activates_ability record of the same words (read/trigger_activates_ability.js)
  if ((x = /^(whenever an opponent casts a spell with the chosen name) or activates an ability of a source with the chosen name$/.exec(head))) { rd.pair = 'activates_ability'; head = x[1]; }
  // c5c34c (Urianger Augurelt "whenever you play a land from exile or cast a spell from exile"): both halves are Game's
  // play_from_exile (a land played from exile, a spell cast from exile), one record
  // (online b8, Rocco, Street Chef: "whenever a player plays a land from exile or casts a spell from exile": any player's; Game#aliasOf asks here)
  if (/^whenever (?:you play|a player plays) a land from exile or (?:cast|casts) a spell from exile$/.test(head)) return { alias: 'play_from_exile', adj: {} };
  if ((x = /^whenever (you|a player) plays? an? (?:legendary )?land(?: from exile)? or (casts? .+)$/.exec(head))) { rd.pair = 'landfall'; head = 'whenever ' + x[1] + ' ' + x[2]; }
  // the data files these as cast triggers; their event is another one, decided by Game#_emit's aliasOf
  if (/^whenever a spell or ability you control counters a spell$/.test(head)) return { alias: 'countered_spell', adj: {} };
  if (/^whenever you copy (?:an? )?(?:instant |sorcery |instant or sorcery )?spell$/.test(head)) return { copyWatch: true, adj: {} };   // read/copy_spell.js rdCopyWatch
  if (/^whenever you play a (?:card|land) from exile$/.test(head)) return { alias: 'play_from_exile', adj: {} };
  // "whenever you play a card with two or more card types" (Rendmaw, Creaking Nest): a spell cast with two or more card types,
  // or a land played that has them (Game#playLand emits 'play_card'; rd.playCard, rd.minTypes)
  // T326 (Recycle, Null Profusion): "Whenever you play a card" filed twice, as a cast trigger and a landfall one (read/trigger_landfall.js
  // reads the land played): this half is any spell you cast
  // c5 (Prowl, Stoic Strategist): "Whenever a player plays a card exiled with ~": any player casts it, or plays it as a land
  // (Game#playLand 'play_card'), straight from among the cards this permanent exiled (Game#move obj.leftXw)
  // e3 (Search the City): "Whenever you play a card with the same name as one of the exiled cards": a spell you cast or a land you play
  // (Game#playLand 'play_card') named as a card still exiled with ~ (rd.sameNameXw)
  if (/^whenever you play a card with the same name as one of the exiled cards$/.test(head)) { const f = readSpellWords('a spell'); if (f.unread) return { unread: head }; Object.assign(rd, { who: 'you', alts: f.alts, playCard: true, sameNameXw: true }); Object.assign(rd.adj, f.adj); return rd; }
  if (/^whenever a player plays a card exiled with ~$/.test(head)) { Object.assign(rd, { xwSrc: true, playCard: true }); return rd; }
  if (/^when(?:ever)? you play a card$/.test(head)) {   // (t326 Juju Bubble: "When you play a card")
    const f = readSpellWords('a spell'); if (f.unread) return { unread: head }; Object.assign(rd, { who: 'you', alts: f.alts }); Object.assign(rd.adj, f.adj); return rd; }
  // c5c34c (Voltaic Visionary): "When you play a card exiled with this creature": the same, its controller only
  if (/^when(?:ever)? you play a card exiled with (?:~|this creature)$/.test(head)) { Object.assign(rd, { xwSrc: true, playCard: true, who: 'you' }); return rd; }
  if (/^whenever you play a card with two or more card types$/.test(head)) { const f = readSpellWords('a spell'); if (f.unread) return { unread: head }; Object.assign(rd, { who: 'you', alts: f.alts, playCard: true, minTypes: 2 }); Object.assign(rd.adj, f.adj); return rd; }
  if (/^whenever you roll one or more dice$/.test(head)) return { alias: 'die_roll', adj: {} };
  // "Whenever you expend 4": as you spend your fourth total mana to cast spells during a turn (Game#cast evt.expend)
  if ((x = /^whenever you expend (\d+)$/.exec(head))) return { who: 'you', expend: +x[1], adj: {} };
  // "When you spend this mana to cast a Dragon creature spell" (Lapis Orb), "When that mana is spent to cast a creature spell that
  // shares a creature type with your commander" (Path of Ancestry): the source's own mana paid for that spell
  if ((x = /^when (?:you spend this mana|that mana is spent) to cast (.+?)( that shares a creature type with your commander)?$/.exec(head))) {
    // (T319: "When you spend this mana to cast your commander", Study Hall: that spell is one of your commanders, 903.3)
    if (x[1] === 'your commander' && !x[2]) { Object.assign(rd, { who: 'you', paidBySrc: true, commanderSpell: true }); return rd; }
    const f = readSpellWords(x[1]); if (f.unread) return { unread: head.slice(0, 120) };
    Object.assign(rd, { who: 'you', paidBySrc: true, alts: f.alts }); Object.assign(rd.adj, f.adj); if (x[2]) rd.adj.sharesCommander = true;
    return rd;
  }
  // "When you cast your commander" (Skyfire Phoenix): one of your commanders is cast (903.3)
  if (/^when(?:ever)? you cast your commander$/.test(head)) { Object.assign(rd, { who: 'you', commanderSpell: true }); return rd; }
  // ---- self: "when you cast this spell [from your hand / from anywhere other than exile]"
  if ((x = /^when(?:ever)? you cast (?:this spell|this card|~)(.*)$/.exec(head))) {
    rd.self = true; rd.who = 'you';
    let tail = x[1];
    for (const [re, f] of TAILS) { const m = re.exec(tail); if (m) { f(rd, m); tail = tail.slice(0, m.index); } }
    if (tail.trim()) return { unread: head.slice(0, 120) };
    return rd;
  }
  // e2 (Nullstone Gargoyle): "Whenever the first noncreature spell of a turn is cast": any player's, counted over every player's
  // spells this turn (readNth table: nthOk)
  if ((x = /^(when|whenever) the first ([a-z ]+?) spell of (?:a|each) turn is cast$/.exec(head))) head = x[1] + ' a player casts the first ' + x[2] + ' spell of a turn';
  // T222: the passive "whenever an instant or sorcery spell is cast during your turn" (Sentinel Tower): any player casts it
  // c5 (Saproling Infestation): "whenever a player kicks a spell": any player casts a kicked spell (702.33d: kicked as it is cast)
  // e3e415 (Virtual Assistant): "whenever you cast a spell using teamwork": a teamwork spell (paid as it was cast)
  if ((x = /^(when|whenever) (a player|an opponent|you) casts? an? spell using teamwork$/.exec(head))) head = x[1] + ' ' + x[2] + (x[2] === 'you' ? ' cast' : ' casts') + ' a teamwork spell';
  if ((x = /^(when|whenever) (a player|an opponent|you) kicks? an? spell$/.exec(head))) head = x[1] + ' ' + x[2] + (x[2] === 'you' ? ' cast' : ' casts') + ' a kicked spell';
  if ((x = /^(when|whenever) (an? [a-z ,]+?spell) is cast( during [a-z' ]+)?$/.exec(head))) head = x[1] + ' a player casts ' + x[2] + (x[3] || '');
  const m = /^(when|whenever) (.+?) (cast or copy|casts or copies|casts?) (.+)$/.exec(head);
  if (!m) return { unread: head.slice(0, 120) };
  const w = WHO.find(([re]) => re.test(m[2]));
  if (!w) return { unread: head.slice(0, 120) };
  rd.who = w[1];
  if (/cop/.test(m[3])) rd.copy = true;
  let s = m[4].trim();
  // T223 (Curse of Shaken Faith): "casts a spell other than the first spell they cast each turn or copies a spell": any copy hears
  // it (707.10), whatever the cast half asks
  { const cm = /^(.+?) or (?:copies|copy) a spell$/.exec(s); if (cm && !rd.copy) { rd.copy = true; rd.copyAny = true; s = cm[1].trim(); } }
  // "your first spell during each opponent's turn", "their second spell during their turn": the turn is part of the count
  { const nm = /^((?:your|their) (?:first|second|third|fourth|fifth) .*?) (during each opponent'?s turn|during each of your turns|during their turn|during your turn)$/.exec(s);
    if (nm) { rd.during = /opponent/.test(nm[2]) ? 'opp_turn' : /your/.test(nm[2]) ? 'your_turn' : 'their_turn'; s = nm[1] + ' each turn'; } }
  for (let guard = 0; guard < 4; guard++) { let hit = false; for (const [re, f] of TAILS) { const mm = re.exec(s); if (mm) { f(rd, mm); s = s.slice(0, mm.index).trim(); hit = true; } } if (!hit) break; }
  // T223 (Geralf, the Fleshwright): "a spell during your turn other than your first spell that turn": the count is of that turn
  { const gm = /^(.+?) during your turn other than your first spell that turn$/.exec(s); if (gm) { rd.during = 'your_turn'; s = gm[1] + ' other than your first spell each turn'; } }
  // b33 (Danitha, Sword of Hope): "an equipment spell or a spell that targets a creature you control": either one fits, each
  // read as a head of its own (fits: rd.orRd)
  { const om = /^(an? [a-z ]+?spells?) or (an? (?:[a-z]+ )?spell (?:that targets|with a single target|with \w+ or more targets).*)$/.exec(s);
    if (om && !/\btargets?\b/.test(om[1])) {
      const r2 = finishHead(Object.assign({}, rd, { adj: Object.assign({}, rd.adj) }), om[2], head); if (r2.unread) return r2;
      const r1 = finishHead(rd, om[1], head); if (r1.unread) return r1;
      r1.orRd = r2; return r1;
    } }
  return finishHead(rd, s, head);
}

/** readHead's last words: the "that targets …" tail, the count and the spell's own words (s) into rd. */
function finishHead(rd, s, head) {
  // "that targets …", "with a single target"
  { const tm = /^(.*?spells?|.*?card|an? [a-z ]+?) ((?:that targets|with a single target|with \w+ or more targets).*)$/.exec(s); if (tm) { const tg = readTargets(tm[2]); if (!tg) return { unread: head.slice(0, 120) }; rd.targets = tg; s = tm[1]; } }
  const nt = readNth(s);
  if (nt && nt.unread) return { unread: head.slice(0, 120) };
  if (nt && nt.nth && nt.nth.from) rd.from = nt.nth.from;
  if (nt) { rd.nth = nt.nth; const f = nt.spell || { alts: [{ noun: 'spell', all: [] }], adj: {} }; rd.alts = f.alts; Object.assign(rd.adj, f.adj); }
  else {
    const f = readSpellWords(s);
    if (f.unread) return { unread: head.slice(0, 120) };
    rd.alts = f.alts; Object.assign(rd.adj, f.adj);
  }
  if (rd.adj.other) { rd.other = true; delete rd.adj.other; }
  return rd;
}

/** The data's trigger condition only restates part of the head ("your second spell each turn", "first … spell each turn"). */
function condRestated(rd, cond, head) {
  const c = lc(cond && cond.text).trim().replace(/[.,]$/, '');
  if (!c) return false;
  // the data often copies part of the head into the condition ("second spell each turn", "casts their first spell each turn",
  // "that targets only a single creature you control", "you cast a spell from anywhere other than your hand"): words of the head
  if (!/^(?:if|unless|as long as|only)\b/.test(c) && head && head.includes(c.replace(/^(?:whenever|when) /, ''))) return true;
  if (rd.nth && /^(?:your|their|a player casts their|an opponent casts their) (?:first|second|third|fourth|fifth)\b.*\b(?:each turn|in a turn|during [a-z' ]+)$/.test(c)) return true;
  if (rd.nth && /\bother than (?:your|their|the) first\b/.test(c)) return true;
  if (rd.nth && rd.nth.n === 1 && !rd.nth.not && head && (m => m && head.includes('your first spell ' + m[1] + ' each turn'))(/^first spell you cast (with .+?) each turn$/.exec(c))) return true;   // T223 (Zimone)
  if (rd.paidBySrc && /\bmana (?:is )?spent to cast\b|\bspend this mana\b/.test(c)) return true;
  if (rd.paidBySrc && /^using mana (?:produced by|from) /.test(c) && head && / using mana (?:produced by|from) (?:~|this [a-z]+)$/.test(head)) return true;   // T67
  if (rd.srcAttacking && /^while (?:~|this creature|[a-z0-9' ,-]+) is attacking$/.test(c)) return true;   // T23
  if (rd.ctlCommander && /^while you control your commander$/.test(c)) return true;   // T326 batch 11
  if (rd.srcCtr && /^while (?:~|this [a-z]+) has \w+ or more [a-z+\/0-9-]+ counters on it$/.test(c)) return true;   // T326 batch 11
  if (rd.mvVsPower && /^with mana value (?:(?:less|greater) than (?:or equal to )?|equal to )(?:this creature'?s|~'?s|[a-z0-9' ,-]+'s) power$/.test(c)) return true;   // T23 (T326: "or equal to")
  if (rd.from && /^(?:if you cast it )?from (?:anywhere other than )?(?:your|their|a) (?:hand|graveyard)$/.test(c)) return true;
  if (rd.expend && c.replace(/^(?:whenever|when|if) /, '') === 'you expend ' + rd.expend) return true;
  if (rd.adj && rd.adj.chosenNumStat && /^(?:if it has |with )?mana value, power, or toughness equal to the chosen number$/.test(c)) return true;   // T180
  if (rd.adj && rd.adj.chosenNumMv && /^(?:with )?mana value equal to the chosen number$/.test(c)) return true;   // T326 (Nyota Uhura, Communications)
  if (rd.adj && rd.adj.anyStatN != null && c === 'with power, toughness, or mana value ' + rd.adj.anyStatN) return true;   // T326 batch 11
  if (rd.during && /^during (?:your turn|an opponent'?s turn|combat|their turn|your main phase)$/.test(c)) return true;
  return false;
}

/** Read one trigger record (cached on the trigger, keyed by its text and condition). */
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdCast && tr.rdCast.key === key && !(tr.rdCopyWatch && !tr.rdCast.copyWatch)) return tr.rdCast;
  let rd;
  // T326 (The Ruinous Powers): "When you cast a spell this way, …" after the ability's play permission (effects.js grant
  // o.permitSrc): Game#cast queues it for the card that permission let you cast (rd.castWay); never heard as a cast
  // c5c34c (Obsidian Order Operative, Elim Garak): "Whenever you face a dilemma, …": Game#faceDilemma's event (Game#_emit queues it), never a cast
  if (/^whenever you face a dilemma,/i.test(String(rec.a.text || '').trim()) && (!tr.condition || /^whenever you face a dilemma(?: \(as you choose one or more modes for a spell or ability\))?$/i.test(String(tr.condition.text || '').trim()))) {   // (e3e415 Jett Reno: the reminder kept in the data's condition)
    rd = { dilemma: true, who: 'you', adj: {}, condRead: !!tr.condition };
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdCast', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd; }
  if (/^when you cast a spell this way,/i.test(String(rec.a.text || '').trim()) && (!tr.condition || /^cast this way$/i.test(String(tr.condition.text || '').trim()))) {
    rd = { castWay: true, who: 'you', adj: {}, condRead: !!tr.condition };
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdCast', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd; }
  // e2 (Chancellor of the Annex): "You may reveal this card from your opening hand. If you do, when each opponent casts their first
  // spell of the game, counter that spell unless that player pays {1}.": revealed before the game (Game#openingHandActions
  // annexReveals), queued by Game#cast for each opponent's first spell of the game (rd.opening); never heard as a cast
  if (/^you may reveal this card from your opening hand\. if you do, when each opponent casts their first spell of the game, /i.test(String(rec.a.text || '').trim()) && (!tr.condition || /^first spell of the game$/i.test(String(tr.condition.text || '').trim()))) {
    rd = { opening: 'first_spell', who: 'opp', adj: {}, condRead: true };
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdCast', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd; }
  // b60 (Yume, Chronicler of Valor): "When you cast that spell, if another player spent mana to cast it, …": only assist lets another
  // player spend mana on your spell, and no other seat ever helps (read/grant_keyword.js assist): it never triggers (Game: rd.never)
  if (/^when you cast that spell, if another player spent mana to cast it,/i.test(String(rec.a.text || '').trim()) || /(?:^|\. )when you cast that spell, if another player spent mana to cast it,/i.test(String(rec.a.text || ''))) {
    rd = { never: true, who: 'you', adj: {}, condRead: true };
    Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
    Object.defineProperty(tr, 'rdCast', { value: rd, enumerable: false, configurable: true, writable: true });
    return rd; }
  if (tr.rdCopyWatch) rd = { copyWatch: true, adj: {} };
  else rd = readHead(rec.a.text, def);
  if (!rd.unread) rd.condRead = condRestated(rd, tr.condition, headOf(rec.a.text, def));
  if (rd.whileCtl) rd.condRead = false;
  if (!rd.unread && !rd.condRead && rd.sameNameXw && tr.condition && /^whenever you play a card \(casting a spell or playing a land\)$/i.test(String(tr.condition.text || '').trim())) rd.condRead = true;   // e3 (Search the City): the data's gloss of the head   // trip3 (Social Snub): the condition is tested (Game#_triggerCtx, filter.js condition)
  // T326 day B (Tablet of the Guilds): "Whenever you cast a spell, if it's at least one of the chosen colors, …": the spell shares a
  // color with the source's two chosen colors (Game#_entered obj.chosenColors); checked as it triggers and as it resolves alike
  if (!rd.unread && !rd.condRead && tr.condition && /^if it'?s at least one of the chosen colou?rs$/i.test(String(tr.condition.text || '').trim())) { rd.adj = Object.assign({}, rd.adj, { chosenColours: true }); rd.condRead = true; }
  // T326 (Gandalf the Grey): the data filed the modal head "choose one that hasn't been chosen" as the trigger's condition (read/modal.js unchosen)
  if (!rd.unread && !rd.condRead && tr.condition && /^choose one that hasn'?t been chosen(?: this turn)?$/i.test(String(tr.condition.text || '').trim()) && /, choose one that hasn'?t been chosen(?: this turn)? —/i.test(String(rec.a.text || ''))) rd.condRead = true;
  // e3e415 (Captured by the Consulate): "Whenever an opponent casts a spell, if it has a single target, …": the head's "with a single target" (115.7a)
  if (!rd.unread && !rd.condRead && !rd.targets && tr.condition && /^if it has a single target$/i.test(String(tr.condition.text || '').trim())) { rd.targets = { k: 'any', single: true, only: true }; rd.condRead = true; }
  // T326 (Ink-Treader Nephilim): "…, if that spell targets only this creature, …": the intervening if is the head's "that targets only ~"
  if (!rd.unread && !rd.condRead && !rd.targets && tr.condition && /^if that spell targets only (?:this creature|~)$/i.test(String(tr.condition.text || '').trim())) { rd.targets = { k: 'self', only: true }; rd.condRead = true; }
  // e3 (Beamsplitter Mage): "…, if you control one or more other creatures that spell could target, choose one of those creatures. Copy
  // that spell. …": with none the copy step has no creature to aim at and makes no copy (effects.js per_creature pickOne)
  if (!rd.unread && !rd.condRead && rd.targets && rd.targets.k === 'self' && rd.targets.only && tr.condition && /^if you control one or more other creatures that spell could target$/i.test(String(tr.condition.text || '').trim()) && /, choose one of those creatures\. copy that spell\. the copy targets the chosen creature\.?$/i.test(String(rec.a.text || ''))) rd.condRead = true;
  // trip3 (Feather, Radiant Arbiter): the data's condition "that targets only <full name>" restates the head's "that targets only ~"
  if (!rd.unread && !rd.condRead && rd.targets && rd.targets.k === 'self' && rd.targets.only && tr.condition && def && String(tr.condition.text || '').trim().toLowerCase() === 'that targets only ' + String(def.name || '').toLowerCase()) rd.condRead = true;
  // c5 (Inkling Mascot): the data's condition "spell targets a creature" restates the head's "that targets a creature"
  if (!rd.unread && !rd.condRead && rd.targets && rd.targets.k === 'perm' && !rd.targets.only && String(rd.targets.types) === 'creature' && tr.condition && /^(?:that )?spell targets an? creature$/i.test(String(tr.condition.text || '').trim()) && /\bthat targets an? creature\b/i.test(String(rec.a.text || ''))) rd.condRead = true;
  if (!rd.unread && rd.gyAct && tr.condition && /^you cast a spell from your graveyard or activate an ability of a card in your graveyard$/i.test(String(tr.condition.text || '').trim())) rd.condRead = true;
  if (rd.paidBySrc && tr.spentFrom) rd.spentText = tr.spentFrom;   // T342: that one of its mana abilities (cards.js splitSpentRider)
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdCast', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}

/** cards.js castOptions: read every cast trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.event === 'cast_spell') read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
function cmp(v, c) { return c.op === '>=' ? v >= c.n : c.op === '<=' ? v <= c.n : v === c.n; }
const mvOf = o => (o.def.mv || 0) + (o.castX || 0);           // 202.3e: X counts on the stack
/** Does the spell (object `o` on the stack, or a castLog entry's def) fit { alts, adj }? */
function spellFits(G, f, o, src, F) {
  const d = o.def;
  // T22: types / subtypes an effect gives the spell off the battlefield (Biotransference, Encroaching Mycosynth, Arcane Adaptation)
  const exT = F && G && F.offBfTypes ? F.offBfTypes(G, o) : [], exS = F && G && F.extraSubs && o.zone !== 'battlefield' ? F.extraSubs(G, o) : [];
  const types = exT.length ? new Set([...d.types, ...exT]) : d.types, subs = exS.length ? (d.subLc || []).concat(exS) : d.subLc || [];
  const isW = w => (w === 'spell' ? true : w === 'permanent' ? !!d.isPermanent : TYPES.has(w) ? types.has(w) : subs.includes(w) || (F && G && o.zone === 'battlefield' && F.hasSub(G, o, w)));
  const altOk = a => isW(a.noun) && a.all.every(isW) && adjFits(a.adj || {}, o, src, G);
  if (f.alts && f.alts.length && !f.alts.some(altOk)) return false;
  return adjFits(f.adj || {}, o, src, G);
}
function adjFits(a, o, src, G) {
  const d = o.def, sup = d.supertypes || new Set(), subs = d.subLc || [];
  const F = G && require('../filter'), cols = F && F.colsOf ? F.colsOf(G, o) : d.colors || [];   // T326 (Celestial Dawn: your spells' colour off the battlefield)
  if (a.legendary != null && (sup.has('legendary') || !!d.isLegendary) !== a.legendary) return false;
  if (a.snow && !sup.has('snow')) return false;
  if (a.modal && !(o.castModes > 0)) return false;   // c5c34c (Riku of Many Paths): a mode chosen as it was cast (Game#cast)
  if (a.historic && !(sup.has('legendary') || d.isLegendary || d.types.has('artifact') || subs.includes('saga'))) return false;
  if (a.outlaw && !['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'].some(s => subs.includes(s))) return false;
  if (a.permanent && !d.isPermanent) return false;
  if (a.adventure && !subs.includes('adventure')) return false;
  if (a.hasAdventure && d.layout !== 'adventure') return false;
  if (a.kicked && !o.kicked) return false;
  if (a.prepared && !o.preparedOn) return false;   // twin a5 (Codie, Ravenous Codex): a copy cast from a prepared creature (Game castPrepared cp.preparedOn)
  if (a.teamwork && !o.teamworkPaid) return false;   // e3e415 (Virtual Assistant): cast paying its teamwork (Game#cast obj.teamworkPaid)
  if (a.phyPip && !((d.cost && d.cost.phy) || []).length) return false;   // e3e415 (Rage Extractor)
  if (a.colours && !a.colours.some(c => cols.includes(c))) return false;
  if (a.both && !a.both.every(c => cols.includes(c))) return false;
  if (a.notColours && a.notColours.some(c => cols.includes(c))) return false;
  if (a.colourless && cols.length) return false;
  if (a.multicolour && cols.length < 2) return false;
  if (a.mono && cols.length !== 1) return false;
  if (a.nColours && !cmp(cols.length, a.nColours)) return false;
  if (a.notTypes && a.notTypes.some(t => d.types.has(t))) return false;
  if (a.notSubs && a.notSubs.some(s => subs.includes(s))) return false;
  const mv = o.castX != null ? mvOf(o) : (d.mv || 0);
  if (a.mv && !cmp(mv, a.mv)) return false;
  if (a.mvIn && !a.mvIn.includes(mv)) return false;
  if (a.mvOdd && mv % 2 !== 1) return false;
  if (a.mvEven && mv % 2 !== 0) return false;
  if (a.power && !(d.isCreature && cmp(d.basePower != null ? d.basePower : (d.power || 0), a.power))) return false;
  if (a.powIn && !(d.isCreature && a.powIn.includes(+(d.basePower != null ? d.basePower : (d.power || 0)) || 0))) return false;
  if (a.xCost && !(d.cost && d.cost.x)) return false;
  if (a.pipCol && !(d.cost && [].concat(d.cost.pips || [], d.cost.phy || []).some(p => String(p).includes(a.pipCol)))) return false;   // T326 day D (Namor)
  if (a.mvGtPctr && !(G && mv > ((G.you.pcounters && G.you.pcounters[a.mvGtPctr]) || 0))) return false;   // T223 (Mizzix)
  if (a.mvSrcCtr != null && !(src && src.zone === 'battlefield' && mv === ((src.counters && src.counters[a.mvSrcCtr]) || 0))) return false;   // T223
  if (a.nameInGy && !(G && G.you.graveyard.some(x => x.def.name === d.name || (x.def.frontName && x.def.frontName === (d.frontName || d.name))))) return false;   // T223
  if (a.nameExiledSrc && !(src && G && (G.table ? G.table.games : [G]).some(h => h.you.exile.some(y => (y.exiledWith === src || (src.exileUntil || []).some(u => (u.o || u) === y)) && y.def.name === d.name)))) return false;   // c5c34c (Circle of Confinement)
  if (a.kws && !a.kws.some(k => d.keywords && d.keywords.has(k))) return false;
  if (a.chosenColour && !(src && src.chosenColor && cols.includes(String(src.chosenColor)[0] === 'b' && /blue/i.test(src.chosenColor) ? 'U' : (COLOURS[lc(src.chosenColor)] || src.chosenColor)))) return false;
  if (a.chosenType && !(src && src.chosenType && subs.includes(lc(src.chosenType)))) return false;
  if (a.chosenName && !(src && src.chosenName && d.name === src.chosenName)) return false;   // e2 (Curse of Silence)
  if (a.chosenParity && !(src && src.chosenParity && ((mv % 2 === 1) === (src.chosenParity === 'odd')))) return false;   // T326 (Gollum: zero is even)
  if (a.chosenColours && !(src && src.chosenColors && src.chosenColors.some(c => cols.includes(c)))) return false;   // T326 day B (Tablet of the Guilds)
  if (a.anyStatN != null) { const n = a.anyStatN, cr = d.isCreature || (d.types && d.types.has('creature')); if (!(mv === n || (cr && ((d.basePower != null ? d.basePower : d.power) === n || (d.baseToughness != null ? d.baseToughness : d.toughness) === n)))) return false; }   // T326 batch 11: printed power / toughness of a creature spell (208.3)
  if (a.chosenNumMv) { const n = src ? src.chosenNumber : null; if (n == null || mv !== n) return false; }   // T326 (Nyota Uhura, Communications)
  if (a.chosenNumStat) { const n = src ? src.chosenNumber : null; if (n == null) return false; const cr = d.isCreature || (d.types && d.types.has('creature')); if (!(mv === n || (cr && ((d.basePower != null ? d.basePower : d.power) === n || (d.baseToughness != null ? d.baseToughness : d.toughness) === n)))) return false; }   // T180
  if (a.notOwned && !(o.stolen || o.ownerCard || o.borrowed)) return false;
  if (a.card && o.castCopy) return false;
  if (a.newType && G && subs.some(s => G.bf.some(x => G.isCreature(x) && F0.hasSub(G, x, s)) || G.you.graveyard.some(x => x.def.isCreature && (x.def.subLc || []).includes(s)))) return false;   // Volo: none of its types is among them
  if (a.newType && !d.isCreature) return false;
  if (a.noColYours && G) { const H = (src && src.home) || G; if (H.bf.some(x => x.zone === 'battlefield' && !x.phasedOut && H.isCreature(x) && F.colsOf(H, x).some(c => cols.includes(c)))) return false; }
  if (a.sharesSrc && !sharesType(G, o, src)) return false;
  if (a.sharesImprint) { const im = src && src.imprinted; if (!im || im.zone !== 'exile' || !((im.def.colors || []).some(c => cols.includes(c)) || (im.def.mv || 0) === mv)) return false; }   // T326 (Thought Prison)
  if (a.sharesCommander && !(G && G.commander && G.commander.def.subLc.some(s => subs.includes(s)))) return false;
  return true;
}

/** 700.? kinship-style "shares a creature type": the spell's creature types against the source's current ones (changeling: all). */
function sharesType(G, o, src) {
  if (!src || !src.def || o === src) return false;
  const ct = (x, subs) => (x.def.isCreature || x.def.types.has('kindred') || x.def.types.has('tribal')) ? (x.def.keywords && x.def.keywords.has('changeling') ? 'all' : subs) : null;
  const H = (src.home || G), a = ct(o, (o.def.subLc || []).slice()), b = ct(src, src.zone === 'battlefield' && H && H.bf ? require('../filter').subsOf(H, src) : (src.def.subLc || []).slice());
  if (!a || !b) return false;
  if (a === 'all') return b === 'all' || b.length > 0; if (b === 'all') return a.length > 0;
  return a.some(x => b.includes(x));
}
/** The caster's spells this turn up to and including this one (castLog entries: { def, obj }), counted against nth.f. */
function nthOk(G, rd, evt, src, F) {
  const nth = rd.nth; if (!nth) return true;
  // only this turn's spells: an entry from an earlier turn (a log not yet reset at this seat's turn boundary) is not counted
  // e2 (Nullstone Gargoyle): "the first noncreature spell of a turn": every player's spells this turn (each castLog is reset as a
  // turn begins, Table#seatTurn / Game#yourTurn), the one just cast among them
  if (nth.table) { const T = G && G.table; if (!T || !evt.obj) return false;
    const all = T.games.flatMap(h => h.you.castLog || []), me = all.find(e => e.obj === evt.obj); if (!me) return false;
    const fitT = e => !!e.def && spellFits(G, nth.f, { def: e.def, kicked: e.kicked, castX: e.castX, stolen: e.stolen }, src, F);
    if (!fitT(me)) return false;
    const seq = e => e.seq != null ? e.seq : 0; const prior = all.filter(e => e !== me && fitT(e) && seq(e) < seq(me));
    return prior.length + 1 === nth.n; }
  const L0 = Array.isArray(evt.castLog) ? evt.castLog : [], now = L0.length ? L0[L0.length - 1].turn : undefined;
  const log = now === undefined ? L0 : L0.filter(e => e.turn === undefined || e.turn === now);
  if (!log.length) return false;
  const fit = e => (!nth.from || e.from === nth.from) && (e.def ? spellFits(G, nth.f, { def: e.def, kicked: e.kicked, castX: e.castX, stolen: e.stolen }, src, F) : true);
  const k = log.filter(fit).length;           // the last entry is this spell (Game#cast pushes it before the event)
  return nth.not ? k !== nth.n || !fit(log[log.length - 1]) : fit(log[log.length - 1]) && k === nth.n;
}

/**
 * Game#_emit: does this cast_spell event (evt.obj was cast or copied; evt.controller 'you' = g's own, 'opp' = forwarded with
 * evt.opp) set off this trigger of src? g is the trigger's controller.
 */
function fits(g, rd, evt, src, F) {
  if (rd.orRd && fits(g, rd.orRd, evt, src, F)) return true;   // b33: "an equipment spell or a spell that targets …"
  const o = evt.obj; if (!o) return false;
  if (rd.copyWatch) return false;                                  // queued by copyStackSpell, never by a cast
  if (rd.castWay || rd.opening || rd.dilemma) return false;   // (c5c34c rd.dilemma: heard on 'dilemma', Game#_emit)                     // T326: queued by Game#cast (the permission's source), never heard (e2: rd.opening, Chancellor of the Annex, the same)
  if (evt.copy && !rd.copy) return false;                          // 707.10: a copy is not cast
  const mine = evt.controller !== 'opp';
  const caster = mine ? g : ((evt.opp && evt.opp.game) || o.home || g);
  if (rd.self) { if (o !== src || !mine) return false; }
  else {
    if (rd.who === 'you' && !mine) return false;
    if (rd.who === 'opp' && mine) return false;
    if (rd.who === 'other' && mine) return false;
    if (rd.who === 'enchanted' && src.enchantsPlayer !== caster) return false;
    if (rd.who === 'chosen' && !(src.chosenPlayer && (src.chosenPlayer === caster || src.chosenPlayer.game === caster))) return false;
    if (rd.other && o === src) return false;
    if (!(evt.copy && rd.copyAny) && !spellFits(caster, rd, o, src, F)) return false;   // (T223: "or copies a spell": any copy)
    if (!(evt.copy && rd.copyAny) && !nthOk(caster, rd, evt, src, F)) return false;
  }
  if (rd.expend && !(mine && evt.expend && evt.expend[0] < rd.expend && evt.expend[1] >= rd.expend)) return false;   // expend N: this spell spent the Nth mana
  if (rd.paidBySrc && !(rd.spentText ? (o.paidAbil || []).some(p => p.obj === src && p.text === rd.spentText) : (o.paidWith || []).includes(src))) return false;      // its own mana paid for the spell (T342: that ability's)
  if (rd.commanderSpell && !(o.isCommander && !evt.copy)) return false;     // T319: the spell is your commander
  if (rd.minTypes && ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].filter(t => o.def.types && o.def.types.has(t)).length < rd.minTypes) return false;   // Rendmaw
  if (evt.event === 'play_card' && !rd.playCard) return false;
  if (rd.xwSrc && !(o.leftXw && o.leftXw === src)) return false;   // c5 (Prowl)
  if (rd.sameNameXw && !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(x => x.exiledWith === src && x !== o && x.def.name === o.def.name))) return false;   // e3 (Search the City)
  if (rd.srcAttacking && !(src && src.zone === 'battlefield' && src.attacking)) return false;   // T23
  if (rd.ctlCommander && !g.bf.some(x => x.isCommander && (x.owner || g) === g)) return false;   // T326 batch 11 (903.3: your commander, on the battlefield under your control)
  if (rd.srcCtr && !(src && src.zone === 'battlefield' && ((src.counters && src.counters[rd.srcCtr.kind]) || 0) >= rd.srcCtr.n)) return false;   // T326 batch 11
  if (rd.mvVsPower) {   // T23 (T326: a delayed trigger's maker, effects.js turnWhen powerSrc: its power now, else as it last was on the battlefield, 608.2h)
    const ps = src && src.powerSrc, p = ps ? (ps.zone === 'battlefield' && (ps.moves || 0) === src.powerSrcMoves ? (ps.home || g).chars(ps).power : ps.lastKwMove === src.powerSrcMoves + 1 ? ps.lastPower : null) : src && src.zone === 'battlefield' ? (src.home || g).chars(src).power : null;
    const mv = o.def.mv || 0; if (p == null || (rd.mvVsPower === '<' ? !(mv < p) : rd.mvVsPower === '<=' ? !(mv <= p) : rd.mvVsPower === '=' ? mv !== p : !(mv > p))) return false; }
  if (rd.from) {
    const fr = evt.from || 'hand';
    if (rd.from === 'not_hand' ? fr === 'hand' || evt.copy : rd.from === 'not_exile' ? fr === 'exile' : fr !== rd.from) return false;
  }
  if (rd.during) {
    const T = g.table, act = T ? T.active : g;
    if (rd.during === 'your_turn' && act !== g) return false;
    if (rd.during === 'opp_turn' && act === g) return false;
    if (rd.during === 'their_turn' && act !== caster) return false;
    if (rd.during === 'combat' && !(act && act.phase === 'combat')) return false;
    if (rd.during === 'your_main' && !(act === g && /^main/.test(String(g.phase)))) return false;
  }
  if (rd.targets) {
    const tg = (evt.targets || []).filter(Boolean), tk = rd.targets;
    let hits = targetHits(g, tk, evt, src, F);
    // T289: "with a single target" / "with two or more targets" (k 'any'): every target counts, a player too (115.7a; Game#cast
    // evt.nTargets); Lightning Bolt aimed at a player is a spell with a single target
    if (tk.k === 'any' && evt.nTargets != null && evt.nTargets > tg.length) {
      if (tk.min && evt.nTargets < tk.min) return false;
      if (tk.single && evt.nTargets !== 1) return false;
      return true;
    }
    // (T326 Reparations, tk.you: the caster's player picks, seen from the caster, name this player)
    if (!hits.length && tk.you && evt.castCtx) { const pc = evt.castCtx, cg = caster || (evt.obj && evt.obj.home);
      const isMe = p => p && !p.obj && ((p.self && cg === g) || (p.opp && p.opp.game === g));
      if ([...((pc.tpPick && pc.tpPick.values()) || [])].some(isMe) || [...((pc.anyPick && pc.anyPick.values()) || [])].some(isMe)) return true; }
    // (b48 Danitha, Spear of Agony, tk.oppP: the caster's player picks name one of the caster's opponents)
    if (!hits.length && tk.oppP && evt.castCtx) { const pc = evt.castCtx, isOpp = p => p && !p.obj && !!p.opp;
      if ([...((pc.tpPick && pc.tpPick.values()) || [])].some(isOpp) || [...((pc.anyPick && pc.anyPick.values()) || [])].some(isOpp)) return true; }
    if (!hits.length) return false;
    if (tk.min && hits.length < tk.min) return false;
    if (tk.only && hits.length !== tg.length) return false;
    if (tk.single && new Set(tg).size !== 1) return false;
  }
  return true;
}
/** The cast spell's targets (as announced, evt.targets) that the head's "that targets <…>" words name (c5c34c: split out of fits,
 *  so "put that many +1/+1 counters" counts them: Arcee, Acrobatic Coupe; filter.js quantity). */
function targetHits(g, tk, evt, src, F) {
  {
    const tg = (evt.targets || []).filter(Boolean);
    const isC = x => x && x.def && (x.home || g).isCreature && (x.home || g).isCreature(x);
    const is1 = (x, t) => (t === 'permanent' ? true : t === 'creature' ? isC(x) : x.def.types.has(t) || (F ? F.hasSub(x.home || g, x, t) : (x.def.subLc || []).includes(t)));
    const modOk = x => !tk.modified || (!!x.counters && Object.values(x.counters).some(v => v > 0)) || (x.home || g).bf.some(y => y.attachedTo === x && (y.def.isEquipment || y.def.isAura));
    const typeOk = x => x.def && x.zone === 'battlefield' && tk.types.some(t => is1(x, t)) && !(tk.notTypes || []).some(t => is1(x, t)) && modOk(x);
    let hits;
    if (tk.k === 'self') hits = tg.filter(x => x === src);
    else if (tk.k === 'own') hits = tg.filter(x => typeOk(x) && (x.home || g) === g);
    else if (tk.k === 'not_own') hits = tg.filter(x => typeOk(x) && (x.home || g) !== g);
    else if (tk.k === 'any') hits = tg;
    else hits = tg.filter(typeOk);
    if (tk.notSelf) hits = hits.filter(x => x !== src);   // e2 (Ivy)
    return hits;
  }
}

// ---------------------------------------------------------------------------------------------------- statics
// Veyran, Voice of Duality: "If you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you
// control to trigger, that ability triggers an additional time."
const EXTRA_RE = /if you casting or copying an instant or sorcery spell causes a triggered ability of a permanent you control to trigger/;
function extraOf(ct) { return EXTRA_RE.test(lc(ct)) && /additional time/.test(lc(ct)) ? { kind: 'spell_trigger_extra', types: ['instant', 'sorcery'] } : null; }
/** Does a cast doubling static apply to this event of g's? */
function extraFits(g, evt) { const o = evt && evt.obj; return !!(o && evt.controller !== 'opp' && (o.def.types.has('instant') || o.def.types.has('sorcery'))); }

/** A copy put on the stack (707.10) sets off only a cast trigger read as "cast or copy" (granted triggers too). */
function hearsCopy(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr || tr.event !== 'cast_spell') return false;
  const rd = read(rec, def || {});
  return !rd.unread && !!rd.copy;
}

/** b-mix19 (Medomai's Prophecy III: "When you cast a spell with the chosen name for the first time this turn, draw two cards."): the
 *  data files the delayed head as the effect's condition; true for that condition (effects.js makes the delayed trigger, 603.7) */
function delayedChosenName(e) { return !!(e && e.condition && /^when you cast a spell with the chosen name for the first time this turn$/i.test(String(e.condition.text || '').trim().replace(/\.$/, ''))); }
/** …and its words after the delayed head ("draw two cards."), from the ability's text */
function delayedChosenTail(text) { const m = /\bwhen you cast a spell with the chosen name for the first time this turn, (.+)$/i.exec(String(text || '').trim()); return m ? m[1] : ''; }
module.exports = { delayedChosenName, delayedChosenTail, read, readHead, parse, fits, targetHits, hearsCopy, spellFits, readSpellWords, extraOf, extraFits, EXTRA_RE };
