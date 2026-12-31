'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// Reader for the part grant_keyword (P1, 9 Dec): every wording decision about "<who> gains/has <keyword> [for how long]"
// is made here, once, when the card is loaded. The handler (effects.js OPS.grant_keyword) and the static path
// (game.js continuous / _chars / playerShroud) read only the fields this writes under `e.rd`:
//
//   kw        the keyword, lower case ("can't be blocked" is 'unblockable')
//   until     'eot' | 'next_turn' | 'permanent' (a static's grant lasts while the static applies: that is the static path)
//   form      'plain'              a keyword the engine reads from a permanent's characteristics (GRANT_READ)
//             'goad'               "goad target creature" filed as a keyword grant
//             'regenerate'         "Regenerate <it/target creature>": a regeneration shield (701.19), not a keyword
//             'player_protection'  "You gain protection from everything" (The One Ring)
//             'player_hexproof'    "You gain hexproof until end of turn" (a player, 702.11b)
//             'player_shroud'      "You have shroud" (a static of the player's: Game#playerShroud)
//             'player_hexproof_static' "You have hexproof" (Leyline of Sanctity: Game#playerHexproof)
//             'player_infect_static' "all damage is dealt to you as though its source had infect" (Phyrexian Unlife)
//             'all_wither_static'    "all damage is dealt as though its source had wither" (Everlasting Torment; any player's)
//             'prepared'           "this creature becomes prepared"
//             'protection'         protection from a quality: `prot` (the words after "protection", e.g. 'from black and
//                                  from green') or `protChoose` 'colour' (the colour chosen as it resolves)
//             'hexproof_from'      hexproof from a colour: `hexFrom` 'W'… or 'chosen'
//             'toxic'              `toxicN`
//             'card_grant'         granted to cards in a zone (`zone`, `cost`) and read where they are cast: Ninja Teen's
//                                  sneak (cards.js def.gySneak), Tannuk's warp (live/legal.js altOf); the static path skips it
//             'cast_flash'         "You may cast [creature] spells as though they had flash" (a static): a cast permission
//                                  (Game#flashOk, `spellType`), not a grant to a permanent
//             'flash_turn'         the same for this turn only (Alchemist's Refuge): effects.js sets g.flashTurn
//             'spell_kw'           "Creature spells you cast have convoke": spells (Game#spellKw, `spell`)
//             'player_prot'        "You … have protection from the chosen card type": the player (Game#playerProtFrom)
//             'ward'               `ward` (the cost words) or null when the card gives none
//   anaphor   "It …" / "That creature …" without "target": an earlier clause's target takes precedence over ctx.last
//   anyPermanent (regenerate) its object is not only creatures ("Regenerate target artifact")
//   lastRef   "That token gains haste" / "it gains haste" after the ability made something: what it just made (ctx.last)
//   revived   "It gains haste" right after a return from the graveyard (runList's ctx.revived path)
//   afterPump "Target creature gets +3/+2 and gains trample until end of turn" with no object or words on the grant: the
//             creature the pump before it targeted (Aloe Alchemist)
//   subject   (statics without a filter) { lose, gain } "Creatures you control with toxic lose toxic and gain infect";
//             { all: 'creature', other } "(Other) creatures you control have trample"; { sub, attacking } "Attacking
//             Elves you control have deathtouch" (on a noncreature that is not an Aura or Equipment)
//   unread    the words not understood: the handler records a gap (Game#skip) and does nothing, never a guess
//
// parse(def) is called from cards.js castOptions; read(e, a, def) is also called lazily by the handler for effects built
// at run time (granted abilities, token texts, restriction keywords), so every grant_keyword effect has `e.rd`.

const COLOURS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
// Keywords the engine reads from a permanent's current characteristics (Game#chars / hasKw / kwInstances / srcKw), so a
// granted instance works where the rules apply it (combat in Table#canBlock / duel, damage in Game#damageCreature,
// triggers in Game#combatPhase / move). Anything else granted to a permanent is unread.
/** T24: a cast trigger's 'it / that spell gains rebound' (Taigam, Ojer Pakpatiq): its words. */
const SPELL_GAINS = /^whenever you cast an? [a-z ,]*?spell from your hand, (?:if [^,]+, )?(?:it|that spell) gains rebound\.?$/;
const GRANT_READ = new Set([
  'living weapon',   // T326 (Ekthi, Contaminator Priest: "Each Equipment you control has living weapon"): game.js enters, LIVING_WEAPON_REC
  'flying', 'reach', 'trample', 'first strike', 'double strike', 'deathtouch', 'lifelink', 'menace', 'vigilance', 'haste',
  'indestructible', 'hexproof', 'shroud', 'defender', 'fear', 'intimidate', 'shadow', 'skulk', 'horsemanship', 'unblockable',
  'infect', 'wither', 'flanking', 'exalted', 'prowess', 'persist', 'undying', 'myriad', 'afflict', 'battle cry', 'mentor',
  'training', 'banding', 'decayed', 'protection', 'ward', 'toxic', 'riot', 'unleash', 'enlist', 'exploit', 'umbra armor', 'totem armor', 'melee', 'bushido', 'undaunted', 'phasing', 'rampage', 'dethrone', 'poisonous', 'outlast', 'vanishing', 'firebending', 'equip', 'renown', 'frenzy',
  // restriction keywords (rules.js restrictionKeywords; Table#canBlock, Game#forceGoaded, pilot canAttack)
  'cant_attack', 'cant_block', 'cant_crew', 'cant_transform', 'blocked_only_by_black', 'must_attack', 'must_block', 'no_activate', 'no_activate_nonmana', 'no_activate_tap', 'hurt_no_regen', 'lure_all', 'lure_one',
  // granted keyword triggers (Game#kwTrigRecs builds the same records cards.js keywordTriggers makes for a printed one),
  // crew (Game#crewOf), mobilize (k7c attacks), read ahead (Game#move, as the Saga enters)
  'annihilator', 'extort', 'evolve', 'crew', 'saddle', 'mobilize', 'read ahead',
  'afterlife',   // T110: granted afterlife N (Game: the dies event reads the instances it had as it left, obj.lastAfterlife)
  'provoke',     // T133: granted provoke (Hunter Sliver: Game#kwTrigRecs builds the same trigger cards.js makes for a printed one)
  'bloodthirst', // T114: granted bloodthirst N (Twins of Discord): its number in kwParam, read as the creature enters
  'fabricate',   // T37: granted fabricate N (Cayth: k7c.js entered, one trigger per granted instance, its N from kwParam)
  'absorb',      // T326 (Lymph Sliver): granted absorb N, its N in kwParam (Game#damageCreature prevents N of each damage event)
  'islandwalk', 'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'landwalk', 'desertwalk', 'nonbasic landwalk', 'snow landwalk', 'legendary landwalk',
]);
const ALIAS = { "can't be blocked": 'unblockable', 'cant be blocked': 'unblockable' };

const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const untilOf = (e, a) => (e.duration === 'permanent' || e.duration === 'while_condition' || lasting(e, a) ? 'permanent' : e.duration === 'until_your_next_turn' ? 'next_turn' : 'eot');
// T286 (611.2a): a continuous effect from a resolving spell or ability that names no duration lasts indefinitely. The data
// leaves e.duration off both for "until end of turn" it missed and for none at all, so the ability's own words decide: no
// duration words outside its quotation marks (a quoted ability's words are its own) = for good ("It gains haste. Sacrifice it
// at the beginning of the next end step", Figure of Destiny's "becomes an 8/8 … with flying and first strike"). An as-enters
// replacement's keyword is the permanent's for good too ("it enters with two +1/+1 counters on it and with first strike",
// Cetavolver; 614.1c).
const ONE_SHOT = new Set(['spell', 'activated', 'triggered', 'replacement']);
const DURATION_WORDS = /\buntil\b|\bthis turn\b|\bas long as\b|\bduring\b|\b(?:this|that) combat\b|\bend of (?:turn|combat)\b/i;
const outsideQuotes = t => String(t || '').split('"').filter((x, i) => i % 2 === 0).join(' ');
function lasting(e, a) { return !!(e && !e.duration && a && ONE_SHOT.has(a.kind) && !DURATION_WORDS.test(outsideQuotes(a.text)) && !DURATION_WORDS.test(outsideQuotes(e.text))); }

