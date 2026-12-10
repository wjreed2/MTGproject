'use strict';
// The branch part (P7): the words of a condition ("if you do", "if this spell was kicked", "if you control three or more
// artifacts", "if you gained life this turn", "otherwise", …), read ONCE into plain fields on the condition (cond.rd). The
// evaluator (filter.js condition → evalRd) reads cond.rd only, and effects.js runList reads its flow from it ("otherwise",
// "instead", "if you do" after a "you may pay").
//
// cond.rd = { k, … } where k is one of:
//   may          "you may …" (the may is asked where the effect runs; as a condition it holds)
//   did          "if you do" / "when you do" / "if they do" / "if a player does" (neg: "if you don't" / "if you can't" /
//                "if they don't" …): the action just before it was done (ctx.prevDid). when: a reflexive "when you do" (603.12)
//   otherwise    the other arm of the condition just before it
//   paid         a fact of how this spell was cast: what = kicked | bargained | gift | madness | freerunning | harmonize |
//                impending | offspring | foretold | escaped; neg: "wasn't kicked", "if the gift wasn't promised", "unless it escaped"
//   cast_from    zone = graveyard | exile | hand; neg: "anywhere other than your hand", "if you didn't cast it from your hand"
//   cast_main    "if you cast this spell during your main phase" (addendum)
//   commander    "if you control a commander (as you cast this spell)" (903.3d)
//   opp_cast_colour  an opponent has cast a spell of one of `cols` this turn; control_colour: you control a permanent of one
//                of `cols`; control_kw: you control a permanent / creature (what) with keyword kw
//   mana_spent   n: "if N or more mana was spent to cast it" (neg: "unless …")
//   gy_count     your graveyard: n (none: no), words (card kinds, or: "and/or"): "seven or more cards", "three or more
//                instant and/or sorcery cards", "no cards"
//   gy_types     n card types among cards in your graveyard (delirium: 4)
//   gy_mvs       n mana values among cards in your graveyard
//   opp_gy       an opponent has n or more cards in their graveyard
//   hand         your hand: cmp (>= <= = < >), n
//   control      you control <clause> (counted by the filter part's controlClause)
//   control_or   you control n or more of subtype a and/or b
//   opp_more     an opponent controls more <what> than you (lands)
//   life         your life: cmp, n
//   opp_life     an opponent has n or less life
//   life_start   your life is less than your starting life total; more: at least n more than it
//   turn         this turn's history: what = attacked | died | gained | opp_lost | player_lost | lost_none | no_spell |
//                token | land_entered | sacrificed (word); n (at least); neg ("unless you attacked this turn")
//   your_turn    it's your turn (neg: "unless it's your turn")
//   monarch      who = you | not_you | opp
//   blessing     you have the city's blessing (neg: "unless")
//   party        you have a full party
//   dungeon      you've completed a dungeon
//   x            X: cmp, n ("if X is 5 or more")
//   flip         a coin flip: win (or lose); n: at least that many wins
//   discarded    the card just discarded (ctx.discarded) is a <type> card (neg: a non<type> card); type null: any card
//   card_type    the card this ability just handled is (neg: is not) a <type> card: type
//   pt           its / this creature's / that creature's power or toughness: who (its | this | that), stat, cmp, n
//   text         not one of the above: still read by the older text path in filter.js condition (NOT this part's fields)
// and on every rd: instead (the condition's own words say "instead").
// The flow words of an effect (insteadOf: its words or its lone sub's say "instead") are read here too.

