'use strict';
// P35: every amount on a card ("3", X, "equal to its power", "for each creature you control", "that many", "half X,
// rounded up", "twice that much", "the number of cards in your hand", "that card's mana value", "the greatest power among
// …") read ONCE, by one reader, for every part.
//
//   read(n)     -> the amount's fields (cached on n.rda, non-enumerable):
//                    what   'fixed' | 'x' | 'count' | 'carry' | 'stat' | 'among' | 'life' | 'special'
//                    value  (fixed)
//                    from   (x) 'paid': X as paid (0 when cast without paying its mana cost, 107.3b / 601.2f); 'words':
//                           "X, where X is …" (the trigger's or ability's own definition, 107.3c)
//                    count  (count) 'permanents' | 'cards' | 'counters' | 'players' | 'colours' | 'types' | 'times' | 'step'
//                    zone, whose  (count) the zone counted and whose it is
//                    stat   (stat / among) 'power' | 'toughness' | 'mv'
//                    of     (stat) 'self' | 'it' | 'that' | 'sacrificed' | 'spell' | 'card' | 'discarded' | 'host'
//                    lki    (stat) an object that has left is read as it last existed (608.2h, 113.7a)
//                    agg    (among) 'greatest' | 'least' | 'total'
//                    mult   2 (twice / double) or 0.5 (half), round 'up' | 'down', plus N (… plus N / minus N)
//                    base   the words the wrappers wrap
//                    words  the amount's words
//                    unread the words, when filter.js quantity cannot work this amount out (the effect is then unread)
//   lockOf(kind)-> 'resolve' (a spell's or ability's amount is fixed as it resolves, 608.2h) or 'continuous' (a static
//                  ability's amount is counted again whenever it is applied, 611.3a)
//   parse(def)  -> stamps n.rda on every amount of every effect (non-enumerable)
//   mark(def)   -> an effect of a part in MARK whose amount is unread gets e.rd.unread = 'amount: <words>'
//
// filter.js quantity computes from these fields: the wrappers (mult / round / plus), "that many / that much" (the earlier
// step's number, else the event's), stats with last known information, and a result below 0 counts as 0 (107.1b).
// Wordings with no family of their own (what 'special') are still worked out by quantity's older branches, word for word.

const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
const num = w => (NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : null);

