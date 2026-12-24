'use strict';
// P12 trigger:etb. Every wording decision about WHEN an enters-the-battlefield trigger fires is read here, once, into
// fields on the trigger (rec.a.trigger.rdEtb); Game#_emit decides from those fields only (fits()).
//
//   rd = {
//     self       "when this creature / ~ enters": only its own arrival
//     orSelf     "this creature or another Ally you control": itself, or another permanent that fits
//     other      "another …": never itself
//     whose      'you' | 'opp' | 'any': who controls the entering permanent ("you control", "under your control", "an opponent controls")
//     alts       what enters, any of: [{ noun: 'creature' | 'permanent' | <card type> | <subtype>, all: [card types also required], adj }]
//     adj        qualifiers on every alternative: token / nontoken, legendary, snow, basic, nonbasic, historic, outlaw, faceDown,
//                commander, colours / notColours / colourless / multicolour, notTypes, notSubs, kws, power / toughness / mv
//                ({op, n}), chosenType, tGtP (toughness greater than power), dfc
//     n          1 (each one) | 'some' ("one or more": once per group entering together) | k ("two or more": once, when k fit)
//     untapped   "enters untapped" (the permanent itself)
//     from       'graveyard' | 'your graveyard' | 'exile': where it came from
//     during     'declare_attackers' | 'combat' | 'your_turn' | 'opp_turn'
//     pair       the other event of an "enters or …" head (that half is its own trigger record, another part's)
//     kw         the keyword whose trigger this is (evolve, graft, living weapon, for mirrodin!, job select, …)
//     perObject  "whenever one or more … enter, … that many / those": one instance per permanent (the effect counts them)
//     condRead   the data's trigger condition only restates a part of the head read here (untapped, from, during):
//                Game#_triggerCtx does not evaluate it again
//     unread     the words not understood: the trigger never fires and Game#skip records the gap
//   }
//
// Statics read here too: Panharmonicon's "If a(n) <X> entering causes a triggered ability of a permanent you control to
// trigger, that ability triggers an additional time" (extraOf, used by rules.js) and Torpor Orb's / Elesh Norn's
// "<X> entering don't cause abilities [of permanents your opponents control] to trigger" (lockOf, used by
// read/restriction.js).

const SUBS = new Set(require('../subtypes.json'));
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const CARD_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent', 'kindred', 'tribal']);
const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const KWS = new Set(['flying', 'defender', 'trample', 'haste', 'vigilance', 'reach', 'deathtouch', 'lifelink', 'menace', 'first strike',
  'double strike', 'hexproof', 'indestructible', 'flash', 'ward', 'infect', 'toxic', 'shroud', 'protection', 'changeling', 'prowess', 'horsemanship',
  'shadow', 'fear', 'intimidate', 'skulk', 'islandwalk', 'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'flanking', 'banding', 'myriad',
  'annihilator', 'persist', 'undying', 'wither', 'exalted', 'cascade', 'mutate', 'evolve', 'riot', 'bushido', 'ninjutsu', 'backup', 'squad',
  'offspring', 'mobilize', 'convoke', 'affinity', 'delve', 'storm', 'flashback', 'kicker', 'madness', 'morph', 'disguise', 'cleave', 'decayed']);
// Keyword triggers that are "when this enters" (or "whenever another creature enters …") by definition.
const KW_ETB = {
  'living weapon': { self: true }, 'for mirrodin!': { self: true }, 'job select': { self: true }, exploit: { self: true }, ravenous: { self: true },
  fabricate: { self: true }, hideaway: { self: true }, offspring: { self: true }, squad: { self: true }, backup: { self: true }, tribute: { self: true }, champion: { self: true },
  evolve: { other: true, whose: 'you', alts: [{ noun: 'creature', all: [] }] },
  graft: { other: true, whose: 'any', alts: [{ noun: 'creature', all: [] }] },
  soulbond: { orSelf: true, other: true, whose: 'you', alts: [{ noun: 'creature', all: [] }] },
};

const lc = s => String(s || '').toLowerCase();
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);
function sing(w) {
  if (CARD_TYPES.has(w) || SUBS.has(w)) return w;
  const cands = [w.replace(/ies$/, 'y'), w.replace(/ves$/, 'f'), w.replace(/ves$/, 'fe'), w.replace(/es$/, ''), w.replace(/s$/, ''), w === 'mice' ? 'mouse' : null, w === 'dwarves' ? 'dwarf' : null];
  for (const c of cands) if (c && (CARD_TYPES.has(c) || SUBS.has(c))) return c;
  return null;
}
// "Aang, Swift Savior" is called "Aang" in its text; the front and back faces both name themselves.
function names(def) {
  const out = new Set();
  for (const n of [def && def.name, def && def.frontName, def && def.faceName, def && def.copyName].concat(String((def && def.name) || '').split(' // '))) {
    if (!n) continue; const l = lc(n).trim(); if (!l) continue;
    out.add(l); out.add(l.split(',')[0].trim()); out.add(l.split(' of ')[0].trim()); out.add(l.split(' the ')[0].trim());
  }
  return [...out].filter(x => x.length > 2).sort((a, b) => b.length - a.length);
}

