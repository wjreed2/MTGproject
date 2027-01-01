'use strict';
// P23: what a "becomes / is / loses" sentence says, read once (e.rd on change_type and set_pt effects).
//
// A sentence that changes what a permanent IS has one subject, one or more predicates and a duration:
//   "Until end of turn, this land becomes a 3/2 blue and black Elemental creature. It's still a land."
//   "Enchanted creature is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it
//    loses all other abilities, card types, and creature types."
//   "Nonbasic lands are Mountains."      "Target creature becomes red until end of turn."
// The reader turns it into fields only; engine2/sim/layers.js applies them in layer order (613.1d types, 613.1e colours,
// 613.1f abilities, 613.4b base power and toughness) by timestamp (613.7). Card types follow 205.1a / 205.1b: a new card
// type replaces the old ones unless the sentence says "in addition to its other types", "still a <type>" or "artifact
// creature"; a new subtype replaces the subtypes of its own kind (creature types, land types, ...) unless "in addition".
// A land made a basic land type without "in addition" loses its other land types and its abilities and has that type's
// mana ability (305.7).
//
// rd = { form: 'shape', scope, dur, sp }  |  { form: 'part' } (a second effect of a sentence already read)
//    | { form: 'by', by } (another part's or a keyword's business)  |  { unread: '<the words>' }
//   scope: { k: 'self' | 'host' | 'target' | 'each' | 'it', filter?, n?, upTo?, other?, whose? }
//   dur:   { k: 'eot' | 'next_turn' | 'perm' | 'static' | 'while_src' | 'while_counter', kind? }
//   sp:    { types: { set | add: [..] }, loseTypes: [..], subs: { set | add: [..], kind }, everyCreature, everyBasic,
//            loseCreatureTypes, loseLandTypes, supers: { add, lose }, colors: { set | add: [..] }, loseAbilities,
//            mana: [..], pt: { p, t }  (a number, 'x', or { q: quantity }), kws: [..], named, harm }

