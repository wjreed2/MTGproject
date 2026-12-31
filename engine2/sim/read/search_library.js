'use strict';
// Reader for the part search_library (P17, 9 Dec): searching a library (CR 701.23), and the picks the data files under the
// same op ("put one of them into your hand" after a look or a reveal). Every wording decision is made here, once, when the
// card is loaded; effects.js OPS.search_library reads only the fields written under `e.rd`:
//
//   key      the words it was read from
//   form     'search'   a player searches a library (701.23)
//            'among'    a pick from the cards just looked at / revealed (ctx.revealed), no search: `find`, `n`, `to`, `rest`
//            'that'     "put that card into your hand / onto the battlefield": the card the reveal before it found
//            'rest'     "and the rest on the bottom of your library in a random order": only the cards still looked at
//            'shuffle'  "shuffle your library" / "if you search your library this way, shuffle" (`ifSearched`)
//            'replace'  Aven Mindcensor: "that player searches the top N cards of that library instead" (`top`; 701.23f);
//                       read by the handler of every search, never run on its own
//            'by'       another part does it (`by`: 'manifest' / 'cloak')
//            'part'     the words were read with the search sentence before it (done there)
//            'outside'  "put a card you own from outside the game into your hand": none in a Commander game (T326)
//   whose    whose library: 'you' | 'aim' (the target player / opponent chosen as it went on the stack) | 'each' (each
//            player, their own) | 'opps' (each opponent, their own) | 'controller' (its controller / owner: of the permanent
//            the ability acted on) | 'aims' (each of rd.tpN target players, their own) | 'that' (that player: the one the event or the earlier part is about)
//   searcher 'owner' (the library's owner searches it) | 'you' (you search another player's library: Bribery, Praetor's Grasp)
//   may      the searcher may choose not to search (701.23g: and may search even when the rest is impossible)
//   zones    ['library'] or ['library', 'graveyard'] ("library and/or graveyard")
//   topN     "search the top N cards of your library"
//   find     what may be found: { any } ("a card": no stated quality, 701.23d: as many as possible must be found) or
//            { alts: [{ types, notTypes, subs, supers, notSupers, colours, colourless, multi, permanent }], mv: { op, n |
//            'x' | ref: 'self'|'sac'|'evt', plus }, name: <lower-case name>, diffNames, basicType, notNamesOf: <subtype> }
//            (a stated quality, 701.23b: the searcher may find fewer, even none)
//   n        a number | 'x' | 'data' (the data's own n: filter.quantity) | 'all' (any number of)
//   upTo     "up to N"
//   reveal   the found cards are revealed (701.23e: otherwise not)
//   to       'hand' | 'battlefield' | 'graveyard' | 'exile' | 'top' (on top of the library after the shuffle, 701.24b) |
//            'bottom' | null (stays where it is: the next part takes "that card")
//   toWhose  'owner' (the card's owner's zone) | 'you' ("under your control" / "into your hand" from another's library)
//   tapped, faceDown
//   split    { n, to, tapped, rest } "put one onto the battlefield tapped and the other into your hand"
//   rest     (among) where the cards not picked go: 'bottom_random' | 'bottom_any' | 'graveyard' | 'hand' | null
//   shuffle  the searched library is shuffled (only when the words say so: no shuffle otherwise)
//   unread   the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js; read(e, a, def) is also called lazily for effects built at run time.