/** "from black and from green" / "from the color of your choice" … → { prot } | { protChoose } | null (unread). */
function protQuality(words) {
  const raw = norm(words).replace(/^protection\s+/i, '').replace(/\s+until end of turn$/i, '').replace(/[.]$/, '');
  const w = norm(words).toLowerCase().replace(/^protection\s+/, '').replace(/\s+until end of turn$/, '').replace(/[.]$/, '');
  if (!w) return null;
  // the colour is chosen as the ability resolves ("of your choice") or was chosen earlier ("the chosen color", "that color")
  if (/^(?:from )?(?:the )?(?:colou?r of your choice|chosen colou?r)$/.test(w)) return { protChoose: 'colour' };
  // "protection from the chosen player" (True-Name Nemesis): the player chosen as it entered (Game#_entered obj.chosenPlayer;
  // 702.16j: everything that player controls)
  if (/^(?:from )?(?:the )?chosen player$/.test(w)) return { protChosenPlayer: true };
  // "from colorless or from the color of your choice" (Giver of Runes, Angelic Intervention), "from artifacts or from the
  // color of your choice" (Apostle's Blessing, Razor Barrier): one quality chosen as it resolves, among these
  { const m = /^from (colorless|artifacts) or from the colou?r of your choice$/.exec(w); if (m) return { protChoose: 'colour', protAlso: 'from ' + m[1] }; }
  // "the card type of your choice" (Pippin): chosen as it resolves; "the chosen card type" (Serra's Emissary): chosen as the
  // permanent entered (Game#_entered, obj.chosenCardType)
  if (/^(?:from )?the card type of your choice$/.test(w)) return { protChoose: 'type' };
  if (/^(?:from )?(?:the )?chosen card type$/.test(w)) return { protChosenType: true };
  if (/^(?:from )?each of the exiled card'?s card types$/.test(w)) return { protImprintTypes: true };   // T326 (Mirror Golem): the card its imprint exiled (game.js: src.imprinted)
  // read as the ability resolves, from what it refers to: "each of that creature's colors" (Éowyn, Fearless Knight),
  // "each of that spell's colors" (Opal Titan): `protRef`; "the color of its controller's choice" (Wishmonger): the
  // controller of the creature chooses (`chooser`)
  { const m = /^(?:from )?each of that (creature|spell)'s colou?rs$/.exec(w); if (m) return { protRef: m[1] }; }
  // c5 (Samite Elder): "Creatures you control gain protection from the colors of target permanent you control": that target's colours,
  // given to every creature you control (effects.js protRef 'aimed'; the target is the effect's own)
  if (/^(?:from )?the colou?rs of target permanent you control$/.test(w)) return { protRef: 'aimed' };
  if (/^(?:from )?the colou?r of its controller'?s choice$/.test(w)) return { protChoose: 'colour', chooser: 'controller' };
  // "creatures of the chosen type" (Riders of Gavony): the type chosen as the source entered (obj.chosenType)
  if (/^(?:from )?creatures of the chosen type$/.test(w)) return { protChosenCreatureType: true };
  // T326 (Haktos the Unscarred): "from each mana value other than the chosen number" (the number chosen as it entered, obj.chosenNumber; table.js protHits)
  if (/^(?:from )?each mana value other than the chosen number$/.test(w)) return { prot: 'from each mana value other than the chosen number' };
  // c5c34c (Lavabrink Venturer): "from each mana value of the chosen quality": odd or even, chosen as it entered (obj.chosenParity; table.js protHits)
  if (/^(?:from )?each mana value of the chosen quality$/.test(w)) return { prot: 'from each mana value of the chosen quality' };
  // T326 (Council Guardian): "from each color with the most votes or tied for most votes": the colours the vote just taken chose
  // (effects.js runVote ctx.votes.counts), read as the ability resolves
  if (/^(?:from )?each colou?r with the most votes or tied for (?:the )?most votes$/.test(w)) return { protVotes: true };
  const t = /^from /.test(w) ? w : 'from ' + w;
  // creature types are capitalised in the printed words ("from Wizards", "from Elves"): table.protHits reads them as subtypes
  const capital = new Set(raw.split(/[^A-Za-z-]+/).filter(x => /^[A-Z][a-z-]+s$/.test(x)).map(x => x.toLowerCase()));
  // qualities table.protectedFrom reads: colours (any list "from X, from Y, and from Z"), each colour / all colours,
  // everything, a card type (creatures, artifacts, enchantments, instants, sorceries, planeswalkers, lands), multicolored, monocolored, and "each color that's not in your commander's color identity"
  const parts = t.replace(/\binstant spells\b/g, 'instants').replace(/\bsorcery spells\b/g, 'sorceries').split(/,?\s*(?:and\s+)?from\s+/).filter(Boolean);
  const known = p => COLOURS[p] || /^(noncreature permanents|creatures with two or more creature types|everything|colorless|creatures|artifacts|enchantments|instants|sorceries|planeswalkers|lands|each colou?r|all colou?rs|multicolou?red|monocolou?red|battles|mana value \d+ or (?:less|greater)|each colou?r that'?s not in your commander'?s colou?r identity|non-[a-z]+ creatures|creatures your opponents control|each of your opponents|its colou?rs|the colou?rs of permanents you control|(?:odd|even) mana values|each mana value among artifacts you control)$/.test(p) || capital.has(p);
  // (the dynamic ones — "its colors", "each of your opponents", "non-Human creatures" … — are judged by table.protHits against the protected permanent)
  return parts.length && parts.every(known) ? { prot: 'from ' + parts.join(' and from ') } : null;
}

const lc0 = x => String(x || '').toLowerCase();
function read(e, a, def) {
  if (!e || e.op !== 'grant_keyword') return null;
  if (e.rd) return e.rd;
  const text = norm(e.text), at = norm(a && a.text), kind = a && a.kind;
  // K8b: "Creatures you control gain <kw> until end of turn." with no subject in the data (Unbreakable Formation) granted to
  // nothing at all: its subject is every creature its controller controls.
  if (!e.target && /^creatures you control gain [a-z ,]+ until end of turn\.?$/i.test(text)) e.target = { who: 'you', object: { types: ['creature'], controller: 'you', all: true } };
  // c5 (Phalanx Formation): "Any number of target creatures each gain double strike until end of turn." with no words of its own in the
  // data: its ability's words, so it is targeted (effects.js isTargeted) and takes as many as strive paid for (ownTargets)
  // e3e415 (Rayami, First of the Fallen): "As long as an exiled creature card with a <kind> counter on it has flying, ~ has flying. The same is
  // true for <keywords>.": each listed keyword some such card has (protection: its qualities), game.js grantStatic exiledCtrKws
  { const cm = e.condition && /^as long as an exiled creature card with an? ([a-z]+) counter on it has ([a-z ]+)$/i.exec(String(e.condition.text || '').trim()),
      sm = /\bthe same is true for ([a-z ,]+?)\.?$/i.exec(at || '');
    if (cm && sm && kind === 'static') { const kws = [cm[2].toLowerCase(), ...sm[1].toLowerCase().split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean)];
      return (e.rd = { kw: kws[0], until: 'permanent', form: 'plain', condRead: true, exiledCtrKws: { kind: cm[1].toLowerCase(), kws } }); } }
  if (!e.text && a && (a.effects || []).length === 1 && /^any number of target creatures each gain [a-z ]+ until end of turn\.?$/i.test(at)) e.text = a.text;
  // the data may name the quality inside the keyword ("protection from white": Strength of Lunacy): keyword + parameter
  const pq = /^protection (from .+)$/i.exec(norm(e.keyword)) && !norm(e.keyword_param) ? /^protection (from .+)$/i.exec(norm(e.keyword)) : null;
  const raw = pq ? 'protection' : norm(e.keyword).toLowerCase();
  const rd = { kw: ALIAS[raw] || raw, until: untilOf(e, a), form: 'plain' };
  // c5c34c (Sheltering Prayers): "Basic lands each player controls have shroud as long as that player controls three or fewer lands": each
  // land asks its own controller (Game#continuous holder: the condition is asked of the land, read/branch.js 'that player controls');
  // the subject is the basic lands (the data's words run on into "each player controls")
  if (a && a.kind === 'static' && /^basic lands each player controls have [a-z]+ as long as that player controls (?:\w+) or (?:fewer|more) lands\.?$/i.test(String(a.text || '').trim())) {
    rd.holder = true; const ob = a.applies_to;
    if (ob && /^basic lands each player controls$/i.test(String(ob.text || '').trim())) { ob.text = 'basic lands'; if (Object.prototype.hasOwnProperty.call(ob, 'rdq')) ob.rdq = undefined; } }
  // c5 (Bladecoil Serpent): "for each {R}{R} spent to cast it, it gets +1/+0 and gains trample and haste until end of turn": the keywords
  // come with the bonus, so only when at least one pair was spent (effects.js grant_keyword rd.pairSpent; read/amount.js pairSpent)
  { const m = /^when this creature enters, for each \{([wubrg])\}\{\1\} spent to cast it, it gets \+\d+\/\+\d+ and gains [a-z ,]+ until end of turn\.?$/i.exec(at); if (m) rd.pairSpent = m[1].toUpperCase(); }
  // c5c34c (Icatian Skirmishers): "Whenever this creature attacks, all creatures banded with it gain first strike until end of turn.":
  // the other members of its band this combat (Game#bandOf; effects.js grant_keyword 'band_mates')
  if (/^(?:whenever this creature attacks, )?all creatures banded with it gain [a-z ]+ until end of turn\.?$/i.test(text || at) && a && a.kind === 'triggered')
    return (e.rd = Object.assign(rd, { form: 'band_mates', ownQual: true }));
  // c5c34c (Scotty, Miracle Worker): "During your main phase, each card in your graveyard has beam me up. The beam me up cost is equal to
  // that spell's mana cost.": Game#returnAltKw (instants and sorceries, this player's main phase; the reminder's permission beside it is this)
  if (/^during your main phase, each card in your graveyard has beam me up\. the beam me up cost is equal to that spell'?s mana cost\.?$/i.test(at.trim()) && /^beam me up$/i.test(norm(e.keyword))) {
    for (const y of (a && a.effects) || []) if (y && y !== e && y.op === 'play_from_zone') try { Object.defineProperty(y, 'rdBy', { value: 'grant_keyword', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    return (e.rd = Object.assign(rd, { form: 'gy_beam', kw: 'beam me up', condRead: true, until: null })); }
  // c5c34c (Giant Slug): "At the beginning of your next upkeep, choose a basic land type. This creature gains landwalk of the chosen
  // type until the end of that turn.": a delayed trigger at this player's next upkeep (effects.js grant_keyword 'upkeep_walk')
  if (/^this creature gains landwalk of the chosen type until the end of that turn\.?$/i.test(text) && e.condition && /^at the beginning of your next upkeep, choose a basic land type\.?$/i.test(norm(e.condition.text)))
    return (e.rd = Object.assign(rd, { form: 'upkeep_walk', condRead: true, until: 'eot' }));
  // T326 (Primal Adversary): "up to that many target lands you control become 3/3 Wolf creatures with haste that are still lands":
  // the keyword is part of what they become (for good; effects.js grant_keyword 'animate_lands')
  { const m = /^up to that many target lands you control become (\d+)\/(\d+) ([a-z]+) creatures with ([a-z ]+?) that are still lands$/i.exec(text);
    if (m) return (e.rd = Object.assign(rd, { form: 'animate_lands', p: +m[1], t: +m[2], sub: m[3].toLowerCase(), kws: m[4].toLowerCase().split(/,? and |, /), until: null })); }
  const param = pq ? pq[1] : norm(e.keyword_param);
  const who = e.target && e.target.who, f = e.target && e.target.object;
  // "Enchanted creature loses all abilities and is a …" (Witness Protection) filed here with no keyword: the change of what the
  // permanent is has it (read/change_type.js marks this effect `inShape`; layers.js applies it)
  if (!raw && e.inShape) { rd.form = 'read_elsewhere'; rd.where = 'layers.js'; return (e.rd = rd); }
  if (a && a.kind === 'static' && require('./change_type').EQUIP_MV.test(String(a.text || '').toLowerCase().trim())) { rd.form = 'read_elsewhere'; rd.where = 'layers.js equipMv'; return (e.rd = rd); }   // trip3 (Bludgeon Brawl)
  // e2 (Moritte of the Frost): "enter as a copy of …, except …, if it's a creature, it enters with two additional +1/+1 counters on
  // it and has changeling": the clone's exception (read/copy_permanent.js changelingIfCreature; Game#_entered)
  if (raw === 'changeling' && a && /\benter as a copy of\b.*\bif it'?s a creature, it enters with (?:an?|two|three) additional [^ ]+ counters? on it and has changeling\.?$/i.test(String(a.text || '').trim())) { rd.form = 'read_elsewhere'; rd.where = 'Game#_entered'; return (e.rd = rd); }
  // c5c34c (Wretched Bonemass): "This creature has flying as long as an exiled card used to craft it has flying. The same is true for
  // first strike, …, protection, …": the mirror over the cards its craft exiled (Game#gyMirror 'crafted'); the data files flying
  // alone and the rest as one grant with no keyword (rd.mirror: that list)
  { const cm = kind === 'static' && /^(?:this creature|~) has ([a-z ]+?) as long as an exiled card used to craft it has \1\. the same is true for ([a-z ,]+?)\.?$/i.exec(String(at || '').trim());
    if (cm) { const first = cm[1].toLowerCase(), rest = cm[2].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim().toLowerCase()).filter(Boolean);
      if (!raw && /^the same is true for /i.test(String(text || '').trim())) { rd.form = 'gy_mirror'; rd.mirror = rest; rd.pool = 'crafted'; rd.condRead = true; return (e.rd = rd); }
      if (raw === first) { rd.form = 'gy_mirror'; rd.mirror = first; rd.pool = 'crafted'; rd.condRead = true; return (e.rd = rd); } } }
  if (!raw && !/\bgains your choice of [a-z ,]+$/i.test(String(text || '').trim().replace(/\.$/, ''))) { rd.unread = 'no keyword: ' + (text || at || '(no words)'); return (e.rd = rd); }   // (c5 Jodah's Avenger: the data's keyword empty, the choice's words below)
  // trip3 (Primal Prayers): "If you cast a spell this way, you may cast it as though it had flash" after a cost the permanent gives
  // (read/cost.js energyAlt flash: Game#grantedAlts, Game#flashOk)
  if (raw === 'flash' && kind === 'static' && /^you may cast it as though it had flash\.?$/i.test(text) && (require('./cost').energyAlt(at) || {}).flash) { rd.form = 'by'; rd.by = 'granted_cost'; rd.condRead = true; return (e.rd = rd); }
  // T326 (Cairn Wanderer): "As long as a creature card with flying is in a graveyard, this creature has flying. The same is true for
  // fear, …, landwalk, …, protection, …": each keyword its own effect, its condition the graveyards' (Game#gyMirror: landwalk and
  // protection are each instance a card there has)
  { const gm = kind === 'static' && /^as long as a creature card with ([a-z ]+?) is in a graveyard, this creature has \1\. the same is true for ([a-z ,]+?)\.$/i.exec(String(at || '').trim());
    if (gm) { const list = [gm[1]].concat(gm[2].split(/,\s*(?:and\s+)?|\s+and\s+/)).map(s => s.trim().toLowerCase()).filter(Boolean);
      if (list.includes(String(rd.kw || '').toLowerCase())) { rd.form = 'gy_mirror'; rd.mirror = String(rd.kw).toLowerCase(); rd.condRead = true; return (e.rd = rd); } } }
  // e2 (Eater of Virtue): "As long as a card exiled with ~ has flying, equipped creature has flying. The same is true for …": the same
  // mirror over the cards exiled with the source (cards.js files one grant per keyword; Game#gyMirror 'exiled')
  { const xm = kind === 'static' && /^as long as a card exiled with [^,]+? has ([a-z ]+?), equipped creature has \1\. the same is true for ([a-z ,]+?)\.?$/i.exec(String(at || '').trim());
    if (xm) { const list = [xm[1]].concat(xm[2].split(/,\s*(?:and\s+)?|\s+and\s+/)).map(s => s.trim().toLowerCase()).filter(Boolean);
      if (list.includes(String(rd.kw || '').toLowerCase())) { rd.form = 'gy_mirror'; rd.mirror = String(rd.kw).toLowerCase(); rd.pool = 'exiled'; rd.condRead = true; return (e.rd = rd); } } }
  // c5c34c (Death-Mask Duplicant): "As long as a card exiled with this creature has flying, this creature has flying. The same is true for
  // fear, …, landwalk, protection, and trample.": Eater of Virtue's mirror on itself (Game#gyMirror 'exiled')
  { const dm = kind === 'static' && /^as long as a card exiled with (?:this creature|~) has ([a-z ]+?), this creature has \1\. the same is true for ([a-z ,]+?)\.?$/i.exec(String(at || '').trim());
    if (dm) { const list = [dm[1]].concat(dm[2].split(/,\s*(?:and\s+)?|\s+and\s+/)).map(s => s.trim().toLowerCase()).filter(Boolean);
      if (list.includes(String(rd.kw || '').toLowerCase())) { rd.form = 'gy_mirror'; rd.mirror = String(rd.kw).toLowerCase(); rd.pool = 'exiled'; rd.condRead = true; return (e.rd = rd); } } }
  // T326: "choose any number of creatures with different powers. Those creatures gain double strike until end of turn." (Sigarda's
  // Vanguard): chosen as it resolves (not targeted), no two with the same power (effects.js grant_keyword pick_distinct)
  if (/^choose any number of creatures with different powers\. those creatures gain [a-z ]+ until end of turn\.?$/i.test(text) && f && /^creatures with different powers$/i.test(String(f.text || '').trim())) { rd.form = 'pick_distinct'; rd.distinct = 'power'; rd.ownQual = true; return (e.rd = rd); }
  // T326 (Sigardian Zealot): "… Each of them gets +X/+X and gains vigilance until end of turn …": the pump's picks (read/pump.js pickDistinct, ctx.distinctPicks)
  if (/^at the beginning of combat on your turn, choose any number of creatures with different powers\. each of them gets \+x\/\+x and gains [a-z]+ until end of turn, where x is (?:this creature|~)'s power\.?$/i.test(String(at || '').trim()) && f && /^with different powers$/i.test(String(f.text || '').trim())) { rd.form = 'pick_distinct'; rd.distinct = 'power'; rd.ownQual = true; rd.samePicks = true; return (e.rd = rd); }
  // "gains your choice of …" (Gideon Blackblade, Wingnut, Jodah's Avenger): a choice of keyword, not modelled
  // "gains your choice of vigilance, lifelink, or indestructible" (Gideon Blackblade, Wingnut, Jodah's Avenger): `choice`
  // = [{ kw, prot? }], one picked as it resolves (pilot.chooseKeyword; the person is asked)
  // c5 (Blitzwing, Adaptive Assailant): "choose flying or indestructible at random. ~ gains that ability until end of turn.": one of
  // the two at random as it resolves (effects.js grant_keyword choice rd.random, the game's rng); the choose before it is this one's
  // t326 (Phyrexian Splicer): "another target creature gains it": the keyword the first target lost (effects.js ctx.splicedKw)
  if (raw === 'chosen ability' && /^\{2\}, \{t\}, choose flying, first strike, trample, or shadow: until end of turn, target creature with the chosen ability loses it and another target creature gains it\.?$/i.test(String(at || '').trim())) { rd.form = 'splice'; rd.kw = 'flying|first strike|trample|shadow'; return (e.rd = rd); }
  { const cm = /^chosen ability \(([a-z ]+) or ([a-z ]+)\)$/.exec(raw), am = cm && new RegExp('\\bchoose ' + cm[1] + ' or ' + cm[2] + ' at random\\. (?:~|this [a-z]+|it|[a-z][a-z\' -]*) gains that ability until end of turn\\b').exec(lc0(norm(String(at || ''))));
    if (cm && am && GRANT_READ.has(cm[1]) && GRANT_READ.has(cm[2])) { rd.form = 'choice'; rd.choice = [{ kw: cm[1] }, { kw: cm[2] }]; rd.kw = cm[1] + '|' + cm[2]; rd.random = true; return (e.rd = rd); } }
  if (/,|\bor\b/.test(raw) || /\byour choice of\b/i.test(text)) {
    const list = /,|\bor\b/.test(raw) ? raw : ((/\byour choice of (.+?)(?: until end of turn)?\.?$/i.exec(text) || [])[1] || '').toLowerCase();
    const items = list.split(/,\s*(?:or\s+)?|\s+or\s+/).map(x => x.trim()).filter(Boolean).map(x => {
      const pm = /^protection (from .+)$/.exec(x), q = pm && protQuality(pm[1]);
      return pm ? (q && q.prot ? { kw: 'protection', prot: q.prot } : null) : GRANT_READ.has(ALIAS[x] || x) ? { kw: ALIAS[x] || x } : null;
    });
    if (items.length < 2 || items.some(x => !x)) { rd.unread = 'a choice of keywords: ' + (text || raw); return (e.rd = rd); }
    rd.form = 'choice'; rd.choice = items; rd.kw = items.map(x => x.kw).join('|'); return (e.rd = rd);
  }

  // Who: the thing this ability just made ("That token gains haste", "Create a token … It gains haste")
  if (/\b(it|that token|those tokens|the token|except it)\b/i.test(text) || (/^that creature gains\b/i.test(text) && (!f || /^that creature$/i.test(norm(f.text))))) rd.lastRef = true;
  // T326 (Treacherous Urge: "You may put a creature card from it onto the battlefield under your control. That creature gains
  // haste."): the data's object has no words; "that creature" is the card the sentence before put onto the battlefield
  if (!rd.lastRef && /^that creature gains\b/i.test(text) && f && !f.text && /\bonto the battlefield(?: under your control)?\.\s*that creature gains\b/i.test(at)) rd.lastRef = true;   // (trip3 Swift Warkite: no "under your control")
  // trip3 (Swift Warkite): no words and no object of its own, after "put a creature card … onto the battlefield. That creature gains
  // haste": what was just put there (ctx.last)
  if (!rd.lastRef && !text.trim() && !f && /\bonto the battlefield(?: under your control)?\.\s*that creature gains\b/i.test(at)) rd.lastRef = true;
  // T152: no words of its own and the data's object is "the created token(s)" (Windcrag Siege: "create a 1/1 red Goblin creature
  // token. It gains lifelink and haste"): what the ability just made. Before, a token of that subtype was a target chosen as the
  // trigger went on the stack, before the token existed: nothing gained the keyword.
  if (!text && f && /^the created tokens?$/i.test(norm(f.text))) rd.lastRef = true;
  // T260: "Create X tokens that are copies of … . They gain haste." (Rionya, Orthion): the tokens it made, not the source
  if (/^they gain\b/i.test(text.trim()) && /\bcreate\b[^.]*\btokens?\b[^.]*\.\s*they gain\b/i.test(at)) rd.lastRef = true;
  // twin (Furygale Flocking: "… create two 3/3 … tokens … that attack that opponent this turn if able. They gain haste until end of
  // turn.", the data's target words only "they"): the tokens it made, and none while none is made yet (rd.madeRef: never the data's filter)
  if ((/^they gain\b/i.test(text.trim()) || (!text.trim() && f && /^they$/i.test(norm(f.text)))) && /\bcreate\b[^.]*\btokens?\b[^.]*\.\s*they gain\b/i.test(at)) { rd.lastRef = true; rd.madeRef = true; }
  // twin a5 (Tyvar the Bellicose: "Whenever one or more Elves you control attack, they gain deathtouch until end of turn.", the data's
  // words only "they"): the attackers of that kind (rd.attackersRef), not every Elf, never a filter of the word "they"
  if ((/^they gain\b/i.test(text.trim()) || (!text.trim() && f && /^they$/i.test(norm(f.text)))) && /^whenever one or more [a-z ]+ attack, they gain\b/i.test(at.trim())) { rd.lastRef = true; rd.attackersRef = true; }
  // T326 (Hot Pursuit): "gain control of all … creatures until end of turn. Untap them. They gain haste until end of turn.": the creatures
  // the control change took (ctx.last, carried by the untap between)
  if ((/^they gain\b/i.test(text.trim()) || (!text.trim() && f && /^they$/i.test(norm(f.text)))) && /\bgain control of all [^.]+\. untap them\. they gain\b/i.test(at)) { rd.lastRef = true; rd.groupRef = true; }   // groupRef: the group taken, none when it took none (house17)
  // T300 (Aven Mimeomancer): "… has flying for as long as it has a feather counter on it" (611.2b): the grant lasts while the
  // object has that counter (effects.js grant_keyword: the mod's while, Game#_refresh expires it); the data's condition is these words
  { const wc = /^for as long as (?:it|that creature) has an? ([a-z0-9+\/-]+) counter on it$/i.exec(String((e.condition && e.condition.text) || '').trim());
    if (wc && new RegExp('\\bfor as long as (?:it|that creature) has an? ' + wc[1].replace(/[+\/]/g, '\\$&') + ' counter on it\\b', 'i').test(text)) { rd.whileCtr = wc[1].toLowerCase(); rd.condRead = true; } }
  if (!f && /^(it|return it|they|return them)\b/i.test(text)) rd.revived = true;
  // "It …" / "That creature …" with no "target": the object an earlier clause targeted, when there was one (effects.js isAnaphor)
  // (a mode's name first, "Standoff — It gains double strike", Jin Sakai: the words after it)
  if (/^(it|that creature)\b/i.test(text.replace(/^[a-z][a-z' -]* — /i, '')) && !/\btarget\b/i.test(text)) rd.anaphor = true;
  // T303 (Coercive Recruiter: "gain control of target creature until end of turn. Untap that creature. Until end of turn, it gains
  // haste and becomes a Pirate …", the grant filed with no words and no object): the ability's sentence that gives this keyword
  // says "it" / "that creature": the object an earlier clause targeted (was: the source, silently). Also behind a condition on
  // that object: "If it's an artifact creature, it gains trample" (Built to Smash), "If it's legendary, it also gains trample" (Gimli's Fury), "If that creature was cast for its warp cost, it also gains trample and haste" (T326 Full Bore)
  if (!text && !f && raw && /^[a-z ]+$/.test(raw) && /\btarget\b/i.test(at) && new RegExp('(?:^|[.:]\\s+)(?:until end of turn, )?(?:if it\'s [a-z ]+, |if that creature was cast for its [a-z]+ cost, )?(?:it|that creature) (?:also )?gains (?:[a-z ]+(?:, | and ))*' + raw + '\\b', 'i').test(at)) { rd.anaphor = true; rd.lastRef = true; }
  // T326 (The Beamtown Bullies: "… puts target … card from your graveyard onto the battlefield under their control. It gains haste.", the
  // grant filed with no words on "that creature"): the permanent the step before put there (ctx.last: another player's stand-in for the
  // targeted card), never the source
  if (!text && raw && /^[a-z ]+$/.test(raw) && f && /^that creature$/i.test(String(f.text || '').trim()) && new RegExp('\\bfrom your graveyard onto the battlefield under their control\\. it gains ' + raw + '\\b', 'i').test(at)) rd.lastRef = true;
  // a204 g4 (Kros, Defense Contractor: "… tap that creature and goad it. It gains trample until your next turn.", the grant filed with no
  // words on "that creature"): the creature the steps before acted on (ctx.last), never the source (Kros gained trample)
  if (!text && raw && /^[a-z ]+$/.test(raw) && f && /^that creature$/i.test(String(f.text || '').trim()) && new RegExp('\\b(?:tap|untap|goad) that creature(?: and (?:goad|tap|untap) it)?\\. it gains ' + raw + '\\b', 'i').test(at)) rd.lastRef = true;
  // T344 (Seize the Spotlight: "gain control of a creature that player controls … Untap those creatures and they gain haste until
  // end of turn", the grant filed with no words): "they" are those creatures, what the step before acted on (ctx.last)
  if (!text && raw && /^[a-z ]+$/.test(raw) && new RegExp('\\buntap those creatures and they gain (?:[a-z ]+(?:, | and ))*' + raw + '\\b', 'i').test(at)) rd.lastRef = true;
  // (e2 March from Velis Vel: "Each land you control of that type becomes a copy of target creature you control until end of turn
  // and gains haste until end of turn", the grant filed on every land: the permanents that just became copies (ctx.last; after
  // the copy they are lands no more))
  if (text && raw && /^[a-z ]+$/.test(raw) && /^and gains [a-z ]+ until end of turn\.?$/i.test(text.trim()) && new RegExp('\\beach land you control of that type becomes a copy of target creature you control until end of turn and gains ' + raw + ' until end of turn\\b', 'i').test(at)) rd.lastRef = true;
  // picard (Nick Fury, Spymaster): "… you may put a creature card … from your hand onto the battlefield. It enters tapped and attacking
  // and gains indestructible until end of turn": the grant filed as "gains indestructible until end of turn" is about the card put
  // (effects.js play_from_zone pool 'hand': ctx.last), never the source
  if (!rd.lastRef && text && raw && /^[a-z ]+$/.test(raw) && /^gains [a-z ]+ until end of turn\.?$/i.test(text.trim()) && new RegExp('\\bonto the battlefield\\. it enters tapped and attacking and gains ' + raw + ' until end of turn\\b', 'i').test(at)) rd.lastRef = true;
  // trip3 (Break Out): "you may put it onto the battlefield and it gains haste until end of turn", the grant filed with no words:
  // the card put (effects.js play_from_zone pool 'revealed': ctx.last)
  if (!rd.lastRef && !text && !f && raw && /^[a-z ]+$/.test(raw) && new RegExp('\\byou may put it onto the battlefield and it gains ' + raw + ' until end of turn\\b', 'i').test(at)) rd.lastRef = true;
  // "Create five 2/2 red Rebel creature tokens. They gain haste until end of turn." (Goldwardens' Gambit, the grant filed with no
  // words and a token object): "they" are the tokens just made (ctx.last; was: nothing gained haste, silently)
  if (!text && raw && /^[a-z ]+$/.test(raw) && (!f || f.token) && new RegExp('\\bcreate\\b[^.]*\\btokens?\\b[^.]*\\.\\s*they gain (?:[a-z ]+(?:, | and ))*' + raw + '\\b', 'i').test(at)) rd.lastRef = true;
  // "Create a 1/1 colorless Thopter artifact creature token with flying. That token gains haste until end of turn." (Loyal
  // Apprentice, the grant filed with no words and a token object): the token just made (ctx.last; was: a Thopter token of
  // yours chosen as the trigger went on the stack, before this one existed, so the new token never gained haste)
  if (!text && raw && /^[a-z ]+$/.test(raw) && (!f || f.token) && new RegExp('\\bcreate\\b[^.]*\\btokens?\\b[^.]*\\.\\s*(?:that token|the token|it) gains (?:[a-z ]+(?:, | and ))*' + raw + '\\b', 'i').test(at)) rd.lastRef = true;
  // (T133: the data's words being only this keyword's piece of the clause, "gains first strike" / "and trample" (Rowan's Talent's
  // granted +1), are no subject of their own: the same clause)
  const kwPiece = !!text && /^(?:and )?(?:gains? )?[a-z ]+$/i.test(text.trim()) && !/\b(?:it|its|that|this|those|target|creatures?|each|all|you|they)\b/i.test(text) && lc0(text).replace(/^(?:and )?(?:gains? )?/, '').replace(/ until end of turn\.?$/, '').trim() === String(rd.kw || '').toLowerCase();
  if (!f && (!text || kwPiece) && /\btarget creature gets [^.]*? and gains [a-z ]+ until end of turn\b/i.test(at)) rd.afterPump = true;
  // "Any number of target creatures each get +1/+1 and gain indestructible until end of turn" (Ajani's Presence: the grant has the
  // data's own copy of the target and only its piece of the words; T326 Aerial Formation: no words at all): the same creatures the
  // pump just targeted, not a new pick
  else if (f && (kwPiece || !text) && !f.controller && /\b(?:any number of )?target creatures each get [^.]*? and gain [a-z ]+ until end of turn\b/i.test(at)) rd.afterPump = true;
  // trip3 (Rouse the Mob): the same, the grant filed with the whole sentence as its words (the pump's own copy, beside it)
  else if (f && !f.controller && text && /^(?:any number of )?target creatures each get [^.]*? and gain [a-z ]+ until end of turn\.?$/i.test(text.trim()) && ((a && a.effects) || []).some(x => x && x.op === 'pump' && String(x.text || '').trim() === text.trim())) rd.afterPump = true;
  // T165: "Untap target creature. It gets +1/+0 and gains indestructible until end of turn." (Moment of Valor): the grant's words
  // are only "and gains <keyword> until end of turn." after an "It gets" about the creature the sentence before targeted
  else if (!f && text && /^and gains? [a-z ]+ until end of turn\.?$/i.test(text.trim()) && lc0(text).replace(/^and gains? /, '').replace(/ until end of turn\.?$/, '').trim() === String(rd.kw || '').toLowerCase()
    && /\btarget creature\. it gets [^.]*? and gains [a-z ]+ until end of turn\b/i.test(at)) rd.afterPump = true;
  // tw r15 game 7 (Legolas's Quick Reflexes: "Untap target creature. Until end of turn, it gains reach, hexproof, and …", each grant
  // filed with no words and an object of just "it"): the creature the sentence before targeted, not a second target
  else if (f && !text && /^it$/i.test(String(f.text || '').trim()) && !f.controller && rd.kw
    && new RegExp('\\btarget creature\\. (?:until end of turn, )?it gains (?:[a-z ]+, )*(?:and )?' + String(rd.kw).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(at)) { rd.lastRef = true; rd.itRef = true; }

  // "… gain flying until end of turn if a creature you control has flying. The same is true for … landwalk, protection, …"
  // (Concerted Effort): every landwalk / every protection quality a creature you control has (effects.js form 'family')
  if ((rd.kw === 'landwalk' || rd.kw === 'protection') && !param && e.condition && new RegExp('^(?:if a creature you control has|the same is true for) ' + rd.kw + '\\.?$', 'i').test(norm(e.condition.text))) { rd.form = 'family'; return (e.rd = rd); }
  // T326 (Traveler's Cloak): "Enchanted creature has landwalk of the chosen type": the land type its source chose as it entered
  // (read/choose.js whose 'walk', obj.chosenLandType; Game grantStatic adds that walk)
  // T326 (Magnigoth Treefolk): "For each basic land type among lands you control, this creature has landwalk of that type" (Game grantStatic)
  if (rd.kw === 'landwalk' && kind === 'static' && /^(?:domain — )?for each basic land type among lands you control, (?:this creature|~) has landwalk of that type\.?$/i.test(String(at).trim())) { rd.walkAmong = true; return (e.rd = rd); }
  if (rd.kw === 'landwalk' && (!param || /^(?:the )?chosen type$/i.test(param)) && kind === 'static' && /\bhas landwalk of the chosen type\b/i.test(at)) { rd.walkChosen = true; return (e.rd = rd); }
  if (rd.kw === 'goad') { rd.form = 'goad'; return (e.rd = rd); }
  if (rd.kw === 'regenerate') { rd.form = 'regenerate'; rd.anyPermanent = !!(f && (f.types || []).length && !f.types.some(x => /^creature$/i.test(x))); return (e.rd = rd); }
  // T39: "Target creature becomes prepared." (Skycoach Waypoint): the designation on the chosen creature (effects.js; 722.3a:
  // one with no prepare spell stays as it is)
  if (rd.kw === 'prepared') { rd.form = 'prepared'; if ((/^target creature becomes prepared\.?$/i.test(text) || (/^becomes prepared\.?$/i.test(text) && /^\{[^:]*: target creature (?:that attacked this turn )?becomes prepared\b/i.test(at))) && f && (f.types || []).includes('creature') && e.target.n_targets === 1) rd.target = true; return (e.rd = rd); }   // (twin a5 Hexhaven Dueling Arena: the data's words only "becomes prepared")
  if (rd.kw === 'protection' && /from everything/i.test(param || text) && (/\byou gain\b/i.test(text) || (!text && who === 'you' && !f))) { rd.form = 'player_protection'; return (e.rd = rd); }
  // a306 g75 (Teferi's Reproach): "Choose target opponent. Until that player's next turn, they gain protection from everything …": the
  // targeted opponent, not a creature (effects.js player_protection tp; Table clears it as that player's turn begins)
  if (rd.kw === 'protection' && /from everything/i.test(param || text) && who === 'target_opponent' && !f && /^choose target opponent\. until that player'?s next turn, they gain protection from everything and their life total can'?t change\. all nonland permanents they control phase out\.?/i.test(String(at || '').trim())) { rd.form = 'player_protection'; rd.tp = true; return (e.rd = rd); }
  // T294: "[As long as …,] all damage is dealt to you as though its source had infect." (Phyrexian Unlife): damage to this player
  // is poison counters (120.3b; Game#damageYou / #damageOpp through Game#playerStatic, which checks the condition)
  if (rd.kw === 'wither' && !param && kind === 'static' && /^all damage is dealt as though its source had wither\.?$/i.test(String(at || '').replace(/\s*\([^)]*\)/g, '').trim())) { rd.form = 'all_wither_static'; rd.ownQual = true; return (e.rd = rd); }   // T326 (Everlasting Torment): every source's damage to a creature is -1/-1 counters (Game#damageAsWither)
  if (rd.kw === 'infect' && !param && who === 'you' && !f && kind === 'static' && /^(?:as long as [^,]+, )?all damage is dealt to you as though its source had infect\.?$/i.test(String(at || '').trim())) { rd.form = 'player_infect_static'; return (e.rd = rd); }
  if ((rd.kw === 'hexproof' || rd.kw === 'shroud') && !param && who === 'you' && !f) {
    const words = text || at;
    if (kind === 'static' && rd.kw === 'shroud' && /^you have shroud\b/i.test(at)) { rd.form = 'player_shroud'; return (e.rd = rd); }
    if (kind === 'static' && rd.kw === 'hexproof' && /^you have hexproof\b/i.test(at)) { rd.form = 'player_hexproof_static'; return (e.rd = rd); }
    // c5 (Sigarda, Heron's Grace): "You and Humans you control have hexproof.": the player's half (its permanents' half is the next effect's)
    if (kind === 'static' && rd.kw === 'hexproof' && /^you and [a-z ]+ you control have hexproof\.?$/i.test(String(at).trim())) { rd.form = 'player_hexproof_static'; return (e.rd = rd); }
    if (/^you (?:gain|have) (?:hexproof|shroud)\b|^you and permanents you control gain hexproof\b/i.test(words)) {
      // "You gain hexproof until your next turn" (Blossoming Calm), "You gain shroud until end of turn" (Gilded Light): `until`, `shroud`
      rd.form = 'player_hexproof'; if (rd.kw === 'shroud') rd.shroud = true; return (e.rd = rd);
    }
  }
  // "You … have protection from the chosen card type" (Serra's Emissary): the player (Game#playerProtFrom), a static
  if (rd.kw === 'protection' && kind === 'static' && who === 'you' && !f && /^you\b/i.test(text || at)) {
    // T326 (Runed Halo): "You have protection from the chosen card name": the name its source chose as it entered (Game#playerProtFrom)
    if (/^you have protection from the chosen (?:card )?name\.?$/i.test(String(text || at).trim()) && def && /\bas [^,]+ enters, choose a card name\b/i.test(def.text || '')) { rd.form = 'player_prot'; rd.protChosenName = true; return (e.rd = rd); }
    const q = protQuality(param || (/protection (from [^.;]+)/i.exec(text || at) || [])[1] || '');
    if (!q || q.protChoose) { rd.unread = 'player protection quality not read: ' + (param || text || at); return (e.rd = rd); }
    rd.form = 'player_prot'; Object.assign(rd, q); return (e.rd = rd);
  }
  // T344: "You and target permanent you control each gain protection from the chosen player until end of turn" (Guardian Archon):
  // the "You" half is the player (702.16k), for that long (effects.js player_prot_turn, Game#playerProtFrom), never a permanent
  if (rd.kw === 'protection' && kind !== 'static' && who === 'you' && !f && /^you (?:and [^.:]*? )?(?:each )?gains? protection from\b/i.test(lc0(String(text || at).replace(/^[^:]*:\s*/, '')))) {
    const q = protQuality(param || (/protection (from [^.;]+?)(?: until end of turn)?(?:[.;]|$)/i.exec(text || at) || [])[1] || '');
    if (!q || q.protChoose || !(q.prot || q.protChosenPlayer) || !(rd.until === 'eot' || /\buntil end of turn\b/i.test(text || at))) { rd.unread = 'player protection not read: ' + (param || text || at); return (e.rd = rd); }
    rd.form = 'player_prot_turn'; Object.assign(rd, q); return (e.rd = rd);
  }
  // T326 (Noble Heritage): "Each player may put two +1/+1 counters on a creature they control. For each opponent who does, you
  // gain protection from that player until your next turn": the player, from each opponent who put them (effects.js
  // player_prot_vowed, ctx.vowed; Game#playerProtFrom youProtPlayers); the condition is this reading's own
  if (rd.kw === 'protection' && who === 'you' && !f && e.condition && /^for each opponent who does$/i.test(String(e.condition.text || '').trim()) && /\bfor each opponent who does, you gain protection from that player until your next turn\b/i.test(lc0(String(at || text || '')))) {
    rd.form = 'player_prot_vowed'; rd.until = 'next_turn'; rd.condRead = true; return (e.rd = rd);
  }
  // T326 (Eon Frolicker): "Until your next turn, you and planeswalkers you control gain protection from that player": the player an
  // effect before it named (effects.js thatOppOf); you (Game#playerProtFrom youProtPlayers) and each planeswalker you control as it
  // resolves (a mod: protection 'from seat:<name>', until your next turn)
  if (rd.kw === 'protection' && (e.text ? /^until your next turn, you and planeswalkers you control gain protection from that player\.?$/.test(lc0(e.text).trim()) : /(?:^|\. )until your next turn, you and planeswalkers you control gain protection from that player\.?(?: \(|$)/.test(lc0(at)))) {
    rd.form = 'player_prot_that'; rd.until = 'next_turn'; rd.pw = true; return (e.rd = rd);
  }
  if (rd.kw === 'protection') {
    rd.form = 'protection';
    // the quality: the parameter, else the effect's own words, else the ability's sentence (Sword of Feast and Famine's
    // data gives two protection grants with neither: the printed line holds "protection from black and from green")
    let words = param;
    if (!words) { const m = /protection ((?:from [^,.;]+?)(?:,? (?:and )?from [^,.;]+?)*)(?: until end of turn)?(?:[.;]|$| and | as long as)/i.exec(text || at); words = m ? m[1] : ''; }
    // (T326 Council Guardian: the data's parameter stops at "the most votes"; the printed words go on "or tied for most votes")
    if (/^from each colou?r with the most votes$/i.test(String(words).trim()) && /\bwith the most votes or tied for most votes\b/i.test(text || at || '')) words = String(words).trim() + ' or tied for most votes';
    // c5c34c (Escaped Shapeshifter): "protection from any color" while an opponent controls a creature (not named it) with
    // protection from that color: each color some such creature has protection from (game.js grantStatic protMirrorOpp)
    if (/^from any colou?r$/i.test(String(words).trim()) && e.condition && /^as long as an opponent controls a creature with protection from that colou?r not named ([a-z0-9' ,-]+)$/i.test(String(e.condition.text || '').trim())) {
      rd.protMirrorOpp = lc0(/ not named ([a-z0-9' ,-]+)$/i.exec(String(e.condition.text).trim())[1]); return (e.rd = rd); }
    const q = protQuality(words);
    if (!q) { rd.unread = 'protection quality not read: ' + (words || text || at || '(none)'); return (e.rd = rd); }
    Object.assign(rd, q); return (e.rd = rd);
  }
  // "Hexproof from <quality>" (702.11d): `hexFrom` = a colour letter, 'mono', 'multi', 'chosen', 'own' (each of its own
  // colours: Tam), a card type ('artifact' …), or a list of those ("from blue and from black", "from artifacts,
  // creatures, and enchantments"). The quality is the parameter, or the words after "hexproof from".
  if ((rd.kw === 'hexproof' && /^from\b/i.test(param)) || rd.kw === 'hexproof from' || (rd.kw === 'hexproof' && /\bhexproof from\b/i.test(text || at) && !/\bgains? hexproof (?:and|until)\b/i.test(text || at))) {
    let w = (rd.kw === 'hexproof from' && param ? param : /^from\b/i.test(param) ? param : (/\bhexproof (from [^.(]+?)(?: until end of turn)?(?:[.(]|$)/i.exec(text || at) || [])[1] || '').toLowerCase().replace(/^from\s+/, '').trim();
    const one = x => (/^(?:the )?(?:chosen|that) colou?r$/.test(x) ? 'chosen' : /^monocolou?red$/.test(x) ? 'mono' : /^multicolou?red$/.test(x) ? 'multi' : /^each of its colou?rs$/.test(x) ? 'own'
      : COLOURS[x] || ({ artifacts: 'artifact', creatures: 'creature', enchantments: 'enchantment', planeswalkers: 'planeswalker', instants: 'instant', sorceries: 'sorcery', lands: 'land' })[x] || null);
    const list = w.split(/\s*,\s*(?:and\s+)?(?:from\s+)?|\s+and\s+(?:from\s+)?/).map(x => x.trim()).filter(Boolean).map(one);
    rd.kw = 'hexproof'; rd.form = 'hexproof_from';
    if (!list.length || list.some(x => !x)) { rd.unread = 'hexproof from ' + (w || '(quality not given)') + ': not read'; return (e.rd = rd); }
    rd.hexFrom = list.length === 1 ? list[0] : list;
    // "You and permanents you control gain hexproof from blue and from black" (Veil of Summer): the player too
    if (/\byou and permanents you control gain hexproof from\b/i.test(text + ' ' + at)) rd.playerToo = true;
    return (e.rd = rd);
  }
  if (rd.kw === 'toxic') { rd.form = 'toxic'; const n = parseInt(param, 10); rd.toxicN = Number.isFinite(n) ? n : null; if (rd.toxicN == null) rd.unread = 'toxic amount not read: ' + (param || text); return (e.rd = rd); }
  if (rd.kw === 'ward') { rd.form = 'ward'; rd.ward = param || (/\bward\s*((?:\{[^}]+\})+|[—–-][^."(]+)/i.exec(text) || [])[1] || null; return (e.rd = rd); }
  // ── flash as a permission to cast (Game#flashOk reads every form) ──
  if (rd.kw === 'flash') {
    const la = at.toLowerCase(), nm = def && def.name ? String(def.name).split(' // ')[0].toLowerCase() : '\u0000';
    // the card's own "Flash" line, filed as a grant to itself: the keyword is on the card (def.keywords)
    if (/^flash(?:\s*\(.*\))?$/i.test(at.trim())) { rd.form = 'read_elsewhere'; rd.where = 'def.keywords'; return (e.rd = rd); }
    // "You may cast this spell as though it had flash [if …]" / "<Name> has flash as long as …": the card itself, under
    // `cond` (the condition's words; null = always). `sacLate`: "If you cast it any time a sorcery couldn't have been
    // cast, the controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step."
    const selfM = /\byou may cast (?:this spell|this creature|it) (?:without paying its mana cost and )?as though it had flash\b/.test(la)
      || /\b(?:this spell|this creature) has flash as long as\b/.test(la) || la.includes(nm + ' has flash as long as');
    if (selfM && !/\bif you cast a spell this way\b/.test(la)) {
      let cond = e.condition && e.condition.text ? String(e.condition.text) : null;
      if (!cond) { const m = /as though it had flash if ([^.(]+)/i.exec(at) || /has flash as long as ([^.(]+)/i.exec(at) || /^as long as ([^,]+), you may cast this spell/i.exec(at); if (m) cond = 'if ' + m[1].trim(); }
      if (cond && !/^(?:as long as|if)\s/i.test(cond.trim())) cond = null;                 // (the data sometimes repeats the sentence as its "condition")
      rd.form = 'self_flash'; rd.cond = cond ? cond.trim().replace(/^(?:as long as|if)\s+/i, 'if ').replace(/[.,]\s*$/, '').toLowerCase() : null; rd.sacLate = /any time a sorcery couldn.?t have been cast/.test((def && def.text ? String(def.text) : at).toLowerCase());
      // conditions that turn on things the game does not track (a crime is tracked: Game crimeKey, filter turn crime): a cost paid as it is cast, teamwork, being attacked
      // T326 (Oakshade Stalker): "… as though it had flash if you pay {2} more to cast it": read/cost.js flashMore's (Game#flashOk, #spellCost)
      { const fm = rd.cond && /^if you pay ((?:\{[^}]+\})+) more to cast it$/.exec(rd.cond); if (fm && require('./cost').flashMore(def)) rd.flashMore = fm[1].toUpperCase(); }
      // e3e415 (Quantum Reduction): "if it's cast using teamwork": flash only when its teamwork can be paid, and then paid (Game#flashOk, #cast)
      { const tw = rd.cond === "if it's cast using teamwork" && /\bteamwork (\d+)\b/i.exec(String((def && def.text) || '')); if (tw) { rd.flashTeam = +tw[1]; rd.condRead = true; } }
      if (rd.flashMore || rd.flashTeam) { /* read: the cost path's */ } else if (rd.cond && (/\bif you pay\b|teamwork/.test(rd.cond) || (/is attacking you/.test(rd.cond) && !require('./branch').isRead({ text: rd.cond })))) rd.unread = 'granted flash: its condition is not tracked: ' + rd.cond;   // (T326 Qasali Ambusher: "a creature is attacking you" is read: filter attacked_you)
      // "you may cast this creature without paying its mana cost and as though it had flash": the flash only with that free
      // cast (Game#flashOk `how`; the free cast is the card's free_condition alternative)
      if (/without paying its mana cost and as though it had flash/.test(la)) rd.freeOnly = true;
      return (e.rd = rd);
    }
    // "The next sorcery spell you cast this turn can be cast as though it had flash" (Quicken, Savage Summoning, Scout's
    // Warning): a permission for this turn used up by the first spell cast with it (`next`)
    const nx = /\bthe next (?:(creature|sorcery|instant|artifact|enchantment|noncreature) )?(?:spell|card) you (?:cast|play) this turn can be (?:cast|played) as though it had flash\b/.exec(la);
    if (nx) { rd.form = 'flash_turn'; rd.until = 'eot'; rd.spellType = nx[1] || null; rd.next = true; return (e.rd = rd); }
    // "Any player may cast spells as though they had flash" (Tidal Barracuda)
    if (kind === 'static' && /\bany player may cast spells as though they had flash\b/.test(la)) { rd.form = 'cast_flash'; rd.spellType = null; rd.anyPlayer = true; return (e.rd = rd); }
    // "Creature cards you own that aren't on the battlefield have flash" (Teferi, Mage of Zhalfir)
    { const m = /^(creature|artifact|enchantment|sorcery) cards you own that aren'?t on the battlefield have flash\b/.exec(la); if (kind === 'static' && m) { rd.form = 'cast_flash'; rd.spellType = m[1]; rd.youOwn = true; rd.ownQual = true; return (e.rd = rd); } }   // P1b: the subject is read here whole (read/filter.js mark keeps it)
    // "You may cast the first creature spell you cast each turn as though it had flash" (The Blue Spirit)
    { const m = /\byou may cast the first (?:(creature|noncreature|artifact|enchantment|sorcery) )?spell you cast each turn as though it had flash\b/.exec(la); if (kind === 'static' && m) { rd.form = 'cast_flash'; rd.spellType = m[1] || null; rd.firstEachTurn = true; return (e.rd = rd); } }
    // "You may cast Aura spells with enchant creature as though they had flash" (Rootwater Shaman)
    if (kind === 'static' && /\byou may cast aura spells with enchant creature as though they had flash\b/.test(la)) { rd.form = 'cast_flash'; rd.spellType = 'aura'; rd.enchant = 'creature'; return (e.rd = rd); }
    // an instant's or sorcery's own "You may cast [sorcery] spells this turn as though they had flash" (Borne Upon a Wind)
    { const m = /\byou may cast (?:([a-z]+) )?spells this turn as though they had flash\b/.exec((text || at).toLowerCase());
      if (m && (kind !== 'static' || (def && !def.isPermanent))) { rd.form = 'flash_turn'; rd.until = 'eot'; rd.spellType = m[1] || null; return (e.rd = rd); } }
  }
  // "You may cast [noncreature] spells as though they had flash" (a static): a cast permission, read by live/legal.js for the
  // person (the AI casts at sorcery speed anyway). Not a keyword on a permanent: the static path grants nothing.
  if (rd.kw === 'flash' && kind === 'static') {
    const m = /\byou may cast ([a-z ]*?)spells as though they had flash\b/i.exec(at);
    if (m) {
      rd.form = 'cast_flash'; rd.spellType = m[1].trim().toLowerCase() || null;
      // T121: several kinds ("legendary spells and artifact spells", Gandalf the White; "Ally spells and artifact spells"): each
      // word a card type, supertype, colorless / historic or a subtype (Game#flashOk spellTypes, any of them); a phrase that is
      // not such a list was matched to no card at all: unread, never a permission for nothing
      // T169: "<colour> <kind> spells" (Yeva, Nature's Herald: "green creature spells"): the colour is a second test (Game#flashOk rd.colour)
      { const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, cm = /^(white|blue|black|red|green) ([a-z]+)$/.exec(rd.spellType || '');
        if (cm && ['creature', 'noncreature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker'].includes(cm[2])) { rd.colour = COL[cm[1]]; rd.spellType = cm[2]; } }
      if (rd.spellType && / /.test(rd.spellType)) {
        const ws = rd.spellType.replace(/ spells and /g, ' and ').split(' and ').map(w => w.trim());
        const SUBS = new Set(require('../subtypes.json').map(x => String(x).toLowerCase()));
        const ok = w => ['creature', 'noncreature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'colorless', 'historic', 'legendary'].includes(w) || SUBS.has(w);
        if (ws.length > 1 && ws.every(ok)) { rd.spellTypes = ws; rd.spellType = ws[0]; rd.ownQual = true; }   // T230: the list is the subject, read here (Whirlwing Stormbrood: filter.js mark keeps it)
        else rd.unread = 'flash for these spells not read: ' + rd.spellType;
      }
      return (e.rd = rd);
    }
  }
  // "You may cast [creature] spells this turn as though they had flash" (Alchemist's Refuge): a cast permission for this
  // turn (Game#flashOk); `spellType` the one card type it is limited to, or null for any spell
  if (rd.kw === 'flash' && kind !== 'static') {
    const w = text || at, m = /\byou may cast (?:(creature|noncreature|artifact|enchantment|sorcery|instant) )?spells (this turn )?as though they had flash\b/i.exec(w);
    const next = /\buntil your next turn, you may cast\b/i.test(at);
    if (m && (m[2] || next)) { rd.form = 'flash_turn'; rd.until = next ? 'next_turn' : 'eot'; rd.spellType = m[1] ? m[1].toLowerCase() : null; return (e.rd = rd); }
  }
  // "Creature spells you cast have convoke" (Dazzling Theater), "Noncreature spells you cast from exile have convoke" (Party
  // Thrasher), "Nonartifact spells you cast have improvise" (Inspiring Statuary): a grant to spells (Game#spellKw): `spell`
  // = { type, non, from }
  // T194: "[Red ]Instant and sorcery spells you control have lifelink / deathtouch" (Radiant Scrollwielder, Soulfire Grand Master,
  // Pestilent Spirit, Firesong and Sunspeaker): the spells' damage keyword (Game#srcKw asks Game#spellKw while it is a spell).
  // It was form 'plain' before, which gives keywords to permanents only: the spells never had it.
  // T194: "Attacking <creatures> you control have <keyword>" with the condition "Attacking" (Elderfang Venom; Starry-Eyed Skyrider
  // after cards.js attackingSubjectCond): the object's own state, asked of each object by Game#_chars (filter.condition reads it)
  if (kind === 'static' && e.condition && /^attacking$/i.test(String(e.condition.text || '').trim()) && /^attacking [a-z ]+? you control (?:have|has|gain|gains)\b/i.test(at)) rd.condRead = true;
  // e2 (Shadow the Hedgehog): "Each spell you cast has split second if mana from an artifact was spent to cast it.": a grant to
  // spells (Game#spellKw) whose payment used an artifact's mana (spell.artifactMana, Game#spellFits: obj.paidWith / paidAbil)
  if (kind === 'static') { const m = MN.head(/each spell you cast has ([a-z ]+?) if mana from an artifact was spent to cast it\.?$/, 'i').exec(at.replace(/\s*\(.*$/, '').trim());
    if (m && m[1].toLowerCase() === rd.kw) { rd.form = 'spell_kw'; rd.spell = { type: null, non: null, from: null, artifactMana: true }; if (e.condition) rd.condRead = true; return (e.rd = rd); } }
  // t326 (Samut, Tyrant of Naktamun): "Instant and sorcery spells you control have split second.": a grant to spells (Game#spellKw),
  // which table.js splitSecond asks of each spell on the stack (702.61a)
  if (rd.kw === 'split second' && kind === 'static') { const m = /^(instant and sorcery|instant|sorcery) spells you control have split second\.?$/i.exec(at.replace(/\s*\(.*$/, '').trim());
    if (m) { rd.form = 'spell_kw'; rd.spell = { type: m[1].toLowerCase(), non: null, from: null }; return (e.rd = rd); } }
  if ((rd.kw === 'lifelink' || rd.kw === 'deathtouch') && kind === 'static') {
    const m = /^(?:(white|blue|black|red|green) )?(instant and sorcery|instant|sorcery) spells you control have (lifelink|deathtouch)\.?$/i.exec(at.replace(/\s*\(.*$/, '').trim());
    if (m && m[3].toLowerCase() === rd.kw) { rd.form = 'spell_kw'; rd.spell = { type: m[2].toLowerCase(), non: null, from: null }; if (m[1]) rd.spell.colors = [{ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1].toLowerCase()]]; return (e.rd = rd); }
    // T199: "<Lesson|Arcane|Trap|Adventure> spells you control have lifelink" (Lo and Li: the data splits "Noble creatures ... and
    // Lesson spells ..." into two grants; the spell half was 'plain', permanents only, so the Lesson never had lifelink): spell.sub
    const ms = !m && /^(lesson|arcane|trap|adventure|omen|chorus) spells you control have (lifelink|deathtouch)\.?$/i.exec(text.replace(/\s*\(.*$/, '').trim());
    if (ms && ms[2].toLowerCase() === rd.kw) { rd.form = 'spell_kw'; rd.spell = { type: null, non: null, sub: ms[1].toLowerCase(), from: null }; return (e.rd = rd); }
  }
  if ((rd.kw === 'convoke' || rd.kw === 'improvise' || rd.kw === 'delve') && kind === 'static') {
    const m = /^(?:(non)?(creature|artifact|enchantment|instant|sorcery|instant and sorcery) )?spells you cast(?: from (exile|your graveyard|your hand))? have (convoke|improvise|delve)\.?$/i.exec(at.replace(/\s*\(.*$/, ''));
    // "Multicolored spells you cast have convoke" (Fallaji Wayfarer), "Legendary creature spells you cast have convoke" (We Ride at Dawn)
    const m2 = !m && /^(multicolou?red|legendary creature) spells you cast have (convoke|improvise)\b/i.exec(at.replace(/\s*\(.*$/, ''));
    // T133: "The first nonartifact spell you cast each turn has improvise" (The Fifteenth Doctor): spell.firstKind (Game#spellFits)
    // (T326: "The first historic spell you cast each turn has convoke", Peri Brown: historic, 700.6: artifact, legendary or Saga)
    const m3 = !m && !m2 && /^the first (non)?(creature|artifact|enchantment|instant|sorcery|instant or sorcery|historic)? ?spell you cast each turn has (convoke|improvise|delve)\.?$/i.exec(at.replace(/\s*\(.*$/, '').trim());
    if (m3 && m3[3].toLowerCase() === rd.kw && !(m3[1] && /historic/i.test(m3[2] || ''))) { const ty = m3[2] ? m3[2].toLowerCase().replace(' or ', ' and ') : null; rd.form = 'spell_kw'; rd.spell = ty === 'historic' ? { type: null, non: null, from: null, historic: true, firstKind: true } : { type: m3[1] ? null : ty, non: m3[1] ? ty : null, from: null, firstKind: true }; return (e.rd = rd); }
    if (m2) { rd.form = 'spell_kw'; rd.spell = /^multi/i.test(m2[1]) ? { type: null, non: null, from: null, multi: true } : { type: 'creature', non: null, from: null, legendary: true }; return (e.rd = rd); }
    if (!m) { rd.unread = 'spells granted ' + rd.kw + ': ' + at; return (e.rd = rd); }
    rd.form = 'spell_kw'; const ty = m[2] ? m[2].toLowerCase() : null; rd.spell = { type: m[1] ? null : ty, non: m[1] ? ty : null, from: m[3] ? m[3].toLowerCase().replace(/^your /, '') : null };
    return (e.rd = rd);
  }
  // Granted to cards, not permanents, and read where that card is cast: "Creature cards in your graveyard have sneak {3}{B}"
  // (Ninja Teen: cards.js def.gySneak, Game#ninjutsu), "Artifact cards and red creature cards in your hand have warp {2}{R}"
  // (Tannuk: live/legal.js altOf, `cost`).
  // e2 (Herigast, Erupting Nullkite): "Each creature spell you cast has emerge. The emerge cost is equal to its mana cost.": granted to
  // creature cards cast from hand, the cost their own mana cost (live/legal.js altOf: rd.cost 'mana_cost')
  if (rd.kw === 'emerge' && kind === 'static' && /^each creature spell you cast has emerge\. the emerge cost is equal to its mana cost\.?$/i.test(String(at || '').trim())) { rd.form = 'card_grant'; rd.zone = 'hand'; rd.cost = 'mana_cost'; rd.cardType = 'creature'; return (e.rd = rd); }
  // trip3 (Henzie "Toolbox" Torre): "Each creature spell you cast with mana value 4 or greater has blitz. The blitz cost is equal to its
  // mana cost.": granted to those creature cards in your hand (Game#grantKwCard: cardType, mvMin; Game#castable / #spellCost 'blitz')
  { const bm = rd.kw === 'blitz' && kind === 'static' && /^each creature spell you cast with mana value (\d+) or greater has blitz\. the blitz cost is equal to its mana cost\.?/i.exec(String(at || '').trim());
    if (bm) { rd.form = 'card_grant'; rd.zone = 'hand'; rd.cost = 'mana_cost'; rd.cardType = 'creature'; rd.mvMin = +bm[1]; delete rd.unread; return (e.rd = rd); } }
  // trip3 (Falkenrath Gorger): "Each Vampire creature card you own that isn't on the battlefield has madness. The madness cost is equal
  // to its mana cost.": granted to those cards wherever they are but the battlefield (Game#discard, Game#castable 'madness')
  if (rd.kw === 'madness' && kind === 'static' && /^each [a-z ]+ cards? you own that (?:isn't|aren't) on the battlefield ha(?:s|ve) madness\. the madness cost is equal to its mana cost\.?$/i.test(String(at || '').trim())) { rd.form = 'card_grant'; rd.zone = 'anywhere'; rd.cost = 'mana_cost'; delete rd.unread; return (e.rd = rd); }
  if (rd.kw === 'sneak' && kind === 'static' && /\bcreature cards in your graveyard have sneak\b/i.test(at)) { rd.form = 'card_grant'; rd.zone = 'graveyard'; rd.cost = param || null; return (e.rd = rd); }
  // Flashback granted to graveyard cards, its cost their mana cost (702.34): a static "Each instant and sorcery card in your
  // graveyard has flashback" (Lier): 'card_grant' (Game#hasFlashback); "… gains flashback until end of turn" (Past in Flames,
  // Will of the Jeskai): 'fb_turn' (the cards there as it resolves get obj.fbGrant); "target … card … gains flashback" (Sphinx of Forgotten Lore):
  // 'fb_target' (obj.fbGrant, as Snapcaster's). Any other cost is not read.
  // T326 batch 13: "All nonland permanents are legendary." (Leyline of Singularity): a supertype for every player's nonland
  // permanents while it is there (def.rdAllLegendary; filter.js legendNow, the legend rule in Game#sba)
  if (rd.kw === 'legendary' && kind === 'static' && /^all nonland permanents are legendary\.?$/i.test(String(at || '').trim())) { if (def) Object.defineProperty(def, 'rdAllLegendary', { value: true, enumerable: false, writable: true, configurable: true }); rd.form = 'all_legendary'; return (e.rd = rd); }
  // e2 (Cursecloth Wrappings): "Target creature card in your graveyard gains embalm until end of turn. The embalm cost is equal to its
  // mana cost.": the card chosen has embalm for its mana cost this turn (effects.js 'embalm_target': obj.embG, Game#graveyardKeywordOptions)
  if (rd.kw === 'embalm' && kind !== 'static' && /(?:^|: )target creature card in your graveyard gains embalm until end of turn\. the embalm cost is equal to its mana cost\.?$/i.test(String(at || '').replace(/\s*\([^)]*\)/g, '').trim())) { rd.form = 'embalm_target'; return (e.rd = rd); }
  if (rd.kw === 'flashback') {
    const la = String(at || '').toLowerCase();
    if (!/\b(?:the|its) flashback cost is equal to (?:its|that card's|their) mana cost\b/.test(la)) { rd.unread = 'granted flashback: its cost not read: ' + la.slice(0, 120); return (e.rd = rd); }
    if (kind === 'static' && /\bcards? in your graveyard ha(?:s|ve) flashback\b/.test(la)) { rd.form = 'card_grant'; rd.zone = 'graveyard'; return (e.rd = rd); }
    if ((kind !== 'static' || (def && !def.isPermanent)) && /\btarget [a-z ]*cards? in your graveyard gains flashback until end of turn\b/.test(la)) { rd.form = 'fb_target'; return (e.rd = rd); }
    // T326 batch 13 (Lost in Memories): the same inside a triggered ability an Aura grants ("Enchanted creature … has "Whenever this
    // creature deals combat damage to a player, target … card in your graveyard gains flashback …""): the granted trigger's, as it resolves
    if (kind === 'static' && /\bhas "whenever [^"]*\btarget [a-z ]*cards? in your graveyard gains flashback until end of turn\b/.test(la)) { rd.form = 'fb_target'; return (e.rd = rd); }
    if (/\beach [a-z ]*cards? in your graveyard gains? flashback until end of turn\b/.test(la)) { rd.form = 'fb_turn'; return (e.rd = rd); }
    rd.unread = 'granted flashback: ' + la.slice(0, 120); return (e.rd = rd);
  }
  // trip3 (Amazing Spider-Man): "Each legendary spell you cast that's one or more colors has web-slinging {G}{W}{U}." — a cost the spells
  // this player casts from hand may be cast for, returning a tapped creature (702.188a; Game#returnAltKw, form 'spell_kw')
  { const wm = rd.kw === 'web-slinging' && kind === 'static' && /^each (legendary )?spell you cast(?: that'?s one or more colors)? has web-slinging ((?:\{[^}]+\})+)$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''));
    if (wm) { rd.form = 'spell_kw'; rd.cost = wm[2].toUpperCase(); if (wm[1]) rd.legendary = true; if (/one or more colors/.test(String(at || '').toLowerCase())) rd.colored = true;
      rd.parts = [{ kind: 'return', n: 1, what: { types: ['creature'], controller: 'you', tapped: true }, text: "return a tapped creature you control to its owner's hand" }]; return (e.rd = rd); } }
  // trip3 (Niv-Mizzet, Supreme): "Each instant and sorcery card in your graveyard that's exactly two colors has jump-start." — a standing
  // grant to those cards (form 'gy_kw': rules.js classifyStatic → Game#gyKw; nColors: exactly that many colours)
  { const gm = rd.kw === 'jump-start' && kind === 'static' && /^each ((?:instant|sorcery)(?: and (?:instant|sorcery))?) cards? in your graveyard(?: that'?s exactly (two|three) colors)? ha(?:s|ve) jump-start$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''));
    if (gm) { rd.form = 'gy_kw'; rd.words = gm[1].split(' and '); if (gm[2]) rd.nColors = gm[2] === 'two' ? 2 : 3; return (e.rd = rd); } }
  // T326: "target instant or sorcery card in your graveyard gains jump-start until end of turn" (Filigree Racer; 702.133a):
  // 'js_target', the card chosen castable from the graveyard this turn by jump-start (obj.gyKwGrant, Game#gyKw)
  if (rd.kw === 'jump-start' && (kind !== 'static' || (def && !def.isPermanent)) && /\btarget [a-z ]*cards? in your graveyard gains jump-start until end of turn\b/.test(String(at || '').toLowerCase())) { rd.form = 'js_target'; return (e.rd = rd); }
  // "You may exile a nonland card from among them. If you do, it becomes plotted" (Make Your Own Luck): 'plotted', the card
  // just exiled (Game#plot). Lilah's "exile that spell instead of putting it into your graveyard as it resolves" and
  // Fblthp's "the top card of your library has plot" are not read.
  if (rd.kw === 'plot') {
    const la = String(at || '').toLowerCase();
    if ((kind !== 'static' || (def && !def.isPermanent)) && /\bif you do, it becomes plotted\b/.test(la) && !/\binstead of putting it\b/.test(la)) { rd.form = 'plotted'; return (e.rd = rd); }
    // "exile that spell instead of putting it into your graveyard as it resolves. If you do, it becomes plotted" (Lilah): read/exile.js stack_instead plot
    if (/\binstead of putting it into (?:your|its owner'?s) graveyard as it resolves\. if you do, it becomes plotted\b/.test(la)) { rd.form = 'read_elsewhere'; rd.where = 'exile.js'; return (e.rd = rd); }
    // trip3 (Fblthp, Lost on the Range): "The top card of your library has plot. The plot cost is equal to its mana cost.": Game#castable
    // plot_exile from the top of the library (read/keyword.js plotTop)
    if (kind === 'static' && def && def.isPermanent && /^the top card of your library has plot\. the plot cost is equal to its mana cost\.?$/.test(la.trim()) && require('./keyword').plotTop(def)) { rd.form = 'read_elsewhere'; rd.where = 'game.js plot_exile top'; rd.ownQual = true; return (e.rd = rd); }
    rd.unread = 'granted plot: ' + la.slice(0, 120); return (e.rd = rd);
  }
  // Unearth granted to graveyard cards: "Each Sliver creature card in your graveyard has unearth {2}" (Dregscape Sliver),
  // "Each creature card in your graveyard has unearth {2}{B}" (Sedris): `cost`; read by Game#unearthGrant.
  // T133: any card kind the data's filter names ("Each artifact card in your graveyard has unearth {1}{B}{R}", Mishra, Tamer of
  // Mak Fawa; "Each creature card in your graveyard that's a Cleric, Rogue, Warrior, and/or Wizard has unearth {1}{B}", Solemn
  // Doomguide): unearth returns the card, whatever permanent it is (702.84a); Game#grantKwCard matches the filter
  if (rd.kw === 'unearth' && kind === 'static' && /\b(?:creature|artifact|permanent|[a-z]+ creature) cards? in your graveyard(?: that's an? [a-z ,/]+?)? ha(?:s|ve) unearth\b/i.test(at)) {
    const c = /^((?:\{[^}]+\})+)$/.exec(String(param || '').replace(/\s+/g, '')) || /\bunearth\s*((?:\{[^}]+\})+)/i.exec(at);
    if (!c) { rd.unread = 'granted unearth: cost not read: ' + at; return (e.rd = rd); }
    rd.form = 'card_grant'; rd.zone = 'graveyard'; rd.cost = c[1].toUpperCase(); return (e.rd = rd);
  }
  // Escape granted to graveyard cards (Underworld Breach, The Master of Keys, The Grim Captain's Locker): `escape` =
  // { mana: '{3}{B}' | null (the card's own mana cost), n: other cards exiled }; `nonland` when the subject is "each nonland
  // card in your graveyard" (the data drops it). Read by Game#escapeGrant (castable, pilot, live/legal.js).
  if (rd.kw === 'escape') {
    const NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
    const w = (param || at).toLowerCase(), m = /exile (\w+) other cards? from your graveyard/.exec(w), own = /the card'?s mana cost/.test(w), mm = /^((?:\{[^}]+\})+)/.exec(param);
    const n = m ? NUMS[m[1]] || parseInt(m[1], 10) : null;
    if (!n || !(own || mm)) { rd.unread = 'escape cost not read: ' + (param || at); return (e.rd = rd); }
    rd.form = 'card_grant'; rd.zone = 'graveyard'; rd.escape = { mana: own ? null : mm[1], n };
    if (/\beach nonland card in your graveyard has escape\b/i.test(at)) rd.nonland = true;
    return (e.rd = rd);
  }
  // "Each Sliver spell you cast has replicate. The replicate cost is equal to its mana cost" (Hatchery Sliver: Game#replicateSpec)
  if (rd.kw === 'replicate' && kind === 'static' && /\beach sliver spell you cast has replicate\b/i.test(at)) { rd.form = 'card_grant'; rd.zone = 'stack'; return (e.rd = rd); }
  // T133: casualty granted to the first spell of a kind each turn (702.153a): "The first instant or sorcery spell you cast each
  // turn has casualty 2" (Anhelo), "The first nonlegendary artifact spell you cast each turn has casualty 2" (Ashad): form
  // 'spell_kw', rd.n, spell.firstKind (Game#spellFits: no other spell of that kind before it this turn; Game#casualtyOf)
  if (rd.kw === 'casualty' && kind === 'static') {
    const la = String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    const m = /^the first (nonlegendary )?(instant or sorcery|instant|sorcery|creature|artifact|enchantment)? ?spell you cast each turn has casualty (\d+)\.?$/.exec(la);
    if (m) {
      rd.form = 'spell_kw'; rd.n = +m[3]; rd.spell = { type: m[2] === 'instant or sorcery' ? 'instant and sorcery' : m[2] || null, non: null, sub: null, from: null, firstKind: true };
      if (m[1]) rd.spell.nonLegendary = true;
      // the data's condition "The first … spell you cast each turn" is this same reading (spell.firstKind), not a gate: it is the
      // grant's own (as read/grant_ability.js structured() drops Dionus' "during your turn" from its granted trigger's effects)
      if (e.condition && /^the first (?:nonlegendary )?(?:instant or sorcery|instant|sorcery|creature|artifact|enchantment)? ?spell you cast each turn$/i.test(String(e.condition.text || '').trim())) { rd.condRead = true; rd.condText = e.condition.text; e.condition = null; }
      return (e.rd = rd);
    }
    // e2 (Silverquill, the Disputant): "Each instant and sorcery spell you cast has casualty 1.": every such spell, not only the first
    const m2 = /^each (instant and sorcery|instant or sorcery|instant|sorcery|creature|artifact|enchantment) spell you cast has casualty (\d+)\.?$/.exec(la);
    if (m2) { rd.form = 'spell_kw'; rd.n = +m2[2]; rd.spell = { type: /^instant (?:and|or) sorcery$/.test(m2[1]) ? 'instant and sorcery' : m2[1], non: null, sub: null, from: null }; return (e.rd = rd); }
  }
  // T133: conspire granted to spells (702.78a): "Each noncreature spell you cast has conspire" (Raiding Schemes), "Each red or
  // green instant or sorcery spell you cast has conspire" (Wort), "Each noncreature spell you cast from exile has conspire"
  // (Rassilon): form 'spell_kw' (Game#hasConspire)
  if (rd.kw === 'conspire' && kind === 'static') {
    const la = String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    const CL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
    const m = /^each (?:(white|blue|black|red|green)(?: or (white|blue|black|red|green))? )?(non)?(instant or sorcery|instant|sorcery|creature|artifact|enchantment)? ?spell you cast(?: from (exile|your hand|your graveyard))? has conspire\.?$/.exec(la);
    if (m && (m[4] || m[3] == null)) {
      const ty = m[4] === 'instant or sorcery' ? 'instant and sorcery' : m[4] || null;
      rd.form = 'spell_kw'; rd.spell = { type: m[3] ? null : ty, non: m[3] ? ty : null, sub: null, from: m[5] ? m[5].replace(/^your /, '') : null };
      if (m[1]) rd.spell.colors = [CL[m[1]]].concat(m[2] ? [CL[m[2]]] : []);
      return (e.rd = rd);
    }
  }
  // T133: "Each instant and sorcery spell you cast has replicate. The replicate cost is equal to its mana cost." (Djinn
  // Illuminatus), "Science Teacher — Each Saga spell you cast has replicate. …" (Ian Chesterton): form 'spell_kw'
  // (Game#replicateSpec: the spell's own mana cost, 702.56a)
  if (rd.kw === 'replicate' && kind === 'static') {
    const la = String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim().replace(/^[^—"]{1,40}— /, '');
    const m = /^each (instant and sorcery|instant|sorcery|creature|artifact|enchantment|saga) spell you cast has replicate\. the replicate cost is equal to its mana cost\.?$/.exec(la);
    if (m) { const sub = m[1] === 'saga'; rd.form = 'spell_kw'; rd.spell = { type: sub ? null : m[1], non: null, sub: sub ? 'saga' : null, from: null }; return (e.rd = rd); }
  }
  if (rd.kw === 'warp' && kind === 'static' && f && f.zone === 'hand' && /^(\{[^}]+\})+$/.test(param)) { rd.form = 'card_grant'; rd.zone = 'hand'; rd.cost = param; return (e.rd = rd); }
  // "Suspect it / target creature / enchanted creature" (701.60; the data files it as a keyword grant: Barbed Servitor, Caught
  // Red-Handed, Convenient Target): a designation (menace, can't block) on the creature, until it is no longer suspected
  // (effects.js: the same targets as a plain grant; Game#_chars, Table#canBlock). "If it's suspected … Otherwise suspect it"
  // (Agrus Kos) and "you may suspect one of the other creatures" (Frantic Scapegoat's second ability) are other mechanics.
  // P54e: the data also files "suspect it" as menace + a cant_block restriction (Person of Interest, Clandestine Meddler, Nelly
  // Borca, Presumed Dead's granted trigger): the same designation (the restriction half is read by read/restriction.js as 'by').
  if ((rd.kw === 'menace' || rd.kw === 'suspected') && /^suspect\b/i.test(String(e.text || '').trim())) rd.kw = 'suspect';   // (T326 Hot Pursuit: filed as 'suspected')
  if (rd.kw === 'suspect') {
    // "you may suspect one of the other creatures. If you do, this creature is no longer suspected" (Frantic Scapegoat): it passes on
    if (/\bone of the other creatures\b.*\bno longer suspected\b/i.test(at)) rd.passOn = true;
    // (Agrus Kos's "If it's suspected, exile it. Otherwise, suspect it.": the branches' conditions, branch.js target_suspected / otherwise)
    rd.form = 'suspect'; rd.until = 'permanent'; return (e.rd = rd);
  }
  // "[exile it with N time counters on it and] it gains suspend" (Suspend, Epochrasite, Kang Prime): the card just exiled
  // gains suspend (702.62b; effects.js, Game#hasSuspend). A static "has suspend" is not this.
  if (rd.kw === 'suspend' && (kind !== 'static' || (def && !def.isPermanent))) {
    // the cards an earlier "if you do" exiled ("Each card exiled this way that doesn't have suspend gains suspend": Sinister
    // Concierge, The Wedding of River Song): runList does not reach this effect after that branch yet: unread, never guessed
    // T326 (The Wedding of River Song: "… you may exile a nonland card from your hand with … time counters … Then target opponent
    // does the same. Cards exiled this way that don't have suspend gain suspend.", every step in the ability's own list): each card
    // those exiles put there (ctx.exiledWay, effects.js exile), whoever owns it
    const ai = a && Array.isArray(a.effects) ? a.effects.indexOf(e) : -1;
    // (T326 day C, Sinister Concierge: "Each card exiled this way that doesn't have suspend gains suspend." after "you may exile it …
    // If you do, exile up to one target creature …": an "if you do" branch runs in the same resolution, its exiles in ctx.exiled)
    const ifDoOnly = x => x && x.op === 'branch' && x.condition && /^if you do$/i.test(String(x.condition.text || '').trim());
    if (/^(?:each card|cards) exiled this way that (?:doesn'?t|don'?t) have suspend gains? suspend\.?$/i.test(String(text || '').trim()) && ai > 0 && a.effects.slice(0, ai).filter(x => x && (x.op === 'exile' || (ifDoOnly(x) && (x.sub || []).some(y => y && y.op === 'exile')))).length >= 1 && a.effects.slice(0, ai).every(x => x && (x.op !== 'branch' || ifDoOnly(x)))) { rd.form = 'card_suspend'; rd.way = true; rd.condRead = true; return (e.rd = rd); }
    if (/\b(?:each card|cards) exiled this way\b/i.test(text || at)) { rd.unread = 'suspend granted to the cards exiled this way: ' + (text || at); return (e.rd = rd); }
    rd.form = 'card_suspend';
    // T194: "If it doesn't have suspend, it gains suspend" (The Eleventh Doctor, The Parting of the Ways): a card that already has
    // suspend keeps it (Game#hasSuspend either way), so the condition is this grant's own reading (as read/grant_ability.js says)
    if (e.condition && /^if (?:it|that card) doesn'?t have suspend$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
    return (e.rd = rd);
  }
  // Cascade granted to spells (702.85c: each grant is its own instance; P41). A static: form 'spell_kw', `spell` = { type,
  // non, sub, commander, mvMin, from, first } (Game#spellKwCount: "Sliver spells you cast have cascade", "Commander spells you
  // cast", "Spells you cast with mana value 6 or greater", "Instant and sorcery spells you cast from your hand", "The first
  // spell you cast [from exile] each turn"). An ability: form 'spell_next' ("The next [noncreature] spell you cast this turn
  // has cascade": Game#spellNext) or 'spell_turn' ("as you cast spells from your hand this turn, they gain cascade").
  // Storm granted to spells the same ways (702.40b: each instance triggers; Prismari, Storm, Force of Nature).
  // P55b: rebound granted to spells (702.88a; Cast Through Time "Instant and sorcery spells you cast from your hand have
  // rebound"): form 'spell_kw', read at resolution (Game#resolve: spellKwCount(obj, 'rebound', castFrom)). Instances are
  // redundant (702.88b). Grants to one spell by a trigger ("it gains rebound") are grant_ability's.
  if (rd.kw === 'rebound' && kind === 'static') {
    const m = /^(?:(instant|sorcery|instant and sorcery) )?spells you (?:cast|control) have rebound\.?$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
    if (m) { rd.form = 'spell_kw'; rd.spell = { type: m[1] || null, non: null, sub: null, commander: false, mvMin: null, from: null }; return (e.rd = rd); }
  }
  if (rd.kw === 'cascade' || rd.kw === 'storm' || rd.kw === 'demonstrate' || (rd.kw === 'rebound' && kind === 'static') || (rd.kw === 'improvise' && kind !== 'static') || (rd.kw === 'convoke' && kind !== 'static')) {   // P1b: "{T}: The next spell you cast this turn has convoke" (Wand of the Worldsoul)
    const K = rd.kw;
    const la = String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    const zone = z => z ? z.replace(/^your /, '') : null;
    let m;
    if (kind === 'static' && (m = /^(?:(non)?([a-z]+(?: and [a-z]+)?) )?spells you cast(?: with mana value (\d+) or greater)?(?: from (exile|your graveyard|your hand))? have ([a-z]+)\.?$/.exec(la)) && m[5] === K) {
      const w = m[2] || null, TYPES = /^(creature|artifact|enchantment|instant|sorcery|planeswalker|battle|instant and sorcery|legendary)$/;
      rd.form = 'spell_kw';
      rd.spell = { type: w && !m[1] && TYPES.test(w) ? w : null, non: m[1] && w ? w : null, sub: w && !m[1] && w !== 'commander' && !TYPES.test(w) ? w.replace(/s$/, '') : null,
        commander: w === 'commander', mvMin: m[3] ? +m[3] : null, from: zone(m[4]) };
      return (e.rd = rd);
    }
    // e2 (Abaddon the Despoiler): "During your turn, spells you cast from your hand with mana value X or less have cascade, where X is
    // the total amount of life your opponents have lost this turn" (Game#spellFits: mvMaxLoss, yourTurn)
    if (kind === 'static' && (m = /^(?:[a-z][a-z' -]* — )?during your turn, spells you cast from your hand with mana value x or less have ([a-z]+), where x is the total amount of life your opponents have lost this turn\.?$/.exec(la)) && m[1] === K) {
      rd.form = 'spell_kw'; rd.spell = { type: null, non: null, sub: null, commander: false, mvMin: null, from: 'hand', mvMaxLoss: true, yourTurn: true };
      if (e.condition && /^during your turn\b/i.test(String(e.condition.text || '').trim())) rd.condRead = true;   // (the data's condition: this sentence, read here whole)
      return (e.rd = rd);
    }
    // "Colorless spells you cast from your hand with mana value 7 or greater have "Cascade, cascade."" (Zhulodok): two instances (times)
    if (kind === 'static' && (m = /^(colorless )?spells you cast from (your hand|exile|your graveyard) with mana value (\d+) or greater have "?([a-z]+)(, \4)?\.?"?\.?$/.exec(la)) && m[4] === K) {
      rd.form = 'spell_kw'; rd.spell = { type: null, non: null, sub: null, commander: false, mvMin: +m[3], from: zone(m[2]), colorless: !!m[1] }; if (m[5]) rd.times = 2; return (e.rd = rd);
    }
    // T180: "The first spell you cast each turn that mana from a Treasure was spent to cast has cascade." (Rain of Riches): the
    // first of this turn's spells paid for (in part) with a Treasure's mana (Game#spellFits treasureFirst: obj.paidWith)
    if (kind === 'static' && (m = /^the first spell you cast each turn that mana from a treasure was spent to cast has ([a-z]+)\.?$/.exec(la)) && m[1] === K) {
      rd.form = 'spell_kw'; rd.spell = { type: null, non: null, from: null, treasureFirst: true };
      if (e.condition && /^(?:the first spell you cast each turn )?that mana from a treasure was spent to cast$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
      return (e.rd = rd);
    }
    // T326: "The first spell you cast from anywhere other than your hand each turn has demonstrate" (The Twelfth Doctor): notFrom
    if (kind === 'static' && (m = /^the first spell you cast(?: from (exile|your hand|your graveyard|anywhere other than your hand))? each turn has ([a-z]+)\.?$/.exec(la)) && m[2] === K) {
      const other = m[1] === 'anywhere other than your hand';
      rd.form = 'spell_kw'; rd.spell = { type: null, non: null, from: other ? null : zone(m[1]), notFrom: other ? 'hand' : null, first: true };
      // T23 (Wild-Magic Sorcerer): the data's condition "the first spell you cast from exile each turn" is this same reading (Game#spellKwCount)
      if (e.condition && /^the first spell you cast(?: from (?:exile|your hand|your graveyard|anywhere other than your hand))? each turn$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
      return (e.rd = rd);
    }
    // T326 (Elda, Conjurer of Spectacle): "The first nonlegendary creature spell you cast each turn has demonstrate": the first of
    // that kind this turn (Game#spellFits firstKind)
    if (kind === 'static' && (m = /^the first (nonlegendary )?(creature|artifact|enchantment|instant|sorcery|noncreature) spell you cast each turn has ([a-z]+)\.?$/.exec(la)) && m[3] === K) {
      rd.form = 'spell_kw'; rd.spell = { type: m[2] === 'noncreature' ? null : m[2], non: m[2] === 'noncreature' ? 'creature' : null, from: null, firstKind: true };
      if (m[1]) rd.spell.nonLegendary = true;
      if (e.condition && /^the first (?:nonlegendary )?[a-z]+ spell you cast each turn$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
      return (e.rd = rd);
    }
    // T133: "the next instant spell and the next sorcery spell you cast this turn each have cascade" (Smoldering Stagecoach): one
    // spell_next entry per "the next …" (Game#spellGrantsNow uses each up by the first spell that fits it)
    if (kind !== 'static' && (m = /\b(the next (?:non)?(?:creature|artifact|enchantment|instant|sorcery) spell(?: and the next (?:non)?(?:creature|artifact|enchantment|instant|sorcery) spell)+) you cast this turn each have ([a-z]+)\b/.exec(la)) && m[2] === K) {
      const spells = m[1].split(/ and (?=the next )/).map(p => { const w = /^the next (non)?([a-z]+) spell$/.exec(p); return { type: w[1] ? null : w[2], non: w[1] ? w[2] : null, from: null }; });
      rd.form = 'spell_next'; rd.spell = spells[0]; rd.spells = spells; return (e.rd = rd);
    }
    if (kind !== 'static' && (m = /\bthe next (?:(non)?(creature|artifact|enchantment|instant or sorcery|instant|sorcery) )?spell you cast this turn has ([a-z]+)\b/.exec(la)) && m[3] === K) {
      const w = m[2] === 'instant or sorcery' ? 'instant and sorcery' : m[2];   // spellFits: "a and b" is either
      rd.form = 'spell_next'; rd.spell = { type: m[1] ? null : w || null, non: m[1] ? w : null, from: null }; return (e.rd = rd);
    }
    // T326: "Delirium — This spell has cascade as long as there are four or more card types among cards in your graveyard." (Bloodbraid
    // Marauder): the card's own spell, while the condition holds as it is cast (Game#cast: selfSpellKw; the condition read/branch.js's)
    { const sm = kind === 'static' && /^(?:[a-z][a-z' -]* — )?this spell has ([a-z]+) as long as (.+?)\.?$/.exec(la);
      if (sm && sm[1] === K) { let c = null; try { c = require('./branch').read({ text: 'if ' + sm[2] }); } catch (_) { c = null; }
        if (c && !c.unread && c.k !== 'text') { rd.form = 'self_spell'; rd.cond = 'if ' + sm[2]; rd.condRead = true; return (e.rd = rd); } } }
    // trip3 (Bigger on the Inside: Enchanted permanent has "{T}: Target player adds two mana of any one color. The next spell they cast
    // this turn has cascade."): the next spell of the player who got the mana (effects.js spell_next who 'adds_target': the add_mana's pick)
    if ((m = /(?:^|"|: )target player adds [^."]+\. the next spell they cast this turn has ([a-z]+)\.?"?\.?$/.exec(la)) && m[1] === K) {
      rd.form = 'spell_next'; rd.spell = { type: null, non: null, from: null }; rd.who = 'adds_target'; return (e.rd = rd); }
    if (K === 'cascade' && kind !== 'static' && /\bas you cast spells from your hand this turn, they gain cascade\b/.test(la)) { rd.form = 'spell_turn'; rd.spell = { type: null, non: null, from: 'hand' }; return (e.rd = rd); }
    rd.unread = 'spells granted ' + K + ': ' + la; return (e.rd = rd);
  }
  // Undaunted granted to spells (702.125; P41): "the next artifact creature spell and the next Spacecraft spell you cast
  // this turn have undaunted" (Võx): form 'spell_next' with `spells`, one entry per "the next …" (Game#spellGrantsNow;
  // Game#spellCost cuts {1} per opponent).
  if (rd.kw === 'undaunted') {
    const la = String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    // the data files "the next A spell and the next B spell" as one effect each, its own words in target.object.text
    const own = String((e.target && e.target.object && e.target.object.text) || '').toLowerCase().trim();
    const m = kind !== 'static' && (/^(the next .+? spell) you cast this turn$/.exec(own) || /\b(the next .+?) you cast this turn ha(?:s|ve) undaunted\b/.exec(la));
    const parts = m ? m[1].split(/ and (?=the next )/) : [];
    const spells = parts.map(p => {
      const w = (/^the next (.+?) spell$/.exec(p) || [])[1];
      if (!w) return null;
      if (w === 'artifact creature') return { type: null, all: ['artifact', 'creature'], non: null, from: null };
      if (/^(creature|artifact|enchantment|instant|sorcery)$/.test(w)) return { type: w, non: null, from: null };
      if (/^[a-z]+$/.test(w)) return { type: null, non: null, sub: w, from: null };
      return null;
    });
    if (spells.length && spells.every(Boolean)) { rd.form = 'spell_next'; rd.spell = spells[0]; rd.spells = spells; return (e.rd = rd); }
    rd.unread = 'spells granted undaunted: ' + la; return (e.rd = rd);
  }
  // K1: the card's own keyword line ("Protection from black; flanking", Riftmarked Knight) filed as a grant to itself: the
  // printed keyword (read/keyword.js), not a second instance (two flanking triggers)
  if (['flanking', 'persist', 'undying', 'evolve', 'modular', 'bloodthirst'].includes(rd.kw) && ((f && f.or_self) || (!f && a && a.applies_to && a.applies_to.or_self)) && def && def.keywords && def.keywords.has(rd.kw)
    && (require('./keyword').keywordItems(at.trim().replace(/\s*\([^)]*\)/g, '')) || []).some(it => it === rd.kw || it.startsWith(rd.kw + ' '))) { rd.form = 'read_elsewhere'; rd.where = 'def.keywords'; return (e.rd = rd); }
  // T326: the card's own "Partner with Amy Pond" line filed as a grant (Rory Williams): the printed keyword (read/keyword.js)
  if (rd.kw === 'partner with' && def && def.keywords && def.keywords.has('partner with') && /^partner with [^.\n]+$/i.test(String(at || '').trim().replace(/\s*\([^)]*\)/g, ''))) { rd.form = 'read_elsewhere'; rd.where = 'def.keywords'; return (e.rd = rd); }
  // the card's own "Trample over planeswalkers" line filed as a grant to itself (Thrasta): the printed keyword
  if (rd.kw === 'trample over planeswalkers' && /^trample over planeswalkers\b/i.test(at.trim()) && f && f.or_self) { rd.form = 'read_elsewhere'; rd.where = 'def.keywords'; return (e.rd = rd); }
  // T24: "Whenever you cast an instant or sorcery spell from your hand, [if …,] that spell gains rebound" (Taigam, Ojutai Master;
  // 702.88): the spell cast (the trigger's event object) has rebound as it resolves (effects spellGains, Game#resolve)
  // T289: "Whenever you cast an instant or sorcery spell …, you may copy it. If you do, those spells gain wither." (Spinerock
  // Tyrant): the spell cast and the copy this trigger made have the damage keyword as they resolve (effects spellGains `both`,
  // Game#srcKw)
  if (kind === 'triggered' && ['wither', 'infect', 'lifelink', 'deathtouch'].includes(rd.kw) && new RegExp('^those spells gain ' + rd.kw + '\\.?$').test(String(text || '').toLowerCase().trim())
    && /^whenever you cast an? [a-z ,]*?spell\b[^.]*?, you may copy it\./.test(String(at || '').toLowerCase())) { rd.form = 'spell_gains'; rd.both = true; return (e.rd = rd); }
  if (rd.kw === 'rebound' && SPELL_GAINS.test(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').trim())) { rd.form = 'spell_gains'; return (e.rd = rd); }
  // T67: "Spells you cast have ripple 4" (Thrumming Stone): each spell its controller casts has that ripple (Game#cast, beside the
  // printed one; 702.60b: each instance triggers); "Each creature card in your hand has ninjutsu {2}{U}{B}" (Satoru Umezawa):
  // Game#ninjutsuOptions offers it for every creature card in its controller's hand
  { const wl = String((a && a.text) || at || '').replace(/\s*\([^)]*\)/g, '').trim();
    let m;
    if (rd.kw === 'ripple' && (m = /^spells you cast have ripple (\d+)\.?$/i.exec(wl))) { rd.form = 'spell_kw'; rd.spell = { type: null, non: null, from: null }; rd.n = +m[1]; return (e.rd = rd); }
    // "Goblin Formula — Each nonland card in your graveyard has mayhem. The mayhem cost is equal to its mana cost." (Green Goblin):
    // Game#mayhemOk / castable mode 'mayhem' for a nonland card its controller discarded this turn, for its mana cost
    if (rd.kw === 'mayhem' && /^(?:[^—]{1,40}—\s*)?each nonland card in your graveyard has mayhem\. the mayhem cost is equal to its mana cost\.?$/i.test(wl)) { rd.form = 'gy_mayhem'; return (e.rd = rd); }
    if (rd.kw === 'ninjutsu' && (m = /^each creature card in your hand has ninjutsu ((?:\{[^}]+\})+)\.?$/i.exec(wl))) { rd.form = 'hand_ninjutsu'; rd.cost = m[1]; return (e.rd = rd); } }
  // T114: keywords granted to cards in a hand / to a spell, read where they are used (never on a permanent):
  { const wl = String((a && a.text) || at || '').replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
    let m;
    // "Each land card in your hand has cycling {R}" (Tectonic Reformation), "Each Sliver card in each player's hand has
    // slivercycling {3}" (Homing Sliver): 'hand_cycling' (Game#grantedHandAbilities): `line` the keyword line the card gets,
    // `allHands` when every player's hand is meant; which cards: the data's subject filter (e.target.object / applies_to)
    if (/cycling$/.test(rd.kw) && kind === 'static' && (m = /^each ([a-z]+) card in (your|each player'?s) hand has ((?:[a-z]+)?cycling) ((?:\{[^}]+\})+)\.?$/.exec(wl)) && m[3] === rd.kw) {
      rd.form = 'hand_cycling'; rd.line = m[3][0].toUpperCase() + m[3].slice(1) + ' ' + m[4].toUpperCase(); rd.cardWord = m[1]; rd.allHands = m[2] !== 'your'; return (e.rd = rd); }
    // "Each enchantment card in your hand has miracle. Its miracle cost is equal to its mana cost reduced by {4}." (Aminatou,
    // Veil Piercer): 'hand_miracle' (Game#miracleGrant): `cardWord`, `cut` (generic mana taken off its mana cost)
    if (rd.kw === 'miracle' && kind === 'static' && (m = /^each ([a-z]+) card in your hand has miracle\. its miracle cost is equal to its mana cost reduced by \{(\d+)\}\.?$/.exec(wl))) {
      rd.form = 'hand_miracle'; rd.cardWord = m[1]; rd.cut = +m[2]; return (e.rd = rd); }
    // T121: a fixed miracle cost: "Each instant and sorcery card in your hand has miracle {2}" (Lorehold, the Historian),
    // "Nonland cards in your hand have miracle {0}" (Molecule Man): `cardWord` (the words, any of them), `cost`
    if (rd.kw === 'miracle' && kind === 'static' && (m = /^(?:each )?([a-z]+(?: and [a-z]+)?) cards? in your hand ha(?:s|ve) miracle ((?:\{[^}]+\})+)\.?$/.exec(wl))) {
      const ws = m[1].split(' and ');
      if (ws.every(w => w === 'nonland' || ['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle', 'land'].includes(w))) { rd.form = 'hand_miracle'; rd.cardWord = ws; rd.cut = 0; rd.cost = m[2].toUpperCase(); return (e.rd = rd); } }
    // "Whenever you cast a Vampire creature spell, it gains bloodthirst 3." (Bloodlord of Vaasgoth): the spell cast has it as
    // it resolves and enters (effects spellGains, Game#_entered): 'spell_gains' with `n`
    if (rd.kw === 'bloodthirst' && kind === 'triggered' && (m = /^whenever you cast an? [a-z ]*?spell, (?:it|that spell) gains bloodthirst (\d+)\.?$/.exec(wl))) {
      rd.form = 'spell_gains'; rd.n = +m[1]; return (e.rd = rd); }
    // T195: "Whenever you cast an artifact creature spell, it gains sunburst." (Lux Artillery): one instance on the spell, counted as
    // it enters (Game#_entered: obj.gainedKwN)
    if (rd.kw === 'sunburst' && kind === 'triggered' && /^whenever you cast an? [a-z ]*?spell, (?:it|that spell) gains sunburst\.?$/.test(wl)) {
      rd.form = 'spell_gains'; rd.n = 1; return (e.rd = rd); }
    // "{T}: The next spell of the chosen type you cast this turn can be cast as though it had flash." (Progenitor's Icon):
    // 'flash_turn' for the source's chosen creature type (effects.js: obj.chosenType)
    if (rd.kw === 'flash' && kind !== 'static' && /(?:^|: )the next spell of the chosen type you cast this turn can be cast as though it had flash\.?$/.test(wl)) {
      rd.form = 'flash_turn'; rd.until = 'eot'; rd.next = true; rd.chosenType = true; rd.spellType = null; return (e.rd = rd); }
    // "If you cast a spell this way, you may cast it as though it had flash." after a top-of-library permission (Elsha of the
    // Infinite): read with that permission (read/play_from_zone.js st.flashRider, Game#flashOk); nothing on a permanent
    if (rd.kw === 'flash' && kind === 'static' && /\bfrom the top of your library\. if you cast a spell this way, you may cast it as though it had flash\.?$/.test(wl)) {
      rd.form = 'read_elsewhere'; rd.where = 'play_from_zone flashRider'; return (e.rd = rd); } }
  // T326: "Creature spells you cast gain offspring {2} as you cast them." (Zinnia, Valley's Voice; 702.175a): an optional
  // additional cost those spells have (form 'spell_kw' with `cost`: Game#optSpec, paid as Game#castable / the live driver ask)
  if (rd.kw === 'offspring' && kind === 'static') { const m = /^(?:([a-z]+) )?spells you cast gain offspring ((?:\{[0-9wubrgc]\})+) as you cast them\.?$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
    if (m && (!m[1] || /^(creature|artifact|enchantment)$/.test(m[1]))) { rd.form = 'spell_kw'; rd.spell = { type: m[1] || null, non: null, from: null }; rd.cost = m[2].toUpperCase(); return (e.rd = rd); } }
  // trip3 (Hugh, First of Many): "Artifact spells you cast have replicate {2}{U}." (702.56a): an optional additional cost those spells
  // have, paid any number of times (form 'spell_kw' with `cost`: Game#optSpec, Game#replicateSpec; a copy for each payment)
  if (rd.kw === 'replicate' && kind === 'static') { const m = /^(?:(creature|artifact|enchantment|instant|sorcery) )?spells you cast have replicate ((?:\{[0-9wubrgc]\})+)\.?$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
    if (m) { rd.form = 'spell_kw'; rd.spell = { type: m[1] || null, non: null, from: null }; rd.cost = m[2].toUpperCase(); return (e.rd = rd); }
    // c5c34c (Threefold Signal): "Each spell you cast that's exactly three colors has replicate {3}." (Game#spellFits nColors)
    const m3 = /^each spell you cast that'?s exactly (one|two|three|four|five) colou?rs? has replicate ((?:\{[0-9wubrgc]\})+)\.?$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
    if (m3) { rd.form = 'spell_kw'; rd.spell = { type: null, non: null, from: null, nColors: { one: 1, two: 2, three: 3, four: 4, five: 5 }[m3[1]] }; rd.cost = m3[2].toUpperCase(); return (e.rd = rd); } }
  // T326: "If this spell was kicked, it has split second." (Molten Disaster; 702.61a): the spell's own split second while it is on
  // the stack, when it was kicked (Table#splitSecond: obj.kicked)
  if (rd.kw === 'split second' && kind === 'static' && def && !def.isPermanent && /^if this spell was kicked, it has split second\.?$/i.test(String(at || '').replace(/\s*\([^)]*\)/g, '').trim())) {
    rd.form = 'spell_self'; rd.when = 'kicked'; rd.condRead = true; return (e.rd = rd); }
  // "enter as a copy of …, except it has changeling" (Omni-Changeling): the copy's exception (read/copy_permanent.js except.kw;
  // effects.js exceptDef makes the copy every creature type, 702.73a)
  if (rd.kw === 'changeling' && /\bas a copy of\b[^.]*,? except it has changeling\.?$/i.test(at.trim())) {
    const line = at.split('\n').find(l => /\bas a copy of\b/i.test(l)) || at, cr = require('./copy_permanent').enterOf(line);
    if (cr && !cr.unread && cr.except && (cr.except.kw || []).includes('changeling')) { rd.form = 'read_elsewhere'; rd.where = 'clone'; return (e.rd = rd); } }
  // T244: "When you next cast an instant or sorcery spell [from your hand] this turn, it gains rebound." (Narset Transcendent;
  // 603.7 delayed trigger, 702.88): a delayed cast trigger set up now (effects.js form 'next_gains', Game#emit delayedCast);
  // when it resolves the spell gains the keyword (spellGains)
  // (T342: "When you next cast an artifact spell this turn, that spell gains sunburst." (Solar Array's mana rider, cards.js
  //  nextGainsRefile): sunburst too (Game#_entered counts the instance: spellGains n 1), any one card type, read on the effect's
  //  own words when they are the whole sentence)
  if ((rd.kw === 'rebound' || rd.kw === 'sunburst') && kind !== 'static') { const cl = x => String(x || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    const re = rd.kw === 'rebound' ? /(?:^|: )when you next cast an? (instant or sorcery|instant|sorcery) spell( from your hand)? this turn, it gains rebound\.?$/ : /(?:^|: |\. )when you next cast an? (artifact|creature|enchantment|planeswalker|instant|sorcery|instant or sorcery) spell( from your hand)? this turn, (?:it|that spell) gains sunburst\.?$/;
    const nm = re.exec(cl(text)) || re.exec(cl(at));
    if (nm && !e.condition) { rd.form = 'next_gains'; rd.types = nm[1].split(' or '); rd.from = nm[2] ? 'hand' : null; return (e.rd = rd); } }
  // T326 (Summon: Brynhildr II, III): "When you next cast a creature spell this turn, it gains haste until end of turn": the same
  // delayed cast trigger (form 'next_gains'); the creature it becomes has haste that turn (effects.js castGains hasteEot)
  if (rd.kw === 'haste' && kind !== 'static' && !e.condition) { const cl = x => String(x || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    const re = /(?:^|: |\. |— )when you next cast an? (creature) spell this turn, it gains haste until end of turn\.?$/;
    const nm = re.exec(cl(text)) || re.exec(cl(at));
    if (nm) { rd.form = 'next_gains'; rd.types = ['creature']; rd.from = null; return (e.rd = rd); } }
  // T326 (Bohn, Beguiling Balladeer): "Each nonland card in your hand without foretell has foretell. Its foretell cost is equal to its
  // mana cost reduced by {2}.": a card of yours in hand may be foretold (Game#handForetellCut; the foretold card's obj.foretoldCut)
  if (rd.kw === 'foretell' && kind === 'static') { const m = /^each nonland card in your hand without foretell has foretell\. its foretell cost is equal to its mana cost reduced by \{(\d+)\}\.?$/.exec(String(at || '').toLowerCase().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim());
    if (m) { rd.form = 'hand_foretell'; rd.cut = +m[1]; return (e.rd = rd); } }
  // T326 day A (Chiss-Goria, Forge Tyrant): "You may cast an artifact spell from among them this turn. If you do, it has affinity for
  // artifacts.": the permission's rider (read/play_from_zone.js rd.affinity; effects.js grant o.playAffinity, Game#spellCost)
  if (rd.kw === 'affinity' && kind !== 'static' && /\byou may cast an? ([a-z]+) spell from among them this turn\. if you do, it has affinity for \1s\b/i.test(String(at || ''))) { rd.form = 'read_elsewhere'; rd.where = 'play_from_zone'; return (e.rd = rd); }
  // T326 day A (Ezio Auditore da Firenze): "Assassin spells you cast have freerunning {B}{B}." (Game#freerunCost reads the static)
  if (rd.kw === 'freerunning' && kind === 'static' && /^[a-z]+ spells you cast have freerunning (?:\{[^}]+\})+\.?$/i.test(String(at || '').trim()) && /^(?:\{[^}]+\})+$/.test(String(e.keyword_param || '').trim())) { rd.form = 'read_elsewhere'; rd.where = 'freerun_grant'; return (e.rd = rd); }
  // T326 (Dragon's Eye Savants: "Morph—Reveal a blue card in your hand."): the data files the card's own morph line as a static
  // grant to itself: the keyword's (read/keyword.js faceUpKw), not a grant
  if (/^(?:morph|megamorph|disguise)$/.test(rd.kw) && kind === 'static' && new RegExp('^' + rd.kw + '\\s*[—–-]').test(String(at || '').trim().toLowerCase())) { let fk = null; try { fk = require('./keyword').faceUpKw(def); } catch (_) { fk = null; } if (fk && fk.kind === rd.kw) { rd.form = 'read_elsewhere'; rd.where = 'keyword'; return (e.rd = rd); } }
  // T326 (Thermal Flux): "Target nonsnow permanent becomes snow until end of turn." / "Target snow permanent isn't snow until end of turn.":
  // the supertype for the turn (effects.js snow_shape: a layers.js shape, 205.4a)
  if ((rd.kw === 'snow' || rd.kw === 'not snow') && rd.until === 'eot' && e.target && e.target.n_targets === 1 && /^target (?:non)?snow permanent (?:becomes snow|isn'?t snow) until end of turn\.?$/i.test(String(e.text || '').trim())) { rd.form = 'snow_shape'; rd.add = rd.kw === 'snow'; return (e.rd = rd); }
  // c5 (Blaster, Combat DJ): "Other nontoken artifact creatures and Vehicles you control have modular 1": Game#grantedModular reads the
  // static (the counters as each enters, 702.43a / 614.12; the dies trigger, Game#emit)
  if (rd.kw === 'modular' && kind === 'static' && /^other nontoken artifact creatures and vehicles you control have modular (\d+)\.?$/i.test(String(at || '').trim()) && String(e.keyword_param || '').trim() === /(\d+)\.?$/.exec(String(at).trim())[1]) { rd.form = 'read_elsewhere'; rd.where = 'modular_grant'; rd.n = +e.keyword_param; return (e.rd = rd); }
  // c5c34c (Kodama of the Center Tree): "~ has soulshift X, where X is the number of Spirits you control.": its own soulshift, X counted
  // as the trigger chooses its target (cards.js soulshift trigger, mv_cmp spirits; filter.js)
  if (rd.kw === 'soulshift' && kind === 'static' && def && / has soulshift x, where x is the number of spirits you control\.?$/i.test(String(at || '').trim()) && String(at).toLowerCase().startsWith(String(def.name).toLowerCase() + ' has ')) { rd.form = 'read_elsewhere'; rd.where = 'soulshift_spirits'; return (e.rd = rd); }
  // e3 (Cathedral of Serra, Adventurers' Guildhouse): '<colour> legendary creatures you control have "bands with other legendary
  // creatures."': the keyword 'bands with other legendary' (Game#formBands, Table#blockShare / combat damage: banding among legendaries, 702.22c)
  // (c5c34c Unholy Citadel: the data's keyword the whole phrase)
  if ((rd.kw === 'bands with other' || rd.kw === 'bands with other legendary creatures') && /\bhave "bands with other legendary creatures\.?"/i.test(String(at || ''))) { rd.kw = 'bands with other legendary'; if (/^granted bands with other legendary creatures: not read when granted$/.test(rd.unread || '')) delete rd.unread; }
  // trip3 (Leonin Surveyor): the card's own "Start your engines!" line filed as a keyword grant: the keyword itself (Game#_entered speed,
  // 702.179a), nothing granted
  if (rd.kw === 'start your engines!' && kind === 'static' && /^start your engines!?$/i.test(String(at || '').trim())) { rd.form = 'read_elsewhere'; rd.where = 'speed'; return (e.rd = rd); }
  // b60 (Yume, Chronicler of Valor: "The first spell you cast during each of your turns has assist."): assist (702.132a) lets another
  // player pay some generic mana; every other seat is an AI that never offers (cards.js KEYWORDS_MOOT 'assist'): nothing to grant
  if (rd.kw === 'assist') { rd.form = 'read_elsewhere'; rd.where = 'assist: no other seat pays'; return (e.rd = rd); }
  if (!GRANT_READ.has(rd.kw) && !/^(lose:|blim:|lure_one_by:[a-z]+$|extra_block:\d+$|block_any$|by_toughness$|abs_power$|defender_ok$|as_unblocked$|bands with other legendary$)/.test(rd.kw)) { rd.unread = 'granted ' + rd.kw + ': not read when granted'; return (e.rd = rd); }
  // "Each land of the chosen type has phasing" (Shimmer): the land type chosen as it enters is not kept; never every land
  if (rd.kw === 'phasing' && !/^each land of the chosen type has phasing\b/i.test(String(at).trim()) && /\bchosen type\b/i.test(String((e.target && e.target.object && e.target.object.text) || '') + ' ' + at)) { rd.unread = 'phasing to lands of a chosen land type: the choice is not kept'; return (e.rd = rd); }
  // the card's own "Bushido 2" / "Rampage 3" line, filed as a grant to itself: the printed keyword (def.keywords, Game#kwParams)
  if ((rd.kw === 'bushido' || rd.kw === 'rampage' || rd.kw === 'poisonous' || rd.kw === 'firebending' || rd.kw === 'frenzy' || rd.kw === 'afflict') && new RegExp('^' + rd.kw + ' \\d+(?:\\s*\\(.*\\))?$', 'i').test(at.trim())) { rd.form = 'read_elsewhere'; rd.where = 'def.keywords'; return (e.rd = rd); }
  // "enter as a copy …, except it has vanishing 3 if that creature doesn't have vanishing" (Flesh Duplicate): the copy's
  // exception, with its number and its condition, is not read here
  if (rd.kw === 'vanishing' && /\bas a copy of\b/i.test(at)) {
    const line = at.split('\n').find(l => /\bas a copy of\b/i.test(l)) || at, cr = require('./copy_permanent').enterOf(line);
    if (cr && !cr.unread && cr.except && cr.except.kwIfNot && cr.except.kwIfNot.kw === 'vanishing') { rd.form = 'read_elsewhere'; rd.where = 'clone'; return (e.rd = rd); }   // T178: read/copy_permanent.js except.kwIfNot, Game#_entered
    rd.unread = 'vanishing as a copy\'s exception: not read'; return (e.rd = rd);
  }
  // Equip [cost] granted to Equipment (Astor "Equipment you control have equip {1}"): rd.n = the cost, kept in kwParam;
  // Game#grantedAbilities builds the ability. Making other things Equipment first (Blood / Clue tokens, The Irencrag) is not read.
  if (rd.kw === 'equip') {
    // T326: "Blood tokens you control are Equipment in addition to their other types and have … equip {2}" (Arterial Alchemy): a
    // static whose change_type adds the subtype to the same group (layers.js: def.isEquipment), so Game#grantedAbilities sees it
    const becomes = /\bequipment in addition to\b|\bbecome an? (?:legendary )?equipment\b/i.test(at);
    const addsEq = becomes && a && a.kind === 'static' && /^[a-z ,-]+ you control are equipment in addition to their other types and have "[^"]+" and equip \{\d+\}\.?$/i.test(at.trim())
      && (a.effects || []).some(x => x && x.op === 'change_type');
    // T326 (The Irencrag): "… become a legendary Equipment artifact named … If you do, it gains equip {3} and "…" and loses all other
    // abilities": the equip is the text of the new shape (read/change_type.js sp.gains; layers.js builds it)
    const ctGains = becomes && ((a && a.effects) || []).some(x => { if (!x || x === e || x.op !== 'change_type') return false; const r = require('./change_type').read(x, a, def); return !!(r && r.sp && typeof r.sp.gains === 'string' && /(?:^|\n)equip \{/i.test(r.sp.gains)); });
    if (ctGains) { rd.form = 'read_elsewhere'; rd.where = 'change_type'; return (e.rd = rd); }
    if (becomes && !addsEq) { rd.unread = 'equip granted to what becomes Equipment: not read'; return (e.rd = rd); }
    const c = /^((?:\{[^}]+\})+)$/.exec(String(param || '').replace(/\s+/g, '')) || /\bequip\s*((?:\{[^}]+\})+)/i.exec(at);
    if (!c) { rd.unread = 'equip cost not read: ' + (param || at); return (e.rd = rd); }
    rd.n = c[1].toUpperCase();
  }
  // Outlast [cost] granted (Enduring Sliver "other Sliver creatures you control have outlast {2}"): rd.n = the cost, kept
  // in kwParam; Game#grantedAbilities builds the ability. The card's own "Outlast {2}" line filed as a grant: k7c builds it.
  if (rd.kw === 'outlast') {
    if (/^outlast\s*(?:\{[^}]+\})+(?:\s*\(.*\))?$/i.test(at.trim())) { rd.form = 'read_elsewhere'; rd.where = 'k7c.js'; return (e.rd = rd); }
    const c = /^((?:\{[^}]+\})+)$/.exec(String(param || '').replace(/\s+/g, '')) || /\boutlast\s*((?:\{[^}]+\})+)/i.exec(at);
    if (!c) { rd.unread = 'outlast cost not read: ' + (param || at); return (e.rd = rd); }
    rd.n = c[1].toUpperCase().replace(/\s+/g, '');
  }
  if (rd.kw === 'afterlife' || rd.kw === 'bloodthirst' || rd.kw === 'fabricate' || rd.kw === 'afflict' ||rd.kw === 'crew' || rd.kw === 'saddle' || rd.kw === 'annihilator' || rd.kw === 'bushido' || rd.kw === 'rampage' || rd.kw === 'poisonous' || rd.kw === 'firebending' || rd.kw === 'renown' || rd.kw === 'frenzy' || rd.kw === 'absorb') { const n = parseInt(param, 10);
    // P1b: "Ulamog has annihilator X, where X is the number of +1/+1 counters on it", "Fumiko has bushido X, where X is the number
    // of attacking creatures": `nX` ('counters' | 'attacking'), counted by Game#kwParams as the instance triggers
    const wx = /^x$/i.test(String(param || '').trim()) || /\b(?:has|gains?) [a-z]+ X\b/.test(at) ? /\bwhere X is the number of (\+1\/\+1 counters on (?:it|him|her|this creature|~)|attacking creatures)(?!\w)/i.exec(at + ' ' + text) : null;
    if (wx) { rd.nX = /counters/i.test(wx[1]) ? 'counters' : 'attacking'; rd.n = { x: rd.nX }; }
    else if (!Number.isFinite(n)) { rd.unread = rd.kw + ' number not read: ' + (param || text || at); return (e.rd = rd); } else rd.n = n; }
  if (rd.kw === 'mobilize') {
    const n = parseInt(param, 10), fm = norm(e.n && e.n.formula).toLowerCase();
    rd.mobilize = Number.isFinite(n) ? n : /^x$/i.test(param) && fm === 'its power' ? 'power' : null;
    if (rd.mobilize == null) { rd.unread = 'mobilize number not read: ' + (param || text || at); return (e.rd = rd); }
  }

  // static subjects with no filter in the data
  { const lg = kind === 'static' && /^creatures you control with ([a-z]+) lose \1 and gain ([a-z]+)\.?$/i.exec(at); if (lg) rd.subject = { lose: lg[1].toLowerCase(), gain: lg[2].toLowerCase() }; }
  if (kind === 'static' && !(a && a.applies_to) && !f && !rd.subject) {
    if (/^(other )?creatures you control have [a-z ]+\.?$/i.test(at)) rd.subject = { all: 'creature', other: /^other /i.test(at) };
    else if (def && !def.isCreature && !def.isAura && !def.isEquipment) {
      const sm = /^(?:(attacking|blocking) )?([a-z]+?)(?:e?s)? you control have ([a-z ]+)\.?$/i.exec(at);
      if (sm && !/^(creature|permanent|land|artifact)$/i.test(sm[2])) rd.subject = { sub: sm[2][0].toUpperCase() + sm[2].slice(1).toLowerCase() };
    }
  }
  // T199 detector: a static grant to SPELLS left 'plain' gives the keyword to permanents only (Lo and Li's Lesson half was counted
  // verified that way): the effect's own words name spells as its subject and no spell form above read it
  if (rd.form === 'plain' && kind === 'static' && /^(?:[a-z]+ )*?spells you (?:control|cast) (?:have|has)\b/i.test(text)) rd.unread = 'keyword granted to spells, read as permanents: ' + text;
  // T237 detector: "The chosen creature gains indestructible" where the creature was chosen as the permanent entered (Dauntless
  // Bodyguard): 'plain' with the data's filter text "the chosen creature" (or none) gave it to nothing; no reader keeps that choice for a grant
  // (T326 day C: "choose another creature you control" as it enters (read/choose.js own_creature, Game#_entered obj.chosenPerm):
  // that creature gets it (rd.chosenPerm, effects.js grant_keyword))
  if (rd.form === 'plain' && !rd.unread && (!f || /^the chosen creature$/i.test(norm(f.text))) && /\bthe chosen creature (?:gains|has|gets)\b/i.test(String(e.text || '') || at) && def && require('./choose').enterChoices(def).some(c => c.kind === 'own_creature')) rd.chosenPerm = true;
  // c5c34c (Optimus Prime, Autobot Leader): "bolster N. The chosen creature gains <kw> until end of turn": the creature the bolster chose
  if (rd.form === 'plain' && !rd.unread && /^the chosen creature gains\b/i.test(String(e.text || '').trim()) && /\bbolster \d+\. the chosen creature gains\b/i.test(at)) rd.chosenBolster = true;
  // c5c34c detector: "The chosen creature gains …" with no choice this reader keeps (the data's filter has no words): a gap, not a creature of the AI's pick
  if (rd.form === 'plain' && !rd.unread && !rd.chosenPerm && !rd.chosenBolster && /^the chosen creature (?:gains|has|gets)\b/i.test(String(e.text || '').trim())) rd.unread = 'the chosen creature: no choice kept for this grant: ' + e.text;
  if (rd.form === 'plain' && !rd.unread && !rd.chosenPerm && (!f || /^the chosen (?:creature|permanent)$/i.test(norm(f.text))) && /\bthe chosen (?:creature|permanent) (?:gains|has|gets)\b/i.test(String(e.text || '') || at)) rd.unread = 'the chosen object of an "as it enters, choose" is not kept for this grant: ' + (e.text || at);
  return (e.rd = rd);
}

function walk(effs, a, def) { for (const e of effs || []) { if (!e) continue; read(e, a, def); walk(e.sub, a, def); walk([].concat(e.then || []), a, def); walk([].concat(e.else || []), a, def); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, def); } }
function parse(def) {
  // "As this enters, choose a card type" (Serra's Emissary): Game#_entered asks (obj.chosenCardType)
  def.chooseCardType = /\bas [^.\n]*? enters(?: the battlefield)?, choose a card type\b/i.test(def.text || '');
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walk(a.effects, a, def); }
  for (const a of def.abilities || []) if (a && a.effects) walk(a.effects, a, def);
}

/** c5: the modular N a static of `def` gives its controller's other nontoken artifact creatures and Vehicles (Blaster, Combat DJ), or 0. */
function modularGrant(def) {
  let n = 0;
  for (const rec of (def && def.statics) || []) for (const e of (rec.a && rec.a.effects) || []) if (e && e.op === 'grant_keyword' && /^modular$/i.test(String(e.keyword || ''))) { const r = read(e, rec.a, def); if (r && r.where === 'modular_grant') n += r.n; }
  return n;
}
module.exports = { SPELL_GAINS, parse, read, protQuality, GRANT_READ, lasting, modularGrant };