const lc = s => String(s == null ? '' : s).toLowerCase();
const WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };
const num = w => (WORD[w] != null ? WORD[w] : /^\d+$/.test(w || '') ? +w : null);
// (an ability word before the condition is only a name: "Metalcraft — If you control three or more artifacts", 207.2c)
const norm = t => lc(t).trim().replace(/[.,]$/, '').replace(/^(?!addendum\b)[a-z][a-z' -]*? — (?=if |as long as |unless |there |you )/, '');

// [pattern, builder(match, text) -> rd | null]. First match wins; a builder returning null passes on to the next.
const READ = [
  [/^(?:you may|may )|^may$/, () => ({ k: 'may' })],
  // P41: "If it doesn't have suspend, it gains suspend" — the card this ability just exiled (Game#hasSuspend)
  [/^if (?:it|that card) doesn'?t have suspend$/, () => ({ k: 'no_suspend' })],
  // P19 (was E5): "if this card is in your graveyard [with three or more creature cards above it]" — the ability's own card,
  // where it is now (Nether Shadow, Ichorid, Loathsome Troll)
  [/^(?:if|as long as) (?!(?:a|an|no|one|that|another|each|target|any)\b)(?:this card|this creature|[a-z0-9 ,'-]+?) is in your graveyard(?: with (\w+) or more (creature )?cards above it)?$/, m => ({ k: 'self_in_gy', above: m[1] ? num(m[1]) : null, aboveKind: m[2] ? 'creature' : null })],
  // ---- did / didn't
  [/^if this card is the only creature card in your graveyard$/, () => ({ k: 'self_in_gy', onlyCreature: true })],   // Nether Spirit
  [/^(if|when) (you do|a player does|they do|that player does|an opponent does)\b/, m => ({ k: 'did', when: m[1] === 'when', who: m[2].split(' ')[0] })],
  [/^if (they|that player|he or she) (?:don'?t|doesn'?t)\b/, m => ({ k: 'did', neg: true, who: m[1] })],
  [/^if you can'?t$/, () => ({ k: 'did', neg: true, who: 'you', cant: true })],
  // a die's result as changed (Deck of Many Things: "If the result is 0 or less"); Chaos Dragon's "if one or more opponents had the highest result"
  [/^if the result is (\d+) or (less|greater|more)$/, m => ({ k: 'die_result', n: +m[1], op: m[2] === 'less' ? '<=' : '>=' })],
  [/^if one or more opponents had the highest result$/, () => ({ k: 'opp_highest' })],
  [/^if it'?s the first combat phase of your turn$/, () => ({ k: 'first_combat_yours' })],   // Tifa, Martial Artist
  [/^if it'?s suspected$/, () => ({ k: 'target_suspected' })],             // Agrus Kos: the creature the branch's own effect targets
  [/^if this creature is suspected$/, () => ({ k: 'self_suspected' })],    // Frantic Scapegoat
  [/^if you don'?t\b/, () => ({ k: 'did', neg: true, who: 'you' })],
  [/^if no one does\b/, () => ({ k: 'did', neg: true, who: 'no' })],   // Browbeat, Book Burning (P6): no player had it deal damage to them
  [/^otherwise\b/, () => ({ k: 'otherwise' })],
  // P13: "If that creature dies this way" (Saw in Half), "If a creature is destroyed this way" (Noxious Gearhulk): what the
  // destroy before it actually put into a graveyard (not a target that was indestructible, regenerated or shielded)
  [/^(?:then )?if (?:that creature|it|that permanent|that land|a creature|a permanent|an? (?:creature|permanent|artifact|enchantment|land)) (?:dies|is destroyed|is put into a graveyard) this way$/, () => ({ k: 'died_way' })],
  // ---- facts of how the spell was cast
  [/^if this spell'?s (freerunning|harmonize|impending) cost was paid$/, m => ({ k: 'paid', what: m[1] })],
  [/^(?:then )?if (?:this spell|it|this creature|[a-z][a-z' ,-]*?) (?:was|is) bargained$|^if it'?s bargained$/, () => ({ k: 'paid', what: 'bargained' })],
  [/^(?:you may promise an opponent a gift as you cast this spell\. if you do|if the gift was promised|if the gift wasn'?t promised)$/, (m, t) => ({ k: 'paid', what: 'gift', neg: /wasn'?t/.test(t) })],
  [/^if (this spell'?s|its) madness cost was paid$/, () => ({ k: 'paid', what: 'madness' })],
  [/^if (?:you paid the offspring cost|it was cast with its offspring cost paid)$/, () => ({ k: 'paid', what: 'offspring' })],
  [/^if this spell was foretold$/, () => ({ k: 'paid', what: 'foretold' })],
  [/^(unless|if) it escaped$/, m => ({ k: 'paid', what: 'escaped', neg: m[1] === 'unless' })],
  [/\bkicked\b/, (m, t) => ({ k: 'paid', what: 'kicked', neg: /\b(?:wasn'?t|was not|not) kicked\b|\bunkicked\b/.test(t) })],
  [/^if this spell was cast from (?:a |your )?(graveyard|exile)$/, m => ({ k: 'cast_from', zone: m[1] })],
  [/^if this spell was cast from your hand$/, () => ({ k: 'cast_from', zone: 'hand' })],
  [/^if this spell was cast from anywhere other than your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true })],
  [/^if you didn'?t cast it from your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true, own: true })],
  [/^(?:addendum — )?if you cast this spell during your main phase$/, () => ({ k: 'cast_main' })],
  [/^if you control a commander(?: as you cast this spell)?$/, () => ({ k: 'commander' })],
  // "if an opponent has cast a blue or black spell this turn" (Veil of Summer); "if you control a green or blue permanent"
  // (Hungering Yeti); "if you control a permanent with flash" (Mutual Destruction)
  [/^if an opponent has cast an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spell this turn$/, m => ({ k: 'opp_cast_colour', cols: [m[1], m[2]].filter(Boolean).map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]) })],
  [/^if you control an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? permanent$/, m => ({ k: 'control_colour', cols: [m[1], m[2]].filter(Boolean).map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]) })],
  [/^if you control an? (permanent|creature) with (flash|flying|haste|trample|deathtouch|lifelink|vigilance|reach|menace|defender)$/, m => ({ k: 'control_kw', what: m[1], kw: m[2] })],
  // P29: "if {S} of any of that spell's colors was spent to cast it" (Boreal Outrider): a snow source's mana of one of its colours
  [/^if \{s\} of any of (?:that spell'?s|its) colou?rs was spent to cast (?:it|that spell|this spell)$/, () => ({ k: 'snow_spent' })],
  [/^(if|unless) (?:at least )?(\w+)(?: or more)? mana was spent to cast (?:it|that spell|this spell)$/, m => (num(m[2]) == null ? null : { k: 'mana_spent', n: num(m[2]), neg: m[1] === 'unless' })],
  // ---- what the card or creature is
  // "If it's a land card" (Coiling Oracle), "if it was a creature card", "if that card is a nonland card": the card this
  // ability just handled (or revealed). ("If it's a land" with no "card" is a permanent's type: still the text path.)
  [/^if (it'?s|it was|that card is|it is) an? (non)?(creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent)( card)?$/, m => (!m[4] && m[1] !== 'it was' ? null : { k: 'card_type', type: m[3], neg: !!m[2] })],
  // "if its power is 3 or greater" (Tribute to the World Tree), "if that creature's toughness is 2 or less", "if it has power 4 or greater"
  [/^(?:if|as long as) (its|this creature'?s|that creature'?s) (power|toughness) is (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt', who: m[1] === 'its' ? 'its' : /^this/.test(m[1]) ? 'this' : 'that', stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  [/^if (it|that creature) has (power|toughness) (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt', who: 'that', stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  // ---- counts: graveyard, hand, what you control
  // ("card types among" and "mana values among" before the plain count, which would read them as kinds of card)
  [/^delirium$/, () => ({ k: 'gy_types', n: 4 })],
  [/there are (\w+) or more card types among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_types', n: num(m[1]) })],
  [/^(?:(?:if|as long as) )?there are (\w+) or more mana values among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_mvs', n: num(m[1]) })],
  [/^(?:(?:activate )?(?:only )?(?:if|as long as) )?there are (no|fewer than \w+|\w+)(?: or more)? ((?:[a-z-]+(?: and\/or [a-z-]+)? )*?)cards in your graveyard$/, m => {
    const lt = /^fewer than /.test(m[1]), w = m[1].replace(/^fewer than /, '');   // "fewer than eight cards" (The Warring Triad)
    if (w !== 'no' && num(w) == null) return null;
    const or = / and\/or /.test(m[2]), words = m[2].trim() ? m[2].trim().split(/ and\/or | /) : [];
    return Object.assign({ k: 'gy_count', no: w === 'no', n: w === 'no' ? 0 : num(w), words, or }, lt ? { lt: true } : {});
  }],
  [/^(?:activate )?(?:only )?if there are at least (\w+) ([a-z-]+ )?(creature|land|instant|sorcery|artifact|enchantment) cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_count', n: num(m[1]), words: [m[3]].concat(m[2] ? [m[2].trim()] : []), or: false })],
  [/^(?:as long as|if) an opponent has (\w+) or more cards in (?:their|his or her) graveyard$/, m => (num(m[1]) == null ? null : { k: 'opp_gy', n: num(m[1]) })],
  [/you have (no|exactly \w+|\w+ or more|\w+ or fewer|fewer than \w+|more than \w+) cards? in (?:your )?hand$/, m => {
    const w = m[1].split(' ');
    if (m[1] === 'no') return { k: 'hand', cmp: '=', n: 0 };
    if (w[0] === 'exactly' && num(w[1]) != null) return { k: 'hand', cmp: '=', n: num(w[1]) };
    if (w[0] === 'fewer' && num(w[2]) != null) return { k: 'hand', cmp: '<', n: num(w[2]) };
    if (w[0] === 'more' && num(w[2]) != null) return { k: 'hand', cmp: '>', n: num(w[2]) };
    if (w[2] === 'more' && num(w[0]) != null) return { k: 'hand', cmp: '>=', n: num(w[0]) };
    if (w[2] === 'fewer' && num(w[0]) != null) return { k: 'hand', cmp: '<=', n: num(w[0]) };
    return null;
  }],
  [/^if you control (\w+) or more ([a-z]+) and\/or ([a-z]+)$/, m => {
    if (num(m[1]) == null) return null;
    const sg = w => w.replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, '');
    return { k: 'control_or', n: num(m[1]), a: sg(m[2]), b: sg(m[3]) };
  }],
  [/^(?:activate only )?(?:if|as long as|when|whenever)?\s*you control (.+?)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1] })],
  [/^if an opponent controls more lands than you$/, () => ({ k: 'opp_more', what: 'lands' })],
  // ---- devotion (700.5): "As long as your devotion to white [and red] is less than five, ~ isn't a creature" (the Gods)
  [/^as long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than (\w+)\b/, m => (num(m[3]) == null ? null : { k: 'devotion', colors: [m[1], m[2]].filter(Boolean).map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]), cmp: '<', n: num(m[3]) })],
  // ---- life totals
  [/you have (\w+) or (more|less) life$/, m => (num(m[1]) == null ? null : { k: 'life', cmp: m[2] === 'more' ? '>=' : '<=', n: num(m[1]) })],
  [/^as long as an opponent has (\w+) or less life$/, m => (num(m[1]) == null ? null : { k: 'opp_life', n: num(m[1]) })],
  [/^if your life total is less than your starting life total$/, () => ({ k: 'life_start' })],
  [/^as long as you have at least (\d+) life more than your starting life total$/, m => ({ k: 'life_start', more: +m[1] })],
  // ---- this turn's history
  [/^(unless|if) you attacked(?: with (?:a|one or more) creatures?)? this turn$/, m => ({ k: 'turn', what: 'attacked', neg: m[1] === 'unless' })],
  [/^if a creature died this turn$/, () => ({ k: 'turn', what: 'died', n: 1 })],
  [/^if (\w+) or more creatures died this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'died', n: num(m[1]) })],
  [/^if you gained life this turn$/, () => ({ k: 'turn', what: 'gained', n: 1 })],
  [/^if you gained (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'gained', n: num(m[1]) })],
  [/^if an opponent lost life this turn$/, () => ({ k: 'turn', what: 'opp_lost', n: 1 })],
  [/^if an opponent lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'opp_lost', n: num(m[1]) })],
  [/^if a player lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'player_lost', n: num(m[1]) })],
  [/^if you (?:didn'?t|haven'?t) (?:lose|lost) life this turn$/, () => ({ k: 'turn', what: 'lost_none' })],
  [/^if you (?:haven'?t|didn'?t) cast a spell this turn$/, () => ({ k: 'turn', what: 'no_spell' })],
  // P29: "if you've cast another spell this turn" (Sage of the Skies), "if you've cast two or more other spells this turn",
  // "if you've cast a noncreature spell this turn": the caster's own spells this turn (Game#cast castLog; the spell itself counts as cast)
  [/^(?:activate only )?if you'?ve cast another spell this turn$/, () => ({ k: 'turn', what: 'spells_other', n: 1 })],
  [/^(?:activate only )?if you'?ve cast an? ([a-z ]+?) spell this turn$/, m => ({ k: 'turn', what: 'cast_kind', kind: m[1] })],
  [/^(?:activate only )?if you created a token this turn$/, () => ({ k: 'turn', what: 'token' })],
  [/^if you had a land enter the battlefield under your control this turn$/, () => ({ k: 'turn', what: 'land_entered' })],
  [/^if you sacrificed an? ([a-z]+) this turn$/, m => ({ k: 'turn', what: 'sacrificed', word: m[1] })],
  // ---- coin flips (one flip per resolution, filter.js flipCoins; "flip until you lose" stops at two wins)
  [/^(?:flip a coin\. )?if you (win|lose) (?:the|a|that) (?:coin )?flip$/, m => ({ k: 'flip', win: m[1] === 'win' })],
  [/^(?:flip a coin\. )?if you win (one|two|three) or more (?:coin )?flips$/, m => ({ k: 'flip', win: true, n: num(m[1]) })],
  // ---- connive and its kin: the card the discard just before took
  [/^if you discarded an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card(?: this way)?$/, m => ({ k: 'discarded', neg: !!m[1], type: m[2] || null })],
  // ---- whose turn, designations
  [/^(?:during|as long as it'?s|if it'?s) your turn$/, () => ({ k: 'your_turn' })],
  [/^unless it'?s your turn$/, () => ({ k: 'your_turn', neg: true })],
  [/you'?re not the monarch|you aren'?t the monarch/, () => ({ k: 'monarch', who: 'not_you' })],
  [/an opponent is the monarch/, () => ({ k: 'monarch', who: 'opp' })],
  [/you'?re the monarch|you are the monarch/, () => ({ k: 'monarch', who: 'you' })],
  [/city'?s blessing/, (m, t) => ({ k: 'blessing', neg: /^unless\b/.test(t) })],
  [/^(?:if |as long as )?you have a full party$/, () => ({ k: 'party' })],
  [/^(?:if|as long as) you'?ve completed a dungeon$/, () => ({ k: 'dungeon' })],
  [/^if x is (\w+) or (more|less)$/, m => (num(m[1]) == null ? null : { k: 'x', cmp: m[2] === 'more' ? '>=' : '<=', n: num(m[1]) })],
];

// The other wordings the evaluator knows (filter.js condition): one pattern each, matched ONCE per condition text
// (words(cond)); the evaluator reads match i as W(i). Numbered: the evaluator refers to them by position.
const WORDS = [
  /^(?:as long as )?(?:equipped|enchanted) creature is legendary$/,   // 0
  /^each player chooses any number of creatures they control with total power \d+ or less$/,   // 1
  /^if the exploited creature had (power|toughness) (\d+) or (greater|less)$/,   // 2
  /^(?:if )?([a-z]+) (?:was|is) chosen$/,   // 3
  /^if (.+?) and a creature named (.+?) are attacking, and you both own and control them$/,   // 4
  /^during your turn, as long as [a-z ,'-]+ has one or more loyalty counters on (?:him|her|it|them)$/,   // 5
  /^during their turn$/,   // 6
  /^(?:clash with an opponent\. )?if you win(?: the clash)?$/,   // 7
  /^whenever (a player casts their|you cast your|an opponent casts their) (second|third) spell each turn$/,   // 8
  /^if (?:that creature|it) (?:is|was) kicked$/,   // 9
  /^if (?:that creature|it) (?:is|was) (?:an? )?((?:[a-z-]+, )*[a-z-]+,? (?:or|and) (?:an? )?[a-z-]+|[a-z-]+)$/,   // 10
  /^as long as (?:it'?s|this creature is|~ is) equipped$/,   // 11
  /^(?:if|as long as) (.+?)(?:'s|’s)? power is (\w+) or (greater|less)$/,   // 12
  /^the first card you foretell each turn$/,   // 13
  /^if it has madness$/,   // 14
  /^one or more cards are put into exile from your hand\b/,   // 15
  /^whenever the ring tempts you$/,   // 16
  /^(?:whenever this creature )?mutates$/,   // 17
  /^if it has mutate$/,   // 18
  /^for each target beyond the first$/,   // 19
  /^if the discarded card was (multicolou?red|monocolou?red|colou?rless)$/,   // 20
  /^unless that land had a nonbasic land type$/,   // 21
  /^if the discarded card (was|wasn'?t) an? (land|creature|nonland) card$/,   // 22
  /^(?:activate only )?if you control an attacking modified creature$/,   // 23
  /^(attacking|blocking)$/,   // 24
  /^unless you control a legendary creature$/,   // 25
  /^if it entered under your control$/,   // 26
  /^if (?:this creature|it) has no ([+-]\d\/[+-]\d|[a-z]+) counters on it$/,   // 27
  /^if (.+?) has (?:one or more )?counters on it$/,   // 28
  /^if (it|this creature) (has|doesn'?t have) an? ([a-z+\/0-9-]+) counter on it$/,   // 29
  /^if an ability of an artifact, creature, or planeswalker is countered this way$/,   // 30
  /^each player who drew a card this way$/,   // 31
  /^for as long as it has an? [a-z]+ counter on it$/,   // 32
  /^as long as (?:this creature|it) has ([a-z]+|\d+) or more counters on it$/,   // 33
  /^if both targets are still legal as this ability resolves$/,   // 34
  /^if an? (creature|permanent|artifact|enchantment) is destroyed this way$/,   // 35
  /^each (?:player|opponent) who can'?t$/,   // 36
  /^whenever you (water|earth|fire|air)bend\b/,   // 37
  /^if you'?ve done all four this turn$/,   // 38
  /^whenever you copy an? (instant |instant or sorcery )?spell$/,   // 39
  /^(?:if|as long as) this permanent is a creature$/,   // 40
  /^(?:if|as long as) this permanent is an aura$/,   // 41
  /^if ([a-z' ,-]+) is (un)?tapped$/,   // 42
  /^a card with two or more card types$/,   // 43
  /^if that card'?s mana value is (less than or equal to|less than|greater than or equal to|greater than|equal to) the number of (\w+) counters you have$/,   // 44
  /^(\d+)\s*[—–-]\s*(\d+)$/,   // 45
  /^(\d+)$/,   // 46
  /—|–|-/,   // 47
  /^if (it'?s|it is|that (?:creature|card|enchantment|permanent|artifact|token|spell) is|the token is|equipped creature is|enchanted creature is) an? ([a-z]+)$/,   // 48
  /^(?:if|when) (?:you|an? [a-z]+ card was|a [a-z]+ was) ?(?:sacrificed|exiled|discard(?:ed)?|put|cast|milled|destroyed)? ?(?:an?|one or more)? ?(non)?([a-z]+)?(?: card| spell| cards)? .*this way$/,   // 49
  /^if an opponent was dealt (\d+) or more damage this turn$/,   // 50
  /^if it entered untapped$/,   // 51
  /^if no mana was spent to cast (it|that spell)$/,   // 52
  /^if none of them were cast or no mana was spent to cast them$/,   // 53
  /^(?:whenever )?you draw your (first|second|third|fourth|fifth|sixth) card each turn$/,   // 54
  /^if a creature card was put into your graveyard from anywhere this turn$/,   // 55
  /^if you attacked with creatures with total power (\d+) or greater this combat$/,   // 56
  /^(?:activate only )?if you attacked with (\w+) or more creatures this turn\.?$/,   // 57
  /^if it'?s attacking the player with the most life or tied for most life$/,   // 58
  /^(?:if|as long as) (?:this [a-z]+|it|~) has (fewer|less|more) than (\w+) ([a-z0-9+\/-]+) counters? on it$/,   // 59
  /^as long as the top card of your library is an? ([a-z]+) card$/,   // 60
  /^(?:as long as|if) (this creature is|it is|it'?s) (monstrous|renowned)$/,   // 61 (renowned: P39)
  /^if (this creature|it) (isn'?t|is not) (monstrous|renowned)$/,   // 62
  /^as long as an opponent controls an? ([a-z]+)$/,   // 63
  /^during each of your turns$/,   // 64
  /^during your turn, as long as [a-z' ,-]+ has one or more ([a-z]+) counters on (him|her|it|them)$/,   // 65
  /^during each other player'?s untap step$/,   // 66
  /^as long as (this creature|it) is paired with another creature$/,   // 67
  /^if creatures you control have total power (\d+) or greater$/,   // 68
  /^as long as (it'?s|this creature is) (blocking or blocked by|paired with)\b/,   // 69
  /^without dying$/,   // 70
  /^is put into a graveyard from the battlefield$/,   // 71
  /^when that mana is spent to cast a creature spell that shares a creature type with your commander$/,   // 72
  /^when you spend this mana to cast an? [a-z ]+ spell$/,   // 73
  /^(?:adamant — )?if (?:((?:\{[wubrgc]\})+)|at least (\w+) (white|blue|black|red|green|colorless) mana|at least (\w+) mana of the same colou?r) was spent to cast (?:it|this spell|that spell)$/,   // 74
  /^if mana from a treasure was spent to cast (it|that spell|this spell)$/,   // 75
  /^if it targets an? ([a-z]+)(?: or ([a-z]+))? spell$/,   // 76
  /^becomes level (\d+)$/,   // 77
  /^(?:this class is )?level (\d+)$/,   // 78
  /^deals combat damage to a player$/,   // 79
  /^a spell or ability you control counters a spell$/,   // 80
  /^becomes the target of a spell$/,   // 81
  /^becomes the target of a spell or ability$/,   // 82
  /^if an opponent discarded a card this turn$/,   // 83
  /^if a player discarded a card this turn$/,   // 84
  /^your first spell during each opponent'?s turn$/,   // 85
  /^your first spell each turn$/,   // 86
  /^a player casts their second spell each turn$/,   // 87
  /^(your|their) (second|third) spell each turn$/,   // 88
  /^if two or more of those creatures are attacking you(?: and\/or planeswalkers you control)?$/,   // 89
  /^if it(?:'?s not| isn'?t) (?:their|that player'?s) turn$/,   // 90
  /^if a permanent was put into your hand from the battlefield this turn$/,   // 91
  /^(?:if )?there are (\w+) or more (permanent )?cards in your graveyard$/,   // 92
  /^mana value \d+ or less$/,   // 93
  /^attacks for the first time each turn$/,   // 94
  /^attacks alone$/,   // 95
  /^if defending player controls more lands than you$/,   // 96
  /^(?:when(?:ever)? )?(?:(?:this creature or another (?:creature|permanent)|this (?:creature|permanent)|another (?:creature|permanent)|a (?:creature|permanent)) enters? )?from (a|your) graveyard$/,   // 97
  /^if they entered or were cast from a graveyard$/,   // 98
  /^if you didn'?t activate a loyalty ability of a planeswalker this turn$/,   // 99
  /^if it doesn'?t have the same name as another creature you control or a creature card in your graveyard$/,   // 100
  /^if it wasn'?t put onto the battlefield with this ability$/,   // 101
  /^a player casts a spell they don'?t own$/,   // 102
  /^a creature deals combat damage to one of your opponents$/,   // 103
  /^one or more cards leave your graveyard$/,   // 104
  /^one or more land cards are put into your graveyard from anywhere$/,   // 105
  /^with no cards in hand$/,   // 106
  /^if a ([a-z]+) is dealt damage this way$/,   // 107
  /^if a ([a-z]+)/,   // 108
  /^if that spell would be put into (your|a) graveyard(, exile it instead)?$/,   // 109
  /^from anywhere other than their hand$/,   // 110
  /^if there are (?:one or more )?cards exiled with (?:this \w+|~)$/,   // 111
  /postcombat main phase|(first|precombat) main phase|^whenever you proliferate$|^when you proliferate$|^whenever you attack\b/,   // 112
  /^if it'?s (white|blue|black|red|green)$/,   // 113
  /^if it'?s attacking$/,   // 114
  /^if (?:it'?s|it was|that card is|it is) an? (non)?(creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent)(?: card)?$/,   // 115
  /^if it'?s not a token$/,   // 116
  /^if it'?s a token$/,   // 117
  /^if it'?s modified$/,   // 118
  /^if it had no counters on it$/,   // 119
  /^if it had (?:one or more )?counters on it$/,   // 120
  /^if it'?s not an? ([a-z]+)$/,   // 121
  /^if it doesn'?t have a counter of that kind on it$/,   // 122
  /^if (?:its|that creature'?s) (power|toughness) is (\d+) or (greater|less)$/,   // 123
  /^if (?:it|that creature) has (power|toughness) (\d+) or (greater|less)$/,   // 124
  /^if it was a creature$/,   // 125
  /^(if|as long as) (this [a-z]+|it|~) is tapped$/,   // 126
  /^(if|as long as) (this [a-z]+|it|~)(?: i|')s untapped$/,   // 127
  /^(if|as long as) (this creature|it|~) is equipped$/,   // 128
  /^(if|as long as) (this creature|it|~) is enchanted$/,   // 129
  /^if it'?s on the battlefield$/,   // 130
  /is in the command zone or on the battlefield$/,   // 131
  /^as long as (\w+) or more (equipment|auras?) are attached to (it|this creature)$/,   // 132
  /^(?:if|as long as) (?:this [a-z]+|it|~) has (?:an? |one or more )?([a-z0-9+\/-]+) counters? on it$/,   // 133
  /^if there are (?:one|1) or more ([a-z0-9+\/-]+) counters? on (?:it|this [a-z]+)$/,   // 134
  /^if there are (\w+) or more ([a-z0-9+\/-]+) counters? on (?:it|this [a-z]+)$/,   // 135
  /^combat damage is dealt to you$/,   // 136
  /^if that player has no cards in hand$/,   // 137
  /^if that player controls more lands than you$/,   // 138
  /^if (?:one or more )?(?:of the )?players? being attacked (?:are|is) poisoned$/,   // 139
  /^if this creature hasn'?t been exerted this turn$/,   // 140
  /^if your library has no cards in it$/,   // 141
  /^if it'?s your main phase$/,   // 142
  /^if it'?s the first combat phase of the turn$/,   // 143
  /^max speed$/,   // 144
  /^(?:as long as )?there are (\w+) or more ([a-z+/0-9-]+) counters among ([a-z]+?)s? you control$/,   // 145
  /^if it'?s night$/,   // 146
  /^if it'?s neither day nor night$/,   // 147
  /^if no spells were cast last turn$/,   // 148
  /^if (?:two or more spells were cast|a player cast two or more spells) last turn$/,   // 149 (P29: one player's spells, the werewolves' Oracle wording)
  /^(?:whenever a creature )?attacks you or a planeswalker you control$/,   // 150
  /^if two (nonland )?cards that share (all their card types|a colou?r) were milled this way$/,   // 151
  /nonland/,   // 152
  /colou?r/,   // 153
  /^if its power is greater than each other creature'?s power$/,   // 154
  /^if it'?s day$/,   // 155
  /^(?:activate )?(?:only )?if there are (\w+) or more cards in your graveyard$/,   // 156
  /there are (\w+) or more (instant and\/or sorcery|creature|land|instant|sorcery|artifact|enchantment) cards in your graveyard$/,   // 157
  /^as long as this card is in your graveyard(?: and (.+))?$/,   // 158
  /^(?:as long as|if) it'?s your turn and (.+)$/,   // 159
  /^if you cast it( from your hand)?$/,   // 160
  /from your hand/,   // 161
  /^(?:whenever )?a player attacks with (\w+) or more creatures$/,   // 162
  /^if it didn'?t have decayed$/,   // 163
  /^(at the beginning of )?enchanted player'?s first upkeep each turn$/,   // 164
  /^(?:if )?(?:that spell |it |that )?doesn'?t share a creature type with a creature you control( or a creature card in your graveyard)?$/,   // 165
  /^(?:whenever you roll|if you rolled) (?:a )?(\d+) or higher$/,   // 166
  /^if you rolled (\d+) exactly (\w+) times$/,   // 167
  /^whenever you roll (one or more dice|a die)$/,   // 168
  /^if (another |an? |one or more )?(nontoken )?(?:([a-z]+?)s? )?(?:creatures? )?(entered the battlefield|entered|died) under your control this turn$/,   // 169
  /you draw your second card each turn|^your second card each turn$/,   // 170
  /^(?:whenever )?a player (?:draws|casts) their (first|second|third) (?:card|spell) during their turn$/,   // 171
  /^the first creature spell you cast each turn$/,   // 172
  /^(?:if )?you control a creature with the greatest power among creatures on the battlefield$/,   // 173
  /^activate only if this land entered this turn or if you control a basic land\.?$/,   // 174
  /^(\d+)\+$/,   // 175
  /^(?:whenever an opponent (?:draws|casts) )?their (first|second|third) (card|spell) each turn$/,   // 176
  /except the first (one|card) (they|he or she) draws? in each of (their|his or her) draw steps?/,   // 177
  /^(?:activate only )?if (?:this creature|it) attacked this turn$/,   // 178
  /^(?:activate only )?if this creature'?s (power|toughness) is (\w+) or (greater|less)$/,   // 179
  /^(?:activate only )?if a player has one or fewer cards in hand$/,   // 180
  /^(?:activate only )?if red sources you controlled dealt (\w+) or more noncombat damage this turn$/,   // 181
  /\b(first|second|third) or (first|second|third) time this ability has resolved this turn\b/,   // 182
  /\b(first|second|third) time (?:this ability has resolved )?this turn\b|^if it'?s the (first|second|third) time$/,   // 183
  /enters untapped/,   // 184
  /^if (?:it'?s|that card is) an? ([a-z]+(?:(?:,| or|, or) [a-z]+)+) card$/,   // 185
  /if it'?s an? ([a-z]+)(?: (creature|permanent))? card/,   // 186
  /(?:it|this [a-z]+|~) has (\w+) or more ([a-z0-9+\/-]+) counters? on it/,   // 187
  /^(?:if|as long as) you control (?:a|an|another) ([a-z]+)$/,   // 188
  /^(?:if|as long as) you control your commander$/,   // 189
  /^(?:their |your )?first (multicolored|instant|sorcery|creature) spell each turn$/,   // 190 (filter: first spell of a kind this turn)
  /^if it'?s the first ([a-z]+) spell(?:, the first ([a-z]+) spell)?,? or the first ([a-z]+) spell(?: other than ([a-z ,'-]+?))? you'?ve cast this turn$/,   // 191
];
const legacyNorm = t => lc(t).trim().replace(/[.,]$/, '');
/** Every WORDS pattern's match on this condition's words, read once (cond.rd.w). */
function words(cond) {
  const rd = read(cond);
  if (!rd.w) { const t = legacyNorm(cond.text); const w = WORDS.map(re => re.exec(t)); try { Object.defineProperty(rd, 'w', { value: w, enumerable: false }); } catch (_) { return w; } }
  return rd.w;
}
/** Is the condition read: one of the kinds above, or a WORDS pattern the evaluator knows. */
const isRead = cond => { const rd = read(cond); if (!rd) return false; if (rd.k !== 'text' || words(cond).some(Boolean)) return true; flow(cond, 0); return rd.f.some(Boolean); };
/** A d20 table: the ability's words roll a d20. */
const D20 = new Map();
const mentionsD20 = text => { if (!D20.has(text)) D20.set(text, /\bd20\b/i.test(text)); return D20.get(text); };
/** Kari Zev's Expertise: "cast a spell with mana value N or less from your hand without paying its mana cost". */
const FREECAP = new Map();
const freeCastCap = text => { if (!FREECAP.has(text)) FREECAP.set(text, /cast a spell with mana value \d+ or less from your hand without paying its mana cost/i.test(text)); return FREECAP.get(text); };

// Conditions that set the FLOW of an effect list rather than a true/false (effects.js runList and its kin: "when that
// creature dies this turn", "at the beginning of the next end step", "if that spell is countered this way", "you may pay
// {X}. If you do", "until this leaves the battlefield", ...). Numbered: the engine refers to them by position. [pattern, trimmed]
const FLOW = [
  [/\bthat card\b/i, false],   // 0 (effects.js)
  [/^you may pay any amount of \{/i, true],   // 1 (effects.js)
  [/^each (?:player|opponent) who can'?t$/i, true],   // 2 (effects.js)
  [/^each player who drew a card this way$/i, true],   // 3 (effects.js)
  [/^with no cards in hand$/i, true],   // 4 (effects.js)
  [/^for as long as it has an? ([a-z]+) counter on it$/i, true],   // 5 (effects.js)
  [/\bhas trample\b/i, false],   // 6 (effects.js)
  [/\b(if|when) (you|they) do\b/i, false],   // 7 (effects.js)
  [/^whenever (a player|you) taps? an? (forest|plains|island|swamp|mountain|land) for mana$/i, true],   // 8 (effects.js)
  [/^you may pay any amount of \{([wubrgc])\}\. when you do$/i, true],   // 9 (effects.js)
  [/^otherwise$/i, true],   // 10 (effects.js)
  [/^at the beginning of each combat this turn$/i, true],   // 11 (effects.js)
  [/^until (this|~)[a-z ]* leaves the battlefield$/i, true],   // 12 (effects.js)
  [/^you may sacrifice (this \w+|it)\b/i, true],   // 13 (effects.js)
  [/^any opponent may sacrifice (?:a|an) ([a-z ]+?) of their choice[;.,]? ?if (?:a player|one|they|an opponent) does$/i, true],   // 14 (effects.js)
  [/^you may pay \{x\}\. if you do$/i, true],   // 15 (effects.js)
  [/^you may pay \{x\}\. if you do$/i, true],   // 16 (effects.js)
  [/^if they don'?t tap that permanent$/i, true],   // 17 (effects.js)
  [/^unless a player has this creature deal (\d+|one|two|three|four|five|six|seven|eight|nine|ten) damage to them$/i, true],   // 18 (effects.js)
  [/^otherwise\b/i, true],   // 19 (effects.js)
  [/^if both targets are still legal as this ability resolves$/i, true],   // 20 (effects.js)
  [/unless you pay an amount of \{e\} equal to its mana value/i, false],   // 21 (effects.js)
  [/^if its (power|toughness) is less than or equal to the revealed card'?s \1$/i, true],   // 22 (effects.js)
  [/^until (this creature|~|it) leaves the battlefield$/i, true],   // 23 (effects.js)
  [/^when you (?:next cast an?|cast your next) ([a-z]+)(?: or ([a-z]+))? spell this turn$/i, true],   // 24 (effects.js)
  [/^at the beginning of (the|your) next (end step|upkeep)$/i, true],   // 25 (effects.js)
  [/^if that'?s another creature$/i, true],   // 26 (effects.js)
  [/^when that creature dies this turn$/i, true],   // 27 (effects.js)
  [/^if that spell is countered this way$/i, true],   // 28 (effects.js)
  [/^at end of combat$/i, true],   // 29 (effects.js)
  [/^at the beginning of (the|your) next (end step|turn'?s upkeep|upkeep)$/i, true],   // 30 (effects.js)
  [/^(?:activate )?only (?:if|during)\b/i, true],   // 31 (effects.js)
  [/\barmy\b/i, false],   // 32 (effects.js)
  [/\barmy\b/i, false],   // 33 (effects.js)
  [/^if you put \+1\/\+1 counters on five \w+ this way$/i, true],   // 34 (effects.js)
  [/^if (?:it|this (?:land|artifact|permanent)|~|(.+?)) has an? ([a-z+\/0-9-]+) counters? on it$/i, true],   // 35 (game.js)
  [/^as long as this card is in your graveyard\b/i, true],   // 36 (game.js)
];
/** FLOW pattern i's match on the condition's words (read once per condition, cond.rd.f). */
function flow(cond, i) {
  if (!cond) return null;
  const rd = read(cond);
  if (!rd.f) { const raw = String(cond.text || ''), f = FLOW.map(([re, trim]) => re.exec(trim ? raw.trim() : raw)); try { Object.defineProperty(rd, 'f', { value: f, enumerable: false }); } catch (_) { return f[i]; } }
  return rd.f[i];
}

/** Read the words of one condition text (no cache). */
function readText(text) {
  const t = norm(text);
  let rd = null;
  for (const [re, mk] of READ) { const m = re.exec(t); if (!m) continue; rd = mk(m, t); if (rd) break; }
  rd = rd || { k: 'text' };
  rd.instead = /\binstead\b/.test(t);
  return rd;
}
/** A condition's fields: read once and kept on it (cond.rd). A metric-only condition is read as text. */
function read(cond) {
  if (!cond) return null;
  const key = String(cond.text == null ? '' : cond.text);
  if (cond.rd && cond.rd._key === key) return cond.rd;
  const rd = readText(key);
  try { Object.defineProperty(rd, '_key', { value: key, enumerable: false }); cond.rd = rd; } catch (_) { /* frozen: read again next time */ }
  return rd;
}
/** The effect's flow word "instead": its own words, its condition's, or its lone sub-effect's. */
const INSTEAD = new WeakMap();
function insteadOf(e) {
  if (!e || typeof e !== 'object') return false;
  if (INSTEAD.has(e)) return INSTEAD.get(e);
  const one = e.op === 'branch' && e.sub && e.sub.length === 1 ? e.sub[0].text || '' : '';
  const v = /\binstead\b/i.test((e.text || '') + ' ' + ((e.condition && e.condition.text) || '') + ' ' + one);
  INSTEAD.set(e, v);
  return v;
}
const kindOf = cond => { const rd = read(cond); return rd ? rd.k : null; };
const isOtherwise = cond => kindOf(cond) === 'otherwise';
/** "if you do" / "when you do" / "if they do" (not the negative); who: only these subjects ("you", "they", …). */
const isDid = (cond, who) => { const rd = read(cond); return !!rd && rd.k === 'did' && !rd.neg && (!who || who.includes(rd.who)); };
/** A reflexive trigger (603.12): "when you do" / "when they do" / "when that player does", alone. */
const isReflexive = cond => { const rd = read(cond); return !!rd && rd.k === 'did' && rd.when && !rd.neg && ['you', 'they', 'that'].includes(rd.who) && /^when (?:you do|they do|that player does)$/.test(norm(cond.text)); };

/**
 * A branch's own words name what its effects act on when the data gave them none: "If …, put a +1/+1 counter on each of
 * those creatures and they gain vigilance" (Unbreakable Formation): each sub-effect with no target and no words of its own
 * acts on "those creatures", the ones the effect before the branch acted on (effects.js noteThose / thoseOp).
 */
const THOSE = /\b(?:each of )?those (creatures|permanents)\b|\bthey gain\b/i;
function thoseTargets(e, prev) {
  if (!e || e.op !== 'branch' || !Array.isArray(e.sub) || !THOSE.test(e.text || '')) return;
  const kind = /\bthose permanents\b/i.test(e.text) ? 'those permanents' : 'those creatures';
  // the effect before it acted on every creature you control, with no target of its own ("Creatures you control gain
  // indestructible until end of turn."): those are the creatures you control as this resolves
  const all = prev && !prev.target && /^creatures you control\b/i.test(String(prev.text || '').trim());
  for (const x of e.sub) if (x && !x.text && !x.target && /^(?:put_counter|grant_keyword|pump|untap|tap)$/.test(x.op)) x.target = all ? { who: 'you', object: { types: ['creature'], all: true } } : { who: 'you', object: { text: kind } };
}
/** Read every condition on the card once (trigger conditions, effect conditions, nested branches and modes). */
function parse(def) {
  const walk = effs => {
    for (let i = 0; i < (effs || []).length; i++) {
      const e = effs[i];
      if (!e || typeof e !== 'object') continue;
      thoseTargets(e, i ? effs[i - 1] : null);
      if (e.condition) {
        words(e.condition);
        // A branch whose condition no reader understands: e.rd.unread, so the card lock keeps the card out of "verified"
        // (part words:branch). Non-enumerable, so effect matching / JSON never see it.
        if (e.op === 'branch' && e.condition.text && !isRead(e.condition) && !(e.rd && e.rd.unread)) {
          if (!e.rd) { try { Object.defineProperty(e, 'rd', { value: { unread: true }, enumerable: false, configurable: true }); } catch (_) {} } else e.rd.unread = true;
        }
      }
      if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o]);
      for (const k of ['sub', 'subs', 'then', 'else']) if (Array.isArray(e[k])) walk(e[k]);
    }
  };
  for (const a of (def && def.abilities) || []) {
    if (!a) continue;
    if (a.trigger && a.trigger.condition) words(a.trigger.condition);
    walk(a.effects);
  }
}

module.exports = { read, readText, parse, insteadOf, isOtherwise, isDid, isReflexive, kindOf, READ, WORDS, words, FLOW, flow, isRead, mentionsD20, freeCastCap };