const NUMW = { 3: 'three', 4: 'four', 5: 'five' };
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15 };
const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const lc = s => norm(s).toLowerCase();
const numOf = w => (w == null ? null : NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : w === 'x' ? 'x' : null);
const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const TYPES = new Set(['land', 'creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'kindred', 'tribal']);
const SUPERS = new Set(['basic', 'legendary', 'snow']);
const BASIC_TYPES = ['plains', 'island', 'swamp', 'mountain', 'forest'];
const STOP = new Set(['card', 'cards', 'the', 'a', 'an', 'of', 'and', 'with', 'that', 'type']);

/** The ability's words, lower case, reminder text gone, the card's own name as "~". */
function clean(t, def) {
  let s = String(t || '');
  if (def && def.name) {
    const names = [def.name].concat(def.name.includes(' // ') ? def.name.split(' // ') : [], def.name.includes(',') ? [def.name.split(',')[0]] : []);
    for (const nm of names.filter(Boolean).sort((a, b) => b.length - a.length)) s = s.split(nm).join('~');
  }
  return s.replace(/\([^)]*\)/g, ' ').toLowerCase().split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}
/** The doing part of an ability: after its cost ("{T}, Sacrifice …:") or its trigger head ("When …,"). */
function body(t) {
  let s = t;
  const colon = /^[^"]*?:\s/.exec(s); if (colon && !/^(?:when|whenever|at|if)\b/.test(s)) s = s.slice(colon[0].length);
  const head = /^(?:when|whenever|at the beginning of|at)\b[^,]*,\s*/.exec(s); if (head) s = s.slice(head[0].length);
  return s.replace(/^(?:chapter [ivx]+|[ivx]+(?:, [ivx]+)*) — /, '');
}
// (T180: a spree "+ {cost} — " mode written in one line with the others is a sentence of its own, its cost head dropped)
function sentences(t) { return body(t).split(/\n+|(?<=\.)\s+(?=[a-z~])|\s+•\s*|\s+(?=\+\s*\{[^}]+\}[^—]*— )/).map(x => x.trim().replace(/^(?:•|-)\s*/, '').replace(/^\+\s*(?:\{[^}]+\})+\s*— /, '').replace(/^[a-z0-9 ,'!-]+ — /, '')).filter(Boolean); }
const strip = s => s.replace(/[.\s]+$/, '');

// ---------------------------------------------------------------------------------------------------- what may be found
/** "basic forest, plains, or island" / "instant or sorcery" / "legendary creature" → alternatives, or null (not read). */
function descOf(desc) {
  const d = desc.trim();
  if (!d) return { any: true };
  const parts = d.split(/,? and\/or |,? or |, /).map(x => x.trim().replace(/^(?:a|an) /, '').replace(/^additional /, '')).filter(Boolean);   // (T211: "an additional Plains card" (Tithe) is a Plains card)
  const alts = [];
  for (let p of parts) {
    const alt = { types: [], notTypes: [], subs: [], supers: [], notSupers: [], colours: [] };
    // trip3 (Paradox Surveyor): "a land card or a card with {X} in its mana cost": that item's own qualifier (fits xCost)
    if (/ with \{x\} in its mana cost$/i.test(p)) { alt.xCost = true; p = p.replace(/ with \{x\} in its mana cost$/i, ''); }
    for (const w of p.split(/\s+/)) {
      if (STOP.has(w)) continue;
      if (TYPES.has(w)) alt.types.push(w === 'tribal' ? 'kindred' : w);
      else if (SUPERS.has(w)) alt.supers.push(w);
      else if (/^non-?/.test(w) && TYPES.has(w.replace(/^non-?/, ''))) alt.notTypes.push(w.replace(/^non-?/, ''));
      else if (/^non-?/.test(w) && SUPERS.has(w.replace(/^non-?/, ''))) alt.notSupers.push(w.replace(/^non-?/, ''));
      else if (COLOURS[w]) alt.colours.push(COLOURS[w]);
      else if (w === 'colorless') alt.colourless = true;
      else if (w === 'multicolored') alt.multi = true;
      else if (w === 'monocolored') alt.mono = true;
      else if (w === 'permanent') alt.permanent = true;
      else if (w === 'historic') alt.historic = true;
      else if (/^[a-z][a-z'-]*$/.test(w) && !/^(?:with|that|from|other|than|named|this|your|their|its|each)$/.test(w)) alt.subs.push(w);
      else return null;
    }
    alts.push(alt);
  }
  // "a basic Forest, Plains, or Island card": the first item's supertypes are shared by land-type items after it
  if (alts.length > 1 && alts.every(a => a.subs.length === 1 && BASIC_TYPES.includes(a.subs[0]) && !a.types.length)) for (const a of alts.slice(1)) if (!a.supers.length) a.supers = alts[0].supers.slice();
  // T326 (Sunforger): "a red or white instant card": an item that is only a colour shares the noun of the last item (an instant
  // that is red or white, not any red card)
  { const last = alts[alts.length - 1], bare = a => a.colours.length && !a.types.length && !a.subs.length && !a.supers.length && !a.notTypes.length && !a.notSupers.length && !a.colourless && !a.multi && !a.mono && !a.permanent && !a.historic;
    if (alts.length > 1 && bare(alts[0]) && last.colours.length === 1 && last.types.length && alts.slice(0, -1).every(bare)) for (const a of alts.slice(0, -1)) { a.types = last.types.slice(); a.subs = last.subs.slice(); a.supers = last.supers.slice(); a.notTypes = last.notTypes.slice(); a.notSupers = last.notSupers.slice(); } }
  // "a Human or artifact card": an item that is only a subtype stays a subtype
  return { alts };
}
/** The words after "card(s)": "with mana value 3 or less", "named ~", "with different names" … → fields, or null. */
// printed keywords a search may ask for ("a creature card with flash"): read off the card's own keywords (def.keywords)
const FIND_KW = new Set(['flash', 'flying', 'defender', 'flashback', 'disturb', 'eternalize', 'embalm', 'deathtouch', 'hexproof', 'reach', 'trample', 'haste', 'vigilance', 'lifelink', 'menace', 'indestructible', 'first strike', 'double strike']);
/** Can read/amount.js (P35) and filter.js quantity work out these words? */
function amountOk(w) { const r = require('./amount').read({ kind: 'variable', formula: w }); return !!r && !r.unread && r.what !== 'special'; }
function qualOf(q, find) {
  let s = ' ' + q.trim();
  let m;
  const eat = re => { const x = re.exec(s); if (!x) return null; s = s.slice(0, x.index) + ' ' + s.slice(x.index + x[0].length); return x; };
  // "that shares a creature type with the sacrificed creature and has mana value equal to 1 plus that creature's mana value"
  // (Pyre of Heroes): "that creature" is the sacrificed one (find.shareSac; the handler's env.sacTypes, 702.73a changelings)
  // T326 (Auratouched Mage): "an Aura card that could enchant it": one this ability's source could legally wear (effects.js find.enchantSrc)
  if (eat(/\s+that could enchant it$/)) find.enchantSrc = true;
  // e2 (Sovereigns of Lost Alara): "an Aura card that could enchant that creature": one the trigger's creature could wear (effects.js find.enchantEvt)
  if (eat(/\s+that could enchant that creature$/)) find.enchantEvt = true;
  if (eat(/\s+with no abilities$/)) find.noAbil = true;
  if (eat(/\s+with the same name as a card in your graveyard$/)) find.nameInGy = true;   // c5 (Frostpyre Arcanist): effects.js search
  // e3e415 (Smuggler Captain: "a card with a name you noted for cards named ~"; Aether Searcher: "… noted as you drafted cards named …"):
  // the sim drafts nothing, so no name was noted and no card fits (read/draft.js)
  if (eat(/\s+with a name (?:you noted for|noted as you drafted) cards named [a-z0-9 ,'~-]+$/)) find.draftNoted = true;
  if ((m = eat(/\s+that'?s exactly (two|three|four|five) colou?rs$/))) find.nColors = ({ two: 2, three: 3, four: 4, five: 5 })[m[1]];   // T326 (Guildpact Paragon): fits nColors   // T326 (Fang-Druid Summoner): filter.js hasAbilities (effects.js find.noAbil)
  // T326 (Evolving Door): "count the colors of the sacrificed creature, then search your library for a creature card that's exactly
  // that many colors plus one": its color count, the sacrificed one's plus N (effects.js find.sacColorsPlus)
  if ((m = eat(/\s+that'?s exactly that many colou?rs plus (one|two|\d+)$/))) find.sacColorsPlus = m[1] === 'one' ? 1 : m[1] === 'two' ? 2 : +m[1];
  if (eat(/\s+that shares a creature type with the sacrificed creature/)) {
    find.shareSac = true;
    if ((m = eat(/\s+and has mana value equal to (\d+) plus that creature'?s mana value/))) find.mv = { op: '=', ref: 'sac', plus: +m[1] };
  }
  // (T326 Ecological Appreciation: "with different names that each have mana value X or less")
  if ((m = eat(/\s+(?:with|that each have) mana value (\d+|x) or (less|greater)(?:, where x is (\d+) plus the sacrificed creature'?s mana value)?/))) find.mv = { op: m[2] === 'less' ? '<=' : '>=', n: m[3] ? null : (m[1] === 'x' ? 'x' : +m[1]), ref: m[3] ? 'sac' : undefined, plus: m[3] ? +m[3] : undefined };
  else if ((m = eat(/\s+with mana value (?:less than or )?equal to (?:(\d+) plus )?(?:the sacrificed (?:creature|artifact|enchantment)'?s|that (?:aura|creature|card|enchantment|artifact)'?s?|the (?:exiled|destroyed) creature'?s)(?: mana value)?/))) find.mv = { op: /less than/.test(m[0]) ? '<=' : '=', ref: /sacrificed/.test(m[0]) ? 'sac' : 'evt', plus: m[1] ? +m[1] : 0 };
  else if ((m = eat(/\s+with mana value less than or equal to that (aura|creature|card)\b/))) find.mv = { op: '<=', ref: 'evt', plus: 0 };
  else if ((m = eat(/\s+with (?:the same mana value as|mana value equal to) (?:this card|~|this creature)(?:'s mana value)?/))) find.mv = { op: '=', ref: 'self', plus: 0 };
  else if ((m = eat(/\s+with lesser mana value\b/))) find.mv = { op: '<', ref: 'evt', plus: 0 };
  else if ((m = eat(/\s+with the same mana value as that card\b/))) find.mv = { op: '=', ref: 'disc', plus: 0 };   // T326 (Disciple of Deceit): the card the discard before it discarded (effects.js ctx.discarded)
  else if ((m = eat(/\s+with mana value less than ~'?s? power\b/))) find.mv = { op: '<', ref: 'selfPower', plus: 0 };
  else if ((m = eat(/\s+with mana value equal to the number of ([a-z]+) counters on (?:~|this [a-z]+|[a-z]+)$/))) find.mv = { op: '=', ref: 'selfCounters', kind: m[1], plus: 0 };   // Yisan, Hibernation's End
  else if ((m = eat(/\s+(?:with|that have) mana value (\d+)\b(?! or)/))) find.mv = { op: '=', n: +m[1] };
  else if ((m = eat(/\s+with mana value (\d+) or (\d+)\b/))) find.mvIn = [+m[1], +m[2]];   // Transit Mage
  else if (eat(/\s+(?:with|that each have) mana value x\b(?! or)/)) find.mv = { op: '=', n: 'x' };   // Night Dealings: the X paid (T326: "with different names that each have mana value X", Uncage the Menagerie)
  // "with mana value less than or equal to the number of lands you control" (Beseech the Queen, Mausoleum Secrets, Bring to
  // Light): an amount read by read/amount.js (P35), counted as the search resolves
  else if ((m = /\s+with mana value less than or equal to ((?:the number of|your devotion to) [a-z ,'-]+)$/.exec(s)) && amountOk(m[1])) { s = s.slice(0, m.index); find.mv = { op: '<=', amt: { kind: 'variable', formula: m[1] } }; }
  // T3: "with mana value less than or equal to your devotion to black" (Grim Servant): filter.js quantity counts devotion (700.5)
  else if ((m = /\s+with mana value less than or equal to (your devotion to (?:white|blue|black|red|green))$/.exec(s))) { s = s.slice(0, m.index); find.mv = { op: '<=', amt: { kind: 'variable', formula: m[1] } }; }
  if ((m = eat(/\s+with (power|toughness) (\d+) or (less|greater)/))) find.stat = { k: m[1], op: m[3] === 'less' ? '<=' : '>=', n: +m[2] };
  else if ((m = eat(/\s+with power or toughness (\d+) or (less|greater)/))) find.statOr = { op: m[2] === 'less' ? '<=' : '>=', n: +m[1] };   // Rootless Yew
  if ((m = eat(/\s+with mana cost ((?:\{[^}]+\}(?:,? or )?)+)/))) find.costs = m[1].split(/,? or /).map(x => x.trim());
  if ((m = eat(/\s+with total mana value (\d+) or less/))) find.totalMv = +m[1];
  if (eat(/\s+that share a land type/)) find.shareLandType = true;
  if (eat(/\s+that doesn'?t share a creature type with a creature you control/)) find.newType = true;
  if (eat(/\s+that doesn'?t share a land type with a land you control/)) find.newLandType = true;   // c5 (Hiveheart Shaman): none of its basic land types among your lands' (effects.js env.yourLandTypes)
  if (eat(/\s+not named ~/)) find.notSelf = true;
  if (eat(/\s+that each have different names/)) find.diffNames = true;
  if ((m = eat(/\s+that shares? a colou?r with an? (legendary )?creature you control/))) find.shareColour = { legendary: !!m[1] };
  else if ((m = eat(/\s+that shares? a colou?r with (?:this planeswalker|this creature|this permanent|~)/))) find.shareColour = { self: true };   // T326 (Kasmina, Enigma Sage: the planeswalker whose ability it is)
  if ((m = eat(/\s+named ~/))) find.name = 'self';
  else if ((m = eat(/\s+named ([a-z0-9][a-z0-9 ,'-]*?)(?=$| with )/))) find.name = m[1].trim();
  eat(/\s+you own(?= with | that |$)/);   // trip3 (Turtles Forever): a library's cards are all its owner's (nothing to check)
  if (eat(/\s+(?:with|that have) different names/)) find.diffNames = true;
  if (eat(/\s+with different powers/)) find.diffPowers = true;   // T326 (Threats Undetected: effects.js search, one card for each power)
  // T326: "a creature card with the same total power and toughness" (Wild Pair): the trigger's creature's power plus toughness, as
  // it is on the battlefield (the handler's env.ptTotal); a card in the library by its printed numbers
  if (eat(/\s+with the same total power and toughness(?=$| )/)) find.samePT = true;
  if (eat(/\s+(?:with a|that each have a) basic land type/)) find.basicType = true;
  // "with the same name as that creature" (Remembrance): the trigger's object (the handler's env.sameName; read() keeps
  // it only for a dies trigger)
  if (eat(/\s+with the same name as (?:that (?:card|creature|artifact|enchantment|land|permanent|spell)|the exiled card|the chosen card)(?=$| )/)) find.sameName = 'that';
  // T326 (Pattern Matcher): "with the same name as another creature you control": a name among the searcher's creatures other than the source (effects.js sameRef 'mine_other')
  else if (eat(/\s+with the same name as another creature you control(?=$| )/)) find.sameName = 'mine_other';
  // T138: "with the same name as target [nontoken] creature" (Pack Hunt, Mask of the Mimic, Bifurcate): a creature on the
  // battlefield the spell targets as it is cast (effects.js search_library rd.sameRef 'target'; rechecked on resolution)
  else if ((m = eat(/\s+with the same name as target (nontoken )?creature(?=$| )/))) { find.sameName = 'target'; find.sameNontoken = !!m[1]; }
  if (find.mv) eat(/\s+and(?=\s+with a different name than each [a-z]+ you control)/);   // e2 (Light-Paws): "with mana value … and with a different name than each Aura you control"
  // "with that name" / "with the chosen name": the card name chosen before it (Memoricide; the handler's env.chosenName)
  if (eat(/\s+with (?:that|the chosen) name(?=$| )/)) find.nameOf = 'chosen';
  if (eat(/\s+(?:which|that) (?:have|has) the same name as the chosen land(?=$| )/)) find.nameOf = 'chosen';   // e2 (Canoptek Wraith): read/choose.js 'land_name' sets the name
  // "with flash" (Mystical Teachings), "with deathtouch, hexproof, reach, or trample" (Mwonvuli Beast Tracker), "with
  // flashback or disturb" (Phantom Carriage), "with enchant creature" (Tallowisp): any one of the printed keywords
  { const s0 = s;   // (e2: words that are not keywords stay where they were: "with a different name than each Aura you control")
    if ((m = eat(/\s+with (enchant creature|(?:(?!or\b)[a-z]+, )*(?!or\b)[a-z]+(?:,? or [a-z]+)?)(?=$| )/))) {
      const ks = m[1] === 'enchant creature' ? ['enchant:creature'] : m[1].split(/,? or |, /).map(x => x.trim());
      if (ks.every(k => k.startsWith('enchant:') || FIND_KW.has(k))) find.kw = ks; else s = s0;
    } }
  if (eat(/\s+with a kicker ability(?=$| )/)) find.kw = ['kicker'];   // c5 (Coralhelm Chronicler: a card with kicker, def.keywords)
  // e2 (Curse of Misfortunes): "that doesn't have the same name as a Curse attached to enchanted player" (the source's enchanted player, every Curse on it)
  if (eat(/\s+that doesn'?t have the same name as a curse attached to enchanted player/)) { find.notNamesOf = 'curse'; find.notNamesOn = 'ench_player'; }
  if ((m = eat(/\s+with a different name than each ([a-z]+) you control/) || eat(/\s+that doesn'?t have the same name as an? ([a-z]+) you control/))) find.notNamesOf = m[1].replace(/s$/, '');
  return s.trim() ? null : find;
}

// ---------------------------------------------------------------------------------------------------- the search sentence
const WHO_RE = /^(?:then )?(?:(you|target players|each player|each opponent|each other player|target player|target opponent|that player|its controller|its owner|their controller|that creature's controller|that land's controller|they|he or she) )?(may )?(?:search|searches) /;
const ZONE_RE = /^(your|their|his or her|its controller's|its owner's|target player's|target opponent's|that player's|an opponent's|each player's|each opponent's) (library and\/or graveyard|graveyard and\/or library|library and graveyard|library|graveyard, hand, and library|graveyard, hand, and\/or library|hand and library|graveyard and library|hand and\/or library|library and\/or hand|graveyard|hand)\b/;
const COUNT = '(up to )?(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|x|any number of|all|that many|\\d+)';
const FIND_RE = new RegExp('^for ' + COUNT + ' (?:(.*?) )??(cards?)(.*?)(?=(?:,|\\.)? (?:and )?(?:then )?(?:reveal|put|puts|exile|exiles|shuffle|shuffles|cast(?! this spell\\b)|attach)\\b|, then|\\.|$)');   // ("…spent to cast this spell": converge's amount, Bring to Light)

function searchWords(s, rd, e) {
  let m = WHO_RE.exec(s);
  if (!m) { rd.unread = 'search: ' + s.slice(0, 60); return rd; }
  const subj = m[1] || 'you'; rd.may = !!m[2];
  let rest = s.slice(m[0].length);
  // "search the top four cards of your library for"
  const tn = /^the top (\w+) cards of /.exec(rest); if (tn) { rd.topN = numOf(tn[1]); rest = rest.slice(tn[0].length); }
  // "your library, graveyard, and/or outside the game" (Invasion of Arcavios): a Commander game has no cards outside the game (the
  // 'outside' form below), so the zones are the library and the graveyard
  rest = rest.replace(/^your library, graveyard,? and\/or outside the game\b/, 'your library and/or graveyard');
  // T326 (Turtles Forever): "your library and/or outside the game for exactly four legendary creature cards you own with different
  // names": no cards outside a Commander game, so the library; "exactly" N in a hidden zone may still find fewer (701.19b); every card
  // in your library is one you own
  { const tf = /^your library and\/or outside the game for exactly (two|three|four|five) ([a-z ]+?) cards you own with different names\b/.exec(rest);
    if (tf) rest = 'your library for ' + tf[1] + ' ' + tf[2] + ' cards with different names' + rest.slice(tf[0].length); }
  rest = rest.replace(/^your library and\/or outside the game\b/, 'your library');
  rest = rest.replace(/^your graveyard, hand and\/or library\b/, 'your graveyard, hand, and/or library');
  rest = rest.replace(/^your library, hand, and\/or graveyard\b/, 'your graveyard, hand, and/or library');   // c5c34c (Runed Crown: the same three zones, another order)   // c5 (Agency Outfitter: no serial comma)   // trip3 (Turtles Forever): the same, the library only
  const z = ZONE_RE.exec(rest);
  if (!z) { rd.unread = 'search where: ' + rest.slice(0, 50); return rd; }
  const whoseW = z[1], zoneW = z[2];
  rest = rest.slice(z[0].length).trim();
  if (zoneW === 'library') rd.zones = ['library'];
  else if (/^(?:library and\/or graveyard|graveyard and\/or library|library and graveyard|graveyard and library)$/.test(zoneW)) rd.zones = ['library', 'graveyard'];
  // "Search your graveyard, hand, and/or library for a card named …" (Gate to the Afterlife, Kassandra): your own three zones
  else if (whoseW === 'your' && /^graveyard, hand,? and(?:\/or)? library$/.test(zoneW)) rd.zones = ['library', 'graveyard', 'hand'];
  // another player's graveyard, hand, and library for cards with a name (Memoricide, Surgical Extraction, Splinter): read
  // only with a name to find (checked after the qualifier, below)
  else if (/^graveyard, hand,? and library$/.test(zoneW)) { rd.zones = ['library', 'graveyard', 'hand']; rd._byNameOnly = true; }
  else if (whoseW === 'your' && /^(?:hand and\/or library|library and\/or hand)$/.test(zoneW)) rd.zones = ['library', 'hand'];   // e3e415 (Aether Searcher: "your hand and/or library")
  else { rd.unread = 'search zones: ' + zoneW; return rd; }
  // whose library, and who searches it
  if (whoseW === 'your') { rd.whose = subj === 'you' ? 'you' : null; rd.searcher = 'owner'; }
  else if (/^(?:their|his or her)$/.test(whoseW)) {
    rd.searcher = 'owner';
    rd.whose = { 'target players': rd.tpN ? 'aims' : null, 'each player': 'each', 'each opponent': 'opps', 'each other player': 'opps', 'target player': 'aim', 'target opponent': 'aim', 'that player': 'that', 'its controller': 'controller', "that creature's controller": 'controller', "that land's controller": 'controller', 'its owner': 'controller', 'their controller': 'controller', they: 'that', 'he or she': 'that' }[subj] || null;
  } else if (subj === 'you' && /^(?:target player's|target opponent's)$/.test(whoseW)) { rd.whose = 'aim'; rd.searcher = 'you'; }
  else if (subj === 'you' && /^(?:its controller's|its owner's)$/.test(whoseW)) { rd.whose = 'controller'; rd.searcher = 'you'; }
  else if (subj === 'you' && whoseW === "that player's") { rd.whose = 'that'; rd.searcher = 'you'; }
  else if (subj === 'you' && whoseW === "each opponent's") { rd.whose = 'opps'; rd.searcher = 'you'; }
  // T326 (Borderland Explorer): "may search their library" with no subject of its own: the sub of a per-player branch ("Each
  // player who discarded a card this way"), that player's (effects.js disc_each binds them)
  if (!rd.whose && !m[1] && /^(?:their|his or her)$/.test(whoseW)) rd.whose = 'that';
  if (!rd.whose) { rd.unread = 'whose library: ' + subj + ' / ' + whoseW; return rd; }
  // what is searched for
  rest = rest.replace(/^for any card\b/, 'for a card');
  // "a Forest card and a Plains card" (Krosan Verge), "an instant card and/or a sorcery card" (Invent): one of each
  let each = null;
  { const em = /^for (?:a|an) ([a-z' -]+?) card,? and(\/or)? (?:a|an) ([a-z' -]+?) card\b/.exec(rest);
    if (em) { const d1 = descOf(em[1]), d2 = descOf(em[3]); if (d1 && d2 && !d1.any && !d2.any) { each = [d1.alts, d2.alts]; rest = 'for ' + (em[2] ? 'up to ' : '') + 'two ' + em[1] + ' or ' + em[3] + ' cards' + rest.slice(em[0].length); } } }
  // "a snow permanent card, a legendary card, or a Saga card" (Search for Glory): one card that fits any of them
  if (!each) { const om = /^for ((?:(?:a|an) [a-z' -]+? card, )+)or (?:a|an) ([a-z' -]+?) card\b/.exec(rest);
    if (om) { const ws = om[1].split(/,\s*/).filter(Boolean).map(x => x.replace(/^(?:a|an) /, '').replace(/ card$/, '')).concat([om[2]]);
      if (ws.length >= 3 && ws.every(w => { const d = descOf(w); return d && !d.any; })) rest = 'for a ' + ws.join(' or ') + ' card' + rest.slice(om[0].length); } }
  // c5c34c (Nissa's Encouragement): "a card named Forest, a card named Brambleweft Behemoth, and a card named Nissa, Genesis Mage": one of
  // each name (a name may hold a comma)
  if (!each) { const n3 = /^for a card named ([a-z0-9 '-]+?), a card named ([a-z0-9 ,'-]+?),? and a card named ([a-z0-9 ,'-]+?)(?=,? reveal\b|\.|$)/.exec(rest);
    if (n3) { each = [{ name: n3[1].trim() }, { name: n3[2].trim() }, { name: n3[3].trim() }]; rest = 'for three cards' + rest.slice(n3[0].length); } }
  // "a card named Alpine Watchdog and/or a card named Igneous Cur" (Alpine Houndmaster): one of each name (each: { name })
  if (!each) { const nm = /^for a card named ([a-z0-9 ,'-]+?) and(\/or)? a card named ([a-z0-9 ,'-]+?)(?=,|\.|$| reveal\b| and put\b)/.exec(rest);   // (c5 Agency Outfitter: "… and put them onto the battlefield")
    if (nm) { each = [{ name: nm[1].trim() }, { name: nm[3].trim() }]; rest = 'for ' + (nm[2] ? 'up to ' : '') + 'two cards' + rest.slice(nm[0].length); } }
  // T326 (Gaea's Balance): "a land card of each basic land type": a Plains card, an Island card, a Swamp card, a Mountain card and a Forest card
  rest = rest.replace(/^for a land card of each basic land type\b/, 'for a plains card, an island card, a swamp card, a mountain card, and a forest card');
  // c5c34c (Journey for the Elixir): "a basic land card and a card named Jiang Yanggu": one of each (a kind, a name)
  if (!each) { const kn = /^for (?:a|an) ([a-z' -]+?) card and a card named ([a-z0-9 ,'-]+?)(?=,|\.|$| reveal\b)/.exec(rest);
    const d1 = kn && descOf(kn[1]); if (d1 && !d1.any) { each = [d1.alts, { name: kn[2].trim() }]; rest = 'for two cards' + rest.slice(kn[0].length); } }
  // three or more: "a white card, a blue card, a black card, a red card, and a green card" (Conflux), "an Island card, a Swamp
  // card, and a Mountain card" (Gem of Becoming): one of each
  if (!each) { const lm = /^for ((?:(?:a|an) [a-z' -]+? card, )+)and (?:a|an) ([a-z' -]+?) card\b/.exec(rest);
    if (lm) { const ws = lm[1].split(/,\s*/).filter(Boolean).map(x => x.replace(/^(?:a|an) /, '').replace(/ card$/, '')).concat([lm[2]]); const ds = ws.map(descOf);
      if (ws.length >= 3 && ds.every(d => d && !d.any)) { each = ds.map(d => d.alts); rest = 'for ' + NUMW[ws.length] + ' ' + ws.join(' or ') + ' cards' + rest.slice(lm[0].length); } } }
  // T3: "an artifact card with a mana ability or a basic land card" (Moonsilver Key): the first kind must have a mana ability
  // (605.1a: printed; fits() asks the card's mana ability records)
  let manaAlt = null;
  { const mm = /^for (?:a|an) ([a-z' -]+?) card with a mana ability or (?:a|an) ([a-z' -]+?) card\b/.exec(rest);
    if (mm) { const d1 = descOf(mm[1]), d2 = descOf(mm[2]); if (d1 && d2 && !d1.any && !d2.any) { manaAlt = { alts: d1.alts.map(x => Object.assign({}, x, { manaAb: true })).concat(d2.alts) }; rest = 'for a card' + rest.slice(mm[0].length); } } }
  // "an instant card or a card with flash" (Mystical Teachings): that type, or any card with that keyword (find.orKw)
  let orKw = null;
  { const om = /^(for (?:a|an) [a-z' -]+? card) or a card with ([a-z]+)\b/.exec(rest);
    if (om && FIND_KW.has(om[2])) { orKw = [om[2]]; rest = om[1] + rest.slice(om[0].length); } }
  // a340 game 7 (Captain Kirk, Boldly Going): "a basic land card or a card named Starship Enterprise": that kind, or that name (find.orName)
  let orName = null;
  { const on = /^(for (?:a|an) [a-z' -]+? card) or a card named ([a-z0-9 ,'-]+?)(?=,|\.|$| reveal\b| and put\b)/.exec(rest);
    if (on) { orName = on[2].trim(); rest = on[1] + rest.slice(on[0].length); } }
  rest = rest.replace(/^(for (?:a|an|one) [a-z ,'-]*?)cards? or (?:an? )?(?=(?:[a-z'-]+ ){0,3}cards?\b)/, '$1or ');
  // "up to two basic land cards and/or Gate cards" (Circuitous Route, Map the Frontier): either kind, any mix
  rest = rest.replace(/^(for (?:up to )?(?:two|three) [a-z ]*?)cards and\/or ([a-z]+) cards\b/, '$1or $2 cards');
  if (rd.landGap) rest = rest.replace(/^for a number of ([a-z]+) cards equal to the difference\b/, 'for x $1 cards');
  // e2 (Wild Endeavor): "for a number of basic land cards equal to the other result" (two dice, one result chosen): the data's
  // amount, read/amount.js 'endeavor' (the result not chosen)
  let dieN = false;
  rest = rest.replace(/^for a number of ([a-z ]+?) cards equal to (?:that|the other) result\b/, (m0, w) => { if (!(e.n && /^(?:that|the other) result$/.test(lc(e.n.formula || '').trim()))) return m0; dieN = true; return 'for x ' + w + ' cards'; });
  // T326 (Burning-Rune Demon): "for exactly two cards …": that many (not "up to"; the search finds as many as it can)
  rest = rest.replace(/^for exactly (two|three|four) (?=[a-z ]*cards\b)/, (m0, w) => { rd.exactly = true; return 'for ' + w + ' '; });
  const f = FIND_RE.exec(rest);
  if (!f) { rd.unread = 'search for: ' + rest.slice(0, 60); return rd; }
  rd.upTo = !!f[1] || f[2] === 'any number of';
  rd.n = f[2] === 'any number of' || f[2] === 'all' ? 'all' : f[2] === 'that many' ? 'data' : numOf(f[2]);
  if (dieN) rd.n = 'data';
  if (rd.perVote && rd.n === 1) { rd.n = 'amt'; rd.nAmt = { kind: 'variable', formula: rd.perVote }; }
  if (rd.landGapMost) rd.n = 'land_gap_most';
  if (rd.landToFive) rd.n = 'land_to_five';   // c5c34c (Natural Balance)
  if (rd.landGap) { rd.n = 'amt'; rd.nAmt = { kind: 'variable', formula: 'the difference between the number of lands the chosen opponent controls and the number of lands you control' }; }   // T326 (Boreas Charger)
  const desc = descOf(f[3] || '');
  if (!desc) { rd.unread = 'search for: ' + (f[3] || '') + ' card'; return rd; }
  const find = desc.any ? {} : { alts: desc.alts };
  // "up to X basic land cards, where X is the number of lands you control" (Boundless Realms, Nightmare Incursion, Traverse
  // the Outlands): X is the data's amount (e.n, F.quantity), for the wordings it is known to count
  { const wx = /^,? where x is (the number of (?:[a-z]+ )?[a-z]+ you control|the number of cards in your hand|the greatest power among creatures you control|the total amount of mana paid this way)$/.exec((f[5] || '').trim());
    if (wx && f[2] === 'x' && e.n && e.n.kind) { rd.n = 'data'; f[5] = ''; }
    // any other "where X is …" read by read/amount.js (Rampant Rejuvenator: "this creature's power"): counted as it resolves
    const wy = !wx && f[2] === 'x' && /^,? where x is ([a-z0-9 ,'-]+?)$/.exec((f[5] || '').trim());
    if (wy && amountOk(wy[1])) { rd.n = 'amt'; rd.nAmt = { kind: 'variable', formula: wy[1] }; f[5] = ''; } }
  // T101: "… search your library for up to three basic Forest cards instead of two" (Nissa's Pilgrimage's spell mastery): the
  // search before it again with this count; what is done with the cards is that search's (copied by walk: rd.insteadOfN)
  { const io = /^ instead of (one|two|three|four)$/.exec(f[5] || ''); if (io && rd.n !== 'all' && typeof rd.n === 'number') { rd.insteadOfN = numOf(io[1]); f[5] = ''; } }
  // "… card you own" in your own zones: every card there is yours (Invasion of Arcavios)
  if (whoseW === 'your' && /^ you own$/.test(f[5] || '')) f[5] = '';
  if (!qualOf(f[5] || '', find)) { rd.unread = 'search qualifier: ' + f[5].trim().slice(0, 50); return rd; }
  if (rd._byNameOnly) { delete rd._byNameOnly; if (!find.nameOf && !find.sameName) { rd.unread = 'search zones: ' + zoneW; return rd; } }
  if (each) find.each = each;
  if (orKw) find.orKw = orKw;
  if (orName) find.orName = orName;
  if (manaAlt) { find.alts = manaAlt.alts; desc.any = false; }
  if (desc.any && !find.sameName && !find.nameOf && !find.kw && !find.mvIn && !find.statOr && !find.mv && !find.name && !find.basicType && !find.notNamesOf && !find.totalMv && !find.diffNames && !find.diffPowers && !find.shareColour && !find.notSelf && !find.shareSac) find.any = true;
  rd.find = find;
  return actions(rest.slice(f[0].length), rd, 'search');
}

/** What is done with the found or picked cards: reveal, where they go, shuffle; anything else is not read. */
function actions(r, rd, form) {
  let s = ' ' + r.replace(/\s+/g, ' ');
  let m;
  const eat = re => { const x = re.exec(s); if (!x) return null; s = s.slice(0, x.index) + ' ' + s.slice(x.index + x[0].length); return x; };
  const OBJ = '(?:it|them|that card|those cards|the card|both|those|the chosen cards?|all of them|each of them|the cards)';
  const HAND = "into (?:your|their|his or her|its owner's|that player's) hand";
  const ZONE = '(into (?:your|their|his or her|its owner\'s|that player\'s) hand|onto the battlefield(?: tapped)?(?: under (?:your|their|its owner\'s|target player\'s) control)?|into (?:your|their|its owner\'s|that player\'s) graveyard|on the bottom of (?:your|their) library|on top of (?:your|their) library)';
  // T27: "Put it onto the battlefield tapped if it's a land card. Otherwise, put it into your hand." (Archdruid's Charm): where
  // it goes by its card type (the data's branch after it, "if it's a land card": put onto the battlefield, is claimed: rdBy)
  if ((m = eat(new RegExp('\\bputs? ' + OBJ + ' onto the battlefield( tapped)? if (?:it|that card)(?:\'s| is) an? (land|creature|artifact|enchantment) card[.,]? otherwise,? puts? ' + OBJ + ' into your hand')))) { rd.to = 'byType'; rd.byType = { type: m[2], tapped: !!m[1] }; rd.toWhose = 'owner'; }
  // T226: "… reveal it, then shuffle. Put that card into your hand if you control an Assassin. Otherwise, put that card on top of
  // your library." (Loyal Inventor): where it goes by what you control (the data's branch after it is claimed: rdBy)
  if ((m = eat(new RegExp('\\bputs? ' + OBJ + ' into your hand if you control an? ([a-z]+)[.,]? otherwise,? puts? ' + OBJ + ' on top of your library')))) { rd.to = 'byCtl'; rd.byCtl = { sub: m[1] }; rd.toWhose = 'owner'; }
  // e2 (Verdant Mastery): "Put one of them onto the battlefield tapped under an opponent's control if the {3}{G} cost was paid.":
  // before the split after it, one found card goes to an opponent the searcher chooses (not a target) when that alternative cost
  // was paid (effects.js rd.oppGive; the data's branch "if the {3}{G} cost was paid" holding these words is this reading's: 'part')
  if ((m = eat(/\bputs? one of them onto the battlefield( tapped)? under an opponent'?s control if the ((?:\{[^}]+\})+) cost was paid\b/))) rd.oppGive = { n: 1, tapped: !!m[1], ifAlt: m[2] };
  // T101: "put one onto the battlefield tapped and the rest into your hand" whose two halves the data also filed as ops of their
  // own (Nissa's Pilgrimage: play_from_zone + draw 'the rest'): the split is read here first; walk claims those ops (rdBy)
  if ((m = eat(new RegExp('\\b(?:and )?puts? (one|two|three) (?:of (?:them|those cards) )?' + ZONE + ' and the (?:other|others|rest) ' + ZONE)))) {
    const z1 = zoneOf(m[2]), z2 = zoneOf(m[3]);
    rd.split = { n: numOf(m[1]), to: z1.to, tapped: z1.tapped, rest: z2.to, restTapped: z2.tapped }; rd.to = 'split'; rd.toWhose = z1.whose; rd._splitWords = m[0];
  }
  for (const t of rd._sibPre || []) if (t && s.includes(t)) s = s.replace(t, ' ');     // another op's words (Peregrination's "shuffle, then scry 1")
  if (eat(new RegExp('\\b(?:and )?reveals? ' + OBJ + '\\b'))) rd.reveal = true;
  if ((m = eat(/\b(?:and |, )?(?:then )?(?:that player |they )?shuffles?(?: (?:your|their) library)?(?:,? and puts? (?:that card|it|them|those cards|the card) on top(?: of (?:your|their) library)?( in any order)?)/))) { rd.shuffle = true; rd.to = 'top'; rd.toWhose = 'owner'; if (m[1]) rd.anyOrder = true; }
  // "then shuffle and put that card third from the top" (Long-Term Plans): rd.depth
  if ((m = eat(/\b(?:and |, )?(?:then )?shuffles?(?: (?:your|their) library)?,? and puts? (?:that card|it) (second|third|fourth|fifth) from the top(?: of (?:your|their) library)?/))) { rd.shuffle = true; rd.to = 'top'; rd.toWhose = 'owner'; rd.depth = { second: 2, third: 3, fourth: 4, fifth: 5 }[m[1]]; }
  if ((m = eat(new RegExp('\\b(?:and )?puts? ' + OBJ + ' into your hand or (?:into your )?graveyard')))) { rd.to = 'choice'; rd.choices = ['hand', 'graveyard']; rd.toWhose = 'owner'; }
  else if (rd.to !== 'split' && (m = eat(new RegExp('\\b(?:and )?puts? (one|two|three|\\w+) (?:of (?:them|those cards) )?' + ZONE + ' and the (?:other|others|rest) ' + ZONE)))) {
    const z1 = zoneOf(m[2]), z2 = zoneOf(m[3]);
    rd.split = { n: numOf(m[1]), to: z1.to, tapped: z1.tapped, rest: z2.to, restTapped: z2.tapped }; rd.to = 'split'; rd.toWhose = z1.whose;
  } else if ((m = eat(new RegExp('\\b(?:and )?(?:then )?puts? ' + OBJ + ' ' + ZONE)))) { const z = zoneOf(m[1]); rd.to = z.to; rd.tapped = z.tapped; rd.toWhose = z.whose;
 }
  else if ((m = eat(new RegExp('\\b(?:and )?exiles? ' + OBJ + '( face down)?')))) { rd.to = 'exile'; rd.faceDown = !!m[1]; rd.toWhose = 'owner'; }
  // T3: "put that card onto the battlefield with an additional +1/+1 counter on it" (Neoform), "with seven charge counters on
  // it" (Captain Jean-Luc Picard): it enters with them (122.6; Game#move withCounters)
  // trip3 (Arachnus Spinner): "put it onto the battlefield attached to target creature": the Aura enters on the ability's own target
  // creature (effects.js auraOn 'target'; 303.4f), when it is still legal and could wear it
  if (rd.to === 'battlefield' && eat(/\battached to target creature\b/)) rd.auraOn = 'target';
  if (rd.to === 'battlefield' && eat(/\battached to this (?:creature|equipment)\b/)) rd.auraOn = 'self';   // trip3 (Boonweaver Giant): onto the source (effects.js auraOn 'self')
  if (rd.to === 'battlefield' && (m = eat(/\bwith (an additional|an?|one|two|three|four|five|six|seven|eight|nine|ten)(?: additional)? ([a-z0-9+\/-]+) counters? on (?:it|them)\b/))) rd.withCounters = { [m[2]]: m[1] === 'an additional' ? 1 : numOf(m[1]) };
  if (eat(/\b(?:and |, )?(?:then )?(?:that player |the player |they )?(?:shuffles?|shuffle)(?: (?:your|their|that) library)?\b/)) rd.shuffle = true;
  void HAND;
  for (const t of rd._sib || []) if (t && s.includes(t)) s = s.replace(t, ' ');
  delete rd._sib;
  const left = s.replace(/[,.]/g, ' ').replace(/\b(?:and|then)\b/g, ' ').trim();
  if (left) { rd.unread = (form === 'search' ? 'after the search: ' : 'pick: ') + left.slice(0, 60); return rd; }
  if (rd.to === undefined) rd.to = null;
  if (rd.shuffle === undefined) rd.shuffle = false;
  return rd;
}
function zoneOf(w) {
  if (/hand$/.test(w)) return { to: 'hand', whose: /^into (?:your)/.test(w) ? 'you' : 'owner' };
  if (/^onto the battlefield/.test(w)) return { to: 'battlefield', tapped: /tapped/.test(w), whose: /under your control/.test(w) ? 'you' : /under target player's control/.test(w) ? 'target' : 'owner' };   // (T219: 'target': Yavimaya Dryad)
  if (/graveyard$/.test(w)) return { to: 'graveyard', whose: 'owner' };
  if (/^on the bottom/.test(w)) return { to: 'bottom', whose: 'owner' };
  return { to: 'top', whose: 'owner' };
}

// ---------------------------------------------------------------------------------------------------- picks without a search
const PICK_RE = new RegExp('^(?:then )?(?:you may )?(?:(reveal) )?' + COUNT.replace('(a|an|one', '(a|an|one|all') + ' (?:(.*?) )?(cards?)( from among them| from among (?:those cards|the revealed cards|the cards revealed this way)| revealed this way| of them| of those cards)(.*)$');

function pickWords(s, rd) {
  let m;
  // "Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on
  // the bottom of your library in a random order." (Ajani, Valiant Protector): form 'until' (find, to, tapped)
  // "… until you reveal a creature card that shares a creature type with the sacrificed creature" (Descendants' Fury): find.shareSac
  if ((m = /^reveal cards from the top of your library until you reveal an? ([a-z ]+?) card( that shares a creature type with the sacrificed creature)?\. put that card (into your hand|onto the battlefield(?: tapped)?) and the rest on the bottom of your library in a random order$/.exec(s))) {
    const d = descOf(m[1]);
    if (d && !d.any) { rd.form = 'until'; rd.find = { alts: d.alts }; if (m[2]) rd.find.shareSac = true; rd.to = /hand/.test(m[3]) ? 'hand' : 'battlefield'; rd.tapped = /tapped/.test(m[3]); return rd; }
  }
  // T326 day B (Kethek, Crucible Goliath): "If you do [sacrifice another creature], reveal cards … until you reveal a nonlegendary
  // creature card with lesser mana value, put it onto the battlefield, then put the rest on the bottom of your library in a random
  // order": lesser than the sacrificed creature's (find.lessSacMv, its last known mana value)
  if ((m = /^reveal cards from the top of your library until you reveal an? ([a-z ]+?) card with lesser mana value, put it (into your hand|onto the battlefield(?: tapped)?), then put the rest on the bottom of your library in a random order$/.exec(s))) {
    const d = descOf(m[1]);
    if (d && !d.any) { rd.form = 'until'; rd.find = { alts: d.alts, lessSacMv: true }; rd.to = /hand/.test(m[2]) ? 'hand' : 'battlefield'; rd.tapped = /tapped/.test(m[2]); return rd; }
  }
  // "Discover 4." (701.57a) filed as a search (Hidden Courtyard, Buried Treasure): the discover code in run() does it
  // (form 'discover', n); "Discover X, where …" and "discover again for the same value" stay unread
  if ((m = /^discover (\d+)$/.exec(s))) { rd.form = 'discover'; rd.n = +m[1]; return rd; }
  if (/^discover again for the same value$/.test(s)) { rd.form = 'discover'; rd.n = 'x'; rd.nOf = 'evt_n'; return rd; }   // c5c34c (Curator of Sun's Creation): the triggering discover's value (effects.js evt.n)
  // "For each card type, you may put a card of that type from among the revealed cards into your hand" (Atraxa, Grand
  // Unifier): up to one card for each of the eight card types (205.2a), a card filling one type only (find.each)
  if ((m = /^for each card type, you may put a card of that type from among (?:them|those cards|the revealed cards) (into your hand|into your graveyard|onto the battlefield)$/.exec(s))) {
    const ts = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'land', 'planeswalker', 'sorcery'];
    rd.form = 'among'; rd.may = true; rd.upTo = true; rd.n = ts.length; rd.find = { any: true, each: ts.map(t => descOf(t).alts) };
    const z = zoneOf(m[1]); rd.to = z.to; rd.tapped = !!z.tapped; rd.rest = null; return rd;
  }
  // c5c34c (Selective Adaptation): "Choose from among them a card with flying, a card with first strike, and so on for double
  // strike, …, and vigilance. Put one of the chosen cards onto the battlefield," : up to one card for each keyword (find.each, a card
  // fills one keyword only); rd.oneBf: one chosen card onto the battlefield, the other chosen cards into the hand (the next step, 'part')
  { const km = /^choose from among (?:them|those cards|the revealed cards) a card with ([a-z ]+), a card with ([a-z ]+), and so on for ([a-z ,]+?),? and ([a-z ]+)\. put one of the chosen cards onto the battlefield,?$/.exec(s);
    const ks = km && [km[1], km[2], ...km[3].split(/, /), km[4]].map(x => x.trim());
    if (ks && ks.every(k => FIND_KW.has(k))) { rd.form = 'among'; rd.may = false; rd.upTo = true; rd.n = ks.length; rd.find = { any: true, each: ks.map(k => ({ kw: [k] })) }; rd.to = 'hand'; rd.oneBf = true; rd.tapped = false; rd.rest = null; return rd; } }
  if (/^the other chosen cards into your hand,?$/.test(s)) { rd.form = 'part'; return rd; }
  // e2 (Green Sun's Twilight): "Choose a creature card and/or a land card from among them. Put those cards into your hand": the pick
  // of one of each (find.each), into the hand; "If X is 5 or more, instead put the chosen cards onto the battlefield or into your
  // hand and the rest …": this pick goes onto the battlefield then (rd.insteadXBf, read below), the branch only moves the rest; the AI never
  // keeps a chosen creature or land in hand instead, so "or into your hand" is not offered)
  { const cm = /^choose an? ([a-z]+) card and\/or an? ([a-z]+) card from among (?:them|those cards|the revealed cards)\. put those cards (into your hand|onto the battlefield(?: tapped)?)$/.exec(s);
    const d1 = cm && descOf(cm[1]), d2 = cm && descOf(cm[2]);
    if (d1 && d2 && !d1.any && !d2.any) { rd.form = 'among'; rd.may = false; rd.upTo = true; rd.n = 2; rd.find = { any: true, each: [d1.alts, d2.alts] }; const z = zoneOf(cm[3]); rd.to = z.to; rd.tapped = !!z.tapped; rd.rest = null; return rd; } }
  { const im = /^instead put the chosen cards onto the battlefield or into your hand and the rest on the bottom of your library in (a random|any) order$/.exec(s);
    // (the chosen cards are moved by the pick before, insteadXBf; this branch replaces the data's "the rest …" step before it, so it
    // puts the rest on the bottom itself: form 'rest')
    if (im && rd.chosenEach) { rd.form = 'rest'; rd.rest = im[1] === 'a random' ? 'bottom_random' : 'bottom_any'; return rd; } }
  if (/^(?:you may )?shuffle your library$/.test(s)) { rd.form = 'shuffle'; return rd; }
  if (/^target player shuffles(?: their library)?$/.test(s)) { rd.form = 'shuffle'; rd.tp = true; return rd; }   // T201: Lantern of Insight (that player's own library)
  if (/^if you search your library this way, shuffle$/.test(s)) { rd.form = 'shuffle'; rd.ifSearched = true; return rd; }
  // T138: "Reveal cards from the top of your library until you reveal two land cards. Put those land cards onto the battlefield
  // tapped and the rest on the bottom of your library in a random order" (Skyserpent Seeker, U.S.S. Voyager): the cards the
  // reveal-until found (ctx.revealHits), all of them (form 'that', hits)
  if ((m = /^(?:then )?put those ([a-z]+) cards (into your hand|onto the battlefield(?: tapped)?)( and the rest on the bottom of your library in (?:a random|any) order)?$/.exec(s))) {
    const d = descOf(m[1]);
    if (d && !d.any) { rd.form = 'that'; rd.hits = true; const z = zoneOf(m[2]); rd.to = z.to; rd.tapped = !!z.tapped; rd.may = false;
      rd.rest = m[3] ? (/random/.test(m[3]) ? 'bottom_random' : 'bottom_any') : null; return rd; }
  }
  // trip3 (Thicket Elemental): "… and shuffle all other cards revealed this way / the rest into your library": the revealed cards are
  // still in the library (effects.js 'that'), it is shuffled (rd.rest 'shuffle')
  if ((m = /^(?:then )?(?:and )?(?:you may )?put (?:that card|it) (into your hand|onto the battlefield(?: tapped)?)( and the rest on the bottom of your library in (?:a random|any) order| and shuffle (?:all other cards revealed this way|the rest) into your library)?$/.exec(s))) {
    rd.form = 'that'; const z = zoneOf(m[1]); rd.to = z.to; rd.tapped = !!z.tapped; rd.may = /you may/.test(s);
    rd.rest = m[2] ? (/shuffle/.test(m[2]) ? 'shuffle' : /random/.test(m[2]) ? 'bottom_random' : 'bottom_any') : null; return rd;
  }
  if ((m = /^(?:and |then )?(?:put )?the rest (?:on the bottom of your library in (a random|any) order|into your graveyard|into your hand)\.?$/.exec(s))) {
    rd.form = 'rest'; rd.rest = m[1] ? (m[1] === 'a random' ? 'bottom_random' : 'bottom_any') : /graveyard/.test(s) ? 'graveyard' : 'hand'; return rd;
  }
  // "put one of them into your hand", "put two of those cards into your hand"
  if ((m = /^(?:then )?(?:you may )?put (a|an|one|two|three|\w+) of (?:them|those cards) (into your hand|onto the battlefield(?: tapped)?|into your graveyard)(.*)$/.exec(s))) {
    rd.form = 'among'; rd.n = numOf(m[1]); rd.find = { any: true }; const z = zoneOf(m[2]); rd.to = z.to; rd.tapped = !!z.tapped; rd.may = /you may/.test(s);
    return restOf(m[3], rd);
  }
  // trip3 (Hew the Entwood): "Choose any number of artifact and/or land cards revealed this way. Put all nonland cards chosen this way onto
  // the battlefield, then put all land cards chosen this way onto the battlefield tapped": any of them, the lands tapped, the others first
  if (/^choose any number of artifact and\/or land cards revealed this way\. put all nonland cards chosen this way onto the battlefield, then put all land cards chosen this way onto the battlefield tapped,?$/.test(s)) {
    rd.form = 'among'; rd.may = false; rd.upTo = true; rd.n = 'all'; rd.find = { alts: descOf('artifact and/or land').alts }; rd.to = 'battlefield'; rd.tapped = false; rd.landTapped = true; rd.rest = null; return rd;
  }
  // "you may reveal a creature card from among them and put it into your hand", "put up to two land cards from among them onto the battlefield tapped"
  const pm = /^(?:then )?(you may )?(reveal |put )(.*)$/.exec(s.replace(/^and (up to (?:one|two|three|\w+) )/, 'put $1'));
  if (pm) {
    const body2 = pm[3];
    const f = new RegExp('^' + COUNT + ' (?:(.*?) )??(cards?)((?: (?:that|that\'s|with) [^,]*?)?)( from among them| from among (?:those cards|the revealed cards)| revealed this way)(.*)$').exec(body2);   // (T326 Guildpact Paragon: "that's exactly two colors")
    if (f) {
      rd.form = 'among'; rd.may = !!pm[1]; rd.reveal = pm[2] === 'reveal ';
      rd.upTo = !!f[1] || f[2] === 'any number of'; rd.n = f[2] === 'any number of' || f[2] === 'all' ? 'all' : numOf(f[2]);
      // "a Cleric card, a Rogue card, a Warrior card, and/or a Wizard card" (Harper Recruiter, Kaalia): up to one of each (find.each)
      let each = null;
      // trip3 (Frontier Seeker): "a Mount creature card or a Plains card": one card that is either (descOf alts), not one of each
      { const om = /^([^,]+?) cards? or an? ([^,]+)$/.exec(f[3] || ''); if (om && (f[2] === 'a' || f[2] === 'an') && !/\band\b/.test(f[3])) f[3] = om[1] + ' or ' + om[2]; }
      // trip3 (Paradox Surveyor): "a land card or a card with {X} in its mana cost": the qualifier is the second item's (descOf xCost)
      { const xm = /^(.+?) cards? or an?$/.exec(f[3] || ''); if (xm && (f[2] === 'a' || f[2] === 'an') && /^ with \{x\} in its mana cost$/i.test(f[5] || '')) { f[3] = xm[1] + ' or card with {x} in its mana cost'; f[5] = ''; rd.ownQual = true; } }
      if (/\bcards?,? (?:and\/or |or |and )?an? /.test(f[3] || '')) {
        const ws = ((f[2] === 'a' || f[2] === 'an' ? f[2] + ' ' : '') + f[3] + ' card').split(/,? and\/or |,? and |, /).map(x => x.trim().replace(/^(?:a|an) /, '').replace(/ card$/, ''));
        const ds = ws.map(descOf);
        if (!/\band\/or\b/.test(f[3]) || ws.length < 2 || !ds.every(x => x && !x.any)) { rd.unread = 'pick: one of each of ' + f[3].slice(0, 40); return rd; }
        each = ds.map(x => x.alts); f[3] = ''; rd.n = ws.length; rd.upTo = true;
      }
      const desc = descOf(f[3] || '');
      if (!desc) { rd.unread = 'pick: ' + (f[3] || '') + ' card'; return rd; }
      rd.find = each ? { any: true, each } : desc.any ? { any: true } : { alts: desc.alts };
      if (f[5] && !qualOf(f[5], rd.find)) { rd.unread = 'pick qualifier: ' + f[5].trim().slice(0, 50); return rd; }
      let tail = f[7].trim();
      const zm = /^(?:and put (?:it|them|that card|those cards) )?(into your hand|onto the battlefield(?: tapped)?|into your graveyard)(.*)$/.exec(tail);
      if (!zm) { rd.unread = 'pick: ' + s.slice(0, 60); return rd; }
      const z = zoneOf(zm[1]); rd.to = z.to; rd.tapped = !!z.tapped;
      return restOf(zm[2], rd);
    }
  }
  rd.unread = 'pick: ' + s.slice(0, 60);
  return rd;
}
function restOf(t, rd) {
  const s = t.trim().replace(/^,\s*/, '').replace(/\.$/, '');
  if (!s) { rd.rest = null; return rd; }
  // "If this spell was kicked, put two of those cards into your hand instead" (Consult the Star Charts): the branch's
  // condition replaces the pick before it (effects.js run: RB.insteadOf); this pick itself is the plain one
  if (s === 'instead') { rd.rest = null; return rd; }
  // T326 (Mitotic Manipulation: "You may put one of those cards onto the battlefield if it has the same name as a permanent."): only a
  // card named as a permanent on the battlefield, any player's (effects.js pickLooked sameNamePerm)
  if (s === 'if it has the same name as a permanent' && rd.find) { rd.find = Object.assign({}, rd.find, { sameNamePerm: true }); rd.rest = null; return rd; }
  let m;
  // (T201: or the next sentence, glued on by the data: ". Put the rest on the bottom of your library in any order", Adventurous Impulse)
  if (/^(?:,\s*)?(?:and |, )?then shuffle(?: your library)?$/.test(s)) { rd.rest = 'shuffle'; return rd; }   // T226: "…, then shuffle" (Through the Forest Gate): the rest stay, the library shuffled
  if ((m = /^(?:and (?:put )?|\.\s*put )the rest (?:on the bottom of your library in (a random|any) order|into your graveyard|into your hand)$/.exec(s))) { rd.rest = m[1] ? (m[1] === 'a random' ? 'bottom_random' : 'bottom_any') : /graveyard/.test(s) ? 'graveyard' : 'hand'; return rd; }
  rd.unread = 'pick, then: ' + s.slice(0, 50);
  return rd;
}

// ---------------------------------------------------------------------------------------------------- read
/**
 * Read one search_library effect. `a` is the ability it belongs to (its words hold what an effect filed without text says).
 * `done` (from parse) is the set of sentences an earlier search effect of the same ability read already.
 */
function read(e, a, def, done) {
  // cleave's bracketed words (702.148): cleave is never cast here (read/cost.js NOT_RUN), so the spell is read with them
  const unbr = t => (t == null ? t : String(t).replace(/[[\]]/g, ''));
  let own = strip(clean(unbr(e.text), def));
  let at = clean(unbr(a && a.text), def);
  // house playtest A67 (Transmute Artifact): "search your library for an artifact card. If that card's mana value is less than or equal
  // to the sacrificed artifact's mana value, put it onto the battlefield. If it's greater, you may pay {X}, where X is the difference.
  // If you do, put it onto the battlefield. If you don't, put it into its owner's graveyard. Then shuffle.": the found card's place
  // depends on the artifact the step before sacrificed (effects.js search 'transmute'; it found the card and put it nowhere)
  if (/\bsearch your library for an artifact card\. if that card'?s mana value is less than or equal to the sacrificed artifact'?s mana value, put it onto the battlefield\. if it'?s greater, you may pay \{x\}, where x is the difference\. if you do, put it onto the battlefield\. if you don'?t, put it into its owner'?s graveyard\. then shuffle\.?$/.test(lc(at || '')) && /^search your library for an artifact card\b/.test(lc(own || '')))
    return { form: 'transmute', type: 'artifact' };
  if (/^search that player'?s library for a card with the same name as that permanent\b/.test(lc(own || '')) && lc(at || '').includes("for each tapped nonland permanent target opponent controls, search that player's library for a card with the same name as that permanent. put those cards onto the battlefield under your control, then that player shuffles")) { e.rd = { key: 'by:tapped_namesakes', form: 'by', by: 'repeat_for_each' }; return e.rd; }   // e3 (Dichotomancy, read/repeat_for_each.js tapped_namesakes)
  // c5c34c (Invasive Surgery): "search the graveyard, hand, and library of that spell's controller for any number of cards with the same
  // name as that spell, exile those cards, then that player shuffles": Counterbore's search, in other words (the searcher exiles every one)
  if (/^search the graveyard, hand, and library of that spell'?s controller for any number of cards with the same name as that spell\.?$/.test(String(own || '').trim()) && /\bexile those cards, then that player shuffles\b/.test(lc(at))) own = "search its controller's graveyard, hand, and library for all cards with the same name as that spell and exile them";
  // c5c34c (Parallel Thoughts): "search your library for seven cards, exile them in a face-down pile, and shuffle that pile. Then shuffle
  // your library.": seven cards of the searcher's choice, exiled face down as this permanent's pile (src.pile, in a random order;
  // effects.js search 'pile'), read by its draw replacement (Game#drawReplaced 'pile_top')
  // (e3 Mangara's Tome: five cards, its {2} ability's next-draw replacement takes from the pile, read/branch.js next_draw_pile)
  { const pm = /^search your library for (five|seven) cards, exile them in a face-down pile, and shuffle that pile\. then shuffle your library\.?$/.exec(String(own || at || '').trim()) || /^(?:when (?:this artifact|this enchantment|~) enters, )?search your library for (five|seven) cards, exile them in a face-down pile, and shuffle that pile\. then shuffle your library\.?$/.exec(lc(at || '').trim()); if (pm) { const n = pm[1] === 'five' ? 5 : 7; return { key: 'pile' + n, form: 'pile', n, may: false, to: 'exile' }; } }
  // twin (Shai-Hulud): "… destroy all artifacts and enchantments. For each player who controlled a permanent destroyed this way,
  // search your library for a basic land card or a Desert card. Put those cards onto the battlefield tapped, then shuffle.": one
  // search for that many cards, each a basic land or a Desert (read/amount.js wayAmt destroyedCtls)
  if (/^put those cards onto the battlefield tapped, then shuffle\.?$/.test(lc(own || '').trim()) && /\bfor each player who controlled a permanent destroyed this way, search your library for a basic land card or a desert card\. put those cards onto the battlefield tapped, then shuffle\b/.test(lc(at || '')))
    own = 'search your library for x basic land or desert cards, where x is the number of players who controlled a permanent destroyed this way, put them onto the battlefield tapped, then shuffle';
  // c5c34c (Clarion Ultimatum): "Choose five permanents you control. For each of those permanents, you may search your library for a
  // card with the same name as that permanent. Put those cards onto the battlefield tapped, then shuffle." (effects.js search 'same_names')
  if (/^choose five permanents you control\. for each of those permanents, you may search your library for a card with the same name as that permanent\. put those cards onto the battlefield tapped, then shuffle\.?$/.test(String(at || '').trim())) return { key: 'clarion', form: 'same_names', n: 5, may: true, to: 'battlefield', tapped: true };
  /* c5c34c (Mimeofacture): "Choose target permanent an opponent controls. Search that player's library for a card with the same name and put
     it onto the battlefield under your control. Then that player shuffles.": the target's controller's library, its name (effects.js sameRef
     'target' samePermOpp; whose 'controller' is the target's) */
  if (/^choose target permanent an opponent controls\. search that player'?s library for a card with the same name and put it onto the battlefield under your control\. then that player shuffles\.?$/.test(lc(at).trim()))
    return { key: lc(at), form: 'search', may: false, zones: ['library'], whose: 'controller', searcher: 'you', upTo: false, n: 1, find: { sameName: 'target', sameNontoken: false }, to: 'battlefield', tapped: false, toWhose: 'you', shuffle: true, sameRef: 'target', samePermOpp: true };
  // A keyword that is a search (702.29 typecycling, 702.53 transmute): its reminder text is the search.
  { const kc = /^(basic land|[a-z]+)cycling\b/.exec(at), tm = /^transmute\b/.test(at);
    if (kc && !/\bsearch\b/.test(at)) at = 'search your library for a' + (/^[aeiou]/.test(kc[1]) ? 'n ' : ' ') + kc[1] + ' card, reveal it, put it into your hand, then shuffle.';
    else if (tm) { const RK = require('./keyword'), r = RK.kw(def, 'transmute'); at = r ? RK.transmuteSearch(r) : 'search your library for a card with the same mana value as this card, reveal it, put it into your hand, then shuffle.'; } }   // K5: the read reminder (Tolaria West: mana value 0)
  // T326: a mode of a modal ability ("• Search your library for a Cave card, put it onto the battlefield tapped, then shuffle. / •
  // Put three +1/+1 counters on a Cave you control. …", Cosmium Confluence): its own bullet's words only, not the next mode's
  if (own && a && /•/.test(String(a.text || '')) && (a.effects || []).some(x => x && x.op === 'modal' && x.modes && (x.modes.options || []).some(o => [].concat(o).includes(e)))) {
    const ln = String(a.text).split(/\n|(?=•)/).map(x => x.replace(/^\s*•\s*/, '').trim()).filter(Boolean).map(x => clean(unbr(x), def)).filter(x => strip(x).includes(own) || own.includes(strip(x)));
    if (ln.length === 1) at = ln[0];
  }
  // e3e415 (Seek): the data gives the search the last sentence's words only; the life between is its own gain_life effect (cards.js)
  if (/^then that player shuffles\.?$/.test(String(own || '').trim()) && /^search target opponent's library for a card and exile it\. you gain life equal to its mana value\. then that player shuffles\.?$/.test(String(at || '').trim())) own = "search target opponent's library for a card and exile it. then that player shuffles.";
  // T326 (Lost Legacy): the name choice filed in the search's own words ("Choose a nonartifact, nonland card name. Search …"): the
  // search's words alone, the choice Memoricide's (rd.chooseName, below)
  { const cm = /^choose an? [a-z, ]*?card name\. (search\b.*)$/.exec(String(own || '').trim()); if (cm && new RegExp('\\bchoose an? [a-z, ]*?card name\\. search\\b').test(at)) own = cm[1]; }
  const key = [own, at.length, e.target && e.target.who, e.zone_to || ''].join('|');
  if (e.rd && e.rd.key === key) return e.rd;
  // trip3 (Spinnerette, Arachnobat): "open an Attraction" filed as a search: no Attraction deck, nothing is opened (read/attraction.js)
  if (require('./attraction').isOpen(own || at)) { e.rd = { key, form: 'attraction' }; return e.rd; }
  if (e.rdBy === 'reveal') { e.rd = { key, form: 'by', by: 'reveal' }; return e.rd; }   // P45b: read/reveal.js read these words as the reveal's
  if (e.rdBy === 'search_library') { e.rd = { key, form: 'part' }; return e.rd; }       // T172: an earlier search read these words (oppSplit)
  // e3e415 (Desperate Research): "Choose a card name other than a basic land card name. Reveal the top seven cards of your library and
  // put all of them with that name into your hand. Exile the rest.": every revealed card with the chosen name, into the hand (as Wood
  // Sage's, read/reanimate.js among_lib); the exile after it takes the rest
  if (/^put all of them with that name into your hand\.?$/.test(own.trim()) && /\bchoose an? (?:[a-z]+ )?card name(?: other than a basic land card name)?\. reveal the top \w+ cards of your library and put all of them with that name into your hand\b/.test(at)) {
    e.rd = { key, form: 'among', may: false, reveal: false, upTo: false, n: 'all', find: { any: true, nameOf: 'chosen' }, to: 'hand', tapped: false, rest: null }; return e.rd; }
  // trip3 (Rootweaver Druid): "each opponent may search their library for up to three basic land cards. They each put one of those cards
  // onto the battlefield tapped under your control and the rest onto the battlefield tapped under their control. Then each player who
  // searched their library this way shuffles.": one reading (effects.js 'gift_lands'; the data's two puts are its steps: rdBy)
  { const gm = /^(?:when this creature enters, )?each opponent may search their library for up to (two|three|four|\d+) basic land cards\. they each put one of those cards onto the battlefield tapped under your control and the rest onto the battlefield tapped under their control\. then each player who searched their library this way shuffles\.?$/.exec(lc(a && a.text).trim());
    if (gm && e.target && e.target.who === 'each_opponent') {
      for (const x of (a.effects || [])) if (x && x !== e && x.op === 'play_from_zone') { x.rdBy = 'search_library'; try { x.rd = { form: 'by', by: 'search_library' }; } catch (_) { /* fixed */ } }
      e.rd = { key, form: 'gift_lands', n: { two: 2, three: 3, four: 4 }[gm[1]] || +gm[1] }; return e.rd; } }
  // T326 (Collision of Realms): "Each player who shuffled a nontoken creature into their library this way reveals cards from the top of
  // their library until they reveal a creature card, then puts that card onto the battlefield and the rest on the bottom of their library
  // in a random order.": each such player (the tuck before it: ctx.removedAll), effects.js 'collision'; the condition is this reading's
  // and the tuck of the rest after it too (rdBy)
  if (/^reveals cards from the top of their library until they reveal a creature card, then puts that card onto the battlefield$/.test(own) && e.condition
    && /^each player who shuffled a nontoken creature into their library this way$/i.test(String(e.condition.text || '').trim()) && a) {
    const L = a.effects || [], i = L.indexOf(e), nx = i >= 0 ? L[i + 1] : null, pv = i > 0 ? L[i - 1] : null;
    if (nx && nx.op === 'tuck' && /^and the rest on the bottom of their library in a random order\.?$/i.test(String(nx.text || '').trim()) && pv && pv.op === 'tuck' && /^each player shuffles all creatures they own into their library\.?$/i.test(String(pv.text || '').trim())) {
      try { Object.defineProperty(nx, 'rdBy', { value: 'search_library', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      e.rd = { key, form: 'collision', condRead: true }; return e.rd; } }
  // T288: "Then if <condition>, repeat this process once." filed as a search of its own (Claim Jumper): the ability's search
  // again, as it was read (before: the sentence counted as part of the first search, and the repeat searched nothing)
  if (/^(?:then )?repeat this process once$/.test(own) && a) {
    const prior = []; const fl = xs => { for (const x of xs || []) if (x) { if (x.op === 'search_library' && x !== e && /\bsearch/.test(String(x.text || '').toLowerCase())) prior.push(x); fl(x.sub); } }; fl(a.effects);
    const r0 = prior.length === 1 ? read(prior[0], a, def, done) : null;
    if (r0 && r0.form === 'search' && !r0.unread) { e.rd = Object.assign({}, r0, { key, repeatOf: true }); return e.rd; }
  }
  const rd = { key, form: 'search' };
  const ss = sentences(at);
  // T326: "choose an opponent who controls more lands than you. Search your library for a number of Plains cards equal to the
  // difference" (Boreas Charger): the count is that land difference (read/amount.js 'land_gap': the most an opponent leads by)
  { const lg = /^choose an opponent who controls more lands than you\. (?=search your library for a number of [a-z]+ cards equal to the difference\b)/.exec(own); if (lg) { own = own.slice(lg[0].length); rd.landGap = true; } }
  // T326 (Scholarship Sponsor): "each player who controls fewer lands than the player who controls the most lands searches their library
  // for a number of basic land cards less than or equal to the difference": each such player, up to the lands they trail the most by
  // (effects.js rd.n 'land_gap_most': a player who trails by none does not search)
  { const lm = /^each player who controls fewer lands than the player who controls the most lands searches their library for a number of ([a-z ]+?) cards less than or equal to the difference\b/.exec(own);
    if (lm) { own = 'each player searches their library for up to two ' + lm[1] + ' cards' + own.slice(lm[0].length); rd.landGapMost = true; rd.condRead = true; } }
  // c5c34c (Natural Balance): "Each player who controls four or fewer lands may search their library for up to X basic land cards and put
  // them onto the battlefield, where X is five minus the number of lands they control. Then each player who searched their library this
  // way shuffles.": each such player, up to five minus their lands (effects.js rd.n 'land_to_five': a player with five or more does not search)
  if (/^each player who controls six or more lands chooses five lands they control and sacrifices the rest\. each player who controls four or fewer lands may search their library for up to x basic land cards and put them onto the battlefield, where x is five minus the number of lands they control\. then each player who searched their library this way shuffles\.?$/.test(String(at || '').toLowerCase().trim())
    && e.condition && /^each player who controls four or fewer lands$/i.test(String(e.condition.text || '').trim())) { own = 'each player may search their library for up to five basic land cards and put them onto the battlefield, then shuffle'; rd.landToFive = true; rd.condRead = true; }
  // Aven Mindcensor: a replacement of every search an opponent makes (701.23f)
  { const mm = /\bif an opponent would search a library, that player searches the top (\w+) cards of that library instead\b/.exec(at);
    if (mm) { rd.form = 'replace'; rd.top = numOf(mm[1]); rd.scope = 'opps'; if (rd.top == null) rd.unread = 'searches the top: ' + mm[1]; return rd; } }
  if (/\b(?:manifest|cloak)\b/.test(own + ' ' + lc(e.keyword))) { rd.form = 'by'; rd.by = /cloak/.test(own) ? 'cloak' : 'manifest'; return rd; }
  // the sentence(s) that hold this effect: its own words, else the ability's sentence that searches
  // an effect whose words span several sentences ("Choose target creature. When that creature dies this turn, search …"): the one that searches
  let i = own ? ss.findIndex(x => (strip(x).includes(own) || own.includes(strip(x))) && (/\bsearch/.test(x) || !/\bsearch/.test(own))) : ss.findIndex((x, k) => /\bsearch(?:es)?\b/.test(x) && !(done && done.has(k)));
  if (i < 0 && own) i = ss.findIndex(x => strip(x).includes(own.slice(0, 30)));
  // the data kept only the end of the search sentence ("reveal it, then shuffle" of "search your library for an Equipment card,
  // reveal it, put it into your hand, then shuffle": Fighter Class, Vorinclex): the ability's one search sentence, when every
  // word of the effect is in it, in order
  if (i < 0 && own && !/\bsearch/.test(own)) {
    const hits = ss.map((x, k) => k).filter(k => /\bsearch(?:es)? (?:your|their|target|that|its|each)\b/.test(ss[k]));
    const inOrder = (a, b) => { let p = 0; for (const w of a.split(/[ ,.]+/).filter(Boolean)) { const q = b.indexOf(w, p); if (q < 0) return false; p = q + w.length; } return true; };
    if (hits.length === 1 && (a && a.effects || []).filter(x => x && x.op === 'search_library').length === 1 && inOrder(own, strip(ss[hits[0]]))) i = hits[0];
  }
  // a search whose words are only partly in the effect ("put it onto the battlefield tapped, then shuffle"): the sentence
  // that holds them starts with the search
  if (i < 0 && !own) i = ss.findIndex(x => /\bfrom among (?:them|those cards)\b|\brevealed this way\b/.test(x));
  // a text-less piece of "search … for a white card, a blue card, …, and a green card" (Conflux): the first piece reads the list
  if (i < 0 && !own && ss.some(x => /\bsearch your library for (?:(?:a|an) [a-z' -]+? card, ){2,}and (?:a|an) [a-z' -]+? card\b|\bsearch your library for a card named [^,.]+? and(?:\/or)? a card named\b|\bsearch your library and graveyard for (?:a|an) [a-z' -]+? card and a card named\b/.test(x)) && (a && a.effects || []).filter(x => x && x.op === 'search_library' && x.text).length <= 1) { rd.form = 'part'; return rd; }
  // a second text-less piece of "search … for a basic land card and a Shrine card" (Aang's Journey's kicked branch): the
  // text-less search before it in the same list read both (find.each), so this one is that search's
  if (i < 0 && !own) {
    const sib = []; const fl = xs => { for (const x of xs || []) if (x) { sib.push(x); fl(x.sub); if (x.then) fl([].concat(x.then)); if (x.else) fl([].concat(x.else)); } }; fl(a && a.effects);
    const k = sib.indexOf(e), prev = k > 0 ? sib[k - 1] : null;
    if (prev && prev.op === 'search_library' && !prev.text && prev.rd && !prev.rd.unread && prev.rd.find && prev.rd.find.each && prev.rd.find.each.length === 2) { rd.form = 'part'; return rd; }
  }
  // (T326: "Morbid — You may put that card onto the battlefield instead of putting it into your hand if a creature died this
  // turn." (Caravan Vigil): a may-instead branch (read/branch.js) whose only step (no words) is this: the same search as the one
  // before, its card onto the battlefield; the branch runs it in place of that search when the condition holds and it says yes
  if (i < 0 && !own) {
    let br = null; const fb = xs => { for (const x of xs || []) if (x && !br) { if (x.op === 'branch' && (x.sub || []).length === 1 && x.sub[0] === e) br = x; else fb(x.sub); } };
    fb(a && a.effects);
    const bt = br && strip(clean(br.text || '', def)).replace(/^[a-z]+ — /, '');
    const p0 = br && (a.effects || []).find(x => x && x !== e && x.op === 'search_library' && x.text);
    const r0 = p0 && read(p0, a, def);
    if (bt && r0 && !r0.unread && r0.form === 'search' && r0.to === 'hand' && r0.n === 1 && /^you may put that card onto the battlefield instead of putting it into your hand if [^.]+$/.test(bt) && br.condition && require('./branch').isRead(br.condition)) {
      for (const k of Object.keys(r0)) if (k !== 'key' && k !== 'form') rd[k] = r0[k];
      rd.to = 'battlefield'; rd.tapped = false;
      return rd;
    }
  }
  // T326: "…search your library for a basic land card, reveal it, then shuffle and put that card on top. If you control a Dragon,
  // put that card onto the battlefield tapped instead." (Embermouth Sentinel): the branch's lone step is the same search, its card
  // onto the battlefield (effects.js runList: an "instead" branch whose condition holds runs in place of the search before it)
  if (/^put that card onto the battlefield( tapped)? instead$/.test(own) && a) {
    let br = null; const fb = xs => { for (const x of xs || []) if (x && !br) { if (x.op === 'branch' && (x.sub || []).length === 1 && x.sub[0] === e) br = x; else fb(x.sub); } };
    fb(a.effects);
    const p0 = br && (a.effects || []).find(x => x && x !== e && x.op === 'search_library' && x.text);
    const r0 = p0 && read(p0, a, def);
    if (r0 && !r0.unread && r0.form === 'search' && r0.n === 1 && br.condition && require('./branch').isRead(br.condition)) {
      for (const k of Object.keys(r0)) if (k !== 'key' && k !== 'form') rd[k] = r0[k];
      rd.to = 'battlefield'; rd.tapped = /\btapped\b/.test(own); delete rd.top; delete rd.pos;
      return rd;
    }
  }
  // e2 (Contest of Claws): "If excess damage was dealt this way, discover X, where X is that excess damage." filed as a branch whose
  // lone step is a word-less search with keyword Discover and the X as its amount: the branch's words say what it is
  if (i < 0 && !own && /^discover$/i.test(String(e.keyword || '')) && a) {
    let br = null; const fb = xs => { for (const x of xs || []) if (x && !br) { if (x.op === 'branch' && (x.sub || []).length === 1 && x.sub[0] === e) br = x; else fb(x.sub); } };
    fb(a.effects);
    const bm = br && /^if [^,]+, discover (\d+|x)(?:, where x is ([^.]+))?\.?$/i.exec(String(br.text || '').trim());
    if (bm && /^\d+$/.test(bm[1])) { rd.form = 'discover'; rd.n = +bm[1]; return rd; }
    if (bm && bm[2] && e.n && lc(String(e.n.formula || '')).trim() === lc(bm[2]).trim()) { const x = require('./amount').read({ kind: 'variable', formula: bm[2] }); if (x && !x.unread) { rd.form = 'discover'; rd.n = 'x'; return rd; } }
  }
  // trip3 (Will Riker, First in the Field): "… until you reveal two land cards. Put those land cards onto the battlefield and the rest
  // on the bottom …" with the put filed word-less (the rest is the tuck's): every card the reveal-until found (pickWords 'that' hits)
  if (i < 0 && !own && e.zone_to === 'battlefield' && a && (a.effects || []).some(x => x && x.op === 'reveal' && x !== e) && /\buntil you reveal (?:two|three|\w+) (land|creature|artifact) cards\. put those \1 cards onto the battlefield and the rest on the bottom of your library in a random order\b/.test(lc(a.text))) {
    const kw = /\bput those ([a-z]+) cards onto the battlefield\b/.exec(lc(a.text))[1], p = pickWords('put those ' + kw + ' cards onto the battlefield', {});
    if (p && !p.unread && p.form === 'that' && p.hits) { Object.assign(rd, p); return rd; } }
  if (i < 0 && !own) return Object.assign(rd, { unread: 'no words' });
  let s = i >= 0 ? strip(ss[i]) : own;
  // T326 (Thunderous Debut): "put the revealed cards onto the battlefield / into your hand" after its reveal (read/reveal.js pick_reveal):
  // those picks to that zone, then the library shuffled (effects.js revealed_to)
  if (/^put the revealed cards (onto the battlefield|into your hand)$/.test(lc(own || '').trim()) && a && /\blook at the top (\w+) cards of your library\. you may reveal up to (one|two|three) (creature|artifact|land) cards from among them\. if this spell was bargained, put the revealed cards onto the battlefield\. otherwise, put the revealed cards into your hand\. then shuffle\b/.test(lc(a.text || ''))) { rd.form = 'revealed_to'; rd.to = /battlefield/.test(own) ? 'battlefield' : 'hand'; return rd; }
  // T326 (Ellie and Alan, Paleontologists): "{T}, Exile a creature card from your graveyard: Discover X, where X is the mana value of the
  // exiled card.": X is the card the cost exiled (Game#activate ctx.costGyExiled; effects.js discover nOf 'cost_exiled_mv')
  if (/^discover x, where x is the mana value of the exiled card$/.test(s) && a && a.kind === 'activated' && /^[^:]*\bexile an? (?:[a-z]+ )?card from your graveyard\b[^:]*:/i.test(String(a.text || ''))) { rd.form = 'discover'; rd.n = 'x'; rd.nOf = 'cost_exiled_mv'; return rd; }
  // T326 (Head Games): "Search that player's library for that many cards. The player puts those cards into their hand, then
  // shuffles.": the next sentence is what the search does with them (into that player's hand: the owner's)
  if (i >= 0 && /^search that player's library for that many cards$/.test(s) && /^the player puts those cards into their hand, then shuffles$/.test(strip(ss[i + 1] || ''))) s += ', put those cards into their hand, then shuffle';
  if (/^if you search your library this way, shuffle$/.test(s) || /^if you search your library this way, shuffle$/.test(own)) { rd.form = 'shuffle'; rd.ifSearched = true; return rd; }
  // (T326: "Put a card you own from outside the game into your hand" (Mastermind's Acquisition's other mode): a Commander game has
  // no cards outside the game (no sideboard: read/draw.js lesson), so there is never one to get
  if (/^(?:you may |(?:the next time you would draw a card this turn, )?instead )?put an? (?:[a-z]+ )?card you own from outside the game into your hand$/.test(own || s)) { rd.form = 'outside'; return rd; }   // (e3, Ring of Ma'rûf: "… instead put …", the next draw's replacement: read/branch.js next_draw)   // (c5c34c Death Wish: "You may put …", the may read/optional.js)
  // e2 (Druid of the Emerald Grove): "search your library for … and reveal them, then roll a d20. 9 or less | Put those cards into
  // your hand, then shuffle. 10-19 | Put one of those cards onto the battlefield tapped and the other into your hand, then shuffle."
  // each result's step does it with the cards the search found (form 'held': ctx.revealed, still in the library); the data's
  // second op of a split result ("the other into your hand, then shuffle") is that step's ('part')
  if (/\bsearch your library for [^.]* and reveal them, then roll a d\d+\b/.test(lc(at))) {
    const ZH = '(into your hand|onto the battlefield(?: tapped)?)';
    const h = new RegExp('^put (those cards|one of those cards) ' + ZH + '(?: and the other ' + ZH + ')?, then shuffle$').exec(own || '');
    if (h && (h[1] === 'those cards') === !h[3]) {
      const z1 = zoneOf(h[2]); Object.assign(rd, { form: 'held', to: z1.to, tapped: !!z1.tapped, shuffle: true });
      if (h[3]) { const z2 = zoneOf(h[3]); rd.split = { n: 1, to: z1.to, tapped: !!z1.tapped, rest: z2.to, restTapped: !!z2.tapped }; rd.to = 'split'; }
      return rd;
    }
    if (/^the other into your hand, then shuffle$/.test(own || '')) { rd.form = 'part'; return rd; }
  }
  // (T326: "… each player may search their library for a card … Then each player who searched their library this way shuffles."
  // (Noble Benefactor): the shuffle is each search's own (rd.shuffle on the search before: the searchers shuffle, no one else)
  if (/^then each player who searched (?:a|their) library this way shuffles$/.test(s) && (a && a.effects || []).some(x => x && x !== e && x.op === 'search_library' && /\beach player may search\b/.test(strip(clean(x.text || '', def))))) { rd.form = 'part'; return rd; }
  // "Then repeat this process for instant cards with mana value 2" (Firemind's Foresight): the first search again, with that mana value
  { const rp = /^then repeat this process for (?:an? )?[a-z ]+? cards? with mana values? (\d+)(\. then shuffle)?$/.exec(own || '');
    const h = rp && ss.find(x => /^search your library for .*\bmana value \d+\b/.test(strip(x)));
    if (h) { s = strip(h).replace(/\bmana value \d+\b/, 'mana value ' + rp[1]) + (rp[2] ? ', then shuffle' : ''); i = -1; } }
  // Tempt with Discovery: "For each opponent who searches a library this way, search your library for …" (701.23h: one search for that many)
  if (/^for each opponent who searches a library this way, /.test(s)) { rd.per = 'searchers'; s = s.replace(/^for each opponent who searches a library this way, /, ''); }
  // "For each Redhorn Pass vote, search your library for a basic land card …" (Travel Through Caradhras): one card per such vote
  // (read/amount.js 'votes'; effects.js runVote ctx.votes), none when no one voted for it
  { const fv = /^(for each [a-z][a-z' -]*? votes?), (?=search your library for an? )/.exec(s); if (fv) { rd.perVote = fv[1]; s = s.slice(fv[0].length); } }
  // "For each card exiled this way, search that player's graveyard, hand, and library for … the same name as that card" (Reap
  // Intellect): every card the step before exiled names what may be found
  const perExiled = /^for each card exiled this way, /.test(s);
  // T326 (Doubling Chant): "For each creature you control, you may search your library for a creature card with the same name as that
  // creature. Put those cards onto the battlefield": one search (701.23), up to one card per creature of yours, of its name (sameRef 'mine')
  const perMine = /^for each creature you control, (?=you may search your library for a creature card with the same name as that creature\b)/.test(s);
  if (perMine) s = s.replace(/^for each creature you control, /, '');
  // T70: "Choose two target players. Each of them searches their library …" (Scheming Symmetry): whose 'aims', the players
  // chosen as it went on the stack (601.2c; rd.tpN of them), each searching their own library
  { const tp = /^each of them (?=(?:may )?searches )/.test(s) && /\bchoose (two|three|four) target players\. each of them (?:may )?searches\b/.exec(at);
    if (tp) { rd.tpN = numOf(tp[1]); s = s.replace(/^each of them /, 'target players '); } }
  // "Any number of target players may each search their library for a basic land card, put it onto the battlefield under their
  // control" (Turtle Tracks): the caster picks the players; only themself (an opponent's land is no gift to us): your own search
  if (/^any number of target players may each search their library /.test(s)) s = s.replace(/^any number of target players may each search their library /, 'you may search your library ').replace(/ under their control\b/, ' under your control');
  // the sentence of another op that this effect continues ("Destroy target land. Its controller may search …"): only from the search on
  if (!/^(?:then )?(?:you |target players |each player |each opponent |each other player |target player |target opponent |that player |its controller |its owner |their controller |that creature's controller |that land's controller |they |he or she )?(?:may )?search/.test(s)) {
    const k = s.search(/\b(?:then )?(?:you |each player |each opponent |each other player |target player |target opponent |that player |its controller |its owner |their controller |that creature's controller |that land's controller |they |he or she )?(?:may )?(?:search|searches) (?:your|their|his|its|target|that|an|each|the top)\b/);
    // "that player loses 3 life, searches their library" (Maralen of the Mornsong), "target player gains 2 life, then searches
    // their library" (Restorative Technique): the subject of the sentence searches
    const subj = k > 0 && /^(?:then )?searches /.test(s.slice(k)) && /^(target player|target opponent|that player|each player|each opponent|its controller|its owner) [a-z0-9 +]+, (?:then )?searches /.exec(s);
    if (k > 0) s = s.slice(k);
    if (subj) s = subj[1] + ' ' + s.replace(/^then /, '');
  }
  // the data's own words dropped "for a card named <this card>" (Daru Cavalier, Wretched Throng, Screaming Seahawk): the
  // ability's sentence has them
  if (/\bsearch(?: your library)?, reveal (?:it|them)\b/.test(s)) { const full = ss.find(x => /\bsearch your library for (?:a card|up to \w+ cards) named ~, reveal (?:it|them)\b/.test(x)); if (full) s = full.slice(full.search(/(?:you may )?search your library for/)); }
  if (/\b(?:search|searches)\b/.test(s)) {
    if (done && done.has(i) && !/\bsearch/.test(own)) { rd.form = 'part'; return rd; }
    // the sentences after it that go on about the found cards ("Put one into your hand and the other into your graveyard. Then shuffle.")
    let j = i + 1;
    // "Search … for a basic land card. If this spell was kicked, instead search … . Reveal those cards, put them into your
    // hand, then shuffle." (Aang's Journey): the sentences after the replacing search go on about this search's cards too
    let skipK = -1;
    if (i >= 0 && j + 1 < ss.length && /^if [^,]+, instead search\b/.test(ss[j]) && /^(?:then |put |puts |reveal )/.test(ss[j + 1])) { skipK = j; j++; }
    while (i >= 0 && j < ss.length && !(j > i + 1 && /^(?:then )?shuffle$/.test(strip(ss[j - 1] || ''))) && (/^(?:then |put |puts |reveal |exile |that player shuffles|shuffle)/.test(ss[j]) || (/^otherwise, puts? (?:it|that card) into your hand$/.test(strip(ss[j])) && / if (?:it|that card)(?:'s| is) an? [a-z]+ card$/.test(strip(ss[j - 1] || ''))) || (/^otherwise, puts? (?:it|that card) on top of your library$/.test(strip(ss[j])) && / into your hand if you control an? [a-z]+$/.test(strip(ss[j - 1] || '')))) && !/\bsearch/.test(ss[j]) && !/\bfrom outside the game\b/.test(ss[j]) && !/^then repeat this process\b/.test(ss[j]) && !/^puts? target\b/.test(ss[j]) && !/^puts? .*\bfrom (?:your|their|a player's) (?:hand|graveyard)\b/.test(ss[j])) { s += ', ' + strip(ss[j]); j++; }
    if (done && i >= 0) for (let k = i; k < j; k++) if (k !== skipK) done.add(k);
    if (/^if you search your library this way, shuffle$/.test(s)) { rd.form = 'shuffle'; rd.ifSearched = true; return rd; }
    const all = []; const flat = xs => { for (const x of xs || []) if (x) { all.push(x); flat(x.sub); if (x.then) flat([].concat(x.then)); if (x.else) flat([].concat(x.else)); } }; flat(a && a.effects);
    rd._sibPre = all.filter(x => x && x !== e && !['search_library', 'reveal', 'look_at'].includes(x.op)).map(x => strip(clean(x.text, def))).filter(t => t.length > 3);
    rd._sib = all.filter(x => x && x !== e && x.op !== 'search_library').map(x => strip(clean(x.text, def)).replace(/^then /, '')).filter(t => t.length > 3);
    // (T326: another op's words that end in this search's own "Then shuffle." (Myr Incubator's create_token): its words before it too)
    rd._sib = rd._sib.concat(rd._sib.map(t => t.replace(/[.,]?\s*then shuffles?(?: (?:your|their) library)?\.?$/, '')).filter((t, i) => t.length > 3 && t !== rd._sib[i]));
    // (T326: "Then if there are three or more basic land types among lands you control, scry 1." (Path to the Festival): a
    // branch the data holds without words: its condition's, and with the steps under it that hold none either)
    for (const x of all) if (x.op === 'branch' && !x.text && x.condition && x.condition.text) { const c = strip(clean(x.condition.text, def)); for (const y of x.sub || []) if (!y.text && y.op === 'scry' && y.n && y.n.kind === 'fixed') rd._sib.push(c + ', scry ' + y.n.value); rd._sib.push(c); }
    // a draw step the data holds without words ("That player shuffles, then draws a card for each card exiled from their hand
    // this way": The End): the draw op's
    if (all.some(x => x.op === 'draw' && !x.text && x.n && /\bexiled from their hand\b/.test(x.n.formula || ''))) rd._sib.push('then draws a card for each card exiled from their hand this way');
    // "…, then shuffle and you gain 1 life" (the Courtyards): the data's gain_life holds no words; it is that step
    // e2 (Druid of the Emerald Grove): "…, then roll a d20": the data's roll_die (no words), whose results go on with the found cards
    for (const x of all) if (x.op === 'roll_die' && !x.text && x.sides) rd._sib.push('then roll a d' + x.sides);
    for (const x of all) if (x.op === 'gain_life' && !x.text && x.n && x.n.kind === 'fixed' && (!x.target || x.target.who === 'you')) rd._sib.push('you gain ' + x.n.value + ' life');
    searchWords(s.replace(/^then /, ''), rd, e);
    delete rd._sib; delete rd._sibPre;
    // T101: the split's halves the data filed as ops of their own (a play_from_zone "put one onto the battlefield tapped", a draw
    // "the rest into your hand"): done by this search, so they do nothing themselves (rdBy); any other op left over stays unread
    if (rd._splitWords) { const sw = rd._splitWords; delete rd._splitWords;
      if (!rd.unread) for (const x of all) if (x && x !== e && (x.op === 'play_from_zone' || x.op === 'draw') && x.text) { const t = strip(clean(x.text, def)).replace(/[.,]? ?then shuffle$/, '').replace(/^(?:and )?/, '');   // (T326: ", then shuffle" too: Flourishing Bloom-Kin)
        if (t.length > 8 && sw.includes(t)) { Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false });
          if (x.rd) { const k0 = x.rd.key; x.rd = { key: k0, form: 'by', by: 'search_library', who: null, may: false, n: null }; } } } }
    // T101: "… instead of two" (rd.insteadOfN): the earlier search of the card with that count, its actions copied
    if (rd.insteadOfN != null && !rd.unread) {
      const prev = [];
      const fl = xs => { for (const x of xs || []) if (x) { if (x.op === 'search_library' && x !== e) prev.push(x); fl(x.sub); } };
      for (const k of ['statics', 'triggers', 'activated']) for (const r of (def && def[k]) || []) fl((r.a || r).effects);
      const p0 = prev.find(x => x.rd && !x.rd.unread && x.rd.form === 'search' && x.rd.n === rd.insteadOfN && JSON.stringify(x.rd.find) === JSON.stringify(rd.find) && x.rd.upTo === rd.upTo);
      if (!p0) rd.unread = 'search qualifier: instead of ' + rd.insteadOfN;
      else {
        for (const k of ['reveal', 'to', 'split', 'tapped', 'toWhose', 'shuffle']) if (p0.rd[k] !== undefined) rd[k] = p0.rd[k];
        // the condition this one is under replaces the earlier search when true (effects.js search_library rd.replacedBy)
        let br = null; const fb = xs => { for (const x of xs || []) if (x && !br) { if (x.op === 'branch' && (x.sub || []).length === 1 && x.sub[0] === e) br = x; else fb(x.sub); } };
        fb(a && a.effects);
        if (!br || !br.condition || !require('./branch').isRead(br.condition)) rd.unread = 'search qualifier: instead of ' + rd.insteadOfN + ' (no condition read)';
        else Object.defineProperty(p0.rd, 'replacedBy', { value: br.condition, configurable: true, writable: true, enumerable: false });
      }
    }
    // T211 (Tithe): "Search … for a Plains card. If …, you may search your library for an additional Plains card. Reveal those
    // cards, put them into your hand, then shuffle.": the last sentence is every search's destination (before, to stayed null and
    // the found cards stayed in the library, silently)
    // T326 (Sphinx Ambassador): "search that player's library for a card, then that player chooses a card name. If … you may put it onto the
    // battlefield under your control. Then that player shuffles.": the card found is kept (ctx.last), so the shuffle can come with the search
    if (!rd.unread && rd.to == null && rd.whose === 'that' && /\bsearch that player'?s library for a card, then that player chooses a card name\. [^]*\. then that player shuffles\.?$/.test(at)) rd.shuffle = true;
    if (!rd.unread && rd.to == null && /\. reveal those cards, put them into your hand,? then shuffle\.?$/.test(at)) { rd.to = 'hand'; rd.reveal = true; rd.toWhose = 'owner'; rd.shuffle = true; }
    // "Then each player who searched a library this way shuffles" (Tempt with Discovery): each search there is followed by its shuffle
    if (!rd.unread && /\beach player who searched (?:a|their) library this way shuffles\b/.test(at)) rd.shuffle = true;
    // T20: the found card stays in the library for the "if" sentences after it, and the ability ends "Then shuffle." (Scholar of
    // New Horizons): the shuffle is this search's (the later steps take the found card itself, wherever it is in the library)
    if (!rd.unread && rd.to == null && !rd.shuffle && /\. then shuffle\.?$/.test(at) && (at.match(/\bsearch\b/g) || []).length === 1) rd.shuffle = true;
    // "For each creature you control, … the same name as that creature" (Doubling Chant): one search per creature, not read
    if (!rd.unread && rd.find && rd.find.sameName && perMine) { rd.sameRef = 'mine'; rd.n = 'mine'; rd.upTo = true; }
    if (!rd.unread && rd.find && rd.find.sameName === 'mine_other') rd.sameRef = 'mine_other';
    if (!rd.unread && rd.find && rd.find.sameName && !perExiled && !perMine && /\bfor each\b[^.]*\bsame name as that\b/.test(at)) rd.unread = 'search qualifier: the same name as each of several';
    // your graveyard, hand, and/or library: the library is always searched (the handler pools all three), so "If you search
    // your library this way, shuffle" shuffles; "attached to this creature" (Boonweaver Giant) is the attach op's, not read here
    if (!rd.unread && rd.zones && rd.zones.includes('hand')) {
      if (!rd.auraOn && rd.to === 'battlefield' && /\bfor an aura card and put it onto the battlefield attached to this creature\. if you search your library this way, shuffle\.?$/.test(at)) { rd.auraOn = 'self'; rd.shuffle = true; }
      if (!rd.auraOn && rd.to === 'battlefield' && /\bfor a rune card and put it onto the battlefield attached to this equipment\. if you search your library this way, shuffle\.?$/.test(at)) { rd.auraOn = 'self'; rd.shuffle = true; }   // c5c34c (Runed Crown: a Rune Aura onto this Equipment)   // (the data's own words cut short: "attached to this cr")
      if (/\battached to\b/.test(at) && rd.auraOn !== 'self') rd.unread = 'search zones: graveyard, hand, and/or library, then attached';
      else if (/\bif you search your library this way, shuffle\b/.test(at)) rd.shuffle = true;
    }
    // only a trigger's own object is on record as "that creature" (Remembrance); a card revealed from hand (Infernal Tutor)
    // or a target exiled first (Secret Salvage) is not handed to the search: those stay unread
    // which card "that card" is: a dies trigger's creature (Remembrance: 'evt'); the card or spell an earlier step of the same
    // ability exiled, destroyed or countered (Splinter, Surgical Extraction, Counterbore: 'done'); each card it exiled (Reap
    // Intellect: 'all'). A card revealed from hand (Infernal Tutor) is not on record: unread.
    // e2 (Deadly Cover-Up): "… exile a card from an opponent's graveyard. Then search its owner's graveyard, hand, and library for any
    // number of cards with that name and exile them. That player shuffles, then draws a card for each card exiled from their hand
    // this way.": the name and the player are the exiled card's (effects.js sameRef / whose 'exiledNow'); the draw is this search's
    if (!rd.unread && rd.find && rd.find.nameOf === 'chosen' && /\bexile a card from an opponent'?s graveyard\. then search its owner'?s graveyard, hand, and library for any number of cards with that name and exile them\b/.test(at)) {
      delete rd.find.nameOf; rd.find.sameName = true; rd.sameRef = 'exiledNow'; rd.whose = 'exiledNow'; rd.to = 'exile'; rd.toWhose = 'owner'; rd.shuffle = true;
      if (/\bthat player shuffles, then draws a card for each card exiled from their hand this way\b/.test(at)) {
        rd.drawHand = true;
        for (const x of all) if (x && x.op === 'draw' && /^that player shuffles, then draws a card for each card exiled from their hand this way\.?$/i.test(String(x.text || '').trim())) { Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'search_library' }; }
      }
    }
    // T326 (Test of Talents): the same draw after any same-name search that exiles ("That player shuffles, then draws a card for each
    // card exiled from their hand this way"): this search's drawHand (effects.js search_library: the cards it took from a hand)
    if (!rd.unread && !rd.drawHand && rd.to === 'exile' && rd.find && (rd.find.sameName || rd.find.nameOf === 'chosen') && /\bthat player shuffles, then draws a card for each card exiled from their hand this way\b/.test(at)) {
      // (c5c34c: The End files the draw with no words, its amount the formula; The Stone Brain names a chosen card name)
      const dr = all.filter(x => x && x.op === 'draw' && (/^that player shuffles, then draws a card for each card exiled from their hand this way\.?$/i.test(String(x.text || '').trim()) || (!x.text && x.n && /^a card for each card exiled from their hand this way$/i.test(String(x.n.formula || '').trim()))));
      if (dr.length === 1) { rd.drawHand = true; rd.shuffle = true; Object.defineProperty(dr[0], 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); if (dr[0].rd) dr[0].rd = { key: dr[0].rd.key, form: 'by', by: 'search_library', who: null, may: false, n: null }; }
    }
    // c5 (Necromentia): "That player shuffles, then creates a 2/2 black Zombie creature token for each card exiled from their hand this
    // way": this search's zombieHand (effects.js search_library: one token per card it took from that player's hand)
    if (!rd.unread && !rd.drawHand && rd.to === 'exile' && rd.find && (rd.find.sameName || rd.find.nameOf === 'chosen') && /\bthat player shuffles, then creates a 2\/2 black zombie creature token for each card exiled from their hand this way\b/.test(at)) {
      const ct = all.filter(x => x && x.op === 'create_token' && /^that player shuffles, then creates a 2\/2 black zombie creature token for each card exiled from their hand this way\.?$/i.test(String(x.text || '').trim()));
      if (ct.length === 1) { rd.zombieHand = true; rd.shuffle = true; Object.defineProperty(ct[0], 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); }
    }
    // T326 (March of Burgeoning Life): "Choose target creature with mana value less than X. Search your library for a creature card with the
    // same name as that creature": Pack Hunt's target (effects.js sameRef 'target'), one with mana value under X (rd.targetMvLtX)
    if (!rd.unread && rd.find && rd.find.sameName === 'that' && /^choose target creature with mana value less than x\. search your library for an? creature card with the same name as that creature\b/.test(lc(at).trim())) { rd.find.sameName = 'target'; rd.targetMvLtX = true; }
    if (!rd.unread && rd.find && rd.find.sameName && rd.sameRef !== 'exiledNow' && rd.sameRef !== 'mine' && rd.sameRef !== 'mine_other') {
      const before = all.slice(0, all.indexOf(e));
      if (rd.find.sameName === 'target') rd.sameRef = 'target';
      else if (/^whenever [^,]*\bcreature\b[^,]*\bdies\b/.test(at)) rd.sameRef = 'evt';
      else if (/^whenever you cast an? [a-z ]*spell, you may search your graveyard, hand, and\/or library for a card with the same name as that spell\b/.test(at)) rd.sameRef = 'evt';   // c5c34c (Mishra, Artificer Prodigy: the spell cast, the trigger's object)
      else if (before.some(x => ['exile', 'counter_spell', 'destroy'].includes(x.op) || (x.op === 'choose' && /^choose target card in a graveyard other than a basic land card\.?$/i.test(String(x.text || '').trim())))) rd.sameRef = perExiled ? 'all' : 'done';   // (T326 Extirpate: the choice is Surgical Extraction's exile, read/choose.js as_exile)
      else {
        // T50: "<player> reveals their hand. You choose a nonland card from it. Search that player's … same name as that card"
        // (Shimian Specter, Lobotomy): read/reveal.js leaves the choice to this search (rd.rider); the searcher picks the card
        // from that player's hand here (rd.handPick: the card's qualifier), then searches for its name
        const rv = before.filter(x => x.op === 'reveal').pop(), rw = rv ? String(rv.text || at).toLowerCase() : '';
        const hp = rv && rv.rd && rv.rd.form === 'hand' && rv.rd.rider === 'search_library' && /\byou choose (a|an) (nonland card|card other than a basic land card|card) from it\b/.exec(rw);
        if (hp) { rd.sameRef = 'handPick'; rd.handPick = { nonland: hp[2] === 'nonland card', notBasicLand: hp[2] === 'card other than a basic land card' }; }
        // T326 (Infernal Tutor): "Reveal a card from your hand." just before: the searcher picks and reveals one of their own hand
        else if (rv && /^reveal a card from your hand\.?$/i.test(String(rv.text || '').trim())) rd.sameRef = 'ownReveal';
        else if (rv && /^reveal a creature card in your hand\. search your library for a card with the same name as that card\b/i.test(String(rv.text || at || '').replace(/^[^:]*:\s*/, '').trim())) { rd.sameRef = 'ownReveal'; rd.ownRevealKind = 'creature'; }   // c5c34c (Assembly Hall): a creature card of it
        else rd.unread = 'search qualifier: with the same name as that card (no record of that card)';
      }
    }
    // "Choose a nonland card name. Search …" with no choose step of its own in the data (Memoricide): the search chooses it
    if (!rd.unread && rd.find && rd.find.nameOf === 'chosen' && !all.some(x => x.op === 'choose' && x.choice === 'card_name') && !all.some(x => x.op === 'choose' && /^choose a land you control$/i.test(String(x.text || '').trim()) && /\bsame name as the chosen land\b/.test(at))) {   // (e2 Canoptek Wraith: choose 'land_name' names it)
      const cm = /\bchoose (an? [a-z, ]*?card name)\. (?:then )?search\b/.exec(at) || /\bchoose (an? [a-z, ]*?card name)\. target player reveals their hand\. [^.]*\. search\b/.exec(at);   // (trip3 Thought Hemorrhage: the reveal chose it, read/reveal.js)
      const ph = cm && require('./choose').phrase(cm[1]);
      if (ph && ph.kind === 'card_name') rd.chooseName = ph; else rd.unread = 'search qualifier: with that name (no name chosen)';
    }
    // another player's graveyard, hand, and library for cards with a name, "and exile them. Then that player shuffles": the
    // search exiles and shuffles; the data's own exile step for "them" is this search's (form 'by')
    if (!rd.unread && rd.zones && rd.zones.includes('hand') && rd.whose !== 'you' && (rd.find.nameOf || rd.find.sameName)) {
      const after = all.slice(all.indexOf(e) + 1).filter(x => x.op === 'exile' && ((x.target && x.target.object && /\bname\b/i.test(x.target.object.text || '')) || /^(?:and )?(?:then )?exile (?:them|those cards)\b/.test(lc(x.text)) || (!String(x.text || '').trim() && /\bfor any number of cards with that name and exile them\b/.test(at))));   // (T326 Lost Legacy: the data's exile with no words of its own)
      for (const x of after) x.rd = Object.assign({}, x.rd || {}, { form: 'by', by: 'search_library' });
      if (rd.to == null && (after.length || /\band exile them\b|\bexile those cards\b/.test(at))) { rd.to = 'exile'; rd.toWhose = 'owner'; }
      if (/\bthat player shuffles\b/.test(at)) rd.shuffle = true;
      // T326 (Lost Legacy): "That player shuffles, then draws a card for each card exiled from their hand this way." (as Test of Talents'
      // above, read once this search exiles): this search's drawHand
      if (rd.to === 'exile' && !rd.drawHand && /\bthat player shuffles, then draws a card for each card exiled from their hand this way\b/.test(at)) {
        const dr = all.filter(x => x && x.op === 'draw' && /^that player shuffles, then draws a card for each card exiled from their hand this way\.?$/i.test(String(x.text || '').trim()));
        if (dr.length === 1) { rd.drawHand = true; rd.shuffle = true; Object.defineProperty(dr[0], 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); if (dr[0].rd) dr[0].rd = { key: dr[0].rd.key, form: 'by', by: 'search_library', who: null, may: false, n: null }; }
      }
      if (rd.to !== 'exile') rd.unread = 'search zones: graveyard, hand, and library (not exiled)';
      // the choose step before it (The Stone Brain, Stain the Mind) names a card of the searched player's (pilot.chooseCardName)
      for (const x of all) if (x.op === 'choose' && x.choice === 'card_name' && x.rd) x.rd.against = rd.whose;
    }
    // the found cards stay where they are and a later sentence has someone choose among them (Gifts Ungiven, Intuition): not read
    { const later = ss.slice(i + 1).filter(x => !/^choose an? [a-z, ]*card name\.?$/.test(x) && !/^for each player, choose friend or foe\.?$/.test(x));   // (T326 Pir's Whim: the friend / foe choice is cards.js's)   // (Memoricide's name is chosen before the search)
      // T172: "Target opponent chooses N [of those cards]. Put the chosen cards / that card into your <zone> and the rest into
      // your <other zone>. Then shuffle." (Gifts Ungiven, Intuition): the found cards are revealed, the target opponent (chosen
      // as the spell is cast: the data's sibling effect that names target_opponent holds that pick) chooses N of them as it
      // resolves, and they go where the words say (rd.to 'oppSplit'); the data's own steps for the choice and the two zones
      // (a choose, a mill, a second search "put that card into your hand") are this search's (rdBy) and do nothing themselves
      // (T326 Burning-Rune Demon: "If you do, reveal those cards. An opponent chooses one of them. Put the chosen card into your hand
      // and the other into your graveyard, then shuffle.": an opponent the controller picks as it resolves (oppSplit.anyOpp))
      const lj = later.join(' '), rv2 = /^if you do, reveal (?:those cards|them)\. /.test(lj);
      const os2 = !rd.unread && rd.to == null && i >= 0 && rv2 && /^if you do, reveal (?:those cards|them)\. an opponent chooses (one) of them\. put the chosen card into your (hand|graveyard) and the other into your (hand|graveyard),? then shuffle\.?$/.exec(lj);
      if (os2 && os2[2] !== os2[3]) { rd.reveal = true; rd.to = 'oppSplit'; rd.oppSplit = { n: 1, chosen: os2[2], rest: os2[3], anyOpp: true }; rd.shuffle = true;
        const xs = []; const fl = ys => { for (const y of ys || []) if (y) { xs.push(y); fl(y.sub); } }; fl(a && a.effects);
        for (const x of xs) if (x !== e && x.op !== 'reveal' && x.op !== 'branch') { Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'search_library' }; }
        for (const x of xs) if (x.op === 'branch') Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); }
      // T326 (Realms Uncharted): "… and reveal them. An opponent chooses two of those cards. Put the chosen cards into your graveyard
      // and the rest into your hand. Then shuffle.": an opponent the controller picks as it resolves (oppSplit.anyOpp), as above
      // (T326 Threats Undetected: "… Shuffle the chosen cards into your library and put the rest into your hand.": chosen 'library')
      const os3 = !rd.unread && rd.to == null && rd.reveal && i >= 0 && (/^an opponent chooses (one|two|three|four|five)(?: of (?:them|those cards))\. put the chosen cards? into your (hand|graveyard) and the rest into your (hand|graveyard)\.(?: then shuffle\.?)?$/.exec(lj)
        || (m => m && [m[0], m[1], 'library', m[2] === 'onto the battlefield' ? 'battlefield' : 'hand'])(/^an opponent chooses (one|two|three|four|five)(?: of (?:them|those cards))\. shuffle the chosen cards? into your library and put the rest (into your hand|onto the battlefield)\.?(?: exile (?:~|this spell|[a-z' ,-]+)\.?)?$/.exec(lj))   // (T326 Ecological Appreciation: the rest onto the battlefield)
        // e2 (Elemental Teachings): "… Put the chosen cards into your graveyard and the rest onto the battlefield tapped, then shuffle."
        // trip3 (Turtles Forever): "… Put the chosen cards into your hand and shuffle the rest into your library."
        || (m => m && [m[0], m[1], 'hand', 'library'])(/^an opponent chooses (one|two|three|four|five)(?: of (?:them|those cards))\. put the chosen cards? into your hand and shuffle the rest into your library\.?$/.exec(lj))
        || (m => m && [m[0], m[1], 'graveyard', 'battlefield_tapped'])(/^an opponent chooses (one|two|three|four|five)(?: of (?:them|those cards))\. put the chosen cards? into your graveyard and the rest onto the battlefield tapped, then shuffle\.?$/.exec(lj)));
      if (os3 && os3[2] !== os3[3]) { rd.to = 'oppSplit'; rd.oppSplit = { n: numOf(os3[1]), chosen: os3[2], rest: os3[3], anyOpp: true }; rd.shuffle = true;
        const xs = []; const fl = ys => { for (const y of ys || []) if (y) { xs.push(y); fl(y.sub); } }; fl(a && a.effects);
        for (const x of xs) if (x !== e && x.op !== 'reveal' && x.op !== 'branch' && !(x.op === 'exile' && def && new RegExp('^exile (?:~|this spell|' + lc(String(def.name || '')).replace(/[^a-z0-9 ]/g, '.') + ')\\.?$').test(lc(x.text || '').trim()))) { Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'search_library' }; }
        for (const x of xs) if (x.op === 'branch') Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); }
      // (T326 Signal the Clans: "If you reveal three cards with different names, choose one of them at random and put that card into
      // your hand. Shuffle the rest into your library.": rd.to 'randDiff'; the search finds cards with different names)
      const rdm = !rd.unread && rd.to == null && rd.reveal && i >= 0 && /^(?:reveal them\. )?if you reveal (two|three|four|five) cards with different names, choose one of them at random and put that card into your hand\. shuffle the rest into your library\.?$/.exec(lj);
      if (rdm && numOf(rdm[1]) === rd.n) { rd.to = 'randDiff'; rd.shuffle = true; if (rd.find) rd.find.diffNames = true;
        const xs = []; const fl = ys => { for (const y of ys || []) if (y) { xs.push(y); fl(y.sub); } }; fl(a && a.effects);
        for (const x of xs) if (x !== e && x.op !== 'reveal') { Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); if (x.op !== 'branch') x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'search_library' }; } }
      const os = !rd.unread && rd.to == null && rd.reveal && i >= 0 && /^target opponent chooses (one|two|three|four|five)(?: of (?:them|those cards))?\. put (?:the chosen cards?|that card) into your (hand|graveyard) and the rest into your (hand|graveyard)\.(?: then shuffle\.?)?$/.exec(later.join(' '));
      const oe = os && os[2] !== os[3] && (() => { const xs = []; const fl = ys => { for (const y of ys || []) if (y) { xs.push(y); fl(y.sub); } }; fl(a && a.effects); return xs; })();
      const tgt = oe && oe.filter(x => x !== e && x.target && x.target.who === 'target_opponent');
      if (tgt && tgt.length === 1 && oe.filter(x => x !== e && !['reveal', 'choose', 'mill', 'search_library'].includes(x.op)).length === 0) {
        rd.to = 'oppSplit'; rd.oppSplit = { n: numOf(os[1]), chosen: os[2], rest: os[3] }; rd.shuffle = true;
        Object.defineProperty(rd, 'oppEff', { value: tgt[0], configurable: true, writable: true, enumerable: false });
        // (the effect that holds the target opponent keeps no rdBy: announce skips rdBy effects, and that player is chosen there)
        for (const x of oe) if (x !== e && x.op !== 'reveal') {
          if (x !== tgt[0]) Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false });
          if (x.op === 'mill' || x.op === 'choose') x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'search_library' };   // (read before this search)
        }
      } else if (!rd.unread && !rd.landToFive /* (c5c34c Natural Balance: the choosing is the sacrifice before it) */ && rd.to !== 'oppSplit' && rd.to !== 'randDiff' && !(rd.to === 'exile' && later.join(' ').startsWith('an opponent chooses one of those cards. shuffle that card into your library.')) && later.some(x => /\bchooses?\b|\bthe chosen cards?\b/.test(x))) rd.unread = 'a player chooses among the found cards: ' + (later.find(x => /\bchooses?\b/.test(x)) || '').slice(0, 50); }
    // e2 (Doomsday): "Search your library and graveyard for five cards and exile the rest. Put the chosen cards on top of your library in
    // any order.": form 'doomsday' (effects.js: five of the two zones, the rest of both exiled, the five on top); the exile and the put
    // are this search's (rdBy)
    if (a && /^search your library and graveyard for five cards and exile the rest\. put the chosen cards on top of your library in any order\./.test(lc(a.text || '').trim())) {
      rd.unread = undefined; delete rd.unread; rd.form = 'doomsday'; rd.n = 5;
      const xs = []; const fl = ys => { for (const y of ys || []) if (y) { xs.push(y); fl(y.sub); } }; fl(a.effects);
      for (const x of xs) if (x !== e && (x.op === 'exile' || x.op === 'tuck')) { Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); x.rd = { key: x.rd && x.rd.key, form: 'by', by: 'search_library' }; }
    }
    // T219: "search your library for an artifact card, exile it" with another ability of the card about "the exiled card" (Hoarding
    // Dragon, 607.2a): the card exiled is linked to this source (effects.js marks exiledWith; read/bounce.js 'exiled_with')
    if (rd.to === 'exile' && !rd.unread && def && (def.abilities || []).some(b => b !== a && (/\bthe exiled card\b|\bone of the exiled cards\b/.test(lc(b.text)) || (def.name && lc(b.text).includes('that was exiled with ' + lc(def.name)))))) rd.link = true;   // (T326: "…a card at random that was exiled with <name>", Skyship Weatherlight)
    // e2 (Curse of Misfortunes): "put it onto the battlefield attached to that player": the Curse enchants the source's enchanted player (effects.js; read/attach.js 'by')
    if (rd.to !== 'hand' && rd.find && rd.find.notNamesOn === 'ench_player' && /\bsearch your library for a curse card that doesn'?t have the same name as a curse attached to enchanted player, put it onto the battlefield attached to that player\b/.test(lc(at))) { rd.auraOn = 'ench_player'; rd.to = 'battlefield'; rd.shuffle = true; }
    // e2 (Sovereigns of Lost Alara): "… an Aura card that could enchant that creature, put it onto the battlefield attached to that
    // creature, then shuffle": the trigger's creature wears it as it enters (effects.js auraOn 'evt'; read/attach.js 'by')
    if (rd.to !== 'hand' && rd.find && rd.find.enchantEvt && a && a.trigger && /\bsearch your library for an aura card that could enchant that creature, put it onto the battlefield attached to that creature, then shuffle\b/.test(lc(at))) { rd.auraOn = 'evt'; rd.to = 'battlefield'; rd.shuffle = true; }
    // T326 batch E (Bitterheart Witch): "… put it onto the battlefield attached to target player": the attach part's target player (read/attach.js 'by' tp)
    if (rd.to !== 'hand' && !rd.auraOn && /\bsearch your library for an? curse card, put it onto the battlefield attached to target player\b/.test(lc(at)) && (a.effects || []).some(x => x && x.op === 'attach' && x.target && x.target.who === 'target_player')) { rd.auraOn = 'target_player'; rd.to = 'battlefield'; }
    return dataSane(rd, e);
  }
  if (done && done.has(i) && i >= 0) { rd.form = 'part'; return rd; }
  // e2 (Green Sun's Twilight): the pick of one of each kind knows its own "If X is N or more, instead put the chosen cards onto the
  // battlefield or into your hand …" (rd.insteadXBf: effects.js pickLooked); that branch's step puts the rest on the bottom ('rest', chosenEach)
  const gst = /\bchoose an? ([a-z]+) card and\/or an? ([a-z]+) card from among them\.[^]*?\bif x is (\d+) or more, instead put the chosen cards onto the battlefield or into your hand\b/.exec(lc(at));
  if (gst && /^instead put the chosen cards\b/.test(own || s)) Object.defineProperty(rd, 'chosenEach', { value: true, enumerable: false, configurable: true, writable: true });
  const r0 = pickWords(own || s, rd);
  if (gst && r0 && r0.form === 'among' && r0.find && r0.find.each && /^choose an? /.test(own || s)) r0.insteadXBf = +gst[3];
  return r0;
}
/** The data's n where the words gave a variable amount ("X") or none; the data's zone when it disagrees is not taken. */
function dataSane(rd, e) {
  if (rd.unread) return rd;
  if (rd.n === 'x') rd.n = 'data';
  if (rd.n == null) rd.n = 1;
  return rd;
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) {
    const a = r && (r.a || r); if (!a || !a.effects) continue;
    const done = new Set();
    // modes are alternatives: each mode reads the sentences afresh (Dina's Guidance files "into your hand or graveyard" as two modes)
    // (inBy: modes another reading runs as ONE search, Dina's Guidance: the zone stays the searcher's choice)
    const walk = (effs, dn, inMode, inBy) => { for (const e of effs || []) { if (!e) continue; if (e.op === 'search_library') { e.rd = read(e, a, def, dn); if (inMode && !inBy && e.rd.to === 'choice' && e.rd.choices.includes(e.zone_to)) e.rd = Object.assign({}, e.rd, { to: e.zone_to, byMode: true }); } walk(e.sub, dn, inMode, inBy); if (e.then) walk([].concat(e.then), dn, inMode, inBy); if (e.else) walk([].concat(e.else), dn, inMode, inBy); if (e.modes && e.modes.options) { const by = require('./modal').read(e, a, def); for (const o of e.modes.options) walk([].concat(o), new Set(dn), true, !!(by && by.form === 'by' && by.first)); } } };
    walk(a.effects, done, false);
    // T70: a pick whose data condition only restates it ("reveal a historic card (artifact, legendary, or Saga) from among
    // them": Monumental Henge): the pick reads those words, so the condition is this reading's own (rd.condRead)
    const restated = effs => { for (const e of effs || []) { if (!e) continue;
      if (e.op === 'search_library' && e.condition && e.rd && !e.rd.unread && e.rd.form === 'among' && e.rd.find && e.rd.find.alts) {
        const m = /^(?:you may )?(reveal )?(?:a|an|one) ([a-z' -]+?) card from among (?:them|those cards)$/.exec(lc(String(e.condition.text || '').replace(/\([^)]*\)/g, ' ')));
        const d = m && !!m[1] === !!e.rd.reveal ? descOf(m[2]) : null;
        if (d && d.alts && JSON.stringify(d.alts) === JSON.stringify(e.rd.find.alts)) e.rd.condRead = true; }
      // e2 (The Hunger Tide Rises): "… a creature card with mana value less than or equal to the number of creatures sacrificed this
      // way …" with the cap filed again as the condition: the find's own mana value cap (rd.find.mv)
      if (e.op === 'search_library' && e.condition && e.rd && !e.rd.unread && e.rd.find && e.rd.find.mv && e.rd.find.mv.op === '<=' && e.rd.find.mv.amt) {
        const m = /^mana value less than or equal to (.+)$/.exec(lc(String(e.condition.text || '').trim()));
        if (m && lc(String(e.rd.find.mv.amt.formula || '')).trim() === m[1].trim()) e.rd.condRead = true; }
      restated(e.sub); if (e.then) restated([].concat(e.then)); if (e.else) restated([].concat(e.else)); } };
    restated(a.effects);
    // T70: "You may A. If you don't, put a card from among them into your hand." (Planar Genesis) filed as two modes that
    // read/modal.js reads as one may with its "or else" (rd.orElse, OPS.modal runs option 1 only when A was not done): the
    // "if you don't" is the modal's, the pick after it is this part's
    const orElse = effs => { for (const e of effs || []) { if (!e) continue;
      if (e.modes && e.modes.options && e.modes.options.length === 2) { const m = require('./modal').read(e, a, def), o1 = [].concat(e.modes.options[1]);
        if (m && m.orElse && o1[0] && o1[0].op === 'search_library' && o1[0].rd && /^pick: (?:if you don'?t|otherwise), /.test(o1[0].rd.unread || '')) {
          const w = strip(clean(o1[0].text, def)).replace(/^(?:if you don'?t|otherwise), /, ''), rd = pickWords(w, { key: o1[0].rd.key, form: 'search' });
          if (!rd.unread) { rd.orElse = true; o1[0].rd = rd; } } }
      orElse(e.sub); if (e.then) orElse([].concat(e.then)); if (e.else) orElse([].concat(e.else)); } };
    orElse(a.effects);
    // T27: the branch the data files after a by-type search ("if it's a land card" + "put it onto the battlefield"): done by the search
    const claim = list => { (list || []).forEach((e, i) => { if (!e) return; if (e.op === 'search_library' && e.rd && e.rd.to === 'byType') { const b = list[i + 1];
        if (b && b.op === 'branch' && new RegExp("^if it'?s an? " + e.rd.byType.type + ' card$', 'i').test(String((b.condition && b.condition.text) || '').trim()) && (b.sub || []).length === 1 && b.sub[0].op === 'play_from_zone')
          Object.defineProperty(b, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); }
      // T326 (Ruin in Their Wake): "… and reveal it. You may put that card onto the battlefield tapped if you control a land named Wastes.
      // Otherwise, put that card into your hand. Then shuffle." filed as the search and two branches: the search's own destination
      // (to 'byName': effects.js), both branches claimed
      if (e.op === 'search_library' && e.rd && e.rd.to == null && e.rd.reveal && !e.rd.unread) { const b1 = list[i + 1], b2 = list[i + 2], ct = b => String((b && b.condition && b.condition.text) || '').trim();
        const nm = b1 && b1.op === 'branch' && /^if you control a land named ([a-z' -]+)$/i.exec(ct(b1));
        const ok1 = nm && (b1.sub || []).length === 1 && b1.sub[0].op === 'play_from_zone' && /^you may put that card onto the battlefield tapped\.?$/i.test(String(b1.sub[0].text || '').trim());
        const ok2 = ok1 && b2 && b2.op === 'branch' && /^otherwise$/i.test(ct(b2)) && (b2.sub || []).length === 1 && /^put that card into your hand\.?(?: then shuffle\.?)?$/i.test(String(b2.sub[0].text || '').trim());
        if (ok2) { e.rd.to = 'byName'; e.rd.byName = { name: nm[1].toLowerCase(), may: true, tapped: true };
          for (const x of [b1, b2, b1.sub[0], b2.sub[0]]) Object.defineProperty(x, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); } }
      if (e.op === 'search_library' && e.rd && e.rd.to === 'byCtl') { const b = list[i + 1];   // T226
        if (b && b.op === 'branch' && new RegExp('^if you control an? ' + e.rd.byCtl.sub + '$', 'i').test(String((b.condition && b.condition.text) || '').trim()))
          Object.defineProperty(b, 'rdBy', { value: 'search_library', configurable: true, writable: true, enumerable: false }); }
      if (e.modes && e.modes.options) e.modes.options.forEach(o => claim([].concat(o))); claim(e.sub); }); };
    claim(a.effects);
  }
}

// ---------------------------------------------------------------------------------------------------- matching (for the handler)
/** Does card definition `d` fit `find`? env: { mv (the number a ref / X resolved to), selfName, notNames: Set }. */
function fits(find, d, env) {
  if (find && find.draftNoted) return false;   // e3e415 (Smuggler Captain, Aether Searcher): no name was noted in a draft (read/draft.js)
  if (find && find.nColors != null && (d.colors || []).filter(c => 'WUBRG'.includes(c)).length !== find.nColors) return false;   // T326 (Guildpact Paragon): "a card that's exactly two colors" (105.2)
  if (!find || (find.any && !find.kw)) return true;   // (c5 Coralhelm Chronicler: "a card with a kicker ability", any card with that keyword)
  const hasKw = k => { const [n, p] = k.split(':'); const kws = d.keywords || new Map(); return p ? kws.has(n) && lc(kws.get(n)) === p : kws.has(n); };
  if (find.any) return find.kw.some(hasKw);
  if (find.orName && lc(d.name) === find.orName) return true;   // (the named card, whatever its kind)
  if (find.alts && !find.alts.some(a => altFits(a, d)) && !(find.orKw && find.orKw.some(hasKw))) return false;
  if (find.mv) { const n = env.mv; if (n == null) return false; const v = d.mv || 0; if (find.mv.op === '<=' ? v > n : find.mv.op === '<' ? v >= n : find.mv.op === '>=' ? v < n : find.mv.op === '>' ? v <= n : v !== n) return false; }   // ('>': trip3 Lukka, read/reveal.js ref 'exiled')
  // (u mix285 g15: Renowned Weaponsmith's "a card named Heart-Piercer Bow or Vial of Dragonfire" found nothing with Vial of Dragonfire in
  // the library; Dragonstorm Forecaster, Bogbrew Witch the same): "named X or Y" is either name (the whole words first: a name with " or ")
  if (find.name) { const want = find.name === 'self' ? lc(env.selfName) : find.name, have = lc(d.name);
    if (have !== want && !(find.name !== 'self' && / or /.test(want) && want.split(/,? or |, /).map(x => x.trim()).includes(have))) return false; }
  if (find.stat) { const v = env.stat ? env.stat(d, find.stat.k) : null; if (v == null || (find.stat.op === '<=' ? v > find.stat.n : v < find.stat.n)) return false; }
  if (find.mvIn && !find.mvIn.includes(d.mv || 0)) return false;
  if (find.statOr) { const ok = ['power', 'toughness'].some(k => { const v = env.stat ? env.stat(d, k) : null; return v != null && (find.statOr.op === '<=' ? v <= find.statOr.n : v >= find.statOr.n); }); if (!ok) return false; }
  if (find.costs && !find.costs.includes(lc(d.cost && d.cost.raw))) return false;   // "mana cost {0}": printed {0} only (a card with no mana cost has none, 202.1b)
  if (find.newType && env.yourTypes && (d.subLc || []).some(t => env.yourTypes.has(t))) return false;
  if (find.newLandType && env.yourLandTypes && (d.subLc || []).some(t => env.yourLandTypes.has(t))) return false;
  if (find.basicType && !(d.isLand && BASIC_TYPES.some(t => (d.subLc || []).includes(t)))) return false;
  if (find.notNamesOf && env.notNames && env.notNames.has(d.name)) return false;
  if (find.notSelf && lc(d.name) === lc(env.selfName)) return false;
  if (find.sameName && !(env.sameNames ? env.sameNames.has(d.name) : env.sameName && lc(d.name) === lc(env.sameName))) return false;
  if (find.nameOf && (!env.chosenName || lc(d.name) !== lc(env.chosenName))) return false;
  if (find.shareColour && !(d.colors || []).some(c => (env.colours || new Set()).has(c))) return false;
  if (find.kw && !find.kw.some(hasKw)) return false;
  if (find.samePT && (env.ptTotal == null || (/^\d+$/.test(String(d.basePower)) ? +d.basePower : 0) + (/^\d+$/.test(String(d.baseToughness)) ? +d.baseToughness : 0) !== env.ptTotal)) return false;   // T326 (Wild Pair)
  if (find.shareSac) { const ts = env.sacTypes; if (!ts || !ts.size) return false; if (!(d.changeling || (d.subLc || []).some(t => ts.has(t)) || (ts.has('*') && (d.subLc || []).length))) return false; }
  return true;
}
function altFits(a, d) {
  const ty = d.types || new Set(), sub = d.subLc || [], sup = d.supertypes || new Set();
  if (a.types.some(t => !ty.has(t))) return false;
  if (a.notTypes.some(t => ty.has(t))) return false;
  if (a.subs.some(s => !sub.includes(s))) return false;
  if (a.supers.some(s => !sup.has(s))) return false;
  if (a.notSupers.some(s => sup.has(s))) return false;
  const cols = d.colors || [];
  if (a.colours.length && !a.colours.every(c => cols.includes(c))) return false;
  if (a.colourless && cols.length) return false;
  if (a.multi && cols.length < 2) return false;
  if (a.mono && cols.length !== 1) return false;
  if (a.permanent && !d.isPermanent) return false;
  if (a.historic && !(ty.has('artifact') || sup.has('legendary') || sub.includes('saga'))) return false;
  if (a.manaAb && !((d.manaAbilities || []).length || (d.intrinsicMana || []).length)) return false;
  if (a.xCost && !/\{X\}/i.test(String((d.cost && d.cost.raw) || ''))) return false;
  return true;
}
/** Is there a stated quality (701.23b: the searcher may find fewer), or only a number of cards (701.23d)? */
const quality = find => !!find && !find.any;

/** The words a seat is asked with for a "may search" (shown to that seat, so it is in the second person). */
function askOf(text) {
  const t = lc(text).replace(/\.$/, '').replace(/^.*?\bmay search\b/, 'search').replace(/\b(?:their|that player's|its controller's|his or her) library\b/, 'your library').replace(/\b(?:their|that player's|its controller's) (graveyard|hand)\b/g, 'your $1');
  return /^search\b/.test(t) ? 'you may ' + t : null;
}

module.exports = { askOf, parse, read, fits, quality, descOf, BASIC_TYPES, pickWords, qualOf };   // pickWords: P45 read/reveal.js reads a pick filed as reveal / look_at with it
