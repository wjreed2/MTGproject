'use strict';
// The restriction part (P8): "can't" and "only" effects, read ONCE from the card's words into plain fields. Every wording
// decision the engine makes about a restriction lives here; the places that enforce one (Game#continuous / audit / castable /
// activatable / _untapLocks / _entersTapped / mayAttackAt, Table#locksOn / cantCast / canBlock / uncounterable, effects.js
// OPS.restriction / restrictOnce, legal.js) read the fields only.
//
// Per restriction effect, e.rd = {
//   key     what it was read from (an effect copied with other words is read again)
//   k       the kind (the data's restriction_kind, or 'other')
//   binds   who it binds: 'self' (the source) | 'object' (the permanents it names) | 'you' | 'opponents' | 'each' |
//           'target_player' | 'enchanted_player'
//   dur     'static' (while the source stays) | 'eot' | 'next_turn' (until your next turn) | 'next_untap' | 'combat' |
//           'game' | 'once' (the rest of a spell's resolution)
//   kws     pseudo-keywords it amounts to on what it restricts (unblockable, cant_block, cant_attack, indestructible,
//           hexproof, shroud), or null
//   st      how a STATIC ability with it is honoured: { kind } as rules.classifyStatic returns it, or null
//   form    how it is done ON RESOLUTION (OPS.restriction): 'emblem_nomax' | 'life_lock' | 'no_block_colour' |
//           'no_combat_dmg' | 'become_blocked' | 'lose_prev' | 'attack_next_combat' | 'opps_attack_turn' | 'attack_bar' | 'tidebinder' | 'gambit_remove' |
//           'remove_combat' (rc, att, blk, own) | 'gambit' | 'vow' | 'goad' | 'cast_ban_next' | 'extra_land' | 'kw' | 'untap' | 'uncounterable' | 'cast_ban' |
//           'mana_persists' | 'spend_only' | 'lose_kw' | 'no_regen' | 'life_ban' | 'land_ban' | null
//   (form fields) types, opps, n, lasting, thatSpell, tapFreeze, loseKw, noRegen
//   subject { anaphor (it / that creature / those creatures), theirs (an opponent's permanents), target }
//   unread  the words when the engine has no way to honour them: the handler records a gap and does nothing
// }
// Per card, def.rdr = the printed rules a permanent of it sets (Table#locksOn, Table#canBlock, Table#uncounterable,
// Game#_untapLocks, Game#mayAttackAt, Game#_entersTapped, Game#castTimingOk …): see printed() below.

const lc = s => String(s || '').toLowerCase();
const NUM = { a: 1, an: 1, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20 };
// "Green spells you control" / "Creature and enchantment spells you control" (Table#uncounterable): {types, colours}, any one of
// each list; both empty = every spell. A qualifier word outside those is not read ({unread}).
const COLOUR_W = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/** T24: 'If X is N or more, … the damage can't be prevented' (Banefire): read/damage.js noPreventX. */
const XUNPREV = /\bif x is (\d+) or more, [^.]*\bthe damage can'?t be prevented\b/;
let _UCT = null; const UNC_CT = () => _UCT || (_UCT = new Set(require('../data/creature-types.json').map(s => String(s).toLowerCase())));
function uncSpec(q, m) {
  const out = { types: [], colours: [] };
  if (m && m[2]) out.flash = true;
  if (m && m[3]) out[lc(m[3]) === 'power' ? 'pow' : 'mv'] = { op: lc(m[5]) === 'greater' ? '>=' : '<=', n: +m[4] };
  if (/,/.test(q)) out.anyOf = true;   // a comma list names kinds side by side: any one of them (types or creature types)
  for (const w of lc(q).split(/[\s,]+/).filter(x => x && x !== 'and' && x !== 'or')) {
    if (COLOUR_W[w]) out.colours.push(COLOUR_W[w]);
    else if (/^(non)?(creature|artifact|enchantment|instant|sorcery|planeswalker)$/.test(w)) out.types.push(w);
    else if (UNC_CT().has(w)) (out.subs = out.subs || []).push(w);   // c5c34c (Goldbug, Scrappy Scout): "Human spells you control can't be countered"
    else return { unread: w };
  }
  return out;
}
// The printed lines that are static abilities: not "<cost>: <effect>" (Roiling Vortex's "{R}: Your opponents can't gain life
// this turn" is a one-shot, not a lock) and not "When / Whenever / At …" triggers.
const staticLines = text => String(text || '').split('\n').filter(l => !/^[^"]*?:\s/.test(l.replace(/^[^—]*— /, '')) && !/^(when|whenever|at)\b/i.test(l.trim())).join('\n');
const spellTypes = s => lc(s).split(/\s+|,/).filter(w => /^(non)?(creature|artifact|enchantment|instant|sorcery|planeswalker)$/.test(w));

const TAX_RE = /(?:^|\n)([a-z ,]+?) spells( you cast| your opponents cast)?( with mana value (\d+) or greater)? cost ((?:\{[0-9WUBRG]\})+) more to cast\.?(?=$|\n)/i;
function TAX_GROUPS(m, t) {
  if (LOCKS.some(([re, fn]) => re !== TAX_RE && (() => { const x = re.exec(t); const l = x && fn(x, t); return l && l.kind === 'spell_tax'; })())) return null;
  const CW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, groups = [];
  for (const g of lc(m[1]).split(/ spells,? (?:and|or) /)) {
    const out = { colors: [], types: [] };
    for (const w of g.split(/[\s,]+/).filter(x => x && x !== 'and' && x !== 'or')) {
      if (CW[w]) out.colors.push(CW[w]);
      else if (/^(non)?(creature|artifact|enchantment|instant|sorcery|planeswalker)$/.test(w)) out.types.push(w);
      else return null;
    }
    groups.push(out);
  }
  const n = [...m[5].matchAll(/\{(\d+)\}/g)].reduce((a, x) => a + +x[1], 0), pips = [...m[5].matchAll(/\{([WUBRG])\}/g)].map(x => x[1]);
  const l = { kind: 'spell_tax', n, pips, types: [], groups };
  if (m[4]) l.mvMin = +m[4];
  if (m[2] === ' you cast') l.you = true; else if (!m[2]) l.all = true;
  return l;
}
// ── table-wide rules a permanent's printed words set (Table#locksOn) ───────────────────────────────────────────────
// [pattern, builder(match, text)]: kind, all (binds its controller too), and the kind's own fields.
const LOCKS = [
  [/your opponents can'?t cast spells during your turn|during your turn, your opponents can'?t cast spells/i, (m, t) => ({ kind: 'silence', acts: /during your turn, your opponents can'?t cast spells or activate abilities of ([a-z, ]+?)(?:\.|$)/i.test(t) ? permTypes(/activate abilities of ([a-z, ]+?)(?:\.|$)/i.exec(t)[1]) : null })],
  [/each opponent can cast spells only any time they could cast a sorcery/i, () => ({ kind: 'sorcery_only' })],
  // T326: "Each opponent can't venture into the dungeon more than once each turn" (Keen-Eared Sentry): dungeons.js venture
  [/(?:^|\n|\. )each opponent can'?t venture into the dungeon more than once each turn\.?(?:$|\n)/i, () => ({ kind: 'venture_once' })],
  // T73: casting barred from some zones (Table#cantCastWhy, asked while the card is still in the zone it is cast from):
  // "Players can't cast spells from graveyards [or libraries]" (Grafdigger's Cage, Kunoros, Weathered Runestone: every player),
  // "Your opponents can't cast spells from anywhere other than their hands" (Drannith Magistrate: opponents, commanders too)
  [/(?:^|\n|\. )players can'?t cast spells from (graveyards|libraries)(?: or (graveyards|libraries))?\.?(?:$|\n)/i, m => ({ kind: 'cast_from', from: [m[1], m[2]].filter(Boolean).map(z => lc(z) === 'libraries' ? 'library' : 'graveyard'), all: true })],
  [/(?:^|\n|\. )your opponents can'?t cast spells from anywhere other than their hands\.?(?:$|\n)/i, () => ({ kind: 'cast_from', notFrom: 'hand' })],
  // T93: "Players can't cast noncreature spells from graveyards or exile" (Soulless Jailer): the zone lock with a spell-type
  // filter (typesOk) and exile as a zone.
  [/(?:^|\n|\. )players can'?t cast (noncreature |creature )spells from (graveyards|libraries|exile)(?: or (graveyards|libraries|exile))?\.?(?:$|\n)/i, m => ({ kind: 'cast_from', types: [lc(m[1]).trim()], from: [m[2], m[3]].filter(Boolean).map(z => ({ libraries: 'library', graveyards: 'graveyard', exile: 'exile' })[lc(z)]), all: true })],
  // T93: "Your opponents can't cast spells during combat" (Marisi), "Players can't cast spells during combat" (Basandra): no
  // casting while the active player is in a combat phase (506.1). Table#cantCastWhy.
  [/(?:^|\n|\. )(your opponents|players) can'?t cast spells during combat\.?(?:$|\n)/i, m => ({ kind: 'no_combat_cast', all: /^players/i.test(m[1]) || undefined })],
  // T150: "During combat, players can't cast instant spells or activate abilities that aren't mana abilities." (Hand to Hand):
  // the combat lock above for a kind of spell (types) and, with the second half, non-mana activations (Table#cantActivateWhy).
  [/(?:^|\n|\. )during combat, (your opponents|players) can'?t cast ((?:instant |creature |noncreature |sorcery )?)spells( or activate abilities that aren'?t mana abilities)?\.?(?:$|\n)/i, m => ({ kind: 'no_combat_cast', all: /^players/i.test(m[1]) || undefined, types: m[2] ? [lc(m[2]).trim()] : undefined, acts: m[3] ? 'nonmana' : undefined })],
  // T150: "Players can cast spells [and activate abilities] only during their own turns." (Dosan the Falling Leaf, City of
  // Solitude): no casting (and no activating, mana abilities included: 605.1a) while another player is the active player.
  // T150: "As long as this creature is attacking, defending player can't cast spells." (Wardscale Dragon): binds only the player
  // this permanent attacks while it attacks (508.5a; Table#cantCastWhy asks it directly, never through the locksOn cache).
  [/(?:^|\n)as long as (?:this creature|~) is attacking, defending player can'?t cast spells\.?(?:$|\n)/i, () => ({ kind: 'no_cast_defending', whileAttacking: true })],
  // T264: "Each opponent who attacked you or a planeswalker you control this turn can't cast spells." (Sandswirl Wanderglyph):
  // binds an opponent, during its own turn, once it has attacked this lock's controller or that player's planeswalker (Game#attackedByTurn counts both; 508.1:
  // attacks are declared only in the attacking player's turn). Table#cantCastWhy reads the attack record (Game#attackedByTurn).
  [/(?:^|\n|\. )each opponent who attacked you or a planeswalker you control this turn can'?t cast spells\.?(?:$|\n)/i, () => ({ kind: 'no_cast_attacked_you' })],
  // T326 (Angelic Arbiter): "Each opponent who attacked with a creature this turn can't cast spells." (an opponent who attacked
  // anyone: Game#attackedThisTurn, only the active player's; Table#cantCastWhy) and "Each opponent who cast a spell this turn
  // can't attack with creatures." (Game#castsThisTurn, this table turn's casts; Game#lockAttackWhy)
  [/(?:^|\n|\. )each opponent who attacked with a creature this turn can'?t cast spells\.?(?:$|\n)/i, () => ({ kind: 'no_cast_attacked' })],
  [/(?:^|\n|\. )each opponent who cast a spell this turn can'?t attack with creatures\.?(?:$|\n)/i, () => ({ kind: 'no_attack_cast' })],
  // e3 (Stabilizer): "Players can't cycle cards." (typecycling is cycling too, 702.29e): Game#handActivatable asks the lock for a cycling record
  [/(?:^|\n|\. )players can'?t cycle cards\.?(?:$|\n)/i, () => ({ kind: 'no_cycle', all: true })],
  [/(?:^|\n|\. )players can cast spells( and activate abilities)? only during their own turns\.?(?:$|\n)/i, m => ({ kind: 'own_turn', all: true, acts: !!m[1] || undefined })],
  // T150: "Players can't cast spells from graveyards or activate abilities of cards in graveyards." (Ashes of the Abhorrent): the
  // zone lock (cast_from) plus activations of cards in that zone (Table#zoneActBanWhy).
  [/(?:^|\n|\. )players can'?t cast spells from graveyards or activate abilities of cards in graveyards\.?(?:$|\n)/i, () => ({ kind: 'cast_from', from: ['graveyard'], all: true, actsFrom: 'graveyard' })],
  // T93: "Each opponent can't cast noncreature spells with mana value greater than the number of lands that player controls"
  // (Lavinia): counted on the caster's own battlefield as the spell is cast.
  [/(?:^|\n|\. )each opponent can'?t cast noncreature spells with mana value greater than the number of lands that player controls\.?(?:$|\n)/i, () => ({ kind: 'mv_lands', types: ['noncreature'] })],
  // T34: "unless their controller pays {W/P} for each of those creatures" (Norn's Annex): a Phyrexian pip per attacker (107.4f:
  // {W} or 2 life, the payer's choice; Table#attackTaxCost)
  [/creatures can'?t attack you (?:or planeswalkers you control )?unless (?:its|their) controller pays \{([wubrg])\/p\} for each\b/i, m => ({ kind: 'attack_tax', n: 0, phy: [m[1].toUpperCase()] })],
  // T45: "unless their controller pays {X} for each of those creatures, where X is the number of enchantments you control"
  // (Sphere of Safety): X counted on the lock owner's battlefield as each attack is declared (Table#attackTax xOf)
  [/creatures can'?t attack you (?:or planeswalkers you control )?unless (?:its|their) controller pays \{x\} for each of those creatures, where x is the number of (artifacts|enchantments|creatures|lands|planeswalkers) you control\.?$/i, m => ({ kind: 'attack_tax', n: 0, xCount: m[1].toLowerCase().replace(/s$/, '') })],
  // T215: Collective Restraint, "{X} for each creature they control that's attacking you, where X is the number of basic land
  // types among lands you control" (domain): Table#taxX xDomain
  [/creatures can'?t attack you unless (?:its|their) controller pays \{x\} for each creature they control that'?s attacking you, where x is the number of basic land types among lands you control\.?$/i, () => ({ kind: 'attack_tax', n: 0, xDomain: true })],
  // e2: Onakke Oathkeeper, "Creatures can't attack planeswalkers you control unless their controller pays {1} for each creature
  // they control that's attacking a planeswalker you control": the tax on attacks on your planeswalkers only (Table#attackTax onWalker)
  // T326 (Nils, Discipline Enforcer): "Each creature with one or more counters on it can't attack you or planeswalkers you control unless
  // its controller pays {X}, where X is the number of counters on that creature.": per attacker, its own counters (Table#taxX a)
  [/^each creature with one or more counters on it can'?t attack you (?:or planeswalkers you control )?unless its controller pays \{x\}, where x is the number of counters on that creature\.?$/i, () => ({ kind: 'attack_tax', n: 0, xCounters: true })],
  [/creatures can'?t attack planeswalkers you control unless (?:its|their) controller pays \{(\d+)\} for each creature they control that'?s attacking a planeswalker you control\.?$/i, m => ({ kind: 'attack_tax', n: +m[1], pwOnly: true })],
  [/creatures can'?t attack you (?:or planeswalkers you control )?unless (?:its|their) controller pays \{(\d+)\}/i, (m, t) => ({ kind: 'attack_tax', n: +m[1], untapped: /as long as (this creature|[^.,]+) is untapped, creatures can'?t attack you/i.test(t) })],
  // T326 (Flooded Woodlands): "Green creatures can't attack unless their controller sacrifices a land of their choice for each green
  // creature they control that's attacking.": every player's, a land per attacker of that colour (Table#payAttackTax attack_sac)
  [/(?:^|\n)(white|blue|black|red|green) creatures can'?t attack unless their controller sacrifices a land of their choice for each \1 creature they control that'?s attacking\.?(?:$|\n| \()/i, m => ({ kind: 'attack_sac', colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1].toLowerCase()], all: true })],
  // T28: Archangel of Tithes, "As long as this creature is attacking, creatures can't block unless their controller pays {1} for
  // each of those creatures" (509.1d: a cost to block, each blocking creature's controller; Table#blockTax, Table#payBlockTax).
  // Only while the permanent itself attacks; War Cadence's one-shot "This turn, … for each blocking creature" is not this lock.
  [/(?:^|\n)as long as (?:this creature|~) is attacking, creatures can'?t block unless (?:its|their) controller pays \{(\d+)\} for each of those creatures\.?(?:$|\n)/i, m => ({ kind: 'block_tax', n: +m[1], attacking: true })],
  // spell taxes that hold only on one player's turn or for spells cast from some zones (Table#spellTax): Paladin Class
  // ("during your turn"), Defense Grid ("except during its controller's turn"), Aven Interrupter ("from graveyards or from exile")
  [/(?:^|\n)spells your opponents cast during your turn cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], onTurn: 'lock' })],
  // T238: the same with the turn in front, "During your turn, spells your opponents cast cost {1} more to cast and abilities your
  // opponents activate cost {1} more to activate unless they're mana abilities." (Tithe Taker): the spell half here, the ability
  // half (act_tax) below
  [/(?:^|\n)during your turn, spells your opponents cast cost \{(\d+)\} more to cast(?: and abilities your opponents activate cost \{\d+\} more to activate unless they'?re mana abilities)?\.?(?:$|\n)/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], onTurn: 'lock' })],
  // T238: activated-ability taxes that spare mana abilities (602.2b, 601.2f; Table#actTax, paid in Game#activatable and for
  // loyalty abilities in Game#loyaltyOptions): "Activated abilities cost {2} more to activate unless they're mana abilities"
  // (Suppression Field: every player), Tithe Taker's "[during your turn,] … abilities your opponents activate cost {1} more …"
  [/(?:^|\n)(?:(during your turn), spells your opponents cast cost \{\d+\} more to cast and )?(activated abilities|abilities your opponents activate) cost \{(\d+)\} more to activate unless they'?re mana abilities\.?(?:$|\n)/i, m => ({ kind: 'act_tax', n: +m[3], nonmana: true, onTurn: m[1] ? 'lock' : undefined, all: /^activated/i.test(m[2]) || undefined })],
  // e3 (Brutal Suppression): "Activated abilities of nontoken Rebels cost an additional "Sacrifice a land" to activate.": a cost
  // added to each such ability, every player's (602.2b, 601.2f; Table#actSacLand, checked in Game#activatable, paid in Game#activate)
  [/(?:^|\n)activated abilities of nontoken ([a-z]+?)s cost an additional ["“]sacrifice a land["”] to activate\.?(?:$|\n)/i, m => ({ kind: 'act_sac_land', sub: m[1].toLowerCase(), nontoken: true, all: true })],
  // c5c34c (Drought): "Spells cost an additional "Sacrifice a Swamp" to cast for each black mana symbol in their mana costs." / "Activated
  // abilities cost an additional "Sacrifice a Swamp" to activate for each black mana symbol in their activation costs.": every player's
  // (Table#spellSacSwamps / #actSacSwamps; Game#castable / #activatable check them, Game#cast / #activate pay them)
  [/(?:^|\n)spells cost an additional ["“]sacrifice a swamp["”] to cast for each black mana symbol in their mana costs\.?(?:$|\n)/i, () => ({ kind: 'spell_sac_swamp', all: true })],
  [/(?:^|\n)activated abilities cost an additional ["“]sacrifice a swamp["”] to activate for each black mana symbol in their activation costs\.?(?:$|\n)/i, () => ({ kind: 'act_sac_swamp', all: true })],
  // c5 (Eidolon of Obstruction): "Loyalty abilities of planeswalkers your opponents control cost {1} more to activate.": the act_tax on
  // loyalty abilities only (Table#actTax l.loyaltyOnly; Game#loyaltyOptions pays it)
  [/(?:^|\n)loyalty abilities of planeswalkers your opponents control cost \{(\d+)\} more to activate\.?(?:$|\n)/i, m => ({ kind: 'act_tax', n: +m[1], loyaltyOnly: true })],
  // T238: a floor on the total cost (601.2f: applied after every increase and reduction): "As long as this artifact is untapped,
  // each spell that would cost less than three mana to cast costs three mana to cast." (Trinisphere; Table#spellFloor)
  [/(?:^|\n)(as long as this (?:artifact|permanent|creature) is untapped, )?each spell that would cost less than (one|two|three|four|five) mana to cast costs \2 mana to cast\.?(?:$|\n)/i, m => ({ kind: 'spell_floor', n: { one: 1, two: 2, three: 3, four: 4, five: 5 }[lc(m[2])], all: true, untapped: !!m[1] || undefined })],
  // T238: a land's mana replaced for every player (106.12b, 616): "If a land is tapped for [two or more] mana, it produces {C} / {B} /
  // colorless mana instead of any other type [and amount]" (Damping Sphere, Contamination, Infernal Darkness, Ritual of
  // Subdual): Game#sources, on each way the land is tapped for mana (before any multiplier: the land's controller orders them)
  // t326 (Reality Twist): "If tapped for mana, Plains produce {R}, Swamps produce {G}, … instead of any other type": each land of those types, everyone's (subMap)
  [/(?:^|\n)if tapped for mana, ((?:(?:and )?[a-z]+ produce \{[wubrgc]\}(?:, )?)+) instead of any other type\.?(?:$|\n)/i, m => { const subMap = {}; for (const x of m[1].matchAll(/([a-z]+) produce \{([wubrgc])\}/gi)) { const w = x[1].toLowerCase(); subMap[w === 'plains' ? 'plains' : w.replace(/(?:e)?s$/, '').replace(/^swamp$/, 'swamp')] = x[2].toUpperCase(); } return { kind: 'land_mana', min: 1, unit: null, subMap, all: true }; }],
  [/(?:^|\n)if a land is tapped for (two or more )?mana, it produces (\{[wubrgc]\}|colorless mana) instead of any other type( and amount)?\.?(?:$|\n)/i, m => ({ kind: 'land_mana', min: m[1] ? 2 : 1, unit: /colorless/i.test(m[2]) ? 'C' : m[2][1].toUpperCase(), amount: !!m[3], all: true })],
  // c5c34c (Pulse of Llanowar): "If a basic land you control is tapped for mana, it produces mana of a color of your choice instead of
  // any other type.": its controller's basic lands only, one mana of any colour for each it would make (Game#sources land_mana basic)
  [/(?:^|\n)if a basic land you control is tapped for mana, it produces mana of a colou?r of your choice instead of any other type\.?(?:$|\n)/i, () => ({ kind: 'land_mana', min: 1, unit: 'WUBRG', basic: true, you: true })],
  // T238: "Each spell a player casts costs {1} more to cast for each other spell that player has cast this turn." (Damping
  // Sphere): every player's, counted on the caster (Game#castsThisTurn; Table#spellTax)
  [/(?:^|\n)each spell a player casts costs \{(\d+)\} more to cast for each other spell that player has cast this turn\.?(?:$|\n)/i, m => ({ kind: 'spell_tax', n: 0, per: +m[1], perOther: true, types: [], all: true })],
  // T326 (Hum of the Radix): "Each artifact spell costs {1} more to cast for each artifact its controller controls." (Table#spellTax perCtl)
  [/(?:^|\n)each (artifact|creature|enchantment) spell costs \{(\d+)\} more to cast for each \1 its controller controls\.?(?:$|\n)/i, m => ({ kind: 'spell_tax', n: 0, per: +m[2], perCtl: m[1].toLowerCase(), types: [m[1].toLowerCase()], all: true })],
  [/(?:^|\n)each spell costs \{(\d+)\} more to cast except during its controller'?s turn/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], all: true, onTurn: 'not_caster' })],
  [/(?:^|\n)spells your opponents cast from graveyards or from exile cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], from: ['graveyard', 'exile'] })],
  // T326 (Anointed Peacekeeper): "Spells your opponents cast with the chosen name cost {2} more to cast." / "Activated abilities of
  // sources with the chosen name cost {2} more to activate unless they're mana abilities.": the name its permanent chose (Table#spellTax,
  // Table#actTax: the source's name)
  [/(?:^|\n)spells of the chosen type cost \{(\d+)\} more to cast\.?(?:$|\n)/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], all: true, chosenCardType: true })],   // c5c34c (Arachne, Psionic Weaver: o.chosenCardType, a card type chosen as it enters; Table#spellTax)
  [/(?:^|\n)spells your opponents cast with the chosen name cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], chosenName: true })],
  // e2 (Curse of Silence): "Spells with the chosen name enchanted player casts cost {2} more to cast.": the enchanted player only (Table#locksOn enchanted)
  [/(?:^|\n)spells with the chosen name enchanted player casts cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], chosenName: true, enchanted: true })],
  [/(?:^|\n)activated abilities of sources with the chosen name cost \{(\d+)\} more to activate unless they'?re mana abilities\.?(?:$|\n)/i, m => ({ kind: 'act_tax', n: +m[1], nonmana: true, all: true, chosenName: true })],
  // T326 (Skyseer's Chariot): the same with no "unless they're mana abilities": mana abilities too (Table#actTax / #manaActTax)
  // c5 (Gloom): "Activated abilities of white enchantments cost {3} more to activate.": every player's, mana abilities too
  // (Table#actTax colour / type of the source)
  [/(?:^|\n)activated abilities of (white|blue|black|red|green) (enchantments|artifacts|creatures|permanents) cost \{(\d+)\} more to activate\.?(?:$|\n)/i, m => ({ kind: 'act_tax', n: +m[3], mana: true, all: true, colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1].toLowerCase()], ofType: m[2].toLowerCase().replace(/s$/, '') })],
  [/(?:^|\n)activated abilities of sources with the chosen name cost \{(\d+)\} more to activate\.?(?:$|\n)/i, m => ({ kind: 'act_tax', n: +m[1], mana: true, all: true, chosenName: true })],
  [/(?:^|\n)((?:[a-z]+(?:,? and [a-z]+)? )?)spells your opponents cast cost \{(\d+)\} more(?! to cast for each target)/i, m => ({ kind: 'spell_tax', n: +m[2], types: spellTypes(m[1]) })],   // (c5c34c: Hinata's "for each target" is Game#tgtCostRules')
  // T215: "Spells with the chosen name cost {N} more to cast" (Disruptor Flute): every player's, the name its permanent chose
  // as it entered (o.chosenName, read/choose.js; Table#spellTax)
  [/(?:^|\n)spells with the chosen name cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[1], types: [], all: true, chosenName: true })],
  [/(?:^|\n)((?:[a-z]+ )?)spells cost \{(\d+)\} more to cast/i, m => ({ kind: 'spell_tax', n: +m[2], types: spellTypes(m[1]), all: true })],
  // T57: spell taxes by colour / type groups, caster and mana value, generic or coloured ("White spells you cast cost {W} more to
  // cast" (the Leeches), "Artifact, instant, and sorcery spells your opponents cast cost {1} more" (Dovin), "Red creature spells
  // and green creature spells cost {1} more" (High Seas), "Noncreature spells your opponents cast with mana value 4 or greater
  // cost {2} more" (Reidane)): groups [{ colors, types }] any-of (Table#spellTax / #spellTaxPips). Only a whole sentence the
  // lines above do not read.
  [TAX_RE, (m, t) => TAX_GROUPS(m, t)],
  // Thalia, Heretic Cathar: "Creatures and nonbasic lands your opponents control enter tapped" (one lock, both kinds: landsNonbasic).
  [/((?:artifacts and )?creatures)( and nonbasic lands)? your opponents control enter (?:the battlefield )?tapped/i, m => ({ kind: 'enter_tapped', types: /artifact/i.test(m[1]) ? ['artifact', 'creature'] : ['creature'], landsNonbasic: !!m[2] })],
  // Archon of Emeria: "Nonbasic lands your opponents control enter tapped." (Game#move)
  // T326 (Archelos, Lagoon Mystic): "As long as Archelos is tapped, other permanents enter tapped. As long as Archelos is untapped,
  // other permanents enter untapped." (every player's; by the source's state: Game#_entered, the untapped one applied last)
  [/(?:^|\n|\. )as long as [a-z ,'~-]+? is tapped, other permanents enter (?:the battlefield )?tapped\.?(?:$|\n| )/i, () => ({ kind: 'enter_tapped', types: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'], all: true, whileSrc: 'tapped' })],
  [/(?:^|\n|\. )as long as [a-z ,'~-]+? is untapped, other permanents enter (?:the battlefield )?untapped\.?(?:$|\n)/i, () => ({ kind: 'enter_untapped', all: true, whileSrc: 'untapped' })],
  // T326 (Ashling's Prerogative): "Each creature without mana value of the chosen quality enters tapped." (every player's; the
  // source's chosenParity, Game#_entered: none chosen, none tapped)
  [/(?:^|\n|\. )each creature without mana value of the chosen quality enters (?:the battlefield )?tapped\.?(?:$|\n)/i, () => ({ kind: 'enter_tapped', types: ['creature'], all: true, notParity: true })],
  // T326 (Uphill Battle): "Creatures played by your opponents enter tapped." (cast: Game#_entered from the stack)
  [/(?:^|\n|\. )creatures played by your opponents enter (?:the battlefield )?tapped\.?(?:$|\n)/i, () => ({ kind: 'enter_tapped', types: ['creature'], played: true })],
  // (a whole subject only: "Artifacts, creatures, and lands your opponents control …" (Frozen Aether, Kismet, Loxodon Gatekeeper) is the
  // general line below, all three kinds, not lands alone)
  [/(?:^|\n|\. )(nonbasic |snow )?lands your opponents control enter (?:the battlefield )?tapped/i, m => ({ kind: 'enter_tapped', types: ['land'], nonbasic: /nonbasic/i.test(m[1] || ''), snow: /snow/i.test(m[1] || '') })],
  // trip3 (Radiant Restraints): "Creatures enchanted player controls enter tapped." (a Curse: only the enchanted player, Table#locksOn l.enchanted)
  [/(?:^|\n|\. )creatures enchanted player controls enter (?:the battlefield )?tapped\.?(?:$|\n)/i, () => ({ kind: 'enter_tapped', types: ['creature'], enchanted: true })],
  // P44: Orb of Dreams, "Permanents enter tapped." (every player's, not the Orb itself: it is not on the battlefield yet).
  [/(?:^|\n|\. )permanents enter (?:the battlefield )?tapped\.?(?:$|\n)/i, () => ({ kind: 'enter_tapped', types: ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'], all: true })],
  // P33f (DET4 D1d): "Artifacts your opponents control enter tapped" (Manglehorn), "Non-Phyrexian creatures enter tapped"
  // (Phyrexian Censor), "Nonbasic lands enter tapped" (Zhao), "Artifacts and lands enter tapped" (Root Maze), "Creatures enter
  // tapped" (False Floor): every player's (all) unless "your opponents control"; never the permanent itself (614.12). Game#move.
  [/(?:^|\n|\. )(non-?([a-z]+) |snow )?((?:artifacts|creatures|lands|enchantments|planeswalkers)(?:(?:,|,? and) (?:artifacts|creatures|lands|enchantments|planeswalkers))*)( your opponents control)? enter (?:the battlefield )?tapped\.?(?:$|\n| )/i, m => {
    const types = (m[3].toLowerCase().match(/artifact|creature|land|enchantment|planeswalker/g) || []), q = (m[2] || '').toLowerCase(), TY = ['artifact', 'creature', 'land', 'enchantment', 'planeswalker'];
    const l = { kind: 'enter_tapped', types, all: !m[4] || undefined };
    if (/^snow/i.test(m[1] || '')) l.snow = true; else if (q === 'basic') { if (!(types.length === 1 && types[0] === 'land')) return null; l.nonbasic = true; } else if (q) { if (TY.includes(q)) l.notType = q; else l.notSub = q; }
    return l; }],
  [/any player may cast creature spells with mana value 3 or less without paying their mana costs/i, () => ({ kind: 'aluren', all: true })],
  [/no more than one creature can attack each combat/i, () => ({ kind: 'one_attacker', all: true })],
  // P54g: attack caps (506.4 / 508.1c): "No more than two creatures can attack you each combat" (Crawlspace: binds the opponents,
  // counts the creatures attacking its controller), "No more than two creatures can attack each combat" (Caverns of Despair:
  // every player). Table#attackCapWhy (the person) / Table#capAttackers (the AI).
  [/(?:^|\n|\. )no more than (two|three|four|five|\d+) creatures can attack (you )?each combat\.?(?:$|\n)/i, m => ({ kind: 'attack_cap', n: NUM[m[1].toLowerCase()] || +m[1], atYou: !!m[2], all: !m[2] })],
  // T326: "No more than one creature can attack you each combat." (Judoon Enforcers): the cap of one at you
  [/(?:^|\n|\. )no more than one creature can attack you each combat\.?(?:$|\n)/i, () => ({ kind: 'attack_cap', n: 1, atYou: true, all: false })],
  // T33: Mirri, Weatherlight Duelist, "As long as Mirri is tapped, no more than one creature can attack you each combat" (the cap
  // above, only while the permanent is tapped: Table#locksOn)
  [/(?:^|\n)as long as [^,.\n]+ is tapped, no more than (one|two|three|four|five|\d+) creatures? can attack you each combat\.?(?:$|\n)/i, m => ({ kind: 'attack_cap', n: NUM[m[1].toLowerCase()] || +m[1], atYou: true, all: false, tapped: true })],
  // T179: "No more than one creature can attack <this permanent> each combat" (The Eternal Wanderer): the cap counts only the
  // creatures attacking that permanent (Table#attackCapWhy atSelf)
  [/(?:^|\n)no more than one creature can attack (?!you\b|each\b)[^.\n]+? each combat\.?(?:$|\n)/i, () => ({ kind: 'attack_cap', n: 1, atSelf: true, all: false })],
  [/no more than one creature can block each combat/i, () => ({ kind: 'one_blocker', all: true })],
  // c5 (Caverns of Despair): "No more than two creatures can block each combat." (Table#blocks: block_cap, each defending player's)
  [/(?:^|\n|\. )no more than (two|three|four|five|\d+) creatures can block each combat\.?(?:$|\n)/i, m => ({ kind: 'block_cap', n: NUM[m[1].toLowerCase()] || +m[1], all: true })],
  // P54h: "<creatures> can't attack you [or planeswalkers you control]." (Blazing Archon, Sandwurm Convergence, Reverence, Form of
  // the Dragon, Teferi's Moat, Elephant Grass's black line, Combat Calligrapher, Eriette; Queen Mother Ramonda "as long as you're
  // the monarch"): binds the other players' creatures that fit `spec` (attackerSpec), against the card's controller (pw: and
  // the planeswalkers they control). Game#lockAttackWhy (mayAttackAt / cantAttackWhy, the driver's refusal). A subject the
  // spec cannot read gives no lock (locksIn drops null), so the card stays unread (words_only.js D2).
  [/(?:^|\n|\. )(as long as you'?re the monarch, )?([a-z0-9 ,']+?) can'?t attack you( or planeswalkers you control)?( or block creatures you control)?\.(?:$|\n| )/i, m => { const spec = attackerSpec(m[2]); return spec ? { kind: 'no_attack_you', spec, pw: !!m[3], monarch: !!m[1] || undefined, words: m[0].replace(/^(?:\n|\. )/, '').trim() } : null; }],
  // P54i: "<creatures> can't block creatures you control." (Bower Passage "Creatures with flying", Heat Wave's "Blue creatures" line,
  // Storm, Windrider's "… can't attack you or block creatures you control"): binds the other players' creatures that fit `spec`
  // (attackerSpec) when they would block an attacker the card's controller controls. Table#canBlock / cantBlockWhy. A line
  // with an "unless" (Heat Wave's nonblue line) does not match and stays unread.
  [/(?:^|\n|\. )([a-z0-9 ,']+?) can'?t (?:attack you (?:or planeswalkers you control )?or )?block creatures you control\.(?:$|\n| )/i, m => { const spec = attackerSpec(m[1]); return spec ? { kind: 'no_block_yours', spec, words: m[0].replace(/^(?:\n|\. )/, '').trim() } : null; }],
  // T150: "<colour> creatures can't block." (Razorjaw Oni: every player's creatures that fit, its own too): Table#canBlock /
  // cantBlockWhy. Only a colour or non-colour subject (a bare "Creatures can't block." is read as a granted keyword: Bedlam).
  [/(?:^|\n|\. )((?:white|blue|black|red|green|non(?:white|blue|black|red|green)) creatures) can'?t block\.(?:$|\n| )/i, m => { const spec = attackerSpec(m[1]); return spec ? { kind: 'no_block_all', all: true, spec, words: m[0].replace(/^(?:\n|\. )/, '').trim() } : null; }],
  // P54j: "Creatures with islandwalk can be blocked as though they didn't have islandwalk" (Undertow, Gosta Dirk, Lord Magnus's two
  // lines, Great Wall, Quagmire, Crevasse, Deadfall, Ur-Drago) and "Creatures with landwalk abilities can be blocked as though they
  // didn't have those abilities" (Staff of the Ages): every player's blocks ignore that landwalk (Table#walkOk, read/keyword.js
  // walkBlocked). One lock per sentence (Lord Magnus has two).
  [/(?:^|\n|\. )creatures with ((?:plains|island|swamp|mountain|forest|desert)walk) can be blocked as though they didn'?t have \1(?:\.|$)/i, (m, t) => ({ kind: 'walk_ok', walks: [...String(t).matchAll(/creatures with ((?:plains|island|swamp|mountain|forest|desert)walk) can be blocked as though they didn'?t have \1(?:\.|$)/gim)].map(x => x[1].toLowerCase()), all: true })],
  [/(?:^|\n|\. )creatures with landwalk abilities can be blocked as though they didn'?t have those abilities/i, () => ({ kind: 'walk_ok', walks: ['*'], all: true })],
  // P54k (CR 614.17 style ban): "Creature cards in graveyards [and libraries] can't enter the battlefield" (Grafdigger's Cage,
  // Kunoros), "Permanent cards in graveyards ..." (Soulless Jailer), "Nonland permanent cards in graveyards and libraries ..."
  // (Weathered Runestone): from those zones, cards only. "Lands can't enter the battlefield." (Worms of the Earth): from anywhere,
  // tokens too. Every player's (all). Game#move asks Table#enterBanWhy; the card stays where it was.
  [/(?:^|\n|\. )(creature|permanent|nonland permanent) cards in (graveyards|libraries|graveyards and libraries) can'?t enter the battlefield\./i, m => ({ kind: 'no_enter', all: true, types: [lc(m[1]).replace(/ permanent$/, '')], from: lc(m[2]).match(/graveyard|librar/g).map(z => z === 'librar' ? 'library' : z), words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  [/(?:^|\n|\. )(lands) can'?t enter the battlefield\./i, m => ({ kind: 'no_enter', all: true, types: [lc(m[1]).replace(/s$/, '')], from: null, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // P54k (702.11b): "Creatures your opponents control [with hexproof] can be the targets of spells and abilities [you control] as
  // though they didn't have hexproof." (Nowhere to Run: anyone's spells; Glaring Spotlight: yours only, mine). Binds the
  // opponents' creatures; effects.js legalTarget asks Table#hexOk. "Your opponents and ..." (Kaya, Detection Tower: players too)
  // is not this (player hexproof has no caster): unread.
  [/(?:^|\n|\. )creatures your opponents control (?:with hexproof )?can be the targets of spells and abilities( you control)? as though they didn'?t have hexproof\./i, m => ({ kind: 'hex_ok', mine: !!m[1], words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // T326 (Kaya, Bane of the Dead): "Your opponents and permanents your opponents control with hexproof can be the targets of spells
  // and abilities you control as though they didn't have hexproof.": players too (Game#playerHexproof asks the lock, players)
  [/(?:^|\n|\. )your opponents and permanents your opponents control with hexproof can be the targets of spells and abilities you control as though they didn'?t have hexproof\./i, m => ({ kind: 'hex_ok', mine: true, players: true, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // P54k: "Ward abilities of those creatures don't trigger." after Nowhere to Run's sentence (those = creatures your opponents
  // control): ward.js trigger asks Table#locked(no_ward).
  // (the printed rules are read sentence by sentence: "those creatures" is the sentence before's; only Nowhere to Run has it)
  [/(?:^|\n|\. )ward abilities of those creatures don'?t trigger\./i, () => ({ kind: 'no_ward' })],
  // P54k (122): "Counters can't be put on artifacts, creatures, enchantments, or lands." (Solemnity: every player's),
  // "Creatures your opponents control can't have +1/+1 counters put on them." (Blightbeetle: the opponents'), "Creatures you
  // control can't have -1/-1 counters put on them." (Melira: its controller's). Game#putCounters asks Table#counterBanWhy.
  [/(?:^|\n|\. )counters can'?t be put on ((?:artifacts|creatures|enchantments|lands|planeswalkers)(?:(?:,|,? or) (?:artifacts|creatures|enchantments|lands|planeswalkers))*)\./i, m => ({ kind: 'no_counters', all: true, types: permTypes(m[1]), ckind: null, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  [/(?:^|\n|\. )creatures (your opponents control|you control) can'?t have (?:([+-]1\/[+-]1) )?counters put on them\./i, m => ({ kind: 'no_counters', you: /^you control/i.test(m[1]) || undefined, types: ['creature'], ckind: m[2] || null, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // T18 (122.1, 122.6): "Players can't get counters." (Solemnity: every player's): Game#givePlayerCounter and the direct poison
  // paths (infect, toxic, poisonous) ask Game#playerCounterBan.
  [/(?:^|\n|\. )players can'?t get counters\./i, m => ({ kind: 'no_player_counters', all: true, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // T326: "You can't get poison counters." (Melira, Sylvok Outcast): its controller only, poison only (Game#playerCounterBan(kind))
  [/(?:^|\n|\. )you can'?t get poison counters\./i, m => ({ kind: 'no_player_counters', you: true, ckind: 'poison', words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // T32 (606.3): "Players can't activate planeswalkers' loyalty abilities." (The Immortal Sun: every player's, its controller's
  // too). Game#loyaltyOptions asks Table#cantActivateWhy; legal.js offers none.
  [/(?:^|\n|\. )players can'?t activate (?:planeswalkers'? )?loyalty abilities(?: of planeswalkers)?\./i, m => ({ kind: 'no_loyalty', all: true, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // c5c34c (Katabatic Winds): "Creatures with flying can't attack or block, and their activated abilities with {T} in their costs can't
  // be activated.": every player's fliers (Game#lockAttackWhy no_attack_all, Table#noBlockAll, Table#cantActivateWhy kw + tap)
  [/(?:^|\n|\. )creatures with flying can'?t attack or block, and their activated abilities with \{t\} in their costs can'?t be activated\./i, m => ({ kind: 'no_attack_all', all: true, spec: { any: [{ kw: 'flying' }] }, words: "creatures with flying can't attack" })],
  [/(?:^|\n|\. )creatures with flying can'?t attack or block, and their activated abilities with \{t\} in their costs can'?t be activated\./i, m => ({ kind: 'no_block_all', all: true, spec: { any: [{ kw: 'flying' }] }, words: "creatures with flying can't block" })],
  [/(?:^|\n|\. )creatures with flying can'?t attack or block, and their activated abilities with \{t\} in their costs can'?t be activated\./i, m => ({ kind: 'no_activate', all: true, types: ['creature'], kw: 'flying', tapCost: true })],
  // T49 (509.1b): "Creatures with flying can block only creatures with flying." (Dense Canopy, Chaosphere): every player's fliers
  // (Table#canBlock / cantBlockWhy)
  [/(?:^|\n|\. )creatures with flying can block only creatures with flying\./i, m => ({ kind: 'fly_block_fly', all: true, words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  [/your opponents can'?t gain life/i, () => ({ kind: 'no_lifegain' })],
  [/players can'?t gain life/i, () => ({ kind: 'no_lifegain', all: true })],
  [/each opponent can'?t draw more than one card each turn/i, () => ({ kind: 'one_draw' })],
  [/each player can'?t draw more than one card each turn/i, () => ({ kind: 'one_draw', all: true })],
  [/(?:^|\n|\. )players can'?t draw cards\b/i, () => ({ kind: 'no_draw', all: true })],
  [/players can'?t draw cards or gain life/i, () => ({ kind: 'no_lifegain', all: true })],          // Mornsong Aria
  // An Aura on a player (a Curse): binds only the enchanted player (Grievous Wound, Curse of Exhaustion).
  [/enchanted player can'?t gain life/i, () => ({ kind: 'no_lifegain', enchanted: true })],
  [/enchanted player can'?t cast more than one spell each turn/i, () => ({ kind: 'max_one', enchanted: true, types: [] })],
  // T326: "Enchanted player can't activate abilities that aren't mana abilities or loyalty abilities." (Overwhelming Splendor):
  // on the battlefield (Table#cantActivateWhy) and from any other zone (Table#zoneActBanWhy: cycling, unearth, …)
  [/enchanted player can'?t activate abilities that aren'?t mana abilities( or loyalty abilities)?/i, m => ({ kind: 'no_act_nonmana', enchanted: true, loyaltyOk: !!m[1] })],
  [/your opponents can'?t search libraries|your opponents control can'?t cause their controller to search/i, () => ({ kind: 'no_search' })],
  // P54b: "Players can't pay life [or sacrifice creatures] to cast spells or [to] activate abilities [that aren't mana abilities]"
  // (Karn's Sylex, Angel of Jubilation): the cost can't be paid (Table#costBanWhy, Game#castable / activatable).
  // (T326: "or sacrifice nonland permanents", Yasharn: sacKind 'nonland'; Table#sacBanWhy)
  [/players can'?t pay life (or sacrifice (creatures|nonland permanents) )?to cast spells or (?:to )?activate abilities( that aren'?t mana abilities)?/i, m => Object.assign({ kind: 'no_pay', all: true, life: true, sac: !!m[1], nonmana: !!m[3] }, m[2] === 'nonland permanents' ? { sacKind: 'nonland' } : {})],
  // P54d: "Players can't play lands." (Worms of the Earth, Territorial Dispute), "You can't play lands." (Aggressive Mining):
  // Game#landBanWhy (no land play; the person is refused with the card's name).
  [/(?:^|\n|\. )players can'?t play lands\.?(?:$|\n)/i, () => ({ kind: 'no_land', all: true })],
  // t326 (Cornered Market): "Players can't cast spells with the same name as a nontoken permanent." (Table#cantCastWhy) / "Players can't play
  // nonbasic lands with the same name as a nontoken permanent." (Game#landNameBanWhy): any player's nontoken permanent of that name
  [/(?:^|\n|\. )players can'?t cast spells with the same name as a nontoken permanent\.?(?:$|\n)/i, () => ({ kind: 'no_cast_perm_name', all: true })],
  [/(?:^|\n|\. )players can'?t play nonbasic lands with the same name as a nontoken permanent\.?(?:$|\n)/i, () => ({ kind: 'no_land_perm_name', all: true })],
  // T326 (Mana Maze): "Players can't cast spells that share a color with the spell most recently cast this turn." (Table#lastCast)
  [/(?:^|\n|\. )players can'?t cast spells that share a colou?r with the spell most recently cast this turn\.?(?:$|\n)/i, () => ({ kind: 'no_cast_recent_colour', all: true })],
  // T326 (Ward of Bones): "Each opponent who controls more lands than you can't play lands." (Game#landBanWhy: counted as they
  // would play one) and "Each opponent who controls more creatures than you can't cast creature spells. The same is true for
  // artifacts and enchantments." (Table#cantCastWhy: each kind on its own, counted as the spell is cast)
  [/(?:^|\n|\. )each opponent who controls more lands than you can'?t play lands\.?(?:$|\n)/i, () => ({ kind: 'no_land', moreLands: true })],
  [/(?:^|\n|\. )each opponent who controls more creatures than you can'?t cast creature spells\.(?: |\n)the same is true for artifacts and enchantments\.?(?:$|\n)/i, () => ({ kind: 'no_cast_more', types: ['creature', 'artifact', 'enchantment'] })],
  // t326 (Damping Engine): "A player who controls more permanents than each other player can't play lands or cast artifact, creature,
  // or enchantment spells. That player may sacrifice a permanent of their choice for that player to ignore this effect until end of
  // turn." (Game#landBanWhy, Table#cantCastWhy: counted as they would play it; Game#mostPermsSac: the sacrifice, o.dampIgnore)
  [/(?:^|\n|\. )a player who controls more permanents than each other player can'?t play lands or cast artifact, creature, or enchantment spells\.?(?:$|\n| )/i, () => ({ kind: 'no_play_most', all: true, types: ['artifact', 'creature', 'enchantment'] })],
  [/(?:^|\n|\. )you can'?t play lands\.?(?:$|\n)/i, () => ({ kind: 'no_land', you: true })],
  // "You can't play lands or cast spells from your hand." (Experimental Frenzy): Table#cantCastWhy for a spell in hand,
  // Game#handPlayBanWhy for a land in hand (pilot playLand, live legal.js)
  [/(?:^|\n|\. )you can'?t play lands or cast spells from your hand\.?(?:$|\n)/i, () => ({ kind: 'no_hand_play', you: true })],
  // "Your opponents can't play land cards from graveyards." (Tomik, Distinguished Advokist): Game#gyLands offers none
  [/(?:^|\n|\. )your opponents can'?t play land cards from graveyards\.?(?:$|\n)/i, () => ({ kind: 'no_gy_land' })],
  // T326 (Leonin Arbiter): "… Any player may pay {2} for that player to ignore this effect until end of turn." (a special action,
  // 116.2c; paid here as the search would begin: effects.js search_library, Game#searchIgnored)
  [/(?:^|\n|\. )players can'?t search libraries\.\s+any player may pay \{(\d+)\} for that player to ignore this effect until end of turn\.?(?:$|\n)/i, m => ({ kind: 'no_search', all: true, payIgnore: +m[1] })],
  [/(?:^|\n|\. )players can'?t search libraries\.?(?:$|\n)/i, () => ({ kind: 'no_search', all: true })],             // Mindlock Orb (P17)
  // c5 (Cursed Rack: "As this artifact enters, choose an opponent. The chosen player's maximum hand size is four."): that player's
  // maximum hand size is N (Table#locksOn l.chosen: the source's chosenPlayer only; Game#cleanupHand)
  [/(?:^|\n|\. )the chosen player'?s maximum hand size is (\w+)\.?(?:$|\n)/i, m => ({ kind: 'hand_set', n: NUM[m[1].toLowerCase()] != null ? NUM[m[1].toLowerCase()] : +m[1], chosen: true })],
  [/each opponent'?s maximum hand size is reduced by (\w+)/i, m => ({ kind: 'hand_minus', n: NUM[m[1].toLowerCase()] || +m[1] || 0 })],
  // T326 (Winter, Misanthropic Guide): "Delirium — As long as there are four or more card types among cards in your graveyard,
  // each opponent's maximum hand size is equal to seven minus the number of those card types." (Game#cleanupHand counts them)
  [/as long as there are four or more card types among cards in your graveyard, each opponent'?s maximum hand size is equal to seven minus the number of those card types/i, () => ({ kind: 'hand_types', min: 4, base: 7 })],
  // T326 (Masako the Humorless): "Tapped creatures you control can block as though they were untapped." (its controller's
  // creatures only: Game#blockReady, Table#canBlock and the pilots' blocker lists)
  [/(?:^|\n|\. )tapped creatures you control can block as though they were untapped\.?(?:$|\n)/i, () => ({ kind: 'block_tapped', you: true })],
  [/your opponents can'?t cast spells with even mana values/i, () => ({ kind: 'no_even' })],
  [/your opponents can'?t block with creatures with even mana values/i, () => ({ kind: 'no_even_block' })],
  // t326 (Heat Wave): "Nonblue creatures can't block creatures you control unless their controller pays 1 life for each blocking creature they
  // control.": a life cost to block this player's attackers (509.1d), each such blocker not of that colour (Table#payBlockLifeTax)
  [/(?:^|\n|\. )non(white|blue|black|red|green) creatures can'?t block creatures you control unless their controller pays (\d+) life for each blocking creature they control\.(?:$|\n| )/i, m => ({ kind: 'block_life_yours', n: +m[2], notColour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1].toLowerCase()], words: m[0].replace(/^(?:\n|\. )/, '').trim() })],
  // Champion of Lambholt: "Creatures with power less than this creature's power can't block creatures you control." (compared as blocks are declared, 509.1b)
  [/creatures with power less than (?:this creature|~|[a-z ,'-]+?)'s power can'?t block creatures you control/i, () => ({ kind: 'power_block' })],
  // P12: Elesh Norn (opponents' permanents only), Torpor Orb / Hushwing Gryff (creatures, everyone's), Hushbringer (entering or dying):
  // the sentence is read by read/trigger_etb.js lockOf.
  [/[a-z ,]+ entering (?:the battlefield )?(?:or dying )?don'?t cause abilities (?:of permanents your opponents control )?to trigger/i, m => { const l = require('./trigger_etb').lockOf(m[0]); return l ? Object.assign(l, { all: !l.oppsOnly }) : { kind: 'no_etb_trig_unread' }; }],
  // P8: "Each player can't cast more than one spell each turn" (Rule of Law, Archon of Emeria, Eidolon of Rhetoric), "…more than one
  // noncreature spell" (Deafening Silence), "…more than one non-Phyrexian spell" (Phyrexian Censor), "Each player who has cast a
  // nonartifact spell this turn can't cast additional nonartifact spells" (Ethersworn Canonist).
  [/each player can'?t cast more than one ((?:non-?[a-z]+ |[a-z]+ )?)spells? each turn/i, m => ({ kind: 'max_one', all: true, types: oneSpellTypes(m[1]) })],
  // P44c: Moderation, Colfenor's Plans: "You can't cast more than one spell each turn." (binds only its controller: Table#locksOn)
  [/(?:^|\n|\. )you can'?t cast more than one spell each turn/i, () => ({ kind: 'max_one', you: true, types: [] })],
  // T326 (Fires of Invention): "You can cast spells only during your turn and you can cast no more than two spells each turn."
  // (its controller only: own_turn and a cap of two, Table#cantCastWhy)
  [/(?:^|\n|\. )you can cast spells only during your turn and you can cast no more than two spells each turn/i, () => ({ kind: 'own_turn', you: true })],
  [/(?:^|\n|\. )you can cast spells only during your turn and you can cast no more than two spells each turn/i, () => ({ kind: 'max_one', you: true, types: [], n: 2 })],
  [/each opponent can'?t cast more than one ((?:non-?[a-z]+ |[a-z]+ )?)spells? each turn/i, m => ({ kind: 'max_one', types: oneSpellTypes(m[1]) })],
  [/each player who has cast a nonartifact spell this turn can'?t cast additional nonartifact spells/i, () => ({ kind: 'max_one', all: true, types: ['nonartifact'] })],
  // P8: "Activated abilities of creatures/artifacts [your opponents control] can't be activated" (Linvala, Keeper of Silence, Karn,
  // the Great Creator, Collector Ouphe, Cursed Totem, Drana and Linvala). Mana abilities are activated abilities too (605.1a).
  // e3e415 (Sharkey, Tyrant of the Shire): "… your opponents control can't be activated unless they're mana abilities": their mana abilities
  // still can (Table#cantActivateWhy l.nonmana)
  [/activated abilities of ((?:artifacts|creatures|enchantments|planeswalkers|lands)(?:(?:,| and| or|, and|, or) (?:artifacts|creatures|enchantments|planeswalkers|lands))*) your opponents control can'?t be activated unless they'?re mana abilities/i, m => ({ kind: 'no_activate', types: permTypes(m[1]), nonmana: true })],
  [/activated abilities of ((?:artifacts|creatures|enchantments|planeswalkers|lands)(?:(?:,| and| or|, and|, or) (?:artifacts|creatures|enchantments|planeswalkers|lands))*) your opponents control can'?t be activated/i, m => ({ kind: 'no_activate', types: permTypes(m[1]) })],
  [/(?:^|\n|\. )activated abilities of ((?:artifacts|creatures|enchantments|planeswalkers|lands)(?:(?:,| and| or|, and|, or) (?:artifacts|creatures|enchantments|planeswalkers|lands))*) can'?t be activated/i, m => ({ kind: 'no_activate', all: true, types: permTypes(m[1]) })],
  // P48: a ban on the name the permanent chose as it entered (read/choose.js; obj.chosenName): Pithing Needle, Sorcerous
  // Spyglass ("… unless they're mana abilities"), Phyrexian Revoker; Nevermore ("Spells with the chosen name can't be cast").
  [/(?:^|\n|\. )activated abilities of sources with the chosen name can'?t be activated( unless they'?re mana abilities)?\./i, m => ({ kind: 'no_activate_named', all: true, nonmana: !!m[1] })],
  [/(?:^|\n|\. )spells with the chosen name can'?t be cast\./i, () => ({ kind: 'no_cast_named', all: true })],
  // e3 (City in a Bottle): "Players can't cast spells or play lands with a name originally printed in the Arabian Nights expansion."
  // (filter.js origSet; Table#cantCastWhy, Game#landBanWhy)
  [/(?:^|\n|\. )players can'?t cast spells or play lands with a name originally printed in the (arabian nights|antiquities|homelands) expansion\./i, m => ({ kind: 'no_cast_origset', all: true, set: m[1].toLowerCase(), lands: true })],
  // e3 (Null Chamber): "Spells with the chosen names can't be cast and lands with the chosen names can't be played." (obj.chosenNames;
  // the land half: Game#landBanWhy)
  [/(?:^|\n|\. )spells with the chosen names can'?t be cast and lands with the chosen names can'?t be played\./i, () => ({ kind: 'no_cast_named', all: true, lands: true })],
  // T326 (Alhammarret, High Arbiter): "Your opponents can't cast spells with the chosen name (as long as this creature is on the battlefield).": the opponents only
  [/(?:^|\n|\. )your opponents can'?t cast spells with the chosen name(?: \(as long as this creature is on the battlefield\))?\./i, () => ({ kind: 'no_cast_named' })],
  // tw a27 (Iona, Shield of Emeria): "As Iona enters, choose a color. Your opponents can't cast spells of the chosen color." (the opponents
  // only; o.chosenColor, Table#cantCastWhy)
  [/(?:^|\n|\. )your opponents can'?t cast spells of the chosen colou?r\./i, () => ({ kind: 'no_cast_chosen_colour' })],
  // T215: "Noncreature spells with mana value equal to the chosen number can't be cast." (Sanctum Prelate; o.chosenNumber, Table#cantCastWhy)
  [/(?:^|\n|\. )(noncreature |creature )?spells with mana value equal to the chosen number can'?t be cast\./i, m => ({ kind: 'no_cast_chosen_mv', all: true, types: m[1] ? [m[1].trim().toLowerCase()] : [] })],
  // P48b: the card type chosen as it entered (obj.chosenCardType): Archon of Valor's Reach
  [/(?:^|\n|\. )players can'?t cast spells of the chosen type\./i, () => ({ kind: 'no_cast_chosen_type', all: true })],
  // T129: a standing cast ban on a kind of spell: "You can't cast creature spells." (Steel Golem, Grid Monitor: its controller),
  // "Your opponents can't cast blue creature spells." (Llawan), "Players can't cast ...", "Enchanted creature's controller can't
  // cast creature spells." (Brand of Ill Omen: the player who controls the enchanted creature), "Noncreature spells with mana
  // value 4 or greater can't be cast." (Gaddock Teeg: every player; X counts as chosen, Table#mvCap) and "... spells with {X} in
  // their mana costs can't be cast". Table#cantCastWhy. A word the spec cannot read gives no lock.
  [/(?:^|\n|\. )(you|your opponents|players|each opponent|enchanted creature'?s controller) can'?t cast ((?:[a-z]+ )*?)spells\.(?:$|\n| )/i, m => castSpec(m[2], { who: m[1] })],
  [/(?:^|\n|\. )((?:[a-z]+ )*?)spells with mana value (\d+) or greater can'?t be cast\.(?:$|\n| )/i, m => castSpec(m[1], { who: 'players', mvGe: +m[2] })],
  // e3e415 (Brisela, Voice of Nightmares): "Your opponents can't cast spells with mana value 3 or less." (X as chosen: Game#castable mvFloor)
  [/(?:^|\n|\. )(you|your opponents|players|each opponent) can'?t cast ((?:[a-z]+ )*?)spells with mana value (\d+) or less\.(?:$|\n| )/i, m => castSpec(m[2], { who: m[1], mvLe: +m[3] })],
  // c5c34c (Aether Storm): "Creature spells can't be cast.": every player (Table#cantCastWhy)
  [/(?:^|\n|\. )((?:[a-z]+ )*?)spells can'?t be cast\.(?:$|\n| )/i, m => castSpec(m[1], { who: 'players' })],
  [/(?:^|\n|\. )((?:[a-z]+ )*?)spells with \{x\} in their mana costs can'?t be cast\.(?:$|\n| )/i, m => (l => l && Object.assign(l, { kind: 'no_cast_xcost' }))(castSpec(m[1], { who: 'players', xCost: true }))],
  // T129: "Your opponents / Players can't cast spells with the same name as the exiled card / a card exiled with <this>"
  // (Ixalan's Binding, Ashiok's Erasure, Exclusion Ritual, Godsend, Circu): the names of the cards exiled with this permanent
  // (obj.exiledWith / imprinted), now. Table#cantCastWhy.
  [/(?:^|\n|\. )(your opponents|players) can'?t cast spells with the same name as (?:the exiled card|a card exiled with [^.\n]+)\.(?:$|\n| )/i, m => ({ kind: 'no_cast_exiled_name', all: /^players/i.test(m[1]) || undefined })],
];
// T129: the spell kind of a cast-ban lock ("blue creature", "noncreature", ""): { kind: 'no_cast_spec', colors, types, mvGe, xCost }
// plus who it binds (you: its controller; all: every player; ench_ctl: the enchanted creature's controller; else its opponents).
function castSpec(words, o) {
  const colors = [], types = [];
  for (const w of lc(words).trim().split(/\s+/).filter(Boolean)) {
    if (COLOUR_W[w]) colors.push(COLOUR_W[w]);
    else if (/^(?:non)?(?:creature|artifact|enchantment|instant|sorcery|planeswalker|land|battle|legendary|permanent)$/.test(w)) types.push(w);
    else return null;
  }
  const who = lc(o.who), l = { kind: 'no_cast_spec', colors, types };
  if (o.mvGe) l.mvGe = o.mvGe; if (o.xCost) l.xCost = true;
  if (o.mvLe != null) l.mvLe = o.mvLe;
  if (who === 'you') l.you = true; else if (who === 'players') l.all = true; else if (/^enchanted/.test(who)) l.enchCtl = true;
  return l;
}
/** P54h: the creatures a "can't attack you" lock binds, in words: a spec (fitsSpec), or null (unread). */
function attackerSpec(w) {
  w = lc(w).trim(); let m;
  if (w === 'creatures') return { any: [{ anyCreature: true }] };
  if ((m = /^creatures without (flying|reach|horsemanship|defender|haste)$/.exec(w))) return { any: [{ noKw: m[1] }] };
  if ((m = /^creatures of the chosen colou?r without (flying)$/.exec(w))) return { any: [{ all: [{ chosenColour: true }, { noKw: m[1] }] }] };
  if (/^each creature that'?s enchanted by an aura you control$/.test(w)) return { any: [{ enchMine: true }] };
  // T99: "Creatures named Lightning Rager can't attack you …" (Rite of the Raging Storm): creatures with that name (a token's too)
  if ((m = /^creatures named ([a-z0-9][a-z0-9 ,'-]*)$/.exec(w))) return { any: [{ named: m[1] }] };
  if (/^[a-z-]+$/.test(w) && w !== 'it' && w !== 'they' && subOf(w) && !/^creatures?$/.test(w)) return { any: [{ sub: subOf(w) }] };
  if (!/^creatures\b|^(white|blue|black|red|green|legendary|artifact|enchantment|non-[a-z]+) creatures\b/.test(w)) return null;
  return specOf(w);
}
// P54k (704.5j): 'The "legend rule" doesn't apply [to <permanents> you control].' Mirror Gallery (no "to": every player's),
// Mirror Box / Sakashima (permanents), Cadric (tokens), The Master, Multiplied (creature tokens), Council of Reeds (creatures),
// Sliver Gravemother / Spider-Verse (a subtype). Game#sba exempts what fits. A condition before it (Brothers Yamazaki's "If there
// are exactly two ... to them") does not match: unread.
const LEGEND_RULE = /(?:^|\n|\. )the ["\u201c]legend rule["\u201d] doesn'?t apply(?: to ([a-z ]+?) you control)?\.?(?:\n|$)/i;
function legendRuleOf(text) {
  // T326 (Brothers Yamazaki): 'If there are exactly two permanents named Brothers Yamazaki on the battlefield, the "legend rule" doesn't
  // apply to them.': each such permanent, while exactly two with its name are on the battlefield (Game#sba selfPair)
  { const p = /(?:^|\n|\. )if there are exactly two permanents named ([^.\n]+?) on the battlefield, the ["\u201c]legend rule["\u201d] doesn'?t apply to them\.?(?:\n|$)/i.exec(String(text || '')); if (p) return { all: false, scope: 'self_pair', name: p[1].trim() }; }
  const m = LEGEND_RULE.exec(String(text || '')); if (!m) return null;
  if (!m[1]) return { all: true, scope: 'permanents' };
  const w = lc(m[1]).trim(), S = { permanents: 'permanents', tokens: 'tokens', creatures: 'creatures', 'creature tokens': 'creature_tokens' };
  if (S[w]) return { all: false, scope: S[w] };
  const sub = subOf(w); return sub ? { all: false, scope: 'sub', sub } : null;
}
function permTypes(w) { return (lc(w).match(/artifact|creature|enchantment|planeswalker|land/g) || []); }
function oneSpellTypes(w) { const t = lc(w).trim(); if (!t) return []; return [t.replace(/-/g, '')]; }   // 'noncreature', 'nonphyrexian', 'creature'
/** The table-wide rules in some printed words: [{ kind, all, … }]. */
// T28: the two taxes a permanent sets only in a state of its own (Archangel of Tithes: "As long as this creature is untapped,
// creatures can't attack you …" / "As long as this creature is attacking, creatures can't block unless …"): the lock carries the
// state (untapped / attacking, Table#locksOn, Table#blockTax), so these "As long as" lines are locks; the block tax is about
// other creatures, never this one's own "can't block".
const ATTACHED_LOCK = /^as long as this equipment is attached to a creature, /i;
// T238: Trinisphere's floor holds while the permanent itself is untapped (the lock's untapped, Table#locksOn)
const SELF_FLOOR = /^as long as this (?:artifact|permanent|creature) is untapped, each spell that would cost less than \w+ mana to cast costs \w+ mana to cast\.?$/i;
const SELF_STATE_TAX = /^as long as (?:this creature|~) is (?:untapped, creatures can'?t attack you\b|attacking, creatures can'?t block unless (?:its|their) controller pays\b)/i;
// T33: "As long as <this permanent> is tapped, no more than one creature can attack you each combat" (Mirri, Weatherlight Duelist):
// the subject is the permanent itself (its name, its first name, "this creature", ~)
function selfTappedCap(x, def) {
  const m = /^as long as ([^,.]+) is tapped, no more than \w+ creatures? can attack you each combat\.?$/i.exec(x);
  if (!m) return false;
  const nm = String((def && def.name) || '').split(' // ')[0].toLowerCase(), subj = m[1].toLowerCase();
  return subj === 'this creature' || subj === '~' || subj === nm || (!!nm && subj === nm.split(',')[0].trim());
}
const SELF_STATE_TAX_G = /as long as (?:this creature|~) is attacking, creatures can'?t block unless (?:its|their) controller pays \{\d+\} for each of those creatures\.?/gi;
function locksIn(text) { const out = [], t = String(text || ''); if (!t) return out; for (const [re, fn] of LOCKS) { const m = re.exec(t); const l = m && fn(m, t); if (l) out.push(l); } return out.filter((l, i) => !out.slice(0, i).some(x => x.kind === l.kind && !!x.all === !!l.all && !!x.enchanted === !!l.enchanted)); }
// A line's table rules read a restriction of kind k: a "can't attack you" lock reads only the attack half (Storm, Windrider's
// "… or block creatures you control" stays unread).
function locksCover(a, k) { return locksIn(a && a.text).some(l => l.kind === 'no_block_yours' ? k === 'cant_block' || k === 'cant_attack_or_block' : l.kind !== 'no_attack_you' || k === 'cant_attack' || k === 'cant_attack_or_block'); }
// P33f (DET4 D1d): "enter tapped" words about OTHER permanents, not this one's own: a plural subject ("Creatures played by your
// opponents enter tapped", Archelos' "other permanents enter tapped"), every lock above, "that artifact enters tapped" (Edgar),
// "each creature … enters tapped" (Ashling's Prerogative), "if a creature you control would enter …" (Kira Nerys).
function othersEnterTapped(text) {
  const t = lc(text);
  return locksIn(text).some(l => l.kind === 'enter_tapped') || /\b(?:[a-z]+s|other permanents) enter (?:the battlefield )?tapped\b/.test(t.replace(/\bhave (?:this|it|~)[a-z ]* enter\b/g, '')) ||
    /\bthat (?:artifact|creature|land|permanent|card|token) enters (?:the battlefield )?tapped\b/.test(t) || /(?:^|[.\n] *)each (?:other )?(?:creature|permanent|land|artifact|nonland permanent)\b[^.]* enters (?:the battlefield )?tapped\b/.test(t) || /\bwould enter\b[^.]*\benters (?:the battlefield )?tapped\b/.test(t);
}
function lockKinds(text) { return locksIn(text).map(l => l.kind); }

// ── pseudo-keywords (rules.restrictionKeywords) ──────────────────────────────────────────────────────────────────────
// A restriction the kernel reads as a (pseudo-)keyword on what it restricts: "can't be blocked" is the 'unblockable' keyword
// Table#canBlock honours, "can't block" / "can't attack" are pseudo-keywords read there and in the attack declaration, "can't be
// destroyed" is indestructible, "can't be the target" hexproof (shroud when no "opponents" qualifier). Partial forms ("can't be
// blocked by Walls", "can't attack you") are not keywords.
const KW_TAIL = '(?:\\s*(?:this turn|this combat|that combat|until end of turn|until your next turn|until [^.,]+|each combat|as long as [^.]+|for as long as [^.]+|if [^.]+|unless [^.]+))?(?:[.,;"]|\\s+and\\b|$)';
const KW_RE = {
  cant_be_blocked: new RegExp("can'?t be blocked" + KW_TAIL), cant_block: new RegExp("can'?t block" + KW_TAIL),
  cant_attack: new RegExp("can'?t attack" + KW_TAIL), cant_attack_or_block: new RegExp("can'?t attack or block" + KW_TAIL),
};
// trip3 (Brutal Hordechief): "Creatures your opponents control block this turn if able, and you choose how those creatures block"
// (the data's text is the second clause only): must_block on each of them, and this turn's blocks are declared by you (rd.chooser)
const HORDE_BLOCK = /(?:^|: )creatures your opponents control block this turn if able, and you choose how those creatures block\.?$/;
function kwsFor(e, a) {
  if (e && e.op === 'restriction' && !e.restriction_kind && AS_UNB.test(asUnbWords(a && a.text))) return ['as_unblocked'];   // P54j (no kind in the data)
  // (T326: a blocker filter with no kind in the data, "It can't be blocked this turn except by …" (Fast // Furious): other)
  const k = e && e.op === 'restriction' && (e.restriction_kind || (/^(?:this creature|it|~) can'?t be blocked (?:this turn )?except by /i.test(String(e.text || '').trim()) ? 'other' : null));
  if (!k) return null;
  if (k === 'must_block' && HORDE_BLOCK.test(lc(a && a.text).trim()) && /^you choose how those creatures block\.?$/.test(lc(e.text).trim())) return ['must_block'];   // trip3 (Brutal Hordechief)
  // (T326 Blinding Flare: the data's words are only the subject, "Any number of target creatures": the ability's sentence says what)
  const t = lc(/^(?:any number of|up to (?:one|two|three|four|five|x)|one|two|three|four|five|x) target creatures?$/i.test(String(e.text || '').trim()) ? (a && a.text) || e.text : (e.text || (a && a.text)));
  // "can block an additional creature each combat" / "… N additional creatures" / "can block any number of creatures" (509.1a):
  // Table#blockCap, any restriction kind the IR gave it (Iona's Blessing: other).
  { const xb = blockMore(t + ' ' + lc(a && a.text)); if (xb && /can block (an|one|two|three|\d+) additional creatures?|can block any number of creatures/.test(t)) return [xb]; }
  // P54f: combat permissions in a restriction's words (any kind the IR gave): "can attack [this turn] as though it didn't have
  // defender" (Assault Formation, Demon Wall, Wakestone Gargoyle) and "assigns combat damage equal to its toughness rather
  // than its power" (Arcades, Bedrock Tortoise, Gauntlets of Light): the keyword flags defender_ok / by_toughness that
  // Game#defenderMayAttack and Game#combatPower read (the same flags read/grant_ability.js gives a granted line).
  { const p = permitKw(t); if (p) return [p]; }
  // house33 (Loot, the Anomaly): "If Loot's power is negative, he assigns combat damage as though his power were positive": the flag
  // abs_power Game#combatPower reads (only a negative power changes)
  if (k === 'other' && /^(?:if [^,]*'s power is negative, )?(?:it|he|she|they) assigns? combat damage as though (?:its|his|her|their) power were positive\.?$/.test(lc(e.text).trim())) return ['abs_power'];
  // P54j (510.1c): "You may have this creature assign its combat damage as though it weren't blocked" (Thorn Elemental, Lone Wolf,
  // Wolverine, Indomitable Might's host, Gurzigost / Predatory Focus this turn): the flag as_unblocked Table#duel reads (the
  // creature's controller chooses: pilot.chooseAsUnblocked). A condition or a filter before it (Siege Behemoth, Ruxa) is not this.
  if (k === 'other' && AS_UNB.test(asUnbWords(a && a.text))) return ['as_unblocked'];
  // T231 (Siege Behemoth): "As long as this creature is attacking, for each creature you control, you may have that creature
  // assign …": the IR keeps the condition (e.condition) and the creatures (applies_to) Game#continuous reads. A filter on the
  // creatures ("with no abilities", Ruxa) is left to the filter reader: only the bare "for each creature you control" here.
  if (k === 'other' && /^you may have that creature assign its combat damage as though it weren'?t blocked\.?$/.test(lc(e.text).trim())
    && /^as long as [^,]+, for each creature you control, you may have that creature assign its combat damage as though it weren'?t blocked\.?$/.test(lc(a && a.text).trim())
    && e.condition && e.condition.rd && e.condition.rd.k === 'state') return ['as_unblocked'];
  // T326 (Ruxa, Patient Professor): "For each creature you control with no abilities, you may have that creature assign …": no
  // condition; the creatures are the data's object with its filter words ("with no abilities"), which filter.js reads
  if (k === 'other' && !e.condition && /^you may have that creature assign its combat damage as though it weren'?t blocked\.?$/.test(lc(e.text).trim())
    && /^for each creature you control with no abilities, you may have that creature assign its combat damage as though it weren'?t blocked\.?$/.test(lc(a && a.text).trim())
    && e.target && e.target.object && /^with no abilities$/i.test(String(e.target.object.text || '').trim())) return ['as_unblocked'];
  // P54f: "can't be blocked by more than one creature" (Alpha Authority, Familiar Ground) filed as other: the blim: rule
  if (k === 'other' && /^(?:(?:this creature|it|they|~|each creature you control|creatures you control) )?can'?t be blocked (?:this turn )?by more than (?:one|two|three|\d+) creatures?(?: each combat)?\.?$/.test(t.trim())) return [blockLimit(t)];
  // T326: "It can't be blocked this turn except by Vehicles or by creatures with haste" (Fast // Furious) filed as other: the
  // blim:only rule, as the same words filed blocked_only_by
  if (k === 'other' && /^(?:this creature|it|~) can'?t be blocked (?:this turn )?except by [a-z ,/'-]+\.?$/.test(t.trim()) && blockLimit(t)) return [blockLimit(t)];
  // P54g: the data files the last verb of "can't attack, block, or crew Vehicles / or transform" as its own 'other' effect
  if (k === 'other' && /^(?:it |enchanted (?:creature|permanent) )?can'?t (crew vehicles|transform)\.?$/.test(t.trim()) && /can'?t attack, block, or (?:crew vehicles|transform)\b/.test(lc(a && a.text))) return [/transform/.test(t) ? 'cant_transform' : 'cant_crew'];
  switch (k) {
    // P54e: the data keeps only the tail ("by artifact creatures", "this combat"): the ability's words say the rest
    // T34: "that creature can't be blocked by creatures your opponents control" (Rikku): only an opponent ever blocks your
    // creature (506.2, 509.1a), so it is unblockable
    case 'cant_be_blocked': { const aw = lc(a && a.text); if (/^(?:(?:that creature|it|this creature) )?can'?t be blocked by creatures your opponents control(?: this turn)?\.?$/.test(t.trim())) return ['unblockable']; if (/^(?:this|that) combat\.?$/.test(t.trim()) && /can'?t be blocked (?:this|that) combat\b/.test(aw)) return ['unblockable'];
      return !t || KW_RE.cant_be_blocked.test(t) ? ['unblockable'] : blockLimit(t) ? [blockLimit(t)] : /^by /.test(t.trim()) && blockLimit(aw) ? [blockLimit(aw)] : null; }
    case 'cant_block': return !t || KW_RE.cant_block.test(t) ? ['cant_block'] : null;
    case 'cant_attack': return !t || KW_RE.cant_attack.test(t) ? ['cant_attack'] : null;
    // Detain (701.35a): "until your next turn, that permanent can't attack or block and its activated abilities can't be activated".
    // P54g: "can't attack, block, or crew Vehicles" (Revoke Privileges, Intercessor's Arrest, Bound in Gold: cant_crew, Game#crew /
    // crewPower) and "can't attack, block, or transform" (Bound by Moonsilver: cant_transform, Game#transform). Bound in Gold's
    // activation ban is its own cant_activate effect.
    case 'cant_attack_or_block': { const cx = /can'?t attack, block, or (crew vehicles|transform)(?:[.,;"]|$)/.exec(t); if (cx) return ['cant_attack', 'cant_block', cx[1] === 'transform' ? 'cant_transform' : 'cant_crew']; }
      return !t || KW_RE.cant_attack_or_block.test(t) || DETAIN.test(t) ? ['cant_attack', 'cant_block'] : null;
    // P54b: "its activated abilities can't be activated [this turn / until your next turn] [unless they're mana abilities]" on what
    // it names (an Aura's enchanted permanent, a target, detain): the pseudo-keyword Table#cantActivateWhy reads. A player's or a
    // name's ban, or a cost qualifier ("abilities with {T} in their costs"), is not this.
    case 'cant_activate': { const kw = actBanKw(e, a); return kw ? [kw] : null; }
    case 'cant_be_destroyed': return ['indestructible'];
    // "can't be the target of black or red spells your opponents control" is protection-like hexproof FROM colours: not the keyword.
    case 'cant_be_targeted': return /\b(white|blue|black|red|green|nongreen|nonblue|nonblack|nonred|nonwhite|colorless|multicolored|creature|instant|sorcery|aura|equipment)\b/.test(t) ? null : [!t || /opponent/.test(t) ? 'hexproof' : 'shroud'];
    // "This creature attacks each combat if able" (Chaos Dragon), "Other Goblin creatures you control attack each combat if able"
    // (Goblin Rabblemaster), "That token attacks this combat if able" (Legion Warboss): the pseudo-keyword Game#mustAttackNow reads.
    // (T326, Nahiri, the Unforgiving: "attacks a player each combat if able": a forced attacker attacks a player, Game#forceGoaded)
    case 'must_attack': return !t || /\battacks? (?:or blocks? )?(?:a player )?(?:each combat|this combat|this turn|each turn)? ?if able\b/.test(t) ? (/attacks? or blocks?/.test(t) ? ['must_attack', 'must_block'] : ['must_attack']) : null;
    // "blocks each combat if able", "Target creature blocks this turn if able" (any attacker; "blocks it" / "blocks that creature" names one).
    case 'must_block': if (lureKw(t)) return lureKw(t); return !t || /\bblocks? (?:each combat|this combat|this turn)? ?if able\b/.test(t) ? ['must_block'] : null;
    // P54c lures (509.1c): "All creatures able to block target creature this turn do so" (Roar of Challenge, Bloodscent: either
    // kind) and "<it> must be blocked [this turn] if able" (Irresistible Prey, Enlarge) on what they name: the pseudo-keywords
    // lure_all / lure_one Table#lures reads.
    case 'must_be_blocked': if (lureKw(t)) return lureKw(t);
      // T326 (Glorfindel, Dauntless Rescuer): a mode of the card itself with no words of its own in the data ("• Glorfindel must
      // be blocked this turn if able."): the bullet line naming it, on the source (or_self)
      if (!lc(e.text).trim() && e.target && e.target.object && e.target.object.or_self && /(?:^|\n)\s*•\s*[a-z0-9 ,'-]+ must be blocked this turn if able\.?\s*(?:\n|$)/.test(t)) return ['lure_one'];
      return null;
    // The IR keeps only the tail of "Equipped creature can't be blocked except by Walls." (Prowler's Helm): the ability text.
    case 'loses_abilities': { const l = loseKws(t, LOSE_ST); return l && !/\buntil\b|\bthis turn\b/.test(t) ? l.map(x => 'lose:' + x) : null; }
    // c5 (Short Circuit): "… it gets -3/-0 and loses flying" filed as kind 'other' with the words "loses flying" on a static: the same keyword loss
    case 'other': { if (!/^loses /i.test(t) || e.duration !== 'while_condition') return null; const l = loseKws(t, LOSE_ST); return l && !/\buntil\b|\bthis turn\b/.test(t) ? l.map(x => 'lose:' + x) : null; }
    case 'blocked_only_by': { const b = blockLimit(t) || (a && a.text && !/"[^"]*can'?t be blocked/i.test(a.text) ? blockLimit(a.text) : null); return b ? [b] : null; }
    default: return null;
  }
}
const AS_UNB = /^(?:you may have (?:this creature|creatures you control|[a-z][a-z' ,-]{0,40}?)|enchanted creature's controller may have it) assign (?:its|his|her|their) combat damage (?:this turn )?as though (?:it|he|she|they) (?:weren'?t|wasn'?t) blocked(?: this turn)?\.?$/;
/** An ability's words with its cost ("{G}{G}, Discard a card: ") taken off: the sentence AS_UNB reads. */
function asUnbWords(at) { return lc(at).trim().replace(/^[^"]*?:\s+(?=you may have|enchanted creature's)/, ''); }
const PERMIT_DEF = /^(?:(?:this creature|it|they|~) )?can attack (?:this turn )?as though (?:it|they) didn'?t have defender(?: this turn)?\.?$/;
const PERMIT_TOUGH = /^(?:(?:this creature|it|they|~) )?assigns? combat damage equal to (?:its|their) toughness rather than (?:its|their) power(?: this turn)?\.?$/;
function permitKw(t) { t = lc(t).trim(); return PERMIT_DEF.test(t) ? 'defender_ok' : PERMIT_TOUGH.test(t) ? 'by_toughness' : null; }
// P54c: a lure's words (one sentence of them), or null. "All creatures able to block <it> [this turn] do so" -> lure_all; "<it>
// must be blocked [each combat] [this turn] if able" -> lure_one. "... by a Dalek", "this creature or enchanted creature", "all
// Walls able to block" are other wordings (unread).
// T326 (Mystic Barrier): a permanent's own trigger chooses the direction its static uses
const MB_DIR = /\bchoose left or right\.\s*\n?\s*each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/;
const LURE_SUBJ = '(?:target creature|enchanted creature|equipped creature|this creature|that creature|it|~)';
// (T326: "All creatures your opponents control able to block that creature this turn do so" (You Look Upon the Tarrasque): only
// opponents' creatures block it anyway)
const LURE_ALL = new RegExp('(?:^|[.\\n]\\s*|: |— |, and |\\band )all creatures (?:your opponents control )?able to block ' + LURE_SUBJ + '(?: this turn)? do so(?:[.,;"]|$)');
const LURE_ONE = new RegExp('(?:^|[.\\n]\\s*|: |— |, and |\\band |, )(?:' + LURE_SUBJ + ' )?must be blocked(?: each combat)?(?: this turn| this combat)? if able(?:[.,;"]|$)');   // (T326 Neyith of the Dire Hunt: "this combat")
// T326: "<it> must be blocked by a <Subtype> if able" (Ace's Baseball Bat): lure_one_by:<subtype>, one blocker of that subtype
const LURE_BY = new RegExp('(?:^|[.\\n]\\s*|: |— |, and |\\band |, )(?:' + LURE_SUBJ + ' )?must be blocked by an? ([a-z]+)(?: this turn)? if able(?:[.,;"]|$)');
function lureKw(t) { t = lc(t).trim(); if (!t) return null; if (LURE_ALL.test(t)) return ['lure_all']; if (LURE_ONE.test(t)) return ['lure_one']; const b = LURE_BY.exec(t), sb = b && subOf(b[1]); return sb ? ['lure_one_by:' + sb] : null; }
const DETAIN = /\bdetain\b/;
const ACT_BAN = /(?:^|[.,;] |\band )(?:its|their|enchanted (?:creature|permanent|artifact)'s) activated abilities can'?t be activated( this turn| until your next turn| for as long as it remains tapped)?( unless they'?re mana abilities)?(?:[.,;"]|$)/;
const ACT_BAN_TAP = /(?:^|[.,;] |\band )(?:its|their|enchanted (?:creature|permanent|artifact)'s) activated abilities with \{t\} in their costs can'?t be activated(?:[.,;"]|$)/;
function actBanKw(e, a) {
  const f = e.target && e.target.object, at = lc(a && a.text).trim(), et = lc(e.text).trim();
  // (T326: "detain each nonland permanent your opponents control …" (Lavinia of the Tenth): every one the filter names, whoever's)
  if (f && f.all && e.target.who === 'each_opponent' && f.controller === 'opp' && DETAIN.test(et || at)) return 'no_activate';
  if (!f || (e.target.who && e.target.who !== 'any')) return null;
  if (DETAIN.test(et || at)) return 'no_activate';
  // e3 (Serra Bestiary: "Enchanted creature can't attack or block, and its activated abilities with {T} in their costs can't be
  // activated."): only those whose cost has {T} (table.js actBanWhy no_activate_tap)
  const tm = !ACT_BAN.test(et) && !ACT_BAN.test(at) && (ACT_BAN_TAP.exec(et) || ACT_BAN_TAP.exec(at));
  const m = tm || ACT_BAN.exec(et) || ACT_BAN.exec(at);
  if (!m) return null;
  // the words name the subject: an Aura's host, a target, "it"/"that creature" after an effect on it
  // (c5c34c, Academic Probation: "the chosen nonland permanent's activated abilities": the mode's target, chosen before it)
  if (!/^(?:its|their|that [a-z]+'s|those [a-z]+'s|enchanted [a-z]+(?:'s)?|the chosen [a-z]+ [a-z]+'s)/.test(lc(f.text).trim()) && !f.n_targets && !e.target.n_targets) return null;
  return tm ? 'no_activate_tap' : m[2] ? 'no_activate_nonmana' : 'no_activate';
}
/** The pseudo-keyword (no_activate / no_activate_nonmana) a permanent's own static gives what it is attached to, or null. */
function actBanOf(def) {
  if (!def) return null;
  if (def._actBan !== undefined) return def._actBan;
  let kw = null;
  for (const rec of def.statics || []) for (const e of (rec.a && rec.a.effects) || []) if (e.op === 'restriction' && e.restriction_kind === 'cant_activate') kw = kw || actBanKw(e, rec.a);
  Object.defineProperty(def, '_actBan', { value: kw, writable: true, enumerable: false, configurable: true });
  return kw;
}
/**
 * "can't be blocked by creatures with power 2 or less", "… except by Walls / creatures with haste / two or more creatures", "…
 * by more than one creature", "… by creatures with flying / Walls / blue creatures": one pseudo-keyword 'blim:<rule>' that
 * Table#canBlock (each blocker) and Table#declareBlocks (how many) read.
 */
const COLW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
function blockMore(t) {
  t = lc(t); let m;
  if (/can block any number of creatures/.test(t)) return 'block_any';
  if ((m = /can block (an|one|two|three|\d+) additional creatures?(?: each combat)?/.exec(t))) return 'extra_block:' + (m[1] === 'an' || m[1] === 'one' ? 1 : NUM[m[1]] != null ? NUM[m[1]] : +m[1]);
  return null;
}
function blockLimit(t) {
  t = lc(t); let m;
  if ((m = /can'?t be blocked (?:this turn )?by creatures with power (\w+) or less/.exec(t))) return 'blim:power_le:' + (NUM[m[1]] != null ? NUM[m[1]] : +m[1]);
  if ((m = /can'?t be blocked (?:this turn )?by creatures with power (\w+) or greater/.exec(t))) return 'blim:power_ge:' + (NUM[m[1]] != null ? NUM[m[1]] : +m[1]);
  if (/can'?t be blocked (?:this turn )?by creatures with greater power/.test(t)) return 'blim:greater_power';
  if (/can'?t be blocked unless it'?s attacking its owner or a permanent its owner controls/.test(t)) return 'blim:atk_owner';   // T326 (Become the Pilot): only its owner, the defending player, may block it (Table#canBlock)
  if (/can'?t be blocked (?:this turn )?except by creatures with haste/.test(t)) return 'blim:except_haste';
  if (/can'?t be blocked (?:this turn )?except by walls/.test(t)) return 'blim:except_walls';
  if (/can'?t be blocked (?:this turn )?except by creatures with flying/.test(t)) return 'blim:except_flying';
  if ((m = /can'?t be blocked (?:this turn )?except by (\w+) or more creatures/.exec(t))) return 'blim:min_n:' + (NUM[m[1]] != null ? NUM[m[1]] : +m[1]);
  if ((m = /can'?t be blocked (?:this turn )?by more than (\w+) creatures?/.exec(t))) return 'blim:max_n:' + (NUM[m[1]] != null ? NUM[m[1]] : +m[1]);
  if (/can'?t be blocked (?:this turn )?by creatures with flying/.test(t)) return 'blim:no_flying';
  if (/can'?t be blocked (?:this turn )?by walls/.test(t)) return 'blim:no_walls';
  if ((m = /can'?t be blocked (?:this turn )?by (white|blue|black|red|green) creatures/.exec(t))) return 'blim:no_colour:' + COLW[m[1]];
  if (/can'?t be blocked (?:this turn )?by artifact creatures/.test(t)) return 'blim:no_artifact';   // P54e: Argothian Pixies
  // P54g: a blocker filter (509.1b): "can't be blocked [this turn] except by Slivers / black creatures / legendary creatures /
  // creatures with defender / artifact creatures and/or red creatures" -> blim:only:<spec>; "can't be blocked by Humans /
  // Vampires or Zombies / creature tokens / creatures with defender / creatures the monarch controls" -> blim:no:<spec>.
  // <spec>: alternatives joined by '/', each one atom (sub=, col=, kw=, sup=, type=artifact, token, monarch). Table#canBlock.
  if ((m = /can'?t be blocked (?:this turn |this combat )?(except )?by ([a-z ,/'-]+?)(?: this turn| this combat)?(?:[.;"]|$)/.exec(t))) { const s = blockerSpec(m[2]); if (s) return 'blim:' + (m[1] ? 'only' : 'no') + ':' + s; }
  return null;
}
let _SUBS = null; const SUBS = () => _SUBS || (_SUBS = new Set(require('../subtypes.json').map(s => String(s).toLowerCase())));
function subOf(w) { for (const c of [w, w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies$/, 'y'), w.replace(/ves$/, 'f'), w.replace(/men$/, 'man')]) if (c && SUBS().has(c)) return c; return null; }
/** "Slivers", "black creatures", "artifact creatures and/or red creatures", "Krakens, Leviathans, Octopuses, and Serpents": the spec, or null. */
function blockerSpec(w) {
  const items = lc(w).trim().split(/\s*,\s*(?:and\/or |and |or )?|\s+and\/or\s+|\s+or\s+|\s+and\s+/).filter(Boolean), out = [];
  for (let x of items) {
    let m;
    x = x.replace(/^by /, '');   // T326: "except by Vehicles or by creatures with haste" (Fast // Furious)
    if ((m = /^creatures with (flying|defender|haste|reach|horsemanship|shadow)$/.exec(x))) out.push('kw=' + m[1]);
    else if (x === 'creature tokens') out.push('token');
    else if (x === 'monocolored creatures') out.push('mono');   // trip3 (Nephilim Epochal): exactly one colour (105.2a; Table#canBlock)
    else if (x === 'creatures with abilities') out.push('abil');   // T326 (Jasmine Boreal of the Seven): Table#canBlock F.hasAbilities
    else if (x === 'creatures the monarch controls') out.push('monarch');
    else if ((m = /^(legendary|snow) creatures$/.exec(x))) out.push('sup=' + m[1]);
    else if ((m = /^(white|blue|black|red|green) creatures$/.exec(x))) out.push('col=' + COLW[m[1]]);
    else if (x === 'artifact creatures') out.push('type=artifact');
    else if (/^[a-z-]+$/.test(x) && subOf(x)) out.push('sub=' + subOf(x));
    else return null;
  }
  return out.length ? out.join('/') : null;
}
const CW = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
/** A spec in words for the person: "Slivers", "black creatures", "artifact creatures or red creatures". */
function blimWords(spec) { return String(spec).split('/').map(at => { const [k, v] = at.split('='); return k === 'sub' ? v[0].toUpperCase() + v.slice(1) + 's' : k === 'kw' ? 'creatures with ' + v : k === 'col' ? CW[String(v).toUpperCase()] + ' creatures' : k === 'mono' ? 'monocolored creatures' : k === 'sup' ? v + ' creatures' : k === 'type' ? v + ' creatures' : k === 'token' ? 'creature tokens' : k === 'monarch' ? 'creatures the monarch controls' : k === 'abil' ? 'creatures with abilities' : at; }).join(' or '); }
/** Does a blocker fit a blim:only / blim:no spec? `is` answers each atom: is(kind, value). */
function blimFits(spec, is) { return String(spec).split('/').some(at => { const [k, v] = at.split('='); return !!is(k, v); }); }
/** The rule a 'blim:' pseudo-keyword carries: { rule, n }. */
function blimOf(k) { const p = String(k).split(':'); return { rule: p[1], n: p[2] != null && /^\d+$/.test(p[2]) ? +p[2] : p[2] }; }

// ── how a static restriction is honoured (rules.classifyRestriction) ───────────────────────────────────────────────
const UNTAP_STATIC = /(?:this [a-z]+|~|it) doesn'?t untap during your untap step|enchanted (?:creature|permanent|artifact|land) doesn'?t untap during its controller'?s untap step|(?:creatures|artifacts|lands|permanents)(?: and (?:creatures|artifacts|lands))? don'?t untap during their controllers'? untap steps?/;
// "You don't lose unspent green mana …" / "… becomes colorless instead": read/add_mana.js persists (P9) reads it: { colors, into } | null.
function manaPersists(e, at) { return require('./add_mana').persists(lc(e.text) + ' ' + lc(at), e.restriction_kind); }
function staticOf(e, a) {
  const at = lc(a && a.text), et = lc(e.text), t = (et + ' ' + at).trim(), k = e.restriction_kind;
  // "You may play an additional land on each of your turns" (Exploration arrives as a restriction): Game#landPlays.
  { const m = /play (an?|one|two|three|four) additional lands? on each of your turns/.exec(et || at); if (m) return { kind: 'extra_land', n: NUM[m[1]] || 1 }; }
  // "This creature can't be blocked by creatures with power N or less": Table#canBlock reads the printed line (def.rdr.blockedPowerLe).
  if (/^this creature can'?t be blocked by creatures with power \d+ or less\.?$/.test(at.trim())) return { kind: 'read_elsewhere' };
  // c5c34c (Lost in Thought): "Its controller may exile three cards from their graveyard for that player to ignore this effect until end of
  // turn.": Game#ignorePays (the enchanted creature's controller, at the start of their turn) and Game#active (the Aura's statics off)
  if (k === 'other' && /^its controller may exile (?:two|three|four|\d+) cards from their graveyard for that player to ignore this effect until end of turn\.?$/.test(at.trim())) return { kind: 'read_elsewhere' };
  // c5c34c (Defensive Formation): the defending player divides each attacker's combat damage among its blockers (Table#duel defForm)
  if (k === 'other' && /^(?:rather than the attacking player, you assign the combat damage of each creature attacking you|you can divide that creature's combat damage as you choose among any of the creatures blocking it)\.?$/.test(at.trim())) return { kind: 'read_elsewhere' };
  // online b38-b47 (Tomik, Distinguished Advokist): lands on the battlefield and land cards in graveyards are no targets for its
  // controller's opponents (effects.js landTgtBan, from landTgtBanDef)
  if (k === 'cant_be_targeted' && LAND_TGT_BAN.test(at.trim())) {
    // (the data's subject runs on into "; by spells or abilities your opponents control"; the subject is the lands)
    const ob = e && e.target && e.target.object; if (ob && /; by spells or abilities your opponents control$/i.test(String(ob.text || '').trim())) { ob.text = 'Lands'; if (Object.prototype.hasOwnProperty.call(ob, 'rdq')) ob.rdq = undefined; }
    return { kind: 'read_elsewhere' }; }
  // t326 (Ground Seal): "Cards in graveyards can't be the targets of spells or abilities": effects.js gyTargetBan (chosen, legalTarget)
  if (k === 'cant_be_targeted' && /^cards in graveyards can'?t be the targets of spells or abilities\.?$/.test(at.trim())) {
    // (c5c34c, Underworld Cerberus: the data's subject runs on into ", by spells or abilities"; the subject is the cards in graveyards)
    const ob = e && e.target && e.target.object; if (ob && /^cards in graveyards, by spells or abilities$/i.test(String(ob.text || '').trim())) { ob.text = 'Cards in graveyards'; if (Object.prototype.hasOwnProperty.call(ob, 'rdq')) ob.rdq = undefined; if (e.target.who === 'any') e.target.who = 'each_player'; }
    return { kind: 'read_elsewhere' }; }
  // c5c34c (Spellbane Centaur): "Creatures you control can't be the targets of blue spells or abilities from blue sources": effects.js cardTgtBlocks (ctlTgtBan)
  if (k === 'cant_be_targeted' && /^creatures you control can'?t be the targets of (white|blue|black|red|green) spells or abilities from \1 sources\.?$/.test(at.trim())) return { kind: 'read_elsewhere' };
  if (!k && kwsFor(e, a)) return { kind: 'kw_restriction' };   // P54j as_unblocked with no kind
  if (k === 'other' && /^counters remain on [^.]+ as it moves to any zone other than a player'?s hand or library\.?$/.test(at.trim())) return { kind: 'read_elsewhere' };   // T326 Skullbriar: rdr keepCounters (Game#move)
  if (!k || k === 'other') {
    if (!k && manaPersists(e, at)) return Object.assign({ kind: 'mana_persists' }, manaPersists(e, at));
    if (k === 'other' && kwsFor(e, a)) return { kind: 'kw_restriction' };         // "can block an additional creature" (Game#continuous)
    return null;
  }
  if (kwsFor(e, a)) return { kind: 'kw_restriction' };                 // Game#continuous
  if (locksCover(a, k)) return { kind: 'read_elsewhere' };
  // The Vows: "Enchanted creature … can't attack you or planeswalkers you control" — Game#mayAttackAt.
  if ((k === 'cant_attack' || k === 'cant_attack_or_block') && /enchanted creature [^.]*can'?t attack you(?: or planeswalkers you control)?\./.test(at + '.') && !/can'?t block/.test(t)) return { kind: 'read_elsewhere' };
  switch (k) {
    case 'cant_untap': return UNTAP_STATIC.test(t) ? { kind: 'read_elsewhere' } : null;     // Game#_untapLocks
    case 'cant_be_countered': return /can'?t be countered/.test(t) ? { kind: 'read_elsewhere' } : null;   // Table#uncounterable
    case 'no_max_hand_size': return { kind: 'read_elsewhere' };                             // Game#noMaxHand
    case 'mana_persists': return manaPersists(e, at) ? Object.assign({ kind: 'mana_persists' }, manaPersists(e, at)) : null;
    case 'loses_abilities':
      if (/^creatures your opponents control lose ([a-z ]+) and can'?t have or gain \1\.?$/.test(at.trim()) && /^trample$/.test((/lose ([a-z ]+) and/.exec(at) || [])[1] || '')) return { kind: 'read_elsewhere' };   // Game#_chars (Archetype of Aggression)
      return /^enchanted creature\b/.test(at.trim()) && /loses all (other )?abilities/.test(t) ? { kind: 'read_elsewhere' } : null;   // Game#cast: the Aura neuters its host
    case 'enters_tapped':
      if (/^(this \w+|it) enters? (the battlefield )?tapped/.test(at.trim())) return { kind: 'read_elsewhere' };    // Game#_entersTapped
      return lockKinds(at).includes('enter_tapped') ? { kind: 'read_elsewhere' } : null;
    default: return null;
  }
}

// ── on resolution (OPS.restriction) ─────────────────────────────────────────────────────────────────────────────────
// "Destroy target creature. It can't be regenerated." (701.19c): read by the destroy before it.
const NO_REGEN = /^(?:it|they|that creature|those creatures|the destroyed creatures?|an?y? creatures? destroyed this way|creatures destroyed this way)? ?can'?t be regenerated\.?$/i;
// "… can't be regenerated this turn" (Incinerate, Flamebreak): the permanents it names can't be regenerated until the turn ends.
const NO_REGEN_TURN = /^(?:it|that creature|this creature|target creature|those creatures|a creature dealt damage this way|the creature dealt damage)? ?can'?t be regenerated this turn\b/i;
const noRegenIn = t => /\b(?:it|they|that creature|those creatures) can'?t be regenerated\b/i.test(String(t || ''));
const untapsNot = t => /doesn'?t untap|don'?t untap/i.test(String(t || ''));
const LOSE_KW = '(banding and all "bands with other" abilities|all "bands with other" abilities|hexproof|indestructible|flying|trample|shroud|vigilance|reach|lifelink|deathtouch|menace|first strike|double strike|haste|defender|ward|shadow|flanking|infect|protection from (?:white|blue|black|red|green)|protection|all landwalk abilities|(?:swamp|island|forest|mountain|plains|desert)walk)';   // T49: landwalks (Hammerheim's 'all landwalk abilities': every walk, read/keyword.js WALKS)   // T18: protection (every 'protection from'; table.js protTexts honours ch.noProt)
// P54d: 'loses' too (one creature: "That creature loses flying until end of turn", "This creature gets -2/+2 and loses flying")
// T18: "... and can't have hexproof or shroud" (Arcane Lighthouse) after the loss: the same keywords, already kept off after every gain
// until the loss ends (Game#chars mods loseKw), so it is the loss itself (loseKws checks the second list is within the first).
const LOSE_RE = new RegExp('^(?:[a-z ,/+0-9-]+ )?loses? ' + LOSE_KW + '((?:,? (?:and )?' + LOSE_KW + ')*)(?: and can\'?t have(?: or gain)? ' + LOSE_KW + '((?:,? (?:or|and) ' + LOSE_KW + ')*))?(?: until end of turn| until your next turn)?\\.?$', 'i');
// P54d: a static's loss ("Equipped creature gets +10/+10 and loses flying", "Creatures your opponents control lose flying and can't
// have or gain flying"): pseudo-keywords lose:<kw> on what it applies to; Game#chars removes <kw> after every gain.
const LOSE_ST = new RegExp('^(?:[a-z ,/+0-9-]+ )?loses? ' + LOSE_KW + '((?:,? (?:and )?' + LOSE_KW + ')*)(?: and can\'?t have or gain ' + LOSE_KW + ')?\\.?$', 'i');
function loseKws(t, re) {
  const m = re.exec(String(t || '').trim()); if (!m) return null;
  const lost = (m[1] + ' ' + (m[2] || '')).toLowerCase().match(new RegExp(LOSE_KW, 'g'));
  { const bx = lost.indexOf('banding and all "bands with other" abilities'); if (bx >= 0) lost.splice(bx, 1, 'banding', 'bands with other'); }   // trip3 (Tolaria)
  { const bx = lost.indexOf('all "bands with other" abilities'); if (bx >= 0) lost.splice(bx, 1, 'bands with other', 'bands with other legendary'); }   // e3e415 (Shelkin Brownie; Cathedral of Serra's grant is the keyword 'bands with other legendary')
  const ix = lost.indexOf('all landwalk abilities');
  if (ix >= 0) lost.splice(ix, 1, 'swampwalk', 'islandwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'desertwalk', 'nonbasic landwalk', 'snow landwalk', 'legendary landwalk', 'landwalk');
  if (re === LOSE_RE && m[3]) { const kept = (m[3] + ' ' + (m[4] || '')).toLowerCase().match(new RegExp(LOSE_KW, 'g')); if (!kept.every(k => lost.includes(k))) return null; }
  return lost;
}
// Each entry: [kind test (null: any), pattern over the words (e.text, or a list of words), builder]. Order matters (the first wins),
// exactly as OPS.restriction tried them.
function onResolution(e, at, ot, a) {
  const t = String(e.text || '').trim(), k = e.restriction_kind, who = e.target && e.target.who;
  let m;
  // T34: "Permanents enter tapped this turn." (Due Respect), "Lands you control enter tapped this turn." (Nahiri's Lithoforming):
  // a rule for the rest of the turn (Table#etTurnRules, Game#move as a permanent enters; 614.1c / 611.2c: later arrivals too)
  if (k === 'enters_tapped' && e.duration === 'eot') {
    const ss = String(t || at || '').split(/(?<=\.)\s+|\n/).map(x => x.trim().toLowerCase()).filter(x => /\benter (?:the battlefield )?tapped this turn\.?$/.test(x));
    if (ss.length === 1) { const em = /^(permanents|lands you control|creatures you control|permanents you control)\s+enter (?:the battlefield )?tapped this turn\.?$/.exec(ss[0]);
      return em ? { form: 'et_turn', etTypes: /^lands/.test(em[1]) ? ['land'] : /^creatures/.test(em[1]) ? ['creature'] : null, etMine: /you control/.test(em[1]) } : { form: 'et_turn', unread: ss[0] }; }
  }
  // T326 (Cone of Cold): "Until your next turn, creatures your opponents control enter tapped.": the same rule, kept until this
  // player's next turn (Table#etTurnRules untilSeq), for permanents of that kind its opponents control (etOpps)
  if (k === 'enters_tapped' && e.duration === 'until_your_next_turn') {
    const em = /^until your next turn, (permanents|creatures|lands|artifacts) your opponents control enter (?:the battlefield )?tapped\.?$/.exec(t.toLowerCase());
    if (em) return { form: 'et_turn', etTypes: em[1] === 'permanents' ? null : [em[1].replace(/s$/, '')], etOpps: true, untilNext: true };
  }
  // T36: "Spells you control can't be countered by blue or black spells this turn" (Autumn's Veil): Table#uncounterable with
  // the countering spell's colours (an ability, or a spell of another colour, still counters)
  if (k === 'cant_be_countered' && e.duration === 'eot' && /^by (?:[a-z]+ or )?[a-z]+ spells$/.test(t.toLowerCase())) {
    const s = String(at || '').toLowerCase().split(/(?<=\.)\s+|\n|,? and /).map(x => x.trim()).find(x => /can'?t be countered by/.test(x)) || '';
    const cm = /^spells you control can'?t be countered by (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spells this turn\.?$/.exec(s);
    return cm ? { form: 'uncounterable', byColours: [COLW[cm[1]]].concat(cm[2] ? [COLW[cm[2]]] : []) } : { form: 'uncounterable', byColours: null, unread: s || t };
  }
  // T36: "creatures you control can't be the targets of blue or black spells [your opponents control] this turn" (Autumn's
  // Veil, Display of Dominance): a rule for the rest of the turn on every such permanent, later arrivals too (Table#tgtTurnRules,
  // effects.js cardTgtBlocks). Uncoloured forms ("spells or abilities your opponents control") stay the hexproof grant.
  if (k === 'cant_be_targeted' && e.duration === 'eot' && /\b(?:white|blue|black|red|green)\b/.test(t.toLowerCase())) {
    const s = String(at || '').toLowerCase().split(/(?<=\.)\s+|\n|,? and /).map(x => x.trim().replace(/^•\s*/, '')).find(x => /can'?t be the targets? of/.test(x)) || '';
    const cm = /^(creatures|permanents) you control can'?t be the targets? of (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spells( your opponents control)? this turn\.?$/.exec(s);
    return cm ? { form: 'tgt_turn', tgtTypes: cm[1] === 'creatures' ? ['creature'] : null, colours: [COLW[cm[2]]].concat(cm[3] ? [COLW[cm[3]]] : []), opps: !!cm[4] } : { form: 'tgt_turn', unread: s || t };
  }
  // T36: "The next time target creature adapts this turn, it adapts as though it had no +1/+1 counters on it." (Biomancer's
  // Familiar): a mark on the target for this turn; the next adapt's "no +1/+1 counters" test is true once (effects.js runList)
  // T36: "Until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and
  // abilities you control as though they didn't have hexproof." (Detection Tower): Table#hexOkTurn for the rest of the turn
  // e3e415 (Quarum Trench Gnomes): "{T}: If target Plains is tapped for mana, it produces colorless mana instead of white mana.": that land
  // from now on (no duration: 611.2a's "for as long as" absent, it lasts), its white mana colorless (effects.js 'land_instead', Game#sources)
  { const qm = /^if target (plains|island|swamp|mountain|forest) is tapped for mana, it produces colorless mana instead of (white|blue|black|red|green) mana\.?$/i.exec(String(t || '').trim());
    if (qm) return { form: 'land_instead', sub: qm[1].toLowerCase(), from: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[qm[2].toLowerCase()], to: 'C' }; }
  // e3e415 (Autumn Willow): "{G}: Until end of turn, Autumn Willow can be the target of spells and abilities controlled by target player
  // as though it didn't have shroud.": this permanent, for that player's spells and abilities this turn (effects.js 'shroud_ok_tp', legalTarget)
  if (/^(?:~|it|this creature|[a-z][a-z ,'-]*?) can be the target of spells and abilities controlled by target player as though it didn'?t have shroud\.?$/i.test(t) && /^until end of turn, (?:~|this creature|[a-z][a-z ,'-]*?) can be the target of spells and abilities controlled by target player as though it didn'?t have shroud\.?$/.test(String(at || '').toLowerCase().replace(/^[^:]*:\s*/, '').trim())) return { form: 'shroud_ok_tp' };
  if (/^can be the targets of spells and abilities you control as though they didn'?t have hexproof\.?$/i.test(t)) {
    const w = String(at || '').toLowerCase().replace(/^[^:]*:\s*/, '').trim();
    return /^until end of turn, your opponents and creatures your opponents control with hexproof can be the targets of spells and abilities you control as though they didn'?t have hexproof\.?$/.test(w) ? { form: 'hex_ok_turn' } : null;
  }
  // trip3 (Hall of Gemstone): "At the beginning of each player's upkeep, that player chooses a color. Until end of turn, lands tapped for
  // mana produce mana of the chosen color instead of any other color.": the upkeep's player chooses (the choose before it is this
  // one's: claimed), and this turn every land's coloured mana is that colour (effects.js 'land_colour_turn'; Game#sources)
  if (/^lands tapped for mana produce mana of the chosen color instead of any other color\.?$/i.test(t) && /^at the beginning of each player'?s upkeep, that player chooses a color\. until end of turn, lands tapped for mana produce mana of the chosen color instead of any other color\.?$/.test(lc(at).trim())) {
    for (const x of (a && a.effects) || []) if (x && x !== e && x.op === 'choose' && x.choice === 'color') { x.rdBy = 'restriction'; try { Object.defineProperty(x, 'rd', { value: { key: 'by:restriction', form: 'by', by: 'restriction' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* fixed */ } }
    return { form: 'land_colour_turn' };
  }
  // c5c34c (Chaos Moon): "until end of turn, … if a player taps a Mountain for mana, that Mountain produces colorless mana instead of any
  // other type": this turn's land mana replacement for that basic land type (effects.js 'land_c_turn'; Game#sources landManaTurns)
  { const lc_ = /^if a player taps an? (forest|plains|island|swamp|mountain) for mana, that \1 produces colorless mana instead of any other type\.?$/i.exec(String(t || '').trim());
    if (lc_ && e.duration === 'eot') return { form: 'land_c_turn', sub: lc_[1].toLowerCase() }; }
  if (/^the next time target creature adapts this turn, it adapts as though it had no \+1\/\+1 counters on it\.?$/i.test(t) && e.target && e.target.n_targets === 1) return { form: 'adapt_free' };
  // T36: "you choose which creatures block this combat and how those creatures block" (Odric, Master Tactician; 509.1 as
  // changed by the effect): Table#blockChooser, used by Table#declareBlocks for this combat's block declaration
  // (trip3, Berserker's Frenzy: "… block this turn and how …": every combat this turn, rd.turn)
  { const bm = /^you choose which creatures block this (combat|turn) and how those creatures block\.?$/i.exec(t); if (bm) return bm[1].toLowerCase() === 'turn' ? { form: 'block_chooser', turn: true } : { form: 'block_chooser' }; }
  if (/\byou get an emblem with "you have no maximum hand size\.?"/i.test(t) && who === 'you') return { form: 'emblem_nomax' };
  // c5 (Inspired Idea): a spell's "Your maximum hand size is reduced by three for the rest of the game." (Game#maxHandSize handGameDelta)
  { const hm = /^your maximum hand size is reduced by (one|two|three|four|five|\d+) for the rest of the game\.?$/i.exec(String(t || '').trim()); if (hm && (!who || who === 'you')) return { form: 'hand_game', n: -(NUM[hm[1].toLowerCase()] != null ? NUM[hm[1].toLowerCase()] : +hm[1]) }; }
  // A spell's "You have no maximum hand size for the rest of the game" / "until your next turn" (Wisdom of Ages, Praetor's
  // Counsel, Sea Gate Restoration; Enter the Infinite, Deep Space Scan; 402.2): Game#noMaxHand through rd.until. The data
  // often leaves e.text empty: the sentence is found in the ability's words, exactly once.
  if (k === 'no_max_hand_size' && (!who || who === 'you')) {
    const all = String((t || at) || '').replace(/"[^"]*"/g, '').match(/(?:^|[.\n]\s*|,? and )you have no maximum hand size\b[^.\n]*/gi) || [];   // (Finale of Revelation: ", and you have …")
    if (all.length === 1) { const w = all[0].replace(/^(?:[.\n\s]+|,? and )/, '').toLowerCase().trim();
      if (/^you have no maximum hand size for the rest of the game$/.test(w)) return { form: 'nomax', until: 'game' };
      if (/^you have no maximum hand size until your next turn$/.test(w)) return { form: 'nomax', until: 'next_turn' }; }
  }
  // a306 g75 (Teferi's Reproach): "Choose target opponent. Until that player's next turn, they gain protection from everything and
  // their life total can't change. …": the life lock on the targeted opponent (effects.js life_lock tp: Game#lifeFrozen through that player's turnSeq)
  if (/^their life total can'?t change\b/i.test(t) && who === 'target_opponent' && e.duration === 'until_your_next_turn' && /^choose target opponent\. until that player'?s next turn, they gain protection from everything and their life total can'?t change\. all nonland permanents they control phase out\.?/i.test(String(at || '').trim())) return { form: 'life_lock', tp: true };
  if (/\byour life total can'?t change\b/i.test(t) && who === 'you' && !(e.target && e.target.object)) return e.duration === 'until_your_next_turn' ? { form: 'life_lock' } : e.duration === 'eot' ? { form: 'life_lock', until: 'eot' } : { form: 'life_lock', unread: t };   // T32: "Until end of turn, …" (Flare of Fortitude)
  // T162: the flagbearer rule (Standard Bearer, Coalition Honor Guard, Coalition Flag): "While an opponent is choosing targets as
  // part of casting a spell they control or activating an ability they control, that player must choose at least one Flagbearer
  // on the battlefield if able." A target-choice constraint on every spell and ability of the source's controller's opponents
  // (effects.js flagRuleOn / flagPicks: chosen, dmgAims). The whole sentence, nothing else.
  if (k === 'other' && /^while an opponent is choosing targets as part of casting a spell they control or activating an ability they control, that player must choose at least one flagbearer on the battlefield if able\.?$/i.test(String(at || '').trim())) return { form: 'flagbearer' };
  // T158 (509.1h, 506.4): "Target unblocked attacking creature becomes blocked" / "Attacking creatures become blocked" (Curtain of
  // Light, Trap Runner, Fog Patch): Game#combatPhase's block map gets an entry with no blocker; it deals no combat damage unless
  // it has trample (Table#duel). The data may keep only "becomes blocked" on the effect: the ability's first sentence decides.
  // c5c34c (Fearsome Temper: granted "{2}{R}: Target creature can't block this creature this turn."): the target may not block the
  // ability's source this turn (effects.js o.noBlockOf; Table#canBlock)
  if (k === 'cant_block' && /^can'?t block this creature$/i.test(String(t || '').trim()) && /:\s*target creature can'?t block this creature this turn\.?$/i.test(String(at || '').trim())) return { form: 'cant_block_src' };
  if (k === 'other' && /\bbecomes? blocked\b/i.test(t || at)) {
    const s1 = String(at || t || '').replace(/\([^)]*\)/g, '').split(/(?<=\.)\s+|\n/).map(x => x.trim()).filter(Boolean).map(x => x.replace(/^\{T\}:\s*/, ''));
    const hit = s1.filter(x => /\bbecomes? blocked\b/i.test(x));
    if (hit.length === 1 && /^target unblocked attacking creature becomes blocked\.?$/i.test(hit[0])) return { form: 'become_blocked' };
    if (hit.length === 1 && /^attacking creatures become blocked\.?$/i.test(hit[0])) return { form: 'become_blocked', all: true };
    // c5c34c (Choking Vines): "X target attacking creatures become blocked. Choking Vines deals 1 damage to each of those creatures.": X
    // targets (the data's n x), the damage after it to those (read/damage.js it 'last': effects.js sets ctx.last to those blocked)
    if (hit.length === 1 && /^x target attacking creatures become blocked\.?$/i.test(hit[0]) && e && e.n && e.n.kind === 'x') return { form: 'become_blocked', xTargets: true };
  }
  // T158: "Until end of turn, this creature loses "Prevent all damage that would be dealt to this creature."" (Glittering Lynx /
  // Lion): the source's own standing prevention shield is off this turn (prevent.js standing reads o.prevLostKey)
  if (k === 'loses_abilities' && /^loses "prevent all damage that would be dealt to (?:this creature|~)\.?"\.?$/i.test(t) && /\buntil end of turn\b/i.test(at)) return { form: 'lose_prev' };
  if (/^it can'?t be blocked by creatures of that colou?r this turn\.?$/i.test(t)) return { form: 'no_block_colour' };
  // T326 (Sungold Sentinel: "Choose a color. This creature gains hexproof from that color until end of turn and can't be blocked by
  // creatures of that color this turn"): the subject is the source itself
  if (/^can'?t be blocked by creatures of that colou?r this turn\.?$/i.test(t) && /\bchoose a colou?r\. this creature gains [^.]* and can'?t be blocked by creatures of that colou?r this turn\b/i.test(at)) return { form: 'no_block_colour', self: true };
  // T175: "Choose a player with the most life or tied for most life. Target creature can't be blocked by creatures that player
  // controls this turn." (The Black Gate): the player read/choose.js 'player_most_life' chose (ctx.chosenPlayer); Table#canBlock
  if (/^can'?t be blocked by creatures that player controls this turn\.?$/i.test(t) && /\bchoose a player with the most life or tied for most life\. target creature can'?t be blocked\b/i.test(at)) return { form: 'no_block_player' };
  if (/^(?:this creature|it|~) assigns no combat damage this turn\.?$/i.test(t)) return { form: 'no_combat_dmg' };
  // e3e415 (Laccolith Warrior): "… you may have it deal damage equal to its power to target creature. If you do, this creature assigns no
  // combat damage this turn." filed with "If you do" in its own words: only when the damage was dealt (effects.js rd.ifDid: ctx.prevDid)
  if (/^if you do, (?:this creature|it|~) assigns no combat damage this turn\.?$/i.test(t) && /\byou may have it deal damage equal to its power to target creature\. if you do, this creature assigns no combat damage this turn\b/i.test(String(at || ''))) return { form: 'no_combat_dmg', ifDid: true };
  // c5 (Laccolith Rig: "Whenever enchanted creature becomes blocked, you may have it deal damage equal to its power to target creature.
  // If you do, the first creature assigns no combat damage this turn."): "the first creature" is the Aura's creature (effects.js rd.host)
  if (/^if you do, this creature assigns no combat damage this turn$/i.test(t.trim().replace(/\.$/, '')) && lc(at || '').includes("lose all unspent mana. if you do, this creature assigns no combat damage this turn and at the beginning of your next main phase this turn, you add an amount of {c} equal to the amount of mana that player lost this way")) return { form: 'no_combat_dmg', ifDid: true };   // e3 (Pygmy Hippo)
  if (/^the first creature assigns no combat damage this turn\.?$/i.test(t) && /^whenever enchanted creature becomes blocked, you may have it deal damage equal to its power to target creature\./i.test(String(at || '').trim())) return { form: 'no_combat_dmg', host: true };
  if (/^(?:then )?each creature you control is no longer goaded\.?$/i.test(t)) return { form: 'ungoad' };   // Serene Sleuth (effects.js)
  // T97: "This creature assigns no combat damage this combat" (Master of Cruelties; 510.1, ends with the combat phase, 511.3):
  // the data keeps only the predicate; the ability's own words must name this creature as the one assigning
  { const cm = /^(?:(?:this creature|it|~) )?assigns no combat damage this (turn|combat)\.?$/i.exec(t);
    if (cm && /(?:^|[.:] )(?:this creature|it|~) assigns no combat damage this (?:turn|combat)\b/i.test(String(at || '')))
      return lc(cm[1]) === 'combat' ? { form: 'no_combat_dmg', combat: true } : { form: 'no_combat_dmg' }; }
  // P54d: "That permanent loses indestructible until end of turn" (Rebel Salvo: the words filed on the object, none on the effect)
  // c5c34c (Walking Sponge): "Target creature loses your choice of flying, first strike, or trample until end of turn": one of them, chosen as
  // it resolves (effects.js lose_kw chooseOne)
  { const ch = /^loses your choice of (flying|first strike|trample|vigilance|reach|haste), (flying|first strike|trample|vigilance|reach|haste),? or (flying|first strike|trample|vigilance|reach|haste)(?: until end of turn)?\.?$/i.exec(String(t || ot || '').trim());
    if (ch) return { form: 'lose_kw', loseKw: [ch[1], ch[2], ch[3]].map(x => x.toLowerCase()), chooseOne: true }; }
  // t326 (Phyrexian Splicer): "… target creature with the chosen ability loses it and another target creature gains it": one of the
  // four, one the first target has (effects.js lose_kw chooseOne; ctx.splicedKw for the grant after it)
  if (k === 'loses_abilities' && /^target creature with the chosen ability loses it$/i.test(String(t || '').trim()) && /^\{2\}, \{t\}, choose flying, first strike, trample, or shadow: until end of turn, target creature with the chosen ability loses it and another target creature gains it\.?$/i.test(String(at || '').trim())) return { form: 'lose_kw', loseKw: ['flying', 'first strike', 'trample', 'shadow'], chooseOne: true, splice: true };
  if (k === 'loses_abilities' || (k === 'other' && /^loses? /i.test(t))) {   /* (c5c34c Mist Dragon: "This creature loses flying.") */ const l = loseKws(t || ot, LOSE_RE); if (l) return { form: 'lose_kw', loseKw: l }; }
  if (k === 'must_attack' && /^attacks during its controller'?s next combat phase if able\.?$/i.test(t)) return { form: 'attack_next_combat' };
  // T18 (606.3): "You may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once" (Urza
  // Assembles the Titans' chapter III): Game#loyaltyOptions reads g.pwTwiceKey. The static ("each turn", Oath of Teferi) is the
  // printed rule rdr.pwTwice.
  if (/^you may activate the loyalty abilities of planeswalkers you control twice this turn rather than only once\.?$/i.test(t || at.replace(/^[iv]+ — /i, ''))) return { form: 'pw_twice' };
  // e2 (Kaito, Dancing Shadow): "you may activate loyalty abilities of Kaito twice this turn rather than only once": the source's own (effects.js pw_twice_self)
  if (/^you may activate (?:the )?loyalty abilities of (?:~|this planeswalker|[a-z][a-z'-]+) twice this turn rather than only once\.?$/i.test(t) && e.duration === 'eot') return { form: 'pw_twice_self' };
  // trip3 (Comet, Stellar Pup's "6 — [+1], and you may activate Comet's loyalty ability two more times this turn"): N more activations of
  // the source's loyalty abilities this turn (effects.js pw_more_self: obj.used.pwMore, Game#loyaltyOptions)
  { const pm = /^you may activate (?:~|this planeswalker|[a-z][a-z'-]+)'s loyalty abilit(?:y|ies) (one|two|three) more times? this turn\.?$/i.exec(String(t || '').trim());
    if (pm && e.duration === 'eot') return { form: 'pw_more_self', n: { one: 1, two: 2, three: 3 }[pm[1].toLowerCase()] }; }
  // P54g: one player (508.1d): "<this creature / its name> attacks that player this combat if able" after "choose an opponent at
  // random" (not "... that this creature didn't attack": Territorial Hellkite), and "Target creature an opponent controls attacks
  // you this turn if able" (Alluring Siren). OPS.restriction form attack_at.
  if (k === 'must_attack' && /^(?:this creature|~|[a-z][a-z' ,-]*?) attacks that player this combat if able\.?$/i.test(t) && /\bchoose an opponent at random\.? /i.test(at) && !/didn'?t attack/i.test(at) && e.target && e.target.object && e.target.object.or_self) return { form: 'attack_at', attackAt: 'random_opp', attackCombat: true, attackSelf: true };
  // e2 (Territorial Hellkite): "choose an opponent at random that this creature didn't attack during your last combat. This creature
  // attacks that player this combat if able": the random pick leaves out the players it attacked in its controller's last combat
  // (Game#combatPhase o.lastAtk); none left: no requirement, and the step did nothing (the "If you can't" branch after it)
  // c5c34c (Scotty, Miracle Worker): "Scotty can't be beamed up to cast a spell this way.": the granted beam me up's return is of another
  // creature (Game#returnAltKw part notObj)
  if (/^scotty can'?t be beamed up to cast a spell this way\.?$/i.test(t)) return { form: 'by', by: 'grant_keyword' };
  // c5c34c (Camouflage): "This turn, instead of declaring blockers, each defending player … divides them into … piles …": Table#blocks
  // (T.camoKey) deals each defending player's chosen creatures into one pile per attacker, assigned at random (effects.js 'camouflage')
  if (/^instead of declaring blockers, each defending player divides their creatures into piles\b/i.test(t) && /^this turn, instead of declaring blockers, each defending player chooses any number of creatures they control and divides them into a number of piles\b/i.test(at)) return { form: 'camouflage' };
  // c5c34c (Wall of Dust): "Whenever this creature blocks a creature, that creature can't attack during its controller's next turn."
  // (effects.js restriction 'no_atk_next': o.noAtkNext, Game#cantAttackWhy)
  if (k === 'cant_attack' && /^that creature can'?t attack during its controller's next turn\.?$/i.test(t) && /^whenever this creature blocks a creature, /i.test(at)) return { form: 'no_atk_next' };
  if (k === 'must_attack' && /^(?:this creature|~) attacks that player this combat if able\.?$/i.test(t) && /\bchoose an opponent at random that (?:this creature|~) didn'?t attack during your last combat\. /i.test(at) && e.target && e.target.object && e.target.object.or_self) return { form: 'attack_at', attackAt: 'random_opp', attackCombat: true, attackSelf: true, notLast: true };
  // T302: "Target creature attacks target opponent this turn if able" (Ravener, Dulcet Sirens: the player is a second target,
  // chosen on announcement), "until the end of your next turn, target creature attacks that player each combat if able" after
  // "deals combat damage to a player" (Silver Surfer, Galactus's Herald: the damaged player, rd.untilNext)
  if (k === 'must_attack' && /^target creature attacks target opponent this turn if able\.?$/i.test(t) && e.target && e.target.n_targets === 1 && e.target.object && !e.target.object.controller) return { form: 'attack_at', attackAt: 'tgt_opp' };
  if (k === 'must_attack' && /^until the end of your next turn, target creature attacks that player each combat if able\.?$/i.test(t) && /^whenever (?:this creature|~|[a-z][a-z' ,-]*?) deals combat damage to a player, /i.test(at) && e.target && e.target.n_targets === 1 && e.target.object && !e.target.object.controller) return { form: 'attack_at', attackAt: 'that', untilNext: true };
  if (k === 'must_attack' && /^(?:target creature an opponent controls )?attacks you this turn if able\.?$/i.test(t) && e.target && e.target.n_targets === 1 && e.target.object && e.target.object.controller === 'opp') return { form: 'attack_at', attackAt: 'you' };
  // T326 (The Brothers' War II): "Choose two target players. Until your next turn, each creature they control attacks the other
  // chosen player each combat if able.": the two players chosen as it goes on the stack; a requirement of each player's creatures
  // (508.1d, every creature they control in that time: not a set of objects, 611.2c), Game#attackAtNow attackPair
  if (k === 'must_attack' && (!lc(t).trim() || /^until your next turn, each creature they control attacks the other chosen player each combat if able\.?$/.test(lc(t).trim())) && /(?:^|— )choose two target players\. until your next turn, each creature they control attacks the other chosen player each combat if able\.?$/.test(lc(at).trim())) return { form: 'attack_pair' };
  if ((k === 'must_attack' || !k) && /\bcreatures your opponents control attack this turn if able\b/i.test(t + ' ' + at)) return { form: 'opps_attack_turn' };
  if ((k === 'must_attack' || k === 'cant_attack') && /that combat/i.test(t)) return { form: 'gambit' };   // Illusionist's Gambit (before attack_bar: the same words)
  if (k === 'cant_attack' && /\bthey can'?t attack you or planeswalkers you control\b/i.test(ot + ' ' + t + ' ' + at)) return { form: 'attack_bar' };
  // e3 (Suncleanser): "It can't have counters put on it for as long as this creature remains on the battlefield" after "remove all
  // counters from target creature", "That player can't get counters for as long as …" after "target opponent loses all counters":
  // the target (or the targeted player) gets no counters while the source stays (Table#counterBanWhy, Game#playerCounterBan)
  if (/^it can'?t have counters put on it for as long as this creature remains on the battlefield\.?$/i.test(t.trim())) return { form: 'no_counters_while', who: 'it' };
  if (/^that player can'?t get counters for as long as this creature remains on the battlefield\.?$/i.test(t.trim())) return { form: 'no_counters_while', who: 'player' };
  if (k === 'loses_abilities' && /for as long as this creature remains on the battlefield/i.test(t)) return { form: 'tidebinder' };
  if (/^remove all attacking creatures from combat$/i.test(t)) return { form: 'gambit_remove' };
  // T326 (Gollum, Scheming Guide): "remove Gollum from combat" in "Whenever Gollum attacks, …": the card's own short name (the data
  // marks it or_self; the trigger's head names it the same)
  { const g1 = /^remove ([a-z][a-z' -]*?) from combat\.?$/i.exec(t), o = (e.target && e.target.object) || {};
    if (g1 && o.or_self && !/^(?:target|enchanted|this|it|that|all)\b/i.test(g1[1]) && new RegExp('^whenever ' + lc(g1[1]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' (?:attacks|becomes blocked)\\b', 'i').test(lc(at))) return { form: 'remove_combat', rc: 'self' }; }   // (e3 Bill Ferny: "whenever ~ becomes blocked")
  // "Remove target attacking [or blocking] creature [you control] from combat" (Reconnaissance, Labyrinth of Skophos, Hollowhenge
  // Spirit), "remove enchanted creature from combat" (Stunning Strike, Observed Stasis), "remove this creature from combat" (506.4):
  // rd.rc = 'target' (rd.att / rd.blk: which combatants it may target, rd.own: yours only) | 'enchanted' | 'self'
  if ((m = /^(?:then )?remove (target attacking(?: or blocking)? creature(?: you control)?|target blocking creature|enchanted creature|this creature|~|it|that creature) from combat\.?$/i.exec(t))) {
    const w = lc(m[1]), o = (e.target && e.target.object) || {}, otx = lc(o.text).trim();
    if (/^target/.test(w)) { if (!(e.target && e.target.n_targets === 1)) return null; return { form: 'remove_combat', rc: 'target', att: /attacking/.test(w), blk: /blocking/.test(w), own: /you control/.test(w) }; }
    // "it": what the data names (this creature, the enchanted creature); "that creature" of a trigger is the event's (Gustcloak Savior)
    if (w === 'enchanted creature' || otx === 'enchanted creature') return { form: 'remove_combat', rc: 'enchanted' };
    if (w === 'this creature' || w === '~' || o.or_self) return { form: 'remove_combat', rc: 'self' };
    // ("you may untap that creature and remove it from combat", Gustcloak Savior: one choice for both, so only if the untap was done)
    if (otx === 'that creature' || otx === 'it') return { form: 'remove_combat', rc: 'event', afterMay: /\byou may untap (?:it|that creature|this creature) and remove it from combat\b/i.test(at) };
    return null;
  }
  if ((k === 'must_attack' || k === 'cant_attack') && /that combat/i.test(t)) return { form: 'gambit' };
  // "If they don't, they can't attack you this combat" (Champions of Minas Tirith): the opponent whose combat it is, as Sandswirl's
  if (k === 'cant_attack' && /^they can'?t attack you this combat\.?$/i.test(t)) return { form: 'attack_bar' };
  // T23 (The Second Doctor): "Each player may draw a card. Each opponent who does can't attack you or permanents you control
  // during their next turn": the opponents the draw before recorded (effects.js ctx.drewWho), barred on their next turn (Game#mayAttackAt)
  if (k === 'cant_attack' && /^can'?t attack you or (?:permanents|planeswalkers) you control during their next turn\.?$/i.test(t) && e.condition && /^each opponent who does$/i.test(String(e.condition.text || '').trim())
    && /\b(?:each player|each opponent) may draw (?:a|one) card\. each opponent who does can'?t attack\b/i.test(at || '')) return { form: 'bar_next', who: 'drew', condRead: true };
  if (k === 'cant_attack' && /can'?t attack you/i.test(ot || t)) return { form: 'vow', maybe: true };   // only with a vow counter's condition (runtime)
  if (/^(you may |then |and )?goad (target|each|all|up to|that|it\b|them\b)/i.test(t)) return { form: 'goad' };
  if ((m = /^(players|your opponents|each opponent) can'?t cast ([a-z]+)(?: or ([a-z]+))? spells until the end of your next turn\.?$/i.exec(t))) return { form: 'cast_ban_next', types: [m[2], m[3]].filter(Boolean).map(lc), opps: !/^players/i.test(m[1]) };
  // e3e415 (North Star): "For one spell this turn, you may spend mana as though it were mana of any type to pay that spell's mana cost." (effects.js
  // restriction 'any_type_one': Game#anyTypeOne, the next spell this turn; its additional costs are still paid normally)
  if (/^for one spell this turn, you may spend mana as though it were mana of any type to pay that spell'?s mana cost\.?$/i.test(t)) return { form: 'any_type_one' };
  // c5c34c (False Dawn: "Until end of turn, you may spend white mana as though it were mana of any color."): that colour pays any coloured
  // symbol of this player's costs for the rest of the turn (effects.js restriction 'spend_any_eot', Game#spendAnyFor spendAnyEot)
  if ((m = /^you may spend (white|blue|black|red|green) mana as though it were mana of any colou?r\.?$/i.exec(t)) && e.duration === 'eot' && new RegExp('\\buntil end of turn, you may spend ' + m[1].toLowerCase() + ' mana as though it were mana of any colou?r\\b', 'i').test(at || '')) return { form: 'spend_any_eot', colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1].toLowerCase()] };
  if (extraLandN(t)) return { form: 'extra_land', n: extraLandN(t) };
  // e3 (Runesword): "If the creature deals damage to a creature this turn, the creature dealt damage can't be regenerated this turn. If
  // a creature dealt damage by the targeted creature would die this turn, exile that creature instead.": a mark on the target for the
  // turn (effects.js 'rune_mark'; Game#noteDamage: what it hurts can't be regenerated and is exiled if it would die this turn)
  if (/^if the creature deals damage to a creature this turn, the creature dealt damage can'?t be regenerated this turn\.?$/i.test(t.trim()) && /\bif a creature dealt damage by the targeted creature would die this turn, exile that creature instead\b/i.test(at || '')) return { form: 'rune_mark', condRead: true };
  if (NO_REGEN.test(t)) return { form: 'no_regen' };
  if (NO_REGEN_TURN.test(t)) return { form: 'no_regen_turn' };
  // T326 (Whippoorwill): "Damage that would be dealt to that creature this turn can't be prevented or dealt instead to another permanent
  // or player.": the creature the step before targeted (effects.js unprev_obj: game.js damageCreature, prevent.js, table.js preventsCombat)
  if (/^damage that would be dealt to that creature this turn can'?t be prevented or dealt instead to another permanent or player\.?$/i.test(t)) return { form: 'unprev_obj' };
  if (/^you may have it become no longer suspected\.?$/i.test(t)) return { form: 'unsuspect_may' };   // c5 (Deadly Complication): the creature the step before acted on; the controller may (effects.js)
  return null;
}
/** "Play N additional lands this turn": N, or 0. */
function extraLandN(text) { const m = /play (an?|one|two|three|\d+|up to (?:two|three)) additional lands? this turn/i.exec(String(text || '')); if (!m) return 0; const w = lc(m[1]).replace('up to ', ''); return NUM[w] || +w || 1; }
// P54e: a block requirement naming ONE attacker (509.1c): "Target creature blocks this creature this turn if able" (Torchling),
// "… blocks it this combat if able" in an attack trigger (Fighter Class, Impetuous Devils), "… blocks that Wolf" (Tolsimir),
// "you may have target creature block it this turn if able" (Grappling Hook, Giant Ambush Beetle), "Up to one other target
// creature blocks it this turn if able" after a spell's first target (Monstrous Step). rd.blockReq: whom it must block:
// 'self' (the source), 'evt' (the trigger's object), 'prev' (what the effect before it targeted). Table#blockReqs reads the mod.
const BLOCK_REQ = /^(?:you may have target (?:[a-z]+ )?creature (?:defending player controls )?|(?:up to one (?:other )?|another )?target (?:[a-z]+ )?creature (?:defending player controls |an opponent controls )?)?blocks? (this creature|~|it|that creature|that [a-z]+|[a-z][a-z ,'-]*?) (?:this turn|this combat) if able\.?$/;
// P54i: "Target creature blocks target creature this turn if able" (Hunt Down, Rimehorn Aurochs): two targets in one effect,
// the first must block the second (rd.blockReq 'tgt2'; OPS.restriction picks a blocker and an attacker).
const BLOCK_REQ2 = /^target creature blocks target creature this turn if able\.?$/;
function blockReqOf(e, a, at, t, def) {
  // c5c34c (Magnetic Web): "Whenever a creature with a magnet counter on it attacks, all creatures with magnet counters on them block that
  // creature this turn if able": each such creature of a player it attacks (effects.js block_req 'ctr_all': the trigger's attacker)
  if (/^whenever a creature with an? ([a-z]+) counter on it attacks, all creatures with \1 counters on them block that creature this turn if able\.?$/.test(lc(at).trim()))
    return { form: 'block_req', blockReq: 'ctr_all', ctr: /with an? ([a-z]+) counter on it/.exec(lc(at))[1], harm: false, subject: { anaphor: false, theirs: false, textTheirs: false, ftext: undefined } };
  // e3 (Crashing Boars): "Whenever this creature attacks, defending player chooses an untapped creature they control. That creature
  // blocks this creature this turn if able.": the defending player picks (not a target; effects.js def_pick); the choose is this one's
  if (/^that creature blocks this creature this turn if able\.?$/.test(lc(t).trim()) && /^whenever (?:this creature|~) attacks, defending player chooses an untapped creature they control\. that creature blocks this creature this turn if able\.?$/.test(lc(at).trim()))
    return { form: 'block_req', blockReq: 'def_pick', harm: true, subject: { anaphor: false, theirs: true, textTheirs: false, ftext: undefined } };
  // (T326 Tower Above: a granted trigger's copy with no words of its own, read in the trigger's text: its effect after the head)
  if (!e.text && t === at && /^when(?:ever)? [^,]+, /i.test(String(t).trim())) t = String(t).trim().replace(/^when(?:ever)? [^,]+, /i, '');
  const m = BLOCK_REQ.exec(lc(t).trim()), f = e.target && e.target.object;
  if (f && e.target.n_targets === 2 && BLOCK_REQ2.test(lc(t).trim())) return { form: 'block_req', blockReq: 'tgt2', harm: true, subject: { anaphor: false, theirs: false, textTheirs: false, ftext: null } };
  if (!m || !f || e.target.n_targets !== 1 || (f.text && !/^(artifact creature|defending player controls)(; blocks it)?$/.test(lc(f.text)))) return null;
  const w = m[1], trig = a && a.kind === 'triggered' || /^(when|whenever)\b/i.test(at.trim());
  let who = null;
  if (w === 'this creature' || w === '~' || (def && w === lc(def.name))) who = 'self';
  else if (/^(it|that [a-z]+)$/.test(w)) {
    const i = a && Array.isArray(a.effects) ? a.effects.indexOf(e) : -1, prev = i > 0 ? a.effects[i - 1] : null;
    if (prev && prev.target && prev.target.n_targets && !trig) who = 'prev';
    else if (trig && /^(when|whenever) (?:a|an|another|this|equipped|enchanted|~)(?!\w)[^,]*\b(attacks|enters)\b/i.test(at.trim())) who = 'evt';
  }
  if (!who) return null;
  if (who === 'prev') { const p = a.effects[a.effects.indexOf(e) - 1]; if (!e._pickOf) Object.defineProperty(e, '_pickOf', { value: p, enumerable: false }); }
  return { form: 'block_req', blockReq: who, harm: true, subject: { anaphor: false, theirs: f.controller === 'opp' || /defending player controls/.test(lc(f.text)), textTheirs: false, ftext: f.text ? f.text.replace(/; blocks it$/i, '') : undefined } };
}
/** An effect anywhere in ability `a` (sub / then / else lists too) that passes `fn`. */
function sibOf(a, fn) { const look = l => (l || []).some(x => x && (fn(x) || look(x.sub) || look([].concat(x.then || [])) || look([].concat(x.else || [])))); return !!a && look(a.effects); }
function onceOf(e, a, at, t, def) {
  const k = e.restriction_kind;
  // T155: "[Until end of turn,] target player can't cast ..., and that player can't activate abilities that aren't mana abilities
  // [this turn]" (Abeyance): a player's activation ban for the turn (Table actBans, Table#cantActivateWhy / zoneActBanWhy), on
  // the player the spell's target-player effect picked (effects.js act_ban)
  // T326: "Players can't search libraries this turn." (Shadow of Doubt): every player, this turn only (Table searchBans; effects.js
  // search_ban, the search_library step asks it as it asks a no_search lock)
  if (k === 'cant_search' && /(?:^|\n|\. )players can'?t search libraries this turn\.(?:\n|$| )/.test(lc(at) + ' ') && (e.duration === 'eot' || /\bthis turn\b/.test(lc(at)))) return { form: 'search_ban' };
  // T326: "Your opponents can't cast spells or activate planeswalkers' loyalty abilities this turn." (Revel in Silence): the cast ban
  // is its own effect; this one bans each opponent's loyalty abilities this turn (Table actBans loyalty, Table#cantActivateWhy)
  if (k === 'cant_activate' && /^your opponents can'?t cast spells or activate planeswalkers'? loyalty abilities this turn\.?$/.test(lc(at).trim())) return { form: 'act_ban', loyalty: true };
  // trip3 (Sen Triplets): "choose target opponent. This turn, that player can't cast spells or activate abilities …": that opponent's
  // every ability this turn, mana abilities too (Table actBans, Table#playerActBanWhy)
  if (k === 'cant_activate' && e.target && e.target.who === 'target_opponent' && /^at the beginning of your upkeep, choose target opponent\. this turn, that player can'?t cast spells or activate abilities and plays with their hand revealed\. you may play lands and cast spells from that player'?s hand this turn\.?$/.test(lc(at).trim())) return { form: 'act_ban', all: true };
  if (k === 'cant_activate' && e.target && e.target.who === 'target_player' && /\b(?:target|that) player can'?t activate abilities that aren'?t mana abilities\b/.test(lc(at))
    && (e.duration === 'eot' || /\buntil end of turn\b|\bthis turn\b/.test(lc(at))) && !/\buntil (?:your|their) next turn\b/.test(lc(at))) return { form: 'act_ban', nonmana: true };
  // P54f: a combat permission until end of turn (or for as long as the effect says): defender_ok / by_toughness on what it names.
  // T326 (Dynaheir, Invoker Adept): "You may activate abilities of other creatures you control as though those creatures had haste."
  // (Game#_hasteActs: a permission, not a restriction; "other": never this creature's own)
  if ((k === 'other' || !k) && /^you may activate abilities of (?:other )?creatures you control as though those creatures had haste\.?$/.test(lc(at).trim())) return { form: 'by', by: 'haste_abilities' };
  // e3 (Undergrowth): "this effect doesn't affect combat damage that would be dealt by red creatures" after "Prevent all combat damage
  // that would be dealt this turn. If this spell's additional cost was paid, …": the prevention's exception (read/prevent_damage.js notColourPaid)
  if (/^this effect doesn'?t affect combat damage that would be dealt by (?:white|blue|black|red|green) creatures\.?$/.test(lc(t).trim()) && /\bprevent all combat damage that would be dealt this turn\. if this spell'?s additional cost was paid, this effect doesn'?t affect\b/.test(lc(at))) return { form: 'by', by: 'prevent_damage' };
  // Backup's own line is the backup keyword's (read/keyword.js grants it), not a second grant.
  // (T326: "… can't be blocked this turn except by Vehicles or by creatures with haste" (Fast // Furious): blim:only, the same help)
  if ((k === 'other' || !k) && kwsFor(e, { text: at }) && kwsFor(e, { text: at }).every(x => /^blim:(?:max_n|only):/.test(x))) return { form: 'kw', harm: false };
  // P54j: "<target creature / this creature> can block an additional creature / any number of creatures this turn" (Act of
  // Heroism, Valor Made Real, Mounted Archers) and "assign its combat damage this turn as though it weren't blocked" (Gurzigost,
  // Predatory Focus) filed as other: the flag on what it names until the turn ends (Table#blockCap, Table#duel).
  if (!k || k === 'other') { const xk = kwsFor(e, { text: at }); if (xk && xk.length && xk.every(x => x === 'block_any' || x === 'as_unblocked' || /^extra_block:\d+$/.test(x))) return { form: 'kw', harm: false }; }
  // c5c34c (Opportunistic Dragon): "gain control of that permanent, it loses all abilities, and it can't attack or block": the
  // change_type before it ("it loses all abilities", read/change_type.js shape sp.kws) already gives that permanent cant_attack
  // and cant_block for as long as the source stays; this half restates it (played alone it would land on the source)
  if (k === 'cant_attack_or_block' && a && /\bgain control of that permanent, it loses all abilities, and it can'?t attack or block\b/.test(lc(at)) && (a.effects || []).some(x => x && x.op === 'change_type')) return { form: 'by', by: 'change_type' };
  if (k && permitKw(t)) return /^backup \d+$/i.test(at.trim()) ? { form: 'by', by: 'keyword:backup' } : { form: 'kw', harm: false };
  if (!k || k === 'other') return null;
  if (k === 'must_block' && /^you choose how those creatures block\.?$/.test(lc(t).trim()) && HORDE_BLOCK.test(lc(at).trim()) && e.target && e.target.object && e.target.object.all) return { form: 'kw', harm: true, chooser: 'turn' };
  if (k === 'must_block') { const br = blockReqOf(e, a, at, t, def); if (br) return br; }
  // P54e: a landwalk filed as a restriction (Mire Boa's "Swampwalk" under "as long as defending player controls a Swamp"):
  // the keyword's part reads it (read/keyword.js walksOf, Table#canBlock).
  { const w = /^([a-z]+walk)$/.exec(lc(at).trim()); if (k === 'cant_be_blocked' && w && def && def.keywords && [...def.keywords.keys()].some(x => lc(x) === w[1])) return { form: 'by', by: 'keyword:' + w[1] }; }
  // P54e: suspect (701.60) filed as grant_keyword(menace) + this cant_block: the grant's 'suspect' form marks the creature
  // suspected and Table#canBlock refuses it; this half restates it.
  if (k === 'cant_block' && a && require('./choose').oneOfTwo(a, def)) return { form: 'by', by: 'choose' };
  if ((k === 'cant_attack' || k === 'must_attack') && a && /^during that player'?s next turn, (?:the chosen creatures attack if able|other creatures can'?t attack)\.?$/i.test(String(e.text || '').trim()) && require('./choose').PLEDGE.test(lc(a.text || '').trim())) return { form: 'by', by: 'choose' };   // T326 (Oracle en-Vec: choose 'attack_pledge')
  if (k === 'cant_block' && a && /^only creatures in the chosen piles can block this turn\.?$/.test(lc(e.text || '').trim()) && require('./choose').PILE_BLOCK.test(lc(a.text || '').trim())) return { form: 'by', by: 'choose' };   // T326 (Stand or Fall: choose 'pile_block')
  if (k === 'cant_attack' && a && /^only creatures in the pile of their choice can attack this turn\.?$/.test(lc(e.text || '').trim()) && require('./choose').PILE_ATTACK.test(lc(a.text || '').trim())) return { form: 'by', by: 'choose' };   // T326 (Fight or Flight: choose 'pile_attack')   // T326 (Trial of Agony: choose 'one_of_two' does it)
  if (k === 'cant_block' && /\bsuspect\b/i.test(at) && (!lc(t).trim() || /^suspect\b/.test(lc(t).trim()) || /^the suspected creature$/.test(lc(e.target && e.target.object && e.target.object.text)) || lc(t) === lc(at)) && sibOf(a, x => x.op === 'grant_keyword' && x.keyword === 'menace' && /\bsuspect\b/i.test(x.text || ''))) return { form: 'by', by: 'grant_keyword:suspect' };
  const kws = kwsFor(e, { text: at });
  // P54c: "All creatures able to block target creature this turn do so" filed with the blockers as its object (Bloodscent):
  // the target is one creature (rd.lureOne: OPS.restriction aims at it).
  if (kws && kws.includes('lure_all') && e.target && e.target.object && e.target.object.all && /\bblock target creature\b/.test(lc(t + ' ' + at))) return { form: 'kw', harm: false, lureOne: 'target' };
  if (kws && kws.includes('lure_all') && e.target && e.target.object && e.target.object.all && /\bblock (?:this creature|~)(?!\w)/.test(lc(t + ' ' + at))) return { form: 'kw', harm: false, lureOne: 'self' };   // Mortipede
  // (T326, Nahiri, the Unforgiving: "up to one target creature attacks a player each combat if able": a hindrance the AI aims at an
  // opponent's creature, as a block requirement; the person may pick any creature)
  if (kws && kws.length === 1 && kws[0] === 'must_attack' && /\battacks a player each combat if able\b/.test(lc(t)) && e.target && e.target.object && !e.target.object.all && !e.target.object.controller) return { form: 'kw', harm: true };
  if (kws) return { form: 'kw', harm: !kws.some(k => /^lure_/.test(k)) && (kws.includes('cant_block') || kws.includes('cant_attack') || kws.includes('must_block') || kws.some(k => /^no_activate/.test(k))) };
  switch (k) {
    // T123: "can't untap more than <N> <kind>" is a cap the untap step reads from the printed rules (rdr.untapCaps), never a
    // freeze of everything the effect names; a wording the printed reader missed stays unread.
    case 'cant_untap': if (/\bcan untap only permanents of the chosen type this step\b/i.test(t + ' ' + at) && def && (rdr(def).untapCaps || []).some(c => c.choose)) return { form: 'by', by: 'untapCaps' };   // e2 (Storage Matrix)
    case 'cant_untap': if (/\buntap more than\b/i.test(t + ' ' + at)) return (def && (rdr(def).untapCaps || []).length) || (def && untapCapsOf(at) && lc(def.text).includes('you get an emblem with "' + lc(at).trim())) ? { form: 'by', by: 'untapCaps' } : null;   // (T326: an emblem's, Dovin Baan: read/grant_ability.js how 'untap')
      return {
      form: 'untap',
      // "Tap target creature. It doesn't untap during its controller's next untap step": the tap already froze it.
      tapFreeze: /\btap\b/i.test(at) && /(doesn'?t|don'?t) untap/i.test(at) && !/^(this|~)(?!\w)/i.test(t.trim()),
      self: /^(this|~)(?!\w)/i.test(t.trim()),
      // "during their controller's next untap step" is one untap step, not a lock
      // T291: "during its controller's next two untap steps" (Telekinesis) is that many untap steps, not a lock (rd.steps; Game#untapStep)
      lasting: (e.duration === 'permanent' || e.duration === 'while_condition' || /for as long as/i.test(t)) && !/\bnext (?:(?:two|three|four|five) )?untap steps?\b/i.test(t),
      steps: (m => (m ? NUM[m[1].toLowerCase()] : undefined))(/\bnext (two|three|four|five) untap steps\b/i.exec(t)),
    };
    // P54d: "Target player can't play lands this turn." (Turf Wound, Solfatara, Pardic Miner): Table landBans, Game#landBanWhy
    // T326 (Moonhold): "Target player can't play lands this turn if {R} was spent to cast this spell and can't cast creature spells this
    // turn if {W} was spent …": this half the lands (its condition the data's own, read/branch.js colour_spent); the cast half cant_cast's
    case 'cant_play_lands': if (/^lands with the chosen name$/.test(lc(e.target && e.target.object && e.target.object.text || '').trim()) && /\bchoose a card name\. until your next turn, spells with the chosen name can'?t be cast and lands with the chosen name can'?t be played\b/.test(lc(at))) return { form: 'by', by: 'cast_ban' };   // c5c34c (Conjurer's Ban): the cast ban's withLands
      if (/^target player can'?t play lands this turn if \{[wubrg]\} was spent to cast this spell and can'?t cast [a-z]+ spells this turn if \{[wubrg]\} was spent to cast this spell\.?(?: \(do both if \{[wubrg]\}\{[wubrg]\} was spent\.?\))?$/i.test(String(t).trim()) && e.target && e.target.who === 'target_player' && e.condition) return { form: 'land_ban' };
      return /^(?:target player |that player )?can'?t play lands this turn\.?$/i.test(t.split(/\n| \/ /)[0].replace(/^[^."]*?:\s*/, '').trim()) && (!e.target || ['target_player', 'target_opponent'].includes(e.target.who)) ? { form: 'land_ban' } : null;
    // T215: "You can cast only one more spell this turn" (Irencrag Feat): a cap on the caster's casts for the rest of the turn
    case 'max_one_spell': { if (/^you can'?t cast more than one spell this way each turn\.?$/.test(lc(t || '').trim()) && /\byou may cast spells from among cards exiled with (?:this [a-z]+|~)\./i.test(String(at || ''))) return { form: 'by', by: 'play_from_zone' };   // T326 batch 12 (Hedonist's Trove: read/play_from_zone.js oncePerTurn)
      const m = /^you can cast only (one|two|three) more spells? this turn\.?$/.exec(lc(t || '').trim()); return m && (!e.target || !e.target.who || e.target.who === 'you') ? { form: 'cast_cap', more: NUM[m[1]] } : null; }
    case 'cant_be_countered': return { form: 'uncounterable', thatSpell: /\b(it|that spell|the spell)\b/i.test(t) };
    case 'cant_cast': {
      // T326: "Players dealt damage this way can't cast noncreature spells this turn." (Aurelia's Fury): the players this ability's
      // damage hit (effects.js ctx.dealtTo), noncreature spells only; the data files both in the object's words
      const ot = lc(e.target && e.target.object && e.target.object.text || '').trim();
      const dw = /^(non[a-z]+) spells; players dealt damage this way$/.exec(ot);
      if (dw && /\bplayers dealt damage this way can'?t cast (non[a-z]+) spells this turn\b/.test(lc(at))) return { form: 'cast_ban', dealtWay: true, types: [dw[1]] };
      // T326 (lock holes: Ranger-Captain of Eos, Avatar's Wrath, Xantid Swarm, Reflector Mage, Hope of Ghirapur): the object's
      // words are part of the ban; only the shapes effects.js restrictOnce 'cast_ban' holds are read (a permanent's static is read
      // by its class instead: the unread is dropped for it below)
      const kinds = /^(?:non)?(?:creature|artifact|enchantment|instant|sorcery|planeswalker|land)(?: (?:or|and) (?:non)?(?:creature|artifact|enchantment|instant|sorcery|planeswalker))*(?: spells?)?$/;
      const known = !ot || kinds.test(ot.split(';')[0].trim()) || /^defending player$/.test(ot) || /^(?:spells )?from anywhere other than their hands?$/.test(ot)
        || (/^with the same name as that creature$/.test(ot) && e.target && e.target.who === 'owner') || /^additional spells$/.test(ot) || (/^with the chosen name$/.test(ot) && /\bchoose a card name\b/.test(lc(at)))   // (e3e415 Comply: the name the spell chose, effects.js ban.name)
        || (/^with the same mana value as that spell$/.test(ot) && /^whenever you cast a spell, your opponents can'?t cast spells with the same mana value as that spell until your next turn\.?$/.test(lc(at).trim()));   // T326 (Living Breakthrough)
      // T326 (Azor, the Lawbringer): "each opponent can't cast instant or sorcery spells during that player's next turn": each
      // opponent, for their own next turn only (effects.js ban.nextOf, Table#_beginTurn); the data's condition is those words
      if (known && e.target && e.target.who === 'each_opponent' && e.condition && /^during (?:that player'?s|their) next turn\.?$/i.test(String(e.condition.text || '').trim()) && /\bduring (?:that player'?s|their) next turn\b/.test(lc(at)))
        return { form: 'cast_ban', theirNext: true, condRead: true };
      // T326 (Memory Vessel): "… and they can't play cards from their hand" until your next turn: every player, spells and lands
      // from hand (effects.js ban.hand; Table cast check, Game#handPlayBanWhy)
      if (/^can'?t play cards from their hand$/.test(ot) && e.target && e.target.who === 'each_player' && e.duration === 'until_your_next_turn' && /\beach player exiles the top seven cards of their library\. until your next turn, players may play cards they exiled this way, and they can'?t play cards from their hand\b/.test(lc(at))) return { form: 'cast_ban', hand: true };
      // c5c34c (Conjurer's Ban): "Choose a card name. Until your next turn, spells with the chosen name can't be cast and lands with the
      // chosen name can't be played.": every player, that name, spells and lands (effects.js ban.name + ban.lands; Game#landBanWhy)
      if (/^spells with the chosen name$/.test(ot) && e.duration === 'until_your_next_turn' && /\bchoose a card name\. until your next turn, spells with the chosen name can'?t be cast and lands with the chosen name can'?t be played\b/.test(lc(at))) return { form: 'cast_ban', withLands: true };
      // c5c34c (Academic Probation): "Choose a nonland card name. Opponents can't cast spells with the chosen name until your next turn."
      // in a spell's mode: the name chosen as it resolves (effects.js cast_ban chosenNow)
      if (/^with the chosen name$/.test(ot) && e.target && e.target.who === 'each_opponent' && e.duration === 'until_your_next_turn' && /\bchoose a nonland card name\. opponents can'?t cast spells with the chosen name until your next turn\b/.test(lc(at))) return { form: 'cast_ban', chosenNow: true };
      return known ? { form: 'cast_ban' } : { form: 'cast_ban', unread: 'cast ban: ' + ot.slice(0, 80) };
    }
    case 'mana_persists': return { form: 'mana_persists', colors: ((at.match(/\{[WUBRG]\}/g) || []).map(x => x[1])) };
    case 'spend_only': return { form: 'spend_only' };
    case 'loses_abilities': { const l = loseKws(t, LOSE_RE); return l ? { form: 'lose_kw', loseKw: l } : { form: 'lose_kw', unread: t }; }
    // "Your opponents can't gain life this turn" (Roiling Vortex), "Target player can't gain life this turn"
    // T18: "that player / they can't gain life for the rest of the game" (Stigma Lasher: the event's player; Screaming Nemesis: the
    // player its damage was dealt to, ctx.dealtTo): Table lifeBans with turn 'game' (Game#noGain)
    case 'cant_gain_life': if (/^(?:that player|they) can'?t gain life for the rest of the game\.?$/i.test(t.trim())) return { form: 'life_ban', game: true, that: true };
      // c5 (Flames of the Blood Hand): "If that player or that planeswalker's controller would gain life this turn, that player gains no life instead": the player the damage was dealt to (or the planeswalker's controller), this turn
      if ((!lc(t).trim() || t === at) && /\bif that player or that planeswalker'?s controller would gain life this turn, that player gains no life instead\.?$/.test(lc(at).trim()) && e.duration === 'eot') return { form: 'life_ban', that: true };
      return (/\bcan'?t gain life\b/i.test(t || at) || (!(t || at).trim() && e.duration === 'eot')) && (!e.duration || e.duration === 'eot' || /this turn/i.test(t || at)) ? { form: 'life_ban' } : null;
    // "You can't lose life this turn" (Courageous Resolve), "Players can't lose life this turn" (Everybody Lives!): Table lossBans
    // with no words in hand (a spell's ability read without its text) the data's kind and duration say it
    // T215: "As long as <condition>, damage doesn't cause you to lose life" (Archon of Coronation): Game#dmgNoLoss, the
    // condition read by read/branch.js; the damage is still dealt (120.3a: only the life loss it causes is gone)
    case 'cant_lose_life': { const m = /^as long as (.+?), damage doesn'?t cause you to lose life\.?$/.exec(lc(at).replace(/\s*\([^)]*\)\s*$/, '').trim()); if (m) { const c = condOf(m[1], true); return c && c.branch ? { form: 'dmg_no_loss', when: c.branch } : null; } }
      return (/\bcan'?t lose life\b/i.test(t || at) || (!(t || at).trim() && e.duration === 'eot')) && (!e.duration || e.duration === 'eot' || /this turn/i.test(t || at)) ? { form: 'loss_ban' } : null;
    default: return null;
  }
}

const NO_WIN = /^(you|your opponents|players) can'?t win the game(?: this turn)?\.?$/, NO_WHO = { you: 'you', 'your opponents': 'opps', players: 'all' };
function bindsOf(e, a) {
  const who = e.target && e.target.who, f = e.target && e.target.object, t = lc(e.text || (a && a.text));
  if (/^enchanted player\b/.test(lc(a && a.text).trim())) return 'enchanted_player';
  if (f && (f.or_self || /^(this|~)(?!\w)/.test(lc(f.text)))) return 'self';
  if (f) return 'object';
  if (who === 'you') return 'you';
  if (who === 'each_opponent' || /\b(your opponents|each opponent)\b/.test(t)) return 'opponents';
  if (who === 'each_player' || /\b(players|each player)\b/.test(t)) return 'each';
  if (who === 'target_player' || who === 'target_opponent') return who;
  return 'object';
}
function durOf(e, a) {
  const t = lc(e.text) + ' ' + lc(a && a.text);
  if (/\bfor the rest of the game\b/.test(t)) return 'game';
  if (/\bnext untap step/.test(t)) return 'next_untap';
  if (e.duration === 'until_your_next_turn' || /until your next turn/.test(t)) return 'next_turn';
  if (/\bthis combat\b|that combat/.test(t)) return 'combat';
  if (e.duration === 'eot' || /\bthis turn\b|until end of turn/.test(t)) return 'eot';
  if (e.duration === 'while_condition' || e.duration === 'permanent') return 'static';
  return 'once';
}
function subjectOf(e) {
  const f = (e.target && e.target.object) || null, ft = (f && f.text) || '', text = (e.text || '') + ' ' + ft;
  return {
    anaphor: (/\b(it|that creature|those creatures|that permanent|that token|those tokens)\b/i.test(text) && !/\btarget\b/i.test(e.text || '')) || /^its activated abilities\b/i.test(ft.trim()),   // (house lock, Koma: "Tap target permanent. Its activated abilities can't be activated this turn": the tapped one)
    theirs: /\b(you don'?t control|your opponents control|an opponent controls|defending player controls)\b/i.test(ft),
    textTheirs: /\b(you don'?t control|your opponents control|an opponent controls)\b/i.test(ft),
    // P54d: the object's words with the restriction itself filed on them ("That permanent loses indestructible": Rebel Salvo)
    ftext: e.restriction_kind === 'loses_abilities' && new RegExp(' loses? ' + LOSE_KW).test(ft) ? ft.replace(new RegExp(' loses? ' + LOSE_KW + '.*$', 'i'), '') : undefined,
  };
}

/**
 * Read one restriction effect. `a` its ability (its words: a.text), `where` 'static' | 'triggered' | 'activated' | 'spell' |
 * 'replacement' | 'mana'. Returns e.rd.
 */
const AA_SENT = /[;.]?\s*any player may activate(?: this ability(?: but only during their draw step)?)?\.?\s*$/i;
const POISON_ONE = /^if you would get one or more poison counters, instead you get one poison counter and you can'?t get additional poison counters this turn\.?$/;
/** c5c34c (Melira, the Living Cure): the permanent's replacement caps its controller's poison (Game: you.poison's setter). */
function poisonOne(def) { return !!def && (def.abilities || []).some(x => x && x.kind === 'replacement' && POISON_ONE.test(lc(x.text).trim())); }
const MAGNET_ALL = /^if a creature with an? ([a-z]+) counter on it attacks, all creatures with \1 counters on them attack if able\.?$/;
const RIVER = /^whenever one or more creatures you control attack, each defending player divides all creatures without flying they control into a \"left\" pile and a \"right\" pile\. then, for each attacking creature you control, choose \"left\" or \"right\.?\"\.? that creature can'?t be blocked this combat except by creatures with flying and creatures in a pile with the chosen label\.?$/i;   // e3e415 (Raging River)
const STACK_ACT = /^discard a land card: put two charge counters on (?:~|[a-z0-9' ,-]+?)\. you may choose a new target for it\. any player may activate this ability but only if (?:~|[a-z0-9' ,-]+?) is on the stack\.?$/i;   // e3e415 (Lightning Storm)
function read(e, a, def, where) {
  if (!e || e.op !== 'restriction') return null;
  let at = String((a && a.text) || ''), key = (e.text || '') + '|' + at + '|' + (e.restriction_kind || '') + '|' + (where || '');
  if (e.rd && e.rd.key === key) return e.rd;
  // e3e415 (Raging River): "That creature can't be blocked this combat except by creatures with flying and creatures in a pile with the
  // chosen label.": the river choice's (effects.js choose 'river', table.js canBlock obj.river)
  if (RIVER.test(lc(at).trim()) && /^(?:that creature )?can'?t be blocked this combat except by creatures with flying and creatures in a pile with the chosen label\.?$/i.test(String(e.text || '').trim())) return (e.rd = { key, k: 'other', form: 'by', by: 'river', kws: null, st: { kind: 'read_elsewhere' }, binds: 'object', dur: 'once', subject: { anaphor: false, theirs: false, textTheirs: false } });
  // e3e415 (Lightning Storm): "Any player may activate this ability but only if ~ is on the stack.": the ability is offered only then, to
  // every player (Table#run, effects.js stackActs)
  if (/^any player may activate this ability but only if (?:~|[a-z0-9' ,-]+?) is on the stack\.?$/i.test(String(e.text || '').trim()) && STACK_ACT.test(lc(at).trim())) return (e.rd = { key, k: 'other', form: 'by', by: 'stack_act', kws: null, st: { kind: 'read_elsewhere' }, binds: 'you', dur: 'static', subject: { anaphor: false, theirs: false, textTheirs: false } });
  if (require('./draft').isRule(a)) { e.rd = { key, k: 'other', form: 'by', by: 'draft', kws: null, st: null, binds: 'you', dur: 'once', subject: { anaphor: false, theirs: false, textTheirs: false } }; return e.rd; }   // e3e415 (Archdemon of Paliano, Agent of Acquisitions): a draft paragraph (read/draft.js)
  // c5c34c (Magnetic Web): "If a creature with a magnet counter on it attacks, all creatures with magnet counters on them attack if able.":
  // a requirement only when one of them attacks (Game#forceGoaded magnetAll), not a standing must-attack
  if (e.restriction_kind === 'must_attack' && MAGNET_ALL.test(lc(at).trim())) return (e.rd = { key, k: 'must_attack', form: 'by', by: 'attack_rule', kws: null, st: { kind: 'read_elsewhere' }, binds: 'object', dur: 'static', subject: { anaphor: false, theirs: false, textTheirs: false } });
  // c5c34c (Balduvian Warlord, False Orders): "Remove target blocking creature [creature defending player controls] from combat. Creatures it
  // was blocking that hadn't become blocked by another creature [had become blocked by only that creature] this combat become unblocked,
  // then it blocks [You may have it block] an attacking creature of your choice.": the first effect does all of it (effects.js restriction
  // 'reblock'), the others are its words
  { const lat = lc(at).trim();
    if (/^(?:\{t\}: )?remove target (?:blocking creature|creature defending player controls) from combat\. creatures it was blocking that (?:hadn'?t become blocked by another creature|had become blocked by only that creature) this combat become unblocked(?:, then it blocks|\. you may have it block) an attacking creature of your choice\.(?: activate only during the declare blockers step\.?)?$/.test(lat)) {
      const first = /^remove target\b/i.test(String(e.text || '').trim()) && !!(e.target && e.target.n_targets === 1);
      return (e.rd = { key, k: e.restriction_kind || 'other', form: first ? 'reblock' : 'by', by: 'reblock', may: /you may have it block/.test(lat), theirs: /defending player controls/.test(lat), kws: null, st: null, binds: 'object', dur: 'once', subject: { anaphor: false, theirs: false, textTheirs: false } });
    } }
  // T158: "Any player may activate this ability" is who may activate it (read/any_activate.js, Game#activatable), not part of
  // what the ability does: the sentence is read without it.
  if (AA_SENT.test(e.text || '') || AA_SENT.test(at)) { e = Object.assign({}, e, { text: String(e.text || '').replace(AA_SENT, '').trim() }); at = at.replace(AA_SENT, '').trim(); }
  // T326 (Tahngarth, First Mate): "<it> is attacking that player or planeswalker" after the lend: the control change's (effects.js gain_control 'lend_attack')
  { const m = /\bhave that opponent gain control of ([^.]+?) until end of combat\. if you do, choose a player or planeswalker that opponent is attacking\. \1 is attacking that player or planeswalker\b/.exec(lc(at)); if (m && new RegExp('^(?:' + m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '|~) is attacking that player or planeswalker\\.?$').test(lc(e.text || '').trim().replace(lc((def && def.name) || '') || /$^/, '~'))) return { key, form: 'by', by: 'gain_control' }; }
  // T326 (Sulu, Heroic Helmsman): "~ stations Spacecraft and crews Vehicles as though his power were tripled": Game#crewPower and
  // station's "its power" (filter.js) read it (tripleCrew)
  if (tripleCrew(def) && /^(?:[a-z][a-z' ,.-]*? )?stations spacecraft and crews vehicles as though (?:his|her|its|their) power were tripled\.?$/i.test(String(e.text || '').trim())) return (e.rd = { key, k: e.restriction_kind || 'other', form: 'by', by: 'crew_triple', kws: null, st: null });
  // c5 (Writ of Passage): a forecast ability's effect the data filed with the keyword's timing as its words ("Activate only during your
  // upkeep and only from hand"; read/activated.js forecast holds that rule): read as the ability's own sentence
  if (/^activate only during your upkeep and only from hand\.?$/i.test(String(e.text || '').trim()) && /^forecast\s*[\u2014-]/i.test(at.trim()) && (!a.effects || a.effects.filter(x => x && x.op === 'restriction').length === 1)) e = Object.assign({}, e, { text: at.replace(/^forecast\s*[\u2014-]\s*[^:]*:\s*/i, '').trim() });
  // t326 (Jace, Multiverse Architect): "At the beginning of combat on each opponent's turn, they may pay {2}. If they don't, creatures they
  // control can't attack Jaces you control this turn.": the tax is the condition's (effects.js runList oppTax); unpaid, that player's
  // creatures can't attack your planeswalkers of that subtype this turn (effects.js restriction 'no_attack_sub', Game#mayAttackAt pwBar)
  { const ot = String((e.target && e.target.object && e.target.object.text) || '').trim().toLowerCase(), sm = /^creatures they control can'?t attack ([a-z]+)s you control$/.exec(ot);
    if (sm && a && a.kind === 'triggered' && /^at the beginning of combat on each opponent'?s turn, they may pay \{\d+\}\. if they don'?t, creatures they control can'?t attack [a-z]+s you control this turn\.?$/i.test(String(a.text || '').trim())) return (e.rd = { key, k: e.restriction_kind || 'cant_attack', form: 'no_attack_sub', sub: sm[1], binds: 'player', dur: 'eot' }); }
  // t326 (Sanctum Lurker): "Planeswalkers you control aren't put into their owners' graveyards for having 0 loyalty.": the 704.5i
  // state-based action passes over your planeswalkers while it is on the battlefield (Game#sba pwZeroOk)
  if (/^planeswalkers you control aren'?t put into their owners'? graveyards for having 0 loyalty\.?$/i.test(String((a && a.text) || '').trim()) && a && (!a.kind || a.kind === 'static')) return (e.rd = { key, k: e.restriction_kind || 'other', form: 'pw_zero_ok', binds: 'all', dur: 'static' });
  // T326 (Disciple of Caelus Nin): "Permanents can't phase in.": no phased-out permanent phases in while it is on the battlefield (Game#phaseIn)
  if (/^permanents can'?t phase in\.?$/i.test(String(e.text || '').trim()) && a && (!a.kind || a.kind === 'static')) return (e.rd = { key, k: e.restriction_kind || 'other', form: 'no_phase_in', binds: 'all', dur: 'static' });
  // T326 (Lineprancers): "… blocks target creature you control with a power and toughness sticker on it …": no sticker sheet, no
  // creature with a sticker, no legal target (Game#activatable never activates it; effects.js 'sticker_target' does nothing)
  if (/\btarget [a-z ]*creatures? you control with an? (?:[a-z ]+ )?sticker on it\b/i.test(String(e.text || '') + ' ' + at)) return (e.rd = { key, k: e.restriction_kind || 'other', form: 'sticker_target' });
  // T326 (Chaos Moon): "until end of turn, … if a player taps a Mountain for mana, that Mountain produces colorless mana instead of any
  // other type": this turn, that land type's mana is replaced for every player (effects.js 'land_mana_turn': Game#sources land_mana, sub)
  { const lm = /^if a player taps an? (plains|island|swamp|mountain|forest) for mana, that \1 produces colorless mana instead of any other type\.?$/i.exec(String(e.text || '').trim());
    if (lm && /\buntil end of turn, [^.]*\bif a player taps an? /i.test(at)) return (e.rd = { key, k: e.restriction_kind || 'other', form: 'land_mana_turn', sub: lm[1].toLowerCase(), unit: 'C' }); }
  const ot = (e.target && e.target.object && e.target.object.text) || '';
  const rd = { key, k: e.restriction_kind || 'other', binds: bindsOf(e, a), dur: durOf(e, a), kws: kwsFor(e, a), st: null, form: null, subject: subjectOf(e) };
  // c5 (Norritt): "Activate only before attackers are declared." filed as an effect of its own ability: that ability's timing
  // (read/activated.js rd.t.beforeAttackers, Game#activatable), nothing for the effect to do
  if (a && a.kind === 'activated' && /^activate only before attackers are declared\.?$/i.test(String(e.text || '').trim()) && /\bactivate only before attackers are declared\.?$/i.test(at.trim())) {
    const ar = (() => { try { return require('./activated').read(a, def); } catch (_) { return null; } })();
    if (ar && !ar.unread && ar.t && ar.t.beforeAttackers) { rd.form = 'by'; rd.by = 'activated'; return (e.rd = rd); }
  }
  // T326 (Spatial Binding): "Until your next upkeep, target permanent can't phase out.": a mark on the target (Game#phaseOut refuses
  // it until this controller's next upkeep; effects.js restriction 'no_phase_out')
  if (/^until your next upkeep, target permanent can'?t phase out\.?$/i.test(String(e.text || at).trim()) || /^pay \d+ life: until your next upkeep, target permanent can'?t phase out\.?$/i.test(at.trim())) { rd.form = 'no_phase_out'; rd.binds = 'object'; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // t326 (Ertai's Familiar: "{U}: Until your next upkeep, this creature can't phase out."): the same mark on the source itself (rd.selfMark)
  if (/^(?:\{[^}]+\})+: until your next upkeep, this creature can'?t phase out\.?$/i.test(at.trim()) && /^until your next upkeep, this creature can'?t phase out\.?$/i.test(String(e.text || '').trim())) { rd.form = 'no_phase_out'; rd.binds = 'self'; rd.selfMark = true; Object.defineProperty(e, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // "This creature enters tapped" as a replacement (not "creatures your opponents control enter tapped"): Game#_entersTapped.
  rd.etSelf = /enters? (the battlefield )?tapped/.test(lc(at)) && !/\b(opponents?|players?) control enter/.test(lc(at)) && !othersEnterTapped(at);
  rd.freezeNext = e.restriction_kind === 'cant_untap' && !e.condition && untapsNot(at);
  rd.st = staticOf(e, a);
  // T326 (Jared Carthalion, True Heir): "You can't become the monarch this turn." (effects.js: Game#becomeMonarch refuses until the turn ends)
  if (/^you can'?t become the monarch this turn\.?$/.test(lc(e.text).trim())) { rd.form = 'no_monarch_turn'; return (e.rd = rd); }
  // c5c34c (Melira, the Living Cure): "If you would get one or more poison counters, instead you get one poison counter and you can't get
  // additional poison counters this turn": the replacement's own rider (Game: you.poison's setter, POISON_ONE)
  if (/^you can'?t get additional poison counters this turn\.?$/.test(lc(e.text).trim()) && POISON_ONE.test(lc(at).trim())) { rd.form = 'poison_one'; return (e.rd = rd); }
  // T326 (Kang the Conqueror): "Take an extra turn after this one. During that turn, power-up abilities can't be activated.": that
  // extra turn's ban (effects.js powerup_ban_extra; Table#seatTurn sets it as the turn begins, Game#activatable)
  if (/^during that turn, power-up abilities can'?t be activated\.?$/.test(lc(e.text).trim()) && a && (a.effects || []).some(x => x && x.op === 'extra_turn')) { rd.form = 'powerup_ban_extra'; return (e.rd = rd); }
  // c5 (Space Beleren +1, space sculptor): "Creatures in each sector can be blocked this turn only by creatures in the same
  // sector": Table#canBlock with Game#sectorOf, for this turn (effects.js restriction sector_block)
  if (/^creatures in each sector can be blocked this turn only by creatures in the same sector\.?$/.test(lc(at).replace(/^[+\u2212-]?\d+:\s*/, '').trim())) { rd.form = 'sector_block'; return (e.rd = rd); }
  // T326 (Mizzium Meddler): "you may change a target of target spell or ability to this creature" (115.7: one target of that item
  // moves to this creature, if it could take it): effects.js restriction retargetSelf
  if (/^you may change a target of target spell or ability to (?:this creature|~)\.?$/.test(lc(e.text).trim())) { rd.form = 'retarget_self'; return (e.rd = rd); }
  // T326 (Portal Manipulator): "choose target player and any number of target attacking creatures their opponents control. Those
  // creatures are now attacking that player." (506.4: reselected, not declared again): effects.js restriction nowAttacking
  if (/^those creatures are now attacking that player\.?$/.test(lc(e.text).trim()) && /\bchoose target player and any number of target attacking creatures their opponents control\. those creatures are now attacking that player\b/.test(lc(at))) { rd.form = 'now_attacking'; return (e.rd = rd); }
  // T326 (Chaos Dragon): "each player rolls a d20. If one or more opponents had the highest result, this creature can't attack those
  // players or planeswalkers they control this combat.": the roll's own ban (effects.js roll_die 'each': obj.attackBan, Game#mayAttackAt)
  if (/^this creature can'?t attack those players or planeswalkers they control this combat\.?$/.test(lc(e.text).trim()) && a && Array.isArray(a.effects) && a.effects.some((x, i) => x && x.op === 'roll_die' && a.effects[i + 1] === e) && /\beach player rolls an? d\d+\. if one or more opponents had the highest result\b/.test(lc(at))) { rd.form = 'by'; rd.by = 'roll_die'; return (e.rd = rd); }
  // T326 (Immortal Obligation): the returned creature's "can't attack you or a permanent you control, and can't block creatures you
  // control" while its duty counter stays: read with the goad of the same sentence (read/goad.js duty: o.duty, Game#lockAttackWhy,
  // Table#noBlockYours)
  if ((e.restriction_kind === 'cant_attack' || e.restriction_kind === 'cant_block') && /\bfor as long as that creature has an? [a-z]+ counter on it, it is goaded, can'?t attack you or a permanent you control, and can'?t block creatures you control\.?$/.test(lc(at).trim()) && a && (a.effects || []).some(x => x && x.op === 'goad')) { rd.form = 'by'; rd.by = 'goad'; return (e.rd = rd); }
  // trip3 (Zilortha, Strength Incarnate): "Lethal damage dealt to creatures you control is determined by their power rather than their
  // toughness." (a static: Game#sba 704.5g reads it, Game#lethalByPower: damage marked, at least the creature's power)
  if (/^lethal damage dealt to creatures you control is determined by their power rather than their toughness\.?$/.test(lc(at).trim()) && a && a.kind === 'static') { rd.form = 'lethal_by_power'; return (e.rd = rd); }
  // trip3 (Invasion Plans): "The attacking player chooses how each creature blocks each combat." (a static: Table#declareBlocks,
  // Table#attackerBlocks: every attacking player declares the defenders' blocks)
  if (/^the attacking player chooses how each creature blocks each combat\.?$/.test(lc(at).trim()) && a && a.kind === 'static') { rd.form = 'attacker_blocks'; return (e.rd = rd); }
  // T326 (Aeon Engine): "Reverse the game's turn order." (the table's direction: Table#dir, read by Table#play, nextLiving, orderFrom)
  if (/^reverse the game'?s turn order\.?$/.test(lc(e.text).trim())) { rd.form = 'reverse_turns'; return (e.rd = rd); }
  // T326 (Divine Intervention): "the game is a draw" (104.4a: effects.js Table#drawGame)
  if (/^the game is a draw\.?$/.test(lc(e.text).trim())) { rd.form = 'draw_game'; return (e.rd = rd); }
  // P54b: "Tap target permanent. Its activated abilities can't be activated" / "detain target creature" (two effects, one
  // target): the ban falls on what the earlier effect targeted, not a second choice (rd.pickOf: that effect).
  // (T326: "It can't be blocked this turn except by …" after "Target creature gains haste" (Fast // Furious): the same, a blocker filter)
  if (rd.kws && (rd.kws.some(k => /^no_activate/.test(k)) || (rd.kws.length && rd.kws.every(k => /^blim:only:/.test(k)) && rd.subject && rd.subject.anaphor && !(e.target && e.target.n_targets))) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), one = (lc(at).match(/\btargets?\b/g) || []).length === 1;
    for (let j = i - 1; j >= 0 && i > 0; j--) { const p = a.effects[j]; if (p && p.target && p.target.n_targets && (one || !e.target.n_targets)) { Object.defineProperty(rd, 'pickOf', { value: p, enumerable: false }); if (!e._pickOf) Object.defineProperty(e, '_pickOf', { value: p, enumerable: false }); break; } }
  }
  // t326 (Boros Battleshaper): "up to one target creature attacks or blocks this combat if able": the data's "or blocks" effect names "the same
  // target as the attack requirement": the creature the effect before it targeted (rd.pickOf), never a second choice
  if (rd.kws && /^the same target as the attack requirement$/.test(lc(ot).trim()) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), p = i > 0 ? a.effects[i - 1] : null;
    if (p && p.op === 'restriction' && p.restriction_kind === 'must_attack' && p.target && p.target.n_targets) { Object.defineProperty(rd, 'pickOf', { value: p, enumerable: false }); if (!e._pickOf) Object.defineProperty(e, '_pickOf', { value: p, enumerable: false }); }
  }
  // T100: "Each creature dealt damage this way attacks this turn if able" (Aggravate): the creatures the damage before it in the
  // same ability really damaged (effects.js dealOne ctx.dealtTo), not a filter (rd.dealtWay; effects.js restrictOnce)
  if (/^(?:each|a|the) creatures? dealt damage this way$/.test(lc(ot).trim()) && a && Array.isArray(a.effects) && a.effects.slice(0, Math.max(0, a.effects.indexOf(e))).some(p => p && p.op === 'damage')) rd.dealtWay = true;
  // e2 (Trickbind): "Counter target activated or triggered ability. If a permanent's ability is countered this way, activated
  // abilities of that permanent can't be activated this turn.": the ban falls on the countered ability's source, a permanent on
  // the battlefield (effects.js counterItem ctx.counteredAb; restrictOnce rd.counteredWay), never a target; none when the
  // ability came from a card elsewhere
  // (T326 Interdict: "Counter target activated ability from an artifact, creature, enchantment, or land. That permanent's activated abilities
  // can't be activated this turn.": the same permanent)
  if (rd.k === 'cant_activate' && !rd.form && /\bcounter target activated ability from an? [a-z, ]+\. that permanent'?s activated abilities can'?t be activated this turn\b/.test(lc(at)) && sibOf(a, x => x.op === 'counter_spell')) { rd.form = 'kw'; rd.kws = ['no_activate']; rd.harm = true; rd.counteredWay = true; return (e.rd = rd); }
  if (rd.k === 'cant_activate' && !rd.form && /\bif a permanent'?s ability is countered this way, activated abilities of that permanent can'?t be activated this turn\b/.test(lc(at)) && sibOf(a, x => x.op === 'counter_spell')) { rd.form = 'kw'; rd.kws = ['no_activate']; rd.harm = true; rd.counteredWay = true; return (e.rd = rd); }
  // P22b: "Damage can't be prevented this turn" (Skullcrack, Flaring Pain; 615.12): the prevention part's reading (prevent.js
  // unprevForTurn); "The damage can't be prevented" is the damage effect's own (read/damage.js noPrevent)
  // T24: "If X is 5 or more, this spell can't be countered and the damage can't be prevented" (Banefire): the damage effect's
  // (read/damage.js noPreventX, asked with the X paid)
  // T24: "If it would leave the battlefield, exile it instead of putting it anywhere else" beside a return to the battlefield (Whip
  // of Erebos): the return's replacement (read/reanimate.js rd.leaveExile, Game#move as unearth's)
  // c5c34c (Shaman's Trance): the ban on the other players' graveyards is the play_from_zone permission's (effects.js gy_others_turn)
  if (!rd.form && (rd.k === 'cant_play_lands' || rd.k === 'cant_cast' || rd.form === 'cast_ban') && /^other players can't play lands or cast spells from their graveyards this turn\. you may play lands and cast spells from other players' graveyards this turn as though those cards were in your graveyard\.?$/.test(lc(at).trim()) && a && (a.effects || []).some(x => x && x.op === 'play_from_zone')) { rd.form = 'by'; rd.by = 'play_from_zone'; rd.kws = null; delete rd.unread; }
  if (e.rdBy === 'reanimate' || (/^(?:if it would leave the battlefield, )?exile it instead of putting it anywhere else\.?$/.test(lc(e.text).trim()) && sibOf(a, x => x.op === 'reanimate' && !!(require('./reanimate').readIn(x, a, def) || {}).leaveExile))) { rd.form = 'by'; rd.by = 'reanimate'; }
  // T115: "If you cast a spell this way, that <kind> enters tapped" (Edgar): the graveyard permission's rider (read/play_from_zone.js
  // st.entersTapped), read there only when the card's permission holds it
  if (!rd.form && /^if you cast a spell this way, that [a-z]+ enters(?: the battlefield)? tapped\.?$/.test(lc(at).trim()) && def && (def.abilities || []).some(x => x && x.kind !== 'replacement' && (x.effects || []).some(y => y && y.op === 'play_from_zone' && ((y.rd && y.rd.st) || ((require('./play_from_zone').read(y, x, def) || {}).st) || {}).entersTapped))) { rd.form = 'by'; rd.by = 'play_from_zone'; }
  // T326 (Mairsil, the Pretender): "You may activate each of those abilities only once each turn." after "… has all activated abilities
  // of all cards you own in exile with … counters on them": the inherit's own limit (read/grant_ability.js inheritOf once)
  // trip3 (Capricopian): "Only the player this creature is attacking may activate this ability and only during the declare attackers
  // step.": who may activate it and when (read/any_activate.js attacked, Game#activatable), nothing the ability does
  if (!rd.form && /^only the player this creature is attacking may activate this ability and only during the declare attackers step\.?$/.test(lc(e.text || '').trim()) && (require('./any_activate').ofDef(def) || {}).attacked) { rd.form = 'by'; rd.by = 'any_activate'; rd.kws = null; rd.st = null; delete rd.unread; }
  if (!rd.form && where === 'static' && /^you may activate each of those abilities only once each turn\.?$/.test(lc(e.text || '').trim()) && def && (require('./grant_ability').inheritOf(at, def) || {}).once) { rd.form = 'by'; rd.by = 'grant_ability'; delete rd.unread; }
  // T326 (Scheming Fence): "Activated abilities of the chosen permanent can't be activated." the permanent chosen as it entered
  // (read/choose.js nonland_perm, obj.chosenPerm): Table#actBanWhy, mana abilities too (605.1a)
  if (!rd.form && rd.k === 'cant_activate' && where === 'static' && CHOSEN_LOCK.test(lc(at).trim()) && lockChosenOf(def)) { rd.form = 'by'; rd.by = 'chosen_perm'; delete rd.unread; }
  // T326 (Airtight Alibi): "Enchanted creature … can't become suspected": effects.js suspectBanned (every suspect checks it)
  if (!rd.form && /^can'?t become suspected\.?$/.test(lc(e.text).trim()) && def && def.isAura && /\benchanted creature\b[^.]*\bcan'?t become suspected\b/.test(lc(at))) { rd.form = 'by'; rd.by = 'suspect'; }
  // e2 (The Phasing of Zhalfir): "It can't phase in for as long as you control this Saga." after "Another target … phases out": the
  // phasing's own duration (read/phase_out.js until 'source_held')
  if (!rd.form && /^(?:it|that permanent) can'?t phase in for as long as you control (?:this (?:saga|enchantment|artifact|creature)|~)\.?$/.test(lc(e.text).trim()) && sibOf(a, x => x.op === 'phase_out' && (require('./phase_out').read(x, a, def) || {}).until === 'source_held')) { rd.form = 'by'; rd.by = 'phase_out'; delete rd.unread; }
  // e3 (Teferi, Timeless Voyager): "Until the end of your next turn, they can't phase in." after "Each creature target opponent
  // controls phases out.": the phasing's own duration (read/phase_out.js until 'after_next_turn')
  if (!rd.form && /^until the end of your next turn, they can'?t phase in\.?$/.test(lc(e.text).trim()) && require('./phase_out').TEF.test(lc(at).trim()) && sibOf(a, x => x.op === 'phase_out' && (require('./phase_out').read(x, a, def) || {}).until === 'after_next_turn')) { rd.form = 'by'; rd.by = 'phase_out'; delete rd.unread; }
  // T326: "All creatures attack enchanted creature's controller each combat if able" (Public Enemy, an Aura's static): every
  // other player's creatures must attack that player if able (508.1d); Game#attackAtNow finds the Aura (def.attackHostCtl)
  if (e.restriction_kind === 'must_attack' && def && def.isAura && /^all creatures attack enchanted creature'?s controller each combat if able\.?$/.test(lc(at).trim())) { rd.form = 'by'; rd.by = 'attack_host_ctl'; def.attackHostCtl = true; }
  if (XUNPREV.test(lc(at)) && /^the damage can'?t be prevented\.?$/.test(lc(e.text).trim())) { rd.form = 'by'; rd.by = 'damage'; }
  if (/^that damage can'?t be prevented or dealt instead to another permanent or player\.?$/.test(lc(e.text).trim()) && /\bwould deal damage to a creature, that damage can'?t be prevented or dealt instead to another permanent or player\b/.test(lc(at) + ' ' + lc(e.condition && e.condition.text) + ', ' + lc(e.text)) && /\bdeals? x damage to any target\b/.test(lc(def && def.text))) { rd.form = 'by'; rd.by = 'damage'; }   // e3 (Lava Burst: read/damage.js unprevCreature)
  // T326: "If that card is an enchantment card, it enters tapped and attacking" after a put from the hand (Summoner's Grimoire):
  // the put's own (read/play_from_zone.js rd.attackIf)
  if (/^it enters tapped and attacking\.?$/.test(lc(e.text).trim()) && /\bfrom your hand onto the battlefield\. if that card is an? [a-z]+ card, it enters tapped and attacking\b/.test(lc(at)) && sibOf(a, x => x.op === 'play_from_zone')) { rd.form = 'by'; rd.by = 'play_from_zone'; }
  // c5c34c (Alchemist's Gambit): "Take an extra turn after this one. During that turn, damage can't be prevented.": the extra turn the
  // spell made (effects.js unprev_extra: prevent.js unprev, Table#unprevExtra)
  if (!rd.form && /^during that turn, damage can'?t be prevented\.?$/.test(lc(e.text).trim()) && /\btake an extra turn after this one\. during that turn, damage can'?t be prevented\b/.test(lc(at)) && (sibOf(a, x => x.op === 'extra_turn') || (def && (def.statics || []).some(r => r && sibOf(r.a, x => x.op === 'extra_turn'))) || (a && !a.effects && !def))) rd.form = 'unprev_extra';   // (the cleaved spell's: read again as it resolves)
  { const u = (!where || where === 'spell' || where === 'triggered' || where === 'activated') && require('./prevent_damage').readUnprev(e.text || at, def);
    if (u && u.dur === 'turn' && !u.by && !u.combat) rd.form = 'unprev'; else if (u && u.dur === 'this' && /\bdeals?\b/.test(lc(at))) { rd.form = 'by'; rd.by = 'damage'; } }   // the same ability deals it (Volcano Hellion; not Banefire's "if X is 5 or more")
  // P54j: a deck-building rule filed on an ability ("Daretti, Scrap Savant can be your commander", "A deck can have any number of
  // cards named Tempest Hawk", partner variants, "Choose a Background"): no part in a game (CR 903.3 / 702.124; the deck is taken
  // as built), as the card-level 'other' entries (DECK_RULE).
  if (!rd.form && rd.k === 'other' && (DECK_EFF.test(deckWords(e.text || at, def)) || (at && DECK_EFF.test(deckWords(at, def).replace(/^rulebreaker — /, ''))))) { rd.form = 'by'; rd.by = 'deck'; }   // (trip3 Tolabow: the data's paraphrase; the printed words)
  // T326: a draft rule ("Draft this card face up", "Each player passes the last card from each booster pack to a player who
  // drafted a card named Canal Dredger"): it works only during a draft (CR 905), so nothing in a game
  if (!rd.form && rd.k === 'other' && DRAFT_EFF.test(deckWords(e.text || at, def))) { rd.form = 'by'; rd.by = 'draft'; rd.kws = null; rd.st = null; }
  // T326: an activated ability's own "Activate only if <condition>." filed as a wordless cant_activate effect in that ability
  // (Isolated Watchtower: "… Activate only if an opponent controls at least two more lands than you."): read/activated.js timing
  // reads it onto the ability (rd.t.conds, each condition the lock's words:condition; Game#activatable honours them)
  if (!rd.form && rd.k === 'cant_activate' && !String(e.text || '').trim() && a && a.kind === 'activated' && def && /\bactivate only if\b/i.test(at)) {
    const ra = require('./activated').read(a, def);
    if (ra && !ra.unread && ra.t && ra.t.conds.length && a.effects.filter(x => x && x.op === 'restriction').length === 1) { rd.form = 'by'; rd.by = 'activated'; rd.kws = null; rd.st = null; } }
  // c5 (Mild-Mannered Librarian): "Activate only once." filed as an effect of the ability: read/activated.js rd.onceOnly holds it
  if (!rd.form && rd.k === 'cant_activate' && a && a.kind === 'activated' && def && /^activate only once\.?$/i.test(String(e.text || '').trim())) {
    const ra = require('./activated').read(a, def);
    if (ra && !ra.unread && ra.onceOnly) { rd.form = 'by'; rd.by = 'activated'; rd.kws = null; rd.st = null; } }
  // trip3 (Tolaria: "… Activate only during any upkeep step." filed as an effect of the ability): read/activated.js timing reads it
  // onto the ability (rd.t.step 'upkeep', stepOf; Game#activatable honours it)
  if (!rd.form && rd.k === 'other' && a && a.kind === 'activated' && def && /^activate only during (?:any|your|each|an opponent'?s) upkeep(?: step)?\.?$/i.test(String(e.text || '').trim())) {
    const ra = require('./activated').read(a, def);
    if (ra && !ra.unread && ra.t && ra.t.step === 'upkeep') { rd.form = 'by'; rd.by = 'activated'; rd.kws = null; rd.st = null; } }
  // e3 (Kjeldoran Elite Guard: "… Activate only during combat." filed as a cast_timing effect of the ability): read/activated.js
  // timing reads it (rd.t.combat; Game#actTimingWhy)
  if (!rd.form && rd.k === 'cast_timing' && a && a.kind === 'activated' && def && /^activate only during combat\.?$/i.test(String(e.text || '').trim())) {
    const ra = require('./activated').read(a, def);
    if (ra && !ra.unread && ra.t && ra.t.combat) { rd.form = 'by'; rd.by = 'activated'; rd.kws = null; rd.st = null; delete rd.unread; } }
  // P54k: "<you / your opponents / players> can't win the game [this turn]" filed beside the ability's cant_lose effect (Platinum
  // Angel, Angel's Grace, Abyssal Persecutor, Everybody Lives!): read/cant_lose.js reads the whole sentence (rd.noWin, Table#cantWin);
  // read here only when that effect is read and stops the same win. A granted one (Cloudsteel Kirin) stays unread there and here.
  if (!rd.form && NO_WIN.test(lc(e.text).trim()) && a && sibOf(a, x => x.op === 'cant_lose' && !/"[^"]*can'?t win the game[^"]*"/i.test(String(def && def.text || '')) && (() => { const c = require('./cant_lose').read(Object.assign({}, x), a, def); return c && !c.unread && c.noWin === NO_WHO[NO_WIN.exec(lc(e.text).trim())[1]]; })())) { rd.form = 'by'; rd.by = 'cant_lose'; }
  // e2 (Gideon of the Trials): the emblem 'As long as you control a Gideon planeswalker, you can't lose the game and your opponents
  // can't win the game': the emblem is read whole (read/grant_ability.js how 'cantlose', Table#_cantStatic)
  if (!rd.form && /^your opponents can'?t win the game\.?$/.test(lc(e.text).trim()) && /\byou get an emblem with "as long as you control an? [a-z]+ planeswalker, you can'?t lose the game and your opponents can'?t win the game\.?"/.test(lc(def && def.text))) { rd.form = 'by'; rd.by = 'grant_ability'; }
  // T31: a conditional self rule the card-level entry reads (condRule above): Game#cardAttackWhy / Table#cardRules honour it,
  // condition included; not a granted keyword
  // T129: a self "can't be the target of ..." static that addCondRules made the card-level entry of (effects.js cardTgtBlocks)
  if (!rd.form && def && where === 'static' && rd.k === 'cant_be_targeted' && !e.condition && (def.restrictions || []).some(r => r.kind === 'cant_be_targeted' && lc(r.text).trim() === lc(at).trim() && (x => x && !x.unread && x.tgt)(cardRead(r, def)))) { rd.form = 'by'; rd.by = 'card_rule'; rd.kws = null; }
  // T326: Seeker of Slaanesh's "each opponent must attack with at least one creature" static: the card-level entry (rd.mustOne) holds it
  // c5c34c (Seton's Desire): the threshold lure static, held by its card-level entry (rd.mblk.enchOnly)
  if (!rd.form && def && where === 'static' && rd.k === 'must_block' && e.condition && (def.restrictions || []).some(r => r.kind === 'must_block' && lc(r.text).trim() === lc(at).trim() && (x => x && !x.unread && x.mblk && x.mblk.enchOnly)(cardRead(r, def)))) { rd.form = 'by'; rd.by = 'card_rule'; rd.kws = null; }
  if (!rd.form && def && where === 'static' && (rd.k === 'must_attack' || rd.k === 'must_be_blocked') && !e.condition && (def.restrictions || []).some(r => r.kind === (rd.k === 'must_be_blocked' ? 'must_block' : rd.k) && lc(r.text).trim() === lc(at).trim() && (x => x && !x.unread && (x.mustOne || (x.mblk && x.mblk.orEnchanted)))(cardRead(r, def)))) { rd.form = 'by'; rd.by = 'card_rule'; rd.kws = null; }
  // T221: "From the Future — You can't cast ~ during your first, second, or third turns of the game" (Spider-Man 2099): the data keeps
  // the card's cast_only_if / cast_timing entry also as a static cant_cast; the entry (read, its timing) is what Game#castTimingWhy holds
  { const strip = w => lc(w).replace(/^[a-z' -]+ — /, '').trim().replace(/\.$/, '');
    if (!rd.form && def && where === 'static' && rd.k === 'cant_cast' && /^you can'?t cast /.test(strip(at)) && (def.restrictions || []).some(r => (r.kind === 'cast_only_if' || r.kind === 'cast_timing') && strip(r.text) === strip(at) && (x => x && !x.unread && (x.timing || x.when))(cardRead(r, def)))) { rd.form = 'by'; rd.by = 'card_rule'; rd.kws = null; } }
  // trip3 (Zagorka, Mother of Sanctum): "Each opponent who does can't attack you during their next turn" after "each player may
  // create …": each opponent who made the token (ctx.madeBy) is barred from attacking this player during their next turn
  if (e.condition && /^each opponent who does$/i.test(String(e.condition.text || '').trim()) && /^can'?t attack you during their next turn\.?$/i.test(String(e.text || '').trim())) { rd.form = 'vow'; rd.madeByNext = true; rd.condRead = true; }
  if (!rd.form && def && where === 'static' && e.condition && condRule(def, at)) { rd.form = 'by'; rd.by = 'card_rule'; rd.kws = null; rd.condRead = true; }
  // T326 (Altar of the Pantheon, 700.5): "Your devotion to each color and each combination of colors is increased by one": every
  // devotion its controller's permanents count (filter.js devotionOf) is one more per such permanent
  if (!rd.form && where === 'static' && /^your devotion to each colou?r and each combination of colou?rs is increased by one\.?$/i.test(String(e.text || at || '').trim())) { rd.form = 'devotion_plus'; rd.n = 1; delete rd.unread; }
  // trip3 (Arboria): "Creatures can't attack a player unless that player cast a spell or put a nontoken permanent onto the battlefield
  // during their last turn.": Game#mayAttackAt (Game#quietLastTurn: what that player did during their last turn)
  if (!rd.form && where === 'static' && /^creatures can'?t attack a player unless that player cast a spell or put a nontoken permanent onto the battlefield during their last turn\.?$/.test(lc(at).trim())) { rd.form = 'quiet_attack'; rd.kws = null; }
  // T36: "As long as enchanted creature is face down, it can't be turned face up" (Unable to Scream), "Permanents your
  // opponents control can't be turned face up during your turn" (Karlov Watchdog): Game#faceUpBanned (every way of turning it up)
  if (!rd.form && where === 'static' && /^(?:it )?can'?t be turned face up$/.test(lc(e.text).trim())) {
    const w = lc(at).trim().replace(/\.$/, '');
    if (/^as long as enchanted creature is face down, it can'?t be turned face up$/.test(w)) { rd.form = 'faceup_ban'; rd.faceUp = { enchanted: true }; rd.condRead = true; }
    else if (/^permanents your opponents control can'?t be turned face up during your turn$/.test(w)) { rd.form = 'faceup_ban'; rd.faceUp = { opps: true, yourTurn: true }; }
    else rd.unread = 'face-up ban: ' + w;
  }
  // T326 (508.1d): "During target opponent's next turn, creatures that player controls attack <this planeswalker> if able" (Gideon
  // Jura +2): every creature of theirs that can attack it does, in each combat of their next turn (Game#walkerReqNow, forceGoaded)
  { const nm = lc(String((def && def.name) || '').split(' // ')[0]);
    const wm = /^during target opponent'?s next turn, creatures that player controls attack (.+?) if able\.?$/i.exec(lc(e.text || '').trim());
    if (!rd.form && rd.k === 'must_attack' && wm && (wm[1] === nm || wm[1] === 'this planeswalker') && def && def.isPlaneswalker && e.target && e.target.who === 'target_opponent') { rd.form = 'attack_walker_next'; delete rd.unread; } }
  // c5c34c (Taunt): "During target player's next turn, creatures that player controls attack you if able.": each of their creatures that can
  // attack you does, in each combat of their next turn (effects.js attack_you_next; Game#attackAtNow attackYouNext)
  if (!rd.form && rd.k === 'must_attack' && /^during target player'?s next turn, creatures that player controls attack you if able\.?$/i.test(String(a && a.text || '').trim()) && e.target && e.target.who === 'target_player') { rd.form = 'attack_you_next'; delete rd.unread; rd.condRead = true; }
  // T326 (Gideon, Battle-Forged +2): "Up to one target creature an opponent controls attacks Gideon during its controller's next turn
  // if able" (508.1d): that one creature, in each combat of its controller's next turn (Game#walkerReqNow, the entry's obj)
  { const fn = String((def && def.name) || '').split(' // ').map(x => lc(x).trim()).filter(Boolean), ns = fn.concat(fn.map(x => x.split(', ')[0]));
    const wm = /^attacks (.+?) during its controller'?s next turn if able\.?$/i.exec(lc(e.text || '').trim());
    if (!rd.form && rd.k === 'must_attack' && wm && (ns.includes(wm[1]) || wm[1] === 'this planeswalker') && def && (def.isPlaneswalker || /\bplaneswalker\b/i.test(String((def.back && def.back.typeLine) || def.backTypeLine || ''))) && e.target && e.target.n_targets === 1 && e.target.object && e.target.object.controller === 'opp') { rd.form = 'attack_walker_one'; delete rd.unread; } }
  const r = !rd.form && (onResolution(e, at, ot, a) || onceOf(e, a, at, String(e.text || at), def));
  if (r) { Object.assign(rd, r); if (where === 'static' && (rd.st || readByPrinted(e, a, def))) delete rd.unread; }   // a static is read by its class, not by a resolution form
  // T288 (detector): "each creature attacks each combat if able and attacks a player other than you if able" (Maximum Carnage)
  // read as the keyword must_attack: the "other than you" half is not held (and restrictOnce gives a 'kw' restriction with no
  // controller only to your own creatures): unread, not a silent no-op
  // e2: "Until your next turn, each creature attacks each combat if able and attacks a player other than you if able" is goad's
  // own requirement (701.15b), each creature on the battlefield goaded by you until your next turn (table.js ends it then)
  if (rd.form === 'kw' && where !== 'static' && (rd.kws || []).includes('must_attack') && /(?:^|— )until your next turn, each creature attacks each combat if able and attacks a player other than you if able\.?$/.test(lc(at).trim())) { rd.form = 'goad_each'; delete rd.unread; }
  if (rd.form === 'kw' && where !== 'static' && (rd.kws || []).includes('must_attack') && /\battacks? a player other than you if able\b/.test(lc(at)) && !rd.unread) rd.unread = 'must attack a player other than you: ' + lc(at).slice(0, 90);
  // P23b: "… loses all abilities" is a layer-6 change (613.1f): read/change_type.js loseShape, applied by layers.js
  if ((!r || (r.form === 'lose_kw' && r.unread)) && !rd.st && rd.k === 'loses_abilities') { const ls = require('./change_type').loseShape(e, a, def); if (ls) { delete rd.unread; rd.form = 'shape'; Object.defineProperty(rd, 'shape', { value: ls, enumerable: false, writable: true }); } }
  // What the engine honours: a static by its classification (or the printed rules a permanent reads, def.rdr), anything else
  // by its resolution form. The rest is unread: the handler records a gap.
  // "Gain control of all creatures target opponent controls until end of turn. … You can't attack that player this turn. You can't
  // sacrifice those creatures this turn." (Call for Aid): a ban on attacking that player (Game#defenderFor / cantAttackWhy,
  // g.attackBanTurn) and on sacrificing the creatures taken (Game#sacProtected, o.sacSafe)
  // T326: "{X}{R}: This turn, creatures can't block unless their controller pays {X} for each blocking creature they control" (War
  // Cadence): a cost to block for the rest of the turn (509.1d), every player's creatures, X as activated (Table#blockTaxOf turnTax)
  if (where !== 'static' && /(?:^|: )this turn, creatures can'?t block unless their controller pays \{x\} for each blocking creature they control\.?$/.test(lc(at).trim())) {
    delete rd.unread; rd.form = 'block_tax_turn'; rd.kws = null; rd.st = null; rd.condRead = true;
  }
  // e2: the same for attacking (508.1d): "{X}{U}: This turn, creatures can't attack unless their controller pays {X} for each
  // attacking creature they control" (War Tax: every player's, X as activated), "+1: Until your next turn, creatures can't attack
  // you or planeswalkers you control unless their controller pays 2 life for each of those creatures" (Sivitri: attacks on you,
  // life): rd.tax (effects.js Table#attackTaxTurn; Table#attackTax / payAttackTax)
  if (where !== 'static') { const L = lc(at).trim(), NUM = { one: 1, two: 2, three: 3, four: 4 };
    const wt = /(?:^|: )this turn, creatures can'?t attack unless their controller pays \{x\} for each attacking creature they control\.?$/.test(L);
    const sv = /(?:^|: )until your next turn, creatures can'?t attack you (?:or planeswalkers you control )?unless their controller pays (\d+|one|two|three|four) life for each of those creatures\.?$/.exec(L);
    if (wt || sv) { delete rd.unread; rd.form = 'attack_tax_turn'; rd.kws = null; rd.st = null; rd.condRead = true;
      rd.tax = wt ? { x: true, life: 0, you: false, dur: 'turn' } : { x: false, life: NUM[sv[1]] || +sv[1], you: true, dur: 'next_turn' }; } }
  // e2: "Enchanted creature can't be blocked unless defending player pays {3} for each creature they control that's blocking it"
  // (Awesome Presence): a cost to block that one creature (509.1d), per blocker; not unblockable (Table#payBlockedTax)
  if (where === 'static' && rd.k === 'cant_be_blocked') { const m = /^(enchanted creature|equipped creature|~|this creature) can'?t be blocked unless defending player pays \{(\d+)\} for each creature they control that'?s blocking it\.?$/.exec(lc(at).trim());
    if (m) { delete rd.unread; rd.form = 'blocked_tax'; rd.n = +m[2]; rd.who = /^enchanted/.test(m[1]) ? 'enchanted' : /^equipped/.test(m[1]) ? 'equipped' : 'self'; rd.kws = null; rd.st = null; rd.condRead = true; } }
  // T326 (Flooded Woodlands): the colour's attack cost in sacrificed lands is the card's table lock attack_sac (Table#payAttackTax)
  if (where === 'static' && def && locksIn(at).some(l => l.kind === 'attack_sac') && (rdr(def).locks || []).some(l => l.kind === 'attack_sac')) { delete rd.unread; rd.form = 'by'; rd.by = 'attack_sac'; rd.kws = null; rd.st = null; rd.condRead = true; }
  // t326 (Damping Engine): "That player may sacrifice a permanent of their choice for that player to ignore this effect until end of
  // turn." filed as its own ability: the lock no_play_most's way out (Game#mostPermsSac, o.dampIgnore)
  if (rd.k === 'other' && /^that player may sacrifice a permanent of their choice for that player to ignore this effect until end of turn\.?$/.test(lc(at).trim()) && (!def || (rdr(def).locks || []).some(l => l.kind === 'no_play_most'))) { delete rd.unread; rd.form = 'by'; rd.by = 'no_play_most'; rd.kws = null; rd.st = null; rd.condRead = true; }
  // T326 (Oppressive Rays): "Enchanted creature can't attack or block unless its controller pays {3}": a cost to attack (508.1d)
  // or block (509.1d) with that creature, not a ban: rd.hostTax, charged by Table#hostTaxOf at Table#payAttackTax / payBlockSelfTax
  if (where === 'static' && /^cant_(?:attack|block|attack_or_block)$/.test(rd.k || '')) { const m = /^enchanted creature can'?t (attack or block|attack|block) unless its controller pays \{(\d+)\}( for each card in your hand)?\.?$/.exec(lc(at).trim());   // (c5 Cowed by Wisdom: "{1} for each card in your hand", the Aura's controller's hand as it is paid: Table#hostTaxOf perHand)
    if (m) { delete rd.unread; rd.form = 'host_tax'; rd.hostTax = Object.assign({ n: +m[2], atk: /attack/.test(m[1]), blk: /block/.test(m[1]) }, m[3] ? { perHand: true } : {}); rd.kws = null; rd.st = null; rd.condRead = true; } }
  if (!rd.form && /\bgain control of all creatures target opponent controls until end of turn\b/i.test(at)) {
    const w = lc(e.text).trim().replace(/\.$/, '');
    if (w === "you can't attack that player this turn") { delete rd.unread; rd.form = 'no_attack_that'; }
    else if (w === "you can't sacrifice those creatures this turn") { delete rd.unread; rd.form = 'no_sac_those'; }
  }
  // c5c34c (Johan): "If you do, attacking doesn't cause creatures you control to tap this combat if Johan is untapped.": this combat,
  // this player's attackers don't tap while the source stays untapped (effects.js restriction 'no_atk_tap', Game#declareAttackers)
  if (!rd.form && /^attacking doesn'?t cause creatures you control to tap this combat\.?$/.test(lc(e.text).trim()) && /\bif you do, attacking doesn'?t cause creatures you control to tap this combat if (?:~|[a-z][a-z' -]*) is untapped\.?$/.test(lc(at).trim())) { delete rd.unread; rd.form = 'no_atk_tap'; rd.kws = null; rd.st = null; }
  // c5 (Slicer, Hired Muscle): "you may have that player gain control of ~ until end of turn. If you do, untap ~, goad it, and it can't be
  // sacrificed this turn.": the source itself, this turn (effects.js restriction 'no_sac_self', Game#sacProtected sacSafe)
  if (!rd.form && !lc(e.text).trim() && /\byou may have that player gain control of ([a-z0-9,' -]+?) until end of turn\. if you do, untap \1, goad it, and it can'?t be sacrificed this turn\./.test(lc(at))) { delete rd.unread; rd.form = 'no_sac_self'; rd.kws = null; rd.st = null; }
  const isStatic = where === 'static' || (where !== 'triggered' && where !== 'activated' && where !== 'spell' && where !== 'replacement' && where !== 'mana' && (e.duration === 'while_condition'));
  if (where === 'static' && !rd.unread) {
    if (!rd.st && !rd.form && !readByPrinted(e, a, def)) rd.unread = (e.text || at).slice(0, 140) || '(no words)';
  } else if (!isStatic && !rd.unread && !rd.form && !readByPrinted(e, a, def)) rd.unread = (e.text || at).slice(0, 140) || '(no words)';
  // e2 (Teyo, Geometric Tactician −2): "Until your next turn, each player may attack only the nearest opponent in the last chosen
  // direction and planeswalkers controlled by that opponent": the "choose left or right" before it sets it (read/choose.js attack_dir)
  if (rd.unread && /^(?:until your next turn, )?each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/.test(lc(e.text || '').trim()) && /\bchoose left or right\./.test(lc(at))) { delete rd.unread; rd.form = 'by'; rd.by = 'choose'; }
  // T326 (Mystic Barrier): the same words as a static ability, the direction chosen by its own enters / upkeep trigger (read/choose.js
  // attack_dir static; Game#mayAttackAt, while it is on the battlefield)
  if (rd.unread && /^(?:each player )?may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/.test(lc(e.text || '').trim()) && /^each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/.test(lc(at).trim()) && MB_DIR.test(lc(def && def.text))) { delete rd.unread; rd.form = 'by'; rd.by = 'choose'; }
  // "This artifact can't be sacrificed" / "Spells and abilities your opponents control can't cause you to sacrifice
  // permanents": read by read/sacrifice_forced.js (def.rdSac, Game#sacProtected)
  if (rd.unread && (e.restriction_kind === 'cant_be_sacrificed' || (e.restriction_kind === 'other' && /\bcan'?t cause you to discard cards or sacrifice permanents\b/.test(lc(e.text || at)))) && (require('./sacrifice_forced').protectLine(e.text || at, def) || (at && require('./sacrifice_forced').protectLine(at, def)))) { delete rd.unread; rd.form = 'by'; rd.by = 'sacrifice_forced'; }   // T36: the data's paraphrase ('these tokens'), then the printed line
  // "Players may spend mana as though it were mana of any color" (Mycosynth Lattice), "You can spend mana of any type to cast
  // creature spells" (Vizier of the Menagerie): read/spend_any.js, Game#spendAnyFor
  // c5c34c (Guardian Beast): "… noncreature artifacts you control can't be enchanted, …, and other players can't gain control of them": while
  // it is untapped (Game#guardianCovers: Game#enchantOk for new Auras only, Game#takeControl)
  if (rd.unread && where === 'static' && /^(?:can'?t be enchanted|other players can'?t gain control of them)\.?$/.test(lc(e.text || '').trim()) && /\bas long as this creature is untapped, noncreature artifacts you control can'?t be enchanted, they have indestructible, and other players can'?t gain control of them\b/.test(lc(at))) { delete rd.unread; rd.form = 'by'; rd.by = 'guardian'; }
  if (rd.unread && where === 'static') { let sp = require('./spend_any').read(e.text || at); if ((!sp || sp.unread) && at && e.text) sp = require('./spend_any').read(at);   // (T326 Manascape Refractor: the data's words drop "you", the ability's keep it)
    if (sp && !sp.unread) { delete rd.unread; rd.form = 'spend_any'; Object.defineProperty(rd, 'spend', { value: sp, enumerable: false, writable: true, configurable: true }); } }
  // c5 (Blaze of Glory): "Target creature defending player controls can block any number of creatures this turn. It blocks each
  // attacking creature this turn if able.": the earlier effect's target must block every creature attacking as it resolves (cast
  // before blockers), one requirement each (rd.blockReq 'all_att'; effects.js block_req; Table#blockReqs)
  if (rd.k === 'must_block' && /^it blocks each attacking creature this turn if able\.?$/.test(lc(e.text || '').trim()) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), prev = i > 0 ? a.effects[i - 1] : null;
    if (prev && prev.target && prev.target.n_targets === 1) { delete rd.unread; rd.form = 'block_req'; rd.blockReq = 'all_att'; rd.harm = true; Object.defineProperty(e, '_pickOf', { value: prev, enumerable: false, configurable: true }); } }
  // (c5 Blaze of Glory: the "can block any number" half, with "It blocks each attacking creature this turn if able" after it, is aimed at an
  // opponent's creature: harmful, the AI picks among the defending player's)
  if (rd.form === 'kw' && rd.kws && rd.kws.length === 1 && rd.kws[0] === 'block_any' && a && Array.isArray(a.effects)) { const nx = a.effects[a.effects.indexOf(e) + 1]; if (nx && /^it blocks each attacking creature this turn if able\.?$/.test(lc(nx.text || '').trim())) rd.harm = true; }
  // c5 (Mythos of Vadrok): "… deals 5 damage divided as you choose among any number of target creatures and/or planeswalkers. If {W}{U}
  // was spent to cast this spell, until your next turn, those permanents can't attack or block and their activated abilities can't be
  // activated.": both bans fall on the damage's targets (rd.pickOf: the damage effect; effects.js restrictOnce), until your next turn
  if ((rd.k === 'cant_attack_or_block' || rd.k === 'cant_activate') && /^~ deals 5 damage divided as you choose among any number of target creatures and\/or planeswalkers\. if \{w\}\{u\} was spent to cast this spell, until your next turn, those permanents can'?t attack or block and their activated abilities can'?t be activated\.?$/.test(lc(at).trim().replace(/^mythos of vadrok\b/, '~')) && a && Array.isArray(a.effects)) {
    const dmg = a.effects.find(x => x && x.op === 'damage' && x.target);
    if (dmg) { delete rd.unread; rd.form = 'kw'; rd.kws = rd.k === 'cant_activate' ? ['no_activate'] : ['cant_attack', 'cant_block']; rd.st = { kind: 'kw_restriction' }; rd.harm = true;
      Object.defineProperty(rd, 'pickOf', { value: dmg, enumerable: false, configurable: true }); } }
  if (rd.unread === '') rd.unread = '(no words)';
  // T5 (Promise of Loyalty): "for as long as it has a vow counter on it" is the vow form's own (effects.js restriction: FLOW 5
  // sets vowAgainst, Game#mayAttackAt reads the counter as attacks are declared); never asked as a condition
  if (rd.form === 'vow' && e.condition && /^for as long as it has an? [a-z]+ counter on it$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  // e3e415 (Eunuchs' Intrigues): "Target opponent chooses a creature they control. Other creatures they control can't block this turn.": the
  // choice is that player's, made as it resolves (effects.js restriction kw: rd.keepChosen). T326 (Goblin War Cry): the same text
  // read as plain {other:true} with no 'other than the chosen creature' note.
  if (rd.form === 'kw' && rd.k === 'cant_block' && e.target && e.target.object && (/^other than the chosen creature$/i.test(String(e.target.object.text || '').trim()) || (e.target.object.other === true && !e.target.object.text)) && /^target opponent chooses a creature they control\. other creatures they control can'?t block this turn\.?$/i.test(String((a && a.text) || '').trim())) rd.keepChosen = true;
  // e3e415 (Dread Wight): "Each of those creatures doesn't untap during its controller's untap step for as long as it has a paralyzation counter
  // on it": a lasting untap lock on each, held while that creature has such a counter (effects.js restriction untap: rd.whileCtr)
  { const wc = rd.form === 'untap' && rd.lasting && e.condition && /^for as long as it has an? ([a-z]+) counter on it$/i.exec(String(e.condition.text || '').trim()); if (wc) { rd.whileCtr = wc[1].toLowerCase(); rd.condRead = true; } }
  // T211 (Sleep): "Those creatures don't untap during that player's next untap step": the data files the duration as the
  // condition; rd.dur 'next_untap' is it (the freeze lasts one untap step of each creature's controller)
  if (rd.k === 'cant_untap' && rd.dur === 'next_untap' && e.condition && /^during (?:that player'?s|its controller'?s|their controllers'?|your) next untap step$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
  // T292 (611.2a): a one-shot "can't block" / "attacks each combat if able" naming no duration lasts indefinitely (read/grant_keyword.js
  // lasting; effects.js restrictOnce)
  if (rd.form === 'kw' && (where === 'spell' || where === 'triggered' || where === 'activated' || !where) && !/^backup \d+$/i.test(at.trim()) && require('./grant_keyword').lasting(e, a)) rd.lasting = true;   // (backup's abilities are until end of turn, 702.165a)
  return (e.rd = rd);
}

// Words a permanent's PRINTED rules carry (def.rdr) and that the engine honours there, not through the effect: the effect is read.
function readByPrinted(e, a, def) {
  const r = def && rdr(def), at = lc(a && a.text), t = lc(e.text) + ' ' + at;
  if (/^while voting, you (?:may vote an additional time|get an additional vote)\.?$/.test(at.replace(/ ?\([^)]*\)/g, '').trim()) && require('./vote').extraOf(def)) return true;   // T69: 701.38d, effects.js voteAt
  if (r) {
    if (r.locks.length && locksCover(a, e.restriction_kind)) return true;
    if (r.cantBlockSelf && /can'?t block\b/.test(t)) return true;
    if (def.isAura && /^can'?t be enchanted by other auras\.?$/.test(lc(e.text).trim()) && require('./attach').read && /^enchanted [a-z]+ [^.]*?\bcan't be enchanted by other auras\b/.test(at.replace(/’/g, "'"))) return true;   // c5c34c (Anti-Magic Aura, Consecrate Land: read/attach.js shield, Game#enchantOk)
    if (r.mayNotUntap && /may choose not to untap\b[^.]* during your untap step/.test(t)) return true;
    if (r.unblockableSelf && /can'?t be blocked/.test(t)) return true;
    if (r.blockedPowerLe != null && /can'?t be blocked by creatures with power \d+ or less/.test(t)) return true;
    if (r.blockOnlyFliers && /can block only creatures with flying/.test(t)) return true;
    if (r.blockShadow && /can block creatures with shadow as though (?:they didn'?t have shadow|it had shadow)/.test(t)) return true;   // (e3 Heartwood Dryad: "as though it had shadow", the same blocks)   // c5 (Aetherflame Wall: Table#canBlock)
    if (r.blockOnlyFliersEnch && /^can block only creatures with flying$/.test(lc(e.text).trim()) && /^enchanted creature can block only creatures with flying\.?$/.test(at.trim())) return true;
    if (r.enchBlk && /^enchanted creature can'?t block creatures you control\.?$/i.test(at.trim())) return true;
    if (r.burdenBlk && /^can'?t block [a-z]+s$/.test(lc(e.text).trim()) && /^enchanted creature gets \+\d+\/\+\d+ as long as it'?s an? [a-z]+ you control\. otherwise, it has base power and toughness \d+\/\d+ and can'?t block [a-z]+s\.?$/.test(at.trim())) return true;   // c5c34c (Burden of Proof: Table#cardRules)
    if (r.enchBlkPow && /^enchanted creature can'?t block creatures with power equal to or greater than the enchanted creature'?s toughness\.?$/i.test(at.trim())) return true;   // e3e415 (Ironclaw Curse: Table#cardRules)   // T326 (Spectral Grasp: Table#cardRules)
    if (r.enchAtk && /^enchanted creature\b/.test(at.trim()) && (r.enchAtk.onlyAlone ? /^can only attack alone$/ : /^can'?t attack alone$/).test(lc(e.text).trim())) return true;
    if ((r.uncounterable || (r.spellsUncounterable && !r.spellsUncounterable.unread)) && /can'?t be countered/.test(t)) return true;
    if ((r.untapSelf || r.untapEnchanted || r.untapGlobal) && /untap/.test(t)) return true;
    if (r.vow && /can'?t attack you/.test(t)) return true;
    if (r.vowEquip && /equipped creature [^.]*can'?t attack you/.test(t)) return true;
    if ((r.noMaxHand || r.noMaxHandAll) && /no maximum hand size/.test(t)) return true;
    if (r.lifeFixed && /life total can'?t change/.test(t)) return true;
    if (r.byToughness && /combat damage equal to its toughness/.test(t)) return true;
    if (r.defAttack && /as though (they|it) didn'?t have defender/.test(t)) return true;
    if (r.sidar && /without flying or reach can'?t block/.test(t)) return true;
    if (r.cowards && /cowards can'?t block warriors/.test(t)) return true;
    if (r.extraLand && /additional lands?/.test(t)) return true;
    if (r.entersTapped && /enters? (the battlefield )?tapped/.test(t)) return true;
    if (r.noLegendRule && /legend rule/.test(t)) return true;
    if (r.maxHand != null && /maximum hand size is/.test(t)) return true;
    if (r.maxHandChosen != null && /^the chosen player'?s maximum hand size is \w+\.?$/.test(lc((a && a.text) || e.text || '').trim())) return true;   // T326
    if (r.maxHandCounter && /maximum hand size is equal to the number of [a-z]+ counters on this\b/.test(t)) return true;
    if (r.maxHandDelta && /^your maximum hand size is (?:reduced|increased) by \w+\.?$/.test(lc(e.text || (a && a.text) || '').trim())) return true;
    if (r.maxHandDelta && /^maximum hand size is (?:reduced|increased) by \w+\.?$/.test(lc(e.text || '').trim()) && /^your maximum hand size is (?:reduced|increased) by \w+\.?$/.test(lc((a && a.text) || '').trim())) return true;   // (c5c34c, Thought Nibbler: the data's words drop "Your")
    if (r.keepsAura && /doesn'?t remove/.test(t)) return true;
    if (r.selfInstantLoyalty && /loyalty abilities may be activated on any player'?s turn at instant speed|activate loyalty abilities of .* on any player'?s turn/.test(t)) return true;
    if (r.selfInstantLoyalty === 'entered' && /^you may activate (?:her|his|its|their) loyalty abilities any time you could cast an instant\.?$/.test(lc(e.text).trim())) return true;   // T201
    if (r.pwTwice && /loyalty abilities of planeswalkers you control twice each turn/.test(t)) return true;
    if (r.pwTwiceSelf && /^you may activate the loyalty abilities of .+ twice each turn rather than only once\.?$/.test(lc(e.text || (a && a.text) || '').trim())) return true;   // trip3
    if (r.equipFlash && /activate equip abilities any time you could cast an instant/.test(t)) return true;
    if (r.landsUntapped && /enter untapped/.test(t)) return true;
    if ((r.noCountersSelf || r.noCountersEnchanted) && /can'?t have counters put on/.test(t)) return true;
    if (r.ctrCap && /can'?t have more than \w+ [a-z+/-]+ counters on (?:it|her|him)\.?$/.test(t)) return true;   // T326
    if (r.crewByToughness && /(?:crews vehicles|saddles mounts and crews vehicles|crews vehicles and saddles mounts) using its toughness/.test(t)) return true;
    if (r.stationByToughnessGt && /stations permanents using its toughness rather than its power/.test(t)) return true;   // T326
    if (r.crewBonus && /crews vehicles(?: and saddles mounts)? as though its power were \d+ greater/.test(t)) return true;   // T326
    if (r.noTransform && /can'?t transform/.test(t)) return true;
    if (r.keepsDamage && /^damage isn'?t removed from [^.]+ during cleanup steps\.?$/.test(lc(e.text || (a && a.text) || '').trim())) return true;
    if (r.stunStays && /^stun counters can'?t be removed from permanents your opponents control\.?$/.test(lc(e.text || (a && a.text) || '').trim())) return true;
    if (r.defAttackers && /attacked you during their last turn/.test(t)) return true;
    if (r.nearestDir && /may attack only the nearest opponent in the chosen direction\b/.test(t)) return true;   // e2 (Pramikon): Game#dirBans
    if (r.exhaustAgain && /exhaust abilities as though/.test(t)) return true;
    if (def.isPermanent !== false && [e.text, a && a.text].some(x => { const u = require('./prevent_damage').readUnprev(x || '', def); return u && u.dur === 'static'; })) return true;   // def.rdUnprev (P22b)
    if (r.noAttackAttached && /can'?t be attacked/.test(t)) return true;
  }
  // P44b: the same words read as the card's own blocking rule (def.restrictions, Table#cardBlockWhy)
  // T49: "This creature can't attack alone / can only attack alone" read as the card's own rule (atkCard / otherCard: rd.atk alone)
  if (def && /^can(?:'?t| only) attack alone$/.test(lc(e.text).trim()) && /^(?:this creature|~) can(?:'?t| only) attack alone\.?$/.test(at.trim()) && (def.restrictions || []).some(r => { const c = cardRead(r, def); return c && !c.unread && c.atk && c.atk.who === 'self' && (c.atk.alone || c.atk.onlyAlone); })) return true;
  if (def && (def.restrictions || []).some(r => (r.kind === 'cant_block' || r.kind === 'cant_be_blocked' || r.kind === 'cant_untap') && r.rd && !r.rd.unread && r.text && t.includes(lc(r.text).replace(/\.$/, '')))) return true;
  if (e.restriction_kind === 'spend_only' || /spend this mana only|can'?t be spent/.test(t)) return true;   // Game#sources reads spendOnly (mana)
  if (/isn'?t a creature/.test(t) && def && def.notCreatureWhile) return true;                                 // a god's devotion clause: Game#isCreature
  return false;
}

// ── a card's printed rules (def.rdr) ───────────────────────────────────────────────────────────────────────────────
const ET_REVEAL = /reveal an? ([a-z]+)(?:(?:,| or|, or) (?:an? )?([a-z]+))?(?:(?:,| or|, or) (?:an? )?([a-z]+))? card from your hand/;
/**
 * "Enters tapped [unless …]" in one sentence, as a form Game#_entersTapped decides: { kind: 'always' | 'reveal' (subs) |
 * 'pay_life' (n) | 'two_opps' | 'fast' (n: other lands or fewer) | 'legendary' | 'control' (sub, need) | 'if_lands' (n: other
 * lands, enters tapped if that many or more) | 'may_tapped' | 'not_your_turn' | 'early_turn' (n) | 'opp_lands' (n) | 'player_life' (n) | 'cond' (cond: a condition's words for the condition reader) |
 * 'unread' }.
 */
// T60: a static ability record the data holds with no effects whose whole sentence is a self rule the engine reads from the card
// text elsewhere: "This land enters tapped [unless …]" (Game#_entersTapped, etCard), "<name> / This creature can't be blocked."
// (rdr.unblockableSelf, Table#canBlock), "This spell can't be countered." (rdr.uncounterable, Table#uncounterable). The lock
// (playtest-card-lock.js partsOne) does not give such a record the part words:static.
function selfStaticRead(text, def) {
  const t = selfWords(String(text || '').replace(/\s*\([^)]*\)\s*$/, ''), def).trim().replace(/\.$/, '');
  if (!t || /[.;]/.test(t)) return false;
  // the same sentence filed as a card-level restriction (def.restrictions): that entry's own part reads it (words:restriction:<kind> if not)
  if ((def && def.restrictions || []).some(r => r && lc(r.text).trim() === lc(text).trim())) return true;
  // e2 (Jeska, Thrice Reborn: "Jeska, Thrice Reborn can be your commander." with no effects): a deck-building rule (DECK_RULE), nothing in play
  if (DECK_RULE.test(t)) return true;
  if (DRAFT_EFF.test(t)) return true;   // e3e415 (Agent of Acquisitions: "Draft this card face up." with no effects): a draft rule, nothing in play
  if (/^(?:~|this creature) can'?t be blocked$/.test(t)) return !!rdr(def).unblockableSelf;
  if (/^(?:this spell|~) can'?t be countered$/.test(t)) return !!rdr(def).uncounterable;
  // T326 day A (Shimmerdrift Vale): "As this land enters, choose a color." on a line of its own: cards.js drops the line and
  // Game#_entered makes the choice as it enters (the mana ability's "the chosen color" reads it)
  if (/^as (?:this [a-z ]*?|~) enters(?: the battlefield)?, choose a colou?r$/.test(t)) return true;
  if (/^(?:this [a-z]+|~) enters? (?:the battlefield )?tapped\b/.test(t)) { const r = etCard({ text }, def); return !!(r && r.self && !r.unread && r.form !== 'unread'); }
  return false;
}
function entersTappedForm(text, defText) {
  const t = lc(/^if you don'?t\b/i.test(String(text || '').trim()) ? (defText || text) : text);
  // t326 (Theorist's Sanctum): "As this land enters, you may behold a Jace. If you don't, this land enters tapped." (701.66a: a Jace you
  // control or a Jace card revealed from your hand; first, as its reminder names a reveal from hand too)
  let m = /\byou may behold an? ([a-z]+)\. if you don'?t, (?:this land|it) enters tapped\b/.exec(t);
  if (m) return { kind: 'behold', subs: [m[1]] };
  m = ET_REVEAL.exec(t);
  if (m) return { kind: 'reveal', subs: m.slice(1).filter(Boolean) };
  if ((m = /you may pay (\d+) life/.exec(t))) return { kind: 'pay_life', n: +m[1] };
  if (/unless you have two or more opponents/.test(t)) return { kind: 'two_opps' };
  if ((m = /unless you control (two|three) or fewer other lands/.exec(t))) return { kind: 'fast', n: { two: 2, three: 3 }[m[1]] };
  if (/unless you control a legendary creature\b/.test(t)) return { kind: 'legendary' };
  // "unless you control a Plains or an Island" (check lands): any one of the listed subtypes; "Plains" is already singular.
  if ((m = /unless you control (?:an? |two or more |three or more )?(?:other )?([a-z]+(?:,? or (?:an? )?[a-z]+)*)/.exec(t))) {
    const subs = m[1].split(/,? or (?:an? )?/).map(w => (w === 'plains' ? w : w.replace(/s$/, '')));
    return { kind: 'control', sub: subs[0], subs, need: /two or more/.test(t) ? 2 : /three or more/.test(t) ? 3 : 1 };
  }
  if ((m = /if you control (two|three|four) or more other lands/.exec(t))) return { kind: 'if_lands', n: { two: 2, three: 3, four: 4 }[m[1]] };
  // P44: Eddymurk Crab "enters tapped if it's not your turn"; Starting Town "unless it's your first, second, or third turn of the
  // game"; the Turbulent lands "unless your opponents control eight or more lands" (all opponents' lands together).
  if (/enters tapped if it'?s not your turn\.?$/.test(t.trim())) return { kind: 'not_your_turn' };
  if (/unless it'?s your first, second, or third turn of the game/.test(t)) return { kind: 'early_turn', n: 3 };
  // The Innistrad horror lands (Razortrap Gorge): "unless a player has 13 or less life" (any player still in the game, you too).
  if ((m = /unless a player has (\d+) or less life/.exec(t))) return { kind: 'player_life', n: +m[1] };
  if ((m = /unless your opponents control (\w+) or more lands/.exec(t)) && (NUM[m[1]] != null || /^\d+$/.test(m[1]))) return { kind: 'opp_lands', n: NUM[m[1]] != null ? NUM[m[1]] : +m[1] };
  // mix22 (Callidus Assassin: "Polymorphine — You may have this creature enter tapped as a copy …"): an ability word before it
  if (/^(?:[a-z'’ -]+ [\u2014—] )?you may have (this|it|~)[a-z ]* enter tapped\b/.test(t.trim())) return { kind: 'may_tapped' };
  if ((m = /\bunless (.+?)\.?$/.exec(t.split('\n')[0]))) return { kind: 'cond', cond: 'if ' + m[1], text: String(text || '') };
  // Slumbering Trudge: "If X is 2 or less, it enters tapped" (X as it was cast: 0 when it was not cast, 107.3b)
  if ((m = /\bif x is (\d+) or less, (?:it|this [a-z]+|~) enters tapped\b/.exec(t))) return { kind: 'x_le', n: +m[1] };
  if (/unless|you may|if /.test(t)) return { kind: 'unread', text: String(text || '') };
  return { kind: 'always' };
}
/**
 * "Cast this spell only during …" (a card's cast_timing restriction, P44): { turn: 'yours' | 'opp' | null, when, step, attacked }
 * or { unread } for words not read; null when it is not a timing ("cast this spell only if …" is cast_only_if). `when`:
 * 'combat' | 'before_blockers' (in combat, before blockers are declared) | 'after_blockers' | 'declare_attackers' |
 * 'declare_blockers' | 'before_damage' (this turn, before its combat damage step) | 'after_combat' | 'before_attackers' (this
 * turn, before attackers are declared) | 'turn_before_blockers' ("before blockers are declared", "before combat or during combat
 * before blockers are declared") | 'after_upkeep' | null; step 'upkeep' | 'end'; attacked: "and only if you've been attacked this step".
 * Game#castTimingWhy decides from these fields.
 */
const TIMING = [
  [/^during combat before blockers are declared/, { when: 'before_blockers' }],
  [/^during combat after blockers are declared/, { when: 'after_blockers' }],
  [/^during combat on your turn before blockers are declared/, { when: 'before_blockers', turn: 'yours' }],
  [/^during combat on an opponent'?s turn/, { when: 'combat', turn: 'opp' }],
  [/^during combat on your turn/, { when: 'combat', turn: 'yours' }],
  [/^during an opponent'?s turn,? before attackers are declared/, { when: 'before_attackers', turn: 'opp' }],
  [/^during an opponent'?s turn after their upkeep step/, { when: 'after_upkeep', turn: 'opp' }],
  [/^during combat/, { when: 'combat' }],
  [/^during the declare blockers step on an opponent'?s turn/, { when: 'declare_blockers', turn: 'opp' }],
  [/^during the declare blockers step/, { when: 'declare_blockers' }],
  [/^during your declare attackers step/, { when: 'declare_attackers', turn: 'yours' }],
  [/^during the declare attackers step and only if you'?ve been attacked this step/, { when: 'declare_attackers', attacked: true }],
  [/^during the declare attackers step/, { when: 'declare_attackers' }],
  [/^before the combat damage step/, { when: 'before_damage' }],
  [/^after combat/, { when: 'after_combat' }],
  [/^before attackers are declared/, { when: 'before_attackers' }],
  [/^before combat or during combat before blockers are declared/, { when: 'turn_before_blockers' }],
  [/^before blockers are declared/, { when: 'turn_before_blockers' }],
  [/^during an opponent'?s upkeep/, { step: 'upkeep', turn: 'opp' }],
  [/^during your upkeep/, { step: 'upkeep', turn: 'yours' }],
  [/^during your end step/, { step: 'end', turn: 'yours' }],
  [/^during an opponent'?s turn/, { turn: 'opp' }],
  [/^during your turn/, { turn: 'yours' }],
];
function timingOf(text) {
  const t = lc(text).trim().replace(/\s*\([^)]*\)/g, '');
  const m = /^cast this spell only ((?:during|before|after)\b.*?)\.?$/.exec(t);
  if (!m) return null;
  for (const [re, f] of TIMING) { const x = re.exec(m[1]); if (x && x[0].length === m[1].length) return Object.assign({ turn: null, when: null, step: null, attacked: false }, f); }
  return { unread: text };
}
// The words that say when an activated or keyword ability may be activated (read by read/activated.js, rd.t), filed by the data
// as a card's cast_timing: "Activate only as a sorcery", "Equip only as a sorcery", "Craft only as a sorcery" …
const ACT_TIMING = /^(activate|equip|craft|reconfigure|unearth|scavenge|station|boast|exhaust|channel|eternalize|embalm|transmute|outlast|fortify)\b[^.]* only\b/;
function printed(def) {
  const text = String(def.text || ''), face = String(def.faceText || def.text || ''), noQuotes = text.replace(/["“][^"”]*["”]/g, '');
  const noRem = text.replace(/\([^)]*\)/g, '');
  const name = String(def.name || '').split(' // ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // (A86: a list with commas "Instant, sorcery, and Dragon spells" (Taigam); the spells picked out by flash, mana value or power
  // (Cunning Nightbonder, Thryx, Spellbreaker Behemoth); "… you cast … cost {1} less to cast and can't be countered")
  const ucm = /((?:[a-z]+(?:(?:, (?:and |or )?| and | or )[a-z]+)* )?)spells (with flash )?you (?:control|cast)(?: with (mana value|power) (\d+) or (greater|less))?(?: cost \{\d+\} less to cast and)? can'?t be countered/i.exec(text);
  const glob = /(?:^|\n|\. )((?:non[a-z]+ )?(?:creatures|artifacts|lands|permanents)(?: and (?:creatures|artifacts|lands))?(?: with(?:out)? [a-z]+)?) don'?t untap during their controllers'? untap steps?/i.exec(text);   // (t326 Energy Storm: "creatures with flying")   // (e2: "creatures without flying", Mudslide: Game#_untapLocks)
  const pw = /\bthis creature can'?t be blocked by creatures with power (\d+) or less\b/i.exec(face);
  // P54d: "You may choose not to untap this artifact / <name> during your untap step" (Game#untapStep asks pilot.chooseKeepTapped)
  const mnu = new RegExp('(?:^|\\n)you may choose not to untap (?:this (?:artifact|creature|land|permanent)|' + name + '|' + name.split(/,| of | the /)[0] + ') during your untap step\\.?(?:\\n|$)', 'i').test(face);
  // Only the restrictions that are this permanent's own "enters tapped" (P44 cardRead): not a lock on others' permanents, not an
  // effect's or a keyword reminder's words the data also filed as the card's rule (Frontier Guide, Turncoat Kunoichi, Narfi).
  const hasK = k => (def.restrictions || []).some(r => r.kind === k);
  const et = (def.restrictions || []).filter(r => r.kind === 'enters_tapped' && cardRead(r, def).self).map(r => r.text);
  if (!et.length) for (const rec of def.replacements || []) if (/enters? (the battlefield )?tapped/i.test(rec.a.text || '') && !/\b(opponents?|players?) control enter/i.test(rec.a.text || '') && !locksIn(rec.a.text || '').some(l => l.kind === 'enter_tapped') && !othersEnterTapped(rec.a.text)) et.push(rec.a.text);
  if (!et.length) for (const rec of def.statics || []) if (/^(this \w+|it) enters? (the battlefield )?tapped/i.test(String(rec.a.text || '').trim())) et.push(rec.a.text);
  return {
    mayNotUntap: mnu || undefined,
    // (a sentence under "As long as …" is a conditional lock: not read here, so Conqueror's Flail no longer silences opponents unequipped)
    locks: (() => { const lines = (staticLines(def.text) || (def.statics || []).map(r => r.a.text || '').join('\n')).split(/\n|(?<=\.) /);
      const ls = locksIn(lines.filter(x => (!/^as long as\b/i.test(x.trim()) || /^as long as [a-z ,'~-]+? is (?:tapped|untapped), other permanents enter (?:tapped|untapped)\.?$/i.test(x.trim()) || /^as long as you'?re the monarch, [^.]* can'?t attack you\b/i.test(x.trim()) || /^as long as (?:this creature|~) is attacking, defending player can'?t cast spells\.?$/i.test(x.trim()) || SELF_STATE_TAX.test(x.trim()) || SELF_FLOOR.test(x.trim()) || selfTappedCap(x.trim(), def))).join('\n'));
      // T73: "As long as this Equipment is attached to a creature, <lock>" (Conqueror's Flail): the lock with `attached`, which
      // Table#locksOn applies only while the Equipment is attached
      for (const x of lines) if (ATTACHED_LOCK.test(x.trim())) for (const l of locksIn(x.trim().replace(ATTACHED_LOCK, ''))) ls.push(Object.assign({}, l, { attached: true }));
      return ls; })(),
    // P44b: a card whose data files its blocking rule (def.restrictions cant_block / cant_be_blocked) is read by blkCard /
    // attCard and Table#cardBlockWhy; these words-only flags are for cards without such an entry ("can't block unless …"
    // was read as never blocking: Goblin Goon, Felhide Brawler).
    // (K5: reminder text is not the card's rule: unleash's "(… It can't block as long as it has a +1/+1 counter on it.)" is Table#canBlock's)
    // (T132: words in quotation marks are an ability the card GIVES, a token's or a creature's: Baboon Spirit, Relic Robber and
    // Pursued Whale make tokens "can't block" and could not block themselves)
    cantBlockSelf: !hasK('cant_block') && /can'?t block\b/i.test(unquoted(text).replace(/\([^)]*\)/g, '').replace(SELF_STATE_TAX_G, '')) && !/can'?t block (creatures|more)/i.test(unquoted(text)),
    unblockableSelf: !hasK('cant_be_blocked') && !def.levelUp && /can'?t be blocked\.?(\n|$)/i.test(unquoted(text)),          // a leveler's is a level-gated keyword (k7e.js)
    blockedPowerLe: pw && !hasK('cant_be_blocked') ? +pw[1] : null,
    // T49: "Enchanted creature can block only creatures with flying." (Stratus Walk, Air Bladder): the host (Table#canBlock)
    blockOnlyFliersEnch: /(?:^|\n)enchanted creature can block only creatures with flying\.?(?:\n|$)/i.test(face) || undefined,
    // T49 (508.1c): "This creature can only attack alone" (Master of Cruelties: its card rule, otherCard), "Enchanted creature
    // [gets +N/+N and] can only attack alone / can't attack alone" (Errantry, Sightless Brawler bestowed): the host's whole
    // declaration (Table#cardRules 'atk', Game#attackAllBad)
    // T326: "Enchanted creature can't block creatures you control." (Spectral Grasp): the Aura's controller's attackers (fitsSpec ctlSrc)
    enchBlkPow: (m => (m ? { who: 'enchanted', not: { any: [{ powerGeTough: true }] }, text: m[0].trim() } : undefined))(/(?:^|\n)enchanted creature can'?t block creatures with power equal to or greater than the enchanted creature'?s toughness\.?(?=\n|$)/i.exec(face)),
    // c5c34c (Burden of Proof): "Enchanted creature gets +2/+2 as long as it's a Detective you control. Otherwise, it has base power and
    // toughness 1/1 and can't block Detectives.": no blocking a creature of that subtype, while the host is not one the Aura's controller
    // controls (Table#cardRules: hostSubYou)
    burdenBlk: (m => (m ? { who: 'enchanted', not: { any: [{ sub: m[2].toLowerCase() }] }, hostSubYou: m[1].toLowerCase(), text: "can't block " + m[2] + 's' } : undefined))(/(?:^|\n)enchanted creature gets \+\d+\/\+\d+ as long as it'?s an? ([a-z]+) you control\. otherwise, it has base power and toughness \d+\/\d+ and can'?t block ([a-z]+?)s\.?(?=\n|$)/i.exec(face)),
    enchBlk: (m => (m ? { who: 'enchanted', not: { any: [{ ctlSrc: true }] }, text: m[0].trim() } : undefined))(/(?:^|\n)enchanted creature can'?t block creatures you control\.?(?=\n|$)/i.exec(face)),
    enchAtk: (m => (m ? (m[1] ? { who: 'enchanted', onlyAlone: true, text: m[0].trim() } : { who: 'enchanted', alone: true, text: m[0].trim() }) : undefined))(/(?:^|\n)enchanted creature (?:gets [+-]\d+\/[+-]\d+ and )?(?:(can only attack alone)|can'?t attack alone)\.?(?=\n|$)/i.exec(face)),
    // T129 (509.1a): "This creature can block any number of creatures." held only as a card entry (Guardian of the Gateless,
    // Palace Guard): Table#blockCap
    blockAnySelf: new RegExp('(?:^|\\n)(?:this creature|' + name + ') can block any number of creatures\\.?(?:\\n|$)', 'i').test(face) || undefined,
    // c5 (Aetherflame Wall): "This creature can block creatures with shadow as though they didn't have shadow." (Table#canBlock)
    blockShadow: new RegExp('(?:^|\\n)(?:this creature|' + name + ") can block creatures with shadow as though (?:they didn'?t have shadow|it had shadow)\\.?(?:\\n|$)", 'i').test(face) || undefined,
    // (T326: a token's one-line text, "Flying. This token can block only creatures with flying." (Faerie Slumber Party): its own sentence)
    blockOnlyFliers: !hasK('cant_block') && new RegExp('(?:^|\\n|\\. )(?:this creature|this token|' + name + ') can block only creatures with flying\\.?(?:\\n|$)', 'i').test(face),
    cowards: /cowards can'?t block warriors/i.test(text),
    sidar: /creatures your opponents control without flying or reach can'?t block creatures with power 2 or less/i.test(text),
    // "This spell can't be countered." / "<its name> can't be countered." — the card itself (Hexing Squelcher has both this and the next).
    // (or only in the data's restriction: Howlpack Piper's front-face line is missing from its text)
    uncounterable: new RegExp("(?:^|\\n|\\. )(?:this spell|" + name + ") can'?t be countered", 'i').test(text) || (def.restrictions || []).some(r => r.kind === 'cant_be_countered' && /^this spell can'?t be countered\.?(?:\s*\([^)]*\))?$/i.test(String(r.text || '').trim())),
    spellsUncounterable: ucm ? uncSpec(ucm[1], ucm) : null,
    // T326: "Hellbent — If you have no cards in hand, this spell can't be countered and the damage can't be prevented." (Demonfire):
    // the condition (read/branch.js), asked as a counter tries it (Table#uncounterable); the damage's half is read/damage.js noPreventIf
    uncounterableIf: (m => { if (!m) return undefined; const c = { text: 'if ' + m[1].toLowerCase() }, B = require('./branch'); return B.isRead(c) && B.read(c).k !== 'text' ? c.text : undefined; })(/(?:^|\n)(?:[a-z ]+ — )?if ([^,.]+), this spell can'?t be countered(?: and the damage can'?t be prevented)?\.?(?=\n|$)/i.exec(text)),
    // Leyline of Lifeforce: "Creature spells can't be countered." (every player's spells of that kind; Table#uncounterable)
    spellsUncounterableAll: (m => (m ? uncSpec(m[1]) : null))(/(?:^|\n|\. )((?:[a-z]+(?:,? (?:and|or) [a-z]+)* )?)spells can'?t be countered\.?(?:$|\n)/i.exec(text)),
    // T99: "Spells and abilities can't be countered." (Spider-Punk): every player's spells AND activated / triggered abilities
    // (Table#uncounterable, effects.js counterItem, ward.js)
    allUncounterable: /(?:^|\n|\. )spells and abilities can'?t be countered\.?(?:$|\n)/i.test(noRem) || undefined,
    // P44c: a card whose data files the rule as cant_untap is read by untapCard (Game#_untapLocks); these words-only flags are
    // for cards without such an entry.
    untapGlobal: glob && !hasK('cant_untap') ? glob[1].toLowerCase() : null,
    // T123 (502.3): "Players / Your opponents / You can't untap more than <N> [nonbasic] <kind> during their / your untap
    // step(s)" (Static Orb, Winter Orb, Smoke, Damping Field, Mungha Wurm), optionally "As long as this <type> is untapped, ...":
    // Game#untapStep lets the untapping player choose which N of that kind untap (pilot.chooseUntapCapped).
    untapCaps: untapCapsOf(noQuotes),
    // (tw a3650 game 35: "Merieke Ri Berit doesn't untap during your untap step.", by its name: untapped each turn, her steal let go)
    untapSelf: !hasK('cant_untap') && new RegExp("(?:^|\\n|\\. )(?:this [a-z]+|~|it|" + (name || '~') + ") doesn'?t untap during your untap step", 'i').test(text),
    untapEnchanted: !hasK('cant_untap') && /enchanted (?:creature|permanent|artifact|land) (?:[^.\n]*? and )?doesn'?t untap during its controller'?s untap step/i.test(text),
    // T326 (Bewitching Leechcraft): the enchanted creature untaps in its controller's untap step only by removing a counter of that kind (Game#untapStep)
    untapPayEnch: ((/enchanted creature has "if this creature would untap during your untap step, remove an? ([+-]\d+\/[+-]\d+) counter from it instead\. if you do, untap it\.?"/i.exec(text) || [])[1]) || undefined,   // (undefined when absent: no new field on every card)
    // c5c34c (Freyalise's Winds): a permanent with a counter of that kind loses them all in its untap step instead of untapping (Game#untapStep)
    windUntap: ((/if a permanent with an? ([a-z]+) counter on it would untap during its controller'?s untap step, remove all \1 counters from it instead/i.exec(text) || [])[1]) || undefined,
    vow: /enchanted creature [^.]*can'?t attack you\b/i.test(text),
    // T33: Assault Suit, "Equipped creature … can't attack you or planeswalkers you control" (Game#mayAttackAt: the Equipment's controller)
    vowEquip: /(?:^|\n)equipped creature [^.]*can'?t attack you\b/i.test(text) || undefined,
    noMaxHand: /\byou have no maximum hand size\b/i.test(noQuotes),
    noMaxHandAll: /(?:^|\n|\. )(?:players have|each player has) no maximum hand size\b/i.test(noQuotes),   // Anvil of Bogardan, Folio of Fancies: every player's
    // Platinum Emperion: "Your life total can't change." (Game#lifeFrozen, 119.7-119.8)
    lifeFixed: !!def.isPermanent && /(?:^|\n|\. )your life total can'?t change\.?(?:\n|$| \()/i.test(staticLines(noQuotes)),
    byToughness: /(each creature you control|each creature) assigns combat damage equal to its toughness rather than its power/i.test(text),
    byToughnessGt: /each creature you control with toughness greater than its power assigns combat damage equal to its toughness rather than its power/i.test(text) || undefined,
    // T326 (Tapestry Warden): "Each creature you control with toughness greater than its power stations permanents using its toughness rather than its power" (filter.js station 'its power')
    stationByToughnessGt: /each creature you control with toughness greater than its power stations permanents using its toughness rather than its power/i.test(text) || undefined,
    selfByToughness: /^this creature assigns combat damage equal to its toughness rather than its power/im.test(text),
    anyByToughness: /assigns combat damage equal to its toughness/i.test(text),
    defAttack: /creatures you control can attack as though they didn'?t have defender/i.test(text),
    extraLand: /play (?:an?|one|two|three|four) additional lands? on each of your turns/i.test(text),
    anyEntersTapped: /enters tapped/i.test(text),
    // Mirror Box, Sakashima: Game#sba's legend rule (704.5j) skips this player's permanents. P54k: { all, scope, sub } (legendRuleOf).
    noLegendRule: legendRuleOf(text),
    // Necrodominance: "Your maximum hand size is five" (Game#maxHandSize).
    // P54d: "Your maximum hand size is reduced / increased by N" (Thought Eater, Trusted Advisor): added after the set size (Game#maxHandSize)
    maxHandDelta: (re => { let n = 0, m; while ((m = re.exec(text))) { const k = NUM[m[2].toLowerCase()] != null ? NUM[m[2].toLowerCase()] : +m[2]; if (Number.isFinite(k)) n += m[1].toLowerCase() === 'reduced' ? -k : k; } return n || undefined; })(/(?:^|\n)your maximum hand size is (reduced|increased) by (\w+)\.(?:\n|$)/gi),
    maxHandCounter: (/\byour maximum hand size is equal to the number of ([a-z]+) counters on this (?:enchantment|artifact|creature)\b/i.exec(text) || [])[1] || undefined,   // T326 (Midnight Oil): Game#maxHandSize
    // T326 (Cursed Rack): "The chosen player's maximum hand size is four." (the opponent chosen as it entered: Game#maxHandSize)
    maxHandChosen: (m => (m && NUM[m[1].toLowerCase()] != null ? NUM[m[1].toLowerCase()] : undefined))(/\bthe chosen player'?s maximum hand size is (\w+)\b/i.exec(text)),
    maxHand: (m => (m ? (NUM[m[1].toLowerCase()] != null ? NUM[m[1].toLowerCase()] : /^\d+$/.test(m[1]) ? +m[1] : null) : null))(/\byour maximum hand size is (\w+)\b/i.exec(text)),
    // T18 (606.3): Oath of Teferi, "You may activate the loyalty abilities of planeswalkers you control twice each turn rather than
    // only once." (Game#loyaltyOptions)
    // T24 (Forge Anew): "During your turn, you may activate equip abilities any time you could cast an instant." (Game#equipFlashNow)
    // and Leonin Shikari's, on any turn ('any')
    equipFlash: (m => (m ? (m[1] ? 'turn' : 'any') : undefined))(/(?:^|\n|\. )(during your turn, )?you may activate equip abilities any time you could cast an instant\./i.exec(text)),
    // T32 (Teferi, Master of Time; 606.3): "You may activate loyalty abilities of ~ on any player's turn any time you could cast an
    // instant." Its own loyalty abilities only (Game#instantLoyalty(obj), live/legal.js); once a turn still holds (Game#loyKey).
    selfInstantLoyalty: (() => { const short = String(def.name || '').split(/,| \/\/ /)[0].trim().toLowerCase();
      const t = lc(def.text).split(short).join('~');
      // T201: "As long as ~ entered this turn, you may activate her loyalty abilities any time you could cast an instant." (The Wandering Emperor): 'entered'
      if (/(?:^|\n|\. )as long as (?:~|this planeswalker) entered this turn, you may activate (?:her|his|its|their) loyalty abilities any time you could cast an instant\./.test(t)) return 'entered';
      return /(?:^|\n|\. )you may activate loyalty abilities of (?:~|this planeswalker) on any player'?s turn any time you could cast an instant\./.test(t) || undefined; })(),
    pwTwice: /(?:^|\n|\. )you may activate the loyalty abilities of planeswalkers you control twice each turn rather than only once\./i.test(text),
    // trip3 (Urza, Planeswalker): "You may activate the loyalty abilities of ~ twice each turn rather than only once." its own (Game#loyaltyOptions)
    pwTwiceSelf: (() => { const short = String(def.name || '').split(/,| \/\/ /)[0].trim().toLowerCase(); if (!short) return undefined;
      return /(?:^|\n|\. )you may activate the loyalty abilities of ~ twice each turn rather than only once\./.test(lc(def.text).split(short).join('~')) || undefined; })(),
    // Flickering Ward: "This effect doesn't remove this Aura" (table.js protTexts, 704.5m).
    keepsAura: /this effect doesn'?t remove/i.test(text),
    // T326 Skullbriar: "Counters remain on ~ as it moves to any zone other than a player's hand or library." (Game#move)
    keepCounters: new RegExp("(?:^|\\n)counters remain on (?:this creature|" + name + "|" + name.split(',')[0] + ") as it moves to any zone other than a player'?s hand or library", 'i').test(text) || undefined,   // (absent when false: every other card's reading unchanged)
    // Spelunking: "Lands you control enter untapped" (Game#rules landsUntapped).
    landsUntapped: /(?:^|\n|\. )lands you control enter untapped/i.test(text),
    // Questing Beast: "Combat damage that would be dealt by creatures you control can't be prevented." (table.js preventsCombat)
    // Tatterkite: "This creature can't have counters put on it." (Game#putCounters)
    // P54k: Blossombind, "Enchanted creature [can't become untapped and] can't have counters put on it." (Table#counterBanWhy)
    noCountersEnchanted: /(?:^|\n|\. )enchanted creature (?:[a-z' ]+ and )?can'?t have counters put on it\./i.test(text),
    // T326 (Rasputin Dreamweaver): "Rasputin can't have more than seven dream counters on it." (Game#putCounters): { kind, n }
    ctrCap: (m => (m && NUM[m[1]] != null ? { kind: m[2].toLowerCase(), n: NUM[m[1]] } : undefined))(new RegExp("(?:^|\\n)(?:this creature|this permanent|" + name + "|" + name.split(',')[0] + "|" + name.split(/[ ,]/)[0] + ") can'?t have more than (\\w+) ([a-z+/-]+) counters on (?:it|her|him)\\.", 'i').exec(text)),
    noCountersSelf: new RegExp("(?:^|\\n)(?:this creature|" + name + ") can'?t have counters put on (?:it|her|him)", 'i').test(text),
    // Giant Ox: "This creature crews Vehicles using its toughness rather than its power." (Game#crewPower)
    crewByToughness: /(?:crews vehicles|saddles mounts and crews vehicles|crews vehicles and saddles mounts) using its toughness rather than its power/i.test(text),
    // T326: "This creature saddles Mounts and crews Vehicles as though its power were 2 greater." filed as a restriction (Deathless
    // Pilot): the bonus Game#crewPower adds when no pump reading already holds it (read/pump.js crewBonus)
    crewBonus: (m => (m ? +m[1] : undefined))(/(?:^|\n)this creature (?:saddles mounts and )?crews vehicles(?: and saddles mounts)? as though its power were (\d+) greater/i.exec(text)),
    // Immerwolf: "Non-Human Werewolves you control can't transform." (Game#transform)
    noTransform: (m => (m ? { nonHuman: !!m[1], sub: m[2].toLowerCase().replace(/ves$/, 'f').replace(/s$/, '') } : null))(/(?:^|\n)(non-human )?([a-z]+) you control can'?t transform/i.exec(text)),
    // T33: Ancient Adamantoise, "Damage isn't removed from this creature during cleanup steps." (514.2: Table#cleanup, Game's own
    // cleanup keep its marked damage)
    keepsDamage: new RegExp("(?:^|\\n)damage isn'?t removed from (?:this creature|" + name + ") during cleanup steps\\.?(?:$|\\n)", 'i').test(text) || undefined,
    // T33: Fear of Sleep Paralysis, "Stun counters can't be removed from permanents your opponents control." (122.1d: Game#untap's
    // stun replacement leaves the counter and the permanent stays tapped)
    stunStays: /(?:^|\n)stun counters can'?t be removed from permanents your opponents control\.?(?: \([^)]*\))?(?:$|\n)/i.test(text) || undefined,
    // Weathered Sentinels: "can attack players who attacked you during their last turn as though it didn't have defender" (Game#mayAttackAt)
    defAttackers: /can attack players who attacked you during their last turn as though it didn'?t have defender/i.test(text),
    // e2 (Pramikon, Sky Rampart): "Each player may attack only the nearest opponent in the chosen direction and planeswalkers
    // controlled by that opponent." (Game#dirBans; the direction chosen as it enters: read/choose.js 'direction')
    nearestDir: /(?:^|\n)each player may attack only the nearest opponent in the chosen direction and planeswalkers controlled by that opponent\.?(?:$|\n)/i.test(text) || undefined,
    // Elvish Refueler: "During your turn, as long as you haven't activated an exhaust ability this turn, you may activate
    // exhaust abilities as though they haven't been activated." (Game#activatable)
    exhaustAgain: /during your turn, as long as you haven'?t activated an exhaust ability this turn, you may activate exhaust abilities as though they haven'?t been activated/i.test(text),
    // "Damage can't be prevented" (Sunspine Lynx, Questing Beast): read/prevent_damage.js readUnprev, def.rdUnprev (P22b)
    // The Aetherspark: "As long as … is attached to a creature, … can't be attacked" (Game#attackable).
    // Block requirements ("must be blocked if able", "blocks it if able", "all creatures able to block it do so"): Game#audit
    // records them unless every one is read (blockReqRead, set by parse).
    blockReq: (m => (m ? m[0].trim() : null))(/\bmust be blocked\b|\bblocks? (?:it|this creature|[^.,]{1,40}) (?:this turn |this combat |each combat )?if able\b|\bable to block [^.]{1,60} do so\b/i.test(noRem) ? /[^.\n]*(?:must be blocked|if able|do so)[^.\n]*/i.exec(noRem) : null),   // T4: reminder text is not a rule (provoke's is its keyword's: cards.js keywordTriggers)
    noAttackAttached: /as long as [^.]+ is attached to a creature, [^.]+ can'?t be attacked/i.test(text),
    entersTapped: et.length ? et.map(x => entersTappedForm(x, def.text)) : null,
  };
}
// ── card-level restrictions (def.restrictions: { kind, text }), P44 ──────────────────────────────────────────────────
// r.rd = { key, k, unread?, … } per entry. The lock (scripts/playtest-card-lock.js partsOf) gives a card whose entry is unread
// the part words:restriction:<kind>. Kinds not read here yet are unread as a whole ('kind not read').
const esc = s => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unquoted = t => String(t || '').replace(/"[^"\n]*"|“[^”\n]*”/g, ' ');
function selfWords(text, def) {
  let t = lc(text).trim();
  const full = lc(String((def && def.name) || '').split(' // ')[0]), short = full.split(',')[0];
  if (full) t = t.replace(new RegExp('(?<!non-?)\\b' + esc(full) + '\\b', 'g'), '~');   // (T132: "non-Spirit" on a token named Spirit is the type)
  if (short && short !== full) t = t.replace(new RegExp('^' + esc(short) + '\\b'), '~');
  return t;
}
// "This land / ~ enters tapped …", "As this land enters, you may pay …", "If you control two or more other lands, this land
// enters tapped", "If you don't, this land enters tapped" (the reveal before it), "You may have this land enter tapped".
const ET_SELF = /^(?:(?:this [a-z]+\b|~)[^.]*?\benters? (?:the battlefield )?tapped|as (?:this [a-z]+|~) enters\b|if you (?:control|don'?t)\b[^.]*\b(?:this [a-z]+|~|it) enters? (?:the battlefield )?tapped|you may have (?:this [a-z]+|~) enter tapped|if x is [^.]*\bit enters tapped)/;
function etCard(r, def) {
  const text = String(r.text || ''), t = selfWords(text, def);
  const lk = locksIn(text).find(l => l.kind === 'enter_tapped');
  if (lk) return { form: 'lock', lock: lk };                                        // Game#move reads Table#locked('enter_tapped')
  if (ET_SELF.test(t)) {
    const f = entersTappedForm(text, def && def.text);
    const out = { self: true, form: f.kind, f };
    if (f.kind === 'unread') out.unread = text;
    else if (f.kind === 'cond' && !require('./branch').isRead({ text: f.cond })) out.unread = text;
    else if (f.kind === 'may_tapped' && /\bas a copy\b/.test(t)) { const cr = require('./copy_permanent').enterOf(text, def); if (!cr || cr.unread || !cr.tapped) out.unread = text; else { out.form = 'by'; out.by = 'clone'; } }    // Echoing Deeps: a clone choice; T178: tapped only as the copy (Game#_entered k.tapped), read by read/copy_permanent.js
    return out;
  }
  // The words of a keyword's reminder (sneak: "It enters tapped and attacking") or of an effect the card's abilities hold ("put
  // it onto the battlefield tapped"): read by that keyword's or effect's own part, not a rule of this card.
  const w = lc(text).replace(/\.$/, '').trim();
  if (w && /\([^)]*\)/.test(String(def && def.text || '')) && (String(def.text).match(/\([^)]*\)/g) || []).some(p => lc(p).includes(w))) return { form: 'by', by: 'keyword' };
  const abil = [].concat(def && def.abilities || [], def && def.gyAbilities || [], def && def.handAbilities || []).map(a => a && (a.a || a)).filter(Boolean);
  if (w && abil.some(a => (a.effects || []).length && lc(a.text).includes(w))) return { form: 'by', by: 'effect' };
  return { unread: text || '(no words)' };
}
// "This spell can't be countered" (the card itself: def.rdr.uncounterable), "<kind> spells you control can't be countered"
// (Rhythm of the Wild: rdr.spellsUncounterable), "<kind> spells can't be countered" (Leyline of Lifeforce: every player's,
// rdr.spellsUncounterableAll). Table#uncounterable reads those fields. A condition before it (hellbent, "if you revealed …") or
// abilities too (Spider-Punk) is not read.
function uncCard(r, def) {
  const t = selfWords(r.text, def).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''), p = rdr(def);
  if (/^(?:this spell|~) can'?t be countered$/.test(t) && p.uncounterable) return { form: 'self' };
  if (/^(?:[a-z ]+ — )?if [^,.]+, this spell can'?t be countered(?: and the damage can'?t be prevented)?$/.test(t) && p.uncounterableIf) return { form: 'self_if', cond: p.uncounterableIf };   // T326 (Demonfire)
  if (/^[a-z ,]*spells you control can'?t be countered$/.test(t) && p.spellsUncounterable && !p.spellsUncounterable.unread) return { form: 'yours', spec: p.spellsUncounterable };
  if (/^[a-z ,]*spells can'?t be countered$/.test(t) && p.spellsUncounterableAll && !p.spellsUncounterableAll.unread) return { form: 'all', spec: p.spellsUncounterableAll };
  if (/^spells and abilities can'?t be countered$/.test(t) && p.allUncounterable) return { form: 'all_abilities' };
  return { unread: r.text || '(no words)' };
}
function timingCard(r, def) {
  const text = String(r.text || ''), t = selfWords(text, def).replace(/\s*\([^)]*\)/g, '').trim();
  const tm = timingOf(text);
  if (tm) return tm.unread ? { timing: null, unread: text } : { form: 'cast', timing: tm };
  // T129: "You may cast this spell as though it had flash if <state>" / "If <state>, you may cast this spell as though it had
  // flash" / "This spell has flash as long as <state>" (Illusion Spinners, Crashing Tide, Graveyard Shift): a state the branch
  // reader evaluates (Game#flashOk, F.condition as it is cast). A condition on the spell's own choices (its targets, X) is unread.
  { const w = lc(text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
    const m = /^you may cast this spell as though it had flash if (.+)$/.exec(w) || /^if (.+), you may cast this spell as though it had flash$/.exec(w) || /^this spell has flash as long as (.+)$/.exec(w);
    // T175: "… as though it had flash if it targets a commander" on an Aura (Timely Ward): Game#flashOk asks whether a commander
    // could be its target; cast at instant speed, its target is only a commander (Game#enchantHosts with obj.flashOnly)
    if (m && /^it targets a commander$/.test(m[1]) && def && (def.subLc || []).includes('aura')) return { form: 'flash_if', timing: null, flashTarget: 'commander' };
    // e2 (Flash Photography): "… as though it had flash if it targets a permanent you control" (a spell with one target): Game#flashOk
    // asks whether you control a permanent; cast at instant speed only so, its target is one of yours (Game#cast pre.flashYours, legalTarget)
    if (m && /^it targets a permanent you control$/.test(m[1]) && def && !def.isPermanent) return { form: 'flash_if', timing: null, flashTarget: 'yours' };
    // T326 (Molten Exhale): "… as though it had flash if you behold a Dragon as an additional cost to cast it": Game#flashOk asks
    // whether there is one to behold (Game#beholdCands), Game#cast beholds it when the spell is cast at a time a sorcery could not be
    { const bm = m && /^you behold an? ([a-z]+) as an additional cost to cast it$/.exec(m[1]); if (bm) return { form: 'flash_if', timing: null, flashBehold: bm[1] }; }
    // T326 (Tegwyll's Scouring): "… as though it had flash by tapping three untapped creatures you control with flying in addition to
    // paying its other costs": Game#flashOk asks for that many, Game#cast taps them when it is cast at a time a sorcery could not be
    { const tm = /^you may cast this spell as though it had flash by tapping (two|three|four|five|\d+) untapped creatures you control with ([a-z]+) in addition to paying its other costs$/.exec(w);
      const tn = tm ? (WORD_N[tm[1]] != null ? WORD_N[tm[1]] : +tm[1]) : null; if (tm && tn > 0) return { form: 'flash_if', timing: null, flashTap: { n: tn, kw: tm[2] } }; }
    // T221: "… as though it had flash if X is 3 or less" (Silver Scrutiny): at instant speed X is capped (Game#castable flashXOf)
    { const xm = m && /^x is (\w+) or less$/.exec(m[1]), n = xm && WORD_N[xm[1]] != null ? WORD_N[xm[1]] : xm && /^\d+$/.test(xm[1]) ? +xm[1] : null; if (n != null) return { form: 'flash_if', timing: null, flashX: n }; }
    // T214: "… as though it had flash if you pay {2} more to cast it" is the card's alternative line (read/cost.js flashMore)
    if (m && /^you pay (?:\{[^}]+\})+ more to cast it$/.test(m[1]) && require('./cost').flashMore(def)) return { form: 'by', by: 'cost:alternative', timing: null };
    if (m && !/\b(?:it targets|targets|x is|this spell|it'?s cast)\b/.test(m[1])) { const B = require('./branch'), c = { text: 'if ' + m[1] }; if (B.isRead(c) && B.read(c).k !== 'text') return { form: 'flash_if', timing: null, flashCond: c.text }; }
    if (m) return { timing: null, unread: text }; }
  // Jace Reawakened, Serra Avenger: "You can't cast ~ during your first, second, or third turns of the game."
  if (/^you can'?t cast ~ during your first, second, or third turns of the game\.?$/.test(t)) return { form: 'cast', timing: { turn: null, when: null, step: null, attacked: false, notEarly: 3 } };
  if (ACT_TIMING.test(t)) {
    const RA = require('./activated'), w = t.replace(/\.$/, '');
    const abil = [].concat(def && def.abilities || [], def && def.gyAbilities || [], def && def.handAbilities || []).map(a => a && (a.a || a)).filter(a => a && (a.kind === 'activated' || a.kind === 'mana' || a.cost));
    const kwd = /^([a-z]+)/.exec(t)[1];
    if (abil.some(a => lc(a.text).includes(w) && !(RA.read(a, def) || {}).unread)) return { form: 'by', by: 'activated', timing: null };
    if (kwd !== 'activate' && def && def.keywords && def.keywords.has && [...def.keywords.keys()].some(k => lc(k) === kwd)) return { form: 'by', by: 'keyword:' + kwd, timing: null };
    return { timing: null, unread: text };
  }
  return { timing: null, unread: text };
}
// ── cast_only_if (P44c) ─────────────────────────────────────────────────────────────────────────────────────────
// The data files under cast_only_if: (a) "Cast this spell only if <cond>" / "You can't cast ~ unless|if <cond>" / "You may cast
// a legendary sorcery only if …" (205.4e): { form: 'cond', when: { on, branch } } (Game#castOnlyIfWhy decides it before the
// spell is cast: filter.condition with ctx.beforeCast, so "another spell this turn" does not count this one); (b) a casting
// time ("… only during the declare attackers step and only if you've been attacked this step"): { form: 'timing', timing }
// (Game#castTimingWhy); (c) "you can't cast this spell unless you have legal choices for all its targets": { form: 'targets' };
// (d) a copy of an additional cost line (read/cost.js pays it) or of an activated ability's "Activate only …" (read/activated.js
// reads it from the ability): { form: 'by' }. The rest is unread.
const ONLY_IF_ADDL = /^as an additional cost to cast this spell\b/;
// The line is a copy of the card's additional cost when one of def.additional holds the whole line, or (the data often keeps
// only the cost) the words after "As an additional cost to cast this spell, " (Corrupted Conviction "sacrifice a creature";
// Bone Shards' two entries each hold "sacrifice a creature or discard a card"). read/cost.js reads and pays that entry and
// marks what it cannot read (words:cost:additional), so the line itself is read by the cost part.
function addlCopy(text, def) {
  const norm = x => lc(x).trim().replace(/\.$/, '').trim();
  const whole = norm(text), tail = whole.replace(/^as an additional cost to cast this spell,\s*/, '');
  const acs = (def && def.additional || []).map(ac => norm(ac.text));
  return acs.some(a => a === whole || (!!a && a === tail)) || (acs.length > 1 && acs.join(' and ') === tail)   // Ruthless Disposal: "discard a card and sacrifice a creature", two entries
    || (acs.length > 1 && acs.join(' or ') === tail);   // T326 (Bayou Groff): "sacrifice a creature or pay {3}", its pieces (read/cost.js orFromLine)
}
function onlyIfCard(r, def) {
  const text = String(r.text || '');
  const first = lc(String((def && def.name) || '').split(' // ')[0]).split(/[ ,]/)[0];
  // c5c34c (Ashaya's Enduring Bond): the legendary sorcery rule filed as the whole reminder "(You may cast a legendary sorcery only if …)": its words
  const text0 = /^\(you may cast a legendary sorcery only if [^()]*\)\.?$/i.test(text.trim()) ? text.trim().replace(/^\((.*)\)\.?$/, '$1') : text;
  let t = selfWords(text0, def).replace(/\s*\([^)]*\)/g, '').replace(/^[a-z0-9' ]+ — /, '').trim().replace(/\.$/, '');
  if (first) t = t.replace(new RegExp("^you can'?t cast " + esc(first) + '\\b'), "you can't cast ~");   // "You can't cast Rakdos unless …"
  if (ONLY_IF_ADDL.test(t) && (def && def.additional || []).some(ac => lc(ac.text).trim().replace(/\.$/, '') === lc(text).trim().replace(/\.$/, ''))) return { form: 'by', by: 'cost' };
  if (ONLY_IF_ADDL.test(t) && /^as an additional cost to cast this spell, put a card an opponent owns from exile into that player'?s graveyard$/.test(t) && addlCopy(text, def)) return { form: 'by', by: 'cost' };   // c5c34c (Processor Assault: the data keeps only the cost's tail)
  if (/^you can'?t cast this spell unless you have legal choices for all its targets$/.test(t)) return { form: 'targets' };
  if (/^(?:activate|only if)\b/.test(t)) {
    const RA = require('./activated');
    const abil = [].concat(def && def.abilities || [], def && def.gyAbilities || [], def && def.handAbilities || []).map(a => a && (a.a || a)).filter(a => a && (a.kind === 'activated' || a.kind === 'mana' || a.cost));
    if (abil.some(a => lc(a.text).includes(t) && !(RA.read(a, def) || {}).unread)) return { form: 'by', by: 'activated' };
    // the data's ability words without this sentence (Temple of the Dead: "{2}{B}, {T}: Transform this land.", its "Activate
    // only if a player has one or fewer cards in hand and only as a sorcery." filed here): read when the one activated ability
    // already carries each "if" of it as a condition of its own timing (read/activated.js t.conds; Game#activatable checks them)
    { const ifs = ('only ' + t.replace(/^activate (?:this ability )?only /, '')).split(/,?\s*(?:and\s+)?\bonly\s+/).map(x => x.trim()).filter(x => /^if /.test(x));
      const acts = abil.filter(a => a.kind === 'activated');
      if (ifs.length && acts.length === 1) { const rd = RA.read(acts[0], def) || {};
        if (!rd.unread && rd.t && ifs.every(x => (rd.t.conds || []).includes(x))) return { form: 'by', by: 'activated' }; } }
    return { unread: text };
  }
  if (/^cast this spell only during\b/.test(t)) { const tm = timingOf(text); return tm && !tm.unread ? { form: 'timing', timing: tm } : { unread: text }; }
  if (/^you can'?t cast ~ during your first, second, or third turns of the game$/.test(t)) return { form: 'timing', timing: { turn: null, when: null, step: null, attacked: false, notEarly: 3 } };
  let m = /^cast this spell only if (.+)$/.exec(t) || /^you can'?t cast (?:this spell|~) (unless|if) (.+)$/.exec(t) || /^you may cast a legendary sorcery only if (.+)$/.exec(t);
  if (!m) return { unread: text };
  const on = m.length === 3 ? m[1] === 'unless' : true, w = m.length === 3 ? m[2] : m[1];
  // e3 (Tidal Influence): "Cast this spell only if no permanents named Tidal Influence are on the battlefield." (Game#castOnlyIfWhy)
  if (on && /^no permanents named ~ are on the battlefield$/.test(w)) return { form: 'no_named' };
  // T326 (Even the Odds): "you control fewer creatures than each opponent": fewer than every living opponent (game.js castOnlyIfWhy)
  { const fm = /^you control fewer (creatures|lands|artifacts|enchantments) than each opponent$/.exec(w); if (on && fm) return { form: 'fewer_each', kind: fm[1].replace(/s$/, '') }; }
  if (/\bthan each opponent\b|\bnamed\b/.test(w)) return { unread: text };          // not counted by the condition reader
  const c = condOf(w, on);
  if (c.unread || !c.branch) return { unread: text };
  return { form: 'cond', when: c, legendarySorcery: /^you may cast a legendary sorcery/.test(t) || undefined };
}
// ── cant_untap (P44c) ───────────────────────────────────────────────────────────────────────────────────────────
// rd.untap = { who: 'self' (this permanent) | 'enchanted' (what this Aura enchants) | 'all' (every permanent that fits: kinds
// ['land' | 'creature' | 'artifact' | 'permanent'], colour), when: cond | { on, counter: '<kind>' } (this card has such a
// counter on it) }. Game#_untapLocks reads the fields only (502.3). "… doesn't untap during your NEXT untap step" is the words
// of an ability's effect (Tranquil Garden, Wavecrash Triton: read by that effect: form 'by'); "You may choose not to untap" and
// conditions the condition reader leaves are unread.
const CAP_N = { one: 1, two: 2, three: 3, four: 4, five: 5 };
function untapCapsOf(text) {
  const out = [];
  const re = /(?:^|\n|\. )(as long as (?:this [a-z]+|~) is untapped, )?(players|your opponents|you) can'?t untap more than (one|two|three|four|five) (nonbasic )?(permanent|land|creature|artifact)s? during (?:their|your) untap steps?\.?(?=\n|$)/gi;
  let m; while ((m = re.exec(text))) out.push({ whileUntapped: !!m[1], who: { players: 'all', 'your opponents': 'opps', you: 'you' }[m[2].toLowerCase()], n: CAP_N[m[3].toLowerCase()], nonbasic: !!m[4], kind: m[5].toLowerCase() });
  // e2 (Storage Matrix): "As long as this artifact is untapped, each player chooses artifact, creature, or land during their untap
  // step. That player can untap only permanents of the chosen type this step." (Game#_untapCapHeld: the type chosen, the rest held)
  { const cm = /(?:^|\n|\. )(as long as (?:this [a-z]+|~) is untapped, )?each player chooses ((?:artifact|creature|land|enchantment)(?:, (?:artifact|creature|land|enchantment))*,? or (?:artifact|creature|land|enchantment)) during their untap step\. that player can untap only permanents of the chosen type this step\.?(?=\n|$)/i.exec(text);
    if (cm) out.push({ whileUntapped: !!cm[1], who: 'all', choose: cm[2].toLowerCase().split(/,? or |, /).map(x => x.trim()) }); }
  return out.length ? out : undefined;
}
function untapCard(r, def) {
  const t = cleanBlk(r, def); let m;
  const w = lc(r.text).replace(/\.$/, '').trim();
  if (/\bnext untap step$/.test(t)) {
    const abil = [].concat(def && def.abilities || [], def && def.gyAbilities || [], def && def.handAbilities || []).map(a => a && (a.a || a)).filter(Boolean);
    if (abil.some(a => (a.effects || []).length && lc(a.text).includes(w))) return { form: 'by', by: 'effect' };
    // c5 (Wavecrash Triton): the ability's text keeps only the first sentence; the restriction effect inside it holds this one
    if (abil.some(a => (a.effects || []).some(e => e && e.op === 'restriction' && lc(e.text).replace(/\.$/, '').trim() === w))) return { form: 'by', by: 'effect' };
    return { unread: r.text };
  }
  let who = null, kinds = null, colour = null, rest = '';
  if ((m = /^(?:this [a-z]+|~)(?: enters tapped and)? doesn'?t untap during your untap step(.*)$/.exec(t))) { who = 'self'; rest = m[1]; }
  else if ((m = /^enchanted (?:creature|permanent|artifact|land) doesn'?t untap during (?:its controller'?s|your) untap step(.*)$/.exec(t))) { who = 'enchanted'; rest = m[1]; }
  else if ((m = /^(?:(white|blue|black|red|green) )?(lands|creatures|artifacts|permanents) don'?t untap during their controllers'? untap steps?(.*)$/.exec(t))) { who = 'all'; colour = m[1] ? COLOUR_W[m[1]] : null; kinds = [m[2].replace(/s$/, '')]; rest = m[3]; }
  if (!who) return { unread: r.text };
  const x = { who }; if (kinds) x.kinds = kinds; if (colour) x.colour = colour;
  rest = rest.trim();
  if (rest) {
    if ((m = /^if (?:it|this aura|this [a-z]+) has an? ([a-z]+) counter on it$/.exec(rest))) x.when = { on: true, counter: m[1] };
    else { const c = /^(if|unless) (.+)$/.exec(rest); const cc = c && condOf(c[2], c[1] === 'if'); if (!cc || cc.unread || !cc.branch) return { unread: r.text }; x.when = cc; }
  }
  return { form: who + (x.when ? '+cond' : ''), untap: x };
}
// ── players_cant / max_one_spell (P44c): a rule on players the table's locks enforce (LOCKS; Table#locksOn / cantCastWhy /
// locked). The entry is read when its whole sentence is such a lock and the card's printed locks (def.rdr.locks) hold it, so
// Table sees it; a lock under a condition ("as long as this Equipment is attached", "as long as this creature is attacking")
// or a kind LOCKS has no rule for (playing lands, paying life to cast, casting from graveyards) is unread.
function lockCard(r, def) {
  // e3e415 (Rock Jockey): "You can't play lands if this creature was cast this turn.": Game#landBanWhy (cards.js def.noLandCastTurn)
  if (/^you can'?t play lands if (?:this creature|~) was cast this turn\.?$/i.test(String(r.text || '').trim()) && def && def.noLandCastTurn) return { form: 'by', by: 'land_ban_cast' };
  // T73: "As long as this Equipment is attached to a creature, …": the lock after it, held with `attached` (rdr locks)
  if (ATTACHED_LOCK.test(String(r.text || '').trim())) {
    const rest = String(r.text).trim().replace(ATTACHED_LOCK, ''), ls = locksIn(rest), have = (rdr(def).locks || []).filter(l => l.attached).map(l => l.kind);
    if (!/\b(?:as long as|if|unless|during combat|this way)\b/i.test(rest) && ls.length && ls.every(l => have.includes(l.kind))) return { form: 'lock', locks: ls.map(l => l.kind), attached: true };
    return { unread: r.text };
  }
  const text = String(r.text || ''), t = lc(text).trim();
  // (an attack tax's own "unless their controller pays {N} [for each of those creatures]" is the lock's words, not a condition)
  // (T150: a whole "… during combat" lock sentence is the lock's words, not a condition: Basandra, Hand to Hand)
  if (/\b(?:as long as|if|unless|during combat|this way|with the same name)\b/.test(t.replace(/^as long as this creature is attacking, defending player can'?t cast spells\.?$/, '').replace(/^(?:(?:your opponents|players) can'?t cast spells during combat|during combat, (?:your opponents|players) can'?t cast (?:[a-z]+ )?spells(?: or activate abilities that aren'?t mana abilities)?)\.?$/, '').replace(/^(?:your opponents|players) can'?t cast spells with the same name as (?:the exiled card|a card exiled with [^.]+)\.?$/, '').replace(/\bunless (?:its|their) controller pays \{\d+\}(?: for each of those creatures)?/, ''))) return { unread: text };
  const ls = locksIn(text), have = (rdr(def).locks || []).map(l => l.kind);
  if (!ls.length || !ls.every(l => have.includes(l.kind))) return { unread: text };
  return { form: 'lock', locks: ls.map(l => l.kind) };
}
// ── blocking: cant_block / cant_be_blocked (P44b) ─────────────────────────────────────────────────────────────────
// One entry is read into fields Table#cardBlockWhy (each blocker / attacker pair, 509.1b) and Table#blockSetWhy /
// Table#blockAllWhy (the whole declaration, 509.1c) decide from:
//   blk  rules on the BLOCKER this card is: { who: 'self' | 'enchanted', never, only: spec (it can block only attackers
//        that fit), not: spec (it can't block attackers that fit), alone, others: N (at least N other creatures must also
//        block), greater: true (a creature with greater power must also block), when: cond }
//   att  rules on the ATTACKER this card is: { who, never, not: spec (blockers that fit can't block it), only: spec (only
//        blockers that fit can), min: N, max: N, when: cond }
// spec = { any: [quality …] } (a blocker / attacker fits if it has any one), quality = { kw } | { colour } | { type } |
//   { sub } | { token } | { legendary } | { power: ['>=' | '<=', N] } | { toughness: ['>=', N] } | { powerVs: '>' | '<' }
//   (compared with the restricted creature's power) | { all: [quality …] }.
// cond (on: true: "unless"/"as long as"/"if" switches it on, unless switches it off) = { on, branch: '<if words>' (read by
// read/branch.js, decided by filter.condition for the card's controller) | defCtl: { n, type, untapped, snow } (defending
// player controls …) | more: 'creature' | 'land' (you control more of them than the attacking player) | enchanted | equipped
// | powerLe: N (its own power) }.
const SUBS_ALL = new Set(require('../subtypes.json'));
const QUAL_WORD = [
  [/^creatures with power (\w+) or (greater|less)$/, m => ({ power: [m[2] === 'greater' ? '>=' : '<=', numW(m[1])] })],
  [/^creatures with toughness (\w+) or greater$/, m => ({ toughness: ['>=', numW(m[1])] })],
  [/^creatures with greater power$/, () => ({ powerVs: '>' })],
  [/^creatures that don'?t have a name$/, () => ({ noName: true })],   // e3e415 (Pompous Gadabout): a face-down creature has no name (708.2a; fitsSpec)
  [/^creatures with power greater than (?:this creature|~)'s power$/, () => ({ powerVs: '>' })],
  [/^creatures with (flying|reach|horsemanship|defender|haste)$/, m => ({ kw: m[1] })],
  [/^non-([a-z]+) creatures$/, m => ({ nonSub: subOf(m[1]) || NaN })],   // (T194: any subtype: "non-Spirit creatures", Hei Bai's token)
  [/^creature tokens$|^tokens$/, () => ({ token: true })],
  [/^legendary creatures$/, () => ({ legendary: true })],
  [/^enchanted creatures$/, () => ({ enchanted: true })],   // c5 (Temple Thief): an Aura attached to it (fitsSpec)
  [/^(artifact|enchantment) creatures$/, m => ({ type: m[1] })],
  [/^(white|blue|black|red|green) creatures$/, m => ({ colour: COLW[m[1]] })],
  [/^(white|blue|black|red|green) creatures with power (\w+) or greater$/, m => ({ all: [{ colour: COLW[m[1]] }, { power: ['>=', numW(m[2])] }] })],
  [/^(walls|humans|dinosaurs|saprolings|oxen|glimmers|knights|rogues|eldrazi scions|goblins|zombies)$/, m => ({ sub: m[1] === 'oxen' ? 'ox' : m[1] === 'eldrazi scions' ? 'scion' : m[1].replace(/s$/, '') })],
];
function numW(w) { return NUM[w] != null ? NUM[w] : /^\d+$/.test(w) ? +w : NaN; }
/** "creatures with flying or reach", "artifact creatures and/or white creatures", "knights or walls": a spec, or null. */
function specOf(words) {
  const w = lc(words).trim();
  const one = x => { for (const [re, f] of QUAL_WORD) { const m = re.exec(x.trim()); if (m) { const q = f(m); return Object.values(q).some(v => Number.isNaN(v) || (Array.isArray(v) && Number.isNaN(v[1]))) ? null : q; } } return null; };
  let q = one(w); if (q) return { any: [q] };
  // "creatures with flying or reach" / "walls and/or creatures with flying" / "black and/or red creatures" / "knights or walls"
  let m = /^creatures with (\w+) or (\w+)$/.exec(w); if (m) { const a = one('creatures with ' + m[1]), b = one('creatures with ' + m[2]); return a && b ? { any: [a, b] } : null; }
  m = /^(white|blue|black|red|green) and\/or (white|blue|black|red|green) creatures$/.exec(w); if (m) return { any: [{ colour: COLW[m[1]] }, { colour: COLW[m[2]] }] };
  const parts = w.split(/ and\/or | or /);
  if (parts.length === 2) { const a = one(parts[0]), b = one(parts[1]); if (a && b) return { any: [a, b] }; }
  return null;
}
/** The switch: "unless …" / "as long as …" / "if …" words into a cond, or { unread }. */
function condOf(w, on) {
  w = w.trim(); let m;
  if ((m = /^defending player controls (an?|one|two|three|four|five) (or more )?(untapped )?(snow )?(artifact|enchantment|land|creature)s?$/.exec(w))) return { on, defCtl: { n: m[1] === 'a' || m[1] === 'an' ? 1 : NUM[m[1]], type: m[5], untapped: !!m[3], snow: !!m[4] } };
  // P44d (attacking): "defending player controls an Island", "… a blue permanent", "… a creature with flying", "… an untapped
  // creature with power 3 or greater"; "defending player is poisoned / is the monarch / has seven or more cards in their graveyard".
  if ((m = /^defending player controls an? (plains|island|swamp|mountain|forest)$/.exec(w))) return { on, defCtl: { n: 1, sub: m[1] } };
  if ((m = /^defending player controls an? (white|blue|black|red|green) permanent$/.exec(w))) return { on, defCtl: { n: 1, colour: COLW[m[1]] } };
  if (/^defending player controls an enchantment or an enchanted permanent$/.test(w)) return { on, defCtl: { n: 1, enchOrEnchanted: true } };   // c5c34c (Godhunter Octopus: Table#ruleOn)
  if (/^defending player controls a creature with flying$/.test(w)) return { on, defCtl: { n: 1, type: 'creature', kw: 'flying' } };
  if ((m = /^defending player controls an untapped creature with power (\w+) or (greater|less)$/.exec(w)) && !Number.isNaN(numW(m[1]))) return { on, defCtl: { n: 1, type: 'creature', untapped: true, power: [m[2] === 'greater' ? '>=' : '<=', numW(m[1])] } };
  if ((m = /^defending player controls (\w+) or more creatures that share a creature type$/.exec(w)) && !Number.isNaN(numW(m[1]))) return { on, defShare: numW(m[1]) };   // e3e415 (Graxiplon): Table#ruleOn
  if ((m = /^defending player controls the most (creatures|lands) or is tied for the most$/.exec(w))) return { on, defMost: m[1].replace(/s$/, '') };   // T326 (Hooded Horror): among all players (Table#ruleOn)
  if (/^defending player is poisoned$/.test(w)) return { on, defIs: { poisoned: true } };
  if (/^defending player is the monarch$/.test(w)) return { on, defIs: { monarch: true } };
  if ((m = /^defending player has (\w+) or more cards in their graveyard$/.exec(w)) && !Number.isNaN(numW(m[1]))) return { on, defIs: { gy: numW(m[1]) } };
  // "there is a Mountain on the battlefield", "there are five or more Islands on the battlefield", "there's another creature on
  // the battlefield", "an enchantment is on the battlefield" (every player's permanents)
  if ((m = /^there (?:is|are) (an?|one|two|three|four|five|six|seven) (?:or more )?(plains|islands?|swamps?|mountains?|forests?) on the battlefield$/.exec(w))) return { on, onBf: { n: numW(m[1] === 'an' ? 'a' : m[1]), sub: m[2].replace(/s$/, '').replace(/^plain$/, 'plains') } };
  if (/^there'?s another creature on the battlefield$|^there is another creature on the battlefield$/.test(w)) return { on, onBf: { n: 1, type: 'creature', other: true } };
  if ((m = /^an? (enchantment|artifact|creature) is on the battlefield$/.exec(w))) return { on, onBf: { n: 1, type: m[1] } };
  if (/^an opponent has been dealt damage this turn$/.test(w)) return { on, oppHurt: true };
  if ((m = /^you control more (creatures|lands) than (?:attacking|defending) player$/.exec(w))) return { on, more: m[1].replace(/s$/, '') };
  if (/^(?:it'?s|it is) enchanted$/.test(w)) return { on, enchanted: true };
  if (/^(?:it'?s|it is) equipped$/.test(w)) return { on, equipped: true };
  if ((m = /^(?:it'?s|it is) paired with a creature with (soulbond)$/.exec(w))) return { on, pairedKw: m[1] };   // e3e415 (Flowering Lumberknot): Table#ruleOn
  // e2 (Slumbering Dragon: "can't attack or block unless it has five or more +1/+1 counters on it"): its own counters
  if ((m = /^it has (\w+) or more ([a-z0-9+\/-]+) counters on it$/.exec(w)) && !Number.isNaN(numW(m[1]))) return { on, ctrGe: { kind: m[2], n: numW(m[1]) } };
  if ((m = /^(?:her|his|its) power is (\w+) or less$/.exec(w)) && !Number.isNaN(numW(m[1]))) return { on, powerLe: numW(m[1]) };
  if (/\b(?:defending|attacking) player\b/.test(w)) return { unread: w };          // never the controller's own condition
  const B = require('./branch'), c = { text: 'if ' + w.replace(/^there are/, 'there are') };
  if (B.isRead(c) && B.read(c).k !== 'text') return { on, branch: c.text };
  return { unread: w };
}
const SUBJ = '(?:this creature|~|it|enchanted creature)';
function cleanBlk(r, def) {
  // An ability word ("Descend 8 —", "Titanic —") goes first; then the card's name, or the first word of it ("Gollum can't
  // block" on Gollum the Abandoned), is ~.
  const t = lc(r.text).replace(/\s*\([^)]*\)/g, '').replace(/^[a-z0-9' ]+ — /, '').trim().replace(/\.$/, '');
  const first = lc(String((def && def.name) || '').split(' // ')[0]).split(/[ ,]/)[0];
  const s = selfWords(t, def);
  // (T326 Gorm the Great: "Gorm must be blocked if able, and Gorm must be blocked by two or more creatures if able")
  if (first && /^[a-z]+$/.test(first) && new RegExp('^' + first + ' must be blocked\\b').test(s)) return s.replace(new RegExp('(^|, and )' + first + ' must\\b', 'g'), '$1~ must');
  return first && s.indexOf(first + ' can') === 0 ? '~' + s.slice(first.length) : s;
}
function blkCard(r, def) {
  const t = cleanBlk(r, def); let m;
  const who = /^enchanted creature\b/.test(t) ? 'enchanted' : 'self';
  const S = new RegExp('^' + SUBJ + ' ');
  if (!S.test(t) && !/^creatures with power less than/.test(t)) {
    // Sidar Kondo's lock (def.rdr.sidar, Table#canBlock): read with the table-wide rules.
    if (/^creatures your opponents control without flying or reach can'?t block creatures with power 2 or less$/.test(t)) return { form: 'by', by: 'lock' };
    return { unread: r.text };
  }
  const body = t.replace(S, '');
  // Den Protector: "Creatures with power less than this creature's power can't block it." (a rule on it as the attacker)
  if (/^creatures with power less than (?:this creature|~)'s power can'?t block it$/.test(t)) return { form: 'att', att: { who, not: { any: [{ powerVs: '<' }] } } };
  if (/^can'?t (?:attack or )?block$/.test(body) || /^can'?t block and can'?t be blocked$/.test(body)) return { form: 'never', blk: { who, never: true } };
  if ((m = /^can block only (creatures with flying)$/.exec(body))) return { form: 'only', blk: { who, only: specOf(m[1]) } };
  if ((m = /^can'?t block or be blocked by (.+)$/.exec(body))) { const s = specOf(m[1]); return s ? { form: 'not', blk: { who, not: s } } : { unread: r.text }; }
  if ((m = /^can'?t (?:attack or )?block alone$/.exec(body))) return { form: 'alone', blk: { who, alone: true } };
  if (who === 'self' && /^can'?t attack or block unless you tap an untapped creature you control not declared as an attacking or blocking creature this combat$/.test(body) && def && def.selfAtkSac && def.selfAtkSac.blk) return { form: 'by', by: 'self_atk_sac' };   // e3e415 (Hollow Warrior: Table#payBlockSelfTax)
  if (/^can'?t block unless at least two other creatures block$/.test(body)) return { form: 'others', blk: { who, others: 2 } };
  if (/^can'?t block unless a creature with greater power also blocks$/.test(body)) return { form: 'greater', blk: { who, greater: true } };
  if ((m = /^can'?t (?:attack or )?block (unless|if) (.+)$/.exec(body))) {
    const c = condOf(m[2], m[1] === 'if');
    return c.unread ? { unread: r.text } : { form: 'cond', blk: { who, never: true, when: c } };
  }
  // T326: "Enchanted creature can't block creatures you control." (Spectral Grasp): attackers the rule's card's controller controls
  // (fitsSpec ctlSrc: Table#cardBlockWhy gives the card and its seat)
  if (/^can'?t block creatures you control$/.test(body)) return { form: 'not', blk: { who, not: { any: [{ ctlSrc: true }] } } };
  if ((m = /^can'?t block (.+)$/.exec(body))) { const s = specOf(m[1]); return s ? { form: 'not', blk: { who, not: s } } : { unread: r.text }; }
  return { unread: r.text };
}
function attCard(r, def) {
  const t = cleanBlk(r, def); let m;
  const who = /^enchanted creature\b/.test(t) ? 'enchanted' : 'self';
  // A landwalk filed as a restriction: the keyword's own part (Table#canBlock reads the keyword).
  if (/^(?:snow |nonbasic |legendary )?(?:land|island|swamp|forest|mountain|plains|desert)walk$/.test(t)) return { form: 'by', by: 'keyword' };
  if (/^can'?t be blocked$/.test(t)) return { form: 'never', att: { who, never: true } };
  if (!new RegExp('^' + SUBJ + ' ').test(t)) {
    if (/^creatures with power less than (?:this creature|~)'s power can'?t block it$/.test(t)) return { form: 'not', att: { who, not: { any: [{ powerVs: '<' }] } } };
    return { unread: r.text };
  }
  let body = t.replace(new RegExp('^' + SUBJ + ' '), ''), when = null;
  // T97 (509.1b-c): "can't be blocked unless all creatures defending player controls block it" (Tromokratis): a block of it is
  // legal only when every creature that player controls blocks it (Table#blockSetWhy)
  if (/^can'?t be blocked unless all creatures defending player controls block it$/.test(body)) return { form: 'all_def', att: { who, allDef: true } };
  if (/^can'?t block and can'?t be blocked$/.test(body)) return { form: 'never', att: { who, never: true } };
  if ((m = /^can'?t block or be blocked by (.+)$/.exec(body))) { const s = specOf(m[1]); return s ? { form: 'not', att: { who, not: s } } : { unread: r.text }; }
  if ((m = /^(can'?t be blocked(?: by [^,]+?| except by [^,]+?)?) (as long as|if|unless) (.+)$/.exec(body))) {
    const c = condOf(m[3], m[2] !== 'unless'); if (c.unread) return { unread: r.text };
    when = c; body = m[1];
  }
  let out = null;
  if (/^can'?t be blocked$/.test(body)) out = { form: 'never', att: { who, never: true } };
  else if ((m = /^can'?t be blocked except by (\w+) or more creatures$/.exec(body)) && !Number.isNaN(numW(m[1]))) out = { form: 'min', att: { who, min: numW(m[1]) } };
  else if ((m = /^can'?t be blocked by more than (\w+) creatures?$/.exec(body)) && !Number.isNaN(numW(m[1]))) out = { form: 'max', att: { who, max: numW(m[1]) } };
  else if ((m = /^can'?t be blocked except by (.+)$/.exec(body))) { const s = specOf(m[1]); if (s) out = { form: 'only', att: { who, only: s } }; }
  else if ((m = /^can'?t be blocked by (.+)$/.exec(body))) { const s = specOf(m[1]); if (s) out = { form: 'not', att: { who, not: s } }; }
  if (!out) return { unread: r.text };
  if (when) { out.att.when = when; out.form += '+cond'; }
  return out;
}
// ── attacking: cant_attack / must_attack, and block requirements: must_block; cant_be_targeted (P44d) ─────────────────
//   atk  rules on the ATTACKER this card is (508.1c): { who: 'self' | 'enchanted', never (with when: cond, decided for each
//        defending player), alone, others: N (at least N other creatures must also attack), greater (a creature with greater
//        power must also attack), also: spec (a creature that fits must also attack), notOwner (its owner, and planeswalkers
//        its owner controls), notAgain (a player it already attacked this turn), notLast (it attacked during your last turn),
//        notExtra (during extra turns) }. Game#cardAttackWhy (each attacker / defending player) and Game#attackAllBad (the whole
//        declaration) read these.
//   must  attack requirements (508.1d): { who: 'self' | 'all' (every creature), block: true ("attacks or blocks each combat if
//        able": on the other players' turns it must block), ifOther: true (it attacks if a creature you control attacks),
//        when: cond } (Game#mustAttackNow, Game#forceGoaded, Table#mustBlockNow).
//   mustOne  { who: 'opps' }: each opponent attacks with at least one creature each combat if able (Game#forceGoaded).
//   mblk  block requirements (509.1c): { who: 'self' | 'all' } (it blocks each combat if able) | { lure: 'one' } ("must be
//        blocked if able": at least one creature blocks it) | { lure: 'all', spec? } ("all creatures [with flying] able to
//        block it do so") (Table#declareBlocks, driver declareBlocks).
//   tgt  { spells, abilities (which can't target it), colours: [...] (the spell / source has one of them) | nonColour: 'G',
//        type: 'artifact' (an ability's source), opps: true (only its controller's opponents'), when: cond } (effects.js
//        cardTgtBlocks, legalTarget).
const ATK_COST = /\bunless (?:you|its controller|their controller) (?:pays?|sacrifices?|returns?|taps?)\b/;
function atkCard(r, def) {
  const t = cleanBlk(r, def); let m;
  const kws = def && def.keywords && def.keywords.has ? def.keywords : new Map();
  // "Defender" / "Defender, flying" filed as a restriction: the keyword's own part (Game#cantAttackWhy reads the keyword).
  if (/^defender(?:,|$)/.test(t) && kws.has('defender')) return { form: 'by', by: 'keyword' };
  // Propaganda, Collective Restraint: an attack tax on the players attacking you (Table#attackTax reads the card's lock).
  if (/^creatures can'?t attack (?:you (?:or planeswalkers you control )?|planeswalkers you control )unless their controller pays\b/.test(t)) {
    const lk = locksIn(r.text).find(l => l.kind === 'attack_tax');
    return lk ? { form: 'by', by: 'attack_tax' } : { unread: r.text };
  }
  // T326 (Flooded Woodlands): "<colour> creatures can't attack unless their controller sacrifices a land …": the table lock attack_sac
  if (/^(?:white|blue|black|red|green) creatures can'?t attack unless their controller sacrifices a land of their choice for each\b/.test(t) && locksIn(r.text).some(l => l.kind === 'attack_sac')) return { form: 'by', by: 'attack_sac' };
  if (/^(?:~ )?can'?t attack (?:its owner|its owner or planeswalkers its owner controls)$/.test(t)) return { form: 'owner', atk: { who: 'self', notOwner: true } };
  // T99: "<creatures> can't attack you [or planeswalkers you control]." filed as the card's rule: the table lock no_attack_you
  // (LOCKS, Game#lockAttackWhy) when this card's own printed locks hold the same words
  if (/can'?t attack you\b/.test(t)) { const lk = locksIn(r.text).find(l => l.kind === 'no_attack_you');
    if (lk && (rdr(def).locks || []).some(l => l.kind === 'no_attack_you' && l.words === lk.words)) return { form: 'by', by: 'no_attack_you' }; }
  if (!new RegExp('^' + SUBJ + ' ').test(t)) return { unread: r.text };
  const who = /^enchanted creature\b/.test(t) ? 'enchanted' : 'self';
  const body = t.replace(new RegExp('^' + SUBJ + ' '), '');
  // e3 (Exalted Dragon): "can't attack unless you sacrifice a land": its own cost, paid as it is declared (cards.js def.selfAtkSac,
  // Table#declare)
  if (who === 'self' && /^can'?t attack unless you sacrifice a land$/.test(body) && def && def.selfAtkSac && def.selfAtkSac.sub === 'land') return { form: 'by', by: 'self_atk_sac' };
  if (who === 'self' && /^can'?t attack unless you return an? (?:enchantment|artifact|creature|land) you control to its owner'?s hand$/.test(body) && def && def.selfAtkSac && def.selfAtkSac.act === 'return') return { form: 'by', by: 'self_atk_sac' };   // e3e415 (Floodtide Serpent)
  if (who === 'self' && /^can'?t attack or block unless you tap an untapped creature you control not declared as an attacking or blocking creature this combat$/.test(body) && def && def.selfAtkSac && def.selfAtkSac.act === 'tap') return { form: 'by', by: 'self_atk_sac' };   // e3e415 (Hollow Warrior)
  if (ATK_COST.test(body)) return { unread: r.text };                                 // a cost to attack (Phyrexian Marauder)
  if (/^can'?t attack(?: or block)?$/.test(body)) return { form: 'never', atk: { who, never: true } };
  if (/^can'?t attack(?: or block)? alone$/.test(body)) return { form: 'alone', atk: { who, alone: true } };
  // T326 (Pipsqueak, Rebel Strongarm): "can't attack alone unless he has a +1/+1 counter on him": off while it has one (Table#ruleOn ctrGe)
  { const cm = /^can'?t attack alone unless (?:it|he|she|they) ha(?:s|ve) an? ([+-]\d+\/[+-]\d+|[a-z]+) counter on (?:it|him|her|them)$/.exec(body);
    if (cm && who === 'self') return { form: 'alone', atk: { who, alone: true, when: { ctrGe: { kind: cm[1], n: 1 }, on: false } } }; }
  if (/^can'?t attack unless at least two other creatures attack$/.test(body)) return { form: 'others', atk: { who, others: 2 } };
  if (/^can'?t attack unless a creature with greater power also attacks$/.test(body)) return { form: 'greater', atk: { who, greater: true } };
  if ((m = /^can'?t attack unless an? (white|blue|black|red|green) or (white|blue|black|red|green) creature also attacks$/.exec(body))) return { form: 'also', atk: { who, also: { any: [{ colour: COLW[m[1]] }, { colour: COLW[m[2]] }] } } };
  if (/^can'?t attack a player it has already attacked this turn$/.test(body)) return { form: 'again', atk: { who, notAgain: true } };
  if (/^can'?t attack if it attacked during your last turn$/.test(body)) return { form: 'last', atk: { who, notLast: true } };
  if (/^can'?t attack during extra turns$/.test(body)) return { form: 'extra', atk: { who, notExtra: true } };
  if ((m = /^can'?t attack(?: or block)? (unless|if) (.+)$/.exec(body))) {
    const c = condOf(m[2], m[1] === 'if');
    return c.unread ? { unread: r.text } : { form: 'cond', atk: { who, never: true, when: c } };
  }
  return { unread: r.text };
}
function mustCard(r, def) {
  const first = lc(String((def && def.name) || '').split(' // ')[0]).split(/[ ,]/)[0];
  let t = cleanBlk(r, def), m;
  if (first && t.indexOf(first + ' attacks ') === 0) t = '~' + t.slice(first.length);     // "Zurgo attacks …" on Zurgo Helmsmasher
  if (/^all creatures attack each combat if able$/.test(t)) return { form: 'all', must: { who: 'all' } };
  if (/^if a creature you control attacks, this creature also attacks if able$/.test(t)) return { form: 'if_other', must: { who: 'self', ifOther: true } };
  // 508.1d: "Each opponent must attack with at least one creature each combat if able" (Seeker of Slaanesh): a requirement on
  // each opponent's declaration as a whole, not on any one creature: rd.mustOne (Game#forceGoaded).
  if (/^each opponent must attack with at least one creature each combat if able$/.test(t)) return { form: 'opps_one', mustOne: { who: 'opps' } };
  // (Trove of Temptation: "…must attack you or a planeswalker you control with at least one creature…": at least one of its
  // attackers attacks this permanent's controller or one of their planeswalkers: Game#mustAttackYou)
  if (/^each opponent must attack you or a planeswalker you control with at least one creature each combat if able$/.test(t)) return { form: 'opps_one', mustOne: { who: 'opps', at: 'you' } };
  // "attacks that player this combat if able" (Raving Dead, Knight Rampager): the words of its own triggered ability's effect.
  if (/\battacks that player this combat if able$/.test(t)) {
    const w = lc(r.text).replace(/\.$/, '').trim().replace(/^this creature /, '');
    const abil = [].concat(def && def.abilities || []).map(a => a && (a.a || a)).filter(Boolean);
    return abil.some(a => (a.effects || []).length && lc(a.text).includes(w)) ? { form: 'by', by: 'effect' } : { unread: r.text };
  }
  if (!new RegExp('^' + SUBJ + ' ').test(t)) return { unread: r.text };
  const body = t.replace(new RegExp('^' + SUBJ + ' '), '');
  if (/^attacks each combat if able$/.test(body)) return { form: 'each', must: { who: 'self' } };
  if (/^attacks or blocks each combat if able$/.test(body)) return { form: 'or_block', must: { who: 'self', block: true } };
  // e2 (Galactus, Devourer of Worlds): "~ attacks an opponent with the most life among your opponents each combat if able unless
  // you control a creature named …": it attacks each combat if able, and only one of those opponents (Game#forceGoaded must.atMost)
  if ((m = /^attacks an opponent with the most life among your opponents each combat if able(?: unless (.+))?$/.exec(body))) {
    const c = m[1] ? condOf(m[1], false) : null;
    return c && c.unread ? { unread: r.text } : { form: 'each_most', must: Object.assign({ who: 'self', atMost: 'life' }, c ? { when: c } : {}) };
  }
  if ((m = /^attacks each combat if able unless (.+)$/.exec(body))) {
    if (/\bnamed\b/.test(m[1]) && !/^you control an? [a-z]+ named [a-z0-9][a-z0-9 ,'-]*$/.test(m[1])) return { unread: r.text };   // (e3e415 Marauding Maulhorn: "unless you control a creature named Advocate of the Beast": read/branch.js control, filter.js matches the name)
    const c = condOf(m[1], false);
    return c.unread ? { unread: r.text } : { form: 'each+cond', must: { who: 'self', when: c } };
  }
  return { unread: r.text };
}
function mblkCard(r, def) {
  const t = cleanBlk(r, def); let m;
  if (/^all creatures block each combat if able$/.test(t)) return { form: 'all', mblk: { who: 'all' } };
  if (/^all creatures able to block (?:this creature|~|it) do so$/.test(t)) return { form: 'lure', mblk: { lure: 'all' } };
  // Bestow (702.103): "All creatures able to block this creature or enchanted creature do so" (Noble Quarry): the creature it is,
  // or, as an Aura, the creature it enchants (Table#lures)
  if (/^all creatures able to block (?:this creature|~) or enchanted creature do so$/.test(t)) return { form: 'lure_bestow', mblk: { lure: 'all', orEnchanted: true } };
  // c5c34c (Seton's Desire): "Threshold — As long as there are seven or more cards in your graveyard, all creatures able to block
  // enchanted creature do so": the Aura's lure on its host, only while its controller has threshold (Table#lures rd.mblk.enchOnly)
  if (/^as long as there are seven or more cards in your graveyard, all creatures able to block enchanted creature do so$/.test(t)) return { form: 'lure_aura', mblk: { lure: 'all', enchOnly: true, gyMin: 7 } };
  if ((m = /^all (creatures with (?:flying|reach)|walls) able to block (?:this creature|~|it) do so$/.exec(t))) { const s = specOf(m[1]); return s ? { form: 'lure_spec', mblk: { lure: 'all', spec: s } } : { unread: r.text }; }   // (e3e415 Marble Priest: walls)
  if (!new RegExp('^' + SUBJ + ' ').test(t)) return { unread: r.text };
  const body = t.replace(new RegExp('^' + SUBJ + ' '), '');
  if (/^blocks each combat if able$/.test(body)) return { form: 'each', mblk: { who: 'self' } };
  if (/^must be blocked if able$/.test(body)) return { form: 'one', mblk: { lure: 'one' } };
  // e2 (Nacatl War-Pride): "must be blocked by exactly one creature if able": one blocker if able, never more (Table#declareBlocks x.exact)
  if (/^must be blocked by exactly one creature if able$/.test(body)) return { form: 'exactly_one', mblk: { lure: 'one', exact: 1 } };
  // T326: "<it> must be blocked if able, and <it> must be blocked by two or more creatures if able" (Gorm the Great): n blockers
  // if able, one if only one is able (Table#declareBlocks)
  if ((m = /^must be blocked if able, and (?:~|this creature|it) must be blocked by (two|three) or more creatures if able$/.exec(body))) return { form: 'one_n', mblk: { lure: 'one', n: m[1] === 'two' ? 2 : 3 } };
  // Iron Golem: its must_attack entry holds the rule (must.block); this half is the same sentence.
  if (/^attacks or blocks each combat if able$/.test(body)) return { form: 'by', by: 'must_attack' };
  return { unread: r.text };
}
const COL_ANY = '(white|blue|black|red|green|nongreen|nonwhite|nonblue|nonblack|nonred)';
function tgtCard(r, def) {
  const t = cleanBlk(r, def); let m;
  const kws = def && def.keywords && def.keywords.has ? def.keywords : new Map();
  // "Shroud" / "Hexproof from white" filed as a restriction: the keyword's own part (P38b).
  if (/^shroud$/.test(t)) return kws.has('shroud') ? { form: 'by', by: 'keyword' } : { unread: r.text };
  if (/^hexproof from [a-z]+$/.test(t)) return require('./keyword').hexFrom(def).length ? { form: 'by', by: 'keyword' } : { unread: r.text };
  // e3 (Raiding Party: "This enchantment can't be the target of white spells or abilities from white sources."): a noncreature self too
  const SUBJ_T = '(?:' + SUBJ.slice(3, -1) + '|this (?:enchantment|artifact|land|permanent))';
  if (!new RegExp('^' + SUBJ_T + ' ').test(t)) return { unread: r.text };
  let body = t.replace(new RegExp('^' + SUBJ_T + ' '), ''), when = null;
  if ((m = /^(.+) unless (.+)$/.exec(body))) {
    if (/^it attacked or blocked this turn$/.test(m[2])) when = { on: false, fought: true }; else return { unread: r.text };
    body = m[1];
  }
  const col = w => w.startsWith('non') ? { nonColour: COLW[w.slice(3)] } : { colours: [COLW[w]] };
  let x = null;
  if ((m = new RegExp("^can'?t be the target of " + COL_ANY + ' spells or abilities from ' + COL_ANY + ' sources$').exec(body)) && m[1] === m[2]) x = Object.assign({ spells: true, abilities: true }, col(m[1]));
  else if ((m = new RegExp("^can'?t be the target of " + COL_ANY + ' or ' + COL_ANY + ' spells$').exec(body)) && !m[1].startsWith('non') && !m[2].startsWith('non')) x = { spells: true, colours: [COLW[m[1]], COLW[m[2]]] };
  else if ((m = new RegExp("^can'?t be the target of " + COL_ANY + ' spells$').exec(body))) x = Object.assign({ spells: true }, col(m[1]));
  else if (/^can'?t be the target of spells$/.test(body)) x = { spells: true };
  // T129: "can't be the target of Aura spells" (Tetsuo Umezawa, Bartel Runeaxe): spells with that subtype (cardTgtBlocks t.sub)
  else if (/^can'?t be the target of aura spells$/.test(body)) x = { spells: true, sub: 'aura' };
  // T129: "... of black or red spells your opponents control" (Fiendslayer Paladin), "... of nongreen spells your opponents
  // control or abilities from nongreen sources your opponents control" (Thrun, Breaker of Silence)
  else if ((m = new RegExp("^can'?t be the target of " + COL_ANY + ' or ' + COL_ANY + ' spells your opponents control$').exec(body)) && !m[1].startsWith('non') && !m[2].startsWith('non')) x = { spells: true, colours: [COLW[m[1]], COLW[m[2]]], opps: true };
  else if ((m = new RegExp("^can'?t be the target of " + COL_ANY + ' spells your opponents control or abilities from ' + COL_ANY + ' sources your opponents control$').exec(body)) && m[1] === m[2]) x = Object.assign({ spells: true, abilities: true, opps: true }, col(m[1]));
  else if (/^can'?t be the target of abilities your opponents control$/.test(body)) x = { abilities: true, opps: true };
  else if ((m = /^can'?t be the target of abilities from (artifact|enchantment|creature|land) sources your opponents control$/.exec(body))) x = { abilities: true, opps: true, type: m[1] };
  if (!x) return { unread: r.text };
  if (when) x.when = when;
  return { form: (x.spells && x.abilities ? 'both' : x.spells ? 'spells' : 'abilities') + (when ? '+cond' : ''), tgt: x };
}
/** Does a creature fit a spec (blocker or attacker; `vs` the restricted creature, for powerVs)? Fields only. */
function fitsSpec(spec, g, o, vg, vs, by) {
  const F = require('../filter');
  const q1 = q => {
    if (q.all) return q.all.every(q1);
    const ch = g.chars(o);
    if (q.anyCreature) return g.isCreature(o);                                                    // P54h (by: { src, s } the lock's card and seat)
    if (q.noKw) return !ch.keywords.has(q.noKw);
    if (q.noName) return g.isCreature(o) && !!o.faceDown;   // e3e415 (708.2a: a face-down permanent has no name)
    if (q.chosenColour) return !!(by && by.src && by.src.chosenColor) && (o.def.colors || []).includes(by.src.chosenColor);
    if (q.named) return g.isCreature(o) && lc(String(o.def.name || '').split(' // ')[0]) === q.named;   // T99
    if (q.ctlSrc) return !!(by && by.s) && (o.home || g) === by.s;   // T326 (Spectral Grasp)
    if (q.enchanted) return (g.table ? g.table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && x.zone === 'battlefield' && x.def.isAura));   // c5 (Temple Thief)
    if (q.enchMine) return !!(by && by.s) && by.s.bf.some(x => x.attachedTo === o && x.def.isAura);
    if (q.kw) return ch.keywords.has(q.kw);
    if (q.colour) return (o.def.colors || []).includes(q.colour);
    if (q.type) return g.isCreature(o) && (o.def.types.has(q.type));
    if (q.sub) return F.hasSub(g, o, q.sub);
    if (q.nonSub) return !F.hasSub(g, o, q.nonSub);
    if (q.token) return !!o.isToken;
    if (q.legendary) return o.def.supertypes && o.def.supertypes.has('legendary');
    if (q.power) return q.power[0] === '>=' ? ch.power >= q.power[1] : ch.power <= q.power[1];
    if (q.toughness) return ch.toughness >= q.toughness[1];
    if (q.powerVs) { const p = vg.chars(vs).power; return q.powerVs === '>' ? ch.power > p : ch.power < p; }
    if (q.powerGeTough) return ch.power >= vg.chars(vs).toughness;   // e3e415 (Ironclaw Curse: the attacker's power against the blocker's toughness)
    return false;
  };
  return spec.any.some(q1);
}
// ── other (P54): entries the data files with no kind. Most restate a rule another part reads from its own words: an additional
// cost line (read/cost.js), "Enchant …" (the enchant keyword), an activated ability's "Activate only …" (read/activated.js), a
// keyword's reminder text; or a deck-building rule with no part in a game (CR 100.2a / 903 / 702.124 partner / background:
// form 'deck'; the deck is taken as built). A rule on attacking, blocking or targeting is read by the sibling reader of that kind
// (rd.blk / att / atk / must / mblk / tgt: Table#cardRules reads them whatever the kind). The rest is unread.
const DECK_RULE = /^(?:~ can be your commander|a deck can have (?:any number of|up to \w+) cards named ~|partner(?:—| - |-)[a-z &',]+|partner with [^.]+|choose a background|friends forever|doctor's companion|(?:rulebreaker — )?a deck with this commander has no maximum deck size|(?:rulebreaker — )?a deck with this commander can have (?:any land cards|[a-z0-9 ]+? cards(?: with mana value \d+ or (?:greater|less))? of any colou?r identity and any basic land cards)|(?:rulebreaker — )?if ~ is your commander, the colou?r identity of [a-z ]+ cards in your deck can include one colou?r of your choice not in your commander's colou?r identity, and your deck can have any basic land cards)$/;
const DECK_EFF = /^(?:(?:~ )?can be your commander(?: alongside another commander that has partner(?:—| - |-)[a-z &',]+)?|a deck can have any number of cards named ~|partner(?:—| - |-)[a-z &',]+: can be one of two commanders (?:if both have this ability|with another [a-z &',]+ commander)|choose a background|a deck with this commander has no maximum deck size|a deck with this commander can have (?:any land cards|[a-z0-9 ]+? cards(?: with mana value \d+ or (?:greater|less))? of any colou?r identity and any basic land cards)|if ~ is your commander, the colou?r identity of [a-z ]+ cards in your deck can include one colou?r of your choice not in your commander's colou?r identity, and your deck can have any basic land cards)$/;   // (trip3 Seluma, Tolabow: rulebreaker deck rules) (T326 Whtz, the Bibliophile: a deck-building rule)
const DRAFT_EFF = /^(?:draft (?:~|this card) face up|(?:each player )?passes the last card from each booster pack to a player who drafted a card named ~)$/;
function deckWords(text, def) { const w = lc(text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, ''); const n = def && lc(def.name); return n ? w.split(n).join('~').split(lc(String(def.name).split(',')[0])).join('~') : w.replace(/^[a-z][a-z' ,-]*? (?=can be your commander$)/, '~ ').replace(/cards named [a-z][a-z' ,-]*$/, 'cards named ~'); }
function otherCard(r, def) {
  const text = String(r.text || '');
  const w = lc(text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  const t = selfWords(w, def).replace(/^[a-z0-9' ]+ — /, '');
  if (!t) return { unread: text || '(no words)' };
  if (DECK_RULE.test(t)) return { form: 'deck' };
  // T215: "This creature saddles Mounts and crews Vehicles using its toughness rather than its power" filed as other (Interface Ace): rdr crewByToughness (Game#crewPower, crew and saddle)
  if (/using its toughness rather than its power$/.test(t) && rdr(def).crewByToughness) return { form: 'by', by: 'printed' };
  // T215: "<Name> isn't legendary if it's a token." (Aeve, Progenitor Ooze): notLegendTok, the legend rule (Game#sba 704.5j)
  if (/^~ isn'?t legendary if it'?s a token$/.test(t)) return { form: 'by', by: 'legend_rule' };
  // T326: 'The "legend rule" doesn't apply to Slivers you control.' filed as other (Sliver Gravemother): rdr noLegendRule (Game#sba 704.5j)
  if (legendRuleOf(text) && rdr(def).noLegendRule) return { form: 'by', by: 'legend_rule' };
  // T215: "This Equipment can be attached only to …" (O-Naginata, Gate Smasher, Konda's Banner): read/attach.js attachOnly
  if (require('./attach').attachOnlyLine(text, def)) return { form: 'by', by: 'attach' };
  // T215: "This artifact can't be sacrificed." filed as other (Hithlain Rope): read/sacrifice_forced.js def.rdSac (Game#sacrifice)
  if (require('./sacrifice_forced').protectLine(text, def)) return { form: 'by', by: 'sacrifice_forced' };
  if (/^(?:this creature|~) can only attack alone$/.test(t)) return { form: 'only_alone', atk: { who: 'self', onlyAlone: true } };   // T49 (508.1c): Game#attackAllBad
  // P22b: "Combat damage can't be prevented", "Damage that would be dealt by this creature can't be prevented" (def.rdUnprev)
  { const u = require('./prevent_damage').readUnprev(text, def); if (u && u.dur === 'static') return { form: 'by', by: 'prevent_damage' }; }
  // A keyword's reminder text in the printed words: that keyword's part.
  const par = (String(def && def.text || '').match(/\([^)]*\)/g) || []).map(p => lc(p));
  if (par.some(p => p.includes(lc(text).replace(/\.$/, '').trim()))) return { form: 'by', by: 'keyword' };
  if (ONLY_IF_ADDL.test(t)) return addlCopy(text, def) ? { form: 'by', by: 'cost' } : { unread: text };
  if (require('./destroy').riderAbility(r, def)) return { form: 'by', by: 'destroy' };   // T129: the destroy's "can't be regenerated" rider
  if ((def && def.alternative || []).some(ac => lc(ac.text).trim().replace(/\.$/, '') === lc(text).trim().replace(/\.$/, ''))) return { form: 'by', by: 'cost' };
  // c5 (Sivvi's Ruse): the alternative cost's words without its condition ("If …" kept apart): the two together are this line
  if (!/\bbegin the game with it on the battlefield\b/.test(t) && (def && def.alternative || []).some(ac => ac && ac.condition && ac.condition.text && (lc(ac.condition.text).trim() + ', ' + lc(ac.text).trim()).replace(/\.$/, '') === lc(text).trim().replace(/\.$/, ''))) return { form: 'by', by: 'cost' };   // (a Leyline's opening-hand line: the replacement's, below)
  // A keyword line ("Trample", "Madness {1}", "Escape—{3}{W}{W}, …", "Split second"): the keyword's own part.
  { const kws = def && def.keywords && def.keywords.keys ? [...def.keywords.keys()].map(k => lc(k)) : [];
    const head = /^([a-z][a-z' -]*?)(?:\s*(?:—|-)\s*|\s+\{|\s+\d|$)/.exec(t);
    if (head && kws.includes(head[1].trim())) return { form: 'by', by: 'keyword:' + head[1].trim() }; }
  // The words of one of the card's own abilities that does something (an effect's rider: "They can't be regenerated", "Spend
  // this mana only …"): read by that effect's part, whose own reader marks what it can't read.
  { const abil = [].concat(def && def.abilities || [], def && def.gyAbilities || [], def && def.handAbilities || []).map(a => a && (a.a || a)).filter(Boolean);
    // "X can't be 0" has no reader anywhere (the X chosen is never checked): never filed under the effect.
    if (!/^(?:activate|only|any player|you can'?t activate)\b|\bx can'?t be\b/.test(t) && abil.some(a => (a.effects || []).length && a.kind !== 'static' && a.kind !== 'replacement' && lc(a.text).includes(w))) return { form: 'by', by: 'effect' };
    // "If this card is in your opening hand, you may begin the game with it on the battlefield" (read/replacement.js OPENING).
    if (abil.some(a => a.kind === 'replacement' && lc(a.text).includes(w) && !require('./replacement').read({ a }, def).unread)) return { form: 'by', by: 'replacement' };
    // ... or filed here, with no replacement ability (Leyline Axe, Leyline of Sanctity): read/replacement.js parse reads this
    // entry into def.rdReps.openingHand (Game#openingHandActions) with the same pattern.
    if (require('./replacement').OPENING.test(lc(text).trim().replace(/\.$/, ''))) return { form: 'by', by: 'replacement' }; }
  // T326 batch 11 (Hazoret, Godseeker: "Hazoret can't attack or block unless you have max speed."): the same words as a static of the
  // card whose restriction effect reads as keywords under its condition (Game#audit, the card lock's static unless check)
  { const same = x => lc(x).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '') === w;
    if ([].concat(def && def.abilities || []).some(a => a && a.kind === 'static' && same(a.text) && (a.effects || []).some(e => { if (!e || e.op !== 'restriction' || !e.condition) return false; let rr = null; try { rr = of(e, a, 'static'); } catch (_) { rr = null; } return !!(rr && rr.kws && rr.kws.length && !rr.unread); })
      && /^(?:this creature|~) can'?t (?:attack|block|attack or block) unless /.test(t))) return { form: 'by', by: 'restriction' }; }
  // "… your opponents can't win the game" split from a static the card's cant_lose effect reads whole, can't-win and all
  // (Herald of Eternal Dawn: read/cant_lose.js noWin; Table#cantWin)
  if (/^(?:you can'?t lose the game and )?your opponents can'?t win the game$/.test(t) && [].concat(def && def.abilities || []).some(a => a && a.kind === 'static' && lc(a.text).includes(t) && (a.effects || []).some(e => e && e.op === 'cant_lose' && e.rd && !e.rd.unread && e.rd.noWin === 'opps'))) return { form: 'by', by: 'cant_lose' };
  // The mana's spend rider printed after a mana ability and filed here (read/add_mana.js parse gives it back: a.rdSpendText)
  if ([].concat(def && def.abilities || []).some(a => a && a.rdSpendText && lc(a.rdSpendText).replace(/\.$/, '').trim() === t)) return { form: 'by', by: 'add_mana' };
  // "You have no maximum hand size" (Game#noMaxHand reads the printed line).
  if (/^you have no maximum hand size$/.test(t)) return { form: 'no_max_hand' };
  if (/^(?:this creature|~) can block any number of creatures$/.test(t) && rdr(def).blockAnySelf) return { form: 'by', by: 'printed' };   // T129 (Table#blockCap)
  // T18: "This spell can't be copied" (See Double, Display of Power, Choreographed Sparks) and "This ability can't be copied [and X
  // can't be 0]" (Gogo): effects.js copyStackSpell / copyStackAbility make no copy of it (noCopyOf). An ability's rule names the
  // one ability whose words hold it (rd.abText, compared whole); "X can't be 0" of an ability's mana X is the activated part's.
  { const m = /^this (spell|ability) can'?t be copied(?: and x can'?t be 0)?$/.exec(t);
    if (m && m[1] === 'spell') return def && !def.isPermanent ? { form: 'no_copy', what: 'spell' } : { unread: text };
    if (m) { const acts = [].concat(def && def.abilities || []).map(a => a && (a.a || a)).filter(a => a && a.kind === 'activated' && lc(a.text).includes(w));
      const xOk = !/x can'?t be 0/.test(t) || acts.every(a => /\{x\}/.test(lc(String(a.text || '').split(':')[0])));
      if (acts.length === 1 && xOk) return { form: 'no_copy', what: 'ability', abText: lc(acts[0].text) };
      return { unread: text }; } }
  // "X can't be 0." (107.3, a rule of the X the card's own cost names). A spell with {X} in its mana cost: { form: 'x_min',
  // xMin: 1 }; Game#castable and legal.js (the person's seat, whose X may otherwise be 0) take the least X from xMinOf(def).
  // An activated ability with X in its cost: Game#activatable never takes X = 0 for a mana X or "sacrifice X" cost (the
  // person's offer starts at 1 too), so the line is the ability's own ('by' activated). Exile-X-from-graveyard costs, whose
  // X may be 0, and anything else stay unread.
  // T326 (Light Up the Night): "If you cast this spell this way, X can't be 0." after a flashback cost with an X part ("Remove X
  // loyalty counters …", "Exile X cards …"): the least X of that way (xAltMinOf; Game#optPartsOk, Game#cast)
  if (/^if you cast this spell this way, x can'?t be 0$/.test(t) && /(?:^|\n)flashback\s*[—–-][^\n]*\b(?:remove|exile) x\b/i.test(String(def && (def.text || def.oracle_text) || ''))) return { form: 'x_min_alt', xMin: 1, mode: 'flashback' };
  if (/^x can'?t be 0$/.test(t)) {
    if (def && def.cost && def.cost.x) return { form: 'x_min', xMin: 1 };
    // "Suspend X—{X}…. X can't be 0." (Aeon Chronicler): the suspend keyword's own (read/keyword.js xMin; Game#castable takes X ≥ 1)
    if (def && (def.alternative || []).some(a => a && a.name === 'suspend' && /\{x\}/i.test(a.cost || '') && /\bx can'?t be 0\b/i.test(a.text || ''))) return { form: 'by', by: 'keyword:suspend' };
    // t326 (Roiling Horror: "Suspend X—{X}{B}{B}{B}. X can't be 0." with the rule filed apart from the suspend cost): read/keyword.js
    // reads the printed line whole (xMin 1; Game#castable takes X ≥ 1)
    if (def && (def.alternative || []).some(a => a && a.name === 'suspend' && /\{x\}/i.test(a.cost || '')) && /(?:^|\n)suspend x\s*[\u2014-]\s*(?:\{[^}]+\})+\.\s*x can'?t be 0\b/i.test(String(def.text || ''))) return { form: 'by', by: 'keyword:suspend' };
    const acts = [].concat(def && def.abilities || []).map(a => a && (a.a || a)).filter(a => a && a.kind === 'activated');
    const xCost = a => { const c = lc(String(a.text || '').split(':')[0]); return /\{x\}|\bsacrifice x\b/.test(c) && !/\bexile x\b|\bremove x\b/.test(c) && (!/waterbend/.test(c) || /^(?:exhaust — )?waterbend \{x\}$/.test(c)); };   // (e2: "Waterbend {X}", Katara: a mana X, helpers or not)
    if (acts.length && acts.some(a => lc(a.text).includes(w)) && acts.filter(a => lc(a.text).includes(w)).every(xCost)) return { form: 'by', by: 'activated' };
    // T326 (Aladdin's Lamp): the line filed apart from the one X-cost ability it follows in the card's text
    { const xs = acts.filter(xCost); if (xs.length === 1 && lc(def && def.text).includes(lc(xs[0].text).trim().replace(/\.$/, '') + ". x can't be 0")) return { form: 'by', by: 'activated' }; }
    // c5c34c (Ludevic, Necrogenius): "{X}{U}{U}{B}{B}, Exile X creature cards from your graveyard: … X can't be 0.": the one ability with a
    // mana X and an exile-X cost, whose X the AI may otherwise take as 0 (Game#activatable: xMinActOf)
    { const gx = acts.filter(a => { const c = lc(String(a.text || '').split(':')[0]); return /\{x\}/.test(c) && /\bexile x [a-z ]*cards? from your graveyard\b/.test(c); });
      if (gx.length === 1 && acts.filter(xCost).length === 0) return { form: 'x_min_act', xMin: 1 }; }
    return { unread: text };
  }
  if (/^enchant [a-z ,]+$/.test(t)) return def && def.keywords && def.keywords.has && def.keywords.has('enchant') ? { form: 'by', by: 'keyword:enchant' } : { unread: text };
  // T158: "Any player may activate this ability [but only during their draw step]" (Saproling Cluster, Land's Edge): read when
  // read/any_activate.js finds the one ability it is about (Game#activatable lets another player activate it).
  if (/^any player may activate this ability\b/.test(t)) return require('./any_activate').ofDef(def) ? { form: 'by', by: 'any_activate' } : { unread: text };
  // T326: "You can't activate this ability during combat." (Djinn of Infinite Deceits): read with the ability (read/activated.js t.notCombat)
  if (/^you can'?t activate this ability during combat$/.test(t.replace(/\.$/, ''))) { const RA = require('./activated'), w = t.replace(/\.$/, '');
    const abil = [].concat(def && def.abilities || []).map(a => a && (a.a || a)).filter(a => a && (a.kind === 'activated' || a.cost));
    return abil.some(a => lc(a.text).includes(w) && !(RA.read(a, def) || {}).unread && ((RA.read(a, def) || {}).t || {}).notCombat) ? { form: 'by', by: 'activated' } : { unread: text }; }
  if (/^only the player this creature is attacking may activate this ability and only during the declare attackers step$/.test(t.replace(/\.$/, ''))) { const x = require('./any_activate').ofDef(def); return x && x.attacked ? { form: 'by', by: 'any_activate' } : { unread: text }; }   // trip3 (Capricopian)
  if (/^only your opponents may activate this ability(?: and only as a sorcery)?$/.test(t)) { const x = require('./any_activate').ofDef(def); return x && x.oppsOnly ? { form: 'by', by: 'any_activate' } : { unread: text }; }   // T162 (Soul Ransom)
  if (ACT_TIMING.test(t) || /^(?:activate (?:no more than|this ability only)|any player may activate)\b/.test(t)) {
    const RA = require('./activated');
    const abil = [].concat(def && def.abilities || [], def && def.gyAbilities || [], def && def.handAbilities || []).map(a => a && (a.a || a)).filter(a => a && (a.kind === 'activated' || a.kind === 'mana' || a.cost));
    if (abil.some(a => lc(a.text).includes(w) && !(RA.read(a, def) || {}).unread)) return { form: 'by', by: 'activated' };
    // t326 (Pit Imp: "{B}: This creature gets +1/+0 until end of turn. Activate no more than twice each turn." with the limit filed here):
    // the one ability whose printed line (read/activated.js printedLine) holds it, read there (t.maxTurn: Game#actTimingWhy)
    if (/^activate (?:this ability )?no more than (?:once|twice|\w+ times) each turn$/.test(w)) { const hold = abil.filter(a => lc(RA.printedLine(a, def)).includes(w));
      if (hold.length === 1 && !(RA.read(hold[0], def) || {}).unread && ((RA.read(hold[0], def) || {}).t || {}).maxTurn) return { form: 'by', by: 'activated' }; }
    return { unread: text };
  }
  { const lk = lockCard(r, def); if (!lk.unread) return lk; }     // a table-wide rule (Table#locksOn reads def.rdr.locks)
  for (const fn of [blkCard, attCard, atkCard, mustCard, mblkCard, tgtCard]) {
    let x = null; try { x = fn(r, def); } catch (_) { x = null; }
    if (x && !x.unread && (x.blk || x.att || x.atk || x.must || x.mblk || x.tgt)) return x;
  }
  return { unread: text };
}
const CARD_READ = {
  other: otherCard,
  enters_tapped: etCard,
  cant_be_countered: uncCard,
  cant_block: blkCard,
  cant_be_blocked: attCard,
  cast_only_if: onlyIfCard,
  cant_untap: untapCard,
  players_cant: lockCard,
  max_one_spell: lockCard,
  cant_attack: atkCard,
  must_attack: mustCard,
  must_block: mblkCard,
  cant_be_targeted: tgtCard,
  // Game#castTimingOk reads rd.timing; the kind is not verified yet (P44 did enters_tapped first).
  cast_timing: timingCard,
};
/** The least X a spell's caster may choose (0 unless the card says "X can't be 0": read as form 'x_min'). */
/** T18: does a card's own rule forbid copying this stack item ("This spell / ability can't be copied": otherCard form no_copy)? */
function noCopyOf(it) {
  const d = it && (it.kind === 'spell' ? it.obj && it.obj.def : it.src && it.src.def);
  if (!d) return false;
  const abText = it.kind === 'ability' && it.ctx && it.ctx.rec && it.ctx.rec.a ? lc(it.ctx.rec.a.text) : null;
  return (d.restrictions || []).some(r => r && (r.kind || 'other') === 'other' && (x => x.form === 'no_copy' && (x.what === 'spell' ? it.kind === 'spell' : it.kind === 'ability' && abText === x.abText))(cardRead(r, d)));
}
/** T326: the least X of an alternative way's X part ("If you cast this spell this way, X can't be 0", Light Up the Night), by mode. */
function xAltMinOf(def, mode) { return (def && def.restrictions || []).some(r => r && (r.kind || 'other') === 'other' && (cardRead(r, def) || {}).form === 'x_min_alt' && cardRead(r, def).mode === mode) ? 1 : 0; }
function xMinActOf(def) { return (def && def.restrictions || []).some(r => r && (r.kind || 'other') === 'other' && cardRead(r, def).form === 'x_min_act') ? 1 : 0; }   // c5c34c (Ludevic)
function xMinOf(def) { return (def && def.restrictions || []).some(r => r && (r.kind || 'other') === 'other' && cardRead(r, def).form === 'x_min') ? 1 : 0; }
/** A static ability that is only a printed self-lure, "All creatures able to block this creature do so." (Nath's Elite): the data
 *  files it as a must_block restriction effect; cards.js moves it to the card's restrictions (mblkCard reads it). */
function selfLureStatic(a) {
  if (!a || a.kind !== 'static' || (a.effects || []).length !== 1) return false;
  const e = a.effects[0];
  return e.op === 'restriction' && e.restriction_kind === 'must_block' && /^all (?:creatures|walls) able to block (?:this creature|~) do so\.?$/i.test(String(a.text || '').trim());   // (e3e415 Marble Priest: "All Walls …")
}
// T60: "Activate only as a sorcery / only during your turn / only once each turn / only if <cond>." filed as a card-level entry
// (kind cast_timing or other) whose activated ability the data holds WITHOUT those words: read/activated.js has already put
// the same timing on the ability (rd.t: Game#activatable honours it), so the entry repeats it. Every clause must be on ONE
// ability's reading; its condition is the lock's words:condition when unread.
function actDup(r, def) {
  const t = lc(r && r.text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  const m = /^activate (?:this ability )?only (.+)$/.exec(t); if (!m) return false;
  const parts = m[1].split(/,? and (?:only )?|, /).map(x => x.trim()).filter(Boolean);
  const RA = require('./activated');
  const abil = [].concat(def && def.abilities || []).map(a => a && (a.a || a)).filter(a => a && (a.kind === 'activated' || (a.kind === 'mana' && a.cost)));
  const fits = (tt, p) => p === 'as a sorcery' ? tt.sorcery : p === 'during your turn' ? tt.yourTurn : p === 'once each turn' ? tt.onceTurn
    : /^if /.test(p) ? (tt.conds || []).some(c => lc(c).replace(/\.$/, '').trim() === p) : false;
  // T129: any timing read/activated.js timing() reads whole ("during your turn, before attackers are declared", "during your
  // upkeep", "during an opponent's upkeep", "during combat and only if <cond>"): every field it sets must be on the ability's
  // own rd.t (Game#activatable enforces rd.t), and its conditions must be among the ability's.
  const tw = RA.timing('Activate only ' + m[1] + '.');
  const cl = c => lc(c).replace(/\.$/, '').trim();
  const same = tt => !tw.unread && Object.entries(tw.t).some(([k, v]) => Array.isArray(v) ? v.length : v) && Object.entries(tw.t).every(([k, v]) => (k === 'conds' ? v.every(c => (tt.conds || []).some(x => cl(x) === cl(c))) : !v || tt[k] === v));
  return abil.some(a => { if (lc(a.text).includes(t)) return false; const rd = RA.read(a, def); return rd && !rd.unread && rd.t && (parts.every(p => fits(rd.t, p)) || same(rd.t)); });
}
// T129: an entry that is only one of the card's keyword lines ("Aftermath" on an aftermath half, "Start your engines!", "Champion
// an Elemental", "Strive — This spell costs {1}{U} more ..."): that keyword's own part reads it (any kind the data gave it). A
// keyword with words after its name counts only where its own reader reads them (champion's quality, strive's cost).
function kwLine(r, def) {
  const kws = def && def.keywords && def.keywords.keys ? [...def.keywords.keys()].map(x => lc(x)) : [];
  if (!kws.length) return null;
  const w = lc(r && r.text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  if (kws.includes(w)) return w;
  if (kws.includes('aftermath') && /^cast this spell only from your graveyard(?:\. then exile it)?$/.test(w)) return 'aftermath';   // T319: its reminder (702.127a; Farm // Market)
  if (/^champion an? [a-z]+$/.test(w) && kws.includes('champion')) { const rc = require('./keyword').kw1(def, 'champion'); const q = rc && rc.param && rc.param.subs && rc.param.subs.length === 1 && Object.keys(rc.param).length === 1 ? lc(rc.param.subs[0]) : null; if (q && w === 'champion ' + (/^[aeiou]/.test(q) ? 'an ' : 'a ') + q) return 'champion'; }
  if (/^strive — this spell costs (?:\{[^}]+\})+ more to cast for each target beyond the first$/.test(w) && kws.includes('strive')) { const c = require('./ability_word').striveOf(def); if (c && w.includes(lc(c) + ' more')) return 'strive'; }
  return null;
}
/** Read one card-level restriction entry: r.rd. */
function cardRead(r, def) {
  if (!r) return null;
  const key = (r.kind || '') + '|' + (r.text || '');
  if (r.rd && r.rd.key === key && r.rd.k) return r.rd;
  const k = r.kind || 'other', fn = CARD_READ[k];
  const kl = kwLine(r, def);
  // T129: "You may choose not to untap this <permanent> during your untap step" filed as an entry (cant_untap / other): the
  // printed flag def.rdr.mayNotUntap holds the same sentence (Game#untapStep asks pilot.chooseKeepTapped).
  const mnu = /^you may choose not to untap\b[^.]* during your untap step\.?$/i.test(String(r.text || '').trim()) && rdr(def).mayNotUntap;
  // e2 (Hypersonic Dragon): a cast permission cards.js flashPermStatic made the static of (read/grant_keyword.js cast_flash)
  if (k === 'cast_timing' && r.flashStatic) { const rd = { key, k, form: 'by', by: 'grant_keyword' }; Object.defineProperty(r, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // T158: Well of Knowledge's "Any player may activate this ability but only during their draw step" is filed as cast_timing
  if (k === 'cast_timing' && /^any player may activate this ability\b/i.test(String(r.text || '').trim()) && require('./any_activate').ofDef(def)) { const rd = { key, k, form: 'by', by: 'any_activate' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // T326 (Mana Cache): "Any player may activate this ability but only during their turn before the end step." filed as other, about the
  // card's mana ability (read/any_activate.js manaOf; Game#sources)
  if (k === 'other' && /^any player may activate this ability but only during their turn before the end step\.?$/i.test(String(r.text || '').trim()) && require('./any_activate').manaOf(def)) { const rd = { key, k, form: 'by', by: 'any_activate' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // e3e415 (Cogwork Tracker): "This creature attacks a player you noted for cards named ~ each combat if able.": no player was noted in a
  // draft (read/draft.js), so only its other entry, "This creature attacks each combat if able.", binds it
  if (k === 'must_attack' && require('./draft').noted(r.text) && /\battacks a player you noted for cards named [^.]+ each combat if able\.?$/i.test(String(r.text || '').trim())) { const rd = { key, k, form: 'by', by: 'draft' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // c5c34c (Goblin Brawler): "This creature can't be equipped." filed as other: read/attach.js rules noEquip (Game / effects cantEquip)
  if (k === 'other' && /^(?:this creature|~) can'?t be equipped\.?$/i.test(String(r.text || '').trim()) && def && require('./attach').cantEquip({ def })) { const rd = { key, k, form: 'by', by: 'attach' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // T214: "You may cast this card from your graveyard, but not from anywhere else." (Haakon): the graveyard cast is read/cost.js
  // castSelf's; this entry forbids every other zone (Game#castable 'only_from')
  if (/^you may cast this card from your graveyard, but not from anywhere else\.?$/i.test(String(r.text || '').trim())) { const rd = { key, k, form: 'only_from', zones: ['graveyard'] }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // e2 (Hogaak, Arisen Necropolis): "You can't spend mana to cast this spell.": only what convoke, delve and the like pay may pay its
  // cost (Game#castable noMana)
  if (/^you can'?t spend mana to cast this spell\.?$/i.test(String(r.text || '').trim())) { const rd = { key, k, form: 'no_mana' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // e3e415 (Pinpoint Avalanche): "The damage can't be prevented." filed as an entry after a spell's one damage sentence: that
  // damage's own (read/damage.js noPrevent)
  if (k === 'other' && /^the damage can'?t be prevented\.?$/i.test(String(r.text || '').trim()) && def && /^[^.]*\bdeals? \d+ damage to [^.]+\.\s*the damage can'?t be prevented\.?$/i.test(String(def.text || '').trim())) { const rd = { key, k, form: 'by', by: 'damage' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // T248: "Activate only once each turn." filed as an entry beside "Crew N. Activate only once each turn." (Luxurious Locomotive):
  // the crew keyword's own reading holds it (read/keyword.js crew once; Game#crew crewActKey)
  if (k === 'other' && /^activate only once each turn\.?$/i.test(String(r.text || '').trim()) && def && def.keywords && def.keywords.has && def.keywords.has('crew')) { let ck = null; try { ck = require('./keyword').kw1(def, 'crew'); } catch (_) { ck = null; } if (ck && ck.once && !ck.unread) { const rd = { key, k, form: 'by', by: 'keyword:crew' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; } }
  // T326 batch 12: "You can't cast more than one spell this way each turn." beside "You may cast spells from among cards exiled with
  // this enchantment." (Hedonist's Trove): that permission's own limit (read/play_from_zone.js oncePerTurn, Game#exilePlayable)
  if (k === 'max_one_spell' && /^you can'?t cast more than one spell this way each turn\.?$/i.test(String(r.text || '').trim()) && /\byou may cast spells from among cards exiled with (?:this [a-z]+|~)\. you can'?t cast more than one spell this way each turn\b/i.test(String((def && def.text) || '').replace(/\s+/g, ' '))) { const rd = { key, k, form: 'by', by: 'play_from_zone' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // e2 (Arcade Gannon): the once-per-turn graveyard cast permission's own sentence, filed again as an entry: the permission's (read/play_from_zone.js)
  if (k === 'other' && /^once during each of your turns, you may cast an? [a-z]+(?: or [a-z]+)* spell from your graveyard with mana value less than or equal to [^.]+\.?$/i.test(String(r.text || '').trim()) && def && (def.statics || []).some(rec => ((rec.a && rec.a.effects) || []).some(e => { if (!e || e.op !== 'play_from_zone') return false; const x = require('./play_from_zone').read(e, rec.a, def); return !!x && x.form === 'static' && x.st && x.st.mvAmt; }))) { const rd = { key, k, form: 'by', by: 'play_from_zone' }; Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false }); return rd; }
  // trip3 (Martyrdom): "Until end of turn, target creature you control gains "{0}: …" Only you may activate this ability.": the granted
  // ability is activated by the creature's controller, the spell's controller (Game#activatable: only the controller activates),
  // and the grant lasts until end of turn on a creature you control
  if (k === 'other' && /^only you may activate this ability\.?$/i.test(String(r.text || '').trim()) && def && !def.isPermanent && /^until end of turn, target creature you control gains "\{[^}]*\}: [^"]+"\s*only you may activate this ability\.?$/i.test(String(def.text || '').replace(/\n/g, ' ').trim())) { const rd = { key, k, form: 'by', by: 'grant_controller' }; Object.defineProperty(r, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  // T326 (Enduring Renewal): "Play with your hand revealed." (as read/reveal.js hands_revealed: public information, nothing the engine
  // plays differently)
  if (k === 'other' && /^play with your hand revealed\.?$/i.test(String(r.text || '').trim())) { const rd = { key, k, form: 'hand_revealed' }; Object.defineProperty(r, 'rd', { value: rd, enumerable: false, writable: true, configurable: true }); return rd; }
  let rd = Object.assign({ key, k }, (k === 'other' || k === 'cast_timing') && actDup(r, def) ? { form: 'by', by: 'activated', timing: null } : fn ? fn(r, def) : { unread: 'kind not read: ' + (r.text || '') });
  // T190: one sentence of rules about the permanent itself, filed once per kind ("Alexios attacks each combat if able, can't be
  // sacrificed, and can't attack its owner."): each entry reads its own clause, only when every clause is read by its kind
  if (rd.unread) { const sl = selfListRead(r, def, k); if (sl) rd = Object.assign({ key, k }, sl); }
  // (only where the kind's own reader leaves it unread: a reading it already has stays as it was)
  if (rd.unread && (kl || mnu)) rd = Object.assign({ key, k }, kl ? { form: 'by', by: 'keyword:' + kl } : { form: 'by', by: 'printed' });
  // T150: an entry of another kind whose whole sentence is a table lock the card's printed rules hold (Razorjaw Oni's cant_block
  // "Black creatures can't block."): read as that lock (lockCard), only where the kind's own reader leaves it unread
  if (rd.unread && k !== 'players_cant' && k !== 'max_one_spell' && def && def.rdr) {   // (def.rdr built: printed() itself reads entries)
  const lk = lockCard(r, def); if (lk && !lk.unread) rd = Object.assign({ key, k }, lk); }
  // T155: shapes several cards share whose rule the game enforces itself (genCard), only where the kind's own reader leaves it unread
  if (rd.unread) { const gx = genCard(r, def); if (gx) rd = Object.assign({ key, k }, gx); }
  Object.defineProperty(r, 'rd', { value: rd, writable: true, configurable: true, enumerable: false });
  return rd;
}
// T190: the clauses of a self list ("~ attacks each combat if able, can't be sacrificed, and can't attack its owner") and the entry
// kind each one belongs to; null when it is not such a list or a clause has no kind here
const SELF_CLAUSE = [[/^attacks each combat if able$/, 'must_attack'], [/^can'?t attack\b/, 'cant_attack'], [/^can'?t block\b/, 'cant_block'], [/^can'?t be sacrificed$/, 'sac']];
function selfListRead(r, def, k) {
  if (!def || !r || !r.text) return null;
  let t = lc(r.text).replace(/\s*\([^)]*\)/g, '').trim().replace(/\.$/, '');
  const first = lc(String(def.name || '').split(' // ')[0]).split(/[ ,]/)[0];
  t = selfWords(t, def); if (first && t.indexOf(first + ' ') === 0) t = '~' + t.slice(first.length);
  const m = /^(?:~|this creature) (.+)$/.exec(t); if (!m) return null;
  const parts = m[1].split(/,? and |, /).map(x => x.trim()).filter(Boolean); if (parts.length < 2) return null;
  const kinds = parts.map(c => (SELF_CLAUSE.find(([re]) => re.test(c)) || [])[1]); if (kinds.some(x => !x)) return null;
  const has = kd => kd === 'sac' ? !!require('./sacrifice_forced').protectLine(r.text, def) : (def.restrictions || []).some(x => x && x.kind === kd && x.text === r.text);
  if (!kinds.every(has)) return null;
  const mine = k === 'other' || k === 'cant_be_sacrificed' ? 'sac' : k; const i = kinds.indexOf(mine); if (i < 0) return null;
  if (mine === 'sac') return { form: 'by', by: 'sacrifice_forced' };
  const fn = CARD_READ[k]; const one = fn && fn({ kind: k, text: '~ ' + parts[i] + '.' }, def);
  return one && !one.unread ? one : null;
}
const COLX = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/**
 * T155: card-level sentences the game holds directly:
 *  - "Spend only <colour> mana on X." on a spell with {X} in its mana cost (Consume Spirit): Game#castCost pays X with pips of
 *    that colour (rd.xColour). One colour only ("black and/or red" stays unread).
 *  - "This creature can't attack [or block] unless you pay {N} [for each +1/+1 counter on it]." (Qal Sisma Behemoth, Myr
 *    Prototype, Phyrexian Marauder): rd.selfTax { n, per, atk, blk }; Table#payAttackTax / payBlockSelfTax charge it per creature.
 *  - "You can't choose an untapped <permanent|creature> as this spell's target as you cast it." on an Aura (Dream Leash,
 *    Enthralling Hold): rd.tappedTarget; Game#enchantOk keeps the cast-time hosts to tapped ones (not on resolution).
 */
function genCard(r, def) {
  const t = lc(r && r.text).trim().replace(/\.$/, ''); let m;
  if (require('./skip_step').restrictionSkip(r)) return { form: 'skip_static' };   // T326 (Taigam, Sidisi's Hand): read/skip_step.js def.skipStatic
  if (/^spend only mana produced by creatures to cast this spell$/.test(t) && def && !def.isLand) return { form: 'creature_mana' };
  if (/^spend only mana produced by basic lands to cast this spell$/.test(t) && def && !def.isLand) return { form: 'basic_mana' };   // c5 (Imperiosaur): Game#sourcesFor / #poolFor   // e2 (Myr Superion): Game#sourcesFor / #poolFor
  if ((m = /^spend only (white|blue|black|red|green) mana on x$/.exec(t)) && def && def.cost && def.cost.x && !def.isPermanent) return { form: 'x_colour', xColour: COLX[m[1]] };
  // c5c34c (Soul Burn): "Spend only black and/or red mana on X.": X paid with hybrid pips of the two (mana.js 'BR'); Game#cast records the {B}
  // among them (obj.xColourSpent) for its life gain cap (read/gain_life.js 'victim_xb')
  if ((m = /^spend only (white|blue|black|red|green) and\/or (white|blue|black|red|green) mana on x$/.exec(t)) && def && def.cost && def.cost.x && !def.isPermanent) return { form: 'x_colour', xColour: COLX[m[1]] + COLX[m[2]] };
  /* c5c34c (Emblazoned Golem): "Kicker {X} … Spend only colored mana on X. No more than one mana of each color may be spent this way.": the
     kicker's X is paid with one pip each of different colours (Game#castable: as many colours as it can pay, kickXDistinctOf) */
  if (/^spend only colou?red mana on x\. no more than one mana of each colou?r may be spent this way$/.test(t) && def && /^kicker \{x\}/im.test(String(def.text || ''))) return { form: 'kick_x_distinct' };
  if ((m = /^(?:this creature|~) can'?t (attack or block|attack|block) unless you pay \{(\d+)\}( for each \+1\/\+1 counter on it)?$/.exec(selfName(def, t))) && def && def.types && def.types.has && def.types.has('creature'))
    return { form: 'self_tax', selfTax: { n: +m[2], per: m[3] ? '+1/+1' : null, atk: /attack/.test(m[1]), blk: /block/.test(m[1]) } };
  // t326 (Hipparion): "can't block creatures with power N or greater unless you pay {M}": its own block tax, only against those attackers (Table#payBlockSelfTax)
  if ((m = /^(?:this creature|~) can'?t block creatures with power (\d+) or greater unless you pay \{(\d+)\}$/.exec(selfName(def, t))) && def && def.types && def.types.has && def.types.has('creature'))
    return { form: 'self_tax', selfTax: { n: +m[2], per: null, atk: false, blk: true, vsPowGe: +m[1] } };
  if ((m = /^you can'?t choose an untapped (permanent|creature) as this spell'?s target as you cast it$/.exec(t)) && def && def.isAura) return { form: 'tapped_target' };
  // T168: "X can't be greater than the number of players in the game." on a spell with {X} (Open the Way): xMaxOf caps X
  if (/^x can'?t be greater than the number of players in the game$/.test(t) && def && def.cost && def.cost.x) return { form: 'x_max', xMax: 'players' };
  // "you may pay {X}. If you do, create X … tokens. X can't be greater than the amount of life you lost this turn" (Mortarion):
  // the ability's X (effects.js, flow 15), not a cast's
  if (/^x can'?t be greater than the amount of life you lost this turn$/.test(t) && def && /\byou may pay \{x\}\. if you do\b/i.test(def.text || def.oracle_text || '')) return { form: 'x_max', xMax: 'life_lost' };
  // e2 (Soul Immolation): "X can't be greater than the greatest toughness among creatures you control." beside its blight X cost
  // c5c34c (Winter's Chill): "X can't be greater than the number of snow lands you control."
  if (/^x can'?t be greater than the number of snow lands you control$/.test(t) && def && def.cost && def.cost.x) return { form: 'x_max', xMax: 'snow_lands' };
  if (/^x can'?t be greater than the greatest toughness among creatures you control$/.test(t) && def && /\bblight x\b/i.test(def.text || def.oracle_text || '')) return { form: 'x_max', xMax: 'greatest_tough' };
  return null;
}
/** T168: the most X may be ("X can't be greater than the number of players in the game", 601.2b / 800.4: players still in it), or Infinity. */
/** T221: the X cap when the spell is cast as though it had flash only by "if X is N or less" (Silver Scrutiny), or null. */
function flashXOf(def) { for (const r of (def && def.restrictions) || []) { if (r.kind !== 'cast_timing') continue; const rd = cardRead(r, def); if (rd && rd.form === 'flash_if' && rd.flashX != null) return rd.flashX; } return null; }
const WORD_N = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
function xMaxOf(def, g) {
  for (const r of (def && def.restrictions) || []) { const rd = cardRead(r, def); if (rd && rd.form === 'x_max' && rd.xMax === 'players') return g && g.table ? g.table.games.filter(h => !h.eliminated).length : 1;
    if (rd && rd.form === 'x_max' && rd.xMax === 'life_lost') return g && g.lostThisTurn ? g.lostThisTurn() : 0;
    if (rd && rd.form === 'x_max' && rd.xMax === 'snow_lands') return g ? g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && g.isLandObj(o) && !!(o.def.supertypes && o.def.supertypes.has('snow'))).length : 0;   // c5c34c (Winter's Chill)
    if (rd && rd.form === 'x_max' && rd.xMax === 'greatest_tough') return g ? g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && g.isCreature(o)).reduce((m, o) => Math.max(m, g.chars(o).toughness), 0) : 0; }
  return Infinity;
}
/** e2 (Myr Superion): "Spend only mana produced by creatures to cast this spell." */
/** c5 (Imperiosaur): "Spend only mana produced by basic lands to cast this spell." */
function basicManaOf(def) { for (const r of (def && def.restrictions) || []) { const rd = cardRead(r, def); if (rd && rd.form === 'basic_mana') return true; } return false; }
function creatureManaOf(def) { for (const r of (def && def.restrictions) || []) { const rd = cardRead(r, def); if (rd && rd.form === 'creature_mana') return true; } return false; }
/** T155: the colour X must be paid with ("Spend only black mana on X"), or null. */
function kickXDistinctOf(def) { for (const r of (def && def.restrictions) || []) { const rd = cardRead(r, def); if (rd && rd.form === 'kick_x_distinct') return true; } return false; }
function xColourOf(def) { for (const r of (def && def.restrictions) || []) { const rd = cardRead(r, def); if (rd && rd.form === 'x_colour') return rd.xColour; } return null; }
/** T155: the creature's own tax to attack (`what` 'atk') or block ('blk') on permanent `o` of game `g`: mana N, or 0. */
function selfTaxOf(def, what, o, vsPow) {
  let n = 0; const seen = new Set();
  for (const r of (def && def.restrictions) || []) { const rd = cardRead(r, def); if (!rd || rd.form !== 'self_tax' || !rd.selfTax[what] || seen.has(lc(r.text))) continue; seen.add(lc(r.text));
    if (rd.selfTax.vsPowGe != null && !(vsPow != null && vsPow >= rd.selfTax.vsPowGe)) continue;   // (t326 Hipparion: vsPow, the greatest power among the creatures it blocks)
    n += rd.selfTax.per ? rd.selfTax.n * (((o && o.counters) || {})[rd.selfTax.per] || 0) : rd.selfTax.n; }
  return n;
}
/** T155: an Aura that can only be cast at a tapped permanent. */
function tappedTargetOnly(def) { return ((def && def.restrictions) || []).some(r => { const rd = cardRead(r, def); return rd && rd.form === 'tapped_target'; }); }

/** "You have no maximum hand size" in an emblem's words (Game#noMaxHand). */
const emblemNoMax = text => /\byou have no maximum hand size\b/i.test(String(text || ''));

function walk(effs, a, def, where) {
  for (const e of effs || []) {
    if (!e) continue;
    if (e.op === 'restriction') read(e, a, def, where);
    walk(e.sub, a, def, where); walk([].concat(e.then || []), a, def, where); walk([].concat(e.else || []), a, def, where);
    if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o), a, def, where);
  }
}
// T31 (Sea Serpent, Kukemssa Serpent, Dreamwinder: "This creature can't attack unless defending player controls an Island"): the
// data sometimes files a conditional self rule only as a static restriction, with no card-level entry; Game#cardAttackWhy /
// Table#cardRules read the rule per defending player (508.1c), a granted keyword cannot (its condition has no defending player).
// The static's sentence becomes the card-level entry when that entry's reader reads it with its condition (rd.atk / rd.blk .when).
const SELF_RULE = /^this creature can'?t (attack|block)(?: or block)? (?:unless|if)\b/;
// T97: the static "~ can't be blocked unless all creatures defending player controls block it" is the card-level rule above
const ALL_DEF = /^(?:this creature|~) can'?t be blocked unless all creatures defending player controls block it\.?$/;
const selfName = (def, at) => { const t = lc(at).trim(), first = lc(String((def && def.name) || '').split(' // ')[0]).split(/[ ,]/)[0]; return first && t.indexOf(first + ' can') === 0 ? '~' + t.slice(first.length) : t; };
function condRule(def, at) {
  if (ALL_DEF.test(selfName(def, at))) { for (const r of def.restrictions || []) { if (lc(r.text).trim() !== lc(at).trim()) continue; const rd = cardRead(r, def); if (rd && !rd.unread && rd.att && rd.att.allDef) return r; } return null; }
  const t = lc(at).trim(); if (!SELF_RULE.test(t)) return null;
  for (const r of def.restrictions || []) { if (lc(r.text).trim() !== t) continue; const rd = cardRead(r, def); if (rd && !rd.unread && ((rd.atk && rd.atk.when) || (rd.blk && rd.blk.when))) return r; }
  return null;
}
function addCondRules(def) {
  // T129: a self "can't be the target of ..." filed only as a static restriction effect (Tetsuo Umezawa, Fiendslayer Paladin,
  // Mercenary Informer, Thrun): the card-level entry tgtCard reads (effects.js cardTgtBlocks), when it reads the whole sentence
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'static' || (a.effects || []).length !== 1 || !a.effects[0] || a.effects[0].op !== 'restriction' || a.effects[0].restriction_kind !== 'cant_be_targeted' || a.effects[0].condition) continue;
    if (/^enchanted\b/i.test(String(a.text || '').trim()) || (def.restrictions || []).some(r => lc(r.text).trim() === lc(a.text).trim())) continue;
    const r = { kind: 'cant_be_targeted', text: a.text }; const rd = cardRead(r, def);
    if (rd && !rd.unread && rd.tgt) { def.restrictions = (def.restrictions || []).concat(r); a.effects[0].rdBy = 'card_rule'; }
  }
  // T326: a rule filed only as a static effect, read as the card-level entry it is: "Each opponent must attack with at least one
  // creature each combat if able" (Seeker of Slaanesh, mustCard rd.mustOne, Game#forceGoaded); "All creatures able to block this
  // creature or enchanted creature do so" (Noble Quarry, mblkCard rd.mblk.orEnchanted, Table#lures)
  for (const a of def.abilities || []) {
    const k = a && a.kind === 'static' && (a.effects || []).length === 1 && a.effects[0] && a.effects[0].op === 'restriction' && (!a.effects[0].condition || a.effects[0].restriction_kind === 'must_block') && a.effects[0].restriction_kind;
    const thrLure = k === 'must_block' && a.effects[0].condition && /^threshold — as long as there are seven or more cards in your graveyard, all creatures able to block enchanted creature do so\.?$/i.test(String(a.text || '').trim());   /* c5c34c (Seton's Desire) */
    if (k !== 'must_attack' && k !== 'must_be_blocked' && !thrLure) continue;
    if ((def.restrictions || []).some(r => lc(r.text).trim() === lc(a.text).trim())) continue;
    const r = { kind: k === 'must_be_blocked' ? 'must_block' : k, text: a.text }; const rd = cardRead(r, def);
    if (rd && !rd.unread && (rd.mustOne || (rd.mblk && (rd.mblk.orEnchanted || rd.mblk.enchOnly)))) def.restrictions = (def.restrictions || []).concat(r);
  }
  for (const a of def.abilities || []) {
    if (a && a.kind === 'static' && ALL_DEF.test(selfName(def, a.text)) && (a.effects || []).some(x => x && x.op === 'restriction' && x.restriction_kind === 'cant_be_blocked') && !(def.restrictions || []).some(r => lc(r.text).trim() === lc(a.text).trim())) {
      const r = { kind: 'cant_be_blocked', text: a.text }; const rd = cardRead(r, def); if (rd && !rd.unread && rd.att && rd.att.allDef) def.restrictions = (def.restrictions || []).concat(r);
    }
  }
  /* c5c34c (Veiled Serpent): 'it becomes a 4/4 Serpent creature with "This creature can't attack unless defending player controls an
     Island."' for good: that rule is the card's own while it is a creature (the card-level entry; read/grant_ability.js by 'card_rule') */
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'triggered' || !(a.effects || []).some(x => x && x.op === 'change_type' && x.duration === 'permanent' && x.becomes && (x.becomes.types || []).includes('creature'))) continue;
    for (const e of a.effects) {
      if (!e || e.op !== 'grant_ability' || !(e.target && e.target.object && e.target.object.or_self) || !(e.granted && e.granted.kind === 'static') || !/^this creature can'?t attack unless defending player controls an? (?:plains|island|swamp|mountain|forest)\.?$/.test(lc(e.text).trim())) continue;
      if ((def.restrictions || []).some(r => lc(r.text).trim() === lc(e.text).trim())) continue;
      const r = { kind: 'cant_attack', text: e.text }; const rd = cardRead(r, def);
      if (rd && !rd.unread && rd.atk && rd.atk.when) def.restrictions = (def.restrictions || []).concat(r);
    }
  }
  for (const a of def.abilities || []) {
    if (!a || a.kind !== 'static' || !SELF_RULE.test(lc(a.text).trim())) continue;
    const e = (a.effects || []).find(x => x && x.op === 'restriction' && (x.restriction_kind === 'cant_attack' || x.restriction_kind === 'cant_block') && x.condition);
    if (!e || (def.restrictions || []).some(r => lc(r.text).trim() === lc(a.text).trim())) continue;
    const r = { kind: e.restriction_kind, text: a.text }; const rd = cardRead(r, def);
    if (rd && !rd.unread && ((rd.atk && rd.atk.when) || (rd.blk && rd.blk.when))) def.restrictions = (def.restrictions || []).concat(r);
  }
}
function parse(def) {
  def.rdr = printed(def);
  addCondRules(def);
  for (const r of def.restrictions || []) cardRead(r, def);         // P44: r.rd per card-level restriction (after def.rdr: some read it)
  const W = { activated: 'activated', triggers: 'triggered', statics: 'static', replacements: 'replacement', gyAbilities: 'activated', handAbilities: 'activated', loyaltyAbilities: 'activated', manaAbilities: 'mana' };
  const seen = new Set();
  for (const k of Object.keys(W)) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) { seen.add(a); walk(a.effects, a, def, def.isPermanent || k !== 'statics' ? W[k] : 'spell'); } }
  for (const a of def.abilities || []) if (a && a.effects && !seen.has(a)) walk(a.effects, a, def, a.kind === 'triggered' ? 'triggered' : a.kind === 'static' ? (def.isPermanent ? 'static' : 'spell') : a.kind);
  // Every block requirement the card has is a must_block read here (the rest stay a recorded gap).
  if (def.rdr.blockReq) {
    let all = true, any = false;
    // (T326 Tower Above, read/grant_ability.js: a spell's quoted trigger grant, its own copies of the requirement, each read in the
    // trigger's words; the spell's copies are the grant's)
    const grantReq = e => { if (e.op !== 'grant_ability' || !(e.sub || []).length || !(e.sub || []).every(x => x && x.op === 'restriction')) return false;
      let st = null; try { const g0 = require('./grant_ability').read(e, null, def); st = g0 && g0.st; } catch (_) { st = null; }
      const ra = st && st.kind === 'grant_trigger' && st.rec && st.rec.a; if (!ra || ra.effects === e.sub) return false;
      for (const c of ra.effects) { const ct = c.text || String(ra.text || '').replace(/^when(?:ever)? [^,]+, /i, ''); if (!/if able/i.test(ct)) continue; any = true; const b = blockReqOf(c, Object.assign({ kind: 'triggered' }, ra), ra.text || '', ct, def); if (!b) all = false; }
      return true; };
    const look = effs => { for (const e of effs || []) { if (!e) continue; if (grantReq(e)) continue; if (e.op === 'restriction' && !(e.rd && e.rd.form === 'block_chooser' && !e.rd.unread) && /if able|do so|must be blocked/i.test((e.text || '') + ' ' + ((e.rd && e.rd.key) || '')) && !(e.rd && !e.rd.unread && e.rd.kws && e.rd.kws.length && e.rd.kws.every(k => k === 'block_any') && !/if able/i.test(e.text || '')) /* (c5 Blaze of Glory: "can block any number" beside the requirement, the key holding the ability's words) */ && !(e.rd && !e.rd.unread && e.rd.kws && e.rd.kws.length && e.rd.kws.every(k => /^blim:/.test(k)) && !/if able|do so|must be blocked/i.test(e.text || '')) && !(e.rd && !e.rd.unread && e.rd.kws && e.rd.kws.length && e.rd.kws.every(k => k === 'must_attack' || k === 'cant_attack' || k === 'cant_block')) /* (t326 Boros Battleshaper: an attack requirement or a ban, read as its keyword, is no block requirement) */ && !(e.rd && !e.rd.unread && e.rd.by === 'attack_rule') /* (c5c34c Magnetic Web: its attack requirement, Game#forceGoaded) */) {   /* (T326 Glorfindel: a block limit beside a lure mode, the key holding the ability's words, is no requirement) */ any = true; if (!(e.rd && e.rd.form === 'block_req' && !e.rd.unread) && !(e.rd && e.rd.kws && e.rd.kws.some(k => /^lure_/.test(k))) && !(e.rd && e.rd.kws && e.rd.kws.includes('must_block') && !/\bblocks? (it|that|this creature)\b|do so|must be blocked/i.test(e.rd.key)) && !(e.rd && !e.rd.unread && e.rd.kws && e.rd.kws.length === 1 && e.rd.kws[0] === 'must_block' && e._pickOf && e._pickOf.restriction_kind === 'must_attack') /* (t326 Boros Battleshaper: "attacks or blocks … if able", the attack requirement's target) */) all = false; } look(e.sub); look([].concat(e.then || [])); look([].concat(e.else || [])); if (e.modes && e.modes.options) for (const o of e.modes.options) look([].concat(o)); } };   // (T306: a mode's requirement too, You've Been Caught Stealing)
    for (const a of def.abilities || []) look(a && a.effects);
    def.rdr.blockReqRead = any && all;
    // P44d: the card's own block requirement / lure, read from its card-level entry (rd.mblk / rd.must.block; Table#declareBlocks)
    if (!def.rdr.blockReqRead) {
      const req = lc(def.rdr.blockReq).replace(/\.$/, '').trim();
      def.rdr.blockReqRead = (def.restrictions || []).some(r => (r.kind === 'must_block' || r.kind === 'must_attack' || (r.kind === 'other' && (cardRead(r, def).mblk || cardRead(r, def).must))) && !cardRead(r, def).unread && lc(r.text).includes(req.replace(/^[^,]*?(this creature|~)/, '$1').slice(-30)));
    }
  }
}
/** A card's printed rules, read now if the def was built without the reader (a def made at runtime). */
// T326 (Scheming Fence): a static "Activated abilities of the chosen permanent can't be activated." on a card whose entering choice
// is a nonland permanent (read/choose.js nonland_perm): Table#actBanWhy asks this of each permanent with a chosenPerm
const CHOSEN_LOCK = /^activated abilities of the chosen permanent can'?t be activated\.?$/;
function lockChosenOf(def) {
  if (!def) return false; if ('_lockChosen' in def) return def._lockChosen;
  const v = (def.statics || []).some(r => r && r.a && CHOSEN_LOCK.test(lc(r.a.text).trim()) && (r.a.effects || []).some(e => e && e.op === 'restriction' && e.restriction_kind === 'cant_activate'))
    && (require('./choose').enterChoices(def) || []).some(c => c && c.kind === 'nonland_perm');
  Object.defineProperty(def, '_lockChosen', { value: v, writable: true, configurable: true, enumerable: false }); return v;
}
function rdr(def) { return def ? (def.rdr || (def.rdr = printed(def))) : null; }
/** e.rd, read now if the effect was built after the card was loaded (a granted or runtime effect). */
/** T326 (Sulu, Heroic Helmsman): does this card crew and station as though its power were tripled? */
function tripleCrew(def) { return !!def && String(def.text || '').split('\n').some(l => require('./keyword').TRIPLE_CREW.test(l.trim())); }
function of(e, a, where) { return (e.rd && (!a || !a.text || e.rd.key.indexOf('|' + String(a.text || '') + '|') >= 0)) ? e.rd : read(e, a || {}, null, where || 'spell'); }

// T215: a card that says "<Name> / This creature isn't legendary if it's a token." (Aeve): its token copies are not legendary
function notLegendTok(def) {
  if (!def) return false; if ('_nlt' in def) return def._nlt;
  const nm = String(def.name || '').split(' // ')[0].split(/,/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const v = new RegExp('(?:^|\\n)(?:' + nm + '|this creature|~) isn\'?t legendary if it\'?s a token\\.?(?:\\n|$)', 'i').test(String(def.faceText || def.text || ''));
  Object.defineProperty(def, '_nlt', { value: v, writable: true, configurable: true, enumerable: false }); return v;
}
const LAND_TGT_BAN = /^lands on the battlefield and land cards in graveyards can'?t be the targets of spells or abilities your opponents control\.?$/i;
/** Tomik: does this card say its controller's lands-and-graveyard-lands target ban? (cached on the def) */
function landTgtBanDef(def) { if (!def) return false; if (def._landTgtBan === undefined) def._landTgtBan = [].concat(def.statics || [], def.restrictionRecs || []).some(r => LAND_TGT_BAN.test(String((r && r.a && r.a.text) || '').trim())) || String(def.text || '').split('\n').some(l => LAND_TGT_BAN.test(l.trim())); return def._landTgtBan; }
module.exports = { landTgtBanDef, kickXDistinctOf, xMinActOf, tripleCrew, poisonOne, creatureManaOf, basicManaOf, lockChosenOf, MB_DIR, xAltMinOf, flashXOf, xMaxOf, notLegendTok, xColourOf, selfTaxOf, tappedTargetOnly, selfStaticRead, noCopyOf, selfLureStatic, xMinOf, attackerSpec, blimWords, blimFits, blockerSpec, actBanKw,actBanOf, cardRead, CARD_READ, fitsSpec, specOf, condOf, blockMore, uncSpec, parse, read, of, rdr, extraLandN, noRegenIn, untapsNot, blockLimit, blimOf, kwsFor, staticOf, manaPersists, locksIn, lockKinds, LOCKS, printed, entersTappedForm, timingOf, emblemNoMax, spellTypes, NO_REGEN };