// "X, where X is …", "equal to …", "damage equal to …": the amount's own words, without the frame
function core(w) {
  let s = lc(w).trim().replace(/\.$/, '').replace(/\s+/g, ' ');
  for (let i = 0; i < 3; i++) {
    const s0 = s;
    s = s.replace(/^x (plus|minus) (\d+|one|two|three|four|five), where x is (.+)$/, '$3 $1 $2')   /* T212: 'X plus 2, where X is …' (Invasion of Tarkir) */.replace(/^x,? (?:where x is |x is )/, '').replace(/^x, (?=the |for each )/, '').replace(/^where x is /, '').replace(/^x is /, '')
      .replace(/^\{\d+\} less to cast (?=for each )/, '').replace(/^\{\d+\} less (?=for each )/, '').replace(/^\{1\} (?=for each )/, '')   /* T223: '{1} for each experience counter you have' (Mizzix: the data cuts 'less to cast') */   /* T212: '{1} less for each …' (Fast Forward) */   // P35b: a cost reduction's "{1} less to cast for each …" (the reduction's own per)
      .replace(/^x plus (\d+|one|two|three|four|five) life, where x is (the number of .+)$/, '$2 plus $1')
      .replace(/^x plus (\d+|one|two|three|four|five) damage to you, where x is (the number of .+)$/, '$2 plus $1')   /* e3e415 (Hellfire): 'X plus 3 damage to you, where X is the number of creatures that died this way' */   /* c5 (An-Havva Inn): 'X plus 1 life, where X is the number of green creatures on the battlefield' */
      .replace(/^an amount of (?:\{[a-z0-9/]+\})+ equal to /, '')   /* T263: 'an amount of {B} equal to the sacrificed artifact's mana value' (Priest of Yawgmoth) */
      .replace(/^(?:damage|life|counters?|cards?) equal to /, '').replace(/^equal to /, '').replace(/^a number of [a-z +/-]+? equal to /, '')
      // T267: a pump's own size filed into its amount ('+1/+1 for each experience counter you have', Kelsien; '+1/+0 for each oil
      // counter on it', Exuberant Fuseling; '-1/-1 for each card in your opponents' hands'): read/pump.js keeps the size, the count follows
      .replace(/^[+-]\d+\/[+-]\d+ (?:until end of turn )?(?=for each )/, '')
      // T326: the data's 'experience counters you have' with its "for each" cut off (Azula, Ruthless Firebender)
      .replace(/^(experience|energy|rad|poison|ticket) counters you have$/, 'for each $1 counter you have')
      .replace(/^(?:where x is )?the amount of \{e\} you have$/, 'for each energy counter you have')   // c5c34c (Razorfield Ripper: "where X is the amount of {E} you have")
      // T326: the recipient folded into the amount ('2 damage to target tapped creature for each card you've drawn this turn',
      // Niko Aris): the damage effect reads its target from its own words; the amount is the rest
      .replace(/^(\d+) damage to (?:any target|target [a-z ,'-]+?) (?=for each )/, '$1 damage ')
      // trip3 (Thought Hemorrhage): '3 damage to that player for each card with the chosen name revealed this way': the player is the damage's own
      .replace(/^(\d+) damage to that player (?=for each cards? with (?:that|the chosen) name revealed this way$)/, '$1 damage ');
    if (s === s0) break;
  }
  return s.trim();
}

// the wrappers a base amount sits in
function unwrap(s) {
  const f = { mult: 1, round: null, plus: 0 };
  let m;
  for (let i = 0; i < 3; i++) {
    if ((m = /^(?:twice|double) (.+)$/.exec(s)) && !/^double the number of .*\bcounters?\b/.test(s)) { f.mult *= 2; s = m[1]; continue; }
    if ((m = /^half (.+?),? rounded (up|down)$/.exec(s))) { f.mult *= 0.5; f.round = m[2]; s = m[1]; continue; }
    if ((m = /^triple (.+)$/.exec(s))) { f.mult *= 3; s = m[1]; continue; }
    // c5 (Skullslither Worm): "For each opponent who can't, put two +1/+1 counters": N for each opponent the discard before found unable
    if ((m = /^(for each opponent who can'?t), put (two|three|four|\d+) \+1\/\+1 counters(?: on (?:it|this creature))?$/.exec(s))) { f.mult *= num(m[2]); s = m[1]; continue; }
    // c5 (Clay Champion): "three +1/+1 counters on it for each {G}{G} spent to cast it": N for each pair of that colour
    if ((m = /^(two|three|four|five|\d+) \+1\/\+1 counters on it (for each \{([wubrg])\}\{\3\} spent to cast (?:it|this creature|this spell))$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // P35b: "five times X", "two times X" (Crackle with Power, Debt to the Deathless)
    if ((m = /^(two|three|four|five|six|seven|eight|nine|ten|\d+) times (x)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // T326 (Burn at the Stake): "three times the number of creatures tapped this way" (the cost's taps: filter.js, Game#cast obj.sacAnyDone)
    if ((m = /^(two|three|four|five|\d+) times (the number of (?:creatures|artifacts) tapped this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // P35b: "half X" with its rounding in another sentence ("Round down each time.": Hydroid Krasis); none written: unread
    if ((m = /^half (x)$/.exec(s)) && ROUND_TEXT) { f.mult *= 0.5; f.round = ROUND_TEXT; s = m[1]; continue; }
    // P35b: "2 life for each creature destroyed this way", "1 damage for each …": N per thing counted
    if ((m = /^(\d+|two|three|four|five) (?:life|damage) (for each .+)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // t326 (Blood Oath): "3 damage to that player for each card of the chosen type revealed this way": the player is the damage's own
    if ((m = /^(\d+|two|three|four|five) damage to that player (for each .+ revealed this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // T326 day D (Truth or Consequences: "deals 3 damage to that player for each consequences vote"; the data keeps "3 damage ...
    // for each consequences vote"): N per vote of the ability's own vote (read/vote.js)
    if ((m = /^(\d+|two|three|four|five) damage \.\.\. (for each [a-z][a-z' -]*? votes?)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // P35b: "half X damage, rounded up" (Banshee): the noun after the amount
    if ((m = /^(x) (?:damage|life|cards?)$/.exec(s)) && f.mult !== 1) { s = m[1]; continue; }
    // T279: 'gets twice -X/-X' (Nuclear Fallout): the size is the pump's own (read/pump.js keeps the sign); X twice over
    if ((m = /^[+-](x)\/[+-]x$/.exec(s)) && f.mult !== 1) { s = m[1]; continue; }
    if ((m = /^(\d+|two|three|four|five) (for each [a-z -]+? (?:discarded|tapped|revealed|exiled) this way|for each card you put into your hand this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // trip3 (Fertile Imagination): "two 1/1 green Saproling creature tokens for each card of the chosen type revealed this way"
    if ((m = /^(two|three|four|five|\d+) [0-9a-z\/ ]+? creature tokens (for each [a-z -]+? (?:discarded|tapped|revealed|exiled) this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }   // (T222: Search for Blex)   // P35f: "3 for each card exiled this way" (Crypt Incursion: the per-card number)
    if ((m = /^(\d+|one|two|three|four|five) plus (the number of .+ this turn)$/.exec(s))) { f.plus += num(m[1]); s = m[2]; continue; }   // P35d: "2 plus the number of …" (Thunder Salvo)
    if ((m = /^(\d+|one|two|three|four|five) plus (the (?:sacrificed|discarded) [a-z]+'?s? (?:power|toughness|mana value))$/.exec(s))) { f.plus += num(m[1]); s = m[2]; continue; }
    // T47: '3 plus the number of artifacts you control' (Welding Sparks), 'one plus the number of …': the older branches read the
    // count and lost the number (3 plus 2 artifacts was 2)
    if ((m = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten) plus (?!an? )(.+)$/.exec(s)) && !/\bplus\b/.test(m[2])) { f.plus += num(m[1]); s = m[2]; continue; }
    if ((m = /^(two|three|four|five|\d+) [+-]\d+\/[+-]\d+ counters (for each [a-z][a-z' -]*? votes?|for each creature that convoked (?:it|this spell))$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }   // (T213: Ancient Imperiosaur)   // T69: 'two +1/+1 counters for each sprout vote' (Orchard Elemental)
    // T263: "Add {B}, then add an additional {B} for each charge counter removed this way" (the Mana Batteries): the data keeps one
    // add_mana whose words are the second clause; the first {B} is the 1 more
    if ((m = /^an additional \{[wubrgc]\} (for each (?:[a-z+/0-9-]+ )?counters? removed this way)$/.exec(s))) { f.plus += 1; s = m[1]; continue; }
    // T263: "three mana of the chosen color for each artifact sacrificed this way" (Radiant Lotus): N per thing counted
    if ((m = /^(two|three|four|five|\d+) mana(?: of [a-z ]+?)? (for each [a-z]+ (?:sacrificed|destroyed|exiled) this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // T326: "two +1/+1 counters on it for each creature sacrificed this way" (Gluttonous Hellkite; the data keeps "two for each …")
    if ((m = /^(two|three|four|five|\d+) (for each [a-z]+ (?:sacrificed|destroyed|exiled) this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    if ((m = /^(one|two|three|four|five|\d+) life (for each [a-z]+ (?:that died|sacrificed|destroyed|exiled) this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }   // e3 (Reign of Terror: "You lose 2 life for each creature that died this way")
    // trip3 (Mimeoplasm, Revered One): "three +1/+1 counters on it for each creature card exiled this way": N per card counted
    if ((m = /^(two|three|four|five|\d+) \+1\/\+1 counters on it (for each [a-z]+ card exiled this way)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }
    // T139: "Add {W}, then add an additional {W} for each charge counter removed this way" (the Mana Batteries): the data files
    // one add_mana of {W} with this amount, so it makes the first {W} plus one per thing counted
    if ((m = /^an additional \{[wubrgc]\} (for each .+)$/.exec(s))) { f.plus += 1; s = m[1]; continue; }
    if ((m = /^(?:a|one) card (for each .+)$/.exec(s))) { s = m[1]; continue; }   // T6: 'a card for each card type among cards discarded this way' (Kefka): one card per thing counted   // P35e: '1 plus the sacrificed creature's mana value'
    if ((m = /^(two|three|four|five|\d+) cards (for each (?:opponent|player)s? who controls? .+)$/.exec(s))) { f.mult *= num(m[1]); s = m[2]; continue; }   // T212: 'two cards for each opponent who controls fewer creatures than you' (Birth of the Imperium)   // T6: 'a card for each card type among cards discarded this way' (Kefka): one card per thing counted   // P35e: '1 plus the sacrificed creature's mana value'
    if ((m = /^(.+?) (plus|minus) (\d+|one|two|three|four|five)$/.exec(s))) { f.plus += (m[2] === 'minus' ? -1 : 1) * num(m[3]); s = m[1]; continue; }
    break;
  }
  return Object.assign(f, { base: s });
}

// P35b: the rounding a card writes in its own sentence for its halves ("Round down each time."), set while parse(def) walks it
let ROUND_TEXT = null;
const STAT = { power: 'power', toughness: 'toughness', 'mana value': 'mv' };
const WHO = [
  [/^(?:its|it's)$/, 'it'], [/^(?:this (?:creature|card|permanent|artifact|vehicle|enchantment)|~)'?s?$/, 'self'],
  [/^that (?:creature|permanent|card|token|saga)'?s?$/, 'that']   /* (T326: 'that Saga's mana value', Narci: the event's Saga) */, [/^(?:that|the) spell'?s?$/, 'spell'],
  [/^the sacrificed (?:creature|permanent|artifact|enchantment|land)'?s?$/, 'sacrificed'], [/^the (?:exiled|revealed|milled|returned|chosen) card'?s?$/, 'card'], [/^the card'?s$/, 'card'],   // (T255: "the card's mana value", Ruin Raider)
  [/^the discarded card'?s?$/, 'discarded'], [/^the amassed army'?s?$/, 'amassed'],   // T85: the Army the amass before it put counters on (ctx.amassed)
  [/^the exiled (?:creature|artifact|permanent|spell)'?s?$/, 'exiledWay'],   /* (T326 Synthesis Pod: 'the exiled spell's', the cost's spell) */   // T263: 'the exiled creature's mana value' (Food Chain: the cost's exile, ctx.exiledWay); (T298: T263 had put the T85 'amassed' entry inside this comment: Surrounded by Orcs milled 0)
  [/^(?:enchanted|equipped) creature'?s?$/, 'host'], [/^target creature'?s?$/, 'target'],
];
const whoOf = w => { for (const [re, k] of WHO) if (re.test(w)) return k; return null; };

// P35d: "{E}{E}" (107.14: one energy counter per symbol)
const ENERGY = /^(?:\{e\})+$/;
// P35d: a count the turn keeps (count 'turn'): tally 'lost' (life lost), 'drawn' (cards drawn), 'spells' (spells cast; kind
// 'noncreature' / 'creature'; other: the spell itself not counted), 'died' (creatures, or one subtype, that died; whose
// 'you' = under your control, 'each' = anyone's), 'oppsLost' (opponents who lost life). whose 'you' | 'player' (they / that
// player / target opponent: the player the effect is about, ctx.tpNow, else the event's) | 'opps' (your opponents together)
// | 'each' (all players).
const TP_WHO = "(you'?ve|you have|you|they'?ve|they have|they|that player has|that player|target opponent|target opponent has|your opponents(?: have)?|all players(?: have)?)";
const whoTurn = w => (/^your opponents/.test(w) ? 'opps' : /^you/.test(w) ? 'you' : /^all players/.test(w) ? 'each' : 'player');
// T139: a creature subtype as the noun of a died count ('Zubera', 'Spirit'): the died record's subtypes
let TT_SUBS = null;
const subWordOk = w => { TT_SUBS = TT_SUBS || new Set(require('../subtypes.json').map(x => String(x).toLowerCase())); return TT_SUBS.has(w); };
function turnTally(s) {
  let m;
  // T326 (Outlaw Stitcher): "for each spell you've cast this turn other than the first": the turn's casts less one, none below 0
  if (/^for each spell you'?ve cast this turn other than the first$/.test(s)) return { what: 'count', count: 'turn', tally: 'spells', kind: null, whose: 'you', lessFirst: true };
  // trip3 (Blaster Hulk): "{1} less to cast for each {E} (energy counter) you've paid or lost this turn": the energy that left
  // the seat's counters this turn (filter.js, Game#energyLostNow)
  if (/^for each \{e\}(?: \(energy counter\))? you'?ve paid or lost this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'energyOut', whose: 'you' };
  // T213: "for each creature that convoked it" (Ancient Imperiosaur): the creatures Game#cast tapped for its convoke (702.51c,
  // obj.convokedWith on the spell, kept as it enters)
  if (/^for each creature that convoked (?:it|this spell)$/.test(s)) return { what: 'count', count: 'convoked' };
  if ((m = new RegExp('^(?:for each 1 )?(?:the )?(?:total )?(?:amount of )?life (?:lost by (your opponents|all players)|' + TP_WHO + ' lost) this turn$').exec(s))) return { what: 'count', count: 'turn', tally: 'lost', whose: m[1] ? whoTurn(m[1]) : whoTurn(m[2]) };
  // T107: "the amount of life you gained this turn" (Will, Scion of Peace; Ezzaroot Channeler) was a count of permanents named
  // "life you gained this turn": the seat's life gained this turn (Game#gainLife lifeGainTurn)
  if ((m = new RegExp('^(?:for each 1 )?(?:the )?(?:total )?(?:amount of )?life ' + TP_WHO + ' gained this turn$').exec(s))) return { what: 'count', count: 'turn', tally: 'gained', whose: whoTurn(m[1]) };
  if ((m = new RegExp('^(?:for each|the number of) cards? ' + TP_WHO + ' (?:have |has )?drawn this turn$').exec(s))) return { what: 'count', count: 'turn', tally: 'drawn', whose: whoTurn(m[1]) };
  if ((m = new RegExp('^(?:for each|the number of) (other )?(noncreature |creature |instant and sorcery )?spells? ' + TP_WHO + ' (?:have |has )?cast this turn$').exec(s)) && whoTurn(m[3]) !== 'opps') return { what: 'count', count: 'turn', tally: 'spells', kind: m[2] ? m[2].trim() : null, other: !!m[1], whose: whoTurn(m[3]) };
  // c5 (Storm Entity): "for each other spell cast this turn": every player's spells this turn (no "you"), less the source when it is one
  if ((m = /^(?:for each|the number of) (other )?spells? cast this turn$/.exec(s))) return { what: 'count', count: 'turn', tally: 'spells', kind: null, other: !!m[1], whose: 'each' };
  if ((m = /^(?:for each|the number of) (creatures?|[a-z]+) that died (under your control )?this turn$/.exec(s)) && (/^creature/.test(m[1]) || subWordOk(m[1]))) return { what: 'count', count: 'turn', tally: 'died', sub: /^creature/.test(m[1]) ? null : m[1], whose: m[2] ? 'you' : 'each' };
  if (/^(?:for each|the number of) nontoken creatures? you controlled that died this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'died', sub: null, whose: 'you', nontoken: true };   // c5 (Tobias, Doomed Conqueror: filter.js turn tally)
  if (/^(?:for each|the number of) dilemmas? you(?:'ve)? faced this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'dilemma', whose: 'you' };   // c5c34c (Captain Benjamin Sisko: Game#faceDilemma turnLog 'dilemma')
  if (/^(?:for each|the number of) creatures? you(?:'ve)? attacked with this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'attackedWith', whose: 'you' };   // T326 (Search Party Captain: Game turnLog 'attackedWith')
  if ((m = new RegExp('^(?:for each|the number of) cards? ' + TP_WHO + ' (?:have |has |had )?(?:cycled or )?discarded this turn$').exec(s))) return { what: 'count', count: 'turn', tally: 'discarded', whose: whoTurn(m[1]) };   // (T326 Hollow One: "cycled or discarded" is the discards: cycling discards the card as its cost, 702.29a)   // P35e (Game#discard: turnLog 'discarded')
  // T223 (Geralf, the Fleshwright): "for each other Zombie that entered the battlefield under your control this turn" (creatures,
  // Game#move turnLog 'entered'; "other": not the triggering object)
  if ((m = /^for each (other )?([a-z]+?) that entered the battlefield under your control this turn$/.exec(s)) && m[2] !== 'permanent') return { what: 'count', count: 'turn', tally: 'entered', sub: m[2] === 'creature' ? null : m[2], other: !!m[1], whose: 'you' };
  // trip3 (The Celestial Toymaker): the spells and abilities that caused piles or a guess this turn (effects.js pileMark, filter.js turnTally)
  if (/^for each spell or ability that caused one or more players to guess or to group cards or permanents into a pile this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'piles', whose: 'each' };
  if (/^for each (?:each )?player who lost life this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'playersLost', whose: 'each' };   // T110: every player, you too
  if (/^for each (?:of your opponents|opponent) who lost life this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'oppsLost', whose: 'opps' };
  // T211: "that player mills a card for each 1 damage dealt to them" (Anowon): the damage the triggering event dealt that player
  if (/^for each 1 damage dealt to (?:them|that player)$/.test(s)) return { what: 'evtDmg' };
  // T326: "you gain 2 life for each 1 life you lost" (Transcendence), "that player loses 2 life for each 1 life they gained" (False
  // Cure): the life the triggering loss / gain event moved (its amount), never a count of permanents
  if (/^for each 1 life (?:you|they|that player) (?:lost|gained)$/.test(s)) return { what: 'evtDmg', t22: true };
  // T6: "the total amount of noncombat damage dealt to your opponents this turn" (Chandra's Incinerator; Game#damageOpp ncHurtN)
  if (/^(?:x is )?the total amount of noncombat damage dealt to your opponents this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'oppsNcDmg', whose: 'opps' };
  // online decks 24 Dec (Notorious Throng: "where X is the damage dealt to your opponents this turn"): all of it, combat too
  // (Game#oppDamageThisTurn, what bloodthirst X counts)
  if (/^(?:x is )?(?:the (?:total )?(?:amount of )?)?damage dealt to your opponents this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'oppsDmg', whose: 'opps' };
  // T6: "for each opponent who drew two or more cards this turn", "… who had two or more lands enter the battlefield under their
  // control this turn" (Smuggler's Share): the opponents whose own tally this turn is that high (drawnThisTurn; turnLog 'perm')
  if ((m = /^for each opponent who drew (one|two|three|four|five|\d+) or more cards this turn$/.exec(s))) return { what: 'count', count: 'turn', tally: 'oppsDrew', min: num(m[1]), whose: 'opps' };
  if ((m = /^for each opponent who had (one|two|three|four|five|\d+) or more lands enter the battlefield under their control this turn$/.exec(s))) return { what: 'count', count: 'turn', tally: 'oppsLands', min: num(m[1]), whose: 'opps' };
  // T110: turn tallies kept per seat per turn (Game#turnLog, keyed by the table's turn: every seat's turn starts fresh).
  // 'sac': permanents of a type sacrificed (Game#sacrifice; whose 'you' = you sacrificed them, 'each' = anyone);
  // 'sacTypes': card types among them; 'left': permanents / creatures that left the battlefield under that player's control;
  // 'p11put': +1/+1 counters you put on creatures you control; 'descended': permanent cards put into your graveyard (from
  // anywhere); 'gyBf': cards of a type put into any graveyard from the battlefield; 'gyFrom': cards put into your graveyard from the named zones.
  const TYPE = '(permanents?|creatures?|artifacts?|enchantments?|lands?|nonland permanents?|nontoken permanents?)';
  if ((m = new RegExp('^(?:for each|the number of) ' + TYPE + " (you'?ve |you have )?sacrificed this turn$").exec(s))) return { what: 'count', count: 'turn', tally: 'sac', noun: m[1].replace(/s$/, ''), whose: m[2] ? 'you' : 'each' };
  if ((m = /^for each card type among permanents you'?ve sacrificed this turn$/.exec(s))) return { what: 'count', count: 'turn', tally: 'sacTypes', whose: 'you' };
  if ((m = new RegExp('^(?:for each|the number of) ' + TYPE + ' that left the battlefield (under your control )?this turn$').exec(s))) return { what: 'count', count: 'turn', tally: 'left', noun: m[1].replace(/s$/, ''), whose: m[2] ? 'you' : 'each' };
  if (/^(?:for each|the number of) \+1\/\+1 counters? you'?ve put on creatures (?:under your control|you control) this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'p11put', whose: 'you' };
  if (/^the number of times you(?:'ve| have)? descended this turn$/.test(s)) return { what: 'count', count: 'turn', tally: 'descended', whose: 'you' };
  if ((m = new RegExp('^(?:for each|the number of) ' + TYPE + ' (?:that (?:were|was) )?put into (?:graveyards|a graveyard) from the battlefield this turn$').exec(s))) return { what: 'count', count: 'turn', tally: 'gyBf', noun: m[1].replace(/s$/, ''), whose: 'each' };
  // T304: "for each [nontoken] creature put into your graveyard from the battlefield this turn" (Fresh Meat, Caller of the Claw): your own
  // graveyard's 'gyBf' (Game#move: a token reaches it too, 704.5d; "nontoken" leaves those out)
  if ((m = /^(?:for each|the number of) (nontoken )?(creatures?|permanents?|artifacts?|enchantments?|lands?) (?:that (?:were|was) )?put into your graveyard from the battlefield this turn$/.exec(s))) return { what: 'count', count: 'turn', tally: 'gyBf', noun: m[2].replace(/s$/, ''), nontoken: !!m[1], whose: 'you' };
  if ((m = /^(?:for each|the number of) cards? (?:that (?:were|was) )?put into your graveyard from your (hand|library)(?: or (?:your )?(hand|library))? this turn$/.exec(s))) return { what: 'count', count: 'turn', tally: 'gyFrom', zones: [m[1], m[2]].filter(Boolean), whose: 'you' };
  return null;
}

// P35e: a step record's noun: cards of a kind (read/discard.js cardKind) or, for 'tapped', creatures / permanents; null: unknown
function STEP_NOUN(w, verb) {
  if (verb === 'tapped') {
    if (/^(?:untapped )?(?:creatures?|permanents?|artifacts?|lands?)$/.test(w)) return { types: [w.replace(/^untapped /, '').replace(/s$/, '')] };
    // T203: "for each Gate tapped this way" (Guild Summit): one subtype word (filter.js counts the tapped ones of that subtype)
    const sb = /^(?:untapped )?([a-z]+?)s?$/.exec(w); return sb && !/^(?:cards?|ones?|them|those|it)$/.test(sb[1]) ? { types: ['sub'], sub: sb[1] } : null;
  }
  if (verb === 'revealed' && /^cards? of the chosen type$/.test(w)) return { chosenCardType: true };   // trip3 (Fertile Imagination: filter.js, ctx.chosenCardType)
  if (!/\bcards?$/.test(w)) return null;
  if (/^cards?$/.test(w)) return {};
  const f = require('./discard').cardKind(w); return f || null;
}
// a base's family (fields; no number yet)
function family(s) {
  let m;
  if (/^(?:equal to )?its base power$/.test(s)) return { what: 'basePow' };   // e2 (Curie): the source's base power (its copiable values, 208.4: a copy's own)
  if (/^(?:the number of cards|for each card) looked at while scrying this way$/.test(s)) return { what: 'scryN' };
  if (/^for each 1 life they paid this way$/.test(s)) return { what: 'paidEach' };
  if (/^(?:that|the unattached) equipment'?s mana value$/.test(s)) return { what: 'unattachedEqMv' };   // e2 (Captain America: the Equipment its cost unattached, ctx.unattachedEq)   // e2 (Plague of Vermin: filter.js, ctx.paidEach of the player making it)   // T93: a scry trigger's own event (Elvish Mariner; effects.js emits scry_or_surveil with n)
  if (ENERGY.test(s)) return { what: 'fixed', value: s.length / 3, energy: true };
  if (/^(?:\{tk\})+$/.test(s)) return { what: 'fixed', value: s.length / 4, ticket: true };   // T326 (Clandestine Chameleon: "you get {TK}{TK}", ticket counters)
  if ((m = /^(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty)$/.exec(s))) return { what: 'fixed', value: num(m[1]) };
  if ((m = /^(\d{1,3}(?:,\d{3})+)$/.exec(s))) return { what: 'fixed', value: +m[1].replace(/,/g, ''), grouped: true };   // T326 (The Millennium Calendar; filter.js quantity: "1,000 life")
  if (s === 'x') return { what: 'x', from: 'paid' };
  if (/^(?:the |that )?result(?: of (?:that|the) roll)?$/.test(s)) return { what: 'roll' };   // the die just rolled (ctx.dice)
  if (/^any of the exiled cards' colou?rs$/.test(s)) return { what: 'fixed', value: 1 };
  // T6: "2 damage to each opponent for each of those cards that are still exiled" (Dragonhawk: the cards its ability exiled, kept
  // by the delayed trigger, ctx.exiled), N each
  if ((m = /^(\d+|one|two|three|four|five) damage to each opponent for each of those cards that are still exiled$/.exec(s))) return { what: 'stillExiled', per: num(m[1]) };   // T6: "Add one mana of any of the exiled cards' colors" (Pit of Offerings: the colour is read/add_mana.js 'imprinted')
  if ((m = /^up to (\d+|one|two|three|four|five|six|seven|eight|nine|ten)$/.exec(s))) return { what: 'fixed', value: num(m[1]), upTo: true };   // the most; the effect's own reader decides the choice
  // T212: "that amount [of damage / life]" (Fear of Burning Alive), "that excess damage" (Fall of Cair Andros: damage-events.js gives
  // an excess trigger the excess as its amount), "the amount of damage dealt" (Kotis: the combat-damage event's amount)
  if (/^that amount(?: of (?:damage|life))?$|^that excess damage$|^the amount of damage dealt$/.test(s)) return { what: 'carry' };
  // T212: counters players have: "for each experience counter you have" (Atreus), "the total number of rad counters among players" (Vault 12)
  if ((m = /^(?:for each|the number of) ([a-z]+) counters? you have$/.exec(s)) && m[1] !== 'poison') return { what: 'pctr', kind: m[1], whose: 'you', t22: true };
  if ((m = /^the (?:total )?number of ([a-z]+) counters among (?:all )?players$/.exec(s))) return { what: 'pctr', kind: m[1], whose: 'all', t22: true };
  // T326: "that player discards a card for each poison counter they have" (Whispering Specter): the counters of the player the
  // effect is about (ctx.tpNow, else the event's player), never every opponent's together
  if ((m = /^(?:for each|the number of) ([a-z]+) counters? (?:they have|that player has)$/.exec(s))) return { what: 'pctr', kind: m[1], whose: 'player', perPlayer: true, t22: true };
  // T212: "the amount of mana spent to cast that spell" (Manaform Hellkite: the cast event's spell, Game#cast obj.manaSpent)
  // c5 (Whipkeeper): "equal to the damage already dealt to it this turn": the target creature's marked damage (filter.js markedIt)
  if (/^the damage already dealt to it this turn$/.test(s)) return { what: 'count', count: 'markedIt', t26: true };
  if (/^the amount of mana spent to cast that spell$/.test(s)) return { what: 'spentThat', t22: true };
  // T326: "enters with … counters on it equal to the amount of mana spent to cast it" (Kurbis): its own payment, 0 when it was not cast (601.2h)
  if (/^the amount of mana spent to cast (?:it|~|this creature|this spell|her|him)$/.test(s)) return { what: 'spentSelf', t22: true };
  // t326 (Jeleva, Nephalia's Scourge): "… where X is the amount of mana spent to cast Jeleva": the card's own short name, one word
  if (/^the amount of mana spent to cast (?!that\b|those\b|them\b|a\b|an\b|spells?\b)[a-z][a-z'-]*$/.test(s)) return { what: 'spentSelf', t22: true };   // (c5c34c Ashaya's Enduring Bond: "this spell")   // (e2: Toph's "her")
  // T212: "the greatest mana value among cards discarded this way" (Ill-Timed Explosion: the discard before it, ctx.discarded)
  if (/^the greatest mana value among cards discarded this way$/.test(s)) return { what: 'discMaxMv', t22: true };
  // T326: "damage equal to the total mana value of the discarded cards" (Nahiri's Wrath: the cards its additional cost discarded,
  // obj.discardedFor; or the discard before it, ctx.discarded)
  if (/^(?:the )?total mana value of (?:the discarded cards|the cards discarded this way|cards discarded this way)$/.test(s)) return { what: 'discSumMv', t22: true };
  // e2 (Pair o' Dice Lost): "X, where X is the total of two six-sided dice rolled": rolled once as it resolves (filter.js diceSum)
  { const dm = /^(?:x, where x is )?the total of (two|three) (six|four|eight|ten|twelve|twenty)-sided dice rolled$/.exec(s); if (dm) return { what: 'diceSum', n: dm[1] === 'two' ? 2 : 3, sides: { four: 4, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 }[dm[2]] }; }
  // e2 (Wernog, Rider's Chaplain): "the number of opponents who investigated this way": the opponents who said yes (ctx.madeBy)
  if (/^the number of opponents who investigated this way$/.test(s)) return { what: 'madeByYes' };
  // T326 (Goblin Traprunner): "flip three coins; for each flip you win": the wins of the flips the effect makes as it resolves
  // (effects.js create_token flips them, ctx.coinWins)
  if ((m = /^flip (two|three|four|five|\d+) coins[;.,] for each flip you win$/.exec(s))) return { what: 'coinWins', n: num(m[1]), t22: true };
  // e2 (Squee's Revenge): "draw two cards for each flip" after "if you win all the flips": per flip of the flip_coin just made (ctx.coin)
  if ((m = /^(two|three) cards for each flip$/.exec(s))) return { what: 'flipsAll', per: num(m[1]), t22: true };
  // T326 (Curse of Surveillance): "the number of Curses attached to that player": the player the source Aura enchants (filter.js)
  if (/^(?:the number of )?curses attached to (?:that|enchanted) player$/.test(s)) return { what: 'cursesOnEnch', t22: true };
  // T326 (Odric, Blood-Cursed): "the number of abilities from among flying, first strike, …, and vigilance found among creatures you
  // control" (each counted once): the listed keywords any creature of yours has (filter.js kwAmong)
  if ((m = /^the number of abilities from among ([a-z ,]+?),? and ([a-z ]+) found among creatures you control$/.exec(s))) { const kws = m[1].split(/,\s*/).concat([m[2]]).map(x => x.trim()); if (kws.every(k => /^(?:flying|first strike|double strike|deathtouch|haste|hexproof|indestructible|lifelink|menace|reach|trample|vigilance|defender|flash|shroud|ward|prowess|infect|wither)$/.test(k))) return { what: 'kwAmong', kws, t22: true }; }
  // T326 (Niv-Mizzet, Guildpact): "the number of different color pairs among permanents you control that are exactly two colors"
  if (/^(?:the number of )?different colou?r pairs among permanents you control that are exactly two colou?rs$/.test(s)) return { what: 'colourPairs', t22: true };
  // T326 (Mastercraft Raptor): "the total power of the exiled cards used to craft it": the cards its craft exiled (Game#craft:
  // src.craftedWith), their printed power, while they stay in exile (filter.js craftPow)
  if (/^the total power of the exiled cards used to craft (?:it|~)$/.test(s)) return { what: 'craftPow', t22: true };
  { const xt = /^the total (power|toughness) of the cards exiled with it$/.exec(s); if (xt) return { what: 'exiledTotal', stat: xt[1], t22: true }; }   // c5c34c (Sutured Ghoul: filter.js exiledTotal)
  // trip3 (Jadeheart Attendant): "the mana value of the exiled card used to craft it": the material's, never the crafted card's own (702.167c; filter.js craftMv)
  if (/^the (?:total )?mana values? of the exiled cards? used to craft (?:it|~|this creature)$/.test(s)) return { what: 'craftMv', t22: true };
  if (/^the number of colou?rs among the exiled cards used to craft (?:it|~|this creature)$/.test(s)) return { what: 'craftColours', t22: true };   // c5c34c (Sunbird Effigy): filter.js craftColours
  // T212: "all creature cards revealed this way" (Garruk, Caller of Beasts: put all of them into your hand): the revealed cards of
  // that kind (ctx.revealedWay); effects.js drawToHand takes exactly those (rd.kindF)
  if ((m = /^all ([a-z]+ cards?) revealed this way$/.exec(s)) && STEP_NOUN(m[1], 'revealed')) return { what: 'count', count: 'step', step: 'revealed', noun: m[1], kindF: STEP_NOUN(m[1], 'revealed'), all: true };
  // T212: "the number of creatures that player controls that didn't attack this turn" (Kratos: each player's end step, that player)
  if (/^the number of creatures that player controls that didn'?t attack this turn$/.test(s)) return { what: 'count', count: 'notAttacked', perPlayer: true, t22: true };
  // T326 (Blim, Comedic Genius): "the number of permanents they control but don't own": each player's own count (filter.js; the
  // taken permanents' stand-ins, o.stolen)
  if (/^the number of permanents (?:they control|that player controls) but don'?t own$/.test(s)) return { what: 'count', count: 'ctlNotOwn', perPlayer: true, t22: true };
  // T299: "for each opponent who drew a card this way" (Cut a Deal): the players the draw before it made draw (effects.js drawOp ctx.drewWho)
  if ((m = /^(?:for each|the number of) (players?|opponents?) who drew (?:a card|one or more cards|cards) this way$/.exec(s))) return { what: 'count', count: 'drewWho', opp: /^opp/.test(m[1]), t22: true };
  // T212: "for each opponent who controls fewer creatures than you" (Birth of the Imperium): moreThanYou's mirror
  if ((m = /^(?:for each|the number of) (players?|opponents?) who controls? fewer (lands|creatures|artifacts) than you$/.exec(s))) return { what: 'count', count: 'fewerThanYou', noun: m[2].replace(/s$/, ''), t22: true };
  // T212: "the number of cards shuffled into your library this way" (Elixir): the cards the step before put into the library (ctx.last)
  if (/^the number of cards shuffled into your library this way$/.test(s)) return { what: 'lastIn', zone: 'library', t22: true };
  // T212: cards you own in exile and in your graveyard (Huskburster Swarm: "{1} for each creature card …"; Slime Against Humanity:
  // "… that are Oozes or are named Slime Against Humanity"): your graveyard and your own exiled cards (a borrowed card is not yours)
  if ((m = /^(?:\{1\} )?for each (creature )?card you own in exile and in your graveyard$/.exec(s))) return { what: 'ownExGy', type: m[1] ? 'creature' : null, t22: true };
  if ((m = /^the total number of cards you own in exile and in your graveyard that are ([a-z]+?)s? or are named (.+)$/.exec(s))) return { what: 'ownExGy', sub: m[1], name: m[2], t22: true };
  // T326 (Candlekeep Inspiration): "the number of cards you own in exile and in your graveyard that are instant cards, are sorcery
  // cards, and/or have an Adventure": each card fitting any of them, once
  if ((m = /^(?:x is )?the number of cards you own in exile and in your graveyard that (are (?:instant|sorcery|creature|artifact|enchantment|land) cards(?:, (?:and\/or |or )?are (?:instant|sorcery|creature|artifact|enchantment|land) cards)*)(?:,? and\/or have an adventure)?$/.exec(s))) return { what: 'ownExGy', kinds: m[1].match(/(instant|sorcery|creature|artifact|enchantment|land)/g), adventure: /have an adventure$/.test(s), t22: true };
  // T326: "for each foretold card you own in exile" (Niko Defies Destiny): your exile's cards foretold (Game#foretell obj.foretold)
  if (/^for each foretold card you own in exile$/.test(s)) return { what: 'ownExGy', foretold: true, t22: true };
  // T326 (Ashiok, Wicked Manipulator: "the top X cards of their library, where X is the total mana value of cards you own in
  // exile"): your exile's cards (not those you only hold there), a face-down one's mana value 0 (708.2)
  if (/^(?:x is )?the total mana value of cards you own in exile$/.test(s)) return { what: 'ownExGy', exMv: true, t22: true };
  // T222: the turn's cast log (Game#cast castLog: from, turn, seq): "the number of spells you've cast from anywhere other than your
  // hand this turn" (Impending Flux, Surge of Brilliance: paradox), "the number of instant and sorcery spells cast before that spell
  // this turn" (Sentinel Tower: every player's, before the cast event's spell), "X plus an additional card for each time they've cast a
  // commander from the command zone this game" (Commander's Insight: that player's Game commanderCasts)
  if (/^(?:for each spell|the number of spells) you'?ve cast (?:from anywhere other than your hand this turn|this turn from anywhere other than your hand)$/.test(s)) return { what: 'castLog', notHand: true, t22: true };
  if (/^the number of instant and sorcery spells cast before that spell this turn$/.test(s)) return { what: 'castLog', before: true, types: ['instant', 'sorcery'], all: true, t22: true };
  // T304: "for each time you've cast a commander from the command zone this game" (Jirina Kudro): your own commanderCasts (every
  // commander you cast from the command zone, 903.8)
  if (/^for each time you(?:'ve| have) cast (?:a|your) commanders? from the command zone this game$/.test(s)) return { what: 'cmdCasts', you: true, t22: true };
  // T304: "for each opponent who was dealt damage this turn" (You've Been Caught Stealing): living opponents whose player record was hurt
  // this turn (Game#damageOpp hurt: hurtKey = the table's turn)
  if (/^for each opponent (?:who was|that was) dealt damage this turn$/.test(s)) return { what: 'count', count: 'oppsHurtTurn', t22: true };
  // T319: "the number of times it's been cast from the command zone this game" in a trigger about a commander spell being cast
  // (Study Hall: "when you spend this mana to cast your commander, scry X, where X is …"): that commander's casts (903.8)
  if (/^the number of times it'?s been cast from the command zone this game$/.test(s)) return { what: 'cmdCasts', it: true, t22: true };
  // e2 (Círdan the Shipwright): "a card for each vote they received": the votes the player the effect is about got (effects.js voteAt perSeat)
  // trip3 (Grothama, All-Devouring): "the amount of damage dealt to Grothama this turn by sources they controlled": per player, the damage
  // the source took this turn from sources that player controlled (Game#noteDealt o.dmgBy; filter.js dmgBySeat)
  // trip3 (Genesis of the Daleks): "the total power of Daleks that died this turn": every player's creatures of that subtype (or any
  // creature) that died this turn, each with its power as it last existed (Game#move: the died log's pow; filter.js diedPow)
  { const dp = /^the total power of ([a-z]+?)s? that died this turn$/.exec(s); if (dp && (dp[1] === 'creature' || new Set(require('../subtypes.json')).has(dp[1]))) return { what: 'diedPow', sub: dp[1] === 'creature' ? null : dp[1], t22: true }; }
  if (/^the amount of damage dealt to (?:~|this creature|[a-z][a-z'-]*) this turn by sources they controlled$/.test(s)) return { what: 'dmgBySeat', perPlayer: true, t22: true };
  if (/^for each vote they received$/.test(s)) return { what: 'votesGot', perPlayer: true, t22: true };
  if (/^x plus an additional card for each time they'?ve cast a commander from the command zone this game$/.test(s)) return { what: 'cmdCasts', xPlus: true, perPlayer: true, t22: true };
  // T222: "for each opponent who has less life than you" (Great Unclean One), filed as a count of opponents
  if (/^(?:for each |the number of )?opponents? who (?:has|have) less life than you$/.test(s)) return { what: 'count', count: 'oppsLessLife', t22: true };
  if (/^(?:for each |the number of )?opponents? who controls? one or more of those permanents$/.test(s)) return { what: 'count', count: 'oppsCtlLast', t22: true };   // T326: Sudden Salvation (what the step before put onto the battlefield)
  if (/^(?:for each |the number of )?opponents? who (?:has|have) more cards in (?:their|his or her) hands? than you$/.test(s)) return { what: 'count', count: 'oppsMoreHand', t22: true };   // T326: Consuming Tide
  // T222: a cost reduction's amount about the spell being cast (Game#spellCost ctx.spell): "for each card type they share with cards
  // exiled with this creature" (Cemetery Prowler: the source's exiledWith cards)
  if (/^for each card type (?:they share|it shares) with cards exiled with (?:this creature|~)$/.test(s)) return { what: 'spellShare', t22: true };
  // T222: "the greatest mana value among cards exiled this way" (The Kenriths' Royal Funeral: the exile before it, ctx.exiled), "for
  // each card exiled with <this permanent's name>" (its cost reduction: the source's exiledWith cards, in every exile)
  if ((m = /^the (greatest|total) (mana value|power|toughness) among cards exiled this way$/.exec(s))) return { what: 'among', agg: m[1], stat: STAT[m[2]], among: 'exiledThisWay', t22: true };
  // c5 (Heretic's Punishment): "the greatest mana value among the milled cards": the mill before it (effects.js ctx.milled)
  if ((m = /^(?:the )?(greatest|total) (mana value|power|toughness) among (?:the milled cards|cards milled this way)$/.exec(s))) return { what: 'among', agg: m[1], stat: STAT[m[2]], among: 'milledThisWay', t22: true };
  // T326 day C (Creeping Inn): "where X is the number of creature cards exiled with this creature": of one card type only
  { const ek = /^(?:for each|the number of) (creature|artifact|land|instant|sorcery|enchantment) cards? exiled with (?:~|this [a-z]+)$/.exec(s); if (ek) return { what: 'exiledWithSrc', kind: ek[1], t22: true }; }
  if (/^the mana value of the card exiled with this permanent$/.test(s)) return { what: 'exiledWithSrc', mv: true, t22: true };   // c5c34c (Living Lore: read/set_pt.js)
  if (/^for each card exiled with (?:~|this [a-z]+|[a-z][a-z' ,-]+)$/.test(s) && !/\bexiled with (?:it|them|that [a-z]+|those [a-z]+)$/.test(s)) return { what: 'exiledWithSrc', t22: true };
  // T212: "your speed" (702.179: Game#speed, 0 with no speed)
  if (/^your speed$/.test(s)) return { what: 'speed', t22: true };
  if (/^the amount of unspent mana you have$/.test(s)) return { what: 'unspent', t22: true };
  if (/^(?:for )?each unspent mana you have$/.test(s)) return { what: 'unspent', t22: true };   // c5c34c (Omnath, Locus of the Void: "+1/+1 for each unspent mana you have")   // T326 batch 11 (Glissa Sunseeker): the mana in your pool (filter.js)
  // T326: "their total power" after "whenever one or more <creatures> you control attack" (Vulpine Harvester): the attacking creatures
  // the trigger's subject names, their powers summed as it resolves (filter.js; no attack trigger subject: null, unread in play)
  if (/^their total power$/.test(s)) return { what: 'atkSubjPower', t22: true };
  // trip3 (Song of Inspiration: "Choose up to two target permanent cards in your graveyard. … You gain life equal to their total mana
  // value."): the cards the ability targeted (ctx.picked), as they are now; none targeted: filter.js gives null (a gap)
  if (/^their total mana value$/.test(s)) return { what: 'aimedMv', t22: true };
  // T212: "the number of attacking Zombies" (Varina: "whenever you attack with one or more Zombies"): the attacking creatures of that
  // subtype, any player's (only the attacking player's creatures attack in a combat)
  if ((m = /^the number of attacking ([a-z]+?)s?$/.exec(s)) && !/^(?:creature|permanent|token|card)$/.test(m[1])) return { what: 'count', count: 'attackingSub', sub: m[1] === 'zombie' ? 'zombie' : m[1], t22: true };
  if (/^(?:up to )?that (?:many|much)(?: [a-z+/ -]+)?$|^that damage$|^the (?:damage|life) (?:dealt|lost|gained|prevented) this way$|^for each 1 life lost this way$|^(?:the )?damage dealt this way$/.test(s)) return { what: 'carry' };
  // T6: "where X is the amount of damage those creatures dealt to that player" (Quartzwood Crasher: "whenever one or more creatures
  // you control with trample deal combat damage to a player"): the event's own amount (damage-events.js: those creatures' sum, per player)
  if (/^the amount of damage (?:those creatures|this creature|it) dealt to that player$/.test(s)) return { what: 'carry' };   // (T198: Venerable Warsinger, the combat-damage event's amount)
  if (/^the greatest power among creature cards exiled this way$/.test(s)) return { what: 'wayAmt', k: 'exiledMaxPow' };   // T198 (filter.js)
  if (/^for each card of the chosen colou?r exiled this way$/.test(s)) return { what: 'wayAmt', k: 'exiledChosen' };
  if (/^the total mana value of permanents destroyed this way$/.test(s)) return { what: 'wayAmt', k: 'destroyedMv' };
  if (/^the number of players who controlled a permanent destroyed this way$/.test(s)) return { what: 'wayAmt', k: 'destroyedCtls' };   // twin (Shai-Hulud)
  if (/^for each (?:spell and ability|spell) countered this way$/.test(s)) return { what: 'wayAmt', k: 'counteredN' };   // (c5 Swift Silence: "for each spell countered this way")
  // T255: "for each creature it devoured" (702.82b: the permanents sacrificed for its devour; Game#_entered obj.devoured, Skullmulcher)
  if ((m = /^for each (creature|artifact|permanent)s? (?:it|this creature|~) devoured$/.exec(s))) return { what: 'count', count: 'devoured', kind: m[1] };
  if (/^the amount of \{s\} spent to cast this spell$/.test(s)) return { what: 'count', count: 'snowSpent', t26: true };   // T198: Blood on the Snow (Game: obj.spentSnow)
  // T6: what an earlier step or the event took, as it last existed (608.2h): 'the power of the creature that died' (Death's
  // Presence: the dies event's creature), 'the power of the creature exiled this way' (Astarion's Thirst: the exile before it),
  // 'that enchantment's / artifact's mana value' (Aura Mutation, Artifact Mutation: the permanent the destroy before it took)
  if ((m = /^the (power|toughness|mana value) of the (?:creature|permanent) that died$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'died', lki: true };
  if ((m = /^the (power|toughness|mana value) of the (?:(?:creature|card|permanent) exiled this way|card you exiled)$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'exiledWay', lki: true };   // (e3e415 Flesh // Blood: "the power of the card you exiled", the exile before it)
  // T326: 'the power of that card or creature' (Dragon's Fire): the card revealed or the creature chosen as the spell was cast (beheld)
  if ((m = /^the (power|toughness|mana value) of that card or creature$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'beheld', lki: true };
  if ((m = /^(?:that|the) (enchantment|artifact|land|planeswalker)'s (power|toughness|mana value)$/.exec(s))) return { what: 'stat', stat: STAT[m[2]], of: 'thatPerm', lki: true };   // (T326 "the artifact's mana value": Viashino Heretic)
  // T6: 'the power of the creature they exiled' (Olórin's Searing Light: "each opponent exiles a creature …", then damage to each
  // opponent): per player, the one the exile before it took from that player (its last known controller)
  if ((m = /^the (power|toughness|mana value) of the creature they exiled$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'theyExiled', lki: true, perPlayer: true };
  // T6: '<name>'s loyalty' (Nissa, Ascended Animist: the loyalty counters on the planeswalker itself, last known)
  if ((m = /^([a-z0-9][a-z0-9 ,.-]*)'s loyalty$/.exec(s)) && !/^(?:each|target|another|an?|the|that|those|this|its|their|your)\b/.test(m[1])) return { what: 'count', count: 'counters', of: 'self', kind: 'loyalty', lki: true, named: true };
  // T6: 'the greatest number of artifacts an opponent controls' (Cavern-Hoard Dragon): the most any one opponent controls
  if ((m = /^the greatest number of ([a-z -]+?) an opponent controls$/.exec(s))) return { what: 'count', count: 'oppMax', noun: m[1] };
  // T6: 'the total mana value of other spells you've cast this turn' (Call Forth the Tempest): the turn's cast log (Game#cast castLog mv)
  if ((m = /^the total mana value of (other )?spells you'?ve cast this turn$/.exec(s))) return { what: 'castMv', other: !!m[1] };
  // T326: "the greatest mana value among instant and sorcery spells you've cast this turn" (Rootha, Mastering the Moment): the turn's
  // cast log, the largest of those kinds (0 with none)
  if ((m = /^the greatest mana value among (?:(instant and sorcery|instant|sorcery|creature|artifact|enchantment) )?spells you'?ve cast this turn$/.exec(s))) return { what: 'castMaxMv', types: m[1] ? m[1].split(' and ') : null };
  // T6: '2ˣ' (Mathemagics): two to the power of X as paid
  if (/^2(?:ˣ|\^x)$/.test(s)) return { what: 'pow2' };
  // T326: "for each suspended card you own and each other permanent you control with a time counter on it" (Rose Tyler): your
  // suspended cards in exile (702.62b, Game#suspendedNow) and your other permanents with a time counter (filter.js ownAmount)
  if (/^(?:for each )?suspended cards? you own and each (other )?permanent you control with a time counter on it$/.test(s)) return { what: 'suspTime', other: /\beach other permanent\b/.test(s) };
  // T99: 'the greatest mana value among cards in exile' (Ulamog, the Defiler): every player's exile, the largest (0 with none)
  if (/^the greatest mana value among cards in exile$/.test(s)) return { what: 'exileMaxMv' };
  // T326: "the greatest mana value among Equipment attached to it" (Tetsuo, Imperial Champion): the source's Equipment, the largest (0 with none)
  if (/^(?:equal to )?the greatest mana value among equipment attached to (?:it|~|this creature)$/.test(s)) return { what: 'equipMaxMv' };
  // c5 (Minion of the Wastes): 'the life paid as it entered': its "As this creature enters, pay any amount of life" (read/lose_life.js
  // any_amount entering; effects.js keeps it on the permanent, enterLifePaid); 0 anywhere but the battlefield
  if (/^the life paid as it entered$/.test(s)) return { what: 'enterLife' };
  // T194: 'the greatest mana value of a commander you / they own on the battlefield or in the command zone' (Visions of Dominance,
  // Imposing Grandeur): that player's commanders now in either zone, the largest (0 with none); 'they' is the player the effect
  // is about (ctx.tpNow: effects.js drawCount sets it per seat for perPlayer amounts)
  // c5c34c (Stinging Study): "the mana value of a commander you own on the battlefield or in the command zone": one commander,
  // the player's pick (with partners: the greatest, the most cards)
  if (/^the mana value of a commander you own on the battlefield or in the command zone$/.test(s)) return { what: 'cmdMv', whose: 'you' };
  if ((m = /^the greatest mana value of a commander (you|they) own on the battlefield or in the command zone$/.exec(s))) return Object.assign({ what: 'cmdMv', whose: m[1] === 'you' ? 'you' : 'player' }, m[1] === 'they' ? { perPlayer: true } : {});
  // T6: 'the number of creatures attacking them' (Within Range): the creatures attacking the player the effect is about (ctx.tpNow)
  if (/^the number of creatures attacking them$/.test(s)) return { what: 'count', count: 'attackingThem', perPlayer: true, t6: true };
  // T21: 'the number of cards in your library' (Enter the Infinite); 'the number of creatures attacking you' (Arachnogenesis: any
  // opponent's creatures attacking the controller, not its planeswalkers); 'the highest life total among all players' (Sorin, Grim
  // Nemesis; Arbiter of Knollridge: every living player's, you included); 'the greatest power among attacking creatures'
  // (T27: Ghalta and Mavren's "other attacking creatures" is other than Ghalta, as its second mode's "each other attacking creature": T22's reading)
  if (/^the number of cards in your library$/.test(s)) return { what: 'count', count: 'libSize', whose: 'you' };
  if (/^the number of creatures attacking you$/.test(s)) return { what: 'count', count: 'attackingYou' };
  // T220: "where X is the amount of damage dealt to it this turn" (Tangled Colony, as it dies): the damage the object was dealt this
  // turn (Game#noteDealt dmgAmt), its own record, kept after it left the battlefield
  if (/^the amount of damage dealt to (?:it|this creature|~) this turn$/.test(s)) return { what: 'dmgTurn' };
  // T220: "Roll three six-sided dice. For each different result, create …" (Circuits Act): the distinct values among the dice the
  // ability just rolled (effects.js runList rolls them from the words, ctx.dice)
  if (/^for each different result$/.test(s)) return { what: 'diceDistinct' };
  if (/^the highest life total among all players$/.test(s)) return { what: 'lifeMax' };
  // T326: "put a number of +1/+1 counters on it equal to the number of colors it is" (Jared Carthalion): each target's own colors
  // (filter.quantity ctx.obj; effects.js put_counter counts it per target, read/put_counter.js perObj)
  if (/^the number of colors it is$/.test(s)) return { what: 'colorsIt' };
  // T326 (Bell Borca, Spectral Sergeant): "Note the mana value of each card as it's put into exile. …power is equal to the greatest number
  // noted for it this turn": the highest mana value of a card put into exile this turn while it was on the battlefield (Game#noteExiled)
  // T326 (Centaur of Attention): "the greatest number of stored results on it of the same value" (o.storedDice)
  if (/^(?:the )?greatest number of stored results on (?:it|~|this creature) of the same value$/.test(s)) return { what: 'storedMode' };
  if (/^(?:the )?greatest number noted for (?:it|~|this creature) this turn$/.test(s)) return { what: 'notedMax' };
  // T326: "create a Mutagen token for each creature dealt damage this way" (Shellshock): the creatures this ability's damage was
  // dealt to (effects.js ctx.dealtTo), each once, also those that died of it
  if (/^for each creature dealt damage this way$/.test(s)) return { what: 'dealtWay', noun: 'creature' };
  // T326: "the greatest amount of damage dealt by a source to a permanent or player this turn" (Impact Resonance): the largest one
  // record of damage this turn (Game#damage records: Table maxDmg)
  if (/^the greatest amount of damage dealt by a source to a permanent or player this turn$/.test(s)) return { what: 'maxDmgTurn' };
  // e3e415 (Starfleet Communicator): "the number of other creatures you control with a Communicator attached to them": a subtype of the
  // permanents attached to them (filter.js ownAmount; "other": not the creature whose ability it is)
  if (/^(?:for each|the number of) modified creatures? you controlled as you cast this spell$/.test(s)) return { what: 'castModN' };   // e3e415 (Lethal Exploit: Game#cast obj.castModN)
  { const am = /^the number of other creatures you control with an? ([a-z]+) attached to them$/.exec(s); if (am) return { what: 'attachedSubN', sub: am[1] }; }
  if (/^the highest life total among (?:your )?opponents$/.test(s)) return { what: 'lifeMax', opp: true };   // T216: Malignus (living opponents only)
  // ("other attacking creatures": T22's reading below, other than the source)
  if ((m = /^the (greatest|highest|least|lowest|total) (power|toughness) among ()attacking creatures$/.exec(s))) return { what: 'among', agg: /greatest|highest/.test(m[1]) ? 'greatest' : /least|lowest/.test(m[1]) ? 'least' : 'total', stat: STAT[m[2]], among: 'attacking creatures', attacking: true };
  // T6: 'for each card drawn this way' (Struggle for Project Purity, Ancient Excavation): the cards the draw before it drew (ctx.drawnWay)
  if (/^(?:for )?each cards? drawn this way$/.test(s) || /^the number of cards drawn this way$/.test(s)) return { what: 'count', count: 'step', step: 'drawn' };   // (b51 Rise of the Deathbringer: "the number of cards drawn this way")
  if (/^(?:equal to )?the number of cards (?:they|that player|you) drew this way$/.test(s)) return { what: 'count', count: 'step', step: 'drawn' };   // t326 (Malignant Growth)
  // e2 (Coveted Falcon): "for each one they gained control of this way": the permanents the give before it handed over (ctx.givenWay)
  if (/^(?:for )?each counters? put on a creature this way$/.test(s) || /^counters put on a creature this way$/.test(s)) return { what: 'count', count: 'step', step: 'kw_put' };   // b63 (Kathril, Aspect Warper: effects.js branch kw_repeat ctx.kwPutWay)
  if (/^(?:for )?each one they gained control of this way$/.test(s)) return { what: 'count', count: 'step', step: 'given' };   // (T326: "each card drawn this way", Messenger Jays' discard)
  // T26: 'the number of cards in your library' (Enter the Infinite, Thassa's Oracle): counted as the effect resolves
  if (/^the number of cards in your library$/.test(s)) return { what: 'count', count: 'libYou', t26: true };
  if (/^the number of unlocked doors among rooms you control$/.test(s)) return { what: 'count', count: 'unlockedDoors', t26: true };   // T326 (Smoky Lounge // Misty Salon: filter.js, 709.5)
  // T26: 'for each {S} spent to cast this spell' (Search for Glory, Tundra Fumarole): the mana from snow sources spent on it
  // (Game#cast obj.spentSnow, one entry per unit)
  if (/^for each \{s\} spent to cast this spell$/.test(s)) return { what: 'count', count: 'snowSpent', t26: true };
  // e2 (Marut): "create a Treasure token for each mana from a Treasure spent to cast it": its own payment's Treasure mana
  // (Game#cast obj.treasureMana; filter.js treasureSpent)
  if (/^the amount of mana that player lost this way$/.test(s)) return { what: 'count', count: 'manaLostWay', t26: true };   // e3 (Pygmy Hippo): effects.js tap 'drain_lands' ctx.manaLostWay
  // e3 (Balduvian Fallen): "for each {B} or {R} spent this way" (its cumulative upkeep payment, cards.js obj.cuSpent): a unit that
  // could be either colour counts (the payer picks)
  { const m = /^for each \{([wubrg])\} or \{([wubrg])\} spent this way$/.exec(s); if (m) return { what: 'count', count: 'cuSpentOf', colours: (m[1] + m[2]).toUpperCase(), t26: true }; }
  // c5 (Bladecoil Serpent): "for each {U}{U} spent to cast it": half the mana of that colour its own payment spent, rounded down (Game obj.spentAs)
  { const m = /^for each \{([wubrg])\}\{\1\} spent to cast (?:it|this creature|this spell)$/.exec(s); if (m) return { what: 'count', count: 'pairSpent', colour: m[1].toUpperCase(), t26: true }; }
  if (/^(?:for each )?mana from a treasure (?:that was )?spent to cast (?:it|this creature|this spell)$/.test(s))   // (t326 Spoils of the Hunt: "that was spent")
    return { what: 'count', count: 'treasureSpent', t26: true };
  // T201: "the number of opponents / players who control [at least two] more lands / creatures than you" (Priest of the Blessed
  // Graf, Heidegger, Oreskos Explorer, Surveyor's Scope): the living players whose count of that kind is at least yours plus N
  // (before this the words were counted as permanents and gave a wrong number silently)
  if ((m = /^(?:for each|the number of) (players?|opponents?) who controls? (?:at least (one|two|three|four|\d+) )?more (lands|creatures|artifacts) than you$/.exec(s))) return { what: 'count', count: 'moreThanYou', by: m[2] ? num(m[2]) : 1, noun: m[3].replace(/s$/, ''), t22: true };
  // T201: "the number of players / opponents being attacked" (Pack Attack, Commander Liara Portyr): the players attacked in this
  // combat (a planeswalker or battle attacked is not its player; before this "players" was null and "opponents" every opponent)
  if (/^(?:the number of|for each) (?:players|opponents) being attacked$|^each (?:player|opponent) being attacked$/.test(s)) return { what: 'count', count: 'beingAttacked', t22: true };   // (T326: "a card for each player being attacked", Amber Gristle O'Maul)
  // T22: 'the number of creatures attacking you' (Arachnogenesis): every creature whose controller attacks this player with it
  if (/^the number of creatures attacking you$/.test(s)) return { what: 'count', count: 'attackingYou', t22: true };
  // T25: "the number of differently named lands you control" (All-Fates Scroll; K5's strange new worlds): the distinct names among
  // your lands (filter.js quantity, the data's of.text 'differently named lands you control')
  if (/^(?:the number of |for each )?differently named lands you control$/.test(s)) return { what: 'count', count: 'namedLands', whose: 'you', t25: true };
  if (/^(?:the number of |for each )?differently named tokens you control$/.test(s)) return { what: 'count', count: 'namedTokens', whose: 'you' };
  if ((m = /^(?:the number of |for each )?differently named (artifact|creature|enchantment) tokens you control$/.exec(s))) return { what: 'count', count: 'namedTokens', whose: 'you', kind: m[1] };   // c5c34c (Sandsteppe War Riders: filter.js)   // c5c34c (Neriv, Crackling Vanguard: filter.js quantity)
  // T22: 'the number of counters it had on it' (Felisa: "whenever a nontoken creature you control dies"): the dies event's
  // creature as it last existed (608.2h; Game#move lastCounters), every kind
  // (T181: "if it had one or more counters on it, you may put that number of +1/+1 counters on target creature", Yuna, Grand
  // Summoner: the data's formula names the counters put, "that number" is the number it had, every kind)
  if (/^the number of counters it had on it$/.test(s) || /^that number of \+1\/\+1 counters$/.test(s)) return { what: 'count', count: 'diedCounters', t22: true };
  // T22: 'the amount of excess damage dealt to that creature this way' (Hell to Pay): what the damage before it dealt beyond
  // lethal (120.4a; effects.js ctx.excessDealt)
  if (/^(?:the amount of )?(?:the )?excess damage dealt (?:to (?:that|the) creature )?this way$/.test(s)) return { what: 'count', count: 'excessWay', t22: true };
  // T22: 'for each card put into your graveyard this way' (Dihada: "put … into your hand and the rest into your graveyard"):
  // the cards the step before it put there (ctx.toGyWay)
  if (/^for each card put into your graveyard this way$/.test(s)) return { what: 'count', count: 'toGyWay', t22: true };
  if (/^for each card put into a graveyard this way$/.test(s)) return { what: 'count', count: 'toGyWay', t22: true };
  // t326 (Volcanic Eruption): "the number of Mountains put into a graveyard this way": what the destroy before it put there, of that kind (filter.js gyWayKind)
  { const gk = /^(?:the number of|for each) (plains|islands?|swamps?|mountains?|forests?|lands?|creatures?|artifacts?|enchantments?|permanents?) put into (?:a|your|their) graveyard this way$/.exec(s); if (gk) return { what: 'count', count: 'gyWayKind', t22: true, kind: gk[1].replace(/s$/, '').replace(/^plain$/, 'plains') }; }   // T326 (Pinnacle Starcage: the cards exiled with it, effects.js mill 'exiled')
  if (/^for each card type among those cards$/.test(s)) return { what: 'count', count: 'batchTypes', t22: true };
  // e2 (Amzu, Swarm's Hunger): 'the greatest mana value among those cards' in a 'whenever one or more cards leave your graveyard'
  // trigger: the cards of that batch (Game#move _glBatch); anywhere else unread (the post-pass below)
  if (/^(?:equal to )?the greatest mana value among those cards$/.test(s)) return { what: 'gyLeftMaxMv', t22: true };   // T222: a 'one or more cards put into your graveyard from your library' trigger's batch (Polluted Cistern: Game#move _gyBatch)
  if (/^any number of (?:them|those cards)$/.test(s)) return { what: 'count', count: 'lookedLeft', t22: true };   // T222: "you may put any number of them into your hand" (Search for Blex): up to all the cards looked at still in the library (drawToHand: the chooser may take fewer)
  if (/^for each card you put into your hand this way$/.test(s)) return { what: 'count', count: 'toHandWay', t22: true };   // T222: the put into your hand before it (effects.js drawToHand ctx.toHandWay; Search for Blex)
  if (/^for each card returned to your hand this way$/.test(s)) return { what: 'count', count: 'handWay', t22: true };
  // T326 (Wanderwine Farewell: "… for each permanent returned to its owner's hand this way"): the permanents the bounce before it
  // moved from the battlefield to a hand, anyone's (effects.js bounce ctx.bouncedWay; a token counts, it went there before it ceased to exist)
  if (/^for each (?:nonland )?permanent returned to (?:its owner's|their owners') hands? this way$/.test(s)) return { what: 'count', count: 'bouncedWay', t22: true };   // T203: the bounce before it (ctx.handWay; Paradoxical Outcome)
  if (/^for each creatures? returned to (?:your )?hand this way$/.test(s)) return { what: 'count', count: 'bouncedWay', t22: true };   // T326 (The Eagles Are Coming!: the bounce before it, its delayed token trigger)
  if (/^for each card manifested this way$/.test(s)) return { what: 'count', count: 'manifestedWay', t22: true };   // T180: the manifest before it (ctx.manifestedWay; Kozilek, the Broken Reality)
  // T22: 'the greatest power among creature cards put into your graveyard this way' (Discerning Taste): the cards the step
  // before really put there (effects.js toGraveyards ctx.milled), as they are in the graveyard
  // T184: "the total mana value of those cards" after a mill (Combustible Gearhulk): the cards the mill took (ctx.milled, as
  // they last existed, 608.2h); with no mill before it filter.js gives null (a gap)
  // T222: 'the total mana value of those exiled cards' (Ensnared by the Mara: "exiles the top four cards of their library and … deals
  // damage equal to the total mana value of those exiled cards"): the cards the exile before it moved (ctx.last), as they are now
  if (/^the total mana value of those exiled cards$/.test(s)) return { what: 'among', agg: 'total', stat: 'mv', among: 'lastThose', exiled: true, t22: true };
  if (/^the total mana value of those cards$/.test(s)) return { what: 'among', agg: 'total', stat: 'mv', among: 'milledThose', t22: true };
  // T326 (Naya Soulbeast): 'the total mana value of all cards revealed this way': its cast trigger's reveal (ctx.revealedWay, or
  // the one its spell kept: Game object castRevealedWay, as it enters)
  // T326 (Darigaaz, the Igniter): "the number of cards of that color revealed this way": the cards the reveal before it showed (ctx.revealedWay) of the colour chosen before it (ctx.chosenColor; filter.js ownAmount)
  if (/^the number of cards of (?:that|the chosen) colou?r revealed this way$/.test(s)) return { what: 'revealedColour', words: s, t22: true };
  // trip3 (Thought Hemorrhage): the revealed cards with the name chosen before it (ctx.chosenName; filter.js ownAmount)
  if (/^(?:for each card|the number of cards) with (?:that|the chosen) name revealed this way$/.test(s)) return { what: 'revealedName', words: s, t22: true };
  if (/^the total mana value of all cards revealed this way$/.test(s)) return { what: 'among', agg: 'total', stat: 'mv', among: 'revealedWay', t22: true };
  if (/^the greatest mana value among (?:the )?cards revealed this way$/.test(s)) return { what: 'among', agg: 'greatest', stat: 'mv', among: 'revealedWay', t22: true };   // c5c34c (Alexander, Ship's Fool): the largest of them (filter.js)
  if ((m = /^the (greatest|total) (power|toughness|mana value) among (creature )?cards put into your graveyard this way$/.exec(s))) return { what: 'among', agg: m[1], stat: STAT[m[2]], among: 'gyWay', creature: !!m[3], t22: true };
  // T22: 'the mana value of that spell' (Ovika: "whenever you cast a noncreature spell"): the cast event's spell
  if ((m = /^the (mana value|power|toughness) of that spell$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'castSpell', t22: true };
  // T22: 'the greatest power among other attacking creatures' (Ghalta and Mavren): every attacking creature but the source
  if ((m = /^the (greatest|highest|total) (power|toughness) among (other )?attacking creatures$/.exec(s))) return { what: 'among', agg: m[1] === 'total' ? 'total' : 'greatest', stat: STAT[m[2]], among: 'attacking', other: !!m[3], t22: true };
  if ((m = /^(.+?) (power|toughness|mana value)$/.exec(s)) && whoOf(m[1].trim())) { const of = whoOf(m[1].trim()); return { what: 'stat', stat: STAT[m[2]], of, lki: of !== 'target' }; }
  // "Elenda's power": the card's own name (no article, not a player, not a group)
  if ((m = /^([a-z0-9][a-z0-9 ,.-]*)'s (power|toughness)$/.exec(s)) && !/^(?:each|target|another|an?|the|that|those|this|defending|attacking|equipped|enchanted|its|their|your|his|her)\b/.test(m[1])) return { what: 'stat', stat: STAT[m[2]], of: 'self', named: true, lki: true };
  if ((m = /^the (power|toughness|mana value) of (.+)$/.exec(s))) { const w = m[2].replace(/^the /, ''); const of = /^discarded card$/.test(w) ? 'discarded' : /^target (?:creature|artifact or creature|creature or artifact)\b/.test(w) ? 'target' : /^(?:sacrificed|exiled|that) /.test(w) ? 'that' : null; if (of) return { what: 'stat', stat: STAT[m[1]], of, lki: of !== 'target' }; }
  // T303 (Inscription of Abundance: "Target player gains X life, where X is the greatest power among creatures they control"): the
  // player the effect is about (perPlayer: effects.js lifeAmount gives ctx.tpNow per seat; filter.js counts that player's)
  if ((m = /^the (greatest|highest|least|lowest|total) (power|toughness|mana value) among ((?:other )?[a-z ,\/-]+?) (?:they control|that player controls)$/.exec(s))) return { what: 'among', agg: /greatest|highest/.test(m[1]) ? 'greatest' : /least|lowest/.test(m[1]) ? 'least' : 'total', stat: STAT[m[2]], among: m[3] + ' you control', tpAmong: true, perPlayer: true, t22: true };
  // t326 (Lukka, Bound to Ruin): "… among creatures you control as you activate this ability": counted as it resolves (the same
  // unless the board changes in response; no activation-time snapshot yet)
  if (/^the (?:greatest|highest) (?:power|toughness) among creatures you control as you activate this ability$/.test(s)) s = s.replace(/ as you activate this ability$/, '');
  if ((m = /^the (greatest|highest|least|lowest|total) (power|toughness|mana value) (?:among|of) (.+)$/.exec(s))) return { what: 'among', agg: /greatest|highest/.test(m[1]) ? 'greatest' : /least|lowest/.test(m[1]) ? 'least' : 'total', stat: STAT[m[2]], among: m[3].replace(/^the (?=creatures? sacrificed this way$)/, '').replace(/^creatures you control as you cast this spell$/, 'creatures you controlled as you cast this spell') };   // (T326: "… you control as you cast this spell", Monstrous Onslaught: the T101 snapshot)   // (T304: "the total power of the creatures sacrificed this way", Reign of the Pit)
  if ((m = /^(your|their|that player'?s) life(?: total)?$/.exec(s))) return { what: 'life', whose: m[1] === 'your' ? 'you' : 'player' };
  if ((m = /^(?:for each|each|the number of) (?:([a-z+/0-9-]+) )?counters? removed this way$/.exec(s))) return { what: 'carry', step: 'counters_removed', kind: m[1] || null };
  // trip3 (Comet, Stellar Pup): "the number of loyalty counters on him": a planeswalker's own (the card names itself so)
  if (/^(?:equal to )?the number of loyalty counters on (?:him|her)$/.test(s)) return { what: 'count', count: 'counters', of: 'self', kind: 'loyalty', lki: true };
  if ((m = /^(?:for each|the number of|(?:the )?amount of|all|all the) (?:([a-z+/0-9-]+) )?counters? on (it|this [a-z]+|~)$/.exec(s)) || (m = /^()([a-z+/0-9-]+) counters? on (this [a-z]+|~)$/.exec(s))) { const k = m[2] && m[1] === '' ? m[2] : m[1]; return { what: 'count', count: 'counters', of: 'self', kind: k && k !== 'counter' ? k : null, lki: true }; }
  if (/^(?:(?:x, where x is )?the number of |for each )?creatures? in your party$|^in your party$/.test(s)) return { what: 'count', count: 'party', whose: 'you' };   // P35b: 700.8 (Cleric, Rogue, Warrior, Wizard: one each)
  if (/^(?:for each|the number of) (?:creatures?|permanents?) that phased out this way$/.test(s)) return { what: 'count', count: 'step', step: 'phased' };   // e2 (Out of Time): effects.js phase_out ctx.phasedWay
  { const dw = /^for each (creature|permanent|artifact|land|enchantment|planeswalker|nonland permanent) (destroyed|exiled|sacrificed) this way$/.exec(s); if (dw) return { what: 'count', count: 'step', step: 'removed', noun: dw[1], verb: dw[2] }; }
  { const dw = /^(?:for each (creature|permanent|artifact|nonland permanent)|the number of (creature|permanent|artifact|nonland permanent)s) that died this way$/.exec(s); if (dw && dw[2]) return { what: 'count', count: 'step', step: 'removed', noun: dw[2], verb: 'died' }; }   // e3e415 (Hellfire: "X plus 3 …, where X is the number of creatures that died this way")
  { const dw = /^for each (creature|permanent|artifact|nonland permanent) that died this way$/.exec(s); if (dw) return { what: 'count', count: 'step', step: 'removed', noun: dw[1], verb: 'died' }; }   // e3 (Reign of Terror): the destroyed ones now in a graveyard (filter.js)   // P35b: what the step before it removed (ctx.removedAll)
  // P35e: what the step before it did, by its own record: discarded (ctx.discarded), tapped (ctx.tappedWay) (revealed / exiled /
  // milled this way stay unread: a reveal from the hand records nothing yet); noun: the cards / creatures of that kind (read/discard.js cardKind)
  { const sw = /^(?:\d+ (?:life |damage )?)?(?:for each|the number of) ([a-z -]+?) (discarded|tapped|revealed|exiled) this way$/.exec(s);   // P35f: revealed (ctx.revealedWay), exiled (ctx.exiled)
    if (sw && STEP_NOUN(sw[1], sw[2]) !== null) return { what: 'count', count: 'step', step: sw[2], noun: sw[1], kindF: STEP_NOUN(sw[1], sw[2]) }; }
  if (/^(?:for each|the number of) spells? you'?ve cast this turn$/.test(s)) return { what: 'count', count: 'spells', whose: 'you', when: 'this turn' };
  // T326 day D (Namor the Sub-Mariner: "create that many …" filed as "number of blue mana symbols in its mana cost"): the mana
  // symbols of that colour in the triggering spell's mana cost (hybrid and Phyrexian symbols of that colour count, 107.4)
  // T326 day D (Sengir, the Dark Baron): "that player's life total as the turn began": the player who lost the game (the player_lost
  // event's player), their life as this turn began (Table#_beginTurn lifeTurnStart)
  if (/^that player'?s life total as the turn began$/.test(s)) return { what: 'lostLifeStart' };
  if (/^the life paid as (?:this (?:artifact|creature|permanent)|~) entered$/.test(s)) return { what: 'enterLifePaid' };   // T326 (Phyrexian Processor: the source's obj.enterLifePaid)
  // c5c34c (Light from Within, chroma: "Each creature you control gets +1/+1 for each white mana symbol in its mana cost"): each creature's own
  // cost (filter.js quantity 'objPips': ctx.obj, the creature a static counts for)
  { const pm = /^for each (white|blue|black|red|green) mana symbol in its mana cost$/.exec(s); if (pm) return { what: 'objPips', col: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[pm[1]] }; }
  { const pm = /^(?:the )?number of (white|blue|black|red|green) mana symbols in (?:its|that spell'?s) mana cost$/.exec(s); if (pm) return { what: 'evtPips', col: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[pm[1]] }; }
  // e3e415 (chroma: Fiery Bombardment "the number of red mana symbols in the sacrificed creature's mana cost"; Phosphorescent Feast "for
  // each green mana symbol in those cards' mana costs", the cards the reveal before it showed): filter.js sacPips / wayPips
  if (s === 'the chosen number') return { what: 'chosenNum' };   // e3e415 (Liquid Fire: the number chosen as it was cast, obj.chosenNumber)
  { const mx = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten) minus x$/.exec(s); if (mx) return { what: 'minusX', n: /^\d+$/.test(mx[1]) ? +mx[1] : ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'].indexOf(mx[1]) + 1 }; }   // (D4f Slumbering Trudge: "three minus X")   // e3e415 (Liquid Fire: "5 minus X", never below 0; filter.js)
  { const pm = /^(?:equal to )?(?:the )?number of (white|blue|black|red|green) mana symbols in the sacrificed (?:creature|permanent|artifact)'s mana cost$/.exec(s); if (pm) return { what: 'sacPips', col: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[pm[1]] }; }
  { const pm = /^for each (white|blue|black|red|green) mana symbol in those cards' mana costs$/.exec(s); if (pm) return { what: 'wayPips', col: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[pm[1]] }; }
  // T69: "for each strength vote", "the number of profit votes", "each death vote" (701.38: the votes of the ability's own vote,
  // effects.js runVote ctx.votes; read/vote.js)
  if ((m = /^(?:for each|each|the number of) ([a-z][a-z' -]*?) votes?$/.exec(s)) && !/\b(?:an?|the|that|those|this)\b/.test(m[1])) return { what: 'votes', opt: m[1] };
  // T326 day B (Tablet of the Guilds): "1 life for each of the chosen colors it is": how many of the source's two chosen colors
  // (obj.chosenColors) the cast spell (the trigger's event object) is (filter.js quantity)
  // (T326, Seal of the Guildpact: "costs {1} less to cast for each of the chosen colors it is": the spell being cast, Game#spellCost ctx.spell)
  if (/^(?:1 life |\{1\} less (?:to cast )?)?for each of the chosen colou?rs it is$/.test(s)) return { what: 'chosenColoursOf' };
  { const t = turnTally(s); if (t) return t; }   // P35d: '<x> this turn' (the turn's own record, Game#lostThisTurn / drawnThisTurn / turnLog)
  if ((m = /^(?:\d+ (?:life |damage )?)?(?:for each|the number of|the amount of) (.+)$/.exec(s))) {
    const w = m[1];
    const count = /\bcounters?\b/.test(w) && !/\bcounters? you have$/.test(w) ? 'counters'
      : /\b(?:opponents?|players?)\b/.test(w) && !/\b(?:control|controls|graveyard|hand|library)\b/.test(w) ? 'players'
      : /\bcolou?rs?\b/.test(w) ? 'colours' : /\b(?:card )?types?\b/.test(w) && /\bamong\b/.test(w) ? 'types'
      : /\btimes?\b/.test(w) ? 'times' : /\bthis way$/.test(w) ? 'step'
      : /\bcards?\b.*\b(?:hand|graveyards?|library|exile)\b|\bcards? in\b/.test(w) ? 'cards' : 'permanents';
    const zone = /\bhand\b/.test(w) ? 'hand' : /\bgraveyards?\b/.test(w) ? 'graveyard' : /\blibrary\b/.test(w) ? 'library' : /\bexile\b/.test(w) ? 'exile' : count === 'permanents' ? 'battlefield' : null;
    const whose = /\byour opponents?'?|\ban opponent\b|\bopponents? controls?\b/.test(w) ? 'opp' : /\byou control\b|\byour\b|\byou have\b/.test(w) ? 'you' : /\btarget (?:player|opponent)\b|\bthat player\b|\bthey control\b|\btheir\b/.test(w) ? 'player' : 'each';
    return { what: 'count', count, zone, whose, noun: w };
  }
  return { what: 'special' };
}

// Can filter.js quantity work out a variable amount with these words? A stand-in game and context where every list is
// empty and every question answers (filter.js countable's stand-in): an amount quantity has a branch for comes back as a value.
let PROBE = null;
function probe(words) {
  const F = require('../filter');
  if (!PROBE) {
    const arr = []; const any = () => new Proxy(function () {}, {
      get: (t, k) => (k === Symbol.iterator ? arr[Symbol.iterator].bind(arr) : k === Symbol.toPrimitive ? () => 0 : k === 'length' || k === 'size' ? 0 : typeof arr[k] === 'function' ? arr[k].bind(arr) : any()),
      apply: () => any(), has: () => false,
    });
    PROBE = any;
  }
  const n = { kind: 'variable', formula: words };
  Object.defineProperty(n, 'rda', { value: { what: 'probe' }, enumerable: false });   // the older branches only
  try { const v = F.quantity(PROBE(), n, PROBE(), null); return v != null; } catch (_) { return true; }
}

function readOf(n) {
  if (!n || typeof n !== 'object') return null;
  // T326 (Ancient Ooze: "… equal to the total mana value of other creatures you control", filed without its "the"): the same words with it
  if (n.kind === 'variable' && /^total (?:mana value|power|toughness) of /i.test(String(n.formula || '').trim())) return readOf({ kind: 'variable', formula: 'the ' + String(n.formula).trim() });
  // T326 (Adamaro, First to Desire): "the number of cards in the hand of the opponent with the most cards in hand"; (Scourge of the
  // Skyclaves) "20 minus the highest life total among players": counted by filter.js ownAmount over the living players
  if (n.kind === 'variable' && /^the number of cards in the hand of the opponent with the most cards in hand$/i.test(String(n.formula || '').trim())) return { what: 'count', count: 'oppMaxHand', words: n.formula, t22: true };
  // t326 (Roiling Horror): "your life total minus the life total of an opponent with the most life" (filter.js ownAmount lifeMinusMaxOpp)
  if (n.kind === 'variable' && /^your life total minus the life total of an opponent with the most life$/i.test(String(n.formula || '').trim())) return { what: 'count', count: 'lifeMinusMaxOpp', words: n.formula, t22: true };
  { const mm = n.kind === 'variable' && /^(\d+) minus the highest life total among (?:all )?players$/i.exec(String(n.formula || '').trim()); if (mm) return { what: 'count', count: 'minusMaxLife', from: +mm[1], words: n.formula, t22: true }; }
  // T326 (Multani, Maro-Sorcerer): "the total number of cards in all players' hands": every living player's hand (filter.js ownAmount)
  if (n.kind === 'variable' && /^the (?:total )?number of cards in all players'? hands$/i.test(String(n.formula || '').trim())) return { what: 'count', count: 'allHands', words: n.formula, t22: true };
  // c5 (Final Punishment): "loses life equal to the damage already dealt to that player this turn": the damage the player the effect
  // is about (ctx.tpNow, its target) was dealt this turn (filter.js ownAmount tpHurt: Game hurtKey / hurtN)
  if (n.kind === 'variable' && /^(?:equal to )?the damage already dealt to that player this turn$/i.test(String(n.formula || '').trim())) return { what: 'count', count: 'tpHurt', words: n.formula, t22: true };
  // trip3 (Simulacrum): "the damage dealt to you this turn" (filter.js youHurt: Game hurtKey / hurtN, as Final Punishment's)
  if (n.kind === 'variable' && /^(?:equal to )?the damage dealt to you this turn$|^for each 1 damage dealt to you this turn$/i.test(String(n.formula || '').trim())) return { what: 'count', count: 'youHurt', words: n.formula, t22: true };
  // trip3 (Thought Sponge): "the greatest number of cards an opponent has drawn this turn" (filter.js oppMaxDrawn)
  if (n.kind === 'variable' && /^(?:equal to )?the greatest number of cards an opponent has drawn this turn$/i.test(String(n.formula || '').trim())) return { what: 'count', count: 'oppMaxDrawn', words: n.formula, t22: true };
  if (n.kind === 'fixed') return { what: 'fixed', value: n.value == null ? 1 : n.value };
  // tw (Intrude on the Mind): "a +1/+1 counter on it for each card put into your graveyard this way" filed as a count of "cards put
  // into your graveyard this way": what the step before it put there (the other pile; effects.js mill ctx.toGyWay)
  if (n.kind === 'count' && n.of && /^cards put into your graveyard this way$/i.test(String(n.of.text || '').trim())) return { what: 'count', count: 'toGyWay', t22: true };
  // e2 (Marut): "for each mana from a Treasure spent to cast it" filed as a count of those words (filter.js treasureSpent)
  // t326 (Burden of Greed: "for each tapped artifact they control" filed as a count "controlled by the target player"): those words again
  if (n.kind === 'count' && n.of && Array.isArray(n.of.types) && n.of.types.length === 1 && !n.of.zone && /^controlled by the target player$/i.test(String(n.of.text || '').trim())) return read({ kind: 'variable', formula: 'for each ' + (n.of.tapped ? 'tapped ' : '') + String(n.of.types[0]).toLowerCase() + ' they control' });
  if (n.kind === 'count' && n.of && /^mana from a treasure spent to cast (?:it|this creature|this spell)$/i.test(String(n.of.text || '').trim())) return { what: 'count', count: 'treasureSpent', words: n.of.text, t26: true };
  // c5 (Bat Colony): "for each mana from a Cave spent to cast it" filed as a count of those words: its own payment's units from
  // permanents of that subtype (Game#cast obj.manaFromSub; filter.js subSpent)
  { const m = n.kind === 'count' && n.of && /^mana from an? ([a-z]+) spent to cast (?:it|this creature|this spell|this enchantment|this artifact)$/i.exec(String(n.of.text || '').trim());
    if (m && m[1].toLowerCase() !== 'treasure') return { what: 'count', count: 'subSpent', sub: m[1].toLowerCase(), words: n.of.text, t26: true }; }
  if (n.kind === 'destroyed_way') return n.unread ? { what: 'count', count: 'step', unread: 'destroyed this way' } : { what: 'count', count: 'step', words: 'destroyed this way' };
  if (n.kind === 'x' && !n.formula) return { what: 'x', from: 'paid' };
  // T326: "3, or 5 if you've drawn two or more cards this turn" (Galvanize's damage, its "instead" sentence filed as the amount):
  // one number or the other by a condition read/branch.js reads (filter.js quantity asks it as the effect resolves)
  { const om = n.kind === 'variable' && /^(\d+), or (\d+) (if .+)$/i.exec(String(n.formula || '').trim());
    if (om) { let r = null; try { r = require('./branch').read({ text: om[3] }); } catch (_) { r = null; }
      if (r && r.k !== 'text') return { what: 'or_if', a: +om[1], b: +om[2], cond: om[3], words: n.formula }; } }
  // T76: "Add one mana of this artifact's last noted type" (Jeweled Amulet): the data files the mana's TYPE as the amount; the words say one (read/add_mana.js colours 'noted')
  if (n.kind === 'variable' && /^this (?:artifact|permanent)'s last noted type$/i.test(String(n.formula || '').trim())) return { what: 'fixed', value: 1, typeWords: true };
  // e3 (Ice Cauldron): "this artifact's last noted type and amount of mana": the units noted (read/add_mana.js noted_all counts them itself)
  if (n.kind === 'variable' && /^this (?:artifact|permanent)'s last noted type and amount of mana$/i.test(String(n.formula || '').trim())) return { what: 'fixed', value: 1, typeWords: true, notedAll: true };
  // T326 (Drain Power): "you add the mana lost this way" filed as the add's amount: the units are the effect's own (read/add_mana.js
  // 'drain_lands' moves the target player's pool; nothing is counted here)
  if (n.kind === 'variable' && /^the mana lost this way\.?$/i.test(String(n.formula || '').trim())) return { what: 'fixed', value: 0, typeWords: true, drainLost: true };
  // T342: "Double the amount of each type of unspent mana you have" (Doubling Cube) filed as the add's amount: the unspent mana
  // (701.10f: as much again of each type; read/add_mana.js 'double_pool' makes the units, filter.js amount274 counts them)
  if (n.kind === 'variable' && /^double the amount of each type of unspent mana you have\.?$/i.test(String(n.formula || '').trim())) return { what: 't274', k: 'poolUnits', words: n.formula, t274: true };
  // T216: "the number of [creature] cards in the chosen player's graveyard / hand" (Sewer Nemesis): the player its source chose
  // as it entered (obj.chosenPlayer), counted by filter.js quantity
  // T326: the data's count of "the chosen player's hand" (Nyxathid: zone hand, controller opp; the sum of every opponent's
  // hand, unless read so): the one player its source chose
  // T326 (Journey to the Lost City): "for each creature card among those cards" after "exile the top four cards of your library": the
  // cards that exile put there (ctx.exiledWay, filter.js step 'exiled')
  if (n.kind === 'count' && n.of && /^among those cards$/i.test(String(n.of.text || '').trim()) && String(n.of.zone || '').toLowerCase() === 'exile' && Array.isArray(n.of.types) && n.of.types.length === 1 && STEP_NOUN(n.of.types[0] + ' cards', 'exiled')) return { what: 'count', count: 'step', step: 'exiled', noun: n.of.types[0] + ' cards', kindF: STEP_NOUN(n.of.types[0] + ' cards', 'exiled'), words: 'for each ' + n.of.types[0] + ' card among those cards' };
  if (n.kind === 'count' && n.of && !n.of.types && /^the chosen (?:player|opponent)'s (graveyard|hand|library)$/i.test(String(n.of.text || '').trim()) && String(n.of.zone || '').toLowerCase() === /'s (\w+)$/.exec(String(n.of.text).trim().toLowerCase())[1])
    return { what: 'count', count: 'chosenCards', zone: String(n.of.zone).toLowerCase(), cardType: null, words: n.of.text };
  // (T326: "for each card in the chosen player's hand" (Nyxathid): the same count)
  { const cm = n.kind === 'variable' && /^(?:the number of|for each) (?:(creature|artifact|land|instant|sorcery|enchantment|planeswalker) )?cards? in the chosen (?:player|opponent)'s (graveyard|hand|library)$/i.exec(String(n.formula || '').trim());
    // T216: "the number of your opponents with N or more cards in hand" (Wolfcaller's Howl): filter.js 'oppsHand' with a minimum
    const om = n.kind === 'variable' && /^the number of (?:your )?opponents (?:with|who have) (one|two|three|four|five|six|seven|\d+) or more cards in (?:their )?hand$/i.exec(String(n.formula || '').trim());
    if (om) return { what: 'count', count: 'oppsHand', min: num(om[1].toLowerCase()), words: n.formula };
    if (cm) return { what: 'count', count: 'chosenCards', zone: cm[2].toLowerCase(), cardType: cm[1] ? cm[1].toLowerCase() : null, words: n.formula }; }
  // T326 (Beacon Bolt): "the total number of instant and sorcery cards you own in exile and in your graveyard" (filter.js ownExGy)
  { const ex = /^(?:the total number of |the number of )?((?:instant|sorcery|creature|artifact|enchantment|land)(?: and (?:instant|sorcery|creature|artifact|enchantment|land))*) cards you own in exile and in your graveyard$/i.exec(String((n.kind === 'count' ? n.of && n.of.text : n.formula) || '').trim());
    if (ex) return { what: 'ownExGy', kinds: ex[1].toLowerCase().split(' and '), words: ex[0], t22: true }; }
  // T326 (Volo, Itinerant Scholar): "for each creature type noted for target permanent you control named <name>": the types the
  // named permanent noted (Game#cast o.noted); filter.js quantity0 counts them for the targeted one (effects.js pins it)
  { const vm = n.kind === 'count' && n.of && /^creature types? noted for (?:target )?permanent you control named (.+)$/i.exec(String(n.of.text || '').trim());
    if (vm) return { what: 'notedTypes', named: vm[1], words: n.of.text, t22: true }; }
  // T326 (Nature's Resurgence): "each player draws a card for each creature card in their graveyard": the count the data filed as an
  // object is the per-player count its words say (ppRead, that player: ctx.tpNow)
  if (n.kind === 'count' && n.of && /^[a-z]+ cards? in their graveyard$/i.test(String(n.of.text || '').trim()) && String(n.of.zone || '').toLowerCase() === 'graveyard') { const r = read({ kind: 'variable', formula: 'for each ' + String(n.of.text).trim().toLowerCase() }); if (r && !r.unread && r.perPlayer) return Object.assign({}, r, { t47: true }); }
  if (n.kind === 'count' && /^the number of colors it is$/i.test(String((n.of && n.of.text) || '').trim())) return { what: 'colorsIt', words: n.of.text, t22: true };   // T326 (Jared Carthalion; t22: read by its fields, filter.js ownAmount)
  // c5 (Grave Consequences): "each player loses 1 life for each card in their graveyard" filed as a count of those words: that
  // player's own graveyard (T47 ppFamily, ctx.tpNow), not yours
  if (n.kind === 'count' && n.of && !n.of.types && /^cards? in their graveyard$/i.test(String(n.of.text || '').trim())) { const pp = ppRead('for each card in their graveyard', n.of.text); if (pp) return Object.assign(pp, { t47: true }); }   // (t47: filter.js quantity counts it from these fields)
  if (n.kind === 'count') {
    const of = n.of || {};
    { const fc = of.text && family(core(of.text)); if (fc && fc.what === 'count' && fc.count === 'counters' && fc.of === 'self') return Object.assign(fc, { words: of.text }); }   // "ribbon counters on this creature" filed as a count
    { const mf = of.text && /^the number of counters on /i.test(String(of.text).trim()) ? moreFamily(core(of.text)) : null; if (mf && mf.count === 'counters') return Object.assign(mf, { words: of.text }); }   // T47: 'the number of counters on Bebop' filed as a count
    // mix135 (Surge of Brilliance: "Draw a card for each spell you've cast this turn from anywhere other than your hand"): the turn's
    // casts of ours (castLog) from any zone but the hand
    if (of.text && (of.types || []).length === 1 && of.types[0] === 'spell' && /^cast this turn from anywhere other than your hand$/i.test(String(of.text).trim())) return { what: 'count', count: 'turn', tally: 'spells', kind: null, whose: 'you', notFrom: 'hand', words: of.text, t22: true };
    if (of.text && /^creatures? you(?:'ve)? attacked with this turn$/i.test(String(of.text).trim())) return { what: 'count', count: 'turn', tally: 'attackedWith', whose: 'you', words: of.text };   // T326 (Search Party Captain: filter.js quantity0, Game turnLog 'attackedWith')
    { const pc = of.text && /\bcounters? you have$/i.test(String(of.text).trim()) ? family(core('for each ' + String(of.text).trim().toLowerCase())) : null; if (pc && pc.what === 'pctr') return Object.assign(pc, { words: of.text }); }   // T212: 'experience counter you have' filed as a count (Atreus)
    if (/^that player controls that didn'?t attack this turn$/i.test(String(of.text || '').trim()) && (of.types || []).join() === 'creature') return { what: 'count', count: 'notAttacked', perPlayer: true, words: of.text, t22: true };   // T212: Kratos, filed as a count of creatures
    if (/^cards? with the same name as that spell$/i.test(String(of.text || '').trim()) && of.zone === 'graveyard') return { what: 'spellSameName', zone: 'graveyard', words: of.text, t22: true };   // T222: Locket of Yesterdays (your graveyard)
    if (/^(?:opponents? )?who (?:was|were) dealt damage this turn$/i.test(String(of.text || '').trim()) && of.controller === 'opp' && !(of.types || []).length) return { what: 'count', count: 'oppsHurtTurn', words: of.text, t22: true };   // T326: Gnoll War Band (T304's count)
    if (/^opponents? who controls? one or more of those permanents$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'oppsCtlLast', words: of.text, t22: true };   // T326: Sudden Salvation
    if (/^opponents? who (?:has|have) more cards in (?:their|his or her) hands? than you$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'oppsMoreHand', words: of.text, t22: true };   // T326: Consuming Tide
    if (/^opponents? who (?:has|have) less life than you$/i.test(String(of.text || '').trim()) && of.controller === 'opp') return { what: 'count', count: 'oppsLessLife', words: of.text, t22: true };   // T222: Great Unclean One
    if (/^cast this turn from anywhere other than your hand$/i.test(String(of.text || '').trim()) && (of.types || []).join() === 'spell') return { what: 'castLog', notHand: true, words: of.text, t22: true };   // T222: Surge of Brilliance, filed as a count of spells
    if (/^card types among spells you'?ve cast this turn$/i.test(String(of.text || '').trim())) return { what: 'castLog', cardTypes: true, words: of.text, t22: true };   // T326: April O'Neil, Hacktivist (filter.js castLog: the distinct card types, 205.2a)
    if (/^tapped creatures? its controller controls$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'hostCtlTapped', words: of.text, t22: true };   // T212: Observed Stasis (the enchanted creature's controller)
    if (/^differently named lands you control$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'namedLands', whose: 'you', words: of.text };
    if (/^differently named tokens you control$/i.test(String(of.text || '').trim()) && of.token) return { what: 'count', count: 'namedTokens', whose: 'you', words: of.text };   // c5c34c (Neriv, Crackling Vanguard)   // T25: All-Fates Scroll (filter.js quantity)
    // P35c: "each opponent who can't discard a card" filed as a count: the players the step before found unable (ctx.couldntDiscardWho / couldntWho)
    if (/^(?:each )?(?:opponents?|players?) who can'?t\b/i.test(String(of.text || '').trim())) return { what: 'carry', step: 'couldnt', words: of.text };
    // P35c: "card types among cards in your graveyard" / "charge counters on it" filed as a count: the family reads them, not the filter
    { const fc = of.text && family(core('the number of ' + of.text)); if (fc && fc.what === 'count' && ((fc.count === 'types' && /^card types? among cards in (?:your|all|your opponents'?) graveyards?$/i.test(of.text)) || (fc.count === 'counters' && /^(?:[a-z+/0-9-]+ )?counters? on (?:it|~|this [a-z]+)$/i.test(of.text)))) return Object.assign(fc, { words: of.text, of: fc.count === 'counters' ? 'self' : undefined }); }
    // POOLA: "nonland cards revealed this way" filed as a count (Cutthroat Negotiator): what the step before did (P35e/P35f
    // ctx.revealedWay etc.), never the permanents on the battlefield (counted the source itself: one Treasure for any reveal)
    // T224: "the number of creatures tapped this way" filed as types ['creature'] + text 'tapped this way' (Angel's Trumpet): the noun is the type
    { const fc = of.text && /^(?:discarded|tapped|revealed|exiled) this way$/i.test(String(of.text).trim()) && (of.types || []).length === 1 ? family(core('for each ' + of.types[0] + ' ' + String(of.text).trim().toLowerCase())) : null; if (fc) return Object.assign(fc, { words: of.text }); }
    // c5c34c (Devouring Rage): "for each Spirit sacrificed this way" filed with of.sub ['Spirit'] after an optional "sacrifice any
    // number of Spirits" cost: the cost's picks (filter.js ownAmount 'sacAnyWay': Game#cast obj.sacAnyDone), never the Spirits in play
    if (/^[a-z]+ sacrificed this way$/i.test(String(of.text || '').trim()) && (of.sub || []).length === 1 && !(of.types || []).length && new RegExp('^' + String(of.sub[0]).toLowerCase() + ' ').test(String(of.text).trim().toLowerCase())) return { what: 'count', count: 'sacAnyWay', sub: String(of.sub[0]), words: of.text, t22: true };
    { const fc = of.text && /\bthis way$/i.test(String(of.text).trim()) ? family(core('for each ' + String(of.text).trim())) : null; if (fc) return Object.assign(fc, { words: of.text }); }
    // T6: 'creature that died this turn' filed as a count (Blood for the Blood God!: "{1} less for each creature that died this
    // turn"): the turn's own record (count 'turn', every player's creatures)
    // T110: 'died under your control this turn' filed with types ['creature'] (Body Count): the type is the noun of the words
    { const t1 = of.text && (of.types || []).length === 1 && /^(?:died|left the battlefield|sacrificed)\b.*\bthis turn$/i.test(String(of.text).trim()) ? turnTally(core('for each ' + of.types[0] + ' that ' + String(of.text).trim().toLowerCase())) : null; if (t1 && (t1.whose !== 'you' || of.controller === 'you')) return Object.assign(t1, { words: of.text, t6: true }); }
    // c5 (Tobias, Doomed Conqueror): 'nontoken creature you controlled that died this turn' filed as a count of creatures
    if (/^nontoken creatures? you controlled that died this turn$/i.test(String(of.text || '').trim()) && of.controller === 'you') { const t1 = turnTally('for each nontoken creature you controlled that died this turn'); return Object.assign(t1, { words: of.text, t6: true }); }
    // T310: '<type> that died this turn' filed with the type in its words as well (Sautekh Immortal: "for each creature that died
    // this turn"): the turn's own record, as the block above (trip3, Nevinyrral: "each creature that died this turn")
    { const dm = of.text && (of.types || []).length === 1 && new RegExp('^(?:each )?' + String(of.types[0]).toLowerCase() + 's? (that (?:died|left the battlefield)\\b.*\\bthis turn)$').exec(String(of.text).trim().toLowerCase());
      const t1 = dm ? turnTally(core('for each ' + String(of.types[0]).toLowerCase() + ' ' + dm[1])) : null; if (t1 && (t1.whose !== 'you' || of.controller === 'you')) return Object.assign(t1, { words: of.text, t6: true }); }
    // T310: '<type> target opponent controls' filed as a count with its type (Gideon, Champion of Justice: "for each creature
    // target opponent controls"): that player, a target of its own (effects.js handCountKey), counted by filter.js quantity
    if (/^[a-z]+? target (?:player|opponent) controls$/i.test(String(of.text || '').trim()) && (of.types || []).length === 1 && new RegExp('^' + String(of.types[0]).toLowerCase() + 's? ').test(String(of.text).trim().toLowerCase())) return { what: 'count', count: 'tpPerms', words: of.text, t22: true };
    // T317 (T127's Kithkin Zealot): any other '<noun> target opponent controls' filed as a count ("black and/or red permanent target
    // opponent controls"): the noun as the variable form reads it (fam274 'tpPerms', effects.js handCountKey, filter.js ppFits)
    { const tw = /^[a-z ,\/-]+? target (?:player|opponent) controls$/i.test(String(of.text || '').trim()) ? fam274('for each ' + String(of.text).trim().toLowerCase()) : null;
      if (tw && tw.k === 'tpPerms') return Object.assign(tw, { words: of.text, t274: true }); }
    // T139: the same written "that died this turn" (Death-Rattle Oni), and with a creature subtype as the noun (Floating-Dream
    // Zubera: of.sub ['Zubera'], no types)
    { const tx = String(of.text || '').trim().replace(/^that /i, ''), nn = (of.types || []).length === 1 && !(of.sub || []).length ? of.types[0] : !(of.types || []).length && (of.sub || []).length === 1 ? String(of.sub[0]).toLowerCase() : null;
      const t1 = of.text && nn && /^(?:died|left the battlefield|sacrificed)\b.*\bthis turn$/i.test(tx) ? turnTally(core('for each ' + nn + ' that ' + tx.toLowerCase())) : null; if (t1 && (t1.whose !== 'you' || of.controller === 'you')) return Object.assign(t1, { words: of.text, t6: true }); }
    // T326: "for each instant and sorcery spell you've cast this turn" filed as a count of those types with the text "cast this
    // turn" (Demilich): the turn's tally of the spells you cast (as Game#spellCost reads the same words)
    { const ty = (of.types || []).map(t => String(t).toLowerCase()).join(' and ');
      const ct = /^(?:you'?ve )?cast this turn$/i.test(String(of.text || '').trim()) && (of.controller === 'you' || !of.controller) && /^(?:instant and sorcery|instant|sorcery|creature|noncreature)$/.test(ty) ? turnTally(core('for each ' + ty + " spell you've cast this turn")) : null;
      if (ct) return Object.assign(ct, { words: of.text, t6: true }); }
    { const ft = of.text && /\bthis turn$/i.test(String(of.text).trim()) && (!(of.types || []).length || /\bspells? you'?ve cast this turn$/i.test(String(of.text).trim())) ?   /* (T212: 'other instant and sorcery spell you've cast this turn' filed with its types: Lock and Load) */ turnTally(core('for each ' + String(of.text).trim().toLowerCase())) : null; if (ft) return Object.assign(ft, { words: of.text, t6: true }); }
    // (u mix497 g10, Guardian of the Gateless: "it gets +1/+1 … for each creature it's blocking"; General Marhault Elsdragon "for each
    // creature blocking it", She-Hulk "creatures blocking that Hero") filed as a count of creatures: read as a count of ours, none of
    // the other side's: the attackers it blocks / the creatures blocking it (fam274 'blocked' / 'blockers', filter.js ownAmount)
    { const bt = String(of.text || '').trim().toLowerCase(), bl = /^(?:other )?creatures? (?:blocking (?:it|this creature|that [a-z]+)(?: beyond the first)?|(?:it'?s|it is|this creature is) blocking)$/.test(bt) ? fam274('for each ' + bt) : null;
      if (bl && (bl.k === 'blockers' || bl.k === 'blocked')) return Object.assign(bl, { words: of.text, t274: true }); }
    // T6: 'that many' filed as a count (Elder Brain: "exile all cards from that player's hand, then they draw that many cards"): the step before's number
    if (/^that many$/i.test(String(of.text || '').trim())) return { what: 'carry', words: of.text, t6: true };
    // T6: 'target opponent, damage dealt this turn' (Knollspine Dragon): that opponent, a target of its own (effects.js
    // handCountKey), counted by filter.js quantity0
    if (/^target opponent, damage dealt this turn$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'tpHurt', words: of.text };
    // T6: 'Aura you controlled that was attached to it' (Hateful Eidolon: "whenever an enchanted creature dies, draw a card for
    // each …"): the dies event's creature as it last existed (read/trigger_leave.js snapshot auraCtl: who controlled each Aura on it)
    if (/^auras? you controlled that (?:was|were) attached to it$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'diedAuras', words: of.text, t6: true };
    // T6: 'creature card in that player's graveyard' (One Ring to Rule Them All: each opponent loses 1 life for each): that player's own graveyard (ctx.tpNow)
    // (T326: "nonland card in that player's graveyard that was put there from the battlefield this turn" (Wreck Hunter): only
    // the cards Game#move put there from the battlefield this turn, gyFromBf)
    { const tg = /^(?:([a-z]+) )?cards? in that player's graveyard( that (?:was|were) put there from the battlefield this turn)?$/i.exec(String(of.text || '').trim());
      if (tg && (!tg[1] || ['creature', 'artifact', 'land', 'nonland', 'instant', 'sorcery', 'enchantment', 'planeswalker'].includes(tg[1].toLowerCase()))) return { what: 'count', count: 'tpCards', zone: 'graveyard', whose: 'player', perPlayer: true, cardType: tg[1] ? tg[1].toLowerCase() : null, fromBf: !!tg[2] || undefined, words: of.text, t6: true }; }
    // T37: 'cards that player owns in exile' (Kaya, Orzhov Usurper's -5: "damage to target player equal to the number of cards that
    // player owns in exile"): that player's own exile (a card is exiled to its owner's zone), the player chosen on the stack (ctx.tpNow)
    if (/^cards? that player owns in exile$/i.test(String(of.text || '').trim()) && of.zone === 'exile') return { what: 'count', count: 'tpCards', zone: 'exile', whose: 'player', perPlayer: true, cardType: null, words: of.text, t6: true };   // (t6: counted by filter.js ownAmount, not the older count path)
    // T6: 'for each opponent who has one or fewer cards in hand' (Bandit's Talent), filed as a count of the opponents' with that text
    { const oh = /^(one|two|three|four|five|\d+) or fewer cards in hand$/i.exec(String(of.text || '').trim());
      if (oh && of.controller === 'opp') return { what: 'count', count: 'oppsHand', max: num(oh[1].toLowerCase()), words: of.text, t6: true }; }
    // T22: "a number of Food tokens equal to the number of nontoken creatures you had enter the battlefield under your control
    // this turn" (Gyome): the turn's own record of permanents that entered under your control (Game#move turnLog('perm'))
    if (/^had enter(?:ed)? the battlefield under your control this turn$/i.test(String(of.text || '').trim()) && (of.types || []).length) return { what: 'count', count: 'enteredTurn', types: of.types.map(t => String(t).toLowerCase()), nontoken: of.token === false, words: of.text, t22: true };
    // T22: "a Treasure token for each opponent dealt damage" (Malcolm: "whenever one or more Pirates you control deal damage to
    // your opponents"): the opponents the trigger's damage reached (damage-events.js evt.records)
    if (/^opponents? dealt damage$/i.test(String(of.text || '').trim()) && of.controller === 'opp') return { what: 'count', count: 'oppsDealt', words: of.text, t22: true };
    // T326: "you get an experience counter for each player who discarded a card this turn" (Azula, Ruthless Firebender): each
    // player, you too, with a discard this turn (Game#turnLog 'discarded'; filter.js quantity)
    if (/^(?:each )?players? who discarded a card this turn$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'discardedPlayers', words: of.text, t22: true };
    // T326: "draw cards equal to the number of opponents who were dealt combat damage this turn" (Moonshae Pixie): each opponent's
    // combat damage taken this turn (Game#noteDealt you.cmbKey / cmbN; filter.js quantity)
    if (/^(?:who were )?dealt combat damage this turn$/i.test(String(of.text || '').trim()) && of.controller === 'opp') return { what: 'count', count: 'oppsCmbTurn', words: of.text, t22: true };
    if (/^players (?:who were )?dealt combat damage this turn$/i.test(String(of.text || '').trim()) && (!of.controller || of.controller === 'any')) return { what: 'count', count: 'playersCmbTurn', words: of.text, t22: true };   // T326 (Vivien's Stampede): every player's, you too
    // T22: "investigate once for each opponent who has more cards in hand than you" (Wojek Investigator)
    if (/^(?:who )?has more cards in hand than you$/i.test(String(of.text || '').trim()) && of.controller === 'opp') return { what: 'count', count: 'oppsMoreHand', words: of.text, t22: true };
    // T22: "equal to the number of creatures target player controls" (Will of the Mardu): that player, a target of its own
    // (effects.js handCountKey; chosen as the spell goes on the stack), counted by filter.js quantity0
    if (/^(?:another )?target (?:player|opponent) controls$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'tpPerms', words: of.text, t22: true };   // (T326 "another target player": Biomantic Mastery)
    // (trip3, Sea Gate Colossus: the data's "party — up to one each of Cleric, Rogue, Warrior, and Wizard": the same count, 700.8)
    if (/^(?:(?:creatures? )?in your party|party \u2014 up to one each of cleric, rogue, warrior, and wizard)$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'party', whose: 'you', words: of.text };   // P35b: "for each creature in your party" filed as a count
    // T186: "a Junk token for each opponent you attacked" (Rose, Cutthroat Raider, at end of combat on your turn): the opponents
    // attacked this turn (filter.js quantity: Game#attackedByTurn), a count of players, never a filter on permanents
    if (/^(?:each )?opponents? you attacked(?: this turn)?$/i.test(String(of.text || '').trim()) && !(of.types || []).length) return { what: 'count', count: 'players', whose: 'opp', noun: 'opponents you attacked this turn' };
    if (/^each (?:player|opponent) being attacked$/i.test(String(of.text || '').trim()) && !(of.types || []).length) return { what: 'count', count: 'beingAttacked', t22: true };   // T326 (Amber Gristle O'Maul) filed as a count
    if (/^(?:each )?opponents?$/i.test(String(of.text || '').trim()) && !(of.types || []).length) return { what: 'count', count: 'players', whose: 'opp', noun: 'opponent' };   // "for each opponent" filed as a count
    // T326: "for each card in target opponent's hand" (Gerrard Capashen), "equal to the number of cards in target player's hand"
    // (Tibalt, the Fiend-Blooded) filed as a count of hand cards with those words: the player is a target (effects.js handCountKey),
    // its hand counted by filter.js quantity0 (n.target)
    if (String(of.zone || '').toLowerCase() === 'hand' && !(of.types || []).length && /^(?:(?:each )?cards? in )?target (?:opponent|player)'s hand$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'tpHand', zone: 'hand', words: of.text };
    // c5c34c (Descendant of Masumaro): "for each card in your hand" filed as a count of hand cards with those words: your hand's size
    if (String(of.zone || '').toLowerCase() === 'hand' && of.controller === 'you' && !(of.types || []).length && /^(?:each )?cards? in your hand$/i.test(String(of.text || '').trim())) return { what: 'count', count: 'pp', zone: 'hand', who: 'you', cardType: null, words: of.text, t22: true };
    // house playtest 23 Dec (Stern Judge "1 life for each Swamp they control", Waiting in the Weeds "for each untapped Forest they
    // control"): a count whose words end "they control" / "that player controls" is each player's own, as the same words
    // filed as a formula are (ppFamily: count 'pp', perPlayer); before, it counted the controller's permanents for everyone
    if ((!of.zone || of.zone === 'battlefield') && (!of.controller || of.controller === 'you') && /^(?:each )?[a-z][a-z ,'-]*? (?:they control|that player controls)$/i.test(String(of.text || '').trim())) {
      const pv = read({ kind: 'variable', formula: 'for each ' + String(of.text).trim().replace(/^each /i, '') });
      // (only when those words name the thing counted themselves: a count built from an adjective, "nonbasic that player controls" of lands, is read by its own filter)
      const named = [].concat(of.types || [], of.sub || []).map(x => String(x).toLowerCase()), nw = ((pv && pv.nn && pv.nn.words) || []).map(x => String(x).toLowerCase());
      if (pv && pv.what === 'count' && pv.count === 'pp' && pv.perPlayer && !pv.unread && (!named.length || named.some(x => nw.includes(x)))) return Object.assign({}, pv, { words: of.text, t22: true });
    }
    const RF = require('./filter'), q = of.text ? RF.read(of) : null;
    const out = { what: 'count', count: of.zone && of.zone !== 'battlefield' ? 'cards' : 'permanents', zone: of.zone || 'battlefield', whose: of.controller || (of.all ? 'each' : 'you'), words: of.text || (of.types || []).join(' ') };
    if (q && q.unread) out.unread = of.text;
    // T47: a distinct-values count filed as a count ('each color among permanents you control', 'basic land types among lands
    // you control'): read by moreFamily, counted by filter.js ownAmount (t47: not the filter path)
    if (out.unread || (of.text && /\bamong\b/i.test(of.text) && /^(?:each |the number of )?(?:different )?(?:mana values?|powers?|colou?rs?|card types?|basic land types?) among\b/i.test(String(of.text).trim()))) {
      const mf = moreFamily(core(String(of.text)));
      if (mf && (mf.count === 'distinct' || mf.count === 'named')) return Object.assign(mf, { words: of.text, t47: true });
    }
    return out;
  }
  const words = String(n.formula || '').trim();
  if (n.kind === 'x' && core(words) === 'x') return { what: 'x', from: 'paid', words };
  if (!words) return n.kind === 'x' ? { what: 'x', from: 'paid' } : { what: 'special', unread: '(no words)' };
  const s = core(words);
  // prodlogs (Tymna the Weaver: "pay X life, where X is the number of opponents that were dealt combat damage this turn"): the
  // opponents with combat damage this turn (filter.js oppsCmbTurn), not every opponent left (filter.js's /number of opponents/)
  if (/^(?:x is )?the number of opponents (?:that|who) were dealt combat damage this turn$/.test(s)) return Object.assign({ what: 'count', count: 'oppsCmbTurn', words, t22: true }, n.kind === 'x' ? { x: true, from: 'words' } : {});
  if (/^the difference between the number of lands the chosen opponent controls and the number of lands you control$/.test(s)) return { what: 'land_gap' };
  if (/^(?:for each creature goaded this way|the number of creatures goaded this way)$/.test(s)) return { what: 'goaded_n', words };   // T326 (Kaima: effects.js goad ctx.goadedAll)
  if (/^(?:for each time|the number of times) (?:it|this creature) regenerated this turn$/.test(s)) return { what: 'self_regen_n', words };   // T326 (Spiny Starfish: Game#regenerate obj.regenLog)
  if (/^(?:equal to )?the number (?:they|that player) guessed$/.test(s)) return { what: 'guessed_num', words };   // T326 (The Toymaker's Trap: effects.js choose 'guess_num', ctx.guessedNum)   // T326 (Boreas Charger: read/search_library.js landGap)
  // T47: '<count> plus <count>' (Ajani, Strength of the Pride; Hobbit's Sting; War Report): the sum; read only when each part is
  // read by a family of its own (the older branches read 'the number of creatures you control' out of the whole and dropped
  // the rest: a silent wrong number); otherwise unread
  { const sm = /^(the number of .+?|its power|its toughness|[a-z]+'s power) plus (the number of .+|its toughness|its power)$/.exec(s);
    if (sm && !/\bplus\b/.test(sm[1]) && !/\bplus\b/.test(sm[2])) {
      const parts = [sm[1], sm[2]].map(sumPart);
      const out = { what: 'sum', parts, words };
      if (n.kind === 'x') { out.x = true; out.from = 'words'; }
      if (parts.some(p => !p || p.unread)) out.unread = words;
      return out;
    } }
  // T79: '<count> minus <count>' (Dark Suspicions: "the number of cards in that player's hand minus the number of cards in your
  // hand" was counted as 0): the difference when each part is read by a family of its own, else unread
  { const dm = /^(the number of .+?) minus (the number of .+)$/.exec(s);
    if (dm && !/\b(?:plus|minus)\b/.test(dm[1]) && !/\b(?:plus|minus)\b/.test(dm[2])) {
      const parts = [dm[1], dm[2]].map(sumPart);
      const out = { what: 'sum', parts, neg: [false, true], words };
      if (n.kind === 'x') { out.x = true; out.from = 'words'; }
      if (parts.some(p => !p || p.unread)) out.unread = words;
      return out;
    } }
  // T310: '<amount> or <amount>, whichever is greater' (Willowdusk, Essence Seer: life gained or lost this turn): the larger of the
  // two when each is read by a family of its own, else the older branches
  { const xm = /^(.+?) or (.+?),? whichever is greater$/.exec(s);
    if (xm && !/\b(?:plus|minus| or )\b/.test(xm[1]) && !/\b(?:plus|minus| or )\b/.test(xm[2])) {
      const parts = [xm[1], xm[2]].map(sumPart);
      const out = { what: 'sum', agg: 'max', parts, words };
      if (n.kind === 'x') { out.x = true; out.from = 'words'; }
      if (!parts.some(p => !p || p.unread)) return out;   // (else the older branches below, as before: Prophet of the Scarab)
    } }
  // T85: "for each land you control and each land card in your graveyard" (Multani), "each other Zombie you control and each
  // Zombie card in your graveyard" (Unbreathing Horde): the sum of both counts (the older branches counted the first only);
  // read only when each part is read by a family of its own, else unread
  { const am = /^(?:\+(\d+)\/\+\1 )?(?:for )?each (.+?) and each (.+)$/.exec(s);
    if (am && !/\b(?:and|or|plus|minus)\b/.test(am[2]) && /\b(?:you control|on the battlefield|in your graveyard|in your hand|in all graveyards)$/.test(am[2]) && /\b(?:you control|on the battlefield|in your graveyard|in your hand|in all graveyards)$/.test(am[3])) {
      const parts = [am[2], am[3]].map(x => sumPart('the number of ' + x.replace(/\bcard in\b/, 'cards in')));
      const out = { what: 'sum', parts, words, t85: true };
      if (am[1] && +am[1] !== 1) out.mult = +am[1];
      if (n.kind === 'x') { out.x = true; out.from = 'words'; }
      if (parts.some(p => !p || p.unread)) out.unread = words;
      return out;
    } }
  // T85: "it gets +X/+X …, where X is the difference between its power and toughness" (Doran, Besieged by Time): that creature's
  // T173: "the difference between that creature's power and its toughness" (Jaws of Defeat: read as nothing, lost 0): the same
  // gap of the event's creature (filter.js ptGap reads ctx.evt.obj first)
  // "the difference between that spell's mana value and that nonland card's mana value" (Lady Loki): the triggering spell's and
  // the nonland card the exile-until just found (filter.js spellCardMv)
  // T326: "…where X is the difference between those players' life totals" (Profane Transfusion): the two target players of the
  // exchange before it (effects.js life_total exchange sets ctx.exchanged; filter.js lifePair)
  if (/^the difference between those players'? life totals$/.test(s)) return { what: 'diff', of: 'lifePair', words };
  if (/^the difference between that spell'?s mana value and that nonland card'?s mana value$/.test(s)) return { what: 'diff', of: 'spellCardMv', words };
  if (/^the difference between (?:its|that creature's) power and (?:its )?toughness$/.test(s)) return Object.assign({ what: 'diff', of: 'ptGap', words }, n.kind === 'x' ? { x: true, from: 'words' } : {});
  const w = unwrap(s);
  // T47: a qualified count of cards in your graveyard / hand is read here before the older branches (they counted every card)
  if (/^(?:for each|the number of) (?!cards?\b).+? cards? in your (?:graveyard|hand)$|^(?:for each|the number of) other .+? you control$/.test(w.base)) { const pp = ppRead(s, words, n.kind === 'x'); if (pp) return pp; }
  // T274: '<adjective> <type>, <type>, and <type> you control' (Maraxus of Keld: the older count read it, then counted nothing)
  if (/^(?:for each|the number of) (?:tapped|untapped|nontoken|token|legendary|nonlegendary|attacking) [a-z]+, [a-z ,]+ you control$/.test(w.base)) { const pp = ppRead(s, words, n.kind === 'x', fam274); if (pp) return Object.assign(pp, { t274: true }); }
  const fam = family(w.base);
  const out = Object.assign({}, fam, { words });
  if (n.kind === 'x') { out.x = true; out.from = 'words'; }
  if (w.mult !== 1) out.mult = w.mult;
  if (w.round) out.round = w.round;
  if (w.plus) out.plus = w.plus;
  if (w.base !== s) out.base = w.base;
  // readable: quantity has a way to count the base (its older branches, or this reader's own families below)
  const own = OWN.some(f => f(out));
  // T255: "that card's toughness", "the milled card's mana value", "the card's mana value" (Sapling of Colfenor, Rotfeaster
  // Maggot, Heed the Mists, Ruin Raider) that no older branch reads: the card the step before acted on, as it last existed
  // (filter.js ownAmount stepStat: the milled / exiled / revealed / moved card the effects before it recorded). Never "the
  // sacrificed permanent" (a cost, not a step: its own reader below; T298, Morbid Curiosity), nor what the T274 family reads (T307: Bishop of Binding's exiled card is the one it holds)
  // T326 (Idris, Soul of the TARDIS: "gets +X/+X, where X is the exiled card's mana value"): the T274 reading of "the exiled card's
  // <stat>": the card the step before exiled, else the one its source exiled and still holds (filter.js amount274 stepStat), so a static counts it too
  if (!own && out.what === 'stat' && out.of === 'card' && w.mult === 1 && /^the exiled card'?s (?:power|toughness|mana value)$/.test(s)) { const f = fam274(s); if (f && f.k === 'stepStat' && f.step === 'exiled') return f; }
  if (!own && out.what === 'stat' && (out.of === 'that' || out.of === 'card') && !/\bsacrificed\b/.test(words) && !fam274(s) && !probe(out.base || s) && !probe(words)) { out.stepStat = true; return out; }
  if (!own && !probe(out.base || s) && !probe(words)) out.unread = words;
  // T47: what no family above reads may be a count of the player the effect is about (ppFamily); only then, so no reading
  // that already works changes
  if (out.unread) { const pp = ppRead(s, words, n.kind === 'x'); if (pp) return pp; }
  return out;
}

// T47: a count of the player the effect is about: "for each creature they control", "the number of artifacts that player
// controls", "the number of cards in their hand", "creature card in their graveyard" (that player: ctx.tpNow, the seat the
// effect is applied to, else the triggering event's player); "nonbasic lands that creature's controller controls" (the
// controller of the creature the ability targets, else of the event's). Wrapped as usual ("2 life for each …", "… minus 4"),
// and "N minus <count>" (The Rack: 3 minus the cards in their hand, never below 0, 107.1b).
const PP_COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const PP_WORDS = new Set(['monocolored', 'basic', 'nonbasic', 'legendary', 'nonlegendary', 'nontoken', 'token', 'tapped', 'untapped', 'attacking', 'creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'battle', 'nonland', 'noncreature', 'nonartifact', 'nonenchantment', 'instant', 'sorcery']);
let PP_SUBS = null;
const PP_KW = /\s+with (flying|haste|trample|menace|reach|vigilance|defender|lifelink|deathtouch|first strike|double strike|flash|infect|hexproof|indestructible)$/;
// the singular of a plural noun: the first of "-ves → -f", "-ies → -y", "-s" that is a known word (T326: "zombies" is "zombie", not
// "zomby"); none known: the old chain's result
function ppSing(x) {
  if (PP_WORDS.has(x) || PP_SUBS.has(x)) return x;
  for (const c of [x.replace(/ves$/, 'f'), x.replace(/ies$/, 'y'), x.replace(/s$/, '')]) if (c !== x && (PP_WORDS.has(c) || PP_SUBS.has(c))) return c;
  return x.replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, '');
}
function ppNoun(w) {
  let cols = null, rest = w, kw = null;
  const km = PP_KW.exec(rest); if (km) { kw = km[1]; rest = rest.slice(0, km.index); }
  const m = /^((?:white|blue|black|red|green)(?:(?:,| and\/or| or|, and\/or|, or)+ (?:white|blue|black|red|green))*) (.+)$/.exec(w);
  if (m) { cols = m[1].split(/,| and\/or | or |\s+/).map(x => x.trim()).filter(x => PP_COL[x]).map(x => PP_COL[x]); rest = m[2]; }
  PP_SUBS = PP_SUBS || new Set(require('../subtypes.json'));
  // 'instant and sorcery', 'artifact and/or enchantment', 'Elf or Warrior': one word each, any of them (cards with either)
  if (/ (?:and\/or|or|and) /.test(rest)) {
    const alts = rest.split(/,? (?:and\/or|or|and) |, /).map(x => x.trim());
    const one = ppSing;
    // T274: 'untapped artifacts, creatures, and lands' (Maraxus of Keld): a leading adjective is every alternative's
    const adj = /^(tapped|untapped|nontoken|token|legendary|nonlegendary|attacking) (\S+)$/.exec(alts[0]), shared = adj ? [adj[1]] : [];
    if (adj) alts[0] = adj[2];
    const ws = alts.map(one);
    if (adj && ws.some(x => /\s/.test(x) || !(PP_WORDS.has(x) || PP_SUBS.has(x)))) return null;
    if (adj) return { cols, words: shared, alts: ws, kw };
    if (alts.length < 2 || ws.some(x => /\s/.test(x) || !(PP_WORDS.has(x) || PP_SUBS.has(x)))) return null;
    return { cols, words: [], alts: ws, kw };
  }
  const words = rest.split(/\s+/).map(ppSing);
  if (!words.length || !words.every(x => PP_WORDS.has(x) || PP_SUBS.has(x))) return null;
  return { cols, words, kw };
}
const PP_CARD = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle']);
function ppFamily(s) {
  let m;
  if ((m = /^(?:for each|the number of) (.+?) (they control|that player controls|that creature's controller controls)$/.exec(s))) {
    const nn = ppNoun(m[1]); if (!nn) return null;
    const thatCtl = /creature's/.test(m[2]);
    return { what: 'count', count: 'pp', zone: 'battlefield', who: thatCtl ? 'thatCtl' : 'player', perPlayer: !thatCtl, noun: m[1], nn };
  }
  // '<noun> you control with flying' (Aven Gagglemaster): the plain '<noun> you control' is read by the older families
  if ((m = /^(?:for each|the number of) (.+?) you control (with [a-z ]+)$/.exec(s))) {
    const nn = ppNoun(m[1] + ' ' + m[2]); if (!nn || !nn.kw) return null;
    return { what: 'count', count: 'pp', zone: 'battlefield', who: 'you', noun: m[1] + ' ' + m[2], nn };
  }
  // T220: 'permanents you control that are Spirits and/or enchantments' (Katilda): the alternatives are the noun
  if ((m = /^(?:for each|the number of) permanents you control that are ([a-z ,/]+)$/.exec(s))) {
    const nn = ppNoun(m[1]); if (!nn || !nn.alts) return null;
    return { what: 'count', count: 'pp', zone: 'battlefield', who: 'you', noun: m[1], nn };
  }
  // '<kind> cards in your graveyard / hand' (Combustion Technique's Lesson cards): quantity's older branch counted every card there
  // 'other <noun> you control' (Boss's Chauffeur: the older branch counted the entering creature itself)
  if ((m = /^(?:for each|the number of) other (.+?) you control$/.exec(s))) {
    const nn = ppNoun(m[1]); if (!nn) return null;
    return { what: 'count', count: 'pp', zone: 'battlefield', who: 'you', other: true, noun: m[1], nn };
  }
  if ((m = /^(?:for each|the number of) (?!cards?\b)(.+?) cards? in your (graveyard|hand)$/.exec(s))) {
    const nn = ppNoun(m[1]); if (!nn || nn.kw) return null;
    return { what: 'count', count: 'pp', zone: m[2], who: 'you', noun: m[1], nn };
  }
  // T326: '<kind> cards in all graveyards' (Soulless One's Zombie cards): every player's graveyard (filter.js pp who 'all')
  if ((m = /^(?:for each|the number of) (?!cards?\b)(.+?) cards? in all graveyards$/.exec(s))) {
    const nn = ppNoun(m[1]); if (!nn || nn.kw) return null;
    return { what: 'count', count: 'pp', zone: 'graveyard', who: 'all', noun: m[1], nn };
  }
  if ((m = /^(?:for each|the number of) (?:([a-z]+) )?cards? in their (hand|graveyard|library)$/.exec(s))) {
    if (m[1] && !PP_CARD.has(m[1])) return null;
    return { what: 'count', count: 'pp', zone: m[2], who: 'player', perPlayer: true, cardType: m[1] || null };
  }
  // T326: "for each artifact or creature card in target opponent's graveyard" (Spoils of Evil, read as "their"): either type
  if ((m = /^(?:for each|the number of) ([a-z]+) or ([a-z]+) cards? in their (hand|graveyard|library)$/.exec(s))) {
    if (!PP_CARD.has(m[1]) || !PP_CARD.has(m[2])) return null;
    return { what: 'count', count: 'pp', zone: m[3], who: 'player', perPlayer: true, cardType: null, cardTypes: [m[1], m[2]] };
  }
  return null;
}
// T47: one part of a sum: a count of '<noun> you control' / '<noun> on the battlefield' (ppNoun), else a family read/amount.js
// reads by itself (OWN); null: not read
function sumPart(p) {
  let m;
  if ((m = /^the number of (other )?(.+?) (you control|on the battlefield)$/.exec(lc(p)))) { const nn = ppNoun(m[2]);   // (T326: lower case, "Zombies on the battlefield": Soulless One)
    if (nn) return { what: 'count', count: 'pp', zone: 'battlefield', who: m[3] === 'you control' ? 'you' : 'all', other: !!m[1], nn }; }
  // c5 (Dark Suspicions: "the number of cards in that player's hand minus the number of cards in your hand"): a hand count
  // read by ppRead (filter.js ownAmount, 'that player' = the player the effect is about)
  if ((m = /^the number of cards in (your|their|that player's) hand$/.exec(lc(p)))) { if (m[1] === 'your') return { what: 'count', count: 'pp', zone: 'hand', who: 'you', cardType: null, words: p };
    const pp = ppRead(core(p.replace(/that player's/i, 'their')), p, false); if (pp) return pp; }
  const r = readOf({ kind: 'variable', formula: p });
  return r && !r.unread && OWN.some(f => f(r)) && r.what !== 'special' ? r : null;
}
// T47: more bases read only where nothing above reads them:
//   'counters on <a name> / her / him' (Bebop, Savanti Romero, Nardole, Jadzia): the counters on the source itself
//   'his / her power' (Storm, Queen of Wakanda; Batroc; Iron Fist): the source's own, as it last existed
//   'cards named <N> in your / each graveyard', '<type> you control named <N>' (Take Inventory, Life Burst, Cleric of the
//   Forward Order): cards / permanents with that name
//   'the mana value of the sacrificed permanent' (Shadow, Mysterious Assassin; Morbid Curiosity): the permanent sacrificed (P35e)
const PRONOUN_OR_GROUP = /^(?:each|target|another|an?|the|that|those|this|its|their|your|it|them|all|any|other|enchanted|equipped|creatures?|permanents?|lands?|artifacts?)\b/;
function moreFamily(s) {
  let m;
  // e2 (ED-E, Lonesome Eyebot): "draw an additional card for each quest counter on ED-E": the count the rest of the words name
  if ((m = /^an additional card (for each .+)$/.exec(s))) { const r = moreFamily(m[1]); if (r) return r; }
  if ((m = /^(?:for each|the number of) (?:([a-z+/0-9-]+) )?counters? on ([a-z0-9\u00c0-\u024f][a-z0-9\u00c0-\u024f ,.'-]*)$/.exec(s)) && (/^(?:her|him)$/.test(m[2]) || !PRONOUN_OR_GROUP.test(m[2])) && m[1] !== 'counter')
    return { what: 'count', count: 'counters', of: 'self', kind: m[1] || null, lki: true, named: true };
  // 'a +1/+1 counter', 'a soot counter', 'two poison counters' (the data's words for put_counter's number): that many
  if ((m = /^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) ([a-z][a-z-]*|[+-]\d+\/[+-]\d+) counters?$/.exec(s)) && m[2] !== 'additional' && m[2] !== 'more') return { what: 'fixed', value: num(m[1]), counterWords: true };
  // T139: '1 life', 'a card' (the data's words for a gain_life's / recruit draw's number: Exemplar of Strength, Bard's Company),
  // 'a tapped Powerstone token' (create_token's: Gix's Caress): that many
  if ((m = /^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:life|cards?|(?:tapped )?[a-z][a-z' -]* tokens?)$/.exec(s)) && !/\b(?:additional|more|other|that|those|each)\b/.test(s)) return { what: 'fixed', value: num(m[1]), counterWords: true };
  // 'each different mana value / power among …', 'each color among …', 'card types among …', 'basic land types among lands
  // they control' (Lunar Insight, Golden Ratio, Wildvine Pummeler, Loot, Allied Strategies): the distinct values among them
  // e3 (Kianne, Dean of Substance): "for each different mana value among nonland cards you own in exile with study counters on them"
  if ((m = /^(?:for )?each different mana value among nonland cards you own in exile with ([a-z]+) counters on them$/.exec(s))) return { what: 'count', count: 'exile_ctr_mv', kind: m[1], t47: true };
  if ((m = /^(?:the number of |for )?(?:each )?(?:different )?(mana values?|powers?|toughness(?:es)?|colou?rs?|card types?|basic land types?) among (other )?(.+?) (you|they) control$/.exec(s))) {
    const nn = ppNoun(m[3]); if (!nn) return null;
    const key = /^mana/.test(m[1]) ? 'mv' : /^power/.test(m[1]) ? 'power' : /^tough/.test(m[1]) ? 'toughness' : /^colou?r/.test(m[1]) ? 'colour' : /^card/.test(m[1]) ? 'type' : 'basic';
    if ((key === 'mv' || key === 'power' || key === 'toughness') && !/\bdifferent\b/.test(s)) return null;   // ('the mana value among' is no count)
    return { what: 'count', count: 'distinct', key, other: !!m[2], nn, who: m[4] === 'you' ? 'you' : 'player', perPlayer: m[4] !== 'you' };
  }
  // 'the number of colors that spell is', '1 for each of that spell's colors' (the cast event's spell), '1 for each of its
  // colors' after a destroy (the permanent it took, as it last existed)
  if (/^(?:the number of colou?rs that spell is|that spell'?s colou?rs|(?:1 |one )?for each of that spell'?s colou?rs)$/.test(s)) return { what: 'colours', of: 'castSpell' };
  if (/^(?:1 |one )?for each of its colou?rs$/.test(s)) return { what: 'colours', of: 'thatPerm' };
  // 'greatest power among creatures you control' written without 'the' (Bighorner Rancher)
  if (/^(?:greatest|highest|least|lowest|total) (?:power|toughness|mana value) among /.test(s)) { const f = family('the ' + s); if (f.what === 'among' && AMONG.test(f.among)) return f; }
  // e3 (Word of Blasting): "that Wall's mana value" after "Destroy target Wall": the destroyed one's, as 'its mana value'
  if ((m = /^that ([a-z]+)'s mana value$/.exec(s)) && !/^(?:player|spell|card|opponent|saga)$/.test(m[1])) return { what: 'stat', stat: 'mv', of: 'thatPerm', lki: true };
  if (/^your speed$/.test(s)) return { what: 'speed' };   // T139: Momentum Breaker (Game#speed, start your engines!)
  // T139: 'for each time Spell Contortion was kicked' (its own name): the spell's kicks, as 'for each time it was kicked'
  // T326 batch E (Zethi, Arcane Blademaster): "X is the number of times Zethi was kicked": the same count
  if ((m = /^the number of times ([a-z0-9][a-z0-9 ,'-]*) was kicked$/.exec(s)) && (m[1] === 'it' || !PRONOUN_OR_GROUP.test(m[1]))) return { what: 'kicked' };
  // c5c34c (Batroc the Leaper: "a +1/+1 counter on him for each time he was kicked", the data's formula 'each time he was kicked')
  if ((m = /^each time (he|she|it|they) (?:was|were) kicked$/.exec(s))) return { what: 'kicked' };
  if ((m = /^for each time ([a-z0-9][a-z0-9 ,'-]*) was kicked$/.exec(s)) && (m[1] === 'it' || !PRONOUN_OR_GROUP.test(m[1]))) return { what: 'kicked' };
  // T139: 'the number of attacking Zombies' (Varina: "whenever you attack with one or more Zombies"): attacking ones of that noun
  if ((m = /^(?:for each|the number of) (attacking [a-z ]+)$/.exec(s))) { PP_SUBS = PP_SUBS || new Set(require('../subtypes.json')); const nn = ppNoun(m[1].split(' ').map(w => (PP_SUBS.has(w.replace(/s$/, '')) ? w.replace(/s$/, '') : w)).join(' '));   /* ('zombies': ppNoun would make it 'zomby') */ if (nn && !nn.kw && !nn.alts) return { what: 'count', count: 'pp', zone: 'battlefield', who: 'all', noun: m[1], nn }; }
  if ((m = /^(?:his|her) (power|toughness)$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'self', named: true, lki: true };
  if ((m = /^(?:for each|the number of) (?:(creature|land|artifact|instant|sorcery|enchantment) )?cards? named (.+?) in (your|each|all) graveyards?$/.exec(s)))
    return { what: 'count', count: 'named', zone: 'graveyard', whose: m[3] === 'your' ? 'you' : 'each', cardType: m[1] || null, name: m[2] };
  if ((m = /^(?:for each|the number of) (creatures?|permanents?|artifacts?|lands?) you control named (.+)$/.exec(s)))
    return { what: 'count', count: 'named', zone: 'battlefield', whose: 'you', cardType: /^permanent/.test(m[1]) ? null : m[1].replace(/s$/, ''), name: m[2] };   // (a permanent: any card type)
  if ((m = /^the (power|toughness|mana value) of the sacrificed (?:creature|permanent|artifact|enchantment|land)$/.exec(s))) return { what: 'stat', stat: STAT[m[1]], of: 'sacrificed', lki: true };
  return null;
}
function ppRead(s, words, isX, famFn) {
  const w = unwrap(s);
  let base = w.base, mult = w.mult, plus = w.plus;
  const nm = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten) minus (.+)$/.exec(base);
  if (nm) { mult *= -1; plus += num(nm[1]); base = nm[2]; }
  const np = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten) plus (.+)$/.exec(base);
  if (np) { plus += num(np[1]); base = np[2]; }
  const nf = /^(\d+|two|three|four|five) (for each .+)$/.exec(base);   // '2 for each creature you control with flying'
  if (nf) { mult *= num(nf[1]); base = nf[2]; }
  const fam = famFn ? famFn(base) : (ppFamily(base) || moreFamily(base)); if (!fam) return null;
  const out = Object.assign({}, fam, { words });
  if (isX) { out.x = true; out.from = 'words'; }
  if (mult !== 1) out.mult = mult;
  if (w.round) out.round = w.round;
  if (plus) out.plus = plus;
  if (base !== s) out.base = base;
  return out;
}
// T274: amounts T267's lock check found counted as nothing in play, read only where readOf leaves them unread (no reading
// that works changes). Each is a general wording, counted by filter.js ownAmount (what 't274' / the older families named):
//   cards in its / that creature's controller's hand or graveyard; cards in your opponents' hands; <noun> defending player
//   controls; counters (of a kind) on / among permanents you control, the different kinds of them; creatures blocking it
//   (beyond the first); other attacking creatures; attacking / blocking creatures other than <this>; opponents you attacked
//   this combat; the greatest / least power (and/or toughness) among <noun> you / your opponents control; the power / mana
//   value of the exiled / milled card, of the creature tapped this way; players who have lost the game; graveyards with N
//   or more cards; <noun> you control with base power or toughness N; lands on the battlefield with the same name as the
//   exiled card; the supertypes, card types and subtypes it has; other creatures sharing a creature type with it; creature
//   types among [non-<type>] creatures you control; opponents whose life is below half their starting life; transformed
//   permanents; times you've cast a / your commander from the command zone this game; poison counters your opponents have;
//   creatures that entered under your control this turn; counters removed (the cost's); times this ability resolved this turn.
// A count filed with fields (n.kind 'count': of.types / of.controller / of.text) is put back into its words first.
const T274_CT = { creature: 'creature', artifact: 'artifact', land: 'land', enchantment: 'enchantment', planeswalker: 'planeswalker', permanent: 'permanent' };
function fam274(s) {
  let m;
  const P = '^(?:for each|the number of) ';
  const R = x => new RegExp(P + x + '$');
  if ((m = R("(?:([a-z]+) )?cards? in (its|that creature's|enchanted creature's|equipped creature's) controller's (hand|graveyard)").exec(s)) && (!m[1] || PP_CARD.has(m[1])))
    return { what: 't274', k: 'ctlCards', who: m[2] === "that creature's" ? 'that' : 'obj', zone: m[3], cardType: m[1] || null };
  if ((m = R("(?:([a-z]+) )?cards? in (?:your )?opponents' (hand|graveyard)s?").exec(s)) && (!m[1] || PP_CARD.has(m[1]))) return { what: 't274', k: 'oppCards', zone: m[2], cardType: m[1] || null };
  if ((m = R('(.+?) you control').exec(s))) { const nn = ppNoun(m[1]); if (nn && nn.alts && nn.words.length) return { what: 'count', count: 'pp', zone: 'battlefield', who: 'you', noun: m[1], nn }; }
  if ((m = R('(.+?) defending player controls').exec(s))) { const nn = ppNoun(m[1]); if (nn) return { what: 't274', k: 'defPerms', nn }; }
  // T326 (Ravenloft Adventurer): "for each card they own in exile with a hit counter on it" (the data: "card defending player owns in
  // exile with a hit counter on it"): the defending player's own exiled cards with that kind of counter (filter.js defExCtr)
  if ((m = R('cards? defending player owns in exile with an? ([a-z]+) counter on it').exec(s))) return { what: 't274', k: 'defExCtr', kind: m[1] };
  if (R('(?:each )?kinds? of counters? on (?:it|this creature|this permanent)').test(s)) return { what: 't274', k: 'ctrKindsSelf' };   // the source's own (a granted trigger's: the creature that has it)
  if ((m = R('different kinds of counters among (permanents|creatures|artifacts|lands) you control').exec(s))) return { what: 't274', k: 'ctrKinds', nn: ppNoun(m[1]) };
  // (T310: "among other creatures you control", Ascendant Acolyte: not the source itself)
  if ((m = R('(?:([a-z]+|[+-]\\d+\\/[+-]\\d+) )?counters? (?:on|among) (other )?(permanents|creatures|artifacts|lands) you control').exec(s)) && m[1] !== 'different') return Object.assign({ what: 't274', k: 'ctrsYou', kind: m[1] || null, nn: ppNoun(m[3]) }, m[2] ? { other: true } : {});
  if ((m = R('(?:other )?creatures? blocking (?:it|this creature|that [a-z]+)( beyond the first)?').exec(s))) return { what: 't274', k: 'blockers', beyond: !!m[1] };
  // (u mix497 g10, Guardian of the Gateless: "Whenever this creature blocks, it gets +1/+1 until end of turn for each creature it's
  // blocking" pumped by none): the attackers it blocks (filter.js ownAmount 'blocked')
  if (R("creatures? (?:it'?s|it is|this creature is) blocking").test(s)) return { what: 't274', k: 'blocked' };
  if (R('other attacking creatures?').test(s)) return { what: 't274', k: 'otherAttacking' };
  if ((m = R('(attacking|blocking) creatures? other than [a-z0-9À-ɏ ,\'-]+').exec(s))) return { what: 't274', k: 'combatOther', which: m[1] };
  // c5 (Astral Confrontation): "for each opponent you're attacking": the opponents a creature of yours is attacking now (0 out of combat)
  if (/^(?:for each )?opponents? you'?re attacking$/.test(s)) return { what: 'count', count: 'players', whose: 'opp', noun: "opponents you're attacking" };
  if (R('(?:opponents?|players) you attacked this combat').test(s)) return { what: 'count', count: 'players', whose: 'opp', noun: 'opponents you attacked this turn', t274: true };   // (c5: "players", Custodi Soulcaller: the players attacked are opponents)
  if ((m = /^the (greatest|least|highest|lowest) power( and\/or toughness)? among (other )?(.+?) (you|your opponents) control$/.exec(s))) { const nn = ppNoun(m[4]); if (nn) return { what: 't274', k: 'among', agg: /greatest|highest/.test(m[1]) ? 'max' : 'min', both: !!m[2], other: !!m[3], nn, whose: m[5] === 'you' ? 'you' : 'opps' }; }
  if ((m = /^the (power|toughness|mana value) of the (exiled|milled) card$/.exec(s)) || ((m = /^the (exiled|milled) card's (power|toughness|mana value)$/.exec(s)) && (m = [m[0], m[2], m[1]])))
    return { what: 't274', k: 'stepStat', stat: STAT[m[1]] || (m[1] === 'mana value' ? 'mv' : m[1]), step: m[2] };
  if ((m = /^the (power|toughness) of the creature tapped this way$/.exec(s))) return { what: 't274', k: 'tappedStat', stat: m[1] };
  if (R('players? who (?:has|have) lost the game').test(s)) return { what: 't274', k: 'lost' };
  { const q = /^(?:x, where x is )?(?:the number of )?(?:your )?opponents who were dealt combat damage by (?!an? |one |another )(.+?) or an? ([a-z]+) this turn$/.exec(s); if (q && require('./filter').isSub(q[2])) return { what: 't274', k: 'oppsCmbBy', self: true, sub: q[2] }; }   /* t326 (Estinien Varlineau) */
  if (R('tokens you created this turn').test(s)) return { what: 't274', k: 'tokensMade' };   /* t326 (Ellyn Harbreeze, Busybody): Game#_entered tokensThisTurn */
  if (R('treasure tokens you created this turn').test(s)) return { what: 't274', k: 'treasuresMade' };   // T326 (Vazi, Keen Negotiator): Game#_entered treasuresTurn
  if ((m = R('graveyards? with (one|two|three|four|five|six|seven|eight|nine|ten|\\d+) or more cards in (?:it|them)').exec(s))) return { what: 't274', k: 'bigGy', min: num(m[1]) };
  if ((m = R('(.+?) you control with base power or toughness (\\d+)').exec(s))) { const nn = ppNoun(m[1]); if (nn) return { what: 't274', k: 'basePT', nn, v: +m[2] }; }
  if ((m = R('(lands?|creatures?|artifacts?|permanents?) on the battlefield with the same name as the exiled card').exec(s))) return { what: 't274', k: 'sameNameExiled', nn: ppNoun(m[1]) };
  if (R('supertypes?, card types?,? and subtypes? it has').test(s)) return { what: 't274', k: 'typeCount' };
  if (R('other creatures? on the battlefield that shares? at least one creature type with it').test(s)) return { what: 't274', k: 'shareType' };
  if ((m = /^the number of creature types among (?:non-?([a-z]+) )?creatures you control$/.exec(s))) return { what: 't274', k: 'crTypes', except: m[1] || null };
  if (/^the number of planeswalker types among planeswalkers you control$/.test(s)) return { what: 't274', k: 'pwTypes' };   // b51 (Tam, the Possibility)
  // c5c34c (Sarek, Federation Ambassador): "a card for every five creature types among non-Borg creatures you control": one for each
  // full five (filter.js crTypes every)
  if ((m = /^(?:an? [a-z]+ |one )?for every (two|three|four|five) creature types among (?:non-?([a-z]+) )?creatures you control$/.exec(s))) return { what: 't274', k: 'crTypes', except: m[2] || null, every: num(m[1]) };
  if (R('opponents? whose life total is less than half their starting life total').test(s)) return { what: 't274', k: 'lowLife' };
  if ((m = R('transformed (permanents?|creatures?) you control').exec(s))) return { what: 't274', k: 'transformed', nn: ppNoun(m[1]) };
  if (R("times? you'?ve cast (?:a|your) commander from the command zone this game").test(s)) return { what: 'cmdCasts', t274: true };
  if ((m = R('([a-z]+) counters? your opponents have').exec(s))) return { what: 't274', k: 'oppPctr', kind: m[1] };
  // T310: "for each land you had enter the battlefield under your control this turn" (Emergent Sequence): the same record
  if ((m = R('(creatures?|permanents?|artifacts?|lands?) (?:that )?entered the battlefield under your control this turn').exec(s) || R('(creatures?|permanents?|artifacts?|lands?) you had enter the battlefield under your control this turn').exec(s))) return { what: 'count', count: 'enteredTurn', types: [m[1].replace(/s$/, '')], t22: true, t274: true };
  if (R('counters? removed(?: this way)?').test(s)) return { what: 'carry', step: 'counters_removed', t274: true };
  if (/^the number of times this ability has resolved this turn$/.test(s)) return { what: 't274', k: 'resolved' };
  // T279: amounts counted on each creature a pump or static applies to (filter.js amount274; effects.js pump rd.perObj gives
  // each creature its own ctx.obj, the chosen order ctx.chosenIdx, the whole group ctx.those)
  if ((m = R('point of ([a-z]+) it has').exec(s)) && /^(?:bushido|rampage|flanking|bloodthirst|afflict|annihilator|toxic)$/.test(m[1])) return { what: 't274', k: 'kwPoints', kw: m[1] };
  if ((m = /^for each of its creature types(?:, to a maximum of (\d+|ten|five|three))?$/.exec(s))) return { what: 't274', k: 'crTypesOf', max: m[1] ? num(m[1]) : null };
  if (R('\\{e\\} paid this way').test(s)) return { what: 't274', k: 'energyPaid' };   // (read/pump.js payE)
  if (/^(?:where x is )?the amount of \{e\} paid this way$/.test(s)) return { what: 't274', k: 'energyPaid' };   // T326 (Pia Nalaar: read/branch.js FLOW 39)
  // T326 (Last Voyage of the _____): "for each name sticker on this Aura with seven or fewer letters": no sticker sheet, none put: 0
  if (R('(?:each )?name stickers? on (?:this aura|this enchantment|~) with [a-z]+ or (?:fewer|more) letters').test(s)) return { what: 't274', k: 'stickerVowels' };
  if (R("(?:the number of )?o'?s in name stickers? on (?:this enchantment|this creature|this artifact|~|it)").test(s)) return { what: 't274', k: 'stickerVowels' };   // e3e415 (_____ Balls of Fire): no sticker is put: 0
  if (R('unique vowels? on that sticker').test(s)) return { what: 't274', k: 'stickerVowels' };
  // e3e415 (_____ _____ _____ Trespasser): "for each name sticker on it": no sticker sheet, no sticker is put: 0
  if (R('name stickers? on (?:it|~|this creature|this vehicle)(?: that begins? with the chosen letter)?').test(s)) return { what: 't274', k: 'stickerVowels' };   // (_____ _____ Rocketship: "… that begins with the chosen letter")   // trip3 (_____ Goblin; read/attach.js sticker): no sticker sheet, no sticker: 0
  if (R("attractions? you'?ve visited this turn").test(s)) return { what: 't274', k: 'attractionsVisited' };   // trip3 (Squirrel Squatters; read/attraction.js): 0
  if (R("differently named dungeons? you'?ve completed").test(s)) return { what: 't274', k: 'dungeonsNamed' };   // (dungeons.js complete: g.dungeonsCompleted)
  if (R('creatures? chosen before it').test(s)) return { what: 't274', k: 'chosenBefore' };
  if (R('(?:plains|islands?|swamps?|mountains?|forests?|lands?|creatures?|artifacts?|enchantments?|permanents?|cards?) returned this way').test(s)) return { what: 't274', k: 'returnedWay' };   // (T326 cards: Revival Experiment, effects.js gyReturn 'per_type')   // (read/bounce.js anyOwn)
  if (/^the number of colou?rs among those creatures$/.test(s)) return { what: 't274', k: 'colorsThose' };
  // T295: '2 life for each black creature target opponent controls' (Starlight, Honorable Scout, Renewing Dawn, Divine
  // Congregation): that player is a target of its own, chosen as the effect goes on the stack (effects.js handCountKey), whose
  // permanents of the noun are counted on resolution (filter.js quantity); no player chosen, or no longer legal: nothing
  // c5c34c (Goblin Lyre: "… equal to the number of creatures that opponent or that planeswalker's controller controls"): the
  // ability's target, a player or a planeswalker's controller (filter.js quantity: ctx.aimed)
  if ((m = /^(?:equal to )?the number of (.+?) that opponent or that planeswalker'?s controller controls$/.exec(s))) { const nn = ppNoun(m[1]); if (nn) return { what: 't274', k: 'aimCtlPerms', nn }; }
  if ((m = R('(.+?) target (opponent|player) controls').exec(s))) { const nn = ppNoun(m[1]); if (nn) return { what: 't274', k: 'tpPerms', nn, tp: m[2] }; }
  // '+1/+1 counters on Haldir' (the data's count words without 'for each'): moreFamily's named counters
  return moreFamily(s) || fam308(s);
}
// T308: amounts of cards in real users' decks, read only where everything above leaves them unread (filter.js amount274):
//   'its power plus its toughness', "that card's toughness": the object the step before took (refQty's own forms, effects.js)
//   'the number of counters on that creature': on the permanent the step before took, as it last existed (608.2h)
//   'the number of spells cast this turn' (every player's), 'cards with a cycling ability in your graveyard',
//   '<noun> you control with base power and toughness N/N', 'colors among permanents you control and spells you've cast this turn'
const REF_STAT = "(?:its|that (?:card|creature|permanent)'s) (power|toughness|mana value)";
function fam308(s) {
  let m;
  if ((m = new RegExp('^' + REF_STAT + '(?: plus ' + REF_STAT + ')?$').exec(s))) return { what: 't274', k: 'refStat', stats: [m[1], m[2]].filter(Boolean).map(x => STAT[x]) };
  if ((m = /^(?:for each|the number of) (?:([a-z]+|[+-]\d+\/[+-]\d+) )?counters? on that (?:creature|permanent)$/.exec(s))) return { what: 't274', k: 'thatCtrs', kind: m[1] || null };
  if (/^(?:for each|the number of) spells? cast this turn$/.test(s)) return { what: 'castLog', all: true, t22: true };
  if ((m = /^(?:for each|the number of) cards? with an? ([a-z]+) ability in your graveyard$/.exec(s))) return { what: 't274', k: 'kwGy', kw: m[1] };
  if ((m = /^(?:for each|the number of) (.+?) you control with base power and toughness (\d+)\/(\d+)$/.exec(s))) { const nn = ppNoun(m[1]); if (nn) return { what: 't274', k: 'basePT2', nn, p: +m[2], t: +m[3] }; }
  if (/^the number of colou?rs among permanents you control and spells you'?ve cast this turn$/.test(s)) return { what: 't274', k: 'colorsPermSpells' };
  // t326 (Investigator's Journal: "enters with a number of suspect counters on it equal to the greatest number of creatures a player
  // controls"): the most of those any living player controls (filter.js maxCtlAny)
  if ((m = /^the greatest number of (.+?) a player controls$/.exec(s))) { const nn = ppNoun(m[1]); if (nn) return { what: 't274', k: 'maxCtlAny', nn }; }
  //   'for each creature type among creatures you control' (Valiant Changeling: amount274 crTypes), 'for each different mana
  //   value among cards in your graveyard' (Oskar), 'each counter among players and permanents' (Lumbering Megasloth),
  //   'the total power of the cards exiled this way' (Stitcher Geralf: the exile before it), 'total mana value of cards
  //   milled this way' (Fateful Tempest: the mill before it)
  if ((m = /^for each aura and equipment attached to (?:this creature|it) other than (.+)$/.exec(s))) return { what: 't274', k: 'attachedOther', other: m[1].trim() };   // T326 (Animal Friend)
  if (/^for each creature type among creatures you control$/.test(s)) return { what: 't274', k: 'crTypes', except: null, changelingAll: true };
  if ((m = /^for each different (mana value|power|toughness) among cards in your graveyard$/.exec(s))) return { what: 't274', k: 'gyDistinct', stat: STAT[m[1]] };
  if (/^for each (?:each )?counter among (?:players and permanents|permanents and players)$/.test(s)) return { what: 't274', k: 'allCtrs' };
  if ((m = /^the total (power|toughness|mana value) of the cards exiled this way$/.exec(s))) return { what: 'among', agg: 'total', stat: STAT[m[1]], among: 'exiledThisWay', t22: true };
  if ((m = /^(?:the )?total (power|toughness|mana value) of (?:the )?cards milled this way$/.exec(s))) return { what: 't274', k: 'milledTotal', stat: STAT[m[1]] };
  return null;
}
function moreRead(n) {
  let words = null;
  if (n.kind === 'variable' || (n.kind === 'x' && n.formula)) words = String(n.formula || '');
  else if (n.kind === 'count') {
    const of = n.of || {}, txt = lc(of.text).trim(); if (!txt) return null;
    const ty = (of.types || []).map(lc).filter(t => T274_CT[t]), noun = ty.length === 1 ? ty[0] : null;
    const ctl = of.controller === 'you' ? ' you control' : of.controller === 'opp' ? ' your opponents control' : '';
    // e2 (Sailors' Bane): "for each card you own in exile and in your graveyard that's an instant card, a sorcery card, or a card
    // that has an Adventure" filed as graveyard instants and sorceries with the rest as words: Candlekeep Inspiration's count
    if (of.zone === 'graveyard' && String((of.types || []).map(lc)) === 'instant,sorcery' && /^and cards you own in exile that are instant, sorcery, or have an adventure$/.test(txt)) { const r = readOf({ kind: 'variable', formula: 'the number of cards you own in exile and in your graveyard that are instant cards, are sorcery cards, and/or have an adventure' }); return r && !r.unread ? r : null; }
    else if (noun && /^(?:with |on the battlefield |that |entered )/.test(txt)) words = 'for each ' + noun + (/^entered /.test(txt) ? ' ' + txt : ctl + ' ' + txt);
    else if (noun && /^[a-z]+$/.test(txt)) words = 'for each ' + txt + ' ' + noun + ctl;
    else if (!ty.length && of.controller === 'opp' && /^[a-z]+ counters?$/.test(txt)) words = 'for each ' + txt + ' your opponents have';
    else if (!ty.length && of.controller === 'opp' && /^whose /.test(txt)) words = 'for each opponent ' + txt;
    else if (!ty.length && !of.controller) words = /^(?:for each|the number of) /.test(txt) ? txt : 'for each ' + txt;
    else if (!ty.length && of.controller === 'you' && of.zone === 'graveyard' && /^different (?:mana value|power|toughness) among cards$/.test(txt)) words = 'for each ' + txt + ' in your graveyard';   // T308 (Oskar)
    else if (!ty.length && of.controller === 'you' && of.zone === 'graveyard' && /^cards with an? [a-z]+ ability$/.test(txt)) words = 'the number of ' + txt + ' in your graveyard';   // T308 (Zenith Flare)
    else if (noun && of.controller === 'you' && /^base power and toughness \d+\/\d+$/.test(txt)) words = 'for each ' + noun + ' you control with ' + txt;   // T308 (Duskana)
    else return null;
  } else return null;
  const s = core(words);
  const out = ppRead(s, words, n.kind === 'x', fam274);
  if (!out) return null;
  out.t274 = true;
  return out;
}

// families quantity computes from the fields alone (no older branch needed)
const OWN = [
  r => r.what === 'fixed' || (r.what === 'x' && !r.x),
  r => r.what === 'carry',
  r => r.what === 'votes',
  r => r.what === 'evtPips',
  r => r.what === 'objPips',
  r => r.what === 'sacPips' || r.what === 'wayPips' || r.what === 'minusX' || r.what === 'chosenNum',   // e3e415 (Fiery Bombardment, Phosphorescent Feast)
  r => r.what === 'scryN',
  r => r.what === 'paidEach',
  r => r.what === 'unattachedEqMv',   // e2 (Elminster: "costs {X} less, where X is the number of cards looked at while scrying this way"; filter.js quantity)
  r => r.what === 'lostLifeStart',
  r => r.what === 'enterLifePaid',
  r => r.what === 'stat' && r.of === 'target' && r.stat === 'mv',   // T326 (Fateful Handoff: filter.js quantity, the chosen target's mana value)
  r => r.what === 'chosenColoursOf',
  r => r.what === 'roll',
  r => /^(?:x is )?the number of (?:non-?land )?cards milled this way$/.test(r.base || core(r.words || '')),   // a mill trigger's own card (filter.js quantity0, one event per card)
  r => r.base === 'x',
  r => r.what === 'life',
  r => r.what === 'count' && (r.count === 'party' || (r.count === 'step' && r.step === 'removed')),   // P35b
  r => r.what === 'count' && r.count === 'devoured',   // T255 (filter.js ownAmount)
  r => r.what === 'count' && r.count === 'convoked',   // T213 (Ancient Imperiosaur: filter.js, Game#cast obj.convokedWith)
  r => r.what === 'count' && (r.count === 'spells' || (r.count === 'counters' && (r.of === 'self' || r.of === 'host'))),
  r => r.what === 'stat' && r.of === 'host' && (r.stat === 'power' || r.stat === 'toughness'),   // T326 (Glamdring: filter.js quantity, the source's attachedTo)
  r => r.what === 'count' && r.count === 'turn',   // P35d
  r => r.what === 'count' && r.count === 'step' && !!r.kindF,   // P35e
  r => r.what === 'stat' && (r.of === 'discarded' || r.of === 'sacrificed'),   // P35e
  r => r.what === 'stat' && r.of === 'amassed',   // T85
  r => r.what === 'stat' && !!r.stepStat,   // T255 (filter.js ownAmount)
  r => r.what === 'stat' && r.of === 'self' && r.named,
  r => r.what === 'stat' && ['died', 'exiledWay', 'thatPerm', 'theyExiled', 'beheld'].includes(r.of),   // T6
  r => r.what === 'count' && (r.count === 'oppMax' || (r.count === 'step' && (r.step === 'drawn' || r.step === 'phased')) || r.count === 'attackingThem'),   // T6
  r => r.what === 'pow2',   // T6
  r => r.what === 'exileMaxMv',   // T99
  r => r.what === 'equipMaxMv',   // T326 (Tetsuo, Imperial Champion: filter.js, the source's Equipment)
  r => r.what === 'suspTime',   // T326 (Rose Tyler)
  r => r.what === 'speed' || r.what === 'kicked',   // T139
  r => (r.what === 'count' && (r.count === 'pp' || r.count === 'named' || r.count === 'distinct')) || r.what === 'colours' || (r.what === 'sum' && !r.unread),   // T47 (filter.js ownAmount)
  r => !!r.t22,   // T22 (filter.js ownAmount)
  r => r.what === 'dmgTurn' || r.what === 'diceDistinct',   // T220 (filter.js ownAmount)
  r => r.what === 'attachedSubN' || r.what === 'castModN' || r.what === 'maxDmgTurn' || r.what === 'colorsIt' || r.what === 'dealtWay' || r.what === 'notedMax' || r.what === 'storedMode',   // T326 (filter.js ownAmount)
  r => r.what === 'lifeMax' || (r.what === 'count' && (r.count === 'libSize' || r.count === 'attackingYou')) || (r.what === 'among' && r.attacking),   // T21
  r => r.what === 'castMv',   // T6
  r => r.what === 'castMaxMv',   // T326
  r => r.what === 'wayAmt',   // T198 (filter.js ownAmount)
  r => r.what === 'count' && r.count === 'snowSpent' && !!r.t26,
  r => r.what === 'count' && (r.count === 'subSpent' || r.count === 'markedIt') && !!r.t26,   // c5 (Bat Colony; Whipkeeper: filter.js)
  r => r.what === 'count' && r.count === 'pairSpent' && !!r.t26,   // c5 (Clay Champion, Bladecoil Serpent): each pair of that colour spent on the spell (filter.js obj.spentAs)   // T198: the snow mana spent on the spell (filter.js obj.spentSnow)
  r => r.what === 'endeavor',
  r => r.what === 't274' || !!r.t274,   // T274 (filter.js ownAmount)   // T6 (Reckless Endeavor)
  r => r.what === 'stillExiled',   // T6 (Dragonhawk)
  r => r.what === 'basePow',   // e2 (Curie: filter.js quantity)
  r => /^for each card in target (?:opponent|player)'s hand$/.test(core(r.words || '')),   // T6: Rousing Refrain (effects.js handCountKey: the player is a target, chosen on the stack; filter.js quantity0)
  r => r.what === 'diff' && (r.of === 'spentMv' || r.of === 'powerGap' || r.of === 'baseGap' || r.of === 'ptGap' || r.of === 'lostGap'),   // T6 (T85 ptGap)
  r => r.what === 'among' && /^creatures? sacrificed this way$/.test(r.among || ''),   // T6 (Shadowgrange Archfiend)
  r => r.what === 'among' && /^creatures goaded this way$/.test(r.among || ''),   // T326 (Havoc Eater: effects.js goad ctx.goadedAll)
  r => r.what === 'among' && AMONG.test(r.among),
  r => r.what === 'among' && !!r.tpAmong && AMONG.test(r.among),   // T303
  r => r.what === 'among' && r.among === 'creatures you controlled as you cast this spell',   // T101 (Lifestream's Blessing: Game#cast obj.castCreatures)
  r => /^(?:for each|the number of) colou?rs? of mana spent to cast (?:it|that spell|this spell)$/.test(r.base || core(r.words || '')),   // the payment's colours (Game#settleSpent obj.spentAs)
  r => r.what === 'count' && r.count === 'players' && !r.base && /^(?:each )?(?:opponents?|players?)(?: you have)?$/.test(r.noun || ''),
  r => r.what === 'count' && r.count === 'players' && /^for each (?:opponent|player)$/.test(r.base || '') && /^(?:opponent|player)$/.test(r.noun || ''),   // T139: '1 life for each player' (Benediction of Moons): filter.js ownAmount counts the players
];

function read(n) {
  if (!n || typeof n !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(n, 'rda')) return n.rda;
  let r = readOf(n);
  // (a1172 game 17, Food Fight's granted "… equal to 1 plus the number of permanents named Food Fight you control": a count of all
  // permanents with the name words unread, no amount): the name before "you control" read as the "you control named" form
  { const NM = /\b(the number of|for each) (creatures?|permanents?|artifacts?|lands?) named ([a-z0-9][a-z0-9 ,'-]*?) you control$/i;
    if (r && !r.unread && r.count !== 'named' && NM.test(String(n.formula || ''))) { let r2 = null; try { r2 = readOf(Object.assign({}, n, { formula: String(n.formula).replace(NM, '$1 $2 you control named $3') })); } catch (_) { r2 = null; }
      if (r2 && !r2.unread && r2.count === 'named') r = Object.assign(r2, { words: n.formula }); } }
  if (r && r.unread) { let m = null; try { m = moreRead(n); } catch (_) { m = null; } if (m) r = m; }   // T274
  // e3e415 (Nimbus Champion: "the number of Warriors your team controls"): a Commander table has no teams, so your team is you (810;
  // read/branch.js "if your team controls", filter.js)
  if (r && r.unread && /\byour team controls?\b/i.test(String(n.formula || ''))) { let r2 = null; try { r2 = readOf(Object.assign({}, n, { formula: String(n.formula).replace(/\byour team controls?\b/gi, 'you control') })); } catch (_) { r2 = null; } if (r2 && !r2.unread) r = r2; }
  // b22 (Whiplash, Vengeful Engineer: "the number of Equipment attached to him"): a character card's own pronoun for itself is the "it"
  // of other cards ("his" / "her power": its)
  if (r && r.unread && /\b(?:him|her|his)\b/i.test(String(n.formula || '')) && !/\b(?:his|her) (?:power|toughness)\b/i.test(String(n.formula || ''))) { let r2 = null; try { r2 = readOf(Object.assign({}, n, { formula: String(n.formula).replace(/\bhis\b/gi, 'its').replace(/\bher (?=power|toughness|mana value|controller|owner)/gi, 'its ').replace(/\b(?:him|her)\b/gi, 'it') })); } catch (_) { r2 = null; } if (r2 && !r2.unread && r2.what !== 'special') r = r2; }
  // e3 (Maelstrom Muse): "where X is this creature's power as this ability resolves": counted as it resolves anyway (608.2h), so the
  // words before "as this ability resolves" are the amount
  if (r && (r.unread || r.what === 'special') && /\s+as this ability resolves$/i.test(String(n.formula || ''))) {
    let r2 = null; try { r2 = readOf(Object.assign({}, n, { kind: n.kind === 'x' ? 'variable' : n.kind, formula: String(n.formula).replace(/\s+as this ability resolves$/i, '') })); } catch (_) { r2 = null; }
    if (r2 && !r2.unread && r2.what !== 'special') r = r2; }
  /* c5c34c (Spoils of War): "X is the number of artifact and/or creature cards in an opponent's graveyard as you cast this spell." with
     {X} in the mana cost: the X paid, which Game#castable fixes to that count (an opponent's graveyard of the caster's choice: the most) */
  if (n.kind === 'x' && /^the number of (?:artifact|creature|land|enchantment|instant|sorcery)(?: and\/or (?:artifact|creature|land|enchantment|instant|sorcery))? cards in an opponent's graveyard as you cast this spell$/i.test(String(n.formula || '').trim())) r = { what: 'x', from: 'paid', words: String(n.formula) };
  try { Object.defineProperty(n, 'rda', { value: r, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ }
  return r;
}

// "among" groups quantity counts: "[other] <types or subtypes, and/or> you control"
const AMONG = /^(?:other )?[a-z ,/-]+? you control(?: that entered (?:the battlefield )?this turn| with (?:flying|trample|reach|haste|vigilance|deathtouch|lifelink|menace|first strike|defender))?$/;   // (T326: 'with flying', The Lord of the Eagles: filter.js keeps those with the keyword now)   // (T263: 'that entered this turn', Alena: filter.js keeps those whose enteredTid is this turn's)

const lockOf = kind => (kind === 'static' ? 'continuous' : 'resolve');

const AMOUNT_KEYS = ['n', 'times'];
function walk(effs, kind, fn) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    for (const k of AMOUNT_KEYS) if (e[k] && typeof e[k] === 'object' && typeof e[k].kind === 'string') { const r = read(e[k]); if (r && !r.lock) r.lock = lockOf(kind); if (fn) fn(e, r, k); }
    for (const k of ['sub', 'then', 'else']) if (e[k]) walk([].concat(e[k]), kind, fn);
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk([].concat(o), kind, fn);
  }
}
let EACH_A = null;   // T118: the ability each() is walking (an effect filed with no words of its own: its ability's)
const KINDS = ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities'];
function each(def, fn) {
  for (const k of KINDS) for (const r of def[k] || []) { const a = r && (r.a || r); EACH_A = a; if (a && a.effects) walk(a.effects, (a.kind || (k === 'statics' ? 'static' : k)) === 'static' && def.isPermanent !== false && !(def.types && (def.types.has('instant') || def.types.has('sorcery'))) ? 'static' : 'resolve', fn); }
}
function parse(def) {
  const t = lc(def && def.text); ROUND_TEXT = /\bround (?:all halves |each )?down\b|\bround down each time\b/.test(t) ? 'down' : /\bround (?:all halves |each )?up\b|\bround up each time\b/.test(t) ? 'up' : null;
  // (u: Pride of the Clouds' "+1/+1 for each other creature on the battlefield with flying", Rimefeather Owl's "the number of snow
  // permanents on the battlefield", Squirrel Mob's "for each other Squirrel on the battlefield", each filed as a count with no
  // controller and without the words "on the battlefield": counted as ours only): a count whose own sentence says "for each / the
  // number of <noun> on the battlefield" (nobody's in particular) counts every player's (of.all, filter.js quantity0)
  { const BF = /\b(?:for each|the number of) ([^.;]*?) on the battlefield\b(?! and\b| or\b)([^.;]*)/g, OWN = /\byou control\b|\byour\b|\bopponents?\b|\bthey control\b|\bthat player\b|\bits controller\b/;
    const says = (t, of) => { const w = lc(of.text).trim(), ns = [].concat(of.sub || [], of.types || []).map(x => lc(x));
      let m; BF.lastIndex = 0; while ((m = BF.exec(t))) { if (OWN.test(m[1])) continue; const all = m[1] + ' on the battlefield' + m[2];
        if (w ? all.includes(w) : ns.some(x => new RegExp('\\b' + x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?\\b').test(m[1]))) return true; } return false; };
    // (u: Keep Watch's "Draw a card for each attacking creature", Flurry of Wings' "a 1/1 Bird Soldier for each attacking creature",
    // cast as another player attacks: only the attacking player's creatures attack (506.2), so "attacking / blocking <noun>" with
    // nobody named is any player's)
    const COMBAT = /^(?:other |each )?(?:attacking|blocking)\b/;
    const combat = (t, of) => { const w = lc(of.text).trim(); if (!COMBAT.test(w) || OWN.test(w)) return false; const i = t.indexOf(w);
      return i >= 0 && !/^s?,? (?:you|they|that player|its controller|an opponent|your opponents) controls?\b/.test(t.slice(i + w.length)); };
    if (def && /\b(?:attacking|blocking)\b/.test(lc(def.text))) for (const k of KINDS) for (const r of (def && def[k]) || []) { const a = r && (r.a || r); if (!a || !a.effects) continue;
      const fix = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; const n = e.n;
        if (n && n.kind === 'count' && n.of && !n.of.controller && !n.of.all && (!n.of.zone || n.of.zone === 'battlefield') && (!n.rda || (n.rda.what === 'count' && n.rda.count === 'permanents') || n.rda.what === 'probe') && combat(lc(e.text || a.text || ''), n.of)) n.of = Object.assign({}, n.of, { all: true });
        for (const kk of ['sub', 'then', 'else']) if (e[kk]) fix([].concat(e[kk])); } };
      fix(a.effects); }
    if (def && /\bon the battlefield\b/.test(lc(def.text))) for (const k of KINDS) for (const r of (def && def[k]) || []) { const a = r && (r.a || r); if (!a || !a.effects) continue;
      const fix = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; const n = e.n;
        if (n && n.kind === 'count' && n.of && !n.of.controller && !n.of.all && (!n.of.zone || n.of.zone === 'battlefield') && (!n.rda || (n.rda.what === 'count' && n.rda.count === 'permanents') || n.rda.what === 'probe') && says(lc(e.text || a.text || ''), n.of)) n.of = Object.assign({}, n.of, { all: true });
        for (const kk of ['sub', 'then', 'else']) if (e[kk]) fix([].concat(e[kk])); } };
      fix(a.effects); } }
  // T216: a counted filter that names the card itself ("for each Equipment attached to Kemba", Kemba, Kha Regent): the card's
  // name (whole or the part before the comma) is the source, read as the filter's "this permanent" words (filter.js)
  { const nm = String((def && def.name) || '').split(' // ')[0].trim(), sh = nm.split(',')[0].trim();
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = nm ? new RegExp('\\battached to (?:' + esc(nm) + (sh && sh !== nm ? '|' + esc(sh) : '') + ')(?![\\w\'])', 'i') : null;
    // T220: the same in an Equipment's / Aura's "Equipped creature gets +1/+1 for each Aura and Equipment attached to it" (Thran Power
    // Suit): "it" is the creature it is attached to (filter.js "attached to equipped creature")
    const wear = !!def && (def.isEquipment || def.isAura);
    if (re || wear) for (const k of KINDS) for (const r of (def && def[k]) || []) { const a = r && (r.a || r); if (!a || !a.effects) continue;
      const hostIt = wear && /^(?:equipped|enchanted) creature gets\b/i.test(String(a.text || '').trim());
      const fix = es => { for (const e of es || []) { if (!e || typeof e !== 'object') continue; const n = e.n;
        const itHost = hostIt && n && n.kind === 'count' && n.of && /^attached to it$/i.test(String(n.of.text || '').trim());
        if (itHost && !Object.prototype.hasOwnProperty.call(n, 'rda')) { const CT = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent', 'instant', 'sorcery'], ty = n.of.types || [];
          const sub = ty.filter(x => !CT.includes(String(x).toLowerCase())), ct = ty.filter(x => CT.includes(String(x).toLowerCase()));
          n.of = Object.assign({}, n.of, { text: 'attached to equipped creature' }, sub.length ? { types: ct.length ? ct : undefined, sub: (n.of.sub || []).concat(sub), subAny: true } : {}); if (!n.of.types) delete n.of.types; }
        else if (re && n && n.kind === 'count' && n.of && typeof n.of.text === 'string' && re.test(n.of.text) && !Object.prototype.hasOwnProperty.call(n, 'rda')) { const CT = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent', 'instant', 'sorcery'], ty = n.of.types || [];
          // (the data files the attached kind, a subtype, as a card type: "Equipment", "Aura")
          const sub = ty.filter(x => !CT.includes(String(x).toLowerCase())), ct = ty.filter(x => CT.includes(String(x).toLowerCase()));
          n.of = Object.assign({}, n.of, { text: n.of.text.replace(re, 'attached to this permanent') }, sub.length ? { types: ct.length ? ct : undefined, sub: (n.of.sub || []).concat(sub) } : {}); if (!n.of.types) delete n.of.types; }
        for (const kk of ['sub', 'then', 'else']) if (e[kk]) fix([].concat(e[kk])); } };
      fix(a.effects); } }
  // T274: an Equipment's / Aura's "Equipped creature gets +X/+X, where X is its mana value" (Hedron Matrix), "+1/+1 for each
  // counter on it" (Luxior): "it" is the creature it is attached to (Game#_chars ctx.obj), not the Equipment
  if (def && (def.isEquipment || def.isAura)) for (const r of def.statics || []) { const a = r && (r.a || r); if (!a || !/^(?:equipped|enchanted) (?:creature|permanent) gets\b/i.test(String(a.text || '').trim())) continue;
    for (const e of a.effects || []) { const n = e && e.op === 'pump' && e.n; if (!n || typeof n !== 'object' || Object.prototype.hasOwnProperty.call(n, 'rda')) continue;
      const w = core(n.formula || (n.of && n.of.text) || ''); let m;
      if ((m = /^its (mana value|power|toughness)$/.exec(w))) Object.defineProperty(n, 'rda', { value: { what: 't274', k: 'hostStat', stat: STAT[m[1]], words: w, t274: true }, enumerable: false, writable: true, configurable: true });
      else if ((m = /^for each ([a-z+/0-9-]+ )?counters? on it$/.exec(w))) Object.defineProperty(n, 'rda', { value: { what: 't274', k: 'hostCtrs', kind: m[1] ? m[1].trim() : null, words: w, t274: true }, enumerable: false, writable: true, configurable: true }); } }
  try { each(def, null); } finally { ROUND_TEXT = null; }
  // T79: a count the data filed with no words and no player ("the number of artifacts they control" as artifacts, anyone's:
  // Ancient Runes dealt 0) while the effect's own words count the player the effect is about: read those words (ppRead)
  each(def, (e, r, k) => {
    if (k !== 'n' || !r || r.what !== 'count' || !e.n || e.n.kind !== 'count') return;
    // T118: also the data's sum over every opponent ({controller:'opp'}, with or without words) where the effect's words count
    // ONE player ("a Treasure token for each artifact that player controls", Cavern-Hoard Dragon; "+1/+0 for each land defending
    // player controls", Coastline Marauders; "cards in that player's hand"): 109.5 / 506.2, the player the effect is about
    if (e.n.of && e.n.of.text && (/^each_(?:player|opponent)$/.test((e.target && e.target.who) || '') || /^each (?:player|opponent)\b/.test(lc(e.text)))) return;   // (an 'each player …' effect counts per player itself: Omen of Fire)
    if (e.n.of && e.n.of.text && !/^(?:[a-z ,\/-]+ )?(?:that player|they|that opponent|defending player) controls?$/i.test(String(e.n.of.text).trim())
      && !/^(?:[a-z]+ )?cards? in (?:their|that player's|that opponent's|defending player's) (?:hand|graveyard|library)$/i.test(String(e.n.of.text).trim())) return;   // (T326: Search Warrant's "cards in that player's hand")
    const m = /\b(?:equal to )?((?:the number of|for each) [a-z ,\/-]+? (?:they control|that player controls|that opponent controls|defending player controls)|(?:the number of|for each) (?:[a-z]+ )?cards? in (?:their|that player's|that opponent's|defending player's) (?:hand|graveyard|library))\b/.exec(lc(e.text || (!e.text && EACH_A && (EACH_A.effects || []).filter(x => x && x.n).length === 1 ? EACH_A.text : '')));
    if (!m) return;
    const pp = ppRead(core(m[1].replace(/(?:that opponent|defending player) controls$/, 'that player controls').replace(/in (?:that player's|that opponent's|defending player's) /, 'in their ')), m[1], false);
    e.n.rda = pp ? Object.assign(pp, { lock: r.lock, t47: true }) : Object.assign({}, r, { unread: m[1] });
  });
  // T326: "For each artifact or creature card in target opponent's graveyard, add {C} and you gain 1 life" (Spoils of Evil): the
  // data counts every opponent's graveyard; the words count the one target player's (filter.js pp 'player': the ability's one
  // target player, ctx.tpPick)
  each(def, (e, r, k) => {
    if (k !== 'n' || !r || r.what !== 'count' || r.t47 || !e.n || e.n.kind !== 'count' || !e.target || !/^target_(?:opponent|player)$/.test(e.target.who || '')) return;
    if (e.n.of && e.n.of.text) return;
    const m = /^(for each|the number of) ((?:[a-z]+ or )?[a-z]+ )?cards? in target (?:opponent|player)'s (graveyard|hand|library)\b/.exec(lc(e.text || '').replace(/^.*?\b(?=for each|the number of)/, ''));
    if (!m) return;
    const pp = ppRead(m[1] + ' ' + (m[2] || '') + 'cards in their ' + m[3], m[0], false);
    if (pp) e.n.rda = Object.assign(pp, { lock: r.lock, t47: true });
  });
  // T326: "Destroy target land, then ~ deals damage to that land's controller equal to the number of land cards in that player's
  // graveyard" (Roiling Terrain): the data's "that land's controller's graveyard" is the controller of the permanent the ability
  // targeted, as it last existed (filter.js pp 'thatCtl')
  each(def, (e, r, k) => {
    if (k !== 'n' || !r || r.what !== 'count' || !e.n || !e.n.of || !/^that (?:land|creature|artifact|enchantment|permanent)'s controller's (?:graveyard|hand|library)$/i.test(String(e.n.of.text || '').trim())) return;
    const m = /\bthe number of (?:(creature|artifact|enchantment|land|instant|sorcery|planeswalker) )?cards? in that player's (graveyard|hand|library)\b/.exec(lc(e.text || ''));
    if (!m || !/\bto that (?:land|creature|artifact|enchantment|permanent)'s controller\b/.test(lc(e.text || ''))) return;
    e.n.rda = { what: 'count', count: 'pp', zone: m[2], who: 'thatCtl', cardType: m[1] || null, words: m[0], lock: r.lock, t47: true };
  });
  // T326: "Destroy all creatures target opponent controls. Angrath deals damage to that player equal to their total power" (Angrath,
  // Minotaur Pirate): "their" is the creatures the destroy before it destroyed, as they last existed (filter.js wayAmt destroyedPow)
  each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'atkSubjPower' && /\bdestroy all creatures [^.]*\. [^.]*\bequal to their total power\b/.test(t)) e.n.rda = { what: 'wayAmt', k: 'destroyedPow', words: r.words || 'their total power', lock: r.lock }; });
  // T184: "the total mana value of those cards" is the milled cards only where the card says "mill N cards, then …" before it
  // (Combustible Gearhulk); anywhere else (Command the Dreadhorde's targets) it stays unread
  // T222: "choose any number of target … cards in graveyards. … the total mana value of those cards. Put them onto the battlefield"
  // (Command the Dreadhorde): the targets the return before it moved (ctx.last), as they are now
  each(def, (e, r, k) => { if (r && r.among === 'milledThose' && !r.unread && /\btarget [a-z /-]+ cards in graveyards\b[^.]*\.[^.]*\btotal mana value of those cards\.\s*put them onto the battlefield\b/.test(t)) r.among = 'lastThose'; });
  each(def, (e, r, k) => { if (r && r.what === 'gyLeftMaxMv' && !r.unread && !/(?:^|\n)whenever one or more cards leave your graveyard, [^.]*\bthe greatest mana value among those cards\b/.test(t)) r.unread = 'the greatest mana value among those cards'; });   // (e2 Amzu)
  each(def, (e, r, k) => { if (r && r.among === 'milledThose' && !r.unread && !/\bmill (?:a|one|two|three|four|five|x|\d+) cards?, then [^.]*\btotal mana value of those cards\b/.test(t)) r.unread = 'the total mana value of those cards'; });
  // T173: "Put a +1/+1 counter on this creature for each creature card exiled this way" filed as a count with no words (types,
  // zone exile: Malanthrope counted creature cards in its controller's exile, 0): the effect's own words, what the step before
  // it did (P35e/P35f step 'exiled' / 'revealed' / 'discarded' / 'milled', of that kind)
  each(def, (e, r, k) => {
    // (T326, Rofellos's Gift: the data's count of green cards in hand with the words "revealed this way" and no step: counted the
    // hand, not the cards revealed)
    const wayOnly = e.n && e.n.of && /^(?:discarded|revealed|exiled|milled) this way$/i.test(String(e.n.of.text || '').trim()) && r && r.count === 'step' && !r.step;
    if (k !== 'n' || !r || r.what !== 'count' || (r.count === 'step' && !wayOnly) || !e.n || e.n.kind !== 'count' || (e.n.of && e.n.of.text && !wayOnly)) return;
    const m = /\bfor each ([a-z -]+?) (?:discarded|revealed|exiled|milled) this way\b/.exec(lc(e.text)); if (!m) return;
    const fc = family(core(m[0])); if (fc && fc.what === 'count' && fc.count === 'step') e.n.rda = Object.assign(fc, { words: m[0], lock: r.lock, t173: true });
  });
  // T342: "Add one mana of that color for each charge counter on Queen's Diamond" filed as a count of permanents NAMED "charge
  // counter" (it counted the Diamond itself: one mana for any number of counters). A name that is a counter kind is the counters:
  // where the effect's (or its ability's) words say "for each <kind> counter on <this card's name / this permanent / it>", the
  // counters of that kind on the source (122.1), as moreFamily reads the same words
  { const nm = String((def && def.name) || '').split(' // ')[0].trim().toLowerCase(), sh = nm.split(',')[0].trim();
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    each(def, (e, r, k) => {
      if (k !== 'n' || !e.n || e.n.kind !== 'count' || !e.n.of || e.n.of.text || Object.prototype.hasOwnProperty.call(e.n, 'rdaT342')) return;
      const cm = /^([a-z+/0-9-]+ )?counters?$/.exec(lc(e.n.of.named).trim()); if (!cm || !nm) return;
      const kind = cm[1] ? cm[1].trim() : null, words = lc(e.text || (EACH_A && EACH_A.text) || '');
      const m = new RegExp('\\bfor each ' + (kind ? esc(kind) + ' ' : '') + 'counter on (?:' + esc(nm) + (sh && sh !== nm ? '|' + esc(sh) : '') + '|this (?:artifact|creature|enchantment|land|permanent|spacecraft|vehicle)|it|~)(?![\\w\'])').exec(words);
      if (!m) return;
      e.n.rda = { what: 'count', count: 'counters', of: 'self', kind, lki: true, named: true, words: m[0], lock: r && r.lock, t342: true };
    }); }
  // P35f: a replacement's "for each card revealed / exiled this way" ("As this creature enters, you may reveal …. It enters with
  // a counter for each card revealed this way", Arsenal Thresher): the reveal is another replacement with no shared record: unread
  // and so is a cost reduction's (the exile is a cost paid before any record: March of Otherworldly Light) and a mana
  // ability's (Metalworker: no resolution record)
  const stepUnread = (e, r) => { if (r && r.what === 'count' && r.count === 'step' && (r.step === 'revealed' || r.step === 'exiled') && !r.unread) r.unread = r.words || 'cards revealed / exiled this way'; };
  // (trip3 Mimeoplasm, Revered One: "As ~ enters, exile up to X creature cards from your graveyard. It enters with three +1/+1 counters
  // on it for each creature card exiled this way": the exile is the same record's step before it, run in the same resolution, Game#_entered)
  const sameRec = (L, e) => { const i = L.indexOf(e); return i > 0 && L.slice(0, i).some(x => x && x.op === 'exile' && !/\binstead\b/i.test(String(x.text || ''))); };
  for (const rr of def.replacements || []) { const a = rr && (rr.a || rr); if (a && a.effects) walk(a.effects, 'resolve', (e, r) => { if (r && r.step === 'exiled' && sameRec(a.effects, e)) return; stepUnread(e, r); }); }
  // (T76: not a mana ability Game#sources counts itself: "Reveal any number of artifact cards in your hand. Add {C}{C} for each
  // card revealed this way", read/add_mana.js revealHand)
  const rvh = new Set(); for (const rec of def.manaAbilities || []) { const a = rec && (rec.a || rec); let rm = null; try { rm = a && require('./add_mana').ability(a); } catch (_) { rm = null; } if (rm && rm.revealHand) for (const e of a.effects || []) rvh.add(e); }
  // (T222: an add_mana in an ability that is not a mana ability (a loyalty ability with a target, Quintorius Kand's −6: 605.1a) resolves
  // after the exile before it, with its record (ctx.exiled): only a mana ability's is unread)
  const manaE = new Set(); for (const rec of def.manaAbilities || []) { const a = rec && (rec.a || rec); for (const e of (a && a.effects) || []) manaE.add(e); }
  const nonMana = new Set(); for (const a of def.abilities || []) if (a && a.kind === 'activated' && /\btarget\b/i.test(String(a.text || '')) && !(a.effects || []).some(e => manaE.has(e))) for (const e of a.effects || []) nonMana.add(e);
  each(def, (e, r) => { if ((e.op === 'cost_reduction' || (e.op === 'add_mana' && !nonMana.has(e))) && !rvh.has(e)) stepUnread(e, r); });
  // T76: "Equipped creature gets +1/+1 for each counter on it" (Luxior, Giada's Gift): "it" is the equipped / enchanted
  // permanent the static applies to, not the Equipment (filter.js quantity: of 'host', the source's attachedTo)
  for (const rec of def.statics || []) { const a = rec && (rec.a || rec); if (!a || !/^(?:equipped|enchanted) (?:creature|permanent)$/i.test(String((a.applies_to || {}).text || '').trim())) continue;
    for (const e of a.effects || []) { if (!e || e.op !== 'pump' || !e.n) continue; const r = read(e.n); if (r && r.what === 'count' && r.count === 'counters' && r.of === 'self' && /\bcounters? on it$/i.test(String(r.words || ''))) r.of = 'host'; } }
  // T180: "you mill X cards, … and that player loses life equal to the total mana value of those cards" (Palantír of Orthanc):
  // the cards that mill put into the graveyard (filter.js 'gyWay', ctx.milled)
  if (/\bmill (?:x|\w+) cards?\b[^.]*\band (?:that player|they|target opponent) loses? life equal to the total mana value of those cards\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && e.op === 'lose_life' && /^(?:equal to )?the total mana value of those cards$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'among', agg: 'total', stat: 'mv', among: 'gyWay', t22: true, words: e.n.formula, lock: r.lock }; });
  // T180: "If target player has fewer than nine poison counters, they get a number of poison counters equal to the difference"
  // (Vraska, Betrayal's Sting): N minus that player's counters of the kind (filter.js quantity 'tpCounters')
  { const m = /\bif target player has fewer than (\w+) ([a-z]+) counters, they get a number of \2 counters equal to the difference\b/.exec(t);
    const N = m && ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }[m[1]] || (/^\d+$/.test(m[1]) ? +m[1] : null));
    if (N) each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && e.op === 'put_counter' && e.counter_kind === m[2] && /^(?:a number of \w+ counters )?(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'tpCounters', n: N, kind: m[2], words: e.n.formula, lock: r.lock }; }); }
  // T175: "Discover 10. If the discovered card's mana value is less than 10, create a number of tapped Treasure tokens equal to the
  // difference." (Hit the Mother Lode): N minus the discovered card's mana value (effects.js discover: ctx.discovered)
  { const dm = /\bdiscover (\d+)\. if the discovered card'?s mana value is less than (\d+), [^.]*\bequal to the difference\b/.exec(t);
    if (dm && dm[1] === dm[2]) each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'discoverGap', n: +dm[1], words: e.n.formula, lock: r.lock }; }); }
  // T326 (Drizzt Do'Urden): "if it had power greater than Drizzt's power, put a number of +1/+1 counters on Drizzt equal to the
  // difference": the dying creature's power minus this one's (filter.js evtPowGap)
  if (/\bif it had power greater than [a-z0-9' .-]+?'s power, [^.]*\bequal to the difference\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'evtPowGap', words: e.n.formula, lock: r.lock }; });
  // T326 (Waking the Trolls): "If they control fewer lands than you, you create a number of … equal to the difference": the gap that
  // condition measured (filter.js ctx.condDiff, set as the condition is checked)
  if (/\bif they control fewer lands than you, [^.]*\bequal to the difference\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'cond_diff', words: e.n.formula, lock: r.lock }; });
  // T6: "if the amount of mana spent to cast it was less than its mana value, target opponent loses life equal to the difference"
  // (Ancient Cellarspawn): the spell's mana value minus the mana spent on it (the trigger's spell, Game#settleSpent manaSpent)
  if (/\bif the amount of mana spent to cast it was less than its mana value\b[^.]*\bequal to the difference\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'spentMv', words: e.n.formula, lock: r.lock }; });
  // T191: "if that player lost less than 8 life this turn, they lose life equal to the difference" (Lolth's emblem): N minus the
  // life that player (the trigger's player) lost this turn (filter.js quantity: Game#lostThisTurn; the condition: read/branch.js)
  { const lm = /\bif that player lost less than (\w+) life this turn, (?:they|that player) loses? life equal to the difference\b/.exec(t);
    if (lm && num(lm[1]) != null) each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && e.op === 'lose_life' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'lostGap', n: num(lm[1]), words: e.n.formula, lock: r.lock }; }); }
  // T6: "tap target creature defending player controls. If that creature has greater power than this creature, put a number of
  // +1/+1 counters on this creature equal to the difference" (Conformer Shuriken): the target's power minus this creature's
  if (/\btap target creature [^.]*\. if that creature has greater power than this creature, put a number of \+1\/\+1 counters on this creature equal to the difference\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && e.op === 'put_counter' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'powerGap', words: e.n.formula, lock: r.lock }; });
  // T6: "for each creature you control with power greater than that creature's base power, put a number of +1/+1 counters on that
  // creature equal to the difference" (Sovereign Okinec Ahau): that creature's power minus its base power (ctx.eachObj)
  if (/\bfor each creature you control with power greater than that creature's base power, put a number of \+1\/\+1 counters on that creature equal to the difference\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && e.op === 'put_counter' && /^(?:equal to )?the difference$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'diff', of: 'baseGap', words: e.n.formula, lock: r.lock }; });
  // T173: "Draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power" (Felothar the
  // Steadfast: "its" was the source's own power): in one ability whose sentence names "the sacrificed <noun>'s <stat>", a later
  // "its <stat>" in that sentence is the sacrificed permanent's too (filter.js stat of 'sacrificed', as it last existed)
  for (const k of KINDS) for (const rec of def[k] || []) { const a = rec && (rec.a || rec); if (!a || !a.effects) continue;
    if (!/\bthe sacrificed (?:creature|permanent|artifact)'s (?:power|toughness|mana value)\b[^.]*\bits (?:power|toughness|mana value)\b/i.test(String(a.text || ''))) continue;
    walk(a.effects, 'resolve', (e, r, kk) => { if (kk === 'n' && r && r.what === 'stat' && r.of === 'it' && /^(?:equal to )?its (?:power|toughness|mana value)$/.test(lc(e.n.formula).trim())) e.n.rda = Object.assign({}, r, { of: 'sacrificed', t173: true }); }); }
  // T255: the same for "that card's <stat>, ... its <stat>" in one sentence ("you gain life equal to that card's toughness, lose
  // life equal to its power", Sapling of Colfenor: "its" was the source's own power): the card the step before acted on (stepStat)
  for (const k of KINDS) for (const rec of def[k] || []) { const a = rec && (rec.a || rec); if (!a || !a.effects) continue;
    if (!/\b(?:that|the) card's (?:power|toughness|mana value)\b[^.]*\bits (?:power|toughness|mana value)\b/i.test(String(a.text || ''))) continue;
    let seen = false;
    walk(a.effects, 'resolve', (e, r, kk) => { if (kk !== 'n' || !r || r.what !== 'stat') return; if (r.stepStat) { seen = true; return; }
      if (seen && r.of === 'it' && /^(?:equal to )?its (?:power|toughness|mana value)$/.test(lc(e.n.formula).trim())) e.n.rda = Object.assign({}, r, { of: 'that', stepStat: true, t255: true, base: undefined }); }); }
  // T6: "Roll two d12 and choose one result. ~ deals damage equal to that result to each creature. Then create a number of
  // Treasure tokens equal to the other result." (Reckless Endeavor): two d12 rolled as the damage is worked out, its controller
  // chooses which is the damage (pilot.chooseEndeavor), the Treasures are the other (filter.js ctx.endeavor)
  if (/^roll two d12 and choose one result\. [^.]* deals damage equal to that result to each creature\. then create a number of treasure tokens equal to the other result\.?$/.test(t))
    each(def, (e, r, k) => { if (k !== 'n' || !r || r.what !== 'special') return; const f = lc(e.n.formula).trim();
      if (e.op === 'damage' && /^that result(?: \(chosen d12 roll\))?$/.test(f)) e.n.rda = { what: 'endeavor', which: 'chosen', sides: 12, words: e.n.formula, lock: r.lock };
      if (e.op === 'create_token' && /^the other result(?: \(unchosen d12 roll\))?$/.test(f)) e.n.rda = { what: 'endeavor', which: 'other', sides: 12, words: e.n.formula, lock: r.lock }; });
  // e2 (Grave Endeavor): the same two dice for any other pair of amounts ("… +1/+1 counters on it equal to that result. Then each
  // opponent loses X life …, where X is the other result"): "that result" the chosen roll, "the other result" the other one
  { const gm = /^roll two d(\d+) and choose one result\. /.exec(t);
    if (gm && /\bthat result\b/.test(t) && /\bthe other result\b/.test(t) && !/^roll two d12 and choose one result\. [^.]* deals damage equal to that result to each creature\./.test(t))
      each(def, (e, r, k) => { if (k !== 'n' || !e.n || (e.n.rda && e.n.rda.what === 'endeavor')) return; const f = lc(e.n.formula).trim();
        if (/^(?:a number of [^ ]+ counters )?(?:equal to )?that result$/.test(f)) e.n.rda = { what: 'endeavor', which: 'chosen', sides: +gm[1], words: e.n.formula, lock: r && r.lock };
        else if (/^(?:equal to )?the other result$/.test(f)) e.n.rda = { what: 'endeavor', which: 'other', sides: +gm[1], words: e.n.formula, lock: r && r.lock }; }); }
  // e2 (Spry and Mighty: "Choose exactly two creatures you control. You draw X cards and the chosen creatures get +X/+X …, where X is
  // the difference between the chosen creatures' powers"): the two the pump's choice holds (filter.js chosen_diff)
  if (/^choose exactly two creatures you control\. /.test(t))
    each(def, (e, r, k) => { if (k !== 'n' || !e.n) return; if (/^the difference between the chosen creatures' powers$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'chosen_diff', stat: 'power', words: e.n.formula, lock: r && r.lock }; });
  // T6: "Whenever a creature … is dealt excess [noncombat] damage, <it> deals damage equal to the excess …" (Toralf): the
  // trigger's own amount (read/trigger_damage.js excess form: damage-events.js gives the event the excess as its amount)
  if (/^whenever [^.]* is dealt excess (?:noncombat |combat )?damage, [^.]*\bdeals damage equal to the excess\b/.test(t))
    each(def, (e, r, k) => { if (k === 'n' && r && r.what === 'special' && e.op === 'damage' && /^(?:damage )?equal to the excess$/.test(lc(e.n.formula).trim())) e.n.rda = { what: 'carry', t6: true, words: e.n.formula, lock: r.lock }; });
}

// T85: "you draw X cards and you lose X life, where X is the number of Demons you control" (Be'lakor), "deals X damage …
// and half X damage, rounded up, to you, where X is the number of Mountains you control" (Eternal Flame): the data files
// such an X as a bare {kind:'x'} (or 'X', 'half X damage, rounded up'), which reads as X PAID: 0 for a creature, a land
// or a trigger nobody paid X for (107.3c: X is the ability's own definition). Before the part readers: when the ability's
// words define X and nothing lets X be chosen (no {X} in the mana cost, no X in the activation cost or an additional
// cost), the definition is written into the amount; a definition this reader cannot count then reads as unread (a gap).
function defineX(def) {
  if (!def || (def.cost && def.cost.x)) return;
  const KS = ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities'];
  const seen = new Set();
  for (const k of KS) for (const r of def[k] || []) {
    const a = r && (r.a || r); if (!a || seen.has(a) || !a.effects) continue; seen.add(a);
    const t = String(a.text || '');
    const m = /\bwhere X is ([^.]+?)(?:, and Y is [^.]*)?(?:\.|$)/.exec(t); if (!m) continue;
    const words = m[1].trim(); if (/\bX\b/.test(words) || /^(?:less|greater|more)\b/i.test(words)) continue;
    const head = t.split(/:/)[0];
    if (/:/.test(t) && /\bX\b/.test(head)) continue;                       // "Sacrifice X …:", "−X:", "remove X counters:"
    if (/\badditional cost\b[^.]*\bX\b/i.test(t) || /\{X\}/.test(t)) continue;
    if (/\bpays? X\b/i.test(t)) continue;
    if (/\bwhen you do\b/i.test(t)) continue;                                  // a reflexive trigger carries its X (ctx.x: Minsc & Boo)                                      // "you may pay X life, where X is …": the payment's X (ctx.x)
    const fix = e => {
      for (const key of AMOUNT_KEYS) { const n = e[key]; if (!n || typeof n !== 'object') continue;
        const f = n.formula == null ? '' : String(n.formula).trim();
        let nf = null;
        if ((n.kind === 'x' && (!f || /^x$/i.test(f))) || (n.kind === 'variable' && /^x$/i.test(f))) nf = 'X, where X is ' + words;
        else { const w = /^(half|twice|double|triple|two times|three times) X(?: (?:damage|life|cards?))?(, rounded (?:up|down))?$/i.exec(f); if (w) nf = w[1].toLowerCase() + ' ' + words + (w[2] || ''); }
        if (!nf) continue;
        n.formula = nf; if (n.kind !== 'x') n.kind = 'variable';
        if (Object.prototype.hasOwnProperty.call(n, 'rda')) delete n.rda;
      }
      for (const kk of ['sub', 'then', 'else']) if (e[kk]) [].concat(e[kk]).forEach(x => x && typeof x === 'object' && fix(x));
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) [].concat(o).forEach(x => x && typeof x === 'object' && fix(x));
    };
    for (const e of a.effects) if (e && typeof e === 'object') fix(e);
  }
}

// Parts whose handler takes its number from filter.js quantity and whose reader leaves the amount's words to this one: an
// unread amount makes the effect unread (the handler records the gap; the lock gives words:<op>). Added part by part, each
// part's table run after (P34: a generic mark broke the parts that read their sentence whole).
// (pump reads its counted amounts with its sentence, "strife counter on this enchantment": its own reader decides; draw, damage,
// gain_life / lose_life mark their own 'draw amount: …' / 'amount: …')
const MARK = { put_counter: rd => rd.form === 'put' || rd.form === 'enters_with', create_token: rd => rd.form === 'make',
  mill: rd => rd.form === 'mill' && rd.n === 'data', scry: rd => rd.form === 'scry', surveil: rd => rd.form === 'surveil' };   // P46   // draw, damage, gain_life / lose_life read their amount themselves (rd.unread 'draw amount: …')
function mark(def) {
  each(def, (e, r, k) => {
    if (k !== 'n' || !r || !r.unread || !MARK[e.op]) return;
    // the part reader's own amount (create_token's rd.n), and words that are no amount family at all ("a +1/+1 counter",
    // "Devour 2", "explore": the data's words for the part's own reading) are the part reader's
    if (r.what === 'special') return;
    if (e.rd && e.rd.n && e.rd.n !== e.n) { const r2 = read(e.rd.n); if (!r2 || !r2.unread) return; }
    if (e.rd && typeof e.rd === 'object' && !e.rd.unread && MARK[e.op](e.rd)) e.rd.unread = 'amount: ' + r.unread;
  });
}

module.exports = { AMONG, read, parse, mark, defineX, lockOf, core, unwrap, family, probe, MARK, ppFamily, ppRead };