// ---------------------------------------------------------------------------------------------------- filter words
// "nontoken artifact creature or Vehicle you control with power 2 or less" → { alts, adj, whose, unread }
const ADJ = {
  token: a => { a.token = true; }, nontoken: a => { a.token = false; }, legendary: a => { a.legendary = true; }, nonlegendary: a => { a.legendary = false; },
  snow: a => { a.snow = true; }, basic: a => { a.basic = true; }, nonbasic: a => { a.basic = false; }, historic: a => { a.historic = true; },
  outlaw: a => { a.outlaw = true; }, 'face-down': a => { a.faceDown = true; }, colorless: a => { a.colourless = true; }, multicolored: a => { a.multicolour = true; },
  'double-faced': a => { a.dfc = true; }, other: a => { a.other = true; }, untapped: a => { a.untapped = true; }, tapped: a => { a.tapped = true; },
};
const WHOSE = [
  [/\s+(?:that )?you control$/, 'you'], [/\s+(?:that )?your team controls$/, 'you'], [/\s+(?:that )?you don'?t control$/, 'opp'],
  [/\s+(?:that )?an opponent controls$/, 'opp'], [/\s+(?:that )?your opponents control$/, 'opp'], [/\s+(?:that )?a player controls$/, 'any'],
  [/\s+(?:that )?you own$/, 'own'], [/\s+(?:that )?enchanted player controls$/, 'enchanted'], [/\s+(?:that )?an opponent owns$/, 'opp_own'],
];
function readFilter(s0) {
  let s = lc(s0).replace(/\band\/or\b/g, 'or').replace(/\s+/g, ' ').trim();
  const out = { alts: [], adj: {}, whose: null };
  // after the noun: "with …", "of the chosen type"
  const post = [];
  for (;;) {
    let m;
    // T39: "with power or toughness 1 or less" (Arnyn, Deathbloom Botanist): either one fits
    if ((m = /\s+with power or toughness (\d+) or (greater|less)$/.exec(s))) out.adj.powOrTough = { op: m[2] === 'greater' ? '>=' : '<=', n: +m[1] };
    else if ((m = /\s+with (power|toughness|mana value) (\d+|x) or (greater|less)$/.exec(s))) { out.adj[m[1] === 'mana value' ? 'mv' : m[1]] = { op: m[3] === 'greater' ? '>=' : '<=', n: +m[2] }; }
    else if ((m = /\s+with (power|toughness|mana value) (\d+) or (greater|less) and (power|toughness|mana value) (\d+) or (greater|less)$/.exec(s))) return { unread: s0 };
    else if ((m = /\s+with toughness greater than its power$/.exec(s))) out.adj.tGtP = true;
    else if ((m = /\s+with power equal to its toughness$/.exec(s))) out.adj.pEqT = true;
    else if ((m = /\s+with base power and toughness (\d+)\/(\d+)$/.exec(s))) out.adj.basePT = [+m[1], +m[2]];
    else if ((m = /\s+with base power (\d+)$/.exec(s))) out.adj.basePower = +m[1];
    else if ((m = /\s+of the chosen type$/.exec(s))) out.adj.chosenType = true;
    else if ((m = /\s+other than an? basic land$/.exec(s))) out.adj.notBasicLand = true;   // c5c34c (Eye of Singularity)
    else if ((m = /\s+named ([^,]+)$/.exec(s))) out.adj.named = m[1];
    else if ((m = /\s+with ([a-z ]+?)$/.exec(s)) && m[1].split(/ or | and /).every(k => KWS.has(k))) out.adj.kws = m[1].split(/ or | and /);
    else if ((m = /\s+with ([a-z ]+(?:, [a-z ]+)+)$/.exec(s)) && m[1].split(/,? (?:or|and) |, /).every(k => KWS.has(k))) out.adj.kws = m[1].split(/,? (?:or|and) |, /);   // T326 (Path of Mettle): "with first strike, double strike, vigilance, or haste": any of them
    else break;
    post.push(m[0]); s = s.slice(0, s.length - m[0].length);
  }
  for (const [re, w] of WHOSE) { const m = re.exec(s); if (m) { out.whose = w; s = s.slice(0, m.index); break; } }
  if (/\swith\s|\bthat\b|\bwhose\b|\bexiled\b|\bthis way\b|\bput onto\b|\bchosen\b(?! type)/.test(s)) return { unread: s0 };
  // the nouns: "artifact or creature", "Mutant, Ninja, or Turtle", "noncreature, nonland permanents"
  const items = s.split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim().replace(/^(?:a|an)\s+/, '')).filter(Boolean);
  let carry = [];
  for (const it of items) {
    let ws = it.split(' ');
    { const pt = /^(\d+)\/(\d+)$/.exec(ws[0]); if (pt && ws.length > 1) { out.adj.pt = [+pt[1], +pt[2]]; ws = ws.slice(1); } }
    if (/^outlaws?$/.test(ws[ws.length - 1])) { out.adj.outlaw = true; ws = ws.slice(0, -1).concat('permanent'); }
    if (/^tokens?$/.test(ws[ws.length - 1])) { out.adj.token = true; ws = ws.slice(0, -1); if (!ws.length || !sing(ws[ws.length - 1])) ws = ws.concat('permanent'); }
    const last = ws[ws.length - 1];
    const noun = sing(last);
    const isAdj = w => ADJ[w] || COLOURS[w] || /^non-?/.test(w) || (CARD_TYPES.has(w) && w !== 'permanent') || !!sing(w);
    if (!noun || (CARD_TYPES.has(noun) && noun !== 'permanent' && ws.length > 1 && !ws.slice(0, -1).every(isAdj))) {
      if (ws.every(w => ADJ[w] || COLOURS[w] || /^non-?/.test(w))) { carry = carry.concat(ws); continue; }   // "noncreature," before "nonland permanents"
      return { unread: s0 };
    }
    const alt = { noun, all: [] }, aa = {};
    for (const w of carry.concat(ws.slice(0, -1))) {
      if (ADJ[w]) ADJ[w](aa);
      else if (COLOURS[w]) (aa.colours = aa.colours || []).push(COLOURS[w]);
      else if (/^non-?/.test(w)) {
        const x = w.replace(/^non-?/, '');
        if (COLOURS[x]) (aa.notColours = aa.notColours || []).push(COLOURS[x]);
        else if (CARD_TYPES.has(x)) (aa.notTypes = aa.notTypes || []).push(x);
        else if (sing(x)) (aa.notSubs = aa.notSubs || []).push(sing(x));
        else return { unread: s0 };
      } else if (CARD_TYPES.has(w)) alt.all.push(w);
      else if (sing(w)) alt.all.push(sing(w));
      else return { unread: s0 };
    }
    carry = [];
    alt.adj = aa;
    out.alts.push(alt);
  }
  if (carry.length || !out.alts.length) return { unread: s0 };
  // adjectives every alternative shares are the whole filter's ("nontoken Elf or Warrior" reads as one in practice only when
  // written once per item); otherwise each alternative keeps its own ("a legendary permanent or an artifact")
  const key = a => JSON.stringify(a.adj);
  if (out.alts.length === 1 || out.alts.every(a => key(a) === key(out.alts[0]))) { if (out.alts[0].adj.other) { out.adj.other = true; } Object.assign(out.adj, out.alts[0].adj); for (const a of out.alts) delete a.adj; }
  else if (out.alts.some(a => a.adj.other)) return { unread: s0 };
  return out;
}