const CARD_TYPES = { artifact: 1, artifacts: 1, creature: 1, creatures: 1, enchantment: 1, enchantments: 1, land: 1, lands: 1, planeswalker: 1, planeswalkers: 1, battle: 1, kindred: 1 };
const SUPERS = { legendary: 1, snow: 1, basic: 1 };
const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const BASIC = ['plains', 'island', 'swamp', 'mountain', 'forest'];
const LAND_SUBS = new Set(BASIC.concat(['desert', 'gate', 'lair', 'locus', 'mine', 'power-plant', 'tower', "urza's", 'cave', 'sphere', 'town']));
const ART_SUBS = new Set(['equipment', 'vehicle', 'treasure', 'food', 'clue', 'blood', 'map', 'powerstone', 'fortification', 'gold', 'incubator', 'junk', 'contraption', 'attraction']);
const ENCH_SUBS = new Set(['aura', 'saga', 'shrine', 'role', 'class', 'case', 'room', 'background', 'curse', 'rune', 'cartouche']);
const KWS = ['flying', 'first strike', 'double strike', 'deathtouch', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'trample', 'vigilance', 'defender', 'flash', 'shroud', 'fear', 'intimidate', 'infect', 'wither', 'flanking', 'shadow', 'horsemanship', 'skulk', 'banding'];
const lc = s => String(s == null ? '' : s).toLowerCase();
const subKind = s => (LAND_SUBS.has(s) ? 'land' : ART_SUBS.has(s) ? 'artifact' : ENCH_SUBS.has(s) ? 'enchantment' : 'creature');
/** "Mountains" → "mountain", "Mercenaries" → "mercenary", "Elves" → "elf" (a word the data's own list confirms wins). */
function singular(w, known) {
  if (known && known.has(w)) return w;
  const tries = [w.replace(/ies$/, 'y'), w.replace(/ves$/, 'f'), w.replace(/(ch|sh|x|s)es$/, '$1'), w.replace(/s$/, ''), w.replace(/oes$/, 'o')];   // (e3e415 'oes': Heroes, Valentina Allegra de Fontaine: only when the data's list confirms it)
  if (known) for (const t of tries) if (t !== w && known.has(t)) return t;
  if (/^(plains|urza's|treefolk|eldrazi)$/.test(w) || !/s$/.test(w) || /(ss|us|is)$/.test(w)) return w;
  return tries.find(t => t !== w) || w;
}

/** The sentences of an ability, quoted abilities and reminder text set aside ("…" → Q0, Q1 …). */
function sentences(text) {
  const quotes = [];
  let t = String(text || '').replace(/\([^)]*\)/g, ' ').replace(/[“”]/g, '"');
  // e3e415 (Dancing Sword: "… become a 2/1 Construct artifact creature with flying and ward {1}. If you do, it isn't an Equipment."):
  // one change, the subtype lost too, as Haunted Plate Mail's "that's no longer an Equipment" (sp.loseSubs)
  t = t.replace(/(become an? \d+\/\d+ [a-z ]*artifact creature(?: with [^.]+)?)\. If you do, it isn't an Equipment\./i, '$1 that is no longer an equipment.');
  // (T190: a quote that ends its own sentence ("… with haste and "This creature's … you control." It's still a land.") ends the
  // outer one too: the next capitalised word starts a new sentence)
  t = t.replace(/"[^"]*"/g, q => { quotes.push(q.slice(1, -1)); return 'Q' + (quotes.length - 1) + (/[.!]$/.test(q.slice(1, -1).trim()) ? '\u0001' : ''); });
  const out = [];
  for (const line of t.split(/\n+/)) for (const s of line.split(/(?<=[.!\u0001])\s+(?=[A-Z0-9{+−\-"Q])/)) { const x = s.replace(/\u0001/g, '').replace(/\s+/g, ' ').trim(); if (x) out.push(x); }
  return { list: out, quotes };
}

const VERB = /\b(becomes?|is|are|isn't|aren't|loses?|gains?|has|have)\b/;
const SHAPE_HINT = /\b(becomes?\b|(?:is|are)(?: also)? (?:an?|the|every|all|colorless|white|blue|black|red|green|legendary|snow|\d+\/\d+)\b|isn't an?\b|aren't\b|loses? all\b|gains? all creature types|base (?:power|toughness)|(?:is|are)(?: each)? (?:[a-z-]+s?|[a-z-]+ [a-z-]+s?) in addition\b|, not an? )/;

const NOT_A_TYPE = new Set(('as long you control more three or of that this it its with if on in to for from by at than less any other your their his her has have is are be been was were not no one two four five six seven eight nine ten number equal until end turn when while where counter counters token tokens permanent permanents card cards spell spells player players opponent opponents target power toughness base instead then also still who which whose into onto under over only may can cant get gets gain gains lose loses during put puts mana value color colors type types ability abilities').split(' '));
/** One description: "a 3/2 blue and black Elemental creature", "Mountains", "a colorless Forest land". */
function describe(words, known, caps) {
  const d = { types: [], subs: [], supers: [], colors: null, pt: null }; let guessed = false;
  for (let w of words) {
    if (!w || /^(an?|and|the|or|also|each)$/.test(w)) continue;
    let m;
    if ((m = /^(\d+|x)\/(\d+|x)$/.exec(w))) { d.pt = { p: m[1] === 'x' ? 'x' : +m[1], t: m[2] === 'x' ? 'x' : +m[2] }; continue; }
    if (COL[w]) { (d.colors = d.colors || []).push(COL[w]); continue; }
    if (/^colou?rless$/.test(w)) { d.colors = d.colors || []; d.colorless = true; continue; }
    if (SUPERS[w]) { d.supers.push(w); continue; }
    if (CARD_TYPES[w]) { d.types.push(w.replace(/s$/, '')); continue; }
    if (!/^[a-z][a-z'-]*$/.test(w)) return null;
    if (NOT_A_TYPE.has(w)) return null;                                   // a word of the sentence, not of a type line
    const s = singular(w, known);
    if (known && !known.has(s) && !LAND_SUBS.has(s) && !ART_SUBS.has(s) && !ENCH_SUBS.has(s)) return null;   // not a type the card data names: not ours to guess
    // a type the card data does not list: taken only when the card prints it as a type word (capitalised inside the sentence)
    if (!known && !LAND_SUBS.has(s) && !ART_SUBS.has(s) && !ENCH_SUBS.has(s) && !(caps && (caps.has(w) || caps.has(s)))) guessed = true;
    d.subs.push(s);
  }
  if (guessed && !d.types.length && !d.pt) return null;                 // a bare unknown word ("is goaded") is not a type
  return d.types.length || d.subs.length || d.supers.length || d.colors || d.pt ? d : null;
}

/** How long: words in the clause, else the ability's kind. */
function durationOf(c, whole, a, def, e) {
  // T326 (Jade Statue): "{2}: This artifact becomes a 3/6 Golem artifact creature until end of combat": this combat only (layers.js live 'combat')
  if (a && a.kind === 'activated' && /\bbecomes an? \d+\/\d+ [a-z -]*creature until end of combat\b/.test(c + ' ' + whole)) return { k: 'combat' };
  if (/\buntil end of turn\b/.test(c) || /^until end of turn\b/.test(whole)) return { k: 'eot' };
  if (/\buntil your next turn\b/.test(c) || /^until your next turn\b/.test(whole)) return { k: 'next_turn' };
  // e3 (Xenic Poltergeist): "until your next upkeep" ends as that turn begins: no player has priority in the untap step before it (502.4)
  if (/\buntil your next upkeep\b/.test(c) || /^until your next upkeep\b/.test(whole)) return { k: 'next_turn' };
  // c5c34c (Orcish Farmer): "until its controller's next untap step": the changed permanent's controller's next turn (effects.js: layers.js next_turn by that player)
  if (/\buntil its controller'?s next untap step\b/.test(c) || /^until its controller'?s next untap step\b/.test(whole)) return { k: 'ctl_next_turn' };
  let m;
  if ((m = /\bfor as long as (?:it|that (?:creature|land|permanent|artifact)) has an? ([a-z0-9+\-/]+) counter on it\b/.exec(c + ' ' + whole))) return { k: 'while_counter', kind: m[1] };
  if (/\bfor as long as (?:this [a-z]+|~) remains on the battlefield\b/.test(c + ' ' + whole) || /\bfor as long as you control (?:this [a-z]+|~)(?!\w)/.test(c + ' ' + whole)) return { k: 'while_src' };
  if (/\buntil (?:this [a-z]+|~) leaves the battlefield\b/.test(c + ' ' + whole)) return { k: 'while_src' };   // c5c34c (Gaea's Liege: "Target land becomes a Forest until this creature leaves the battlefield", 610.3-like: the source's stay)
  if (/\bfor as long as (?:this [a-z]+|~) remains tapped\b/.test(c + ' ' + whole)) return { k: 'while_tapped' };
  if (/\buntil a player casts a creature spell\b/.test(c + ' ' + whole)) return { k: 'until_cr_cast' };   // t326 (Soul Sculptor): ends when any player casts a creature spell (layers.js live)   // T326 (Immovable Rod): ends when the source untaps or leaves (611.2b; layers.js live)
  if (/\bfor as long as\b/.test(c)) return null;
  if (/\b(this turn|until)\b/.test(c)) return null;
  const perm = def && (def.isPermanent || def.isEmblem || (def.types && ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'].some(t => def.types.has(t))));
  if (a && a.kind === 'static' && perm) return { k: 'static' };
  if (e && e.duration === 'eot') return { k: 'eot' };
  return { k: 'perm' };
}

/** Who it is about, from the subject's words; the filter itself is the card data's (the filter reader's business). */
function scopeOf(subj, e, a, def) {
  const s = subj.trim().replace(/^(then|and|if you do,|instead,?) /, '');
  const f = (a && a.applies_to) || (e.target && e.target.object) || null;
  const nm = def ? lc(def.name).split(' // ')[0] : '', short = nm.split(/,| of the | the /)[0];   // (e2: "Gideon" of Gideon of the Trials)
  if (/^(this (creature|land|artifact|permanent|enchantment|vehicle|equipment|token|card|aura|class|saga|case|planeswalker)|this ~|~|it|he|she)$/.test(s) && (!f || f.or_self) && !/^(it|he|she)$/.test(s)) return { k: 'self' };
  if (nm && (s === nm || s === short)) return { k: 'self' };
  if (/^(it|he|she|they|that (creature|land|permanent|artifact|token|card|enchantment)|those (creatures|permanents|lands|tokens)|the (token|creature|chosen permanents?)|each of (them|those creatures|those lands))$/.test(s)) return (f && f.or_self && !f.types && /^(it|he|she)$/.test(s) && !/\btarget\b/.test(lc(a && a.text))) ? { k: 'self' } : /^(they|those |each of )/.test(s) ? { k: 'it', plural: true } : { k: 'it' };   // (tw: Nissa, Sage Animist's "they become …": every one of them)
  if (/^(enchanted|equipped|fortified) (creature|permanent|land|artifact|enchantment|planeswalker|vehicle|plains|island|swamp|mountain|forest)$/.test(s)) return { k: 'host' };
  // T220: "Commander creatures you own have base power and toughness 10/10 …" (Raised by Giants, 903.3): its owner's commanders,
  // whoever controls them (filter.js "commander creatures you own")
  if (/^commander creatures you own$/.test(s)) return { k: 'each', filter: { types: ['creature'], text: 'commander creatures you own' }, whose: 'any', other: false };
  let m;
  if ((m = /^(?:(up to (?:one|two|three|x))? ?(another|other)? ?target|(another|any number of) target) /.exec(s)) || /\btarget\b/.test(s)) {
    if (!f || /\bcontrols?$/.test(s) && /^(each|all|creatures|lands|permanents)\b/.test(s)) {
      // "each creature target player controls": a group, the player being the target
      if (f && /^(each|all)?\s*[a-z -]*\btarget (player|opponent) controls$/.test(s)) return { k: 'each', filter: Object.assign({}, f, { controller: null, all: null }), whose: 'target_player' };
      return null;
    }
    if (/^(each|all|creatures|lands|permanents)\b/.test(s)) return /\btarget (player|opponent) controls$/.test(s) ? { k: 'each', filter: Object.assign({}, f, { controller: null, all: null }), whose: 'target_player' } : null;
    const n = /\bup to two\b/.test(s) ? 2 : /\bup to three\b/.test(s) ? 3 : (e.target.n_targets || 1);
    const ft = !f.controller && /\byou control$/.test(s) ? Object.assign({}, f, { controller: 'you' }) : !f.controller && /\b(?:an opponent|your opponents) controls?$/.test(s) ? Object.assign({}, f, { controller: 'opp' }) : f;
    // T326: "Any number of target creatures become the color of your choice …" (Sway of Illusion): as many as the caster chooses,
    // none at least (the data's note naming the words is no filter)
    if (/^any number of target [a-z]+s$/.test(s) && !/\bcontrols?\b/.test(s)) return { k: 'target', filter: ft && ft.text && lc(ft.text) === s ? Object.assign({}, ft, { text: undefined }) : ft, n: 99, upTo: true, other: false };
    // e2: "For each opponent, up to one target noncreature artifact they control" (Welcome to . . .): one per opponent (perOpp)
    const perOpp = /^for each opponent, up to one target\b/.test(s) || /;\s*up to one per opponent$/.test(lc((f && f.text) || ''));
    return Object.assign({ k: 'target', filter: ft, n, upTo: /\bup to\b/.test(s) || perOpp, other: /\b(another|other) target\b/.test(s) }, perOpp ? { perOpp: true } : {});
  }
  if (/^(each|all|other|non[a-z]+|[a-z-]+s)\b/.test(s) || (f && f.all)) {
    let flt = f && !f.or_self ? f : null;
    if (!flt) {
      const yours = /\byou control$/.test(s), w = s.replace(/^(each|all) /, '').replace(/ you control$/, '');
      if (/^(lands?)$/.test(w)) flt = { types: ['land'] };
      else if (/^nonbasic lands?$/.test(w)) flt = { types: ['land'], nonbasic: true };
      else if (/^(creatures?)$/.test(w)) flt = { types: ['creature'] };
      else if (/^(permanents?)$/.test(w)) flt = {};
      else if (/^(nonland permanents?)$/.test(w)) flt = { nonland: true };
      else return null;
      if (yours) flt.controller = 'you';
    }
    if (/^nonbasic lands?\b/.test(s)) flt = Object.assign({}, flt, { nonbasic: true });
    if (!flt.controller || flt.controller === 'any') { if (/\byou control$/.test(s)) flt = Object.assign({}, flt, { controller: 'you' }); else if (/\b(?:your opponents|an opponent) controls?$/.test(s)) flt = Object.assign({}, flt, { controller: 'opp' }); }
    return { k: 'each', filter: Object.assign({}, flt, { all: null }), whose: flt.controller === 'you' ? 'you' : flt.controller === 'opp' ? 'opp' : 'any', other: /^(each |all )?other\b/.test(s) || !!flt.other };
  }
  return null;
}

const ODD = /\b(copy|text box|text of|instances|named|name|prepared|solved|suspected|saddled|harness|day|night|level|sticker|choice of|(?<!(?:creature type|colou?rs?|basic land type) of )your choice|of the chosen|chosen (?!type|creature type|basic land type|color)|same is true|spells|cards|exchange|mana value|aura with|enchant |monstrous|renowned|goaded|phased|face|door|locked|crewed|bestowed|tapped|untapped|attacking|blocking)\b/;

/** T30: the condition of the branch whose sub list holds effect e (searched through the ability's effects). */
function parentCond(list, e) {
  for (const x of list || []) {
    if (!x) continue;
    if (x.op === 'branch' && Array.isArray(x.sub) && x.sub.includes(e)) return x.condition || null;
    for (const k of ['sub', 'then', 'else']) if (x[k]) { const r = parentCond([].concat(x[k]), e); if (r) return r; }
  }
  return null;
}
/**
 * Read one clause. `e` is the effect (its data names the subtypes: a word the data does not name is not guessed at),
 * `a` the ability, `def` the card. Returns { scope, dur, sp } or null.
 */
function readClause(c0, quotes, e, a, def, whole) {
  let c = lc(c0).replace(/[.!]+$/, '').replace(/\bit's\b/g, 'it is').replace(/\bthey're\b/g, 'they are').replace(/\b(he|she)'s\b/g, '$1 is').replace(/\bthat's\b/g, 'that is').replace(/\s+/g, ' ').trim();
  // e3 (Dralnu's Crusade): "all goblins are black and are zombies in addition to their other creature types": one colour and one subtype
  c = c.replace(/^(all [a-z]+s) are (white|blue|black|red|green) and are ([a-z]+s) in addition to their other creature types$/, '$1 are $2 $3 in addition to their other creature types');
  const nm = def ? lc(def.name).split(' // ')[0] : '';
  // (T326 day C, Lizard, Connors's Curse: a short name that is also the subtype the effect gives, "becomes a green Lizard creature",
  // stays a word)
  const subWord = sh => !!(e && e.becomes && [].concat(e.becomes.sub || []).some(x => lc(x) === sh));
  if (nm && !subWord(nm)) c = c.split(nm).join('~'); {   // (trip3 Coward: the whole name, a subtype the effect gives, stays a word too)
    const sh = nm.split(/,| of the | the /)[0]; /* (c5c34c Nog, Ambitious Cadet: a three-letter short name before a comma too) */ if (sh && (sh.length > 3 || (sh.length === 3 && nm.startsWith(sh + ','))) && sh !== nm && !subWord(sh)) c = c.replace(new RegExp('\\b' + sh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '~'); }
  const sp = {}; let still = false;
  // the cost, the trigger's head and the chapter number are not the sentence
  c = c.replace(/^(?:[ivx]+(?:, [ivx]+)* — )/, '').replace(/^[a-z' ]{3,30} — /, '');
  if (/^[^"]{0,120}?: /.test(c) && !/^[^:]*\b(becomes?|is|are)\b[^:]*:/.test(c)) c = c.replace(/^[^"]{0,120}?: /, '');
  c = c.replace(/^when(?:ever)? [^,]+(?:, [^,]+)*?, (?:or|and) [^,]+, /, '');     // P23b: a head with a list ("an instant, sorcery, or Wizard spell")
  for (let i = 0; i < 3; i++) c = c.replace(/^(?:when(?:ever)? [^,]+|at the beginning of [^,]+|if you do|then|instead), /, '').replace(/^then /, '');
  // T30: the condition of the branch this effect sits in ("If X is 6 or more, those permanents are 4/4 creatures …", Dance of
  // the Manse): the branch checks it (read/branch.js), only when that reading holds it
  { const pc = e && a && parentCond(a.effects, e); const w = pc && pc.text ? 'if ' + lc(pc.text).replace(/^if /, '').replace(/[.,]+$/, '').trim() + ', ' : null;
    if (w && c.startsWith(w) && require('./branch').isRead(pc)) c = c.slice(w.length);
    else if (w && c.startsWith(w.replace(/^if this creature /, 'if ~ ')) && require('./branch').isRead(pc)) c = c.slice(w.replace(/^if this creature /, 'if ~ ').length); }   // (c5c34c Kellan: the card's name in the words, cards.js ownNameCond)
  // e2 (Iron Man Armor): the effect's own condition ("{2}: If this Equipment isn't a creature, it becomes …"), checked by runList
  { const ec = e && e.condition; const w = ec && ec.text ? 'if ' + lc(ec.text).replace(/^if /, '').replace(/[.,]+$/, '').trim() + ', ' : null;
    if (w && c.startsWith(w) && require('./branch').isRead(ec)) c = c.slice(w.length);
    else if (w && c.startsWith(w.replace(/^if this creature /, 'if ~ ')) && require('./branch').isRead(ec)) c = c.slice(w.replace(/^if this creature /, 'if ~ ').length); }   // (c5c34c Kellan: the card's name in the words, cards.js ownNameCond)
  // P23b: the trigger's intervening "if" (603.4), which the card data keeps as the trigger's condition and Game checks
  // ("When an opponent casts a creature spell, if this permanent is an enchantment, it becomes a 4/4 Giant creature")
  { const tc = a && a.trigger && a.trigger.condition; const w = tc && tc.text ? 'if ' + lc(tc.text).replace(/^if /, '').replace(/[.,]+$/, '').trim() + ', ' : null;
    if (w && c.startsWith(w) && require('./branch').isRead(tc)) c = c.slice(w.length); }
  // t326 (Opal Avenger, Lurking Jackals, Veiled Crocodile, Hidden Predators): a state trigger's head and its intervening "if" (state-triggers.js
  // reads both and Game#stateTriggers checks them): the change is the rest
  if (a && a.trigger && a.trigger.event === 'state_trigger') { const sm = /^if this permanent is an enchantment, (?=it becomes )/.exec(c); if (sm && require('../state-triggers').read({ a }, def)) c = c.slice(sm[0].length); }
  // T82: "As long as this creature is on the battlefield, it's a land in addition to its other types" (Awakened Skyclave): a
  // permanent's static works only on the battlefield (611.3b): the condition always holds and "it" is the permanent itself
  if (a && a.kind === 'static' && def && def.isPermanent) c = c.replace(/^as long as (?:this (?:creature|permanent|artifact|enchantment|land)|~) is on the battlefield, it is\b/, 'this permanent is');
  // (T326: "put a deathtouch counter on it and it becomes a Phyrexian Human Cleric …" (Evolved Sleeper): the counter is the
  // put_counter effect beside this one; the change is the rest)
  { const pk = /^put an? [a-z0-9+\/-]+ counter on (?:it|~|this creature) and (?=(?:it|he|she) )/.exec(c); if (pk && a && (a.effects || []).some(function has(x) { return x && (x.op === 'put_counter' || (x.sub || []).some(has)); })) c = c.slice(pk[0].length); }
  // "It's still a land." / ", that's still a land" / "(it's) not a creature"
  c = c.replace(/[,.]? ?(?:it|that|they|he|she) (?:is|are) still (?:an? )?([a-z]+)s?\b\.?/g, () => { still = true; return ''; }).trim();
  // e3 (Haunted Plate Mail): "… artifact creature that's no longer an Equipment": the subtype is lost (sp.loseSubs; layers.js)
  c = c.replace(/ that is no longer an equipment$/, () => { sp.loseSubs = ['equipment']; return ''; });
  let whereX = null;
  c = c.replace(/, where x is ([^.]+)$/, (m, x) => { whereX = x.trim(); return ''; });
  c = c.replace(/^[•·]\s*/, '');
  // e2 (Six-Sided Die): a die result's label ("1 — It has base toughness 1 …")
  c = c.replace(/^\d+(?:[—–-]\d+)? — (?=(?:it|that creature)\b)/, '');
  c = c.replace(/\byou may have (.+?) become\b/, (m, x) => { sp.may = true; return x + ' becomes'; });
  // P23b: "this creature's base power and toughness become 4/1" is "this creature has base power and toughness 4/1"
  c = c.replace(/^(.+?)'s base power and (?:base )?toughness (?:becomes?|are) (\d+|x)\/(\d+|x)\b(?! or \d)/, '$1 has base power and toughness $2/$3');
  // T30: "this creature's base power becomes equal to the number of Towns you control" (PuPu UFO): one side, a counted value
  c = c.replace(/^(.+?)'s base (power|toughness) becomes equal to (the number of [^,.]+?|that creature's (?:power|toughness))(?= until\b|,|$)/, '$1 has base $2 equal to $3');
  // T326 batch E (Arni Brokenbrow): "you may change Arni's base power to 1 plus the greatest power among other creatures you control
  // until end of turn": one side, the amount counted as it resolves (608.2h); the "may" is the optional reader's
  // (the card's first name alone, "Arni's", is the card too)
  { const first = nm.split(/[ ,]+/)[0], fw = first && first.length > 3 && first !== nm ? '|' + first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
    c = c.replace(new RegExp("^(?:you may )?change (~|this creature" + fw + ")'s base power to (\\d+ plus the greatest power among other creatures you control|the greatest power among other creatures you control)(?= until\\b|$)"), '~ has base power equal to $2'); }
  // T326: "you may change this creature's base power and toughness to that creature's power and toughness until end of turn"
  // (Eldrazi Mimic): the creature the trigger is about, its size as it resolves (608.2h); the "may" is the optional reader's
  c = c.replace(/^(?:you may )?change (~|this creature)'s base power and toughness to that creature's power and toughness\b/, '$1 has base power and toughness equal to that creature\'s power and toughness');
  // e3 (Galion, Elvenking's Butler): "choose up to one other target creature you control. Its base power and toughness become equal to
  // Galion's power and toughness until end of turn": the chosen target's base size, the source's size as it resolves (608.2h)
  { const first = nm.split(/[ ,]+/)[0], gm = /^its base power and toughness becomes? equal to ([a-z~][a-z' ,-]*?)'s power and toughness\b/.exec(c);
    if (gm && (gm[1] === '~' || gm[1] === 'this creature' || (first && first.length > 3 && gm[1] === first))) c = 'it has base power and toughness equal to this creature\'s power and toughness' + c.slice(gm[0].length); }
  // e3 (Exuberant Wolfbear): "you may change the base power and toughness of target Human you control to this creature's power and
  // toughness until end of turn": the target's base size, the source's size as it resolves (608.2h)
  c = c.replace(/^(?:you may )?change the base power and toughness of (target [a-z ]+?) to (?:~|this creature)'s power and toughness\b/, '$1 has base power and toughness equal to this creature\'s power and toughness');
  // T220: "you may have the base power and toughness of other creatures you control become equal to Tanazir Quandrix's power and
  // toughness until end of turn": the source's size as it resolves (608.2h), each of those creatures' base size (613.4b)
  c = c.replace(/^the base power and toughness of (.+?) becomes? equal to (~|this creature)'s power and toughness\b/, '$1 have base power and toughness equal to this creature\'s power and toughness');
  // trip3 (Sita Varma, Masked Racer): "… of each other creature you control become equal to Sita Varma's power until end of turn": both
  // equal to the source's power as it resolves
  c = c.replace(/^the base power and toughness of (.+?) becomes? equal to (~|this creature)'s power(?! and)\b/, '$1 have base power and toughness each equal to this creature\'s power');
  // "target attacking Vampire that isn't a Demon becomes …": the subject's own "isn't" is the filter's (the card data has it)
  c = c.replace(/ that (?:isn't|aren't|is not|are not) an? ([a-z]+)(?= (?:becomes?|has|have|is|are|loses?|gains?)\b)/, ' non$1');
  let lead = '';
  // "… is a 5/5 Golem artifact creature as long as you control three or more artifacts": the condition at the end
  c = c.replace(/ ((?:for )?as long as (?!it has an? [a-z0-9+\-\/]+ counter on it|that [a-z]+ has an? [a-z0-9+\-\/]+ counter on it|this [a-z]+ remains on the battlefield|~ remains on the battlefield|(?:this [a-z]+|~) remains tapped$|you control (?:this [a-z]+|~)$)[^,.]+)$/, (m, x) => { lead = lead || x.replace(/^for /, ''); return ''; });
  c = c.replace(/^(until end of turn|until your next turn|until your next upkeep|during your turn|(?:for )?as long as [^,]+), /, (m, x) => { lead = x; return ''; });
  if (/^(as long as|during)/.test(lead) && !(e && e.condition)) return null;          // a condition the data did not keep
  const b = (e && e.becomes) || {};
  const known = new Set((b.sub || []).map(lc));
  const sm = /^(.+?) (?=(?:gets?|has|have|is|are|becomes?|loses?|gains?|can't|isn't|aren't|enters?)\b)/.exec(c);
  if (!sm) return null;
  const subj = sm[1]; let rest = c.slice(sm[0].length);
  let scope = scopeOf(subj, e || {}, a, def);
  if (!scope) return null;
  // (T326: "If this creature is a Scout, it becomes a Kithkin Soldier …" (Figure of Fable): "it" is the creature the condition
  // names, the source itself; with no step before it, "it" found nothing and the level did nothing)
  if (scope.k === 'it' && /^(?:it|he|she)$/.test(subj.trim()) && /(?:^|: )if (?:this (?:creature|permanent|artifact|land)|~) (?:is|has|was) [^,]+, (?:put [^,]+ and )?(?:it|he|she) (?:becomes?|is|has|gets)\b/i.test(lc(c0).replace(/[.]+$/, '').replace(new RegExp(nm ? nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '\u0000', 'g'), '~')) && !(e && e.target && e.target.n_targets)) scope = { k: 'self' };
  // what the sentence does besides: pumps, keyword and ability grants, "can't …" are other effects of the same ability
  let m, touched = false, addition = false;
  // (the name first: "… creature with haste named Vitu-Ghazi" (Awakening of Vitu-Ghazi), not a keyword's words)
  // (T326: "… creature named Fenric and loses all abilities" (The Curse of Fenric): the name ends before that, read below)
  // (T326: a name may hold a comma, "… artifact named Everflame, Heroes' Legacy" (The Irencrag); ", it's still a land" is no part of it)
  if ((m = /\bnamed ((?:[^,.]|, (?!it'?s still\b|it has\b))+?)(?= and loses all abilities$|, it has\b|$)/.exec(rest))) { sp.named = c0.slice(c0.toLowerCase().lastIndexOf('named ') + 6).replace(/[.]+$/, '').replace(/,\s*it has\b.*$/i, '').replace(/,\s*it'?s still an? [a-z]+$/i, '').replace(/ and loses all abilities$/i, '').trim(); rest = rest.replace(m[0], ' '); }
  if (/\bin addition to (?:its|their|his|her) other (?:colors and |creature |land |card )?types\b/.test(rest)) addition = true;
  // T326 (Tajuru Paragon: "~ is also a Cleric, Rogue, Warrior, and Wizard."): "is also" keeps its other types (205.1b), and the
  // comma list of single type words is one description
  { const al = /\b(is|are) also (an? )?([a-z'-]+(?:, [a-z'-]+)*,? and [a-z'-]+)$/.exec(rest.trim().replace(/[.]+$/, ''));
    if (al) { addition = true; rest = rest.trim().replace(/[.]+$/, '').slice(0, al.index) + al[1] + ' also ' + (al[2] || '') + al[3].replace(/,? and /, ' ').replace(/, /g, ' '); } }
  if (/\b(?:is|are) also\b/.test(rest)) addition = true;
  const colAdd = /\bin addition to (?:its|their|his|her) other colors\b/.test(rest);
  // loses all abilities (613.1f), with the types that go with them
  if ((m = /\b(?:and )?(?:it |they )?loses? all (other )?(?:abilities|card types and abilities|abilities, card types, and creature types|land types and abilities)\b/.exec(rest))) {
    sp.loseAbilities = true; touched = true;
    if (/card types/.test(m[0])) sp.loseOtherTypes = true;
    if (/creature types/.test(m[0])) sp.loseCreatureTypes = 'other';
    if (/land types/.test(m[0])) sp.loseLandTypes = true;
    rest = rest.replace(m[0], ' ');
  }
  if ((m = /\b(?:and )?(?:it )?loses? all other card types\b/.exec(rest))) { sp.loseOtherTypes = true; touched = true; rest = rest.replace(m[0], ' '); }
  if ((m = /\b(?:and )?loses? all (other )?creature types\b/.exec(rest))) { sp.loseCreatureTypes = m[1] ? 'other' : true; touched = true; rest = rest.replace(m[0], ' '); }
  if ((m = /\b(?:isn't|aren't|is not|are not) (?:an? )?(creature|planeswalker|land|artifact|enchantment)s?\b/.exec(rest)) || (m = /, not an? (creature|planeswalker|land|artifact|enchantment)\b/.exec(rest))) { (sp.loseTypes = sp.loseTypes || []).push(m[1]); touched = true; rest = rest.replace(m[0], ' '); }
  if ((m = /\b(?:is|are|becomes?) (?:every|all) creature types?\b|\bgains? all creature types\b|\b(?:with|and) all creature types\b/.exec(rest))) { sp.everyCreature = true; touched = true; rest = rest.replace(m[0], ' '); }
  // T22: "This land is every nonbasic land type" (Planar Nexus): each nonbasic land type, beside its own (no mana ability: 305.7 is
  // about basic land types only)
  if ((m = /\b(?:is|are) every nonbasic land type\b/.exec(rest))) { sp.subs = { add: [...LAND_SUBS].filter(x => !BASIC.includes(x)), kind: 'land' }; touched = true; rest = rest.replace(m[0], ' '); }
  // e2 (Omo, Queen of Vesuva): "Each land with an everything counter on it is every land type in addition to its other types": each
  // basic and nonbasic land type (305.7: the basic ones' mana abilities too)
  if ((m = /\b(?:is|are) every land type\b/.exec(rest))) { sp.subs = { add: [...LAND_SUBS], kind: 'land' }; touched = true; rest = rest.replace(m[0], ' '); if (!addition) return null; }
  // T220: "Lands you control gain all basic land types until end of turn" (Energybending): "gain" adds them (305.7: and their mana abilities)
  if ((m = /\bgains? all basic land types\b/.exec(rest))) { sp.subs = { add: BASIC.slice(), kind: 'land' }; touched = true; addition = true; rest = rest.replace(m[0], ' '); }
  if ((m = /\b(?:is|are|becomes?) every basic land type\b/.exec(rest))) { sp.subs = { add: BASIC.slice(), kind: 'land' }; touched = true; rest = rest.replace(m[0], ' '); if (!addition) return null; }
  if ((m = /\b(?:is|are|becomes?) all colors\b/.exec(rest))) { sp.colors = { set: ['W', 'U', 'B', 'R', 'G'] }; touched = true; rest = rest.replace(m[0], ' '); }
  // base power and toughness (613.4b)
  const ptv = x => (x === 'x' ? 'x' : +x);
  if ((m = /\b(?:with|has|have|and) base power and (?:base )?toughness (\d+|x)\/(\d+|x)\b/.exec(rest)) || (m = /^(?:has|have) base power and (?:base )?toughness (\d+|x)\/(\d+|x)\b/.exec(rest))) { sp.pt = { p: ptv(m[1]), t: ptv(m[2]) }; touched = true;
    // (T326: "… Avatar with base power and toughness 7/8 and protection from …" (Figure of Fable): the keywords after it are still
    // the "with" list)
    // (T326 Goddric, Cloaked Reveler: "… with base power and toughness 4/4, flying, and "…"": the same list after a comma)
    rest = /^with /.test(m[0]) && /^\s*and (?!it\b|has\b|have\b|is\b|loses?\b|gains?\b)/.test(rest.slice(rest.indexOf(m[0]) + m[0].length)) ? rest.replace(m[0] + ' and ', ' with ')
      : /^with /.test(m[0]) && /^, (?!it\b|has\b|have\b|is\b|loses?\b|gains?\b|and\b)[a-z][^,]*,? and /.test(rest.slice(rest.indexOf(m[0]) + m[0].length)) ? rest.replace(m[0] + ', ', ' with ') : rest.replace(m[0], ' '); }
  else if ((m = /\b(?:with|has|have|and) (?:base )?power and (?:base )?toughness each equal to (its mana value|that spell's mana value|the number of [^,.]+?|x plus \d+)(?= until| in addition|,| and (?:has|have|gains?|loses?|is|it)\b|$)/.exec(rest))) { sp.pt = { p: { q: m[1] }, t: { q: m[1] } }; touched = true; rest = rest.replace(m[0], ' '); }
  // (T326: "… a Treefolk creature with haste and base power and toughness equal to this creature's power and toughness" (Woodcaller
  // Automaton): the source's size as it resolves (608.2h))
  else if ((m = /^(?:has|have) base power and toughness equal to that creature's power and toughness(?= until|,|$)/.exec(rest))) { sp.pt = { p: { q: "that creature's power" }, t: { q: "that creature's toughness" } }; touched = true; rest = rest.replace(m[0], ' '); }
  else if ((m = /^(?:has|have) base power and toughness each equal to (?:this creature|~)'s power(?= until|,|$)/.exec(rest))) { sp.pt = { p: { q: "this creature's power" }, t: { q: "this creature's power" } }; touched = true; rest = rest.replace(m[0], '').trim(); }   // trip3 (Sita Varma)
  else if ((m = /(?:^(?:has|have)|\b(?:with|and)) base power and toughness equal to (?:this creature|~)'s power and toughness(?= until|,|$)/.exec(rest))) { sp.pt = { p: { q: "this creature's power" }, t: { q: "this creature's toughness" } }; touched = true; rest = rest.replace(m[0], ' '); }
  else if ((m = /^(?:has|have) base (power|toughness) equal to (the number of [^,.]+?|that creature's (?:power|toughness)|(?:\d+ plus )?the greatest power among other creatures you control)(?= until|,|$)/.exec(rest))) { sp.pt = m[1] === 'power' ? { p: { q: m[2] }, t: null } : { p: null, t: { q: m[2] } }; touched = true; rest = rest.replace(m[0], ' '); }
  else if ((m = /\b(?:has|have) base (power|toughness) (\d+)\b/.exec(rest))) { sp.pt = m[1] === 'power' ? { p: +m[2], t: null } : { p: null, t: +m[2] }; touched = true; rest = rest.replace(m[0], ' '); }
  // the description after "becomes" / "is" / "are"
  const dm = /\b(becomes?|is also|are also|is|are) (?:an? |the )?((?:(?!in addition|with\b|until\b|for as long|named\b|instead\b|and (?:has|have|gains?|loses?|is|it|they|can't|gets?)\b)[^,.;])+)/.exec(rest);
  if (dm) {
    const words = dm[2].trim().split(/\s+/);
    // P23b: a choice. "the chosen type / color" is the source's choice as it entered (obj.chosenType / chosenColor), "that
    // type / color" the one the ability made just before (ctx), "the … of your choice" one made as this resolves (608.2d):
    // '$type' / '$color' / '$land' stand for it until layers.js (a static) or effects.js shapeOp (a resolved change) puts it in.
    let chW = dm[2].trim().replace(/^the /, '');
    // P48b: "This land is the chosen type" where the choice as it entered is a basic land type (Multiversal Passage, Thran Portal, Realmwright)
    if (/^chosen type$/.test(chW) && require('./choose').enterChoices(def).some(c => c.kind === 'basic_land_type')) chW = 'chosen basic land type';
    let chm;
    // T326 (Elsewhere Flask: "Choose a basic land type. Each land you control becomes that type until end of turn."): "that type"
    // after a basic land type chosen just before is that land type (read/choose.js, ctx.chosenLandType)
    if (/^that type$/.test(chW) && a && /\bchoose a basic land type\. each land you control becomes that type\b/.test(lc(a.text || ''))) {
      sp.subs = { set: ['$land'], kind: 'land' }; sp.chosenL = 'that'; touched = true; rest = rest.replace(dm[0], ' ');
    } else if ((chm = /^(?:chosen (?:creature )?type|that (?:creature )?type|(creature) type of your choice)$/.exec(chW))) {
      sp.subs = addition ? { add: ['$type'], kind: 'creature' } : { set: ['$type'], kind: 'creature' }; sp.chosen = /^that/.test(chW) ? 'that' : chm[1] ? 'pick' : 'src'; touched = true; rest = rest.replace(dm[0], ' ');
    // (T326 Prismatic Lace: "the color or colors of your choice": a colour chosen as it resolves; one colour is a legal choice and the
    // one the controller makes here)
    } else if ((chm = /^(?:chosen colou?r|that colou?r|colou?r of your choice|colou?r or colou?rs of your choice)$/.exec(chW))) {
      sp.colors = colAdd ? { add: ['$color'] } : { set: ['$color'] }; sp.chosenC = /^that/.test(chW) ? 'that' : /choice$/.test(chW) ? 'pick' : 'src'; touched = true; rest = rest.replace(dm[0], ' ');
    } else if (/^(?:basic land type of your choice|chosen basic land type)$/.test(chW)) {
      sp.subs = addition ? { add: ['$land'], kind: 'land' } : { set: ['$land'], kind: 'land' }; sp.chosenL = /choice$/.test(chW) ? 'pick' : 'src'; touched = true; rest = rest.replace(dm[0], ' ');
    } else if (/^(the )?chosen (type|basic land type|color)$/.test(dm[2].trim()) || /^the (basic land |creature )?type of your choice$/.test(dm[2].trim())) return null;   // a choice held elsewhere
    if (sp.chosen || sp.chosenC || sp.chosenL) { /* read above */ } else {
    const caps = new Set((String(c0).replace(/^[^a-z]*[A-Z][a-z'-]*/, ' ').match(/(?<![.!:] )(?<=\s)[A-Z][a-z'-]+/g) || []).map(lc));
    const d = describe(words, known.size ? known : null, caps);
    if (d) {
      touched = true;
      const retain = addition || still || (d.types.includes('artifact') && d.types.includes('creature'));
      if (d.types.length) sp.types = retain ? { add: d.types } : { set: d.types };
      if (d.supers.length) sp.supers = { add: d.supers };
      if (d.subs.length) {
        const kinds = new Set(d.subs.map(subKind));
        if (kinds.size > 1 && !addition) { const cr = d.subs.filter(s => subKind(s) === 'creature'), ot = d.subs.filter(s => subKind(s) !== 'creature'); sp.subs = { set: cr, kind: 'creature' }; sp.subs2 = { add: ot }; if (!cr.length) { sp.subs = { add: ot }; sp.subs2 = null; } }
        else sp.subs = addition ? { add: d.subs, kind: [...kinds][0] } : { set: d.subs, kind: [...kinds][0] };
        // "becomes a 0/0 Elemental creature … still a land": the creature types named are all the creature types it has
        if (!addition && still && sp.subs.set && sp.subs.kind === 'creature') sp.subs = { set: d.subs, kind: 'creature' };
      }
      if (d.colors) sp.colors = colAdd ? { add: d.colors } : { set: d.colorless ? [] : d.colors };
      if (d.pt) sp.pt = d.pt;
      rest = rest.replace(dm[0], ' ');
    } else if (!touched) return null;
    else if (!/^(?:is|are) (?:goaded|tapped|attacking|blocking|untapped|enchanted|equipped)\b/.test(dm[0])) return null;      // a description this does not understand: the sentence is not read
    /* ("is goaded", "is tapped": a predicate that is another effect's) */
    }
  }
  if (!touched) return null;
  // "with haste", "with trample and haste", "with Q0"
  rest = rest.replace(/\bin addition to (?:its|their|his|her) other (?:colors and |creature |land |card )?types\b/g, ' ').replace(/\b(?:until end of turn|until your next turn|for as long as [^,.]+)\b/g, ' ').replace(/\s+/g, ' ').replace(/[ ,.]+$/, '');
  // T326 (Futurist Operative: "… it's a Human Citizen with base power and toughness 1/1 and can't be blocked"): the "can't be
  // blocked" is the restriction the data files beside this effect (read/restriction.js), not a word of the shape
  // (the size already taken out of the sentence: what is left is "with can't be blocked")
  if (/\bwith (?:and )?can'?t be blocked[ .]*$/.test(rest) && a && (a.effects || []).some(x => x && x !== e && x.op === 'restriction' && x.restriction_kind === 'cant_be_blocked')) rest = rest.replace(/\s*\bwith (?:and )?can'?t be blocked[ .]*$/, '');
  // everything after "with" is the list: a word in it that is no plain keyword ("ward {1}", "protection from red") is not read
  const wm = /\bwith (.+)$/.exec(rest);
  if (wm) {
    const ks = wm[1].split(/, and |, | and /).map(x => x.trim()).filter(Boolean), kws = [];
    for (const k of ks) { if (KWS.includes(k)) kws.push(k); else if (/^q\d+$/.test(k)) sp.quoted = (sp.quoted || []).concat(quotes[+k.slice(1)]); else if (/^ward \{[^}]+\}$/.test(k)) sp.kwsOther = (sp.kwsOther || []).concat('ward'); else if (/^protection from (?:[a-z]+|each of your opponents|each of that spell'?s colou?rs)$/.test(k)) sp.kwsOther = (sp.kwsOther || []).concat('protection'); else { kws.length = 0; sp.kwUnread = k; break; } }
    if (kws.length) sp.kws = kws;
    rest = rest.replace(wm[0], ' ');
  }
  { const qm = /\bq(\d+)\b/.exec(rest); if (qm && /\b(?:has|have|gains?|with)\b[^.]*\bq\d+/.test(rest)) sp.quoted = (sp.quoted || []).concat(quotes[+qm[1]]); }
  // a mana ability in quotes on a permanent that lost its others: '"{T}: Add {C}."'
  if (sp.quoted && sp.loseAbilities) { const q = sp.quoted.filter(x => !/^\{t\}: add \{c\}\.?$/i.test(x.trim())); if (q.length < sp.quoted.length) sp.mana = ['C']; sp.quoted = q.length ? q : null; }
  // 'All lands have "{T}: Add one mana of any color" and lose all other abilities' (Toxicrene): the land taps for one of the five
  if (sp.quoted && sp.loseAbilities && !sp.mana) { const q = sp.quoted.filter(x => !/^\{t\}: add one mana of any colou?r\.?$/i.test(x.trim())); if (q.length < sp.quoted.length) sp.mana = ['W', 'U', 'B', 'R', 'G']; sp.quoted = q.length ? q : null; }
  // T180: 'becomes a Treasure artifact with "{T}, Sacrifice this artifact: Add one mana of any color" and loses all other card
  // types and abilities' (Vraska, Betrayal's Sting): a Treasure's own mana ability (layers.js st.treasure -> def.tokenMana)
  if (sp.quoted && sp.loseAbilities && sp.subs && (sp.subs.set || []).includes('treasure')) { const q = sp.quoted.filter(x => !/^\{t\}, sacrifice this (?:artifact|token): add one mana of any color\.?$/i.test(x.trim())); if (q.length < sp.quoted.length) sp.treasure = true; sp.quoted = q.length ? q : null; }
  if (sp.quoted && !sp.quoted.length) sp.quoted = null;
  // a land type set without "in addition" (305.7): the land's other land types and its abilities go
  if (sp.subs && sp.subs.set && sp.subs.kind === 'land' && sp.subs.set.some(x => BASIC.includes(x) || x === '$land')) sp.landSet = true;
  if (sp.kwUnread) return null;
  if (sp.pt && (sp.pt.p === 'x' || sp.pt.t === 'x') && whereX) { const q = { q: whereX }; if (sp.pt.p === 'x') sp.pt.p = q; if (sp.pt.t === 'x') sp.pt.t = q; }
  else if (whereX) return null;
  // (T326 Goddric, Cloaked Reveler: an "as long as" lead is the condition, its "this turn" no duration of the change)
  const dur = durationOf(c + (lead && !/^as long as\b/.test(lead) ? ' ' + lead : ''), lc(whole || ''), a, def, e);
  if (!dur) return null;
  if (lead && /^(as long as|during)/.test(lead) && dur.k !== 'static') return null;
  // harm: what an opponent's permanent would rather not have (the AI's aim)
  sp.harm = !!(sp.loseAbilities || (sp.pt && typeof sp.pt.p === 'number' && sp.pt.p <= 1 && !sp.types) || sp.landSet || sp.loseTypes);
  // (house playtest A15, Gornog, the Red Reaper; Boldwyr Intimidator): a creature type this same card holds back ("Cowards can't
  // block Warriors") is one an opponent's creature would rather not become
  if (!sp.harm && sp.subs && def) { const got = (sp.subs.set || []).concat(sp.subs.add || []).map(lc); const lines = lc(def.text || def.oracle || (def.statics || []).map(r => (r.a || r).text || '').join('\n'));
    if (got.some(t => new RegExp('(?:^|\\n)' + t.replace(/[^a-z-]/g, '') + 's can\'t (?:block|attack)\\b').test(lines))) sp.harm = true; }
  return { scope, dur, sp };
}

const OPS = new Set(['change_type', 'set_pt']);
const BY = [
  [/\b(?:becomes?|is|are) (?:no longer )?(?:prepared|unprepared|suspected|saddled|solved|monstrous|renowned|goaded)\b|\benters prepared\b|\bsolve this case\b|\bharness\b/, 'keyword'],
  [/\bit becomes (?:day|night)\b/, 'daynight'],
  [/\bloses? (?:defender|flying|reach|trample|haste|hexproof|indestructible|first strike|this ability)\b(?! and becomes)/, 'grant_keyword'],
  [/\bexcept (?:it's|it is|they're)\b/, 'copy'],
  [/\bsticker\b/, 'sticker'],
];

/** e2: "As a historic permanent you control enters, it becomes an N/M <Sub> creature in addition to its other types": { who, p, t, sub } */
function enteringBecomes(text) {
  const m = /^as an? (historic permanent|nontoken creature|artifact|creature|permanent) you control enters(?: the battlefield)?, it becomes an? (\d+)\/(\d+) ([a-z]+) creature in addition to its other types\.?(?: \([^)]*\))?$/.exec(lc(text || '').trim());
  return m ? { who: m[1], p: +m[2], t: +m[3], sub: m[4] } : null;
}
function walk(effs, fn) { for (const e of effs || []) { if (!e) continue; fn(e); walk(e.sub, fn); walk([].concat(e.then || []), fn); walk([].concat(e.else || []), fn); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), fn); } }
const put = (e, rd) => { Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; };

/** Read every change_type / set_pt effect of one ability. Each sentence is read once; its other effects are 'part'. */
/** T326 (Titania's Song): the card's change_type statics that a "this effect continues until end of turn" line keeps after it leaves. */
const LINGER_RE = /^if this (?:enchantment|artifact|creature|permanent|land) leaves the battlefield, this effect continues until end of turn\.?$/;
function lingerStatics(def) {
  if (!def || !(def.triggers || []).some(r => r && r.a && LINGER_RE.test(lc(r.a.text || '').trim()))) return [];
  return (def.statics || []).filter(r => r && r.a && (r.a.effects || []).some(x => x && x.op === 'change_type'));
}
const OPP_TAKE = /(?:^|\. )for as long as (?:this creature|~) remains on the battlefield, gain control of that permanent, it loses all abilities, and it can'?t attack or block\.?$/;
// trip3 (Bludgeon Brawl): "Each noncreature, non-Equipment artifact is an Equipment with equip {X} and "Equipped creature gets +X/+0,"
// where X is that artifact's mana value.": a static shape on each such artifact (as it is before this change, 613.6), the Equipment
// subtype and, with it, equip {its mana value} and the pump (layers.js sp.equipMv); the grant_keyword / grant_ability beside it are this one's
const EQUIP_MV = /^each noncreature, non-equipment artifact is an equipment with equip \{x\} and "equipped creature gets \+x\/\+0,?" where x is that artifact's mana value\.?$/;
function readAbility(a, def) {
  if (!a) return;
  // e3e415 (Prismatic Lace): "becomes the color or colors of your choice": one colour chosen as it resolves (the common case; a set
  // of several colours is not offered). Read before the clauses are split at "or".
  if (a && /\bbecomes the colou?r or colou?rs of your choice\b/i.test(String(a.text || ''))) a = Object.assign({}, a, { text: String(a.text).replace(/\bbecomes the colou?r or colou?rs of your choice\b/i, 'becomes the color of your choice') });
  // e3e415 (Swirl the Mists): "All instances of color words in the text of spells and permanents are changed to the chosen color word.":
  // every other colour word in every permanent's and spell's text becomes the one its permanent chose (text-fx.js mistsSync, Game#sba)
  if (a.kind === 'static' && /^all instances of colou?r words in the text of spells and permanents are changed to the chosen colou?r word\.?$/.test(lc(a.text).trim())) { const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    if (ct.length === 1) { put(ct[0], { form: 'mists', dur: { k: 'static' } }); return; } }
  if (a.kind === 'static' && EQUIP_MV.test(lc(a.text).trim())) { const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    if (ct.length === 1) { put(ct[0], { form: 'shape', scope: { k: 'each', filter: { types: ['artifact'], text: 'noncreature, non-Equipment', all: null }, other: false }, dur: { k: 'static' }, sp: { subs: { add: ['equipment'], kind: 'artifact' }, equipMv: true, harm: false, quoted: null }, _t: (a.text || '').length }); return; } }
  // c5c34c (Arcum's Weathervane): "{2}, {T}: Target snow land is no longer snow.": the target loses the snow supertype for good (layers.js
  // sp.supers lose), as Melting's
  if (a.kind === 'activated' && /^[^:]+: target snow land is no longer snow\.?$/.test(lc(a.text).trim())) { const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    if (ct.length === 1 && ct[0].target && ct[0].target.object) { put(ct[0], { form: 'shape', scope: { k: 'target', filter: { types: ['land'], text: 'snow' }, n: 1, upTo: false, other: false }, dur: { k: 'perm' }, sp: { supers: { lose: ['snow'] }, harm: false, quoted: null }, _t: (a.text || '').length }); return; } }
  // e3 (Melting): "All lands are no longer snow." a static shape on every land: the snow supertype lost (layers.js sp.supers lose)
  if (a.kind === 'static' && /^all lands are no longer snow\.?(?: \(the snow supertype is removed\.?\))?$/.test(lc(a.text).trim())) { const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    if (ct.length === 1) { put(ct[0], { form: 'shape', scope: { k: 'each', filter: { types: ['land'], all: null }, other: false }, dur: { k: 'static' }, sp: { supers: { lose: ['snow'] }, harm: false, quoted: null }, _t: (a.text || '').length }); return; } }
  // (e3 Dominating Licid: a cost of several symbols, "{1}{U}{U}, {T}:")
  // trip3 (Tempting Licid; the Licids, Tempest): "{G}, {T}: This creature loses this ability and becomes an Aura enchantment with enchant
  // creature. Attach it to target creature. You may pay {G} to end this effect.": the creature becomes an Aura (cards.js licidForm,
  // Game#licidEnd: its controller may pay to end it, and it is a creature again), the attach beside it is this change's (read/attach.js licid)
  // (T326 Dominating Licid: a cost of several symbols, "{1}{U}{U}, {T}"; the data files its change as transform_flip, read/transform_flip.js)
  { const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    const end = licidEnd(a);
    if (end && ct.length === 1 && a.kind === 'activated') { put(ct[0], { form: 'licid', endCost: end }); return; } }
  // T326 (Kitesail Larcenist): "When this creature enters, for each player, choose up to one other target artifact or creature that player
  // controls. For as long as this creature remains on the battlefield, the chosen permanents become Treasure artifacts with "{T}, Sacrifice
  // this artifact: Add one mana of any color" and lose all other abilities.": up to one of each player's (perPlayer), a Treasure (205.1a:
  // its other card types gone, Vraska's shape) while the source stays (while_src); the quoted mana ability is the shape's (sp.treasure)
  if (/^when (?:this creature|~) enters, for each player, choose up to one other target artifact or creature that player controls\. for as long as (?:this creature|~) remains on the battlefield, the chosen permanents become treasure artifacts with "\{t\}, sacrifice this artifact: add one mana of any color" and lose all other abilities\.?$/.test(lc(String(a.text || '')).split(lc(def && def.name || '\u0000')).join('~').trim())) {
    const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    if (ct.length === 1) { put(ct[0], { form: 'shape', scope: { k: 'target', filter: { types: ['artifact', 'creature'] }, n: 1, upTo: true, other: true, perOpp: true, perPlayer: true }, dur: { k: 'while_src' }, sp: { loseAbilities: true, loseOtherTypes: true, types: { set: ['artifact'] }, subs: { set: ['treasure'], kind: 'artifact' }, quoted: null, treasure: true, harm: true }, condRead: true, _t: 'kitesail' }); return; }
  }
  // T326 (The Irencrag): "… you may have ~ become a legendary Equipment artifact named Everflame, Heroes' Legacy. If you do, it gains equip
  // {3} and "Equipped creature gets +3/+3" and loses all other abilities.": itself (self, for good), its types set (205.1a), the name
  // its own (sp.named); what it gains is the new shape's text (sp.gains: layers.js builds the definition from it, after the loss,
  // 613.1f), so the equip and quoted grants beside it are this change's (grant_keyword / grant_ability form 'by')
  { const at = String(a.text || ''), nm = def && def.name || '\u0000';
    const m = /, you may have (?:~|this artifact) become an? (legendary )?equipment artifact named ([^.]+?)\. if you do, it gains equip (\{\d+\}) and "([^"]+)" and loses all other abilities\.?$/.exec(lc(at).split(lc(nm)).join('~').trim());
    const ct = (a.effects || []).filter(x => x && x.op === 'change_type');
    if (m && ct.length === 1) { const nmAt = at.slice(at.toLowerCase().indexOf(' named ') + 7).split('.')[0].trim(), q = at.slice(at.indexOf('"') + 1, at.lastIndexOf('"'));
      put(ct[0], { form: 'shape', scope: { k: 'self' }, dur: { k: 'perm' }, sp: Object.assign({ loseAbilities: true, loseOtherTypes: true, types: { set: ['artifact'] }, subs: { set: ['equipment'], kind: 'artifact' }, named: nmAt, gains: q.replace(/\.?$/, '.') + '\n' + 'Equip ' + m[3], may: true, quoted: null, harm: false }, m[1] ? { supers: { add: ['legendary'] } } : {}), _t: 'irencrag' });
      return; } }
  // T326 (Tezzeret the Schemer): 'You get an emblem with "At the beginning of combat on your turn, target artifact you control becomes
  // …"': the emblem's own effects (the grant's sub) are read with the emblem's quoted ability, not the loyalty ability around it
  const inEmblem = new Set();
  if (/\byou get an emblem with "/i.test(String(a.text || ''))) walk(a.effects, x => { if (x.op === 'grant_ability' && Array.isArray(x.sub) && x.sub.length && x.text && x.granted && x.granted.kind === 'triggered' && x.granted.event) {
    walk(x.sub, y => inEmblem.add(y)); readAbility({ kind: 'triggered', text: x.text, effects: x.sub, trigger: { event: x.granted.event } }, def); } });
  // c5c34c (Sisay's Ingenuity): 'Enchanted creature has "{2}{U}: Target creature becomes the color of your choice until end of turn."':
  // the granted activated ability's own change (the grant's sub) is read with its quoted words, not the static around it
  if (a.kind === 'static') walk(a.effects, x => { if (x.op === 'grant_ability' && Array.isArray(x.sub) && x.sub.length && x.text && x.granted && x.granted.kind === 'activated' && String(a.text || '').replace(/[“”]/g, '"').includes('"' + x.text + '"')) {
    walk(x.sub, y => inEmblem.add(y)); readAbility({ kind: 'activated', text: x.text, effects: x.sub, cost: { mana: x.granted.cost_mana || null } }, def); } });
  // trip3 (Wild Shape): a change the data gives a sentence of its own (cards.js rdOwnSentence: a mode's change, whose words the
  // ability's head says for every mode) is read from that sentence alone
  walk(a.effects, x => { if (OPS.has(x.op) && x.rdOwnSentence && x.text && x.text !== a.text && !inEmblem.has(x)) { inEmblem.add(x); readAbility({ kind: a.kind, text: x.text, effects: [x] }, def); } });
  const list = []; walk(a.effects, e => { if (OPS.has(e.op) && !inEmblem.has(e)) list.push(e); });
  if (!list.length) return;
  // c5c34c (Opportunistic Dragon): "For as long as this creature remains on the battlefield, gain control of that permanent, it loses all
  // abilities, and it can't attack or block.": the permanent taken (scope 'it') loses all abilities and can't attack or block (the
  // v7 restriction keywords cant_attack / cant_block, same timestamp: layers.js keeps them) while this creature stays (while_src)
  // c5 (Retched Wretch): "… return it to the battlefield under its owner's control and it loses all abilities.": the returned
  // permanent (scope 'it': the return's ctx.last) loses all abilities for good (613.1f)
  if (/\breturn it to the battlefield under its owner'?s control and it loses all abilities\.?$/.test(String(a.text || '').toLowerCase().trim()) && list.length === 1 && list[0].op === 'change_type' && list[0].becomes && list[0].becomes.loses_abilities && (a.effects || []).some(x => x && x.op === 'reanimate')) { put(list[0], { form: 'shape', scope: { k: 'it' }, dur: { k: 'perm' }, sp: { loseAbilities: true, harm: false, quoted: null }, _t: (a.text || '').length }); return; }
  if (OPP_TAKE.test(String(a.text || '').toLowerCase().replace(/\s+/g, ' '))) {
    for (const e of list) if (e.op === 'change_type' && !(e.rd && (e.rd.form || e.rd.unread))) put(e, { form: 'shape', scope: { k: 'it' }, dur: { k: 'while_src' }, sp: { loseAbilities: true, kws: ['cant_attack', 'cant_block'], harm: true, quoted: null }, _t: (a.text || '').length });
    if (list.every(e => e.rd && (e.rd.form || e.rd.unread))) return;
  }
  const { list: sents, quotes } = sentences(a.text || '');
  // trip3 (Possessed Goat): "Put three +1/+1 counters on this creature and it becomes a black Demon in addition to its other colors
  // and types.": the counters are read/put_counter.js's; the change is the second clause
  sents.forEach((s, i) => { const m = /^((?:[^:.]+: )?)put (?:a|an|one|two|three|four|five|\d+) \+1\/\+1 counters? on this creature and (it becomes [^.]+ in addition to its other colou?rs and types\.?)$/i.exec(s.trim()); if (m) sents[i] = m[1] + m[2][0].toUpperCase() + m[2].slice(1); });
  const used = new Map();
  for (const e of list) {
    if (e.rd && e.rd.form && e.rd._t === (a.text || '').length) continue;
    const own = lc(e.text || '').replace(/[.]+$/, '').trim();
    if (e.op === 'set_pt' && require('./set_pt').early(e, a, def)) continue;
    // c5 (Ultra Magnus, Armored Carrier; Blitzwing, Adaptive Assailant): the data's own record of the keyword line "Living metal": the
    // keyword is Game#isCreature's (read/keyword.js livingMetal)
    if (e.op === 'change_type' && /^living metal\.?$/.test(lc(a.text || '').trim()) && def && require('./keyword').livingMetal(def)) { put(e, { form: 'by', by: 'keyword', _t: (a.text || '').length }); continue; }
    // T326 (Titania's Song): "If this enchantment leaves the battlefield, this effect continues until end of turn.": the static before it
    // stays until the turn ends (Game#move: an until-end-of-turn emblem holding the card's own static records)
    if (e.op === 'change_type' && /^if this (?:enchantment|artifact|creature|permanent|land) leaves the battlefield, this effect continues until end of turn\.?$/.test(lc(a.text || '').trim()) && def && lingerStatics(def).length) { put(e, { form: 'by', by: 'linger', _t: (a.text || '').length }); continue; }
    // T326 (Airtight Alibi): "If it's suspected, it's no longer suspected." (effects.js change_type 'unsuspect')
    // trip3 (Sleight of Mind, Magical Hack, Artificial Evolution, Whim of Volrath): a text-changing effect (612): one color word,
    // basic land type or creature type of the target spell or permanent replaced with another (text-fx.js; effects.js 'text_swap')
    // trip3 (Deadpool, Trading Card): "As ~ enters, you may exchange his text box and another creature's." (read/replacement.js
    // enters_box_swap): this one and another creature, for good (effects.js 'text_box_swap' self)
    if (e.op === 'change_type' && /^you may exchange (?:his|her|its|their) text box and another creature's$/.test(own) && /^as (?:~|this [a-z]+|[^,]+) enters, /i.test(String(a.text || ''))) { put(e, { form: 'text_box_swap', self: true, may: true, _t: (a.text || '').length }); continue; }
    if (e.op === 'change_type' && /^for as long as this (?:enchantment|artifact|creature|permanent) remains on the battlefield, exchange the text boxes of those creatures$/.test(own) && e.target && e.target.n_targets === 2) { put(e, { form: 'text_box_swap', _t: (a.text || '').length }); continue; }   // trip3 (Exchange of Words): text-fx.js boxSwap
    if (e.op === 'change_type') {
      const W = { 'color word': 'color', 'basic land type': 'land', 'creature type': 'creature' };
      const ow = own.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.]+$/, '');
      const at = lc(a.text || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ');
      const tm = /^change the text(?: of (target spell or permanent|target permanent|target spell))? by replacing all instances of one (color word|basic land type|creature type) with another(?: or one (color word|basic land type) with another)?( until end of turn)?$/.exec(ow);
      const tgt = tm && (tm[1] || (/\bchange the text of (target spell or permanent|target permanent|target spell) by replacing\b/.exec(at) || [])[1]);
      // t326 (Balduvian Shaman): "change the text of target white enchantment you control that doesn't have cumulative upkeep by
      // replacing all instances of one color word with another": its target filter is the data's; the grant after it ('That enchantment
      // gains "Cumulative upkeep {1}."', read/grant_ability.js kw_def) is on this permanent (lastHost: ctx.last)
      const bs = !tm && /^change the text of target white enchantment you control that doesn'?t have cumulative upkeep by replacing all instances of one color word with another$/.test(ow);
      if (bs) { put(e, { form: 'text_swap', kinds: ['color'], spells: false, permanents: true, until: null, notTo: null, lastHost: true, _t: (a.text || '').length }); continue; }
      if (tm && tgt) {
        const notTo = (/\bthe new (?:creature type|color word|basic land type) can'?t be ([a-z]+)\b/.exec(at) || [])[1] || null;
        // the data's "choose one creature type and another" beside it: this effect's own choice
        walk(a.effects, x => { if (x !== e && x.op === 'choose' && /^one (?:creature type|color word|basic land type) and another\b/i.test(String(x.text || '').trim())) { x.rdBy = 'change_type'; x.rd = { form: 'by', by: 'change_type' }; } });
        put(e, { form: 'text_swap', kinds: [W[tm[2]]].concat(tm[3] ? [W[tm[3]]] : []), spells: /spell/.test(tgt), permanents: /permanent/.test(tgt), until: tm[4] || e.duration === 'eot' || /\bby replacing all instances of one [a-z ]+ with another(?: or one [a-z ]+ with another)? until end of turn\b/.test(at) ? 'eot' : null, notTo, _t: (a.text || '').length });
        continue;
      }
    }
    // e3 (Vision Charm): "Choose a land type and a basic land type. Each land of the first chosen type becomes the second chosen type
    // until end of turn.": both chosen as it resolves (the `choose` beside it is this one's), each such land's land types replaced (305.7;
    // effects.js 'land_type_swap')
    if (e.op === 'change_type' && /^each land of the first chosen type becomes the second chosen type until end of turn$/.test(own) && (() => { const al = []; walk(a.effects, x => al.push(x)); return al; })().some(x => x !== e && x.op === 'choose' && /^choose a land type and a basic land type\.?$/i.test(String(x.text || '').trim()))) {
      const al = []; walk(a.effects, x => al.push(x));
      for (const x of al) if (x !== e && x.op === 'choose' && /^choose a land type and a basic land type\.?$/i.test(String(x.text || '').trim())) { x.rdBy = 'change_type'; x.rd = { form: 'by', by: 'change_type' }; }
      put(e, { form: 'land_type_swap', dur: { k: 'eot' }, _t: (a.text || '').length }); continue; }
    // trip3 (Eliminate the Impossible): "Creatures your opponents control get -2/-0 until end of turn. If any of them are suspected,
    // they're no longer suspected.": every suspected creature of that group
    if (e.op === 'change_type' && /^they'?re no longer suspected$/.test(own) && e.condition && /^if any of them are suspected$/i.test(String(e.condition.text || '').trim()) && /\bcreatures your opponents control get\b[^.]*\. if any of them are suspected\b/.test(lc(a.text || ''))) { put(e, { form: 'unsuspect', group: 'opp', condRead: true, _t: (a.text || '').length }); continue; }
    if (e.op === 'change_type' && /^(?:if it'?s suspected, )?it'?s no longer suspected$/.test(own)) { put(e, { form: 'unsuspect', condRead: true, _t: (a.text || '').length }); continue; }
    // T326 (Sparkshaper Visionary): "choose any number of target planeswalkers you control. Until end of turn, they become 3/3 …": the
    // pick step (its targets the shape after it acts on: effects.js 'pick_targets' ctx.last)
    if (e.op === 'change_type' && /^choose any number of target planeswalkers you control$/.test(own) && e.target && e.target.object && e.target.object.controller === 'you' && list.some(x => x !== e && x.op === 'set_pt')) { put(e, { form: 'pick_targets', kind: 'planeswalker', whose: 'you', _t: (a.text || '').length }); continue; }
    // T326 day A (Illithid Harvester): "turn any number of target tapped nontoken creatures face down. They're 2/2 Horror creatures."
    // filed as a change_type and a set_pt: the targets turned face down (701.40) as the effect says they are (708.2a), the set_pt
    // its second half (form 'part')
    if (e.op === 'change_type' && /^turn any number of target tapped nontoken creatures face down$/.test(own) && /\. they'?re 2\/2 horror creatures\.?$/.test(lc(a.text || '').trim())) {
      const rd = put(e, { form: 'face_down_targets', tapped: true, nontoken: true, as: { pt: '2/2', subs: ['horror'], artifact: false }, _t: (a.text || '').length });
      for (const x of list) if (x !== e && x.op === 'set_pt' && /^they'?re 2\/2 horror creatures\.?$/.test(lc(x.text || '').trim())) put(x, { form: 'part', of: e, _t: (a.text || '').length });
      continue;
    }
    // a card that is something else off the battlefield or only on its controller's turn: another part's tail (filter.js keeps its play)
    { const at = lc(a.text || ''); const pk = /\bisn'?t on the battlefield, it'?s an? \d+\/\d+ [a-z]+ creature\b/.test(at) ? 'off_battlefield' : /^during your turn, as long as [^,]+ has one or more loyalty counters on (?:him|her|it|them), (?:he|she|it|they)'?(?:s|re) an? \d+\/\d+\b/.test(at.trim()) ? 'turn_creature' : null;
      // (e2: Kaito's "during your turn, … loyalty counters …, he's a 3/4 Ninja creature": filter.js yourTurnCreature makes it a
      //  creature, its P/T Game#chars, its subtype filter.js subtypes; read when that reader finds it on the card)
      if (pk === 'turn_creature' && def && require('../filter').yourTurnCreature(def)) { put(e, { form: 'by', by: 'your_turn_creature', _t: (a.text || '').length });
        // ("… and has hexproof": the keyword the data filed beside it holds under the same "during your turn, as long as …")
        const cond = e.condition || (a.effects || []).map(x => x && x.condition).find(Boolean);
        if (cond) for (const x of a.effects || []) if (x && x.op === 'grant_keyword' && !x.condition) x.condition = cond;
        continue; }
      // trip3 (Grist, the Hunger Tide): off the battlefield it is a creature of that subtype (filter.js offBfCreature) and that size
      // (cards.js basePower / baseToughness, hasPT false); the set_pt beside it is this sentence's
      if (pk === 'off_battlefield' && def && require('../filter').offBfCreature && require('../filter').offBfCreature(def) && /^as long as [^,.]+ isn'?t on the battlefield, it'?s an? \d+\/\d+ [a-z]+ creature in addition to its other types\.?$/.test(lc(a.text || '').trim())) {
        put(e, { form: 'by', by: 'off_bf_creature', _t: (a.text || '').length });
        for (const x of list) if (x !== e && x.op === 'set_pt') put(x, { form: 'by', by: 'off_bf_creature', _t: (a.text || '').length });
        continue; }
      if (pk) { put(e, { unread: (a.text || '').slice(0, 120), parked: pk, _t: (a.text || '').length }); continue; } }
    // T326 (Bronzehide Lion): "… It's an Aura enchantment with enchant creature you control and "<ability>," and it loses all other
    // abilities.": the reanimate's (read/reanimate.js creatureAura)
    if (require('./reanimate').CREATURE_AURA.test(lc(a.text || '').trim()) && (a.effects || []).some(x => { if (!x || x.op !== 'reanimate') return false; let r = null; try { r = require('./reanimate').read(x, a, def); } catch (_) {} return !!(r && r.creatureAura); })) { put(e, { form: 'by', by: 'reanimate', _t: (a.text || '').length }); continue; }
    // T326 (Old-Growth Troll): "… return it to the battlefield. It's an Aura enchantment with enchant Forest you control and …": the
    // reanimate's (read/reanimate.js landAura grants)
    if (/\breturn it to the battlefield\. it'?s an aura enchantment with enchant (?:forest|island|swamp|mountain|plains|land) you control and "enchanted (?:forest|island|swamp|mountain|plains|land) has '[^']+' and '[^']+'\.?'?"\.?$/.test(lc(a.text || '').trim()) && (a.effects || []).some(x => { if (!x || x.op !== 'reanimate') return false; let r = null; try { r = require('./reanimate').read(x, a, def); } catch (_) {} return !!(r && r.landAura && r.landAura.grants); })) { put(e, { form: 'by', by: 'reanimate', _t: (a.text || '').length }); continue; }
    // e2 (Fang, Roku's Companion): "… return this card to the battlefield under your control. He's a Spirit in addition to his other
    // types.": the returned card's added subtype is the reanimate's (read/reanimate.js addSub)
    if (/\breturn this card to the battlefield under your control\. (?:he|she)'?s an? [a-z]+ in addition to (?:his|her) other types\.?$/.test(lc(a.text || '').trim()) && (a.effects || []).some(x => x && x.op === 'reanimate')) { put(e, { form: 'by', by: 'reanimate', _t: (a.text || '').length }); continue; }
    // e2 (Grimoire of the Dead): "… onto the battlefield under your control. They're black Zombies in addition to their other colors and
    // types.": the returned cards' added colour and subtype are the reanimate's (read/reanimate.js addColour/addSub)
    if (/\.\s*they'?re (?:white|blue|black|red|green) [a-z]+s in addition to their other colou?rs and types\.?$/.test(lc(a.text || '').trim()) && (a.effects || []).some(x => { if (!x || x.op !== 'reanimate') return false; let r = null; try { r = require('./reanimate').read(x, a, def); } catch (_) {} return !!(r && r.addColour && r.addSub); })) { put(e, { form: 'by', by: 'reanimate', _t: (a.text || '').length }); continue; }
    // e2 (Displaced Dinosaurs): "As a historic permanent you control enters, it becomes a 7/7 Dinosaur creature in addition to its
    // other types": a replacement on the entering permanent (Game#move enteringBecomes, module enteringBecomes below)
    if (enteringBecomes(a.text)) { put(e, { form: 'by', by: 'entering_becomes', _t: (a.text || '').length }); continue; }
    // T326 (Diligent Farmhand: "If this card is in a graveyard, effects from spells named Muscle Burst count it as a card named
    // Muscle Burst."): no change of its own; filter.js quantity (count 'named') counts it in a graveyard for that spell's count
    if (/^if this card is in a graveyard, effects from spells named ([a-z' ,-]+) count it as a card named \1\.?$/.test(lc(a.text || '').trim())) { put(e, { form: 'by', by: 'counts_as_name', _t: (a.text || '').length }); continue; }
    // three sentences with a form of their own
    { const T0 = (a.text || '').length, sib0 = []; walk(a.effects, x => sib0.push(x)); let m0;
      // e3 (Illusionary Terrain): "Basic lands of the first chosen type are the second chosen type.": each basic land that has the first
      // type its source chose (layers.js scope chosenFirst, src.chosenLandTypes) takes the second as its only land type (305.7)
      if (/^basic lands of the first chosen type are the second chosen type\.?$/.test(lc(a.text || '').trim()) && a.kind === 'static') { put(e, { form: 'shape', scope: { k: 'each', filter: { types: ['land'], text: 'basic' }, whose: 'any', other: false, chosenFirst: true }, dur: { k: 'static' }, sp: { subs: { set: ['$land'], kind: 'land' }, chosenL: 'src', landSet: true, harm: true, quoted: null }, _t: T0 }); continue; }
      // Animate Dead: the return and the attach beside it are that change
      if (/^it loses "enchant creature card in a graveyard" and gains "enchant creature put onto the battlefield with (?:this aura|~)\.?"$/.test(own) && sib0.some(x => x.op === 'reanimate')) { put(e, { form: 'by', by: 'aura_swap', _t: T0 }); continue; }
      // Necromancy: "it becomes an Aura with "enchant creature put onto the battlefield with <this card>."" beside the return and
      // an "attach this enchantment to it": the attach (read/attach.js asAura) is that change
      if (/^it becomes an aura with "enchant creature put onto the battlefield with [^"]+\.?"$/.test(own) && sib0.some(x => x.op === 'reanimate') && sib0.some(x => x.op === 'attach' && /^attach this enchantment to it\b/i.test(String(x.text || '').trim()))) { put(e, { form: 'by', by: 'aura_swap', _t: T0 }); continue; }
      // T326 (Last Voyage of the _____): "then it becomes an Aura with enchant creature. Return a creature card … and attach this Aura to
      // it": the attach (read/attach.js asAura, "this Aura") is that change; with nothing to attach to, effects.js attach's 704.5m
      if (/^(?:then )?it becomes an aura with enchant creature$/.test(own) && sib0.some(x => x.op === 'reanimate') && sib0.some(x => x.op === 'attach' && /^attach this aura to it\b/i.test(String(x.text || '').trim()))) { put(e, { form: 'by', by: 'aura_swap', _t: T0 }); continue; }
      // c5c34c (Rageform): "When this enchantment enters, it becomes an Aura with enchant creature. Manifest the top card of your library
      // and attach this enchantment to it.": the manifest beside it, and the attach (read/attach.js asAura; effects.js attach makes it an
      // Aura with enchant creature, as Cloudform's) is that change
      if (/^it becomes an aura with enchant creature$/.test(own) && a.kind === 'triggered' && sib0.some(x => x.op === 'play_from_zone' && /^manifest the top card of your library$/i.test(String(x.text || '').trim())) && sib0.some(x => x.op === 'attach' && /^attach this enchantment to it\.?$/i.test(String(x.text || '').trim()))) { put(e, { form: 'by', by: 'aura_swap', _t: T0 }); continue; }
      // T216: amass's "It's also an Orc" / "The amassed Army becomes an Orc if it isn't one" filed as its own change_type after the
      // amass's create / counters (Corsairs of Umbar, Sauron): the amass keyword action does it (701.47a, effects.js runList)
      // (T326 batch 13, Gríma Wormtongue: the amass inside a branch, "If the sacrificed creature was legendary, amass Orcs 2")
      { const bs = (e.becomes && e.becomes.sub) || [], ts = (e.target && e.target.object && e.target.object.sub) || [], RK = require('./keyword');
        if (bs.length === 1 && e.becomes.in_addition && ts.some(x => /^army$/i.test(x)) && (() => { const all = []; walk(a.effects, x => all.push(x)); return all; })().some(x => x !== e && (x.op === 'create_token' || x.op === 'branch' || x.op === 'put_counter') && (RK.amassOf(x, a) || {}).sub === String(bs[0]).toLowerCase())) { put(e, { form: 'by', by: 'amass', _t: T0 }); continue; } }
      // New Blood: one creature type of the creature just taken is replaced on its type line (612)
      if ((m0 = /^change the text of (?:that creature|it) by replacing all instances of one creature type with ([a-z]+)$/.exec(own))) { put(e, { form: 'text_change', to: m0[1], _t: T0 }); continue; }
      // Moonbow Illusionist: the basic land type chosen as the ability resolves (the `choose` effect beside it), 305.7
      if (/^target land becomes the basic land type of your choice until end of turn$/.test(own || lc(a.text).replace(/^[^:]*: /, '').replace(/[.]+$/, '')) && sib0.some(x => x.op === 'choose' && x.choice === 'basic_land_type') && e.target && e.target.object) {
        put(e, { form: 'shape', scope: { k: 'target', filter: e.target.object, n: 1, upTo: false, other: false }, dur: { k: 'eot' }, sp: { subs: { set: ['$chosen'], kind: 'land' }, landSet: true, chosenLand: true, harm: true }, _t: T0 }); continue; } }
    // P23b: the data's spelled-out crew ability ("Crew 3": Game#crew, never activated as itself, read/activated.js elsewhere
    // 'crew') and a station striation's "it's an artifact creature at N+" (k7d.js: Game#isCreature reads def.stationCreatureAt)
    { const at = String(a.text || '').trim(), bt = (e.becomes && e.becomes.types) || [];
      if (/^crew \d+(?:\.?\s*activate only once each turn\.?)?$/i.test(at) && def && def.keywords && def.keywords.has('crew')) { put(e, { form: 'by', by: 'crew', _t: (a.text || '').length }); continue; }
      // T326: a Vehicle that becomes a creature some other way: "<cost>: This Vehicle becomes an artifact creature [until end of turn]."
      // (Spire Mechcycle's exhaust: for good; Tangle Tumbler: this turn, as crew does), "During turns other than yours, this Vehicle
      // is an artifact creature." (Midnight Mangler): Game#isCreature (obj.vehCreature / crewedKey; def statics 'veh_off_turn')
      if (def && (def.isVehicle || (def.subtypes || []).includes('Vehicle'))) {
        const vm = /^(?:[^:]+: )?this vehicle becomes an artifact creature( until end of turn)?(?:\.\s|\.?$)/i.exec(at.trim());
        if (vm && a.kind === 'activated' && (!own || /^this vehicle becomes an artifact creature( until end of turn)?$/.test(own))) { put(e, { form: 'by', by: 'veh_creature', eot: !!vm[1], _t: (a.text || '').length }); continue; }
        // e2 (Mobilizer Mech): "… up to one other target Vehicle you control becomes an artifact creature until end of turn" (as crewed)
        if (/^(?:[^,:]+[,:] )?up to one other target vehicle you control becomes an artifact creature until end of turn\.?$/i.test(at.trim()) && e.target && e.target.object) { put(e, { form: 'veh_target', _t: (a.text || '').length }); continue; }
        if (/^during turns other than yours, this vehicle is an artifact creature\.?$/i.test(at.trim()) && a.kind === 'static') { put(e, { form: 'by', by: 'veh_off_turn', condRead: true, _t: (a.text || '').length }); continue; } }
      if ((/^\d+\+ \|/.test(at) || /^station$/i.test(at)) && !own && def && def.keywords && def.keywords.has('station') && bt.includes('creature') && e.becomes.in_addition)   // T22: or filed under the bare keyword line (the reminder's "It's an artifact creature at N+")
      { put(e, { form: 'by', by: 'station', _t: (a.text || '').length }); continue; } }
    // b25 (The Mind Stone, The Soul Stone): "Harness <this>. (Once harnessed, its ∞ ability is active.)": a status of the permanent
    // (effects.js shapeBy 'harness'; filter.js its ∞ condition)
    if (a.kind === 'activated' && /^harness (?:~|this [a-z]+|the [a-z' -]+?)\b/.test(own)) { put(e, { form: 'by', by: 'harness', _t: (a.text || '').length }); continue; }
    // mix16 (Kolodin, Triumph Caster): "Whenever a Mount you control enters, it becomes saddled until end of turn." (702.171b: the
    // entering Mount, effects.js shapeBy 'saddle_it')
    if (a.kind === 'triggered' && /^it becomes saddled until end of turn$/.test(own) && a.trigger && /^(?:etb|enters|enter_battlefield|attack)/.test(String(a.trigger.event || ''))) { put(e, { form: 'by', by: 'saddle_it', _t: (a.text || '').length }); continue; }
    const by = BY.find(([re]) => re.test(own));
    const byWhole = BY.find(([re]) => re.test(lc(a.text)));
    // (house replay 24 Dec, Unnatural Moonrise: "It becomes night": which one, effects.js shapeBy sets it)
    if (by && !/\b(becomes? an?|is an?|are) [a-z0-9/ ]*\b(creature|artifact|land|enchantment)\b/.test(own)) { const dn = by[1] === 'daynight' ? /\bit becomes (day|night)\b/.exec(own) : null; put(e, Object.assign({ form: 'by', by: by[1], _t: (a.text || '').length }, dn ? { day: dn[1] === 'day' } : {})); continue; }
    // the sentence this effect is: the one holding its own words, else the first one not yet read that reads as a shape
    const T = (a.text || '').length, sibs = []; walk(a.effects, x => sibs.push(x));
    const ownS = /^(it|they|that)('s|'re| is| are) still\b/.test(own) ? '' : own;
    const order = [];
    if (ownS) { const key = ownS.replace(/\s+/g, ' ').slice(0, 40); sents.forEach((s, i) => { if (lc(s).replace(/\s+/g, ' ').includes(key)) order.push(i); }); }
    sents.forEach((s, i) => { if (!order.includes(i) && (VERB.test(lc(s)) || /^(?:it|they)'(?:s|re) (?:an? )?[a-z]+s? in addition to (?:its|their) other\b/i.test(s)) && !/^(it|they|that)('s|'re| is| are) still\b/i.test(s)) order.push(i); });   // T22: "It's a Phyrexian in addition to its other types" (no verb word)
    // "The same is true for creature spells you control and creature cards you own that aren't on the battlefield": the cards
    // elsewhere, said of the change the sentence before makes. Read where that change is "every creature type" (the field
    // rdOffCreatures; filter.js gives those cards the types); any other is not read.
    // T22: the "same is true" sentence as an ability of its own (Arcane Adaptation): the static change of the ability before it
    // T22: Encroaching Mycosynth: "The same is true for permanent spells you control and nonland permanent cards you own that aren't on the battlefield."
    if (sents.length === 1 && /^the same is true for permanent spells you control and nonland permanent cards you own that aren't on the battlefield\.?$/i.test(sents[0].trim()) && def) {
      const prevs = []; for (const rec of def.statics || []) { if (rec.a === a) break; walk((rec.a && rec.a.effects) || [], x => { if (OPS.has(x.op) && x.rd && x.rd.form === 'shape') prevs.push(x); }); }
      const first = prevs[prevs.length - 1], sp = first && first.rd.sp;
      if (first && first.rd.dur.k === 'static' && first.rd.scope.k === 'each' && first.rd.scope.whose === 'you' && JSON.stringify((sp.types || {}).add) === '["artifact"]' && !sp.subs) { sp.offBfTypes = { types: ['artifact'], of: 'nonland' }; put(e, { form: 'part', of: first, _t: T }); continue; }
    }
    // T326 batch 13 (Ashes of the Fallen): "Each creature card in your graveyard has the chosen creature type in addition to its
    // other types.": the type chosen as it entered, on those cards (def.rdGyChosen; filter.js extraSubs)
    if (sents.length === 1 && /^each creature card in your graveyard has the chosen creature type in addition to its other types\.?$/i.test(sents[0].trim()) && def) {
      Object.defineProperty(def, 'rdGyChosen', { value: true, enumerable: false, writable: true, configurable: true }); put(e, { form: 'gy_chosen', _t: T }); continue; }
    if (sents.length === 1 && /^the same is true for creature spells you control and creature cards you own that aren't on the battlefield\.?$/i.test(sents[0].trim()) && def && !sibs.some(x => x !== e && x.rd && x.rd.form === 'shape')) {
      const prevs = []; for (const rec of def.statics || []) { if (rec.a === a) break; walk((rec.a && rec.a.effects) || [], x => { if (OPS.has(x.op) && x.rd && x.rd.form === 'shape') prevs.push(x); }); }
      const first = prevs[prevs.length - 1], sp = first && first.rd.sp, okScope = first && first.rd.dur.k === 'static' && first.rd.scope.k === 'each' && first.rd.scope.whose === 'you' && JSON.stringify((first.rd.scope.filter || {}).types) === '["creature"]';
      if (okScope && sp.everyCreature) { sp.offBfCreatures = true; put(e, { form: 'part', of: first, _t: T }); continue; }
      if (okScope && sp.subs && (sp.subs.add || []).length === 1 && sp.subs.add[0] === '$type' && !sp.types) { sp.offBfChosen = true; put(e, { form: 'part', of: first, _t: T }); continue; }
      if (okScope && JSON.stringify((sp.types || {}).add) === '["artifact"]' && !sp.subs) { sp.offBfTypes = { types: ['artifact'], of: 'creature' }; put(e, { form: 'part', of: first, _t: T }); continue; }
    }
    // trip3 (Psychic Paper): "Equipped creature has ward {1}, it can't be blocked, and its name and creature type are the last chosen
    // name and creature type." with "As this Equipment becomes attached to a creature, choose a creature card name and a creature type"
    // (Game#attachCheck: obj.chosenName, obj.chosenType): its host's name and creature types become those (layers.js '$name', '$type')
    if (e.op === 'change_type' && a.kind === 'static' && /^its name and creature type are the last chosen name and creature type$/.test(lc(e.text || '').trim()) && /^equipped creature has [^.]*, and its name and creature type are the last chosen name and creature type\.?$/.test(lc(a.text).trim()) && def && ((def.replacements || []).some(r => r && r.a && /^as (?:this equipment|~) becomes attached to a creature, choose a creature card name and a creature type\.?$/i.test(String(r.a.text || '').trim())) || (def.abilities || []).some(b => b && b.kind === 'replacement' && /^as (?:this equipment|~) becomes attached to a creature, choose a creature card name and a creature type\.?$/i.test(String(b.text || '').trim())))) {
      put(e, { form: 'shape', scope: { k: 'host' }, dur: { k: 'static' }, sp: { named: '$name', subs: { set: ['$type'], kind: 'creature' }, chosen: 'src', harm: false, quoted: null }, _t: T }); continue;
    }
    // t326 (Spy Kit): "Equipped creature gets +1/+1 and has all names of nonlegendary creature cards in addition to its name." (201.2b,
    // 201.3): its host keeps its own name and matches any nonlegendary creature card's name too (layers.js sp.allNames, filter.js named)
    if (e.op === 'change_type' && a.kind === 'static' && /^has all names of nonlegendary creature cards in addition to its name$/.test(lc(e.text || '').trim()) && /^equipped creature gets \+\d+\/\+\d+ and has all names of nonlegendary creature cards in addition to its name\.?$/.test(lc(a.text).trim())) {
      put(e, { form: 'shape', scope: { k: 'host' }, dur: { k: 'static' }, sp: { allNames: true, harm: false, quoted: null }, _t: T }); continue;
    }
    // c5c34c (Rukarumel, Biologist): "Slivers you control and nontoken creatures you control are the chosen type in addition to their other
    // creature types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.": the
    // Arcane Adaptation change (the chosen type, offBfChosen), its scope either of two groups (layers.js scope.either)
    if (e.op === 'change_type' && a.kind === 'static' && /^slivers you control and nontoken creatures you control are the chosen type in addition to their other creature types\. the same is true for creature spells you control and creature cards you own that aren't on the battlefield\.?$/.test(lc(a.text).trim())) {
      const r = readClause('creatures you control are the chosen type in addition to their other creature types', [], e, Object.assign({}, a, { applies_to: { types: ['creature'], controller: 'you', all: true } }), def, lc(a.text));
      if (r && r.sp && r.sp.subs && (r.sp.subs.add || [])[0] === '$type' && r.scope && r.scope.k === 'each') {
        put(e, { form: 'shape', scope: { k: 'each', filter: { types: ['creature'] }, whose: 'you', other: false, either: [{ sub: 'sliver' }, { nontoken: true }] }, dur: { k: 'static' }, sp: Object.assign({}, r.sp, { offBfChosen: true }), _t: T });
        continue;
      }
    }
    // ea806f (Leyline of Transformation, Conspiracy): both sentences filed as this one effect, with no shape beside it: "Creatures you
    // control are the chosen type[ in addition to their other types]. The same is true for creature spells you control and creature
    // cards you own that aren't on the battlefield." with a creature type chosen as it entered: the whole static, added (offBfChosen)
    // or replacing the creature types (offBfChosenSet: filter.js subsOf)
    if (def && (a.effects || []).filter(x => x && OPS.has(x.op)).length === 1 && /^creatures you control are the chosen type( in addition to their other types)?\. the same is true for creature spells you control and creature cards you own that aren't on the battlefield\.?$/.test(lc(a.text).trim().replace(/\s+/g, ' ')) && require('./choose').enterChoices(def).some(c => c && c.kind === 'creature_type')) {
        const add = / in addition to their other types\./.test(lc(a.text));
        put(e, { form: 'shape', scope: { k: 'each', filter: { types: ['creature'], controller: 'you', all: null }, whose: 'you', other: false }, dur: { k: 'static' }, sp: Object.assign({ subs: add ? { add: ['$type'], kind: 'creature' } : { set: ['$type'], kind: 'creature' }, chosen: 'src', harm: false, quoted: null }, add ? { offBfChosen: true } : { offBfChosenSet: true }), _t: T }); continue;
    }
    // e3 (Ghostly Flame): "Black and/or red permanents and spells are colorless sources of damage.": not their colour, only the
    // colour of the damage they deal (prevent.js dmgColoursOf: protection and "a red source" shields see none)
    { const cm = /^((?:white|blue|black|red|green)(?: and\/or (?:white|blue|black|red|green))*) permanents and spells are colou?rless sources of damage\.?$/.exec(lc(a.text).trim().replace(/\s+/g, ' '));
      if (cm && (a.effects || []).filter(x => x && OPS.has(x.op)).length === 1) { put(e, { form: 'dmg_colourless', colours: cm[1].split(' and/or ').map(w => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[w]), by: 'prevent', _t: T }); continue; } }
    // T326 (Mycosynth Lattice, Painter's Servant): "All cards that aren't on the battlefield, spells, and permanents are colorless." /
    // "… are the chosen color in addition to their other colors.": every player's permanents (a static shape, layers.js; the chosen
    // colour of the source, chosenCols) and every card and spell elsewhere (sp.offBfColors all: filter.js colsOf)
    { const cm = /^all cards that aren't on the battlefield, spells, and permanents are (colou?rless|the chosen colou?r in addition to their other colou?rs)\.?$/.exec(lc(a.text).trim().replace(/\s+/g, ' '));
      if (cm && def && (a.effects || []).filter(x => x && OPS.has(x.op)).length === 1) { const c = /^colou?rless$/.test(cm[1]) ? { set: [] } : { add: ['$color'] };
        put(e, { form: 'shape', scope: { k: 'each', filter: { types: ['permanent'], controller: 'any', all: null }, whose: 'any', other: false }, dur: { k: 'static' }, sp: Object.assign({ colors: c, harm: false, offBfColors: Object.assign({ of: 'any', all: true }, c) }, c.add ? { chosenC: 'src' } : {}), _t: T }); continue; } }
    // T326 (Celestial Dawn): "Nonland permanents you control are white. The same is true for spells you control and nonland cards you
    // own that aren't on the battlefield.": the colour on the battlefield (a static shape, layers.js) and on those cards elsewhere
    // (sp.offBfColors -> def.rdOffColors: filter.js colsOf)
    { const cm = /^nonland permanents you control are (white|blue|black|red|green)\. the same is true for spells you control and nonland cards you own that aren't on the battlefield\.?$/.exec(lc(a.text).trim().replace(/\s+/g, ' '));
      if (cm && def && (a.effects || []).filter(x => x && OPS.has(x.op)).length === 1) { const c = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cm[1]];
        put(e, { form: 'shape', scope: { k: 'each', filter: { nonland: true, controller: 'you', all: null }, whose: 'you', other: false }, dur: { k: 'static' }, sp: { colors: { set: [c] }, harm: false, offBfColors: { set: [c], of: 'nonland' } }, _t: T }); continue; } }
    if (e.target && e.target.object && /aren't on the battlefield/.test(lc(e.target.object.text || '')) && !ownS) {
      const first = sibs.find(x => x !== e && x.rd && x.rd.form === 'shape');
      const same = sents.some(s => /^the same is true for creature spells you control and creature cards you own that aren't on the battlefield\.?$/.test(lc(s).trim()));
      if (first && same && first.rd.sp.everyCreature && first.rd.dur.k === 'static' && first.rd.scope.k === 'each' && first.rd.scope.whose === 'you') { first.rd.sp.offBfCreatures = true; put(e, { form: 'part', of: first, _t: T }); }
      // T22: "Creatures you control are the chosen type in addition to their other types. The same is true for …" (Arcane
      // Adaptation): the chosen creature type for those cards too (filter.js extraSubs, rdOffChosen)
      else if (first && same && JSON.stringify((first.rd.sp.types || {}).add) === '["artifact"]' && !first.rd.sp.subs && first.rd.dur.k === 'static' && first.rd.scope.k === 'each' && first.rd.scope.whose === 'you') { first.rd.sp.offBfTypes = { types: ['artifact'], of: 'creature' }; put(e, { form: 'part', of: first, _t: T }); }   // T22 (Biotransference)
      else if (first && same && first.rd.sp.subs && (first.rd.sp.subs.add || []).length === 1 && first.rd.sp.subs.add[0] === '$type' && first.rd.dur.k === 'static' && first.rd.scope.k === 'each' && first.rd.scope.whose === 'you' && JSON.stringify((first.rd.scope.filter || {}).types) === '["creature"]') { first.rd.sp.offBfChosen = true; put(e, { form: 'part', of: first, _t: T }); }
      else put(e, { unread: 'cards that are not on the battlefield: ' + String(e.target.object.text).slice(0, 90), _t: T });
      continue;
    }
    let done = false, firstWords = null;
    // a size effect listed after the change it follows is the later sentence that gives a size, when no effect has read it yet
    // ("Target artifact becomes an artifact creature. If it isn't a Vehicle, it has base power and toughness 4/4.")
    if (e.op === 'set_pt') { const own1 = i => !used.has(i) && /\bbase power and toughness\b/.test(lc(sents[i])); if (order.some(i => used.has(i)) && order.some(own1)) order.sort((x, y) => (own1(y) ? 1 : 0) - (own1(x) ? 1 : 0)); }
    for (const idx of order) {
      let c = sents[idx];
      // "If it isn't a Vehicle, it has …": only a permanent that is not one gets the change (checked as it resolves)
      const unl = /^if (?:it|the token) isn't an? ([a-z]+), /i.exec(c); if (unl) c = c.slice(unl[0].length);   // (T181: 'the token' just created, Ultron)
      // T326 (Tune Up: "If it's a Vehicle, it becomes an artifact creature."): the data's branch holds "If it's a Vehicle" (read/branch.js
      // card_type sub); the change is the rest
      // T326 (Olivia, Mobilized for War: "If you do, put a +1/+1 counter on that creature, it gains haste until end of turn, and
      // it becomes a Vampire in addition to its other types."): a wordless change filed beside the other steps of that sentence
      // is its last clause; the steps before it are their own effects (siblings with those ops)
      { const tl = !e.text && /^if you do, [^.]*?, and (it becomes [^.,]+ in addition to its other (?:creature )?types)\.?$/i.exec(c);
        if (tl && sibs.some(x => x !== e && x.op === 'put_counter') && sibs.some(x => x !== e && x.op === 'grant_keyword')) c = tl[1]; }
      // trip3 (Coward): "Target creature can't block this turn and becomes a Coward in addition to its other types until end of turn": the
      // can't-block half is the restriction beside it (the same words); the change is the rest, on the same target
      let oneAim = false;   // (the one target of the sentence: the restriction's, ctx.aimed)
      { const cb = /^target creature can'?t block this turn and (becomes an? [a-z]+ in addition to its other types until end of turn)\.?$/i.exec(c);
        if (cb && sibs.some(x => x !== e && x.op === 'restriction' && (!x.text || lc(x.text) === lc(c)))) { c = 'Target creature ' + cb[1]; oneAim = true; } }
      { const isA = /^if it'?s an? ([a-z]+), (?=it )/i.exec(c); if (isA && e.condition == null && sibs.some(x => x.op === 'branch' && x.condition && lc(x.condition.text).trim() === lc(isA[0]).replace(/, $/, '').trim() && (x.sub || []).includes(e))) c = c.slice(isA[0].length); }
      if (sents[idx + 1] && /^(it|that|they)('s|'re| is| are) still\b/i.test(sents[idx + 1])) c = c.replace(/[.]+$/, '') + ', ' + sents[idx + 1];
      if (used.has(idx)) { const first = used.get(idx); if (first.rd && first.rd.form === 'shape') { put(e, Object.assign({ form: 'part', of: first, _t: T }, first.rd.condRead && e.condition && first.condition && lc(e.condition.text) === lc(first.condition.text) ? { condRead: true } : {})); done = true; break; } continue; }
      const offBf = /\s+and land cards you own that aren'?t on the battlefield\b/i.exec(c); if (offBf) c = c.replace(offBf[0], '');
      // T22: "Enchanted permanent is a Vehicle artifact with crew 5 and it loses all other card types" (Swift Reconfiguration): the
      // crew is the grant_keyword effect beside it (the same words); the type change is this one
      { const cm = /\s+with crew (\d+)(?= and\b|[.,]|$)/i.exec(c); if (cm && sibs.some(x => x.op === 'grant_keyword' && lc(x.keyword) === 'crew' && String(x.keyword_param != null ? x.keyword_param : (x.rd && x.rd.n)) === cm[1])) c = c.replace(cm[0], ''); }
      // "… has base power and toughness 7/7 and can't be blocked by creatures with power 2 or less" (Wrecking Ball Arm): the
      // half that the card data holds as a restriction of its own, with those very words, is that effect's to read
      for (const x of sibs) { if (x === e || x.op !== 'restriction' || !x.text) continue; const t = lc(x.text).replace(/[.]+$/, '').trim(), i = t.length > 8 ? lc(c).indexOf(t) : -1; if (i > 0 && /(?:,? and|,)\s*$/.test(c.slice(0, i))) c = (c.slice(0, i).replace(/(?:,? and|,)\s*$/, '') + c.slice(i + t.length)).trim(); }
      // (T326: "each equal to the number of cards exiled this way": what the step before it did, Trench Gorger, read/amount.js step)
      // an odd word in what the sentence DOES is not ours; in whom it is about (the filter, the card data's) or in "where X is …" it is
      // (e3, The Blackstaff of Waterdeep: "… for as long as <source> remains tapped" is the duration (durOf while_tapped), not an odd word)
      // (e3, Hedge Whisperer: also with the next sentence "It's still a land." joined after it)
      { const lcC = lc(c).replace(/q\d+/g, ' ').replace(a && a.kind === 'triggered' ? /^when(?:ever)? [^,]+, (?=target |each |all |it |~ |this )/ : /^\u0000/, '').replace(/^[a-z' ]{3,30} — /, '').replace(e.condition ? /^as long as [^,]+, / : /^\u0000/, '').replace(/, where x is [^.]+/, ' ').replace(/power and (?:base )?toughness each equal to (?:its|that spell's) mana value/, 'power and toughness each equal to that').replace(/power and (?:base )?toughness each equal to the number of cards (?:exiled|milled|revealed|discarded) this way/, 'power and toughness each equal to that').replace(/ named [^,.]+\.?$/, ' ').replace(/ for as long as (?:~|this [a-z]+|[a-z][a-z' ,-]*?) remains tapped(?:\.?$|(?=, it's still an? [a-z]+\.?$))/, ' '), vm = / (?:becomes?|is|are|has|have|loses?|gains?)\b/.exec(lcC.replace(/ that (?:isn't|aren't|is not|are not) an? [a-z]+/, ''));
        const pred = vm && /\b(target|each|all|creatures|lands|permanents|artifacts)\b/.test(lcC.slice(0, vm.index)) ? lcC.slice(lcC.indexOf(vm[0])) : lcC;
        // (T326: "becomes a legendary 0/0 Elemental creature with haste named Vitu-Ghazi" (Awakening of Vitu-Ghazi): the name a
        // creature it becomes has, which readClause reads (sp.named; layers.js names it))
        const predN = /\bbecomes? an? [a-z0-9/ ]*\bcreature\b[^.]*? named [a-z][a-z' -]*(?=[,.]|$)/.test(pred) ? pred.replace(/ named [a-z][a-z' -]*(?=[,.]|$)/, '') : pred;
        if (ODD.test(a && a.trigger && (a.trigger.event === 'state_trigger' || /^if this permanent is an enchantment$/i.test(String((a.trigger.condition && a.trigger.condition.text) || '').trim())) ? predN.replace(/^when(?:ever)? [^,]+, if this permanent is an enchantment, (?=it becomes )/, '') : predN)) { firstWords = firstWords || c; continue; } }   // (t326 Veiled Crocodile: a state head's words are not the change's; c5c34c Veiled Sentry: a cast trigger's with that intervening if)
      let r = null;
      try { r = readClause(c, quotes, pickData(e, list), a, def, sents.length === 1 ? a.text : (/^until /i.test(sents[idx]) ? sents[idx] : "")); } catch (err) { if (process.env.RD_DEBUG) console.error(err); r = null; }
      if (!r) { firstWords = firstWords || c; continue; }
      if (oneAim) r.scope = { k: 'it' };
      /* c5c34c (Veiled Sentry): "When an opponent casts a spell, if this permanent is an enchantment, it becomes …": "it" is this permanent,
         not the spell the trigger names */
      if (r.scope && r.scope.k === 'it' && a && a.trigger && a.trigger.event === 'cast_spell' && /^if this permanent is an enchantment$/i.test(String((a.trigger.condition && a.trigger.condition.text) || '').trim())) r.scope = { k: 'self' };
      used.set(idx, e);
      // T190: a quoted characteristic-defining P/T ("becomes a creature with haste and "This creature's power and toughness are
      // each equal to the number of lands you control."", Druid Class): the size of what it becomes (layers.js counts it as it
      // applies; 604.3 / 613.4a); the grant_ability effect the data files beside it for those words is this change's
      if (r.sp.quoted && !r.sp.pt && ((r.sp.types || {}).add || []).includes('creature')) for (const q of r.sp.quoted.slice()) {
        const qm = /^this creature's power and toughness are each equal to (the number of [a-z ]+?)\.?$/i.exec(String(q).trim()); if (!qm) continue;
        const gx = sibs.find(x => x.op === 'grant_ability' && lc(x.text || '').replace(/[.]+$/, '').trim() === lc(q).replace(/[.]+$/, '').trim());
        // (T326: Svogthos, the Restless Tomb: the data's one set_pt effect carries the quote's own amount, no grant_ability beside it)
        const own = !gx && e.op === 'set_pt' && e.n && e.n.kind === 'variable' && lc(e.n.formula || '').trim() === lc(qm[1]).trim();
        if (!gx && !own) continue;
        r.sp.pt = { p: { q: lc(qm[1]), cda: true }, t: { q: lc(qm[1]), cda: true } }; r.sp.quoted = r.sp.quoted.filter(x => x !== q); if (!r.sp.quoted.length) r.sp.quoted = null;
        if (gx) Object.defineProperty(gx, 'inShape', { value: true, enumerable: false, writable: true, configurable: true }); }
      if (r.sp.quoted && !sibs.some(x => x.op === 'grant_ability')) { put(e, { unread: 'gives an ability in quotes: ' + c.slice(0, 90), _t: T }); done = true; break; }   // grant_ability's (P24)
      // (T326 Goddric, Cloaked Reveler: "As long as …, ~ is a Dragon with …, flying, and "{R}: …"": the quoted ability, the
      // grant_ability beside this change, holds only while the change's condition does (Game#rules grantActivated, e.shapeCond))
      if (r.sp.quoted && e.condition && r.dur.k === 'static' && r.scope.k === 'self') for (const q of r.sp.quoted) { const gx = sibs.find(x => x.op === 'grant_ability' && !x.condition && lc(x.text || '').replace(/[.]+$/, '').trim() === lc(q).replace(/[.]+$/, '').trim()); if (gx) Object.defineProperty(gx, 'shapeCond', { value: e.condition, enumerable: false, writable: true, configurable: true }); }
      r.sp.quoted = null;
      // the keywords of "… creature with haste" are part of the change (its duration, its timestamp): the grant_keyword effects
      // the card data lists beside it for the same words are this effect's
      // "loses all abilities" filed beside it as a keyword grant with no keyword: this effect has it
      if (r.sp.loseAbilities) for (const x of sibs) if (x.op === 'grant_keyword' && !x.keyword) { Object.defineProperty(x, 'inShape', { value: true, enumerable: false, writable: true, configurable: true }); if (x.rd && x.rd.unread) { x.rd.unread = null; x.rd.form = 'read_elsewhere'; x.rd.where = 'layers.js'; } }
      if (r.sp.kws) for (const x of sibs) if (x.op === 'grant_keyword' && r.sp.kws.includes(lc(x.keyword))) Object.defineProperty(x, 'inShape', { value: true, enumerable: false, writable: true, configurable: true });
      // a keyword with a cost ("with ward {3}") is the grant_keyword effect's beside it, which gives it to the source until
      // end of turn: read only where that is what the sentence says (a manland); elsewhere it is not read
      if (r.sp.kwsOther) { const ok = (r.dur.k === 'eot' || (r.dur.k === 'perm' && r.sp.kwsOther.every(k => k === 'protection' || k === 'ward' /* e3e415 Dancing Sword */))) && r.scope.k === 'self' && r.sp.kwsOther.every(k => sibs.some(x => x.op === 'grant_keyword' && lc(x.keyword) === k && (r.dur.k === 'eot' ? x.duration === 'eot' : x.duration === 'permanent' || !x.duration))); if (!ok) { firstWords = firstWords || c; used.delete(idx); continue; } r.sp.kwsOther = null; }
      // "becomes that type / color": the choice the ability's own choose step made (a colour of mana added is not one)
      if (r.scope.filter && /aren'?t on the battlefield/i.test(String(r.scope.filter.text || '')) && (r.sp.chosen || r.sp.chosenC)) { firstWords = firstWords || c; used.delete(idx); continue; }   // the cards elsewhere too (Conspiracy, Arcane Adaptation): not read
      // "Vehicle creatures you control": a crewed Vehicle is a creature by Game#crew (crewedKey), not by a type change layers.js sees
      // (T326: not "target creature or Vehicle" (Suit Up): filter.js reads that "or" (RF3), a Vehicle that is no creature included)
      // (T326 Lifecraft Engine: "Vehicle creatures you control are the chosen creature type in addition to their other types": only a
      // creature type added, a static: filter.js matches 'creature' by Game#isCreature, a crewed one included, and crewing dirties the
      // game, so layers.js re-reads the group as it is crewed and as the crew ends)
      const crewOnlySubs = r.scope.k === 'each' && r.dur.k === 'static' && r.sp.subs && r.sp.subs.kind === 'creature' && (r.sp.subs.add || []).length && !r.sp.types && !r.sp.pt && !r.sp.loseAbilities && !r.sp.kws && !r.sp.colors;
      if (!crewOnlySubs && r.scope.filter && (r.scope.filter.sub || []).some(x => /^vehicle$/i.test(x)) && (r.scope.filter.types || []).includes('creature') && !/\b(?:creature|artifact)s? or vehicles?\b/i.test(String(r.scope.filter.text || ''))) { firstWords = firstWords || c; used.delete(idx); continue; }
      // (T326 Foraging Wickermaw: "{1}: Add one mana of any color. This creature becomes that color until end of turn.": in a mana
      // ability, the colour the one mana was made in; Game#pay / #tapForMana give it to the rider as ctx.chosenColor, manaColourOf)
      if ((r.sp.chosen === 'that' || r.sp.chosenC === 'that') && !sibs.some(x => x.op === 'choose') && !(r.sp.chosenC === 'that' && !r.sp.chosen && r.scope.k === 'self' && r.dur.k === 'eot' && manaColourOf(a))) { firstWords = firstWords || c; used.delete(idx); continue; }
      // P23c: "As long as enchanted permanent is a Vehicle, it's a creature …" (Siege Modification): in a static, the "it" of a
      // condition about the host is the host (the condition is the effect's own, evaluated by layers.js as it applies)
      if (r.dur.k === 'static' && r.scope.k === 'it' && e.condition && /^as long as (?:enchanted|equipped) (?:creature|permanent|artifact|land|vehicle) (?:is|has)\b(?! not)[^,]*, (?:it's|it is|it has)\b/i.test(c.trim())) r.scope = { k: 'host' };
      if (r.dur.k === 'static' && r.scope.k === 'it' && e.condition && /^as long as enchanted (?:artifact|permanent) isn'?t a creature, (?:it's|it is) an artifact creature\b/i.test(c.trim())) r.scope = { k: 'host' };   // c5c34c (Animate Artifact)
      // T326: "Enchanted creature gets +1/+1 and has flying …. It's a Dragon in addition to its other types." (Draconic Destiny): in
      // an Aura's / Equipment's static whose first sentence is about its host, the next sentence's "it" is that host
      if (r.dur.k === 'static' && r.scope.k === 'it' && !e.condition && idx > 0 && /^(?:it's|it is) /i.test(c.trim()) && /^(?:enchanted|equipped) creature (?:gets|has)\b/i.test(String(sents[0] || '').trim())
        && a.applies_to && /^(?:enchanted|equipped) creature$/i.test(String(a.applies_to.text || '').trim())) r.scope = { k: 'host' };
      // T254: "choose [up to one / any number of] target X …. <It / They / The chosen permanents> become …" with no step before it
      // in the record: the "it" is this effect's own target (115.1), never the source or the event's object. One target the
      // engine picks (n_targets, one chooser): read as that target; a choice it does not pick ("for each player, choose …",
      // "any number of"): not read (Kitesail Larcenist turned itself into a Treasure)
      if (r.scope.k === 'it' && r.dur.k !== 'static' && e.target && e.target.object && /\btarget\b/i.test(a.text || '')) {
        // (the first top-level step only: an effect nested in a reflexive / branch step has that step's words before it)
        if ((a.effects || []).indexOf(e) === 0) {
          if (!e.target.n_targets || e.target.who === 'each_player') { firstWords = firstWords || c; used.delete(idx); continue; }
          r.scope = { k: 'target', filter: e.target.object, n: e.target.n_targets, upTo: !!e.target.up_to, other: !!e.target.object.other };
        }
      }
      if (r.dur.k === 'static' && r.scope.k === 'it') { firstWords = firstWords || c; used.delete(idx); continue; }       // a static ability has no "it" from a step before
      // "Lands you control and land cards you own that aren't on the battlefield are Deserts": the cards elsewhere too
      if (offBf) { r.sp.offBfLands = true; if (r.scope.k === 'each') r.scope = Object.assign({}, r.scope, { filter: { types: ['land'], controller: 'you', all: null }, whose: 'you' }); }
      if (unl) { if (r.scope.k !== 'it' || r.dur.k === 'static') { firstWords = firstWords || sents[idx]; used.delete(idx); continue; } r.sp.unlessIs = lc(unl[1]); }
      // the effect's condition in the card data is these words: the reader has them (the handler's condition gate stands aside)
      // T181: the quoted mana ability the shape itself gives ('... loses all land types and abilities and has "{T}: Add {C}."',
      // Ultima: sp.mana), filed beside it as a grant_ability with those words: the shape's (layers.js), not a second grant
      if ((r.sp.mana || []).length) for (const x of sibs) if (x !== e && x.op === 'grant_ability' && !x.rdBy && new RegExp('^\\{t\\}: add ' + r.sp.mana.map(u => '\\{' + u.toLowerCase() + '\\}').join('') + '\\.?$').test(lc(x.text).trim())) { try { Object.defineProperty(x, 'rdBy', { value: 'change_type', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } }
      put(e, Object.assign({ form: 'shape', scope: r.scope, dur: r.dur, sp: r.sp, _t: T }, e.condition && (unl || r.dur.k === 'while_counter' || (r.dur.k === 'while_tapped' && /^for as long as .+ remains tapped$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, ''))) || (r.dur.k === 'until_cr_cast' && /^until a player casts a creature spell$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, ''))) || (r.dur.k === 'while_src' && /^for as long as (?:you control (?:this [a-z]+|~)|(?:this [a-z]+|~) remains on the battlefield)$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, '')))) ? { condRead: true } : {})); done = true; break;   // (e2: the condition is the duration, Welcome to . . .)
    }
    if (!done && byWhole) { put(e, { form: 'by', by: byWhole[1], _t: T }); continue; }
    if (!done) put(e, { unread: (firstWords || e.text || a.text || '').slice(0, 120), _t: T });
    continue;
    put(e, { form: 'shape', scope: r.scope, dur: r.dur, sp: r.sp, _t: (a.text || '').length });
  }
}
/**
 * P23b: a restriction "… loses all abilities" (the card data's kind loses_abilities) is a layer-6 change (613.1f), read as
 * the sentence it is: { scope, dur, sp: { loseAbilities } }, or { part: true } when a change_type / set_pt effect of the
 * same ability read that sentence with the loss (Humility). Null: not this reader's (an Aura's "enchanted creature loses all
 * abilities" stays Game#cast's; "loses flying" is the keyword loss, read/restriction.js lose_kw).
 */
function loseShape(e, a, def) {
  if (!e || e.op !== 'restriction' || e.restriction_kind !== 'loses_abilities' || !a) return null;
  const at = lc(a.text || '').trim();
  if (a.kind === 'static' && /^enchanted creature\b/.test(at)) return null;
  const { list: sents, quotes } = sentences(a.text || '');
  const own = lc(e.text || '').replace(/[.]+$/, '').trim().slice(0, 30);
  const s = sents.find(x => /\blos(?:e|es) all abilities\b/i.test(x) && (!own || lc(x).includes(own)))
    // (T326: "… have "{T}: Add one mana of any color" and lose all other abilities" (Toxicrene): the quoted mana is the shape's)
    || sents.find(x => /\b(?:have|has) q\d+ and los(?:e|es) all other abilities$/i.test(x.replace(/[.]+$/, '')) && (!own || lc(x).includes(own)));
  // T326: an Aura's "It has defender and loses all other abilities." (Spider-Man No More), "it" the enchanted creature its
  // sentence before names: the host loses its abilities; the keyword the sentence gives stays (brought with the loss, layers.js sp.kws)
  // T326 (Ray of Frost): "As long as enchanted creature is red, it loses all abilities." on an Aura: the host's loss, its condition the
  // effect's own (read/branch.js 'is' host; parse below keeps e.condition as the entry's cond, layers.js asks it)
  if (def && def.isAura && e.condition && /^as long as enchanted creature is (?:white|blue|black|red|green), it loses all abilities$/.test(at.replace(/[.]+$/, ''))) return { scope: { k: 'host' }, dur: { k: 'static' }, sp: { loseAbilities: true, kws: null, harm: true } };
  if (!s && def && def.isAura && /^enchanted creature\b/m.test(lc(def.text || ''))) {
    const m = /^it (?:has ([a-z]+) and )?loses all other abilities$/.exec(at.replace(/[.]+$/, ''));
    if (m && (!m[1] || KWS.includes(m[1]))) return { scope: { k: 'host' }, dur: { k: 'static' }, sp: { loseAbilities: true, kws: m[1] ? [m[1]] : null, harm: true } };
  }
  if (!s) return null;
  // T326 (Mercurial Transformation): "Until end of turn, target <permanent> loses all abilities and becomes your choice of a <A> or a
  // <B>": one shape, the loss and either description (sp.pickOf, chosen as it resolves: effects.js shapeOp, pilot.chooseShapePick);
  // the data's modal of the two descriptions is this reading's (rdBy)
  { const m = /^(until end of turn, target [a-z ]+? loses all abilities and becomes) your choice of (an? [a-z0-9 \/]+?) or (an? [a-z0-9 \/]+?)\.?$/.exec(lc(s).trim());
    const md = m && (a.effects || []).find(x => x && x.op === 'modal' && x.modes && (x.modes.options || []).length === 2);
    if (m && md) {
      let ra = null, rb = null;
      try { ra = readClause(m[1] + ' ' + m[2], quotes, Object.assign({}, e, { becomes: null }), a, def, m[1] + ' ' + m[2]); rb = readClause(m[1] + ' ' + m[3], quotes, Object.assign({}, e, { becomes: null }), a, def, m[1] + ' ' + m[3]); } catch (_) { ra = rb = null; }
      const ok = r => r && r.sp && r.sp.loseAbilities && r.scope && r.scope.k === 'target' && r.dur && r.dur.k === 'eot' && (r.sp.types || r.sp.subs) && r.sp.pt;
      if (ok(ra) && ok(rb)) {
        try { Object.defineProperty(md, 'rdBy', { value: 'change_type', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
        for (const o of md.modes.options) for (const x of [].concat(o)) if (x && OPS.has(x.op)) put(x, { form: 'by', by: 'choice_of', _t: (a.text || '').length });
        const desc = x => x.replace(/^an? /, '');
        const ptOf = (r, w) => { const q = /\bbase power and toughness (\d+)\/(\d+)$/.exec(w); return q ? Object.assign({}, r.sp, { pt: { p: +q[1], t: +q[2] } }) : null; };   // (each its own size: the data's first set_pt is not the second's)
        const sa = ptOf(ra, m[2]), sb = ptOf(rb, m[3]);
        if (sa && sb) return { scope: ra.scope, dur: ra.dur, sp: Object.assign({}, sa, { harm: true, pickOf: [Object.assign({}, sa, { label: desc(m[2]) }), Object.assign({}, sb, { label: desc(m[3]) })] }) };
      }
    } }
  readAbility(a, def);
  const sib = []; walk(a.effects, x => { if (x !== e && OPS.has(x.op) && x.rd && x.rd.form === 'shape' && x.rd.sp.loseAbilities) sib.push(x); });
  if (sib.length) return { part: true };
  let r = null;
  // tw a915 game 37 (Flourishing Grapple: "Target creature or planeswalker an opponent controls that's red or white loses all abilities until
  // end of turn"): the subject's "that's red or white" is the target's colour filter (the data's), never a colour it becomes
  const CW = '(?:white|blue|black|red|green)', ts = new RegExp('^(target [a-z ]+?) that\'?s ' + CW + '(?: or ' + CW + ')?( loses all abilities\\b)', 'i');
  const s1 = e.target && e.target.object && (e.target.object.colors || []).length && ts.test(s) ? s.replace(ts, '$1$2') : s;
  try { r = readClause(s1, quotes, Object.assign({}, e, { becomes: null }), a, def, sents.length === 1 ? a.text : (/^until /i.test(s1) ? s1 : '')); } catch (_) { r = null; }
  // T248: "… lose all abilities and have base power and toughness 1/1 until end of turn" (Vedalken Humiliator): the set_pt beside
  // it reads the same scope, duration and base P/T without the loss; this shape is the loss alone
  if (r && r.sp.loseAbilities && r.sp.pt && !r.sp.types && !r.sp.subs && !r.sp.colors) {
    const pt = []; walk(a.effects, x => { if (x !== e && x.op === 'set_pt' && x.rd && x.rd.form === 'shape' && !x.rd.sp.loseAbilities && JSON.stringify(x.rd.sp.pt) === JSON.stringify(r.sp.pt) && JSON.stringify(x.rd.scope) === JSON.stringify(r.scope) && JSON.stringify(x.rd.dur) === JSON.stringify(r.dur)) pt.push(x); });
    if (pt.length === 1) r = Object.assign({}, r, { sp: Object.assign({}, r.sp, { pt: null }) });
  }
  if (!r || !r.sp.loseAbilities || r.sp.types || r.sp.subs || r.sp.pt || r.sp.colors) return null;      // more than the loss: the change_type part's
  if (r.dur.k === 'static' && r.scope.k === 'it') return null;
  return { scope: r.scope, dur: r.dur, sp: { loseAbilities: true, mana: r.sp.mana || null, harm: true } };
}

/** The data of a sentence: the change_type effect's `becomes` names its subtypes even when the set_pt beside it is read first. */
function pickData(e, list) {
  if (e.op === 'change_type') return e;
  const sib = list.find(x => x.op === 'change_type' && x.becomes);
  return sib ? Object.assign({}, e, { becomes: sib.becomes, target: e.target || sib.target, condition: e.condition || sib.condition }) : e;
}

/** c5c34c (Burden of Proof): a static shape whose condition is "Otherwise" holds while the static's first condition does not (as
 *  Game#_statics' notCond does for the other static effects); null when it is not that. */
function otherwiseNot(c, a) {
  if (!c || !/^otherwise$/i.test(String(c.text || '').trim())) return null;
  const sib = ((a && a.effects) || []).map(x => x && x.condition).find(x => x && x !== c && !/^otherwise$/i.test(String(x.text || '').trim()));
  return sib ? { text: c.text, rd: { k: 'not', of: sib, _key: String(c.text) } } : null;
}
function parse(def) {
  for (const d of [def, def && def.backDef].filter(Boolean)) {
    for (const k of ['statics', 'triggers', 'activated', 'replacements', 'loyaltyAbilities', 'manaAbilities', 'gyAbilities', 'handAbilities', 'cmdAbilities']) for (const r of d[k] || []) if (r && r.a) readAbility(r.a, d);
    // what stands while this permanent is on the battlefield: its static shapes (layers.js collects them)
    const st = [];
    for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (OPS.has(e.op) && e.rd && e.rd.form === 'shape' && e.rd.dur.k === 'static') st.push({ rec, e, rd: e.rd, cond: otherwiseNot(e.condition, rec.a) || e.condition || ((rec.a.effects || []).map(x => x.condition).find(Boolean)) || null });
    // P23b: "Creatures lose all abilities" (Dress Down), "Enchanted permanent loses all abilities" (Stop Cold): the restriction's loss
    for (const rec of d.statics || []) for (const e of (rec.a && rec.a.effects) || []) { const ls = e && e.op === 'restriction' ? loseShape(e, rec.a, d) : null; if (ls && !ls.part && ls.dur.k === 'static') st.push({ rec, e, rd: Object.assign({ form: 'shape' }, ls), cond: e.condition || null }); }
    { const ol = st.filter(x => x.rd.sp.offBfLands && x.rd.sp.subs && x.rd.sp.subs.add).flatMap(x => x.rd.sp.subs.add); Object.defineProperty(d, 'rdOffLands', { value: ol.length ? ol : null, enumerable: false, writable: true, configurable: true }); }
    Object.defineProperty(d, 'rdOffCreatures', { value: st.some(x => x.rd.sp.offBfCreatures), enumerable: false, writable: true, configurable: true });
    { const ot = st.map(x => x.rd.sp.offBfTypes).filter(Boolean); Object.defineProperty(d, 'rdOffTypes', { value: ot.length ? ot : null, enumerable: false, writable: true, configurable: true }); }   // T22
    { const oc = st.map(x => x.rd.sp.offBfColors).filter(Boolean); if (oc.length) Object.defineProperty(d, 'rdOffColors', { value: oc, enumerable: false, writable: true, configurable: true }); }   // T326 (Celestial Dawn)
    Object.defineProperty(d, 'rdOffChosen', { value: st.some(x => x.rd.sp.offBfChosen), enumerable: false, writable: true, configurable: true });   // T22 (Arcane Adaptation)
    if (st.some(x => x.rd.sp.offBfChosenSet)) Object.defineProperty(d, 'rdOffChosenSet', { value: true, enumerable: false, writable: true, configurable: true });   // ea806f (Conspiracy)
    for (const x of d.rdShape || []) if (x.levelPT) st.push(x);   // a leveler's striation P/T boxes (k7e.js, read earlier by read/keyword.js)
    Object.defineProperty(d, 'rdShape', { value: st.length ? st : null, enumerable: false, writable: true, configurable: true });
  }
}
/** The reading of one effect, read on the spot when a card's ability was built at run time. */
/** A Licid's ability ("…: This creature loses this ability and becomes an Aura enchantment with enchant creature. Attach it to target
 *  creature. You may pay {G} to end this effect."): the cost to end it ("{G}"), else null. */
function licidEnd(a) {
  const m = a && /^(?:\{[^}]+\}(?:,? ?\{[^}]+\})*: )?this creature loses this ability and becomes an aura enchantment with enchant creature\. attach it to target creature\. you may pay ((?:\{[0-9wubrgc]\})+) to end this effect\.?$/.exec(lc(a.text || '').trim());
  return m ? m[1].toUpperCase() : null;
}
function read(e, a, def) {
  if (e.rd && (e.rd.form || e.rd.unread)) return e.rd;
  readAbility(a || { text: e.text || '', effects: [e], kind: 'activated' }, def);
  // a copy of the effect made as the ability ran (its target bound, its X set): read with the ability's words
  if (!(e.rd && (e.rd.form || e.rd.unread))) readAbility({ text: (a && a.text) || e.text || '', effects: [e], kind: (a && a.kind) || 'activated', trigger: a && a.trigger, cost: a && a.cost }, def);
  return e.rd || { unread: 'no words' };
}
const of = read;

/** T202: "Equipped creature gets +2/+1, has ward {1}, and is a Knight in addition to its other types." (Paladin's Arms) with no
 *  change_type in the data (the type clause lost): the same static with that clause as its own change_type effect (read here as
 *  form 'shape', scope host), or null. Only an Aura's / Equipment's host sentence ending in "is a <Subtype> in addition to its
 *  other types", one capitalised word, and no change_type anywhere in the ability. Never mutates the data. */
function lostAddition(a) {
  if (!a || !Array.isArray(a.effects) || !a.effects.length) return null;
  const has0 = es => (es || []).some(x => x && (x.op === 'change_type' || has0(x.sub)));
  const at0 = String(a.text || '').trim().replace(/\s*\([^()]*\)\s*$/, '');
  // e2 (Invasion Submersible): "Exhaust — Waterbend {3}: This Vehicle becomes an artifact creature. Put three +1/+1 counters on it."
  // whose first sentence the data lost: put back as its own change_type, first (read with the card: 'veh_creature')
  if (a.kind === 'activated' && /^[^:]+: this vehicle becomes an artifact creature\.(?:\s|$)/i.test(at0) && !has0(a.effects)) {
    const e = { op: 'change_type', text: 'This Vehicle becomes an artifact creature.' };
    return Object.assign({}, a, { effects: [e].concat(a.effects) });
  }
  // e2 (Thunderbolts Conspiracy): "… return it to the battlefield … That creature is a Hero in addition to its other types." whose
  // last sentence the data lost after a reanimate: put back as its own change_type, last (scope 'it': the returned creature)
  { const m = /\. (That creature|It) is an? ([A-Z][a-z]+) in addition to its other types\.?$/.exec(at0);
    if (m && a.kind === 'triggered' && a.effects.some(x => x && x.op === 'reanimate') && !has0(a.effects)) {
      const e = { op: 'change_type', text: m[1] + ' is a ' + m[2] + ' in addition to its other types.' };
      const b = Object.assign({}, a, { effects: a.effects.concat([e]) });
      try { const rd = read(e, b, {}); if (!rd || rd.unread || rd.form !== 'shape' || !rd.scope || rd.scope.k !== 'it') return null; } catch (_) { return null; }
      delete e.rd; return b; } }
  if (a.kind !== 'static') return null;
  const m = /^(Enchanted|Equipped) creature [^.]*?,? and is an? ([A-Z][a-z]+) in addition to its other types\.?$/.exec(String(a.text || '').trim());
  if (!m) return null;
  const has = es => (es || []).some(x => x && (x.op === 'change_type' || has(x.sub)));
  if (has(a.effects)) return null;
  const e = { op: 'change_type', text: m[1] + ' creature is a ' + m[2] + ' in addition to its other types.' };
  const b = Object.assign({}, a, { effects: a.effects.concat([e]) });
  try { const rd = read(e, b, {}); if (!rd || rd.unread || rd.form !== 'shape' || !rd.scope || rd.scope.k !== 'host') return null; } catch (_) { return null; }
  delete e.rd;   // read again with the card (its duration: a permanent's static)
  return b;
}
/** T326 (Foraging Wickermaw): a mana ability whose only mana is "Add one mana of any color." followed by "becomes that color". */
function manaColourOf(a) {
  if (!a || a.kind !== 'mana') return false;
  const adds = (a.effects || []).filter(x => x && x.op === 'add_mana');
  return adds.length === 1 && /\badd one mana of any colou?r\. this (?:creature|artifact|permanent) becomes that colou?r until end of turn\b/i.test(String(a.text || ''));
}
module.exports = { licidEnd, EQUIP_MV, lingerStatics, manaColourOf, enteringBecomes, lostAddition, loseShape, parse, read, of, readClause, sentences, describe, subKind, BASIC, LAND_SUBS, ART_SUBS, ENCH_SUBS, KWS };
