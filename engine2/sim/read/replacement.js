'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
const RB = require('./branch');   // P53: a branch's condition around an enters-with
// Reader for the part replacement (P22, 9 Dec): every wording decision about a replacement ability ("If … would …,
// … instead", "As ~ enters …", "~ enters with …", "~ enters tapped") is made here, once, when the card is loaded. The code
// that applies replacements (Game#move / _entered / draw / destroy / rules, prevent.js, effects.js) reads only fields:
//
//   rec.a.rdRep = { form, cls, … }    one replacement ability (a.rd is the activated-ability reader's)
//     form   the forms read before P22, under the names the kernel collects them by (cls = { kind, … }: counter_rd,
//            token_mult / token_extra / token_replace / token_set, damage_mod, draw_instead, draw_dig, labman, clone,
//            mana_persists, lands_untapped, proliferate_mult, moot, read_elsewhere), and
//            'enters_with'    "~ enters with N counters on it" (read/put_counter.js), run as it enters (`simple`)
//            'enters_tapped'  "~ enters tapped [unless …]" (read/restriction.js forms; Game#_entersTapped)
//            'hideaway'       the hideaway exile, run as it enters (`simple`)
//            'face_up'        "As ~ is turned face up, …", run as it is turned face up
//            'gy'             a zone change replaced (614.1a): gy = { what: 'self' | 'card' | 'creature' | 'permanent',
//                             whose: 'you' | 'any' | 'opp' (whose graveyard, seen from the permanent's controller), ctl: 'you'
//                             | 'opp' | 'any' (who controls what would die), from: 'anywhere' | 'battlefield', tokens,
//                             nontoken, other, subs, to: 'exile' | 'shuffle' | 'top' | 'bottom' | 'hand' }
//            'draw'           a draw replaced: draw = { who: 'you' | 'any', cond: null | 'no_hand' | 'no_library', may,
//                             effect: 'skip' | 'draw', n, lose }
//            'prevent'        damage prevented or redirected (read/prevent_damage.js: def.rdPrev; prevent.js)
//            'regen_auto'     "If ~ would be destroyed, regenerate it"
//            'die_exile'      "if a creature … would die [this turn], exile it instead" (P22b): dieExile = { who: 'all' (a spell's,
//                             every creature this turn: Malicious Malfunction) | 'that' (the creature the spell damaged or
//                             targeted: Bot Bashing Time) | 'this_way' (the creatures the spell dealt damage to: Touch of the
//                             Void) | 'by_self' (a permanent's rule: a creature dealt damage by it this turn, Frostwielder) }
//            'opening_hand'   "If this card is in your opening hand, you may begin the game with it on the battlefield":
//                             openingHand = { notStarting, counter, exileOne }
//            'keyword'        the reminder line of a keyword the card has (devour, dredge, unleash …): the keyword's code
//            'unread'         not understood: `unread` holds the words; the card's audit flags it (words:replacement)
//     enterCost 'discard_land' (Mox Diamond)      day: true ("if it's neither day nor night, it becomes day as ~ enters")
//   def.rdReps = { gy: [gy…], draw: [draw…], regenAuto, enterCost, day, dieBySelf, spellDie: [dieExile…] }   what Game reads for a permanent of this card

const RM = require('./add_mana');
const RPC = require('./put_counter');
const RCT = require('./create_token');
const RDMG = require('./damage');
const RS = require('./restriction');
const PD = require('./prevent_damage');
const { num } = require('./clauses');

const lc = s => String(s || '').toLowerCase();
// an effect on the entering permanent itself: no target, or the data's { who: 'you', object: { or_self } } (T55)
const selfTgt = e => !e.target || (e.target.who === 'you' && e.target.object && e.target.object.or_self && Object.keys(e.target.object).every(k => k === 'or_self') && Object.keys(e.target).every(k => k === 'who' || k === 'object'));
let SUBS = null;
const SUBS_OK = w => { SUBS = SUBS || new Set(require('../subtypes.json').map(x => String(x).toLowerCase())); return SUBS.has(w); };
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
const CHOICES_ASSUMED = new Set(['color', 'creature_type', 'basic_land_type', 'card_type']);
// A replacement scope the kernel can honour without knowing the source: "you" and nothing else.
const plainScope = s => !s || Object.keys(s).every(k => k === 'controller' || s[k] == null || s[k] === false || (k === 'text' && /^(a |any )?sources? you control$/i.test(s[k])));