// ---------------------------------------------------------------------------------------------------- the head
const PAIRS = [
  [/^ or attacks?\b/, 'attack'], [/^ or dies\b/, 'dies'], [/^ or leaves the battlefield\b/, 'ltb'], [/^ or is turned face up\b/, 'turned_face_up'],
  [/^ or becomes monstrous\b/, 'becomes_monstrous'], [/^ or deals combat damage to a player\b/, 'deal_combat_damage'], [/^ or blocks\b/, 'block'],
  [/^ or the creature it haunts dies\b/, 'haunt'], [/^ or transforms into [^,]+$/, 'transforms'], [/^ or transforms\b/, 'transforms'],
  [/^ or is put into a graveyard from the battlefield\b/, 'dies'], [/^ or whenever you [a-z ]+$/, 'other'],
  [/^ and at the beginning of (?:your|each) upkeep\b/, 'upkeep'], [/^ and at the beginning of your end step\b/, 'end_step'],
  [/^ and whenever you fully unlock a room\b/, 'unlock'], [/^ and whenever [^,]+$/, 'other'], [/^ or becomes saddled\b/, 'saddled'],
  [/^ or (?:becomes|a|an|is|another|enchanted|equipped) [^,]+$/, 'other'], [/^ and when you [^,]+$/, 'other'], [/^ and at the beginning of [^,]+$/, 'other'],
];
function readHead(text, def) {
  let t = String(text || '').replace(/\s*\([^)]*\)/g, '').trim();
  { const ls = t.split('\n'); t = ls.find(x => /\bwhen(?:ever)?\b/i.test(x)) || ls[0]; }
  // "When Captain Archer enters", "When Q enters": a run of capitalised words sharing a word with the card's name is the card itself.
  { const cm = /^(?:[^—]{1,60}—\s*)?(When|Whenever) ((?:[A-Z\u00C0-\u00DE][\p{L}\w'".&-]*)(?: (?:[A-Z\u00C0-\u00DE][\p{L}\w'".&-]*|of|the|and|&))*) (enters?|or )/u.exec(t);
    const nw = new Set(lc(def && def.name).split(/[^\p{L}0-9'"]+/u).filter(w => w.length > 0 && !/^(?:the|of|and|a)$/.test(w)));
    if (cm && lc(cm[2]).split(/[^\p{L}0-9'"]+/u).some(w => nw.has(w))) t = t.replace(cm[2], 'this permanent'); }
  let l = lc(t).replace(/\band\/or\b/g, 'or');
  // the older wording: "Whenever a player puts a nontoken creature onto the battlefield" (Overburden, Nature's Wrath)
  { const pm = /^(when|whenever) (?:a player|an opponent|you) puts? (.+?) onto the battlefield(.*)$/.exec(l); if (pm) l = pm[1] + ' ' + pm[2] + ' enters' + pm[3]; }
  // a keyword's own trigger ("Evolve", "Living weapon", "For Mirrodin!", "Job select", "Graft 2")
  for (const k of Object.keys(KW_ETB)) if (l === k || l.startsWith(k + ' ') || l.startsWith(k + ' —') || new RegExp('^' + k.replace('!', '\\!') + '(?:\\s+\\d+|\\s*$|\\s*—)').test(l)) return Object.assign({ n: 1, kw: k }, KW_ETB[k], { alts: KW_ETB[k].alts ? KW_ETB[k].alts.map(a => Object.assign({}, a)) : undefined, adj: {} });
  l = l.replace(/^[^—]{1,60}—\s*(?=when)/, '');                 // ability word ("Exile Cannon — When …")
  const esc = x => x.replace(/[.*+?^${}()|[\]\\!]/g, '\\$&');
  for (const n of names(def)) l = l.replace(new RegExp('^((?:[^—]{1,60}—\\s*)?when(?:ever)? )' + esc(n) + '(?![a-z])'), '$1~');
  const m = /^(when|whenever) (.+?) (?:enters?|enter)\b(.*)$/.exec(l);
  if (!m) return { unread: t.slice(0, 120) };
  const subj = m[2].trim(); let tail = m[3].split(',')[0];
  const rd = { n: 1, adj: {} };
  // ---- the tail: "the battlefield", "under your control", "untapped", "from a graveyard", "during …", "or attacks" …
  for (let guard = 0; tail.trim() && guard < 8; guard++) {
    let x;
    if ((x = /^ the battlefield\b/.exec(tail))) {}
    else if ((x = /^ (?:the battlefield )?under (your|an opponent'?s|your opponents'?|their owner'?s|its owner'?s) control\b/.exec(tail))) rd.whose = /^your$/.test(x[1]) ? 'you' : /owner/.test(x[1]) ? 'owner' : 'opp';
    else if ((x = /^ untapped\b/.exec(tail))) rd.untapped = true;
    else if ((x = /^ tapped\b/.exec(tail))) rd.tapped = true;
    else if ((x = /^ attached to a creature\b/.exec(tail))) rd.attached = true;
    else if ((x = /^ from (a|your|an opponent'?s) graveyard\b/.exec(tail))) rd.from = x[1] === 'your' ? 'your graveyard' : x[1] === 'a' ? 'graveyard' : 'opp graveyard';
    else if ((x = /^ from exile\b/.exec(tail))) rd.from = 'exile';
    else if ((x = /^ this way\b/.exec(tail)) && def && def.keywords && def.keywords.has('escape')) {}   // T326 (Pharika's Spawn): "When it enters this way" after "escapes with": its condition is read/branch.js's (paid escaped)
    else if ((x = /^ from your hand\b/.exec(tail))) rd.from = 'hand';
    else if ((x = /^ during the declare attackers step\b/.exec(tail))) rd.during = 'declare_attackers';
    else if ((x = /^ during combat\b/.exec(tail))) rd.during = 'combat';
    else if ((x = /^ during your turn\b/.exec(tail))) rd.during = 'your_turn';
    else if ((x = /^ during an opponent'?s turn\b/.exec(tail))) rd.during = 'opp_turn';
    else if ((x = /^ while (?:this creature|~) has an? ([+-]\d\/[+-]\d|[a-z]+) counter on it\b/.exec(tail))) rd.selfCtr = x[1];   // e2 (Bristlebane Battler): checked as it enters (fits)
    else { const p = PAIRS.find(([re]) => (x = re.exec(tail))); if (!p) break; rd.pair = p[1]; }
    tail = tail.slice(x[0].length);
  }
  if (tail.trim()) return { unread: (m[1] + ' ' + subj + ' enters' + m[3].split(',')[0]).slice(0, 120) };
  // ---- the subject
  let s = subj, x;
  // "whenever you cast a black spell or a Swamp you control enters", "whenever you cast a spell from exile and whenever a permanent you control enters"
  if ((x = /^you cast [^,]+? (?:or|and whenever) ((?:an?|another) .+)$/.exec(s))) { rd.pair = 'cast_spell'; s = x[1]; }
  const SELF = /^(?:this(?: [a-z]+(?: [a-z]+)?)?|~|it)$/;
  if (SELF.test(s)) { rd.self = true; return rd; }
  if (/^(?:your commander|a commander you control|one or more commanders you control)$/.test(s)) { rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; if (/one or more/.test(s)) rd.n = 'some'; return rd; }
  if ((x = /^(?:this [a-z]+|~) or (another|an?|one or more other) (.+)$/.exec(s))) { rd.orSelf = true; rd.other = true; s = x[2]; }
  else if ((x = /^another (.+)$/.exec(s))) { rd.other = true; s = x[1]; }
  else if ((x = /^(?:a|an) (.+)$/.exec(s))) s = x[1];
  else if ((x = /^one or more (other )?(.+)$/.exec(s))) { rd.n = 'some'; if (x[1]) rd.other = true; s = x[2]; }
  else if ((x = /^(\w+) or more (other )?(.+)$/.exec(s)) && num(x[1])) { rd.n = num(x[1]); if (x[2]) rd.other = true; s = x[3]; }
  else if (/^(?:your commander|a commander you control|one or more commanders you control)$/.test(s)) { rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; if (/one or more/.test(s)) rd.n = 'some'; return rd; }
  else return { unread: (m[1] + ' ' + subj + ' enters').slice(0, 120) };
  if (/^(?:your commander|a commander)$/.test(s.replace(/ you control$/, ''))) { rd.alts = [{ noun: 'permanent', all: [] }]; rd.adj.commander = true; rd.whose = 'you'; return rd; }
  // T326 batch K (Invader Parasite): "a land an opponent controls with the same name as the exiled card": the card exiled with
  // this permanent (imprint; objFits1 sameExiled)
  { const sm = /^(.+?) with the same name as the exiled card$/.exec(s); if (sm) { s = sm[1]; rd.adj.sameExiled = true; } }
  const f = readFilter(s);
  if (f.unread) return { unread: (m[1] + ' ' + subj + ' enters').slice(0, 120) };
  rd.alts = f.alts; Object.assign(rd.adj, f.adj);
  if (rd.adj.other) { rd.other = true; delete rd.adj.other; }
  if (f.whose === 'own') rd.owner = 'you'; else if (f.whose === 'opp_own') rd.owner = 'opp';
  else if (f.whose) { if (rd.whose && rd.whose !== f.whose) return { unread: subj }; rd.whose = f.whose; }
  if (!rd.whose) rd.whose = rd.owner ? 'any' : 'any';
  if (rd.whose === 'owner') return { unread: (m[1] + ' ' + subj + ' enters' + m[3].split(',')[0]).slice(0, 120) };
  return rd;
}

/** The "if"/"when" condition the data gave this trigger only restates part of the head that read() took. */
function condRestated(rd, cond) {
  const c = lc(cond && cond.text).trim().replace(/[.,]$/, '');
  if (!c) return false;
  if (/^(?:if|as long as|unless|only)\b/.test(c)) return false;
  if (/^(?:when(?:ever)? this [a-z]+ )?enters untapped$/.test(c)) return !!rd.untapped;
  if (/^during (?:the declare attackers step|combat|your turn|an opponent'?s turn)$/.test(c)) return !!rd.during;
  if (/^(?:when(?:ever)? this [a-z]+ )?enters from (?:a|your) graveyard$/.test(c)) return !!rd.from;
  if (/^(?:or )?the creature it haunts dies$/.test(c)) return rd.pair === 'haunt';
  if (/^while (?:this creature|~) has an? \S+ counter on it$/.test(c)) return !!rd.selfCtr;   // e2 (Bristlebane Battler): fits checks it
  if (/^when you unlock this door$/.test(c)) return !!rd.door;   // (T5: the head's own words, Spiked Corridor: Game#unlock / a door cast as it enters)
  return false;
}

/** Read one trigger record (cached on the trigger, keyed by its text). */
function read(rec, def) {
  const tr = rec && rec.a && rec.a.trigger;
  if (!tr) return { unread: '(no trigger)' };
  const key = String(rec.a.text || '') + '\u0001' + ((tr.condition && tr.condition.text) || '');
  if (tr.rdEtb && tr.rdEtb.key === key) return tr.rdEtb;
  let rd;
  // trip3 (Aboleth Spawn): "Whenever a creature entering under an opponent's control causes a triggered ability of that creature to
  // trigger, …": no enters head of its own (hear only evt.watch); Game#_emit queues it beside each enters trigger of an opponent's creature
  // that its own entering caused (copy_spell src 'evt' finds that trigger on the stack)
  if (/^(?:[^—]{1,60}—\s*)?whenever a creature entering under an opponent's control causes a triggered ability of that creature to trigger,/i.test(String(rec.a.text || '').trim())) rd = { watch: 'opp_etb_trigger', n: 1, adj: {}, condRead: true };
  else
  // A door ("When you unlock this door") is not an entering (709.5): it is the room's own event, not read here.
  if (/^when you unlock this door\b/i.test(String(rec.a.text || '').replace(/^[^—]{1,60}—\s*/, ''))) rd = { self: true, door: true, n: 1, adj: {} };   // 709.5h: also when the Room enters with this door unlocked (cast as it)
  // "As this creature enters, …" is a replacement (614.12), not a trigger.
  // The data glued the card's "As this enchantment enters, choose a creature type." line (read/choose.js enterChoices, its own
  // line) onto the trigger after it (Molten Echoes): the trigger is the line after.
  else if (/^as (?:this [a-z]+|~) enters, choose [^\n]*\n\s*when/i.test(String(rec.a.text || '').trim())) rd = readHead(String(rec.a.text).trim().replace(/^[^\n]*\n\s*/, ''), def);
  // e2 (Sower of Discord): the data files "As this creature enters, choose two players." as an enters trigger of its own; the
  // choice is Game#_entered's (read/damage.js def.choosePlayer reads the same sentence, 614.12): never a trigger (Game#trigger asEnters)
  else if (/^as (?:this [a-z]+|~) enters(?: the battlefield)?, choose (?:two players|a player|an opponent)\.?$/i.test(String(rec.a.text || '').trim()) && (rec.a.effects || []).every(e => e && e.op === 'branch' && !(e.sub && [].concat(e.sub).length))) rd = { asEnters: 'choose_player' };
  // T326 (Lagrella, the Magpie): "When an exiled card enters under your control this way, put two +1/+1 counters on it." after the
  // card's "exile … until ~ leaves the battlefield": Game#move queues it for each card that comes back onto its controller's own
  // battlefield as the source leaves (the source is gone by then: 603.10a looks back); never an ordinary enters trigger
  else if (/^when an exiled card enters under your control this way, /i.test(String(rec.a.text || '').trim()) && def && (def.triggers || []).some(r => r !== rec && r.a && (r.a.effects || []).some(e => e && e.op === 'exile' && /\buntil (?:~|this creature|[a-z' ,-]+?) leaves the battlefield$/i.test(String(e.text || '').trim())))) rd = { exiledBack: true };
  // e2 (Urborg Lhurgoyf): "As this creature enters, mill three cards for each time it was kicked." — done as it enters (614.12,
  // Game#_enter runs it with the entering counters), never a trigger
  else if (/^as (?:this [a-z]+|~) enters, mill (?:a|one|two|three|four|five|\d+) cards?(?: for each time it was kicked)?\.?$/i.test(String(rec.a.text || '').trim()) && (rec.a.effects || []).length === 1 && rec.a.effects[0] && rec.a.effects[0].op === 'mill' && !tr.condition) rd = { asEnters: 'run', self: true, n: 1, adj: {} };
  // c5 (Monstrous War-Leech): "As this creature enters, if it was kicked, mill four cards.": the same, only when it was kicked
  // (obj.kicked, 702.33d); Game#_enter checks rd.kicked
  else if (/^as (?:this [a-z]+|~) enters, if it was kicked, mill (?:a|one|two|three|four|five|\d+) cards?\.?$/i.test(String(rec.a.text || '').trim()) && (rec.a.effects || []).length === 1 && rec.a.effects[0] && rec.a.effects[0].op === 'mill' && tr.condition && /^if it was kicked$/i.test(String(tr.condition.text || '').trim())) rd = { asEnters: 'run', kicked: true, self: true, n: 1, adj: {} };
  // c5 (Tyrannical Pitlord): "As this creature enters, choose another creature you control." with the card's next line "The chosen
  // creature gets +3/+3 and has flying." glued on, filed as an enters trigger: the choice is Game#_entered's (read/choose.js
  // enterChoices own_creature, obj.chosenPerm, 614.12) and the line a static on that creature while both stay (Game#_entered
  // chosenBuff); never a trigger
  else if (/^as (?:this [a-z]+|~) enters, choose another creature you control\.\s*the chosen creature gets \+\d+\/\+\d+(?: and has (?:flying|trample|vigilance|haste|lifelink|deathtouch|first strike|menace|reach))?\.?$/i.test(String(rec.a.text || '').trim()) && (rec.a.effects || []).every(e => e && (e.op === 'pump' || e.op === 'grant_keyword')) && def && require('./choose').enterChoices(def).some(c => c && c.kind === 'own_creature')) {
    const m = /the chosen creature gets \+(\d+)\/\+(\d+)(?: and has ([a-z ]+?))?\.?$/i.exec(String(rec.a.text).trim());
    rd = { asEnters: 'chosen_buff', p: +m[1], t: +m[2], kw: m[3] ? m[3].toLowerCase() : undefined, n: 1, adj: {} }; }
  else if (/^as (?:this [a-z]+|~) enters\b/i.test(String(rec.a.text || '').trim())) rd = { unread: 'as this enters (a replacement, 614.12)' };
  // T326 (Theoretical Duplication): a spell's "Whenever <a creature …> enters this turn, …": a delayed trigger the spell makes as it
  // resolves (603.7c; Game#armLater kind 'etb', rd.later 'turn'); the data's condition "this turn" is that
  else if (def && !def.isPermanent && /^whenever [^,]+? enters this turn,/i.test(String(rec.a.text || '').trim()) && (!tr.condition || /^this turn$/i.test(String(tr.condition.text || '').trim()))) {
    rd = readHead(String(rec.a.text).trim().replace(/ enters this turn,/i, ' enters,'), def);
    if (!rd.unread) { rd.later = 'turn'; rd.laterCond = !!tr.condition; } }
  else if (/^when an? [a-z]+ is championed with (?:this creature|~|[a-z' ,-]+?), /i.test(String(rec.a.text || '').trim()) && tr.condition && /^when an? [a-z]+ is championed with this creature$/i.test(String(tr.condition.text || '').trim())) rd = { self: true };   // e2 (Mistbind Clique): below
  // e2 (Wall of Stolen Identity): "When you do, tap the copied creature …" after "You may have this creature enter as a copy of …": the
  // reflexive trigger of that choice (603.12), queued by Game#_entered as it copies (rd.cloneDone: never on the plain enters event)
  else if (/^when you do, tap the copied creature and it doesn'?t untap during its controller'?s untap step for as long as you control (?:this creature|~)\.?$/i.test(String(rec.a.text || '').trim()) && def && (def.replacements || []).some(r => r && r.a && (r.a.effects || []).some(x => x && x.op === 'clone'))) rd = { self: true, n: 1, adj: {}, cloneDone: true };
  // trip3 (Jailbreak): a spell's "When that permanent enters, …" after its step that returns one target card to the battlefield: a
  // delayed trigger (603.7) about that permanent, made as the spell resolves; Game#armLater queues it for the permanent that
  // entered (rd.thatEntered: never an ordinary enters trigger)
  else if (def && !def.isPermanent && /^when that (?:permanent|creature) enters, /i.test(String(rec.a.text || '').trim())
    && (def.statics || []).some(r => r && r.a && (r.a.effects || []).some(e => e && (e.op === 'reanimate' || e.op === 'return_from_gy') && e.target && e.target.n_targets === 1 && /\bto the battlefield\b/i.test(String(e.text || '')))))
    rd = { thatEntered: true, condRead: true };
  // trip3 (Strict Proctor): "Whenever a permanent entering causes a triggered ability to trigger, counter that ability unless its
  // controller pays {2}.": no enters trigger of its own; a tax on each ability an entering sets off (Game#_resolveTrigger trigTax),
  // its counter step that tax (rdBy)
  else if (/^whenever a permanent entering causes a triggered ability to trigger, counter that ability unless its controller pays \{(\d+)\}\.?$/i.test(String(rec.a.text || '').trim())) {
    rd = { trigTax: +/\{(\d+)\}/.exec(rec.a.text)[1], condRead: true };
    for (const e of rec.a.effects || []) if (e && e.op === 'counter_spell') e.rdBy = 'trigger_etb';
  }
  else rd = readHead(rec.a.text, def);
  if (!rd.unread && !rd.thatEntered && !rd.trigTax) {
    rd.condRead = condRestated(rd, tr.condition) || !!rd.laterCond || !!rd.cloneDone || (!!rd.watch && /^causes a triggered ability of that creature to trigger$/i.test(String((tr.condition && tr.condition.text) || "").trim()));   // (trip3 Aboleth Spawn: the watch head)
    // e2 (Mistbind Clique): "When a Faerie is championed with this creature, …" (702.72): not an enters trigger; cards.js champion
    // queues it when the keyword exiles a card of that kind (rd.championed: never on the plain enters event)
    { const cm = /^when an? ([a-z]+) is championed with (?:this creature|~)$/i.exec(String((tr.condition && tr.condition.text) || '').trim()); if (cm && rd.self) { rd.championed = cm[1].toLowerCase(); rd.condRead = true; } }
    // "whenever one or more … enter, … that many / those": the effect counts the permanents; one instance each.
    if (rd.n === 'some' && /\b(?:that many|those|them|they|each of them|that much|for each|the number)\b/i.test(String(rec.a.text || '').replace(/^[^,]*,/, ''))) rd.perObject = true;
  }
  Object.defineProperty(rd, 'key', { value: key, enumerable: false, configurable: true });
  Object.defineProperty(tr, 'rdEtb', { value: rd, enumerable: false, configurable: true, writable: true });
  return rd;
}

/** cards.js castOptions: read every enters trigger of the card (both faces). */
function parse(def) {
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) if (d.choosePlayer && d.triggers) d.triggers = d.triggers.filter(rec => !(rec && rec.a && rec.a.trigger && rec.a.trigger.event === 'etb' && /^as (?:this [a-z]+|~) enters(?: the battlefield)?, choose (?:two players|a player|an opponent)\.?$/i.test(String(rec.a.text || '').trim()) && (rec.a.effects || []).every(e => e && e.op === 'branch' && !(e.sub && [].concat(e.sub).length))));
  for (const d of [def, def && def.backDef, def && def.frontDef].filter(Boolean)) for (const rec of d.triggers || []) if (rec.a && rec.a.trigger && rec.a.trigger.event === 'etb') read(rec, d);
}

// ---------------------------------------------------------------------------------------------------- deciding (fields only)
function cmp(v, c) { return c.op === '>=' ? v >= c.n : c.op === '<=' ? v <= c.n : c.op === '>' ? v > c.n : c.op === '<' ? v < c.n : v === c.n; }
/** Does object `o` (controlled by game `G`) fit alts + adj? `src` is the trigger's source (chosen type). */
function objFits(G, rd, o, src, F) {
  const d = o.def;
  if (rd.alts && rd.alts.some(x => x.adj)) {
    const isType = t => (t === 'permanent' ? true : t === 'creature' ? G.isCreature(o) : t === 'land' ? (d.isLand || (G.isLandObj && G.isLandObj(o))) : d.types.has(t));
    const isEither = w => (CARD_TYPES.has(w) ? isType(w) : F.hasSub(G, o, w));
    if (!rd.alts.some(x => isEither(x.noun) && x.all.every(isEither) && adjFits(G, x.adj || {}, o, src, F))) return false;
    return adjFits(G, rd.adj || {}, o, src, F);
  }
  return objFits1(G, rd, o, src, F);
}
function adjFits(G, a, o, src, F) { return objFits1(G, { adj: a }, o, src, F); }
function objFits1(G, rd, o, src, F) {
  const d = o.def, a = rd.adj || {};
  const isType = t => (t === 'permanent' ? true : t === 'creature' ? G.isCreature(o) : t === 'land' ? (d.isLand || (G.isLandObj && G.isLandObj(o))) : d.types.has(t));
  const isSub = s => F.hasSub(G, o, s) || (s === 'equipment' && (d.subLc || []).includes('equipment'));
  const isEither = w => (CARD_TYPES.has(w) ? isType(w) : isSub(w));
  if (rd.alts && rd.alts.length && !rd.alts.some(x => isEither(x.noun) && x.all.every(isEither))) return false;
  if (a.token != null && !!o.isToken !== a.token) return false;
  const sup = d.supertypes || new Set();
  if (a.legendary != null && sup.has('legendary') !== a.legendary) return false;
  if (a.snow && !sup.has('snow')) return false;
  if (a.basic != null && sup.has('basic') !== a.basic) return false;
  if (a.notBasicLand && sup.has('basic') && d.types && d.types.has('land')) return false;   // c5c34c (Eye of Singularity)
  if (a.historic && !(sup.has('legendary') || d.types.has('artifact') || (d.subLc || []).includes('saga'))) return false;
  if (a.outlaw && !['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'].some(isSub)) return false;
  if (a.faceDown && !o.faceDown) return false;
  if (a.dfc && !d.backDef && !o.frontDef) return false;
  if (a.commander && !o.isCommander) return false;
  if (a.named && lc(d.name) !== a.named && lc(d.name).split(',')[0] !== a.named) return false;
  if (a.sameExiled) { if (!src) return false; const ex = (G.table ? G.table.games : [G]).flatMap(h => h.you.exile.filter(x => x.exiledWith === src)).concat(src.imprinted && src.imprinted.zone === 'exile' ? [src.imprinted] : []); if (!ex.some(x => x.def.name === d.name)) return false; }
  if (a.untapped && o.tapped) return false;
  if (a.tapped && !o.tapped) return false;
  const cols = (G.chars(o).colors) || d.colors || [];
  if (a.colours && !a.colours.some(c => cols.includes(c))) return false;
  if (a.notColours && a.notColours.some(c => cols.includes(c))) return false;
  if (a.colourless && cols.length) return false;
  if (a.multicolour && cols.length < 2) return false;
  if (a.notTypes && a.notTypes.some(isType)) return false;
  if (a.notSubs && a.notSubs.some(isSub)) return false;
  if (a.kws && !a.kws.some(k => G.hasKw(o, k))) return false;
  if (a.mv && !cmp(d.mv || 0, a.mv)) return false;
  if (a.basePT && !(d.basePower === a.basePT[0] && d.baseToughness === a.basePT[1])) return false;
  if (a.basePower != null && d.basePower !== a.basePower) return false;
  if (a.power || a.toughness || a.tGtP || a.pEqT || a.pt || a.powOrTough) {
    if (!G.isCreature(o)) return false;
    const ch = G.chars(o);
    if (a.power && !cmp(ch.power, a.power)) return false;
    if (a.toughness && !cmp(ch.toughness, a.toughness)) return false;
    if (a.tGtP && !(ch.toughness > ch.power)) return false;
    if (a.pEqT && ch.power !== ch.toughness) return false;
    if (a.powOrTough && !(cmp(ch.power, a.powOrTough) || cmp(ch.toughness, a.powOrTough))) return false;
    if (a.pt && !(ch.power === a.pt[0] && ch.toughness === a.pt[1])) return false;
  }
  if (a.chosenType && !(src && src.chosenType && isSub(lc(src.chosenType)))) return false;
  return true;
}

/**
 * Game#_emit: does this etb event (evt.obj entered; evt.controller 'you' = it is g's own) set off this trigger of src?
 * Count-and-batch rules ("one or more", "two or more") are applied by the caller with batchOk().
 */
function fits(g, rd, evt, src, F) {
  const o = evt.obj; if (!o) return false;
  if (rd.watch || evt.watch) return !!(rd.watch && evt.watch && evt.watch.kind === rd.watch);   // (trip3 Aboleth Spawn: only the queued watch event)
  const mine = evt.controller !== 'opp';
  if (rd.self || (rd.orSelf && o === src)) {
    if (o !== src || !mine) return false;
  } else {
    if (rd.other && o === src) return false;
    if (rd.whose === 'you' && !mine) return false;
    if (rd.whose === 'opp' && mine) return false;
    if (rd.whose === 'enchanted' && (mine ? src.enchantsPlayer !== g : (!evt.opp || src.enchantsPlayer !== evt.opp.game))) return false;
    const G = mine ? g : ((evt.opp && evt.opp.game) || o.home || g);
    if (rd.owner === 'you' && (o.ownerCard ? o.ownerCard.h !== g : (o.stolen ? o.stolen.from !== g : !mine))) return false;
    // A56 (Brainstealer Dragon: "a nonland permanent an opponent owns enters … under your control"): owned by another player
    if (rd.owner === 'opp') { const ow = o.ownerCard && o.ownerCard.h ? o.ownerCard.h : o.stolen && o.stolen.from ? o.stolen.from : (mine ? (o.owner || g) : ((evt.opp && evt.opp.game) || o.home || null)); if (!ow || ow === g) return false; }
    if (!objFits(G, rd, o, src, F)) return false;
  }
  if (rd.untapped && o.tapped) return false;
  if (rd.tapped && !o.tapped) return false;
  if (rd.attached && !(o.attachedTo && o.attachedTo.zone === 'battlefield')) return false;
  if (rd.from) {
    if (rd.from === 'graveyard' || rd.from === 'your graveyard' || rd.from === 'opp graveyard') { if (evt.from !== 'graveyard') return false; }
    else if (evt.from !== rd.from) return false;
  }
  if (rd.championed) return false;   // e2: cards.js champion queues it
  if (rd.cloneDone || rd.thatEntered || rd.trigTax) return false;   // (trip3 thatEntered: Game#armLater queues it)   // e2: Game#_entered queues it as the copy is made (Wall of Stolen Identity)
  if (rd.selfCtr && !(src && src.zone === 'battlefield' && ((src.counters || {})[rd.selfCtr] || 0) > 0)) return false;
  if (rd.during) {
    const T = g.table, ag = T ? T.active : g, inCombat = !!(ag && ag.phase === 'combat' && ag.combat);
    if (rd.during === 'declare_attackers' && !(inCombat && T && T.step === 'attackers')) return false;
    if (rd.during === 'combat' && !inCombat) return false;
    if (rd.during === 'your_turn' && T && T.active !== g) return false;
    if (rd.during === 'opp_turn' && (!T || T.active === g)) return false;
  }
  return true;
}

/** "Two or more … enter": the permanents of the same group (entered together) that fit, counted on every battlefield. */
function groupCount(g, rd, evt, src, F) {
  const o = evt.obj, grp = o.etbGroup;
  if (grp == null) return 1;
  const T = g.table, games = T ? T.games : [g]; let n = 0;
  for (const G of games) for (const x of G.bf) if (x.etbGroup === grp && fits(g, rd, { obj: x, controller: G === g ? 'you' : 'opp', opp: G === g ? null : { game: G }, from: x.enteredFrom }, src, F)) n++;
  return n;
}

// ---------------------------------------------------------------------------------------------------- statics
// Panharmonicon family: "If an artifact or creature entering [the battlefield] [under your control] causes a triggered ability
// of a permanent you control to trigger, that ability triggers an additional time."
const EXTRA_RE = /if an? ([a-z ,'-]+?) entering(?: the battlefield)?( under your control)?(?: or leaving the battlefield)? causes a triggered ability of a permanent you control to trigger/;
function extraOf(ct, typesHint) {
  const t = lc(ct); const m = EXTRA_RE.exec(t);
  if (!m || !/additional time/.test(t)) return null;
  const f = readFilter(m[1]);
  if (f.unread) return null;
  // Gandalf the White: "… entering or leaving the battlefield …": leaving too (dies / leaves-the-battlefield triggers, Game#_emit)
  return { kind: 'trigger_extra', types: f.alts.map(x => x.noun), f: { alts: f.alts, adj: f.adj }, whose: m[2] ? 'you' : (f.whose || 'any'), leaving: /\bor leaving the battlefield\b/.test(t) };
}
/** Does a doubling static x apply to the permanent that entered? */
function extraFits(G, x, o, mine, F) {
  if (x.whose === 'you' && !mine) return false;
  if (x.f) return objFits(G, x.f, o, null, F);
  return x.types.some(t => t === 'permanent' || (t === 'creature' ? G.isCreature(o) : o.def.types.has(t)));
}
// Torpor Orb / Hushwing Gryff / Tocatli Honor Guard: "Creatures entering [the battlefield] don't cause abilities to trigger."
// Hushbringer: "Creatures entering the battlefield or dying don't cause abilities to trigger." Elesh Norn, Mother of
// Machines: "Permanents entering the battlefield don't cause abilities of permanents your opponents control to trigger."
const LOCK_RE = /^([a-z ,]+?) entering(?: the battlefield)?( or dying)? don'?t cause abilities( of permanents your opponents control)? to trigger$/;
function lockOf(text) {
  const m = LOCK_RE.exec(lc(text).trim().replace(/\.$/, ''));
  if (!m) return null;
  const f = readFilter(m[1]);
  if (f.unread) return null;
  return { kind: 'no_etb_trig', f: { alts: f.alts, adj: f.adj }, dies: !!m[2], oppsOnly: !!m[3] };
}

// T19: "Whenever ~ enters or attacks, …" filed as ONE trigger (etb) with no attack record beside it (Kefka, Court Mage,
// Graveyard Trespasser): the missing half, the same ability on its own attack (cards.js adds it; the reading check asks).
function missingAttackHalf(a, abilities) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'etb' || !(a.trigger.subject && a.trigger.subject.or_self)) return null;
  const t = String(a.text || '').replace(/^[^—]*— /, '').trim().toLowerCase();
  if (!/^when(?:ever)? [^,]+? enters or attacks, /.test(t)) return null;
  if ((abilities || []).some(b => b && b !== a && b.kind === 'triggered' && b.trigger && b.trigger.event === 'attack' && String(b.text || '').trim() === String(a.text || '').trim())) return null;
  // T326 (Commander Spock): the data's own attack half, its words cut after the first sentence and without the ability word
  if ((abilities || []).some(b => { if (!b || b === a || b.kind !== 'triggered' || !b.trigger || b.trigger.event !== 'attack') return false; const bt = String(b.text || '').replace(/^[^—]*— /, '').trim().toLowerCase(); return /^when(?:ever)? [^,]+? enters or attacks, /.test(bt) && t.startsWith(bt.replace(/\.$/, '')); })) return null;
  const c = JSON.parse(JSON.stringify(a));
  c.trigger = Object.assign({}, c.trigger, { event: 'attack', subject: { or_self: true } });
  return c;
}
module.exports = { missingAttackHalf, KWS, read, parse, fits, groupCount, objFits, readFilter, extraOf, extraFits, lockOf, LOCK_RE, EXTRA_RE };