/** The forms read before P22 (moved here whole from rules.js): { kind, … } | null. */
const CYCLONE = /^if a cycling ability of another nonland card would cause you to draw a card, instead exile cards from the top of your library until you exile a card that shares a card type with the cycled card\. you may cast that card without paying its mana cost\. then put the exiled cards that weren'?t cast this way on the bottom of your library in a random order\.?$/;
/** c5c34c (Unpredictable Cyclone): the card's cycling-draw replacement (Game#cycle). */
function cycloneOf(def) { return !!def && (def.abilities || []).some(a => a && a.kind === 'replacement' && CYCLONE.test(String(a.text || '').toLowerCase().replace(/\s+/g, ' ').trim())); }
function classify(rec) {
  const a = rec.a, effs0 = a.effects || [];
  // T326 (Bitter Feud): the data files "As this enchantment enters, choose two players." as a branch around the replacement's
  // own step: the choice is Game#_entered's (read/damage.js choosePlayer 'two'), the step is the replacement
  const effs = effs0.length === 1 && effs0[0] && effs0[0].op === 'branch' && /^as this [a-z]+ enters(?: the battlefield)?, choose two players\.?$/i.test(String((effs0[0].condition && effs0[0].condition.text) || '').trim()) ? effs0[0].sub || [] : effs0, e = effs[0] || {};
  const ev = lc(a.replaces && a.replaces.event);
  const scope = a.replaces && a.replaces.scope;
  const text = lc(a.text) + ' ' + lc(e.text);
  // Counter replacements (Doubling Season, Hardened Scales, Vorinclex …) and "enters with an additional counter" are read by
  // read/put_counter.js (rd.form 'modify' / 'enters_extra'); Game#rules collects them, Game#putCounters applies them.
  if (e.op === 'put_counter' && effs.every(x => x.op === 'put_counter') && effs.every(x => { const rd = RPC.read(x, a, null, 'replacement'); return rd && !rd.unread && (rd.form === 'modify' || rd.form === 'enters_extra'); })) return { kind: 'counter_rd' };
  // "If you would lose unspent mana, that mana becomes colorless instead" (Kruphix; Omnath, Locus of All: black): read/add_mana.js persists().
  if (ev === 'lose_unspent_mana' || /would lose unspent mana/.test(text)) { const p = RM.persists(text, 'mana_persists'); return p && p.into ? { kind: 'mana_persists', colors: null, into: p.into } : null; }
  // T169: "the first time you would create one or more tokens each turn, you may instead create … copies of equipped creature /
  // enchanted permanent" (read/copy_permanent.js form 'first_tokens'): Game#rules tokenCopyFirst, effects.js makeTokens
  if (effs.length === 1 && (e.op === 'copy_permanent' || e.op === 'clone')) { let r = null; try { r = require('./copy_permanent').read(e, a, null); } catch (_) { r = null; } if (r && r.form === 'first_tokens' && !r.unread) return Object.assign({ kind: 'token_copy_first', hostCreature: r.hostCreature }, r.choose ? { choose: true, myTurn: !!r.myTurn } : {}); }   // (T326 Esix: the data's clone op)
  // e2 (Jinnie Fay, Jetmir's Second): "If you would create one or more tokens, you may instead create that many <A> or that many <B>"
  // (two modes, read/modal.js): each creation of yours may become that many of either (Game#rules tokenChoose, effects.js makeTokens)
  if (effs.length === 1 && effs[0].op === 'modal' && effs[0].modes && Array.isArray(effs[0].modes.options) && effs[0].modes.options.length === 2 && /^if you would create one or more tokens, you may instead create that many .+ or that many .+\.?$/.test(lc(a.text).trim())) {
    const ts = effs[0].modes.options.map(o => [].concat(o)[0]).map(x => x && x.op === 'create_token' ? x.token : null);
    if (ts.every(Boolean)) return { kind: 'token_choose', tokens: ts, may: true };
  }
  // Token replacements (Doubling Season, Ojer Taq, Chatterfang, Academy Manufactor, Draconic Visitor …) are read by
  // read/create_token.js (rd.form 'modify', rd.mod); Game#rules collects them, effects.js makeTokens applies them.
  if (e.op === 'create_token' || (!effs.length && /\btokens? would be created\b|\bwould create\b[^,]*\btokens?\b/.test(text))) {
    const rds = effs.filter(x => x.op === 'create_token').map(x => RCT.read(x, a, null, 'replacement', null, null, effs));
    const m = rds[0] && rds[0].form === 'modify' ? rds[0].mod : null;
    if (m && m.kind === 'mult') return { kind: 'token_mult', k: m.k, creatures: m.creatures, scope: m.scope };
    if (m && m.kind === 'extra') return { kind: 'token_extra', token: m.token, per: m.per, n: m.n };
    if (m && m.kind === 'replace') return { kind: 'token_replace', type: m.type, token: m.token };
    if (m && m.kind === 'set') return { kind: 'token_set', only: m.only, tokens: m.tokens, plus: m.plus };
    if (e.op === 'create_token') return null;
  }
  // T326 (Susan Foreman): "If you would planeswalk, instead look at the top two cards of your planar deck, …" (701.31): no planar
  // deck and no planeswalking in these games (T315, effects.js 'planechase'), so it never applies; its effects are this line's (rdBy)
  if (/^if you would planeswalk, instead [^.]*\bplanar deck\b[^.]*\.?$/.test(lc(a.text).trim())) {
    for (const x of (a.effects || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true });
    return { kind: 'moot' };
  }
  // "If a spell or ability an opponent controls causes you to discard this card, put it onto the battlefield instead" (Wilt-Leaf
  // Liege): read/discard.js oppDiscardOf; Game#discard applies it.
  // c5c34c (Steamflogger Boss): "If a Rigger you control would assemble a Contraption, it assembles two Contraptions instead.": no player has
  // a Contraption deck here (as no Attraction deck, effects.js 'attraction'), so no Contraption is ever assembled: nothing to replace
  if (/^if a rigger you control would assemble a contraption, it assembles two contraptions instead\.?$/.test(String(a.text || '').toLowerCase().trim())) {
    for (const x of (a.effects || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true });
    return { kind: 'moot' }; }
  // c5c34c (Illusionary Mask): the face-down creature its {X} ability cast is turned face up first (Game#maskUp: tappedNow, markDamage,
  // the combat damage step); its effect is this line's (rdBy)
  if (/^if the creature that spell becomes as it resolves has not been turned face up and would assign or deal damage, be dealt damage, or become tapped, instead it'?s turned face up and assigns or deals damage, is dealt damage, or becomes tapped\.?$/.test(String(a.text || '').toLowerCase().trim())) {
    for (const x of (a.effects || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true });
    return { kind: 'read_elsewhere' }; }
  if (require('./discard').oppDiscardLine(String(a.text || '').trim())) return { kind: 'read_elsewhere' };
  // t326 (Sheltered Valley): "If this land would enter, instead sacrifice each other permanent named ~ you control, then put this land onto the battlefield": Game#_entered sacrifices them as it enters
  if (/^if this land would enter, instead sacrifice each other permanent named (.+?) you control, then put this land onto the battlefield\.?$/i.test(String(a.text || '').trim())) { for (const x of (a.effects || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true }); return { kind: 'read_elsewhere' }; }   // (t326: its effects are this line's, rdBy)
  // T326 (Grifter's Blade): "As this Equipment enters, choose a creature you control it could be attached to. …": read/choose.js attach_host (Game#_entered)
  if (/^as this equipment enters, choose a creature you control it could be attached to\.(?: if you do, it enters attached to that creature\.?)?$/i.test(String(a.text || '').trim())) { for (const x of (a.effects || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true }); return { kind: 'read_elsewhere' }; }   // (t326: its effects are this line's, rdBy)
  // c5c34c (Unpredictable Cyclone): Game#cycle replaces the cycling draw (CYCLONE); its effects are this line's (rdBy)
  if (CYCLONE.test(String(a.text || '').toLowerCase().replace(/\s+/g, ' ').trim())) { for (const x of (a.effects || [])) if (x && typeof x === 'object') Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true }); return { kind: 'read_elsewhere' }; }
  if (require('./restriction').poisonOne({ abilities: [a] })) return { kind: 'read_elsewhere' };
  if (/^if you would roll one or more six-sided dice, instead roll them and you may exchange one result with this creature's base power or base toughness\.?$/.test(String(a.text || '').toLowerCase().trim())) return { kind: 'read_elsewhere' };   // c5c34c (Vedalken Squirrel-Whacker): effects.js rollDiceN (diceSwapOf)   // c5c34c (Melira, the Living Cure): Game (you.poison's setter)
  if (require('./discard').LENG.test(String(a.text || '').toLowerCase().trim())) return { kind: 'read_elsewhere' };
  if (require('./discard').NEPH.test(String(a.text || '').toLowerCase().trim())) return { kind: 'read_elsewhere' };   // e2 (Nephalia Academy): read/discard.js nephOf, Game#discard   // e2 (Library of Leng): read/discard.js lengOf, Game#discard
  if (/^if a creature you control would connive, instead you draw a card, then that creature connives\.?$/.test(String(a.text || '').toLowerCase().trim())) return { kind: 'read_elsewhere' };   // T326 (Leader, Super-Genius): effects.js connive, read/draw.js connivePre
  if (/if you would copy a spell one or more times, instead copy it that many times plus an additional time/.test(text)) return { kind: 'read_elsewhere' };
  if (/if you would gain life, you gain twice that much life instead/.test(text)) return { kind: 'read_elsewhere' };
  if (require('./explore').TWICE.test(String(a.text || '').trim())) return { kind: 'read_elsewhere' };
  if (require('./explore').SCRY_FIRST.test(String(a.text || '').trim())) return { kind: 'read_elsewhere' };   // T326 (Twists and Turns): effects.js explore   // e2 (Topography Tracker): effects.js explore
  // The keyword itself extracted as a replacement ("Infect" on Blight Mamba): Game#damageCreature / damageOpp read the
  // keyword (Game#audit keeps the card blocking if its keyword list lacks it).
  if (/^(infect|wither)\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere', keyword: lc(a.text).trim().replace(/\.$/, '') };   // Game#gainLife (Rhox Faithmender)   // effects copy_spell (Twinning Staff)
  const formula = lc(e.n && e.n.formula);
  // A replacement of what opponents do (P55c: not damage dealt TO an opponent, Fiendish Duo: below). T92: it was 'moot' (nothing
  // done, nothing said) for every such line: Kalitas, Notion Thief, Anafenza, Valgavoth ... played as blank cards. Now only the
  // ones another reader plays are classified; the rest are unread (words:replacement).
  if (scope && scope.controller === 'opp' && !(e.op === 'damage' && effs.every(x => x.op === 'damage'))) {
    const t1 = lc(a.text).trim().replace(/\.$/, '');
    if (effs.length && effs.every(x => x.op === 'restriction' && x.restriction_kind === 'enters_tapped') && RS.lockKinds(a.text || '').includes('enter_tapped')) return { kind: 'read_elsewhere' };   // Table lock enter_tapped (Authority of the Consuls)
    if (/^if an opponent would mill one or more cards, they mill (?:twice that many cards|that many cards plus \w+) instead$/.test(t1)) return { kind: 'read_elsewhere' };   // read/mill.js def.rdMillRep (Bruvac, The Water Crystal)
    if (/^if (?:a player|an opponent) would begin an extra turn, that player skips that turn instead$/.test(t1)) return { kind: 'read_elsewhere' };   // read/skip_step.js skip_extra (Stranglehold)
    if (effs.length && effs.every(x => x.op === 'search_library') && effs.every(x => { let r = null; try { r = require('./search_library').read(x, a, null); } catch (_) { r = null; } return r && r.form === 'replace' && !r.unread; })) return { kind: 'read_elsewhere' };   // read/search_library.js 'replace' (Aven Mindcensor; effects.js search pool)
    return null;
  }
  // "As Morophon enters, choose a creature type": the deck's own tribe is assumed chosen (run.loadDeck chosenType).
  if ((/as (this|~|it)[a-z ]* enters, choose a (creature type|colou?r)/.test(text) || /^as [a-z0-9 ,'-]+ enters(?: the battlefield)?, choose a (creature type|colou?r)\.?$/.test(lc(a.text).split('\n')[0].trim())) && effs.every(x => x.op === 'restriction' || (x.op === 'choose' && CHOICES_ASSUMED.has(x.choice)) || (x.op === 'reveal' && /choose a colou?r/i.test(x.text || '')) || /chosen colou?r/i.test((x.keyword_param || '') + ' ' + (x.text || '')))) return { kind: 'moot' };
  // v7: "As this enters, choose a colour / creature type / basic land type" as op choose: the kernel assumes the deck's own.
  if (effs.length && effs.every(x => x.op === 'choose' && CHOICES_ASSUMED.has(x.choice))) return { kind: 'moot' };
  // v7: "This creature enters tapped" as a restriction: Game#_entersTapped reads the text.
  if (effs.length && effs.every(x => x.op === 'restriction' && x.restriction_kind === 'enters_tapped' && RS.of(x, a, 'replacement').etSelf)) return { kind: 'read_elsewhere' };
  // P33f: "Permanents enter tapped" (Orb of Dreams), "Artifacts and lands enter tapped" (Root Maze): an enter_tapped lock (Game#move)
  if (effs.length && effs.every(x => x.op === 'restriction' && x.restriction_kind === 'enters_tapped') && RS.lockKinds(a.text || '').includes('enter_tapped')) return { kind: 'read_elsewhere' };
  // T326 (Archelos, Lagoon Mystic): "As long as Archelos is untapped, other permanents enter untapped": an enter_untapped lock (Game#_entered)
  if (effs.length && effs.every(x => x.op === 'restriction') && RS.lockKinds(a.text || '').includes('enter_untapped')) return { kind: 'read_elsewhere' };
  if (ev === 'etb' && scope && (scope.types || []).map(lc).join() === 'land' && /lands you control enter untapped/.test(text)) return { kind: 'lands_untapped' };
  if (effs.length && effs.every(x => x.op === 'remove_counter') && /^if a permanent with an? ([a-z]+) counter on it would untap during its controller'?s untap step, remove all \1 counters from it instead\.?$/.test(lc(a.text || '').trim())) return { kind: 'read_elsewhere' };   // c5c34c (Freyalise's Winds): Game#untapStep (read/restriction.js windUntap)
  if (/^if you would proliferate, proliferate twice instead/.test(lc(a.text))) return { kind: 'proliferate_mult', k: 2 };
  // T190 (Abundance): "If you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library
  // until you reveal a card of the chosen kind. Put that card into your hand and put all other cards revealed this way on the bottom
  // of your library in any order." (Game#draw: pilot.chooseDrawKind; not a draw, 614.6)
  if (ABUNDANCE.test(lc(a.text).trim().replace(/\s+/g, ' '))) return { kind: 'draw_kind', random: /in a random order\.?$/.test(lc(a.text).trim()) };
  // "You may have this enter as a copy of …" / "As this enters, you may have it become a copy of …": read by
  // read/copy_permanent.js (P25b, form 'enter'); Game#_entered applies it. Unread: not classified (a gap).
  // (T326 Protean Raider: "Raid — If you attacked this turn, you may have this creature enter as a copy of …": the data's branch
  // around the clone; Game#_entered asks attackedThisTurn, raid)
  // ea806f (Dermotaxi): "Imprint — As this Vehicle enters, exile a creature card from a graveyard." (614.12: as it enters; Game#_entered
  // exiles one, linked to it: exiledWith, imprinted)
  // trip3 (The Mimeoplasm): "As ~ enters, you may exile two creature cards from graveyards. If you do, it enters as a copy of one of those
  // cards with a number of additional +1/+1 counters on it equal to the power of the other card." (614.1c; Game#_entered 'mimeo'); the
  // exile, the copy and the counters under it are this reading's (rdBy)
  if (/^as [^,]+ enters, you may exile two creature cards from graveyards\. if you do, it enters as a copy of one of those cards with a number of additional \+1\/\+1 counters on it equal to the power of the other card\.?$/.test(lc(a.text).trim())) {
    const by = x => { if (!x) return; try { Object.defineProperty(x, 'rdBy', { value: 'replacement', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } for (const y of x.sub || []) by(y); };
    for (const x of effs) by(x);
    return { kind: 'mimeo' };
  }
  { const m = /^(?:imprint — )?as this [a-z]+ enters, exile an? (creature|artifact|land|instant|sorcery|enchantment|planeswalker) card from a graveyard\.?$/.exec(lc(a.text).trim());
    if (m && effs.length === 1 && e.op === 'exile') return { kind: 'enter_exile_gy', type: m[1] }; }
  const raidBr = effs.length === 1 && e.op === 'branch' && (e.sub || []).length === 1 && e.sub[0] && e.sub[0].op === 'clone' && /^if you attacked this turn$/i.test(String((e.condition && e.condition.text) || '').trim()) ? e.sub[0] : null;
  if (raidBr) { const r0 = classify({ a: Object.assign({}, a, { effects: [raidBr] }) }); return r0 && r0.kind === 'clone' ? Object.assign(r0, { raid: true }) : null; }
  if ((ev === 'etb' || (ev === 'enters the battlefield' && /\benter as a copy of\b/.test(lc(a.text))) || (ev === 'enters or is turned face up' && /^as this creature enters or is turned face up, you may choose another creature\b/.test(lc(a.text)))) && (e.op === 'clone' || e.op === 'copy_permanent')) {   // (T326 Vesuvan Shapeshifter: entering or turned face up)   // (T326 Quicksilver Gargantuan, Protean Raider: the data's event words)
    const rd = require('./copy_permanent').read(e, a, null);
    if (rd && (rd.form === 'others_enter_host' || rd.form === 'others_enter_self')) return { kind: 'read_elsewhere' };   // T326 (Infinite Reflection): Game#_entered othersEnterHost
    if (rd && rd.form === 'enter') {
      if (rd.unread) return null;
      const ex = rd.except || {};
      return { kind: 'clone', filter: Object.assign({}, rd.filter || (e.target && e.target.object) || { types: ['creature'] }), non: rd.non || null, whose: rd.whose, tapped: !!rd.tapped, untilEot: !!rd.untilEot,
        vehicleCrew: ex.vehicleCrew || null, notLegendary: !!ex.notLegendary, haste: (ex.kw || []).includes('haste'), kw: ex.kw || null, addSubs: ex.addSubs || null, addTypes: ex.addTypes || null, counters: ex.counters || null, abilities: ex.abilities || null, pt: ex.pt || null, keepOwn: !!ex.keepOwn, thisTurn: !!rd.thisTurn,
        name: ex.name || null, legendary: !!ex.legendary, setTypes: ex.types || null, xCounters: ex.xCounters || null, powerMin: rd.powerMin != null ? rd.powerMin : null, mvSpent: !!rd.mvSpent, gy: rd.gy || null, exCtr: rd.exCtr || null, kwIfNot: ex.kwIfNot || null, snow: !!ex.snow, changelingIfCreature: !!ex.changelingIfCreature,
        gyBf: !!rd.gyBf || undefined, gyLib: !!rd.gyLib || undefined, hasteEot: !!rd.hasteEot || undefined, addColors: ex.addColors || undefined, ptOwn: !!ex.ptOwn || undefined, keepColor: !!ex.keepColor || undefined, exileCopied: !!rd.exileCopied || undefined, sameCounters: !!rd.sameCounters || undefined, faceUp: !!rd.faceUp || undefined };   // (ea806f: Activated Sleeper, The Fourteenth Doctor, Lazotep Convert)   // T2; T178 gy (a card in a graveyard)
    }
  }
  if (/^if you would gain life, you gain that much life plus (\d+|one|two) instead/.test(lc(a.text))) return { kind: 'read_elsewhere' };   // Game#gainLife
  if (RM.isMultLine(a.text)) return { kind: 'read_elsewhere' };   // cards.js manaMult (Nyxbloom Ancient, Mana Reflection)
  if (/^as this [a-z]+ enters(?: the battlefield)?, choose [a-z]+ or [a-z]+\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };
  // T326 (Archangel of Strife): "As this creature enters, each player chooses war or peace." (read/choose.js 'each_word', Game#_entered)
  if (/^as this [a-z]+ enters, each player chooses [a-z]+ or [a-z]+\.?$/.test(lc(a.text).trim()) && (a.effects || []).length && (a.effects || []).every(x => x && x.op === 'choose')) return { kind: 'read_elsewhere' };   // (the choose effect's reading needs the 'each_word' choice: else words:choose)
  if (/^as this (?:enchantment|artifact|permanent) enters, note your life total\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };   // T326 (Sigarda's Splendor): Game#enter notes it (obj.notedLife)   // Game#move (the Sieges' "choose Mardu or Jeskai"), Game#active
  if (/^if this [a-z]+ would enter(?: the battlefield)?, you may discard a land card instead/.test(lc(a.text))) return { kind: 'read_elsewhere' };   // Game#move (Mox Diamond)
  if (/^if it'?s neither day nor night, it becomes day as /.test(lc(a.text))) return { kind: 'read_elsewhere' };
  if (require('./change_type').enteringBecomes(a.text)) return { kind: 'read_elsewhere' };   // e2: Game#move enteringBecomes (Displaced Dinosaurs)   // Game#move (Vadrik, The Celestus)
  if (/\beach other (non-?[a-z]+ )?([a-z]+ )?creature you control( of the chosen type)? enters with an additional \+1\/\+1 counter on it/.test(text)) return { kind: 'read_elsewhere' };   // Game#move
  if (/^as long as an opponent lost life this turn, each other [a-z]+ you control enters with an additional \+1\/\+1 counter on it\.?$/.test(lc(a.text).trim())) return { kind: 'read_elsewhere' };   // Game#move (Vampire Socialite)
  if (/\bother creatures you control enter with an additional \+1\/\+1 counter on them for each opponent who lost life this turn\b/.test(text)) return { kind: 'read_elsewhere' };   // Game#move (Gev)
  // Damage replacements ("If a source you control would deal damage to a permanent or player, it deals double that damage
  // instead", Torbran's "plus 2", Ojer Axonil's floor): read by read/damage.js (rd.form 'replace', rd.mod: amount, which
  // sources, to whom, combat or not); Game#modDamage applies them. An unread one is no modifier (the card's audit flags it).
  if (e.op === 'damage' && effs.every(x => x.op === 'damage')) {
    const rd = e.rd && e.rd.form ? e.rd : RDMG.read(e, a, {}, 'replacement', null, lc(a.text), null, '');
    if (rd && rd.form === 'replace') return rd.mod ? Object.assign({ kind: 'damage_mod' }, rd.mod) : null;
  }
  if (!plainScope(scope)) return null;
  // "If you would draw a card except the first one you draw in each of your draw steps, draw two cards instead."
  // (Alhammarret's Archive files the amount as "twice that many"); "If you would draw a card, draw two cards instead" (Thought
  // Reflection): every draw, the draw step's too (`all`)
  { const ct = text + ' ' + lc(e.condition && e.condition.text) + ' ' + lc(a.text);
    const k = e.n && e.n.kind === 'fixed' ? e.n.value : e.n && e.n.kind === 'variable' && /^twice that many$/.test(lc(e.n.formula)) ? 2 : null;
    if (ev === 'draw' && e.op === 'draw' && effs.length === 1 && k && /instead/.test(ct)) {
      if (/except the first (one|card) you draw (in|during) each of your draw steps/.test(ct)) return { kind: 'draw_instead', n: k, firstEachTurn: /the first time you would draw a card each turn/.test(ct) };
      if (/^if you would draw a card, draw (two|three|\d+) cards instead\.?$/.test(lc(a.text).trim())) return { kind: 'draw_instead', n: k, all: true };
      // T75: "Max speed — If you would draw a card, draw two cards instead" (Vnwxt): the same, only while its controller's speed
      // is 4 (702.178a; Game#rules skips it below 4, as for damage_mod)
      if (/^max speed\s*[—–-]\s*if you would draw a card, draw (two|three|\d+) cards instead\.?$/.test(lc(a.text).trim()) && /^max speed$/i.test((e.condition && e.condition.text) || '')) return { kind: 'draw_instead', n: k, all: true, maxSpeed: true };
    }
  }
  // Underrealm Lich: "If you would draw a card, instead look at the top three cards of your library, then put one into your hand and the rest into your graveyard."
  { const dg = /^if you would draw a card, instead look at the top (two|three|four|five|\d+) cards of your library, then put one into your hand and the rest into your graveyard\.?$/.exec(lc(a.text).trim()); if (ev === 'draw' && dg) return { kind: 'draw_dig', n: WORD_NUM[dg[1]] || +dg[1] }; }
  // c5c34c (Sages of the Anima): "If you would draw a card, instead reveal the top three cards of your library. Put all creature cards
  // revealed this way into your hand and the rest on the bottom of your library in any order." (Game#draw rules().drawSages)
  { const sg = /^if you would draw a card, instead reveal the top (two|three|four|five|\d+) cards of your library\. put all creature cards revealed this way into your hand and the rest on the bottom of your library in any order\.?$/.exec(lc(a.text).trim()); if (ev === 'draw' && sg) return { kind: 'draw_sages', n: WORD_NUM[sg[1]] || +sg[1] }; }
  if (ev === 'draw' && e.op === 'win_game' && /library has no cards/.test(text + ' ' + lc(e.condition && e.condition.text))) return { kind: 'labman' };
  return null;
}


const DEST = "(exile (?:it|that card)|(?:reveal ~ and )?shuffle it into its owner's library|put it on (?:the )?(?:top|bottom) of its owner's library|return it to its owner's hand)";
const dest = w => (/^exile/.test(w) ? 'exile' : /shuffle/.test(w) ? 'shuffle' : /\btop\b/.test(w) ? 'top' : /\bbottom\b/.test(w) ? 'bottom' : 'hand');
const GY = [
  [new RegExp("^if a (card|card or token) would be put into (your|a|an opponent's) graveyard from anywhere, " + DEST + ' instead$'), m => ({ what: 'card', tokens: m[1] !== 'card', whose: m[2] === 'your' ? 'you' : m[2] === 'a' ? 'any' : 'opp', from: 'anywhere', to: dest(m[3]) })],
  // "If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it" (Dauthi
  // Voidwalker): the exiled card gets the counter (Game#move)
  [/^if a (card|card or token) would be put into (your|a|an opponent's) graveyard from anywhere, instead exile it with an? ([a-z]+) counter on it$/, m => ({ what: 'card', tokens: m[1] !== 'card', whose: m[2] === 'your' ? 'you' : m[2] === 'a' ? 'any' : 'opp', from: 'anywhere', to: 'exile', counter: m[3] })],
  // T283: "If a card you didn't control would be put into an opponent's graveyard from anywhere, exile it instead" (Valgavoth): not a
  // card its controller controlled last (a stolen permanent, a spell it cast from an opponent's exile); Game#gyReplace notCtl
  [new RegExp("^if a card you didn'?t control would be put into (a|an opponent's) graveyard from anywhere, " + DEST + ' instead$'), m => ({ what: 'card', tokens: false, notCtl: true, whose: m[1] === 'a' ? 'any' : 'opp', from: 'anywhere', to: dest(m[2]) })],
  // T326 (Wheel of Sun and Moon): "If a card would be put into enchanted player's graveyard from anywhere, instead that card is revealed
  // and put on the bottom of that player's library": the player this Aura enchants (Game#gyReplace whose 'enchanted'), shown
  [/^if a card would be put into enchanted player'?s graveyard from anywhere, instead that card is revealed and put on the bottom of that player'?s library$/, () => ({ what: 'card', tokens: false, whose: 'enchanted', from: 'anywhere', to: 'bottom', reveal: true })],
  // trip3 (Abandoned Sarcophagus): "If a card that has a cycling ability would be put into your graveyard from anywhere and it wasn't
  // cycled, exile it instead": a card with a cycling keyword, unless it is being cycled (Game#gyReplace cycling, notCycled: obj.cyclingNow)
  [/^if a card that has a cycling ability would be put into your graveyard from anywhere and it wasn'?t cycled, exile it instead$/, () => ({ what: 'card', tokens: false, whose: 'you', from: 'anywhere', to: 'exile', cycling: true, notCycled: true })],
  // T326 (Dryad Militant): "If an instant or sorcery card would be put into a graveyard from anywhere, exile it instead": those types
  [/^if an instant or sorcery card would be put into a graveyard from anywhere, exile it instead$/, () => ({ what: 'card', tokens: false, whose: 'any', from: 'anywhere', to: 'exile', types: ['instant', 'sorcery'] })],
  // T326 (Sanctifier en-Vec): "If a black or red permanent, spell, or card not on the battlefield would be put into a graveyard,
  // exile it instead": anything of those colours (tokens too)
  [/^if a (white|blue|black|red|green) or (white|blue|black|red|green) permanent, spell, or card not on the battlefield would be put into a graveyard, exile it instead$/, m => ({ what: 'card', tokens: true, whose: 'any', from: 'anywhere', to: 'exile', colors: [m[1], m[2]].map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]) })],
  // T326 (Anafenza, the Foremost): "If a nontoken creature an opponent owns would die or a creature card not on the battlefield would
  // be put into an opponent's graveyard, exile that card instead": any creature card bound for an opponent's graveyard
  [/^if a nontoken creature an opponent owns would die or a creature card not on the battlefield would be put into an opponent's graveyard, exile that card instead$/, () => ({ what: 'card', tokens: false, whose: 'opp', from: 'anywhere', to: 'exile', types: ['creature'] })],
  [new RegExp("^if ~ would be put into (?:a|your|its owner's) graveyard from anywhere, " + DEST + ' instead$'), m => ({ what: 'self', from: 'anywhere', to: dest(m[1]) })],
  [new RegExp('^if ~ would die, ' + DEST + ' instead$'), m => ({ what: 'self', from: 'battlefield', to: dest(m[1]) })],
  [new RegExp('^if (a|another) (nontoken )?(creature|permanent)( an opponent controls| you control)? would (?:die|be put into a graveyard), ' + DEST + ' instead$'), m => ({ what: m[3], other: m[1] === 'another', nontoken: !!m[2], ctl: !m[4] ? 'any' : / you /.test(m[4]) ? 'you' : 'opp', from: 'battlefield', to: dest(m[5]) })],
  // T326 (Ravenloft Adventurer): "If a creature an opponent controls would die, instead exile it and put a hit counter on it": the
  // exile carries the counter (Game#move gzCounter, as Dauthi Voidwalker's)
  [/^if a creature an opponent controls would die, instead exile it and put an? ([a-z]+) counter on it$/, m => ({ what: 'creature', other: false, nontoken: false, ctl: 'opp', from: 'battlefield', to: 'exile', counter: m[1] })],
  // c5c34c (Draugr Necromancer): 'If a nontoken creature an opponent controls would die, exile that card with an ice counter on it instead': the exiled card gets the counter (Game#move gzCounter)
  // e3e415 (Rayami, First of the Fallen): "If a nontoken creature would die, exile that card with a blood counter on it instead": any player's
  [/^if a nontoken creature would die, exile (?:it|that card) with an? ([a-z]+) counter on it instead$/, m => ({ what: 'creature', other: false, nontoken: true, ctl: 'any', from: 'battlefield', to: 'exile', counter: m[1] })],
  [/^if a (nontoken )?creature an opponent controls would die, exile (?:it|that card) with an? ([a-z]+) counter on it instead$/, m => ({ what: 'creature', other: false, nontoken: !!m[1], ctl: 'opp', from: 'battlefield', to: 'exile', counter: m[2] })],
  // T326 (Etching of Kumano): "If a creature dealt damage this turn by a source you controlled would die, exile it instead" (Game#gyReplace hurtByYou)
  [/^if a creature dealt damage this turn by a source you controlled would die, exile it instead$/, () => ({ what: 'creature', ctl: 'any', from: 'battlefield', to: 'exile', hurtByYou: true })],
  // T326 (Necromancer's Magemark): "If a creature you control that's enchanted would die, return it to its owner's hand instead": one an
  // Aura is attached to as it dies (Game#gyReplace enchanted)
  [new RegExp("^if a creature you control that'?s enchanted would die, " + DEST + ' instead$'), m => ({ what: 'creature', ctl: 'you', from: 'battlefield', to: dest(m[1]), enchanted: true })],
  [new RegExp('^if an? ([a-z]+) you control would die, ' + DEST + ' instead$'), m => (/^(creature|permanent|card|token)$/.test(m[1]) ? null : { what: 'creature', subs: [m[1]], ctl: 'you', from: 'battlefield', to: dest(m[2]) })],
];
// (T283: "… when you do, you may pay {2}. if you do, create …" (Valentin): the reflexive trigger's payment, effects.js mayPay over the
// rider's words; the token may carry quoted words with their own periods)
const RIDER = /^if (a|another) (nontoken )?(creature|permanent)( an opponent controls| you control)? would die, (?:instead exile (?:it|that card) and (create [^.]+|you gain \w+ life|put a number of [+-]\d+\/[+-]\d+ counters equal to that creature's power on ~)|exile it instead\. when you do, (?:you may pay ((?:\{\d+\})+)\. if you do, )?(create (?:[^."]|"[^"]*")+|you gain \w+ life))$/;
const EACH_PLAY = /\beach player may play lands and cast spells from among cards they exiled with this (?:artifact|permanent) this turn\b/;
// T326 (Tomorrow, Azami's Familiar): "If you would draw a card, look at the top three cards of your library instead. Put one of those
// cards into your hand and the rest on the bottom of your library in any order." (Game#drawReplaced 'look_pick'; its look_at and
// tuck are this replacement's: read/reveal.js, read/tuck.js)
const COUNTER_EXILE = /^if a spell or ability you control would counter a spell, instead exile that spell and you may play that card without paying its mana cost\.?$/;   // T326 (Guile)
const GATHER = /^(?:until end of turn, )?if a creature would enter(?: the battlefield)? under an opponent'?s control this turn, it enters under your control instead\.?$/;   // T326 (Gather Specimens)
// e3e415 (Pale Moon): "Until end of turn, if a player taps a nonbasic land for mana, it produces colorless mana instead of any other type."
const NONBASIC_C_TURN = /^until end of turn, if a player taps a nonbasic land for mana, it produces colorless mana instead of any other type\.?$/;
const DONT_BLINK = /^until end of turn, if one or more creatures would enter from exile or after being cast from exile, their owners shuffle them into their libraries instead\.?$/;   // T326 (Don't Blink)
const LOOK_DRAW = /^if you would draw a card, look at the top (two|three|four|five) cards of your library instead\. put one of (?:those cards|them) into your hand and the rest on the bottom of your library in any order\.?$/;
// T326 (Enduring Renewal): "If you would draw a card, reveal the top card of your library instead. If it's a creature card, put it
// into your graveyard. Otherwise, draw a card." (Game#drawReplaced 'reveal_gy'; its reveal, mill and draw are this replacement's)
const REVEAL_DRAW = /^if you would draw a card, reveal the top card of your library instead\. if it'?s an? (creature|land|artifact|enchantment|instant|sorcery|noncreature|nonland) card, put it into your graveyard\. otherwise, draw a card\.?$/;
// T326 (Zur's Weirding): "If a player would draw a card, they reveal it instead. Then any other player may pay 2 life. If a player
// does, put that card into its owner's graveyard. Otherwise, that player draws a card." (Game#drawReplaced 'pay_mill')
const PAY_MILL_DRAW = /^if a player would draw a card, they reveal it instead\. then any other player may pay (\w+) life\. if a player does, put that card into its owner'?s graveyard\. otherwise, that player draws a card\.?$/;
const DRAW = [
  [PAY_MILL_DRAW, m => (num(m[1]) ? { who: 'any', cond: null, may: false, effect: 'pay_mill', life: num(m[1]) } : null)],
  [REVEAL_DRAW, m => ({ who: 'you', cond: null, may: false, effect: 'reveal_gy', type: m[1] })],
  [LOOK_DRAW, m => ({ who: 'you', cond: null, may: false, effect: 'look_pick', n: ({ two: 2, three: 3, four: 4, five: 5 })[m[1]] })],
  // T215: "If you would draw a card, exile the top card of your library face down instead" (Asmodeus: the cards are exiled with it),
  // "… exile the top two cards of your library instead. You may play those cards this turn." (Eruth): Game#drawReplaced
  [MN.head(/if you would draw a card, exile the top (card|two cards|three cards) of your library( face down)? instead(\. you may play (?:those cards|them|that card|it) this turn)?$/), m => ({ who: 'you', cond: null, may: false, effect: 'exile_top', n: m[1] === 'card' ? 1 : m[1] === 'two cards' ? 2 : 3, faceDown: !!m[2], play: !!m[3] })],
  // T215: "If you would draw a card while your library has no cards in it, instead return a creature card from your graveyard to the
  // battlefield. If you can't, you lose the game." (Out of the Tombs)
  [/^if you would draw a card while your library has no cards in it, instead return a creature card from your graveyard to the battlefield\. if you can'?t, you lose the game$/, () => ({ who: 'you', cond: 'no_library', may: false, effect: 'reanimate_or_lose' })],
  // T283: "[As long as ~ has N or more <kind> counters on it, ]if you would draw a card, you may instead search your library for a card,
  // put that card into your hand, then shuffle" (Archmage Ascension): Game#drawReplaced 'tutor' (selfCtr: checked at each draw)
  // c5c34c (Parallel Thoughts): "If you would draw a card, you may instead put the top card of the pile you exiled into your hand" (the pile:
  // its enters search, read/search_library.js 'pile', o.pile; Game#drawReplaced 'pile_top')
  [/^if you would draw a card, you may instead put the top card of the pile you exiled into your hand$/, () => ({ who: 'you', cond: null, may: true, effect: 'pile_top' })],
  [/^(?:as long as ~ has (\w+) or more ([a-z]+) counters on it, )?if you would draw a card, you may instead search your library for a card, put that card into your hand, then shuffle$/, m => (m[1] && !num(m[1]) ? null : Object.assign({ who: 'you', cond: null, may: true, effect: 'tutor' }, m[1] ? { selfCtr: { kind: m[2], min: num(m[1]) } } : {}))],
  // e2 (Uba Mask): "If a player would draw a card, that player exiles that card face up instead." (the top card, exiled with it);
  // its static "Each player may play lands and cast spells from among cards they exiled with this artifact this turn" is the
  // permission (play 'while': that turn, while this permanent stays; read/play_from_zone.js reads it as this one's)
  [/^if a player would draw a card, that player exiles that card face up instead$/, () => ({ who: 'any', cond: null, may: false, effect: 'exile_top', n: 1, faceDown: false, playEach: true })],
  // trip3 (Shared Fate): "If a player would draw a card, that player exiles the top card of one of their opponents' libraries face down
  // instead.": an opponent the drawing player chooses; the card is exiled with this permanent, marked as that player's (Game#drawReplaced
  // 'exile_opp_top'; its static "Each player may look at … and play … from among those cards": Game#oppPlayCards)
  [/^if a player would draw a card, that player exiles the top card of one of their opponents'? libraries face down instead$/, () => ({ who: 'any', cond: null, may: false, effect: 'exile_opp_top', faceDown: true })],
  [/^if you would draw a card, you may skip that draw instead$/, () => ({ who: 'you', cond: null, may: true, effect: 'skip' })],
  // T326 (Island Sanctuary): "If you would draw a card during your draw step, instead you may skip that draw. If you do, until your next
  // turn, you can't be attacked except by creatures with flying and/or islandwalk." (Game#drawReplaced dsOnly; Game#attackBansOf sanctuary)
  [/^if you would draw a card during your draw step, instead you may skip that draw\. if you do, until your next turn, you can'?t be attacked except by creatures with flying and\/or islandwalk$/, () => ({ who: 'you', cond: null, may: true, effect: 'skip', dsOnly: true, sanctuary: true })],
  [/^if a player would draw a card, that player skips that draw instead$/, () => ({ who: 'any', cond: null, may: false, effect: 'skip' })],
  // T19: "If an opponent would draw two or more cards, instead you and that player each draw a card" (Alms Collector): the whole
  // draw of N >= 2 cards is replaced (Game#draw, effect 'share'; each draw of one card is not)
  [/^if an opponent would draw (two|three|\d+) or more cards, instead you and that player each draw a card$/, m => (num(m[1]) ? { who: 'opp', min: num(m[1]), may: false, effect: 'share' } : null)],
  // T92: "If an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips
  // that draw and you draw a card" (Notion Thief): was 'moot' (opponents' scope), so it did nothing
  [/^if an opponent would draw a card except the first one they draw in each of their draw steps, instead that player skips that draw and you draw a card$/, () => ({ who: 'opp', cond: null, may: false, effect: 'steal', exceptDS: true })],
  // tw (Hullbreacher): "If an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a
  // Treasure token" (Game#drawReplaced 'treasure': the draw is skipped, this card's controller makes the Treasure)
  [/^if an opponent would draw a card except the first one they draw in each of their draw steps, instead you create a treasure token$/, () => ({ who: 'opp', cond: null, may: false, effect: 'treasure', exceptDS: true })],
  // T326 (Chains of Mephistopheles): "If a player would draw a card except the first one they draw in each of their draw steps, that player
  // discards a card instead. If the player discards a card this way, they draw a card. If the player doesn't discard a card this way, they
  // mill a card." (Game#drawReplaced 'discard_draw')
  [/^if a player would draw a card except the first one they draw in each of their draw steps, that player discards a card instead\. if the player discards a card this way, they draw a card\. if the player doesn'?t discard a card this way, they mill a card$/, () => ({ who: 'any', cond: null, may: false, effect: 'discard_draw', exceptDS: true })],
  // T326 (Forbidden Crypt): "If you would draw a card, return a card from your graveyard to your hand instead. If you can't, you lose the game."
  [/^if you would draw a card, return a card from your graveyard to your hand instead\. if you can'?t, you lose the game$/, () => ({ who: 'you', cond: null, may: false, effect: 'regrow_or_lose' })],
  [/^if you would draw a card while your library has no cards in it, skip that draw instead$/, () => ({ who: 'you', cond: 'no_library', may: false, effect: 'skip' })],
  [/^if you would draw a card while you have no cards in hand, draw (\w+) cards instead$/, m => (num(m[1]) ? { who: 'you', cond: 'no_hand', may: false, effect: 'draw', n: num(m[1]), lose: 0 } : null)],
  [/^if you would draw a card while you have no cards in hand, instead you draw (\w+) cards and you lose (\w+) life$/, m => (num(m[1]) && num(m[2]) ? { who: 'you', cond: 'no_hand', may: false, effect: 'draw', n: num(m[1]), lose: num(m[2]) } : null)],
];
// keywords whose reminder line the data sometimes files as a replacement: the keyword's own code runs them
const KW_LINE = /^(devour|dredge|unleash|riot|bloodthirst|graft|modular|amplify|fading|vanishing|sunburst|tribute|fabricate|ravenous|infect|wither|hideaway|totem armor|umbra armor)\b/;

const OPENING = /^if (?:this card|~) is in your opening hand(,? and you'?re not the starting player)?, you may begin the game with (?:it|this card|~|him|her) on the battlefield( with an? ([a-z]+) counter on it)?(\. if you do, exile a card from your hand)?/;
/** One replacement ability, read: { form, cls, … } (cached on the ability). `def` is the card (null: read without it). */
// e3 (Frankenstein's Monster): "As this creature enters, exile X creature cards from your graveyard. If you can't, put this creature into
// its owner's graveyard instead of onto the battlefield. For each creature card exiled this way, this creature enters with a +2/+0, +1/+1,
// or +0/+2 counter on it.": Game#move exiles them as it would enter (or puts it into the graveyard instead, 614.1c / 614.12), Game#_entered
// puts one counter of a chosen kind per card (opts.gyExiled). Returns { kinds } for such a card (cached on def), else null.
const GY_EXILE_ENTER = /(?:^|\n)as this creature enters, exile x creature cards from your graveyard\. if you can'?t, put this creature into its owner'?s graveyard instead of onto the battlefield\.(?:\n| )for each creature card exiled this way, this creature enters with an? ((?:[+-]\d+\/[+-]\d+, )*[+-]\d+\/[+-]\d+,? or [+-]\d+\/[+-]\d+) counter on it\.?(?:\n|$)/;
function gyExileEnter(def) {
  if (!def) return null;
  if (def._gyEE === undefined) { const m = GY_EXILE_ENTER.exec(lc(def.text || '')); def._gyEE = m ? { kinds: m[1].split(/,? or |, /).map(x => x.trim()).filter(Boolean) } : null; }
  return def._gyEE;
}
function gyExileEnterText(t) { return /^as this creature enters, exile x creature cards from your graveyard\. if you can'?t, put this creature into its owner'?s graveyard instead of onto the battlefield\.?$/.test(t) || /^for each creature card exiled this way, this creature enters with an? (?:[+-]\d+\/[+-]\d+,? (?:or )?)+counter on it\.?$/.test(t); }
function read(rec, def) {
  const a = rec && rec.a;
  if (!a) return { form: 'unread', unread: '(no ability)' };
  if (def && gyExileEnter(def) && gyExileEnterText(lc(a.text).trim())) return { form: 'by', by: 'gy_exile_enter', cls: { kind: 'read_elsewhere' } };   // e3 (Frankenstein's Monster): Game#move / Game#_entered
  const key = lc(a.text).length + '|' + ((def && def.name) || '');
  if (require('./draft').isRule(a)) return { form: 'by', by: 'draft', cls: { kind: 'read_elsewhere' } };
  if ((a.effects || []).some(x => x && x.op === 'skip_step' && (r => r && r.form === 'static' && r.may)(require('./skip_step').read(x, a, def)))) return { form: 'by', by: 'skip_step', cls: { kind: 'read_elsewhere' } };   // e3e415 (Fasting): Game#skipsStep (def.skipStatic may)   // e3e415 (Agent of Acquisitions: "Instead of drafting a card from a booster pack, …"): a draft rule (read/draft.js), nothing in a game
  if (def && def.isPermanent && COUNTER_EXILE.test(lc(a.text).trim().replace(/\s+/g, ' '))) return { form: 'counter_exile_play', cls: { kind: 'read_elsewhere' } };   // T326 (Guile): Table#counter counterExilePlay
  if (def && def.isPermanent === false && GATHER.test(lc(a.text).trim().replace(/\s+/g, ' '))) return { form: 'enter_gather_turn', cls: { kind: 'read_elsewhere' } };   // T326 (Gather Specimens): Game#cast enterGatherTurn
  if (def && def.isPermanent === false && NONBASIC_C_TURN.test(lc(a.text).trim().replace(/\s+/g, ' '))) return { form: 'nonbasic_c_turn', cls: { kind: 'read_elsewhere' } };   // e3e415 (Pale Moon): Game#cast landManaTurns nonbasic
  if (def && def.isPermanent === false && DONT_BLINK.test(lc(a.text).trim().replace(/\s+/g, ' '))) return { form: 'enter_shuffle_turn', cls: { kind: 'read_elsewhere' } };   // T326 (Don't Blink): Game#cast enterShuffleTurn
  if (a.rdRep && (a.rdRep.repKey === key || !def)) return a.rdRep;
  const rd = one(rec, def);
  rd.repKey = key;
  Object.defineProperty(a, 'rdRep', { value: rd, enumerable: false, writable: true, configurable: true });
  return rd;
}
function one(rec, def) {
  const a = rec.a, effs = a.effects || [];
  let t = PD.norm(a.text, def).replace(MN.HEAD, MN.cut).trim().replace(/\.$/, '');
  // T316: a legendary card's short name before " the " ("Saskia" for Saskia the Unyielding) is the card itself too
  if (def && def.name && / the /.test(def.name) && (def.isLegendary || (def.supertypes && def.supertypes.has && def.supertypes.has('legendary')))) { const sh = lc(String(def.frontName || def.name).split(' // ')[0].split(' the ')[0]); if (sh.length > 2 && !/,/.test(sh)) t = t.replace(new RegExp('\\b' + sh.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '~'); }
  const ev = lc(a.replaces && a.replaces.event);
  let m;
  // c5c34c (Kira Nerys, Firebrand): "If a creature you control would enter while you control an attacking creature, instead it enters
  // tapped and attacking" (Game#rules enterAttacking, Game#move; ahead of the enters-tapped forms below)
  if (/^if a creature you control would enter while you control an attacking creature, instead it enters tapped and attacking$/.test(t) && def && def.isPermanent !== false) return { form: 'enter_attacking', cls: { kind: 'enter_attacking' } };
  // c5c34c (Forger's Foundry): "When you spend this mana to cast an instant or sorcery spell with mana value 3 or less, you may exile that
  // spell instead of putting it into its owner's graveyard as it resolves." (Game#resolve, obj.paidWith)
  if (/^when you spend this mana to cast an instant or sorcery spell with mana value (\d+) or less, you may exile that spell instead of putting it into its owner'?s graveyard as it resolves$/.test(t) && def && def.isPermanent) { for (const y of effs) if (y && typeof y === 'object') Object.defineProperty(y, 'rdBy', { value: 'replacement', configurable: true, writable: true, enumerable: false }); return { form: 'foundry', mvMax: +/mana value (\d+)/.exec(t)[1], cls: { kind: 'read_elsewhere' } }; }
  // c5c34c (Deification): "As long as you control a creature, if damage dealt to a planeswalker you control of the chosen type would
  // result in all loyalty counters on it being removed, instead all but one of those counters are removed." (Game#deifyKeep)
  if (/^as long as you control a creature, if damage dealt to a planeswalker you control of the chosen type would result in all loyalty counters on it being removed, instead all but one of those counters are removed$/.test(t) && def && def.isPermanent) { for (const y of effs) if (y && typeof y === 'object') Object.defineProperty(y, 'rdBy', { value: 'replacement', configurable: true, writable: true, enumerable: false }); return { form: 'deify', cls: { kind: 'read_elsewhere' } }; }
  // b25 (Phytohydra): "If damage would be dealt to this creature, put that many +1/+1 counters on it instead." (Game#damage: a
  // replacement, not a prevention, so it applies to damage that can't be prevented too, 615.1)
  { const m = /^if damage would be dealt to (?:this creature|~), put that many (\+1\/\+1|-1\/-1|[a-z]+) counters on (?:it|~|this creature) instead$/.exec(t); if (m && def && def.isPermanent !== false) return { form: 'dmg_own_counters', dmgOwnCounters: m[1], cls: { kind: 'read_elsewhere' } }; }
  // tw a24 (Soul-Scar Mage): "If a source you control would deal noncombat damage to a creature an opponent controls, put that many
  // -1/-1 counters on that creature instead." (Game#ncWither: the damage is dealt as -1/-1 counters, as wither's is, 702.80)
  if (/^if a source you control would deal noncombat damage to a creature an opponent controls, put that many -1\/-1 counters on that creature instead$/.test(t) && def && def.isPermanent !== false) return { form: 'dmg_nc_wither', cls: { kind: 'read_elsewhere' } };
  // T326 (Delaying Shield): "If damage would be dealt to you, put that many delay counters on this enchantment instead." (Game#dmgExileGyInstead)
  { const m = /^if damage would be dealt to you, put that many ([a-z]+) counters on (?:this (?:enchantment|artifact|permanent)|~) instead$/.exec(t); if (m && def && def.isPermanent !== false) return { form: 'dmg_self_counters', dmgCounters: m[1], cls: { kind: 'read_elsewhere' } }; }
  // T215: replacements another part already plays, whose record the data also keeps: Krark's Thumb (read/flip_coin.js def.coinThumb,
  // filter.js flipCoins), "If a player / an opponent would begin an extra turn, that player skips that turn instead" (Gerrard's
  // Hourglass Pendant, Ugin's Nexus: read/skip_step.js def.skipStatic, Table#seatTurn), a buyback line (keyword:buyback, K2)
  // T326 (Enduring Angel): "If your life total would be reduced to 0 or less, instead transform this creature and your life total
  // becomes 3. Then if this creature didn't transform this way, you lose the game." (def.lifeZeroTransform; Game#lifeZero): its
  // steps (the transform, the branch, the loss) are this reading's
  if ((m = /^if your life total would be reduced to 0 or less, instead transform (?:~|this creature) and your life total becomes (\d+)\. then if (?:~|this creature) didn'?t transform this way, you lose the game$/.exec(t)) && def && def.lifeZeroTransform === +m[1]) {   // (cards.js sets the flag: a reading is cached on the ability)
    const fl = ys => { for (const y of ys || []) if (y && typeof y === 'object') { Object.defineProperty(y, 'rdBy', { value: 'replacement', configurable: true, writable: true, enumerable: false }); fl(y.sub); } }; fl(effs);
    return { form: 'by', by: 'life_zero', cls: { kind: 'read_elsewhere' } };
  }
  // T326 (The Valeyard): "If an opponent would face a villainous choice, they face that choice an additional time." (read/extra_trigger.js
  // villain_extra; Game#rules villainExtra, effects.js villain)
  if (/^if an opponent would face a villainous choice, they face that choice an additional time$/.test(t) && effs.length && effs.every(x => x && x.op === 'extra_trigger')) return { form: 'by', by: 'extra_trigger', cls: { kind: 'villain_extra' } };
  // "You draw cards from the bottom of your library rather than the top" (River Song): read/draw.js rd.bottom, Game#draw
  if (/^you draw cards from the bottom of your library rather than the top$/.test(t) && effs.length && effs.every(x => x && x.op === 'draw')) return { form: 'by', by: 'draw', cls: { kind: 'read_elsewhere' } };
  // e3e415 (Retriever Phoenix): "As long as this card is in your graveyard, if you would learn, you may instead return this card to the battlefield": learn's own (effects.js rummage, read/reanimate.js learnRep)
  if (/^as long as this card is in your graveyard, if you would learn, you may instead return this card to the battlefield$/.test(t) && (a.effects || []).some(x => x && x.op === 'reanimate')) return { form: 'by', by: 'learn', cls: { kind: 'read_elsewhere' } };
  if (/^if you would flip a coin, instead flip two coins and ignore one$/.test(t) && def && def.coinThumb) return { form: 'by', by: 'flip_coin', cls: { kind: 'read_elsewhere' } };
  if (/^(?:[a-z' -]+ — )?the first time you flip one or more coins each turn, those coins come up heads and you win those flips$/.test(t) && def && def.coinFirstHeads) return { form: 'by', by: 'flip_coin', cls: { kind: 'read_elsewhere' } };   // e2 (Edgar, King of Figaro)
  if (/^if (?:a player|an opponent) would begin an extra turn, that player skips that turn instead$/.test(t) && def && (def.skipStatic || []).some(r => r.step === 'extra_turn' && r.who === (/^if a player/.test(t) ? 'all' : r.who))) return { form: 'by', by: 'skip_step', cls: { kind: 'read_elsewhere' } };
  if (/^buyback \{[^}]*\}$/.test(t) && def && def.keywords && def.keywords.has && def.keywords.has('buyback')) {
    for (const x of effs) if (x && typeof x === 'object' && x.op) { if (!x.rd) { try { const R = require('./' + x.op); if (R && R.read) R.read(x, a, def); } catch (_) { /* no reader */ } } Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'keyword:buyback' }, enumerable: false, writable: true, configurable: true }); }
    return { form: 'keyword', keyword: 'buyback', cls: { kind: 'read_elsewhere' } };
  }
  // T238: a land's mana replaced for every player ("If a land is tapped for two or more mana, it produces {C} instead of any other
  // type and amount", Damping Sphere): a table lock (read/restriction.js land_mana) Game#sources applies
  if (/^if tapped for mana, [a-z]+ produce \{/.test(t) && require('./restriction').locksIn(a.text).some(l => l.kind === 'land_mana')) return { form: 'by', by: 'restriction', cls: { kind: 'read_elsewhere' } };   // t326 (Reality Twist)
  if (/^if (?:a|a basic) land(?: you control)? is tapped for (?:two or more )?mana, it produces /.test(t) && require('./restriction').locksIn(a.text).some(l => l.kind === 'land_mana')) return { form: 'by', by: 'restriction', cls: { kind: 'read_elsewhere' } };
  // K4: "~ enters prepared" (722.3a): cards.js def.entersPrepared, Game#move (keyword.js SPECIAL.prepared)
  if (/^~ enters prepared$/.test(t) && def && def.layout === 'prepare') return { form: 'by', by: 'prepared', cls: { kind: 'read_elsewhere' } };
  // T39: "As this creature transforms into <this face>, you get an emblem with "…"" (Super Nova): Game#transform runs the
  // effects as this face turns up (no stack); each must be an emblem grant_ability reads. Other "as … transforms into"
  // riders (choose an opponent, attach, become a copy) stay unread.
  if (/^as ~ transforms into ~, you get an emblem with "[^"]+"$/.test(t) && effs.length && effs.every(e => { if (!e || e.op !== 'grant_ability') return false; let r = null; try { r = require('./grant_ability').read(e, a, def); } catch (_) { r = null; } return !!r && r.form === 'emblem' && !r.unread; }))
    return { form: 'as_transform', cls: { kind: 'read_elsewhere' } };
  // c5c34c (Olag, Ludevic's Hubris): "As this creature transforms into Olag, …, it becomes a copy of a creature card exiled with it, except …. Put
  // a number of +1/+1 counters on Olag equal to the number of creature cards exiled with it.": Game#transform runs both as it turns up
  // (read/copy_permanent.js 'become_exiled', read/put_counter.js 'as_transform_self')
  if (/^as (?:this creature|~) transforms into [^,]+(?:, [^,]+)?, it becomes a copy of a creature card exiled with it, except .+\. put a number of \+1\/\+1 counters on [a-z~ ,']+ equal to the number of creature cards exiled with it$/.test(t) && effs.length === 2 && effs[0] && effs[0].op === 'clone' && effs[1] && effs[1].op === 'put_counter')
    return { form: 'as_transform', cls: { kind: 'read_elsewhere' } };
  // T326 (Tibalt, Cosmic Impostor): "As Tibalt enters, you get an emblem with "…"": Game#_entered runs the emblem's grant as it enters
  // (no stack), each effect an emblem grant_ability reads
  if (/^as ~ enters(?: the battlefield)?, you get an emblem with "[^"]+"$/.test(t) && effs.length && effs.every(e => { if (!e || e.op !== 'grant_ability') return false; let r = null; try { r = require('./grant_ability').read(e, a, def); } catch (_) { r = null; } return !!r && r.form === 'emblem' && !r.unread; }))
    return { form: 'as_enter_emblem', cls: { kind: 'read_elsewhere' } };
  // trip3 (Shinryu, Transcendent Rival): "As this creature transforms into Shinryu, choose an opponent.": Game#transform runs the
  // choice (read/choose.js player keep) as this face turns up
  if ((m => m && (m[1] === '~' || m[1] === String(def && def.name || '').split(',')[0].toLowerCase()))(/^as (?:this creature|~) transforms into ([^,]+), choose an opponent$/.exec(t)) && effs.length === 1 && effs[0] && effs[0].op === 'choose' && (() => { const r = require('./choose').read(effs[0], a, def); return !!r && r.form === 'player' && r.keep; })()) return { form: 'as_transform', cls: { kind: 'read_elsewhere' } };
  // T326: "As this permanent transforms into Curse of Leeches, attach it to a player." (a daybound Curse): Game#transform runs the
  // attach (read/attach.js player_choose) as the Aura face turns up; the player is chosen like a cast curse's (not targeted)
  if ((m => m && (m[1] === '~' || m[1] === String(def && def.name || '').split(' // ')[0].toLowerCase()))(/^as (?:this permanent|~) transforms into ([^,]+), attach it to a player$/.exec(t)) && effs.length === 1 && effs[0] && effs[0].op === 'attach' && def && def.isAura) return { form: 'as_transform', cls: { kind: 'read_elsewhere' } };
  // T326: "As this Equipment becomes attached to a creature, choose a color. Equipped creature gets +2/+0 and has protection from
  // the last chosen color." (Sanctuary Blade): the choice is made as it becomes attached (Game#attachCheck o.chosenColor); the
  // sentences after it are a static ability (parse moves the record to def.statics; read/grant_keyword.js protChoose)
  // trip3 (Psychic Paper): "As this Equipment becomes attached to a creature, choose a creature card name and a creature type.": chosen
  // as it attaches (Game#attachCheck); the static names and types its host by them (read/change_type.js '$name' / '$type')
  if (/^as (?:this equipment|~) becomes attached to a creature, choose a creature card name and a creature type$/.test(t) && effs.length === 2 && effs.every(e => e && e.op === 'choose')) return { form: 'attach_choose', attachChoose: 'name_type', cls: { kind: 'read_elsewhere' } };
  if (/^as (?:this equipment|~) becomes attached to a creature, choose a colou?r\b/i.test(t) && effs.length && effs.every(e => e && (e.op === 'pump' || (e.op === 'grant_keyword' && e.rd && e.rd.protChoose === 'colour')))) return { form: 'attach_choose', attachChoose: 'colour', cls: { kind: 'read_elsewhere' } };
  // T326: "If ~ would deal combat damage to a player, instead put that many +1/+1 counters on ~ and that player mills that many
  // cards" (Szadek, Lord of Secrets): Game's combat damage step (def.rdReps.dmgToCounters); its put_counter and mill are this one's
  // T326 (Sekki, Seasons' Guide): "If damage would be dealt to ~, prevent that damage, remove that many +1/+1 counters from ~, and
  // create that many 1/1 colorless Spirit creature tokens" (Game#damageCreature, def.rdReps.dmgSpirits)
  // T326 (Wolverine, Fierce Fighter): "If damage would be dealt to ~, instead that damage is dealt, but all other damage already dealt
  // to him is healed" (Game#markDamage, def.rdReps.dmgHeal)
  // T326 (Glimpse the Cosmos): "If you cast this card this way and it would be put into your graveyard, exile it instead": its
  // graveyard cast's (read/cost.js castSelf gyExile; Game#cast stackGyExile)
  if (/^if you cast (?:this card|it) this way and it would be put into your graveyard, exile it instead$/.test(t) && def && def.castSelfGyExile) return { form: 'by', by: 'cast_self', cls: { kind: 'read_elsewhere' } };
  // T326 (Ashiok, Wicked Manipulator): "If you would pay life while your library has at least that many cards in it, exile that many
  // cards from the top of your library instead" (Game#loseLife with info.pay, def.rdReps.payLifeExile)
  if (/^if you would pay life while your library has at least that many cards in it, exile that many cards from the top of your library instead$/.test(t) && def && def.isPermanent !== false) return { form: 'pay_life_exile', cls: { kind: 'read_elsewhere' } };
  if (/^if damage would be dealt to ~, instead that damage is dealt, but all other damage already dealt to (?:him|her|it|them) is healed$/i.test(t)) return { form: 'dmg_heal', cls: { kind: 'read_elsewhere' } };
  // T326 (Dralnu, Lich Lord): "If damage would be dealt to ~, sacrifice that many permanents instead" (Game#dmgSacNow from
  // damageCreature and combat's markDamage, def.rdReps.dmgSac): no damage is dealt; its controller sacrifices that many
  if (/^if damage would be dealt to ~, sacrifice that many permanents instead$/i.test(t)) return { form: 'dmg_sac', cls: { kind: 'read_elsewhere' } };
  if (/^if damage would be dealt to ~, prevent that damage, remove that many \+1\/\+1 counters from ~, and create that many 1\/1 colorless spirit creature tokens$/i.test(t)) return { form: 'dmg_spirits', cls: { kind: 'read_elsewhere' } };
  // e3e415 (Magma Pummeler): "If damage would be dealt to ~ while it has a +1/+1 counter on it, prevent that damage and remove that many
  // +1/+1 counters from it. When one or more counters are removed from ~ this way, it deals that much damage to any target." (Game#damageCreature,
  // def.rdReps.dmgPummel: the counters removed, as many as it has, and a reflexive trigger for that many)
  if (/^if damage would be dealt to ~ while it has a \+1\/\+1 counter on it, prevent that damage and remove that many \+1\/\+1 counters from it\. when one or more counters are removed from ~ this way, it deals that much damage to any target$/i.test(t)) return { form: 'dmg_pummel', cls: { kind: 'read_elsewhere' } };
  // e2 (Undead Alchemist): "If a Zombie you control would deal combat damage to a player, instead that player mills that many cards":
  // Game's combat damage step (def.rdReps.dmgMillSub, 614.1a): no damage is dealt; its mill is this one's
  { const zm = /^if an? ([a-z]+) you control would deal combat damage to a player, instead that player mills that many cards$/i.exec(t);
    if (zm && def && def.isPermanent !== false) return { form: 'dmg_mill_sub', dmgMillSub: zm[1].toLowerCase(), cls: { kind: 'read_elsewhere' } }; }
  if (/^if ~ would deal combat damage to a player, instead put that many \+1\/\+1 counters on ~ and that player mills that many cards$/i.test(t)) return { form: 'dmg_to_counters', dmgToCounters: { kind: '+1/+1', mill: true }, cls: { kind: 'read_elsewhere' } };
  // damage prevented or redirected: the prevention reader's (def.rdPrev)
  if (PD.VERB.test(t) && /\bdamage\b/.test(t)) {
    const pe = effs.find(x => x.op === 'prevent_damage');
    const pr = pe ? PD.read(pe, a, def) : PD.readLine(a.text, def);
    if (pr && !pr.unread && (pr.form === 'static' || pr.form === 'floor')) return { form: 'prevent', cls: { kind: 'read_elsewhere' } };
    if (!effs.some(x => x.op === 'damage')) return { form: 'unread', unread: t };
  }
  // "If this card is in your opening hand [and you're not the starting player], you may begin the game with it on the
  // battlefield [with a <kind> counter on it]. [If you do, exile a card from your hand.]" (Game#openingHandActions)
  // T221: "You gain life rather than lose life from radiation" (Strong, the Brutish Thespian): Game#radStep, its controller only
  if (/^you gain life rather than lose life from radiation$/.test(t)) return { form: 'rad_gain', cls: { kind: 'read_elsewhere' } };
  if (require('./draw').cryptOf(t)) return { form: 'crypt', cls: { kind: 'read_elsewhere' } };   // c5c34c (Breathstealer's Crypt): Game#draw
  if ((m = OPENING.exec(t))) return { form: 'opening_hand', openingHand: { notStarting: !!m[1], counter: m[3] || null, exileOne: !!m[4] }, cls: { kind: 'read_elsewhere' } };
  for (const [re, f] of GY) if ((m = re.exec(t))) { const gy = f(m); if (gy) return { form: 'gy', gy, cls: { kind: 'read_elsewhere' } }; }
  // T92: the same zone change with something more done by the replacement's controller: "instead exile that card and create a 2/2
  // black Zombie creature token" (Kalitas: part of the replacement, 614.1a), "exile it instead. When you do, create ..." (Head of
  // the Hunt, Nemata: a reflexive trigger, 603.12). The extra is the data's other effects; only a token for you or a fixed life
  // gain for you is read (Ravenous Slime's "counters equal to that creature's power" is not: unread).
  if ((m = RIDER.exec(t))) {
    let extra = effs.filter(x => x && x.op !== 'exile');
    // T283: the data files the paid rider as one branch "When you do, you may pay {2}. If you do" around the token: its effects are the rider's
    if (m[6]) extra = extra.length === 1 && extra[0].op === 'branch' && (extra[0].sub || []).length && new RegExp('^when you do, you may pay ' + m[6].replace(/[{}]/g, '\\$&') + '\\. if you do$', 'i').test(String((extra[0].condition && extra[0].condition.text) || '').trim()) ? extra[0].sub : [];
    // T316: "put a number of +1/+1 counters equal to that creature's power on ~" (Ravenous Slime): on the replacement's source, the
    // exiled creature's power as it last existed on the battlefield (Game#move runs the rider with ctx.evt.obj = it; filter.js thatEvt, lastPower)
    const ok = extra.length && extra.every(x => (x.op === 'create_token' && (!x.target || x.target.who === 'you')) || (x.op === 'gain_life' && x.n && x.n.kind === 'fixed' && (!x.target || x.target.who === 'you'))
      || (x.op === 'put_counter' && /^put a number of /.test(m[5] || '') && (selfTgt(x) || (x.target && /^(?:you|any)$/.test(x.target.who) && x.target.object && x.target.object.or_self && Object.keys(x.target.object).length === 1)) && x.n && x.n.kind === 'variable' && /^equal to that creature's power$/i.test(String(x.n.formula || '').trim())));
    if (ok && effs.some(x => x && x.op === 'exile')) return { form: 'gy', gy: Object.assign({ what: m[3], other: m[1] === 'another', nontoken: !!m[2], ctl: !m[4] ? 'any' : / you /.test(m[4]) ? 'you' : 'opp', from: 'battlefield', to: 'exile', rider: m[5] ? 'now' : 'reflexive' }, m[6] ? { pay: m[6].toUpperCase() } : {}), cls: { kind: 'read_elsewhere' } };
  }
  // T326 (Darigaaz Reincarnated): "If ~ would die, instead exile it with three egg counters on it." (Game#move gzCounter, n of them)
  // (its first name for the card, "Darigaaz")
  if ((m = /^if (~|[a-z'-]+) would die, instead exile it with (a|an|one|two|three|four|five|six|\d+) ([a-z]+) counters? on it$/.exec(t)) && (m[1] === '~' || m[1] === lc(String((def && def.name) || '').split(/[ ,]/)[0])) && effs.some(x => x && x.op === 'exile') && (m = [m[0], m[2], m[3]])) {
    const n = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }[m[1]] || +m[1];
    if (n > 0) return { form: 'gy', gy: { what: 'self', from: 'battlefield', to: 'exile', counter: m[2], counterN: n, dies: true }, cls: { kind: 'read_elsewhere' } };
  }
  // c5c34c (Firestorm Phoenix): "If ~ would die, return it to its owner's hand instead. Until that player's next turn, that player plays
  // with that card revealed in their hand and can't play it.": that card is banned until its owner's next turn (Game#move playLock,
  // Table castBans obj); the reveal is information only (read/reveal.js card_revealed)
  if (/^if ~ would die, return it to its owner'?s hand instead\. until that player'?s next turn, that player plays with that card revealed in their hand and can'?t play it$/.test(t)) return { form: 'gy', gy: { what: 'self', from: 'battlefield', to: 'hand', playLock: true }, cls: { kind: 'read_elsewhere' } };
  // T221: the same rider on the permanent itself: "If ~ would be put into a graveyard from the battlefield, instead exile it and take
  // an extra turn after this one" (Ugin's Nexus; 614.1a, done by its controller as the replacement)
  if ((m = /^if ~ would (?:die|be put into a graveyard from the battlefield), instead exile it and (create [^.]+|you gain \w+ life|take an extra turn after this one)$/.exec(t))) {
    const extra = effs.filter(x => x && x.op !== 'exile');
    const ok = extra.length && extra.every(x => (x.op === 'create_token' && (!x.target || x.target.who === 'you')) || (x.op === 'gain_life' && x.n && x.n.kind === 'fixed' && (!x.target || x.target.who === 'you')) || (x.op === 'extra_turn' && (!x.target || x.target.who === 'you') && /^take an extra turn after this one$/i.test(String(x.text || '').trim().replace(/\.$/, ''))));
    if (ok && effs.some(x => x && x.op === 'exile')) return { form: 'gy', gy: { what: 'self', from: 'battlefield', to: 'exile', rider: 'now' }, cls: { kind: 'read_elsewhere' } };
  }
  for (const [re, f] of DRAW) if ((m = re.exec(t))) { const draw = f(m); if (draw && draw.playEach) { if (EACH_PLAY.test(lc(def && def.text))) draw.play = 'while'; delete draw.playEach; } if (draw) return { form: 'draw', draw, cls: { kind: 'read_elsewhere' } }; }
  // P22b: "if a creature [dealt damage this way / by ~ this turn] / that creature would die [this turn], exile it instead"
  // T92: "if a creature an opponent controls would die this turn, exile it instead" (Malicious Eclipse): 'all', opponents' only
  // T147: "that creature or planeswalker" (Blitz of the Thunder-Raptor, Bouncer's Beatdown), "a permanent dealt damage this way"
  // (Underworld Fires), a spell's "a permanent dealt damage by ~" (Torch the Tower: the spell's own damage, as "this way"); only
  // creatures and planeswalkers can be dealt lethal damage, and effects.js dealOne marks both
  if ((m = /^if (a creature|a creature an opponent controls|that creature|that creature or planeswalker|a (?:creature|permanent) dealt damage this way|a creature dealt damage by ~ this turn|a creature dealt damage by enchanted creature this turn|a permanent dealt damage by ~) would die( this turn)?, exile it instead$/.exec(t))) {
    // (e3e415 Kumano's Blessing: 'by_host', the Aura's host as the source: Game#move dieByHost)
    if (/by enchanted creature/.test(m[1])) return !m[2] && def && def.isAura ? { form: 'die_exile', dieExile: { who: 'by_host' }, cls: { kind: 'read_elsewhere' } } : null;
    const spell = !!def && def.isPermanent === false, who = /by ~/.test(m[1]) ? (spell && m[2] ? 'this_way' : /^a permanent/.test(m[1]) ? null : 'by_self') : /this way/.test(m[1]) ? 'this_way' : /^that/.test(m[1]) ? 'that' : 'all';
    if (who === 'by_self' ? !m[2] && !spell : m[2] && spell) return { form: 'die_exile', dieExile: Object.assign({ who }, / an opponent controls$/.test(m[1]) ? { opp: true } : {}), cls: { kind: 'read_elsewhere' } };
  }
  if (/^if ~ would be destroyed, regenerate it$/.test(t)) return { form: 'regen_auto', cls: { kind: 'read_elsewhere' } };
  // e3 (Crackling Emergence): "If enchanted land would be destroyed, instead sacrifice this Aura and that land gains indestructible
  // until end of turn" (Game#umbraSave; read/sacrifice_forced.js auraSaveOf)
  if (/^if enchanted (?:land|creature|permanent) would be destroyed, instead sacrifice (?:this aura|~) and that (?:land|creature|permanent) gains indestructible until end of turn$/.test(t)) return { form: 'aura_save', cls: { kind: 'read_elsewhere' } };
  // c5c34c (Dr. McCoy, Surly Surgeon): "If another creature you control with a +1/+1 counter on it would be destroyed, instead remove all
  // +1/+1 counters from it and all damage already dealt to it is healed" (Game#counterSave; read/remove_counter.js counterSaveOf)
  if (require('./remove_counter').SAVE_RE.test(t + '.') && require('./remove_counter').counterSaveOf(def)) return { form: 'counter_save', cls: { kind: 'read_elsewhere' } };
  // c5c34c (Bösium Strip): "If a spell cast this way would be put into a graveyard, exile it instead.": the exile after a spell its permission
  // cast from the top of the graveyard (read/play_from_zone.js gyTop: info.exileAfter)
  if (/^if a spell cast this way would be put into a graveyard, exile it instead$/.test(t) && def && (def.activated || []).some(r => r && r.a && /\buntil end of turn, you may cast instant and sorcery spells from the top of your graveyard\b/i.test(String(r.a.text || '')))) return { form: 'gy_top_exile', cls: { kind: 'read_elsewhere' } };
  /* c5c34c (Aquamorph Entity): "As this creature enters or is turned face up, it becomes your choice of 5/1 or 1/5.": the data's two
     records, one per event; each a choice of its controller's (614.12), each option a base size on itself (read/set_pt.js SIZE_CHOICE) */
  if (require('./set_pt').SIZE_CHOICE.test(t) && effs.length === 1 && effs[0].op === 'modal' && effs[0].modes && Array.isArray(effs[0].modes.options) && effs[0].modes.options.length === 2 && effs[0].modes.options.every(o => { const L = [].concat(o); return L.length === 1 && L[0] && L[0].op === 'set_pt' && L[0].pump; })) {
    const ev = rec && rec.a && rec.a.replaces ? rec.a.replaces.event : (rec && rec.replaces && rec.replaces.event);
    if (ev === 'turned_face_up') return { form: 'face_up', cls: { kind: 'read_elsewhere' } };
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  }
  if (/\bas (?:~|it) is turned face up\b/.test(t)) return { form: 'face_up', cls: { kind: 'read_elsewhere' } };
  // run as it enters: the hideaway exile, "enters with N counters", "enters tapped"
  if (/^hideaway \d+\b/.test(t) && effs.some(e => e.op === 'exile')) return { form: 'hideaway', simple: true, cls: { kind: 'read_elsewhere' } };
  // trip3 (Dermotaxi): "Imprint — As this Vehicle enters, exile a creature card from a graveyard.": the exile, run as it enters
  // (read/exile.js form 'replace', marks: the card is linked to it, 607.2a)
  if (/^(?:imprint — )?as (?:~|this [a-z]+) enters, exile an? (?:[a-z]+ |instant or sorcery )?card from (?:a|your|an opponent's) graveyard\.?$/.test(t) && effs.length === 1 && effs[0].op === 'exile') return { form: 'enters_exile', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 (Phyrexian Processor): "As ~ enters, pay any amount of life." (read/lose_life.js any_amount entering), run as it enters
  // e2 (Indominus Rex, Alpha): "As ~ enters, discard any number of creature cards. It enters with a flying counter on it if a card
  // discarded this way has flying. The same is true for first strike, …": the discard and one counter of each listed keyword a
  // discarded card has, as it enters (Game#entersDiscardKw); the data's discard and counter steps are this reading's
  { const ik = /^as ~ enters, discard any number of creature cards\. it enters with an? ([a-z ]+?) counter on it if a card discarded this way has \1\. the same is true for (.+)$/.exec(t);
    const KWC = ['flying', 'first strike', 'double strike', 'deathtouch', 'hexproof', 'haste', 'indestructible', 'lifelink', 'menace', 'reach', 'trample', 'vigilance'];
    const kws = ik ? [ik[1]].concat(ik[2].split(/,? and |, /).map(x => x.trim()).filter(Boolean)) : null;
    if (kws && kws.every(k => KWC.includes(k)) && effs.length && effs.every(x => x && (x.op === 'discard' || x.op === 'put_counter'))) {
      for (const y of effs) Object.defineProperty(y, 'rdBy', { value: 'replacement', configurable: true, writable: true, enumerable: false });
      return { form: 'enters_discard_kw', kws, simple: true, cls: { kind: 'read_elsewhere' } }; } }
  // T326 (Sin, Unending Cataclysm): "As ~ enters, remove all counters from any number of artifacts, creatures, and enchantments. ~ enters
  // with X +1/+1 counters on it, where X is twice the number of counters removed this way.": chosen and done as it enters
  // (Game#entersStrip); the data's remove and counter steps are this reading's
  if (/^as ~ enters, remove all counters from any number of artifacts, creatures, and enchantments\. ~ enters with x \+1\/\+1 counters on it, where x is twice the number of counters removed this way\.?$/.test(t) && effs.length === 2 && effs.every(x => x && (x.op === 'remove_counter' || x.op === 'put_counter'))) {
    for (const y of effs) Object.defineProperty(y, 'rdBy', { value: 'replacement', configurable: true, writable: true, enumerable: false });
    return { form: 'enters_strip', mult: 2, types: ['artifact', 'creature', 'enchantment'], simple: true, cls: { kind: 'read_elsewhere' } }; }
  if (/^as ~ enters, pay any amount of life\.?(?: the amount you pay can'?t be more than the total number of (white|blue|black|red|green) nontoken permanents your opponents control plus the total number of \1 cards in their graveyards\.?)?$/.test(t) && effs.length === 1 && effs[0].op === 'lose_life')   // (e3e415 Nameless Race: the cap, read/lose_life.js capCol)
    return { form: 'enters_pay_life', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 (Lich): "As ~ enters, you lose life equal to your life total." (read/lose_life.js lose_all), run as it enters
  // trip3 (Deadpool, Trading Card): "As ~ enters, you may exchange his text box and another creature's." (614.12, done as it enters:
  // read/change_type.js 'text_box_swap' self; effects.js; text-fx.js boxSwap, for good)
  if (/^as ~ enters, you may exchange (?:his|her|its|their) text box and another creature's$/.test(t) && effs.length === 1 && effs[0].op === 'change_type') return { form: 'enters_box_swap', simple: true, cls: { kind: 'read_elsewhere' } };
  // e3 (Land Equilibrium): "If an opponent who controls at least as many lands as you do would put a land onto the battlefield, that
  // player instead puts that land onto the battlefield then sacrifices a land of their choice." (Game#_entered landEquilibrium)
  if (LAND_EQ.test(t)) return { form: 'land_equilibrium', cls: { kind: 'read_elsewhere' } };
  // c5c34c (Devouring Hellion, Shimatsu the Bloodcloaked): the sacrifice and the counters, as it enters (Game#_entered sacAnyEnter)
  if (require('./sacrifice_forced').SAC_ANY.test(t.replace(/^as ~ enters\b/, 'as ~ enters')) && effs.length === 2 && effs[0].op === 'sacrifice_forced' && effs[1].op === 'put_counter') return { form: 'enters_sac_any', simple: true, cls: { kind: 'read_elsewhere' } };
  // e3 (Overlaid Terrain): "As this enchantment enters, sacrifice all lands you control" (read/sacrifice_forced.js reads the sacrifice)
  if (/^as ~ enters, sacrifice all (?:lands|creatures|artifacts|enchantments) you control$/.test(t) && effs.length === 1 && effs[0].op === 'sacrifice_forced') return { form: 'enters_sac_all', simple: true, cls: { kind: 'read_elsewhere' } };
  // e3e415 (Wood Elemental, Dracoplasm): "As ~ enters, sacrifice any number of untapped Forests / creatures" (Game#_entered entersSacAny; read/sacrifice_forced.js)
  if (/^as ~ enters, sacrifice any number of (?:untapped forests|creatures)\b/.test(t) && effs.length >= 1 && effs.every(e => e.op === 'sacrifice_forced' || e.op === 'set_pt')) return { form: 'enters_sac_any', cls: { kind: 'read_elsewhere' } };
  // c5c34c (Arsenal Thresher): "As this creature enters, you may reveal any number of other artifact cards from your hand.": the reveal the
  // enters-with beside it makes (read/put_counter.js revealHand)
  if (/^as ~ enters, you may reveal any number of other artifact cards from your hand\.?$/.test(t) && effs.length === 1 && effs[0].op === 'reveal') return { form: 'enters_reveal_hand', simple: true, cls: { kind: 'read_elsewhere' } };
  if (/^as ~ enters, you lose life equal to your life total\.?$/.test(t) && effs.length === 1 && effs[0].op === 'lose_life') return { form: 'enters_lose_all', simple: true, cls: { kind: 'read_elsewhere' } };
  if (effs.length > 0 && (/etb|enter/.test(ev) || effs.some(e => e.op === 'put_counter' || (e.op === 'branch' && (e.sub || []).some(x => x && x.op === 'put_counter')))) && effs.every(e => (e.op === 'put_counter' && /^enters_(?:with|on)$/.test(RPC.read(e, a, null, 'replacement').form)) || e.op === 'tap'
    // P53 (raid, revolt, morbid): "enters with … counters on it if <condition>" filed as a branch around the enters-with; the branch part reads the condition
    || (e.op === 'branch' && e.condition && RB.isRead(e.condition) && (e.sub || []).length && e.sub.every(x => x && x.op === 'put_counter' && RPC.read(x, a, null, 'replacement').form === 'enters_with'))
    // T326 (Dragon's Disciple): "As ~ enters, you may reveal a Dragon card from your hand. If you do or if you control a Dragon, ~ enters
    // with …": the reveal is the branch condition's (read/branch.js reveal_or_ctl), nothing of its own
    // T326 (Hamlet Vanguard): "~ enters with two +1/+1 counters on it for each other nontoken Human you control" (read/repeat_for_each.js enters_each)
    || (e.op === 'repeat_for_each' && /^~ enters with (?:a|one|two|three) \+1\/\+1 counters? on it for each other (?:nontoken )?[a-z]+ you control$/.test(t) && (e.sub || []).length === 1 && e.sub[0].op === 'put_counter')
    // T326 (Rescuer Sphinx): "As ~ enters, you may return a nonland permanent you control to its owner's hand. If you do, ~ enters with
    // a +1/+1 counter on it.": the may return as it enters (read/bounce.js asEnters), its counters 'did'
    || (e.op === 'bounce' && /^as ~ enters, you may return an? (?:nonland )?permanent you control to its owner'?s hand\. if you do, ~ enters with /.test(t) && (require('./bounce').read(e, a, null) || {}).asEnters)
    || (e.op === 'reveal' && /^as ~ enters, you may reveal an? ([a-z]+) card from your hand\. if you do or if you control an? \1, ~ enters with /.test(t))
    // tw a74 game 6 (Arixmethes, Slumbering Isle: "~ enters tapped with five slumber counters on it"): the tapped half is the enters-tapped
    // restriction's (Game enters tapped), the counters the put_counter's
    || (e.op === 'restriction' && e.restriction_kind === 'enters_tapped' && /^~ enters tapped with (?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) [a-z+/0-9 ]+? counters? on it$/.test(t.trim()) && effs.some(x => x.op === 'put_counter'))
    // T326 (Ulamog's Despoiler): "As ~ enters, you may put two cards your opponents own from exile into their owners' graveyards. If
    // you do, ~ enters with four +1/+1 counters on it.": the may branch around the process (read/mill.js exiled_opp), its counters 'did'
    || (e.op === 'branch' && e.condition && RB.isRead(e.condition) && (e.sub || []).length === 1 && e.sub[0].op === 'mill' && (require('./mill').read(e.sub[0], a, null) || {}).form === 'exiled_opp'
      && /^as ~ enters, you may put (?:two|three|four) cards your opponents own from exile into their owners' graveyards\. if you do, ~ enters with /.test(t))
    // P22b: kicker's "it enters with N +1/+1 counters on it and with haste" (Pouncing Wurm, Faerie Squadron): the keyword
    // granted as it enters, under the same read condition as the counters (read/grant_keyword.js plain form)
    || (e.op === 'grant_keyword' && selfTgt(e) && e.condition && RB.isRead(e.condition) && effs.some(x => x.op === 'put_counter' && x.condition && x.condition.text === e.condition.text))
    // e3 (Anavolver: "If this creature was kicked with its {B} kicker, it enters with a +1/+1 counter on it and with "Pay 3 life:
    // Regenerate this creature.""): the quoted ability gained as it enters, under the counters' read condition (read/grant_ability.js)
    || (e.op === 'grant_ability' && selfTgt(e) && e.condition && RB.isRead(e.condition) && effs.some(x => x.op === 'put_counter' && x.condition && x.condition.text === e.condition.text) && /\bit enters with [^"]* and with "/.test(t) && (() => { const r = require('./grant_ability').read(e, a, null); return !!r && !r.unread; })())
    // T55: "If this creature was kicked, it enters with two +1/+1 counters and a trample counter on it and with haste"
    // (Voidpouncer) filed as one branch around the counters and the keyword
    || (e.op === 'branch' && e.condition && RB.isRead(e.condition) && (e.sub || []).some(x => x && x.op === 'put_counter') && e.sub.every(x => x && ((x.op === 'put_counter' && RPC.read(x, a, null, 'replacement').form === 'enters_with') || (x.op === 'grant_keyword' && selfTgt(x) && /^~ enters with\b|\bit enters with\b/.test(t)))))))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T55: "~ enters with your choice of a trample counter or a menace counter on it" (Ferocious Tigorilla), "… your choice of two
  // different counters on it from among menace, deathtouch, and lifelink" (Grimdancer): a modal of single counters on itself,
  // chosen by its controller as it enters (614.12; the modal op asks the person). Not "escapes with" (only when escaped).
  // e3e415 (Tizerus Charger): "~ escapes with your choice of a +1/+1 counter or a flying counter on it": the same modal, only when it escaped
  // (702.138c; Game#move: obj.escaped)
  if (effs.length === 1 && effs[0].op === 'modal' && /^(?:~|this creature) escapes with your choice of an? [a-z+/0-9 ]+? counter or an? [a-z+/0-9 ]+? counter on it\.?$/.test(t.trim())
    && effs[0].modes && Array.isArray(effs[0].modes.options) && effs[0].modes.options.length === 2 && effs[0].modes.options.every(o => { const L = [].concat(o); return L.length === 1 && L[0] && L[0].op === 'put_counter' && L[0].counter_kind && (!L[0].n || (L[0].n.kind === 'fixed' && L[0].n.value === 1)) && selfTgt(L[0]); }))
    return { form: 'enters_with', simple: true, escaped: true, cls: { kind: 'read_elsewhere' } };
  if (effs.length === 1 && effs[0].op === 'modal' && /^~ enters with your choice of (?:an? [a-z+/0-9 ]+?(?:, an? [a-z+/0-9 ]+?)*,? or an? [a-z+/0-9 ]+? counter|an? [+/0-9]+, [a-z ]+, or [a-z ]+ counter|two different counters on it from among [a-z ,]+)\b/.test(t)
    && effs[0].modes && Array.isArray(effs[0].modes.options) && effs[0].modes.options.length >= 2 && effs[0].modes.options.every(o => { const L = [].concat(o); return L.length === 1 && L[0] && L[0].op === 'put_counter' && L[0].counter_kind && (!L[0].n || (L[0].n.kind === 'fixed' && L[0].n.value === 1)) && selfTgt(L[0]); }))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // c5c34c (Vedalken Squirrel-Whacker): "As ~ enters, roll a six-sided die twice. Its base power becomes the first result and its base
  // toughness becomes the second result": run as it enters (614.12; read/set_pt.js dice_pt)
  if (effs.length === 1 && effs[0].op === 'set_pt' && /^as (?:~|this creature) enters, roll a six-sided die twice\. its base power becomes the first result and its base toughness becomes the second result\.?$/.test(t.trim()))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 (Molten Sentry): "As this creature enters, flip a coin. If the coin comes up heads, this creature enters as a 5/2 creature with
  // haste. If it comes up tails, this creature enters as a 2/5 creature with defender": an uncalled flip as it enters (614.12), each
  // branch a size (read/set_pt.js COIN_SHAPE) and a keyword on itself (read/branch.js flip face)
  if (effs.length === 2 && require('./set_pt').COIN_SHAPE.test(t) && effs.every(b => b && b.op === 'branch' && (b.sub || []).length === 2 && b.sub[0].op === 'set_pt' && b.sub[1].op === 'grant_keyword'))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // e2 (Corrupted Shapeshifter): "As this creature enters, it becomes your choice of a 3/3 creature with flying, a 2/5 creature with
  // vigilance, or a 0/12 creature with defender": a choice of its controller's as it enters (614.12), each option a base size on
  // itself (read/set_pt.js) and that keyword (read/grant_keyword.js plain, on itself, for as long as it stays)
  if (effs.length === 1 && effs[0].op === 'modal' && require('./set_pt').SHAPE_CHOICE.test(t) && effs[0].modes && Array.isArray(effs[0].modes.options) && effs[0].modes.options.length >= 2
    && effs[0].modes.options.every(o => { const L = [].concat(o); return L[0] && L[0].op === 'set_pt' && (L.length === 1 ? /^an? \d+\/\d+ creature$/.test(lc(L[0].text || '').trim()) : L.length === 2 && L[1] && L[1].op === 'grant_keyword' && selfTgt(L[1])); }))   // (T326 Primal Plasma: the 3/3 has no keyword)
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 (Primal Clay): the same choice, each option one set_pt record carrying its size, the Wall type and the keyword (read/set_pt.js SHAPE_CHOICE2)
  if (effs.length === 1 && effs[0].op === 'modal' && require('./set_pt').SHAPE_CHOICE2.test(t) && effs[0].modes && Array.isArray(effs[0].modes.options) && effs[0].modes.options.length >= 2
    && effs[0].modes.options.every(o => { const L = [].concat(o); return L.length === 1 && L[0] && L[0].op === 'set_pt'; }))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 (Heightened Awareness): "As this enchantment enters, discard your hand": done as it enters (Game#_entered; read/discard.js)
  if (/^as ~ enters, discard your hand$/.test(t) && effs.length === 1 && effs[0].op === 'discard') return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // trip3 (Mimeoplasm, Revered One): "As ~ enters, exile up to X creature cards from your graveyard. It enters with three +1/+1 counters
  // on it for each creature card exiled this way": both run as it enters (614.1c, Game#_entered), the exile first (its X the spell's;
  // the cards marked exiled with it, 607.2a, for "a creature card exiled with it"), the count carried to the counters
  if (/^as ~ enters, exile up to x creature cards from your graveyard\. it enters with (?:a|one|two|three) \+1\/\+1 counters? on it for each creature card exiled this way$/.test(t) && effs.length === 2
    && effs[0].op === 'exile' && effs[0].n && effs[0].n.kind === 'x' && effs[1].op === 'put_counter' && RPC.read(effs[1], a, null, 'replacement').form === 'enters_with')
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // c5c34c (Sutured Ghoul): "As this creature enters, exile any number of creature cards from your graveyard.": run as it enters (614.1c,
  // Game#_entered), the cards marked exiled with it (607.2a) for its "total power of the exiled cards" (read/amount.js)
  if (/^as (?:~|this creature) enters, exile any number of creature cards from your graveyard$/.test(t) && effs.length === 1 && effs[0].op === 'exile' && effs[0].zone_from === 'graveyard' && effs[0].n && /^any number$/i.test(String(effs[0].n.formula || '')))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T316: "As ~ enters, remove all counters from all permanents. ~ enters with a +1/+1 counter on it for each counter removed
  // this way" (Thief of Blood): the data files the two sentences as two records of the same line; both run as it enters (614.1c,
  // Game#_entered), the removal first, and the count carries to the second (ctx.removedCounters)
  if (/^as ~ enters, remove all counters from all permanents\. ~ enters with an? [+-]\d+\/[+-]\d+ counter on it for each counter removed this way$/.test(t) && effs.length >= 1 && effs.length <= 2
    && effs.every((x, i) => (x.op === 'remove_counter' && i === 0 && (r => !!r && !r.unread && r.form === 'any_kind' && r.n === 'all' && r.from === 'each')(x.rd || require('./remove_counter').read(x, a, def)))
      || (x.op === 'put_counter' && selfTgt(x) && x.n && x.n.kind === 'count' && /^counters removed this way$/.test(lc((x.n.of || {}).text)))))
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 day A (Ixidron): "As ~ enters, turn all other nontoken creatures face down." run as it enters (614.1c, Game#_entered;
  // read/transform_flip.js face_down 'each')
  if (/^as (?:~|this creature) enters, turn all other nontoken creatures face down$/.test(t) && effs.length === 1 && effs[0].op === 'transform_flip')
    return { form: 'enters_with', simple: true, cls: { kind: 'read_elsewhere' } };
  // T326 (Anointed Peacekeeper): "As this creature enters, look at an opponent's hand, then choose any card name": the choice and the
  // look are read/choose.js's (lookOpp; Game#_entered)
  if (/^as (?:~|this creature) enters, look at an opponent'?s hand, then choose (?:(?:a|any) [a-z ,]*?card name|a card type(?: other than [a-z]+)?)$/.test(t) && def && effs.length && effs.every(x => x && (x.op === 'choose' || x.op === 'look_at'))) {   // (c5c34c: a card type, Arachne, Psionic Weaver)
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && RCH.enterChoices && (RCH.enterChoices(def) || []).some(c => c && (c.kind === 'card_name' || c.kind === 'card_type') && c.lookOpp)) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // e3 (Null Chamber): "As ~ enters, you and an opponent each choose a card name other than a basic land card name.": read/choose.js pair (Game#_entered)
  if (/^as [a-z0-9 ,'~-]+? enters, you and an opponent each choose a card name other than a basic land card name\.?$/.test(t) && def && effs.length && effs.every(x => x && x.op === 'choose')) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (RCH.enterChoices(def) || []).some(c => c && c.pair)) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // T326 (Alhammarret, High Arbiter): "As ~ enters, each opponent reveals their hand. You choose the name of a nonland card revealed this
  // way.": read/choose.js revealOpps (Game#_entered)
  if (/^as [a-z0-9 ,'~-]+? enters, each opponent reveals their hand\. you choose the name of a nonland card revealed this way\.?$/.test(t) && def && effs.length && effs.every(x => x && (x.op === 'choose' || x.op === 'reveal'))) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (RCH.enterChoices(def) || []).some(c => c && c.revealOpps)) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // T326 (Metamorphic Alteration): "As this Aura enters, choose a creature." the data files the choice as a reveal step: read/choose.js
  // any_creature (Game#_entered obj.chosenCopyBase)
  if (/^as (?:~|this aura) enters, choose a creature$/.test(t) && def && effs.length && effs.every(x => x && (x.op === 'choose' || x.op === 'reveal') && /^choose a creature\.?$/i.test(String(x.text || '').trim()))) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (RCH.enterChoices(def) || []).some(c => c && c.kind === 'any_creature')) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // e2 (Pramikon, Sky Rampart): "As ~ enters, choose left or right.": read/choose.js 'direction' (Game#_entered obj.chosenDir)
  if (/^as ~ enters, choose left or right$/.test(t) && def && effs.every(x => x && x.op === 'choose')) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (RCH.enterChoices(def) || []).some(c => c && c.kind === 'direction')) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // T326 (Scheming Fence): "As this creature enters, you may choose a nonland permanent.": read/choose.js nonland_perm (Game#_entered)
  if (/^as (?:~|this creature) enters, you may choose a nonland permanent$/.test(t) && def && effs.length && effs.every(x => x && x.op === 'choose')) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (RCH.enterChoices(def) || []).some(c => c && c.kind === 'nonland_perm')) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // e3 (Sarpadian Empires, Vol. VII): "As ~ enters, choose white Citizen, blue Camarid, …": read/choose.js colour_type_pair (Game#_entered)
  if (/^as (?:~|this [a-z]+) enters, choose (?:white|blue|black|red|green) [a-z]+(?:,? (?:or )?(?:white|blue|black|red|green) [a-z]+)+$/.test(t) && def && effs.length && effs.every(x => x && x.op === 'choose')) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (RCH.enterChoices(def) || []).some(c => c && c.kind === 'colour_type_pair')) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // T2: wordings another reader already plays; the data's replacement record is that reader's copy
  // "As this creature enters, choose a player" (Stuffy Doll): read/choose.js def.rdChoose, made as it enters (614.12)
  // T316: with "~ has protection from the chosen player" on the same line (True-Name Nemesis): read/grant_keyword.js protChosenPlayer plays it
  // T344: "As this creature enters, secretly choose an opponent." (Guardian Archon): the same choice, kept hidden (choose.js secret)
  // (T326 day C: "choose another creature you control", Dauntless Bodyguard: choose.js own_creature)
  // (c5c34c, Council of the Absolute: "choose a noncreature, nonland card name": read/choose.js card_name nonland noncreature)
  if (/^as ~ enters, (?:secretly )?choose (?:(?:a|an) (?:[a-z ]+|noncreature, nonland card name|number between \d+ and \d+)|odd or even|another creature you control|\d+, \d+,? or \d+ at random)(?:\.\s*~ has protection from the chosen player)?$/.test(t) && def && effs.every(x => x && (x.op === 'choose' || (x.op === 'branch' && !(x.sub || []).length && !x.then && !x.else) || (x.op === 'grant_keyword' && /protection from the chosen player/.test(t) && x.rd && x.rd.protChosenPlayer)))) {
    let RCH = null; try { RCH = require('./choose'); } catch (_) { RCH = null; }
    if (RCH && (def.rdChoose || []).length && !RCH.cardParts(def).some(p => /^words:/.test(p))) return { form: 'by', by: 'choose', cls: { kind: 'read_elsewhere' } };
  }
  // a life replacement read by read/gain_life.js (e.rd.mod: none / twice / plus / lose; Game#lifeMods applies it: Sulfuric
  // Vortex "that player gains no life instead", Phial of Galadriel "while you have 5 or less life … twice that much")
  if (effs.length && effs.every(x => x && ['gain_life', 'lose_life'].includes(x.op))) {
    const RL = require('./gain_life');
    if (effs.every(x => { const r = x.rd && x.rd.form ? x.rd : RL.read(x, a, def, 'replacement'); return r && !r.unread && r.form === 'replace' && r.mod; })) return { form: 'by', by: 'life', cls: { kind: 'read_elsewhere' } };
  }
  // dice: read/roll_die.js (def.diceAdvantage / planarAdvantage / diceReroll / diceAdjust; effects.js rolls read them)
  if (effs.length && effs.every(x => x && x.op === 'roll_die')) {
    const RR = require('./roll_die');
    if (effs.every(x => { const r = RR.read(x, a, def); return r && !r.unread && ['advantage', 'planar_advantage', 'reroll', 'adjust', 'adjust_life'].includes(r.form); })) return { form: 'by', by: 'dice', cls: { kind: 'read_elsewhere' } };
  }
  // "If a spell cast this way would be put into your graveyard, exile it instead" (Kess, Dissident Mage): the permission's own
  // exile-after (read/play_from_zone.js st.exileAfter; Game#cast exiles it)
  if (/^if a spell cast this way would be put into your graveyard, exile it instead$/.test(t) && def && (def.abilities || []).some(x => x && x.kind !== 'replacement' && (x.effects || []).some(y => y && y.op === 'play_from_zone' && y.rd && y.rd.st && y.rd.st.exileAfter))) return { form: 'by', by: 'play_from_zone', cls: { kind: 'read_elsewhere' } };
  // e2 (Bilbo, Thief in the Night): "If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead"
  // filed as its own record: the trigger's cast-now carries it (read/play_from_zone.js rd.paidPick exileAfter / exileKinds)
  if (/^if an? [a-z]+(?: or [a-z]+)* spell cast this way would be put into your graveyard, exile it instead$/.test(t) && def && (def.abilities || []).some(x => x && x.kind === 'triggered' && (x.effects || []).some(y => y && y.op === 'play_from_zone' && (z => z && z.paidPick && z.exileAfter)(require('./play_from_zone').read(y, x, def))))) return { form: 'by', by: 'play_from_zone', cls: { kind: 'read_elsewhere' } };
  // T115: "If you cast a spell this way, that <kind> enters tapped" (Edgar, Master Machinist): the permission's own rider
  // (read/play_from_zone.js st.entersTapped; Game#_entered taps it)
  if (/^if you cast a spell this way, that [a-z]+ enters(?: the battlefield)? tapped$/.test(t) && def && (def.abilities || []).some(x => x && x.kind !== 'replacement' && (x.effects || []).some(y => y && y.op === 'play_from_zone' && y.rd && y.rd.st && y.rd.st.entersTapped))) return { form: 'by', by: 'play_from_zone', cls: { kind: 'read_elsewhere' } };
  // "If a card would be put into your graveyard from anywhere this turn, exile that card instead" (Yawgmoth's Will, Gaea's Will):
  // a spell's, made as it resolves, for the rest of the turn (Game#cast gyTurnKey; Game#gyReplace)
  // T326 (Rod of Absorption): "Whenever a player casts an instant or sorcery spell, exile it instead of putting it into a graveyard as
  // it resolves": a permanent's, any player's spell of those kinds, exiled with it (Game#cast resolveExile)
  if (/^whenever a player casts an instant or sorcery spell, exile it instead of putting it into a graveyard as it resolves$/.test(t) && def && def.isPermanent !== false) return { form: 'resolve_exile', cls: { kind: 'read_elsewhere' } };
  if (/^if a card would be put into your graveyard from anywhere this turn, exile (?:that card|it) instead$/.test(t) && def && def.isPermanent === false) return { form: 'gy_turn', cls: { kind: 'read_elsewhere' } };
  // "If a nontoken creature would enter and it wasn't cast, exile it instead" (Containment Priest): a permanent's (Game#move)
  // T326 (Primeval Spawn): "If this creature would enter and it wasn't cast or no mana was spent to cast it, exile it instead" (Game#move: itself)
  if (/^if ~ would enter(?: the battlefield)? and it wasn'?t cast or no mana was spent to cast it, exile it instead$/.test(t) && def && def.isPermanent !== false) return { form: 'enter_exile', enterExile: { self: true, noMana: true }, cls: { kind: 'read_elsewhere' } };
  if ((m = /^if a (nontoken )?creature would enter(?: the battlefield)? and it wasn'?t cast, exile it instead$/.exec(t)) && def && def.isPermanent !== false) return { form: 'enter_exile', enterExile: { nontoken: !!m[1] }, cls: { kind: 'read_elsewhere' } };
  // "Gates you control enter untapped" (Gond Gate): lands of that subtype (Game#rules landsUntappedSubs)
  if ((m = /^([a-z]+?)s you control enter untapped$/.exec(t)) && m[1] !== 'land' && SUBS_OK(m[1])) return { form: 'lands_untapped', cls: { kind: 'lands_untapped', subs: [m[1]] } };
  // T344: "Xantcha enters under the control of an opponent of your choice." (614.12-like: how it enters): Game#move puts it onto
  // the battlefield of the opponent its controller-to-be chooses (rdReps.enterUnderOpp), as its owner's card (Game#borrow)
  if (/^(?:~|this (?:creature|permanent|artifact|enchantment)|[a-z][a-z0-9,' -]*?) enters(?: the battlefield)? under the control of an opponent of your choice$/.test(t) && (!def || def.isPermanent !== false)) return { form: 'enter_under_opp', cls: { kind: 'read_elsewhere' } };
  // T215: "If you would lose the game, instead exile ~ and your life total becomes 1" (The Golden Throne): Table#eliminate (rdReps.loseInstead)
  // T326 (Lich's Mirror): "If you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your
  // library, then draw seven cards and your life total becomes 20." (Table#eliminate, rdReps.loseInstead.mirror)
  if (/^if you would lose the game, instead shuffle your hand, your graveyard, and all permanents you own into your library, then draw seven cards and your life total becomes 20$/.test(t) && def && def.isPermanent !== false) return { form: 'lose_instead_mirror', cls: { kind: 'read_elsewhere' } };
  // e2 (Stunning Reversal): "The next time you would lose the game this turn, instead draw seven cards and your life total becomes 1."
  // a spell's one-shot replacement, made as it resolves (Game#cast loseNext; Table#eliminate uses it up)
  { const m = /^the next time you would lose the game this turn, instead draw (\w+) cards and your life total becomes (\d+)$/.exec(t);
    if (m && num(m[1]) && def && def.isPermanent === false) return { form: 'lose_next_turn', loseNext: { draw: num(m[1]), life: +m[2] }, cls: { kind: 'read_elsewhere' } }; }
  if (/^(?:[a-z' -]+ — )?if you would lose the game, instead exile ~ and your life total becomes 1$/.test(t) && def && def.isPermanent !== false) return { form: 'lose_instead', cls: { kind: 'read_elsewhere' } };
  // T326 (Nefarious Lich): "If damage would be dealt to you, exile that many cards from your graveyard instead. If you can't, you lose
  // the game." (Game#damageYou, def.rdReps.dmgExileGy) and "If you would gain life, draw that many cards instead" (read/gain_life.js mods)
  // T326 (Crumbling Sanctuary): "If damage would be dealt to a player, that player exiles that many cards from the top of their library
  // instead." every player, whoever controls it (Game#dmgExileGyInstead, def.rdReps.dmgExileLib)
  if (/^if damage would be dealt to a player, that player exiles that many cards from the top of their library instead$/.test(t) && def && def.isPermanent !== false) return { form: 'dmg_exile_lib', cls: { kind: 'read_elsewhere' } };
  if (/^if damage would be dealt to you, exile that many cards from your graveyard instead\. if you can'?t, you lose the game$/.test(t) && def && def.isPermanent !== false) return { form: 'dmg_exile_gy', cls: { kind: 'read_elsewhere' } };
  if (/^if you would gain life, draw that many cards instead$/.test(t)) return { form: 'by', by: 'gain_life', cls: { kind: 'read_elsewhere' } };   // T326 (Nefarious Lich: read/gain_life.js mods, Game#gainLife)
  // T326 (Quantum Riddler): "As long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many
  // cards plus one instead" (Game#draw: the whole draw, def.rdReps.drawPlus)
  if (/^as long as you have one or fewer cards in hand, if you would draw one or more cards, you draw that many cards plus one instead$/.test(t)) return { form: 'draw_plus', cls: { kind: 'read_elsewhere' } };
  // T326 (Exquisite Archangel): "… and your life total becomes equal to your starting life total" (Table#eliminate: 40)
  if (/^if you would lose the game, instead exile ~ and your life total becomes equal to your starting life total$/.test(t) && def && def.isPermanent !== false) return { form: 'lose_instead', life: 'start', cls: { kind: 'read_elsewhere' } };
  // T326 (Eligeth, Crossroads Augur): "If you would scry a number of cards, draw that many cards instead" (effects.js scryLike, def.rdReps.scryDraw)
  if (/^if you would scry a number of cards, draw that many cards instead$/.test(t) && def && def.isPermanent !== false) return { form: 'scry_draw', cls: { kind: 'read_elsewhere' } };
  // T215: "If you would scry a number of cards, scry that many cards plus one instead" (Kenessos): effects.js scryLike (rdReps.scryPlus)
  if ((m = /^if you would scry a number of cards, scry that many cards plus (one|two|three) instead$/.exec(t)) && def && def.isPermanent !== false) return { form: 'scry_plus', scryPlus: { one: 1, two: 2, three: 3 }[m[1]], cls: { kind: 'read_elsewhere' } };
  // T215: "If this land would enter, sacrifice two untapped lands / an untapped Island / a Forest instead. If you do, put this land
  // onto the battlefield. If you don't, put it into its owner's graveyard." (Lotus Vale, Scorched Ruins, Heart of Yavimaya …;
  // 614.1c, no "may": sacrificed whenever it can be): Game#move (rdReps.enterSac)
  if ((m = /^if ~ would enter(?: the battlefield)?, sacrifice (two|an?) (untapped )?(lands?|plains|islands?|swamps?|mountains?|forests?) instead\. if you do, put ~ onto the battlefield\. if you don'?t, put (?:it|~) into its owner'?s graveyard$/.exec(t)) && def && def.isPermanent !== false)
    return { form: 'enter_sac', enterSac: { n: m[1] === 'two' ? 2 : 1, untapped: !!m[2], sub: /^lands?$/.test(m[3]) ? null : m[3].replace(/s$/, '').replace(/^plain$/, 'plains') }, cls: { kind: 'read_elsewhere' } };
  const cls = classify(rec);
  if (cls) {
    const rd = { form: cls.kind, cls };
    if (cls.keyword) { rd.form = 'keyword'; rd.keyword = cls.keyword; if (def && def.keywords && !def.keywords.has(cls.keyword)) return { form: 'unread', unread: t }; }
    if (/^if ~ would enter, you may discard a land card instead/.test(t)) rd.enterCost = 'discard_land';
    if (/^if it's neither day nor night, it becomes day as /.test(t)) rd.day = true;
    return rd;
  }
  // "~ enters tapped [unless …]": read/restriction.js gives the forms (Game#_entersTapped)
  if (/\benters? (?:the battlefield )?tapped\b/.test(t) && def && RS.rdr(def).entersTapped) return { form: 'enters_tapped', cls: { kind: 'read_elsewhere' } };
  // a keyword's reminder line on a card that has the keyword
  if ((m = KW_LINE.exec(t)) && def && def.keywords && def.keywords.has(m[1])) return { form: 'keyword', keyword: m[1], cls: { kind: 'read_elsewhere' } };
  return { form: 'unread', unread: t };
}

/** Every replacement ability of a card, read once; def.rdRep = what Game reads for a permanent of this card. */
const ABUNDANCE = /^if you would draw a card, you may instead choose land or nonland and reveal cards from the top of your library until you reveal a card of the chosen kind\. put that card into your hand and put all other cards revealed this way on the bottom of your library in (?:any|a random) order\.?$/;   // (e3 Pavel Chekov, First Posting: a random order, Game#draw)
function parse(def) {
  if (!def) return def;
  // T190: the effects the data filed under Abundance's replacement (an unread modal) are this replacement's (Game#draw)
  for (const rec of def.replacements || []) if (rec && rec.a && ABUNDANCE.test(lc(rec.a.text).trim().replace(/\s+/g, ' '))) { const mark = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (Array.isArray(e)) { mark(e); continue; } if (e.op) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); for (const k of ['sub', 'then', 'else']) if (e[k]) mark([].concat(e[k])); if (e.modes && Array.isArray(e.modes.options)) mark(e.modes.options); } }; mark(rec.a.effects); }
  const out = { gy: [], draw: [], regenAuto: false, enterCost: null, day: false, openingHand: null };
  for (const rec of def.replacements || []) {
    const rd = read(rec, def);
    if (rd.form === 'gy') {
      // T283: an exile whose card plays "cards exiled with ~" (Valgavoth): the exiled cards are linked to it (607.2a; Game#move)
      if (rd.gy.to === 'exile' && rd.gy.what !== 'self' && (def.abilities || []).some(x => x && x.kind !== 'replacement' && /\bexiled with ~/.test(PD.norm(x.text, def)))) rd.gy.link = true;
      // T92: the rider's effects (Game#move runs them for the replacement's controller)
      // (a4 Nemata, Primeval Warden: "… exile it instead. When you do, create a 1/1 green Saproling": the token step marked a reflexive
      // leaf (read/branch.js reflexSplit, rdReflex) waited in the rider for a "did" that never came; the copy carries no mark)
      if (rd.gy.rider) { Object.defineProperty(rd.gy, 'riderEffects', { value: rd.gy.pay ? [].concat(...(rec.a.effects || []).filter(x => x && x.op === 'branch').map(x => x.sub || [])) : (rec.a.effects || []).filter(x => x && x.op !== 'exile').map(x => { const wd = x.condition && /^when you do$/i.test(String(x.condition.text || '').trim()); if (!wd && !x.rdReflex) return x; const y = Object.assign({}, x); if (wd) delete y.condition; return y; }), enumerable: false, writable: true, configurable: true }); Object.defineProperty(rd.gy, 'riderText', { value: String(rec.a.text || ''), enumerable: false, writable: true, configurable: true }); }
      out.gy.push(rd.gy);
      // the effects the data filed under it ("exile it", "shuffle it into its owner's library") are this replacement's
      for (const e of rec.a.effects || []) if (e && ['exile', 'tuck', 'shuffle', 'reveal', 'bounce'].includes(e.op) && (!e.rd || e.rd.unread)) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });
    }
    else if (rd.form === 'draw') { out.draw.push(rd.draw);
      // T215: the effects the data filed under an exile / return draw replacement are the replacement's (Game#drawReplaced)
      if (rd.draw.sanctuary) for (const x of rec.a.effects || []) if (x && ['skip_step', 'restriction'].includes(x.op)) Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });   // T326 (Island Sanctuary)
      if (rd.draw.effect === 'discard_draw') for (const x of rec.a.effects || []) if (x && ['discard', 'draw', 'mill'].includes(x.op)) Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });   // T326 (Chains of Mephistopheles)
      if (rd.draw.effect === 'exile_top' || rd.draw.effect === 'reanimate_or_lose') { const walk = es => { for (const x of es || []) { if (!x || typeof x !== 'object') continue; if (['exile', 'play_from_zone', 'reanimate', 'lose_game'].includes(x.op)) Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); for (const k of ['sub', 'then', 'else']) if (x[k]) walk([].concat(x[k])); } }; walk(rec.a.effects); } }
    else if (rd.form === 'die_exile') {
      if (rd.dieExile.who === 'by_self') out.dieBySelf = true; else if (rd.dieExile.who === 'by_host') out.dieByHost = true; else (out.spellDie = out.spellDie || []).push(rd.dieExile);
      for (const e of rec.a.effects || []) if (e && e.op === 'exile' && (!e.rd || e.rd.unread || e.rd.form !== 'by')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });
    }
    else if (rd.form === 'regen_auto') out.regenAuto = true;
    else if (rd.form === 'gy_turn' || rd.form === 'enter_exile') {   // T2
      if (rd.form === 'gy_turn') out.gyTurn = true; else out.enterExile = rd.enterExile;
      for (const e of rec.a.effects || []) if (e && e.op === 'exile') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });
    }
    else if (rd.form === 'resolve_exile') {   // T326 (Rod of Absorption; Game#cast)
      out.resolveExile = { types: ['instant', 'sorcery'] };
      for (const e of rec.a.effects || []) if (e && e.op === 'exile') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });
    }
    else if (rd.form === 'opening_hand') out.openingHand = rd.openingHand;
    else if (rd.form === 'enter_under_opp') {   // T344 (Game#move): the data's gain_control under it is this replacement's
      out.enterUnderOpp = true;
      for (const e of rec.a.effects || []) if (e && e.op === 'gain_control') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });
    }
    else if (rd.form === 'foundry') out.foundry = { mvMax: rd.mvMax };   // c5c34c (Game#resolve)
    else if (rd.form === 'deify') { out.deify = true; for (const e of rec.a.effects || []) if (e && e.op === 'remove_counter') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // c5c34c (Game#deifyKeep)
    else if (rd.form === 'rad_gain') out.radGain = true;   // T221 (Game#radStep)
    else if (rd.form === 'attach_choose') { out.attachChoose = rd.attachChoose; if (rd.attachChoose === 'colour') (out.toStatics = out.toStatics || []).push(rec); }   // T326 (Sanctuary Blade)
    else if (rd.form === 'draw_plus') { out.drawPlus = { maxHand: 1, plus: 1 }; for (const e of rec.a.effects || []) if (e && e.op === 'draw') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Quantum Riddler)
    else if (rd.form === 'dmg_exile_lib') { out.dmgExileLib = true; for (const e of rec.a.effects || []) if (e && e.op === 'exile') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Crumbling Sanctuary)
    else if (rd.form === 'dmg_exile_gy') { out.dmgExileGy = true; const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'exile' || e.op === 'lose_game' || e.op === 'branch') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); walk(e.sub); } }; walk(rec.a.effects); }   // T326 (Nefarious Lich)
    else if (rd.form === 'scry_draw') { out.scryDraw = true; for (const e of rec.a.effects || []) if (e && (e.op === 'draw' || e.op === 'scry')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Eligeth)
    else if (rd.form === 'pay_life_exile') { out.payLifeExile = true; for (const e of rec.a.effects || []) if (e && e.op === 'exile') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Ashiok)
    else if (rd.form === 'dmg_pummel') { out.dmgPummel = true; for (const e of rec.a.effects || []) if (e && (e.op === 'remove_counter' || e.op === 'damage' || e.op === 'prevent_damage')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // e3e415 (Magma Pummeler)
    else if (rd.form === 'dmg_heal') { out.dmgHeal = true; for (const e of rec.a.effects || []) if (e && e.op === 'regenerate') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Wolverine)
    else if (rd.form === 'dmg_sac') { out.dmgSac = true; for (const e of rec.a.effects || []) if (e && e.op === 'sacrifice_forced') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Dralnu)
    else if (rd.form === 'dmg_spirits') { out.dmgSpirits = true; for (const e of rec.a.effects || []) if (e && (e.op === 'remove_counter' || e.op === 'create_token' || e.op === 'prevent_damage')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Sekki)
    else if (rd.form === 'dmg_own_counters') { out.dmgOwnCounters = rd.dmgOwnCounters; for (const e of rec.a.effects || []) if (e && e.op === 'put_counter') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // b25 (Phytohydra)
    else if (rd.form === 'dmg_nc_wither') { out.dmgNcWither = true; for (const e of rec.a.effects || []) if (e && e.op === 'put_counter') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // tw a24 (Soul-Scar Mage)
    else if (rd.form === 'dmg_self_counters') { out.dmgCounters = rd.dmgCounters; for (const e of rec.a.effects || []) if (e && e.op === 'put_counter') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Delaying Shield)
    else if (rd.form === 'dmg_mill_sub') { out.dmgMillSub = rd.dmgMillSub; for (const e of rec.a.effects || []) if (e && e.op === 'mill') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // e2 (Undead Alchemist)
    else if (rd.form === 'dmg_to_counters') { out.dmgToCounters = rd.dmgToCounters; for (const e of rec.a.effects || []) if (e && (e.op === 'put_counter' || e.op === 'mill')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // T326 (Szadek)
    else if (rd.form === 'lose_instead_mirror') { out.loseInstead = { mirror: true, draw: 7, life: 20 }; const by = x => { if (x && ['cant_lose', 'tuck', 'draw', 'gain_life'].includes(x.op)) Object.defineProperty(x, 'rd', { value: { key: x.rd && x.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }; for (const e of rec.a.effects || []) { by(e); for (const x of (e && e.sub) || []) by(x); } }
    else if (rd.form === 'lose_next_turn') { out.loseNext = rd.loseNext; for (const e of rec.a.effects || []) if (e && (e.op === 'draw' || e.op === 'gain_life')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }   // e2 (Stunning Reversal: Game#cast loseNext, Table#eliminate)
    else if (rd.form === 'lose_instead') { out.loseInstead = { exileSelf: true, life: rd.life === 'start' ? 40 : 1 }; for (const e of rec.a.effects || []) if (e && (e.op === 'exile' || e.op === 'cant_lose')) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }
    else if (rd.form === 'scry_plus') { out.scryPlus = (out.scryPlus || 0) + rd.scryPlus; for (const e of rec.a.effects || []) if (e && e.op === 'scry') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); }
    else if (rd.form === 'enter_sac') {   // T215: the sacrifice the data filed under it is this replacement's (Game#move)
      out.enterSac = rd.enterSac;
      const walk = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; if (['sacrifice_forced', 'play_from_zone', 'tuck'].includes(e.op)) Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true }); for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k])); } };
      walk(rec.a.effects);
    }
    if (rd.enterCost) {
      out.enterCost = rd.enterCost;
      // T23 (Mox Diamond): the data's discard under it is this replacement's (Game#move asks and discards): form 'by'
      for (const e of rec.a.effects || []) if (e && e.op === 'discard') Object.defineProperty(e, 'rd', { value: { key: e.rd && e.rd.key, form: 'by', by: 'replacement' }, enumerable: false, writable: true, configurable: true });
    }
    if (rd.day) out.day = true;
  }
  // the opening-hand line, wherever the data filed it (a static ability on Gemstone Caverns; a card-level restriction of kind
  // 'other' on Leyline Axe, Leyline of Sanctity: read/restriction.js otherCard reads that entry as this part's, form 'by')
  if (!out.openingHand) for (const a of [].concat(def.abilities || [], (def.restrictions || []).filter(r => r && (r.kind || 'other') === 'other'))) { if (!a || a.kind === 'replacement' || !/opening hand/i.test(a.text || '')) continue; for (const x of PD.norm(a.text, def).split('\n')) { const m = OPENING.exec(x.trim().replace(/\.$/, '')); if (m) { out.openingHand = { notStarting: !!m[1], counter: m[3] || null, exileOne: !!m[4] };
    // T16: the data's own spelling of it in that record (Gemstone Caverns: a branch "If this card is in your opening hand and
    // you're not the starting player" around the counter and the exile) is this reading's (Game#openingHandActions), never run
    for (const e of a.effects || []) if (e && e.op === 'branch' && /opening hand/i.test((e.condition && e.condition.text) || '')) try { Object.defineProperty(e, 'rdBy', { value: 'opening_hand', configurable: true, enumerable: false, writable: true }); } catch (_) {} } } }
  // T326 (Don't Blink): a spell's "Until end of turn, if one or more creatures would enter from exile or after being cast from exile,
  // their owners shuffle them into their libraries instead.": made as the spell resolves, for the turn (Game#cast enterShuffleTurn;
  // Game#move); its tuck is this reading's (read/tuck.js)
  if (def.isPermanent === false) for (const rec of def.replacements || []) if (rec && rec.a && DONT_BLINK.test(lc(rec.a.text).trim().replace(/\s+/g, ' '))) out.enterShuffleTurn = true;
  // e3e415 (Pale Moon): made as the spell resolves, for the turn: every player's nonbasic lands make {C} (Game#cast Table#landManaTurns
  // nonbasic; Game#sources); its add_mana adds nothing itself (read/add_mana.js 'by' replacement)
  if (def.isPermanent === false) for (const rec of def.replacements || []) if (rec && rec.a && NONBASIC_C_TURN.test(lc(rec.a.text).trim().replace(/\s+/g, ' '))) out.nonbasicCTurn = true;
  // T326 (Gather Specimens): "If a creature would enter the battlefield under an opponent's control this turn, it enters under your control
  // instead.": made as the spell resolves, for the turn (Game#cast Table#enterGather; Game#move, Game#createToken)
  // T326 (Guile): "If a spell or ability you control would counter a spell, instead exile that spell and you may play that card without
  // paying its mana cost.": the counter's controller's permanent (Table#counter); its exile and play are this reading's
  if (def.isPermanent) for (const rec of def.replacements || []) if (rec && rec.a && COUNTER_EXILE.test(lc(rec.a.text).trim().replace(/\s+/g, ' '))) out.counterExilePlay = true;
  if (def.isPermanent === false) for (const rec of def.replacements || []) if (rec && rec.a && GATHER.test(lc(rec.a.text).trim().replace(/\s+/g, ' '))) out.enterGatherTurn = true;
  // T92: a spell's "Until end of turn, if a creature would enter and it wasn't cast, exile it instead" (Hallowed Moonlight), filed as a
  // branch around an exile: made as the spell resolves, for the turn (Game#cast enterExileTurn; Game#move). It was a play-only gap.
  if (def.isPermanent === false) for (const a of def.abilities || []) for (const e of (a && a.effects) || []) {
    let m;
    if (e && e.op === 'branch' && e.condition && (m = /^(?:until end of turn, )?if a (nontoken )?creature would enter(?: the battlefield)? and it wasn'?t cast$/i.exec(String(e.condition.text || '').trim())) && /^until end of turn, /i.test(String(a.text || '')) && (e.sub || []).length && e.sub.every(x => x && x.op === 'exile')) {
      out.enterExileTurn = { nontoken: !!m[1] };
      try { Object.defineProperty(e, 'rdBy', { value: 'replacement', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
    }
  }
  if (out.toStatics) { for (const rec of out.toStatics) { def.replacements.splice(def.replacements.indexOf(rec), 1); (def.statics = def.statics || []).push(rec); } delete out.toStatics; }
  def.rdReps = out.dmgNcWither || out.dmgOwnCounters || out.dmgPummel || out.foundry || out.deify || out.resolveExile || out.counterExilePlay || out.enterGatherTurn || out.enterShuffleTurn || out.nonbasicCTurn || out.loseNext || out.drawPlus || out.dmgExileGy || out.dmgExileLib || out.scryDraw || out.payLifeExile || out.dmgHeal || out.dmgSpirits || out.dmgSac || out.enterUnderOpp || out.loseInstead || out.attachChoose || out.dmgToCounters || out.dmgMillSub || out.dmgCounters || out.scryPlus || out.enterSac || out.enterExileTurn || out.gy.length || out.draw.length || out.gyTurn || out.enterExile || out.regenAuto || out.enterCost || out.day || out.openingHand || out.dieBySelf || out.dieByHost || out.spellDie ? out : null;
  return def;
}
/** The unread replacement abilities of a card (the lock: words:replacement). */
function unreadOf(def) { return (def.replacements || []).map(rec => read(rec, def)).filter(rd => rd.unread).map(rd => rd.unread); }

/** tools/p22/inventory.js: one dumped row read the same way. */
function readRow(row) {
  const def = { name: row.c, isLand: !!row.land, keywords: new Map((row.kw || []).map(k => [k, true])), replacements: [], isPermanent: !/\b(instant|sorcery)\b/i.test(row.types || '') };
  const a = row.a || { kind: 'replacement', text: row.text, effects: [] };
  delete a.rdRep;
  for (const e of a.effects || []) delete e.rd;
  def.statics = []; def.replacements = [{ a }];
  if (/\benters? (?:the battlefield )?tapped\b/i.test(a.text || '')) { try { RS.parse(def); } catch (_) { /* a bare row */ } }
  return read({ a }, def);
}

const SHARED_DRAW = /\bif a player would draw a card, that player exiles the top card of one of their opponents'? libraries face down instead\b/;
const LAND_EQ = /^if an opponent who controls at least as many lands as you do would put a land onto the battlefield, that player instead puts that land onto the battlefield then sacrifices a land of their choice$/;
// tw a29 (Chorus of the Conclave): "As an additional cost to cast creature spells, you may pay any amount of mana. If you do, that
// creature enters with that many additional +1/+1 counters on it." (Game#castCost pays it, obj.chorusPaid; effects.js put_counter)
const chorusOf = def => /\bas an additional cost to cast creature spells, you may pay any amount of mana\. if you do, that creature enters with that many additional \+1\/\+1 counters on it\b/i.test(String((def && def.text) || ''));
module.exports = { chorusOf, gyExileEnter, gyExileEnterText, LAND_EQ, SHARED_DRAW, cycloneOf, COUNTER_EXILE, GATHER, EACH_PLAY, read, parse, unreadOf, readRow, classify, OPENING, LOOK_DRAW, REVEAL_DRAW, PAY_MILL_DRAW, DONT_BLINK, NONBASIC_C_TURN };
