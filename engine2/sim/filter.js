'use strict';
// e3: names first printed in a set ("with a name originally printed in the <set> expansion"; engine2/sim/data/original-sets.json)
let ORIG = null;
/** An object's mana value where it is: a spell on the stack counts the X chosen for it (202.3e; house playtest A44: "X is that
 *  spell's mana value" read Blaze with X=4 as 1). Game#cast sets obj.castX. */
const mvNow = o => (o.def.mv || 0) + (o.zone === 'stack' ? o.castX || 0 : 0);

/** Is a spell or ability resolving now? (a table game: Table#run; with no table every call is a resolution) */
const resolvingNow = g => !g.table || (g.table.resolveOpen || 0) > 0;

/** Did o enter the battlefield during the turn now being played? (house playtest A25: Game#turn is the round, shared by every
 *  seat, so "entered this turn" took in everything that entered on another player's turn of the same round; the table's turn id
 *  is one player's one turn. A change of control is not an entry: Game#takeControl keeps the id.) */
function enteredNow(g, o) {
  if (!o) return false; const h = o.home || g;
  if (o.enteredTurn !== h.turn) return false;
  return o.enteredTid == null || o.enteredTid === (h.table ? h.table.turnId() : h.turnKey);
}

function origSet(set, o) { if (!ORIG) { ORIG = {}; const d = require('./data/original-sets.json').sets; for (const k in d) ORIG[k] = new Set(d[k]); } const S = ORIG[set], d = o && o.def; if (!S || !d) return false; return S.has(d.name) || (!!d.frontName && S.has(d.frontName)) || String(d.name || '').split(' // ').some(n => S.has(n)); }
/** T180: a player's counters of one kind (poison on the seat or a goldfish opponent; the rest Game#givePlayerCounter's pcounters). */
function playerCounters(p, kind) { const h = p.game || (p.you ? p : null); if (kind === 'poison') return (h ? h.you.poison : p.poison) || 0; return (h && h.you.pcounters && h.you.pcounters[kind]) || 0; }
// T15: the X of the ability being announced or resolved belongs to its controller's seat (Game#_runX); a target among another
// seat's permanents is matched with that seat's Game (HELIOS One: "Destroy target nonland permanent with mana value X")
function srcRunX(g, src) {
  const T = g && g.table; if (!T || !src) return null;
  for (const G of T.games) if (G !== g && G._runX != null && (G.bf.includes(src) || ['graveyard', 'hand', 'exile', 'library', 'command'].some(z => (G.you[z] || []).includes(src)))) return G._runX;
  return null;
}
// (v, mix727 g19: Geth, Lord of the Vault's {X} for 5 aimed at an opponent's graveyard, its Angelic Overseer read against X=0, the
// cast X of the permanent: nothing put back): the X of an ability its controller's seat is announcing or resolving comes before the
// X the source was cast with, as it does on that seat's own objects (g._runX first)
function runXOther(g, src) { const x = srcRunX(g, src); return x != null ? x : src && src.xPaid != null ? src.xPaid : null; }
// Whose turn it is: at a table the active player; a lone goldfish game marks the other turns with phase 'opp'.
const myTurn = g => (g.table ? g.table.active === g : g.phase !== 'opp');
// Creatures that died this turn, any player's (each seat counts its own; every seat resets at the start of each turn).
const diedAll = g => (g.table ? g.table.games.reduce((k, x) => k + (x.eliminated ? 0 : x.diedThisTurn || 0), 0) : g.diedThisTurn);
// engine2/sim — ObjectFilter matching, quantities and conditions against live game state.
// Free-text residue is interpreted through a small phrase table; anything left over is
// treated as NOT matching and logged, so an unreadable filter can never speed a deck up.

const lc = s => String(s || '').toLowerCase();
const RB = require('./read/branch');   // P7: a condition's words, read once (cond.rd)

const NEUTRAL = /\b(a|an|the|third target|target|targets|card|cards|spell|spells|permanent|permanents|creature|creatures|you control|you own|your|up to (one|two|three|four|five|x|\d+)|one|two|three|another|each|all|any|number of|of|that|this|it|its|on the battlefield|from your graveyard|from a graveyard|in your graveyard|from your hand|in your library|land|lands|artifact|artifacts|enchantment|enchantments|token|tokens|player|players|planeswalker|planeswalkers|or|and|with|other|you cast|and\/or|each|among)\b/g;

const SUPERTYPES = new Set(['basic', 'legendary', 'snow', 'world']);
const KW_SUB = new Set(['flying', 'shadow', 'trample', 'haste', 'reach', 'vigilance', 'defender', 'lifelink', 'deathtouch', 'menace', 'first strike', 'double strike', 'infect', 'wither', 'toxic', 'horsemanship', 'flanking', 'fear', 'intimidate', 'skulk', 'hexproof', 'indestructible', 'flash', 'exalted', 'persist', 'undying']);
const textCache = new Map();
function interpretText(text) {
  const key = lc(text).trim();
  if (textCache.has(key)) return textCache.get(key);
  let rest = key; const rest0 = key;
  const preds = [];
  const eat = (re, fn) => { if (re.test(rest)) { rest = rest.replace(re, ' '); if (fn) preds.push(fn); return true; } return false; };
  // twin (Padishah Emperor Shaddam IV: "target creature with the greatest power among creatures your opponents control"): the
  // greatest (or tied for it) among the creatures of the source's controller's opponents
  // (twin-a1 a821, Sarkhan's Unsealing: "Whenever you cast a creature spell with power 4, 5, or 6", a gap): a list of powers, the
  // spell's as it is cast (its printed power off the battlefield)
  eat(/\bwith power (\d+), (\d+),? or (\d+)\b/g, (g, o) => { const m = /\bwith power (\d+), (\d+),? or (\d+)\b/.exec(key); if (!m) return false;
    let p = 0; try { p = o.zone === 'battlefield' ? (o.home || g).chars(o).power : (o.def.basePower != null ? +o.def.basePower : 0); } catch (_) { p = 0; } return [+m[1], +m[2], +m[3]].includes(p || 0); });
  // (twin-a1 a733, Kozilek's Unsealing: "Whenever you cast a spell with mana value 4, 5, or 6", a gap): a list of mana values
  eat(/\bwith mana value (\d+), (\d+),? or (\d+)\b/g, (g, o) => { const m = /\bwith mana value (\d+), (\d+),? or (\d+)\b/.exec(key); return !!m && [+m[1], +m[2], +m[3]].includes(o.def.mv || 0); });
  eat(/^with the greatest power among creatures (?:your opponents|an opponent) controls?$/g, (g, o, src) => { const h = o.home || g, me = (src && src.home) || g; if (h === me || !h.isCreature(o)) return false; const p = h.chars(o).power;
    return (h.table ? h.table.games.filter(x => !x.eliminated && x !== me) : [h]).every(x => x.bf.filter(y => (y.home || x) === x && x.isCreature(y)).every(y => x.chars(y).power <= p)); });
  // a382 (Riveteers Charm: "Target opponent sacrifices a creature or planeswalker they control with the greatest mana value among
  // creatures and planeswalkers they control"): the greatest (or tied) among that controller's creatures and planeswalkers
  eat(/^(?:they control )?with the greatest mana value among creatures and planeswalkers they control$/g, (g, o) => { const h = o.home || g, cp = x => h.isCreature(x) || x.def.types.has('planeswalker'); if (!cp(o)) return false; const mv = x => (x.def && x.def.mv) || 0, v = mv(o);
    return h.bf.filter(x => (x.home || h) === h && !x.phasedOut && cp(x)).every(x => mv(x) <= v); });
  // (a3614 game 88: Urianger Augurelt's whole subject a gap: an eat further down took its words first; the whole phrase first)
  eat(/^\s*a player plays a land from exile or casts a spell from exile\s*$/g, (g, o) => o.castFrom === 'exile' || (!!o.def.isLand && o.zone === 'battlefield' && o.enteredFrom === 'exile'));
  eat(/^\s*a land you play or a spell you cast from exile\s*$/g, (g, o) => o.castFrom === 'exile' || (!!o.def.isLand && o.zone === 'battlefield'));   // (the land: Game#playLand's play_from_exile, read/trigger_cast_spell.js alias)
  // a384 (Shorecrasher Mimic: "Whenever you cast a spell that's both green and blue"): both colours (105.2)
  { const CW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, bm = /^(?:that'?s )?both (white|blue|black|red|green) and (white|blue|black|red|green)$/.exec(rest.trim());
    if (bm) eat(/^.*$/g, (g, o) => { const cs = colsOf(o.home || g, o); return cs.includes(CW[bm[1]]) && cs.includes(CW[bm[2]]); }); }
  // a310 game 85 (Gix's Command: "Each opponent sacrifices a creature with the greatest power among creatures they control", a gap):
  // the creature's own controller's greatest (or tied for it): each player's sacrifice among their own creatures
  eat(/^(?:with )?the greatest (power|toughness) among creatures (?:they control|that player controls)$/g, (g, o) => { const h = o.home || g; if (!h.isCreature(o)) return false;
    const k = /toughness/.test(rest0) ? 'toughness' : 'power', v = h.chars(o)[k]; return h.bf.filter(y => (y.home || h) === h && h.isCreature(y)).every(y => h.chars(y)[k] <= v); });
  // b56 (The Muckslinger Gang: "Creature spells you control and creature cards you own in any zone other than the battlefield or the
  // stack get +3/+3"): never a permanent (the battlefield's are its other line's)
  eat(/^creature spells you control and creature cards you own in any zone other than the battlefield or the stack$/g, (g, o) => o.zone !== 'battlefield');
  // a4 (Iron Spider, Stark Upgrade: "each artifact creature and/or Vehicle you control"; Born to Drive: "for each creature and/or
  // Vehicle you control"): a card type (or two) "and/or" a subtype is either one; the subtype was left as a word every match needed
  { const am = /\b((?:artifact |enchantment )?(?:creature|artifact|enchantment|land|planeswalker))s? and\/or ([a-z]+?)s?\b/.exec(rest);
    if (am && !CARD_TYPE_WORDS.has(am[2]) && require('./read/filter').isSub(am[2])) {
      const ts = am[1].split(' '), sub = am[2];
      eat(new RegExp('\\b' + am[1] + 's? and\\/or ' + sub + 's?\\b', 'g'), (g, o) => { const h = o.home || g;
        return ts.every(t => (t === 'creature' ? (o.zone === 'battlefield' ? h.isCreature(o) : !!o.def.isCreature) : o.def.types.has(t))) || (o.zone === 'battlefield' ? hasSub(h, o, sub) : (o.def.subLc || []).includes(sub)); });
    } }
  // e3 (Frantic Inventory): "cards named Frantic Inventory [in your graveyard]": that exact name (a split card by either half)
  { const nm = /^(?:cards? )?named ([a-z0-9][a-z0-9 ,'-]*?)$/.exec(rest.trim()); if (nm && !/\b(?:the chosen|that|a card)\b/.test(nm[1]) && !/,? (?:and|or) /.test(nm[1])) { const want = nm[1].trim(); rest = ' '; preds.push((g, o) => !!(o && o.def) && lc(o.def.name).split(' // ').concat(lc(o.def.name)).includes(want)); } }
  // e3e415 (Regicide, Paliano Vanguard, Smuggler Captain, Aether Searcher; Custodi Peacekeeper): what a draft paragraph noted
  // (read/draft.js; CR 905): the sim drafts nothing, so no colour, type or name was noted (no card matches) and the highest number
  // noted is 0 (as quantity's "the highest number you noted for cards named …")
  eat(/\s*(?:that'?s one or more of the colou?rs chosen as you drafted cards named|of a type you noted for cards named|with a name (?:you noted for|noted as you drafted) cards named) [a-z0-9 ,'~-]+$/g, () => false);
  eat(/\s*(?:with )?power less than or equal to the highest number you noted for cards named [a-z0-9 ,'~-]+$/g, (g, o) => o.zone === 'battlefield' && (o.home || g).chars(o).power <= 0);
  // e3e415 (Kumano's Blessing): "a creature dealt damage by enchanted creature this turn": by the Aura's host (before "enchanted creature"
  // is eaten as the host itself; Game#noteDamage hurtBy)
  eat(/\b(?:was |were )?dealt damage by (?:enchanted|equipped) creature this turn\b/g, (g, o, src) => { const hs = src && src.attachedTo; return !!hs && o.hurtKey === (g.table ? g.table.turnId() : g.turnKey) && (o.hurtBy || []).some(h => h.src === hs && h.entry === (hs.bfEntries || 0)); });
  // e3e415 (Nova Pentacle: "target creature of an opponent's choice"): who chooses it (effects.js redirectOppPick), no quality of the creature
  eat(/\s*of an opponent'?s choice$/g, () => true);
  // e3e415 (Brine Hag: "When this creature dies, change the base power and toughness of all creatures that dealt damage to it this turn"):
  // the sources Game#noteDamage kept on the source (src.hurtBy) this turn, as it last existed
  eat(/\s*that dealt damage to it this turn$/g, (g, o, src) => !!src && src.hurtKey === g.dmgKey() && (src.hurtBy || []).some(h => h.src === o));
  // trip3 (Chorale of the Void): "target creature card from defending player's graveyard": a card in the graveyard of the player
  // the source (or the creature it is on) attacks (defendingGame)
  eat(/\bfrom defending player'?s graveyard\b/g, (g, o, src, ref) => { const d = defendingGame(g, src, ref); return !!d && d !== 'many' && o.zone === 'graveyard' && (o.owner || o.home || g) === d; });
  // b301 game 82 (Iron Spider, Stark Upgrade: "Put a +1/+1 counter on each artifact creature and/or Vehicle you control", filed as
  // artifacts with the words): an artifact creature, or a Vehicle (an artifact either way)
  eat(/^(?:each |another )?artifact creatures? and\/or vehicles?(?: you control)?$/g, (g, o) => (o.home || g).isCreature(o) || hasSub(o.home || g, o, 'vehicle'));   // (the type gate in matches() asks for the artifact)
  // trip3 (Siege Dragon: "each creature without flying that player controls", filed as "…, controlled by defending player"): the
  // player the source attacks (defendingGame)
  // trip3 (Fire Nation Salvagers: "… deal combat damage to a player, put target creature or Vehicle card from that player's graveyard onto
  // the battlefield under your control"): "that player" is the one dealt damage, an opponent: a card in another player's graveyard
  // (house replay 24 Dec, Ink-Eyes, Servant of Oni: the data's "in that player's graveyard; enters under your control": the reanimate puts it under yours)
  eat(/\s*(?:(?:from|in) )?that player'?s graveyard(?:; enters under your control)?$/g,   // (house5 Skullsnatcher: the bare words)
      (g, o, src) => o.zone === 'graveyard' && (o.owner || o.home || g) !== ((src && src.home) || g));
  // t326 (Psychic Theft): "an instant or sorcery card you choose from it" (the revealed hand: the exile's form 'hand' takes the zone; the chooser is rd.chooser)
  eat(/\s+you choose from it$/g, () => true);
  // tw a15 (Tetzin, Gnome Champion: "Whenever Tetzin or another double-faced artifact you control enters"): a transforming or modal
  // double-faced card (712.1), as isWord's "double-faced"
  eat(/\bdouble-faced\b/g, (g, o) => isWord(g, o, 'double-faced'));
  eat(/,? controlled by defending player$/g, (g, o, src, ref) => { const d = defendingGame(g, src, ref); return !!d && d !== 'many' && (o.home || g) === d; });
  // trip3 (Slitherwisp): "another spell that has flash": read as "with flash" (a single keyword the card has)
  rest = rest.replace(/\bthat has (flash|flying|haste|trample|vigilance|lifelink|deathtouch|menace|reach|first strike|double strike|cycling|convoke)$/, 'with $1');
  // trip3 (Flame Sweep): "each creature except for creatures you control with flying": not the source's controller's fliers
  eat(/(?:^|,? )except for creatures you control with flying\b/g, (g, o, src) => !(src && (o.home || g) === (src.home || g) && (o.home || g).hasKw(o, 'flying')));
  // c5c34c (Sundering Archaic, converge: "… target nonland permanent an opponent controls with mana value less than or equal to the number of
  // colors of mana spent to cast this creature"): the colours of the spell's payment (Game#cast obj.spentAs, kept on the permanent)
  // tw a99 (Runic Repetition: "target exiled card with flashback you own"): a card with the flashback keyword (its alternative cost)
  eat(/\s*\bwith flashback\b/g, (g, o) => (o.def.alternative || []).some(a => a && a.name === 'flashback'));
  eat(/\s*with mana value less than or equal to the number of colou?rs of mana spent to cast this creature\s*$/g, (g, o, src) => !!(src && Array.isArray(src.spentAs)) && (o.def.mv || 0) <= new Set(src.spentAs.filter(c => 'WUBRG'.includes(c))).size);
  // c5c34c (Kira Nerys, Firebrand: "Whenever another creature you control enters, it gets +1/+1"): the data's gloss of "it", the
  // creature the trigger heard enter (effects.js passes it as ref); with no event object, the words choose nothing more
  eat(/^\s*it \(the entering creature\)\s*$/g, (g, o, src, ref) => !ref || o === ref);
  // (u mix422 g13, Gorbag of Minas Morgul: "Whenever a Goblin or Orc you control deals combat damage to a player, you may sacrifice it":
  // the data's gloss "it — the Goblin or Orc that dealt the damage", a gap each time): the creature the trigger is about, the same way
  eat(/^\s*it — the [a-z ]+? that dealt (?:the |combat )?damage\s*$/g, (g, o, src, ref) => !ref || o === ref);
  // (u mix441-444, King Solomon's Frogs: "for each opponent, up to one target permanent that player controls", a gap 27 to 42 times a
  // game; Tri-Sentinel, Haytham Kenway and the like the same words): the reader picks one per opponent (read/exile.js eachOpp); as a
  // filter, the words say an opponent's permanent of that kind
  eat(/^\s*for each opponent, (?:up to one )?target (?:(?:nonland |nontoken )?(?:creature|permanent|artifact|enchantment|planeswalker|land)(?: or (?:creature|permanent|artifact|enchantment|planeswalker|land))?) that (?:player|opponent) controls\b/g,
    (g, o, src) => { const h = o.home || g, me = (src && src.home) || g; return h !== me; });
  // (e3 Detention Vortex: "enchanted permanent's activated abilities": the ban's subject is the enchanted permanent; read/restriction.js reads the ban)
  eat(/(?<=\benchanted (?:permanent|creature|artifact|land))'s activated abilities$/g, null);
  // e3 (City in a Bottle, Golgothian Sylex, Apocalypse Chime): "with a name originally printed in the <set> expansion": a name first printed
  // in that set (engine2/sim/data/original-sets.json, from the printings)
  { const om = /\bwith a name originally printed in the (arabian nights|antiquities|homelands) expansion\b/.exec(rest); if (om) eat(/\s*with a name originally printed in the (?:arabian nights|antiquities|homelands) expansion\s*/g, (g, o) => origSet(om[1], o)); }
  // (e3 Treva, the Renewer: "each permanent of that color": the colour its ability chose as it resolved, kept on the source (effects.js choose))
  eat(/^\s*of that colou?r\s*$/g, (g, o, src) => !!(src && src.chosenColor) && (((o.zone === 'battlefield' ? (o.home || g).chars(o).colors : null) || o.def.colors || []).includes(src.chosenColor)));
  // c5c34c (Delirium: "Cast this spell only during an opponent's turn. Tap target creature that player controls."): the data's own
  // gloss of "that player", the active player (eaten first: "that player controls" alone is RF3's) (an opponent: the spell is cast only on their turn)
  // e3e415 (Finishing Move: "target creature you control deals damage equal to its power to target creature you don't control"): the
  // data's "; dealt by target creature you control" names the source, read by read/damage.js (from the aimed creature), not the recipient
  eat(/\s*; dealt by target creature you control\s*$/g, () => true);
  // e3e415 (Kjeldoran Pride: "attach this Aura to target creature other than enchanted creature"): any creature but the source's host
  // (eaten before "enchanted creature" would read as the host itself)
  eat(/^\s*other than (?:the )?enchanted creature\s*$/g, (g, o, src) => !(src && src.attachedTo && o === src.attachedTo));
  // e3e415 (Misfortune: "An opponent chooses one — … each creature that player controls"): the data's gloss: the opponent who chose the mode
  // (effects.js pickModes ctx.modeChooser, kept on the source as modeChooserNow while the modes resolve)
  eat(/\bthat player controls \(the choosing opponent\)/g, (g, o, src) => { const p = (src && src.modeChooserNow) || g.thatOpp; return !!(p && p.game) && (o.home || g) === p.game; });
  eat(/\bthat player controls \(the opponent whose turn it is\)/g, (g, o, src) => { const h = o.home || g, me = (src && src.home) || null; return g.table ? !!g.table.active && h === g.table.active && h !== (me || g) : g.phase === 'opp' && h !== g; });   // (matched from the object's seat: the caster is the spell's)
  // c5 (Space Beleren -1 / -5): "in the sector of your choice": the sector its source chose as the ability resolved (Game#_ability)
  // c5 (Gideon's Triumph): "that attacked or blocked this turn" (eaten before the "or" and "that attacked" rules): Game#declareAttackers / blocks set foughtTurn
  eat(/\bthat attacked or blocked this turn\b/g, (g, o) => !!g.table && o.foughtTurn === g.table.turnId());   // c5 (Gideon's Triumph): Game#declareAttackers / blocks set foughtTurn
  // (a379 g20, Aggressive Negotiations: "You choose a nonland card from it and exile that card", the data's "a nonland card chosen by you"):
  // who chooses is the effect's chooser, no quality of the card
  eat(/\bchosen by you\b/g, null);
  eat(/\bin the sector of your choice\b/g, (g, o, src) => !!(src && src.chosenSector) && (o.home || g).sectorOf(o) === src.chosenSector);
  // e2 (Skullport Merchant): "Sacrifice another creature or a Treasure": a card type or a subtype ("another" is the filter's
  // own `other`), either one fits
  { const om = /^(?:another |an? )?(creature|artifact|enchantment|land|planeswalker) or an? ([a-z]+)$/.exec(rest);
    if (om && require('./read/filter').isSub(om[2])) { const ty = om[1], sub = om[2];
      const out = { preds: [(g, o) => (ty === 'creature' ? (o.home || g).isCreature(o) : o.def.types.has(ty)) || (o.def.subLc || []).includes(sub)], unknown: false, words: [] };
      textCache.set(key, out); return out; } }
  // e2: "noncreature; up to one per opponent" (Welcome to . . .): the count is the effect's scope (up_to, each_opponent), not a quality
  eat(/;\s*up to one (?:per|for each) (?:opponent|player)$/);
  // t326 (Olinda the Oblivious): "up to one per opponent, without an odor counter on it": the same scope, ahead of the quality
  eat(/^up to one (?:per|for each) (?:opponent|player),\s*(?=\S)/);
  // T326 (Kitesail Larcenist): "for each player, up to one ... that player controls": the count and the controller are the effect's
  // scope (perPlayer, upTo; each player's pick is among what that player controls), not qualities of the object
  eat(/^for each player, up to one (?:[a-z ]+ )?that player controls$/);
  // trip3 (Falkenrath Gorger): "… card you own that isn't on the battlefield": anywhere but the battlefield
  eat(/\bthat (?:isn't|aren't|is not|are not) on the battlefield$/, (g, o) => !o || o.zone !== 'battlefield');
  // e2 (Teferi Akosa of Zhalfir): "mana value X or less, where X is the number of creatures tapped this way": the X (an amount the
  // effect's reader counts, rd.xAmt) is no quality of the object; eaten before "tapped" below reads it as one
  if (/\bmana value x or less\b/.test(rest)) eat(/,? where x is the number of [a-z]+ tapped this way$/g, () => true);
  // P35: "with mana value less than or equal to the number of cards in your hand", "power less than or equal to the number of
  // creatures you control" (read first, whole: the words of the count are the amount's, not
  // qualifiers of this filter): the count is an amount read/amount.js reads, counted for the source's controller as it is checked
  { const re = /\b(?:with )?(mana value|power|toughness) (less than or equal to|less than|greater than or equal to|greater than|equal to) ((?:the number of|the greatest|the total|the amount of life) [a-z0-9+/' -]+?)(?=$|,)/;   // (c5c34c: 'the amount of life you gained this turn', Ratchet, Field Medic)
    const qm = re.exec(rest), AM = qm && require('./read/amount').read({ kind: 'variable', formula: qm[3] });
    if (qm && AM && !AM.unread && !/^(?:carry|x)$/.test(AM.what)) {
      const n = { kind: 'variable', formula: qm[3] }, cmp = qm[2];
      preds.push((g, o, src) => { const h = (src && src.home) || g, k = quantity(h, n, { src }, null); if (k == null) return false;
        const v = qm[1] === 'mana value' ? o.def.mv || 0 : ((o.home || g).chars ? (o.home || g).chars(o)[qm[1]] : o.def[qm[1]]);
        return cmp === 'less than or equal to' ? v <= k : cmp === 'less than' ? v < k : cmp === 'greater than or equal to' ? v >= k : cmp === 'greater than' ? v > k : v === k; });
      rest = rest.replace(re, ' '); } }
  // P51b: "each creature that convoked it / this spell" (Venerated Loxodon, Zephyr Singer): the creatures Game#cast tapped for
  // convoke (obj.convokedWith), not the artifacts improvise tapped (702.51c)
  // T21: "that's one or more colors" / "that are one or more colors" (Ugin, the Spirit Dragon; Ugin, the Ineffable): colored (105.2)
  // T69: "each permanent with the most votes or tied for most votes" (Council's Judgment): the objects the ability's own vote
  // put on top (effects.js runVote ctx.votes.top), as the effect resolves
  eat(/\b(?:with )?(?:the )?most votes or tied for (?:the )?most votes\b/g, (g, o) => { const rc = (g.table || g).runCtx; return !!(rc && rc.votes && rc.votes.top && rc.votes.top.includes(o)); });
  eat(/\b(?:that's|that is|that are) one or more colou?rs\b/g, (g, o) => colsOf(g, o).length > 0);
  // house replay 20261236 (Desdemona, Freedom's Edge): "creature card … that's an artifact or that has mana value 3 or less": either
  { const ao = /\bthat'?s an? (artifact|enchantment|land|legendary|colorless) or that has mana value (\d+) or (less|greater)\b/.exec(rest);
    if (ao) { const ty = ao[1], k = +ao[2], le = ao[3] === 'less'; eat(/\bthat'?s an? (?:artifact|enchantment|land|legendary|colorless) or that has mana value \d+ or (?:less|greater)\b/g, (g, o) => (ty === 'legendary' ? !!o.def.isLegendary : ty === 'colorless' ? !(o.def.colors || []).length : o.def.types.has(ty)) || (le ? (o.def.mv || 0) <= k : (o.def.mv || 0) >= k)); } }
  // house lock: "one or more artifact creatures" (Losheel, a batch trigger's subject: the count is the trigger's), "any number of chosen
  // creatures" (Berserker's Frenzy: the choice is the effect's): quantity words, no quality of the object
  eat(/^\s*(?:one or more|any number of(?: chosen)?)\b(?! colou?rs\b)/g, () => true);   // (not "one or more colors": Ugin, Eye of the Storms, read below)
  // house lock (Brainstealer Dragon): "a nonland permanent an opponent owns [enters under your control]": its owner is an opponent of the source's controller
  eat(/\s*an opponent owns\b/g, (g, o, src) => { const own = (o.stolen && o.stolen.from) || (o.ownerCard && o.ownerCard.h) || o.owner || o.home || g, me = (src && src.home) || g; return own !== me && !!own; });
  eat(/\bwhose power and toughness (?:aren'?t|are not) equal\b/g, (g, o) => { const ch = (o.home || g).chars(o); return ch.power !== ch.toughness; });   // T326 (Gilt-Leaf Winnower)
  eat(/\b(?:that|which) (?:isn'?t|is not|aren'?t|are not) all colou?rs\b/g, (g, o) => colsOf(g, o).length < 5);   // T306 (Iridian Maelstrom)
  // T145: "enchanted permanent, as long as it is a creature" / "enchanted creature, as long as it is blue" (Rune of Might,
  // Clawing Torment, Helm of the Ghastlord): the data's static condition on the object itself, asked of it now
  { const CW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
    const lm = /,? as long as it is (?:an? )?(creature|artifact|land|enchantment|white|blue|black|red|green)$/.exec(rest);
    if (lm) { const w = lm[1]; eat(/,? as long as it is (?:an? )?(?:creature|artifact|land|enchantment|white|blue|black|red|green)$/, (g, o) => (CW[w] ? colsOf(g, o).includes(CW[w]) : w === 'creature' ? (o.zone === 'battlefield' ? (o.home || g).isCreature(o) : !!o.def.isCreature) : o.def.types.has(w))); } }
  // T195 (Everything Comes to Dust, read/exile.js convokeShare): src is the spell; its convokedWith (Game#cast) as they were paid
  // c5c34c (Endemic Plague): "that share a creature type with the sacrificed creature": the creature sacrificed to cast it (Game#cast
  // src.sacrificedFor, its last known types)
  eat(/\bthat share a creature type with the sacrificed creature\b/g, (g, o, src) => { const sc = src && [].concat(src.sacrificedFor || [])[0]; if (!sc || !sc.def) return false; const ss = new Set((sc.def.subLc || []).map(x => String(x).toLowerCase())); if (sc.def.changeling) return (subsOf(o.home || g, o) || []).length > 0; return (subsOf(o.home || g, o) || []).some(x => ss.has(String(x).toLowerCase())); });
  // (a317 game 68, Secret Tunnel: "Two target creatures you control that share a creature type can't be blocked this turn"): a
  // pair the targets make (effects.js shareGrp keeps the chosen ones that do); each one a creature that shares a creature type
  // with another creature its controller controls
  eat(/\bthat share a creature type\b(?! with)/g, (g, o) => { const h = o.home || g, os = subsOf(h, o); if (!os.length) return false;
    return h.bf.some(x => x !== o && x.zone === 'battlefield' && !x.phasedOut && h.isCreature(x) && (() => { const xs = subsOf(h, x); return !!xs.length && (!!o.def.changeling || !!x.def.changeling || xs.some(t => os.includes(t))); })()); });
  // (twin-a1 a937 game 6, Burglar's Plot: "Exchange control of two target nonland permanents that share a card type", a gap each time
  // the AI judged the cast): the same, a pair the targets make (effects.js rd.share checks the two); each one a permanent sharing
  // a card type (or a permanent type) with another permanent on the battlefield
  eat(/\b(?:that )?share a (card|permanent) type\b(?! with)/g, (g, o) => { const h = o.home || g, perm = /share a permanent type/.test(key), TY = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'].concat(perm ? [] : ['kindred']);
    const tys = x => { const hx = x.home || h; return TY.filter(t => t === 'creature' ? hx.isCreature(x) : x.def.types.has(t)); }, mine = tys(o); if (!mine.length) return false;
    return (h.table ? h.table.games.filter(x => !x.eliminated) : [h]).some(p => p.bf.some(x => x !== o && (x.home || p) === p && x.zone === 'battlefield' && !x.phasedOut && tys(x).some(t => mine.includes(t)))); });
  eat(/\bexcept those that share a creature type with a creature that convoked this spell\b/g, (g, o, src) => { const cv = (src && src.convokedWith) || [], os = subsOf(o.home || g, o); return !cv.some(c => { const cs = subsOf(c.home || g, c); return !!os.length && !!cs.length && (!!o.def.changeling || !!c.def.changeling || os.some(t => cs.includes(t))); }); });   // 702.73a
  eat(/\b(?:that|which) crewed (?:it|this vehicle) this turn\b/g, (g, o, src) => !!(src && src.crewersTurn && src.crewersKey === (src.home || g).turnKey && src.crewersTurn.includes(o)));   // T226 (Game#crew)
  eat(/\b(?:that|which) convoked (?:it|this spell|this creature)\b/g, (g, o, src) => !!(src && src.convokedWith && src.convokedWith.includes(o)));
  // P13b (shared qualifiers, read before the older eats that would take 'blocking' / 'blocked' / 'attached to' alone):
  { const turnOf = g => (g.table ? g.table.turnId() : g.turnKey);
    // "that dealt damage to you this turn" (Spear of Heliod, Retaliate, Giltspire Avenger): any damage, to the source's
    // controller, this turn (Game#noteDealt keeps o.dmgTo; combat damage too, 120.1)
    eat(/\btapped this turn to pay for (?:its|this creature's) abilities\b/g, (g, o, src) => !!(src && src.tapPaid && src.tapPaid.key === turnOf(src.home || g) && src.tapPaid.objs.includes(o)));   // trip3 (Vodalian War Machine: Game#activate obj.tapPaid)
    eat(/;?\s*only creatures with prepare spells can become prepared\b/g, null);   // twin a5 (Hexhaven Dueling Arena): the reminder (722.3a), effects.js checks it
    eat(/\bthat dealt combat damage to a player this turn\b/g, (g, o) => o.cmbPlKey != null && o.cmbPlKey === (o.home || g).dmgKey());   // twin a5 (Indulge // Excess: Game#dealDamage cmbPlKey)
    eat(/\b(?:that |which )?dealt damage to you this turn\b/g, (g, o, src) => { const me = src && (src.home || g); return !!(me && o.dmgTo && o.dmgTo.key === turnOf(g) && o.dmgTo.to.has(me)); });
    // P13c: "Curses attached to you" (Witchbane Orb): an Aura enchanting the source's controller (Game obj.enchantsPlayer, 303.4)
    // T181: "nonland permanents you own and control" (Yorion, Sky Nomad): controlled by the source's controller AND owned by
    // them (not a permanent of another player's it has gained control of: Game marks those o.stolen); "you own" alone stays neutral
    // T237: "… controlled by different players" is a rule about the target set, not each object (effects.js diffCtl): every one passes here
    eat(/\b(?:controlled by different players|(?:with )?different controllers)\b/g, () => true);
    // T326: "target planeswalker that was activated this turn or tapped creature" (Cut Short): a planeswalker whose loyalty ability
    // was activated this turn (Game#activateLoyalty obj.used.pw, its controller's loyKey), or a tapped creature
    eat(/^planeswalkers? that (?:was|were) activated this turn or tapped creatures?$/, (g, o) => { const h = o.home || g; return o.def.isPlaneswalker && o.zone === 'battlefield' ? !!(o.used && o.used.pw && o.used.pw === h.loyKey()) : !!o.tapped && h.isCreature(o); });   // (T326: "with different controllers", Cloud's Limit Break)
    // T326: "a creature card from among them" (Aethermage's Touch): the pool the effect chooses from (the revealed / looked-at
    // cards: effects.js play_from_zone pool 'revealed'), not a qualifier of each card
    // b58 (Ballad of the Black Flag: "You may put a historic card from among them", filed as "historic card among them"): the same pool
    eat(/\b(?:from )?among (?:them|those cards)$/g, () => true);
    eat(/\byou (?:both )?own and control\b/g, (g, o, src) => { const me = (src && src.home) || g; return (o.home || g) === me && !o.stolen; });
    // e2 (Coveted Falcon): "target permanent you own but don't control": another player controls it, taken from the source's
    // controller (Game#takeControl marks o.stolen.from; Game#ownerSeat)
    // c5 (Telim'Tor's Edict): "target permanent you own or control": controlled by the source's controller, or owned by them and
    // taken by another player (o.stolen.from)
    eat(/\byou own or control\b/g, (g, o, src) => { const me = (src && src.home) || g; return (o.home || g) === me || (!!o.stolen && o.stolen.from === me); });
    eat(/\byou own but don'?t control\b/g, (g, o, src) => { const me = (src && src.home) || g; return (o.home || g) !== me && !!o.stolen && o.stolen.from === me; });
    // A92 (Zedruu the Greathearted: "permanents you own that your opponents control"): on another player's battlefield, one this
    // player owns is one taken or given from them (o.stolen.from); anywhere else "you own" stays neutral
    eat(/(?<!commanders? (?:creatures? )?)\b(?:that )?you own\b(?! (?:and|or|but) )/g, (g, o, src) => { const me = (src && src.home) || g; return !(o.zone === 'battlefield' && o.home && o.home !== me) || (!!o.stolen && o.stolen.from === me); });
    // T194: "creatures enchanted player controls" (Curse of Death's Hold, Overwhelming Splendor): controlled by the player the
    // source Aura enchants (Game obj.enchantsPlayer, 303.4); an Aura enchanting no player matches nothing
    eat(/\benchanted player controls\b/g, (g, o, src) => !!(src && src.enchantsPlayer) && (o.home || g) === src.enchantsPlayer);
    // online decks 24 Dec (Curse of Echoes: "Whenever enchanted player casts an instant or sorcery spell"): a spell its caster is
    // the player the source Aura enchants
    eat(/\benchanted player casts\b/g, (g, o, src) => !!(src && src.enchantsPlayer) && (o.home || g) === src.enchantsPlayer);
    eat(/\battached to you\b/g, (g, o, src) => { const me = (src && src.home) || g; return !!o.enchantsPlayer && o.enchantsPlayer === me; });
    // T326: "Artifact creatures and Heroes you control" (Cid, Timeless Artificer): either one, a union (an artifact creature, or a
    // creature of that subtype); the plural's singular is a known subtype
    { const um = /^(?:(artifact|enchantment|legendary) )?creatures and ([a-z]+) you control$/.exec(key);
      const sing = um && [um[2].replace(/oes$/, 'o'), um[2].replace(/ies$/, 'y'), um[2].replace(/ves$/, 'f'), um[2].replace(/s$/, '')].find(x => x !== um[2] && require('./read/filter').isSub(x));
      if (sing) { const ty = um[1] || null;
        eat(/^(?:(?:artifact|enchantment|legendary) )?creatures and [a-z]+(?= you control$)/, (g, o) => { const h = o.home || g; if (!h.isCreature(o)) return false;
          const tyOk = !ty || (ty === 'legendary' ? !!o.def.isLegendary : (h.chars(o).types || o.def.types).has(ty)); return tyOk || hasSub(h, o, sing); }); } }
    // "Creatures you control that are Zombies and/or tokens" (On Wings of Gold): of that subtype, or a token (either)
    { const zm = /\bthat are ([a-z]+?)s and\/or tokens\b/.exec(rest);
      if (zm && require('./read/filter').isSub(zm[1])) { const t = zm[1]; eat(/\bthat are [a-z]+?s and\/or tokens\b/g, (g, o) => !!o.isToken || (o.zone === 'battlefield' ? hasSub(g, o, t) : o.def.subLc.includes(t) || !!o.def.changeling)); } }
    // (u: Finneas, Ace Archer "each other creature you control that's a token or a Rabbit"): the singular, either order
    { const zm = /\bthat(?:'s| is) (?:a token or an? ([a-z]+)|an? ([a-z]+) or a token)\b/.exec(rest); const t = zm && (zm[1] || zm[2]);
      if (t && require('./read/filter').isSub(t)) eat(/\bthat(?:'s| is) (?:a token or an? [a-z]+|an? [a-z]+ or a token)\b/g, (g, o) => !!o.isToken || (o.zone === 'battlefield' ? hasSub(g, o, t) : o.def.subLc.includes(t) || !!o.def.changeling)); }
    // P13c: "that has a -1/-1 counter on it" (Banewhip Punisher): a counter of that kind (122)
    { const hm = /(?:\bthat (?:has|have)|^\s*has) (?:a|an|one or more) ([a-z0-9+\/-]+) counters? on (?:it|them)\b/.exec(rest);
      if (hm) { const k = hm[1]; eat(/(?:\bthat (?:has|have)|^\s*has) (?:a|an|one or more) [a-z0-9+\/-]+ counters? on (?:it|them)\b/g, (g, o) => k === 'counter' ? !!o.counters && Object.values(o.counters).some(v => v > 0) : ((o.counters || {})[k] || 0) > 0); } }
    // P13c: "all other creatures that share a color with it" (Spreading Plague): with the event's object (603.10a: as it last was)
    eat(/\bthat shares? a colou?r with (?:it|that creature)\b/g, (g, o, src, ref) => { const r = ref || src; if (!r || o === r) return false; const rc = (r.def.colors || []); return colsOf(g, o).some(c => rc.includes(c)); });
    // t326 (Crown of Convergence): "creatures you control that share a color with the top card of your library": the source's
    // controller's library top, its printed colours (a colourless card shares none)
    eat(/(?:\bthat )?\bshares? a colou?r with the top card of your library\b/g, (g, o, src) => { const h = (src && src.home) || g, top = h.you.library[0]; if (!top) return false;
      const tc = (top.def.colors || []).filter(c => 'WUBRG'.includes(c)); return colsOf(g, o).some(c => tc.includes(c)); });
    // "Creatures that share a color / a creature type with equipped creature" (Konda's Banner): the source's host, as it is now
    // (itself too: it shares its own colours and types). A changeling has every creature type (702.73a).
    eat(/(?:\bthat )?\bshares? a colou?r with (?:equipped|enchanted) creature\b/g, (g, o, src) => { const h = src && src.attachedTo; if (!h || h.zone !== 'battlefield') return false;
      const cs = c => ((c.home || g).chars(c).colors || c.def.colors || []); const hc = cs(h); return cs(o).some(c => hc.includes(c)); });
    eat(/(?:\bthat )?\bshares? a creature type with (?:equipped|enchanted) creature\b/g, (g, o, src) => { const h = src && src.attachedTo; if (!h || h.zone !== 'battlefield') return false;
      const chg = c => !!c.def.changeling || (c.home || g).hasKw(c, 'changeling'), ts = c => subsOf(c.home || g, c);
      const a = ts(h), b = ts(o); if (chg(h)) return chg(o) || b.length > 0; if (chg(o)) return a.length > 0; return b.some(t => a.includes(t)); });
    // "with no counters on it / them" (Heartless Act, Damning Verdict): no counter of any kind (122)
    eat(/\bwith no counters on (?:it|them)\b/g, (g, o) => !o.counters || !Object.values(o.counters).some(v => v > 0));
    // "with total power and toughness 5 or less" (Cut Down): its power plus its toughness, now
    // (a316: Meek Attack's "a creature card with total power and toughness 5 or less", read without its "with", a gap)
    { const tm = /(?:\bwith |^)total power and toughness (\d+) or (less|greater)\b/.exec(rest);
      if (tm) { const n = +tm[1], less = tm[2] === 'less'; eat(/(?:\bwith |^)total power and toughness \d+ or (?:less|greater)\b/g, (g, o) => { const ch = (o.home || g).chars(o), t = ch.power + ch.toughness; return less ? t <= n : t >= n; }); } }
    // "permanents attached to creatures", "Auras attached to a land" (End Hostilities, Pyramids, Savaen Elves): attached to a
    // permanent of that type (301.5, 303.4)
    { const am = /\battached to (?:an? )?(creature|land|artifact|permanent)s?\b/.exec(rest);
      if (am) { const t = am[1]; eat(/\battached to (?:an? )?(?:creature|land|artifact|permanent)s?\b/g, (g, o) => {
        // (End Hostilities: "destroy all creatures and all permanents attached to creatures" is one event, 608.2h: a host this
        // same resolution has just destroyed still counts)
        const rc = (g.table || g).runCtx, h = o.attachedTo || (o.lastHost && rc && (rc.died || []).includes(o.lastHost) ? o.lastHost : null);
        if (!h || (h.zone !== 'battlefield' && !(rc && (rc.died || []).includes(h)))) return false; const hg = h.home || g; return t === 'permanent' ? true : t === 'creature' ? hg.isCreature(h) : t === 'land' ? (h.def.isLand || (hg.isLandObj && hg.isLandObj(h))) : h.def.types.has(t); }); } }
    // Blocks (509): "blocking or blocked by this creature" (Cromat, Abu Ja'far, Kjeldoran Frostbeast: now, in this combat; c5c34c Sworn Defender: "being blocked"),
    // "that blocked or was blocked by <it / a legendary creature> this turn" (You Cannot Pass!, Gaze of the Gorgon), "that
    // blocked or was blocked this turn" (Heat Stroke): the block pairs Game#dispatchBlocks keeps on each creature (o.blkWith)
    const paired = (g, o) => (o.blkWith && o.blkWith.key === turnOf(g) ? [...o.blkWith.set] : []);
    const inCombat = (g, o) => !!o.attacking || (!!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat);
    // c5c34c (Joven's Ferrets): "creatures that blocked this creature this turn": paired with the source this turn, not an attacker
    eat(/\b(?:that |which )?blocked (?:this creature|~) this turn$/g, (g, o, src) => !!src && !o.attacking && paired(g, o).includes(src));
    { const bm = /\b(?:that |which )?(blocking or (?:being )?blocked by|blocked or (?:was|were) blocked by) (this creature|it|~|a legendary creature|[a-z][a-z' ,-]*?)( this turn)?$/.exec(rest);
      if (bm) { const now = /^blocking/.test(bm[1]), who = bm[2];
        eat(/\b(?:that |which )?(?:blocking or (?:being )?blocked by|blocked or (?:was|were) blocked by) (?:this creature|it|~|a legendary creature|[a-z][a-z' ,-]*?)(?: this turn)?$/g, (g, o, src) => {
          if (now && !inCombat(g, o)) return false;
          // a name: the source's own (Cromat); any other name is not read
          // trip3 (Time to Reflect): "a Zombie": a creature of that subtype
          const subM = /^an? ([a-z]+)$/.exec(who), sub = subM && subM[1] !== 'legendary' && subM[1] !== 'creature' ? subM[1] : null;
          if (!sub && !/^(?:this creature|it|~|a legendary creature)$/.test(who) && !(src && (lc(src.def.name) === who || lc(src.def.name).split(',')[0] === who))) { if (src) g.skip(src.def.frontName || src.def.name, 'filter: blocked by ' + who); return false; }
          return paired(g, o).some(x => sub ? hasSub(x.home || g, x, sub) : who === 'a legendary creature' ? !!x.def.isLegendary : x === src); }); } }
    eat(/\b(?:that |which )?blocked or (?:was|were) blocked this turn\b/g, (g, o) => paired(g, o).length > 0);
    // T326 (Urza's Engine): "attacking creatures banded with this creature": the band it attacks in this combat (Game#bandOf)
    eat(/\bbanded with (?:this creature|~)$/g, (g, o, src) => { if (!src || !o.attacking) return false; const sg = src.home || g, b = sg.bandOf ? sg.bandOf(src) : null; return !!b && b.includes(o); });
    // c5c34c (Arcades Sabboth: "Each untapped creature you control gets +0/+2 as long as it's not attacking"): a vigilance attacker is
    // untapped and attacking, so the words are a test of their own
    eat(/,?\s*as long as it'?s not attacking$/g, (g, o) => !o.attacking);
    // c5 (Nettling Imp): "… the active player has controlled continuously since the beginning of the turn": the active player's, not
    // summoning sick (Game#untap clears o.sick for what its controller has held since its turn began; 302.6)
    eat(/\b(?:that )?the active player has controlled continuously since the beginning of the turn\b/g, (g, o) => { const act = g.table ? g.table.active : g; return (o.home || g) === act && !o.sick; });
    // t326 (Siren's Call: "… destroy all non-Wall creatures that player controls that didn't attack this turn. Ignore this effect for each
    // creature the player didn't control continuously since the beginning of the turn."): the active player's (it is cast only on an
    // opponent's turn, and its end step is that turn's), not a Wall, not attacked this turn (o.attackedKey), held since the turn began (!o.sick)
    eat(/^non-wall creatures that player controls that didn'?t attack this turn; ignore creatures not controlled continuously since the beginning of the turn$/g, (g, o) => { const act = g.table ? g.table.active : g, h = o.home || g; return h === act && !hasSub(h, o, 'wall') && !(o.attackedKey != null && o.attackedKey === h.turnKey) && !o.sick; });
    // e2 (Wall of Nets): "all creatures blocked by this creature" (at end of combat): the attackers it blocked this combat
    eat(/\b(?:that (?:are|were) )?blocked by (?:this creature|~)$/g, (g, o, src) => !!src && paired(g, o).includes(src) && !!o.attacking);
    // tw a33 (Cathedral Membrane: "When this creature dies during combat, it deals 6 damage to each creature it blocked this combat"): the
    // attackers the source fought as a blocker this combat, the source gone or not (o.blkWith)
    eat(/\b(?:that )?it blocked this combat$/g, (g, o, src) => !!src && paired(g, o).includes(src));
    // T326 (Archangel of Strife): "controlled by players who chose war": its controller's word as the source entered (Game#_entered
    // obj.chosenEach, read/choose.js 'each_word')
    { const cw = /\bcontrolled by players who chose ([a-z]+)\b/.exec(rest);
      if (cw) { const w = cw[1]; eat(/\bcontrolled by players who chose [a-z]+\b/g, (g, o, src) => { const ce = src && src.chosenEach; return !!ce && ce.get(o.home || g) === w; }); } }
    // "target creature it's blocking" (Wall of Vipers), "creature this creature is blocking" (Wall of Corpses): an attacker the source blocks now
    eat(/\b(?:that )?(?:it'?s|it is|this creature is) blocking\b/g, (g, o, src) => !!src && !!o.attacking && paired(g, o).includes(src) && inCombat(g, src));
    // "; it can't be regenerated" folded into a filter's words (Molder, Toxin Sliver): the destroy's rider (read/destroy.js noRegen)
    eat(/;?\s*(?:it|they|that creature)?\s*can'?t be regenerated$/g, null); }
  // Winds of Rath: "creatures that aren't enchanted" — no Aura on it, whoever's (ahead of the plain 'enchanted' below, which would eat the word)
  { const ench = (g, o) => (g.table ? g.table.games.flatMap(h => h.bf) : g.bf).some(x => x.attachedTo === o && x.def.isAura);
    eat(/\b(?:that|which) (?:aren'?t|isn'?t|are not|is not) enchanted\b/g, (g, o) => !ench(g, o));
    eat(/\b(?:that|which) (?:are|is) enchanted\b/g, (g, o) => ench(g, o));
    // "Whenever an enchanted creature or enchantment creature you control attacks" (Kestia): any creature wearing an Aura,
    // whatever the source is (on an Aura, plain "enchanted creature" is its own host: below).
    if (/^an enchanted creature or enchantment creature\b/.test(rest)) eat(/^an enchanted creature or enchantment creature\b/g, (g, o) => ench(g, o) || (o.def.types.has('enchantment') && (o.home || g).isCreature(o))); }
  // "Equipped creature" on an Equipment/Aura is the thing it is attached to; anywhere else it is any creature wearing one.
  // T220: "for each Aura and Equipment attached to it" in an Equipment's "Equipped creature gets …" (read/amount.js parse): its host
  eat(/\battached to (?:equipped|enchanted) creature\b/g, (g, o, src) => !!src && !!src.attachedTo && o.attachedTo === src.attachedTo);
  // T326: "Dragons your team controls have double strike" (Sylvia Brightspear): a Commander table has no teams, so your team is
  // you (810; read/branch.js "if your team controls"): this source's controller's
  eat(/\byour team controls?\b/g, (g, o, src) => { const me = (src && src.home) || g; return o.zone === 'battlefield' && (me.bf || []).includes(o); });
  // T326: "Creatures you control that are equipped get +1/+0" (Hexgold Hoverwings, Long-Lost Lances): any Equipment attached,
  // anyone's, not only this one (an Equipment's own "equipped creature" is its host, below)
  // T326: "Other creatures you control that are enchanted by Auras you control" (Archon of the Wild Rose): an Aura of this
  // source's controller attached to it
  eat(/\b(?:that (?:are|is) )?enchanted by (?:an? )?auras? you control\b/g, (g, o, src) => { const me = (src && src.home) || g;
    return ((o.home || g).table ? (o.home || g).table.games : [g]).some(h => h === me && h.bf.some(x => x.attachedTo === o && x.def.isAura)); });
  // T326: "Each creature you control that you've put one or more +1/+1 counters on this turn" (Kid Loki): this source's
  // controller put them on this object this turn (Game#turnLog p11put)
  eat(/\bthat you'?ve put one or more \+1\/\+1 counters on this turn\b/g, (g, o, src) => { const me = (src && src.home) || g;
    return !!me.turnLog && me.turnLog('p11put').some(x => x.obj === o && x.moves === (o.moves || 0)); });
  // (twin-a1 a420 games 41 and 79, Grusilda, Monster Masher: "Combined, enchanted, and equipped creatures you control have menace", a
  // filter gap each look): a list of those words is any one of them, an Aura or Equipment anyone's attached to it (a combined creature,
  // Grusilda's own, is one the engine marks o.combined)
  eat(/\b(?:combined, )?enchanted,? (?:and|or) equipped\b/gi, (g, o) => !!o.combined || ((o.home || g).table ? (o.home || g).table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura))));
  eat(/\bthat are equipped\b/g, (g, o) => ((o.home || g).table ? (o.home || g).table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && x.def.isEquipment)));
  eat(/\b(equipped|enchanted|fortified)(?: (creature|permanent|land|artifact|planeswalker))?\b/g, (g, o, src) => {
    // (a bestow card as a creature enchants nothing: its "enchanted creature" is no creature at all)
    if (src && (src.def.isEquipment || src.def.isAura || src.attachedTo || src.def.bestowDef || src.def.bestowed)) return src.attachedTo === o || (o.zone !== 'battlefield' && src.lastHost === o && src.lastHostKey === g.turnKey && src.lastHostEntry === (o.bfEntries || 0))
      // (n: Path to Redemption's "{5}, Sacrifice this Aura: Exile enchanted creature": no creature exiled) an Aura the cost took away
      // enchanted what it last did, still on the battlefield (Game#move leftHost, 608.2h)
      || (src.zone !== 'battlefield' && src.zone !== 'stack' && !!src.leftHost && src.leftHost === o && o.zone === 'battlefield');   // "whenever equipped creature dies"
    const eq = /equipped/.test(key);
    return g.bf.some(x => x.attachedTo === o && (eq ? x.def.isEquipment : x.def.isAura));
  });
  eat(/\battached to (a|an|that) (creature|permanent)\b/g, (g, o) => !!o.attachedTo);
  // Hearthborn Battler: "a player's second spell each turn" — the spell is its caster's second (third) this turn.
  { const m = /\ba player'?s (second|third) spell each turn\b/.exec(rest); if (m) { const k = m[1] === 'second' ? 2 : 3; eat(/\ba player'?s (second|third) spell each turn\b/g, (g, o) => ((o.home || g).you.spellsThisTurn || 0) === k); } }
  // Henrika, Infernal Seer: "each creature you control with flying, deathtouch, and/or lifelink": any one of them (a list of
  // two or more ending "and/or" / ", or")
  { const K = '(?:flash|haste|flying|trample|vigilance|lifelink|deathtouch|menace|reach|first strike|double strike|indestructible|hexproof)';
    const re = new RegExp('\\bwith (' + K + '(?:, ' + K + ')*,? (?:and/or|or) ' + K + ')\\b', 'g');
    let m; while ((m = re.exec(rest))) { if (!/, /.test(m[1]) && !/and\/or/.test(m[1])) continue; const ks = m[1].split(/,? (?:and\/or|or) |, /).map(x => x.trim()); preds.push((g, o, src, ref) => ks.some(k => kwOf(g, o, k, ref))); rest = rest.replace(m[0], ' '); re.lastIndex = 0; } }
  // Sonic: "each creature you control with flash or haste".
  { const KW = '(flash|haste|flying|trample|vigilance|lifelink|deathtouch|menace|reach|first strike|double strike)';
    const m = new RegExp('\\bwith ' + KW + ' or ' + KW + '\\b').exec(rest);
    if (m) eat(new RegExp('\\bwith ' + KW + ' or ' + KW + '\\b', 'g'), (g, o, src, ref) => kwOf(g, o, m[1], ref) || kwOf(g, o, m[2], ref)); }
  // "creature with toxic / shadow / …": it has that keyword (layers, counters and granted abilities included); each "with"
  // its own keyword. The event's object that has left the battlefield is read as it last was there (603.10: "whenever a
  // creature with flying dies" sees flying it had been granted).
  // c5c34c (Thraben Exorcism): "target Spirit, creature with disturb, or enchantment": any one of the three (a union, the whole text)
  if (/^\s*spirit, creature with disturb, or enchantment\s*$/.test(rest)) { rest = ' '; preds.push((g, o) => { const h = o.home || g; return (o.zone === 'battlefield' ? hasSub(h, o, 'spirit') : (o.def.subLc || []).includes('spirit')) || (h.isCreature(o) && !!(o.def.keywords && o.def.keywords.has && o.def.keywords.has('disturb'))) || (h.chars(o).types || o.def.types).has('enchantment'); }); }
  { const KW2 = '(flying|haste|trample|menace|reach|vigilance|defender|lifelink|deathtouch|first strike|double strike|flash|infect|wither|toxic|shadow|hexproof|indestructible|skulk|fear|intimidate|horsemanship|flanking|ward|prowess|persist|undying|unleash|exalted|modular|islandwalk|swampwalk|mountainwalk|forestwalk|plainswalk)';   // P13c: landwalk (702.14)
    const re = new RegExp('\\bwith ' + KW2 + '\\b', 'g');
    let m;
    while ((m = re.exec(rest))) { const k = m[1]; preds.push((g, o, src, ref) => kwOf(g, o, k, ref)); }
    rest = rest.replace(re, ' ');
    // c5c34c (Rolling Earthquake "X damage to each creature without horsemanship and each player"): the keyword's absence
    const reN = new RegExp('\\bwithout ' + KW2 + '\\b(?!\\s*(?:,|or\\b|and\\b))', 'g');   // (one keyword only: a list, "without flying or islandwalk", is read elsewhere)
    while ((m = reN.exec(rest))) { const k = m[1]; preds.push((g, o, src, ref) => !kwOf(g, o, k, ref)); }
    rest = rest.replace(reN, ' '); }
  // T326: "an Assassin card or card with freerunning" (Jacob Frye): either the subtype (or card type) or the keyword ability
  // (its characteristics: a card in a graveyard has its printed keywords, 702.1)
  { const m = /\b(?:an? )?([a-z]+) cards? or (?:an? )?cards? with ([a-z]+)\b/.exec(rest);
    const TY = ['artifact', 'creature', 'enchantment', 'instant', 'land', 'planeswalker', 'sorcery', 'battle', 'kindred'];
    if (m && (TY.includes(m[1]) || ALL_SUBS.has(m[1]))) { const t = m[1], k = m[2];
      eat(/\b(?:an? )?([a-z]+) cards? or (?:an? )?cards? with ([a-z]+)\b/g, (g, o, src, ref) => { const h = o.home || g;
        return (TY.includes(t) ? [...(h.chars(o).types || o.def.types || [])].includes(t) : hasSub(h, o, t)) || kwOf(g, o, k, ref); }); } }
  // T326: "legendary or Rat card" (Nashi, Moon's Legacy): either the supertype or the subtype (or card type)
  { const m = /\blegendary or ([a-z]+) cards?\b/.exec(rest);
    const TY = ['artifact', 'creature', 'enchantment', 'instant', 'land', 'planeswalker', 'sorcery', 'battle', 'kindred'];
    const t = m && (TY.includes(m[1]) ? m[1] : ALL_SUBS.has(m[1]) ? m[1] : ALL_SUBS.has(m[1].replace(/s$/, '')) ? m[1].replace(/s$/, '') : null);
    if (t) eat(/\blegendary or ([a-z]+) cards?\b/g, (g, o) => { const h = o.home || g;
      return !!o.def.isLegendary || (TY.includes(t) ? [...(h.chars(o).types || o.def.types || [])].includes(t) : hasSub(h, o, t)); }); }
  // house replay 24 Dec (Rendmaw, Creaking Nest: "whenever you play a card with two or more card types"): two or more card types
  eat(/\b(?:an? )?card with two or more card types\b/g, (g, o) => { const TY = ['artifact', 'creature', 'enchantment', 'instant', 'land', 'planeswalker', 'sorcery', 'battle', 'kindred'];
    const ts = [...(((o.home || g).chars ? (o.home || g).chars(o).types : null) || o.def.types || [])]; return ts.filter(t => TY.includes(t)).length >= 2; });
  // T326 (Nahiri, the Unforgiving): "creature or Equipment card": a card type or a subtype (at least one a subtype; two card types are
  // the type list's own words)
  { const TY = ['artifact', 'creature', 'enchantment', 'instant', 'land', 'planeswalker', 'sorcery', 'battle', 'kindred'];
    const m = /\b([a-z]+) or ([a-z]+) cards?\b/.exec(rest), one = w => (TY.includes(w) ? { ty: w } : ALL_SUBS.has(w) ? { sub: w } : null);
    const a = m && one(m[1]), b = m && one(m[2]);
    if (a && b && (a.sub || b.sub)) eat(/\b([a-z]+) or ([a-z]+) cards?\b/g, (g, o) => { const h = o.home || g, ty = [...(h.chars(o).types || o.def.types || [])];
      return [a, b].some(x => (x.ty ? ty.includes(x.ty) : hasSub(h, o, x.sub))); }); }
  // Tameshi: "noncreature permanents returned to hand" (an ltb event; the permanent is in a hand now).
  eat(/\b(?:are |is )?returned to (?:their owners?'? |its owner'?s |your |a )?hands?\b/g, (g, o) => o.zone === 'hand');
  eat(/\bin (?:their|that player'?s) hand\b/g, (g, o) => o.zone === 'hand');   // e3 (Inquisition): the hand counted is that player's (quantity's count-of branch picks the player)
  eat(/\b(?:a player )?casts? their second spell each turn\b/g, (g, o) => ((o.home || g).you.spellsThisTurn || 0) === 2);   // Lotho: the spell is its caster's second this turn
  // Radagast, Volo: "that doesn't share a creature type with a creature you control [or a creature card in your graveyard]".
  // a336 (Secret Tunnel: "Two target creatures you control that share a creature type"): each target one that shares a creature type
  // with another creature its controller has (the pair itself is not compared: each is read alone)
  eat(/^that share a creature type$/g, (g, o) => sharesType(o.home || g, o, false));
  eat(/\b(?:that )?doesn'?t share a creature type with a creature you control(?: or a creature card in your graveyard)?\b/g, (g, o) => !sharesType(g, o, /graveyard/.test(key)));
  // T326 (Mistform Warchief: "Creature spells you cast that share a creature type with this creature cost {1} less"): the object
  // and the source (src: the permanent whose static it is) have a creature type in common, the source's as it is now (its
  // chosen type, changeling: every type)
  eat(/\b(?:that )?shares? a creature type with (?:this creature|~)\b/g, (g, o, src) => {
    if (!src || !o || o === src) return false;
    const ct = (x, sub) => !!(x.def.isCreature || x.def.types.has('kindred') || x.def.types.has('tribal')) && (x.def.keywords && x.def.keywords.has('changeling') ? 'all' : sub);
    const a = ct(o, o.zone === 'battlefield' ? subsOf(o.home || g, o) : (o.def.subLc || []).slice()), b = ct(src, src.zone === 'battlefield' ? subsOf(src.home || g, src) : (src.def.subLc || []).slice());
    if (!a || !b) return false;
    if (a === 'all') return b === 'all' || b.length > 0; if (b === 'all') return a.length > 0;
    return a.some(x => b.includes(x)); });
  eat(/\bwith no abilities\b/g, (g, o) => !hasAbilities(g, o));
  eat(/\bwith level up\b/g, (g, o) => !!(o.def && o.def.levelUp));
  // c5c34c (Hakim, Loreweaver: "Destroy all Auras attached to Hakim"): attached to the source itself, by its (short) name or as
  // "this creature"
  eat(/\battached to (?:this creature|~)$/g, (g, o, src) => !!src && o.attachedTo === src);
  { const am = /\battached to ([a-z][a-z'-]+)$/.exec(rest); if (am && !/^(?:it|that|them|this|target|enchanted|equipped|another|him|her|those|each|a|an|one|any|creatures?|permanents?)$/.test(am[1])) { const w = am[1]; eat(new RegExp('\\battached to ' + w + '$', 'g'), (g, o, src) => !!src && o.attachedTo === src && lc(String(src.def.name || '')).split(/[ ,]/)[0] === w); } }   // c5c34c (Venerated Teacher: k7e.js def.levelUp)   // T326 (Jasmine Boreal of the Seven)
  // trip3 (Bloodbond March): "all cards with the same name as that spell": the spell the event is about (ref)
  // e3e415 (Proficient Pyrodancer, Sword-Swallowing Seraph): "with an art sticker on it" / "with a name sticker": no player brings a
  // sticker sheet here (read/attach.js 'sticker' puts none), so no permanent has one: never a match
  eat(/\bwith an? (?:art |name |ability )?sticker(?: on it)?\b/g, () => false);
  eat(/\bwith the same name as that spell\b/g, (g, o, src, ref) => !!ref && !!ref.def && o.def.name === ref.def.name);
  eat(/\bwith the same name as that creature\b/g, (g, o, src) => !!src && o.def.name === src.def.name);   // Mirror Box: src is the creature pumped
  // T278: "target creature with the same name as this creature" (the quoted ability of a clone's exception, Evil Twin, Callidus
  // Assassin): the source's name as it is now, which is the copied name (707.2)
  eat(/\bwith the same name as this (?:creature|permanent)\b/g, (g, o, src) => !!src && o.def.name === src.def.name);
  eat(/\bdealing combat damage to a player\b/g, null);
  // P30 Witch-king of Angmar: "a creature of their choice that dealt combat damage to you this turn" (you: the source's controller;
  // Game#noteDealt keeps the players each source hit in combat this turn)
  eat(/\b(?:of their choice )?that dealt combat damage to you this turn\b/g, (g, o, src) => { const k = g.table ? g.table.turnId() : g.turnKey, me = src && (src.home || g); return !!(o.cdmgTo && o.cdmgTo.key === k && me && o.cdmgTo.to.has(me)); });   // Wand of Orcus: the subject of a deal_combat_damage trigger restating its event
  // T23 (Steel Hellkite): "each nonland permanent … whose controller was dealt combat damage by this creature this turn": the
  // players the source hit in combat this turn (Game#noteDealt cdmgTo), the permanent's controller among them
  eat(/\bwhose controller was dealt combat damage by (?:this creature|~) this turn\b/g, (g, o, src) => { const k = g.table ? g.table.turnId() : g.turnKey, c = o.home || g; return !!(src && src.cdmgTo && src.cdmgTo.key === k && [...src.cdmgTo.to].some(p => p === c || p.game === c)); });
  // e3 (Seasinger): "target creature whose controller controls an Island": that controller has a permanent of that land subtype
  { const wm = /\bwhose controller controls an? (plains|island|swamp|mountain|forest)\b/.exec(rest);
    if (wm) eat(/\bwhose controller controls an? (?:plains|island|swamp|mountain|forest)\b/g, (g, o) => { const c = o.home || g; return c.bf.some(x => x.zone === 'battlefield' && hasSub(c, x, wm[1])); }); }
  // T326 (Admiral Beckett Brass): "controlled by a player who was dealt combat damage by three or more Pirates this turn": the
  // Pirates on the battlefield that hit that player in combat this turn (Game#noteDealt cdmgTo)
  eat(/\bcontrolled by a player who was dealt combat damage by (two|three|four|five|\d+) or more ([a-z]+?)s this turn\b/g, (g, o, src) => { const m = /\bdealt combat damage by (two|three|four|five|\d+) or more ([a-z]+?)s this turn\b/.exec(key); if (!m) return false;
    const n = ({ two: 2, three: 3, four: 4, five: 5 })[m[1]] || +m[1], k = g.table ? g.table.turnId() : g.turnKey, c = o.home || g;
    const bfs = g.table ? g.table.games.flatMap(h => h.bf) : g.bf;
    return bfs.filter(x => x.cdmgTo && x.cdmgTo.key === k && [...x.cdmgTo.to].some(p => p === c || p.game === c) && hasSub(x.home || g, x, m[2])).length >= n; });
  eat(/\b(?:from )?among the (?:cards milled this way|milled cards)\b/g, null);   // (c5c34c T'Chaka: "from among the milled cards")
  eat(/\bput into a graveyard this way\b/g, null);
  // c5c34c (Shieldmage Advocate): "target card from an opponent's graveyard": a card in the graveyard of a player other than the source's controller
  // mix13 (Realmbreaker: "Put a land card from their graveyard onto the battlefield" after "target opponent mills"): whose graveyard
  // is the structured filter's (zone graveyard, controller); the words add nothing. (Not after "any number of cards": Grave
  // Consequences' "each player may exile any number of cards from their graveyard" is each owner's choice, not modelled)
  if (!/\bany number of cards from their graveyard\b/.test(key)) eat(/\bfrom their graveyards?\b/g, null);
  eat(/\bfrom an opponent'?s graveyard\b/g, (g, o, src) => { const me = (src && (src.home || null)) || g; return o.zone === 'graveyard' && (o.home || g) !== me; });
  eat(/\bwith mana value equal to (?:that|the|the chosen) number\b/g, (g, o, src) => !!src && src.chosenNumber != null && (o.def.mv || 0) === src.chosenNumber);   // T326 (Void)
  eat(/\bwith the same name as a card in your graveyard\b/g, (g, o, src) => { const h = (src && src.home) || g; const nm = String(o.def.name); return h.you.graveyard.some(c => c !== o && String(c.def.name) === nm); });   // c5 (Frostpyre Arcanist)
  // c5c34c (Keldon Twilight): "that player's choice of a creature they controlled since the beginning of the turn": one its controller has
  // had continuously since their turn began (the summoning-sickness clock, 302.6: o.sick); the choice words name no quality
  eat(/^that player'?s choice of an? creature (?:that )?they(?:'ve)? controlled (?:continuously )?since the beginning of the turn$/g, (g, o) => !o.sick);
  eat(/\bwith toughness less than (?:this creature|~)'?s power\b/g, (g, o, src) => !!src && !!src.def && (o.home || g).chars(o).toughness < (src.home || g).chars(src).power);   // c5 (Stone Giant)
  eat(/\bwith power greater than or equal to your life total\b/g, (g, o) => (o.home || g).chars(o).power >= g.you.life);   // c5 (Blazing Hope: the caster's life)
  eat(/\bwith power greater than or equal to the chosen number\b/g, (g, o, src) => !!src && src.chosenNumber != null && (o.home || g).chars(o).power >= src.chosenNumber);   // Expel the Interlopers
  // Flourishing Defenses: "-1/-1 counter placed on a creature" — the counter's kind is the trigger's own check (Game#_emit)
  eat(/(?:-1\/-1|\+1\/\+1|\b[a-z]+) counters? (?:is |are )?(?:placed|put) on (?:a|an|one or more) creatures?\b/g, (g, o) => o.zone !== 'battlefield' || (o.home || g).isCreature(o));
  // Tribute to the World Tree: "put two +1/+1 counters on the creature that entered" — the trigger's own creature
  // (a329 games 60 and 64, Guide of Souls: "the same target attacking creature"): the one the step before chose (effects.js picks it
  // as such); asked of any one object (the AI's weighing), it is one that step could have chosen
  eat(/\b(?:the )?same target (?:attacking )?(?:creatures?|permanents?)\b/g, () => true);
  eat(/\bthe (?:creature|permanent|artifact|land) that entered\b/g, (g, o, src, ref) => !ref || o === ref);
  eat(/\bexcept for tokens you control\b/g, (g, o) => !(o.isToken && !(g.isForeign ? g.isForeign(o) : o.oppOwned)));   // Ajani Unrelenting −3
  eat(/\bone or more tokens you control\b/g, (g, o) => !!o.isToken && !(g.isForeign ? g.isForeign(o) : o.oppOwned));   // Caretaker's Talent (the trigger batches "one or more")                       // the cards the destroy just before sent there (effects fromGraveyard: ctx.wentToGy)
  eat(/\b(?:any number of )?(?:target )?creature cards with total mana value x or less\b/g, (g, o) => !!o.def.isCreature);   // the total: effects fromGraveyard              // the candidates are the milled cards (effects: ctx.milled)
  eat(/\bartifact creature card or vehicle card\b/g, (g, o) => (o.def.types.has('artifact') && o.def.isCreature) || o.def.subLc.includes('vehicle'));
  eat(/\b(milled|revealed) this way\b/g);
  // Face-down permanents (morph, manifest, cloak): "that was turned face up this turn" (Kaust), "face-down", "face-up".
  eat(/\b(?:that was |that were )?turned face up this turn\b/g, (g, o) => o.turnedUpKey === g.turnKey);
  // b98 (Backslide, Weaver of Lies): "with a morph ability" (702.37b: megamorph is one), the creature as it is now (face up)
  // house33 mix (Murasa Sproutling: "return target card with a kicker ability from your graveyard"): kicker or multikicker (702.33)
  eat(/\bwith (?:a )?kicker abilit(?:y|ies)\b/g, (g, o) => !!(o.def && o.def.keywords && (o.def.keywords.has('kicker') || o.def.keywords.has('multikicker'))));
  eat(/\bwith (?:a )?morph abilit(?:y|ies)\b/g, (g, o) => { const mi = !o.faceDown && (o.home || g).morphInfo && (o.home || g).morphInfo(o.def); return !!mi && (mi.kind === 'morph' || mi.kind === 'megamorph'); });
  // Damage this turn (120): recorded by Game#hurt / noteDamage. "dealt damage by this creature this turn" is per source.
  { const turnOf = g => (g.table ? g.table.turnId() : g.turnKey);
    const by = /\b(?:was |were )?dealt damage by (?!(?:an?|any|each|target|another|that|those|one|two|three)\b)(this creature|this permanent|~|[a-z][a-z' ,-]*?) this turn\b/.exec(rest);
    if (by) eat(/\b(?:was |were )?dealt damage by (?:this creature|this permanent|~|[a-z][a-z' ,-]*?) this turn\b/g, (g, o, src) => {
      if (!src || o.hurtKey !== turnOf(g)) return false;
      const who = by[1];
      const ok = /^(this creature|this permanent|~)$/.test(who) || lc(src.def.name) === who || lc(src.def.name).split(',')[0] === who;
      if (!ok) { g.skip(src.def.frontName || src.def.name, 'filter: dealt damage by ' + who + ' this turn'); return false; }
      return (o.hurtBy || []).some(h => h.src === src && h.entry === (src.bfEntries || 0));
    });
    // e2 (Shelob, Child of Ungoliant): "dealt damage this turn by a Spider you controlled": a source of that subtype on your side
    // as it dealt the damage (Game#noteDamage hurtBy keeps the source; its subtypes as it is or last was)
    { const sm = /\b(?:was |were )?dealt damage this turn by an? ([a-z]+) you controlled\b/.exec(rest), sub = sm && sm[1];
      if (sm) eat(/\b(?:was |were )?dealt damage this turn by an? [a-z]+ you controlled\b/g, (g, o) => o.hurtKey === turnOf(g) && (o.hurtBy || []).some(h => h.src && (h.src.home || g) === g && (h.src.def.subLc || []).includes(sub))); }
    eat(/\b(?:that|which) dealt damage this turn\b/g, (g, o) => o.dealtKey === turnOf(g));                       // "creature that dealt damage this turn"
    eat(/\b(?:(?:that|which) )?(?:was |were )?dealt damage this turn\b/g, (g, o) => o.hurtKey === turnOf(g)); }   // "creature that was dealt damage this turn"
  // Combat (506): "defending player controls" is whoever the attacking creature (or the creature the Equipment is on) is attacking.
  // The player is fixed as the ability goes on the stack (effects.js pinDefending → g._runDef), else worked out now.
  eat(/\bdefending player controls\b/g, (g, o, src, ref) => {
    const d = g._runDef !== undefined ? g._runDef : defendingGame(g, src, ref);
    if (d === 'many') { if (src) g.skip(src.def.frontName || src.def.name, 'filter: defending player controls (several defending players: the choice of one is not modelled)'); return false; }
    return !!d && !d.eliminated && (o.home || g) === d;
  });
  // (a2105 game 24: Avalanche Tusker, "… target creature defending player controls blocks it this combat if able", the data's object
  // text "defending player controls; blocks it", a gap as its target was looked for): the words after the ";" are the block
  // requirement (read/restriction.js blockReqOf), not a quality of the target
  eat(/;\s*blocks it$/g, () => true);
  // T326 (Saruman of Many Colors): "… card with equal or lesser mana value than that spell": the spell the trigger is about
  eat(/\bwith equal or lesser mana value than that spell\b/g, (g, o, src, ref) => !!ref && !!ref.def && (o.def.mv || 0) <= (ref.def.mv || 0));
  // c5 (Celestial Kirin): "destroy all permanents with that spell's mana value": the spell the trigger is about
  eat(/\bwith that spell'?s mana value\b/g, (g, o, src, ref) => !!ref && !!ref.def && (o.def.mv || 0) === mvNow(ref));
  // trip3 (Jailbreak: "… return up to one target permanent card with equal or lesser mana value …"): than the trigger's permanent
  eat(/\bwith equal or lesser mana value(?: than that (?:permanent|creature))?\b/g, (g, o, src, ref) => !!ref && !!ref.def && o !== ref && (o.def.mv || 0) <= (ref.def.mv || 0));
  // Jackdaw Savior: "…another target creature card with lesser mana value [than the creature that died]": the event's creature.
  eat(/\b(?:with )?mana value less than that creature'?s mana value\b/g, (g, o, src, ref) => !!ref && !!ref.def && o !== ref && (o.def.mv || 0) < (ref.def.mv || 0));   // T326 (Arni Metalbrow: the trigger's creature)
  eat(/\b(?:with )?(?:a )?lesser mana value(?: than (?:the creature that died|that creature|it))?\b/g, (g, o, src, ref) => !!ref && o !== ref && o.def.mv < ref.def.mv);
  // 506.5: a creature attacks alone if it is the only creature declared as an attacker.
  // c5c34c (Viper, Cruel Conspirator): "target creature that's attacking alone": the one declared attacker (506.5)
  eat(/\b(?:that'?s|that is|which is) attacking alone\b/g, (g, o) => { const h = o.home || g, c = h.combat; return !!c && !!o.attacking && (c.declared || c.attackers).length === 1 && (c.declared || c.attackers)[0] === o; });
  // c5c34c (Kitesail Skirmisher): "another target creature attacking the same player or planeswalker": the one the source attacks
  eat(/\battacking the same player or planeswalker\b/g, (g, o, src) => !!o.attacking && !!src && !!src.defending && !!o.defending && o.defending.game === src.defending.game && (o.defending.pw || null) === (src.defending.pw || null));
  // c5c34c (Death's Approach): "creature cards in its controller's graveyard": the enchanted creature's controller's graveyard
  eat(/\bin its controller'?s graveyard\b/g, (g, o, src) => { const host = src && src.attachedTo, h = host ? (host.home || g) : (src && src.home) || g; return o.zone === 'graveyard' && (o.home || g) === h; });
  eat(/\battacks alone\b/g, (g, o) => { const h = o.home || g, c = h.combat; return !!c && !!o.attacking && (c.declared || c.attackers).length === 1 && (c.declared || c.attackers)[0] === o; });
  // T326: "permanent cards in graveyards that were put there from the battlefield this turn" (Sudden Salvation): one kind of card,
  // in any graveyard. Not with alternatives ("target spell, nonland permanent, or card in a graveyard": Endless Detour, whose
  // other kinds are not played): those words stay unread.
  // (only with the from-the-battlefield-this-turn words, which the reanimate's graveyard pool plays; a "card in a graveyard that was
  // milled this turn" (Tato Farmer) is not played: it stays unread)
  if (/^(?:[a-z]+ )?cards? in (?:a graveyard|graveyards) (?:that|which) (?:was|were) put there from the battlefield this turn$/.test(key)) eat(/\bcards? in (?:a graveyard|graveyards)\b/g, (g, o) => o.zone === 'graveyard');
  // Cards put into a graveyard from the battlefield this turn (Game#move records it).
  eat(/\b(?:(?:that|which) )?(?:was |were )?put (?:there|into (?:your|their|a) graveyard) from the battlefield this turn\b/g, (g, o) => o.zone === 'graveyard' && o.gyFromBf === (g.table ? g.table.turnId() : g.turnKey));
  // Bolster (701.39): the creature with the least toughness among the creatures you control (ties: all of them qualify, the effect picks one).
  eat(/\b(?:an? )?(?:creature )?(?:with )?(?:the )?(?:least|lowest) toughness among creatures you control(?: \(chosen, not targeted\))?/g, (g, o) => { const t = g.chars(o).toughness; return g.bf.every(x => !g.isCreature(x) || g.chars(x).toughness >= t); });
  // "Whenever you cast a kicked spell": it was cast with its kicker paid (Game#cast records the times on obj.kicked).
  eat(/\bkicked\b/g, (g, o) => (o.kicked || 0) > 0);
  // (a333 g14, Codie, Ravenous Codex: "Whenever you cast a prepared spell, copy it"): the copy a prepared creature casts (Game#castPrepared)
  eat(/\bprepared\b(?= spells?\b)/g, (g, o) => !!o.preparedOn);
  eat(/\b(?:up to )?x target\b/g, null);   // "Tap X target creatures": the count is the effect's
  // trip3 (Dual Nature: "When this enchantment leaves the battlefield, exile all tokens created with this enchantment"): the tokens
  // this source made during its stint on the battlefield (the one just ended, once it has left: effects.js src_tokens)
  eat(/^tokens created with (?:this (?:enchantment|artifact|permanent|creature)|it|~)$/, (g, o, src) => {   // (Arcane Artisan: "with it")
    if (!src || !o.isToken || o.madeBySrc !== src) return false;
    const was = src.zone === 'battlefield' ? src.moves || 0 : src.lki ? src.lki.moves - 1 : null;
    return was != null && o.madeBySrcMoves === was;
  });
  eat(/\bone or more target\b/g, null);   // trip3 (Touch of Darkness: "One or more target creatures become black"): the count is the effect's
  eat(/\b(?:(?:that )?you|but) don'?t own\b/g, (g, o) => !!(o.stolen || (o.ownerCard && o.ownerCard.h && o.ownerCard.h !== (o.home || g)) || (['exile', 'graveyard', 'library', 'hand'].includes(o.zone) && g.you && Array.isArray(g.you[o.zone]) && !g.you[o.zone].includes(o))));   // (v, mix578 g17: Sentinel of Lost Lore's "target card you don't own in exile": a card in another player's exile, graveyard, library or hand)   // T20: a permanent another player owns (Arvinox: a stand-in, Game#borrow)
  eat(/\b(?:that (?:was|were) )?put there from (?:their|your|its owner'?s|that player'?s) library this turn\b/g, (g, o) => !!o.fromLibTurn && o.fromLibTurn === (g.table ? g.table.turnId() : g.turnKey));   // T20 (Captain N'ghathrod)
  // T20: "target creature that has an activated ability with {T} in its cost" (Magewright's Stone): mana abilities are activated abilities too (605.1a)
  eat(/\b(?:that |which )?(?:has|have) an activated ability with \{t\} in its cost\b/gi, (g, o) => ['activated', 'manaAbilities'].some(k => (o.def[k] || []).some(r => { const a = r && (r.a || r); return !!(a && ((a.cost && a.cost.tap) || /^\{T\}|, \{T\}[,:]/.test(String(a.text || '')))); })));
  eat(/\bface[- ]down\b/g, (g, o) => !!o.faceDown);
  eat(/\bface[- ]up\b/g, (g, o) => !o.faceDown);
  eat(/\b(?:a spell )?with cascade\b/g, (g, o) => o.def.keywords.has('cascade') || /(^|\n)cascade\b/i.test(o.def.text || ''));                                   // which cards: the caller narrows to ctx.milled / ctx.revealed
  eat(/\b(?:(?:if it |that )?has|with) mutate\b/g, (g, o) => o.def.keywords.has('mutate') || o.def.alternative.some(x => x.name === 'mutate') || !!(o.merged && o.merged.length));
  eat(/\byour first instant spell each turn\b/g, (g, o) => o.def.types.has('instant') && g._instKey === g.turnKey && g._instN === 1);   // Kalamax
  eat(/\battached to (it|him|her|this creature|this permanent)\b/g, (g, o, src) => !!src && o.attachedTo === src);   // (trip3 Winter Soldier: "him")
  // T326 (lock hole, Savvy Trader): a card not yet cast is asked as the spell it would be (Game#spellCost): from the zone it is
  // in now; its castFrom is its last cast's, or none (the cut of "spells you cast from anywhere other than your hand" never held)
  const castZone = o => (/^(?:hand|graveyard|exile|library|command)$/.test(o.zone || '') ? o.zone : o.castFrom);
  eat(/\b(?:(?<!\byou )cast )?from anywhere other than (their|your) hand\b/g, (g, o) => !!castZone(o) && castZone(o) !== 'hand');   // Ghostly Pilferer (T311: "cast from anywhere …", Fortune Teller's Talent)
  eat(/\bcast from (?:your |their )?hand\b/g, (g, o) => (castZone(o) ? castZone(o) === 'hand' : o.zone === 'hand'));   // house (Sunbird's Invocation: "spell cast from hand"; a card still in hand, asked by the pilot, would be)
  eat(/\bcast from your graveyard or from exile\b/g, (g, o) => castZone(o) === 'graveyard' || castZone(o) === 'exile');   // house A35 (Doc Aurlock)
  eat(/\bcast from exile\b/g, (g, o) => castZone(o) === 'exile');
  eat(/\bcast from (?:your|their|a) graveyard\b/g, (g, o) => castZone(o) === 'graveyard');
  // c5c34c (Sevinne, the Chronoclasm): "your first instant or sorcery spell from your graveyard each turn": this turn's castLog holds one
  // instant or sorcery cast from the graveyard, and it is this one
  eat(/\byour first instant or sorcery spell from your graveyard each turn\b/g, (g, o) => { if (!(o.def.types.has('instant') || o.def.types.has('sorcery')) || castZone(o) !== 'graveyard') return false; const L = ((o.home || g).you.castLog || []).filter(c => c.from === 'graveyard' && ((c.types || []).includes('instant') || (c.types || []).includes('sorcery'))); return L.length === 1 && (!L[0].obj || L[0].obj === o); });   // T326 (Patrician Geist: "spells you cast from your graveyard")
  eat(/\b(destroyed|exiled|sacrificed) this way\b/g, null);
  // trip3 (Zenos yae Galvus): "creatures other than ~ and the chosen creature": the creature its choice kept (obj.chosenPerm) too
  // online b5x (Azra Oddsmaker: "choose a creature. Whenever that creature …"): the creature chosen as it resolved (effects.js choose any_creature: src.chosenPerm)
  eat(/^(?:the )?chosen creature$/g, (g, o, src) => !!(src && src.chosenPerm && src.chosenPerm.o === o));
  eat(/\bother than (?:this creature|~) and the chosen creature$/g, (g, o, src) => o !== src && !(src && src.chosenPerm && src.chosenPerm.o === o));
  eat(/\bother than [a-z' ,-]+$/g, (g, o, src) => o !== src);
  // T326: "Equipment named Sword of Kaldra, Shield of Kaldra, and Helm of Kaldra" (Shield of Kaldra): any one of the names listed
  { const nl = /^\s*named ((?:[a-z' -]+, )+(?:and|or) [a-z' -]+|[a-z' -]+ (?:and|or) [a-z' -]+)\s*$/.exec(rest);
    if (nl) { const names = nl[1].split(/, (?:and |or )?| (?:and|or) /).map(x => x.trim()).filter(Boolean); if (names.length >= 2) { preds.push((g, o) => names.includes(lc(o.def.name)) || names.includes(lc(o.def.name).split(' // ')[0])); rest = ' '; } } }
  // T326: "…target nonland permanent not named Detention Sphere, and all other permanents with the same name as that permanent":
  // the data's target words keep the effect's tail; the other permanents are the effect's (read/exile.js sameName), not the target's
  eat(/,? and all other [a-z]+? (?:its controller controls )?with the same name as that [a-z]+$/g, null);
  // "detain each nonland permanent your opponents control …" (Lavinia of the Tenth): the activation ban's own subject ("their
  // activated abilities") filed after the filter's words; read/restriction.js actBanKw reads the ban
  eat(/;\s*(?:its|their) activated abilities$/g, null);
  eat(/^\s*the chosen nonland permanent'?s activated abilities$/g, (g, o) => !o.def.isLand);   // c5c34c (Academic Probation: effects.js isAnaphor, the mode's target)
  // (c5c34c Staff of Eden, Vault's Key: a name with a comma in it, "not named Staff of Eden, Vault's Key")
  { const nm = /\bnot named ([a-z' ,-]+?)(?= that\b|$)/.exec(rest); if (nm) { const name = nm[1].trim(); preds.push((g, o) => lc(o.def.name).split(',')[0] !== name && lc(o.def.name) !== name); rest = rest.replace(nm[0], ' '); } }
  eat(/\bthat (each )?have different names\b/g, null);
  // c5c34c (Eye of Singularity): "with the same name as another permanent, except for basic lands": another permanent on any battlefield
  // shares its name; never a basic land
  eat(/\bwith the same name as another permanent, except for basic lands\b/g, (g, o) => !((o.def.supertypes && o.def.supertypes.has && o.def.supertypes.has('basic')) && o.def.types.has('land')) && (g.table ? g.table.games : [g]).some(h => h.bf.some(x => x !== o && x.zone === 'battlefield' && !x.phasedOut && x.def.name === o.def.name)));
  eat(/\bthat (doesn'?t|don'?t) have the same name as another (permanent|creature) you control\b/g, (g, o) => !g.bf.some(x => x !== o && x.def.name === o.def.name));
  eat(/\bthat (aren'?t|isn'?t) legendary\b/g, (g, o) => !legendNow(o));
  // "Modified": it has a counter, or an Equipment or Aura its controller controls is attached to it (Signature Slam, Goro-Goro).
  eat(/\bmodified\b/g, (g, o) => (!!o.counters && Object.values(o.counters).some(v => v > 0)) || (o.home || g).bf.some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura)));
  // "Each creature that isn't an Insect, Rat, Spider, or Squirrel" (Swarmyard Massacre): none of those creature types.
  { const nt = /\b(?:that )?(?:isn'?t|aren'?t|is not|are not) (?:an? )?((?:[a-z-]+, )*[a-z-]+,? (?:or|and(?:\/or)?) (?:an? )?[a-z-]+|[a-z-]+)(?=\s*$| that\b| you\b|,)/.exec(rest);
    if (nt && !/\b(legendary|tapped|attacking|blocking|of the chosen type)\b/.test(nt[0])) {
      const words = nt[1].split(/,? (?:or|and(?:\/or)?) |, /).map(w => w.replace(/^an? /, '').trim()).filter(Boolean).map(w => w.replace(/(ie)s$/, 'y').replace(/(?<!s)s$/, ''));
      if (words.length) { preds.push((g, o) => !words.some(w => o.def.subLc.includes(w) || o.def.types.has(w) || extraSubs(o.home || g, o).includes(w))); rest = rest.replace(nt[0], ' '); }
    } }
  // "Whenever you cast or copy an instant or sorcery spell" (magecraft), "…spell, or copy thereof" (Ral): a copy made on the
  // stack is its own event (copy_spell emits cast_spell with copy: true, which only these triggers hear — Game#_emit).
  // (T311 Deekah: "instant or sorcery spell you cast or copy": the caster is the trigger's own (read/trigger_cast_spell.js who))
  eat(/\b(?:you )?cast or copy\b/g, null);
  // T311 (The Lord of Pain "a player's first spell each turn", Valeria Richards "noncreature, first each turn" = "your first
  // noncreature spell each turn"): the spell is its caster's first (noncreature) spell this turn (Game#cast counts it before
  // its cast triggers)
  { const fm = /\b(?:(?:a player'?s|their|your) first (noncreature )?spell each turn|(noncreature), first each turn)\b/.exec(rest);
    if (fm) { const nc = !!(fm[1] || fm[2]); eat(/\b(?:(?:a player'?s|their|your) first (?:noncreature )?spell each turn|noncreature, first each turn)\b/g, (g, o) => { const y = (o.home || g).you; if (nc) return !o.def.isCreature && (y.spellsThisTurn || 0) - (y.creatureSpellsThisTurn || 0) === 1; return (y.spellsThisTurn || 0) === 1; }); } }
  // c5c34c (Double Vision "your first instant or sorcery spell each turn", Jori En / Tomb of Horrors Adventurer "your second
  // spell each turn", Alela "your first spell during each opponent's turn"): the caster's per-turn counts (Game#cast counts the
  // spell before its cast triggers; the table resets them every turn)
  eat(/\b(?:a player'?s|their|your) first instant or sorcery spell each turn\b/g, (g, o) => (o.def.types.has('instant') || o.def.types.has('sorcery')) && ((o.home || g).you.instSorcSpellsThisTurn || 0) === 1);
  // (Nev, the Practical Dean: "your first spell with {X} in its mana cost each turn": the castLog's X spells this turn, this the first)
  eat(/\b(?:(?:a player'?s|their|your) )?first spell with \{x\} in its mana cost(?: each turn)?\b/g, (g, o) => { if (!(o.def.cost && o.def.cost.x)) return false; const L = ((o.home || g).you.castLog || []).filter(c => c.def && c.def.cost && c.def.cost.x); return L.length === 1 && (!L[0].obj || L[0].obj === o); });
  eat(/\bthat'?s the second spell cast this turn\b/g, (g, o) => { const h = o.home || g, k = h.table ? h.table.turnId() : h.turnKey; return o.tableNthKey === k && o.tableNth === 2; });   // c5c34c (Second Guess: Game#cast tableNth)
  eat(/\b(?:a player'?s|their|your) second spell each turn\b/g, (g, o) => ((o.home || g).you.spellsThisTurn || 0) === 2);
  eat(/\b(?:a player'?s|their|your) first spell during each opponent'?s turn\b/g, (g, o) => { const h = o.home || g, T = g.table; return !!T && T.active !== h && (h.you.spellsThisTurn || 0) === 1; });
  // T326 (The Fifth Doctor): "that didn't attack or enter this turn": neither attacked (obj.attackedKey) nor entered this turn
  eat(/\b(?:that|which) (?:didn'?t|did not) attack or enter (?:the battlefield )?this turn\b/g, (g, o) => o.attackedKey !== g.turnKey && !enteredNow(g, o));
  // t326 (La Forge, Thoughtful as Ever): "that you've put a counter on this turn" (Game#putCounters obj.ctrPut: who, and the turn)
  eat(/\b(?:that|which) you'?ve put (?:a|one or more) counters? on this turn\b/g, (g, o) => { const c = o.ctrPut; return !!c && c.by === g && !!g.dmgKey && c.key === g.dmgKey(); });
  // e302 game 6 (Forge of Heroes: "{T}: Choose target commander that entered this turn. Put a +1/+1 counter on it …", filed with the words
  // as the target's object and no type): a commander on the battlefield that entered during this turn
  eat(/^(?:target )?commander that entered (?:the battlefield )?this turn$/g, (g, o) => o.zone === 'battlefield' && !!o.isCommander && enteredNow(g, o));
  // T311 (Let the Galaxy Burn): "that didn't enter this turn" (Game obj.enteredTurn, as "that entered this turn")
  eat(/\b(?:that|which) (?:didn'?t|did not) enter (?:the battlefield )?this turn\b/g, (g, o) => !enteredNow(g, o));
  // T311 (Garna, the Bloodflame): "that were put there from anywhere this turn" (a graveyard card: Game#move obj.gyKey)
  // c5c34c (Breaker of Armies: its lure static, filed as must_be_blocked with the sentence as its object's words; the lure itself is the
  // pseudo-keyword lure_all, Table#lures): the words name no other object
  eat(/^\s*all creatures able to block this creature do so\s*$/g, null);
  // c5c34c (Shadow of the Grave): "that you cycled or discarded this turn" (cycling discards: Game#discard obj.discardKey)
  // c5c34c (Ghost of Ramirez DePietro "return up to one target card in a graveyard that was discarded or put there from a library this
  // turn"): Game#discard obj.discardKey, or the library trip obj.fromLibTurn, this turn
  eat(/^\s*(?:cards? in (?:a graveyard|graveyards) )?that (?:was|were) discarded or put there from a library this turn\s*$/g, (g, o) => { const h = o.home || g, tk = h.table ? h.table.turnId() : h.turnKey; return o.zone === 'graveyard' && (o.discardKey === tk || (!!o.fromLibTurn && o.fromLibTurn === tk)); });
  eat(/\b(?:in your graveyard )?that you cycled or discarded this turn\b/g, (g, o) => { const h = o.home || g; return o.zone === 'graveyard' && o.discardKey != null && o.discardKey === (h.table ? h.table.turnId() : h.turnKey); });
  // c5c34c (The Master, Transcendent): "creature card in a graveyard that was milled this turn" (Game#mill obj.milledKey)
  eat(/\b(?:(?:that|which) (?:were|was) )?milled this turn\b/g, (g, o) => {   /* (house B3, Tato Farmer: the data keeps only "milled this turn") */ const h = o.home || g; return o.zone === 'graveyard' && o.milledKey != null && o.milledKey === h.turnKey; });
  // t326 (Storrev, Devkarin Lich): "that wasn't put there this combat": not put into the graveyard during this combat (Game#move obj.gyCombat)
  eat(/\b(?:that|which) (?:wasn'?t|was not|weren'?t) put there this combat\b/g, (g, o) => { const h = o.home || g, ag = h.table ? h.table.active : h, cb = ag && ag.combat; return o.zone === 'graveyard' && !(cb && o.gyCombat === cb); });
  eat(/\b(?:that|which) (?:were|was) put there (?:from anywhere )?this turn\b/g, (g, o) => { const h = o.home || g; return o.zone === 'graveyard' && o.gyKey != null && o.gyKey === (h.table ? h.table.turnId() : h.turnKey); });
  eat(/,? or (?:a )?cop(?:y|ies) (?:thereof|of (?:it|one|that spell))\b/g, null);
  // T217: "Equipment, instant, or sorcery card" (Thor, God of Thunder), "artifact, instant, or sorcery card": a card of ANY of the
  // listed card types / subtypes (the whole filter text is that list, one card)
  // (trip3 Relic Amulet: "an instant, sorcery, or Wizard spell": the same list of a spell)
  { const lm = /^\s*(?:an? )?((?:[a-z]+, )+or [a-z]+) (?:cards?|spells?)\s*$/.exec(rest);
    const CT = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle', 'kindred'];
    const ws = lm ? lm[1].split(/,? or |, /).map(x => x.trim()).filter(Boolean) : [];
    if (lm && ws.length >= 3 && ws.every(x => CT.includes(x) || require('./read/filter').isSub(x))) {
      rest = ' '; preds.push((g, o) => ws.some(x => CT.includes(x) ? o.def.types.has(x) : (o.zone === 'battlefield' ? hasSub(g, o, x) : o.def.subLc.includes(x)))); } }
  // trip3 (Airlift Chaplain): "a Plains card or a creature card with mana value 3 or less" (the whole filter text): one of a subtype or card
  // type, or of the second card type with that mana value or less
  { const am = /^\s*(?:an? )?([a-z]+) card or (?:an? )?(artifact|creature|enchantment|instant|sorcery|land|planeswalker) card with mana value (\d+) or less\s*$/.exec(rest);
    if (am) { const w1 = am[1], t2 = am[2], n = +am[3]; rest = ' '; preds.push((g, o) => o.def.types.has(w1) || (o.def.subLc || []).includes(w1) || (o.def.types.has(t2) && (o.def.mv || 0) <= n)); } }
  // c5c34c (Opportunistic Dragon): "target Human or artifact an opponent controls": a subtype or a card type, either one (the
  // whole filter text is the two words; the controller is the data's)
  { const tm = /^\s*(?:an? )?([a-z]+) or ([a-z]+)\s*$/.exec(rest);
    const CT = ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'], isS = x => require('./read/filter').isSub(x);
    if (tm && ((CT.includes(tm[2]) && isS(tm[1]) && !CT.includes(tm[1])) || (CT.includes(tm[1]) && isS(tm[2]) && !CT.includes(tm[2])))) {
      const ws = [tm[1], tm[2]]; rest = ' ';
      preds.push((g, o) => ws.some(x => CT.includes(x) ? ((o.zone === 'battlefield' ? ((o.home || g).chars(o).types || o.def.types) : o.def.types).has(x)) : (o.zone === 'battlefield' ? hasSub(o.home || g, o, x) : o.def.subLc.includes(x)))); } }
  eat(/\binstant or sorcery\b/g, (g, o) => o.def.types.has('instant') || o.def.types.has('sorcery'));
  eat(/\bnon-?commanders?\b/g, (g, o) => !o.isCommander);
  eat(/\b(?:except for|other than) commanders\b/g, (g, o) => !o.isCommander);   // (twin-a1 a711 g21, Slash the Ranks: "Destroy all creatures and planeswalkers except for commanders", a gap)
  eat(/\bnon-?walls?\b/g, (g, o) => !hasSub(o.home || g, o, 'wall'));   // T326 (Maddening Imp: "Non-Wall creatures")
  eat(/\bthe active player controls\b/g, (g, o) => { const T = g.table; return !T || !T.active || (o.home || g) === T.active; });   // T326 (Maddening Imp)   // T217: "each noncommander creature" (Subjugate the Hobbits; 903.3)
  eat(/\bthat entered (the battlefield )?this turn\b/g, (g, o) => enteredNow(g, o));
  eat(/\b(a card )?played from exile\b/g, (g, o) => o.castFrom === 'exile' || o.zone === 'exile');           // Prosper (lands: the play_from_exile event)
  eat(/\bfrom anywhere other than (their|your) hand\b/g, (g, o) => !!castZone(o) && castZone(o) !== 'hand');   // Ghostly Pilferer
  eat(/\b(?:that )?(has|have|with) an adventure\b/g, (g, o) => o.def.layout === 'adventure');   // (T326: "Permanent spells you cast that have an Adventure", Beluna Grandsquall)
  eat(/\bthat share a land type\b/g, null);
  // "creatures attacking your opponents and/or planeswalkers they control" (Roar of Resistance): any player's attacker whose
  // defending player (or the controller of the planeswalker it attacks) is an opponent of this player, this turn — not one
  // attacking you.
  // "Whenever a creature you control attacks a player" (Jin Sakai): an attacker whose defender is a player this turn.
  eat(/\battacks a player\b/g, (g, o) => !!o.attacking && !!o.defending && !!o.defending.game && !o.defending.pw);
  eat(/\b(attacking|attacks?) (one of )?your opponents (and\/or|or) (a )?planeswalkers? they control\b/g, (g, o) => { const T = g.table; if (!T || !o.defending) return !!o.attacking; return !!o.attacking && o.defending.turn === T.turnId() && !!o.defending.game && o.defending.game !== g; });
  for (const w of ['enchantment', 'planeswalker', 'instant', 'sorcery']) eat(new RegExp('\\bnon-?' + w + '\\b', 'g'), (g, o) => !o.def.types.has(w));
  { const xm = /(?:\bwith |^\s*)(power|toughness) x or less,? where x is the number of ([a-z]+?)s? you control\b/.exec(rest);   // (T201: "with" may be left off: Go-Shintai of Hidden Cruelty)
    if (xm) { preds.push((g, o) => g.chars(o)[xm[1]] <= g.bf.filter(x => x.def.subLc.includes(xm[2]) || x.def.types.has(xm[2])).length); rest = rest.replace(xm[0], ' '); } }
  // RF3 (who, 115 / 601.2c): "that player controls" / "they control" is ONE player's: the player the ability is about when
  // there is one (g.thatBound: the trigger's player, the chosen / targeted player; effects.js announce and runList set it),
  // else any other player's (no player bound: a static, an AI estimate)
  // (twin-a3 a2266 game 9, Concussive Bolt: the passive "creatures controlled by that player or by that planeswalker's controller")
  eat(/\b(that player(?: or that planeswalker's controller)? controls|they control|controlled by that player(?: or by that planeswalker's controller)?)\b/g, (g, o) => { const b = g.thatBound; if (b && !b.dead && b.game) return (o.home || g) === b.game;   // (g may be the object's own game: F.matches(o.home, ...), so the bound player decides alone)
    return g.isForeign ? g.isForeign(o) : !!o.oppOwned; });
  // T199: "each permanent you control but don't own" (Staff of Eden, The Horus Heresy): on your battlefield, taken from its owner
  eat(/\byou control but don'?t own\b/g, (g, o) => o.zone === 'battlefield' && (g.bf || []).includes(o) && !!o.stolen);   // (Game#takeControl: the taken permanent's stand-in, o.stolen)
  eat(/\b(an opponent controls|you don'?t control|your opponents control)\b/g, (g, o) => (g.isForeign ? g.isForeign(o) : !!o.oppOwned));
  // c5c34c (Sorrow's Path): "two target blocking creatures controlled by the same opponent": each an opponent's; that both are one
  // opponent's is effects.js swapBlockers' check
  eat(/\bcontrolled by the same opponent\b/g, (g, o) => (g.isForeign ? g.isForeign(o) : !!o.oppOwned));
  eat(/\b(?:an? |another )?(?:creature|artifact) or vehicles?\b/g, null);   // RF3: the type gate in matches() reads it (creature, or a Vehicle)
  // e2 (Quag Feast): "Choose target creature, planeswalker, or Vehicle. … destroy the chosen permanent": the data's words for the
  // one target ("the chosen permanent (creature, planeswalker, or Vehicle)"): the type gate in matches() reads the kinds
  eat(/^\s*the chosen permanent \((?:creature|artifact)(?:, planeswalker)?,? or vehicle\)\s*$/g, null);
  eat(/\bnon-?legendary\b/g, (g, o) => !legendNow(o));
  eat(/\blegendary\b/g, (g, o) => legendNow(o));
  eat(/\bnon-?land\b/g, (g, o) => !o.def.isLand);
  // a209 (Nissa, Who Shakes the World: "noncreature land you control"): a permanent's types now (an earthbent / animated land is a creature)
  eat(/\bnon-?creature\b/g, (g, o) => (o.zone === 'battlefield' ? !(o.home || g).isCreature(o) : !o.def.isCreature));
  eat(/\bnon-?artifact\b/g, (g, o) => !o.def.types.has('artifact'));
  eat(/\bnon-?basic\b/g, (g, o) => !o.def.supertypes.has('basic'));
  eat(/\bbasic\b/g, (g, o) => o.def.supertypes.has('basic'));
  eat(/\bnon-?token\b/g, (g, o) => !o.isToken);
  for (const [w, c] of [['white', 'W'], ['blue', 'U'], ['black', 'B'], ['red', 'R'], ['green', 'G']]) eat(new RegExp('\\bnon-?' + w + '\\b', 'g'), (g, o) => !colsOf(g, o).includes(c));
  eat(/\bcolou?rless\b/g, (g, o) => !colsOf(g, o).length);
  eat(/\bmulticolou?red\b/g, (g, o) => colsOf(g, o).length > 1);
  // "white or black creature card" (Dreams of the Dead): either colour, not both
  { const CW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, m = /\b(white|blue|black|red|green) (?:and\/)?or (white|blue|black|red|green)\b/.exec(rest);   // (e3 Ignite Disorder: "white and/or blue")
    if (m) { const a = CW[m[1]], b = CW[m[2]]; eat(new RegExp(m[0], 'g'), (g, o) => colsOf(g, o).includes(a) || colsOf(g, o).includes(b)); } }
  for (const [w, c] of [['white', 'W'], ['blue', 'U'], ['black', 'B'], ['red', 'R'], ['green', 'G']]) eat(new RegExp('\\b' + w + '\\b', 'g'), (g, o) => colsOf(g, o).includes(c));
  // "Commander creatures you own" (Noble Heritage, the Backgrounds; 903.3): the commanders of the source's controller only, not every
  // player's ("you own" alone stays neutral above)
  eat(/\bcommanders? (?:creatures? )?you own\b/g, (g, o, src) => { const me = (src && src.home) || g; const c = o.stolen && o.stolen.card && o.stolen.from === me ? o.stolen.card : o; return !!c.isCommander && (c === me.commander || c === me.commander2); });   // (A82: still theirs under another player's control)
  eat(/\bcommanders?\b/g, (g, o) => !!o.isCommander);
  eat(/^\s*one or more\b(?=[a-z\s-]*\bcards?\s*$)/g, null);                     // "whenever one or more nonland cards are milled": each card's event
  // "Each other creature you control without a +1/+1 counter on it" (Arcus Acolyte); "without counters on it": none of any kind
  { const wm = /\bwithout (?:a |an |any )?([a-z0-9+\/-]+) counters? on (?:it|them)\b/.exec(key);
    if (wm && wm[1] !== 'counters') { const k = wm[1]; preds.push((g, o) => !(((o.counters || {})[k] || 0) > 0)); }
    eat(/\bwithout (?:a |an |any )?(?!counters)[a-z0-9+\/-]+ counters? on (?:it|them)\b/g, null);
    eat(/\bwithout (?:any )?counters on (?:it|them)\b/g, (g, o) => !o.counters || !Object.values(o.counters).some(v => v > 0)); }
  // T326: "Creatures you control with three or more +1/+1 counters on them have haste" (Runadi, Behemoth Caller): N or more of that kind
  { const nm = /\bwith (\w+) or more ([a-z0-9+\/-]+) counters on (?:it|them)\b/.exec(rest), n = nm && num(nm[1]);
    if (nm && n != null && nm[2] !== 'more') { const k = nm[2]; eat(/\bwith \w+ or more [a-z0-9+\/-]+ counters on (?:it|them)\b/g, (g, o) => (((o.counters || {})[k]) || 0) >= n); } }
  // "Each creature you control with a counter on it" (Cathedral Acolyte): a counter of any kind ("a" is not a kind).
  eat(/\bwith (?:a|one or more) counters? on (?:it|them)\b/g, (g, o) => !!o.counters && Object.values(o.counters).some(v => v > 0));
  eat(/\bwith (a |an |one or more )?(?!no )([a-z0-9+\/-]+) counters? on (it|them)\b/g, null);
  { const cm = !/\bwith (?:a|one or more) counters? on (?:it|them)\b/.test(key) && /\bwith (?:a |an |one or more )?(?!no )([a-z0-9+\/-]+) counters? on (?:it|them)\b/.exec(key); if (cm) preds.push((g, o) => ((o.counters || {})[cm[1]] || 0) > 0); }
  eat(/\bwith counters on (it|them)\b/g, (g, o) => !!o.counters && Object.values(o.counters).some(v => v > 0));
  // c5c34c (Jabari's Influence): "creature that attacked you this turn": one that attacked this player this turn (Game#combatPhase o.attackedAt)
  eat(/\bthat attacked you this turn\b/g, (g, o, src) => { const me = (src && (src.home || src.owner || src.controller)) || g; return !!(o.attackedAt && g.table && o.attackedAt.turn === g.table.turnId() && (o.attackedAt.seats || []).includes(me.seat)); });   /* ("you": the source's controller; g may be the object's own game) */
  eat(/\bthat attacked(?: this turn)?\b/g, (g, o) => o.attackedKey === g.turnKey);
  // T326: "each land your opponents control that could produce {C}" (Obsidian Charmaw): the mana its own abilities could make
  // (106.7; Game#landProduces)
  // e2 (Mana Web): "lands that player controls that could produce any type of mana that land could produce": a land of theirs whose
  // abilities could make a type of mana the event's land could (ref: the land tapped for mana)
  eat(/\bthat could produce any type of mana that land could produce\b/g, (g, o, src, ref) => { if (!ref || !ref.def || !o.def || !o.def.isLand) return false;
    const mine = (o.home || g).landProduces(o), its = (ref.home || g).landProduces(ref); return mine.some(c => its.includes(c)); });
  // c5 (Break the Ice): "target land that is snow or could produce {C}": a snow land, or one whose abilities could make that mana
  { const sm = /\bthat is snow or could produce \{([wubrgc])\}/i.exec(rest); if (sm) { const c = sm[1].toUpperCase(); eat(/\bthat is snow or could produce \{[wubrgc]\}/gi, (g, o) => !!o.def && o.def.isLand && (!!(o.def.supertypes && o.def.supertypes.has('snow')) || (o.home || g).landProduces(o).includes(c))); } }
  { const pm = /\bthat could produce \{([wubrgc])\}/i.exec(rest); if (pm) { const c = pm[1].toUpperCase(); eat(/\bthat could produce \{[wubrgc]\}/gi, (g, o) => !!o.def && o.def.isLand && (o.home || g).landProduces(o).includes(c)); } }
  eat(/,? except for creatures that couldn'?t attack\b/g, (g, o) => o.couldAttackKey === (o.home || g).turnKey);   // trip3 (Season of the Witch: Game#combatPhase couldAttackKey)
  eat(/\bthat didn'?t attack this turn\b/g, (g, o) => o.attackedKey !== (o.home || g).turnKey);   // T224: Angel's Trumpet
  // T2: "all creatures … except for Krakens, Leviathans, Octopuses, and Serpents" (Whelming Wave): none of those subtypes;
  // every word must be a known subtype (a word that is not stays unread)
  { const m = /\bexcept for ((?:[a-z]+, )*[a-z]+,? (?:and|or) [a-z]+|[a-z]+)$/.exec(rest);
    // (T40: a card type among them, "except for Giants, Wizards, and lands" (Cyclone Summoner): 'type:<t>')
    const TY = { lands: 'land', artifacts: 'artifact', enchantments: 'enchantment', planeswalkers: 'planeswalker', battles: 'battle' };
    const one = w => (TY[w] ? 'type:' + TY[w] : [w, w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ves$/, 'f')].find(x => ALL_SUBS.has(x)));
    const ws = m && m[1].split(/,? (?:and|or) |, /).map(one);
    if (ws && ws.every(Boolean)) eat(/\bexcept for (?:(?:[a-z]+, )*[a-z]+,? (?:and|or) [a-z]+|[a-z]+)$/, (g, o) => !ws.some(w => (/^type:/.test(w) ? o.def.types.has(w.slice(5)) : (o.def.subLc || []).includes(w)))); }
  // T2: "that's not historic (artifacts, legendaries, and Sagas are historic)" (Desynchronization): the reminder is words of
  // the rule (700.6), and "not" turns it round
  { const isH = o => legendNow(o) || o.def.types.has('artifact') || o.def.subtypes.includes('Saga');
    eat(/\s*\(artifacts, legendaries, and sagas(?: are historic)?\)/g, () => true);   // T105: "historic spells (artifacts, legendaries, and Sagas)" (Jhoira's Familiar)
    eat(/\b(?:that'?s|that is) not historic\b/g, (g, o) => !isH(o)); }
  // c5c34c (Glitch Interpreter "one or more colorless creatures you control"): the plural's "-s" taken off "colorless" ("colorles");
  // a face-down permanent is colorless (708.2)
  // c5c34c (Invasion Tactics "one or more Allies you control"): the plural's "-s" taken off "Allies" ("allie"); (Aragorn, Hornburg Hero)
  // "a renowned creature" (702.112: Game obj.renowned)
  // c5c34c (Urianger Augurelt "whenever you play a land from exile or cast a spell from exile", the cast part): a spell cast from exile
  // online 24 Dec (Rocco, Street Chef: "Whenever a player plays a land from exile or casts a spell from exile"): a spell cast from exile,
  // or a land that entered from exile (read/trigger_cast_spell.js pairs the land half with landfall)
  // c5c34c (Body Launderer "when this creature dies, return another target non-Rogue creature card with equal or lesser power"): the card's
  // power at most the source's, as it last existed (a card in a graveyard: its printed power)
  eat(/\bwith equal or lesser power\b/g, (g, o, src) => { if (!src || !src.def) return false; const sp = src.zone === 'battlefield' ? (src.home || g).chars(src).power : (src.lki && src.lki.power != null ? src.lki.power : src.lastPower != null ? src.lastPower : src.def.basePower);
    const op = o.zone === 'battlefield' ? (o.home || g).chars(o).power : o.def.basePower; return sp != null && op != null && op <= sp; });
  eat(/\ballie\b/g, (g, o) => hasSub(o.home || g, o, 'ally'));
  // c5c34c (Invasion of Tolvada "return target nonbattle permanent card from your graveyard to the battlefield")
  // c5c34c (Localized Destruction "each creature you control with power equal to the amount of {E} paid this way"): effects.js
  // runList's ctx.energyPaid
  eat(/\bwith power equal to the amount of \{e\} paid this way\b/g, (g, o) => { const c = (g.table || g).runCtx, k = c && c.energyPaid; return k != null && (o.home || g).chars(o).power === k; });
  eat(/\bnon-?battle\b/g, (g, o) => !o.def.types.has('battle'));
  // c5c34c (Colfenor, the Last Yew "whenever Colfenor or another creature you control dies, return up to one other target creature card with
  // lesser toughness"): less than the toughness the creature that died last had (Game obj.lastToughness; the target chosen as the trigger
  // goes on the stack: effects.js announce _annCtx)
  eat(/\bwith lesser toughness\b/g, (g, o) => { const c = (g.table || g).runCtx || (g.table || g)._annCtx, ev = c && c.evt, d = ev && ev.obj; if (!d || !d.def || o === d) return false; const t = d.lastToughness != null ? d.lastToughness : d.def.baseToughness; const ot = (o.home || g).chars(o).toughness; return t != null && ot != null && ot < t; });
  // c5c34c (Tablet of the Guilds "whenever you cast a spell, if it's at least one of the chosen colors"): one of the source's chosenColors
  eat(/^\s*at least one of the chosen colou?rs\s*$/g, (g, o, src) => !!(src && src.chosenColors) && ((o.home || g).chars(o).colors || o.def.colors || []).some(c => src.chosenColors.includes(c)));
  eat(/\brenowned\b/g, (g, o) => !!o.renowned);
  eat(/\bcolorles\b/g, (g, o) => !!o.faceDown || !((o.home || g).chars(o).colors || o.def.colors || []).length);
  // b61 ("The Ignoble Serpent": "target sea monster creature card"): Krakens, Leviathans, Octopuses, Serpents and Whales are sea monsters
  eat(/\bsea monsters?\b/g, (g, o) => ['kraken', 'leviathan', 'octopus', 'serpent', 'whale'].some(t => hasSub(g, o, t)));
  eat(/\bhistoric\b/g, (g, o) => legendNow(o) || o.def.types.has('artifact') || o.def.subtypes.includes('Saga'));
  // T96: "goaded creatures" (Bothersome Quasit): goaded now (Game#goad o.goad; an Aura's goad while it is attached; "equipped creature is goaded")
  eat(/\bgoaded\b/g, (g, o) => isGoaded(g, o));
  // T96: "outlaw" (700.15: Assassins, Mercenaries, Pirates, Rogues, and Warlocks; Back in Town, Olivia, Opulent Outlaw), with its reminder
  eat(/\s*\((?:assassins, mercenaries, pirates, rogues, and warlocks are outlaws)\)/g, () => true);
  { const isO = o => ['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'].some(w => (o.def.subLc || []).includes(w));
    eat(/\bnon-?outlaws?\b/g, (g, o) => !isO(o));
    eat(/(?<!-)\boutlaws?\b/g, (g, o) => isO(o)); }
  eat(/\bthat attacked this turn\b/g, (g, o) => o.attackedKey === g.turnKey);
  // c5c34c (Halls of Mist): "creatures that attacked during their controller's last turn": that player's most recent turn before this one
  // if it is theirs now, else their latest (Game#combatPhase o.attackSeqs, the attacker's own turn numbers)
  eat(/\b(?:that )?attacked during their controller'?s last turn\b/g, (g, o) => { const h = o.home || g, T = g.table; const last = (h.turnSeq || 0) - (!T || T.active === h ? 1 : 0); return last > 0 && (o.attackSeqs || []).includes(last); });
  // T326 (Invasion of Pyrulea): "other transformed permanents you control": a double-faced permanent showing its back face (712.8e)
  eat(/(?<!\benters )\btransformed\b(?! (?:this|into|by)\b)/g, (g, o) => !!o.frontDef && o.def === o.frontDef.backDef);
  eat(/\bthat saddled (?:it|this creature|~) this turn\b/g, (g, o, src) => !!src && (src.saddledBy || []).includes(o) && src.saddledKey === (src.home || g).turnKeyOf());   // e2 (The Gitrog, Giant Beaver, Fortune, Calamity: Game#saddle mount.saddledBy, 702.171)
  // (T326: "Creatures that were blocked by that creature this combat gain trample" (Ride Down): the attackers that creature
  // blocked (table.js blockingAtts, kept as it left: its last known information)
  eat(/\b(?:that|which) (?:were|was) blocked by (?:that creature|it) this combat\b/g, (g, o, src, ref) => { const r = ref; if (!r) return false; const atts = r.blockingAtts || (r.lki && r.lki.blockingAtts) || []; return atts.includes(o); });
  /* c5c34c (Urborg Panther): "Destroy target creature blocking it.": blocking that creature now (o.blocking, table.js blockingAtts) */
  eat(/^blocking (?:it|this creature)$/g, (g, o, src, ref) => { const r = ref || src; return !!r && !!o.blocking && (o.blockingAtts || []).includes(r); });
  eat(/\bother attacking\b/g, (g, o, src, ref) => !!o.attacking && o !== (ref || src));
  // "attacking you or a planeswalker you control" (Soul Snare): an attacker whose controller sent it at this player.
  // T40: "each other creature that's attacking one of your opponents" (Martial Impetus): attacking a player who is your opponent
  // (an attack on a planeswalker is in walkerPlan: not that player). c5 (Blast-Furnace Hellkite): "creatures attacking your opponents", any player's
  eat(/\b(?:that'?s )?attacking (?:one of your opponents|an opponent|your opponents)\b/g, (g, o) => { const h = o.home || g; const p = o.attacking && h.attackPlan && h.attackPlan.get(o); return !!p && !!p.game && p.game !== g && !(h.walkerPlan && h.walkerPlan.get && h.walkerPlan.get(o)); });
  // T82: "target nontoken creature that's attacking that player" (Echoing Assault): attacking the one player the ability is
  // about (g.thatBound: the trigger's attacked player); with no player bound, none (never any attacker)
  eat(/\b(?:that'?s )?attacking that player\b/g, (g, o) => { const b = g.thatBound, h = o.home || g; const p = o.attacking && h.attackPlan && h.attackPlan.get(o); return !!(b && !b.dead && b.game && p && p.game === b.game && !(h.walkerPlan && h.walkerPlan.get && h.walkerPlan.get(o))); });
  // T326 (Triarch Stalker): "creatures attacking the last chosen player": an attacker sent at that player (not a planeswalker), the
  // player its source chose last (obj.chosenPlayer, read/choose.js player keep)
  eat(/\battacking the last chosen player\b/g, (g, o, src) => { const P = src && src.chosenPlayer, pg = P && (P.game || P); const h = o.home || g; const p = o.attacking && h.attackPlan && h.attackPlan.get(o); return !!pg && !!p && (p.game || p) === pg && !(h.walkerPlan && h.walkerPlan.get(o)); });
  eat(/\b(?:that'?s )?attacking you(?: or a planeswalker you control)?\b/g, (g, o) => { const h = o.home || g; const p = o.attacking && h.attackPlan && h.attackPlan.get(o); return !!p && (p.game === g); });
  // T2: "creatures attacking this combat" (Rabble Rousing): attacking (an attacker is attacking only in this combat, 506.4)
  eat(/\battacking this combat\b/g, (g, o) => !!o.attacking);
  // (q2, mix895-1114: Tetsuo Umezawa's "{U}{B}{B}{R}, {T}: Destroy target tapped or blocking creature" 16 games, never used, matching
  // nothing): either one, eaten whole before the words alone
  eat(/\btapped or blocking\b/g, (g, o) => !!o.tapped || (!!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat));
  // "target attacking or blocking creature" (Enduring Victory): either one (eaten whole, before the two words alone).
  eat(/\battacking or blocking\b/g, (g, o) => !!o.attacking || (!!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat));
  // T158: "target unblocked attacking creature" (Curtain of Light, Trap Runner): an attacker with no block-map entry (509.1h)
  eat(/\bunblocked attacking\b/g, (g, o) => { const h = o.home || g; return !!o.attacking && !(h.combat && h.combat.blocked && h.combat.blocked.has(o)); });
  // trip3 (Gossamer Chains): "target unblocked creature": an attacking creature no blocker was declared for
  eat(/\bunblocked\b/g, (g, o) => { const h = o.home || g; return !!o.attacking && !(h.combat && h.combat.blocked && h.combat.blocked.has(o)); });
  // trip3 (Sacred Excavation): "cards with cycling": any cycling keyword (typecycling and landcycling count, 702.29)
  // trip3 (Halimar Tidecaller): "card with awaken"
  eat(/\bwith foretell\b/g, (g, o) => !!(o.def && ((o.def.alternative || []).some(x => x && x.name === 'foretell') || (o.def.keywords && o.def.keywords.has && o.def.keywords.has('foretell')))));   // house (Niko Defies Destiny: "target card with foretell from your graveyard")
  eat(/\bwith awaken\b/g, (g, o) => !!(o.def && o.def.keywords && o.def.keywords.has('awaken')));
  eat(/\bwith fading\b/g, (g, o) => !!(o.def && o.def.keywords && o.def.keywords.has && o.def.keywords.has('fading')));   // e3e415 (Parallax Inhibitor: "each permanent with fading you control")
  eat(/\bwith (?:a )?cycling(?: abilit(?:y|ies))?\b/g, (g, o) => [...((o.def && o.def.keywords) || new Map()).keys()].some(k => /cycling$/.test(k)));
  // T326: "another target nonattacking creature you control" (Spider-Man, To the Rescue): not attacking (before "attacking")
  eat(/\bnon-?attacking\b/g, (g, o) => !o.attacking);
  eat(/\bnon-?blocking\b/g, (g, o) => !(!!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat));   // e3e415 (Unlikely Alliance: "nonattacking, nonblocking creature"; the inverse of "blocking" below)
  eat(/\battacking\b/g, (g, o) => !!o.attacking);
  // "each blocked creature" (509.1h: an attacking creature that became blocked this combat stays blocked)
  eat(/(?<!un)\bblocked\b(?! by)/g, (g, o) => { const h = o.home || g; return !!o.attacking && !!h.combat && !!h.combat.blocked && h.combat.blocked.has(o); });
  eat(/\bblocking\b/g, (g, o) => !!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat);
  eat(/\buntapped\b/g, (g, o) => !o.tapped);
  eat(/\btapped\b/g, (g, o) => !!o.tapped);
  eat(/\bsuspected\b/g, (g, o) => !!o.suspected);   // e2 (Case of the Stashed Skeleton: "you control no suspected Skeletons", 701.60)
  eat(/\b(shares?|sharing) (a|at least one) creature type with (it|that creature|the target creature|your commander)\b/g, (g, o, src, ref) => {   // (trip3 Killer: 'the target creature', the ref)
    const r = /commander/.test(key) ? g.commander : (ref || src);
    if (!r) return false;
    // 702.73a: a changeling is every creature type, so it shares one with any creature that has a creature type (P34)
    if ((r.def.changeling && (o.def.changeling || o.def.subLc.length)) || (o.def.changeling && r.def.subLc.length)) return true;
    return r.def.subLc.some(s => o.def.subLc.includes(s)); });
  // T20: "Each player chooses a creature type. Destroy all creatures that aren't of a type chosen this way" (Harsh Mercy),
  // "… returns all creature cards of a type chosen this way" (Patriarch's Bidding): the spell's src.chosenTypes (effects.js runList)
  const ofChosen = (g, o, src) => { const ts = (src && src.chosenTypes) || []; return ts.some(t => (o.zone === 'battlefield' ? hasSub(g, o, t) : o.def.subLc.includes(t)) || !!o.def.changeling); };
  // "each creature not chosen this way" after "You may choose a creature" (read/choose.js 'spared_may'; Thunderwave)
  eat(/\bnot chosen (?:by any player )?this way\b/g, (g, o, src) => !((src && src.sparedNow) || []).includes(o));   // (mix118 Sculpted Sunburst: "by any player")
  eat(/\b(?:that|which) (?:aren'?t|are not|isn'?t) of a type chosen this way\b/g, (g, o, src) => !ofChosen(g, o, src));
  eat(/\bof a type chosen this way\b/g, (g, o, src) => ofChosen(g, o, src));
  // e3e415 (Aphetto Dredging): "target creature cards of the creature type of your choice": a type chosen as the spell is cast
  // (pilot chooseCreatureType gy: the type most of its graveyard creature cards share), one per cast (src.moves)
  // e3e415 (Sage-Eye Avengers): "return target creature to its owner's hand if its power is less than this creature's power": a creature
  // smaller than the source (both as they are now)
  eat(/^if its power is less than (?:this creature|~)'s power$/g, (g, o, src) => !!src && src.zone === 'battlefield' && o.zone === 'battlefield' && (o.home || g).chars(o).power < (src.home || g).chars(src).power);
  eat(/\bof the creature type of your choice\b/g, (g, o, src) => { if (!src) return false; const k = src.moves || 0; if (!src.ownTypePick || src.ownTypePick.k !== k) src.ownTypePick = { k, t: g.pilot && g.pilot.chooseCreatureType ? g.pilot.chooseCreatureType(g, src, { gy: true }) : null }; const t = src.ownTypePick.t; return !!t && (o.def.subLc.includes(String(t).toLowerCase()) || !!o.def.changeling); });
  // "Destroy all creatures that aren't of the chosen type" (Kindred Judgment, Crippling Fear): the rest.
  eat(/\b(?:that|which) (?:aren'?t|isn'?t|are not|is not) of the chosen type\b|\bnot of the chosen type\b/g, (g, o, src) => { const t = (src && src.chosenType) || g.chosenType; return !t || !o.def.subLc.includes(t); });
  eat(/\bof that (?:creature )?type\b/g, (g, o, src) => { const t = (src && src.chosenType) || g.chosenType; return !!t && (o.zone === 'battlefield' ? hasSub(g, o, t) : o.def.subLc.includes(t) || !!o.def.changeling); });   // "choose a creature type. Other permanents … of that type" (Selfless Safewright)
  eat(/\bof the chosen type\b|\bof the chosen creature type\b|\bchosen type\b/g, (g, o, src) => { if (src && src.chosenCardType && !src.chosenType) return !!(o.def.types && o.def.types.has(src.chosenCardType));
    // (e3, Roots of Life: a basic land type chosen as it entered, for a land)
    if (src && src.chosenLandType && !src.chosenType && o.def.isLand) return hasSub(o.home || g, o, src.chosenLandType);   // P48b: a card type chosen as it entered (Cloud Key, Archon of Valor's Reach, Stenn)
    const t = (src && src.chosenType) || g.chosenType; return !!t && (o.zone === 'battlefield' ? hasSub(g, o, t) : o.def.subLc.includes(t) || !!o.def.changeling); });   // P48: a changeling is every type (702.73a)
  // P48b: "… the chosen opponent controls" (Canker Abomination, Call to Arms, Skyshroud War Beast): the player its source chose as it entered (obj.chosenPlayer)
  // online 24 Dec (Sewer Nemesis: "Whenever the chosen player casts a spell"): a spell of the player its source chose as it entered
  eat(/^the chosen player casts a spell$/g, (g, o, src) => { const P = src && src.chosenPlayer, pg = P && (P.game || P); return !!pg && (o.home || g) === pg; });
  eat(/\b(?:that |which )?the chosen (?:opponent|player) controls\b/g, (g, o, src) => { const P = src && src.chosenPlayer, pg = P && (P.game || P); return !!pg && (o.home || g) === pg; });
  // P48c: "with / without mana value of the chosen quality" (Ashling's Prerogative, Gollum), "with mana value of that quality (odd or even)" (Twins of Discord): src.chosenParity; none held: nothing fits
  { const par = (o, src) => { const q = src && src.chosenParity; return q ? ((o.def.mv || 0) % 2 === 1) === (q === 'odd') : null; };
    const none = (g, src) => { if (src) g.skip(src.def.frontName || src.def.name, 'filter: odd or even, no choice held (the chosen quality)'); return false; };   // a choice nothing made (Thanos's activated sentence): a gap, never a guess
    eat(/\bwithout mana value of (?:the chosen|that) quality(?: \(odd or even\))?/g, (g, o, src) => { const v = par(o, src); return v == null ? none(g, src) : v === false; });
    eat(/\b(?:with )?mana value of (?:the chosen|that) quality(?: \(odd or even\))?/g, (g, o, src) => { const v = par(o, src); return v == null ? none(g, src) : v === true; }); }
  // t326 (Phyrexian Splicer): "target creature with the chosen ability" of "Choose flying, first strike, trample, or shadow": one
  // that has one of the four (the one it loses is picked from those as it resolves: effects.js lose_kw rd.splice)
  eat(/^with the chosen ability$/g, (g, o, src) => !!(src && src.def && /\bchoose flying, first strike, trample, or shadow: until end of turn, target creature with the chosen ability loses it\b/i.test(String(src.def.text || ''))) && ['flying', 'first strike', 'trample', 'shadow'].some(k => (o.home || g).hasKw(o, k)));
  eat(/\bwith the chosen name\b|\bwith that name\b|\bnamed the chosen name\b/g, (g, o, src) => !!(src && src.chosenName) && o.def.name === src.chosenName);   // P48: read/choose.js (obj.chosenName)
  // T172: "that share(s) a card type with the exiled card" (Semblance Anvil's imprint): a card exiled with the source (obj.exiledWith)
  // shares one of its card types; none exiled with it: no match
  eat(/\bthat shares? a card type with the exiled card\b/g, (g, o, src) => !!src && !!o && !!o.def && (g && g.table ? g.table.games : [g]).some(h => h && h.you.exile.some(x => x.exiledWith === src && [...x.def.types].some(ty => o.def.types.has(ty)))));
  eat(/\bof the chosen colou?r\b|\bchosen colou?r\b/g, (g, o, src) => (src && src.chosenColor ? o.def.colors.includes(src.chosenColor) : o.def.colors.some(c => g.identity.includes(c))));
  let m;
  // (X still to be paid — effects announce, "you may pay {X}. If you do, … with mana value X": g._xOpen, any card X could be)
  // "with mana value X or less" / "with mana value X": X of the spell or ability resolving (or the kicker X its source was cast with).
  eat(/\b(?:with )?(power|toughness) x or less\b(?!,? where)/g, (g, o, src) => { const x = g._runX != null ? g._runX : (src && src.xPaid != null ? src.xPaid : src && src.paidX != null ? src.paidX : null); if (x == null) return false; const w = /toughness x or less/.test(key) ? 'toughness' : 'power'; return (g.chars ? g.chars(o)[w] : o.def[w]) <= x; });   // Zero Point Ballad
  // T326 (Sanguine Praetor): "each creature with the same mana value as the sacrificed creature": the creature its cost sacrificed (last known)
  eat(/\bwith the same mana value as the sacrificed creature\b/g, (g, o, src) => { const c = (g.table || g).runCtx, sc = (c && (c.sacrificed || (c.src && c.src.sacrificedFor))) || (src && src.sacrificedFor) || null; return !!sc && !!sc.def && (o.def.mv || 0) === (sc.def.mv || 0); });
  // "with mana value X plus 1" (Sidisi, Regent of the Mire: X the sacrificed creature's mana value)
  eat(/\bwith mana value x (plus|minus) (\d+)\b/g, (g, o, src) => { const m = /\bwith mana value x (plus|minus) (\d+)\b/.exec(key), d = m[1] === "plus" ? +m[2] : -m[2]; if (g._xOpen != null) return o.def.mv <= g._xOpen + d; const x = g._runX != null ? g._runX : runXOther(g, src); if (x == null) return false; return o.def.mv === x + d; });
  // trip3 (Ent-Draught Basin): "target creature with power X": X paid (the same X as "mana value X")
  eat(/\bwith power x\b(?! or)/g, (g, o, src) => { if (g._xOpen != null) return (o.zone === 'battlefield' ? (o.home || g).chars(o).power : +o.def.power) <= g._xOpen; const x = g._runX != null ? g._runX : runXOther(g, src); if (x == null) return false; return (o.zone === 'battlefield' ? (o.home || g).chars(o).power : +o.def.power) === x; });
  // online 24 Dec (Scrap Welder: "Return target artifact card with mana value less than X", X the sacrificed artifact's mana value): Game's sac_mv_x tries each X
  eat(/\bwith mana value less than x\b/g, (g, o, src) => { if (g._xOpen != null) return o.def.mv < g._xOpen; const x = g._runX != null ? g._runX : runXOther(g, src); if (x == null) return false; return (o.def.mv || 0) < x; });
  eat(/\b(?:each )?with mana value x( or less)?\b|\bmana value x( or less)?\b/g, (g, o, src) => { if (g._xOpen != null) return o.def.mv <= g._xOpen; const x = g._runX != null ? g._runX : runXOther(g, src); if (x == null) return false; return /or less/.test(key) ? o.def.mv <= x : o.def.mv === x; });
  // T8: "with mana value X or less …, where X is this creature's power" (Guardian Scalelord, Julian Bashir, Unforgiving One):
  // X is counted by the effect's reader (read/reanimate.js rd.xAmt -> effects.js g._runX); the clause itself filters nothing
  if (/\bmana value x or less\b/.test(key)) eat(/,? where x is [a-z0-9 ~'{}+-]+$/g, () => true);
  { // "with power or toughness 4 or greater", "with power 2 or less"
    const m = /\bwith (power or toughness|power|toughness) (\d+) or (greater|less)\b/.exec(rest);
    if (m) {
      const n = +m[2], ok = v => (m[3] === 'greater' ? v >= n : v <= n), which = m[1];
      // (q2, mix1173 g14: Tetsuko Umezawa's "Creatures you control with power or toughness 1 or less can't be blocked" asked about a
      // Chasm Skulker with 23 counters while its own statics were being applied: Game#_chars's partial copy, _busy) a size still being
      // worked out is its size so far plus its P/T counters, as the basePT reading counts them
      preds.push((g, o) => { const c0 = g.chars(o), ct = o.counters || {}, ch = c0 && c0._busy ? { power: c0.power + (ct['+1/+1'] || 0) - (ct['-1/-1'] || 0), toughness: c0.toughness + (ct['+1/+1'] || 0) - (ct['-1/-1'] || 0) } : c0; return which === 'power' ? ok(ch.power) : which === 'toughness' ? ok(ch.toughness) : ok(ch.power) || ok(ch.toughness); });
      rest = rest.replace(m[0], ' ');
    }
  }
  // Sisay: "with mana value less than Sisay's power" — the source's power now.
  // "with mana cost {0} or {1}" (Urza's Saga): the printed cost exactly, so no colored or X costs, and no card without one.
  { const mc = /\bwith mana cost ((?:\{[^}]+\})+)(?: or ((?:\{[^}]+\})+))?/.exec(rest);
    if (mc) { const ok = [mc[1], mc[2]].filter(Boolean).map(x => x.toUpperCase()); eat(/\bwith mana cost ((?:\{[^}]+\})+)(?: or ((?:\{[^}]+\})+))?/g, (g, o) => ok.includes(String((o.def.cost && o.def.cost.raw) || '').toUpperCase())); } }
  // Kutzil: "one or more creatures you control each with power greater than its base power deals combat damage to a player"
  eat(/\b(?:one or more creatures you control )?(?:each )?with power greater than its base power\b/g, (g, o) => o.def.basePower != null && g.chars(o).power > o.def.basePower);
  // T308: "with base power and toughness 2/2" (Duskana): its base size (208.1, layer 7b: filter.js baseSize)
  { const bm = /\b(?:with )?base power and toughness (\d+)\/(\d+)\b/.exec(rest);
    if (bm) { const P = +bm[1], T = +bm[2]; eat(/\b(?:with )?base power and toughness \d+\/\d+\b/g, (g, o) => { const b = baseSize(o.home || g, o); return b.power === P && b.toughness === T; }); } }
  // c5c34c (Primo, the Unbounded): "with base power 0" (its base size, 208.1)
  { const bp = /\bwith base (power|toughness) (\d+)\b(?! or)/.exec(rest);
    if (bp) { const st = bp[1], V = +bp[2]; eat(/\bwith base (?:power|toughness) \d+\b(?! or)/g, (g, o) => baseSize(o.home || g, o)[st] === V); } }
  // T219: "each with base power or toughness 1 or less" (Angelic Aberration): its printed power or toughness (208.1), either one
  { const bm = /\b(?:each )?with base power or toughness (\d+) or less\b/.exec(rest);
    if (bm) { const k = +bm[1]; eat(/\b(?:each )?with base power or toughness \d+ or less\b/g, (g, o) => (o.def.basePower != null && o.def.basePower <= k) || (o.def.baseToughness != null && o.def.baseToughness <= k)); } }
  // (mix211 g40, The Destined Thief: "Whenever one or more creatures you control deal combat damage to one or more players"): the
  // batched head's "one or more players" is the same head (read/trigger_damage.js reads it; one trigger per combat damage step)
  eat(/\bdeals? combat damage to (?:a player|one or more players)\b/g, null);
  // a1 (Tadeas, Juniper Ascendant; Captain Janeway, Endgame): the batched damage head's subject, its verb cut away ("one or more creatures you
  // control, to a player"): the player the damage goes to is the trigger's event, not a quality of the creature
  eat(/(?:^|,)\s*to (?:a|one or more) players?\s*$/g, null);   // (Kaito, Cunning Infiltrator: "to a player" alone)
  // "exile target creature an opponent controls with greater power" (Éowyn, Fearless Knight): greater than the source's, now
  // T326 (Triumph of Gerrard): "target creature you control with the greatest power": the greatest (or tied for it) among the creatures
  // its controller controls (the filter's own controller words say whose)
  // c5c34c (Culling Scales: "destroy target nonland permanent with the lowest mana value"): the lowest (or tied for it) among every
  // nonland permanent on the battlefield
  eat(/\bwith the lowest mana value\b/g, (g, o) => { const all = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(x => !x.phasedOut && (x.home || h) === h && !x.def.isLand)); return all.length > 0 && all.every(x => (x.def.mv || 0) >= (o.def.mv || 0)); });
  // e3 (Topple): "with the greatest power among creatures on the battlefield": every player's creatures; a tie is any of them
  eat(/^with the greatest power among creatures on the battlefield$/g, (g, o) => { const h = o.home || g; if (!h.isCreature(o)) return false; const p = h.chars(o).power; return (h.table ? h.table.games.filter(x => !x.eliminated) : [h]).every(x => x.bf.filter(y => x.isCreature(y)).every(y => x.chars(y).power <= p)); });
  // e3 (Premature Burial): "that entered since your last turn ended" (Game obj.enteredN against the controller's turnEndN)
  eat(/\bthat entered since your last turn ended\b/g, (g, o, src) => { const me = (src && (src.home || null)) || g; return o.zone === 'battlefield' && (o.enteredN || 0) > (me.turnEndN || 0); });
  eat(/^with the greatest power$/g, (g, o) => { const h = o.home || g; if (!h.isCreature(o)) return false; const p = h.chars(o).power; return h.bf.filter(x => (x.home || h) === h && h.isCreature(x)).every(x => h.chars(x).power <= p); });
  // c5 (Favor of the Mighty: "Each creature with the greatest mana value has protection from each color."): the greatest (or tied
  // for it) among every creature on the battlefield (a permanent's mana value is its card's, 202.3)
  eat(/^with the greatest mana value$/g, (g, o) => { const h = o.home || g; if (!h.isCreature(o)) return false; const mv = x => (x.def && x.def.mv) || 0, v = mv(o);
    return (h.table ? h.table.games.filter(x => !x.eliminated) : [h]).every(hh => hh.bf.filter(x => hh.isCreature(x)).every(x => mv(x) <= v)); });
  // (u mix416 g2, Riveteers Charm's "Target opponent sacrifices a creature or planeswalker they control with the greatest mana value
  // among creatures and planeswalkers they control", a gap each time the words were matched; Soul Shatter, Flare of Malice, Break Under
  // Pressure, End of the Hunt, Blot Out the same): the greatest (or least) among that permanent's controller's own permanents of those kinds
  { const PL = { creatures: 'creature', planeswalkers: 'planeswalker', artifacts: 'artifact', enchantments: 'enchantment', lands: 'land', permanents: 'permanent', battles: 'battle' };
    const KS = '(?:creatures|planeswalkers|artifacts|enchantments|lands|permanents|battles)';
    const src0 = '^(?:(?:an? )?(?:creature|planeswalker|artifact|enchantment|land|permanent) )?(?:with )?the (greatest|highest|least|lowest) (mana value|power|toughness) among (' + KS + '(?:(?:,|,? and|,? or) ' + KS + ')*)(?: (?:they control|that player controls|its controller controls))?$';   // (their "they control" may be eaten before)
    // (the whole words name whose: "they control" / "that player controls", that permanent's controller; not "you don't control", all
    // of the others' together)
    const m = new RegExp(src0.replace(')?$', ')$')).exec(key) && new RegExp(src0).exec(rest.trim());
    if (m) {
      const ks = m[3].split(/,? (?:and|or) |, /).map(w => PL[w.trim()]).filter(Boolean), most = m[1] === 'greatest' || m[1] === 'highest';
      eat(new RegExp(src0.replace('^', '^\\s*').replace('$', '\\s*$'), 'g'), (g, o) => {
        const h = o.home || g;
        const kind = x => ks.some(k => (k === 'permanent' ? !!x.def.isPermanent : k === 'creature' ? h.isCreature(x) : x.def.types.has(k)));
        const val = x => (m[2] === 'mana value' ? (x.def.mv || 0) : m[2] === 'power' ? h.chars(x).power : h.chars(x).toughness);
        if (o.zone !== 'battlefield' || !kind(o)) return false;
        const v = val(o);
        return h.bf.filter(x => x.zone === 'battlefield' && !x.phasedOut && (x.home || h) === h && kind(x)).every(x => (most ? val(x) <= v : val(x) >= v)); }); } }
  eat(/\bwith greater power\b/g, (g, o, src) => !!src && (o.home || g).chars(o).power > (src.home || g).chars(src).power);
  eat(/\bwith lesser power\b(?! than\b)/g, (g, o, src) => !!src && (o.home || g).chars(o).power < (src.home || g).chars(src).power);
  // a grant's subject repeated as its filter ("You and permanents you control gain hexproof from …": Veil of Summer): the player half is read with the grant
  eat(/^you and permanents you control$/g, null);
  // Grishnákh, Brash Instigator: "…with power less than or equal to the amassed Army's power" (the Army its controller has; before Yasova's
  // "power less than …'s power", which would take these words too)
  eat(/\b(?:with )?power less than or equal to the amassed army'?s power\b/g, (g, o, src) => { const h = (src && src.home) || g; const army = h.bf.find(x => x.def.subLc.includes('army'));
    // (no Army yet: the target is being chosen as the ability is announced, before its amass N makes one with N counters, 701.47a)
    if (!army) { const am = src && src.def && /\bamass (?:[a-z]+ )?(\d+)\b/i.exec(String(src.def.text || '')); return !!am && (o.home || g).chars(o).power <= +am[1]; }
    return (o.home || g).chars(o).power <= h.chars(army).power; });
  // e2 (Earthshape): "Earthbend 3. Then each creature you control with power less than or equal to that land's power gains …": the
  // land this resolution earthbent (effects.js ctx.earthLand), its power now
  eat(/\b(?:with )?power less than or equal to that land'?s power\b/g, (g, o) => { const c = (g.table || g).runCtx, L = c && c.earthLand; return !!L && L.zone === 'battlefield' && (o.home || g).chars(o).power <= (L.home || g).chars(L).power; });
  // t-16 (mix932 g14, Minn, Wily Illusionist: "Whenever an Illusion you control dies, you may put a permanent card with mana value less
  // than or equal to that creature's power from your hand onto the battlefield"): "that creature's" power / toughness is the trigger's
  // object (ref), as it last existed (608.2h), not the source; with no event object, the source as before. Mana value only: the power
  // forms ("power less than that creature's power": Spawnbroker, Mandate of Abaddon) name a target, read by gain_control.js / the pilot
  eat(/\b(?:with )?(mana value) (less than or equal to|less than|greater than or equal to|greater than|equal to) that (?:creature|permanent)'?s (power|toughness)\b/g, (() => { const m = /\b(mana value) (less than or equal to|less than|greater than or equal to|greater than|equal to) that (?:creature|permanent)'?s (power|toughness)\b/.exec(rest) || []; return (g, o, src, ref) => {
    const r = ref && ref.def ? ref : src; if (!r || !r.def || o === r) return false;
    const live = r.zone === 'battlefield', h = r.home || g;
    const k = live ? (m[3] === 'power' ? h.chars(r).power : h.chars(r).toughness) : (m[3] === 'power' ? (r.lastPower != null ? r.lastPower : r.def.basePower) : (r.lastToughness != null ? r.lastToughness : r.def.baseToughness));
    const v = o.def.mv || 0;
    const n = Math.max(0, k || 0), c = m[2];
    return c === 'less than or equal to' ? v <= n : c === 'less than' ? v < n : c === 'greater than or equal to' ? v >= n : c === 'greater than' ? v > n : v === n; }; })());
  // T326: "…with power less than or equal to The Master's power" (The Master, Mesmerist): against the source's power, now. Only
  // when the words name the source (its name or "this creature"): "the tapped creature's power" (Nihiloor), "that land's power"
  // are another object's and stay unread.
  { const pm = /\b(?:with )?power less than or equal to ((?!the amassed army)[a-z' ,-]+?)'s power\b/.exec(key);
    if (pm && !/^(?:the|that|those|target|another|each|an?) (?:[a-z]+ )?(?:creature|land|permanent|artifact|token|army|enchantment)s?$/.test(pm[1].trim())) { const who = pm[1].trim();
      eat(/\b(?:with )?power less than or equal to (?!the amassed army)[a-z' ,-]+?'s power\b/g, (g, o, src) => { if (!src || src.zone !== 'battlefield') return false;
        const nm = String(src.def.name || '').toLowerCase(), short = nm.split(',')[0].trim();
        if (!(who === 'this creature' || who === nm || who === short || who === '~')) return false;
        return (o.home || g).chars(o).power <= (src.home || g).chars(src).power; }); } }
  // Yasova Dragonclaw: "…with power less than Yasova Dragonclaw's power" — the creature's power against the source's, now.
  // (online 24 Dec, Mirko, Obsessive Theorist: "with power less than Mirko's", the word power left off at the end)
  eat(/\b(?:with )?power less than (?!or equal)[a-z' ,-]+?'s(?: power\b|$)/g, (g, o, src) => !!src && src.zone === 'battlefield' && (o.home || g).chars(o).power < g.chars(src).power);
  eat(/\bwith mana value less than (?!or equal)[a-z' ,-]+?'s power\b/g, (g, o, src) => !!src && src.zone === 'battlefield' && o.def.mv < g.chars(src).power);
  // T326 (Simic Manipulator): "…with power less than or equal to the number of +1/+1 counters removed this way": the counters the
  // ability's cost removed (ctx.removedCounters), as its targets are chosen (effects.js announce: _runRemoved, the cost is paid
  // first) and as it resolves (runCtx)
  eat(/\b(?:with )?power less than or equal to the number of (\+1\/\+1 |[a-z]+ )?counters removed this way\b/g, (g, o, src) => { const T = g.table || g, rc = T.runCtx, an = T._runRemoved;
    const n = rc && rc.src === src && rc.removedCounters != null ? rc.removedCounters : an && an.src === src && an.n != null ? an.n : null; if (n == null) return false;
    return (o.home || g).chars(o).power <= n; });
  // c5c34c (Soundwave, Sonic Spy): "… card with mana value equal to the damage dealt": the damage of the combat damage event the
  // ability's trigger heard (evt.amount), as its targets are chosen and as it resolves (runCtx)
  // T326 (Skyfire Kirin): "target creature with that spell's mana value": the spell the cast trigger heard (runCtx.evt.obj)
  // twin a5 (Krile Baldesion: "target creature card with mana value equal to that spell's mana value"): the same, spelled out
  eat(/\b(?:with that spell'?s mana value|(?:with )?mana value equal to that spell'?s mana value)\b/g, (g, o, src, ref) => { const T = g.table || g, rc = T.runCtx; const sp = (rc && rc.evt && rc.evt.obj) || (ref && ref.def && ref.zone === 'stack' ? ref : null); return !!(sp && sp.def) && (o.def.mv || 0) === mvNow(sp); });   // (twin a5: announced, no run yet: the spell the trigger heard, as ref)
  // t326 (Bane, Lord of Darkness): "a creature card with equal or lesser toughness": than the creature whose death set it off (its
  // last known toughness, Game#move obj.lastToughness); a card's printed toughness
  // b54 (Angelic Harold: "… with three or more words in its name"): its name's words (a name's hyphenated or comma'd parts as written)
  { const wm = /\bwith (\w+) or more words in (?:its|their) names?\b/.exec(rest), wn = wm ? num(wm[1]) : null;
    if (wn != null) eat(/\bwith \w+ or more words in (?:its|their) names?\b/g, (g, o) => String((o.def && o.def.name) || '').split(' // ')[0].trim().split(/\s+/).filter(Boolean).length >= wn); }
  // a836 game 42 (Very Cryptic Command: "Tap each permanent target player controls with exactly one word in its name"): the same count, exact
  { const wm = /\bwith exactly (\w+) words? in (?:its|their) names?\b/.exec(rest), wn = wm ? num(wm[1]) : null;
    if (wn != null) eat(/\bwith exactly \w+ words? in (?:its|their) names?\b/g, (g, o) => String((o.def && o.def.name) || '').split(' // ')[0].trim().split(/\s+/).filter(Boolean).length === wn); }
  // b53 (Storm, Windrider: "Whenever you cast a spell that targets one or more creatures, those creatures gain flying"): the cast
  // spell's targets, as announced (evt.targets)
  // tw a33 (Tamiyo, Upriser Crowned: "… deal combat damage to you …, tap those creatures and put a stun counter on each of them"): the
  // creatures the trigger's damage records name as sources, else what the step before acted on (the running ctx's last)
  // tw a35 (Recursive Recruitment: "put a +1/+1 counter on each of them", filed as "each of the created Cadet tokens"): the tokens the
  // step before created (the running ctx's last)
  // r2: "with a morph ability" is the eat above (b98); "with a megamorph / disguise ability" here (read/keyword.js faceUpKw)
  eat(/\bwith an? (megamorph|disguise) ability\b/g, (g, o, src, ref, m) => { const r = o && o.def && require('./read/keyword').faceUpKw(o.def); return !!r && (r.kind === 'morph' || r.kind === 'megamorph' || r.kind === 'disguise'); });
  // r4 (Pyrrhic Revival: "with an additional -1/-1 counter on it", filed as a put_counter on "each creature returned this way"): the
  // cards the return before it put back (the running ctx's last); the return itself puts the counters (effects.js gyReturn withCountersOf)
  // r4 (Murasa Sproutling: "return target card with a kicker ability from your graveyard to your hand"): a card with kicker (multikicker too)
  eat(/\bwith an? (?:multi)?kicker ability\b/g, (g, o) => !!(o && o.def && o.def.keywords && (o.def.keywords.has('kicker') || o.def.keywords.has('multikicker'))));
  eat(/^each creature returned this way$/g, (g, o) => { const T = g.table || g, rc = T.runCtx; return !!(rc && rc.last && rc.last.includes(o)); });
  eat(/^each of the created [a-z' -]+ tokens$/g, (g, o) => { const T = g.table || g, rc = T.runCtx; return !!(rc && rc.last && rc.last.includes(o)); });
  eat(/^each of them$/g, (g, o) => { const T = g.table || g, rc = T.runCtx, ev = rc && rc.evt; if (ev && Array.isArray(ev.records) && ev.records.length) return ev.records.some(r => r.src === o); return !!(rc && rc.last && rc.last.includes(o)); });
  // tw a318 (Triton Tactics' "tap each creature that was blocked by one of those creatures this turn", read by an Isochron Scepter's
  // castable check, a gap at each seat): the attackers the running spell's targets blocked this turn (table.js blockedThisTurn; the
  // tap itself is effects.js tap 'blocked_by_those')
  eat(/^each creature that was blocked by one of those creatures this turn$/g, (g, o) => { const T = g.table || g, rc = T.runCtx, tid = g.table ? g.table.turnId() : g.turnKey;
    const those = (rc && rc.aimed) || []; return those.some(b => b && b.blockedThisTurn && b.blockedThisTurn.turn === tid && (b.blockedThisTurn.atts || []).includes(o)); });
  eat(/^those creatures targeted by the spell$/g, (g, o) => { const T = g.table || g, rc = T.runCtx, ev = rc && rc.evt; return !!(ev && ev.obj && (ev.targets || []).includes(o)); });
  eat(/\bwith equal or lesser toughness\b/g, (g, o) => { const T = g.table || g, rc = T.runCtx, d = rc && rc.evt && rc.evt.obj; const t = d && (d.lastToughness != null ? d.lastToughness : d.def && d.def.baseToughness); return t != null && o.def.baseToughness != null && o.def.baseToughness <= t; });
  eat(/\bwith mana value equal to the damage dealt\b/g, (g, o, src) => { const T = g.table || g, rc = T.runCtx; const n = rc && rc.evt && rc.evt.amount; return n != null && (o.def.mv || 0) === n; });
  // online b43 (Covert Technician "an artifact card with mana value less than or equal to that damage"): the same event's damage, as a bound
  { const dmgN = g => { const T = g.table || g, rc = T.runCtx; return rc && rc.evt && rc.evt.amount; };
    eat(/\bwith mana value less than or equal to (?:that damage|the damage dealt)\b/g, (g, o) => { const n = dmgN(g); return n != null && (o.def.mv || 0) <= n; });
    eat(/\bwith mana value greater than or equal to (?:that damage|the damage dealt)\b/g, (g, o) => { const n = dmgN(g); return n != null && (o.def.mv || 0) >= n; }); }
  // Loot, Exuberant Explorer: "…with mana value less than or equal to the number of lands you control"
  // T326 (Profaner of the Dead): "with toughness less than the exploited creature's toughness": its last known stat on the
  // 'exploits' event the resolving trigger is about (Game EXPLOIT_REC otherPower / otherToughness; effects.js run: holder.runCtx)
  eat(/\bwith (power|toughness) less than the exploited creature's (power|toughness)\b/g, (g, o) => { const m = /\bwith (power|toughness) less than the exploited creature's (power|toughness)\b/.exec(key), c = (g.table || g).runCtx, ev = c && c.evt; if (!m || !ev || ev.event !== 'exploits') return false; const v = ev[m[2] === 'power' ? 'otherPower' : 'otherToughness']; return v != null && (o.home || g).chars(o)[m[1]] < v; });
  // trip3 (Thunderkin Awakener): "…card in your graveyard with toughness less than this creature's toughness": the card's
  // toughness (Game#chars, any zone) against the source's now
  eat(/\b(?:with )?toughness less than (?:this creature|~)'s toughness\b/g, (g, o, src) => { if (!src || src.zone !== 'battlefield') return false; const t = (o.home || g).chars(o).toughness; return Number.isFinite(t) && t < g.chars(src).toughness; });
  // T326 day C (Argentum Masticore): "with mana value less than or equal to the mana value of the discarded card" (effects.js: the table's _runDiscard)
  eat(/\b(?:with )?mana value less than or equal to the mana value of the discarded card\b/g, (g, o) => { const d = (g.table || g)._runDiscard; return !!d && (o.def.mv || 0) <= (d.def.mv || 0); });
  eat(/\b(?:with )?mana value less than or equal to the number of lands you control\b/g, (g, o) => o.def.mv <= (g.landCount ? g.landCount() : g.bf.filter(x => x.def.isLand).length));
  // Alesha: "…with mana value less than or equal to Alesha's power"
  // P26r: "with an even / odd mana value" (Desecrate Reality; 202.3: zero is even; a split card's combined value)
  eat(/\bwith an? (even|odd) mana value\b/g, (g, o) => ((o.def.mv || 0) % 2 === 0) === /\beven mana value\b/.test(key));
  // T217: the data's odd / even modes of "choose odd or even. <all> with mana value / power of the chosen quality" (Extinction
  // Event, Mutinous Massacre, Zimone's Hypothesis): "mana value odd", "with mana value that's even (zero is even)", "power is odd"
  { const pq = /\b(?:with )?(mana value|power) (?:(?:is|that'?s) )?(odd|even)(?: \(zero is even\))?(?![a-z])/.exec(rest);
    if (pq) { const pw = pq[1] === 'power', odd = pq[2] === 'odd';
      eat(/\b(?:with )?(?:mana value|power) (?:(?:is|that'?s) )?(?:odd|even)(?: \(zero is even\))?(?![a-z])/g, (g, o) => { const v = pw ? (o.zone === 'battlefield' && g.chars ? g.chars(o).power : (o.def.power || 0)) : (o.def.mv || 0); return (Math.abs(v) % 2 === 1) === odd; }); } }
  // (T301: or a pronoun for the source, Helmut Zemo's "his power")
  // T326 (Nahiri, the Unforgiving): "…with mana value less than Nahiri's loyalty": the loyalty counters on the source now
  eat(/\b(?:with )?mana value less than (?:[a-z' ,-]+?'s|his|her|its) loyalty\b/g, (g, o, src) => !!src && src.zone === 'battlefield' && (o.def.mv || 0) < ((src.counters || {}).loyalty || 0));
  eat(/\b(?:with )?mana value less than or equal to (?:[a-z' ,-]+?'s|his|her|its) power\b/g, (g, o, src) => !!src && src.zone === 'battlefield' && o.def.mv <= g.chars(src).power);
  eat(/\bof (their|your|his or her|its controller'?s) choice\b/g, null);
  eat(/\bthe rest\b/g, null);
  // trip3 (Donna Noble): "a creature it's paired with" (with the source itself named before it: the trigger's own "or")
  eat(/^(?:(?:a )?creature )?it'?s paired with$/g, (g, o, src) => !!src && !!src.pairedWith && o === require('./read/keyword').pairedMate(src));
  eat(/\b(this creature and the creature it'?s paired with|both creatures)\b/g, (g, o, src) => !!src && (o === src || (!!src.pairedWith && o === require('./read/keyword').pairedMate(src))));   // soulbond (K5: read/keyword.js pairedMate, 702.95e)
  // t326 (Resplendent Marshal): "… that shares a creature type with the exiled card": the card this resolution exiled (T.runCtx.exiled,
  // the last one); a changeling on either side shares every type
  eat(/\s*\b(?:that )?shares a creature type with the exiled card\b/g, (g, o, src) => { const T = g.table || g, rc = T.runCtx, ex = rc && rc.src === src && (rc.exiled || []).filter(x => x && x.def).slice(-1)[0];
    if (!ex) return false; const ch = x => !!(x.def.keywords && x.def.keywords.has('changeling')); const a = ch(ex) ? 'all' : (ex.def.subLc || []), b = ch(o) ? 'all' : subsOf(o.home || g, o);
    if (a === 'all') return b === 'all' || b.length > 0; if (b === 'all') return a.length > 0; return a.some(t => b.includes(t)); });
  // t326 (Ground Seal): the data's "Cards in graveyards" (zone graveyard): a card in any graveyard
  eat(/^cards in graveyards$/gi, (g, o) => o.zone === 'graveyard');
  // t326 (Bioshift): "onto another target creature with the same controller": the other targets this spell or ability has chosen
  // (its stack entry's ctx.picked, as it is announced or resolves) are controlled by this one's controller (none chosen yet: any)
  eat(/,?\s*\bwith the same controller\b/g, (g, o, src) => {
    const T = g.table, its = [g.casting, T && T.resolving].concat(T ? T.stack : []).filter(x => x && src && x.obj === src && x.ctx && x.ctx.picked);
    const others = [...new Set(its.flatMap(x => [...x.ctx.picked.values()].flat()))].filter(x => x && x.def && x !== o);
    return others.every(x => (x.home || g) === (o.home || g));
  });
  eat(/,?\s*\boptional\b/g, null);                                          // "you may put…": the choice is the pilot's
  // "a spell that targets only Zada": the spell on the stack has exactly one target, and it is this permanent.
  eat(/\bthat targets only (a single creature you control|[a-z' ,-]+)$/, (g, o, src) => {
    const it = (g.casting && g.casting.obj === o && g.casting) || (g.table && g.table.stack.find(x => x.obj === o));
    if (!it || !it.ctx || !it.ctx.picked) return false;
    const all = [...it.ctx.picked.values()].flat();
    return all.length === 1 && (src && /single creature you control/.test(key) ? all[0].home === g && g.isCreature(all[0]) : all[0] === src);
  });                                                     // what is left of the cards just looked at          // who chooses, not what qualifies
  // (T201: the data may keep it without "with": Doran, Besieged by Time's "Each creature spell you cast with toughness greater than its power")
  // trip3 (The Kingpin of Crime): "creatures you control with toughness greater than their power"
  if (/(?:\bwith |^)toughness greater than (?:its|their) power\b/.test(key)) { preds.push((g, o) => { const ch = g.chars(o); return ch.toughness > ch.power; }); rest = rest.replace(/(?:\bwith |^)toughness greater than (?:its|their) power\b/, ' '); }
  if (/(?:\bwith |^)power greater than its toughness\b/.test(key)) { preds.push((g, o) => { const ch = g.chars(o); return ch.power > ch.toughness; }); rest = rest.replace(/(?:\bwith |^)power greater than its toughness\b/, ' '); }
  // T326: "artifacts without mana abilities" (Midnight Arsonist): none of its mana abilities, granted and inherited ones included
  // T326: "target land with an activated ability that isn't a mana ability" (Ravager Wurm): one of its own printed activated
  // abilities (def.activated holds no mana ability), not lost (blanked); or one another permanent grants it
  // (online b11, Tazri, Stalwart Survivor: the plural, "creature cards with activated abilities that aren't mana abilities")
  if (/\bwith (?:an activated ability that isn'?t a mana ability|activated abilities that aren'?t mana abilities)\b/.test(rest)) { preds.push((g, o) => { const h = o.home || g; if ((o.def.activated || []).length && !o.neutered && !(h.lostSince && h.lostSince(o, 0))) return true; try { return (h.grantedAbilities(o) || []).some(x => x && (x.kind === 'activated' || (x.a && x.a.kind === 'activated'))); } catch (_) { return false; } }); rest = rest.replace(/\bwith (?:an activated ability that isn'?t a mana ability|activated abilities that aren'?t mana abilities)\b/, ' '); }
  // e2 (Raggadragga, Goreguts Boss): "creature you control with a mana ability": one of its mana abilities, granted ones included
  if (/\bwith (?:a|one or more) mana abilit(?:y|ies)\b/.test(rest)) { preds.push((g, o) => !!(g.manaRecs ? g.manaRecs(o) : o.def.manaAbilities || []).length); rest = rest.replace(/\bwith (?:a|one or more) mana abilit(?:y|ies)\b/, ' '); }
  // T326 (Bohn, Beguiling Balladeer): "nonland card without foretell": no foretell of its own (printed, or its alternative cost)
  if (/\bwithout foretell\b/.test(rest)) { preds.push((g, o) => !(o.def.keywords && o.def.keywords.has('foretell')) && !(o.def.alternative || []).some(a => a && a.name === 'foretell')); rest = rest.replace(/\bwithout foretell\b/, ' '); }
  if (/\bwithout mana abilities\b/.test(rest)) { preds.push((g, o) => !(g.manaRecs ? g.manaRecs(o) : o.def.manaAbilities || []).length); rest = rest.replace(/\bwithout mana abilities\b/, ' '); }
  // T96: "without flying or islandwalk" (Stormtide Leviathan: none of them), and a keyword left alone ("Creature spells with
  // flying you cast cost {1} less", Warden of Evos Isle; "with" is a neutral word)
  const KW96 = '(?:flying|haste|defender|reach|trample|vigilance|deathtouch|lifelink|menace|first strike|double strike|hexproof|indestructible|islandwalk|swampwalk|forestwalk|mountainwalk|plainswalk)';
  // (T100: a list of three, "without first strike, double strike, or vigilance": Grand Master of Flowers)
  { const reNo = new RegExp('\\bwithout (' + KW96 + '(?:(?:,? (?:or|and)|,) ' + KW96 + ')+)\\b', 'g'); let mm;
    while ((mm = reNo.exec(rest))) { const ks = mm[1].split(/,? (?:or|and) |, /); preds.push((g, o, src, ref) => !ks.some(k => kwOf(g, o, k, ref))); }
    rest = rest.replace(reNo, ' '); }
  // T326 (Path of Mettle): "each creature that doesn't have first strike, double strike, vigilance, or haste": none of them
  { const reDh = new RegExp("\\bthat (?:doesn'?t|don'?t) have (" + KW96 + '(?:(?:,? (?:or|and)|,) ' + KW96 + ')*)\\b', 'g'); let mm;
    while ((mm = reDh.exec(rest))) { const ks = mm[1].split(/,? (?:or|and) |, /); preds.push((g, o, src, ref) => !ks.some(k => kwOf(g, o, k, ref))); }
    rest = rest.replace(reDh, ' '); }
  const kwNo = /\bwithout (flying|haste|defender|shadow)\b/g;   // (T326 Stronghold Overseer: shadow)
  while ((m = kwNo.exec(key))) { const k = m[1]; preds.push((g, o, src, ref) => !kwOf(g, o, k, ref)); }
  rest = rest.replace(kwNo, ' ');
  { const reKw = new RegExp('(?:^|\\s)(?:with )?(' + KW96 + ')(?=\\s|$)', 'g'); let mm;
    while ((mm = reKw.exec(rest))) { const k = mm[1]; preds.push((g, o, src, ref) => kwOf(g, o, k, ref)); }
    rest = rest.replace(reKw, ' '); }
  // "non-Vampire", "non-Human": not that subtype.
  const nonSub = [];
  rest = rest.replace(/\bnon-([a-z]+)\b/g, (m0, w) => { nonSub.push(w); return ' '; });
  if (nonSub.length) preds.push((g, o) => !nonSub.some(w => o.def.subLc.includes(w) || o.def.types.has(w)));
  // P34 (read/filter.js): qualifiers read after every older eat, so they only take words nothing above read.
  // A list of alternatives ("a land card or a card with {X} in its mana cost") would need each qualifier tied to its own
  // noun: such words stay unread here.
  // (T326: a list of bare card types, "creature or planeswalker with mana value 3 or less" (Tempted by the Oriq), is one noun:
  // the qualifier is every type's)
  const TL = /\b(creature|artifact|enchantment|planeswalker|land|battle)s?(?:,? (?:or|and\/or)|,) (?=(?:creature|artifact|enchantment|planeswalker|land|battle)s?\b)/g;
  if (!/\b(?:or|and\/or)\b|, an? /.test(key.replace(/\b(?:one|two|three|four|five|\d+) or (?:more|less|greater|fewer)\b/g, '').replace(TL, '$1 '))) {
  // T326 (Invasion of Ravnica): "that isn't exactly two colors" / "that's exactly two colors" (105.2): its colours now
  { const NC = { one: 1, two: 2, three: 3, four: 4, five: 5 }, cols = (g, o) => ((o.zone === 'battlefield' ? ((o.home || g).chars(o).colors || o.def.colors) : o.def.colors) || []).filter(c => 'WUBRG'.includes(c)).length;
    for (const [w, n] of Object.entries(NC)) {
      eat(new RegExp("\\b(?:that )?(?:isn'?t|is not) exactly " + w + ' colou?rs?\\b', 'g'), (g, o) => cols(g, o) !== n);
      eat(new RegExp("\\b(?:that'?s|that is) exactly " + w + ' colou?rs?\\b', 'g'), (g, o) => cols(g, o) === n);
    } }
  eat(/\bmonocolou?red\b/g, (g, o) => colsOf(g, o).length === 1);                                   // 105.2b: exactly one colour
  eat(/\bnon-?snow\b/g, (g, o) => !(o.def.supertypes && o.def.supertypes.has('snow')));
  eat(/\bsnow\b/g, (g, o) => !!(o.def.supertypes && o.def.supertypes.has('snow')));                            // 205.4a supertype
  { const cm = /\b(?:that'?s |that are |that is )?(one|two|three|four|five) or more colou?rs\b/.exec(rest);
    if (cm) { const n = WORD_NUM[cm[1]]; eat(/\b(?:that'?s |that are |that is )?(?:one|two|three|four|five) or more colou?rs\b/g, (g, o) => colsOf(g, o).length >= n); } }
  eat(/\bwith \{x\} in (?:its|their) mana costs?\b/g, (g, o) => /\{x\}/i.test(String((o.def.cost && o.def.cost.raw) || '')));   // 107.3
  // T310: "each creature that entered the battlefield under your control this turn" (Shaile, Dean of Radiance): entered this turn
  // under the seat that controls it now (Game#move obj.enteredBy; one that changed control since does not count)
  eat(/\b(?:that )?entered (?:the battlefield )?under your control this turn\b/g, (g, o) => enteredNow(g, o) && (o.enteredBy == null || o.enteredBy === g.seat));
  eat(/\b(?:that )?entered (?:the battlefield )?this turn\b/g, (g, o) => enteredNow(g, o));
  // "with lesser power than Gyrus" / "with greater power than Shadowfax": against the source's power now
  { const pm = /\bwith (lesser|greater) power than (?:this creature|~|[a-z][a-z' ,-]*)$/.exec(rest);
    if (pm) { const less = pm[1] === 'lesser'; eat(/\bwith (?:lesser|greater) power than (?:this creature|~|[a-z][a-z' ,-]*)$/g, (g, o, src) => { if (!src || src.zone !== 'battlefield') return false; const a = (o.home || g).chars(o).power, b = (src.home || g).chars(src).power; return less ? a < b : a > b; }); } }
  // "with mana value 3 or less", "power 2 or greater", "toughness 4 or less" (not a total over several cards)
  { const re = /(?<!total )\b(?:with |that has |has )?(?:a )?(mana value|power|toughness) (\d+) or (less|greater)\b/g; let qm;
    const found = []; while ((qm = re.exec(rest))) found.push([qm[1], +qm[2], qm[3]]);
    for (const [w, n, dir] of found) preds.push((g, o) => { const v = w === 'mana value' ? o.def.mv : ((o.home || g).chars ? (o.home || g).chars(o)[w] : o.def[w]); return dir === 'less' ? v <= n : v >= n; });
    if (found.length) rest = rest.replace(re, ' '); }
  }
  rest = rest.replace(NEUTRAL, ' ').replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim();
  // What is left may be creature / land subtypes ("Forest card", "Halfling or Treefolk"): matched as
  // "any of these" when every word is a subtype this game knows; otherwise the filter is unreadable.
  const words = rest ? rest.split(' ').map(w => w.replace(/'s$/, '')).filter(Boolean) : [];   // ("that's": nothing left of it)
  const out = { preds, unknown: false, words };
  textCache.set(key, out);
  return out;
}

/**
 * Does `o` have keyword `k`? On the battlefield: as it is now. The event's own object (`ref`) once it has left the
 * battlefield: as it last existed there (603.10, Game#hadKw), until it moves again. Any other card: its own characteristics.
 */
/**
 * The defending player (a Game) an ability of `src` means (508.5, 508.5a): the player the attacking creature it refers to was
 * attacking as it was declared an attacker this turn (`o.defending`, set by Game#combatPhase; kept after the creature leaves
 * combat or the battlefield) — the source itself, the creature an Equipment or Aura of it is attached to, or the event's
 * creature ("whenever a creature you control attacks alone, … defending player"). Otherwise the only player being
 * attacked this combat; 'many' when there are several (its controller would choose one); null outside combat.
 */
function defendingGame(g, src, ref) {
  const T = g.table;
  if (!T) return null;
  const now = T.turnId();
  const rec = o => (o && o.defending && o.defending.turn === now ? o.defending.game : null);
  const att = src && src.def && (src.def.isEquipment || src.def.isAura) ? (src.attachedTo || (src.lastHostKey === g.turnKey ? src.lastHost : null)) : src;
  const a = rec(att) || rec(ref);
  if (a) return a;
  const ag = T.active, c = ag && ag.combat;
  if (!c) return null;
  const games = new Set((c.declared || c.attackers || []).map(x => rec(x)).filter(Boolean));
  return games.size === 1 ? [...games][0] : games.size ? 'many' : null;
}
/** T326 (Jasmine Boreal of the Seven, 113.1): the permanent has an ability now: a printed one its current characteristics keep
 * (an object that lost all its abilities has a plain def, layers.js defFor; an Aura's blank, o.neutered), a keyword it has, or
 * one granted to it. */
function hasAbilities(g, o) {
  if (!o || !o.def || o.neutered) return false;
  const d = o.def;
  if ((d.abilities || []).some(Boolean) || (d.keywords && d.keywords.size)) return true;
  const h = o.home || g; if (o.zone === 'battlefield' && h.chars && h.chars(o).keywords.size) return true;
  return (o.gained || []).length > 0;
}
function kwOf(g, o, k, ref) {
  const h = o.home && o.home.chars ? o.home : g;
  if (o.zone !== 'battlefield' && o === ref) return h.hadKw(o, k);
  return h.hasKw(o, k);
}
const cmp = (v, c) => c.op === '<=' ? v <= c.n : c.op === '>=' ? v >= c.n : c.op === '<' ? v < c.n : c.op === '>' ? v > c.n : v === c.n;

/**
 * Does `obj` satisfy ObjectFilter `f`? `src` is the card bearing the ability, `ref` the
 * event object ("it"). opts.basePT uses printed P/T (to avoid recursion from statics).
 */
/**
 * Flip for an ability: one flip (or "flip until you lose a flip", stopping at two wins) per resolution; Krark's Thumb
 * makes a win 3 in 4. The result is kept on ctx.coin for the ability's "if you win / lose the flip" clauses.
 */
/** A d20 result table's one roll for the ability (ctx.d20), changed by its "and add …" (RB.d20Mod). (T326: shared with 'd20_row') */
function d20Roll(g, ctx, d20Text) {
  // T202: "roll a d20 for each player being attacked and ignore all but the highest roll" (Iron Mastiff, 706.2): one roll per
  // player being attacked this combat (as filter 'atk_opps' counts them), the highest kept; each roll is a die roll (706.2b)
  const per = /\broll a d20 for each player being attacked and ignore all but the highest roll\b/i.test(ctx.abilityText || (ctx.src && ctx.src.def.text) || '');
  const k = per ? Math.max(1, new Set(((g.combat && g.combat.attackers) || []).filter(o => o.zone === 'battlefield' && o.defending && o.defending.game).map(o => o.defending.game)).size) : 1;
  const rolls = []; for (let i = 0; i < k; i++) rolls.push(1 + Math.floor(g.rng() * 20));
  ctx.d20 = Math.max(...rolls); g.note('    rolled ' + (k > 1 ? rolls.join(', ') + ': kept ' + ctx.d20 : ctx.d20));
  if (g.emit) { const tk = g.table ? g.table.turnId() : g.turnKey; if (!g.diceTurn || g.diceTurn.key !== tk) g.diceTurn = { key: tk, n: 0 };   // (T326: evt.nth, Resolute Veggiesaur)
    for (const r of rolls) g.emit('die_roll', { amount: r, sides: 20, controller: 'you', batch: { rolls: [r], sum: r, sides: 20 }, nth: ++g.diceTurn.n }); }
  // T326 (Diviner's Portent): "Roll a d20 and add the number of cards in your hand." with no roll effect of its own: the
  // result is the roll changed (706.2), the amount counted as it resolves (read/branch.js d20Mod leaves any other unread)
  const mo = RB.d20Mod(d20Text);
  if (mo && (mo.what === 'hand' || mo.what === 'max_power')) { const n = mo.what === 'hand' ? g.you.hand.length : mo.what === 'max_power' ? Math.max(0, ...g.bf.filter(o => g.isCreature(o)).map(o => g.chars(o).power)) : 0;
    ctx.d20 += mo.sign * n; g.note(`    result ${ctx.d20} (${mo.sign > 0 ? '+' : '-'}${n})`); } 
  // T326 (Danse Macabre, Revivify): the toughness of the creature you sacrificed this way; creature cards put into your graveyard
  // from the battlefield this turn
  // trip3 (Song of Inspiration): "Roll a d20 and add the total mana value of those cards": the cards the ability targeted (ctx.picked)
  { const mo3 = RB.d20Mod(d20Text);
    if (mo3 && mo3.what === 'aimed_mv') { const n = [...new Set([...((ctx.picked && ctx.picked.values()) || [])].flat().filter(o => o && o.def))].reduce((k, o) => k + (o.def.mv || 0), 0);
      ctx.d20 += mo3.sign * n; g.note(`    result ${ctx.d20} (${mo3.sign > 0 ? '+' : '-'}${n})`); } }
  const mo2 = RB.d20Mod(d20Text);
  if (mo2 && (mo2.what === 'sac_tough' || mo2.what === 'gy_bf_turn')) {
    const n = mo2.what === 'gy_bf_turn' ? g.you.graveyard.filter(o => o.def.isCreature && o.gyFromBf === g.dmgKey()).length
      : (() => { const o = [].concat(ctx.sacrificedAll || []).find(x => x && x.def && ((x.lki && x.lki.g) || x.home || g) === g); return o ? Math.max(0, o.lastToughness != null ? o.lastToughness : (o.def.baseToughness || 0)) : 0; })();
    ctx.d20 += mo2.sign * n; g.note(`    result ${ctx.d20} (${mo2.sign > 0 ? '+' : '-'}${n})`);
  }
}
function flipCoins(g, ctx, src, opts) {
  const noCall = !!(opts && opts.noCall);   // T326 (Molten Sentry): an uncalled flip, heads ("won") or tails ("lost"): nobody wins or loses it (705.2)
  const p = !noCall && g.bf.some(o => !o.neutered && o.def.coinThumb) ? 0.75 : 0.5;   // Krark's Thumb (read/flip_coin.js 'thumb')
  // "until you lose a flip": the reader's form when an op flips (opts.until); a bare condition's own words otherwise
  const until = opts ? !!opts.until : /flip a coin until you lose a flip/i.test(ctx.abilityText || (src && src.def.text) || '');
  let w = 0, lost = false;
  const max = opts && opts.max != null ? Math.min(60, opts.max) : 60;   // e2 (Squee's Revenge): "that many times or until you lose a flip"
  // e2 (Edgar, King of Figaro, read/flip_coin.js first_heads): this player's first flip this turn comes up heads and is won
  const tk = g.table ? g.table.turnId() : g.turnKey;
  let heads = g.coinFirstTurn !== tk && g.bf.some(o => !o.neutered && !o.phasedOut && o.def.coinFirstHeads);
  if (max > 0) g.coinFirstTurn = tk;
  if (max > 0) do { if (heads || g.rng() < p) { w++; heads = false; } else { lost = true; break; } } while (until && w < max);   // "until you lose a flip": every win counts (705)
  ctx.coin = { w, lost };
  if (noCall) { g.note(`    coin flip: ${lost ? 'tails' : 'heads'}`); return ctx.coin; }
  if (g.emit) { for (let i = 0; i < w; i++) g.emit('coin_flip', { won: true, controller: 'you' }); if (lost) g.emit('coin_flip', { won: false, controller: 'you' }); }   // P31i: "whenever you / a player win(s) a coin flip" (each flip)
  g.note(`    coin flip: ${lost ? (w ? w + ' won, then lost' : 'lost') : 'won' + (w > 1 ? ' ' + w : '')}`);
  return ctx.coin;
}
let _lay = null; const LAYERS = () => _lay || (_lay = require('./layers'));
const CARD_TYPE_WORDS = new Set(['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle', 'kindred', 'tribal', 'legendary', 'basic', 'snow', 'historic']);
function matches(g, f, obj, src, ref, opts) {
  LAYERS().fresh(g);
  if (f && f.pred && !f.pred(g, obj, src)) return false;          // a test a reader built (read/destroy.js mvMax)
  if (f && f.thatCtl && !require('./read/filter').thatPred(g, obj, f)) return false;   // RF3 "that player controls" (read/filter.js thatBound)
  // a spell cast for less "if it targets a tapped creature" (Game#spellCost targetIf): only such a creature, while it is a spell
  if (src && src.targetIf && src.targetIf.card && src.zone === 'stack' && obj && obj.zone === 'graveyard' && !src.targetIf.fits(obj)) return false;   // T326 (Revoke Demise): cast for less, only such a card
  if (src && src.targetIf && !src.targetIf.some && src.zone === 'stack' && obj && obj.zone === 'battlefield' && (src.targetIf.perm || (obj.home || g).isCreature(obj)) && !src.targetIf.fits(obj)) return false;   // (perm: a cost by target, any permanent)
  if (src && src.abTargetAvoid && obj && obj.zone === 'battlefield' && src.abTargetAvoid(obj)) return false;
  if (src && src.abTargetOnly && obj && obj.zone === 'battlefield' && !src.abTargetOnly(obj)) return false;   // T326 (Professor Hojo): the cut taken, only these   // T188: an ability's target tax not paid (Game#activate, Kopala)
  if (!f) return true;
  // Bargain's sacrifice (702.166a): an artifact, an enchantment or a token of yours on the battlefield.
  if (f.bargain) return obj.zone === 'battlefield' && g.bf.includes(obj) && (!!obj.isToken || obj.def.types.has('artifact') || obj.def.types.has('enchantment'));
  if (f.or_self && obj === src) return true;
  // "Those creatures" / "them": exactly the objects an earlier effect of this ability acted on (effects.js thoseOp).
  if (f.among && (!f.among.includes(obj) || (f.amongAt && (obj.bfEntries || 0) !== f.amongAt.get(obj)))) return false;
  // A bare "this card" filter matches nothing else.
  if (f.or_self && !f.types && !f.sub && !f.text && !f.named && f.token == null && !f.colors && !f.mv_cmp && !f.power_cmp && !f.toughness_cmp) return false;
  // Opponents have no board; the only things of theirs that exist are the stand-ins for what they cast.
  { const foreign = g.isForeign ? g.isForeign(obj) : !!obj.oppOwned; if (f.controller === 'opp' ? !foreign : (foreign && f.controller === 'you')) return false; }
  if (f.other && obj === src) return false;
  if (f.otherHost && src && src.attachedTo && obj === src.attachedTo) return false;   // ea806f: "other than enchanted creature" (cards.js otherHost)
  const d = obj.def;
  const types = (f.types || []).map(lc).filter(t => t !== 'spell' && t !== 'card');
  // T326 (Nahiri, the Unforgiving: "creature or Equipment card" arrives as types ['creature'] + sub ['Equipment']): a subtype the words
  // join to a card type with "or" is the other half of the type gate, as RF3's Vehicle below
  const orSubs = types.length && f.sub && f.sub.length && f.text ? f.sub.map(lc).filter(x => x !== 'vehicle' && new RegExp('\\b(?:creature|artifact|enchantment|land|planeswalker)s? or ' + x.replace(/[^a-z]/g, '') + 's?\\b', 'i').test(String(f.text))) : [];
  // T326 (The Tale of Tamiyo: "instant, sorcery, and/or Tamiyo planeswalker cards" arrives as types [instant, sorcery,
  // planeswalker] + sub ['Tamiyo']): a subtype written before the last card type of an "or" list is that type's only
  const lastSub = f.rdLastSub || (types.length > 1 && f.sub && f.sub.length === 1 && f.text ? (m => m && types.includes(m[2]) && lc(m[1]) === lc(f.sub[0]) ? { sub: lc(f.sub[0]), type: m[2] } : null)(/\b(?:and\/or|or) ([a-z][a-z'-]*) (creature|artifact|enchantment|planeswalker|land|instant|sorcery)s? cards?\b/i.exec(String(f.text))) : null);
  if (types.length) {
    let ok = false;
    if (f.typesAll && !types.every(t => (t === 'creature' ? (obj.zone === 'battlefield' ? g.isCreature(obj) : d.isCreature || !!offBfCreature(d)) : d.types.has(t)))) return false;
    for (const t of types) {
      if (lastSub && t === lastSub.type) ok = ok || (d.types.has(t) && (d.subLc || []).includes(lastSub.sub));
      else if (t === 'permanent') ok = ok || d.isPermanent;
      else if (t === 'token') ok = ok || !!obj.isToken;
      else if (t.startsWith('non')) { if (d.types.has(t.replace(/^non-?/, ''))) return false; ok = true; }
      else if (t === 'creature') ok = ok || (obj.zone === 'battlefield' ? g.isCreature(obj) : d.isCreature || !!offBfCreature(d));
      else if (t === 'land') ok = ok || d.isLand || (obj.zone === 'battlefield' && !!g.isLandObj && g.isLandObj(obj));
      // T220: the data files a subtype as a card type ("for each Aura and Equipment attached to it", "Whenever a Vehicle you control
      // attacks": types ['Equipment'] / ['vehicle']): a word no card type has and a subtype is, is that subtype
      else if (!CARD_TYPE_WORDS.has(t) && require('./read/filter').isSub(t)) ok = ok || (obj.zone === 'battlefield' ? hasSub(g, obj, t) || hasSub(g, obj, t[0].toUpperCase() + t.slice(1)) : (d.subLc || []).includes(t) || !!(d.changeling && d.isCreature));
      else ok = ok || d.types.has(t) || offBfTypes(g, obj).includes(t);
    }
    // RF3: "a creature or Vehicle" (Gastal Blockbuster, Gas Guzzler): the data files the type as creature only; a Vehicle
    // that is not a creature right now fits the words too
    if (!ok && /\bor vehicles?\b/i.test(String(f.text || '')) && (d.subLc || []).includes('vehicle')) ok = true;
    if (!ok && orSubs.some(x => (d.subLc || []).includes(x))) ok = true;
    if (!ok) return false;
  }
  if (f.sub && f.sub.length && !lastSub) {
    // Supertypes sometimes arrive in the subtype list ("basic land" as sub: ["Basic"]): each one is required,
    // and the real subtypes are any-of.
    // A keyword there ("a creature with flying" as sub: ["Flying"], Soulcatcher) is a keyword it must have.
    // T291: "target creature or Vehicle you control" (Tales of Master Seshiro) arrives as types ['creature'] + sub ['Vehicle']: the
    // Vehicle is the other half of the type gate above (RF3), not a subtype every creature must have
    const orVeh = types.length && /\b(?:creature|artifact)s?(?:, planeswalkers?,)? or vehicles?\b/i.test(String(f.text || ''));   // (e2 Quag Feast: "creature, planeswalker, or Vehicle")
    const all = f.sub.map(lc), sup = all.filter(s => SUPERTYPES.has(s)), kws = all.filter(s => KW_SUB.has(s)), want = all.filter(s => !SUPERTYPES.has(s) && !KW_SUB.has(s) && !(orVeh && s === 'vehicle') && !orSubs.includes(s));
    if (sup.some(s => !(d.supertypes && d.supertypes.has(s)))) return false;
    if (kws.some(k => !kwOf(g, obj, k, ref))) return false;
    if (want.length && !want.some(s => (d.subLc.includes(s) && !(obj.subSwap && obj.subSwap.from === s)) || d.types.has(s) || (s === 'coward' && obj.coward)) && !(extraSubs(g, obj).some(s => want.includes(s)))) return false;
  }
  if (f.rdCombat) {   // P31j (D13): "attacking" / "blocking" held as tapped: true (read/filter.js combatOf)
    const blk = !!obj.blocking && !!g.table && !!g.table.active && obj.blocking === g.table.active.turnKey && !!g.table.active.combat;
    if (f.rdCombat === 'attacking' ? !obj.attacking : f.rdCombat === 'blocking' ? !blk : !(obj.attacking || blk)) return false;
  } else if (f.tapped != null && !!obj.tapped !== !!f.tapped) return false;
  if (f.token != null && !!obj.isToken !== !!f.token) return false;
  if (f.named && lc(f.named) !== lc(d.name) && !(d.allNames && creatureCardName(g, f.named))) return false;   // (t326 Spy Kit: all names of nonlegendary creature cards)
  if (f.colors && f.colors.length) {
    const cols = colsOf(g, obj);
    if (!f.colors.some(c => (c === 'C' ? cols.length === 0 : cols.includes(c)))) return false;
  }
  // c5c34c (Kodama of the Center Tree's soulshift X): X is the number of Spirits the source's controller controls now
  const mvc = f.mv_cmp && f.mv_cmp.spirits ? Object.assign({}, f.mv_cmp, { n: ((src && src.home) || g).bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && ((src && src.home) || g).isCreature(o) && hasSub((src && src.home) || g, o, 'spirit')).length }) : f.mv_cmp;
  if (mvc && !cmp(d.mv + (obj.zone === 'stack' ? obj.castX || 0 : 0), mvc)) return false;
  if (f.power_cmp || f.toughness_cmp) {
    if (!d.isCreature) return false;
    // T308: "with base power and toughness 2/2" (Duskana): its base size (208.1, layer 7b), not the size counters and pumps give it
    const ch = opts && opts.basePT ? { power: (d.basePower || 0) + ((obj.counters && obj.counters['+1/+1']) || 0), toughness: (d.baseToughness || 0) + ((obj.counters && obj.counters['+1/+1']) || 0) } : f.text && /\bbase power and toughness\b/i.test(f.text) ? baseSize(g, obj) : g.chars(obj);
    if (f.power_cmp && !cmp(ch.power, f.power_cmp)) return false;
    if (f.toughness_cmp && !cmp(ch.toughness, f.toughness_cmp)) return false;
  }
  if (f.text) {
    // The card's own name as the whole filter ("Korvold"): this permanent.
    if (src && (lc(f.text) === lc(src.def.name) || lc(f.text) === lc(src.def.name).split(',')[0])) return obj === src;
    // T287: a quality word the source's own reminder defines ("Equip worthy" — "(A creature is worthy if it's …)")
    if (src && /^[a-z]+$/.test(lc(f.text).trim())) { const K = require('./read/keyword'), dq = K.definedQuality(src.def, lc(f.text).trim()); if (dq) return K.definedFits(g, dq, obj); }
    const t = f.rdq || interpretText(f.textHead || f.text);   // P34: read once at load (read/filter.js parse; T344: textHead, the words before a resolution "if" ifTail split off)
    if (t.words.length) {
      const subs = t.words.map(w => subWord(g, w));
      if (subs.some(x => !x)) { if (src) g.skip(src.def.frontName || src.def.name, 'filter: ' + f.text); return false; }   // with no source the card being tested would get the blame
      if (!subs.some(w => d.subLc.includes(w))) return false;
    }
    for (const p of t.preds) if (!p(g, obj, src, ref)) return false;
  }
  return true;
}

// A word → the subtype it names in this game ('forests' → 'forest'), or null.
const ALL_SUBS = new Set(require('./subtypes.json'));
function subWord(g, w) {
  const k = g.knownSubs;
  if (!k) return null;
  const has = x => k.has(x) || ALL_SUBS.has(x);          // a subtype no card in this deck has still names something (a token, another player's card)
  if (has(w)) return w;
  const s = w.replace(/s$/, '');
  if (has(s)) return s;
  const v = w.replace(/ves$/, 'f');
  if (has(v)) return v;
  const y = w.replace(/ies$/, 'y');   // T267: "allies" (Ally: Vastwood Animist)
  if (y !== w && has(y)) return y;
  const o = w.replace(/oes$/, 'o');   // T326: "Heroes" (Hero: Cid, Timeless Artificer)
  if (o !== w && has(o)) return o;
  const es = w.replace(/(s|sh|ch|x)es$/, '$1');   // e3e415: "Nautiluses" (Nautilus: Homer, the Hermit)
  return es !== w && has(es) ? es : null;
}

// "six or more lands", "a creature with power 4 or greater", "an Urza's Mine and an Urza's Tower",
// "a Swamp or a Mountain" → true/false, or null when a word in it is not understood.
const CARD_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'token']);
const COLOUR_OF = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
/** c5c34c: an object as it is now: one another player took control of is a new object (Game#takeControl n.stolen.card), found by its old one. */
function liveOf(g, o) { if (!o || o.zone !== 'limbo') return o; for (const h of g.table ? g.table.games : [g]) { const n = h.bf.find(x => x.stolen && x.stolen.card === o); if (n) return n; } return o; }
/** c5c34c: the objects an ability's targets picked (ctx.picked: effect → object(s)), in order. */
function pickedObjs(ctx) { const out = []; if (ctx && ctx.picked) for (const v of ctx.picked.values()) for (const x of [].concat(v || [])) if (x && x.def && !out.includes(x)) out.push(x); return out; }
// c5c34c (Escaped Shapeshifter): the colors an object has protection from, printed or granted (table.js protTexts' lines)
function protColors(g, o) {
  const out = new Set(); let texts = []; try { texts = require('./table').protTexts(g, o) || []; } catch (_) { return []; }
  for (const t of texts) { const re = /protection from ([^.\n(]+)/ig; let m;
    while ((m = re.exec(t))) for (const q of m[1].toLowerCase().split(/,?\s*(?:and\s+)?from\s+/)) { const w = q.trim(); if (/^(?:white|blue|black|red|green)$/.test(w)) out.add(w); } }
  return [...out];
}
function controlClause(g, clause, src, not) {
  // t326 (Escaped Shapeshifter): "a creature with flying not named Escaped Shapeshifter": the rest of the clause, among permanents of other names
  { const nn = /^(.+?) not named ([a-z0-9' ,-]+)$/.exec(String(clause || '').trim().replace(/\.$/, ''));
    if (nn && !/\bnamed\b/.test(nn[1]) && !not) { const name = nn[2].trim(); return controlClause(g, nn[1], src, o => lc(o.def.name) === name || lc(o.def.name).split(',')[0] === name); } }
  // trip3 (Faerie Miscreant): "if you control another creature named Faerie Miscreant": a creature of yours of that name, not the source
  { const an = /^another (creature|permanent|artifact) named (.+)$/.exec(String(clause || '').trim().replace(/\.$/, ''));
    if (an) return g.bf.some(o => o !== src && o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && (an[1] === 'creature' ? g.isCreature(o) : an[1] === 'permanent' || o.def.types.has(an[1])) && o.def.name.toLowerCase() === an[2].toLowerCase()); }
  // T326 (Crown of Empires): "artifacts named Scepter of Empires and Throne of Empires": one of each name
  { const nm = /^(?:artifacts|permanents|creatures) named (.+?) and (.+?)$/.exec(String(clause || '').trim().replace(/\.$/, ''));
    if (nm) return [nm[1], nm[2]].every(n => g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && o.def.name.toLowerCase() === n.toLowerCase())); }
  // c5c34c (Glitch Interpreter): "if you control no face-down permanents"
  if (/^no face-down permanents$/.test(String(clause || '').trim())) return !g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && o.faceDown && (o.home || g) === g);
  // c5c34c (Ascendant Packleader): "a permanent with mana value 4 or greater"; (Phoenix Fleet Airship) "eight or more permanents named X"
  { const cl = String(clause || '').trim().replace(/\.$/, '');
    const mv = /^an? (permanent|creature|artifact|enchantment) with mana value (\d+) or (greater|less)$/.exec(cl);
    if (mv) { const n = +mv[2], k = mv[1]; return g.bf.some(o => !o.phasedOut && (k === 'permanent' || (k === 'creature' ? g.isCreature(o) : o.def.types.has(k))) && (mv[3] === 'greater' ? (o.def.mv || 0) >= n : (o.def.mv || 0) <= n)); }
    const nm = /^(\w+) or more (?:permanents|creatures) named (.+)$/.exec(cl);
    if (nm && num(nm[1]) != null) { const n = num(nm[1]); return g.bf.filter(o => !o.phasedOut && lc(o.def.name) === nm[2]).length >= n; } }
  // c5c34c (Padeem, Consul of Innovation): "if you control the artifact with the greatest mana value or tied for the greatest mana value"
  // (Abzan Beastmaster: "the creature with the greatest toughness or tied for the greatest toughness": its toughness now)
  if (/^the (artifact|creature|permanent) with the greatest (mana value|power|toughness)(?: or tied for the greatest \2)?$/.test(String(clause || '').trim().replace(/\.$/, ''))) {
    const mm = /^the (\w+) with the greatest (mana value|power|toughness)/.exec(String(clause).trim()), kind = mm[1], stat = mm[2], fits = (h, o) => kind === 'permanent' || (kind === 'creature' ? h.isCreature(o) : o.def.types.has(kind));
    const val = x => stat === 'mana value' ? (x.o.def.mv || 0) : (x.h.isCreature(x.o) ? x.h.chars(x.o)[stat] : -Infinity);
    const all = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && fits(h, o)).map(o => ({ o, h })));
    if (!all.length) return false; const mx = Math.max(...all.map(val)); return all.some(x => val(x) === mx && (x.o.home || x.h) === g); }
  // c5c34c (Might Makes Right): "if you control each creature on the battlefield with the greatest power": every creature with the
  // greatest power is yours (none on the battlefield: none to control)
  if (/^each creature on the battlefield with the greatest power$/.test(String(clause || '').trim().replace(/\.$/, ''))) {
    const all = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o)).map(o => ({ o, h, p: h.chars(o).power })));
    if (!all.length) return false; const mx = Math.max(...all.map(x => x.p)); return all.filter(x => x.p === mx).every(x => (x.o.home || x.h) === g); }
  // c5c34c (Timely Reinforcements): "if you control fewer creatures than an opponent": some living opponent controls more
  { const fw = /^fewer (creatures|lands) than an opponent$/.exec(String(clause || '').trim().replace(/\.$/, ''));
    if (fw) { const n = h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || h) === h && (fw[1] === 'lands' ? o.def.isLand : h.isCreature(o))).length, mine = n(g);
      return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).some(h => n(h) > mine); } }
  // c5c34c (Jiang Yanggu: "if you don't control a creature named Mowu"): one name, no comma or "and" in it
  { const nm = /^an? (creature|permanent|artifact) named ([a-z0-9' -]+)$/.exec(String(clause || '').trim().toLowerCase().replace(/\.$/, ''));
    if (nm && !/\b(?:and|or)\b/.test(nm[2])) return g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && o.def.name.toLowerCase() === nm[2].trim() && (nm[1] === 'permanent' || (nm[1] === 'creature' ? g.isCreature(o) : o.def.types.has(nm[1])))); }
  // c5c34c (Baird, Argivian Recruiter): "if you control a creature with power greater than its base power"
  if (/^a creature with power greater than its base power$/.test(String(clause || '').trim())) return g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && g.isCreature(o) && o.def.basePower != null && g.chars(o).power > o.def.basePower);
  const parts = clause.split(/\s+and\s+(?=an? |\d|one |two |three |four |five |six |seven |eight |nine |ten |at least |no )/);
  for (const part of parts) {
    let t = part.trim().replace(/\.$/, '');
    let op = '>=', n = 1;
    let m = /^(?:at least )?(\w+) or more /.exec(t) || /^at least (\w+) /.exec(t);
    if (m && num(m[1]) != null) { n = num(m[1]); t = t.slice(m[0].length); }
    else if ((m = /^(\w+) or fewer /.exec(t)) && num(m[1]) != null) { op = '<='; n = num(m[1]); t = t.slice(m[0].length); }
    else if ((m = /^exactly (\w+) /.exec(t)) && num(m[1]) != null) { op = '='; n = num(m[1]); t = t.slice(m[0].length); }
    else if ((m = /^no /.exec(t))) { op = '='; n = 0; t = t.slice(m[0].length); }
    else if ((m = /^(an?|another) /.exec(t))) { t = (m[1] === 'another' ? 'other ' : '') + t.slice(m[0].length); }
    // (P9c) "creatures named Mine Worker and Power Plant Worker" (Tower Worker): one of each name
    if ((m = /^creatures named (.+) and (.+)$/.exec(t))) { if (![m[1], m[2]].every(nm => g.bf.some(o => g.isCreature(o) && lc(o.def.name) === nm.trim()))) return false; continue; }
    // T326: "Equipment named Helm of Kaldra, Sword of Kaldra, and Shield of Kaldra" (Helm of Kaldra): one of each name, of that kind
    if ((m = /^(equipment|artifacts?|creatures?|permanents?|lands?|enchantments?) named ((?:[a-z' -]+, )+and [a-z' -]+)$/.exec(t))) {
      const kind = m[1].replace(/s$/, ''), names = m[2].split(/, (?:and )?/).map(x => x.trim()).filter(Boolean);
      const fits = o => (kind === 'equipment' ? !!o.def.isEquipment : kind === 'permanent' ? true : kind === 'creature' ? g.isCreature(o) : o.def.types.has(kind));
      if (!names.every(nm => g.bf.some(o => fits(o) && lc(o.def.name) === nm && (o.home || g) === g))) return false; continue; }
    // e2 (Galactus: "unless you control a creature named Silver Surfer, Galactus's Herald"): one name, its comma part of it
    if ((m = /^(creature|permanent|artifact|enchantment|land|planeswalker) named ([a-z0-9' -]+, [a-z0-9' -]+)$/.exec(t)) && !/\b(?:and|or)\b/.test(m[2])) {
      const kind = m[1], name = m[2].trim();
      const k = g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && (o.home || g) === g && lc(o.def.name) === name && (kind === 'permanent' || (kind === 'creature' ? g.isCreature(o) : o.def.types.has(kind)))).length;
      if (!cmp(k, { op, n })) return false; continue; }
    let other = false, distinct = false, pw = null, kw = null;
    if (/^other /.test(t)) { other = true; t = t.slice(6); }
    // T99: "a blue permanent other than Ral" (Ral, Leyline Prodigy): other than the source, named by its (short) name, ~ or "this <type>"
    if ((m = / other than (~|this [a-z]+|[a-z][a-z' -]*)$/.exec(t)) && src && src.def) {
      const nm = lc(String(src.def.name || '').split(' // ')[0]), w = m[1].trim();
      if (w === '~' || /^this /.test(w) || w === nm || w === nm.split(',')[0].trim()) { other = true; t = t.slice(0, m.index); } }
    if ((m = / with different names$/.exec(t))) { distinct = true; t = t.slice(0, m.index); }
    else if ((m = / with different powers$/.exec(t))) { distinct = 'power'; t = t.slice(0, m.index); }   // P53 coven: creatures whose powers differ
    if ((m = / with (power|toughness) (\d+) or (greater|less)$/.exec(t))) { pw = { op: m[3] === 'greater' ? '>=' : '<=', n: +m[2], stat: m[1] }; t = t.slice(0, m.index); }
    if (t === 'your commander') { if (!cmp(controlsCommander(g) ? 1 : 0, { op, n })) return false; continue; }   // P33b (T'Chaka)
    let ctr = false;
    let notOwn = false;
    if ((m = / (?:that )?you don'?t own$/.exec(t))) { notOwn = true; t = t.slice(0, m.index); }   // T20: "three or more permanents you don't own" (Arvinox)
    let susp = false;
    if ((m = /^suspected /.exec(t))) { susp = true; t = t.slice(m[0].length); }   // e2 (Case of the Stashed Skeleton: "no suspected Skeletons", 701.60)
    let atk = false;
    if ((m = / that attacked this turn$/.exec(t))) { atk = true; t = t.slice(0, m.index); }   // Warrior's Resolve
    if ((m = / with an? counter on it$/.exec(t))) { ctr = true; t = t.slice(0, m.index); }   // P33g: "a creature with a counter on it" (Celestial Regulator)
    // T46: "a creature with a +1/+1 counter on it" (Starport Security), "a permanent with an oil counter on it" (Oil-Gorger
    // Troll), "a creature with three or more level counters on it" (Champion's Drake): counters of that kind
    else if ((m = / with (an?|\w+ or more) ([a-z+\/0-9-]+) counters? on it$/.exec(t)) && (/^an?$/.test(m[1]) || num(m[1].split(' ')[0]) != null)) { ctr = { kind: m[2], n: /^an?$/.test(m[1]) ? 1 : num(m[1].split(' ')[0]) }; t = t.slice(0, m.index); }
    if ((m = / with (flying|haste|trample|deathtouch|lifelink|defender|vigilance|menace|reach|decayed|first strike|double strike)$/.exec(t))) { kw = m[1]; t = t.slice(0, m.index); }
    // mix13 (Combadge's granted "while you control another creature with a Communicator attached to it"): an Aura / Equipment of
    // that kind (or subtype) attached to it, anyone's
    let attK = null; if ((m = / with an? ([a-z]+) attached to it$/.exec(t))) { attK = m[1]; t = t.slice(0, m.index); }
    // c5c34c (Escaped Shapeshifter): "a creature with protection from a color": one with protection from white, blue, black, red or green
    let protCol = false; if ((m = / with protection from a colou?r$/.exec(t))) { protCol = true; t = t.slice(0, m.index); }
    // "no nonartifact, nonwhite creatures" (Angelic Voices): a run of non- words describes one kind, not alternatives
    t = t.replace(/^(?:non-?[a-z]+, )+(?=non-?[a-z]+ )/, s => s.replace(/, /g, ' '));
    // Alternatives: "a Swamp or a Mountain", "a Demon or Devil".
    const alts = t.split(/\s+(?:and\/)?or\s+(?:an? )?|,\s*(?:(?:and\/)?or\s+)?(?:an? )?/).map(w => w.trim()).filter(Boolean);
    // mix13 (The Indomitable: "three or more tapped Pirates and/or Vehicles"): an adjective before the first kind is the others' too
    { const ADJ = /^(?:basic|nonbasic|legendary|snow|nontoken|attacking|untapped|tapped|modified|enchanted|equipped|colorless|multicolored|monocolored|white|blue|black|red|green)$/;
      const head = alts.length > 1 ? alts[0].split(/\s+/) : [];
      if (head.length > 1 && head.slice(0, -1).every(w => ADJ.test(w)) && alts.slice(1).every(a => !/\s/.test(a) && !ADJ.test(a))) for (let i = 1; i < alts.length; i++) alts[i] = head.slice(0, -1).join(' ') + ' ' + alts[i]; }
    const tests = [];
    for (const a of alts) {
      const words = a.split(/\s+/);
      const preds = [];
      let ok = true;
      for (let i = 0; i < words.length && ok; i++) {
        const w = words[i], sing = w.replace(/s$/, '');
        if (w === 'basic') preds.push(o => o.def.supertypes.has('basic'));
        else if (w === 'nonbasic') preds.push(o => !o.def.supertypes.has('basic'));   // T46: "a nonbasic land" (Skyshroud Elite)
        else if (w === 'legendary') preds.push(o => legendNow(o));
        else if (w === 'snow') preds.push(o => !!(o.def.supertypes && o.def.supertypes.has('snow')));   // P44c: Blizzard
        else if (COLOUR_OF[w]) preds.push(o => (o.def.colors || []).includes(COLOUR_OF[w]));   // P33b: "two or more black permanents" (Leechridden Swamp)
        else if (w === 'colorless') preds.push(o => !(o.def.colors || []).length);             // P33b: "another colorless creature" (Skitterskin)
        else if (w === 'multicolored') preds.push(o => (o.def.colors || []).length > 1);         // "another multicolored permanent" (Bant Sureblade, Naya Hushblade)
        else if (w === 'monocolored') preds.push(o => (o.def.colors || []).length === 1);
        else if (w === 'nontoken') preds.push(o => !o.isToken);
        else if (w === 'attacking') preds.push(o => !!o.attacking);
        else if (w === 'untapped') preds.push(o => !o.tapped);
        else if (w === 'tapped') preds.push(o => !!o.tapped);   // picard: "if you control two or more tapped creatures" (Dawnstrike Vanguard)
        // T249: "five or more modified creatures" (Remnant of the Rising Star): a counter on it, or an Equipment / Aura its
        // controller controls attached to it (700.9), as the filter words' "modified" above
        else if (w === 'modified') preds.push(o => (!!o.counters && Object.values(o.counters).some(v => v > 0)) || (o.home || g).bf.some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura)));
        else if (w === 'enchanted' || w === 'equipped') { const aura = w === 'enchanted'; preds.push(o => (g.table ? g.table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && (aura ? x.def.isAura : x.def.isEquipment)))); }   // P33g (Concord with the Kami)
        else if (/^\d+\/\d+$/.test(w)) { const [pp, tt] = w.split('/').map(Number); preds.push(o => g.isCreature(o) && g.chars(o).power === pp && g.chars(o).toughness === tt); }   // P44d: Lovestruck Beast "a 1/1 creature"
        else if (CARD_TYPES.has(sing)) preds.push(sing === 'permanent' ? () => true : sing === 'token' ? o => !!o.isToken : sing === 'creature' ? o => g.isCreature(o) : o => o.def.types.has(sing));
        else if (subWord(g, w)) { const sw = subWord(g, w); preds.push(o => o.def.subLc.includes(sw) || o.def.subLc.some(x => x.split(' ').includes(sw))); }   // (P9c) "urza's tower" held as one: Urza's and Tower
        else if (/^non-?[a-z]/.test(w) && (() => { const b = w.replace(/^non-?/, '').replace(/s$/, ''); return COLOUR_OF[b] || (CARD_TYPES.has(b) && b !== 'permanent') || subWord(g, b); })()) {   // "nonartifact, nonwhite creatures" (Angelic Voices)
          const b = w.replace(/^non-?/, '').replace(/s$/, '');
          preds.push(COLOUR_OF[b] ? o => !(o.def.colors || []).includes(COLOUR_OF[b]) : CARD_TYPES.has(b) ? (b === 'creature' ? o => !g.isCreature(o) : b === 'token' ? o => !o.isToken : o => !o.def.types.has(b)) : (sw => o => !o.def.subLc.includes(sw))(subWord(g, b)));
        }
        else ok = false;
      }
      // Not types or subtypes: a card name ("Urza's Mine").
      // (P9c) "an Urza's Power-Plant" names Urza's Power Plant: a hyphen in the words is a space in the name
      if (!ok) { const nm = a.replace(/^an? /, ''), sp = nm.replace(/-/g, ' '); if (!g.knownNames || !(g.knownNames.has(nm) || g.knownNames.has(sp))) return null; tests.push(o => lc(o.def.name) === nm || lc(o.def.name) === sp); }
      else tests.push(o => preds.every(p => p(o)));
    }
    let objs = g.bf.filter(o => (!other || o !== src) && (typeof not === 'function' ? !not(o) : o !== not) && (!susp || o.suspected) && tests.some(tf => tf(o)));
    if (pw) objs = objs.filter(o => g.isCreature(o) && cmp(g.chars(o)[pw.stat || 'power'], pw));
    if (kw) objs = objs.filter(o => g.hasKw(o, kw));
    if (protCol) objs = objs.filter(o => protColors(g, o).length > 0);
    if (attK) objs = objs.filter(o => (g.table ? g.table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && (attK === 'aura' ? x.def.isAura : attK === 'equipment' ? x.def.isEquipment : x.def.subLc.includes(attK)))));
    if (ctr) objs = objs.filter(o => ctr === true ? Object.values(o.counters || {}).some(v => v > 0) : ((o.counters || {})[ctr.kind] || 0) >= ctr.n);
    if (atk) objs = objs.filter(o => o.attackedKey === g.turnKey);
    if (notOwn) objs = objs.filter(o => !!o.stolen);
    const count = distinct === 'power' ? new Set(objs.filter(o => g.isCreature(o)).map(o => g.chars(o).power)).size : distinct ? new Set(objs.map(o => o.def.name)).size : objs.length;
    if (!cmp(count, { op, n })) return false;
  }
  return true;
}
function num(w) { return WORD_NUM[w] != null ? WORD_NUM[w] : (/^\d+$/.test(w) ? +w : null); }

// "+1/+1 for each artifact and/or enchantment you control" → how many.
function countPhrase(g, phrase, src) { const os = phraseObjs(g, phrase, src); return os ? os.length : null; }
/** The permanents you control a phrase like "artifacts and/or creatures", "nontoken Elves" names (null: a word not read). */
// (T267: `list`, other objects than yours: "your opponents control", read in quantity0)
function phraseObjs(g, phrase, src, list) {
  const alts = phrase.split(/\s+and\/or\s+|\s+and\s+|\s+or\s+|,\s*/).map(w => w.trim().replace(/^(?:and\/or|and|or) /, '').replace(/^(an?|other|each) /, '')).filter(Boolean);   // (", and/or Trilobites": the list's last word, Homer, the Hermit)
  const tests = [];
  for (const a of alts) {
    const preds = [];
    for (const w of a.split(/\s+/)) {
      const sing = w.replace(/s$/, '');
      if (w === 'basic') preds.push(o => o.def.supertypes.has('basic'));
      else if (w === 'nonbasic') preds.push(o => !o.def.supertypes.has('basic'));   // T145: "the number of nonbasic lands you control" (Omega)
      else if (w === 'legendary') preds.push(o => o.def.isLegendary);
      else if (w === 'snow') preds.push(o => o.def.supertypes.has('snow'));   // T267: a supertype (205.4a), "the number of snow lands you control" (Priest of the Haunted Edge)
      else if (w === 'nontoken') preds.push(o => !o.isToken);
      else if (w === 'tapped') preds.push(o => !!o.tapped);
      else if (w === 'untapped') preds.push(o => !o.tapped);
      else if (w === 'attacking') preds.push(o => !!o.attacking);
      // T326: "the number of modified creatures you control" (Unforgiving One): a counter on it, or an Equipment / Aura its
      // controller controls attached to it (700.9), as the filter words' "modified"; "enchanted" / "equipped": anyone's attached to it
      else if (w === 'modified') preds.push(o => (!!o.counters && Object.values(o.counters).some(v => v > 0)) || (o.home || g).bf.some(x => x.attachedTo === o && (x.def.isEquipment || x.def.isAura)));
      else if (w === 'enchanted' || w === 'equipped') { const aura = w === 'enchanted'; preds.push(o => (g.table ? g.table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && (aura ? x.def.isAura : x.def.isEquipment)))); }
      // T151: a colour word ("for each blue permanent you control", "the number of red creatures you control"): its colours now
      else if (COLOUR_OF_W[w]) { const c = COLOUR_OF_W[w]; preds.push(o => ((o.home || g).chars(o).colors || o.def.colors || []).includes(c)); }
      else if (w === 'other' || w === 'another') preds.push(o => o !== src);
      // T100: "historic" (700.6: artifacts, legendaries and Sagas), "noncreature" / "nonland" … (not of that type now)
      else if (w === 'historic') preds.push(o => o.def.types.has('artifact') || !!o.def.isLegendary || o.def.subLc.includes('saga'));
      else if (/^non[a-z]+$/.test(sing) && CARD_TYPES.has(sing.slice(3)) && !['permanent', 'token'].includes(sing.slice(3))) { const ty = sing.slice(3); preds.push(o => (ty === 'creature' ? !(o.home || g).isCreature(o) : !o.def.types.has(ty))); }
      else if (CARD_TYPES.has(sing)) preds.push(sing === 'permanent' ? () => true : sing === 'token' ? o => !!o.isToken : sing === 'creature' ? o => o.def.isCreature : o => o.def.types.has(sing));
      else { const sw = subWord(g, w); if (!sw) return null; preds.push(o => o.def.subLc.includes(sw)); }
    }
    tests.push(o => preds.every(p => p(o)));
  }
  return tests.length ? (list || g.bf).filter(o => tests.some(tf => tf(o))) : null;
}

// Objects a filter ranges over (by its zone; battlefield by default).
function zoneOf(g, f, dflt) {
  const z = (f && f.zone) || dflt || 'battlefield';
  return g.you[z === 'stack' || z === 'command' ? 'battlefield' : z] || g.you.battlefield;
}
function select(g, f, src, ref, dfltZone) { return zoneOf(g, f, dfltZone).filter(o => matches(g, f, o, src, ref)); }

function sharesType(g, o, gy) {
  const mine = o.def.subLc; if (!mine.length) return false;
  const hit = x => x !== o && (((o.def.changeling || x.def.changeling) && x.def.subLc.length) || x.def.subLc.some(t => mine.includes(t)));   // 702.73a
  return g.bf.some(x => g.isCreature(x) && hit(x)) || (gy && g.you.graveyard.some(x => x.def.isCreature && hit(x)));
}
/** Your party: up to one each of Cleric, Rogue, Warrior and Wizard among your creatures (the best assignment). */
const PARTY = ['cleric', 'rogue', 'warrior', 'wizard'];
function partySize(g) {
  const sig = new Map();
  for (const o of g.bf) { if (!g.isCreature(o)) continue; const r = PARTY.filter(p => o.def.subLc.includes(p)); if (!r.length) continue; const k = r.join(); if ((sig.get(k) || []).length < 4) sig.set(k, (sig.get(k) || []).concat([r])); }
  const cs = [].concat(...sig.values()).slice(0, 16);         // at most four per class combination: enough to find the best party
  let best = 0;
  const go = (i, used, n) => { if (n > best) best = n; if (best === 4 || i >= cs.length) return; for (const p of cs[i]) if (!used.has(p)) { used.add(p); go(i + 1, used, n + 1); used.delete(p); } go(i + 1, used, n); };
  go(0, new Set(), 0);
  return best;
}
const COLOUR_OF_W = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };

/**
 * Resolve an IR quantity to a number, or null when it cannot be read (caller skips + logs). P35: the amount's fields come
 * from read/amount.js (n.rda): the wrappers (twice, half rounded up / down, plus / minus N), "that many / that much" and the
 * players counted are worked out from the fields here; anything below 0 counts as 0 (107.1b).
 */
// T326: a player's devotion to these colours (700.5: each mana symbol among the mana costs of their permanents that is one of
// them, a hybrid symbol once), plus one per "your devotion to each color … is increased by one" permanent (Altar of the
// Pantheon; read/restriction.js devotion_plus)
const DEV_PLUS = new WeakMap();
function devPlusOf(d) { if (!d) return 0; if (DEV_PLUS.has(d)) return DEV_PLUS.get(d); let n = 0; for (const r of d.statics || []) for (const e of (r.a && r.a.effects) || []) if (e && e.op === 'restriction' && e.rd && e.rd.form === 'devotion_plus') n += e.rd.n || 1; DEV_PLUS.set(d, n); return n; }
function devotionOf(g, colors) {
  const bf = (g.bf || []).filter(o => o.zone === 'battlefield' && !o.phasedOut);
  return bf.reduce((k, o) => k + ((o.def.cost && o.def.cost.pips) || []).filter(p => colors.some(c => p.includes(c))).length, 0) + bf.reduce((k, o) => k + (o.neutered ? 0 : devPlusOf(o.def)), 0);
}
const EQ_RETRY = new Set();   // (quantity: the amounts being read as they are before "equal to" is taken off)
function quantity(g, n, ctx, dflt) {
  // tw a38 game 20 (Venser, Fervent Forger's token copies of Wan Shi Tong, Librarian: "Then draw half X cards, rounded down"): in the
  // enters trigger of a permanent with {X} in its cost that was not cast, X is 0 (107.3m), and half of it 0
  if (n && n.kind === 'variable' && /^half x,? rounded (?:up|down)$/i.test(String(n.formula || '').trim()) && ctx && ctx.x == null && ctx.trigger && !ctx.activated
    && ctx.src && ctx.src.def && ctx.src.def.cost && ctx.src.def.cost.x && ctx.src.paidX == null && !ctx.src.wasCast) return 0;
  // e3e415 (Nimbus Champion: "the number of Warriors your team controls"): no teams at a Commander table, so your team is you (810; read/amount.js)
  if (n && n.kind === 'variable' && /\byour team controls?\b/i.test(String(n.formula || ''))) n = Object.assign({}, n, { formula: String(n.formula).replace(/\byour team controls?\b/gi, 'you control') });
  // mix13 (The Pride of Hull Clade's granted "draw cards equal to its toughness": the data's formula "equal to its toughness"): when the
  // words as they are come to nothing, the words after "equal to" are the amount ("its toughness"); not for read/amount.js's probe,
  // whose own readings come first (Felothar's "discard cards equal to its power" is the sacrificed creature's, read as it is)
  if (n && (n.kind === 'variable' || n.kind === 'x') && !EQ_RETRY.has(n) && !(n.rda && n.rda.what === 'probe') && /^(?:cards |life |damage )?equal to (?=its (?:power|toughness|mana value)$)/i.test(String(n.formula || '').trim())) {
    let v; EQ_RETRY.add(n); try { v = quantity(g, n, ctx, null); } finally { EQ_RETRY.delete(n); } if (v != null) return v;
    n = Object.assign({}, n, { formula: String(n.formula).trim().replace(/^(?:cards |life |damage )?equal to /i, '') }); }
  // b22 (Whiplash, Vengeful Engineer: "the number of Equipment attached to him"): a character card's own pronoun is "it" (read/amount.js)
  if (n && (n.kind === 'variable' || n.kind === 'x') && /\b(?:him|her|his)\b/i.test(String(n.formula || '')) && !/\b(?:his|her) (?:power|toughness)\b/i.test(String(n.formula || ''))) n = Object.assign({}, n, { formula: String(n.formula).replace(/\bhis\b/gi, 'its').replace(/\bher (?=power|toughness|mana value|controller|owner)/gi, 'its ').replace(/\b(?:him|her)\b/gi, 'it') });
  // e3 (Chaos Harlequin: "Exile the top card of your library", the data's amount the card's words): one card
  if (n && n.kind === 'variable' && /^the top card of (?:your|their|that player'?s|its owner'?s) library$/i.test(String(n.formula || '').trim())) return 1;
  // e3 (Taste of Paradise: "3 life plus an additional 3 life for each additional {1}{G} you paid"): the times the spell's repeatable
  // additional cost was paid (Game#cast obj.repeatPaid)
  { const rm = n && (n.kind === 'variable' || n.kind === 'x' || n.kind === 'count') && /^(\d+) life plus an additional (\d+) life for each additional ((?:\{[^}]+\})+) you paid$/i.exec(String(n.formula || (n.of && n.of.text) || '').trim());
    if (rm) { const s = ctx && ctx.src; return s && s.def && s.def.repeatPay ? +rm[1] + +rm[2] * (s.repeatPaid || 0) : null; } }
  // e3 (Lurking Automaton: "where X is the highest number you noted for cards named Lurking Automaton"): numbers noted in a draft
  // (CR 905); a game has none, so 0
  if (n && (n.kind === 'x' || n.kind === 'variable') && /^(?:the highest number you noted for|the number of cards you removed from the draft with) cards named [a-z ,'-]+$/i.test(String(n.formula || '').trim())) return 0;   // (e3e415 Cogwork Grinder: none removed)
  // t326 (Burden of Greed; read/amount.js readOf): a count "controlled by the target player" is "for each [tapped] <type> they control"
  if (n && n.kind === 'count' && n.of && Array.isArray(n.of.types) && n.of.types.length === 1 && !n.of.zone && /^controlled by the target player$/i.test(String(n.of.text || '').trim())) n = { kind: 'variable', formula: 'for each ' + (n.of.tapped ? 'tapped ' : '') + String(n.of.types[0]).toLowerCase() + ' they control' };
  const rda = n && typeof n === 'object' && n.kind !== 'fixed' && n.kind !== 'destroyed_way' ? require('./read/amount').read(n) : null;
  if (!rda || rda.what === 'probe' || (n.kind === 'count' && !rda.t6 && !rda.t274 && !rda.t22 && !rda.t26 && !rda.t47 && rda.count !== 'players' && rda.count !== 'party' && rda.count !== 'step' && rda.count !== 'chosenCards' && !(rda.what === 'carry' && rda.step === 'counters_removed') && !(rda.count === 'counters' && (rda.of === 'self' || rda.of === 'host')))) return quantity0(g, n, ctx, dflt);
  let v;
  // T85: an X filed as the words 'X' (kind variable) after a step that fixed X ("you may pay X life, where X is …. If you do,
  // … put X +1/+1 counters": G'raha Tia): the X of this resolution
  if (rda.what === 'x' && rda.from === 'paid' && n.kind === 'variable' && /^x$/i.test(String(n.formula || '').trim()) && ctx && ctx.x != null) return Math.max(0, ctx.x);
  // T326 (read/amount.js or_if): "N, or M if <condition>" (Galvanize): M when the condition holds as it resolves, else N
  if (rda.what === 'or_if') { const c = condition(g, { text: rda.cond }, ctx || {}); return c == null ? (dflt === undefined ? null : dflt) : c ? rda.b : rda.a; }
  const it = rda.base ? null : rda;                                     // the fields of the words themselves (no wrapper)
  // POOLA battlefront: "the number of opponents you attacked this turn": the opponents whose Game#attackedByTurn holds this
  // player's current turn (set as attackers are declared), not every opponent
  if (it && it.what === 'count' && it.count === 'players' && it.noun === "opponents you're attacking") { const now = g.table ? g.table.turnId() : null; const atk = g.bf.filter(o => o.attacking && o.defending && o.defending.turn === now); v = new Set(atk.map(o => o.defending.game).filter(h => h && h !== g && !h.eliminated)).size; }   // c5 (Astral Confrontation, read/amount.js)
  else if (it && it.what === 'count' && it.count === 'players' && /^(?:each )?opponents? you attacked this turn$/.test(it.noun || '')) v = (g.table ? g.livingOpps() : g.opps.filter(o => !o.dead)).filter(p => p.game && p.game.attackedByTurn && p.game.attackedByTurn[g.seat] === g.turnSeq).length;
  else if (it && it.what === 'count' && it.count === 'players' && /^(?:each )?(?:opponents?|players?)(?: you have)?$/.test(it.noun || '')) v = /player/.test(it.noun) ? (g.table ? 1 + g.livingOpps().length : 1) : (g.table ? g.livingOpps().length : g.opps.filter(o => !o.dead).length);
  else if (it && it.count === 'tpPerms') { const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game); const of = n.of || {};   // T22: "the number of creatures target player controls" (Will of the Mardu: effects.js handCountKey)
    const f2 = Object.assign({}, of, { controller: null, all: null, text: null }); v = !h || (p.opp && h.playerHexproof && h.playerHexproof()) ? 0 : h.bf.filter(o => matches(h, f2, o, ctx && ctx.src)).length; }   // (the filter's other words: "tapped creature", Scroll of Isildur)
  else if (rda.what === 't274' && rda.k === 'tpPerms') { const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);   // T295: '<noun> target opponent controls' (effects.js handCountKey)
    v = !h || (p.opp && h.playerHexproof && h.playerHexproof()) ? 0 : h.bf.filter(o => ppFits(h, o, rda.nn, ctx && ctx.src)).length; }
  // c5c34c (Goblin Lyre): the ability's one target, announced as it was activated (effects.js ctx.anyPick: { opp } a player, { obj } a
  // planeswalker, its controller), whichever branch resolves
  else if (rda.what === 't274' && rda.k === 'aimCtlPerms') { const a0 = ctx && ctx.anyPick ? [...ctx.anyPick.values()].find(x => x && (x.opp || x.obj)) : null;
    const h = !a0 ? null : a0.opp ? (a0.opp.dead ? null : a0.opp.game) : (a0.obj.zone === 'battlefield' ? a0.obj.home : null); v = !h || !h.bf ? 0 : h.bf.filter(o => ppFits(h, o, rda.nn, ctx && ctx.src)).length; }
  else if (it && it.what === 'carry' && it.t6) v = carried(ctx);   // T6: 'that many' filed as a count (Elder Brain)
  // (house replay 20261232: Mutated Cultist's trigger copied by Ulalek, its removal step never run on that copy: nothing removed this way, 0)
  else if (rda.what === 'carry' && rda.step === 'counters_removed') v = ctx && ctx.removedCounters != null ? ctx.removedCounters : ctx && !ctx.announcing && ctx.rec ? 0 : null;
  // c5 (Jetfire, Ingenious Scientist): "Remove one or more +1/+1 counters from among artifacts you control: Target player adds that much
  // {C}": nothing before it in the ability; "that much" is the counters its cost removed (Game#activate ctx.removedCounters)
  else if (rda.what === 'carry' && !rda.step && ctx && ctx.activated && ctx.amount == null && ctx.removedCounters != null && /^remove one or more [^:]*\bcounters\b[^:]*:[^.]*\bthat much\b/i.test(String(ctx.abilityText || ''))) v = ctx.removedCounters;   // (T263: with a wrapper too, "an additional {B} for each …" plus 1)
  else if ((v = ownAmount(g, rda.base ? require('./read/amount').read({ kind: 'variable', formula: rda.base }) : rda, ctx)) !== undefined) { /* worked out from the fields */ }
  else if (rda.base === 'x') v = ctx && ctx.x != null ? ctx.x : ctx && ctx.src && ctx.src.paidX != null ? ctx.src.paidX : ctx && ctx.src && (ctx.src.zone === 'battlefield' || ctx.src.isToken) ? 0 : null;   // "half X", "twice X": X as paid (a permanent not cast: 0, 107.3m; a312 game 32: a token copy of The Master of Keys gone by the legend rule too)
  else v = quantity0(g, rda.base ?Object.assign({}, n, { kind: 'variable', formula: rda.base }) : n, ctx, rda.base ? null : dflt);   // the wrapped words alone
  if (v == null && rda.what === 'carry') v = carried(ctx, g);
  // c5c34c (Arcee, Acrobatic Coupe): "Whenever you cast a spell that targets one or more creatures or Vehicles you control, put that many
  // +1/+1 counters on ~": that many = the spell's targets the head names, as announced (read/trigger_cast_spell.js targetHits)
  if (v == null && rda.what === 'carry' && ctx && ctx.evt && ctx.triggerRec && ctx.triggerRec.a && ctx.triggerRec.a.trigger && ctx.triggerRec.a.trigger.event === 'cast_spell') {
    const RCS = require('./read/trigger_cast_spell'), crd = RCS.read(ctx.triggerRec, ctx.src && ctx.src.def);
    if (crd && !crd.unread && crd.targets && /^(?:own|not_own|perm)$/.test(crd.targets.k)) v = RCS.targetHits(g, crd.targets, ctx.evt, ctx.src, module.exports).length;
  }
  if (v == null || !Number.isFinite(v)) return v;
  if (rda.mult && rda.mult !== 1) v = rda.round === 'up' ? Math.ceil(v * rda.mult) : rda.round === 'down' ? Math.floor(v * rda.mult) : v * rda.mult;
  if (rda.plus) v += rda.plus;
  // T110: an amount given by words ('put X counters …, where X is the number of …'): a later 'if X is N or more' of the same
  // resolution reads it (the 'x' condition, when no X was paid)
  if (ctx && typeof ctx === 'object' && !ctx.announcing && (n.kind === 'x' || n.kind === 'variable') && n.formula && !/^x$/i.test(String(n.formula).trim())) ctx.xWhere = Math.max(0, v);
  return Math.max(0, v);                                                // 107.1b
}
/**
 * "That many" / "that much": the number the earlier step of the same ability really did (ctx.amount: cards drawn or
 * discarded, life lost, damage dealt, counters removed, permanents sacrificed — what happened, not what it said), else the
 * number the triggering event carried (evt.amount: the damage dealt, the life gained or lost).
 */
// T274 (read/amount.js fam274): ctx.obj is the creature a static applies to (Game#_chars) or the effect's object; the source
// is ctx.staticSrc (the lock's probe) or ctx.src; "you" is the source's controller
function amount274(g, r, ctx) {
  const src = (ctx && (ctx.staticSrc || ctx.src)) || null, obj = (ctx && ctx.obj) || src, me = (src && src.home) || g;
  const T = g.table, games = T ? T.games.filter(h => !h.eliminated) : [g], opps = games.filter(h => h !== me);
  const pickedObj = () => { if (ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || []).find(y => y && y.def); if (x) return x; } return null; };
  const ctlOf = o => (!o ? null : o.zone === 'battlefield' ? (o.home || g) : (o.lki && o.lki.g) || o.home || null);
  const cardFit = (o, t) => !t || o.def.types.has(t);
  const stat = (o, k, pw) => { if (!o || !o.def) return null; if (k === 'mv') return mvNow(o); if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[k] || 0);
    const v = k === 'power' ? (pw != null ? pw : o.lastPower != null ? o.lastPower : o.def.basePower) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness); return Math.max(0, v || 0); };
  // the card its source exiled and still holds: exiled with it (Game#exile marks), imprinted, or exiled until it leaves (src.exileUntil)
  const exiledBy = x => { if (!x) return null; for (const h of (T ? T.games : [g])) { const c = h.you.exile.find(y => y.exiledWith === x || x.imprinted === y || (x.exileUntil || []).some(u => (u.o || u) === y)); if (c) return c; } return null; };
  switch (r.k) {
    case 'ctlCards': { const o = r.who === 'that' ? (pickedObj() || (ctx && ctx.evt && ctx.evt.obj)) : obj; const h = ctlOf(o); if (!h) return null; return h.you[r.zone].filter(c => cardFit(c, r.cardType)).length; }
    case 'poolUnits': return me.you.pool.length;   // T342: the unspent mana its controller has (Doubling Cube: 701.10f adds that many again)
    case 'oppCards': return opps.reduce((k, h) => k + h.you[r.zone].filter(c => cardFit(c, r.cardType)).length, 0);
    case 'tpPerms': return null;   // T295: counted by quantity (the player chosen as a target, keyed on the amount)
    case 'defExCtr': { const d = defendingGame(g, src, obj); if (!d || d === 'many') return d === 'many' ? null : 0; return d.you.exile.filter(o => o && (o.counters || {})[r.kind] > 0).length; }   // T326 (Ravenloft Adventurer)
    case 'defPerms': { const d = defendingGame(g, src, obj); if (!d || d === 'many') return d === 'many' ? null : 0; return d.bf.filter(o => ppFits(d, o, r.nn, src)).length; }
    case 'ctrsYou': return me.bf.filter(o => (!r.other || o !== src) && ppFits(me, o, r.nn, src)).reduce((k, o) => k + Object.entries(o.counters || {}).filter(([c, v]) => v > 0 && (!r.kind || c === r.kind)).reduce((a, [, v]) => a + v, 0), 0);
    case 'ctrKindsSelf': return src && src.counters ? Object.values(src.counters).filter(v => v > 0).length : 0;
    case 'ctrKinds': { const ks = new Set(); for (const o of me.bf) if (ppFits(me, o, r.nn, src)) for (const [c, v] of Object.entries(o.counters || {})) if (v > 0) ks.add(c); return ks.size; }
    // ("it": the creature the effect is about: its object, else the event's creature (a blocked creature's trigger), else the source)
    case 'blocked': { const o = [obj, ctx && ctx.evt && ctx.evt.obj, src].find(x => x && x.zone === 'battlefield' && (x.home || g).isCreature(x)) || src; if (!o) return null; return o.blocking ? (o.blockingAtts || []).filter(a => a && a.zone === 'battlefield').length : 0; }   // (u: Guardian of the Gateless, read/amount.js)
    case 'blockers': { const o = [obj, ctx && ctx.evt && ctx.evt.obj, src].find(x => x && x.zone === 'battlefield' && (x.home || g).isCreature(x)) || src; if (!o) return null; const n = (o.home || g).blockersOf(o).length; return r.beyond ? Math.max(0, n - 1) : n; }
    case 'otherAttacking': { const t = pickedObj() || obj; return me.bf.filter(o => o.attacking && o !== t && me.isCreature(o)).length; }
    case 'combatOther': return (r.which === 'attacking' ? [me] : games).reduce((k, h) => k + h.bf.filter(o => o !== src && h.isCreature(o) && (r.which === 'attacking' ? o.attacking : o.blocking)).length, 0);
    case 'among': { const hs = r.whose === 'you' ? [me] : opps; let best = null;
      for (const h of hs) for (const o of h.bf) { if (!h.isCreature(o) || (r.other && o === src) || !ppFits(h, o, r.nn, src)) continue; const ch = h.chars(o); const v = r.both ? (r.agg === 'max' ? Math.max(ch.power, ch.toughness) : Math.min(ch.power, ch.toughness)) : ch.power;
        if (best == null || (r.agg === 'max' ? v > best : v < best)) best = v; }
      return Math.max(0, best || 0); }
    case 'stepStat': { let o = null;
      if (r.step === 'milled') { const L = ctx && ctx.milled; o = L && L.length ? L[L.length - 1] : null; if (!o) return ctx && ctx.milled ? 0 : null; }
      else { const L = (ctx && (ctx.exiledWay || ctx.exiled)) || []; o = L.length ? L[L.length - 1] : null;
        if (!o && ctx && ctx.costGyExiled && ctx.costGyExiled.length) o = ctx.costGyExiled[ctx.costGyExiled.length - 1];   // (e3 Necropolis: the card its cost exiled)
        if (!o) o = exiledBy(src);
        if (!o) return 0; }
      return o.zone === 'battlefield' ? stat(o, r.stat) : r.stat === 'mv' ? (o.def.mv || 0) : Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0); }
    case 'tappedStat': { const L = (ctx && (ctx.costTapped || ctx.tappedWay)) || []; const t = L[L.length - 1]; if (!t) return ctx && (ctx.costTapped || ctx.tappedWay) ? 0 : null; const o = t.obj || t; return stat(o, r.stat, t.power); }
    case 'lost': return T ? T.games.filter(h => h.eliminated).length : 0;
    case 'tokensMade': return me.tokensThisTurn || 0;   // t326 (Ellyn Harbreeze, Busybody): the tokens this player created this turn (reset each turn, table.js)
    // t326 (Estinien Varlineau): "the number of your opponents who were dealt combat damage by ~ or a Dragon this turn": each
    // opponent's combat damage sources this turn (Game#noteDealt you.cmbSrcs, with whether each was a Dragon then)
    case 'oppsCmbBy': { const k = g.dmgKey(); return opps.filter(h => h.you && h.you.cmbKey === k && (h.you.cmbSrcs || []).some(x => (r.self && x.obj === src) || (r.sub && x.subs.includes(r.sub)))).length; }
    case 'treasuresMade': { const k = T ? T.turnId() : g.turnKey, t = g.treasuresTurn; return t && t.key === k ? t.n : 0; }   // T326 (Vazi): the Treasure tokens this player created this turn
    case 'bigGy': return (T ? T.games.filter(h => !h.eliminated) : [g]).filter(h => h.you.graveyard.length >= r.min).length;
    case 'basePT': return me.bf.filter(o => ppFits(me, o, r.nn, src) && (o.def.basePower === r.v || o.def.baseToughness === r.v)).length;
    case 'sameNameExiled': { const ex = exiledBy(src);
      if (!ex) return 0; const nm = (ex.frontDef || ex.def).name; return games.reduce((k, h) => k + h.bf.filter(o => (o.frontDef || o.def).name === nm && ppFits(h, o, r.nn, src)).length, 0); }
    case 'typeCount': { const o = pickedObj() || obj; if (!o || !o.def) return null; const h = o.home || g, ch = o.zone === 'battlefield' ? h.chars(o) : null;
      const types = ch && ch.types ? [...ch.types] : [...o.def.types]; return (o.def.supertypes ? o.def.supertypes.size : 0) + types.filter(t => ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].includes(t)).length + subsOf(h, o).length; }
    case 'shareType': { const o = obj; if (!o || o.zone !== 'battlefield') return null; const h = o.home || g, mine = new Set(subsOf(h, o)); if (!mine.size) return 0;
      return games.reduce((k, x) => k + x.bf.filter(c => c !== o && x.isCreature(c) && subsOf(x, c).some(t => mine.has(t))).length, 0); }
    case 'pwTypes': { const ts = new Set(); for (const o of me.bf) if (o.zone === 'battlefield' && !o.phasedOut && (me.chars(o).types || o.def.types).has('planeswalker')) for (const t of subsOf(me, o)) ts.add(String(t).toLowerCase()); return ts.size; }   // b51 (Tam, the Possibility: "planeswalker types among planeswalkers you control")
    case 'crTypes': { const ts = new Set();
      // (T308: a changeling is every creature type, 702.73a, more types than any spell has generic mana: changelingAll is set only
      // on a cost reduction's "{1} less … for each creature type among creatures you control" (Valiant Changeling: its generic
      // part all off, its printed cap {5} being all of it); any other use of the count with a changeling present is a gap)
      // picard (Starfleet Academy, "among non-Borg creatures you control"): a changeling has the excepted type too, so it is not among them
      if (!r.except && me.bf.some(o => o.def.changeling && me.isCreature(o))) return r.changelingAll ? Number.MAX_SAFE_INTEGER : null;
      for (const o of me.bf) { if (!me.isCreature(o)) continue; if (r.except && o.def.changeling) continue; const ss = subsOf(me, o); if (r.except && ss.includes(r.except)) continue; for (const t of ss) ts.add(t); } return r.every ? Math.floor(ts.size / r.every) : ts.size; }   // (c5c34c Sarek: "for every five")
    case 'lowLife': return opps.filter(h => h.you.life * 2 < 40).length;
    case 'transformed': return me.bf.filter(o => ppFits(me, o, r.nn, src) && !!o.frontDef && o.def === o.frontDef.backDef).length;
    case 'oppPctr': return opps.reduce((k, h) => k + playerCounters(h, r.kind), 0);
    // (no creature given (Game#audit asks with the source alone): the one it is attached to; attached to none, no bonus to give)
    case 'hostStat': { const o = (ctx && ctx.obj) || (src && src.attachedTo); if (!o || !o.def) return 0; return r.stat === 'mv' ? (o.def.mv || 0) : stat(o, r.stat); }
    // T326: "for each Aura and Equipment attached to this creature other than <name>" (Animal Friend's granted ability: this creature
    // is the source of the ability, the named card is the Aura that grants it)
    case 'attachedOther': { const o = src; if (!o) return 0; const all = g.table ? g.table.games.flatMap(h => h.bf) : g.bf;
      return all.filter(x => x.attachedTo === o && (x.def.isAura || x.def.isEquipment) && String(x.def.name || '').toLowerCase() !== r.other).length; }
    case 'hostCtrs': { const o = (ctx && ctx.obj) || (src && src.attachedTo); if (!o) return 0; return Object.entries(o.counters || {}).filter(([c, v]) => v > 0 && (!r.kind || c === r.kind)).reduce((a, [, v]) => a + v, 0); }
    case 'resolved': return ctx && ctx.resolveCount != null ? ctx.resolveCount : null;
    // T279: the creature's own keyword number ("for each point of bushido it has", Takeno: its printed instances, read/keyword.js)
    case 'kwPoints': { const o = obj; if (!o || !o.def) return null; if (!o.def.keywords.has(r.kw)) return 0; const k = require('./read/keyword').kw(o.def, r.kw); return k && k.n && Number.isFinite(+k.param) ? +k.param * (r.kw === 'bushido' ? 1 : k.n) : null; }
    // T279: "for each of its creature types, to a maximum of 10" (Diligent Zookeeper): a changeling has every creature type (702.73a)
    case 'crTypesOf': { const o = obj; if (!o || !o.def) return null; const all = o.def.keywords && o.def.keywords.has('changeling'); const k = all ? Infinity : (o.zone === 'battlefield' ? subsOf(o.home || g, o) : o.def.subLc || []).length; return r.max != null ? Math.min(r.max, k) : all ? null : k; }
    // T279 (Starlight Spectacular): the creatures chosen before this one (effects.js pump rd.perObj 'order': ctx.chosenIdx)
    case 'energyPaid': return ctx && ctx.energyPaid != null ? ctx.energyPaid : null;   // T279 (effects.js pump payE)
    case 'stickerVowels': return 0;   // trip3 (_____ Goblin): no player brings a sticker sheet (read/attach.js sticker), no sticker is put
    case 'attractionsVisited': return 0;   // trip3 (read/attraction.js): no player has an Attraction deck, none is visited (701.52a)
    case 'dungeonsNamed': return new Set(me.dungeonsCompleted || []).size;   // T279 (Ellywick Tumblestrum's emblem; dungeons.js complete)
    case 'returnedWay': return ctx && Array.isArray(ctx.returnedWay) ? ctx.returnedWay.length : null;   // T279 (effects.js removal anyOwn)
    case 'chosenBefore': return ctx && ctx.chosenIdx != null ? ctx.chosenIdx : null;
    // T279 (General Tazri): the colours among the creatures the pump applies to (effects.js pump rd.perObj 'those': ctx.those)
    // T308 (read/amount.js fam308): the object the step before took (the last card revealed / exiled / returned, else the
    // permanent destroyed or exiled), as it last existed (608.2h); none: a gap
    case 'refStat': case 'thatCtrs': { const o = (ctx && ctx.last && ctx.last[0] && ctx.last[0].def ? ctx.last[0] : null) || (ctx && ctx.removed) || null;
      if (!o || !o.def) return ctx && ctx.revealNone && r.k === 'refStat' ? 0 : null;
      if (r.k === 'thatCtrs') { const cs = (o.zone !== 'battlefield' && o.lastCounters ? o.lastCounters : o.counters) || {}; return Object.entries(cs).filter(([c, v]) => v > 0 && (!r.kind || c === r.kind)).reduce((a, [, v]) => a + v, 0); }
      return r.stats.reduce((k, st) => k + (st === 'mv' ? (o.def.mv || 0) : stat(o, st)), 0); }
    case 'gyDistinct': return new Set(me.you.graveyard.map(o => r.stat === 'mv' ? (o.def.mv || 0) : (r.stat === 'power' ? o.def.basePower : o.def.baseToughness)).filter(v => v != null)).size;
    case 'allCtrs': { const T2 = me.table, gs = T2 ? T2.games.filter(h => !h.eliminated) : [me]; let k = 0;
      for (const h of gs) { for (const o of h.bf) for (const v of Object.values(o.counters || {})) if (v > 0) k += v; for (const v of Object.values(h.you.pcounters || {})) if (v > 0) k += v; k += Math.max(0, h.you.poison || 0); }
      return k; }
    case 'milledTotal': { const L = ctx && ctx.milled; if (!Array.isArray(L)) return null; return L.reduce((k, o) => k + (r.stat === 'mv' ? (o.def.mv || 0) : Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0)), 0); }
    case 'kwGy': return me.you.graveyard.filter(o => [...((o.def && o.def.keywords) || new Map()).keys()].some(k => k === r.kw || (r.kw === 'cycling' && /cycling$/.test(k)))).length;   // (702.29e: typecycling and landcycling are cycling abilities)
    case 'maxCtlAny': { const gs = me.table ? me.table.games.filter(h => !h.eliminated) : [me]; return Math.max(0, ...gs.map(h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && ppFits(h, o, r.nn, src)).length)); }   // t326 (Investigator's Journal)
    case 'basePT2': return me.bf.filter(o => { if (!ppFits(me, o, r.nn, src)) return false; const b = baseSize(me, o); return b.power === r.p && b.toughness === r.t; }).length;
    case 'colorsPermSpells': { const T2 = me.table, now = T2 ? T2.turnId() : me.turnKey, cs = new Set();
      for (const o of me.bf) for (const c of ((o.zone === 'battlefield' ? (me.chars(o).colors || o.def.colors) : o.def.colors) || [])) cs.add(c);
      for (const c of me.you.castLog || []) if (c.turn === now && c.def) for (const x of c.def.colors || []) cs.add(x);
      return [...cs].filter(c => 'WUBRG'.includes(c)).length; }
    case 'colorsThose': { const L = ctx && ctx.those; if (!Array.isArray(L)) return null; const cs = new Set(); for (const o of L) for (const c of (o.def.colors || [])) cs.add(c);   /* (Game#recolor rewrites o.def) */ return [...cs].filter(c => 'WUBRG'.includes(c)).length; }
  }
  return null;
}

// T308: a creature's base power and toughness (208.1): its own, or one an effect set (layers.js basePT, 613.4b)
function baseSize(g, o) {
  const d = o.def; let p = d.basePower || 0, t = d.baseToughness || 0;
  if (o.shape && o.zone === 'battlefield') { let bp = null; try { bp = require('./layers').basePT(o.home || g, o); } catch (_) { bp = null; } if (bp) { if (bp.p != null) p = bp.p; if (bp.t != null) t = bp.t; } }
  return { power: p, toughness: t };
}
/** The families read/amount.js reads that no older branch counts (undefined: not one of them). */
function ownAmount(g, r, ctx) {
  if (!r) return undefined;
  if (r.what === 'count' && r.count === 'youHurt') return g.you.hurtKey === g.dmgKey() ? g.you.hurtN || 0 : 0;   // trip3 (Simulacrum)
  if (r.what === 'count' && r.count === 'tpHurt') { const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : null; if (!h) return null; return h.you.hurtKey === g.dmgKey() ? h.you.hurtN || 0 : 0; }   // c5 (Final Punishment)
  if (r.what === 'count' && r.count === 'oppMaxHand') return Math.max(0, ...(g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : (g.opps || []).map(p => p.game).filter(Boolean)).map(h => h.you.hand.length));   // T326 (Adamaro)
  if (r.what === 'count' && r.count === 'lifeMinusMaxOpp') { const os = g.table ? g.table.games.filter(h => h !== g && !h.eliminated) : []; return g.you.life - (os.length ? Math.max(...os.map(h => h.you.life)) : 0); }   // t326 (Roiling Horror)
  if (r.what === 'count' && r.count === 'minusMaxLife') return r.from - Math.max(...(g.table ? g.table.games.filter(h => !h.eliminated) : [g]).map(h => h.you.life));   // T326 (Scourge of the Skyclaves)
  if (r.what === 'count' && r.count === 'allHands') return (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).reduce((k, h) => k + h.you.hand.length, 0);   // T326 (read/amount.js: Multani)
  const src = ctx && ctx.src;
  if (r.what === 'life' && !r.mult) {
    if (r.whose === 'you') return g.you.life;
    const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : ctx && ctx.evt && ctx.evt.opp && ctx.evt.opp.game;
    return h ? h.you.life : null;
  }
  if (r.what === 'evtDmg') { const ev = ctx && ctx.evt; return ev && ev.amount != null ? ev.amount : null; }   // T211 (Anowon)
  if (r.what === 'speed') return g.speed || 0;
  if (r.what === 'unspent') return (g.you.pool || []).length;   // T326 batch 11 (Glissa Sunseeker)
  if (r.what === 't274') return amount274(g, r, ctx);
  if (r.what === 'ownExGy' && r.kinds) return g.you.graveyard.concat(g.you.exile.filter(o => !o.stolen)).filter(o => { const d = o.frontDef || o.def; return r.kinds.some(k => d.types.has(k)) || (r.adventure && (o.def.layout === 'adventure' || d.layout === 'adventure')); }).length;   // T326 (Candlekeep Inspiration)
  if (r.what === 'ownExGy' && r.exMv) return g.you.exile.filter(o => !o.stolen && !(o.home && o.home !== g)).reduce((n, o) => n + (o.exiledFaceDown ? 0 : (o.def.mv || 0)), 0);   // T326 (Ashiok, Wicked Manipulator)
  if (r.what === 'ownExGy' && r.foretold) return g.you.exile.filter(o => !o.stolen && !!o.foretold).length;   // T326 (Niko Defies Destiny)
  if (r.what === 'ownExGy') return g.you.graveyard.concat(g.you.exile.filter(o => !o.stolen)).filter(o => { const d = o.frontDef || o.def; if (r.type) return d.types.has(r.type); return (r.sub && (d.subLc || []).includes(r.sub)) || (r.name && String(d.name).toLowerCase() === r.name); }).length;   // T212
  if (r.what === 'lastIn') return ((ctx && ctx.last) || []).filter(o => o && o.zone === r.zone).length;   // T212 (Elixir)
  if (r.what === 'spellShare' || r.what === 'spellSameName') {   // T222: the spell a cost reduction is for (Game#spellCost ctx.spell)
    const sp = ctx && (ctx.spell || (ctx.evt && ctx.evt.obj)); if (!sp || !sp.def) return null;
    if (r.what === 'spellSameName') return g.you.graveyard.filter(o => o !== sp && o.def.name === sp.def.name).length;
    const CT = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'], src = ctx.src;
    const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => src && o.exiledWith === src));
    return CT.filter(t => sp.def.types.has(t) && ex.some(o => o.def.types.has(t))).length; }
  if (r.what === 'castLog') {   // T222 (read/amount.js): the turn's cast log
    const T = g.table, now = T ? T.turnId() : g.turnKey, games = r.all ? (T ? T.games : [g]) : [g];
    let cut = Infinity; if (r.before) { const o = ctx && ctx.evt && ctx.evt.obj; let ent = null; for (const h of games) for (const c of h.you.castLog || []) if (c.obj === o && c.turn === now) ent = c; if (!ent) return null; cut = ent.seq; }
    if (r.cardTypes) { const CT = new Set(['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'tribal', 'land', 'planeswalker', 'sorcery']), seen = new Set(); for (const h of games) for (const c of h.you.castLog || []) if (c.turn === now) for (const t of c.types || []) if (CT.has(t)) seen.add(t === 'tribal' ? 'kindred' : t); return seen.size; }   // T326 (April O'Neil): card types among them, each once
    let k = 0; for (const h of games) for (const c of h.you.castLog || []) if (c.turn === now && (!r.notHand || c.from !== 'hand') && (!r.types || r.types.some(t => (c.types || []).includes(t))) && (c.seq || 0) < cut) k++;
    return k; }
  if (r.what === 'count' && r.count === 'oppsHurtTurn') return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).filter(h => h.you.hurtKey === g.dmgKey() && (h.you.hurtN || 0) > 0).length;   // T304
  if (r.what === 'diedPow') { const all = g.table ? g.table.games : [g]; return all.reduce((t, h) => t + h.turnLog('died').filter(x => !r.sub || (x.def.subLc || []).includes(r.sub) || x.sub === r.sub || !!(x.def.keywords && x.def.keywords.has && x.def.keywords.has('changeling'))).reduce((a2, x) => a2 + Math.max(0, x.pow || 0), 0), 0); }   // trip3 (Genesis of the Daleks; read/amount.js)
  if (r.what === 'dmgBySeat') { const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : null, o = ctx && ctx.src; if (!h || !o) return null; return o.dmgByKey === g.dmgKey() && o.dmgBy ? o.dmgBy.get(h) || 0 : 0; }   // trip3 (Grothama; read/amount.js)
  if (r.what === 'votesGot') { const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : null, v = ctx && ctx.votes; if (!h || !v || !v.perSeat) return null; return v.perSeat.get(h) || 0; }   // e2 (Círdan; read/amount.js)
  if (r.what === 'cmdCasts' && r.it) { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.isCommander) return null; return g.commander2 ? o.cmdCasts || 0 : g.you.commanderCasts || 0; }   // T319 (Study Hall)
  if (r.what === 'cmdCasts') { const p = !r.you && ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : g; if (!h) return null; return (r.xPlus ? (ctx && ctx.x != null ? ctx.x : 0) : 0) + (h.you.commanderCasts || 0); }   // T222
  if (r.what === 'spentSelf') { const o = ctx && ctx.src; return o && o.def ? (o.wasCast || (o.zone === 'stack' && !o.castCopy) ? o.manaSpent || 0 : 0) : undefined; }   // T326 (Kurbis; Abby's cast trigger: the spell still on the stack)
  if (r.what === 'spentThat') { const o = ctx && ctx.evt && ctx.evt.obj; return o && o.def ? (o.manaSpent || 0) : undefined; }   // T212 (Manaform Hellkite; no cast event: the older reading, Mana Sculpt's countered spell)
  if (r.what === 'flipsAll') return ctx && ctx.coin ? (ctx.coin.lost ? 0 : r.per * ctx.coin.w) : null;   // e2 (Squee's Revenge)
  if (r.what === 'coinWins') return ctx && ctx.coinWins != null ? ctx.coinWins : null;   // T326 (Goblin Traprunner: effects.js create_token)
  if (r.what === 'ownExGy') { const mine = o => !o.stolen && !(o.home && o.home !== g); return g.you.exile.concat(g.you.graveyard).filter(o => mine(o) && r.kinds.some(k => o.def.types.has(k))).length; }   // T326 (Beacon Bolt)
  if (r.what === 'cursesOnEnch') { const pl = src && src.enchantsPlayer; if (!pl) return 0; const all = g.table ? g.table.games.flatMap(v => v.bf) : g.bf; return all.filter(o => o.enchantsPlayer === pl && (o.def.subLc || []).includes('curse')).length; }   // T326 (Curse of Surveillance)
  if (r.what === 'craftColours') { const o = ctx && ctx.src; return o ? new Set((o.craftedWith || []).filter(c => c && c.zone === 'exile').flatMap(c => (c.def.colors || []).filter(x => 'WUBRG'.includes(x)))).size : 0; }   // c5c34c (Sunbird Effigy)
  if (r.what === 'craftMv') { const o = ctx && ctx.src; return o ? (o.craftedWith || []).filter(c => c && c.zone === 'exile').reduce((t, c) => t + (c.def.mv || 0), 0) : 0; }   // trip3 (Jadeheart Attendant)
  if (r.what === 'exiledTotal') { const o = ctx && ctx.src, H = o ? ((o.home || g).table ? (o.home || g).table.games : [o.home || g]) : []; return H.flatMap(h => h.you.exile).filter(c => c && c.exiledWith === o).reduce((t, c) => t + (+(r.stat === 'power' ? c.def.basePower : c.def.baseToughness) || 0), 0); }   // c5c34c (Sutured Ghoul)
  if (r.what === 'craftPow') { const o = ctx && ctx.src; return o ? (o.craftedWith || []).filter(c => c && c.zone === 'exile').reduce((t, c) => t + (+c.def.basePower || 0), 0) : 0; }   // T326 (Mastercraft Raptor)
  if (r.what === 'kwAmong') return r.kws.filter(k => g.bf.some(o => o.zone === 'battlefield' && g.isCreature(o) && g.hasKw(o, k))).length;   // T326 (Odric, Blood-Cursed)
  if (r.what === 'colourPairs') { const ps = new Set(); for (const o of g.bf) { const cs = [...new Set(g.chars(o).colors || o.def.colors || [])]; if (cs.length === 2) ps.add(cs.sort().join('')); } return ps.size; }   // T326 (Niv-Mizzet, Guildpact)
  if (r.what === 'madeByYes') { if (!ctx || !ctx.madeBy) return null; let k = 0; for (const v of ctx.madeBy.values()) if (v) k++; return k; }   // e2 (Wernog)
  if (r.what === 'discSumMv') { const L = (ctx && ctx.discarded && ctx.discarded.length ? ctx.discarded : src && src.discardedFor) || []; return L.reduce((k, o) => k + ((o && o.def && o.def.mv) || 0), 0); }   // T326 (Nahiri's Wrath)
  if (r.what === 'gyLeftMaxMv') { const ev = ctx && ctx.evt, L = ev && ev.gyBatch && ev.gyList ? ev.gyList : ev && ev.obj ? [ev.obj] : []; return L.reduce((k, o) => Math.max(k, ((o.frontDef || o.def) && (o.frontDef || o.def).mv) || 0), 0); }   // e2 (Amzu: the batch that left the graveyard, Game#move)
  if (r.what === 'unattachedEqMv') { const q = ctx && ctx.unattachedEq; return q ? (q.def.mv || 0) : null; }   // e2 (Captain America)
  if (r.what === 'paidEach') return ctx && ctx.paidEach ? ctx.paidEach.get(g) || 0 : 0;   // e2 (Plague of Vermin): the life this player paid in the step before
  if (r.what === 'discMaxMv') { const L = ctx && ctx.discarded; return L ? L.reduce((k, o) => Math.max(k, (o.def && o.def.mv) || 0), 0) : 0; }   // T212 (Ill-Timed Explosion)
  if (r.what === 'count' && r.count === 'notAttacked') {   // T212 (Kratos): that player's creatures with no attack this turn
    const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : ctx && ctx.evt && ctx.evt.opp ? ctx.evt.opp.game : g.table ? g.table.active : g;
    if (!h) return null; return h.bf.filter(o => h.isCreature(o) && o.attackedKey !== h.turnKey).length; }
  if (r.what === 'count' && r.count === 'ctlNotOwn') {   // T326 (Blim, read/amount.js): that player's permanents they don't own
    const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : g;
    if (!h) return null; return h.bf.filter(o => o.zone === 'battlefield' && !!o.stolen).length; }
  if (r.what === 'count' && r.count === 'hostCtlTapped') {   // T212 (Observed Stasis): tapped creatures the enchanted creature's controller controls
    const host = ctx && ctx.src && ctx.src.attachedTo; if (!host || host.zone !== 'battlefield') return null; const h = host.home || g; return h.bf.filter(o => o.tapped && h.isCreature(o)).length; }
  if (r.what === 'pctr' && r.whose === 'player') { const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : ctx && ctx.evt && ctx.evt.opp && ctx.evt.opp.game; return h ? playerCounters(h, r.kind) : null; }   // T326 (read/amount.js: Whispering Specter)
  if (r.what === 'pctr') return (r.whose === 'you' ? [g] : (g.table ? g.table.games.filter(h => !h.eliminated) : [g])).reduce((k, h) => k + playerCounters(h, r.kind), 0);   // T212   // T212 (read/amount.js)
  if (r.what === 'atkSubjPower') {   // T326 (Vulpine Harvester): the attacking creatures its attack trigger is about, total power
    // (the trigger resolving; else the source's own one attack trigger with a subject)
    const tr0 = ctx && ctx.rec && ctx.rec.a && ctx.rec.a.trigger, ats = !tr0 && src && src.def ? (src.def.triggers || []).map(r => r && r.a && r.a.trigger).filter(t => t && t.event === 'attack' && t.subject) : [];
    const tr = tr0 || (ats.length === 1 ? ats[0] : null), subj = tr && tr.event === 'attack' && tr.subject;
    if (!subj) return null; const h = (src && src.home) || g;
    return h.bf.filter(o => o.attacking && o.zone === 'battlefield' && h.isCreature(o) && matches(h, subj, o, src)).reduce((k, o) => k + Math.max(0, h.chars(o).power), 0);
  }
  if (r.what === 'count' && r.count === 'attackingSub') return (g.table ? g.table.games : [g]).reduce((k, h) => k + h.bf.filter(o => o.attacking && h.isCreature(o) && hasSub(h, o, r.sub)).length, 0);   // T212 (Varina)
  if (r.what === 'basePow') { const o = ctx && ctx.src; return o && o.def ? Math.max(0, o.def.basePower || 0) : null; }   // e2 (Curie): its base power (a copy's: Game copy-fx def)
  if (r.what === 'scryN') { const ev = ctx && ctx.evt; return ev && ev.kind === 'scry' && ev.n != null ? ev.n : null; }   // T93: the cards the triggering scry looked at
  if (r.what === 'count' && r.count === 'spells') return g.you.spellsThisTurn || 0;
  if (r.what === 'count' && r.count === 'namedTokens') return new Set(g.bf.filter(o => o.isToken && !o.phasedOut && (!r.kind || o.def.types.has(r.kind))).map(o => o.def.name)).size;   // c5c34c (Sandsteppe War Riders, Neriv: read/amount.js)
  if (r.what === 'count' && r.count === 'sacAnyWay') { const o = src || (ctx && ctx.obj); const line = !!(o && o.def && (o.def.additional || []).some(x => require('./read/cost').additional(x, o.def).kind === 'sac_any')); if (line) return o.sacAnyDone || 0; const L = ctx && ctx.sacrificedAll; return L ? L.filter(x => hasSub(x.home || g, x, r.sub)).length : null; }   // c5c34c (read/amount.js, Devouring Rage)
  if (r.what === 'count' && r.count === 'party') return partySize(g);
  if (r.what === 'count' && r.count === 'devoured') { const o = src || (ctx && ctx.obj); if (!o) return null; return (o.devoured || []).filter(x => r.kind === 'permanent' || (x.def && x.def.types && x.def.types.has(r.kind))).length; }   // T255 (Skullmulcher: Game#_entered obj.devoured, the permanents as they were sacrificed)
  if (r.what === 'count' && r.count === 'convoked') { const o = src || (ctx && ctx.obj); return o && Array.isArray(o.convokedWith) ? o.convokedWith.length : (o ? 0 : null); }   // T213 (Ancient Imperiosaur)
  if (r.what === 'speed') return g.speed || 0;   // T139: 'your speed' (Momentum Breaker)
  if (r.what === 'guessed_num') return ctx && typeof ctx.guessedNum === 'number' ? ctx.guessedNum : null;   // T326 (The Toymaker's Trap)
  if (r.what === 'cond_diff') return ctx && typeof ctx.condDiff === 'number' ? ctx.condDiff : null;   // T326 (Waking the Trolls)
  if (r.what === 'goaded_n') return ctx && ctx.goadedAll ? new Set(ctx.goadedAll).size : 0;   // T326 (Kaima)
  if (r.what === 'self_regen_n') { const o = src || (ctx && ctx.src); if (!o) return null; const k = g.table ? g.table.turnId() : g.turnKey; return o.regenLog && o.regenLog.key === k ? o.regenLog.n : 0; }   // T326 (Spiny Starfish)
  if (r.what === 'land_gap') { const lands = h => (h.landCount ? h.landCount() : h.bf.filter(x => x.def.isLand).length), mine = lands(g); return Math.max(0, ...(g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).map(h => lands(h) - mine)); }   // T326 (Boreas Charger): the opponent chosen is the one who leads by the most
  if (r.what === 'kicked') return (src && src.kicked) || 0;   // T139: 'for each time <its name> was kicked' (Spell Contortion)
  // T139: the base of a wrapped player count ('1 life for each player': Benediction of Moons): the players still in the game
  if (r.what === 'count' && r.count === 'players' && /^(?:opponent|player)$/.test(r.noun || '') && !r.base) return /player/.test(r.noun) ? (g.table ? 1 + g.livingOpps().length : 1) : (g.table ? g.livingOpps().length : g.opps.filter(o => !o.dead).length);
  if (r.what === 'chosenColoursOf') { const src = ctx && ctx.src, o = (ctx && ctx.evt && ctx.evt.obj) || (ctx && ctx.spell); if (!src || !src.chosenColors || !o || !o.def) return 0; const cs = o.def.colors || []; return src.chosenColors.filter(c => cs.includes(c)).length; }   // T326 day B (Tablet of the Guilds)
  // e3e415 (Ogre Battlecaster: "When you cast that spell, this creature gets +X/+0 …, where X is that spell's mana value"): the spell the
  // cast-now before it cast (ctx.castWayObjs), its mana value as cast (202.3: not the additional {R}{R})
  if (r.what === 'stat' && r.of === 'spell' && r.stat === 'mv' && ctx && ctx.castWayObjs && ctx.castWayObjs.length === 1 && ctx.castWayObjs[0].def) { const o = ctx.castWayObjs[0]; return (o.def.mv || 0) + (o.zone === 'stack' ? o.castX || 0 : 0); }
  if (r.what === 'stat' && r.of === 'target' && r.stat === 'mv') { let o = null; if (ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || []).find(y => y && y.def && !y.kind); if (x) { o = x; break; } } return o ? o.def.mv || 0 : null; }   // T326 (Fateful Handoff)
  if (r.what === 'enterLifePaid') return (ctx && ctx.src && ctx.src.enterLifePaid) || 0;   // T326 (Phyrexian Processor)
  if (r.what === 'lostLifeStart') { const p = ctx && ctx.evt && (ctx.evt.player || (ctx.evt.opp && ctx.evt.opp.game)); if (!p) return null; const v = p.lifeTurnStart != null ? p.lifeTurnStart : p.you && typeof p.you.life === 'number' ? p.you.life : null; return v == null ? null : Math.max(0, v); }   // (t326: no turn begun yet at this table: its life now)   // T326 day D (Sengir)
  if (r.what === 'objPips') { const o = ctx && ctx.obj, c = o && o.def && o.def.cost; if (!o || !o.def) return null; return c ? [].concat(c.pips || [], c.phy || []).filter(p => String(p).includes(r.col)).length : 0; }   // c5c34c (read/amount.js, Light from Within)
  if (r.what === 'chosenNum') { const s = src || (ctx && ctx.src); return s && s.chosenNumber != null ? s.chosenNumber : null; }   // e3e415 (Liquid Fire; Game#cast)
  if (r.what === 'minusX') { let x = ctx && ctx.x;
    // (a305 seed-66305 g95, Slumbering Trudge put onto the battlefield from the hand: "enters with a number of stun counters on it equal to
    // three minus X"): an {X} permanent not cast has X 0 (107.3m; Game#move sets paidX 0), its paid X otherwise
    if (x == null) { const s = (ctx && ctx.src) || src; if (s && s.def && s.def.cost && s.def.cost.x) x = s.paidX != null ? s.paidX : s.zone === 'battlefield' || !s.wasCast ? 0 : null; }
    return x == null ? null : Math.max(0, r.n - x); }   // e3e415 (Liquid Fire)
  if (r.what === 'sacPips') { const o = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)), c = o && o.def && o.def.cost; if (!o || !o.def) return null; return c ? [].concat(c.pips || [], c.phy || []).filter(p => String(p).includes(r.col)).length : 0; }   // e3e415 (Fiery Bombardment)
  if (r.what === 'wayPips') { const L = ctx && ctx.revealedWay; if (!L) return null; return L.reduce((k, o) => { const c = o && o.def && o.def.cost; return k + (c ? [].concat(c.pips || [], c.phy || []).filter(p => String(p).includes(r.col)).length : 0); }, 0); }   // e3e415 (Phosphorescent Feast)
  if (r.what === 'evtPips') { const sp = ctx && ctx.evt && ctx.evt.obj, c = sp && sp.def && sp.def.cost; if (!c) return null; return [].concat(c.pips || [], c.phy || []).filter(p => String(p).includes(r.col)).length; }   // T326 day D (read/amount.js, Namor)
  if (r.what === 'votes') { const V = ctx && ctx.votes; return V ? (V.counts[r.opt] || 0) : null; }   // T69: the ability's own vote (effects.js runVote)   // P35b: 700.8
  // P35b: "for each creature destroyed this way": what the step before it really removed (ctx.removedAll), of that noun
  // (T326: "for each creature sacrificed this way" after a forced sacrifice, Gluttonous Hellkite: what it took, ctx.sacrificedAll)
  // (c5c34c Vicious Betrayal: none taken by a step, but the spell's own "sacrifice any number" cost: Game#cast obj.sacAnyDone)
  if (r.what === 'count' && r.count === 'step' && r.step === 'removed') { const pool = ctx && (ctx.removedAll || (r.verb === 'sacrificed' ? ctx.sacrificedAll : null)); if (!pool && r.verb === 'sacrificed' && src && src.sacAnyDone != null) return src.sacAnyDone; if (!pool) return null; return pool.filter(o => !(r.verb === 'died' && o.zone !== 'graveyard')).filter(o => r.noun === 'permanent' || (r.noun === 'nonland permanent' ? !o.def.isLand : r.noun === 'creature' ? (o.def.isCreature || (o.lki && o.lki.types && o.lki.types.includes && o.lki.types.includes('creature'))) : o.def.types.has(r.noun))).length; }
  if (r.what === 'fixed' && (r.upTo || r.energy || r.ticket || r.counterWords || r.typeWords || r.grouped)) return r.value;   // (T76 typeWords: Jeweled Amulet's type filed as the amount)
    // (T47 counterWords: 'a +1/+1 counter')
  if (r.what === 'count' && r.count === 'turn') return turnTally(g, r, ctx);   // P35d
  // P35e: what the step before it did (its own record; none: the step did not run, null = a gap)
  if (r.what === 'count' && r.count === 'step' && r.kindF) {
    const L0 = !ctx ? null : r.step === 'revealed' ? ctx.revealedWay || ctx.revealed : r.step === 'exiled' ? ctx.exiledWay || ctx.exiled : r.step === 'discarded' ? ctx.discarded : r.step === 'milled' ? ctx.milled : r.step === 'tapped' ? ctx.tappedWay || (ctx.src && ctx.src.sacAnyTapped) : null;   // (T326: the spell's own cost taps, Burn at the Stake: Game#cast obj.sacAnyTapped)
    const L = L0 ? [...new Set(L0)] : L0;   // house playtest A79 (Pako, Arcane Retriever): one card is counted once, however many lists of the step name it
    if (!L) return r.step === 'tapped' || r.step === 'discarded' ? 0 : null;
    const f = r.kindF; if (r.step === 'tapped') return L.filter(o => (f.sub ? (o.def.subtypes || []).some(x => String(x).toLowerCase() === f.sub) : f.types[0] === 'permanent') || (o.home || g).isCreature(o) && f.types[0] === 'creature' || (f.types[0] !== 'creature' && o.def.types.has(f.types[0]))).length;
    if (f.chosenCardType) { const ty = (ctx && ctx.chosenCardType) || (src && src.chosenCardType); return ty ? L.filter(o => o.def.types.has(String(ty).toLowerCase())).length : 0; }   // trip3 (Fertile Imagination)
    const RDI = require('./read/discard'); return L.filter(o => !Object.keys(f).length || RDI.fits(o, f)).length;
  }
  // T85: "its power / toughness" on a trigger of an Aura, Equipment or other non-creature about a creature ("when enchanted
  // creature dies, … where X is its toughness": Fruit of the First Tree; Mask of Griselbrand): the event's creature, as it
  // last existed when it has left (608.2h). (The older branch read the source's own power: 0, or nothing.)
  // online b11 (Riders of the Mark: "return it to its owner's hand. If you do, create … tokens equal to its toughness"): the source itself,
  // gone from the battlefield (not the event's other object): its power / toughness as it last existed there (608.2h)
  if (r.what === 'stat' && r.of === 'it' && r.lki && (r.stat === 'power' || r.stat === 'toughness') && src && src.def.hasPT && src.zone !== 'battlefield' && src.zone !== 'stack' && !(ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj !== src) && (r.stat === 'power' ? src.lastPower : src.lastToughness) != null) return Math.max(0, r.stat === 'power' ? src.lastPower : src.lastToughness);
  if (r.what === 'stat' && r.of === 'it' && (r.stat === 'power' || r.stat === 'toughness') && src && !src.def.hasPT && !(src.zone === 'battlefield' && (src.home || g).isCreature(src))) {
    const o = ctx && ctx.evt && ctx.evt.obj;
    if (o && o !== src && o.def && (o.def.isCreature || o.lastPower != null)) {
      if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[r.stat] || 0);
      const v = r.stat === 'power' ? o.lastPower : o.lastToughness; return v != null ? Math.max(0, v) : (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0;
    }
  }
  // A93 (Wolverine Riders: "Whenever another Elf you control enters, you gain life equal to its toughness"): a creature's trigger
  // about ANOTHER permanent: "its" is that permanent's, never the source's own
  if (r.what === 'stat' && r.of === 'it' && (r.stat === 'power' || r.stat === 'toughness') && src && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj !== src && ctx.evt.obj.def) {
    const tr = (ctx.triggerRec && ctx.triggerRec.a && ctx.triggerRec.a.trigger) || (ctx.rec && ctx.rec.a && ctx.rec.a.trigger), o = ctx.evt.obj;
    if (tr && tr.subject && tr.subject.other === true && !tr.subject.or_self && (o.def.isCreature || o.lastPower != null || (o.zone === 'battlefield' && (o.home || g).isCreature(o)))) {
      if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[r.stat] || 0);
      const v = r.stat === 'power' ? o.lastPower : o.lastToughness; return v != null ? Math.max(0, v) : (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0;
    }
  }
  // e3e415 (Blood Lust: "Otherwise, it gets +4/-X until end of turn, where X is its toughness minus 1"): on a spell with one target
  // creature, "its" is that creature's (as 'mv' below)
  if (r.what === 'stat' && r.of === 'it' && (r.stat === 'power' || r.stat === 'toughness') && src && !src.def.hasPT && !(src.zone === 'battlefield' && (src.home || g).isCreature(src)) && !(ctx && ctx.evt && ctx.evt.obj) && ctx && ctx.aimed && ctx.aimed.length === 1 && ctx.aimed[0] && ctx.aimed[0].def && ctx.aimed[0] !== src && ctx.aimed[0].zone === 'battlefield') { const o = ctx.aimed[0]; return Math.max(0, (o.home || g).chars(o)[r.stat] || 0); }
  // e3 (Kry Shield): "That creature gets +0/+X …, where X is its mana value" on a non-creature's ability: the creature the step before targeted
  if (r.what === 'stat' && r.of === 'it' && r.stat === 'mv' && src && !(src.zone === 'battlefield' && (src.home || g).isCreature(src)) && ctx && ctx.aimed && ctx.aimed.length === 1 && ctx.aimed[0] && ctx.aimed[0].def && ctx.aimed[0] !== src) return ctx.aimed[0].def.mv || 0;
  // T85: 'the amassed Army's power' (Surrounded by Orcs): the Army the amass before it put counters on (effects.js ctx.amassed)
  if (r.what === 'stat' && r.of === 'amassed') { const o = ctx && ctx.amassed; if (!o) return null; if (o.zone !== 'battlefield') return r.stat === 'power' ? (o.lastPower || 0) : (o.lastToughness || 0); const ch = (o.home || g).chars(o); return Math.max(0, ch[r.stat] || 0); }
  // P35e: 'the discarded card's mana value', 'the sacrificed artifact's mana value' (as it last existed, 608.2h)
  if (r.what === 'stat' && (r.of === 'discarded' || r.of === 'sacrificed')) {
    const o = r.of === 'discarded' ? (ctx && ctx.discarded && ctx.discarded[ctx.discarded.length - 1]) || (ctx && ctx.evt && ctx.evt.event === 'discard' && ctx.evt.obj) || (ctx && ctx.src && ctx.src.costDiscarded && ctx.src.costDiscarded[ctx.src.costDiscarded.length - 1]) : ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor));
    // T326: the sacrifice before it took nothing (effects.js ctx.sacrificedAll []): no sacrificed creature, 0 (Xathrid Demon)
    if (!o && r.of === 'sacrificed' && ctx && Array.isArray(ctx.sacrificedAll) && !ctx.sacrificedAll.length) return 0;
    if (!o) return null;
    if (r.stat === 'mv') return mvNow(o);
    if (r.stat === 'power') return o.lastPower != null ? o.lastPower : o.def.basePower || 0;
    return o.lastToughness != null ? o.lastToughness : o.def.baseToughness || 0;
  }
  // T6: a creature an earlier step or the event took, as it last existed (608.2h): the dies event's creature, the last card the
  // exile before it exiled (none exiled: 0), the permanent the destroy / exile before it took (else its target)
  // T6: per player (ctx.tpNow), the creature the exile before it took from that player (last known controller, Game#move lki.g)
  if (r.what === 'stat' && r.of === 'theyExiled') {
    const tp = ctx && ctx.tpNow, h = tp ? (tp.self ? g : tp.opp && tp.opp.game) : null;
    if (!h) return null;
    const o = ((ctx.exiled || ctx.last) || []).find(x => x && x.def && x.lki && x.lki.g === h);
    if (!o) return 0;
    if (r.stat === 'mv') return mvNow(o);
    return Math.max(0, (r.stat === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness)) || 0);
  }
  // T253: "where X is that creature's power" in a trigger whose ability has no earlier object (no target, nothing removed or made
  // yet): the creature the trigger event is about, as it last existed (One with the Kami's dies trigger)
  // c5c34c (Canopy Gargantuan): "put … on each other creature you control equal to that creature's toughness": the one being
  // counted (effects.js put_counter perObj, ctx.perObj)
  if (r.what === 'stat' && r.of === 'that' && ctx && ctx.perObj && ctx.perObj.def && r.stat !== 'mv') { const o = ctx.perObj; if (o.zone !== 'battlefield') return null; return Math.max(0, (o.home || g).chars(o)[r.stat]); }
  const thatEvt = r.what === 'stat' && r.of === 'that' && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.def && !ctx.removed && !(ctx.removedAll && ctx.removedAll.length) && !(ctx.last && ctx.last.length) && !(ctx.picked && ctx.picked.size)
    && !ctx.sacrificed && !ctx.sacrificedAll && !ctx.discarded && !ctx.exiled && !ctx.exiledWay && !ctx.milled && !ctx.revealed && !ctx.tookNone;   // (e2: tookNone, a step whose own object was none: O-Kagachi's empty choice)   // T297: the ability's own object (a sacrifice / discard, even of nothing) is "that creature", not the event's
  // c5c34c (Calibrated Blast): "damage equal to that card's mana value" after "reveal cards … until you reveal a nonland card": the card
  // it found (effects.js ctx.revealHit), when nothing later took its place
  if (r.what === 'stat' && r.of === 'that' && !thatEvt && ctx && ctx.revealHit && ctx.revealHit.def && !ctx.removed && !(ctx.last && ctx.last.length) && /\bthat card'?s\b/.test(String(r.words || ''))) {
    const o = ctx.revealHit; if (r.stat === 'mv') return mvNow(o);
    return Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0); }
  // c5c34c (Industrial Advancement "you may sacrifice a creature. If you do, look at the top X cards of your library, where X is that
  // creature's mana value"): the creature the sacrifice took (effects.js runList ctx.sacrificed)
  if (r.what === 'stat' && r.of === 'that' && ctx && ctx.sacrificed && ctx.sacrificed.def && !ctx.removed && !(ctx.last && ctx.last.length) && /\bthat creature'?s\b/.test(String(r.words || '')) && /\byou may sacrifice an? [a-z ]+?\. if you do\b/i.test(String((ctx.src && ctx.src.def && ctx.src.def.text) || ''))) { const o = ctx.sacrificed;   // (Altar of the Wretched: "where X is that creature's power", as it last existed)
    if (r.stat === 'mv') return mvNow(o); if (r.stat === 'power' || r.stat === 'toughness') { const v = r.stat === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness); return Math.max(0, +v || 0); } }
  // c5c34c (Summon: Kujata III "Discard a card, then draw two cards. When you discard a card this way, this creature deals damage equal
  // to that card's mana value to each opponent"): the card the discard discarded (ctx.discarded), the draw between taking none
  if (r.what === 'stat' && r.of === 'that' && r.stat === 'mv' && ctx && ctx.discarded && ctx.discarded.length && !ctx.removed && !(ctx.removedAll && ctx.removedAll.length) && /\bthat card'?s\b/.test(String(r.words || '')) && /\bwhen you discard a card this way\b/i.test(String((ctx.src && ctx.src.def && ctx.src.def.text) || ''))) { const o = ctx.discarded[ctx.discarded.length - 1]; return (o && o.def && o.def.mv) || 0; }
  // c5c34c (Energy Tap): "Tap target untapped creature you control. If you do, add … equal to that creature's mana value": the one
  // object the ability targeted, when no step since took or made another (no trigger event object either)
  // b75 (Thickest in the Thicket: "When this enchantment enters, put X +1/+1 counters on target creature, where X is that creature's
  // power"): the event's object is the source itself, no creature, so "that creature" is still the one it targeted
  if (r.what === 'stat' && r.of === 'that' && !thatEvt && ctx && !(ctx.evt && ctx.evt.obj && !(ctx.evt.obj === ctx.src && ctx.src.def && !ctx.src.def.types.has('creature'))) && ctx.picked && ctx.picked.size && !ctx.removed && !(ctx.removedAll && ctx.removedAll.length) && !(ctx.last && ctx.last.length) && /\bthat creature'?s\b/.test(String(r.words || ''))) {
    const pk = [...new Set([...ctx.picked.values()].flat().filter(x => x && x.def))];
    if (pk.length === 1) { const o = pk[0]; if (r.stat === 'mv') return mvNow(o); if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[r.stat]); return Math.max(0, (r.stat === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness)) || 0); } }
  // b66 (Reanimate into Grafdigger's Cage: "Put target creature card from a graveyard onto the battlefield under your control. You lose
  // life equal to its mana value."): the card stayed where it was; the life is still lost, by the one card the spell targeted
  if (r.what === 'stat' && r.of === 'that' && r.stat === 'mv' && !thatEvt && ctx && ctx.picked && ctx.picked.size && !ctx.removed && !(ctx.removedAll && ctx.removedAll.length) && !(ctx.last && ctx.last.length) && /\bthat card'?s\b/.test(String(r.words || ''))) {
    const pk = [...new Set([...ctx.picked.values()].flat().filter(x => x && x.def))];
    if (pk.length === 1) return mvNow(pk[0]); }
  if (r.what === 'stat' && (['died', 'exiledWay', 'thatPerm', 'beheld'].includes(r.of) || thatEvt)) {
    let o = null;
    if (r.of === 'beheld') o = ctx && ctx.src && (ctx.src.revealed || ctx.src.beheld);
    else if (r.of === 'died' || thatEvt) o = ctx && ctx.evt && ctx.evt.obj;
    else if (r.of === 'exiledWay') { const L = ctx && (ctx.exiledWay || ctx.exiled); if (!L || !L.length) return 0; o = L[L.length - 1]; }
    else { o = ctx && (ctx.removed || (ctx.removedAll && ctx.removedAll[ctx.removedAll.length - 1]) || (ctx.last && ctx.last[0]));
      if (!o && ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || [])[0]; if (x && x.def) { o = x; break; } }
      // (a403: Joven and Chandler, "whenever an artifact is put into a graveyard from the battlefield, put … equal to that artifact's mana
      // value"): with nothing the ability took or targeted, the trigger's own object
      if (!o && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.def) o = ctx.evt.obj; }
    if (!o || !o.def) return null;
    if (r.stat === 'mv') return mvNow(o);
    if (o.zone === 'battlefield') { const ch = (o.home || g).chars(o); return Math.max(0, ch[r.stat]); }
    const v = r.stat === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness);
    return Math.max(0, v || 0);
  }
  // T255: "that card's toughness" / "the milled card's mana value" / "the card's mana value": the card the step before acted on
  // (the milled card for "milled", the exiled one for "exiled", else the last moved / revealed / milled / exiled / discarded /
  // removed card), as it last existed (608.2h); a creature card off the battlefield has its printed power and toughness
  // e3 (Necropolis): "the exiled card's mana value" of an ability whose cost exiled it (no exile step of its own): the cost's card (ctx.exiledWay / ctx.costGyExiled)
  { const cx = ctx && [].concat(ctx.exiledWay || [], ctx.costGyExiled || []).filter(o => o && o.def);
  if (r.what === 'stat' && r.of === 'card' && !r.stepStat && /\bexiled\b/.test(String(r.words || '')) && cx && cx.length && !(ctx.exiled && ctx.exiled.length)) {
    const o = cx[cx.length - 1];
    if (r.stat === 'mv') return mvNow(o);
    return Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0);
  } }
  if (r.what === 'stat' && r.stepStat) {
    const end = a => (a && a.length ? a[a.length - 1] : null), w = String(r.words || ''), c = ctx || {};
    const o = /\bmilled\b/.test(w) ? end(c.milled) : /\bexiled\b/.test(w) ? end(c.exiled) || (c.last && c.last[0])
      : (c.last && c.last[0]) || (c.revealed && c.revealed[0]) || end(c.milled) || end(c.exiled) || end(c.discarded) || c.removed || end(c.removedAll);
    if ((!o || !o.def) && c.tookNone) return 0;   // e2: the step before took no card (O-Kagachi's empty choice): X is 0
    if (!o || !o.def) return null;
    if (r.stat === 'mv') return mvNow(o);
    if (o.zone === 'battlefield') return Math.max(0, (o.home || g).chars(o)[r.stat] || 0);
    const v = r.stat === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness);
    return Math.max(0, v || 0);
  }
  // T6: the spell's mana value minus the mana spent to cast it (Ancient Cellarspawn; never below 0)
  // T180: N minus the targeted player's counters of that kind ("fewer than nine poison counters … equal to the difference")
  if (r.what === 'diff' && r.of === 'evtPowGap') { const d = evtPowGap(g, ctx, ctx && ctx.src); return d == null ? null : Math.max(0, d); }   // T326 (Drizzt Do'Urden)
  if (r.what === 'diff' && r.of === 'tpCounters') { const p = g.targetOpp(); return p ? Math.max(0, r.n - playerCounters(p, r.kind)) : null; }
  if (r.what === 'diff' && r.of === 'discoverGap') { const o = ctx && ctx.discovered; if (!o || !o.def) return null; return Math.max(0, (r.n || 0) - (o.def.mv || 0)); }   // T175: Hit the Mother Lode
  if (r.what === 'diff' && r.of === 'spentMv') { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def) return null; return Math.max(0, (o.def.mv || 0) - (o.manaSpent || 0)); }
  // T6: the creature's power minus its base power (Sovereign Okinec Ahau: the repeat's creature, ctx.eachObj)
  // T85: the difference between its power and toughness (Doran: the attacking or blocking creature the trigger is about, else the source)
  if (r.what === 'diff' && r.of === 'lostGap') { const p = ctx && ctx.evt && (ctx.evt.opp || ctx.evt.player || ctx.evt.victim); const h = p && (p.game || (p.you ? p : null)); if (!h || !h.lostThisTurn) return null; return Math.max(0, r.n - h.lostThisTurn()); }   // T191 (Lolth's emblem)
  if (r.what === 'diff' && r.of === 'ptGap') { const e0 = ctx && ctx.evt && ctx.evt.obj; const o = e0 && e0.zone === 'battlefield' && (e0.home || g).isCreature(e0) ? e0 : src; if (!o || o.zone !== 'battlefield') return null; const ch = (o.home || g).chars(o); return Math.abs(ch.power - ch.toughness); }
  if (r.what === 'diff' && r.of === 'lifePair') { const ps = ctx && ctx.exchanged; if (!ps) return null; if (ps.length !== 2) return 0; const lf = s => (s === g ? g.you.life : s.life); return Math.abs(lf(ps[0]) - lf(ps[1])); }   // T326 (Profane Transfusion)
  if (r.what === 'diff' && r.of === 'spellCardMv') { const sp = ctx && ctx.evt && ctx.evt.obj, c = [].concat((ctx && ctx.last) || []).filter(o => o && o.def && !o.def.types.has('land') && o !== sp).pop(); if (!sp || !sp.def || !c) return null; return Math.abs((sp.def.mv || 0) - (c.def.mv || 0)); }   // Lady Loki
  if (r.what === 'diff' && r.of === 'baseGap') { const o = ctx && ctx.eachObj; if (!o || o.zone !== 'battlefield') return null; return Math.max(0, (o.home || g).chars(o).power - (o.def.basePower || 0)); }
  // T6: the targeted creature's power minus this creature's (Conformer Shuriken: the tap's target, the ability's own creature)
  if (r.what === 'diff' && r.of === 'powerGap') {
    let t = null; if (ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || []).find(o => o && o.def && o !== src); if (x) { t = x; break; } }
    if (!t || !src || t.zone !== 'battlefield' || src.zone !== 'battlefield') return 0;
    return Math.max(0, (t.home || g).chars(t).power - (src.home || g).chars(src).power);
  }
  // T6: the total mana value of the spells you cast this turn (Game#cast castLog), "other": not this spell itself
  if (r.what === 'castMaxMv') return (g.you.castLog || []).filter(c => !r.types || (c.def && r.types.some(t => c.def.types.has(t)))).reduce((k, c) => Math.max(k, c.mv || 0), 0);   // T326 (Rootha)
  if (r.what === 'castMv') return (g.you.castLog || []).filter(c => !(r.other && src && c.obj === src)).reduce((k, c) => k + (c.mv || 0), 0);
  // T6: the cards the ability exiled still in exile (Dragonhawk's delayed damage: what was played from there is gone), N each
  if (r.what === 'stillExiled') return ((ctx && ctx.exiled) || []).filter(o => o && o.zone === 'exile').length * r.per;
  // T6: "Roll two dN and choose one result … that result … the other result" (Reckless Endeavor): rolled once as it resolves
  // (effects.js rollDiceN: roll triggers, advantage), its controller choosing which is "that result" (pilot.chooseEndeavor)
  // e2 (Pair o' Dice Lost): the dice rolled once as it resolves (effects.js rollDiceN: roll triggers), their total
  if (r.what === 'diceSum') {
    if (!ctx || ctx.announcing) return null;
    if (!resolvingNow(g)) return r.n * (r.sides + 1) / 2;   // (house A47: no die is rolled while a card is only being weighed)
    let base = ctx; while (Object.getPrototypeOf(base) && Object.getPrototypeOf(base) !== Object.prototype) base = Object.getPrototypeOf(base);
    if (base.diceSum == null) { const pre = Array.isArray(ctx.dice) && ctx.dice.length === r.n ? ctx.dice : null; const rs = pre || require('./effects').rollDiceN(g, r.n, r.sides, ctx); base.diceSum = rs.reduce((k, v) => k + v, 0); if (!pre) g.note(`    rolled ${rs.join(' and ')}: ${base.diceSum}`); }   // (the ability's own roll before it, ctx.dice, when there is one)
    return base.diceSum;
  }
  if (r.what === 'chosen_diff') {   // e2 (Spry and Mighty): the two creatures chosen (the pump's two picks); fewer than two: no difference
    if (!ctx || ctx.announcing) return null;
    let two = null; if (ctx.picked) for (const v of ctx.picked.values()) { const xs = [].concat(v || []).filter(y => y && y.def && !y.kind); if (xs.length === 2) { two = xs; break; } }
    if (!two) return 0;
    const pw = o => { const H = o.home || g; return o.zone === 'battlefield' ? H.chars(o)[r.stat] || 0 : o.lastPower || 0; };
    return Math.abs(pw(two[0]) - pw(two[1]));
  }
  if (r.what === 'endeavor') {
    if (!ctx || ctx.announcing) return null;
    // house playtest A47 (Reckless Endeavor in hand): the pilot weighing the uncast card worked this amount out, and the two d12 were
    // really rolled each time ("whenever you roll" triggers made Mr. House 42 Robots from a spell never cast). Dice are rolled
    // only while a spell or ability is resolving (Table#run resolveOpen); a card being weighed gets the average
    if (!resolvingNow(g)) return (r.sides + 1) / 2;
    let base = ctx; while (Object.getPrototypeOf(base) && Object.getPrototypeOf(base) !== Object.prototype) base = Object.getPrototypeOf(base);   // (the resolution's own ctx: the amount may be worked out on a child of it)
    if (!base.endeavor) {
      const [a, b] = require('./effects').rollDiceN(g, 2, r.sides, ctx);
      const first = g.pilot.chooseEndeavor ? g.pilot.chooseEndeavor(g, ctx, a, b) !== false : a >= b;
      base.endeavor = first ? [a, b] : [b, a];
      g.note(`    rolled ${a} and ${b}: chose ${base.endeavor[0]}, the other is ${base.endeavor[1]}`);
    }
    return base.endeavor[r.which === 'other' ? 1 : 0];
  }
  // T6: '2ˣ': X as paid
  // T198: "the greatest power among creature cards exiled this way" (Szat's Will), "for each card of the chosen color exiled this
  // way" (Oona), "the total mana value of permanents destroyed this way" (Convert to Slime: those gone from the battlefield)
  if (r.what === 'wayAmt') {
    const card = o => (o && o.stolen && o.stolen.card) || o;
    const exL = () => { const L = ((ctx && ctx.exiled) || []).concat((ctx && ctx.exiledBorrowed) || []); return [...new Set(L.length ? L : (ctx && ctx.exiledWay) || [])].filter(o => o && o.zone === 'exile' && o.def); };   // (an opponent's card: the borrowed copy, Game#borrow)
    if (r.k === 'exiledMaxPow') return Math.max(0, ...exL().filter(o => o.def.types.has('creature')).map(o => o.def.basePower || 0));
    if (r.k === 'exiledChosen') { const c = (ctx && ctx.chosenColor) || (src && src.chosenColor); return c ? exL().filter(o => (o.def.colors || []).includes(c)).length : 0; }
    if (r.k === 'destroyedMv') { const L = [...new Set((ctx && ctx.removedAll) || [])]; return L.filter(o => o && o.zone !== 'battlefield').reduce((n, o) => n + ((card(o).def && card(o).def.mv) || 0), 0); }
    if (r.k === 'destroyedCtls') return ctx && ctx.diedCtl ? new Set(ctx.diedCtl.values()).size : 0;   // twin (Shai-Hulud): who controlled each as it was destroyed (603.10a)
    if (r.k === 'counteredN') return (ctx && ctx.counteredN) || 0;
    if (r.k === 'destroyedPow') { const L = [...new Set((ctx && ctx.removedAll) || [])]; return L.filter(o => o && o.zone !== 'battlefield' && o.def && o.def.types.has('creature')).reduce((n, o) => n + Math.max(0, o.lastPower != null ? o.lastPower : o.def.basePower || 0), 0); }   // T326 (Angrath: as they last existed)
    return null;
  }
  if (r.what === 'enterLife') return src && src.zone === 'battlefield' ? (src.enterLifePaid || 0) : 0;   // c5 (Minion of the Wastes, read/amount.js)
  if (r.what === 'cmdMv') {   // T194 (read/amount.js): a player's commanders on the battlefield or in the command zone
    let h = (src && src.home) || g; if (r.whose === 'player') { const p = ctx && ctx.tpNow; h = p ? (p.self ? g : p.opp && p.opp.game) : null; }
    if (!h) return null;
    return Math.max(0, ...[h.commander, h.commander2].filter(o => o && (o.zone === 'battlefield' || o.zone === 'command')).map(o => { const d = o.frontDef || (o.shape ? o.shape.def0 : o.def); return (d && d.mv) || 0; }));
  }
  if (r.what === 'suspTime') { const src = ctx && ctx.src, h = (src && src.home) || g; return h.you.exile.filter(o => h.suspendedNow(o)).length + h.bf.filter(o => o.zone === 'battlefield' && (o.home || h) === h && !(r.other && o === src) && ((o.counters || {}).time || 0) > 0).length; }   // T326 (read/amount.js)
  if (r.what === 'equipMaxMv') { const src = ctx && ctx.src; return src ? Math.max(0, ...(src.home || g).bf.filter(o => o.attachedTo === src && o.def.isEquipment).map(o => o.def.mv || 0)) : 0; }   // T326 (Tetsuo, Imperial Champion)
  if (r.what === 'exileMaxMv') return Math.max(0, ...(g.table ? g.table.games : [g]).flatMap(h => h.you.exile.map(o => { const d = o.frontDef || o.def; return o.faceDown ? 0 : (d && d.mv) || 0; })));   // T99 (Ulamog, the Defiler; a face-down card's mana value is 0, 708.2)
  if (r.what === 'pow2') { const x = ctx && ctx.x != null ? ctx.x : src && src.paidX != null ? src.paidX : null; return x == null ? null : Math.pow(2, Math.max(0, x)); }
  // T6: the player the effect is about (ctx.tpNow; effects.js lifeAmount sets it per seat for 'perPlayer' amounts)
  // T216 (read/amount.js 'chosenCards'): the chosen player's cards in a zone; no player chosen (not on the battlefield) counts 0
  if (r.what === 'count' && r.count === 'chosenCards') { const P = src && src.chosenPlayer, h = P && (P.game || P); if (!h || !h.you) return 0; return h.you[r.zone].filter(o => !r.cardType || o.def.types.has(r.cardType)).length; }
  if (r.what === 'count' && (r.count === 'tpCards' || r.count === 'attackingThem')) {
    const p = ctx && ctx.tpNow; if (!p) return null;
    if (r.count === 'tpCards') { const h = p.self ? g : p.opp && p.opp.game; if (!h) return null; const tk = g.table ? g.table.turnId() : g.turnKey;
      return h.you[r.zone].filter(o => (!r.cardType || (r.cardType === 'nonland' ? !o.def.isLand : o.def.types.has(r.cardType))) && (!r.fromBf || o.gyFromBf === tk)).length; }   // (T326 nonland / fromBf: read/amount.js)
    const opp = p.self ? null : p.opp; if (!opp) return 0;   // you are not attacked by your own creatures
    return g.bf.filter(o => o.attacking && g.isCreature(o) && g.attackPlan && g.attackPlan.get(o) === opp).length;
  }
  // T47 (read/amount.js ppFamily): the player the effect is about (ctx.tpNow, else the event's player), or the controller of
  // the creature the ability targets (else the event's creature, as it last existed)
  if (r.what === 'count' && r.count === 'pp') {
    let h = null;
    if (r.who === 'thatCtl') {
      let o = null; if (ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || []).find(y => y && y.def); if (x) { o = x; break; } }
      if (!o && ctx && ctx.evt) o = ctx.evt.obj;
      if (!o || !o.def) return null;
      h = o.zone === 'battlefield' ? (o.home || g) : (o.lki && o.lki.g) || o.home || null;
    } else if (r.who === 'all') { const hs = g.table ? g.table.games.filter(x => !x.eliminated) : [g]; if (r.zone === 'graveyard') return hs.reduce((k, x) => k + x.you.graveyard.filter(o => ppFits(x, o, r.nn, src)).length, 0); return hs.reduce((k, x) => k + x.bf.filter(o => !(r.other && o === src) && ppFits(x, o, r.nn, src)).length, 0); }
    else if (r.who === 'you') h = g;
    else { const p = ctx && ctx.tpNow; h = p ? (p.self ? g : p.opp && p.opp.game) : ctx && ctx.evt && ctx.evt.opp && ctx.evt.opp.game;
      // mix16 (Mana Cache "at the beginning of each player's end step … that player controls" on its controller's own end step): the
      // event's player is the controller (an event of its own: no evt.opp)
      if (!h && !p && ctx && ctx.evt && !ctx.evt.opp && ctx.evt.controller === 'you' && ctx.trigger && !(ctx.tpPick && ctx.tpPick.size)) h = g;   // (not when the ability targets a player: The Motherlode)
      // T326: no player of its own and no event: the one target player the ability picked ("Target player reveals their hand.
      // You gain life equal to the number of cards in that player's hand", Search Warrant)
      if (!h && !p && ctx && !ctx.evt && !ctx.announcing && ctx.tpPick && ctx.tpPick.size) { const ps = [...new Set(ctx.tpPick.values())]; if (ps.length === 1) h = ps[0].self ? g : ps[0].opp && !ps[0].opp.dead ? ps[0].opp.game : null; } }
    if (!h) return null;
    if (h.eliminated) return 0;
    if (r.zone !== 'battlefield') return h.you[r.zone].filter(o => (!r.cardType || o.def.types.has(r.cardType)) && (!r.cardTypes || r.cardTypes.some(t => o.def.types.has(t))) && (!r.nn || ppFits(h, o, r.nn, src))).length;
    return h.bf.filter(o => !(r.other && o === src) && ppFits(h, o, r.nn, src)).length;
  }
  // T47: a sum of two parts (read/amount.js sumPart), each counted as its own amount
  // (t326 Triumphant Chomp: "2 or the greatest power among Dinosaurs you control, whichever is greater": a part ownAmount has no
  // branch for ('among' over permanents) is the quantity of its own words, as it is read alone)
  if (r.what === 'sum') { if (r.unread) return null; let k = 0; for (const [i, p] of r.parts.entries()) { let v = ownAmount(g, p, ctx); if (v == null && p && p.words && !/whichever/i.test(p.words)) v = quantity(g, { kind: 'variable', formula: p.words }, ctx, null); if (v == null) return null; k = r.agg === 'max' ? (i ? Math.max(k, v) : v) : k + (r.neg && r.neg[i] ? -v : v); } return k; }   // (T310 agg 'max': 'whichever is greater')   // (T79 neg: '<count> minus <count>')
  // T47: the distinct values among permanents (ppFamily nouns): mana values, powers, colours, card types, basic land types
  // e3 (Kianne): the different mana values among the nonland cards you own in exile with that kind of counter on them
  if (r.what === 'count' && r.count === 'exile_ctr_mv') return new Set(g.you.exile.filter(o => !o.def.isLand && ((o.counters || {})[r.kind] || 0) > 0 && !(o.home && o.home !== g)).map(o => o.def.mv || 0)).size;
  if (r.what === 'count' && r.count === 'distinct') {
    let h = g; if (r.who !== 'you') { const p = ctx && ctx.tpNow; h = p ? (p.self ? g : p.opp && p.opp.game) : ctx && ctx.evt && ctx.evt.opp && ctx.evt.opp.game; }
    if (!h) return null;
    const os = h.bf.filter(o => !(r.other && o === src) && ppFits(h, o, r.nn, src)), vs = new Set();
    for (const o of os) {
      if (r.key === 'mv') vs.add(o.def.mv || 0);
      else if (r.key === 'power' || r.key === 'toughness') { if (h.isCreature(o)) vs.add(h.chars(o)[r.key]); }
      else if (r.key === 'colour') for (const c of o.def.colors || []) vs.add(c);
      else if (r.key === 'type') for (const t of o.def.types) { if (['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker', 'kindred'].includes(t)) vs.add(t); }
      else for (const st of subsOf(h, o)) { if (BASIC_TYPES.has(st)) vs.add(st); }
    }
    return vs.size;
  }
  // T47: the colours of the cast event's spell, or of the permanent the step before took (as it last existed)
  if (r.what === 'colours') {
    let o = null;
    if (r.of === 'castSpell') o = ctx && ctx.evt && ctx.evt.obj;
    else { o = ctx && (ctx.removed || (ctx.removedAll && ctx.removedAll[ctx.removedAll.length - 1]) || (ctx.last && ctx.last[0])); if (!o && ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || [])[0]; if (x && x.def) { o = x; break; } }
      // T267 (moved here by T297): "+1/+1 for each of its colors" in a static or a pump (Knight of New Alara, Might of the Nephilim):
      // with nothing taken before it, the creature it is about (ctx.obj; Game#recolor rewrites o.def, never chars())
      if (!o && ctx && ctx.obj && ctx.obj.def) o = ctx.obj; }
    if (!o || !o.def) return null;
    return new Set((o.def.colors || []).filter(c => 'WUBRG'.includes(c))).size;
  }
  // T47: cards / permanents with a name ('cards named Life Burst in each graveyard', 'creatures you control named …')
  if (r.what === 'count' && r.count === 'named') {
    const hs = r.whose === 'you' ? [g] : g.table ? g.table.games.filter(h => !h.eliminated) : [g];
    const nm = String(r.name).toLowerCase();
    // T326 (Diligent Farmhand): "If this card is in a graveyard, effects from spells named Muscle Burst count it as a card named
    // Muscle Burst": counted in a graveyard when the count is that spell's
    const asName = o => r.zone === 'graveyard' && !r.cardType && !!(ctx && ctx.src && ctx.src.def && String(ctx.src.def.name).toLowerCase() === nm && (ctx.src.zone === 'stack' || ctx.src.def.types.has('instant') || ctx.src.def.types.has('sorcery')))
      && new RegExp('\\bif this card is in a graveyard, effects from spells named ' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' count it as a card named ', 'i').test(String(o.def.text || ''));
    const fits = o => (String(o.def.name).toLowerCase() === nm || asName(o)) && (!r.cardType || (r.cardType === 'creature' && r.zone === 'battlefield' ? (o.home || g).isCreature(o) : o.def.types.has(r.cardType)));
    return hs.reduce((k, h) => k + (r.zone === 'battlefield' ? h.bf : h.you[r.zone]).filter(fits).length, 0);
  }
  // T26 (read/amount.js t26 families)
  if (r.t26 && r.count === 'libYou') return g.you.library.length;
  // T326 (Smoky Lounge // Misty Salon): the unlocked doors of the Rooms this player controls (709.5): both of a fully unlocked Room,
  // else the one it was cast as (the same reading as 'room_door_names')
  if (r.t26 && r.count === 'unlockedDoors') return g.bf.filter(o => o.def && !o.phasedOut && (o.def.isRoom || (o.unlocked && o.frontDef && o.frontDef.isRoom))).reduce((n, o) => n + (o.unlocked ? 2 : 1), 0);
  if (r.t26 && r.count === 'pairSpent') { const o = ctx && ctx.src; return o && o.wasCast && Array.isArray(o.spentAs) ? Math.floor(o.spentAs.filter(c => c === r.colour).length / 2) : 0; }   // c5 (Bladecoil Serpent: read/amount.js)
  if (r.t26 && r.count === 'markedIt') { const o = ctx && ctx.picked ? [...ctx.picked.values()].flat().find(x => x && x.def && x.zone === 'battlefield') : null; return o ? o.damage || 0 : null; }   // c5 (Whipkeeper: read/amount.js)
  if (r.t26 && r.count === 'subSpent') { const o = ctx && ctx.src; return o && o.wasCast ? (o.manaFromSub || {})[r.sub] || 0 : 0; }   // c5 (Bat Colony: read/amount.js)
  if (r.t26 && r.count === 'treasureSpent') { const o = ctx && ctx.src; return o && (o.wasCast || ctx.spell) ? o.treasureMana || 0 : 0; }   // (t326 Spoils of the Hunt: a resolving instant or sorcery, ctx.spell)   // e2 (Marut: read/amount.js)
  if (r.t26 && r.count === 'manaLostWay') return (ctx && ctx.manaLostWay) || 0;   // e3 (Pygmy Hippo: read/amount.js)
  if (r.t26 && r.count === 'cuSpentOf') { const o = ctx && ctx.src; return o && Array.isArray(o.cuSpent) ? o.cuSpent.filter(u => [...u].some(c => r.colours.includes(c))).length : 0; }   // e3 (Balduvian Fallen: read/amount.js)
  if (r.t26 && r.count === 'snowSpent') { const o = ctx && ctx.src; return o && o.spentSnow ? o.spentSnow.length : 0; }
  // T22 (read/amount.js t22 families)
  if (r.t22) {
    const all = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
    if (r.count === 'attackingYou') return all.reduce((k, h) => k + h.bf.filter(o => o.attacking && h.isCreature(o) && h.attackPlan && (p => p && (p.game === g || p === g))(h.attackPlan.get(o))).length, 0);
    if (r.count === 'beingAttacked') { const T = g.table, ag = g.combat ? g : T && T.active && T.active.combat ? T.active : null; if (!ag) return 0; return new Set(ag.combat.attackers.filter(o => o.zone === 'battlefield' && o.attacking && o.defending && o.defending.game && !(ag.walkerPlan && ag.walkerPlan.has(o))).map(o => o.defending.game)).size; }   // T201
    if (r.count === 'fewerThanYou') { const k = h => h.bf.filter(o => o.zone === 'battlefield' && (r.noun === 'creature' ? h.isCreature(o) : o.def.types.has(r.noun))).length; const mine = k(g); return all.filter(h => h !== g && k(h) < mine).length; }   // T212
    if (r.count === 'moreThanYou') { const k = h => h.bf.filter(o => o.zone === 'battlefield' && (r.noun === 'creature' ? h.isCreature(o) : o.def.types.has(r.noun))).length; const mine = k(g); return all.filter(h => h !== g && k(h) >= mine + r.by).length; }   // T201
    if (r.count === 'diedCounters') { const o = ctx && ctx.evt && ctx.evt.obj; if (!o) return null; const cs = o.zone === 'battlefield' ? o.counters : o.lastCounters; return Object.values(cs || {}).reduce((a, b) => a + (b > 0 ? b : 0), 0); }
    if (r.count === 'excessWay') return ctx && ctx.excessDealt != null ? ctx.excessDealt : 0;
    if (r.count === 'oppMaxDrawn') return Math.max(0, ...g.livingOpps().map(p => (p.game && p.game.you.drawnThisTurn) || 0));   // trip3 (Thought Sponge)
    if (r.count === 'drewWho') {   // T299 (Cut a Deal)
      if (ctx && ctx.drewWhoWay) return new Set(ctx.drewWhoWay.filter(h => !r.opp || h !== g)).size;
      // (mix401 g2, Cut a Deal held at 0 cards in hand for turns: "each opponent draws a card, then you draw a card for each opponent who
      // drew a card this way" weighed before the draw, the count 0): announced, the players living who would draw (opponents, or all)
      if (ctx && ctx.announcing && g.table) { const hs = g.table.games.filter(h => !h.eliminated); return r.opp ? hs.filter(h => h !== g).length : hs.length; }
      return 0;
    }
    if (r.count === 'toGyWay') return ctx && ctx.toGyWay != null ? ctx.toGyWay : 0;
    if (r.count === 'gyWayKind') { const rec = (ctx && (ctx.wentToGy || (ctx.died && ctx.died.filter(o => o.zone === 'graveyard')))) || []; const k = r.kind; const T = ['land', 'creature', 'artifact', 'enchantment', 'permanent'];   // t326 (Volcanic Eruption)
      return rec.filter(o => o && o.def && o.zone === 'graveyard' && (k === 'permanent' ? true : T.includes(k) ? o.def.types.has(k) : (o.def.subLc || []).includes(k))).length; }
    if (r.count === 'batchTypes') { const ev = ctx && ctx.evt; if (!ev || !ev.obj) return null; const cs = ev.batch && ev.batch.events ? ev.batch.events.map(x => x.obj).filter(Boolean) : [ev.obj];   // T222
      return ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].filter(t => cs.some(o => o.def && o.def.types.has(t))).length; }
    if (r.count === 'lookedLeft') return ctx && ctx.revealed ? ctx.revealed.filter(o => o.zone === 'library').length : null;   // T222
    if (r.count === 'toHandWay') return ctx && ctx.toHandWay ? ctx.toHandWay.length : 0;   // T222
    if (r.count === 'handWay') return ctx && ctx.handWay ? ctx.handWay.length : 0;   // T203
    if (r.count === 'bouncedWay') return ctx && ctx.bouncedWay ? ctx.bouncedWay.length : 0;   // T326 (effects.js bounce)
    if (r.count === 'manifestedWay') return ctx && ctx.manifestedWay != null ? ctx.manifestedWay : 0;   // T180
    if (r.count === 'enteredTurn') return g.turnLog('perm').filter(x => (!r.nontoken || !(x.obj && x.obj.isToken)) && r.types.some(t => x.def.types.has(t))).length;
    if (r.count === 'discardedPlayers') return (g.table ? g.table.games : [g]).filter(h => !h.eliminated && h.turnLog('discarded').length > 0).length;   // T326 (Azula, Ruthless Firebender)
    if (r.count === 'playersCmbTurn') { const k = g.dmgKey(); return (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).filter(h => h.you && h.you.cmbKey === k && (h.you.cmbN || 0) > 0).length; }   // T326 (Vivien's Stampede)
    if (r.count === 'oppsCmbTurn') { const k = g.dmgKey(); return g.livingOpps().filter(p => { const h = p.game || p; return h.you && h.you.cmbKey === k && (h.you.cmbN || 0) > 0; }).length; }   // T326 (Moonshae Pixie)
    if (r.count === 'oppsDealt') { const rs = (ctx && ctx.evt && ctx.evt.records) || []; const seen = new Set(); for (const x of rs) { const pl = x.to ? null : x.pl; const h = pl && (pl.game || pl); if (h && h !== g) seen.add(h); } return seen.size; }
    if (r.count === 'oppsCtlLast') { const L = ((ctx && ctx.last) || []).filter(o => o && o.zone === 'battlefield'); return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).filter(h => L.some(o => h.bf.includes(o))).length; }   // T326 (Sudden Salvation)
    if (r.count === 'oppsMoreHand') return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).filter(h => h.you.hand.length > g.you.hand.length).length;   // T326 (Consuming Tide)
    if (r.count === 'oppsLessLife') return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).filter(h => h.you.life < g.you.life).length;   // T222
    if (r.count === 'oppsMoreHand') return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).filter(h => h.you.hand.length > g.you.hand.length).length;
    if (r.what === 'stat' && r.of === 'castSpell') { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def) return null; if (r.stat === 'mv') return mvNow(o); const ch = (o.home || g).chars ? (o.home || g).chars(o) : null; return Math.max(0, (ch ? ch[r.stat] : r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0); }
    if (r.what === 'among' && r.among === 'milledThisWay') { const L = (ctx && ctx.milled) || []; const vals = L.map(o => r.stat === 'mv' ? (o.def.mv || 0) : Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0)); return r.agg === 'total' ? vals.reduce((a, b) => a + b, 0) : vals.reduce((a, b) => Math.max(a, b), 0); }   // c5 (Heretic's Punishment)
    if (r.what === 'among' && r.among === 'exiledThisWay') { const L = ((ctx && ctx.exiled) || []).filter(o => o && o.zone === 'exile'); const vals = L.map(o => r.stat === 'mv' ? (o.def.mv || 0) : Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0)); return r.agg === 'total' ? vals.reduce((a, b) => a + b, 0) : vals.length ? Math.max(...vals) : 0; }   // T222
    if (r.what === 'exiledWithSrc') { const sc = ctx && ctx.src; return sc ? all.reduce((k, h) => k + h.you.exile.filter(o => o.exiledWith === sc && (!r.kind || o.def.types.has(r.kind))).reduce((n, o) => n + (r.mv ? (o.def.mv || 0) : 1), 0), 0) : 0; }   // (c5c34c r.mv, Living Lore: their mana value)   // T222 (T326 day C: r.kind, of one card type)
    if (r.what === 'aimedMv') { const os = [...new Set([...((ctx && ctx.picked && ctx.picked.values()) || [])].flat().filter(o => o && o.def))]; return os.length ? os.reduce((k, o) => k + (o.def.mv || 0), 0) : null; }   // trip3 (Song of Inspiration)
    if (r.what === 'among' && r.among === 'lastThose') return ((ctx && ctx.last) || []).filter(o => !r.exiled || (o && o.zone === 'exile')).reduce((k, o) => k + ((o && o.def && o.def.mv) || 0), 0);   // T222 (Command the Dreadhorde)
    if (r.what === 'among' && r.among === 'revealedWay') { const cr = src && src.castRevealedWay && src.moves === src.castRevealedWay.moves + 1 ? src.castRevealedWay.cards : null, L = (ctx && ctx.revealedWay) || cr || (src && src.def && ctx && ctx.entering && !(src.castRevealedWay && src.moves === src.castRevealedWay.moves + 1) ? [] : null); if (!L) return null; if (r.agg === 'greatest') return L.reduce((k, o) => Math.max(k, (o && o.def && o.def.mv) || 0), 0); return L.reduce((k, o) => k + ((o && o.def && o.def.mv) || 0), 0); }   // T326 (c5c34c: greatest, Alexander, Ship's Fool)
    if (r.what === 'among' && r.among === 'milledThose') { if (!(ctx && ctx.milled)) return null; return ctx.milled.reduce((k, o) => k + (o.def.mv || 0), 0); }   // T184
    if (r.what === 'among' && r.among === 'gyWay') { const L = ((ctx && ctx.milled) || []).filter(o => o.zone === 'graveyard' && (!r.creature || o.def.types.has('creature'))); const vals = L.map(o => r.stat === 'mv' ? (o.def.mv || 0) : Math.max(0, (r.stat === 'power' ? o.def.basePower : o.def.baseToughness) || 0)); return r.agg === 'total' ? vals.reduce((a, b) => a + b, 0) : vals.length ? Math.max(...vals) : 0; }
    if (r.what === 'among' && r.among === 'attacking') { const vals = []; for (const h of all) for (const o of h.bf) if (o.attacking && h.isCreature(o) && !(r.other && src && o === src)) vals.push(h.chars(o)[r.stat]); return r.agg === 'total' ? vals.reduce((a, b) => a + Math.max(0, b), 0) : vals.length ? Math.max(0, ...vals) : 0; }
  }
  // T21: the controller's library; creatures attacking the controller (an opponent's attack plan names this seat); the
  // highest life total of the living players; the attacking creatures (only the active player attacks)
  if (r.what === 'count' && r.count === 'libSize') return g.you.library.length;
  if (r.what === 'count' && r.count === 'attackingYou') return (g.table ? g.table.games : [g]).filter(h => h !== g && !h.eliminated).reduce((k, h) => k + h.bf.filter(o => o.attacking && h.isCreature(o) && h.attackPlan && h.attackPlan.get(o) && h.attackPlan.get(o).game === g).length, 0);
  if (r.what === 'diceDistinct') return ctx && ctx.dice ? new Set(ctx.dice).size : null;   // T220 (Circuits Act)
  if (r.what === 'dmgTurn') { const o = ctx && ctx.src; if (!o) return null; const h = o.home || g; return o.dmgAmtKey === (h.dmgKey ? h.dmgKey() : g.dmgKey()) ? o.dmgAmt || 0 : 0; }   // T220 (Tangled Colony)
  if (r.what === 'lifeMax' && r.opp) { const os = g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []; return os.length ? Math.max(...os.map(h => h.you.life)) : 0; }   // T216
  if (r.what === 'dealtWay') return new Set(((ctx && ctx.dealtTo) || []).filter(x => x && x.def && (x.def.isCreature || (x.lki && x.lki.types && x.lki.types.includes && x.lki.types.includes('creature'))))).size;   // T326 (Shellshock)
  if (r.what === 'storedMode') { const o = (ctx && (ctx.obj || ctx.src)) || null; const ds = (o && o.storedDice) || []; const c = new Map(); for (const d of ds) c.set(d, (c.get(d) || 0) + 1); return ds.length ? Math.max(...c.values()) : 0; }   // T326 (Centaur of Attention)
  if (r.what === 'notedMax') { const o = (ctx && (ctx.obj || ctx.src)) || null; const k = g.table && g.table.turnId ? g.table.turnId() : g.turnKey; return o && o.noted && o.noted.k === k ? o.noted.max : 0; }   // T326 (Bell Borca: Game#noteExiled)
  if (r.what === 'revealedName') { const nm = ctx && ctx.chosenName; if (!nm || !ctx.revealedWay) return null; return ctx.revealedWay.filter(o => o && o.def && (o.def.name === nm || String(o.def.name || '').split(' // ')[0] === nm)).length; }   // trip3 (Thought Hemorrhage)
  if (r.what === 'revealedColour') { const c = ctx && ctx.chosenColor; if (!c || !ctx.revealedWay) return null; return ctx.revealedWay.filter(o => o && o.def && (o.def.colors || []).includes(c)).length; }   // T326 (Darigaaz, the Igniter)
  if (r.what === 'colorsIt') { const o = ctx && ctx.obj; return o && o.def ? new Set(((o.home || g).chars(o).colors || o.def.colors || [])).size : 0; }   // T326 (Jared Carthalion)
  if (r.what === 'castModN') { const sp = [ctx && ctx.src, ctx && ctx.spell].find(x => x && x.castModN != null); return sp ? sp.castModN : 0; }   // e3e415 (Lethal Exploit; Game#cast)
  if (r.what === 'attachedSubN') {   // e3e415 (Starfleet Communicator; read/amount.js)
    const me = ctx && (ctx.src || ctx.obj), h = (me && me.home) || g, all = h.table ? h.table.games.flatMap(x => x.bf) : h.bf;
    return h.bf.filter(o => o !== me && o.zone === 'battlefield' && !o.phasedOut && (o.home || h) === h && h.isCreature(o) && all.some(x => x.attachedTo === o && x.zone === 'battlefield' && hasSub(x.home || h, x, r.sub))).length;
  }
  if (r.what === 'maxDmgTurn') { const T = g.table || g, k = g.table ? g.table.turnId() : g.turnKey; return T.maxDmg && T.maxDmg.key === k ? T.maxDmg.n : 0; }   // T326 (Impact Resonance)
  if (r.what === 'lifeMax') return Math.max(...(g.table ? g.table.games.filter(h => !h.eliminated) : [g]).map(h => h.you.life));
  if (r.what === 'among' && r.attacking) {
    const vals = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(o => o.attacking && h.isCreature(o)).map(o => Math.max(0, h.chars(o)[r.stat])));
    return r.agg === 'total' ? vals.reduce((a, b) => a + b, 0) : vals.length ? (r.agg === 'least' ? Math.min(...vals) : Math.max(...vals)) : 0;
  }
  // T6: the Auras its controller controlled on the creature that died, as it last existed (Hateful Eidolon; trigger_leave.js snapshot)
  if (r.what === 'count' && r.count === 'diedAuras') { const o = ctx && ctx.evt && ctx.evt.obj, v = o && o.lki; return v && v.auraCtl ? v.auraCtl.filter(h => h === g).length : 0; }
  if (r.what === 'count' && r.count === 'oppsHand') return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).filter(h => (r.min != null ? h.you.hand.length >= r.min : h.you.hand.length <= r.max)).length;   // (T216: r.min, "N or more")
  // T326: 'the total power of creatures goaded this way' (Havoc Eater): the goad before it (effects.js ctx.goadedAll), as they are now
  if (r.what === 'among' && /^creatures goaded this way$/.test(r.among || '')) {
    const vals = ((ctx && ctx.goadedAll) || []).filter(o => o.zone === 'battlefield').map(o => { const h = o.home || g; return Math.max(0, r.stat === 'mv' ? (o.def.mv || 0) : h.chars(o)[r.stat]); });
    return r.agg === 'total' ? vals.reduce((a, b) => a + b, 0) : vals.length ? (r.agg === 'least' ? Math.min(...vals) : Math.max(...vals)) : 0;
  }
  // T6: 'the greatest / total power among creatures sacrificed this way' (the sacrifice before it, ctx.sacrificedAll), as they last existed
  if (r.what === 'among' && /^creatures? sacrificed this way$/.test(r.among || '')) {
    const L = (ctx && (ctx.sacrificedAll || (ctx.sacrificed ? [ctx.sacrificed] : []))) || [];
    const vals = L.map(o => r.stat === 'mv' ? (o.def.mv || 0) : Math.max(0, r.stat === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower || 0) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness || 0)));
    return r.agg === 'total' ? vals.reduce((a, b) => a + b, 0) : vals.length ? (r.agg === 'least' ? Math.min(...vals) : Math.max(...vals)) : 0;
  }
  // T6: 'the greatest number of <noun> an opponent controls': the most any one living opponent controls
  if (r.what === 'count' && r.count === 'oppMax') {
    const hs = g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : [];
    let best = 0; for (const h of hs) { const os = phraseObjs(h, r.noun, src); if (!os) return null; best = Math.max(best, os.length); }
    return best;
  }
  // T6: 'for each card drawn this way': what the draw before it drew (effects.js drawOp ctx.drawnWay); no draw ran: none
  if (r.what === 'count' && r.count === 'step' && r.step === 'drawn') return ctx && ctx.drawnWay != null ? ctx.drawnWay : 0;
  if (r.what === 'count' && r.count === 'step' && r.step === 'kw_put') return ctx && ctx.kwPutWay != null ? ctx.kwPutWay : 0;   // b63 (Kathril)
  if (r.what === 'count' && r.count === 'step' && r.step === 'given') return ctx && ctx.givenWay != null ? ctx.givenWay : 0;   // e2 (Coveted Falcon)
  if (r.what === 'count' && r.count === 'step' && r.step === 'phased') return ctx && ctx.phasedWay ? ctx.phasedWay.length : 0;   // e2 (Out of Time)
  // T326 (Glamdring: "cost {X} less, where X is equipped creature's power"): the source's host as it is (as it last existed if
  // it has left, 608.2h); an Equipment / Aura attached to nothing: 0
  if (r.what === 'stat' && r.of === 'host' && (r.stat === 'power' || r.stat === 'toughness')) { const o0 = (ctx && ctx.staticSrc) || src; if (!o0) return null; const o = o0.attachedTo; if (!o || !o.def) return 0;
    if (o.zone !== 'battlefield') return Math.max(0, (r.stat === 'power' ? o.lastPower : o.lastToughness) || 0); return Math.max(0, ((o.home || g).chars(o)[r.stat]) || 0); }
  if (r.what === 'count' && r.count === 'counters' && (r.of === 'self' || r.of === 'host')) { const o0 = (ctx && ctx.staticSrc) || src, o = r.of === 'host' ? o0 && o0.attachedTo : o0;   // T76: 'host': the permanent the source is attached to
  if (!o) return null; const cs = o.zone !== 'battlefield' && o.lastCounters ? o.lastCounters : o.counters; return r.kind ? ((cs || {})[r.kind] || 0) : Object.values(cs || {}).reduce((a, b) => a + (b > 0 ? b : 0), 0); }   // as it last existed (608.2h)
  // "Elenda's power": the source itself, as it last existed on the battlefield once it has left (608.2h, 113.7a)
  if (r.what === 'stat' && r.of === 'self' && r.named) { if (!src) return null; const h = src.home || g; if (src.zone === 'battlefield') return h.chars(src)[r.stat]; const v = require('./read/trigger_leave').viewOf(h, src, module.exports); return v ? v[r.stat] : null; }
  // T101: "… among creatures you controlled as you cast this spell": the values Game#cast recorded (obj.castCreatures); a spell not
  // cast (a copy, put onto the stack) had none
  if (r.what === 'among' && r.among === 'creatures you controlled as you cast this spell') {
    // (a353 g36, Lifestream's Blessing cast for six with no creature: the AI weighs it before casting): a card not yet cast, our creatures now
    // (and weighed with no source: pilot profile's estimate) our creatures now
    const h0 = (src && src.home) || g, now = () => h0.bf.filter(o => o !== src && !o.phasedOut && h0.isCreature(o)).map(o => { const ch = h0.chars(o); return { power: ch.power, toughness: ch.toughness }; });
    const L = (src && src.castCreatures) || (!src || src.zone !== 'stack' ? now() : []), vals = L.map(x => x[r.stat]).filter(x => x != null);
    return r.agg === 'total' ? vals.reduce((a, b) => a + Math.max(0, b), 0) : vals.length ? (r.agg === 'least' ? Math.min(...vals) : Math.max(0, ...vals)) : 0;
  }
  // T303 (read/amount.js tpAmong): "among creatures they control": the player the effect is about (ctx.tpNow); none: no value
  if (r.what === 'among' && r.tpAmong) { const p = ctx && ctx.tpNow, h = p ? (p.self ? g : p.opp && p.opp.game) : null; if (!h) return p && p.opp ? 0 : null; g = h; }
  if (r.what === 'among' && require('./read/amount').AMONG.test(r.among)) {
    const m = /^(other )?(.+?) you control( that entered (?:the battlefield )?this turn)?(?: with ([a-z ]+))?$/.exec(r.among); const objs0 = phraseObjs(g, m[2], src), objs = objs0 && m[4] ? objs0.filter(o => g.hasKw(o, m[4])) : objs0;   // T326: 'with flying' (The Lord of the Eagles)
    if (!objs) return undefined;                                         // words the phrase reader does not know: the older branches ("non-Human creatures")
    const tid = g.table ? g.table.turnId() : g.turnKey;                  // T263: 'that entered this turn' (Alena): entered during this turn, whoever's it is
    const vals = objs.filter(o => !(m[1] && o === src) && (!m[3] || o.enteredTid === tid)).map(o => r.stat === 'mv' ? (o.def.mv || 0) : g.isCreature(o) ? g.chars(o)[r.stat] : null).filter(x => x != null);
    return r.agg === 'total' ? vals.reduce((a, b) => a + Math.max(0, b), 0) : vals.length ? (r.agg === 'least' ? Math.min(...vals) : Math.max(...vals)) : 0;
  }
  return undefined;
}
/** T47: does a permanent fit a ppFamily noun ({ cols, words }: colours, card types, supertypes, subtypes, tapped …)? */
function ppFits(h, o, nn, src) {
  if (!nn) return false;
  if (nn.cols && !nn.cols.some(c => (o.def.colors || []).includes(c))) return false;
  if (nn.kw && !kwOf(h, o, nn.kw)) return false;
  if (nn.alts && !nn.alts.some(w => ppFits(h, o, { words: [w] }, src))) return false;
  return nn.words.every(w => {
    if (w === 'permanent') return o.zone === 'battlefield' || ['artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'battle'].some(t => o.def.types.has(t));   // T85: a permanent CARD (110.4b) in a graveyard / hand is not an instant or sorcery
    if (w === 'creature') return o.zone === 'battlefield' ? h.isCreature(o) : o.def.types.has('creature');
    if (w === 'land') return !!o.def.isLand || o.def.types.has('land');
    if (w === 'token') return !!o.isToken;
    if (w === 'nontoken') return !o.isToken;
    if (w === 'basic') return o.def.supertypes.has('basic');
    if (w === 'nonbasic') return !o.def.supertypes.has('basic');
    if (w === 'monocolored') return (o.def.colors || []).filter(c => 'WUBRG'.includes(c)).length === 1;   // T263: exactly one colour (105.2a; Tarnation Vista)
    if (w === 'legendary') return !!o.def.isLegendary;
    if (w === 'nonlegendary') return !o.def.isLegendary;
    if (w === 'tapped') return !!o.tapped;
    if (w === 'untapped') return !o.tapped;
    if (w === 'attacking') return !!o.attacking;
    if (w === 'nonland') return !(o.def.isLand || o.def.types.has('land'));
    if (w === 'noncreature') return !h.isCreature(o);
    if (/^non/.test(w)) return !o.def.types.has(w.slice(3));
    if (CARD_TYPES.has(w) || w === 'battle' || w === 'instant' || w === 'sorcery') return o.def.types.has(w);
    return hasSub(h, o, w);
  });
}
/**
 * P35d: a count the turn keeps (read/amount.js count 'turn'): life lost (Game#lostThisTurn), cards drawn (drawnThisTurn),
 * spells cast (spellsThisTurn / creatureSpellsThisTurn), creatures that died (Game#turnLog('died'): the controller's own),
 * opponents who lost life. 'player' is the player the effect is about (ctx.tpNow), else the event's player; none: null.
 */
// T110: a turn record's entry against the words' noun (permanent, creature, artifact, nonland permanent, nontoken permanent, ...)
function nounOk(noun, x) {
  const ts = x.types || (x.def && x.def.types ? [...x.def.types] : []);
  if (noun === 'permanent') return true;
  if (noun === 'creature') return x.creature != null ? !!x.creature || ts.includes('creature') : ts.includes('creature');
  if (noun === 'nonland permanent') return x.land != null ? !x.land : !ts.includes('land');
  if (noun === 'nontoken permanent') return !x.token;
  return ts.includes(noun);
}
/** trip3 (meld, 701.42): the meld partner of `src` (read/branch.js 'meld_pair': a <kind> named <partner>), when the player both owns and
 *  controls the two on the battlefield (and both attack, rd.attacking); else null. */
function meldPair(g, src, rd) {
  if (!src || src.zone !== 'battlefield' || (src.home || g) !== g || (src.owner && src.owner !== g) || src.stolen) return null;
  if (rd.attacking && !src.attacking) return null;
  const nm = String(rd.partner || '').toLowerCase().trim();
  return g.bf.find(o => o !== src && o.zone === 'battlefield' && String(o.def.name).toLowerCase() === nm && (o.home || g) === g && !(o.owner && o.owner !== g) && !o.stolen
    && (rd.kind === 'creature' ? g.isCreature(o) : rd.kind === 'land' ? !!o.def.isLand : o.def.types.has(rd.kind)) && (!rd.attacking || !!o.attacking)) || null;
}
function turnTally(g, r, ctx) {
  const all = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
  const opps = g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : [];
  let hs;
  if (r.whose === 'you') hs = [g];
  else if (r.whose === 'opps') hs = opps;
  else if (r.whose === 'each') hs = all;
  // c5c34c (Magebane Lizard "whenever a player casts a noncreature spell … to that player equal to the number of noncreature spells
  // they've cast this turn"): a spell its own controller cast names that player as the event's 'you' (no evt.opp)
  else { const p = ctx && ctx.tpNow, ev = ctx && ctx.evt; const h = p ? (p.self ? g : p.opp && p.opp.game) : ev && (ev.opp ? ev.opp.game : r.tally === 'spells' && ev.controller === 'you' && ev.obj && (ev.obj.home || g) === g ? g : null); if (!h) return null; hs = [h]; }
  const per = h => {
    if (r.tally === 'lost') return h.lostThisTurn();
    if (r.tally === 'drawn') return h.you.drawnThisTurn || 0;
    if (r.tally === 'gained') return h.lifeGainTurn || 0;   // T107
    if (r.tally === 'energyOut') return h.energyLostNow();   // trip3 (Blaster Hulk; T23 Game you.pcounters)
    if (r.tally === 'discarded') return h.turnLog('discarded').length;   // P35e
    if (r.tally === 'attackedWith') return h.turnLog('attackedWith').length;
    if (r.tally === 'dilemma') return h.turnLog('dilemma').length;   // c5c34c (Captain Benjamin Sisko)   // T326 (Search Party Captain)
    if (r.tally === 'spells' && r.notFrom) return (h.you.castLog || []).filter(c => c && c.from && c.from !== r.notFrom).length;   // (mix135 Surge of Brilliance: read/amount.js notFrom)
    if (r.tally === 'spells') { const n = r.kind === 'creature' ? (h.you.creatureSpellsThisTurn || 0) : r.kind === 'instant and sorcery' ? (h.you.instSorcSpellsThisTurn || 0) : r.kind === 'noncreature' ? (h.you.spellsThisTurn || 0) - (h.you.creatureSpellsThisTurn || 0) : (h.you.spellsThisTurn || 0); return n; }
    if (r.tally === 'died' && r.nontoken) return h.turnLog('died').filter(x => !x.token).length;   // c5 (Tobias, Doomed Conqueror)
    if (r.tally === 'died' && !r.sub) return h.diedThisTurn || 0;
    if (r.tally === 'sac') return h.turnLog('sac').filter(x => nounOk(r.noun, x)).length;   // T110
    if (r.tally === 'sacTypes') return new Set([].concat(...h.turnLog('sac').map(x => x.types.filter(t => ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker', 'kindred'].includes(t))))).size;
    if (r.tally === 'left') return h.turnLog('left').filter(x => nounOk(r.noun, x)).length;
    if (r.tally === 'p11put') return h.turnLog('p11put').filter(x => x.ctl === h).reduce((a, x) => a + x.n, 0);
    if (r.tally === 'descended') return h.turnLog('gyPerm').length;
    if (r.tally === 'entered') { const it = ctx && ctx.evt && ctx.evt.obj || (ctx && ctx.src); return h.turnLog('entered').filter(x => (!r.sub || (x.def.subLc || []).includes(r.sub) || (x.obj && x.obj.zone === 'battlefield' && hasSub(h, x.obj, r.sub))) && !(r.other && it && x.obj === it)).length; }   // T223 (Geralf)
    if (r.tally === 'gyBf') return h.turnLog('gyBf').filter(x => nounOk(r.noun, x) && !(r.nontoken && x.token)).length;
    if (r.tally === 'gyFrom') return h.turnLog('gyNotBf').filter(x => r.zones.includes(x.from)).length;
    if (r.tally === 'died') return h.turnLog('died').filter(x => !r.sub || (x.def.subLc || []).includes(r.sub) || x.sub === r.sub).length;
    return 0;
  };
  if (r.tally === 'oppsLost') return opps.filter(h => h.lostThisTurn() > 0).length;
  if (r.tally === 'playersLost') return all.filter(h => h.lostThisTurn() > 0).length;   // T110
  if (r.tally === 'piles') { const T = g.table || g, k = g.table ? g.table.turnId() : g.turnKey; return T.pileTurn && T.pileTurn.k === k ? T.pileTurn.ids.size : 0; }   // trip3 (The Celestial Toymaker: effects.js pileMark)
  if (r.tally === 'oppsNcDmg') return g.oppNcDamageThisTurn ? g.oppNcDamageThisTurn() : 0;   // T6 (Chandra's Incinerator)
  if (r.tally === 'oppsDmg') return g.oppDamageThisTurn ? g.oppDamageThisTurn() : 0;   // (Notorious Throng)
  if (r.tally === 'oppsDrew') return opps.filter(h => (h.you.drawnThisTurn || 0) >= r.min).length;   // T6 (Smuggler's Share)
  if (r.tally === 'oppsLands') return opps.filter(h => h.turnLog('perm').filter(x => x.def.isLand).length >= r.min).length;   // T6
  let v = hs.reduce((a, h) => a + per(h), 0);
  // "other spells": not the spell itself, when it was cast this turn (the source is that spell)
  // (c5 Storm Entity: "enters with … for each other spell cast this turn": the permanent that was that spell, cast this turn: castLog)
  if (r.tally === 'spells' && r.other && ctx && ctx.src && (ctx.spell || (ctx.src.wasCast && ((ctx.src.home || g).you.castLog || []).some(x => x.def === ctx.src.def)))) v -= 1;
  if (r.tally === 'spells' && r.lessFirst) v -= 1;   // T326 (Outlaw Stitcher): "… other than the first"
  return Math.max(0, v);
}
function carried(ctx, g0) {
  if (ctx && ctx.amount != null) return ctx.amount;
  if (ctx && ctx.evt && ctx.evt.amount != null) return ctx.evt.amount;
  // mix21 (The Astonishing Ant-Man: "{2}{G}, {T}, Remove any number of +1/+1 counters from ~: Create that many 1/1 … Insect tokens"): with no
  // earlier step's number, the counters the activation's cost removed (Game#activate ctx.removedCounters)
  if (ctx && ctx.activated && ctx.removedCounters != null && !ctx.evt) return ctx.removedCounters;
  // c5c34c (Ingenious Artillerist "whenever one or more artifacts you control enter, … that much damage"; Screeching Scorchbeast
  // "whenever one or more nonland cards are milled, … that many"): the objects of the event's batch the head names (one, alone)
  const ev = ctx && ctx.evt, rec = ctx && ctx.triggerRec, tr = rec && rec.a && rec.a.trigger;
  // (tw r20, Voracious Brood: "Whenever one or more creature cards are put into your graveyard from anywhere, put that many +1/+1 counters")
  const gyEv = e => e === 'put_into_graveyard' || e === 'to_graveyard';
  if (ev && ev.obj && tr && (tr.event === 'etb' || tr.event === 'mill' || gyEv(tr.event)) && /^whenever one or more\b/i.test(String(rec.a.text || ''))) {
    const sub = tr.subject || {}, g = ev.obj.home || (ctx.src && ctx.src.home);
    const f = Object.assign({}, sub, { text: null, controller: null, all: null }), non = /\bnon(land|creature|artifact)\b/i.exec(String(sub.text || ''));
    const evs = ev.batch && Array.isArray(ev.batch.events) ? (gyEv(tr.event) ? [...new Set(ev.batch.events.filter(x => x && x.obj && x.obj.zone === 'graveyard').map(x => x.obj))].map(o => ({ obj: o })) : ev.batch.events.filter(x => x && x.event === tr.event && x.obj)) : tr.event === 'etb' && ev.obj.etbGroup != null ? (g && g.table ? g.table.games : g ? [g] : []).flatMap(h => h.bf).filter(o => o.etbGroup === ev.obj.etbGroup).map(o => ({ obj: o }))   /* (tw a2160 g4: Ingenious Artillerist, 12 Treasures made together: the permanents that entered with it, Game#enterTogether) */ : [{ obj: ev.obj }];   // (a graveyard batch: each card of it now there, whatever put it there: a mill's cards too)
    const fit = evs.filter(x => (!g || matches(x.obj.home || g, f, x.obj, ctx.src)) && !(non && (non[1] === 'land' ? x.obj.def.isLand : x.obj.def.types.has(non[1].toLowerCase()))));
    return Math.max(fit.length, 1);
  }
  // a623 g42 (Rakshasa Vizier: "Whenever one or more cards are put into exile from your graveyard, put that many +1/+1 counters on
  // this creature", after The Mimeoplasm exiled two): the cards of the leaves-your-graveyard batch (Game#move gyList) now in exile
  if (ev && Array.isArray(ev.gyList) && tr && tr.event === 'leaves_graveyard' && /^whenever one or more cards are put into exile from your graveyard\b/i.test(String(rec.a.text || '').trim())) {
    return Math.max(new Set(ev.gyList.filter(o => o && o.zone === 'exile')).size, 1);
  }
  // c5 (The Ur-Sphinx "Whenever one or more Sphinxes you control attack, each player mills that many cards"): the attacking creatures
  // of yours the head names, as it resolves
  if (ev && tr && tr.event === 'attack' && ctx.src && /^whenever one or more [a-z ]+ you control attack\b/i.test(String(rec.a.text || '').trim())) {
    const g = ctx.src.home || (ev.obj && ev.obj.home); if (!g || !g.combat) return null;
    const f = Object.assign({}, tr.subject || {}, { text: null, controller: null, all: null });
    const at = ((g.combat.declared || g.combat.attackers) || []).filter(o => o.zone === 'battlefield' && o.attacking && (o.home || g) === g && matches(g, f, o, ctx.src));
    return Math.max(at.length, 1);
  }
  // tw a903 game 16 (Sawblade Skinripper: "At the beginning of your end step, if you sacrificed one or more permanents this turn, this
  // creature deals that much damage to any target"): the permanents its controller sacrificed this turn (Game#turnLog 'sac')
  if (tr && tr.condition && /^if you sacrificed one or more permanents this turn$/i.test(String(tr.condition.text || '').trim()) && /\bthat much\b/i.test(String(rec.a.text || ''))) {
    const g = (ctx.src && ctx.src.home) || g0; if (!g || !g.turnLog) return null;
    return g.turnLog('sac').length;
  }
  // online 24 Dec (Voracious Bibliophile: "Whenever you cast a spell with one or more targets, draw that many cards"): the cast
  // spell's targets, as it was announced (each object or player once)
  if (g0 && ev && ev.obj && tr && tr.event === 'cast_spell' && /\bwith one or more targets\b/i.test(String(rec.a.text || ''))) {
    const it = (g0.casting && g0.casting.obj === ev.obj && g0.casting) || (g0.table ? g0.table.stack : []).find(x => x && x.obj === ev.obj);
    if (it) return new Set(stackTargets(it).filter(Boolean)).size;
    // (a425 game 98: Mathemagics, cast by Velomachus Lorehold's attack trigger, gone from the stack before the trigger resolved): the
    // targets it was cast with (Game#cast's cast_spell castCtx / nTargets), as last known
    if (ev.castCtx) { const n = new Set(stackTargets({ ctx: ev.castCtx, g: ev.obj.home || g0 }).filter(Boolean)).size; if (n) return n; }
    return ev.nTargets != null ? ev.nTargets : null;
  }
  return null;
}
function quantity0(g, n, ctx, dflt) {
  // c5c34c (Starving Revenant): "for each card you put on top of your library" after a scry / surveil: the cards it kept on top (effects.js scryLike ctx.keptTop)
  // c5c34c (Emrakul, the Promised End "costs {1} less to cast for each card type among cards in your graveyard"): the distinct card types
  if (n && n.kind === 'count' && n.of && /^card types? among cards in your graveyard$/i.test(String(n.of.text || '').trim())) { const CT = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery']; return CT.filter(t => g.you.graveyard.some(o => o.def.types.has(t) || (t === 'kindred' && o.def.types.has('tribal')))).length; }
  // c5c34c (Grand Warlord Radha "Whenever one or more creatures you control attack, add that much mana"): the creatures of yours
  // attacking as it resolves
  if (n && n.kind === 'variable' && /^that much mana$/i.test(String(n.formula || '').trim()) && ctx && ctx.evt && ctx.evt.event === 'attack' && ctx.src && /\bwhenever one or more creatures you control attack\b/i.test(String(ctx.src.def && ctx.src.def.text || ''))) return g.bf.filter(o => o.zone === 'battlefield' && o.attacking && !(g.isForeign && g.isForeign(o)) && g.isCreature(o)).length;
  // c5c34c (Pit of Offerings "Add one mana of any of the exiled cards' colors"): the data files the colour words as the amount; one
  // mana (the colours: read/add_mana.js 'imprinted')
  if (n && n.kind === 'variable' && /^any of the exiled cards'? colou?rs$/i.test(String(n.formula || '').trim())) return 1;
  // c5c34c (By Invitation Only "Choose a number between 0 and 13. Each player sacrifices that many creatures"): the number chosen as
  // the spell resolved (effects.js runList ctx.chosenNumber, read/choose.js spellChoice)
  if (n && n.kind === 'variable' && /^a number between \d+ and \d+$/i.test(String(n.formula || '').trim())) { const c = ctx && ctx.chosenNumber != null ? ctx.chosenNumber : ctx && ctx.src && ctx.src.chosenNumber; if (c != null) return c; }
  if (n && n.kind === 'count' && n.of && /^cards? you put on top of your library$/i.test(String(n.of.text || '').trim())) return ctx && ctx.keptTop != null ? ctx.keptTop : null;
  // P13 (read/destroy.js): "for each creature [you controlled that was] destroyed this way": what the destroy really destroyed
  if (n && n.kind === 'destroyed_way') {
    if (n.unread) return null;
    const L = (ctx && ctx.died) || [];
    // (c5 Builder's Bane: a damage to each player, that player's as ctx.tpNow names them, effects.js dmgAmount0)
    const forG = ctx && (ctx.diedFor || (ctx.tpNow ? (ctx.tpNow.self ? g : ctx.tpNow.opp && ctx.tpNow.opp.game) : null));
    const K = n.mult || 1;   // (house playtest A69: "2 life for each …", read/destroy.js mult)
    if (n.perPlayer) return forG ? K * L.filter(o => ctx.diedCtl && ctx.diedCtl.get(o) === forG).length : null;
    return K * L.filter(o => (!n.nontoken || !o.isToken) && (n.noun === 'permanent' || n.noun === 'creature' ? (n.noun === 'permanent' || o.def.isCreature || (o.def.types && o.def.types.has('creature'))) : true) && (!n.yours || (ctx.diedCtl && ctx.diedCtl.get(o)) === g)).length;
  }
  if (!n) return dflt === undefined ? 1 : dflt;
  // trip3 (Civic Saber, Blessing of the Nephilim): "for each of its colors": the colours of the creature it is attached to (the pumped one)
  if (n.kind === 'count' && n.of && /^its colou?rs$/i.test(String(n.of.text || '').trim())) { const s = ctx && ctx.src, o = (ctx && ctx.obj) || (s && s.attachedTo); if (!o || !o.def) return 0; return new Set(colsOf(o.home || g, o)).size; }
  if (n.kind === 'variable' && WORD_NUM[String(n.formula || '').trim().toLowerCase()] != null && !/^an?$/i.test(String(n.formula || '').trim())) return WORD_NUM[String(n.formula).trim().toLowerCase()];   // c5c34c (Withengar Unbound: "thirteen" filed as a variable)
  // tw a35 (Recursive Recruitment: "a +1/+1 counter on each of them for every three cards in your graveyard"): the count of the rest,
  // divided by that many, rounded down
  if (n.kind === 'variable') { const fm = /^for every (two|three|four|five|six|seven|ten) (.+)$/.exec(String(n.formula || '').trim().toLowerCase().replace(/\.$/, ''));
    if (fm) { const k = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 }[fm[1]], v = quantity(g, { kind: 'variable', formula: 'the number of ' + fm[2] }, ctx, null); return v == null ? (dflt === undefined ? null : dflt) : Math.floor(v / k); } }
  // T177: "Choose 1, 2, or 3 at random" (Tibalt's Trickery, Haktos): one of those numbers, by the game's random source
  { const q = /^choose ((?:\d+, )*\d+,? or \d+) at random\.?$/i.exec(String((n && n.formula) || '').trim());
    if (q) { const xs = q[1].split(/,? or |, /).map(Number); return xs[Math.min(xs.length - 1, Math.floor((g.rng ? g.rng() : Math.random()) * xs.length))]; } }
  // POOLB chroma (the mana symbols of a colour in mana costs; a hybrid symbol of that colour counts): of the permanents you
  // control, or of the cards in your graveyard
  { const ft = String((n && n.formula) || '').trim().toLowerCase().replace(/\.$/, ''); let q;
    if (ft && (q = /^(?:x, where x is )?(?:the number of |for each )(white|blue|black|red|green) mana symbols? in the mana costs? of (permanents you control|cards in your graveyard|the revealed cards)$/.exec(ft))) {
      const objs = q[2] === 'permanents you control' ? g.bf : q[2] === 'the revealed cards' ? ((ctx && (ctx.revealedWay || ctx.revealed)) || []) : g.you.graveyard;   // (T326 Sanity Grinding: the cards the reveal step before showed)
      return objs.reduce((k, o) => k + ((o.def.cost && o.def.cost.pips) || []).filter(p => p.includes(DEVOTION[q[1]])).length, 0);
    }
  }
  // P29: "for each color of mana spent to cast that spell" (Magmablood Archaic), "the number of colors of mana spent to cast it",
  // converge's "X, where X is the number of colors of mana spent to cast this spell" (Painful Truths): the colours the payment
  // spent (Game#settleSpent obj.spentAs). "that spell / it" in a cast trigger is the spell cast (ctx.evt.obj); "this spell" the spell itself.
  { const t = String(n.formula || '') || (n.kind === 'x' && ctx && !(ctx.x > 0) ? String(ctx.abilityText || (ctx.spell && ctx.src && ctx.src.def && ctx.src.def.text) || '') : '');
    const cm = /\b(?:for each|the number of) colou?rs? of mana spent to cast (it|that spell|this spell)\b/i.exec(t);
    if (cm && (n.formula || /\bwhere x is the number of colou?rs of mana spent to cast this spell\b/i.test(t))) {
      const o = cm[1].toLowerCase() !== 'this spell' && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.spentAs ? ctx.evt.obj : ctx && ctx.src;
      if (o && Array.isArray(o.spentAs)) return new Set(o.spentAs.filter(c => 'WUBRG'.includes(c))).size;
      if (o && o.def && o.zone !== 'stack' && !o.wasCast) return 0;   // (tw a24: a token copy of Crystalline Crawler entered: no mana was spent to cast it)
    } }
  // Join forces: "starting with you, each player may pay any amount of mana … X is the total amount of mana paid this way"
  // (Minds Aglow): the payments are made once, as it resolves (Game#joinForces), before anything uses X.
  if (/\btotal amount of mana paid this way\b/i.test(String(n.formula || '')) || (n.kind === 'x' && !n.formula && ctx && /\bwhere x is the total amount of mana paid this way\b/i.test(ctx.abilityText || ''))) return ctx && g.joinForces ? g.joinForces(ctx) : null;
  if (n.kind === 'fixed') return n.value == null ? (dflt === undefined ? 1 : dflt) : n.value;
  // "For each opponent who does, …" written as a formula (Tempt with Reflections): the tempting offer's count (effects runList)
  if (/^for each opponents? who (?:does|do)$/i.test(String(n.formula || '').trim()) && ctx) return ctx.tempted || 0;
  // "X, where X is the number of creatures exiled this way" (Sunfall): what the effect before it removed (ctx.removedAll)
  if (/^(?:x,? (?:where x is )?)?the number of [a-z ]+ (?:destroyed|exiled|sacrificed) this way$/i.test(String(n.formula || '').trim()) && ctx && ctx.removedAll) return ctx.removedAll.length;
  // X on a permanent that was cast with X ("When this enters, create X tokens"): what was paid.
  // c5c34c (Nev, the Practical Dean: "whenever you cast your first spell with {X} in its mana cost …, put X +1/+1 counters"): a cast
  // trigger's X is that spell's X (its source has no X of its own)
  if (n.kind === 'x' && !(ctx && ctx.x != null) && !n.formula && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.paidX != null && ctx.evt.obj !== ctx.src && /\bspell with \{x\} in its mana cost\b/i.test(String(ctx.abilityText || (ctx.rec && ctx.rec.a && ctx.rec.a.text) || ''))) return ctx.evt.obj.paidX;
  if (n.kind === 'x' && !(ctx && ctx.x != null) && !n.formula && ctx && ctx.src && ctx.src.paidX != null) return ctx.src.paidX;
  // tw (Morlun, Devourer of Spiders: a token copy's "When ~ enters, he deals X damage to target opponent"): a permanent with {X} in its
  // mana cost that wasn't cast has X 0 in its own triggered abilities (107.3m)
  if (n.kind === 'x' && !n.formula && ctx && ctx.x == null && ctx.trigger && !ctx.activated && ctx.src && ctx.src.def && ctx.src.def.cost && ctx.src.def.cost.x && ctx.src.paidX == null && !ctx.src.wasCast) return 0;
  // "Bolster X, where X is the number of cards in your hand" (Sunbringer's Touch): with no {X} to pay, X is the formula.
  // Likewise an activated ability with no {X} in its cost ("Sacrifice another creature: Draw X cards, where X is that creature's power").
  // (T138: not when the cost chose X another way, "Sacrifice X Clues": ctx.xChosen)
  // T145: a replacement as a permanent with no {X} in its cost enters ("enters with X counters, where X is …": Scarlet Spider) too
  const noXCost = !!(n.formula && ctx && !ctx.xChosen && (((ctx.spell || ctx.entering) && ctx.src && ctx.src.def && ctx.src.def.cost && !ctx.src.def.cost.x)
    || (ctx.activated && ctx.abilityText && /:/.test(ctx.abilityText) && !/\{x\}/i.test(String(ctx.abilityText).split(':')[0]))));
  if (n.kind === 'x' && !noXCost && !(n.formula && !(ctx && ctx.x != null))) return ctx && ctx.x != null ? ctx.x : null;   // "X, where X is …" falls through to the formula
  if (n.kind === 'count') {
    const of = n.of || {};
    // T267: 'its colors' filed as a count (Civic Saber, Blessing of the Nephilim: "+1/+0 for each of its colors"): as the formula above
    if (/^its colou?rs$/i.test(String(of.text || '').trim()) && Object.keys(of).length === 1 && ctx && ctx.obj) return (ctx.obj.def.colors || []).length;   // T297: no ctx.obj (a spell's destroyed creature, Breathe Your Last): the older readings below   // (Game#recolor rewrites o.def; never chars(), which a static is counted inside)
    // T133: "+1/+0 for each experience counter you have" (Minthara) filed as a count whose only words are the player's counters
    // (F.matches had no reading: a gap and 0): the player's own counters, as the "for each" wording above reads them
    { const pc = Object.keys(of).length === 1 && /^(experience|energy) counters? you have$/.exec(String(of.text || '').trim()); if (pc) return ((g.you.pcounters || {})[pc[1]]) || 0; }
    // T326: "{1} less to cast for each creature you attacked with this turn" (Search Party Captain), filed as a count of your
    // creatures with those words: each creature declared as an attacker this turn, once, still here or not (Game turnLog)
    if (/^creatures? you(?:'ve)? attacked with this turn$/i.test(String(of.text || '').trim()) && (!of.controller || of.controller === 'you')) return g.turnLog('attackedWith').length;
    // T344: "X, where X is the number of opponents who voted for a choice you didn't vote for" (Erestor of the Council): in the vote
    // just finished (its votes_finished event, or this ability's own vote); no vote: not known
    { const RV = require('./read/vote'), vw = Object.keys(of).length === 1 && /^opponents who voted for a choice you (?:didn'?t vote|voted) for$/i.test(String(of.text || '').trim()) && RV.votedWords(of.text);
      if (vw) { const V = ctx && ((ctx.evt && ctx.evt.votes) || ctx.votes); if (!V) return null; return (g.livingOpps ? g.livingOpps() : []).filter(p => p.game && RV.votedWith(V, g, p.game, vw === 'same')).length; } }
    // "…for each card in target opponent's hand" (Jeska's Will): the hand of the player chosen as its target (effects
    // handCountKey); none chosen, or no longer a legal target, counts nothing.
    // T6: "the damage dealt to target opponent this turn" (Knollspine Dragon): that player's (Game#damageOpp hurtN), chosen as a target
    if (n.target && n.target.who === 'target_opponent' && /^target opponent, damage dealt this turn$/i.test(String(of.text || '').trim())) {
      const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && p.opp && !p.opp.dead && p.opp.game;
      if (!h || (h.playerHexproof && h.playerHexproof())) return 0;
      return h.you.hurtKey === g.dmgKey() ? h.you.hurtN || 0 : 0;
    }
    // T115: "where X is the number of Islands target opponent controls" (Carpet of Flowers; effects.js handCountKey n.tpCount):
    // that player's permanents of the kind; none chosen, or no longer a legal target, counts nothing
    if (n.tpCount) {
      const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
      if (!h || (p.opp && h.playerHexproof && h.playerHexproof())) return 0;
      return h.bf.filter(o => matches(h, Object.assign({}, of, { controller: null }), o, ctx && ctx.src)).length;
    }
    // (a319 game 68, Tibalt, the Fiend-Blooded: "−4: Tibalt deals damage equal to the number of cards in target player's hand to that
    // player", the count filed with no target of its own): the hand of the one player the ability targets; before one is chosen (the
    // AI's weighing), the fullest opponent's hand
    if (!(n.target && ctx && ctx.tpPick && ctx.tpPick.has(n)) && of.zone === 'hand' && /^target (?:player|opponent)'s hand$/i.test(String(of.text || '').trim()) && Object.keys(of).every(k => k === 'zone' || k === 'text')) {
      const ps = ctx && ctx.tpPick ? [...new Set([...ctx.tpPick.values()].filter(Boolean))] : [];
      if (ps.length === 1) { const p = ps[0], h = p.self ? g : p.opp && !p.opp.dead && p.opp.game; return h ? h.you.hand.length : 0; }
      if (!ps.length) return Math.max(0, ...(g.livingOpps ? g.livingOpps() : []).map(p => (p.game && p.game.you.hand.length) || 0));
    }
    if (n.target && /^target_(opponent|player)$/.test(n.target.who || '') && of.zone === 'hand' && ctx && ctx.tpPick && ctx.tpPick.has(n)) {
      const p = ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
      if (!h || (p.opp && h.playerHexproof && h.playerHexproof())) return 0;
      return h.you.hand.filter(o => !of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase()))).length;
    }
    // e3 (Inquisition): "the number of white cards in their hand" after "Target player reveals their hand": that player's hand (the one
    // player the ability targeted, ctx.tpPick; else the player it is about, ctx.tpNow), the data's colours / types
    if (!n.target && of.zone === 'hand' && /^(?:[a-z]+ )?cards in (?:their|that player'?s) hand$/i.test(String(of.text || '').trim()) && ctx) {
      const ps = ctx.tpPick && ctx.tpPick.size ? [...new Set(ctx.tpPick.values())] : ctx.tpNow ? [ctx.tpNow] : [];
      const p = ps.length === 1 ? ps[0] : null, h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
      if (!h) return 0;   // (no player chosen, or gone: counts nothing, as n.tpCount)
      return h.you.hand.filter(o => (!of.colors || !of.colors.length || of.colors.some(c => (o.def.colors || []).includes(c))) && (!of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase())))).length;
    }
    // T118: "<noun> target opponent controls" filed as every opponent's (effects.js handCountKey made the player a target): that player's
    if (n.target && /^target_(opponent|player)$/.test(n.target.who || '') && of.controller === 'opp' && !of.text && (!of.zone || of.zone === 'battlefield') && ctx && ctx.tpPick && ctx.tpPick.has(n)) {
      const p = ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
      if (!h || (p.opp && h.playerHexproof && h.playerHexproof())) return 0;
      const sub = Object.assign({}, of, { controller: null });
      return h.bf.filter(o => matches(h, sub, o, ctx.src)).length;
    }
    // Volo: "a card for each creature type noted for target permanent you control named Volo's Journal" — the types the
    // Journal noted (Game#cast), the fullest one of that name.
    { const vm = /^creature types? noted for (?:target )?permanent you control named (.+)$/i.exec(String(of.text || '').trim());
      if (vm && ctx && ctx.picked && ctx.picked.has(n)) { const j = ctx.picked.get(n).find(o => o.zone === 'battlefield'); return j ? (j.noted || []).length : 0; }   // the Journal it targeted
      if (vm) return g.bf.filter(o => lc(o.def.name) === lc(vm[1])).reduce((k, o) => Math.max(k, (o.noted || []).length), 0); }
    // "…for each permanent destroyed this way": what the effect before it removed.
    if (/\b(destroyed|exiled|sacrificed) this way\b/i.test(of.text || '') && ctx && ctx.removedAll) return ctx.removedAll.length;
    // P18: "You draw a card for each card discarded this way" (Syphon Mind): what the discard before it really discarded
    { const dk = /^(?:([a-z ,-]+?) )?cards? discarded this way$/i.exec(String(of.text || '').trim());
      if (dk && ctx && ctx.discarded) { const RDI = require('./read/discard'), f = dk[1] ? RDI.cardKind(dk[1].toLowerCase()) : null; if (!dk[1] || f) return ctx.discarded.filter(o => !f || RDI.fits(o, f)).length; } }
    if (/^(?:each )?opponent who can'?t discard a card$/i.test(of.text || '')) return ctx && ctx.couldntDiscardWho ? ctx.couldntDiscardWho.filter(h => h !== g).length : (ctx && ctx.couldntDiscard) || 0;   // Cruel Grimnarch
    { const cm = /^([a-z+/0-9-]+) counters? on (?:this|it) ?([a-z]*)$/i.exec(String(of.text || '').trim()); if (cm && ctx && ctx.src) { const on = ctx.staticSrc && cm[2] && !/creature/i.test(cm[2]) ? ctx.staticSrc : ctx.src; return ((on.counters || {})[cm[1].toLowerCase()]) || 0; } }
    // read/gy_whose.js (n.gyOf): the graveyard(s) the words name, not the controller's own: every player's ("in all
    // graveyards"), the opponents', or the targeted / named player's ("in target player's graveyard", "in that player's
    // graveyard": the player this step targets, else the one an earlier step of the ability did; none: nothing counted)
    if (of.zone === 'graveyard' && n.gyOf) {
      const fits = o => (!of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase()))) && (!of.sub || !of.sub.length || of.sub.some(s => (o.def.subLc || []).includes(String(s).toLowerCase())));
      let hs;
      if (n.gyOf === 'all') hs = g.table ? g.table.games : [g];
      else if (n.gyOf === 'opps') hs = g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : [];
      else { let p = ctx && ctx.tpPick && ctx.tpPick.has(n) ? ctx.tpPick.get(n) : ctx && ctx.tpNow; if (!p && ctx && ctx.tpPick) for (const v of ctx.tpPick.values()) if (v && (v.self || v.opp)) p = v;
        const h = p ? (p.self ? g : p.opp && p.opp.game) : null; hs = h ? [h] : []; }
      return hs.reduce((k, h) => k + h.you.graveyard.filter(fits).length, 0);
    }
    // c5c34c (Death's Approach): "creature cards in its controller's graveyard": the enchanted creature's controller's graveyard
    if (of.zone === 'graveyard' && /^(?:([a-z]+) )?cards? in its controller'?s graveyard$/i.test(String(of.text || '').trim())) { const s0 = (ctx && (ctx.staticSrc || ctx.src)) || null, host = s0 && s0.attachedTo, h = host ? (host.home || g) : (s0 && s0.home) || g;
      return h.you.graveyard.filter(o => !of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase()))).length; }
    // "…the number of cards in your opponents' graveyards" (Consuming Aberration): the real graveyards at a table.
    if (g.table && of.zone === 'graveyard' && of.controller === 'opp') return g.livingOpps().reduce((a, p) => a + (p.game ? p.game.you.graveyard.filter(o => !of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase()))).length : 0), 0);
    // trip3 (Mycosynth Fiend): "for each poison counter your opponents have": the living opponents' poison, summed (playerCounters)
    if (/^poison counters (?:your opponents|each opponent) ha(?:ve|s)$/i.test(String(of.text || '').trim())) return g.livingOpps().reduce((k, o) => k + playerCounters(o, 'poison'), 0);
    // Sisay: "for each color among other legendary permanents you control".
    // K5: the data also holds it as { types: ['land'], controller: 'you', text: 'differently named' } (strange new worlds: The Traveler)
    // (a202 g27, Emil, Vastlands Roamer: the words only in the count's formula, its filter plain lands you control)
    if (/^differently named lands you control$/i.test(String(of.text || '').trim()) || (!of.text && /^differently named lands you control$/i.test(String(n.formula || '').trim()) && (of.types || []).length === 1 && /^land$/i.test(of.types[0]) && of.controller === 'you' && !of.zone) || (/^differently named$/i.test(String(of.text || '').trim()) && (of.types || []).length === 1 && /^land$/i.test(of.types[0]) && of.controller === 'you' && !of.zone)) return new Set(g.bf.filter(o => o.def.isLand || (g.isLandObj && g.isLandObj(o))).map(o => o.def.name)).size;   // All-Fates Scroll
    if (/^differently named tokens you control$/i.test(String(of.text || '').trim()) && of.token) return new Set(g.bf.filter(o => o.isToken && !o.phasedOut).map(o => o.def.name)).size;   // c5c34c (Neriv, Crackling Vanguard)
    if (/^legendary,? counted by colou?r$/i.test(String(of.text || '').trim())) { const os = select(g, Object.assign({}, of, { text: 'legendary' }), ctx && ctx.src, null); return new Set(os.flatMap(o => o.def.colors || [])).size; }
    // "…for each creature your opponents control" (Riot Control): the other players' battlefields at a table.
    if (g.table && of.controller === 'opp' && (!of.zone || of.zone === 'battlefield')) return g.foreignBf().filter(o => matches(g, of, o, ctx && ctx.src, ctx && ctx.evt && ctx.evt.obj)).length;
    // "Target player draws X cards …, where X is the number of creatures they control of the chosen type" (Pact of the
    // Serpent): the battlefield of the player this effect is about (effects.js runList's ctx.tpNow), whichever player that is.
    { const TC = /\b(?:they control|that player controls)\b/i;
      if (ctx && ctx.tpNow && TC.test(of.text || '')) {
        const h = ctx.tpNow.self ? g : ctx.tpNow.opp && ctx.tpNow.opp.game;
        if (!h || h.eliminated) return 0;
        const sub = Object.assign({}, of, { controller: null, text: String(of.text).replace(TC, ' ').replace(/\s+/g, ' ').trim() });
        return h.bf.filter(o => matches(h, sub, o, ctx.src)).length;
      } }
    // T216 (read/set_pt.js): "cards in all graveyards" filed as a graveyard count: every player's graveyard at the table
    if (of.allGy && of.zone === 'graveyard') { const sub = Object.assign({}, of, { allGy: undefined, controller: null, all: undefined }); return (g.table ? g.table.games : [g]).reduce((s, h) => s + h.you.graveyard.filter(o => matches(h, sub, o, ctx && ctx.src)).length, 0); }
    // trip3 (Lumbering Battlement: "gets +2/+2 for each card exiled with it"): the cards in any exile its own exile marked (or holds
    // until it leaves: src.exileUntil)
    // (a413 game 37, Pinnacle Starcage: "Put each card exiled with this artifact into its owner's graveyard": any permanent's "this <type>")
    if (/^(?:each )?cards? exiled with (?:it|this (?:creature|artifact|enchantment|land|permanent)|~)$/i.test(String(of.text || '').trim()) && ctx && ctx.src) { const sc = ctx.src;
      return (g.table ? g.table.games : [g]).reduce((n, h) => n + h.you.exile.filter(o => o.exiledWith === sc || (sc.exileUntil || []).some(u => (u.o || u) === o)).length, 0); }
    let k = select(g, of, ctx && ctx.src, ctx && ctx.evt && ctx.evt.obj).length;
    // "…for each creature on the battlefield": everyone's, at a table.
    // (T326 day A: "face-down creatures on the battlefield", Ixidron: the words say every player's too)
    if (g.table && (of.all || /\bon the battlefield$/i.test(String(of.text || '').trim())) && (!of.controller || of.controller === 'any') && (!of.zone || of.zone === 'battlefield')) k += g.foreignBf().filter(o => matches(g, Object.assign({}, of, { controller: null }), o, ctx && ctx.src)).length;
    return k;
  }
  // "Add {R} for each card in target opponent's hand" filed as a formula (Rousing Refrain): the chosen player's hand (effects handCountKey)
  if (n.kind === 'variable' && n.target && /^for each card in target (opponent|player)'s hand$/i.test(String(n.formula || '').trim())) {
    const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
    return !h || (p.opp && h.playerHexproof && h.playerHexproof()) ? 0 : h.you.hand.length;
  }
  const f = lc(n.formula);
  const src = ctx && ctx.src;
  // T142: "the number of <noun> the chosen player controls" / "... in the chosen player's hand / graveyard" (Skyshroud War Beast,
  // Sewer Nemesis, Entropic Specter, Pallimud, Lost Order of Jarkeld): the player its source chose as it entered (obj.chosenPlayer,
  // Game#1355), counted as that player's own "you control" / "your <zone>" amount; no player chosen: 0
  // Read only for the nouns below (countable's stand-in game cannot tell a known "you control" noun from an unknown one).
  { const CP = /^(?:(\d+) plus )?the number of (cards|creatures|lands|tapped lands|nonbasic lands|artifacts|enchantments|(?:(?:white|blue|black|red|green) )?creature cards) (?:the chosen (?:player|opponent) controls|in the chosen (?:player|opponent)'s (hand|graveyard))$/.exec(f.trim().replace(/\.$/, ''));
    if (CP && (CP[3] ? /cards$/.test(CP[2]) : !/cards$/.test(CP[2]))) {
      const own = (ctx && ctx.staticSrc) || src, P = own && own.chosenPlayer, h = P && (P.game || P);
      if (!h || !Array.isArray(h.bf)) return 0;
      if (h.eliminated === true) return 0;
      const plus = CP[1] ? +CP[1] : 0, noun = CP[2];
      if (CP[3]) { const col = /^(white|blue|black|red|green) /.exec(noun), C = col ? { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[col[1]] : null;
        return plus + h.you[CP[3]].filter(o => noun === 'cards' || (o.def.isCreature && (!C || (o.def.colors || []).includes(C)))).length; }
      const land = o => o.def.isLand || (h.isLandObj && h.isLandObj(o));
      const fit = { creatures: o => h.isCreature(o), lands: land, 'tapped lands': o => land(o) && o.tapped, 'nonbasic lands': o => land(o) && !(o.def.supertypes && o.def.supertypes.has && o.def.supertypes.has('basic')),
        artifacts: o => o.def.types.has('artifact'), enchantments: o => o.def.types.has('enchantment') }[noun];
      return plus + h.bf.filter(o => !o.phasedOut && fit(o)).length;
    } }
  if (/^(?:x,? (?:where x is )?)?the number of differently named lands you control$/.test(f.trim().replace(/\.$/, ''))) return new Set(g.bf.filter(o => o.def.isLand || (g.isLandObj && g.isLandObj(o))).map(o => o.def.name)).size;   // K5: strange new worlds (Deep Space Scan, Species 8472)
  if (/^(?:for each time |the number of times )you'?ve cast your commander from the command zone this game$/.test(f.trim())) return g.you.commanderCasts || 0;
  if (/^(?:x, where x is )?the number of creatures in your party$|^for each creature in your party$/.test(f.trim())) return partySize(g);
  { const cc = /^(\w+) \+1\/\+1 counters? for each time you'?ve cast your commander from the command zone this game$/.exec(f.trim()); if (cc) return (WORD_NUM[cc[1]] || +cc[1] || 1) * (g.you.commanderCasts || 0); }   // The Swarmlord
  { const hx = /^half x, rounded (down|up)$/.exec(f.trim()); if (hx) { const x = ctx && ctx.x != null ? ctx.x : src && src.paidX != null ? src.paidX : src && src.zone === 'battlefield' ? 0 : null; if (x == null) return null; return hx[1] === 'down' ? Math.floor(x / 2) : Math.ceil(x / 2); } }
  // "+1/+1 for each +1/+1 counter on this Aura" (Nyxborn Hydra): the static's own source, an Aura or permanent.
  // "…for each corpse counter on this artifact" (Crowded Crypt, sacrificed as the cost): the last known counters (608.2h).
  { const fc = /^(?:[+-]\d+\/[+-]\d+ )?for each ([a-z+/0-9-]+) counter on this (aura|permanent|artifact|creature|enchantment|land|vehicle|equipment)$/.exec(f.trim()); if (fc && src) { const on = (ctx && ctx.staticSrc) || src; const cs = on.zone === 'battlefield' ? on.counters : (on.counters || on.lastCounters); return ((cs || {})[fc[1]]) || 0; } }
  // T344 (Wheel of Misfortune): "damage equal to the highest number": of the secret bid just revealed (effects.js bidOp)
  { const bm = /^the (highest|lowest) number$/.exec(f.trim()); if (bm) { const B = ctx && ctx.bids; return B ? B[bm[1] === 'highest' ? 'high' : 'low'] : null; } }
  if (/cards? in your hand/.test(f)) return g.you.hand.length;
  { const hm = /^half the number of ([a-z]+?)s? you control, rounded (down|up)$/.exec(f.trim()); if (hm) { const w = hm[1], k = g.bf.filter(o => o.def.subLc.includes(w) || (w === 'creature' && g.isCreature(o)) || o.def.types.has(w)).length; return hm[2] === 'down' ? Math.floor(k / 2) : Math.ceil(k / 2); } }
  if (/^(?:draw a card )?for each opponent who controls fewer creatures than you$/.test(f.trim())) { const mine = g.bf.filter(o => g.isCreature(o)).length; return g.table ? g.livingOpps().filter(p => p.game && p.game.bf.filter(o => p.game.isCreature(o)).length < mine).length : 0; }
  // Moraug: "+1/+0 for each time it has attacked this turn" — the creature being pumped.
  if (/for each time it has attacked this turn$/.test(f.trim())) { const o = (ctx && ctx.obj) || null; return o ? (o.attackedKey === g.turnKey ? o.attacksTurn || 0 : 0) : 0; }
  // Tarmogoyf, Nighthawk Scavenger: the card types among the cards in every / each opponent's graveyard
  { const tm = /card types? among cards in (all|your opponents'?) graveyards/.exec(f); if (tm) { const gs = (g.table ? g.table.games : [g]).filter(h => tm[1] === 'all' || h !== g); return new Set(gs.flatMap(h => h.you.graveyard).flatMap(o => [...o.def.types])).size; } }
  // trip3 (Command Chair): "X is the greatest mana value among commanders you control": commanders on the battlefield under your
  // control (none: 0)
  if (/^(?:x,? where x is )?the greatest mana value among commanders you control$/.test(f.trim().replace(/\.$/, ''))) { const h = (src && src.home) || g; return Math.max(0, ...h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && o.isCommander && (o.home || h) === h).map(o => o.def.mv || 0)); }
  // "the greatest mana value among your commanders" (Cactus Preserve, Majestic Genesis): the commanders you own, wherever they are
  if (/^(?:x, where x is )?the greatest mana value among your commanders$/.test(f.trim().replace(/\.$/, ''))) { const h = (src && src.home) || g; return Math.max(0, ...[h.commander, h.commander2].filter(Boolean).map(o => { const d = o.frontDef || (o.shape ? o.shape.def0 : o.def); return d.mv || 0; })); }
  if (/card types? among cards in your graveyard/.test(f)) return new Set(g.you.graveyard.flatMap(o => [...o.def.types])).size;   // ("for each card type among …": Ursine Monstrosity, singular)
  // RF3 (Wick's Patrol, Kraven's Last Hunt, Carrion Grub): "the greatest mana value / power among [creature] cards in your
  // graveyard" is the largest value, not the number of cards (the line below); 0 with none
  { const gm = /^(?:x, where x is )?(?:equal to )?(?:the )?greatest (mana value|power|toughness) among (?:(creature|artifact|land|instant|sorcery|enchantment|permanent) )?cards in your graveyard$/.exec(f.trim().replace(/\.$/, ''));
    if (gm) { const cs = g.you.graveyard.filter(o => !gm[2] || (gm[2] === 'permanent' ? o.def.isPermanent : gm[2] === 'creature' ? o.def.isCreature : o.def.types.has(gm[2])));
      return Math.max(0, ...cs.map(o => (gm[1] === 'mana value' ? o.def.mv : gm[1] === 'power' ? o.def.basePower : o.def.baseToughness) || 0)); } }
  if (/cards? in your graveyard/.test(f)) return g.you.graveyard.length;
  { // "…the number of [creature] cards in your opponents' graveyards": real graveyards at a table.
    const om = /(?:number of )?(creature |land |instant and sorcery |)cards? in (?:your |all )?opponents'? graveyards?/.exec(f);
    if (om) {
      if (!g.table) return null;
      const w = om[1].trim();
      return g.livingOpps().reduce((k, p) => k + p.game.you.graveyard.filter(o => !w || (w === 'instant and sorcery' ? o.def.types.has('instant') || o.def.types.has('sorcery') : o.def.types.has(w))).length, 0);
    }
  }
  if (/^the number of creatures that were exiled under your opponents'? control this turn$/.test(f.trim())) return g.table ? g.table.exiledFromOthers(g) : 0;
  // "Whenever you attack with one or more creatures, untap up to X lands, where X is the greatest power among those creatures"
  // (Shriekwood Devourer): the creatures attacking (the you_attack event comes after they are declared)
  if (/^the greatest power among those creatures$/.test(f.trim()) && ctx && ctx.evt && ctx.evt.amount != null) return Math.max(0, ...g.bf.filter(o => o.attacking && g.isCreature(o)).map(o => g.chars(o).power));
  // T326 (Coram, the Undertaker): "the greatest power among creature cards in all graveyards": the printed power of each creature
  // card in every player's graveyard (0 with none; a */* card's power counts as 0 there, 208.2a: its ability works only on the stack
  // and battlefield)
  if (/^the greatest power among creature cards in all graveyards$/.test(f.trim())) { const gs = g.table ? g.table.games.filter(h => !h.eliminated) : [g];
    return Math.max(0, ...gs.flatMap(h => h.you.graveyard).filter(o => o.def.types.has('creature')).map(o => (Number.isFinite(+o.def.basePower) ? +o.def.basePower : 0))); }
  { // "the greatest power among non-Human creatures you control"
    const gp = /^the greatest power among (?:non-([a-z]+) )?creatures you control$/.exec(f.trim());
    if (gp) return Math.max(0, ...g.bf.filter(o => g.isCreature(o) && !(gp[1] && o.def.subLc.includes(gp[1]))).map(o => g.chars(o).power));
  }
  if (/^(x, )?where x is the difference$/.test(f.trim()) && ctx && ctx.src && /starting life total/i.test(ctx.src.def.text || '')) return Math.max(0, 40 - g.you.life);   // Shadow of Mortality
  // "the number of Zombies sacrificed this way" (Empty the Laboratory): what the sacrifice before it took (effects sacrifice_forced).
  if (/^the number of [a-z ]+ sacrificed this way$/.test(f.trim()) && ctx && ctx.sacrificedAll) return ctx.sacrificedAll.length;
  // P18: "For each opponent who can't, you draw a card" (Refurbished Familiar, Aclazotz): the opponents the discard before it found
  // with no card (ctx.couldntDiscardWho)
  if (/^for each opponent who can'?t$/.test(f.trim()) && ctx && ctx.couldntDiscardWho) return ctx.couldntDiscardWho.filter(h => h !== g).length;
  // P46: "1 life for each land card milled this way" (Dune Chanter): what the mill before it really took (ctx.milled)
  // (T16: "for each creature card put into your graveyard this way" after "Mill four cards", Song of Blood: the same cards)
  // (T326: "draw a card for each land card put into their graveyard this way" after "target opponent mills three cards", Patient
  // Rebuilding: that player's milled cards, each in its owner's graveyard)
  { const mw = ctx && ctx.milled && (/^(?:(\w+) life |a card )?(?:for each|the number of) (?:([a-z ,-]+?) )?cards? milled this way$/.exec(f.trim()) || (ctx.milled.every(o => o.zone === 'graveyard' && (/\btheir graveyard\b/.test(f) || (o.owner || o.home || g) === g)) ? /^(?:(\w+) life |a card )?(?:for each|the number of) (?:([a-z ,-]+?) )?cards? put into (?:your|their) graveyard this way$/.exec(f.trim()) : null));
    const RDI = mw && require('./read/discard'), fk = mw && mw[2] ? RDI.cardKind(mw[2]) : null;
    if (mw && (!mw[2] || fk)) { const per = mw[1] ? (WORD_NUM[mw[1]] || +mw[1]) : 1; return Number.isFinite(per) ? per * ctx.milled.filter(o => !fk || RDI.fits(o, fk)).length : null; } }
  // P18 (read/discard.js): "for each card discarded this way" (Recall), "for each card type among nonland cards discarded this way"
  // (Occult Epiphany): what the discard before it really discarded (ctx.discarded)
  { const dw = ctx && ctx.discarded && (/^for each card type among (?:([a-z ,-]+?) )?cards discarded this way$/.exec(f.trim()) || /^(?:(\w+) life )?(?:for each|the number of) (?:([a-z ,-]+?) )?cards? discarded this way$/.exec(f.trim()));
    const RDI = dw && require('./read/discard'), kind = dw && (/card type among/.test(f) ? dw[1] : dw[2]), fk = kind ? RDI.cardKind(kind) : null;
    if (dw && (!kind || fk)) { const cs = ctx.discarded.filter(o => !fk || RDI.fits(o, fk));
      if (/card type among/.test(f)) { const ts = new Set(); for (const o of cs) for (const t of o.def.types) if (['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].includes(t)) ts.add(t); return ts.size; }
      const per = !/card type among/.test(f) && dw[1] ? (WORD_NUM[dw[1]] || +dw[1]) : 1; return Number.isFinite(per) ? per * cs.length : null; } }
  // T326 (Devouring Greed): "… for each Spirit sacrificed this way" after an optional "sacrifice any number" cost: the spell's
  // sac_any picks (Game#cast obj.sacAnyDone; read/amount.js gives the "2 plus 2 life" around it)
  // T326 (Monstrous Emergence): "the power of the creature you chose or the card you revealed": the creature its behold cost
  // took (Game#cast obj.beheldPower, as it was then); none chosen yet (a spell not cast): none
  // c5c34c (Shapeshifter, read/set_pt.js cda): the number its choices kept on it (none chosen: 0)
  if (/^(?:7 minus )?the last chosen number$/.test(f.trim()) && src) { const v = Number.isFinite(src.chosenNumber) ? src.chosenNumber : 0; return /^7 minus /.test(f.trim()) ? 7 - v : v; }
  if (/^(?:x, where x is )?(?:the )?power of (?:the creature you chose or the card you revealed|the chosen creature or card)$/.test(f.trim()) && src && src.def) return src.beheldPower != null ? Math.max(0, src.beheldPower) : 0;
  { const sacAnyLine = () => !!(src && src.def && (src.def.additional || []).some(x => require('./read/cost').additional(x, src.def).kind === 'sac_any'));   // (none recorded: none sacrificed)
    if (/^for each [a-z]+ sacrificed this way$/.test(f.trim()) && src && (src.sacAnyDone != null || sacAnyLine())) return src.sacAnyDone || 0;
    if (/^(?:x, where x is )?the total power of the sacrificed creatures$/.test(f.trim()) && src && (src.sacAnyPower != null || sacAnyLine())) return src.sacAnyPower || 0; }   // T326 (Corpse Cobble, Soulblast: Game#cast obj.sacAnyPower)
  if (/your life total/.test(f)) return g.you.life;
  // T100: "X is the total mana value of historic permanents / noncreature artifacts you control" (Excalibur, Metalwork Colossus)
  { const tm = /^(?:x,? (?:where x is )?)?the total mana value of (.+?) you control$/.exec(f.trim().replace(/\.$/, '')); if (tm) { const os = phraseObjs(g, tm[1], src); if (os) return os.reduce((k, o) => k + (o.def.mv || 0), 0); } }
  if (/^(x, where x is )?the total power of (other )?creatures you control$/.test(f.trim())) return g.bf.filter(o => g.isCreature(o) && !(/other/.test(f) && o === src)).reduce((k, o) => k + Math.max(0, g.chars(o).power), 0);
  if (/^(x, where x is )?the total toughness of (other )?creatures you control$/.test(f.trim())) return g.bf.filter(o => g.isCreature(o) && !(/other/.test(f) && o === src)).reduce((k, o) => k + Math.max(0, g.chars(o).toughness), 0);
  if (/any number/.test(f)) return Infinity;
  if (/^one mana\b/.test(f.trim())) return 1;
  // T326 (Spoils of the Vault): "you lose 1 life for each of the exiled cards": the cards the reveal before it exiled
  if (/^(?:1 life )?for each of the exiled cards$/.test(f.trim()) && ctx) { const L = [...new Set([].concat(ctx.exiled || [], ctx.exiledWay || []))].filter(o => o && o.zone === 'exile'); return L.length; }
  // T326 (Jagged Poppet: "that player discards cards equal to the damage"): the damage the trigger heard
  if (/\bthat (many|much)\b|damage dealt this way|the damage dealt|\bequal to the damage$/.test(f) && ctx && ctx.evt && ctx.evt.amount != null) return ctx.evt.amount;
  // (T326: "the spell's mana value", Dovescape: the same spell, the cast event's)
  if (/^(?:that|the) spell'?s mana value$/.test(f.trim()) && ctx && ctx.evt && ctx.evt.obj) return mvNow(ctx.evt.obj);   // (house A44: with the X chosen for it)
  // T100: a spell's "target spell … that spell's mana value" (Imp's Mischief): the one spell this ability targeted (ctx.picked)
  if (/^(?:that|the) spell'?s mana value$/.test(f.trim()) && ctx && ctx.picked) {
    const sp = [...ctx.picked.entries()].filter(([k]) => k && k.target && k.target.object && (k.target.object.types || []).includes('spell')).flatMap(([, v]) => v || []).map(o => (o && !o.def && o.obj && o.obj.def ? o.obj : o)).filter(o => o && o.def);   // (a stack item: its card)
    if (sp.length === 1) return mvNow(sp[0]);
  }
  // "the number of counters among creatures target player controls": you are the player with the counters.
  // T299: "target player" is the player chosen on announce (effects.js handCountKey ctrAmong; before: always you, silently)
  // twin (Cruel Calculations; effects.js handCountKey libGy): the cards put into the chosen player's graveyard from their library this turn
  if (n && n.libGy) { const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
    if (!h || (p.opp && h.playerHexproof && h.playerHexproof())) return 0;
    return h.libGyKey === (h.table ? h.table.turnId() : h.turnKey) ? h.libGyN || 0 : 0; }
  if (n && n.ctrAmong) { const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
    if (!h || (p.opp && h.playerHexproof && h.playerHexproof())) return 0;
    return h.bf.filter(o => h.isCreature(o)).reduce((k, o) => k + Object.values(o.counters || {}).reduce((a, b) => a + (b > 0 ? b : 0), 0), 0); }
  if (/^the number of counters among creatures (target player|you) controls?$/.test(f.trim())) return g.bf.filter(o => g.isCreature(o)).reduce((n, o) => n + Object.values(o.counters || {}).reduce((a, b) => a + b, 0), 0);
  // "equal to its power", read after it died: as it last was on the battlefield.
  if (/^(equal to )?(its|this creature'?s) power$/.test(f.trim()) && src && src.zone !== 'battlefield' && src.lastPower != null) return Math.max(0, src.lastPower);
  // "Discard your hand, then draw that many" — the count from the step before. Opponents' hands are unknown,
  // so "the greatest number a player discarded" is read as your own count (a lower bound).
  if (/\bthat many\b|greatest number of cards a player discarded/.test(f) && ctx && ctx.amount != null) return ctx.amount;
  if (/basic land types? among lands you control/.test(f)) return new Set(g.bf.filter(o => o.def.isLand).flatMap(o => o.def.subLc.filter(s => BASIC_TYPES.has(s)))).size;
  { const pcm = /^(?:for each|the number of) (experience|energy) counters? you have$/.exec(f.trim()); if (pcm) return ((g.you.pcounters || {})[pcm[1]]) || 0; }
  if (/^for each time (it|this spell|this creature|this artifact) was kicked$/.test(f.trim())) return (src && src.kicked) || 0;
  // "This creature enters with two +1/+1 counters on it for each time it was kicked" (Vodalian Mindsinger): the data's formula keeps the count and the kind
  { const kk = /^(\w+) (?:[+-]\d+\/[+-]\d+|[a-z]+) counters? on (?:it|this creature) for each time (?:it|this creature) was kicked$/.exec(f.trim()); if (kk && (WORD_NUM[kk[1]] || +kk[1])) return (WORD_NUM[kk[1]] || +kk[1]) * ((src && src.kicked) || 0); }
  // Rumbling Aftershocks: "…equal to the number of times that spell was kicked" — the spell the trigger is about.
  if (/^(?:equal to )?the number of times that spell was kicked$/.test(f.trim())) { const sp = ctx && ctx.evt && ctx.evt.obj; return sp ? (sp.kicked || 0) : null; }
  // T163: "…equal to twice the number of times it was kicked" (Deathforge Shaman): the source's own kick count
  if (/^(?:equal to )?the number of times (?:it|this spell|this creature|this artifact) was kicked$/.test(f.trim())) return (src && src.kicked) || 0;
  // T163: "…twice the number of Goblins it devoured" (Voracious Dragon): what it devoured as it entered (702.82b, Game obj.devoured)
  { const dv = /^(?:equal to )?the number of ([a-z]+?)s? (?:it|this creature) devoured$/.exec(f.trim());
    if (dv && src) { const k = dv[1]; return (src.devoured || []).filter(o => k === 'creature' || k === 'permanent' || (o.def.subLc || []).includes(k) || (o.def.types && o.def.types.has(k))).length; } }
  // T163: "…X is twice the number of cards in all graveyards with the same name as that spell" (Dwarven Shrine): the spell the
  // trigger is about, counted in every seat's graveyard
  if (/^(?:equal to )?the number of cards in all graveyards with the same name as that spell$/.test(f.trim())) {
    const sp = ctx && ctx.evt && ctx.evt.obj; if (!sp || !sp.def) return null;
    const gs = g.table && g.table.games ? g.table.games : [g];
    return gs.reduce((n, h) => n + h.you.graveyard.filter(o => o.def.name === sp.def.name).length, 0);
  }
  let cm = /^(?:a card |1 |one )?for each ([a-z0-9+\/-]+) counter on (?:it|this [a-z]+|~|[a-z' ,]+)$/.exec(f.trim());
  if (cm && src) return ((src.zone !== 'battlefield' && src.lastCounters ? src.lastCounters : src.counters) || {})[cm[1]] || 0;   // left the battlefield (Hooded Hydra's dies trigger): as it last existed (608.2h)
  cm = /^twice x$/.exec(f.trim());
  if (cm) return ctx && ctx.x != null ? 2 * ctx.x : null;
  if (/(that card'?s|its|the revealed card'?s|the exiled card'?s) mana value/.test(f) && ctx && ctx.last && ctx.last[0]) return ctx.last[0].def.mv;
  // Mutate: "the number of times this creature has mutated".
  if (/^(?:x is )?the number of times (?:this creature|it|~) has mutated$/.test(f.trim())) { const o = ctx && ctx.src; return o && o.merged ? o.merged.length : 0; }
  // house playtest A40 (One Ring to Rule Them All: "each player mills cards equal to your Ring-bearer's power"): the creature chosen as
  // your Ring-bearer, as it is now; none: 0
  if (/^your ring-bearer'?s power$/.test(f.trim())) { const rb = g.ringBearer; return rb && rb.zone === 'battlefield' ? Math.max(0, (rb.home || g).chars(rb).power || 0) : 0; }
  // "the number of nonland cards milled this way" on a mill trigger: each card is its own event.
  if (/^(?:x is )?the number of (non-?land )?cards milled this way$/.test(f.trim()) && ctx && ctx.evt && ctx.evt.event === 'mill' && ctx.evt.obj) {
    // (house A23, The Wise Mothman: "whenever one or more nonland cards are milled" is one trigger for the whole mill, and for the
    // other mills of the same moment: Game#emit evt.more) the cards of those batches; a per-card trigger counts its one card
    const rec = ctx.triggerRec || ctx.rec, some = !!(rec && rec.a && /^(?:[^—]*— )?whenever one or more\b/i.test(String(rec.a.text || '')));
    const evs = some && ctx.evt.batch && ctx.evt.batch.events ? [ctx.evt.batch].concat(ctx.evt.more || []).flatMap(b => b.events || []) : [{ obj: ctx.evt.obj }];
    return evs.filter(x => x && x.obj && x.obj.def && !(/non-?land/.test(f) && x.obj.def.isLand)).length; }
  if (/^all( of them)?$/.test(f.trim())) return Infinity;
  if (ctx && ctx.itsPower != null && /^its power$/.test(f.trim())) return ctx.itsPower;   // each of several creatures' own power, summed (repeat_for_each)
  // Station: "Tap another creature you control: put charge counters equal to its power on this Planet": "its" is the
  // creature tapped to pay (as it is now, else as it was tapped), not the land or artifact with the ability.
  if (/^(equal to )?its power$/.test(f.trim()) && ctx && ctx.costTapped && ctx.costTapped.length && !(src && g.isCreature(src) && !(src.def && src.def.stationTiers))) {   // (D4f K't'inga: a Spacecraft that is a creature still stations with the tapped creature's power)
    // (T326 Tapestry Warden: a creature with toughness greater than its power stations using its toughness)
    const tw = !!(src && src.def && src.def.stationTiers) && g._rdFlag && g._rdFlag('stationByToughnessGt');
    // (T326 Sulu, Heroic Helmsman: a creature that stations Spacecraft as though its power were tripled)
    const tri = t => !!(src && src.def && (src.def.subLc || []).includes('spacecraft') && t.obj && t.obj.def && !t.obj.neutered && require('./read/restriction').tripleCrew(t.obj.def)) ? 3 : 1;
    return ctx.costTapped.reduce((n, t) => n + tri(t) * (t.obj.zone === 'battlefield' && g.isCreature(t.obj) ? (c => Math.max(0, tw && c.toughness > c.power ? c.toughness : c.power))(g.chars(t.obj)) : t.power), 0);
  }
  // T291: "Destroy target nonartifact creature. Its controller mills cards equal to that creature's power" (Grisly Spectacle): in a
  // spell or ability that is not about an event or a sacrifice, "that creature" is the creature an earlier effect of it targeted,
  // as it last existed if it has left the battlefield (608.2h); it was read as the spell's own power (0)
  { const m = /^(?:cards |damage |life )?(?:equal to )?that creature'?s (power|toughness)$/.exec(f.trim());
    const o = m && ctx && !ctx.sacrificed && !(ctx.evt && ctx.evt.obj && ctx.evt.obj.def) && ctx.picked ? [...ctx.picked.values()].map(xs => xs && xs[0]).find(x => x && x.def && x !== src) : null;
    if (o) { const lk = o.zone !== 'battlefield' && o.lki && o.lki.moves === o.moves ? o.lki : null; const h = o.home || g;
      if (lk) return Math.max(0, lk[m[1]] || 0); if (o.zone === 'battlefield') return Math.max(0, h.chars(o)[m[1]]); } }
  // T303 (Disciple of Bolas: "sacrifice another creature. You gain X life and draw X cards, where X is that creature's power"): the
  // sacrifice before it found nothing to sacrifice (effects.js sets ctx.sacrificedAll []): there is no "that creature", X is 0 (was
  // the source's own power)
  if (/^(?:x,? (?:where x is )?)?(?:equal to )?that creature'?s (?:power|toughness)$/.test(f.trim()) && ctx && Array.isArray(ctx.sacrificedAll) && !ctx.sacrificedAll.length && !ctx.sacrificed && !(ctx.evt && ctx.evt.obj && ctx.evt.obj !== src)) return 0;
  if (src && /(\bits|'s|this creature'?s?|~'s) power\b/.test(f) && !/greatest|total|equipped|enchanted|sacrificed|target/.test(f) && !(/\bthat creature'?s\b/.test(f) && ctx && ctx.sacrificed && ctx.sacrificed.zone !== 'battlefield') && !(/\bthat creature'?s\b/.test(f) && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj !== src && ctx.evt.obj.def)) return Math.max(0, g.chars(src).power);   // (T220: "that creature's power" of a trigger about another creature is that creature's, below: Belligerent Yearling)
  if (/number of creatures you control/.test(f)) return g.bf.filter(o => o.def.isCreature).length;
  if (/number of lands you control/.test(f)) return g.landCount();
  if (/number of artifacts you control/.test(f)) return g.bf.filter(o => o.def.types.has('artifact')).length;
  if (/number of opponents/.test(f)) return g.opps.filter(o => !o.dead).length;
  if (src && /^(this creature'?s?|its|~'s) toughness$/.test(f.trim())) return Math.max(0, g.chars(src).toughness);
  if (/creatures? that died this turn/.test(f)) return diedAll(g);   // any player's creatures (Mahadi, Emporium Master)
  if (/life (your opponents have|an opponent has|opponents have) lost this turn/.test(f)) return g.oppLossTurn || 0;
  if (/^(the )?damage dealt this way$|^that much$/.test(f.trim()) && ctx && ctx.amount != null) return ctx.amount;
  // T326: "Choose a creature type. You gain 2 life for each permanent you control of that type." (Luminescent Rain): the phrase's
  // permanents of the type chosen (src.chosenType / ctx.chosenType; a changeling is every type, 702.73a); none chosen: not known
  { const cm = /^(?:(\d+) (?:life |damage )?)?(?:for each|the number of) (.+?) you control of (?:that|the chosen) (?:creature )?type\.?$/.exec(f.trim());
    if (cm && !/attached|that share|among|counter|\bwith\b/.test(cm[2])) {
      const t = (src && src.chosenType) || (ctx && ctx.chosenType) || null, os = phraseObjs(g, cm[2], src);
      if (!t || !os) return null;
      return os.filter(o => hasSub(g, o, String(t).toLowerCase()) || !!o.def.changeling).length * (cm[1] ? +cm[1] : 1);
    } }
  {
    // trip3 (Urabrask's Anointer): "X is the number of permanents you control with oil counters on them": a counter kind on any permanent
    { const pm = /^(?:x,? (?:where x is )?)?the number of permanents you control with (?:an? |one or more )?([a-z0-9+\/-]+) counters? on (?:it|them)\.?$/.exec(f.trim());
      if (pm) return g.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && ((o.counters || {})[pm[1]] || 0) > 0).length; }
    // "4 life for each creature you control with power 4 or greater", "+1/+1 for each land you control", "the number of Forests you control"
    const gm = /(?:^|\b)(?:(\d+) (?:life |damage )?)?(?:for each|the number of|equal to the number of|x is the number of) (.+?) you control(?: with power (\d+) or greater)?(?: and (?:each )?(.+?) card in your graveyard)?\.?$/.exec(f.trim());
    if (gm && !/attached|that share|among|counter/.test(gm[2])) {
      let k = countPhrase(g, gm[2], src);
      if (k != null) {
        if (gm[3]) { const alts = gm[2].split(/\s+/).pop().replace(/s$/, ''); k = g.bf.filter(o => (alts === 'creature' ? o.def.isCreature : true) && g.isCreature(o) && g.chars(o).power >= +gm[3]).length; }
        if (gm[4]) { const w = gm[4].trim().replace(/s$/, ''); k += g.you.graveyard.filter(o => o.def.types.has(w) || o.def.subLc.includes(w)).length; }
        return k * (gm[1] ? +gm[1] : 1);
      }
    }
    // T326 (Power Surge): "the number of untapped lands they controlled at the beginning of this turn": that player's count as the
    // turn began (Table#_beginTurn landsAtStart); "they" is the event's player (each player's upkeep: that player)
    { const um = /^(?:x,? (?:where x is )?)?the number of untapped lands (they|you) controlled at the beginning of this turn\.?$/.exec(f.trim());
      if (um) { const ep = um[1] === 'you' ? g : (ctx && ctx.evt && (ctx.evt.player || ctx.evt.opp)) || (g.table && g.table.active) || null; const h = ep ? (ep.you ? ep : ep.game || null) : null;   // (t326: no event, an estimate: the active player's)
        if (!h || !g.table) return null; const r = h.landsAtStart; return r && r.key === g.table.turnId() ? r.untapped : 0; } }   // (no count this turn: none)
    // T267: "the number of artifacts your opponents control" (Viridian Lorebearers), "for each creature an opponent controls": the
    // same phrase over every other living player's battlefield at a table (Game#foreignBf)
    { const om = /^(?:x,? (?:where x is )?|\{\d+\} less to cast )?(?:for each|the number of) (.+?) (?:your opponents control|an opponent controls)( that could produce \{[wubrgc]\})?\.?$/i.exec(f.trim());   // (T326: Obsidian Charmaw's "that could produce {C}")
      if (om && g.table && !/attached|that share|among|counter|\bwith\b/.test(om[1])) { const os = phraseObjs(g, om[1], src, g.foreignBf()), pc = om[2] && /\{([wubrgc])\}/i.exec(om[2])[1].toUpperCase();
        if (os) return pc ? os.filter(o => o.def.isLand && (o.home || g).landProduces(o).includes(pc)).length : os.length; } }
    const am = /(?:for each|the number of) (.+?) attached to (?:it|this creature|equipped creature|enchanted creature)\.?$/.exec(f.trim());
    if (am && src) {
      const host = src.def.isEquipment || src.def.isAura ? src.attachedTo : src;
      const kinds = am[1].split(/\s+and\s+|\s+and\/or\s+|\s+or\s+/).map(w => w.trim().replace(/s$/, ''));
      if (!host) return 0;
      if (kinds.every(w => w === 'equipment' || w === 'aura')) return g.bf.filter(o => o.attachedTo === host && ((kinds.includes('equipment') && o.def.isEquipment) || (kinds.includes('aura') && o.def.isAura))).length;
    }
  }
  {
    const ft = f.trim().replace(/\.$/, '');
    const evt = ctx && ctx.evt;
    let q;
    // e2 (Urborg Lhurgoyf): "mill three cards for each time it was kicked": the number times its kicks (702.33)
    if ((q = /^(a|one|two|three|four|five|\d+) cards? for each time it was kicked$/.exec(ft))) return ({ a: 1, one: 1, two: 2, three: 3, four: 4, five: 5 }[q[1]] || +q[1]) * ((src && src.kicked) || 0);
    // Devotion: mana symbols of that colour among the costs of your permanents ("that color": your best one).
    if ((q = /your devotion to (white|blue|black|red|green|that colou?r)/.exec(ft) || /^devotion to (white|blue|black|red|green)$/.exec(ft))) {   // T18: the data's bare 'devotion to green' (Renata)
      const dev = c => devotionOf(g, [c]);
      return /that/.test(q[1]) ? (ctx && ctx.chosenColor ? dev(ctx.chosenColor) : Math.max(0, ...['W', 'U', 'B', 'R', 'G'].map(dev))) : dev(DEVOTION[q[1]]);
    }
    if ((q = /^(?:x, where x is )?(?:the number of |for each )?([a-z0-9+\/-]+) counters? on (?:this [a-z]+|it|~|[a-z' ,-]+)$/.exec(ft)) && src && !/^(a|an|the|one)$/.test(q[1])) return ((src.zone !== 'battlefield' && src.lastCounters ? src.lastCounters : src.counters) || {})[q[1]] || 0;   // left the battlefield ("When this creature dies, create X …", Chasm Skulker): as it last existed (608.2h)
    // T185: "for each mana from a Treasure spent to cast them / it" (Kalain): the entering or event object's (Game#cast obj.treasureMana)
    if (/^for each mana from a treasure spent to cast (?:it|them|that spell|this spell)$/.test(ft)) { const o = (ctx && ctx.obj) || (evt && evt.obj) || src; return o ? o.treasureMana || 0 : null; }
    // mix10 (Coin of Mastery): "for each mana from an artifact source spent to cast it": the units Game#cast recorded (obj.spentKinds); none when not cast
    if ((q = /^for each mana from an? (artifact|creature) source spent to cast (?:it|them|that spell|this spell)$/.exec(ft))) { const o = (ctx && ctx.obj) || (evt && evt.obj) || src; return o ? (Array.isArray(o.spentKinds) ? o.spentKinds.filter(x => x && x[q[1]]).length : 0) : null; }
    if ((q = /^for each mana from an? ([a-z]+) spent to cast (?:it|them|that spell|this spell)$/.exec(ft))) { const o = (ctx && ctx.obj) || (evt && evt.obj) || src; return o ? (o.manaFromSub || {})[q[1]] || 0 : null; }
    if (/^(the amount of )?mana spent to cast (it|this spell|this creature|that spell)$/.test(ft)) { const o = /that spell/.test(ft) && evt && evt.obj ? evt.obj : src; return o && o.manaSpent != null ? o.manaSpent : o && o === src && o.def && !o.wasCast ? 0 : null; }   // (T326, Wurmquake: not cast, no mana spent to cast it)
    // "for each unspent green mana you have" (Omnath, Locus of Mana): the units in the pool that are that colour.
    if ((q = /^for each unspent (white|blue|black|red|green) mana you have$/.exec(ft))) return g.you.pool.filter(u => String(u) === DEVOTION[q[1]]).length;   // (T122: a unit may carry a record)
    if (/^(?:equal to )?the number of attacking creatures you control$/.test(ft)) return g.bf.filter(o => o.attacking && g.isCreature(o)).length;
    if (/^(?:equal to )?the number of attacking creatures$/.test(ft)) return (g.table ? g.table.games : [g]).filter(h => !h.eliminated).reduce((n, h) => n + h.bf.filter(o => o.attacking && h.isCreature(o)).length, 0);   // (t326 Lightmine Field: any player's)   // Mishra, Claimed by Gix ("whenever you attack")
    // trip3 (Siani, Eye of the Storm): "the number of attacking creatures with flying" (only the active player attacks)
    if (/^the number of attacking creatures with flying$/.test(ft)) return g.bf.filter(o => o.attacking && g.isCreature(o) && g.hasKw(o, 'flying')).length;   // Mishra, Claimed by Gix ("whenever you attack")
    if (/^the total power of attacking creatures$/.test(ft)) return ((g.combat && g.combat.attackers) || []).reduce((k, o) => k + Math.max(0, g.chars(o).power), 0);
    if (/^(?:for each |the number of )colou?rs? among permanents you control$/.test(ft)) return new Set(g.bf.flatMap(o => o.def.colors || [])).size;
    if (/^twice that (much|many)$/.test(ft)) { const v = ctx && ctx.amount != null ? ctx.amount : evt && evt.amount != null ? evt.amount : null; return v == null ? null : 2 * v; }
    if ((q = /^the sacrificed (?:creature|permanent)'?s (power|toughness|mana value)$/.exec(ft))) { const o = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)); if (!o) return null; return q[1] === 'mana value' ? o.def.mv : q[1] === 'power' ? Math.max(0, o.lastPower != null ? o.lastPower : o.def.basePower || 0) : Math.max(0, o.def.baseToughness || 0); }
    // T145: "X is the mana value of the returned creature" (Scarlet Spider: the creature its web-slinging cost returned, Game#payParts)
    if (/^(?:equal to )?the mana value of the returned creature$/.test(ft)) { const r = src && src.castMode && src.returnedFor && src.returnedFor[0]; return r ? r.def.mv || 0 : null; }
    // "…equal to the mana value of the discarded card" (Pyromancy): the card the cost discarded at random (Game#activate ctx.discarded).
    if (/^(equal to )?the mana value of the discarded card$/.test(ft)) { const d = ctx && ctx.discarded && ctx.discarded[0]; return d ? d.def.mv || 0 : null; }
    if (/^(equal to )?(that (permanent|creature|card|spell)'?s|its) mana value$/.test(ft)) { const dz = ctx && Array.isArray(ctx.discarded) ? ctx.discarded : null;   // (ctx.discarded is a list: the card the discard before it discarded, 0 when none was)
      if (dz && !(ctx.removed || (ctx.last && ctx.last[0]))) return dz.length ? dz[dz.length - 1].def.mv || 0 : 0;
      if (ctx && !ctx.removed && !(ctx.last && ctx.last[0]) && Array.isArray(ctx.revealHits) && !ctx.revealHits.length && ctx.revealedWay) return 0;   // tw a34 (Jhoira, Weatherlight Corsair): the reveal-until found no card, so there is no "that permanent" (not the trigger's source)
      const o = (ctx && ctx.removed) || (ctx && ctx.last && ctx.last[0]) || (evt && evt.obj) || null; if (o && o.def) return o.def.mv || 0; }
    // T326 (Morgue Burst): "equal to the power of the card returned this way": the card the return before it moved (ctx.last), its printed power in hand
    // (e3e415 Foul Renewal: "where X is the toughness of the card returned this way": its printed toughness, the same way)
    if ((q = /^(?:equal to )?the (power|toughness) of the card returned this way$/.exec(ft))) { const bk = q[1] === 'power' ? 'basePower' : 'baseToughness', o = (ctx && ctx.last && ctx.last[0]) || null; if (o) return o.zone === 'hand' ? Math.max(0, +o.def[bk] || 0) : 0;
      return ctx && ctx.announcing ? Math.max(0, ...g.you.graveyard.filter(c => c.def.types.has('creature')).map(c => +c.def[bk] || 0)) : 0; }   // (as it is cast: the best card it could return)
    if (/^the power of target creature you control$/.test(ft)) return Math.max(0, ...g.bf.filter(o => g.isCreature(o)).map(o => g.chars(o).power));
    if (/^the life that player lost this turn$/.test(ft)) { const os = evt && evt.opp ? [evt.opp] : g.livingOpps(); return Math.max(0, ...os.map(o => (o.lostKey === g.turnKey ? o.lostTurn : 0))); }
    if (/^(?:for each |the number of )cards? you'?ve drawn this turn$/.test(ft)) return g.you.drawnThisTurn || 0;
    // "life equal to that creature's toughness" (Righteous Valkyrie): the creature the trigger is about.
    // "Sacrifice another creature: Draw X cards, where X is that creature's power" (Shadowheart), "you may sacrifice another
    // creature. If you do, … X is that creature's power" (Disciple of Freyalise): the one sacrificed, as it last existed.
    if ((q = /^(?:equal to )?that creature'?s (power|toughness)$/.exec(ft)) && ctx && ctx.sacrificed && ctx.sacrificed.zone !== 'battlefield') { const o = ctx.sacrificed; return Math.max(0, q[1] === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower || 0) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness || 0)); }
    if ((q = /^(?:equal to )?that creature'?s (power|toughness)$/.exec(ft)) && evt && evt.obj) { const o = evt.obj, h = o.home || (o.oppOwned ? null : g); const ch = h && o.zone === 'battlefield' ? h.chars(o) : { power: o.lastPower != null ? o.lastPower : o.def.basePower || 0, toughness: o.lastToughness != null ? o.lastToughness : o.def.baseToughness || 0 }; return Math.max(0, ch[q[1]]); }   // T261 (via T297): off the battlefield, as it last existed (608.2h)
    if (/^the number of cards put into (their|your) graveyard from anywhere this turn$/.test(ft)) { const h = /their/.test(ft) && g.thatOpp && g.thatOpp.game ? g.thatOpp.game : g; return h.gyInKey === h.turnKey ? h.gyInTurn || 0 : 0; }
    if (/^for each poison counter its controller has$/.test(ft) && ctx && ctx.obj && ctx.obj.def) return playerCounters(ctx.obj.home || g, 'poison');   // A51 (Phyresis Outbreak, read/pump.js perObj 'controller'): that creature's controller
    if (/^for each poison counter (its controller has|your opponents have|that player has)$/.test(ft)) return g.livingOpps().reduce((k, o) => k + (o.poison || 0), 0);
    if ((q = /^(\d+) plus the number of cards named ([a-z' ,-]+) in your graveyard$/.exec(ft))) return +q[1] + g.you.graveyard.filter(o => lc(o.def.name) === q[2].trim()).length;
    if (/^(x, where x is )?the number of outlaws you control$/.test(ft)) return g.bf.filter(o => ['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'].some(w => o.def.subLc.includes(w))).length;
    if (/^for each opponent$/.test(ft)) return g.livingOpps().length;
    if (/^for each colou?r$/.test(ft)) return 5;
    if (/^for each time it was kicked$/.test(ft)) return (src && src.kicked) || 0;
    if (/^for each of that spell'?s colou?rs$/.test(ft) && evt && evt.obj) return (evt.obj.def.colors || []).length;
    if (/^up to that many$/.test(ft) && ctx && ctx.amount != null) return ctx.amount;
    // "…costs {1} less to cast for each time it's been cast from the command zone this game" (Myth Unbound).
    if (/^for each time (?:it'?s|it has|your commander has|they'?ve) been cast from the command zone this game$/.test(ft)) return g.you.commanderCasts || 0;
    // "…gets +1/+1 for each other creature you control with the same name as that creature" (Mirror Box): about the creature pumped.
    if (/^for each other creature you control with the same name as that creature$/.test(ft)) { const o = ctx && ctx.obj; return o ? g.bf.filter(x => x !== o && g.isCreature(x) && x.def.name === o.def.name).length : 0; }
    // T303 (read/pump.js nOnObj: Coat of Arms, Alpha Status, Stoneforge Masterwork): "for each other creature [on the battlefield /
    // you control] that shares a creature type with this creature": src is the creature the static pumps (702.73a changeling)
    { const sm = /^for each other creatures?( on the battlefield| you control)? that shares a creature type with this creature$/.exec(ft);
      if (sm) { const ss = src ? subsOf(src.home || g, src) : []; if (!src || !ss.length) return 0;
        const sh = src.home || g, mine = / you control/.test(sm[1] || '');
        // the pool's creatures grouped by their subtypes, once per state of the table (tokens share one group): a count is a pass
        // over the groups, not over every creature (Coat of Arms with ~150 tokens: a3688 g94)
        const T = sh.table || sh, ck = T._laying ? null : T.epoch + '|' + (sh.table ? T.turnId() : sh.turnKey) + '|' + (mine ? (sh.seat != null ? sh.seat : 'm') : '*');
        let grp = ck && T._coatC && T._coatC.k === ck ? T._coatC.grp : null;
        if (!grp) { const by = new Map();
          for (const x of mine ? sh.bf : sh.bf.concat(sh.foreignBf())) { if (!(x.home || g).isCreature(x)) continue; const xs = subsOf(x.home || g, x); if (!xs.length) continue;
            const key = (x.def.changeling ? '*' : '') + xs.join('|'); let e = by.get(key); if (!e) by.set(key, e = { subs: xs, ch: !!x.def.changeling, n: 0, has: new Set() }); e.n++; e.has.add(x); }
          grp = [...by.values()]; if (ck) T._coatC = { k: ck, grp }; }
        let n = 0; for (const e of grp) if (e.ch || !!src.def.changeling || e.subs.some(t => ss.includes(t))) n += e.n - (e.has.has(src) ? 1 : 0);
        return n; } }
    // "for each flip you won" (Crazed Firecat, Mirror March): the wins of the coin flip just made (flipCoins keeps them)
    if (/^(?:for each|the number of) flips? you won$/.test(ft) && ctx && ctx.coin) return ctx.coin.w;
    if (/^the result of a d20 roll$/.test(ft)) return 1 + Math.floor(g.rng() * 20);
    // "As this creature enters, roll X d6. It enters with … counters equal to the total of those results" (Neverwinter Hydra): X as
    // paid (not cast: 0, 107.3m), rolled once through rollDiceN (advantage, roll triggers), kept in ctx.dice
    { const td = /^(?:the )?total of (x|\d+) d(\d+) rolled$/.exec(ft); if (td) { const k = td[1] === 'x' ? (ctx && ctx.x != null ? ctx.x : src && src.paidX != null ? src.paidX : 0) : +td[1]; if (!(k > 0)) return 0; if ((ctx && ctx.announcing) || !resolvingNow(g)) return k * (+td[2] + 1) / 2; const rs = require('./effects').rollDiceN(g, k, +td[2], ctx || {}); if (ctx) ctx.dice = rs; return rs.reduce((a, b) => a + b, 0); } }
    // "Roll a d20. You create a number of … equal to the result" (Ancient Gold Dragon): the roll just made (rollDiceN keeps it).
    if (/^(?:a number of [^,]*?)?(?:equal to )?the result(?: of (?:that|the) roll)?$/.test(ft) && ctx && ctx.dice && ctx.dice.length) return ctx.dice.reduce((a, b) => Math.max(a, b), 0);
    { const eo = /^for each (even|odd) result$/.exec(ft); if (eo) return ctx && ctx.dice ? ctx.dice.filter(r => (r % 2 === 0) === (eo[1] === 'even')).length : 0; }
    if (/^(?:x, where x is )?the amount of life you(?:'ve)? gained this turn$/.test(ft)) return g.lifeGainTurn || 0;   // Accomplished Alchemist
    if (/^x, where x is less than or equal to the amount of life you gained$/.test(ft) && evt && evt.amount != null) return evt.amount;
    // (T310: "put a +1/+1 counter on target creature for each 1 life you gained", Cradle of Vitality: the life-gain event's amount)
    if (/^(?:(x, where x is )?the amount of life you gained|for each 1 life you gained)$/.test(ft) && evt && evt.amount != null) return evt.amount;
    if (/^(for each |the number of )(other )?(enchantment|artifact|creature|land)s? on the battlefield$/.test(ft)) {
      const w = /(enchantment|artifact|creature|land)/.exec(ft)[1], other = /other/.test(ft);
      return g.bf.concat(g.foreignBf()).filter(o => (w === 'creature' ? g.isCreature(o) : o.def.types.has(w)) && !(other && o === src)).length;
    }
    // P23b: "the number of Swamps / Zombies / green creatures / creatures with shadow on the battlefield": every player's
    // permanents (a type, subtype, supertype or colour word; one keyword after "with")
    { const pb = /^(?:for each |the number of )([a-z' -]+?) on the battlefield(?: with ([a-z]+))?$/.exec(ft);
      if (pb && !/\b(?:and|or|you|your|opponents?|control|other|another)\b/.test(pb[1])) {
        const ws = pb[1].split(' '), cols = []; while (ws.length > 1 && COLOUR_OF_W[ws[0]]) cols.push(COLOUR_OF_W[ws.shift()]);
        const TBL = require('./table'); let n = 0, ok = true;
        for (const h of g.table ? g.table.games : [g]) {
          const objs = phraseObjs(h, ws.join(' '), src); if (!objs) { ok = false; break; }
          n += objs.filter(o => (!/creatures?$/.test(ws[ws.length - 1]) || h.isCreature(o)) && cols.every(c => TBL.colourNow(o).includes(c)) && (!pb[2] || h.hasKw(o, pb[2]))).length;
        }
        if (ok) return n;
      } }
  }
  const m = /^\s*(\d+)\s*$/.exec(f) || /^\s*(a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s*$/.exec(f);
  if (m) return WORD_NUM[m[1]] != null ? WORD_NUM[m[1]] : +m[1];
  return null;
}

const BASIC_TYPES = new Set(['plains', 'island', 'swamp', 'mountain', 'forest']);
const DEVOTION = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', w: 'W', u: 'U', b: 'B', r: 'R', g: 'G' };
function metricValue(g, name, src, ctx) {
  const bf = g.bf;
  if (/resolution_count$/.test(name)) return ctx && ctx.resolveCount != null ? ctx.resolveCount : null;
  if (name === 'attackers' || name === 'attacking_creatures') return g.combat ? g.combat.attackers.length : 0;
  if (/^draw_count_this_turn$|^cards_drawn_this_turn$/.test(name)) return ctx && ctx.evt && ctx.evt.index != null ? ctx.evt.index : g.you.drawnThisTurn;
  switch (name) {
    case 'creatures_you_control': return bf.filter(o => o.def.isCreature).length;
    case 'lands_you_control': return g.landCount ? g.landCount() : bf.filter(o => o.def.isLand).length;
    case 'artifacts_you_control': return bf.filter(o => o.def.types.has('artifact')).length;
    case 'enchantments_you_control': return bf.filter(o => o.def.types.has('enchantment')).length;
    case 'permanents_you_control': return bf.length;
    case 'tokens_you_control': return bf.filter(o => o.isToken).length;
    case 'cards_in_hand': case 'hand_size': return g.you.hand.length;
    case 'cards_in_graveyard': case 'graveyard_size': return g.you.graveyard.length;
    case 'life': case 'life_total': case 'your_life': return g.you.life;
    default: break;
  }
  if (name === 'opponent_poison_counters') return g.livingOpps().reduce((k, o) => Math.max(k, o.poison || 0), 0);   // P53b corrupted: "an opponent has N or more" (was read as counters on the source: always 0)
  let m = /^devotion_(?:to_)?([a-z]+)$/.exec(name);
  if (m && DEVOTION[m[1]]) { const c = DEVOTION[m[1]]; return devotionOf({ bf }, [c]); }
  m = /^(.+)_counters?(?:_on_(?:this|self|it))?$/.exec(name);
  if (m && src) { const kind = m[1].replace(/_/g, ' '); const cs = src.counters || {};
    if (cs[kind] != null) return cs[kind];
    if (kind === 'plus1' || kind === '+1/+1') return cs['+1/+1'] || 0;
    if (Object.keys(cs).length === 0) return 0;
    return cs[kind] || 0; }
  return null;
}

/** true / false, or null when the condition cannot be evaluated (caller skips + logs). */
/** Kaito: "During your turn, as long as Kaito has one or more loyalty counters on him, he's a 3/4 Ninja creature and has hexproof." */
function yourTurnCreature(d) {
  if (d._ytc === undefined) {
    d._ytc = null;
    const m = /(during your turn, as long as [^,]+ has one or more loyalty counters on (?:him|her|it)), (?:he|she|it)'?s an? (\d+)\/(\d+) ([a-z]+) creature/i.exec(d.text || '');
    if (m && d.isPlaneswalker) d._ytc = { cond: { text: m[1] }, p: +m[2], t: +m[3], sub: m[4].toLowerCase() };
    // c5c34c (Warden of the Wall): "During turns other than yours, this artifact is a 2/3 Gargoyle artifact creature with flying."
    // (the flying is the data's grant_keyword under the same condition)
    const w = !m && /(?:^|\n)(during turns other than yours), this artifact is an? (\d+)\/(\d+) ([a-z]+) artifact creature with flying\.?(?:$|\n)/i.exec(d.text || '');
    if (w && d.types && d.types.has('artifact') && !d.isCreature) d._ytc = { cond: { text: w[1] }, p: +w[2], t: +w[3], sub: w[4].toLowerCase() };
  }
  return d._ytc;
}
/** Grist: "As long as Grist isn't on the battlefield, it's a 1/1 Insect creature in addition to its other types." */
function offBfCreature(d) {
  if (d._offBf === undefined) { const m = /as long as [^,.]+ isn'?t on the battlefield, it'?s an? (\d+)\/(\d+) ([a-z]+) creature in addition to its other types/i.exec(d.text || ''); d._offBf = m ? { p: +m[1], t: +m[2], sub: m[3].toLowerCase() } : null; }
  return d._offBf;
}
/**
 * Subtypes a card has beyond its printed ones: Hero of Bretagard's own ("as long as this creature has five or more
 * counters on it, it … is an Angel"), Grist's Insect off the battlefield, and Dune Chanter's Desert lands.
 */
/** T326 (Celestial Dawn): an object's colours: off the battlefield, the colour a permanent gives your spells and your nonland cards
 *  that aren't on the battlefield (read/change_type.js rdOffColors); on the battlefield, layers.js has already given it. */
function colsOf(g, o) {
  const cs = (o && o.def && o.def.colors) || [];
  if (!o || !o.def || o.zone === 'battlefield' || !g) return cs;
  const h = (o.zone === 'stack' && o.controller) || o.home || g;
  // (T326 Mycosynth Lattice / Painter's Servant: an "all cards …" colour from any player's permanent (all); '$color' its chosen one)
  const games = g.table ? g.table.games.filter(x => !x.eliminated) : [h || g];
  let out = cs;
  for (const hh of games) for (const x of hh.bf || []) { const oc = x.def.rdOffColors; if (!oc || x.faceDown || x.phasedOut) continue;
    for (const c of oc) { if (!c.all && hh !== h) continue; if (c.of === 'nonland' && (o.def.isLand || o.def.types.has('land'))) continue;
      const v = (c.set || c.add || []).map(y => (y === '$color' ? (/^[WUBRG]$/.test(x.chosenColor || '') ? x.chosenColor : null) : y)).filter(Boolean);
      out = c.set ? v : [...new Set(out.concat(v))]; } }
  return out;
}
/** T22: card types an effect gives a card off the battlefield (Biotransference: your creature spells and cards are artifacts;
 *  Encroaching Mycosynth: your permanent spells and nonland permanent cards): read/change_type.js rdOffTypes */
function offBfTypes(g, obj) {
  if (!obj || obj.zone === 'battlefield' || !obj.def) return [];
  const d = obj.def, h = (obj.zone === 'stack' && obj.controller) || obj.home || g, out = [];
  for (const x of (h && h.bf) || []) for (const ot of (x.def.rdOffTypes || [])) { if (x.faceDown || x.phasedOut) continue;
    if (ot.of === 'creature' ? (d.isCreature || d.types.has('creature')) : (d.isPermanent && !d.isLand)) for (const t of ot.types) if (!out.includes(t)) out.push(t); }
  return out;
}
function extraSubs(g, obj) {
  const d = obj.def, out = [];
  if (obj.zone !== 'battlefield' && offBfCreature(d)) out.push(offBfCreature(d).sub);
  // "…becomes a Demon in addition to its other types" (Clavileño): effects change_type, on this object while it stays.
  if (obj.addedSubs && obj.zone === 'battlefield') { const T = (obj.home || g).table, now = T ? T.turnId() : (obj.home || g).turnKey;
    for (const x of obj.addedSubs) if (x.entry === (obj.bfEntries || 0) && (x.until == null || x.until === now)) out.push(x.sub); }
  // "… loses all abilities, becomes a Coward in addition to its other types …" (Curious Colossus): effects.js change_type sets obj.neutered.sub.
  if (obj.neutered && obj.neutered.sub && obj.zone === 'battlefield') out.push(...obj.neutered.sub);
  { const yc = yourTurnCreature(d); if (yc && obj.zone === 'battlefield' && condition(obj.home || g, yc.cond, { src: obj }) === true) out.push(yc.sub); }
  // Dune Chanter: "… and land cards you own that aren't on the battlefield are Deserts" (read/change_type.js rdOffLands; on the battlefield layers.js has it)
  if (d.isLand && obj.zone !== 'battlefield') { const h = obj.home || g; for (const x of h.bf) if (x.def.rdOffLands && !x.faceDown) out.push(...x.def.rdOffLands); }
  // T22: Arcane Adaptation: "… creature spells you control and creature cards you own that aren't on the battlefield" are the chosen type
  // T326 batch 13 (Ashes of the Fallen): creature cards in your graveyard are the type its permanent chose (read/change_type.js rdGyChosen)
  if (d.isCreature && obj.zone === 'graveyard') { const h = obj.home || g; for (const x of (h.bf || [])) if (x.def.rdGyChosen && !x.faceDown && !x.phasedOut && x.chosenType && !out.includes(lc(x.chosenType))) out.push(lc(x.chosenType)); }
  if (d.isCreature && obj.zone !== 'battlefield') { const h = (obj.zone === 'stack' && obj.controller) || obj.home || g; for (const x of (h.bf || [])) if ((x.def.rdOffChosen || x.def.rdOffChosenSet) && !x.faceDown && !x.phasedOut && x.chosenType && !out.includes(lc(x.chosenType))) out.push(lc(x.chosenType)); }
  return out;
}
/** A permanent's creature/land subtypes as they are now: printed, less one a text change replaced (New Blood), plus the added ones.
 *  On the battlefield the answer is kept until the table's state moves on (epoch) or the turn does: "for each other creature that
 *  shares a creature type with this creature" (Coat of Arms) asks it of every creature for every creature, and with ~150 tokens
 *  out one token entering took seconds (a3688 g94, Myrel). The array is shared: callers must not change it (they never did:
 *  the uncached answer could be the card's own subLc). */
function subsOf(g, obj) {
  LAYERS().fresh(g);
  const T = g.table || g;
  // (not kept: a planeswalker/artifact that is a creature on some turns by its loyalty (yourTurnCreature), an imprinter (Duplicant))
  if (!obj || obj.zone !== 'battlefield' || obj.id == null || T._laying || !obj.def || obj.def.rdImprint || yourTurnCreature(obj.def)) return subsOfNow(g, obj);
  const k = T.epoch + '|' + (g.table ? T.turnId() : g.turnKey);
  if (!T._subsC || T._subsC.k !== k) T._subsC = { k, m: new Map() };
  const mk = (g.seat != null ? g.seat : '') + '|' + obj.id;
  const e = T._subsC.m.get(mk);
  const as = obj.addedSubs ? obj.addedSubs.length : 0;
  // (a new def, text change, added type or layer result without an epoch bump: read again)
  if (e && e.def === obj.def && e.swap === obj.subSwap && e.neu === obj.neutered && e.as === as && e.mods === obj.mods && e.entry === obj.bfEntries && e.ss === obj.setSubs) return e.r;
  const r = subsOfNow(g, obj); if (T._subsC.k === k) T._subsC.m.set(mk, { r, def: obj.def, swap: obj.subSwap, neu: obj.neutered, as, mods: obj.mods, entry: obj.bfEntries, ss: obj.setSubs });
  return r;
}
function subsOfNow(g, obj) {
  const lt = obj.mods && obj.zone === 'battlefield' ? obj.mods.find(m => m.landType) : null;
  if (lt && obj.def.isLand) return [lt.landType];                 // 305.7: it is the chosen basic land type and no other land type
  const d = obj.def, sw = obj.subSwap, ex = extraSubs(g, obj);
  let base = sw ? d.subLc.filter(s => s !== sw.from) : d.subLc;
  // "It's a Spirit Detective. (It's no longer a Human.)" (Otherworldly Escort, effects.js obj.setSubs): the creature types of this entry, still
  // so as it last existed once it has left (603.10a: its own "if it's not a Spirit" dies trigger)
  if (obj.setSubs && obj.setSubs.entry === (obj.bfEntries || 0) && (obj.zone === 'battlefield' || obj.zone === 'graveyard' || obj.zone === 'exile')) { const KD = require('./read/change_type').subKind; base = base.filter(s => KD(s) !== 'creature').concat(obj.setSubs.subs); }
  // T195 (Duplicant, read/set_pt.js rdImprint): the creature types of the last creature card exiled with it, and "still a <type>"
  if (d.rdImprint && obj.zone === 'battlefield' && g.lastImprinted) { const im = g.lastImprinted(obj); if (im) base = im.def.subLc.concat(d.rdImprint.still && !im.def.subLc.includes(d.rdImprint.still) ? [d.rdImprint.still] : []); }
  // Maskwood Nexus: "The same is true for … creature cards you own that aren't on the battlefield" (read/change_type.js rdOffCreatures)
  if (obj.zone !== 'battlefield' && d.isCreature && !d.changeling) { const h = obj.home || g; if (h.bf && h.bf.some(x => x.def.rdOffCreatures && !x.faceDown && !x.phasedOut)) return require('./cards').everyType(base.concat(ex)); }
  // ea806f (Conspiracy: "… are the chosen type. The same is true for creature spells you control and creature cards you own that aren't on
  // the battlefield"): the chosen type replaces its creature types (205.1a); the newest such permanent's choice (613.7)
  if (obj.zone !== 'battlefield' && d.isCreature) { const h = (obj.zone === 'stack' && obj.controller) || obj.home || g; const cs = (h.bf || []).filter(x => x.def.rdOffChosenSet && !x.faceDown && !x.phasedOut && x.chosenType);
    if (cs.length) { const KD = require('./read/change_type').subKind, t = lc(cs[cs.length - 1].chosenType); return base.concat(ex).filter(s => KD(s) !== 'creature' || s === t).concat(base.concat(ex).includes(t) ? [] : [t]); } }
  return ex.length ? base.concat(ex) : base;
}
/** The landwalks (forestwalk, …) or protection qualities ("from black") a permanent has now: Concerted Effort's "landwalk" / "protection". */
function kwFamily(g, o, fam) {
  const ch = g.chars(o), out = new Set();
  if (fam === 'landwalk') { for (const k of ch.keywords) if (/walk$/.test(k) && k !== 'landwalk') out.add(k); }
  else if (ch.keywords.has('protection')) {
    if (!o.neutered && o.def.keywords.get('protection')) out.add(String(o.def.keywords.get('protection')));
    for (const q of ch.prot || []) out.add(/^from /.test(String(q)) ? String(q) : 'from ' + q);
  }
  return [...out];
}
function hasSub(g, obj, s) { return subsOf(g, obj).includes(s); }
/** T326 batch 13 (Leyline of Singularity: "All nonland permanents are legendary."; read/grant_keyword.js def.rdAllLegendary):
 *  legendary now: printed so, or a nonland permanent while any player's such permanent is on the battlefield. */
function legendNow(o) {
  if (!o || !o.def) return false;
  if (o.def.isLegendary) return true;
  if (o.zone !== 'battlefield' || o.def.isLand) return false;
  const h = o.home; if (!h || !h.bf) return false;
  return (h.table ? h.table.games.filter(x => !x.eliminated) : [h]).some(x => x.bf.some(p => p.def.rdAllLegendary && !p.neutered && !p.faceDown && !p.phasedOut));
}
/** T326 (Dragon's Disciple): a permanent or a card in hand with that subtype (a card in hand: its printed subtypes). */
function F_hasSubOrType(g, o, sub) { return !!o && !!o.def && (hasSub(g, o, sub) || (o.def.subLc || []).includes(sub)); }
/** "You control a commander" (903.3): any player's commander on the battlefield under your control (a borrowed one too). */
function controlsCommander(g) {
  return g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.isCommander || !!(o.stolen && o.stolen.card && o.stolen.card.isCommander)));
}
const CMP = { '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '=': (a, b) => a === b, '<': (a, b) => a < b, '>': (a, b) => a > b };
const STARTING_LIFE = 40;
/**
 * A condition read by the branch reader (read/branch.js): its fields, never its words. Returns true / false, or undefined
 * when the fields cannot settle it here (no spell, no X …): the caller goes on as for words not read.
 */
/** T326 (Drizzt Do'Urden): the trigger's dying creature's last known power minus the source's power (null when either is unknown). */
function evtPowGap(g, ctx, src) {
  const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !src) return null;
  // (a349 g10, Drizzt Do'Urden dying itself, a commander gone to the command zone): it is no greater than itself; a Drizzt that left
  // at the same time as the creature is judged as it last existed (603.10a)
  if (o === src) return 0;
  const sp = src.zone === 'battlefield' ? (src.home || g).chars(src).power : src.lki && src.lki.power != null ? src.lki.power : src.lastPower;
  if (sp == null) return null;
  const p = o.lki && o.lki.power != null ? o.lki.power : o.zone === 'battlefield' ? (o.home || g).chars(o).power : null;
  return p == null ? null : p - sp;
}
function evalRd(g, rd, ctx, src) {
  const evo = (ctx && ctx.evt && ctx.evt.obj) || null, about0 = (ctx && ctx.obj) || evo;
  switch (rd.k) {
    case 'died_had_ctrs': { const o = ctx && ((ctx.died || []).slice(-1)[0] || (ctx.removedAll || []).slice(-1)[0]); if (!o) return false; const cs = o.zone === 'battlefield' ? o.counters : o.lastCounters; return Object.values(cs || {}).some(v => v > 0); }   // T326 (Dismantle)
    case 'atk_battle': { const o = (evo && evo.def && evo.attacking) ? evo : itOf(g, ctx, src); if (!o || !o.attacking) return o ? false : undefined; const h = o.home || g, w = h.walkerPlan && h.walkerPlan.get(o); return !!(w && w.def && w.def.types.has('battle')); }   // T326 (Rampaging Geoderm)
    case 'atk_your_opp': { const o = (evo && evo.def && evo.attacking) ? evo : itOf(g, ctx, src); if (!o || !o.attacking) return undefined; const h = o.home || g, p = h.attackPlan && h.attackPlan.get(o); if (!p || !p.game) return undefined; return p.game !== g && !(h.walkerPlan && h.walkerPlan.get(o)); }   // e2 (Scriv's Contract)
    case 'lone_atk': { const o = (evo && evo.def && evo.attacking) ? evo : itOf(g, ctx, src); if (!o || !o.defending || !o.defending.game) return undefined; const c = (o.home || g).combat; if (!c) return undefined; return !(c.declared || c.attackers).some(x => x !== o && x.defending && x.defending.game === o.defending.game); }   // 'no other creatures are attacking that player'
    case 'hit_other': return src ? src.hitCrKey === (src.home || g).dmgKey() : undefined;   // 'dealt damage to another creature this turn' (Game#noteDamage)
    case 'host_col': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; const hg = h.home || g, ch = hg.chars ? hg.chars(h) : null; return ((ch && ch.colors) || h.def.colors || []).includes(rd.c); }   // the Aura's creature is <colour>
    case 'top_power': { const o = itOf(g, ctx, src); if (!o) return undefined; if (o.zone !== 'battlefield') return false;   // (b17 Getaway Glamer: the target gone, exiled by the other mode first: nothing to destroy)
      const pw = x => (x.home || g).chars(x).power; const p = pw(o); return !(g.table ? g.table.games : [g]).some(h => h.bf.some(x => x !== o && h.isCreature(x) && pw(x) > p)); }   // 'no other creature has greater power'
    case 'lki_att': { const o = evo || itOf(g, ctx, src); if (!o) return false;   /* (T211: no object at all: not enchanted or equipped, as D1b asks on an empty table) */ if (o.zone === 'battlefield') { const all = g.table ? g.table.games.flatMap(h => h.bf) : g.bf; const on = all.filter(a => a.attachedTo === o).map(a => (a.def.subLc || [])); return rd.any.some(w => on.some(sl => sl.includes(w === 'enchanted' ? 'aura' : 'equipment'))); }   // (T211: still there: as it is now)
      const v = o.lki; if (!v) return undefined; return rd.any.some(w => !!v[w]); }   // 'if it was enchanted or equipped' (TLV.snapshot)
    case 'lki_aura_you': { const o = evo || itOf(g, ctx, src); if (!o) return false; const v = o.lki; if (!v || (v.moves !== o.moves && o.zone === 'battlefield')) return undefined; return (v.auraCtl || []).includes(g); }   // T326 (Dawn Evangel)   // (tw r9 game 70: moved on from the graveyard, to a hand by an earlier trigger of the same deaths, its last time on the battlefield is still this snapshot; lki is written only as a permanent leaves)
    case 'host_is': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; const hg = h.home || g; return (!rd.basic || h.def.supertypes.has('basic')) && hasSub(hg, h, rd.sub); }
    case 'shares_evt_top': {   // T326 (Amareth): your library's top card (what the look before it saw) and the event's permanent
      const it = (ctx && ctx.evt && ctx.evt.obj) || null, top = g.you.library[0]; if (!it || !it.def) return undefined; if (!top) return false;
      const CT = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
      return CT.some(ty => top.def.types.has(ty) && it.def.types.has(ty));
    }
    case 'aim_more_life': {   // T326 (Pulse of the Forge): the target player, or the target planeswalker's controller
      if (!ctx) return undefined;
      const seats = [];
      for (const p of (ctx.tpPick ? [...ctx.tpPick.values()] : [])) if (p) seats.push(p.self ? g : p.opp && p.opp.game);
      for (const v of (ctx.picked ? [...ctx.picked.values()] : [])) for (const o of [].concat(v || [])) if (o && o.def && o.zone === 'battlefield' && (o.home || g).chars(o).types.has('planeswalker')) seats.push(o.home || g);
      const h = seats.find(x => x && x.you); if (!h) return ctx.announcing ? undefined : false;
      return h.you.life > g.you.life;
    }
    case 'shares_way': {   // T326 (Holistic Wisdom): the target and the card the cost exiled (none exiled: it shares nothing)
      const ex = [].concat((ctx && ctx.exiledWay) || []).filter(o => o && o.def); if (!ex.length) return false;
      const it = itOf(g, ctx, null); if (!it || !it.def) return false;
      return ex.some(o => [...o.def.types].some(ty => it.def.types.has(ty)));
    }
    case 'shares_exiled': {
      const it = (ctx && ctx.evt && (ctx.evt.obj || ctx.evt.spell)) || null; if (!it || !it.def || !src) return undefined;
      const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o.exiledWith === src);
      return ex.some(o => [...o.def.types].some(ty => it.def.types.has(ty)));
    }
    case 'guess_mv': {   // c5c34c (The Seventh Doctor): the card chosen in hand, the defending player's guess; true when the guess is wrong
      if (!ctx) return false;
      const hand = g.you.hand.filter(o => o && o.def);
      if (!hand.length) { ctx.guessCard = null; g.note('    no card in hand to choose'); return false; }
      const arts = g.bf.filter(o => matches(g, { types: ['artifact'] }, o, src)).length;
      // the AI chooses the spell it most wants cast free (lands last); a person is asked
      const byWant = hand.slice().sort((x, y) => (x.def.isLand - y.def.isLand) || (g.pilot.priority(g, y) - g.pilot.priority(g, x)) || ((y.def.mv || 0) - (x.def.mv || 0)));
      const ask = g.pilot.chooseAnyTarget && g.table && g.pilot.chooseCards ? (g.pilot.chooseCards(g, byWant, 1, null, `${src ? src.def.name + ': c' : 'C'}hoose a card in your hand`) || []).filter(o => hand.includes(o))[0] : null;
      const c = ask || byWant[0]; ctx.guessCard = c;
      const dg = (g._runDef !== undefined ? g._runDef : defendingGame(g, src, null)) || null, dfn = dg && dg !== 'many' ? dg : null;
      // the defending player does not see the card: the AI guesses "greater" while the artifacts are few (a card's typical value ~3)
      const q = `Is the mana value of the card ${g.name} chose greater than ${arts} (the artifacts ${g.name} controls)?`;
      const guessGreater = dfn && dfn.pilot && dfn.pilot.chooseGuess ? !!dfn.pilot.chooseGuess(dfn, q) : dfn && dfn.pilot && dfn.pilot.chooseAnyTarget && dfn.pilot.chooseMay ? !!dfn.pilot.chooseMay(dfn, { src }, q) : arts < 3;
      const greater = (c.def.mv || 0) > arts, wrong = guessGreater !== greater;
      g.note(`    ${g.name} chooses a card (mana value ${c.def.mv || 0}); ${dfn ? dfn.name : 'the defending player'} guesses ${guessGreater ? 'greater' : 'not greater'} than ${arts}: ${wrong ? 'wrong' : 'right'}`);
      return wrong;
    }
    case 'per_exiled_rider': return true;   // c5c34c (The Parting of the Ways: the put_counter's own each)
    case 'shares_mana_colour': {   // c5c34c (C.A.M.P.): the creature the ability targeted shares a colour with the mana the land made (evt.colour)
      const col = ctx && ctx.evt && ctx.evt.colour; if (!col) return false;
      const c = [...((ctx.picked && ctx.picked.values()) || [])].flat().find(o => o && o.def && !o.kind && o.zone === 'battlefield'); if (!c) return false;
      return ((c.home || g).chars(c).colors || c.def.colors || []).includes(col);
    }
    case 'helix_name': {   // c5c34c (Spellweaver Helix): the spell cast has the name of one card exiled with this artifact; the other is what is copied
      const sp = ctx && ctx.evt && (ctx.evt.obj || ctx.evt.spell); if (!sp || !sp.def || !src) return false;
      const xs = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o.exiledWith === src);
      const nm = String(sp.def.name || '').toLowerCase(), hit = xs.find(o => String(o.def.name || '').toLowerCase() === nm);
      const other = hit ? xs.find(o => o !== hit) : null;
      if (ctx) ctx.helixOther = other || null;
      return !!other;
    }
    case 'gy_tax_rider': return false;
    case 'retarget_cr': return true;
    case 'grant_new': return true;
    case 'opp_vol_hand': {   // e3 (Distant Memories): each opponent in turn order may have you put the card it exiled into your hand (the AI: a land or a cheap card, else it lets you draw)
      if (!ctx || ctx.announcing) return false;
      if (ctx.oppVolHand !== undefined) return ctx.oppVolHand;
      const c = [].concat(ctx.last || [], ctx.exiled || []).find(o => o && o.def && o.zone === 'exile');
      const T = g.table, order = T ? (() => { const at = Math.max(0, T.games.indexOf(T.active)); return T.games.slice(at).concat(T.games.slice(0, at)).filter(h => h !== g && !h.eliminated && !h.dead); })() : [];
      let who = null;
      if (c) for (const h of order) { const yes = h.isHuman ? (h.pilot.chooseMay ? h.pilot.chooseMay(h, ctx, `have ${g.name} put ${c.def.name} into their hand (else they draw three cards)`) !== false : false) : (!!c.def.isLand || (c.def.mv || 0) <= 2); if (yes) { who = h; break; } }
      if (who) g.note(`    ${who.name} has ${g.name} put ${c.def.name} into their hand`); else g.note('    no opponent does');
      ctx.oppVolHand = !!who; ctx.prevDid = !!who; ctx.volunteered = who;
      return !!who;
    }   // e3 (Musician): the grant's own check (effects.js grant_ability onlyNew)   // e3 (Meddle): the retarget step's own (effects.js crOnly: only such a spell, only to a creature)   // c5c34c (Mavinda: the rider is the cast's, Game#spellCost gyTaxUnlessOwn)
    case 'drawn_way_n': return !!ctx && (ctx.drawnWay || 0) >= rd.n;   // c5c34c (Sarek, Federation Ambassador)
    case 'exiled_way_n': return !!ctx && (ctx.exiledWayN || 0) >= rd.n;   // c5c34c (Portent of Calamity)
    case 'exiled_n': { if (!src) return undefined; return (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(o => o.exiledWith === src).length >= rd.n; }
    // c5c34c (Animate Artifact "As long as enchanted artifact isn't a creature, it's an artifact creature …"): judged on the host's own
    // printed types, not on what this effect makes it (else it would switch itself off)
    case 'draft_noted': return false;   // e3 (Noble Banneret): nothing is noted without a draft (read/draft.js)
    case 'xw_none': { if (!src) return undefined; return !(g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === src)); }   // e3 (Search the City)
    case 'xw_share': { if (!src) return undefined; const xs = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile.filter(o => o.exiledWith === src)); if (!xs.length) return false; return ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].some(t => xs.every(o => o.def.types.has(t))); }   // e3 (All Good Things...)
    case 'not_sac': { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def) return undefined; return o.sacMove !== o.moves; }   // e3 (Urza's Miter; Game#sacrifice)
    case 'all_share_col': {   // e3e415 (Common Cause): the creatures "<[non]type> creatures get …" names, on every battlefield, share a colour
      const ab = src && ((src.def && src.def.abilities) || []).find(x => x && /\bas long as they all share a colou?r\b/i.test(String(x.text || '')));
      const sm = ab && /^(?:(non)?([a-z]+) )?creatures get\b/i.exec(String(ab.text || '').trim()); if (!sm) return undefined;
      const all = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(o => !o.phasedOut && h.isCreature(o) && (!sm[2] || (sm[1] ? !(h.chars(o).types || o.def.types).has(sm[2].toLowerCase()) : (h.chars(o).types || o.def.types).has(sm[2].toLowerCase())))).map(o => colsOf(h, o)));
      return all.length > 0 && ['W', 'U', 'B', 'R', 'G'].some(c => all.every(cs => cs.includes(c)));
    }
    case 'red_spell_hurt': { const r = g.you.redSpellHit; return !!(r && r.key === g.dmgKey()); }   // e3e415 (Suffocation; Game#noteRedSpellHit)
    case 'clash_won_evt': { const ev = ctx && ctx.evt; return !!(ev && ev.clashWon); }   // (no clash of this trigger's: not won)   // e3e415 (Entangling Trap)
    // e3e415 (Wiitigo): a block of or by it during its controller's turn count since the last upkeep they had (as atk_last)
    case 'blk_since_up': { if (!src) return undefined; const h = src.home || g, T = g.table; const last = (h.turnSeq || 0) - (!T || T.active === h ? 1 : 0); return (src.blkSeqs || []).some(s => s >= last); }
    case 'atk_last': { if (!src) return undefined; const h = src.home || g, T = g.table; const last = (h.turnSeq || 0) - (!T || T.active === h ? 1 : 0); return last > 0 && (src.attackSeqs || []).includes(last); }   // e3e415 (Goblin Rock Sled; as "attacked during their controller's last turn")
    case 'draft_noted': return false;   // e3e415 (Spire Phantasm, Animus of Predation): nothing is drafted in a game (read/draft.js)
    case 'blk_col': { if (!src || !src.blkWith || src.blkWith.key !== (g.table ? g.table.turnId() : g.turnKey)) return false; return [...src.blkWith.set].some(x => (((x.zone === 'battlefield' ? (x.home || g).chars(x).colors : null) || x.def.colors || [])).includes(rd.colour)); }   // e3 (Sea Troll)
    case 'self_atk_sac': { const h = (src && src.home) || g; const can = h.bf.filter(o => !o.phasedOut && (o.home || h) === h && hasSub(h, o, rd.sub)).length >= rd.n; return rd.pos ? can : !can; }   // c5c34c (Leviathan): the restriction holds while the cost can't be paid
    case 'self_noncr': { if (!src || src.zone !== 'battlefield') return src ? true : undefined; return src.def.stationCreatureAt != null ? !require('./k7d').stationCreature(src) : !(src.home || g).isCreature(src); }   // c5c34c (Romulan Bird-of-Prey, read/branch.js)
    case 'host_noncr': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; const d0 = h.shape ? h.shape.def0 : h.def; return !(d0.types && d0.types.has && d0.types.has('creature')); }
    case 'host_tapped': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; return rd.neg ? !h.tapped : !!h.tapped; }
    case 'top_colour': { const c = g.you.library[0]; return !!c && (c.def.colors || []).includes(rd.c); }
    case 'self_equipped': return src ? (src.home || g).bf.some(o => o.attachedTo === src && o.def.isEquipment) : undefined;
    case 'any_control': { let any = false; for (const h of (g.table ? g.table.games : [g])) { const r = controlClause(h, rd.clause, src); if (r == null) return undefined; if (r) any = true; } return any; }
    // (Manor Gargoyle: "has indestructible as long as it has defender": a loseKw mod on it, "loses defender until end of turn", is read
    // first, as the keyword is asked while its characteristics are being made)
    case 'self_kw': { if (!src) return undefined; const r = !(src.mods || []).some(m => m && m.loseKw && m.loseKw.includes(rd.kw)) && (src.home || g).hasKw(src, rd.kw); return rd.neg ? !r : r; }   // (T326 batch 11 neg: Surge Engine)
    case 'host_ctl_other': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; const hg = h.home || g; const r = hg.bf.some(o => o !== h && hg.isCreature(o)); return rd.neg ? !r : r; }
    case 'host_gy': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; return (h.home || g).you.graveyard.length >= rd.n; }
    case 'host_auras': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; const n = (g.table ? g.table.games : [g]).reduce((s, x) => s + x.bf.filter(o => o.attachedTo === h && o.def.isAura).length, 0); return CMP[rd.cmp](n, rd.n); }
    case 'self_auras': { if (!src) return undefined; const n = (g.table ? g.table.games : [g]).reduce((s, x) => s + x.bf.filter(o => o.attachedTo === src && o.def.isAura).length, 0); return CMP[rd.cmp](n, rd.n); }
    case 'ctl_commander': return g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.isCommander || !!(o.stolen && o.stolen.card && o.stolen.card.isCommander)) && rd.types.some(ty => ty === 'creature' ? g.isCreature(o) : o.def.types.has(ty)));
    case 'ctr_kinds': return new Set(g.bf.filter(o => g.isCreature(o)).flatMap(o => Object.entries(o.counters || {}).filter(([, v]) => v > 0).map(([k]) => k))).size >= rd.n;
    case 'ctr_total': return g.bf.filter(o => rd.types.some(t => t === 'permanent' || (t === 'creature' ? g.isCreature(o) : (g.chars(o).types || o.def.types).has(t)))).reduce((n, o) => n + Object.values(o.counters || {}).reduce((a, b) => a + (b > 0 ? b : 0), 0), 0) >= rd.n;   // T195 (read/branch.js)
    case 'all_bf_sub': return (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).every(h => h.bf.filter(o => !o.phasedOut && (rd.type === 'creature' ? h.isCreature(o) : (h.chars(o).types || o.def.types).has(rd.type))).every(o => hasSub(h, o, rd.sub)));   // T326 (Quicksilver Fountain)
    case 'exile_adventure': return g.you.exile.some(o => o.def.layout === 'adventure');   // a player's exile holds the cards they own
    case 'eq_named': return g.bf.some(o => o.def.isEquipment && lc(o.def.name) === rd.name && o.attachedTo && g.isCreature(o.attachedTo) && (o.attachedTo.home || g) === g);
    case 'p11_by': return g.p11ByKey === g.dmgKey();
    case 'ctr_put_self': { if (!src) return undefined; const c = src.ctrPut; return !!c && c.by === g && c.key === g.dmgKey() && (!rd.p11 || c.p11); }
    case 'self_cdmg': { if (!src) return undefined; const k = g.table ? g.table.turnId() : g.turnKey; return !!(src.cdmgTo && src.cdmgTo.key === k && src.cdmgTo.to.size); }
    case 'mv_cast': { const tk = g.table ? g.table.turnId() : g.turnKey; return (g.you.castLog || []).some(e => e.turn === tk && (e.mv || 0) >= rd.n); }
    case 'host_kw': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; return (h.home || g).hasKw(h, rd.kw); }
    case 'self_on_creature': { if (!src) return undefined; const on = src.zone === 'battlefield' ? src.attachedTo : null; return !!on && on.zone === 'battlefield' && (on.home || g).isCreature(on); }   // T224
    case 'host_eq_on': { const h = src && src.attachedTo; if (!h) return src ? false : undefined; const on = h.attachedTo; return !!on && (on.home || g).isCreature(on); }
    case 'coalition': { const ls = g.bf.filter(o => o.def.isLand || o.def.types.has('land')), cs = g.bf.filter(o => g.isCreature(o)); return ['plains', 'island', 'swamp', 'mountain', 'forest'].every(s => ls.some(o => hasSub(g, o, s))) && ['W', 'U', 'B', 'R', 'G'].every(c => cs.some(o => (g.chars(o).colors || o.def.colors || []).includes(c))); }
    case 'cycled': { const tk = g.table ? g.table.turnId() : g.turnKey; return ((g.dTurn && g.dTurn.key === tk) ? g.dTurn.cycles : 0) >= rd.n; }
    case 'nth_creature_spell': { const tk = g.table ? g.table.turnId() : g.turnKey; return (g.you.castLog || []).filter(e => e.def && e.def.isCreature && e.turn === tk).length === rd.n; }
    case 'left_host': { const t = ctx && ctx.picked ? [...ctx.picked.values()].flat().find(x => x && x.def && x.def.isEquipment) : null, h = t && t.zone !== 'battlefield' ? t.leftHost : null; return !!h && h.zone === 'battlefield' && (h.home || g).isCreature(h); }   // e3e415 (Unforge)
    case 'share_type': { const cs = g.bf.filter(o => g.isCreature(o)), subs = new Set(cs.flatMap(o => subsOf(g, o))); return [...subs].some(s => cs.filter(o => hasSub(g, o, s)).length >= rd.n); }   // (a changeling shares every type: subsOf)
    case 'self_regen': { if (!src) return undefined; const k = g.table ? g.table.turnId() : g.turnKey; return !!(src.regenLog && src.regenLog.key === k && src.regenLog.n > 0); }   // T326 (Spiny Starfish)
    case 'self_idle': return src ? !src.attacking && !src.blocking : undefined;
    case 'lib_any': return (g.table ? g.table.games.filter(h => !h.dead) : [g]).some(h => h.you.library.length <= rd.n);
    case 'gy_any': return (g.table ? g.table.games : [g]).some(h => h.you.graveyard.length >= rd.n);
    case 'opp_exile': return (g.table ? g.table.games : []).some(h => h !== g && !h.dead && h.you.exile.length > 0);
    case 'never_dealt': return src ? !src.dealtKey : undefined;
    case 'noted_life': return src ? src.notedLife == null || g.you.life >= src.notedLife : undefined;   // T326 (Sigarda's Splendor: none noted yet reads as met)
    case 'lost_attacked_by_sub': { const p = ctx && ctx.evt && ctx.evt.player; if (!p) return undefined; return g.turnLog('attackedBySub').some(x => x.who === p && x.subs.includes(rd.sub)); }   // T326 (Ramses)
    case 'last_pips': { const c = [].concat((ctx && ctx.last) || []).find(o => o && o.def); if (!c) return false; return ((c.def.cost && c.def.cost.pips) || []).filter(p => /[WUBRG]/.test(p)).length >= rd.n; }   // T326 (Omnath, Locus of All)
    case 'cost_exiled_sub': { const x = src && src.exiledFor; return !!x && ((x.def.subLc || []).includes(rd.sub) || [...(x.def.subtypes || [])].some(s => String(s).toLowerCase() === rd.sub)); }   // T326 (Soul Exchange)
    case 'lore_this_turn': return src ? src.loreTid != null && src.loreTid === (g.table ? g.table.turnId() : g.turnKey) : undefined;   // T326 (Summon: Brynhildr)
    case 'opp_half': return g.livingOpps().some(p => (p.game ? p.game.you.life : p.life) * 2 < STARTING_LIFE);
    case 'either': { const vs = rd.parts.map(p => evalRd(g, p, ctx, src)); return vs.some(v => v === true) ? true : vs.every(v => v === false) ? false : undefined; }   // read/branch.js: "A or B"
    case 'both': { const vs = rd.parts.map(p => evalRd(g, p, ctx, src)); return vs.some(v => v === false) ? false : vs.every(v => v === true) ? true : undefined; }   // T46: "during your turn, as long as …"
    // ---- T46 (read/branch.js, static shapes)
    case 'you_lost_way': return !!(ctx && ctx.lostWay > 0);   // T212 (read/branch.js)
    case 'act_timing': return true;   // c5 (Piercing Rays: read/branch.js, the forecast's timing, checked as it was activated)
    case 'late_pay_not': {   // c5c34c (Koya, Death from Above; read/branch.js): at that end step, "you may pay {3}{B}. If you don't": true when not paid
      if (!ctx) return undefined;
      const memo = ctx.latePaid = ctx.latePaid || new Map(); if (memo.has(rd.cost)) return !memo.get(rd.cost);
      const cost = require('./mana').parseCost(String(rd.cost).toUpperCase()), plan = g.planPay ? g.planPay(cost) : null;
      const yes = !!plan && (g.pilot.chooseMayPay ? !!g.pilot.chooseMayPay(g, ctx, { mana: String(rd.cost).toUpperCase(), life: 0 }) : true);
      if (yes) { g.pay(g.livePlan ? g.livePlan(cost, plan) : plan); g.note(`    pays ${String(rd.cost).toUpperCase()}`); } else g.note(`    ${plan ? 'does not pay' : "can't pay"} ${String(rd.cost).toUpperCase()}`);
      memo.set(rd.cost, yes); return !yes; }
    case 'pay_per_ctr_not': {   // T326 (Rogue Skycaptain; read/branch.js): "you may pay {2} for each wage counter on it. If you don't": true when not paid
      if (!ctx) return undefined;
      const so = src || ctx.src, n = so && so.counters ? (so.counters[rd.kind] || 0) : 0;
      const memo = ctx.latePaid = ctx.latePaid || new Map(), key = 'per:' + rd.cost + ':' + rd.kind; if (memo.has(key)) return !memo.get(key);
      if (!n) { memo.set(key, true); return false; }   // nothing to pay: paid
      const all = String(rd.cost).toUpperCase().repeat(n), cost = require('./mana').parseCost(all), plan = g.planPay ? g.planPay(cost) : null;
      const yes = !!plan && (g.pilot.chooseMayPay ? !!g.pilot.chooseMayPay(g, ctx, { mana: all, life: 0 }) : true);
      if (yes) { g.pay(g.livePlan ? g.livePlan(cost, plan) : plan); g.note(`    pays ${all}`); } else g.note(`    ${plan ? 'does not pay' : "can't pay"} ${all}`);
      memo.set(key, yes); return !yes; }
    case 'named_bf': { const hs = g.table ? g.table.games.filter(x => !x.eliminated) : [g]; return hs.some(h => h.bf.some(o => !o.phasedOut && h.isCreature(o) && lc(String((h.chars(o).name) || o.def.name)) === rd.name)); }   // c5 (Pious Kitsune)
    case 'meld_pair': return !!meldPair(g, src || (ctx && ctx.src), rd);   // trip3 (meld, 701.42: read/branch.js)
    case 'self_alias': {   // T46: the card's own name as the subject: asked as "this creature" when the source is that card
      const nm = lc(src && src.def && (src.def.frontName || src.def.name)); if (!src || !(nm === rd.name || nm.startsWith(rd.name + ' ') || nm.startsWith(rd.name + ','))) return undefined;
      const r = condition(g, rd.cond, ctx); return r == null ? undefined : r;
    }
    case 'not': { const r = condition(g, rd.of, ctx); return r == null ? undefined : !r; }   // game.js notCond: a static's "Otherwise"
    case 'targets_same_colours': {   // c5c34c (Dead Ringers): the targets, each read as it is now; true when no target has a colour another lacks
      const os = ctx && ctx.picked ? [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))] : []; if (os.length < 2) return true;   // (one target left: no colour the other lacks)
      const cs = os.map(o => [...new Set((o.home || g).chars(o).colors || o.def.colors || [])].sort().join(''));
      return cs.every(c => c === cs[0]);
    }
    case 'common_colour': {   // the most common colour among all permanents, ties included (each permanent counts once per colour it has)
      if (rd.chosen) {   // e3 (Call to Arms): the source's chosen colour, the only most common one among its chosen player's nontoken permanents
        const p = src && src.chosenPlayer, h = p && (p.game || p); if (!src) return undefined;
        const c = src.chosenColor, n = { W: 0, U: 0, B: 0, R: 0, G: 0 };
        if (h && h.bf) for (const o of h.bf) if (o.zone === 'battlefield' && !o.phasedOut && !o.isToken) for (const k of new Set(h.chars(o).colors || o.def.colors || [])) if (n[k] != null) n[k]++;
        const top = Math.max(...Object.values(n)), only = !!c && top > 0 && n[c] === top && Object.keys(n).filter(k => n[k] === top).length === 1;
        return rd.neg ? !only : only;
      }
      const all = g.table ? g.table.games : [g], n = { W: 0, U: 0, B: 0, R: 0, G: 0 };
      for (const h of all) for (const o of h.bf) if (o.zone === 'battlefield' && !o.phasedOut) for (const c of new Set(h.chars(o).colors || o.def.colors || [])) if (n[c] != null) n[c]++;
      const top = Math.max(...Object.values(n)), most = Object.keys(n).filter(c => n[c] === top && top > 0);
      if (!rd.host) return most.includes(rd.c);
      const o = rd.it ? itOf(g, ctx, src) : src && src.attachedTo; if (!o) return src ? !!rd.neg : undefined;   // (no enchanted creature: the Aura's effect has nothing to apply to; rd.it: the target, Barrin's Unmaking)
      const own = (o.home || g).chars(o).colors || o.def.colors || [], r = own.some(c => most.includes(c));
      return rd.neg ? !r : r;
    }
    case 'src_victims_died': return src ? g.victimsDied(src).length > 0 : undefined;   // c5c34c (Krovikan Vampire, read/branch.js; Game#victimsDied)
    case 'zone_any': {   // a graveyard / library of any player ("a single graveyard"); host: the enchanted permanent's controller's
      const live = (g.table ? g.table.games : [g]).filter(h => !h.eliminated && !h.dead);
      const hs = rd.host ? (src && src.attachedTo ? [src.attachedTo.home || g] : null) : live;
      if (!hs) return src ? false : undefined;
      return hs.some(h => CMP[rd.cmp](h.you[rd.zone].length, rd.n));
    }
    case 'may': return true;
    case 'unique_most': {   // P25c (read/branch.js): one living player has more life / controls more of a kind than each other
      const T = g.table, live = T ? T.games.filter(h => !h.eliminated) : [g];
      const val = h => rd.by === 'life' ? h.you.life : rd.by === 'hand' ? h.you.hand.length : h.bf.filter(x => x.zone === 'battlefield' && !x.phasedOut && (rd.by.type ? h.isCreature(x) : hasSub(h, x, rd.by.sub))).length;
      const vs = live.map(val), top = Math.max(...vs);
      return vs.filter(v => v === top).length === 1;
    }
    case 'turn_when': return null;
    case 'attacked_more_life': {   // T16 (Breena): the attacked opponent of this player's; true if another opponent has less life
      const ev = (ctx && ctx.evt) || {}, h = ev.controller === 'you' ? ev.opp && ev.opp.game : ev.victim;
      if (!h || h === g) return h === g ? false : undefined;
      const others = g.livingOpps().map(p => p.game).filter(x => x && x !== h);
      return others.some(x => h.you.life > x.you.life);
    }
    case 'prime_lands': { const n = g.bf.filter(o => o.zone === 'battlefield' && !g.isForeign(o) && g.isLandObj(o)).length; if (n < 2) return false; for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; }   // online 24 Dec (Zimone)
    case 'attacked_most_life': {   // online 24 Dec (Guild Artisan): no opponent of this player's has more life than the attacked player
      const ev = (ctx && ctx.evt) || {}, h = ev.controller === 'you' ? ev.opp && ev.opp.game : ev.victim;
      if (!h || h === g) return h === g ? false : undefined;
      return g.livingOpps().map(p => p.game).filter(Boolean).every(x => x.you.life <= h.you.life);
    }
    case 'it_attached': { const o = itOf(g, ctx, src); if (!o) return undefined; const all = g.bf.concat(g.table ? g.foreignBf() : []); return all.some(x => x.attachedTo === o && (rd.kind === 'equipped' ? !!x.def.isEquipment : !!x.def.isAura)); }   // online b10 (Éowyn, Lady of Rohan)
    case 'evt_all_colors': { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def) return null; const h = o.home || g, cs = (h.chars ? h.chars(o).colors : null) || o.def.colors || []; return ['W', 'U', 'B', 'R', 'G'].every(c => [...cs].includes(c)); }   // online 24 Dec (Jenson Carthalion)
    case 'evt_x_cost': { const ev = ctx && ctx.evt; if (!ev) return null; return ev.xCost != null ? !!ev.xCost : !!(ev.obj && ev.obj.def && ev.obj.def.cost && ev.obj.def.cost.x); }   // e2 (Unbound Flourishing)
    // e2 (the Cases, 719): "Solved" (the Case's own designation: Game#caseSolve), and three solve conditions
    case 'case_solved': return src ? !!src.solved : null;
    case 'self_commander': return src ? !!src.isCommander : null;   // T326 (Clara Oswald)
    case 'evt_pow_gt_self': { const d = evtPowGap(g, ctx, src); return d == null ? null : d > 0; }   // T326 (Drizzt Do'Urden)
    case 'no_life_way': return ctx ? !(ctx.lifeLost > 0) : null;   // c5 (Blitzwing): the life the lose_life before it really took
    case 'total_power': return g.bf.filter(o => g.isCreature(o) && !o.phasedOut && (!rd.atk || o.attacking)).reduce((n, o) => n + Math.max(0, g.chars(o).power), 0) >= rd.n;
    case 'exploited_that': { const d = ctx && ctx.evt && ctx.evt.obj; return !!(d && src && d.exploitedBy === src); }   // T326 (Silumgar Scavenger)
    case 'ctl_since_turn': return src ? src.zone === 'battlefield' && !src.sick : undefined;   // T326 (Rocket Launcher)
    case 'hand_at_start': { if (!g.table) return undefined; const r = g.handAtStart, n = r && r.key === g.table.turnId() ? r.n : 0; return rd.none ? n === 0 : n > 0; }   // T326 (Mindstorm Crown: Table#_beginTurn)
    case 'that_opp_speed_max': { const h = thatOppOfPick(g, ctx); if (!h) return ctx ? false : undefined; const T = g.table; return (T ? T.games.filter(x => x !== h && !x.eliminated) : []).every(x => (h.speed || 0) > (x.speed || 0)); }   // T326 (Spikeshell Harrier)
    case 'colors_among': { const cs = new Set(); for (const o of g.bf) if (!o.phasedOut) for (const c of (g.chars(o).colors || o.def.colors || [])) cs.add(c); return cs.size >= rd.n; }
    case 'n_attacked': { const T = g.table, hs = T ? T.games : [g]; return hs.reduce((n, h) => n + h.turnLog('attackedWith').length, 0) >= rd.n; }
    case 'no_token_way': return ctx ? ctx.prevDid === false || ctx.prevDid === undefined && !(ctx.last || []).some(o => o && o.isToken) : null;   // e2 (Springheart Nantuko)
    case 'those_pt_chosen': {   // e2 (Squall): the attacking player's creatures attacking the defender this event is about
      const ev = (ctx && ctx.evt) || {}, ag = ev.controller === 'opp' ? ev.opp && ev.opp.game : g, dg = ev.controller === 'opp' ? ev.victim : ev.opp && ev.opp.game;
      const n = src && src.chosenNumber; if (!ag || !ag.combat || !ag.attackPlan || n == null) return false;
      return (ag.combat.declared || []).some(o => { const p = ag.attackPlan.get(o); if (!p || (dg && p.game !== dg)) return false; const c = (o.home || ag).chars(o); return c.power === n || c.toughness === n; });
    }
    case 'none_attacked_you': {   // T16 (Firemane Commando): the attacking player's attackers (Game#attackPlan), none at this player
      const ev = (ctx && ctx.evt) || {}, ag = ev.controller === 'you' ? g : ev.opp && ev.opp.game;
      if (!ag || !ag.combat || !ag.attackPlan) return undefined;
      return !(ag.combat.declared || []).some(o => { const p = ag.attackPlan.get(o); return !!p && p.game === g; });
    }
    // T344 (Stalking Leonin, Emissary of Grudges): the one object the effect is about is controlled by its source's chosen player
    case 'it_chosen_ctl': { const o = itStack(g, ctx, src), P = src && src.chosenPlayer, pg = P && (P.game || P); if (!o || !pg) return false; return ctlOf(g, o) === pg; }   // (no object, or nobody chosen: it can't be so)
    // T344 (Emissary of Grudges): that spell or ability targets this player or a permanent this player controls
    case 'it_targets_you': { const o = itStack(g, ctx, src); if (!o) return false; const ts = stackTargets(o); return ts.some(x => x === g || (x && x.game === g) || (x && x.self && (o.g || g) === g) || (x && x.def && x.zone === 'battlefield' && (x.home || g) === g)); }
    // T344 (A Killer Among Us): the target has the creature type its source chose (a changeling: every type)
    case 'it_chosen_type': { const o = itOf(g, ctx, src), t = src && src.chosenType; if (!o || o === src || !t) return false; return hasSub(o.home || g, o, t) || !!(o.def.keywords && o.def.keywords.has('changeling')); }
    case 'chose_each': case 'vote_each': return true;
    case 'sac_commander': { const o = ctx && (ctx.sacrificed || (ctx.sacrificedAll || [])[0]); return !!(o && (o.isCommander || (o.stolen && o.stolen.card && o.stolen.card.isCommander))); }   // T344 (Tevesh Szat: none sacrificed: false)   // T344: effects.js branch loops it per player who chose (ctx.votes)
    case 'chose_all': { const by = ctx && ctx.votes && ctx.votes.byVoter; return !!(by && by.length && by.every(x => x.vote === rd.opt)); }   // T344 (no round: false)
    case 'chosen_didnt_attack': { const p = ctx && ctx.chosenOpp; if (!p || !p.game) return undefined; return !g.attackedMeLast(p); }   // T16 (Faramir)
    case 'spent_from': {   // T16 (read/branch.js): the spell, the event's (a cast trigger) or this one
      if (ctx && ctx.evt && ctx.evt.event === 'cast_spell' && ctx.evt.obj && !Array.isArray(ctx.evt.obj.spentKinds)) return false;   // (online mix, Inga and Esika: a spell cast without paying mana (no record of it): none from creatures)
      const sp = (ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.spentKinds) ? ctx.evt.obj : ctx && ctx.src; if (!sp || !Array.isArray(sp.spentKinds)) return undefined;
      return sp.spentKinds.filter(x => x && x[rd.kind]).length >= rd.n;
    }   // T16: a delayed trigger effects.js runList makes; asked anywhere else it is not a true/false
    case 'first_spell_scope': return src && src.def && (src.def.statics || []).some(r => ((r && r.a && r.a.effects) || []).some(e => e && e.rd && e.rd.form === 'spell_kw' && e.rd.spell && (rd.treasure ? e.rd.spell.treasureFirst : e.rd.spell.first))) ? true : undefined;   // T23 (T180: treasureFirst)
    case 'src_attached': return !!(src && src.zone === 'battlefield' && src.attachedTo && src.attachedTo.zone === 'battlefield');   // T23
    case 'energy_lost': return g.energyLostNow() >= rd.n;   // T23
    case 'class_level': return !!src && (src.level || 1) >= rd.n;   // T215 (Bard Class)
    case 'with_level': { if (!src || (src.level || 1) < rd.n) return false; if (!rd.cond) Object.defineProperty(rd, 'cond', { value: { text: rd.text }, enumerable: false }); return condition(g, rd.cond, ctx); }   // T23 (read/branch.js)
    case 'inner': { if (!rd.cond) Object.defineProperty(rd, 'cond', { value: { text: rd.text }, enumerable: false }); return condition(g, rd.cond, ctx); }   // P33b: "Activate only if …"
    case 'sac_stat_q':
    case 'stat_q': {   // T140 (read/branch.js): the object's stat against a count read by quantity, or the sacrificed creature's stat
      // T326 (lock hole, Part in Friendship: "reveal cards … until you reveal a creature card. If its mana value is less than or equal
      // to …"): after a reveal-until, "it" is the card it found (ctx.revealHit), not the trigger's object (before: the creature that died)
      const hit = rd.who === 'it' && ctx && ctx.revealHits && ctx.revealHit && ctx.revealHit.def ? ctx.revealHit : null;
      const o = hit || (rd.who === 'that' ? ((ctx && ctx.picked && itOf(g, ctx, null)) || (ctx && ctx.evt && ctx.evt.obj) || itOf(g, ctx, src)) : itOf(g, ctx, src)); if (!o || !o.def) return undefined;
      const statOf = (x, live) => rd.stat === 'mv' ? (x.def.mv || 0) : live ? (x.home || g).chars(x)[rd.stat] : rd.stat === 'power' ? x.lastPower : x.lastToughness;
      const v = statOf(o, o.zone === 'battlefield' || !o.def.isCreature || o.lastPower == null || rd.stat === 'mv');
      let q;
      const sm = /^the sacrificed creature'?s (power|toughness)$/.exec(rd.of);
      if (sm) { const s = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)) || (src && src.sacrificedFor) || null; if (!s || !s.def) return undefined; q = s.zone === 'battlefield' ? (s.home || g).chars(s)[sm[1]] : sm[1] === 'power' ? s.lastPower : s.lastToughness; }
      else q = quantity(g, { kind: 'variable', formula: rd.of }, ctx, null);   // (amount.js reads '1 plus …' itself)
      return v == null || q == null ? undefined : CMP[rd.cmp](v, q);
    }
    case 'was_alone': {   // c5c34c (read/branch.js, Thijarian Witness)
      const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def) return false;
      const a = g.table ? g.table.active : g, c = a && a.combat; if (!c) return false;
      const dec = (c.declared || c.attackers || []);
      if (o.lastAttacking && dec.length === 1 && dec[0] === o) return true;
      const bl = new Set(); if (c.blockMap) for (const v of c.blockMap.values()) for (const b of (v && v.blockers) || []) bl.add(b);
      return !!o.lastBlocking && bl.size === 1 && bl.has(o);
    }
    case 'spent_cmp': {   // P53c converge: the single target's mana value / power <= the colours of mana spent to cast this spell
      const sp = ctx && ctx.src; if (!sp || !Array.isArray(sp.spentAs)) return undefined;
      const os = ctx.picked ? [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))] : [];
      if (os.length !== 1) return undefined;
      const o = os[0], v = rd.stat === 'power' ? (o.home || g).chars(o).power : o.def.mv;
      return v <= new Set(sp.spentAs.filter(c => 'WUBRG'.includes(c))).size;
    }
    // ---- P33g (read/branch.js)
    case 'planechase_vote': return false;   // trip3 (Path of the Enigma; read/branch.js): no planar deck, nothing happens
    case 'votes': { const V = ctx && ctx.votes; if (!V) return undefined; const mine = V.counts[rd.opt] || 0, best = Math.max(0, ...Object.entries(V.counts).filter(([k]) => k !== rd.opt).map(([, v]) => v)); return mine > best || (rd.tie && mine === best); }   // T69: 'if <opt> gets more votes [or the vote is tied]' (701.38)
    case 'combat_att_blk': {   // e2 (Fated Clash): some creature attacking and some creature blocking now, any player's
      const T = g.table, act = T && T.active, all = T ? T.games.flatMap(h => h.bf) : g.bf;
      return all.some(o => !!o.attacking) && all.some(o => !!o.blocking && !!act && o.blocking === act.turnKey && !!act.combat);
    }
    case 'players_lost': return (g.table ? g.table.games.filter(h => h.eliminated).length : 0) >= rd.n;   // T326 (Hot Pursuit)
    case 'greatest_power': {   // you control a creature whose power is the greatest on the battlefield, or tied for it
      const all = (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).flatMap(h => h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && h.isCreature(o)).map(o => [h, o]));
      if (!all.length) return false;
      const top = Math.max(...all.map(([h, o]) => h.chars(o).power));
      return all.some(([h, o]) => h === g && h.chars(o).power === top);
    }
    case 'sub_attacking': return (g.table ? g.table.games : [g]).some(h => h.bf.some(o => o.attacking && h.isCreature(o) && hasSub(h, o, rd.sub)));
    case 'ctl_kw': return g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && g.isCreature(o) && (rd.kw === 'landwalk' ? kwFamily(g, o, 'landwalk').length > 0 : g.hasKw(o, rd.kw)));
    case 'tap_declared': { if (!ctx || !ctx.evt || ctx.evt.event !== 'becomes_tapped' && !ctx.evt.obj) return undefined; const d = !!ctx.evt.declared; return rd.neg ? !d : d; }   // T23
    case 'most_life': { const T = g.table, live = T ? T.games.filter(h => !h.eliminated) : [g]; return live.every(h => h.you.life <= g.you.life); }   // T23
    case 'lk_power': {   // T23 (read/branch.js): the event's object (else the source) as it last existed on the battlefield
      const o = (ctx && ctx.evt && ctx.evt.obj) || src; if (!o) return undefined;
      const p = o.zone === 'battlefield' ? (o.home || g).chars(o).power : o.lastPower; if (p == null) return undefined;
      return rd.op === '<=' ? p <= rd.n : p >= rd.n; }
    case 'lk_attacking': {   // b41: the object the ability is about (the event's, else the one it acted on), as it last existed
      let o = ctx && ctx.evt && ctx.evt.obj; if (!o && ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || []).find(y => y && y.def); if (x) { o = x; break; } }
      if (!o && ctx) o = [].concat(ctx.last || []).find(y => y && y.def); if (!o) return null;
      const at = o.zone === 'battlefield' ? !!o.attacking : !!o.lastAttacking;
      return rd.neg ? !at : at;
    }
    case 'lk_blocking': {   // the object as it last existed on the battlefield (603.10a: a dies trigger's creature)
      const o = (ctx && ctx.evt && ctx.evt.obj) || src; if (!o) return false;
      const b = o.zone === 'battlefield' ? !!o.blocking : !!(o.lki && o.lki.blocking);
      return rd.neg ? !b : b;
    }
    case 'nth_spell': {   // the object was cast this turn as your Nth spell (castLog, in order)
      const o = (ctx && ctx.evt && ctx.evt.obj) || src; if (!o) return false;
      if (!o.wasCast) return false;
      const h = o.home || g, i = (h.you.castLog || []).findIndex(e => e.def === o.def);
      return i >= 0 && i + 1 === rd.n;
    }
    case 'alt_paid': { const o = src; if (rd.neg) return o ? !o.altPaid : undefined; return !!(o && o.altPaid && o.altPaid === rd.cost); }   // T174 (Game#cast obj.altPaid)
    case 'shares_ctype': {   // kinship: the card it is about shares a creature type with this creature (changeling: every type)
      if (rd.yours) {   // T174: shares one with any creature you control (Descendants' Path)
        const o = itOf(g, ctx, src); if (!o) return undefined;
        if (!o.def.isCreature || (rd.type !== 'creature' && !o.def.types.has(rd.type))) return false;
        const ch = x => !!(x.def.keywords && x.def.keywords.has('changeling'));
        const mine = g.you.battlefield.filter(x => x !== o && g.isCreature(x));
        if (!mine.length) return false;
        const a = ch(o) ? 'all' : (o.def.subLc || []);
        return mine.some(x => { const b = ch(x) ? 'all' : subsOf(g, x); if (a === 'all') return b === 'all' || b.length > 0; if (b === 'all') return a.length > 0; return a.some(t => b.includes(t)); });
      }
      const o = itOf(g, ctx, src); if (!o || !src || o === src) return o ? false : undefined;
      const ct = (x, sub) => !!(x.def.isCreature || x.def.types.has('kindred') || x.def.types.has('tribal')) && (x.def.keywords && x.def.keywords.has('changeling') ? 'all' : sub);
      const a = ct(o, (o.def.subLc || []).slice()), b = ct(src, src.zone === 'battlefield' ? subsOf(src.home || g, src) : (src.def.subLc || []).slice());
      if (!a || !b) return false;
      if (a === 'all') return b === 'all' || b.length > 0; if (b === 'all') return a.length > 0;
      return a.some(x => b.includes(x));
    }
    case 'host_cmb_cr': { const o = src && src.attachedTo; if (!o || o.zone !== 'battlefield') return false; const did = o.cmbCrKey === (o.home || g).dmgKey(); return rd.neg ? !did : did; }   // t326 (Thirsting Axe)
    case 'act_limit': return true;   // t326 (Soul Kiss): the limit was checked as it was activated (Game#actTimingWhy t.maxTurn)
    case 'act_times': {   // this activated ability's activations this turn (Game#activate counts obj.used 'n<idx>:<turnKey>')
      if (ctx && ctx.manaActN != null) return ctx.manaActN >= rd.n;   // T326 (Initiates of the Ebon Hand): a mana ability's (Game#manaRiders)
      if (!src || !ctx || !ctx.activated) return undefined;
      const rec = (src.def.activated || []).find(r => r && r.a && (r.a.text || '') === (ctx.abilityText || '')); if (!rec) return undefined;
      return ((src.used || {})['n' + rec.idx + ':' + (src.home || g).turnKey] || 0) >= rd.n;
    }
    case 'opp_piles': return !!(ctx && ctx.pileTake);   // T326 (Boneyard Parley): effects.js runList separated them
    case 'searched_not_named': { const c = ctx && [].concat(ctx.last || [])[0]; if (!c || !c.def || !ctx.tpName) return false; return c.def.types.has(rd.type) && c.def.name !== ctx.tpName; }   // T326 (Sphinx Ambassador)
    // e3 (Grinning Totem, Elkin Lair): the card the permission is for is still in exile (played, it left)
    // (a3602 game 99, Elkin Lair: the upkeep's player had an empty hand, nothing exiled: no card unplayed, the delayed step does nothing)
    case 'unplayed': { const c = ctx && [].concat(ctx.last || [], ctx.exiled || []).find(o => o && o.def); return c ? c.zone === 'exile' : ctx && ctx.carried ? false : undefined; }
    case 'bid_won': if (ctx && ctx.announcing) return true; return ctx && ctx.bidWon != null ? !!ctx.bidWon : undefined;   // T326 (Mages' Contest: as it is cast, the counter's target is chosen, 601.2c)
    case 'secret_match': return ctx && ctx.secretMatch != null ? !!ctx.secretMatch : undefined;   // T326 (Expert-Level Safe)
    case 'self_dealt_pl': { const o = src || (ctx && ctx.src), ev = ctx && ctx.evt, v = ev && ev.victim; if (!o || !v) return undefined; const k = g.dmgKey(); return (o.dealtPlKey === k && o.dealtPl ? o.dealtPl.get(v.game || v) || 0 : 0) >= rd.n; }   // trip3 (Vessel of the All-Consuming)
    case 'src_dealt_you': return (g.srcMaxKey === g.dmgKey() ? g.srcMax || 0 : 0) >= rd.n;   // mix180 (Dragon Cultist: Game#noteDealt srcMax)
    case 'self_dealt': { const o = src || (ctx && ctx.src); if (!o) return undefined; const k = g.dmgKey(); return (o.dealtAmtKey === k ? o.dealtAmt || 0 : 0) >= rd.n; }   // T326 (Chandra, Fire of Kaladesh)
    case 'faced_dilemma': return g.turnLog('dilemma').length > 0;   // c5c34c (The Caretaker)
    case 'revealed_shares_type': { if (!ctx || ctx.announcing) return undefined; const sp = ctx.evt && ctx.evt.obj; if (!sp) return false;   // T326 (Gandalf, Westward Voyager)
      const CT = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'], st = CT.filter(t => sp.def.types.has(t));
      return [].concat(ctx.revealed || []).some(o => o && o.def && st.some(t => o.def.types.has(t))); }
    case 'friend_foe': return true;   // T326 (Virtus's Maneuver: the choice is read into the effects under it)
    case 'opp_made_way': return ctx && !ctx.announcing ? (ctx.copyMakers || []).some(h => h !== g) : undefined;   // T326 (Lucy MacLean)
    case 'evt_targets': { if (!ctx || !ctx.evt || !ctx.evt.obj) return undefined; const sp = ctx.evt.obj, it = (g.casting && g.casting.obj === sp && g.casting) || (g.table ? g.table.stack : []).find(x => x.obj === sp); if (!it) return false; return stackTargets(it).some(x => x && (x.you || (x.def && x.zone === 'battlefield'))); }   // T326 (Shiko and Narset: a player (a seat) or a permanent)
    case 'gy_way': { if (!ctx || ctx.announcing) return undefined; const cs = [].concat(ctx.wentToGy || []).filter(o => o && o.def && o.zone === 'graveyard');   // T326 (Chandra, Chill of Compliance)
      return cs.some(o => rd.kinds.every(k => { const n = /^non/.test(k), t = k.replace(/^non/, ''), has = t === 'creature' ? !!o.def.isCreature : t === 'land' ? !!o.def.isLand : o.def.types.has(t); return n ? !has : has; })); }
    case 'start_deck': return (g.startDeckSize || 0) >= rd.n;   // T326 (Whtz, the Bibliophile)
    case 'still_top': { if (!ctx || ctx.announcing) return undefined; const c = (ctx.revealedWay || [])[0]; return !!c && g.you.library[0] === c; }   // T326 (Commander Spock: the reveal's card, effects.js ctx.revealedWay)
    case 'top_lesser_mv': { if (!ctx || ctx.announcing) return undefined; const c = [].concat(ctx.revealed || []).find(o => o && o.zone === 'library') || g.you.library[0], sp = ctx.evt && ctx.evt.obj; if (!c || !sp) return false; return !c.def.isLand && (c.def.mv || 0) < ((sp.def && sp.def.mv) || 0) + (sp.castX || 0); }   // T326 (Rashmi)
    case 'moved_way': return ctx && !ctx.announcing ? (ctx.movedWay || 0) > 0 : undefined;   // T326 (Black Panther)
    case 'guessed_right': return ctx && ctx.guessedRight != null ? !!ctx.guessedRight !== !!rd.neg : (ctx && ctx.guessedRight === null && !ctx.announcing ? false : undefined);   // (null: no guess was made, neither branch)   // T326 (Gollum)
    case 'mv_guess': return false;   // T326 (Master of Predicaments): effects.js runList plays the choice, the guess and the cast
    case 'attraction_visited': return false;   // trip3 (read/attraction.js): no player has an Attraction deck, so none is ever visited (701.52a)
    case 'die_parity': return false;   // T326 (Attempted Murder): effects.js repeat 'dice_parity' runs these steps itself
    case 'die_result': { if (rd.any) { const ev = ctx && ctx.evt; if (!ev || ev.event !== 'die_roll') return undefined; const rs = ev.batch && ev.batch.events ? ev.batch.events.map(x => x.amount) : [ev.amount]; return rs.some(r => typeof r === 'number' && r >= rd.n); }   // T326 (Farideh: any die of the roll)
      const r = ctx && (ctx.dieResult != null ? ctx.dieResult : ctx.evt && ctx.evt.event === 'die_roll' ? ctx.evt.amount : null); if (r == null) return undefined;   // (T326 Monoxa: in a "whenever you roll" trigger, that roll)
      if (rd.gtDmg) { const d = ctx.evt && ctx.evt.amount; return r === rd.orIs || (d != null && r > d); }   // T326 (Sword of Hours)
      if (rd.eqMv) { const o = src || ctx.src; return !!o && r === ((o.def && o.def.mv) || 0); }
      if (rd.leSub) return r <= g.bf.filter(o => !o.phasedOut && hasSub(g, o, rd.leSub)).length;   // t326 (Clowning Around: Robots you control)   // T326 (Captain Rex Nebula)
      return rd.op === '=' ? r === rd.n : rd.op === '<=' ? r <= rd.n : r >= rd.n; }   // effects.js roll_die (rd.mod)
    case 'roll_reflex': return !!ctx && !ctx.announcing && ctx.dieResult != null;   // trip3 (Slight Malfunction): rolled as the step came up (effects.js)
    case 'nc_hurt': { const xs = [...new Set([...(ctx && ctx.picked ? [...ctx.picked.values()].flat() : []), ...(ctx && ctx.anyPick ? [...ctx.anyPick.values()].map(p => p && p.obj) : [])].filter(o => o && o.def))];   // (twin a5: a damage's creature-or-planeswalker target is kept in anyPick)
      if (xs.length !== 1) return undefined; return xs[0].ncHurtKey === g.dmgKey(); }   // e3e415 (Grisly Sigil; game.js damageCreature ncHurtKey)
    case 'opp_protects': { let xs = ctx && ctx.picked ? [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))] : []; if (!xs.length) xs = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(o => o.zone === 'battlefield' && o.def.types.has('battle'))); if (!xs.length) return false; if (xs.length !== 1) return undefined; const p = xs[0].protector; return !!p && p !== g && !p.eliminated && (g.livingOpps ? g.livingOpps().some(q => q.game === p) : true); }   // trip3 (Portent Tracker; 310.8)
    case 'target_suspected': { const xs = ctx && ctx.picked ? [...ctx.picked.values()][0] : null; return xs && xs.length ? xs.some(o => o && o.suspected) : undefined; }
    case 'self_suspected': return !!(src && src.suspected);
    case 'first_combat_yours': return !!g.combat && g.combat.index === 0 && (g.table ? g.table.active === g : true);
    case 'opp_highest': return ctx && ctx.oppHighest ? ctx.oppHighest.length > 0 : undefined;                                   // effects.js roll_die 'each'
    case 'no_suspend': { const o = [].concat((ctx && ctx.last) || [], (ctx && ctx.exiled) || []).find(x => x && x.zone === 'exile'); if (!o && ctx && (ctx.prevDid === false || ctx.tookNone || (Array.isArray(ctx.last) && !ctx.last.length))) return false; return o ? !(o.home || g).hasSuspend(o) : undefined; }   // (mix24 Doom's Time Platform: no card exiled, no "it")
    case 'cr_entered_last': return g.table ? (g.crEnteredLast || []).some(o => !rd.other || o !== src) : undefined;   // Table#_beginTurn
    case 'had_to_atk': { const o = evo || itOf(g, ctx, src); if (!o || !o.def) return undefined; const h = o.home || g; return !!h.mustAttackNow(o); }
    // (T326, Thaumaton Torpedo: a changeling has every creature type only (702.73a), not an artifact type such as Spacecraft or Vehicle)
    case 'atk_sub': { const l = g.attackersKey === g.turnKey ? g.attackersList || [] : []; if (rd.sub === 'commander') return l.filter(o => o.isCommander).length >= rd.n;   // c5c34c: "a commander" is no creature type (Neriv, Crackling Vanguard; before: a changeling counted, a commander never)
      const notCr = /^(?:spacecraft|vehicle|equipment|treasure|food|clue|aura|saga|planet)$/.test(rd.sub); return l.filter(o => (o.def.subLc || []).includes(rd.sub) || (o.def.changeling && !notCr)).length >= rd.n; }   // Game: attackersList
    // e2 (Suppressor Skyguard): "if that player has another opponent who isn't being attacked": an opponent of the attacking player,
    // not you, that no attacker attacks (as atk_opps counts the players being attacked)
    case 'atk_spare_opp': { const ag = (ctx && ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || (g.table && g.table.active) || null; if (!ag || ag === g || !ag.table) return undefined; const c = ag.combat; if (!c) return undefined;
      const hit = new Set((c.declared || c.attackers || []).filter(o => o.defending && o.defending.game).map(o => o.defending.game)); return ag.table.games.some(h => h !== ag && h !== g && !h.eliminated && !hit.has(h)); }
    case 'not_atk_you': { const ag = (ctx && ctx.evt && ctx.evt.opp && ctx.evt.opp.game) || (g.table && g.table.active) || null; if (!ag) return undefined; if (ag === g) return true; /* (t326 Mirkwood Trapper: "whenever a player attacks": you never attack yourself) */ const c = ag.combat; if (!c) return undefined; return !(c.declared || c.attackers || []).some(o => o.defending && o.defending.game === g); }
    case 'sub_bf_gy': { const has = o => (o.def.subLc || []).includes(rd.sub); return g.bf.filter(o => o !== src && has(o)).length + g.you.graveyard.filter(has).length >= rd.n; }   // 'other <sub>s you control plus <sub> cards in your graveyard'
    case 'warp_cast': { const o = itOf(g, ctx, src); return o ? o.warpedIn != null && o.warpedIn === (o.moves || 0) : undefined; }   // T326 (Full Bore)
    case 'sneak_paid': return src ? !!src.sneakPaid && (!rd.turn || src.sneakKey === (src.home || g).turnKey) : undefined;   // (T326 rd.turn: Karai)
    case 'enlisted': { const o = evo || itOf(g, ctx, src); if (!o) return undefined; const h = o.home || g; return o.enlistedKey === h.turnKey + ':' + (h.combat ? h.combat.index : 0); }
    case 'ltb_died': { const ev = ctx && ctx.evt; const to = ev && (ev.to || (ev.obj && ev.obj.zone && ev.obj.zone !== 'battlefield' ? ev.obj.zone : null)); if (!ev || !to) return undefined; const d = to === 'graveyard' && !!(ev.obj && (ev.obj.lki ? ev.obj.lki.creature : true)); return rd.neg ? !d : d; }   // the 'ltb' event's destination
    case 'atk_opps': { const c = g.combat; if (!c) return false; return new Set((c.attackers || []).filter(o => o.zone === 'battlefield' && o.defending && o.defending.game).map(o => o.defending.game)).size >= rd.n; }   // the players being attacked
    case 'gy_act': return g.gyActKey === g.dmgKey();   // Game#activate
    case 'played_from': { const pf = g.playFrom && g.playFrom.k === g.dmgKey() ? [...g.playFrom[rd.cast ? 'cast' : 'zones']] : []; const r = rd.zone ? pf.includes(rd.zone) : pf.some(z => z !== rd.notZone); return rd.neg ? !r : r; }   // Game#notePlayFrom
    case 'class_lvl': { const o = (ctx && ctx.staticSrc) || src; return o ? (o.level || 1) >= rd.n : undefined; }   // a Class at that level or higher
    case 'lki_not_sub': { const o = evo || itOf(g, ctx, src); if (!o || !o.def) return undefined; const subs = o.zone === 'battlefield' ? subsOf(o.home || g, o) : (o.lki && o.lki.subs); if (!subs) return undefined; return !subs.map(x => String(x).toLowerCase()).includes(rd.sub); }   // e2 (Fang)
    case 'first_tap_yours': { const r = ctx && (ctx.triggerRec || ctx.rec), ev = r && r.a && r.a.trigger && r.a.trigger.event, o = ctx && ctx.evt && ctx.evt.obj;
      if (ev !== 'becomes_tapped' || !o) return undefined; const T = g.table, k = T ? T.turnId() : g.turnKey; return myTurn(g) && o.tapT === k && o.tapN === 1; }   // mix18 (Tale of Katara and Toph)
    case 'loy_removed': { const ev = ctx && ctx.evt; if (!ev || !ev.loyalty) return undefined; return (ev.loyRemoved || 0) >= rd.n; }   // mix22 (Way of the Mind Sculptor; Game#activateLoyalty)
    case 'kw_repeat': return true;   // b63 (Kathril): the branch itself checks each keyword (effects.js branch kw_repeat)
    case 'lki_nonland_creature': { const o = evo || itOf(g, ctx, src); if (!o || !o.def) return undefined; if (o.zone === 'battlefield') { const h = o.home || g; return !!h.isCreature(o) && !((h.chars(o).types || o.def.types).has('land')); } const v = o.lki; if (!v) return undefined; return !!v.creature && !v.land; }   // b48 (Princess Yue)
    case 'self_prepared': { if (!src || src.zone !== 'battlefield') return false; return rd.neg ? !src.prepared : !!src.prepared; }   // twin (722.3)
    // (a380 game 8: Claim Jumper blinked by Cloudshift, back before Leader's Talent's "if it had a counter on it": as it left, 603.10a)
    case 'lki_ctr': { const o = evo || itOf(g, ctx, src); if (!o || !o.def) return undefined; const v = o.zone === 'battlefield' ? (ctx && ctx.evt && ctx.evt.obj === o && ctx.evt.to ? o.lki : null) : o.lki; if (!v) return undefined; return Object.values(v.counters || {}).some(n => n > 0); }   // TLV.snapshot
    case 'lki_pow_diff': { const o = evo || itOf(g, ctx, src); if (!o || !o.def) return undefined; const v = o.zone === 'battlefield' ? null : o.lki; if (!v) { if (o.zone === 'battlefield') return (o.home || g).chars(o).power !== o.def.basePower; return o.lastPower != null ? o.lastPower !== o.def.basePower : false; } return v.power !== o.def.basePower; }   // (c5c34c Jason Bright: no last-known record (it never was changed on the battlefield): its printed power)   // TLV.snapshot
    case 'nc_hurt_now': { const k = g.table ? g.table.turnId() : g.turnKey; return g.table ? g.livingOpps().some(p => p.game && p.game.ncHurtKey === k) : undefined; }   // twin a122 (Grim Repriser; Game#noteDealt)
    case 'nc_hurt_last': return g.table ? g.livingOpps().some(p => p.game && !!p.game.ncHurtLast) : undefined;   // tw a19 (Command the Stage; Table#_beginTurn)
    case 'lost_last_turn': return g.table ? (rd.opp ? g.livingOpps().some(p => p.game && (p.game.lostLastTurn || 0) > 0) : (g.lostLastTurn || 0) > 0) : undefined;   // P33d (Table#_beginTurn)
    case 'perm_parity': { if (rd.counted && !/\bcount the number of permanents\b/i.test(String((ctx && ctx.abilityText) || ''))) return undefined;   // (c5c34c Chaos Moon: "the number" only where the ability counts the permanents)
      const n = (g.table ? g.table.games : [g]).filter(h => !h.dead).reduce((k, h) => k + h.bf.length, 0); return (n % 2 === 0) === (rd.parity === 'even'); }
    case 'opp_ctr_none': return g.livingOpps().every(p => !p.game || !p.game.bf.some(o => ((o.counters || {})[rd.kind] || 0) > 0));
    case 'tough_gt': return g.bf.filter(o => g.isCreature(o) && g.chars(o).toughness > g.chars(o).power).length >= rd.n;
    case 'auras_on': { if (!src) return undefined; const n = (g.table ? g.table.games : [g]).reduce((k, h) => k + h.bf.filter(o => o.attachedTo === src && o.def.subtypes.includes('Aura')).length, 0); return n >= rd.n; }
    case 'from_gy': {   // P33d: the object entered from (your) graveyard, or you cast it from (your) graveyard (Game#move enterFrom / leftGyOf)
      const o = itOf(g, ctx, src); if (!o) return false;
      const gyOk = !rd.yours || o.leftGyOf === g;
      return gyOk && (o.enterFrom === 'graveyard' || (!!o.wasCast && o.castFrom === 'graveyard' && (o.home || g) === g));
    }
    case 'from_gy_group': {   // T5 (Celes): the creatures you control that entered with it (one etbGroup), this one aside
      const o = evo; if (!o) return false;
      const grp = o.etbGroup, all = grp == null ? [o] : g.bf.filter(x => x.etbGroup === grp && x !== src && g.isCreature(x));
      if (!all.includes(o) && o.zone === 'battlefield') all.push(o);
      return all.some(x => (!rd.yours || x.leftGyOf === g) && (x.enterFrom === 'graveyard' || (!!x.wasCast && x.castFrom === 'graveyard')));
    }
    case 'from_ex_group': {   // T326 (Extraordinary Journey): the creatures that entered together (one etbGroup), any player's
      const o = evo; if (!o) return false;
      const grp = o.etbGroup, all = grp == null ? [o] : (g.table ? g.table.games : [g]).flatMap(h => h.bf).filter(x => x.etbGroup === grp);
      if (!all.includes(o)) all.push(o);
      return all.some(x => x.enterFrom === 'exile' || (!!x.wasCast && x.castFrom === 'exile'));
    }
    case 'was_cast': { const o = rd.who === 'self' ? src : itOf(g, ctx, src); if (!o) return undefined; const r = !!o.wasCast; return rd.neg ? !r : r; }
    case 'opp_cdmg_legend': { const k = g.table ? g.table.turnId() : g.turnKey; return (g.table ? g.livingOpps() : g.opps.filter(o => !o.dead)).some(p => (p.game || p).legCdmgKey === k); }   // T228 (Blitzball)
    case 'attackers_gt_ctr': { if (!src) return undefined; const n = (g.table ? g.table.games : [g]).reduce((k, h) => k + h.bf.filter(o => o.attacking && h.isCreature(o)).length, 0); return n > ((src.counters || {})[rd.kind] || 0); }   // e2 (ED-E)
    case 'crewed_n': { const ev = ctx && ctx.evt; if (!ev || !ev.crewers) return undefined; return ev.crewers.length === rd.n; }   // e2 (Mighty Servant of Leuk-o)
    case 'crewed_by': { const h = src && (src.home || g); if (!src || !h) return undefined; return src.crewersKey === h.turnKey && (src.crewersTurn || []).some(o => !rd.sub || hasSub(h, o, rd.sub)); }   // T228 (Adrestia)
    case 'beheld': return !!(ctx && ctx.src && (ctx.src.revealed || ctx.src.beheld || (rd.ctl && ctx.src.ctlAtCast && ctx.src.ctlAtCast.yes)));   // T326 (Dragon's Fire; Game#cast behold may)
    case 'addl_type': { const sp = ctx && ctx.src; if (!sp || !sp.addlPaid || !sp.chosenType) return false;
      const c = [].concat(ctx.last || [])[0]; return !!(c && c.def && (c.def.subLc || []).includes(sp.chosenType)); }   // T326 (Celestial Reunion)
    case 'first_end_step': { const A = (g.table && g.table.active) || g; return (A.endNth || 0) <= 1; }   // T326 (Y'shtola Rhul: Game#yourTurn endNth)
    case 'owns_exiled_ctr': {   // T326 (Etrata): the event's player (the one dealt combat damage), cards they own in any exile
      const p = ctx && ctx.evt && ctx.evt.opp, h = p ? (p.game || p) : null; if (!h) return undefined;
      return h.you.exile.filter(o => o && (o.counters || {})[rd.kind] > 0).length >= rd.n;   // (an exiled card is in its owner's exile)
    }
    case 'exiled_mv_total': { const L = ctx && ctx.exiled; if (!L) return undefined; const t = L.reduce((x, o) => x + ((o && o.def && o.def.mv) || 0), 0); return rd.less ? t <= rd.n : t >= rd.n; }   // T326 (Dance with Calamity)
    case 'treasure_act': return !!(ctx && ctx.treasureMana > 0);
    case 'treasure_evt': { const ev = ctx && ctx.evt; if (!ev) return null; return ev.treasureMana != null ? ev.treasureMana > 0 : !!(ev.obj && ev.obj.treasureMana > 0); }   // T326 (Vazi): activates_ability carries its own count; a cast spell has obj.treasureMana
    case 'life_paid_act': return !!(ctx && ctx.evt && ctx.evt.lifePaid > 0);   // c5c34c (Verrak, Warped Sengir)   // T326 (Forsworn Paladin: Game#activate)
    case 'by_stack_exile': return false;   // T326 (Gandalf of the Secret Fire: Game#cast featherBack.suspend)
    case 'enter_choice': return false;   // T326 (Brass Herald: made as it enters, game.js enterChoices)
    case 'by_dmg_double': return false;   // T326 (Goblin Charbelcher: the damage before it doubled itself, effects.js dealDamage)
    case 'milled_type': { const L = ctx && ctx.milled; if (!L) return undefined; return L.some(o => o && o.def && o.zone === 'graveyard' && o.def.types.has(rd.type)); }   // T326 (Helm of Obedience)
    case 'ctl_fought': { const k = g.table ? g.table.turnId() : g.turnKey; return g.bf.some(o => g.isCreature(o) && o.fightKey === k); }   // T326 batch 11 (Boxing Ring)
    case 'eoc_fought': { const ev = ctx && ctx.evt; if (!ev || !ev.fought) return undefined; return !!src && ev.fought.includes(src); }   // T326 (Daredevil Dragster)
    case 'oath': {   // T326 (Oath of Lieges / Druids): the upkeep's player, and an opponent of theirs with more of the kind
      const ev = ctx && ctx.evt; if (!ev && rd.kind !== 'gy_fewer' && rd.kind !== 'hand') return undefined;
      // (c5: the new kinds out of an upkeep, a stand-in ctx: the controller is "that player")
      const h = !ev ? g : ev.controller === 'opp' ? (ev.opp && (ev.opp.game || ev.opp)) : g; if (!h || !h.bf) return undefined;
      // c5 (Oath of Ghouls 'gy_fewer': fewer creature cards in the graveyard; Oath of Scholars 'hand': more cards in hand)
      if (rd.kind === 'gy_fewer') { const c = x => x.you.graveyard.filter(o => o.def && o.def.isCreature).length, mine = c(h); return (g.table ? g.table.games : [g]).some(x => x !== h && !x.eliminated && c(x) < mine); }
      if (rd.kind === 'hand') { const mine = h.you.hand.length; return (g.table ? g.table.games : [g]).some(x => x !== h && !x.eliminated && x.you.hand.length > mine); }
      const n = x => x.bf.filter(o => !o.phasedOut && (rd.kind === 'lands' ? !!o.def.isLand : x.isCreature(o))).length, mine = n(h);
      return (g.table ? g.table.games : [g]).some(x => x !== h && !x.eliminated && n(x) > mine);
    }
    case 'same_name_perm': { const o = ctx && [].concat(ctx.last || [])[0]; if (!o || !o.def) return ctx && ctx.revealedWay ? false : undefined; return (g.table ? g.table.games : [g]).some(h => h.bf.some(x => x !== o && !x.phasedOut && x.def.name === o.def.name)); }   // T326 (Retraced Image)
    case 'excess_reflex': return !!(ctx && ctx.excessDealt > 0);   // T326 (Unleash the Inferno)
    // e3 (Soulflayer): a creature card the source's delve exiled (Game obj.delved, as it was cast) had that keyword
    case 'delved_kw': return !!(src && (src.delved || []).some(c => c && c.def && c.def.isCreature && c.def.keywords && c.def.keywords.has && c.def.keywords.has(rd.kw)));
    // e3 (Evil's Thrall): you control a permanent of that subtype whose mana value is greater than the creature the spell acts on
    case 'ctl_sub_mv_gt': { const t = itOf(g, ctx, null); if (!t || !t.def) return false; const v = t.def.mv || 0; return g.bf.some(o => o !== t && !o.phasedOut && !g.isForeign(o) && hasSub(g, o, rd.sub) && (o.def.mv || 0) > v); }
    case 'by_kw_mirror': return false;   // (T326 Super-Adaptoid)
    // (e3, All Hallow's Eve: the trigger Game#suspendUpkeep puts on from exile, evt.exileTick: while the card is still exiled with that counter)
    case 'by_self_tick': { const o = ctx && ctx.evt && ctx.evt.exileTick ? ctx.src : null; return !!(o && o.zone === 'exile' && ((o.counters || {})[ctx.evt.exileTick] || 0) > 0); }
    case 'by_prevent': return false;   // T326 (Acolyte's Reward: the prevention's rider does it, prevent.js)
    case 'disc_not_each': return true;   // (u: Garruk, Veiled Butcher: effects.js runList, once per such opponent)
    case 'disc_each': return true;   // T326 (Borderland Explorer: effects.js runList, once per player)
    case 'by_flip': return false;   // T326 (Mana Clash: read/flip_coin.js clash)
    case 'from_library': { const o = (ctx && ctx.evt && ctx.evt.obj) || src; if (!o) return undefined; return o.enteredFrom === 'library' || (o.enteredFrom === 'stack' && o.castFrom === 'library'); }   // T326 (Fblthp: cast from the library, this entry)
    case 'most_of_type': { const t = src && src.chosenType; if (!t) return undefined;   // T326 (Peer Pressure)
      const n = h => h.bf.filter(o => !o.phasedOut && h.isCreature(o) && subsOf(h, o).includes(t)).length, me = n(g);
      return (g.table ? g.table.games.filter(h => h !== g && !h.eliminated) : []).every(h => me > n(h)); }
    case 'each_may_wheel': return true;   // T326 (Turtles in Time: the draw's rd.wheel asks each player)
    case 'by_sub': return true;   // T326 (Call to the Void: the sub's own reading makes the choice)
    case 'cycled_named': return ((g.cycledNames || {})[String(rd.name).toLowerCase()] || 0) >= rd.n;   // T326 (Yidaro; Game#discard)
    case 'any_pay_life': {   // T326 (Dash Hopes): each player in turn order (101.4) may pay N life; one who does makes it true
      if (ctx && ctx.anyPaid != null) return ctx.anyPaid;
      const T = g.table, all = T ? T.games.filter(h => !h.lost) : [g], i0 = Math.max(0, all.indexOf(T && T.active ? T.active : g));
      const sp = ctx && ctx.evt && ctx.evt.obj, it = T && sp ? T.stack.find(x => x && x.kind === 'spell' && x.obj === sp) : null;
      const hit = it && it.ctx && it.ctx.picked ? [...it.ctx.picked.values()].flat().filter(Boolean) : [];   // (a spell target is its stack item)
      for (let k = 0; k < all.length; k++) { const h = all[(i0 + k) % all.length];
        if (h.you.life < rd.n || (T && T.costBanWhy && T.costBanWhy(h, 'life'))) continue;
        // the AI pays to save its own spell or permanent from this spell, with life to spare; a person is asked
        const mine = hit.some(o => o && (o.g || (T && (T.stack.find(x => x && x.obj === o) || {}).g) || o.home || g) === h);
        const yes = h.isHuman && h.pilot.chooseMay ? !!h.pilot.chooseMay(h, ctx, 'pay ' + rd.n + ' life', { life: rd.n }) : h !== g && mine && h.you.life > rd.n * 2 + 5;
        if (yes) { h.loseLife(rd.n, { pay: true }); h.note(`    ${h.name} pays ${rd.n} life`); return (ctx.anyPaid = true); }
      }
      return (ctx.anyPaid = false);
    }
    case 'spell_aims': {   // T326 (Bane's Contingency; effects.js counter_spell ctx.counteredAims)
      const aims = ctx && ctx.counteredAims; if (!aims) return undefined;
      return aims.some(o => o && o.def && (rd.noun === 'commander' ? !!o.isCommander : rd.noun === 'creature' ? (o.home || g).isCreature(o) : o.zone === 'battlefield') && (!rd.mine || (o.home || g) === g));
    }
    case 'spent_lt_mv': { const o = rd.of === 'countered' ? ctx && ctx.countered && ctx.countered.obj : evo; if (rd.of === 'countered' && !o) return ctx && ctx.prevDid === false ? false : undefined; if (!o || o.manaSpent == null) return undefined; return o.manaSpent < (o.def.mv || 0); }
    case 'self_in_exile': return !!src && src.zone === 'exile';   // T178 (Senu)
    case 'bf_or_gy_ctl': {   // T326 (Quakebringer): on the battlefield, or in its owner's graveyard while they control a <sub>
      if (!src) return false;
      if (src.zone === 'battlefield') return true;
      const h = src.home || g;
      return src.zone === 'graveyard' && h.you.graveyard.includes(src) && h.bf.some(o => !o.phasedOut && hasSub(h, o, rd.sub));
    }
    case 'self_in_gy': {
      // the card itself, in its owner's graveyard; "with N or more creature cards above it": put there after it (the top is the end)
      const gy = (src && (src.home || g).you && (src.home || g).you.graveyard) || g.you.graveyard;
      const i = src ? gy.indexOf(src) : -1;
      if (i < 0) return false;
      if (rd.onlyCreature) return gy.every(o => o === src || !o.def.isCreature);
      if (rd.directly) return !!gy[i + 1] && !!gy[i + 1].def.isCreature;   // P33d: the card put there right after it (Death Spark)
      if (rd.above == null) return true;
      return gy.slice(i + 1).filter(o => !rd.aboveKind || o.def.isCreature).length >= rd.above;
    }
    case 'cast_way': return !!(ctx && ctx.castWayDid) && (!rd.type || (ctx.castWayObjs || []).some(o => o.def.types.has(rd.type)));   // (T326: "a creature spell": ctx.castWayObjs)   // T301: "If you cast a spell this way" after a cast-now (read/play_from_zone.js castWayBranch)
    case 'did': if (rd.who === 'they' && ctx && ctx.taxPaid !== undefined) return rd.neg ? !ctx.taxPaid : !!ctx.taxPaid;   // (c5c34c: after an opponent's "unless … pays": they paid it)
      if (rd.who === 'pay') return rd.neg ? !(ctx && ctx.unlessPaid) : !!(ctx && ctx.unlessPaid);
      // T326 (Infernal Denizen: "sacrifice two Swamps. If you can't, tap this creature, and an opponent may gain control …"): both steps of that "if you
      // can't" ask whether the sacrifice was made (ctx.sacrificedAll), not whether the step just before them did something
      if (rd.cant && ctx && ctx.sacrificedAll && /\bsacrifice two swamps\. if you can.?t, tap this creature, and\b/i.test(String(ctx.abilityText || ''))) { const did = ctx.sacrificedAll.length >= 2; return rd.neg ? !did : did; }   // c5c34c (Cyclone: "If you pay", effects.js runList ctx.unlessPaid)
      // e3 (Worldheart Phoenix: "You may cast this card from your graveyard by paying {W}{U}{B}{R}{G} …. If you do, it enters with two
      // +1/+1 counters on it."): as it enters, whether this spell was cast that way (Game#castable mode 'gyextra')
      if (ctx && ctx.entering && ctx.prevDid === undefined && ctx.src && ctx.src.def && ctx.src.def.castSelfMana) { const did = ctx.src.castMode === 'gyextra' && ctx.src.enterFrom === 'stack'; return rd.neg ? !did : did; }
      return rd.neg ? !(ctx && ctx.prevDid) : !!(ctx && ctx.prevDid);
    case 'that_gy_empty': { const o = ((ctx && ctx.last) || [])[0]; if (!o || o.zone !== 'exile') return null; const T = g.table, h = (T ? T.games : [g]).find(x => x.you.exile.includes(o)); return h ? h.you.graveyard.length === 0 : null; }   // T326 (read/branch.js, Nezumi Graverobber)
    case 'cant_sac': return !(ctx && ((ctx.sacrificedAll && ctx.sacrificedAll.length) || ctx.sacrificed));   // T326 (read/branch.js, Xathrid Demon)
    case 'otherwise': return !(ctx && ctx.prevDid);
    // P33h: "that player may pay {4}. If the player does" (effects.js runList asks the paying seat and records ctx.otherPaid);
    // "that player may pay {2}. If the player doesn't" (oppTax decided it before this is asked: reached only when not paid)
    case 'other_pays': return !!(ctx && ctx.otherPaid);
    case 'any_pay': return true;   // (T31: paid by someone: effects.js runList passed the effect over before this)
    case 'opp_tax': return true;   // (paid: effects.js runList passed the effect over before this)
    case 'tax_may': return true;
    case 'died_way': return !!(ctx && ctx.died && ctx.died.length);
    case 'revealed_you': return !!(ctx && ctx.revealedYou);   // T226
    case 'unless_ctl_much': return false;   // e2 (Craig Boone): the choice is effects.js runList's; nobody has chosen to take it
    case 'each_died': { if (!ctx) return undefined; const kd = rd.kind; return (ctx.died || []).some(o => o && o.def && (kd === 'permanent' || (o.def.types && o.def.types.has && o.def.types.has(kd)))); }   // e2 (Krenko's Buzzcrusher): any to do it for (effects.js runList runs it once each)
    case 'way': {   // P33f: what the step before recorded, of the kind named (read/branch.js wayOf)
      if (!ctx) return undefined;
      const rec = rd.v === 'gy' ? ctx.wentToGy || (ctx.died && ctx.died.filter(o => o.zone === 'graveyard')) : rd.v === 'died' ? ctx.died
        : rd.v === 'exiled' ? (ctx.exiled || ctx.removedAll ? (ctx.exiled || []).concat((ctx.removedAll || []).filter(o => o.zone === 'exile' && !(ctx.exiled || []).includes(o))) : ctx.exiledWay && ctx.exiledWay.length ? ctx.exiledWay : null)   // (T18: an exile form that records only exiledWay, Agatha's Soul Cauldron's target card from a graveyard)
        : rd.v === 'revealed' ? ctx.revealed || ctx.revealedWay : rd.v === 'sacrificed' ? ctx.sacrificedAll : rd.v === 'damaged' ? ctx.dealtTo
        : rd.v === 'countered_ab' ? ctx.counteredAb : rd.v === 'entered' ? ctx.enteredWay
        : rd.v === 'returned' ? (ctx.removedAll || ctx.last ? [...new Set([].concat(ctx.removedAll || [], ctx.last || []))].filter(o => o && o.def && o.zone === 'hand' && !(rd.other && o === (src || ctx.src))) : null)   // T171 (Arid Archway)
        : rd.v === 'tohand' ? (ctx.last ? [].concat(ctx.last).filter(o => o && o.def && o.zone === 'hand') : null)   // A80 (Town Greeter)
        : rd.v === 'put' ? (ctx.enteredWay || ctx.putWay || ctx.last ? [].concat(ctx.enteredWay || ctx.putWay || ctx.last).filter(o => o && o.def && o.zone === 'battlefield') : null) : null;   // T97: "is put onto the battlefield this way"    // P33h: the permanents whose abilities the counter before countered
      if (!rec) return ctx.prevDid === false ? false : undefined;   // the step did nothing; no record at all: unread at use
      const RDI = require('./read/discard');
      if (rd.v === 'countered_ab') return rec.some(o => !!o && !!o.def);
      if (rd.self) { const s = src || ctx.src; return !!s && rec.includes(s); }   // t326 (Cosmic Horror: "if this creature is destroyed this way")
      // P33h: "a creature you controlled [or a token] was destroyed this way": its controller as it was destroyed (603.10a)
      if (rd.yours) return rec.some(o => !!o && !!o.def && ((rd.orToken && o.isToken) || ((ctx.diedCtl && ctx.diedCtl.get(o)) || o.home || o.controller) === g) && (rd.orToken && o.isToken ? true : RDI.fits(o, rd.kind)));
      if (rd.min) return rec.filter(o => !!o && !!o.def && (!rd.card || !o.isToken) && RDI.fits(o, rd.kind)).length >= rd.min;   // T326 (Long Rest): "eight or more cards"
      { const r = rec.some(o => (rd.player ? !o.def : !!o.def && (!rd.card || !o.isToken) && (RDI.fits(o, rd.kind) || (rd.orFlash && require('./read/keyword').hasFlash(o.def))))); return rd.none ? !r : r; }   // (T326 orFlash: Check for Traps)   // (T326 rd.none: "if no creature cards were revealed this way", Haunting Imitation)
    }
    case 'named_mode': { const o = src || (ctx && ctx.src); return !!(o && o.chosenMode === rd.mode); }   // POOLA (Game#active gates the record too)
    case 'paid': {
      switch (rd.what) {
        case 'freerunning': case 'harmonize': case 'impending': case 'spectacle': case 'surge': case 'web-slinging': case 'prowl': case 'mayhem': return !!(src && src.castMode === rd.what);   // (T326 mayhem: Sandman's Quicksand)
        case 'bargained': return !!(src && src.bargained);
        case 'gift': { const p = !!(ctx && ctx.src && ctx.src.gift); return rd.neg ? !p : p; }
        case 'madness': { const o = (ctx && ctx.src) || about0; return !!(o && o.castMode === 'madness'); }
        case 'offspring': return !!(src && src.kicked > 0);
        case 'additional': { const p = !!(src && src.addPaid); return rd.neg ? !p : p; }   // T246 (T326: neg, "unless her additional cost was paid")
        case 'foretold': return !!src && src.castMode === 'foretell';
        case 'beheld': return !!(src && src.beheldPick);   // e2 (Dispelling Exhale)
        case 'buyback': return !!(src && src.buyback);   // T326
        case 'emerge': return !!(src && src.emerged);   // T326 (Adipose Offspring)
        case 'tribute': { const t = !!(src && src.tributePaid); return rd.neg ? !t : t; }   // K5 (702.104b)
        case 'escaped': { const o = (ctx && ctx.obj) || src; return rd.neg ? !(o && o.escaped) : !!(o && o.escaped); }
        case 'kicked': {
          if (rd.evt) { const sp = ctx && ctx.evt && ctx.evt.obj; if (!sp) return undefined; return (sp.kicked || 0) > 0 || !!sp.liveKicked; }
          // "if it was kicked with its {B} kicker" (two kicker costs, 702.33b): that cost among those paid (Game#castable; the person: engine2/live)
          if (rd.with) { const w = src && (src.liveKickedWith || src.kickedWith); const k = !!(w && w.includes(rd.with)); return rd.neg ? !k : k; }
          if (rd.min) { const n = src ? Math.max(src.kicked || 0, (src.liveKickedWith || []).length) : 0; const k = n >= rd.min; return rd.neg ? !k : k; }
          const k = !!(src && (src.kicked > 0 || src.liveKicked)); return rd.neg ? !k : k; }   // the sim's kicks, or the person's (engine2/live)
      }
      return undefined;
    }
    case 'discarded_self': { const o = (ctx && ctx.src) || src; if (!o) return undefined; const h = o.home || g; return o.zone === 'graveyard' && o.discardKey != null && o.discardKey === (h.table ? h.table.turnId() : h.turnKey); }   // c5c34c (Carnage)
    case 'via_gy': { const o = (ctx && ctx.src) || src; if (!o) return undefined; return o.zone === 'stack' || o.castFrom ? o.castFrom === 'graveyard' : o.zone === 'graveyard'; }   // c5c34c (Visions of Ruin: as its cost is figured it is still in the graveyard)
    case 'cast_from': {
      // T173: "Whenever a nontoken creature you control enters, if you didn't cast it from your hand" (Chainer): "it" is the
      // entering creature (the event's object), not the source; a self "when this enters" trigger has the source as that object
      if (rd.own) { const eo = ctx && ctx.evt && ctx.evt.obj && typeof ctx.evt.obj === 'object' && ctx.evt.obj.def ? ctx.evt.obj : src; if (rd.cast) return !!(eo && eo.wasCast && !eo.castFromHand); return !(eo && eo.castFromHand); }   // (c5 rd.cast: Alex Wilder)
      const o = ctx && ctx.src; if (!o) return undefined;
      // (T2: "and you've cast another spell named <name> this game": this player's casts of that name this game, this one aside)
      if (rd.named) { const n = ((g.you.castNames || {})[rd.named] || 0) - (String(o.def && o.def.name).toLowerCase() === rd.named ? 1 : 0); if (o.castFrom !== 'hand' || n < 1) return false; return true; }
      if (rd.zone === 'hand') return rd.neg ? !!o.castFrom && o.castFrom !== 'hand' : o.castFrom === 'hand';
      return o.castFrom === rd.zone;
    }
    case 'cast_main': return src ? !!src.castInMain : undefined;     // Game#cast records it
    case 'commander': return controlsCommander(g);
    // (grant_keyword's flash conditions and Veil of Summer's draw)
    case 'opp_cast_any': return !!g.table && g.table.games.some(h => h !== g && (h.castKinds || {})['spell:' + g.table.turnId()]);   // T326 batch 11
    case 'opp_cast_kind': return !!g.table && g.table.games.some(h => h !== g && (h.castKinds || {})[rd.kind + ':' + g.table.turnId()]);   // c5 (Lure of Prey; Game#noteFlashCast castKinds)
    case 'opp_cast_colour_type': return !!g.table && g.table.games.some(h => h !== g && rd.types.some(t => (h.castKinds || {})['colour:' + rd.col + ':' + t + ':' + g.table.turnId()]));   // c5c34c (Refraction Trap)
    case 'opp_cast_colour': return !!g.table && g.table.games.some(h => h !== g && rd.cols.some(c => (h.castKinds || {})['colour:' + c + ':' + g.table.turnId()]));     // Game#noteFlashCast keeps each player's casts by colour
    case 'control_colour': return g.bf.some(o => rd.cols.some(c => (o.def.colors || []).includes(c)));
    case 'bid_high_me': { const B = ctx && ctx.bids; if (!B) return false; return B.by.get(g) === B.high; }   // t326 (Menacing Ogre)
    case 'tp_gy_top': { const p = ctx && ctx.tpNow, h = p && (p.self ? g : p.opp && p.opp.game); const L = h && h.you.graveyard, o = L && L[L.length - 1]; return !!(o && (rd.kind === 'creature' ? o.def.isCreature : o.def.types.has(rd.kind))); }   // t326 (Guiding Spirit): the top card of the target player's graveyard (the last one put there)
    case 'shares_colour_chosen': { const it = itOf(g, ctx, src), c = ctx && ctx.chosenPerm; if (!it || !c) return false; const CN = require('./table').colourNow, a = CN(it), b = CN(c); return a.some(x => b.includes(x)); }   // t326 (Guard Dogs)
    case 'any_ctr': { const gs = (g.table && g.table.games) || [g]; return gs.some(h => h.bf.some(o => (rd.what === 'permanent' || h.isCreature(o)) && ((o.counters || {})[rd.kind] || 0) > 0)); }   // t326 (Tenacious Hunter)
    case 'control_kw': return g.bf.some(o => (rd.what === 'permanent' || g.isCreature(o)) && (rd.kw === 'flash' ? o.def.keywords.has('flash') : g.hasKw(o, rd.kw)));
    case 'snow_spent': { const o = evo || src; if (!o) return undefined; return (o.spentSnow || []).some(c => rd.any || (o.def.colors || []).includes(c)); }
    case 'host_sac': return true;   // t326 (Curse Artifact: not sacrificed; effects.js runList asked before this)
    case 'unless_pick': return true;   // (paid: effects.js runList passed the effect over before this)
    case 'colour_spent': { const o = (src && src.spentAs ? src : null) || evo || src; if (!o || !Array.isArray(o.spentAs)) return rd.neg ? true : false;   // (not cast: nothing was spent)
      const used = new Set(), ok = rd.want.every(c => { const i = o.spentAs.findIndex((u, j) => !used.has(j) && String(u).includes(c)); if (i < 0) return false; used.add(i); return true; });
      return rd.neg ? !ok : ok; }
    case 'colours_spent_n': { const o = (src && src.spentAs ? src : null) || evo || src; if (!o) return undefined; const ok = new Set((Array.isArray(o.spentAs) ? o.spentAs : []).filter(c => 'WUBRG'.includes(c))).size >= rd.n; return rd.neg ? !ok : ok; }
    case 'no_colour_spent': { const o = evo || src; if (!o) return undefined; return !(Array.isArray(o.spentAs) ? o.spentAs : []).some(c => 'WUBRG'.includes(c)); }   // trip3 (Void Mirror; no payment recorded: none spent)
    case 'free_or_uncast': { const o = evo || src; if (!o) return undefined; return !o.wasCast || !((o.manaSpent || 0) > 0); }
    case 'opps_count': { let k = 0; for (const p of g.livingOpps()) { const h = p.game; if (!h) return undefined; k += h.bf.filter(o => !o.phasedOut && (rd.what === 'creature' ? h.isCreature(o) : rd.what === 'land' ? !!o.def.isLand : o.def.types.has(rd.what))).length; } const ok = k >= rd.n; return rd.neg ? !ok : ok; }
    case 'mana_spent': { const o = evo || src; if (!o) return undefined; const ok = (o.manaSpent || 0) >= rd.n; return rd.neg ? !ok : ok; }
    // T326 (Promising Stairs): the names of the unlocked doors of the Rooms this player controls (709.5): a fully unlocked Room's
    // two halves; else the door it was cast as (its def)
    case 'energy_paid': return ctx && ctx.energyPaid != null ? ctx.energyPaid >= rd.n : undefined;   // T326 (Wheel of Potential)
    // house A34 (Jolted Awake): "you may pay an amount of {E} equal to that card's mana value. If you do": the card the step before chose,
    // still in the graveyard; paid when the player has that much and says yes
    case 'pay_energy_mv': { const c = ctx && ctx.energyCard; if (!c || c.zone !== 'graveyard') return false; const need = c.def.mv || 0, pc = g.you.pcounters || {};
      if ((pc.energy || 0) < need) return false;
      if (g.pilot && g.pilot.chooseMay && !g.pilot.chooseMay(g, ctx, 'pay ' + need + ' energy to return ' + c.def.name)) return false;
      pc.energy -= need; g.note(`    pays ${need} energy`); ctx.energyPaid = need; ctx.last = [c]; return true; }
    case 'no_votes': return ctx && ctx.votes ? ctx.votes.top.length === 0 : undefined;   // T326 (Vault 11)
    case 'exiled_with_mvs': { const o = src || (ctx && ctx.src); if (!o) return undefined; const mvs = new Set();   // T326 (Azor's Gateway)
      for (const h of (g.table ? g.table.games : [g])) for (const x of h.you.exile) if (x.exiledWith === o) mvs.add((x.def && x.def.mv) || 0);
      return mvs.size >= rd.n; }
    case 'room_doors': return g.bf.filter(o => o.def && !o.phasedOut && (o.def.isRoom || (o.unlocked && o.frontDef && o.frontDef.isRoom))).reduce((n, o) => n + (o.unlocked ? 2 : 1), 0) >= rd.n;   // c5 (Rampaging Soulrager): unlocked doors of Rooms you control, as count 'unlockedDoors'
    case 'room_door_names': { const ns = new Set(); const half = d => String((d && d.name) || '').split(' // ')[0];
      for (const o of g.bf) { if (!o.def || !(o.def.isRoom || (o.unlocked && o.frontDef && o.frontDef.isRoom)) || o.phasedOut) continue; if (o.unlocked) { const f = o.frontDef || o.def; ns.add(half(f)); if (f.backDef) ns.add(half(f.backDef)); } else ns.add(half(o.def)); }
      return ns.size >= rd.n; }
    case 'gy_count': {
      const one = (o, w) => w === 'permanent' ? o.def.isPermanent : w === 'historic' ? (o.def.isLegendary || o.def.types.has('artifact') || o.def.subtypes.includes('Saga'))
        : w === 'nonland' ? !o.def.isLand : o.def.types.has(w) || o.def.subLc.includes(w) || o.def.subLc.includes(w.replace(/s$/, ''));
      const gys = rd.all ? (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).map(h => h.you.graveyard) : [g.you.graveyard];   // T107 (all graveyards)
      const n = [].concat(...gys).filter(o => !rd.words.length || (rd.or ? rd.words.some(w => one(o, w)) : rd.words.every(w => one(o, w)))).length;
      if (rd.each) return rd.words.every(w => g.you.graveyard.some(o => one(o, w)));   // P33: "an instant card and a sorcery card"
      const r = rd.no ? n === 0 : rd.lt ? n < rd.n : n >= rd.n; return rd.neg ? !r : r;
    }
    case 'mv_lt_sac': { const sac = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)) || (src && src.sacrificedFor) || null; const it = ctx && Array.isArray(ctx.last) ? ctx.last[0] : null;   // T211 (Anchor to Reality)
      if (!sac || !sac.def) return ctx && ctx.src ? undefined : false; if (!it || !it.def) return false; return (it.def.mv || 0) < (sac.def.mv || 0); }
    case 'rev_mvs': { const L = ctx && (ctx.revealedWay || ctx.revealed); if (!L) return ctx && ctx.prevDid === false ? false : undefined; return new Set(L.map(o => o.def.mv || 0)).size >= rd.n; }   // T211 (Atemsis)
    case 'lki_pow': { const o = ctx && ctx.evt && ctx.evt.obj; if (!o) return false; const p = o.zone === 'battlefield' ? (o.home || g).chars(o).power : (o.lastPower != null ? o.lastPower : null); return p == null ? undefined : p >= rd.n; }   // T211 (Anax)
    case 'greatest_pow': { const o = rd.host ? (src && src.zone === 'battlefield' ? src.attachedTo : null) : (ctx && ctx.evt && ctx.evt.obj) || itOf(g, ctx, src); if (!o || o.zone !== 'battlefield' || (rd.host && !(o.home || g).isCreature(o))) return false;   // (c5: rd.host, Historian's Wisdom)   // T211 (Strength-Testing Hammer)
      const all = (g.table ? g.table.games : [g]).flatMap(h => h.bf.filter(x => h.isCreature(x)).map(x => h.chars(x).power)); return (o.home || g).chars(o).power >= Math.max(...all); }
    case 'exw_n': { const o = src || (ctx && ctx.src); if (!o) return false; return (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(x => x.exiledWith === o && (!rd.type || x.def.types.has(rd.type))).length >= rd.n; }   // T211 (Colfenor's Urn; c5c34c rd.type: Negative Zone Portal)
    case 'exw_types': { const o = src || (ctx && ctx.src); if (!o) return false; const T = new Set(['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery', 'tribal']);   // T211 (Keen-Eyed Curator)
      const ex = (g.table ? g.table.games : [g]).flatMap(h => h.you.exile).filter(x => x.exiledWith === o); return new Set(ex.flatMap(x => [...x.def.types].filter(t => T.has(t)))).size >= rd.n; }
    case 'bfgy_types': return new Set(g.bf.filter(o => !o.phasedOut).flatMap(o => [...((g.chars(o).types) || o.def.types)]).concat(g.you.graveyard.flatMap(o => [...o.def.types]))).size >= rd.n;   // t326 (Happily Ever After)
    case 'gy_types': return new Set(g.you.graveyard.flatMap(o => [...o.def.types])).size >= rd.n;
    case 'gy_mvs': { const r = new Set(g.you.graveyard.map(o => o.def.mv || 0)).size >= rd.n; return rd.neg ? !r : r; }
    case 'opp_gy': return g.table ? g.livingOpps().some(p => p.game && p.game.you.graveyard.length >= rd.n) : false;
    case 'pool': return (g.you.pool || []).length >= rd.n;   // T31 (Ozai): unspent mana, each unit in the pool
    case 'hand': return CMP[rd.cmp](rd.type ? g.you.hand.filter(o => o.def.types.has(rd.type)).length : g.you.hand.length, rd.n);   // (T326 rd.type: Sasaya)
    case 'ctr_moved': return g.turnLog('ctrRemoved').some(x => x.kind === rd.kind) || (g.table ? g.table.games : [g]).some(h => h.turnLog('gyCtr').some(x => x.kinds.includes(rd.kind)));   // e2 (Churning Reservoir)
    case 'no_cdmg_since_turn': return g.cdmgSeq == null || g.cdmgSeq < (g.turnSeq || 0) - 1;   // e2 (Marchesa): hit during or after your last turn: no
    case 'distinct_lands': return new Set(g.bf.filter(o => g.isLandObj(o) && rd.kinds.some(k => (k === 'basic' ? o.def.supertypes && o.def.supertypes.has('basic') : hasSub(g, o, k)))).map(o => o.def.name)).size >= rd.n;   // e2 (Monument to Perfection)
    case 'control_or': return g.bf.filter(o => o.def.subLc.includes(rd.a) || o.def.subLc.includes(rd.b)).length >= rd.n;
    case 'control': {
      // T186 (rd.notThat): "other than that creature": the object the ability acted on (its target: when that target is gone the
      // ability did nothing, 608.2b), excluded too; with no such object there is nothing more to exclude
      let not = null; if (rd.notThat) { not = (ctx && ctx.last && [].concat(ctx.last).find(o => o && o.def)) || null; if (!not && ctx && ctx.picked) for (const v of ctx.picked.values()) { const x = [].concat(v || []).find(o => o && o.def); if (x) { not = x; break; } } }
      // house playtest A60 (Valakut, the Molten Pinnacle: "Whenever a Mountain you control enters, if you control at least five other
      // Mountains"): in the condition of a trigger about another permanent entering, "other" is other than that permanent
      if (!not && /(?:^| )other /.test(String(rd.clause || '')) && ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.def && ctx.evt.obj !== src) {
        if (/^(?:etb|landfall)$/.test(String(ctx.evt.event || ''))) not = ctx.evt.obj; }
      const r = controlClause(g, rd.clause, src, not); return r == null ? undefined : rd.neg ? !r : r; }
    case 'no_extra_begun': return !g.extraBegun;   // c5c34c (H.M.S. Bounty: Game#yourTurn sets extraBegun as an extra turn of this player's begins)
    case 'and': { let all = true; for (const p of rd.parts) { const v = evalRd(g, p, ctx, src); if (v == null) return undefined; if (!v) all = false; } return all; }   // T5 (read/branch.js: a Siege mode + its own "if")
    case 'spent_gt_power': { const o = evo; if (!o || o.manaSpent == null || !src) return undefined; return o.manaSpent > (src.home || g).chars(src).power; }   // T5 (Liberator)
    case 'opp_more': { const mine = g.bf.filter(o => o.def.isLand).length;
      if (rd.target && rd.fewer) { const p = ctx && ctx.tpNow; if (!p) return false; const h = p.self ? g : p.opp && p.opp.game; if (!h) return false; const th = h.bf.filter(o => o.def.isLand).length; ctx.condDiff = Math.max(0, mine - th); return th < mine; }   // T326 (Waking the Trolls; ctx.condDiff: "equal to the difference")
      if (rd.target) { const p = ctx && ctx.tpNow; if (!p) return false; const h = p.self ? g : p.opp && p.opp.game; return !!h && h.bf.filter(o => o.def.isLand).length > mine; }   // T211 (Tithe)
      return g.livingOpps().some(p => p.lands > mine); }
    // each mana symbol of the colour(s) among the mana costs of the permanents you control, a hybrid symbol of both colours once (700.5)
    case 'devotion': { const h = (src && src.home) || g; return CMP[rd.cmp](devotionOf(h, rd.colors), rd.n); }
    case 'life': return CMP[rd.cmp](g.you.life, rd.n);
    case 'opp_life': { const r = g.livingOpps().some(p => (p.game ? p.game.you.life : p.life) <= rd.n); return rd.neg ? !r : r; }   // (T326 neg: Vampire Lacerator's "unless an opponent has 10 or less life")
    case 'reveal_or_ctl': { const src = ctx && ctx.src, is = o => o !== src && (F_hasSubOrType(g, o, rd.sub)); return g.bf.some(is) || g.you.hand.some(is); }   // T326 (Dragon's Disciple)
    case 'atk_subs': { const A = ((g.combat && g.combat.attackers) || []).filter(o => o.zone === 'battlefield'); return rd.subs.every(sb => A.some(o => hasSub(g, o, sb))); }   // t326 (Fearless Swashbuckler)
    case 'lib_named_n': { const L = ctx && ctx.revealedLib; if (!L || !ctx.chosenName || ctx.chosenNumber == null) return undefined; return L.filter(o => o.def.name === ctx.chosenName).length === ctx.chosenNumber; }   // e3e415 (Mindblaze)
    case 'srcs_dealt': return (g.srcDealtKey === g.dmgKey() && g.srcDealt ? g.srcDealt.size : 0) >= rd.n;   // e3e415 (Case of the Burning Masks; Game#noteDealt)
    case 'dmg_by_kinds': { const ev = ctx && ctx.evt, o = ev && (ev.obj || ev.to || ((ev.records || [])[0] || {}).to); if (!o) return undefined; const k = g.dmgKey(); if (o.dmgSrcKey !== k) return false; return (o.dmgSrcs || []).some(x => x.ctl === g && ((rd.spell && x.spell) || rd.subs.some(sb => x.subs.includes(sb)))); }   // t326 (Aegar, the Freezing Flame)
    case 'half_life': return g.you.life * 2 <= STARTING_LIFE;   // t326 (Bane, Lord of Darkness)
    // c5c34c (Jared, Modify Memory, Auntie Ool: read/branch.js): the ability's picked targets / the step before's object / the trigger's object
    case 'evt_spell_pow': { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def) return undefined; const h = o.home || g; const p = o.zone === 'stack' || o.zone === 'battlefield' ? h.chars(o).power : (o.def.basePower != null ? o.def.basePower : null); if (p == null || !Number.isFinite(p)) return undefined; return CMP[rd.cmp](p, rd.n); }
    case 'ctr_put_self': { if (!src) return undefined; const h = src.home || g; return src.ctrPutKey != null && src.ctrPutKey === (h.table ? h.table.turnId() : h.turnKey); }
    case 'that_all_colors': { const o = [].concat((ctx && ctx.last) || []).find(x => x && x.def) || pickedObjs(ctx)[0]; if (!o) return ctx && ctx.prevDid === false ? false : undefined; return new Set(o.def.colors || []).size === 5; }
    case 'ctl_neither_tgt': { const os = pickedObjs(ctx); if (!os.length) return ctx && ctx.picked ? true : undefined; return !os.map(o => liveOf(g, o)).some(o => o.zone === 'battlefield' && g.bf.includes(o)); }
    case 'ctl_evt_obj': { const o = ctx && ctx.evt && ctx.evt.obj; if (!o || !o.def || pickedObjs(ctx).length) return undefined; const mine = o.zone === 'battlefield' && g.bf.includes(o); return rd.neg ? !mine : mine; }
    case 'opp_ctr_perms': return g.foreignBf().filter(o => o.zone === 'battlefield' && !o.phasedOut && ((o.counters || {})[rd.kind] || 0) > 0).length >= rd.n;   // c5c34c (Haphazard Bombardment)
    case 'any_half_life': return (g.table ? g.table.games.filter(h => !h.eliminated && !h.lost) : [g]).some(h => h.you.life * 2 <= STARTING_LIFE);   // c5c34c (Game Over)
    case 'cast_hand_bf': { const o = (ctx && ctx.evt && ctx.evt.obj) || src; if (!o || !o.wasCast || !o.castFromHand) return false; return (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).reduce((k, h) => k + h.bf.filter(x => x !== o && h.isCreature(x)).length, 0) >= rd.n; }   // c5c34c (Deathbringer Regent)
    case 'life_start': return rd.more != null ? g.you.life >= STARTING_LIFE + rd.more : g.you.life < STARTING_LIFE;
    case 'turn': {
      switch (rd.what) {
        case 'attacked': { const did = !!g.attackedThisTurn; return rd.neg ? !did : did; }
        case 'attacked_src': return !!src && g.turnLog('attackedWith').includes(src);   // c5c34c (Goblin Researcher)
        case 'atk_exact_combat': return !!(g.combat && g.combat.declared) && g.combat.declared.length === rd.n;   // c5c34c (Creepy Puppeteer)
        case 'attacked_n': return g.turnLog('attackedWith').length >= rd.n;   // T326 batch 12 (Boros Strike-Captain)
        case 'attacked_token': return !!g.attackedThisTurn && g.attackedTokenKey === g.turnKey && (!g.table || g.table.active === g);   // T20 (Neyali)
        // P33c: the active player is the only one who attacks; each seat's counters are reset at every turn (Table)
        case 'any_attacked': { const a = g.table ? g.table.active : g; const did = !!(a && a.attackedThisTurn); return rd.neg ? !did : did; }
        case 'self_and_attacked': { if (!src) return undefined; const h0 = src.home || g, tk = h0.turnKey; if (src.attackedKey !== tk) return false;
          const xs = new Set(((h0.combat && h0.combat.attackers) || []).concat(h0.bf.filter(o => o.attackedKey === tk))); xs.delete(src);
          return [...xs].filter(o => o.attackedKey === tk).length >= rd.n; }
        case 'fought_since_upkeep': { if (!src) return undefined; const it = src.attachedTo || src, h = src.home || g; return it.zone === 'battlefield' && (it.foughtTick || 0) > (h.prevUpkeepTick || 0) && (it.foughtTick || 0) < (h.upkeepTick || Infinity); }   // c5c34c (Shape of the Wiitigo: the enchanted creature; Game#_phase upkeepTick, combat foughtTick)
        case 'self_attacked_battle': { if (!src) return undefined; const T = (src.home || g).table; return !!T && src.attackedBattleAt === T.turnId(); }   // c5c34c (War Historian: Game#declareAttackers attackedBattleAt)
        case 'self_cmb_ever': { if (!src) return undefined; const did = !!src.cmbEver; return rd.neg ? !did : did; }   // twin a5 (Ruric Thar: this object has dealt combat damage, since it entered)
        case 'self_attacked': { if (!src) return undefined; const did = src.attackedKey === (src.home || g).turnKey; return rd.neg ? !did : did; }
        case 'self_att_or_new': { if (!src) return undefined; const h = src.home || g; const did = src.attackedKey === h.turnKey || enteredNow(h, src) || (src.ctrlTid != null && src.ctrlTid === (h.table ? h.table.turnId() : h.turnKey)); return rd.neg ? !did : did; }   // t326 (Mad Dog: Game#takeControl / _entered enteredTurn)
        case 'you_hurt': return g.you.hurtKey === g.dmgKey() && (g.you.hurtN || 0) >= rd.n;
        case 'you_hurt_cr': return g.you.hurtKey === g.dmgKey() && !!g.you.hurtByCr && g.you.hurtByCr.size >= rd.n;   // c5c34c (Inferno Trap)
        case 'pl_cmb': { const k = g.dmgKey(), ps = g.table ? g.table.games.map(h => h.you) : [g.you]; return ps.some(r => r.cmbKey === k && (r.cmbN || 0) >= rd.n); }   // Sidequest: Play Blitzball
        case 'gain_loss': { const gn = (g.lifeGainTurn || 0) > 0, ls = g.lostThisTurn() > 0; return rd.both ? gn && ls : gn || ls; }
        case 'self_entered': { const o = rd.who === 'it' ? itOf(g, ctx, src) : src; if (!o) return undefined; const h = o.home || g; const did = o.zone === 'battlefield' && h.turnLog('perm').some(x => x.obj === o); return rd.neg ? !did : did; }
        case 'host_attacked': { const o = src && src.attachedTo; if (!o) return undefined; const did = o.attackedKey === (o.home || g).turnKey; return rd.neg ? !did : did; }
        case 'died': { const r = (rd.notSub ? (g.table ? g.table.games : [g]).reduce((t, h) => t + h.turnLog('died').filter(x => x.def && !x.def.changeling && !(x.def.subLc || []).includes(rd.notSub) && !(x.sub || []).map(y => String(y).toLowerCase()).includes(rd.notSub)).length, 0) : rd.notSelfName ? (g.table ? g.table.games : [g]).reduce((t, h) => t + h.turnLog('died').filter(x => !src || x.def.name !== src.def.name).length, 0) : rd.mine ? g.turnLog('died').length : diedAll(g)) >= rd.n; return rd.neg ? !r : r; }   // (tw: notSelfName, Ebondeath)               // any player's creatures (P33c: 'no creatures died')
        case 'left_any': { const T = g.table, now = T ? T.turnId() : g.turnKey, did = (T ? T.leftAny : g.leftAny) === now; return rd.neg ? !did : did; }
        case 'left_yours': if (rd.kind) return g.turnLog('left').some(x => (rd.kind === 'creature' ? x.creature : x.def.types.has(rd.kind)));   // T117: of one kind (Game#move turnLog('left'))
          return g.leftKey === g.turnKey;    // P53 revolt (Game#move)
        case 'void': { const T = g.table, now = T ? T.turnId() : g.turnKey; const did = T ? (T.leftNonland === now || T.warped === now) : (g.leftNonland === now || g.warped === now); return rd.neg ? !did : did; }   // P53c
        case 'gained': { const r = (g.lifeGainTurn || 0) >= rd.n; return rd.neg ? !r : r; }   // (P33d: "if you didn't gain life this turn")
        case 'surveilled': return g.surveilledKey === g.turnKey;   // T326 (Darkblade Agent)
        case 'scried_or_surveilled': return g.surveilledKey === g.turnKey || g.scriedKey === g.turnKey;   // tw (Proctor of Potential)
        case 'opp_gained': return g.livingOpps().some(p => p.game && (p.game.lifeGainTurn || 0) >= rd.n);   // T326 (Needlebite Trap)
        case 'opp_lost':                                      // from any source (Game#markLoss); with no table, what this seat dealt
          if (!g.table && rd.n === 1 && (g.oppLossTurn || 0) > 0) return true;
          return (g.table ? g.opps : g.livingOpps()).some(p => (p.game ? p.game.lostThisTurn() : (p.lostKey === g.turnKey ? p.lostTurn : 0)) >= rd.n);   // (house A36: one who left the game this turn too)
        case 'player_lost':                                   // any player, you included
          return g.table ? g.table.games.some(x => x.lostThisTurn() >= rd.n)   /* (house A36: a player who has left the game lost that life too) */ : (g.lostThisTurn() >= rd.n || g.opps.some(o => (o.lostKey === g.turnKey ? o.lostTurn : 0) >= rd.n));
        case 'lost_none': return g.lostThisTurn() === 0;
        case 'you_lost': return g.lostThisTurn() >= (rd.n || 1);   // T21 (Essence Channeler)
        case 'no_spell': return g.you.spellsThisTurn === 0;
        case 'ability_mana_none': { const at = ctx && (ctx.abilityText || (ctx.ability && ctx.ability.text)); if (!src || !at) return undefined; return (src.manaAddedBy || {})[at] !== (g.table ? g.table.turnId() : g.turnKey); }   // T115 (effects.js add_mana stamps it)
        case 'spells_other': return (g.you.spellsThisTurn || 0) >= rd.n + (ctx && ctx.beforeCast ? 0 : 1);       // P29: the spell this is about is one of them
        case 'cast_kind': { const CS = require('./read/trigger_cast_spell'), f = CS.readSpellWords(rd.kind); if (f.unread) return undefined;
          return (g.you.castLog || []).filter(e => e.def && CS.spellFits(g, f, { def: e.def, kicked: e.kicked }, null, null)).length >= (rd.n || 1); }
        case 'cast_names': return rd.names.every(n => (g.you.castLog || []).some(e => e.def && String(e.def.name || '').toLowerCase() === n));   // trip3 (Sift Through Sands)
        case 'token': return (g.tokensThisTurn || 0) > 0;
        // P33: bloodthirst's record of damage to each opponent this turn (Game#oppDamagedThisTurn); a creature's (o.hurtKey)
        case 'opp_dealt': {
          // (c5 Antagonism, rd.their: "one of their opponents": the player the event is about, at a table)
          const ev = ctx && ctx.evt, h = !rd.their ? g : ev && ev.controller === 'opp' ? (ev.opp && ev.opp.game) || null : g; if (!h) return null;
          const r = h.oppDamagedThisTurn(); return rd.neg ? !r : r; }
        case 'devoured': { const o = src || (ctx && ctx.obj); return !!o && (o.devoured || []).some(x => x.def && (x.def.types && x.def.types.has(rd.kind) || (x.def.subLc || []).includes(rd.kind))); }   // c5 (Hellkite Hatchling)
        case 'not_cleaved': return !(src && src.def && src.def.cleaved);   // c5 (Inspired Idea)
        case 'hurt': { const o = rd.who === 'self' ? src : itOf(g, ctx, src); if (!o) return undefined; const r = o.hurtKey === g.dmgKey(); return rd.neg ? !r : r; }
        case 'hurt_by': { const o = itOf(g, ctx, src); if (!o || !src || o === src) return undefined;   // T300: the source dealt damage to that creature this turn (Game hurtBy)
          const nm = lc(src.def.name); if (!/^(this creature|~)$/.test(rd.who) && rd.who !== nm && rd.who !== nm.split(',')[0]) return undefined;
          return o.hurtKey === g.dmgKey() && (o.hurtBy || []).some(h => h.src === src && h.entry === (src.bfEntries || 0)); }
        case 'died_yours': return g.diedKey === g.dmgKey() ? true : (g.diedThisTurn || 0) > 0;
        // T117: the opponents' own turn memory (Game#move: turnLog of the seat that controlled it)
        case 'died_opp': return !!g.table && g.livingOpps().some(p => p.game && p.game.turnLog('died').length > 0);
        case 'entered_opp': return !!g.table && g.livingOpps().some(p => p.game && p.game.turnLog('perm').filter(x => rd.kind === 'permanent' || (rd.kind === 'creature' ? !!(x.def.isCreature || x.def.types.has('creature')) : x.def.types.has(rd.kind))).filter(x => !rd.colour || (x.def.colors || []).includes(rd.colour)).length >= (rd.n || 1));   // (T326: n, Whiplash Trap; c5c34c colour, Permafrost Trap)
        case 'land_played': { const did = (g.you.landsPlayed || 0) > 0 && (!g.table || g.table.active === g); return rd.neg ? !did : did; }
        case 'drawn': return (g.you.drawnThisTurn || 0) >= rd.n;
        case 'first_tap': { const o = itOf(g, ctx, src); if (!o) return undefined; const k = g.table ? g.table.turnId() : g.turnKey; return o.tapT === k && o.tapN === 1; }   // T223
        case 'sac_n': return g.turnLog('sac').filter(x => (x.types || []).includes(rd.noun) || (x.def && (x.def.subLc || []).includes(rd.noun))).length >= rd.n;   // T223
        case 'opp_drawn': return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).some(h => (h.you.drawnThisTurn || 0) >= rd.n);   // T107
        case 'opp_spells': return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).some(h => (h.you.spellsThisTurn || 0) >= rd.n);   // T107
        // e3 (Case of the Gorgon's Kiss): creature cards (no tokens) put into any graveyard this turn
        case 'all_gy_creature_cards': return (g.table ? g.table.games : [g]).filter(Boolean).reduce((c, h) => c + h.turnLog('gyBf').concat(h.turnLog('gyNotBf')).filter(x => !x.tok && !x.token && x.def && x.def.isCreature).length, 0) >= rd.n;
        case 'opp_gy_cards': return (g.table ? g.livingOpps().map(p => p.game).filter(Boolean) : []).some(h => h.turnLog('gyBf').concat(h.turnLog('gyNotBf')).filter(x => !x.tok).length >= rd.n);   // T326 (Ravenous Trap)
        case 'you_discarded': return g.table ? g.table.discardKey === g.table.turnId() && g.table.discarders.has(g.seat) : g.discardKey === g.turnKey;
        case 'died_yours_mod': return g.turnLog('died').some(x => !!x.mod);   // T300 (Intermediate Chirography)
        case 'died_yours_non': return g.turnLog('died').some(x => !(x.def.subLc || []).includes(rd.sub) && !(x.def.keywords && x.def.keywords.has('changeling')));   // P33b (Cult Conscript): your creatures that died this turn
        case 'left_gy': return g.turnLog('leftGy').filter(x => !rd.kind || (x.def.types && x.def.types.has(rd.kind))).length >= rd.n;   // P33b (Essence Anchor): cards that left your graveyard this turn
        case 'cast_hand_none': return !(g.you.castLog || []).some(x => x.from === 'hand');   // T326 (Prairie Dog)
        case 'spells': return (g.you.spellsThisTurn || 0) >= rd.n;   // P33b (Xerex Strobe-Knight)
        case 'entered': {   // P33b: permanents that entered under your control this turn (Game#move turnLog('perm'))
          const fits = d => rd.kinds.some(w => (w === 'permanent' ? true : w === 'nonland permanent' ? !d.types.has('land') : w === 'creature' ? !!(d.isCreature || d.types.has('creature')) : d.types.has(w) || (d.subLc || []).includes(w) || (d.subLc || []).includes(w.replace(/s$/, ''))));
          return g.turnLog('perm').filter(x => fits(x.def) && !(rd.other && src && x.obj === src)).length >= rd.n;
        }
        case 'inst_sorc': return (g.you.instSorcSpellsThisTurn || 0) >= rd.n + (rd.other && !(ctx && ctx.beforeCast) ? 1 : 0);
        case 'crime': return g.crimeKey === (g.table ? g.table.turnId() : g.turnKey);   // Game: set as a spell or ability of yours targets an opponent or what they have
        case 'land_entered': return g.landEnteredKey === (g.table ? g.table.turnId() : g.turnKey);   // Game#move
        case 'opp_countered_cr': return g.oppCounteredCrKey === (g.table ? g.table.turnId() : g.turnKey);   // trip3 (Summoning Trap): Table#counter
        case 'opp_destroyed_nc': return g.oppDestroyedNcKey === (g.table ? g.table.turnId() : g.turnKey);   // trip3 (Cobra Trap): Game#destroy
        case 'entered_kind': { const hit = h => { const L = h.enteredLog; return !!L && L.key === (h.table ? h.table.turnId() : h.turnKey) && L.list.some(x => (rd.faceDown ? x.fd : x.types.includes(rd.type)) && (!rd.other || x.o !== src) && (!rd.fly || x.fly) && (!rd.subs || x.ch || rd.subs.some(s => (x.subs || []).includes(s)))); };   /* (t326 Flying Drone rd.fly: it had flying as it entered) */   // (trip3 Tunnel Tipster rd.faceDown: a face-down creature, whatever its card)
          return rd.opp ? (g.livingOpps ? g.livingOpps() : []).some(p => p.game && hit(p.game)) : hit(g); }   // (T326 Baloth Cage Trap: rd.opp, an opponent's)   // T31: Game#move enteredLog   // Game#move
        // ---- P33d (new turn memory)
        case 'descended': return g.turnLog('gyPerm').length > 0;
        case 'dmg_amt': { const o = rd.who === 'self' ? src : itOf(g, ctx, src); if (!o) return undefined; return o.dmgAmtKey === g.dmgKey() && (o.dmgAmt || 0) >= rd.n; }
        case 'excess': { const o = itOf(g, ctx, src); if (!o) return undefined; return o.excessKey === g.dmgKey(); }
        case 'crea_noncrea': { const L = (g.you.castLog || []).filter(e => e.def); return L.some(e => e.def.isCreature) && L.some(e => !e.def.isCreature); }
        case 'that_pl_land2': { const ev = (ctx && ctx.evt) || {}, p = ev.opp || ev.player || (ev.obj && ev.obj.home) || null, h = p ? (p.game || (p.you ? p : null)) : null; if (!h) return false; return h.turnLog('perm').some(x => x.def.isLand && x.obj !== ev.obj); }
        case 'self_hit_opp': { if (!src) return undefined; const d = src.dmgTo; return !!d && d.key === g.dmgKey() && [...d.to].some(p => p && p !== g && p !== g.you); }
        case 'ctr_creature': return g.ctrCreatureKey === g.dmgKey();
        case 'p11_yours': return g.p11Key === g.dmgKey();
        case 'gy_bf': { const fit = x => rd.kinds.some(w => (w === 'permanent' ? true : w === 'creature' ? x.creature : x.def.types.has(w))); return (rd.any && g.table ? g.table.games : [g]).some(h => h.turnLog('gyBf').some(fit)); }
        case 'gy_not_bf': return g.turnLog('gyNotBf').length >= rd.n;
        case 'rolled_face': { const tk = g.table ? g.table.turnId() : g.turnKey; return !!(g.diceTurn && g.diceTurn.key === tk && g.diceTurn.faces && g.diceTurn.faces.has(rd.n)); }   // c5 (Eelectrocute)
        case 'sacrificed': { const ws = g.sacTurn && g.sacTurn.key === g.turnKey ? (rd.nontoken ? g.sacTurn.nontoken : g.sacTurn.words) : null; return !!(ws && (ws.has(rd.word) || (rd.word === 'permanent' && ws.size > 0))); }
        // ---- P33g
        case 'was_blocked': case 'fought': {   // Game#dispatchBlocks (blockedKey on the attacker, blockingKey on the blocker); o.attackedKey
          const o = rd.who === 'self' ? src : itOf(g, ctx, src); if (!o) return rd.who === 'it' ? false : undefined;
          const h = o.home || g, k = h.table ? h.table.turnId() : h.turnKey;
          return rd.what === 'was_blocked' ? o.blockedKey === k : (o.attackedKey === h.turnKey || o.blockingKey === k);
        }
        case 'colour_spell': {   // the spells you cast this turn of that colour, less the spell this is about when it is one of them
          const L = (g.you.castLog || []).filter(e => e.def && (e.def.colors || []).includes(rd.colour)).length;
          const self = src && src.wasCast && (src.def.colors || []).includes(rd.colour) && (g.you.castLog || []).some(e => e.def === src.def) ? 1 : 0;
          return L - (rd.other ? self : 0) >= 1;
        }
        case 'exiled': { const T = g.table || g, k = g.table ? g.table.turnId() : g.turnKey; return (T.exiledKey === k ? T.exiledN || 0 : 0) >= rd.n; }
      }
      return undefined;
    }
    case 'your_turn': return rd.neg ? !myTurn(g) : myTurn(g);
    case 'sticker_art': return !!rd.neg;   // e3e415 (Goblin Airbrusher, read/branch.js): no sticker is placed, so none is an art sticker
    case 'stickered': return g.bf.some(o => (o.home || g) === g && o.zone === 'battlefield' && Array.isArray(o.stickers) && o.stickers.length > 0);   // e3e415 (Big Winner)
    case 'self_new_ctl': { const o = src || (ctx && ctx.src); if (!o || o.zone !== 'battlefield' || !myTurn(g)) return undefined; const r = !!o.sick; return rd.neg ? !r : r; }   // e3e415 (Erg Raiders)
    case 'evt_by_attacking': { const ev = ctx && ctx.evt; return !!ev && (ev.records || [ev]).some(r => r && r.src && r.src.attacking && (r.amount || 0) > 0); }   // c5c34c (Glyph of Life: damage dealt by an attacking creature)
    case 'your_step': return myTurn(g) && g.phase === rd.step;   // T326 (Closing Statement)
    case 'opp_excess_turn': { const holder = g.table || g, k = g.table ? g.table.turnId() : g.turnKey, ex = holder.excessSeats; return !!ex && ex.key === k && [...ex.seats].some(h => h !== g); }   // c5c34c (Rith)
    case 'cdmg_by_sub': { const k = g.table ? g.table.turnId() : g.turnKey; return (g.table ? g.table.games.flatMap(h => h.bf) : g.bf).some(x => x.cdmgTo && x.cdmgTo.key === k && x.cdmgTo.to.size > 0 && hasSub(x.home || g, x, rd.sub)); }   // c5c34c (Lost Monarch of Ifnir)
    case 'ring_bearer': return !!src && src.zone === 'battlefield' && (src.home || g).ringBearer === src;   // c5c34c (Frodo Baggins)
    case 'have_bearer': { const rb = g.ringBearer, has = !!(rb && rb.zone === 'battlefield' && (rb.home || g) === g); return rd.neg ? !has : has; }   // tw (Dúnedain Rangers)
    case 'ring_tempted': return (g.ringTempted || 0) >= rd.n && (rd.bearer !== 'self' || (!!src && g.ringBearer === src && src.zone === 'battlefield'));   // T96 (read/branch.js)
    case 'attacked_you': return (g.table ? g.table.games : [g]).some(h => h !== g && h.attackPlan && h.bf.some(o => o.attacking && ((p => !!p && p.game === g)(h.attackPlan.get(o)) || (rd.walkers && h.walkerPlan && (w => !!w && w.zone === 'battlefield' && g.bf.includes(w))(h.walkerPlan.get(o))))));   // (T211 walkers: "you and/or a planeswalker you control")
    case 'any_attacked_last': return g.livingOpps().some(p => g.attackedMeLast(p));   // trip3 (Avenge)
    case 'that_attacked_last': { const ev = ctx && ctx.evt, p0 = ev && (ev.opp || ev.player); if (!p0) return false;   // T211 (O-Kagachi)
      const p = p0.game ? p0 : (g.opps || []).find(o => o.game === p0); return !!p && p.game !== g && g.attackedMeLast(p); }
    case 'monarch': if (rd.who === 'none') return !(g.table ? g.table.games : [g]).some(h => !h.dead && h.you.monarch); return rd.who === 'opp' ? (g.opps || []).some(p => p.game && !p.dead && p.game.you.monarch) : rd.who === 'not_you' ? !g.you.monarch : !!g.you.monarch;
    case 'story': { const b = g.storyCheck ? g.storyCheck() : !!g.you.story; return rd.neg ? !b : b; }   // T10 storied: an enduring story (Game#storyCheck)
    case 'blessing': {
      // Ascend on an instant or sorcery (702.131a): the blessing comes as that spell resolves, with ten or more permanents.
      if (src && !src.def.isPermanent && require('./read/keyword').kw(src.def, 'ascend') && g.bf.filter(o => !o.phasedOut).length >= 10 && !g.you.blessing) { g.you.blessing = true; g.note(`    ${g.name} gets the city's blessing`); }
      const b = g.ascendCheck ? g.ascendCheck() : !!g.you.blessing; return rd.neg ? !b : b;
    }
    case 'party': return (partySize(g) === 4) !== !!rd.neg;
    case 'crafting': return !!(ctx && ctx.evt && ctx.evt.crafting === g);   // e2 (Market Gnome)
    case 'dungeon': if (rd.name) { const did = (g.dungeonsCompleted || []).some(n => n.toLowerCase() === rd.name); return rd.neg ? !did : did; } return (g.dungeonsDone || 0) > 0;
    case 'x': return ctx && ctx.x != null ? CMP[rd.cmp](ctx.x, rd.n) : ctx && ctx.xWhere != null ? CMP[rd.cmp](ctx.xWhere, rd.n)
      : src && ctx && ctx.evt && ctx.evt.obj === src && (src.paidX != null || !src.wasCast) ? CMP[rd.cmp](src.wasCast ? src.paidX || 0 : 0, rd.n)
      // tw r10 game 94 (Apocalypse Hydra put onto the battlefield by The First Tyrannic War: "If X is 5 or more, it enters with an
      // additional X +1/+1 counters"): a permanent with {X} in its cost that was not cast has X 0 as it enters too (107.3m)
      : src && !src.wasCast && src.def && src.def.cost && src.def.cost.x ? CMP[rd.cmp](0, rd.n) : undefined;   // (c5c34c Kinetic Ooze: its own enters trigger, the X paid to cast it, as it last was if it has left; not cast: 0, 107.3m)   // T110: an X the ability defines by its words ('where X is …', filter.js quantity ctx.xWhere)
    case 'flip': {
      if (!ctx) return undefined;
      if (!ctx.coin && rd.face) flipCoins(g, ctx, src, { noCall: true });   // T326 (Molten Sentry): heads or tails, no call
      if (!ctx.coin) flipCoins(rd.who === 'that' && ctx.evt && ctx.evt.opp && ctx.evt.opp.game ? ctx.evt.opp.game : g, ctx, src);      // (T211 who 'that': the player the event is about flips) one flip (or "flip until you lose") per resolution; Krark's Thumb makes a win 3 in 4
      return rd.win ? !ctx.coin.lost && (rd.n == null || ctx.coin.w >= rd.n) : ctx.coin.lost;
    }
    case 'disc_top_mv': {   // T326 (Cait): one of mine is at the top mana value among all the cards discarded (tied counts)
      const all = ctx && ctx.discardsAll; if (!all) return ctx && ctx.prevDid === false ? false : undefined;
      const mine = all.filter(x => x.h === g); if (!mine.length) return false;
      const top = Math.max(...all.map(x => x.o.def.mv || 0)); return mine.some(x => (x.o.def.mv || 0) === top);
    }
    case 'face_turn': { const v = g.faceDownKey === g.turnKey || g.turnedUpKey === g.turnKey; return rd.neg ? !v : v; }   // T326 (Oblivious Bookworm)
    case 'choose_ptype': {   // T326 (Creeping Renaissance): the choice itself (the "of the chosen type" after it reads src.chosenCardType)
      if (!ctx || ctx.announcing || ctx.chosenCardType) return true;
      const PT = ['artifact', 'battle', 'creature', 'enchantment', 'land', 'planeswalker'], o = src || ctx.src;
      const t = g.pilot.chooseCardType ? g.pilot.chooseCardType(g, o, PT, null, { gy: true }) : PT[2];
      ctx.chosenCardType = t; if (o) o.chosenCardType = t; g.note(`    ${o ? o.def.name : 'it'}: chooses ${t}`);
      return true;
    }
    case 'power_becomes': { const o = src || (ctx && ctx.src); return !!o && o.zone === 'battlefield' && (o.home || g).chars(o).power === rd.n; }   // T326 (Inferno of the Star Mounts)
    case 'chosen_still': {   // T326 (Disorienting Choice): the step before's targets still on the battlefield; how many is "that many"
      if (!ctx || !ctx.picked) return undefined;
      const xs = [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def && !o.kind))], n = xs.filter(o => o.zone === 'battlefield').length;
      if (!ctx.announcing) ctx.amount = n; return n > 0;
    }
    case 'd20_roll': return true;   // T326 (Danse Macabre): "Roll a d20 and add …" on its own: the table's rows roll (d20Roll)
    case 'd20_row': { if (!ctx) return undefined; if (ctx.d20 == null) d20Roll(g, ctx, ctx.abilityText || (ctx.src && ctx.src.def.text) || ''); return rd.le ? ctx.d20 <= rd.n : ctx.d20 >= rd.n; }   // T326 (Revivify)
    case 'it_spell_mv': {   // T326 (Discover the Impossible): the card the exile before it took, still in exile
      const ex = ctx ? (ctx.exiled || []).filter(x => x && x.def && x.zone === 'exile') : [];
      const o = ex.length ? ex[ex.length - 1] : null; if (!o) return ctx && ctx.exiled ? false : undefined;
      return rd.types.some(t => o.def.types.has(t)) && (o.def.mv || 0) <= rd.n;
    }
    case 'spell_mv_lt': {   // T326 (Rashmi and Ragavan)
      const ex = ctx ? (ctx.exiledBorrowed || []).concat(ctx.exiled || []).filter(x => x && x.def && x.zone === 'exile') : [];
      const o = ex.length ? ex[ex.length - 1] : ctx && ctx.last && ctx.last[0]; if (!o || !o.def) return ctx && ctx.prevDid === false ? false : undefined;
      const n = g.bf.filter(x => !x.phasedOut && (rd.kind === 'creature' ? g.isCreature(x) : rd.kind === 'land' ? !!x.def.isLand : x.def.types.has(rd.kind))).length;
      return !o.def.isLand && (o.def.mv || 0) < n;
    }
    case 'attached_way': return !!(ctx && ctx.attachedHost && ctx.attachedHost.zone === 'battlefield');   // T326 (Thorin): the attach before it attached one
    case 'ctl_all_three': {   // t326 (Done for the Day): the three subtypes the ability named ("if you control an Employee, a Performer, or a Robot")
      const m = /\bif you control an? ([a-z]+), an? ([a-z]+), or an? ([a-z]+)\b/i.exec(String((ctx && (ctx.abilityText || (ctx.src && ctx.src.def.text))) || ''));
      if (!m) return undefined;
      return [m[1], m[2], m[3]].every(s => g.bf.some(o => o.zone === 'battlefield' && !g.isForeign(o) && hasSub(g, o, s.toLowerCase())));
    }
    case 'sac_or_pay': return ctx ? true : undefined;   // T326 (Nimble Hobbit): effects.js runList asks and pays it before the effect; here only when it was paid
    case 'paid_times': return ctx && ctx.amount > 0 ? true : ctx ? false : undefined;   // T326 (Primal Adversary): effects.js pays it, the trigger runs with "that many"
    case 'volunteer': return true;   // T326 (Vexing Devil): the damage under it asks (read/damage.js volunteer)
    case 'cost_x': {   // T326 (The First Tyrannic War): the card the step before put onto the battlefield (effects.js ctx.blinked)
      const o = ctx && ((ctx.blinked && ctx.blinked[0]) || (ctx.last && ctx.last[0])); if (!o || !o.def) return ctx && ctx.prevDid === false ? false : undefined;
      return /\{x\}/i.test(String((o.def.cost && o.def.cost.raw) || ''));
    }
    case 'coins2': {   // T326 (Two-Headed Giant): the two coins flipped once per resolution, both read by each clause
      if (!ctx) return undefined;
      if (!ctx.coins2) { ctx.coins2 = [g.rng() < 0.5, g.rng() < 0.5]; g.note(`    flips two coins: ${ctx.coins2.map(h => (h ? 'heads' : 'tails')).join(', ')}`); }
      return ctx.coins2.every(h => h === rd.heads);
    }
    case 'named_way': {   // T128 (read/branch.js): a card with the chosen name among the cards the step before milled / revealed
      const list = ctx && (ctx[rd.rec] || (rd.rec === 'revealed' ? ctx.revealedHand : null)); if (!list) return undefined;
      const nm = (ctx && ctx.chosenName) || (src && src.chosenName) || null;
      return !!nm && [].concat(list).some(o => o && o.def && o.def.name === nm);
    }
    case 'milled': {      // P46: the cards the mill just before took (effects.js millOp ctx.milled)
      if (!(ctx && ctx.milled)) return undefined;
      if (rd.named) { const nm = ctx.chosenName || (src && src.chosenName); return nm ? ctx.milled.some(o => o && o.def && o.def.name === nm) : undefined; }   // T300 (Predict)
      const RDI = require('./read/discard'), fk = RDI.cardKind(rd.kind);
      return !!fk && ctx.milled.some(o => RDI.fits(o, fk));
    }
    case 'sac_was': {   // P33h: the permanent sacrificed to pay this ability's / this spell's cost (read/branch.js), as it last existed
      if (rd.typesN) {   // T326 (Baba Lysaga): card types among all the permanents the cost sacrificed, as they last existed
        const all = ctx && (ctx.sacrificedAll || (ctx.sacrificed ? [].concat(ctx.sacrificed) : null)); if (!all) return undefined;
        const T = new Set(); for (const x of all) { const v = x && x.lki && x.lki.moves === x.moves ? x.lki.types : x && x.def && x.def.types; for (const t of v || []) if (['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery', 'tribal'].includes(t)) T.add(t); }
        return T.size >= rd.typesN;
      }
      const o = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)) || (src && src.sacrificedFor) || null;
      if (!o || !o.def) return undefined;
      if (rd.suspected) { const lk = o.lki && o.lki.moves === o.moves ? o.lki : null; return o.zone === 'battlefield' ? !!o.suspected : lk ? !!lk.suspected : !!o.suspected; }   // c5 (Agency Coroner)
      if (rd.modified) { const lk = o.lki && (o.lki.moves === o.moves || o.zone !== 'battlefield') ? o.lki : null; if (!lk) return undefined;   /* (twin a9: a sacrificed commander then put into the command zone: its last snapshot on the battlefield) */ return Object.values(lk.counters || {}).some(v => v > 0) || !!lk.equipped || !!lk.ownAura; }   // T326 (Lethal Throwdown, 700.9)
      return require('./read/discard').fits(o, rd.kind);
    }
    case 'not_sac_sub': { const o = ctx && ctx.sacrificed; return !(o && o.def && ((o.def.subLc || []).includes(rd.word) || o.def.types.has(rd.word))); }   // c5c34c (Gargantuan Gorilla)
    case 'sac_super_sub': { const o = ctx && ctx.sacrificed; if (!o || !o.def) return ctx && ctx.sacrificedAll ? false : undefined; return !!(o.def.supertypes && o.def.supertypes.has(rd.sup)) && ((o.def.subLc || []).includes(rd.word) || o.def.types.has(rd.word)); }   // c5c34c (Gargantuan Gorilla)
    case 'sac_sub': { const o = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)) || (src && src.sacrificedFor) || null; if (!o || !o.def) return undefined; return (o.def.subLc || []).includes(rd.word) || o.def.types.has(rd.word); }   // c5c34c (Shilgengar)
    case 'sac_pt': {   // T5 (Witch's Oven): the creature sacrificed to pay the cost, its power / toughness as it last existed
      const o = ctx && (ctx.sacrificed || (ctx.src && ctx.src.sacrificedFor)) || (src && src.sacrificedFor) || null;
      if (!o || !o.def) return undefined;
      const v = o.zone === 'battlefield' ? (o.home || g).chars(o)[rd.stat] : rd.stat === 'power' ? o.lastPower : o.lastToughness;
      return v == null ? undefined : CMP[rd.cmp](v, rd.n);
    }
    case 'self_ctr': return src ? (rd.exact ? ((src.counters || {})[rd.kind] || 0) === rd.n : ((src.counters || {})[rd.kind] || 0) >= rd.n) : undefined;   // (e3e415 Homarid: rd.exact)   // T5 (Malcolm)
    case 'discarded': {
      const CARD_TYPES_SHARE = ds => ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'].some(t => ds.every(o => o.def.types.has(t)));
      if (!(ctx && ctx.discarded)) return undefined;
      if (rd.shareType) { const ds = ctx.discarded.filter(o => o && o.def); if (ds.length < rd.shareType) return false; return CARD_TYPES_SHARE(ds); }   // c5c34c (Rowdy Crew)
      if (rd.kind) { const o = ctx.discarded[ctx.discarded.length - 1]; return !!o && require('./read/discard').fits(o, rd.kind); }   // T326 ("the discarded card was a Zombie card")
      return ctx.discarded.some(o => !rd.type || (rd.neg ? !o.def.types.has(rd.type) : o.def.types.has(rd.type)));
    }
    case 'it_now_type': { const o = itOf(g, ctx, src); if (!o) return undefined; const h = o.home || g; return rd.type === 'creature' ? (o.zone === 'battlefield' ? h.isCreature(o) : !!o.def.isCreature) : (o.zone === 'battlefield' && h.chars(o).types && h.chars(o).types.has ? h.chars(o).types.has(rd.type) : o.def.types.has(rd.type)); }   // mix15 (Teyo; read/branch.js)
    case 'card_type': {
      // the card just handled; with cards revealed, the one revealed (the reveal is what "it" is)
      const has0 = o => (rd.sup ? !!(o.def.supertypes && o.def.supertypes.has(rd.sup)) : rd.sub ? (o.def.subLc || []).includes(rd.sub) || [...(o.def.subtypes || [])].some(x => String(x).toLowerCase() === rd.sub) : rd.types ? rd.types.some(t => o.def.types.has(t)) : rd.type === 'permanent' ? o.def.isPermanent : o.def.types.has(rd.type));
      const has = o => has0(o) && (!rd.mv || (rd.mv.cmp === 'le' ? (o.def.mv || 0) <= rd.mv.n : (o.def.mv || 0) >= rd.mv.n));   // T326 (Kellan: "with mana value 3 or less")
      // e2 (Grenzo): "with power less than or equal to <this creature>'s power": the card's printed power (a card in a graveyard or a
      // library) against this creature's now; with this creature gone, its last known power (608.2h)
      const selfPow = () => src ? (src.zone === 'battlefield' ? (src.home || g).chars(src).power : src.lastPower) : null;
      const hasP = rd.powLeSelf ? (o => { const p = Number(o.def.basePower), sp = selfPow(); return has(o) && Number.isFinite(p) && sp != null && p <= sp; }) : has;
      // (T74: ctx.cardIt, the card a one-card move named for the rest of its ability: a token made in between is not "it")
      if (ctx && ctx.cardIt === false) return false;   // (that move found no card: there is no "it")
      // twin ("If that card is snow / legendary"): only a card a step of this ability handled, never the source itself
      if (rd.sup) { const c = (ctx && ctx.cardIt) || (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.revealed && ctx.revealed.length === 1 && ctx.revealed[0]) || null; return c && c.def ? has0(c) : false; }
      const it = (ctx && ctx.cardIt) || (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.obj) || evo || src;
      if (it && !(ctx && ctx.revealed && ctx.revealed.length)) return rd.neg ? !hasP(it) : hasP(it);
      const last = (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.revealed && ctx.revealed.length === 1 && ctx.revealed[0]) || null;
      return last ? (rd.neg ? !hasP(last) : hasP(last)) : undefined;
    }
    case 'pt': {
      if (rd.parity) { if (!src || src.zone !== 'battlefield') return undefined; const v = (src.home || g).chars(src)[rd.stat]; return (Math.abs(v) % 2 === 0) === (rd.parity === 'even'); }   // T326: "as long as Kianne's power is even / odd"
      if (rd.who === 'attached') { const o = src && src.zone === 'battlefield' ? src.attachedTo : null; if (!o || o.zone !== 'battlefield') return false; return CMP[rd.cmp]((o.home || g).chars(o)[rd.stat], rd.n); }   // t326 (Arachnus Web)
      if (rd.who === 'it' && rd.was) { const o = itOf(g, ctx, src); if (!o) return undefined; const v = o.zone === 'battlefield' ? (o.home || g).chars(o)[rd.stat] : rd.stat === 'power' ? o.lastPower : o.lastToughness; return v == null ? undefined : CMP[rd.cmp](v, rd.n); }   // P33c: as it last existed (608.2h)
      if (rd.who === 'it') { const o = itOf(g, ctx, src); return o ? CMP[rd.cmp](g.chars(o)[rd.stat], rd.n) : undefined; }   // P33: "if its power is 2" (Savage Swipe: the target)
      // "its" on a creature is its own; on a non-creature (Tribute to the World Tree) it is the creature the trigger is about
      const other = ctx && (ctx.obj || (ctx.evt && ctx.evt.obj));
      if (rd.stat === 'power' && src && (rd.who === 'this' || (rd.who === 'its' && !(!src.def.isCreature && other && other !== src)))) return CMP[rd.cmp]((src.home || g).chars(src).power, rd.n);
      // T300 (Eagle of Deliverance: "put a counter on another target creature you control. Draw a card if that creature's power is 2
      // or less"): "that creature" after a step that acted on or targeted one is that object (itOf), not the trigger's own creature
      const stepObj = rd.who === 'that' && ctx && ((ctx.last && ctx.last[0] && ctx.last[0].def) || (ctx.picked && [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))].length === 1)) ? itOf(g, ctx, src) : null;
      const about = stepObj || other || src; if (!about) return undefined;
      return CMP[rd.cmp]((about.home || g).chars(about)[rd.stat], rd.n);
    }
    // ---- P33c: the trigger's player, every player, the battlefield, this creature against that one
    case 'ctr_removed_way': { const n = ctx && ctx.removedCounters; if (n == null) return undefined; return rd.none ? n === 0 : n > 0; }   // T300 (read/branch.js)
    case 'excess_way': {   // T5 (Bottle-Cap Blast): excess damage the step before dealt; "that many" reads it (ctx.amount)
      const x = (ctx && (rd.would ? ctx.excessWould : rd.cr ? ctx.excessCr : ctx.excessDealt)) || 0;   // (T128 rd.cr: "to a creature / that creature")
      if (x > 0 && ctx) ctx.amount = x;
      return x > 0;
    }
    case 'shown_kept': {   // trip3 (Break Out): the card read/reveal.js 'pick_show' showed is still in the library (not put onto the battlefield)
      const o = ctx && ctx.revealPick;
      return !!(o && o.zone === 'library');
    }
    case 'dice_turn': {   // trip3 (The Space Family Goblinson): this player's dice this turn (effects.js rollDiceN g.diceTurn)
      const h = (ctx && ctx.src && ctx.src.home) || g, tk = h.table ? h.table.turnId() : h.turnKey;
      return ((h.diceTurn && h.diceTurn.key === tk) ? h.diceTurn.n : 0) >= rd.n;
    }
    case 'pl_unless': {   // "unless they …": the player the trigger is about (an opponent's step, or yours on your own turn)
      const ev = (ctx && ctx.evt) || {}, p = ev.opp || ev.player, h = p ? (p.game || (p.you ? p : null)) : (myTurn(g) ? g : null);
      if (!h) return undefined;
      const r = rd.cmdr ? h.bf.some(o => o.isCommander) : rd.hand ? rd.hand.includes(h.you.hand.length) : rd.basics != null ? h.bf.filter(o => o.zone === 'battlefield' && !o.phasedOut && o.def.isLand && !!(o.def.supertypes && o.def.supertypes.has('basic'))).length >= rd.basics : undefined;
      return r === undefined ? undefined : rd.neg ? !r : r;
    }
    case 'aim_entered': {   // T326 (Malamet Battle Glyph): its target you control entered this turn
      let o = null; if (ctx && ctx.picked) for (const xs of ctx.picked.values()) for (const x of xs || []) if (x && x.def && x.zone === 'battlefield' && (x.home || g) === g && g.isCreature(x)) { o = x; break; }
      if (!o) return false;
      return o.enteredTid === (g.table ? g.table.turnId() : g.turnKey);
    }
    case 'life_diff': {   // e3e415 (Psychic Transfer): the target player's life within n of yours
      const vals = ctx && ctx.tpPick ? [...ctx.tpPick.values()].filter(Boolean) : [];
      const p = (ctx && (ctx.tpNow || ctx.tpLast)) || vals[vals.length - 1]; if (!p) return undefined;
      const h = p.self ? g : p.opp && p.opp.game; if (!h || h.eliminated) return false;
      return Math.abs(g.you.life - h.you.life) <= rd.n;
    }
    case 'aim_least_power': {   // e3e415 (Wretched Banquet): its target creature's power is the least (or tied) on the battlefield
      let o = null; if (ctx && ctx.picked) for (const xs of ctx.picked.values()) for (const x of [].concat(xs || [])) if (!o && x && x.def && x.zone === 'battlefield' && (x.home || g).isCreature(x)) o = x;
      if (!o) return false;
      const all = (g.table ? g.table.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf).filter(x => x.zone === 'battlefield' && !x.phasedOut && (x.home || g).isCreature(x));
      const pw = x => (x.home || g).chars(x).power;
      return all.every(x => pw(o) <= pw(x));
    }
    case 'attacked_now': {   // e3e415 (Kongming's Contraptions): a creature attacks you (or a planeswalker of yours) in this combat
      const T = g.table; if (!T) return false;
      return T.games.some(h => h !== g && !h.eliminated && h.combat && (h.combat.attackers || []).some(o => o.attacking && h.attackPlan && h.attackPlan.get(o) && h.attackPlan.get(o).game === g));
    }
    case 'aim_same_name': {   // e3e415 (Winnow): another permanent on the battlefield shares its target's name
      let o = null; if (ctx && ctx.picked) for (const xs of ctx.picked.values()) for (const x of [].concat(xs || [])) if (!o && x && x.def && x.zone === 'battlefield') o = x;
      if (!o || o.faceDown) return false;
      return (g.table ? g.table.games.filter(h => !h.eliminated).flatMap(h => h.bf) : g.bf).some(x => x !== o && x.zone === 'battlefield' && !x.phasedOut && !x.faceDown && x.def.name === o.def.name);
    }
    case 'choose_opp': {   // e3e415 (Keeper of the Flame): the opponent chosen at announce still qualifies (608.2b)
      const p = ctx && ctx.chooseOpp; if (!p || !p.opp) return false;
      return g.oppsMore(rd.stat).includes(p.opp);
    }
    case 'that_pl': {
      if (rd.isYou) { const t = ctx && ctx.tpLast; return t ? !!t.self : undefined; }   // T326: "if that player is you": the player it targeted
      const ev = (ctx && ctx.evt) || {};
      // (T128: on a spell or ability no event names a player: "that player" is the player it targets, effects.js ctx.tpLast)
      const tp = rd.who === 'that' && ctx && (ctx.tpLast || (ctx.tpPick && [...ctx.tpPick.values()].filter(Boolean).pop())) ? ((x => (x.self ? g : x.opp))(ctx.tpLast || [...ctx.tpPick.values()].filter(Boolean).pop())) : null;
      if (rd.who === 'ctl') {   // T326 (Isildur's Fateful Strike): the controller of what the step before acted on (as it last existed)
        let o = ctx && ctx.removed && ctx.removed.def ? ctx.removed : null; if (!o && ctx && ctx.picked) for (const xs of ctx.picked.values()) if (xs && xs[0] && xs[0].def) { o = xs[0]; break; }
        const h = o ? (o.zone === 'battlefield' ? o.home || g : (o.lki && o.lki.moves === o.moves && o.lki.g) || o.home || null) : null;
        if (!h) return false;
        return CMP[rd.cmp](rd.stat === 'hand' ? h.you.hand.length : h.you.life, rd.n);
      }
      const p = rd.who === 'defending' ? ((src && g.attackPlan && g.attackPlan.get(src)) || ev.opp || ev.defender) : (ev.opp || ev.player || tp);
      // e3 (Kjeldoran Guard: "Activate only during combat and only if defending player controls no snow lands"): a source that is
      // not itself attacking: the player its controller's (or the active player's) attackers attack (defendingGame)
      const dg0 = !p && rd.who === 'defending' ? defendingGame(g, src, ev.obj) : null;
      // twin-a4 (Scrapdiver Serpent: "can't be blocked as long as defending player controls an artifact"): a creature's static about
      // the player it attacks: while it is not attacking there is no such player (506.2), so the state is false, not unknown,
      // even as its controller's other creatures attack several players
      if (dg0 === 'many' && rd.asLong && src && !src.attacking) return false;
      if (dg0 === 'many') return undefined;
      const h = dg0 ? dg0 : p ? (p.game || (p.you ? p : null)) : (rd.spells0 && myTurn(g) ? g : null);   // (P33d Impatience: "each player's end step" on your own turn is about you)
      if (!h) return false;                                  // no player the trigger is about: nothing to be true of
      if (rd.is === 'monarch') return !!h.you.monarch;
      // e3 (Turf War): a land of that player's with that kind of counter
      if (rd.landCtr) return h.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && o.def.isLand && ((o.counters || {})[rd.landCtr] || 0) > 0);
      if (rd.spells0) return ((rd.creature ? h.you.creatureSpellsThisTurn : h.you.spellsThisTurn) || 0) === 0;   // (c5: Predatory Advantage, creature spells)   // P33d (Impatience)
      if (rd.lostLt != null) return h.lostThisTurn() < rd.lostLt;
      if (rd.lostAny) return h.lostThisTurn() > 0;   // T326 (Thought-Stalker Warlock)   // T191: "if that player lost less than 8 life this turn" (Lolth's emblem)
      if (rd.is === 'poisoned') return (h.you.poison || p.poison || 0) > 0;
      if (rd.clause) { const r = controlClause(h, rd.clause, null); return r == null ? undefined : r; }   // T46
      if (rd.has) { const r = h.bf.some(o => o.def.types.has(rd.has) || hasSub(h, o, rd.has)); return rd.neg ? !r : r; }
      const stat = x => rd.stat === 'hand' ? x.you.hand.length : rd.stat === 'life' ? x.you.life : rd.stat === 'lands' ? x.bf.filter(o => o.def.isLand).length : x.bf.filter(o => x.isCreature(o)).length;
      if (rd.more === 'you') return stat(h) > stat(g);
      if (rd.more === 'each') return (h.table ? h.table.games : [h]).filter(x => x !== h && !x.dead).every(x => stat(h) > stat(x));
      return CMP[rd.cmp](stat(h), rd.n);
    }
    case 'last_chosen': {   // T5 (Gathering Stone): the card just looked at or revealed is of the chosen creature type (changeling: any)
      const o = (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.revealed && ctx.revealed[0]) || null, t = src && src.chosenType;
      if (!o && t && g.you && g.you.library && !g.you.library.length) return false;   // house (Herald's Horn over an empty library): no card was looked at, so none is of the type
      if (!o || !o.def || !t) return undefined;
      if (rd.creature && !(o.def.types && o.def.types.has('creature'))) return false;   // T152 (Herald's Horn): "a creature card of the chosen type"
      return (o.def.subLc || []).includes(t) || !!(o.def.keywords && o.def.keywords.has('changeling'));
    }
    case 'you_defending': {   // T5 (Kazuul): an attack trigger's attacking creature attacks you (or a planeswalker / battle of yours)
      const ev = (ctx && ctx.evt) || {}, o = ev.obj; if (!o || ev.controller !== 'opp') return false;   // your own attack: you are not defending
      const ag = (ev.opp && ev.opp.game) || o.home, p = ag && ag.attackPlan && ag.attackPlan.get(o), D = ev.victim || (p && p.game) || (o.defending && o.defending.game) || null;   // (house lock: an event with no plan, the attacker's own defending record)
      return D ? D === g : (o.attacking ? undefined : false);   // (a creature not attacking has no defending player)
    }
    case 'that_opp_hand': {   // T5 (Fevered Visions): the trigger's player is an opponent of yours (each player's end step) with N+ cards in hand
      const ev = (ctx && ctx.evt) || {}, p = ev.opp || ev.player, h = p ? (p.game || (p.you ? p : null)) : null;
      if (!h || h === g) return false;   // your own end step: you are not your opponent
      return h.you.hand.length >= rd.n;
    }
    case 'all_life': return (g.table ? g.table.games : [g]).filter(h => !h.dead).every(h => h.you.life <= rd.n);
    case 'bf_count': { const ev = rd.otherEvt ? ctx && ctx.evt && ctx.evt.obj : null; const n = (g.table ? g.table.games : [g]).filter(h => !h.dead).reduce((k, h) => k + h.bf.filter(o => !(ev && o === ev) && (!rd.tok || o.isToken) && (rd.sub ? hasSub(h, o, rd.sub) : rd.what === 'creature' ? h.isCreature(o) : rd.what === 'permanent' ? true : rd.what === 'nonland' ? !o.def.types.has('land') : o.def.types.has(rd.what))).length, 0); return CMP[rd.cmp](n, rd.n); }
    case 'opp_multi': return g.livingOpps().some(p => p.game && p.game.bf.some(o => (o.def.colors || []).length > 1));   // c5c34c (Ghostfire Slice)
    case 'opp_none': return g.livingOpps().every(p => !p.game || !p.game.bf.some(o => rd.what === 'creature' ? p.game.isCreature(o) : o.def.types.has(rd.what)));
    case 'opps_count': return g.livingOpps().reduce((k, p) => k + (p.game ? p.game.bf.filter(o => rd.what === 'creature' ? p.game.isCreature(o) : rd.what === 'permanent' || o.def.types.has(rd.what)).length : 0), 0) >= rd.n;   // T312
    case 'opp_hand0': return g.livingOpps().some(p => p.game && p.game.you.hand.length === 0);
    case 'library': return g.you.library.length >= rd.n;
    case 'on_bf': return !!src && src.zone === 'battlefield';
    case 'pt_vs': { const o = itOf(g, ctx, src); if (!o || !src) return undefined; if (o === src) return false; const a = o.zone === 'battlefield' ? (o.home || g).chars(o) : { power: o.lastPower, toughness: o.lastToughness }, b = (src.home || g).chars(src); return rd.stats.some(s => a[s] > b[s]); }
    case 'pt_self': { const o = itOf(g, ctx, src); if (!o || !src) return undefined; if (o === src) return false; const a = o.zone === 'battlefield' ? (o.home || g).chars(o).power : o.lastPower, b = (src.home || g).chars(src).power; return a == null ? undefined : CMP[rd.cmp](a, b); }   // T140 (read/branch.js)
    case 'pt_is': { const o = itOf(g, ctx, src); if (!o) return undefined; const c = (o.home || g).chars(o); return c.power === rd.p && c.toughness === rd.t; }
    // ---- P33 (the P7 tail)
    case 'mv': {
      // (T40: the source's own event is not "that spell": Breaching Dragonstorm's enters trigger means the card its exile found)
      const o = rd.who === 'spell' ? ((evo && evo !== src ? evo : null) || itOf(g, ctx, src)) : rd.who === 'exiled' ? exiledOf(ctx) : itOf(g, ctx, src); if (!o) return rd.who === 'exiled' && ctx && (ctx.exiled || ctx.exiledWay) ? false : undefined;
      const v = o.def.mv || 0; return rd.parity ? (v % 2 === 1) === (rd.parity === 'odd') : CMP[rd.cmp](v, rd.n);
    }
    case 'is': {
      let o = rd.who === 'self' ? src : rd.who === 'host' ? src && src.attachedTo : rd.who === 'exiled' ? exiledOf(ctx) : itOf(g, ctx, src);
      // T165: "that land is …": the candidate of that type (the event's land when the ability targeted a nonland card)
      if (rd.of && o && o.def && !o.def.types.has(rd.of)) { const alt = [ctx && ctx.evt && ctx.evt.obj, ctx && ctx.obj].find(x => x && x.def && x.def.types.has(rd.of)); if (alt) o = alt; }
      if (!o) return rd.who === 'host' || (rd.who === 'exiled' && ctx && (ctx.exiled || ctx.exiledWay || (ctx.src && ctx.src.def && /(?:^|\n)\{[^:\n]*, exile the top card of your library: if the exiled card is /i.test(ctx.src.def.text || '')))) ? false : undefined;   // (e3e415 Storm Elemental: its cost's card, none exiled yet)
      if (rd.notSelf && o === src) return false;   // T326 (Wakandan Royal Guard): "another"
      // T22: a permanent that has just left the battlefield is read as it last existed there (608.2h: Infernal Vessel's "if it
      // wasn't a Demon", a Demon by a resolved effect)
      const lk = o.zone !== 'battlefield' && o.lki && o.lki.moves === o.moves ? o.lki : null;
      const r = rd.alts.some(a => a.every(w => lk ? lkiWord(lk, w) : isWord(g, o, w))); return rd.neg ? !r : r;
    }
    case 'versus': {
      const opps = g.livingOpps().map(p => p.game).filter(Boolean); if (!opps.length) return undefined;
      const v = h => (rd.stat === 'hand' ? h.you.hand.length : rd.stat === 'life' ? h.you.life : h.bf.filter(o => (rd.stat === 'lands' ? o.def.isLand : h.isCreature(o))).length);
      const me = v(g);
      if (rd.who === 'opp') return opps.some(h => v(h) >= me + rd.by);
      if (rd.each) return opps.every(h => me > v(h));
      return opps.some(h => (rd.less ? me < v(h) : me > v(h)));
    }
    case 'counters': {
      const o = rd.who === 'self' ? src : itOf(g, ctx, src); if (!o) return undefined;
      // (e3, All Hallow's Eve: a card's own trigger from exile, evt.exileTick, counts the counters it has there)
      const cs = (o.zone !== 'battlefield' && o.lastCounters && !(o.zone === 'exile' && ctx && ctx.evt && ctx.evt.exileTick)) ? o.lastCounters : (o.counters || {});   // left the battlefield: as it last existed (608.2h)
      const n = rd.kind ? (cs[rd.kind] || 0) : Object.values(cs).reduce((k, v) => k + (v > 0 ? v : 0), 0);
      return rd.parity ? (n % 2 === 0) === (rd.parity === 'even') : CMP[rd.cmp](n, rd.n);
    }
    // ---- P33b
    case 'first_spell_game': return !(g.you.spellsThisGame > 0);   // T225: no spell of yours cast yet this game (asked before this one is cast)
    case 'opp_searched': { const now = g.table ? g.table.turnId() : g.turnKey; return g.livingOpps().some(p => p.game && p.game.searchedTurn === now); }   // T214
    case 'opp_control': { const opps = g.livingOpps().map(p => p.game).filter(Boolean); if (!opps.length) return !!rd.neg; const rs = opps.map(h => controlClause(h, rd.clause, null)); const r = rs.some(r => r === true) ? true : rs.some(r => r == null) ? undefined : false; return r == null ? r : rd.neg ? !r : r; }
    case 'hand_most': { const opps = g.livingOpps().map(p => p.game).filter(Boolean); return opps.every(h => g.you.hand.length > h.you.hand.length); }
    case 'pt_named': case 'state_named': {
      // the source by its own name (the whole name, or the part before the comma)
      const nm = lc(src && src.def && src.def.name); if (!src || !(nm === rd.name || nm.split(',')[0] === rd.name || nm.split(' // ')[0] === rd.name)) return undefined;
      if (rd.k === 'pt_named') return src.zone === 'battlefield' ? CMP[rd.cmp]((src.home || g).chars(src)[rd.stat], rd.n) : false;
      return evalRd(g, { k: 'state', who: 'self', what: rd.what }, ctx, src);
    }
    case 'self_named_cr': {   // trip3 (Hydro-Man): the source, named, is a creature now
      const nm = lc(src && src.def && src.def.name);
      if (!src || !(nm === rd.name || nm.split(',')[0] === rd.name || nm.split(' ')[0] === rd.name)) return undefined;
      return src.zone === 'battlefield' && (src.home || g).isCreature(src);
    }
    case 'started_untapped': {   // "if Rasputin started the turn untapped": untapped when its controller's turn began (Game#_turnSteps)
      const nm = lc(src && src.def && src.def.name);
      if (!src || !(rd.name === '~' || nm === rd.name || nm.split(',')[0] === rd.name || nm.split(' ')[0] === rd.name)) return undefined;
      const h = src.home || g; return src.zone === 'battlefield' && src.untappedAtTurn != null && src.untappedAtTurn === (h.turnSeq || 0);
    }
    case 'self_suspended': return !!src && (src.home || g).suspendedNow(src);
    case 'own_exile': return g.you.exile.length > 0;
    case 'mv_q': { const o = itOf(g, ctx, src); if (!o || !o.def || o === src) return undefined; const k = quantity(g, { kind: 'variable', formula: rd.formula }, ctx, null); if (k == null) return undefined; return CMP[rd.cmp](o.def.mv || 0, k); }   // T242 (Solstice Revelations, Bre of Clan Stoutarm)
    // (T326 Auratouched Mage: 'this creature' is the source itself)
    case 'self_zone': { const nm = lc(src && src.def && src.def.name); if (!src || !(nm === rd.name || nm.split(',')[0] === rd.name || /^this [a-z]+$/.test(rd.name))) return undefined; return rd.zones.includes(src.zone) && (rd.zones.includes('battlefield') && src.zone === 'battlefield' ? (src.home || g) === g : true); }
    case 'stickered': return false;   // c5c34c (Croakid Amphibonaut): no sticker is ever put (read/attach.js sticker)
    case 'any_none': return (g.table ? g.table.games.filter(h => !h.over && !h.dead && !h.eliminated) : [g]).some(h => !h.bf.some(o => !o.phasedOut && (rd.what === 'creature' ? h.isCreature(o) : o.def.types.has(rd.what))));   // T117 (Sothera)
    case 'gy_kw': return g.you.graveyard.some(o => o.def.isCreature && o.def.keywords && o.def.keywords.has(rd.kw));   // T117 (Bleeding Effect): the card's own printed keyword
    case 'any_hand_empty': { const hs = g.table ? g.table.games.filter(h => !h.over && !h.dead) : [g]; return rd.every ? hs.every(h => h.you.hand.length === 0) : hs.some(h => h.you.hand.length === 0); }
    case 'any_gy': { const r = (g.table ? g.table.games : [g]).some(h => h.you.graveyard.length >= rd.n); return rd.neg ? !r : r; }   // T167: any player's graveyard (T326: or unless)
    case 'exile_count': return (g.table ? g.table.games : [g]).reduce((k, h) => k + h.you.exile.length, 0) >= rd.n;
    case 'x_library': {   // Thassa's Oracle (devotion as X)
      if (ctx && ctx.x != null) return ctx.x >= g.you.library.length;
      // T100: a trigger has no X paid: the ability's own "where X is …" counted now (Thassa's Oracle: your devotion to blue)
      const w = ctx && /\bwhere x is ([^.]+?)(?:\.|$)/i.exec(String(ctx.abilityText || ''));
      const x = w && !/\bx\b/i.test(w[1]) ? quantity(g, { kind: 'variable', formula: w[1].trim() }, ctx, null) : null;
      return x != null ? x >= g.you.library.length : undefined;
    }
    case 'same_name': { const m = new Map(); for (const o of g.bf) if (o.def.types.has(rd.type)) m.set(o.def.name, (m.get(o.def.name) || 0) + 1); return [...m.values()].some(v => v >= rd.n); }
    case 'life_half': return g.you.life <= Math.floor(STARTING_LIFE / 2);   // 40 in Commander: 20 or less
    case 'it_attacked': {   // c5 (Aggression): "if it didn't attack this turn"
      const o = src && src.def && src.def.isAura && src.attachedTo ? src.attachedTo : itOf(g, ctx, src); if (!o) return undefined;
      const h = o.home || g, r = o.attackedKey != null && o.attackedKey === h.turnKey; return rd.neg ? !r : r;
    }
    case 'named_ctl': return g.bf.some(o => !o.phasedOut && rd.names.some(n => String(o.def.name || '').toLowerCase() === n || String(o.def.frontName || '').toLowerCase() === n));   // c5 (Liu Bei, Lord of Shu)
    case 'it_alone': {   // c5 (Skulking Killer): "if that opponent controls no other creatures": the target's controller, other than it
      const o = itOf(g, ctx, src); if (!o || o.zone !== 'battlefield') return o ? false : undefined;
      const h = o.home || g; return !h.bf.some(x => x !== o && !x.phasedOut && h.isCreature(x));
    }
    case 'ctl': {
      const o = itOf(g, ctx, src); if (!o) return undefined;
      if (!rd.was && o.zone !== 'battlefield') return false;
      const h = o.home || null;                                   // (the controller it had on the battlefield, kept as it left)
      return rd.who === 'you' ? h === g : !!h && h !== g;
    }
    case 'main_phase': { const r = myTurn(g) && /^main/.test(g.phase || ''); return rd.neg ? !r : r; }
    case 'combat_phase': { const a = g.table ? g.table.active : g; return !!a && /combat|attack|block|damage/.test(a.phase || ''); }
    case 'initiative': { if (!g.table) return !!g.initiative; const I = g.table.initiative; if (I === g) return true; if (!rd.orAttacked || !I) return false; const c = g.combat; return !!c && (c.attackers || []).some(o => o.defending && o.defending.game === I); }   // (Undercellar Sweep: or a player you're attacking)
    case 'land_types': {
      let h = g;
      if (rd.who === 'that') { const ev = (ctx && ctx.evt) || {}, p = ev.opp || ev.player; h = p ? (p.game || (p.you ? p : null)) : (myTurn(g) ? g : null); if (!h) return false; }   // e3e415 (Mask of Intolerance)
      return ['plains', 'island', 'swamp', 'mountain', 'forest'].filter(t => h.bf.some(o => o.def.isLand && (rd.who !== 'that' || (o.home || h) === h) && hasSub(h, o, t))).length >= rd.n;
    }
    case 'total': return g.bf.filter(o => g.isCreature(o)).reduce((k, o) => k + Math.max(0, g.chars(o)[rd.stat]), 0) >= rd.n;
    case 'opp_step': { const a = g.table ? g.table.active : null; return !!a && a !== g && a.phase === rd.step; }   // T211 (Final-Word Phantom)
    case 'saddled': { const o = src || (ctx && ctx.src); if (!o || o.zone !== 'battlefield') return rd.neg; const r = (o.home || g).isSaddled(o); return rd.neg ? !r : r; }   // T211 (Caustic Bronco)
    case 'pow_vs_self': { const s = src || (ctx && ctx.src), it = ctx && ctx.evt && ctx.evt.obj;   // T211 (Yorvo, Shelinda)
      if (!s || !String(s.def.name).toLowerCase().startsWith(rd.name)) return undefined;
      if (!it || it.zone !== 'battlefield' || s.zone !== 'battlefield') return false;
      const a = (it.home || g).chars(it).power, b = (s.home || g).chars(s).power; return rd.cmp === '>' ? a > b : a < b; }
    case 'def_pcounter': { const o = src && (src.attachedTo || src); if (!o || o.zone !== 'battlefield' || !o.attacking || !o.defending || !o.defending.game) return false; return playerCounters(o.defending.game, rd.kind) > 0; }   // c5c34c (Nightkin Ambusher)
    case 'revealed_name_gy': { const o = ((ctx && ctx.revealed) || []).find(x => x && x.def); if (!o) return false; const h = (src && src.home) || g; return h.you.graveyard.some(c => c !== o && c.def && c.def.name === o.def.name); }   // c5c34c (Candles of Leng: read/branch.js)
    case 'host_sub_you': { const o = (ctx && ctx.obj) || (src && src.attachedTo); if (!o || o.zone !== 'battlefield' || !src) return false; return (o.home || g) === (src.home || g) && hasSub(o.home || g, o, rd.sub); }   // c5c34c (Burden of Proof, read/branch.js)
    case 'atk_alone': { const o = src && (src.attachedTo || src); if (!o || o.zone !== 'battlefield') return false; const h = o.home || g, c = h.combat; return !!c && !!o.attacking && (c.declared || c.attackers).length === 1 && (c.declared || c.attackers)[0] === o; }   // c5c34c (Gutter Skulker: read/branch.js)
    case 'act_timing': return true;   // T211: words another reading enforces (activation timing: Game#activatable; crew bonus: Game#crewPower)
    case 'opp_poison': { const r = g.livingOpps().some(p => (p.poison || 0) >= rd.n); return rd.neg ? !r : r; }   // P53b corrupted
    case 'tp_counters_lt': { const p = g.targetOpp(); return p ? playerCounters(p, rd.kind) < rd.n : undefined; }   // T180 (Vraska, Betrayal's Sting)
    case 'poison': { const it = ctx && ctx.picked && [...ctx.picked.values()].flat().find(x => x && x.kind === 'spell' && x.g && x.obj);   // T27: "its controller" of a targeted spell (Bring the Ending): the stack item's player
      const o = itOf(g, ctx, src), h = it ? it.g : (o && o.home) || null; if (!h) return undefined; return (h.you.poison || 0) >= rd.n; }
    case 'has_kw': { const o = rd.who === 'self' ? src : itOf(g, ctx, src); if (!o) return undefined; const r = o.zone === 'battlefield' ? (o.home || g).hasKw(o, rd.kw) : !!(o.def.keywords && o.def.keywords.has(rd.kw)); return rd.neg ? !r : r; }
    case 'state': {
      if (rd.neg && rd.what !== 'suspected') { const r = evalRd(g, Object.assign({}, rd, { neg: false }), ctx, src); return r == null ? r : !r; }   // T23 ("unless it's attacking or blocking")
      const o = rd.who === 'self' ? src : rd.who === 'host' ? src && src.attachedTo : itOf(g, ctx, src); if (!o) return rd.who === 'host' ? false : undefined;
      if (o.zone !== 'battlefield') return false;
      const h = o.home || g, all = h.table ? h.table.games : [h];
      switch (rd.what) {
        case 'tapped': return !!o.tapped;
        case 'attacking': return !!o.attacking;
        case 'has_blockers': return !!o.attacking && h.blockersOf(o).length > 0;   // e3e415 (Grizzled Wolverine)
        case 'blockers_n': return !!o.attacking && h.blockersOf(o).length >= rd.n;   // e3e415 (Rampaging Cyclops)
        case 'blocking': return !!o.blocking;
        case 'suspected': return rd.neg ? !o.suspected : !!o.suspected;
        case 'untapped': return !o.tapped;
        case 'in_combat': return !!(o.attacking || o.blocking);   // P33b: "attacking or blocking"
        case 'blocked': return !!o.attacking && !!h.combat && !!h.combat.blocked && h.combat.blocked.has(o);
        case 'equipped': return all.some(x => x.bf.some(e => e.attachedTo === o && e.def.isEquipment));
        case 'enchanted': return all.some(x => x.bf.some(e => e.attachedTo === o && e.def.isAura));
        case 'ench_or_equip': return all.some(x => x.bf.some(e => e.attachedTo === o && (e.def.isAura || e.def.isEquipment)));   // T326 (Warchanter Skald)
      }
      return undefined;
    }
  }
  return undefined;
}
/** P33: the object a condition's "it" / "that creature" / "that spell" is about: what the effect before it handled, the one
 *  object this ability targeted, the trigger's event object, the object a static covers; last the source itself. */
/** T83: "the exiled card": the card this ability exiled (ctx.exiled, its last), else the object it is about. */
function exiledOf(ctx) { const x = ctx && ((ctx.exiled && ctx.exiled.length && ctx.exiled) || ctx.exiledWay); if (x && x.length) return x[x.length - 1]; if (ctx && ctx.last && ctx.last[0] && ctx.last[0].zone === 'exile') return ctx.last[0];
  // e3e415 (Storm Elemental): the card the ability's cost exiled from the top of the library (Game#pay ex0.exileTop: src.costExiled)
  const ce = ctx && ctx.src && ctx.src.costExiled; return ce && ce.length && ce[ce.length - 1].zone === 'exile' ? ce[ce.length - 1] : null; }
/** T344: the controller (a seat) of an object or of a stack item ({ g, obj | src }). */
function ctlOf(g, o) { return o && o.g && (o.obj || o.src) && !o.def ? o.g : (o && o.home) || g; }
/** T344: the one object or stack item (a target spell or ability) the effect is about. */
function itStack(g, ctx, src) {
  if (ctx && ctx.picked) { const os = [...new Set([...ctx.picked.values()].flat().filter(o => o && (o.def || (o.g && (o.obj || o.src)))))]; if (os.length === 1) return os[0]; }
  const o = itOf(g, ctx, src); return o === src ? null : o;
}
/** T326: the permanents you control other than `src` that the cast spell (the trigger's event object) targets, as it was
 *  announced (Orvar, the All-Form: "if it targets one or more other permanents you control … a copy of one of those permanents"). */
function spellOwnTargets(g, ctx, src) {
  const sp = ctx && ctx.evt && ctx.evt.obj; if (!sp) return [];
  const it = (g.casting && g.casting.obj === sp && g.casting) || (g.table ? g.table.stack : []).find(x => x.obj === sp);
  if (!it) return [];
  return [...new Set(stackTargets(it))].filter(o => o && o.def && o !== src && o.zone === 'battlefield' && (o.home || g) === g);
}
/** T344: what a stack item targets: its players (seats or { self } / { opp } entries) and objects, as it was announced. */
function stackTargets(it) {
  const out = [], ctx = it && it.ctx;
  if (ctx && ctx.picked) for (const v of ctx.picked.values()) for (const x of [].concat(v || [])) out.push(x && x.opp ? x.opp.game : x && x.self ? (it.g || null) : x);
  if (ctx && ctx.tpPick) for (const v of ctx.tpPick.values()) out.push(v && v.opp ? v.opp.game : v && v.self ? it.g : v);
  return out.filter(Boolean);
}
function itOf(g, ctx, src) {
  if (ctx && ctx.last && ctx.last[0] && ctx.last[0].def) return ctx.last[0];
  if (ctx && ctx.picked) { const os = [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))]; if (os.length === 1) return os[0]; }
  if (ctx && ctx.evt && ctx.evt.obj && ctx.evt.obj.def) return ctx.evt.obj;
  if (ctx && ctx.obj && ctx.obj.def) return ctx.obj;
  return src || null;
}
/** One word of "it's a(n) …": a colour, supertype, card type, "non…", token, or a subtype (a permanent's current ones). */
/** T22: isWord on a last-known view (read/trigger_leave.js snapshot). */
function lkiWord(v, w) {
  const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
  if (/^non-?/.test(w) && w !== 'nonbasic') return !lkiWord(v, w.replace(/^non-?/, ''));
  if (COL[w]) return (v.colours || []).includes(COL[w]);
  if (w === 'colorless') return !(v.colours || []).length;
  if (w === 'multicolored') return (v.colours || []).length > 1;
  if (w === 'monocolored') return (v.colours || []).length === 1;
  if (w === 'legendary' || w === 'basic' || w === 'snow') return !!(v.sup && v.sup.has(w));
  if (w === 'nonbasic') return !(v.sup && v.sup.has('basic'));
  if (w === 'token') return !!v.token;
  if (w === 'permanent') return true;
  if (w === 'creature') return !!v.creature;
  if (w === 'land') return !!v.land;
  if (v.types && v.types.has(w)) return true;
  return (v.subs || []).includes(w);
}
function isWord(g, o, w) {
  const COL = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
  if (/^non-?/.test(w) && w !== 'nonbasic') return !isWord(g, o, w.replace(/^non-?/, ''));
  const d = o.def, h = o.home || g, onBf = o.zone === 'battlefield';
  if (COL[w]) return (d.colors || []).includes(COL[w]);
  if (w === 'colorless') return !(d.colors || []).length;
  if (w === 'multicolored') return (d.colors || []).length > 1;
  if (w === 'monocolored') return (d.colors || []).length === 1;
  if (w === 'legendary') return !!(d.isLegendary || (d.supertypes && d.supertypes.has('legendary')));
  if (w === 'basic' || w === 'snow') return !!(d.supertypes && d.supertypes.has(w));
  if (w === 'nonbasic') return !(d.supertypes && d.supertypes.has('basic'));
  if (w === 'token') return !!o.isToken;
  // T326: "If it's a double-faced card" (Nick Fury, Agent of S.H.I.E.L.D.): a transforming or modal double-faced card (712.1), either face up
  if (w === 'double-faced') return d.layout === 'transform' || d.layout === 'modal_dfc' || !!o.frontDef;
  if (w === 'enchanted' || w === 'equipped') return onBf && (h.table ? h.table.games : [h]).some(x => x.bf.some(e => e.attachedTo === o && (w === 'enchanted' ? e.def.isAura : e.def.isEquipment)));   // T242 (Karametra's Blessing)
  if (w === 'permanent') return !!d.isPermanent;
  if (w === 'creature') return onBf ? h.isCreature(o) : (!!d.isCreature || d.types.has('creature'));
  if (d.types && d.types.has(w)) return true;
  return onBf ? hasSub(h, o, w) : (d.subLc || []).includes(w);
}
/** P33b: a duration's "while" (611.2b): true while it lasts; the source as it is now (a new object after a zone change, 400.7). */
function whileFn(g, kind, src) {
  if (!src) return () => false;
  const at = src.bfEntries || 0, on = () => src.zone === 'battlefield' && (src.bfEntries || 0) === at;
  if (kind === 'control_src') return () => on() && (src.home || g) === g;
  if (kind === 'src_tapped') return () => on() && !!src.tapped;
  if (kind === 'src_bf') return on;
  return () => false;
}
const AW_COND = new WeakMap();
const condHasKw = { busy: false };
const ONLY_IF = new WeakMap();
function condition(g, cond, ctx) {
  if (!cond) return true;
  // mix16 (Mendicant Core, Guidelight "Max speed — as long as you have max speed"): an ability word before the condition's own words
  if (cond.text && /^(?!addendum\b)[a-z][a-z' -]*? — (?=(?:if|as long as|unless|while) )/i.test(String(cond.text))) { let c2 = AW_COND.get(cond); if (!c2) { c2 = Object.assign({}, cond, { text: String(cond.text).replace(/^[a-z][a-z' -]*? — /i, '') }); AW_COND.set(cond, c2); } cond = c2; }   // (one copy per condition: lookups keyed by it stay stable)
  const src = ctx && ctx.src;
  const metric = lc(cond.metric).replace(/\s+/g, '');
  const mm = /^([a-z0-9_+\/]+)(>=|<=|==|=|>|<)(\d+)$/.exec(metric);
  // (T27: the data's metric counts the caster's own; a reading that names another player ("if its controller has three or
  // more poison counters", Bring the Ending) is evaluated from its words)
  if (mm && !(RB.read(cond) && (RB.read(cond).k === 'poison' || RB.read(cond).k === 'that_pl' || RB.read(cond).k === 'any_gy' || RB.read(cond).k === 'zone_any' || RB.read(cond).k === 'room_door_names'))) {   // (T117 zone_any: "if a graveyard has twenty or more cards in it" is any player's)   // (T79: the metric counts the caster's own hand / life; 'that player has …' is another player's (Davriel, Misers' Cage))
    const v = metricValue(g, mm[1], src, ctx); if (v != null) return cmp(v, { op: mm[2] === '==' ? '=' : mm[2], n: +mm[3] }); }
  { const rd = RB.read(cond); if (rd && rd.k !== 'text') { const r = evalRd(g, rd, ctx, src); if (r !== undefined) return r; } }
  // online 24 Dec (Snake Umbra's granted "Whenever this creature deals damage to an opponent, you may draw a card"): the data files
  // the damage trigger's own head (and the "you may" the effect's reading carries, rd.may) as the effect's condition: the trigger
  // (read/trigger_damage.js, its head) heard exactly that already
  { const t0 = lc(String(cond.text || '').trim()).replace(/[.,]$/, '').replace(/;\s*you may$/, ''), tr = ctx && ctx.triggerRec, TDMG = require('./read/trigger_damage');
    if (tr && tr.a && tr.a.trigger && TDMG.EVENTS.has(tr.a.trigger.event) && /^deals? (?:combat )?damage to [a-z ]+$/.test(t0)) { const h = TDMG.headOf(String(tr.a.text || '')); if (h && h.endsWith(t0)) return true; } }
  // (twin-a1 a409, Bolshack Dragon: "While attacking, this creature gets +10/+0 for each …", a static condition gap): the source
  // is attacking
  if (/^while attacking$/i.test(String(cond.text || '').trim().replace(/[.,]$/, ''))) return !!(src && src.zone === 'battlefield' && src.attacking);
  // (s, mix800-882: the March of the Machine praetors' "{4}{B}: Exile Sheoldred, then return it to the battlefield transformed …
  // Activate only as a sorcery and only if an opponent has eight or more cards in their graveyard", the data's branch condition
  // "only if an opponent has …" read as nothing, so the pilot never activated it: Sheoldred 10 games, Elesh Norn 9, Jin-Gitaxias 7):
  // a restriction's "only if <condition>" is that condition's "if"
  { const oi = /^only if (.+)$/i.exec(String(cond.text || '').trim());
    if (oi && !/\bonly if\b/i.test(oi[1])) { let c2 = ONLY_IF.get(cond); if (!c2) { c2 = { text: 'if ' + oi[1] }; ONLY_IF.set(cond, c2); } return condition(g, c2, ctx); } }
  // T326 (Moonshadow): a trigger's "while this creature has a -1/-1 counter on it" (read/trigger_leave.js): the same test as its "if"
  { const wc = /^while ((?:this creature|~) has an? [+-]\d\/[+-]\d counter on it)$/.exec(lc(String(cond.text || '').trim()).replace(/\.$/, ''));
    if (wc) return condition(g, { text: 'if ' + wc[1] }, ctx); }
  // trip3 (Seven of Nine, Unassimilated): "unless you control five or more differently named lands", "Activate only if you control
  // seven or more differently named lands": the distinct names among the lands you control
  { const dn = /^(?:(if|unless|activate only if) )?you control (\w+) or more differently named lands$/.exec(lc(String(cond.text || '').trim()).replace(/\.$/, ''));
    const k = dn && ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 })[dn[2]];
    if (k) { const have = new Set(g.bf.filter(o => o.zone === 'battlefield' && g.isLandObj(o)).map(o => o.def.name)).size >= k; return dn[1] === 'unless' ? !have : have; } }
  // trip3 (Social Snub): "When you cast this spell while you control a creature": the same test as its "if" (mix13: any "you
  // control" words, Combadge's "while you control another creature with a Communicator attached to it")
  { const wc = /^while (you control (?:an?|another|two or more|three or more) [a-z][a-z ]*)$/.exec(lc(String(cond.text || '').trim()).replace(/\.$/, ''));
    if (wc) return condition(g, { text: 'if ' + wc[1] }, ctx); }
  // c5c34c (Exterminator Magmarch): "if another opponent controls one or more nonland permanents that spell could target" (effects.js
  // otherOppAimsOf: the cast spell's single target's controller excepted)
  if (/^if another opponent controls one or more nonland permanents that spell could target$/.test(lc(String(cond.text || '').trim()).replace(/\.$/, ''))) { const sp = ctx && ctx.evt && ctx.evt.obj; return !!sp && require('./effects').otherOppAimsOf(g, sp).length > 0; }
  // T326: "Whenever you cast an instant or sorcery spell, if it targets one or more other permanents you control" (Orvar, the
  // All-Form): the cast spell's targets, other permanents you control (spellOwnTargets)
  if (/^if it targets one or more other permanents you control$/.test(lc(String(cond.text || '').trim()).replace(/\.$/, ''))) return spellOwnTargets(g, ctx, src).length > 0;
  // T326 (Urborg Scavengers): "… as long as a card exiled with it has <keyword>": any player's exile, a card this permanent exiled
  // (obj.exiledWith) whose card has that keyword
  { const xk = /^as long as a card exiled with (?:it|this creature|~) has ([a-z ]+)$/.exec(lc(String(cond.text || '').trim()).replace(/\.$/, ''));
    if (xk && src) { const kw = xk[1].trim(); return (g.table ? g.table.games : [g]).some(h => h.you.exile.some(o => o.exiledWith === src && o.def.keywords && o.def.keywords.has(kw))); } }
  // T326: a static's subject qualifier filed as its condition (Goblin Oriflamme "Attacking creatures you control get +1/+0",
  // Ferocity of the Wilds "Attacking", Training Regimen "with +1/+1 counters on them"): asked of each object the effect is
  // applied to (Game#_chars ctx.obj; the scope's filter has the rest)
  { const t0 = lc(String(cond.text || '').trim()).replace(/\.$/, '');
    const qa = /^(attacking|blocking)(?: (?:non-?[a-z]+ )?creatures you control)?$/.exec(t0);
    const qc = !qa && /^with (?:one or more |an? )?([+-]\d\/[+-]\d|[a-z]+) counters? on (?:it|them)$/.exec(t0);
    if (qa || qc) { const o = (ctx && ctx.obj) || src; if (!o) return false;
      return qa ? !!o[qa[1]] : (((o.counters || {})[qc[1]] || 0) > 0); } }
  // The rest of the wordings: read/branch.js matched each of its WORDS patterns once (RB.words); W(i) is pattern i's match.
  // trip3 (Bark of Doran): "As long as equipped creature's toughness is greater than its power": the host's, now
  if (/^as long as (?:equipped|enchanted) creature'?s toughness is greater than its power$/.test(lc(cond.text || '').trim().replace(/[.,]$/, ''))) { const h = src && src.attachedTo; if (!h || h.zone !== 'battlefield') return false; const c = (h.home || g).chars(h); return c.toughness > c.power; }
  // (a306, Warmonger's Chariot: "As long as equipped creature has defender, it can attack as though it didn't have defender"): the
  // host's printed or granted keyword, read without this static (a keyword it grants can't be the one it asks for)
  { const hk = /^as long as (?:equipped|enchanted) creature has (defender|flying|reach|haste|vigilance|trample|deathtouch|lifelink|first strike|double strike|menace|hexproof|indestructible)$/.exec(lc(cond.text || '').trim().replace(/[.,]$/, ''));
    if (hk) { const h = src && src.attachedTo; if (!h || h.zone !== 'battlefield') return false; if (condHasKw.busy) return !!(h.def.keywords && h.def.keywords.has(hk[1]));
      condHasKw.busy = true; try { return !!(h.home || g).hasKw(h, hk[1]); } finally { condHasKw.busy = false; } } }
  const W = i => RB.words(cond)[i];
  // "As long as equipped/enchanted creature is legendary, it has hexproof" (Champion's Helm, Gimli's Axe, Combat Research): the host now
  if (!!W(0)) { const h = src && src.attachedTo; return !!(h && h.zone === 'battlefield' && h.def.supertypes && h.def.supertypes.has('legendary')); }
  // Slaughter the Strong: the choice itself (effects.js sacrifice_forced makes it), not a condition
  if (!!W(1)) return true;
  // Henry Wu: "If the exploited creature had power 3 or greater" — its last known power, kept on the 'exploits' event (EXPLOIT_REC).
  { const ex = W(2);
    if (ex && ctx && ctx.evt && ctx.evt.event === 'exploits') { const v = ctx.evt[ex[1] === 'power' ? 'otherPower' : 'otherToughness']; return v != null && (ex[3] === 'greater' ? v >= +ex[2] : v <= +ex[2]); }
    if (ex) return false; }   // trip3: no exploits event, no exploited creature
  { const nm = W(3); if (nm && src && src.def._named && src.def._named.includes(nm[1])) return src.chosenMode === nm[1]; }   // the Sieges: Game#active
  // Meld (Mishra, Claimed by Gix): never without the other half attacking; with it, not modelled (null: logged).
  { const md = W(4); if (md) return g.bf.some(o => lc(o.def.name) === md[2] && o.attacking) ? null : false; }
  // Kaito, Bane of Nightmares: "During your turn, as long as Kaito has one or more loyalty counters on him".
  if (!!W(5)) { const o = src; const mine = g.table ? g.table.active === g : g.phase !== 'opp'; return !!o && mine && ((o.counters || {}).loyalty || 0) > 0; }
  if (!!W(6) && ctx && ctx.evt && ctx.evt.opp) return !!(g.table && ctx.evt.opp.game && g.table.active === ctx.evt.opp.game);   // "whenever an opponent casts a spell during their turn"
  if (!!W(7) && src && src.def.keywords.has('clash')) return g.clash(ctx || {});   // Game#clash
  // "Then discard a card unless you attacked this turn" (Chart a Course): did this player attack this turn?
  // "Whenever a player casts their second spell each turn" (Ledger Shredder, Hearthborn Battler) / "whenever you cast your
  // second spell each turn" (Cosmogrand Zenith): the cast_spell event's own count for its caster.
  { const sm = W(8);
    if (sm && ctx && ctx.evt && ctx.evt.index != null) { const want = sm[2] === 'second' ? 2 : 3; if (sm[1].startsWith('you') && ctx.evt.controller !== 'you') return false; if (sm[1].startsWith('an opponent') && ctx.evt.controller === 'you') return false; return ctx.evt.index === want; } }
  // "If that creature is a Bird, Frog, Otter, or Rat" (Splash Portal): the creature the effect before it was about.
  // ("if it was kicked" is the spell's kicker, read below: Roost of Drakes)
  { const tm = !!!W(9) && W(10);
    // (after a blink — Splash Portal — it is the permanent that came back, as it is now; nothing came back: it is none of them)
    // T96: "if it was attacking" / "if that creature is blocking": combat state, not a type (the one that left: last known)
    if (tm && ctx && /^(?:attacking|blocking)$/.test(tm[1])) { const o = (ctx.last && ctx.last[0]) || (ctx.aimed && ctx.aimed[0]) || (ctx.evt && ctx.evt.obj) || ctx.obj || null; if (!o) return false; const on = o.zone === 'battlefield'; return tm[1] === 'attacking' ? (on ? !!o.attacking : !!o.lastAttacking) : (on ? !!o.blocking : !!o.lastBlocking); }
    if (tm && ctx && ctx.blinked) { const o = ctx.blinked.find(x => x.zone === 'battlefield'); if (!o) return false; const ws = tm[1].split(/,? (?:or|and) |, /).map(w => w.replace(/^an? /, '').trim()); return ws.some(w => hasSub(o.home || g, o, w) || o.def.types.has(w) || !!(o.def.supertypes && o.def.supertypes.has(w))); }
    // (e2 Ringwraiths: "target creature … gets -3/-3. If that creature is legendary": the one object the ability targeted, before the event's)
    if (tm && ctx) { const pk = ctx.picked ? [...new Set([...ctx.picked.values()].flat().filter(x => x && x.def))] : [], o = (ctx.last && ctx.last[0]) || (ctx.aimed && ctx.aimed[0]) || (pk.length === 1 ? pk[0] : null) || (ctx.evt && ctx.evt.obj) || null; if (o && o.def) { const ws = tm[1].split(/,? (?:or|and) |, /).map(w => w.replace(/^an? /, '').trim()); return ws.some(w => o.def.subLc.includes(w) || o.def.types.has(w) || !!(o.def.supertypes && o.def.supertypes.has(w))); } } }   // (e2 Ringwraiths: "if that creature is legendary": a supertype too)
  // "As long as it's equipped" (Merry, Esquire of Rohan): the source wears an Equipment.
  if (src && !!W(11)) return src.zone === 'battlefield' && (src.home || g).bf.some(o => o.attachedTo === src && o.def.isEquipment);
  // "If Jor Kadeen's power is 4 or greater" / "if its power is …": the source's own power.
  { const pm = src && W(12);
    // (a non-creature's "its" — Tribute to the World Tree — is the creature its trigger is about: that one's power, below)
    const evo = ctx && (ctx.obj || (ctx.evt && ctx.evt.obj)), itsOther = pm && pm[1] === 'its' && !src.def.isCreature && evo && evo !== src;
    if (pm && num(pm[2]) != null && !itsOther) { const who = pm[1], nm = lc(src.def.name); if (who === 'its' || who === 'this creature' || who === '~' || nm === who || nm.split(',')[0] === who || (/^(?:her|his|their)$/.test(who) && src.def.isCreature)) { const p = (src.home || g).chars(src).power; return pm[3] === 'greater' ? p >= num(pm[2]) : p <= num(pm[2]); } } }
  {
    const about0 = (ctx && ctx.obj) || (ctx && ctx.evt && ctx.evt.obj) || null;
    const last0 = (ctx && ctx.last && ctx.last[0]) || null;
    if (!!W(13)) return g.foretellKey !== g.turnKey;
    // Madness: "if it has madness" (Anje), "if this spell's / its madness cost was paid".
    if (!!W(14)) { const o = about0; return !!(o && o.def.alternative.some(a => a.name === 'madness')); }
    if (!!W(15)) return true;
    if (!!W(16)) return true;   // the trigger's alias (ring_tempts) is the condition
    if (!!W(17)) return true;   // the trigger's alias (mutates) is the condition
    if (!!W(18)) { const o = about0; return !!(o && (o.def.alternative.some(a => a.name === 'mutate') || o.def.keywords.has('mutate'))); }   // read by the trigger's alias (exiled_from_hand)
    // Gift: promised (or not) as the spell was cast (Game#cast, pilot.chooseGift).
    if (!!W(19)) return false;
    // Stormscale Anarch: "If the discarded card was multicolored" (the card its cost discarded at random).
    { const dm = W(20);
      if (dm) { const d = ctx && ctx.discarded && ctx.discarded[0]; if (!d) return false; const n = g.colorCount(d); return /^multi/.test(dm[1]) ? n > 1 : /^mono/.test(dm[1]) ? n === 1 : n === 0; } }
    // Wonderscape Sage: "Then discard a card unless that land had a nonbasic land type" (the land its cost returned, as it was on the battlefield).
    if (!!W(21)) { const r = ctx && ctx.returnedLand; if (!r) return null; return !r.nonbasic; }
    // Grab the Prize: "If the discarded card wasn't a land card" — the card discarded to cast it (or by the clause before).
    { const dc = W(22);
      if (dc) { const xs = (ctx && ctx.discarded && ctx.discarded.length ? ctx.discarded : (src && src.discardedFor)) || []; if (!xs.length) return false;
        const is = o => dc[2] === 'nonland' ? !o.def.isLand : o.def.types.has(dc[2]); return dc[1] === 'was' ? xs.some(is) : !xs.some(is); } }
    // Goro-Goro: "Activate only if you control an attacking modified creature" (counters, Equipment, or your Auras on it).
    if (!!W(23)) return g.bf.some(o => o.attacking && g.isCreature(o) && g.isModified(o));
    if (!!W(24) && ctx && ctx.obj) return W(24)[1] === 'attacking' ? !!ctx.obj.attacking : !!ctx.obj.blocking;   // "Attacking Elves you control have …": the creature it covers
    if (!!W(25)) return !g.bf.some(o => o !== (src || null) && g.isCreature(o) && o.def.isLegendary);   // Mines of Moria: the tap applies unless one is there
      // Phelia: "If it entered under your control" — the card just returned is on your battlefield.
    if (!!W(26)) { const o = ctx && ctx.last && ctx.last[0]; return !!o && o.zone === 'battlefield' && (o.home || g) === g && g.bf.includes(o); }
    // Adapt N (701.46a): "If this creature has no +1/+1 counters on it, put N +1/+1 counters on it."
    { const hn = src && W(27); if (hn) return !(((src.counters || {})[hn[1]] || 0) > 0); }
    // "If Denry Klin has counters on it" / "if The Ozolith has counters on it": this permanent, a counter of any kind.
    { const hn = src && W(28); const nm = String((src && src.def && src.def.name) || '').toLowerCase();
      if (hn && (hn[1] === nm || hn[1] === nm.split(',')[0] || /^(?:it|this [a-z]+)$/.test(hn[1]))) return Object.values(src.counters || {}).some(v => v > 0); }
    { const hc = W(29);
      if (hc && src) { const n = ((src.counters || {})[hc[3]] || 0) > 0; return hc[2] === 'has' ? n : !n; } }
    if (!!W(30)) return !!(ctx && ctx.counteredFrom);   // effects counter_spell
    if (!!W(31)) return true;   // effects gain_life: the players ctx.drewWho names
    if (!!W(32) && ctx && ctx.vowed) return true;
    { const nc = W(33); if (nc && num(nc[1]) != null) { const o = (ctx && ctx.obj) || src; return !!o && Object.values(o.counters || {}).reduce((k, v) => k + (v > 0 ? v : 0), 0) >= num(nc[1]); } }   // Hero of Bretagard: counters of every kind   // effects restriction: Game#mayAttackAt   // effects gain_life: the players ctx.drewWho names
    if (!!W(34)) return true;
    if (!!W(35)) return !!(ctx && ctx.removed);
    // P18: "If a land card is discarded this way, draw an additional card" (Lord Windgrace, Chandra Ablaze, Civilized Scholar):
    // what the discard before it really discarded
    { const dc = ctx && ctx.discarded && /^if an? (?:([a-z ,-]+?) )?card (?:is|was) discarded this way$/i.exec(String((cond && cond.text) || '').trim());
      if (dc) { const RDI = require('./read/discard'), fk = dc[1] ? RDI.cardKind(dc[1].toLowerCase()) : null; if (!dc[1] || fk) return ctx.discarded.some(o => !fk || RDI.fits(o, fk)); } }
    if (!!W(36)) return !!(ctx && ctx.couldntWho && ctx.couldntWho.length);   // effects discard: the players ctx.couldntWho names
    if (!!W(37)) return true;
    if (!!W(38)) return g.bentAll();
    if (!!W(39)) return false;      // fired by the copy itself (effects.copy_spell)
    // Bestow cards: "as long as this permanent is a creature" (Triton Wavebreaker), "if this permanent is an Aura" (Erebos's Emissary).
    { const m = W(40); if (m && src) { const is = src.zone === 'battlefield' && (src.home || g).isCreature(src); return m[1] === 'is' ? is : !is; } }
    if (!!W(41) && src) return src.zone === 'battlefield' && !!src.def.isAura;
    { const m = W(42); if (m && src && /^(?:enchanted|equipped) (?:creature|land|permanent|artifact)$/.test(m[1])) { const h = src.attachedTo; return !!h && h.zone === 'battlefield' && !!h.tapped === !m[2]; } }   // P33c: the Aura's host (Veteran's Voice, Earthlore: 'Activate only if enchanted creature/land is untapped')
    { const m = W(42); if (m && src && (/^(this creature|this permanent|it)$/.test(m[1]) || lc(src.def.name).startsWith(m[1]))) return !!src.tapped === !m[2]; }
    // Rendmaw: "whenever you play or cast a card with two or more card types".
    if (!!W(43)) return !!(about0 && about0.def && about0.def.types && [...about0.def.types].filter(x => /^(artifact|creature|enchantment|land|instant|sorcery|planeswalker|battle|kindred)$/.test(x)).length >= 2);
    { // "if that card's mana value is less than or equal to the number of experience counters you have"
      const m = W(44);
      if (m) {
        const c = ctx && (ctx.chosen || (ctx.last && ctx.last[0])); if (!c) return null;
        const n = ((g.you.pcounters || {})[m[2]]) || 0, v = c.def.mv;
        return m[1] === 'less than or equal to' ? v <= n : m[1] === 'less than' ? v < n : m[1] === 'greater than or equal to' ? v >= n : m[1] === 'greater than' ? v > n : v === n;
      }
    }
    // A d20 result table: "1—14 | …", "15—20 | …". One roll for the whole ability.
    // (T326, Diviner's Portent: "15+ | …" on a d20 table is the roll's row, not Station's charge counters (W(175) below))
    const d20Text = ctx ? (ctx.abilityText || (ctx.src && ctx.src.def.text) || '') : '';
    const dPlus = W(175) && ctx && RB.mentionsD20(d20Text) ? [W(175)[0], W(175)[1], Infinity] : null;
    const dm = W(45) || W(46) || dPlus;
    if (dm && ctx && (!!W(47) || dPlus || (ctx.d20 != null && !dm[2]) || RB.mentionsD20(d20Text))) { if (!dm[2]) dm[2] = dm[1]; if (ctx.d20 == null) d20Roll(g, ctx, d20Text); return ctx.d20 >= +dm[1] && ctx.d20 <= +dm[2]; }
    // "If it's a Mount", "if that enchantment is an Aura", "if the token is an Aura", "if equipped creature is a Vampire".
    let sm = W(48);
    // (after a blink — Essence Flux's "If it's a Spirit" — it is the permanent that came back, as it is now)
    if (sm && ctx && ctx.blinked && /^it/.test(sm[1])) { const o = ctx.blinked.find(x => x.zone === 'battlefield'); return !!o && (hasSub(o.home || g, o, sm[2]) || o.def.types.has(sm[2])); }
    if (sm) {
      // "Target creature you control gains deathtouch … If it's a Vampire, put a +1/+1 counter on it" (Sorin, Imperious
      // Bloodlord): with no event object and nothing just handled, "it" is the one object this ability targeted.
      const aimed0 = (() => { if (!ctx || !ctx.picked) return null; const os = [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))]; return os.length === 1 ? os[0] : null; })();
      // T160: "that artifact is ..." never names the source itself: on its own enters trigger (Thieving Skydiver) the event object is
      // the source, and "that artifact" is the one the ability just handled (gain_control's ctx.last)
      const thatNotSelf = /^that /.test(sm[1]) && about0 && about0 === src && last0 && last0 !== src;
      const who = /equipped|enchanted/.test(sm[1]) ? (src && src.attachedTo) : (/token/.test(sm[1]) || thatNotSelf ? last0 : about0 || last0 || (/^it/.test(sm[1]) ? aimed0 : null) || src);
      // a permanent's current subtypes (hasSub: types it gained or swapped count), a card's printed ones
      if (who) return (who.zone === 'battlefield' ? hasSub(who.home || g, who, sm[2]) : who.def.subLc.includes(sm[2])) || who.def.types.has(sm[2]);
      if (/equipped|enchanted/.test(sm[1])) return false;
      // "If the token is an Aura" (Yenna) when no token was created: there is no token, so it is not one.
      if (/token/.test(sm[1]) && ctx && !ctx.announcing) return false;
    }
    // "If you sacrificed a creature this way", "if you exiled a land card this way", "when you discard a nonland card this way".
    sm = W(49);
    // "If you exiled a land card this way. … If you exiled a nonland card this way" after "exile the top two cards of your
    // library. You may play them this turn." (Bonehoard Dracosaur): any of the cards this ability exiled (ctx.exiled), not the
    // step just before (a permission, or the other "if") and its last object only (was: the Treasure never came, and the
    // Dinosaur only when the last card was the land)
    { const ex = sm && ctx && /^if you exiled\b/.test(lc(String(cond.text || '').trim())) ? [].concat(ctx.exiled || [], ctx.exiledWay || []).filter(o => o && o.def) : null;
      const w = sm && sm[2];
      if (ex && ex.length && w && /^(creature|land|artifact|enchantment|instant|sorcery|planeswalker|permanent)$/.test(w)) {
        return ex.some(o => { const has = w === 'permanent' ? o.def.isPermanent : o.def.types.has(w); return sm[1] ? !has : has; });
      } }
    if (sm && ctx) {
      if (!ctx.prevDid) return false;
      const w = sm[2];
      if (!w || !last0 || !/^(creature|land|artifact|enchantment|instant|sorcery|planeswalker|permanent)$/.test(w)) return !!ctx.prevDid;
      const has = w === 'permanent' ? last0.def.isPermanent : last0.def.types.has(w);
      return sm[1] ? !has : has;
    }
    // "If you control a commander, you may cast this spell without paying its mana cost" (Deflecting Swat; 903.3d: a commander on your battlefield)
    sm = W(50);
    if (sm) return g.opps.some(o => (o.lostKey === g.turnKey ? o.lostTurn : 0) >= +sm[1]);
    if (!!W(51) && about0) return !about0.tapped;
    // "if no mana was spent to cast it" (Boromir): the spell's mana paid as it was cast (Game#cast sets obj.manaSpent: mana only,
    // Phyrexian pips paid with life excluded); a {0} spell, one cast without paying its mana cost, or one paid with life alone.
    if (!!W(52)) return !!(about0 && (about0.castFree || (about0.manaSpent != null && about0.manaSpent === 0 && (about0.zone === 'stack' || about0.wasCast))));
    if (!!W(53) && about0) return !about0.wasCast || !!about0.castFree;
    sm = W(54);
    if (sm && ctx && ctx.evt) return ctx.evt.index === { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }[sm[1]];
    if (!!W(55)) return g.gyCreatureKey === g.turnKey;
    sm = W(56);
    if (sm) return !!g.combat && (g.combat.attackers || []).reduce((n, o) => n + Math.max(0, g.chars(o).power), 0) >= +sm[1];
    sm = W(57);
    if (sm && num(sm[1]) != null) return (g.attackersKey === g.turnKey ? g.attackersTurn : 0) >= num(sm[1]);
    if (!!W(58)) {
      const p = src && g.attackPlan && g.attackPlan.get(src);
      return !!p && p.life >= Math.max(g.you.life, ...g.livingOpps().map(x => x.life));
    }
    sm = W(59);
    if (sm && src && num(sm[2]) != null) { const v = (src.counters || {})[sm[3]] || 0; return sm[1] === 'more' ? v > num(sm[2]) : v < num(sm[2]); }
    sm = W(60);
    if (sm) { const c = g.you.library[0]; return !!c && (c.def.subLc.includes(sm[1]) || c.def.types.has(sm[1])); }
    sm = W(61); if (sm) return !!(src && src[sm[2]]);        // monstrous / renowned (P39)
    sm = W(62); if (sm) return !(src && src[sm[3]]);
    sm = W(63);
    if (sm) return g.foreignBf().some(o => o.def.types.has(sm[1]) || o.def.subLc.includes(sm[1]));
    if (!!W(64)) return myTurn(g);
    sm = W(65);
    if (sm && src) return g.phase !== 'opp' && ((src.counters || {})[sm[1]] || 0) > 0;
    if (!!W(66)) return false;                    // done by the untap step itself (Game._othersUntap)
    if (!!W(67)) return !!(src && require('./read/keyword').pairedMate(src));   // K5: soulbond (702.95e)
    { const tp = W(68); if (tp) return g.bf.filter(o => g.isCreature(o)).reduce((k, o) => k + Math.max(0, g.chars(o).power), 0) >= +tp[1]; }
    if (!!W(69)) return false;
  }
  {
    const ev = (ctx && ctx.evt) || {}, eo = ev.obj || null, T = g.table;
    // Leaving the battlefield "without dying": anywhere but a graveyard (Dour Port-Mage).
    if (!!W(70)) return ev.to ? ev.to !== 'graveyard' : null;
    if (!!W(71)) return ev.to ? ev.to === 'graveyard' : null;
    // Path of Ancestry: its own mana paid for a creature spell sharing a type with the commander.
    if (!!W(72))
      return !!(eo && src && (eo.paidWith || []).includes(src) && eo.def.isCreature && g.commander && g.commander.def.subLc.some(s => eo.def.subLc.includes(s)));
    // Lapis Orb of Dragonkind: "When you spend this mana to cast a Dragon creature spell" — its own mana paid for the spell (the subject filter says which).
    if (!!W(73)) return !!(eo && src && (eo.paidWith || []).includes(src));
    // "If five or more mana was spent to cast that spell" / "unless …" (Molten-Core Maestro): what its cast cost (Game#cast).
    // "If {G} was spent to cast this spell" / "If at least three red mana was spent to cast this spell": the units the
    // payment spent as that colour (Game#settleSpent: one colour per unit, chosen as it was paid).
    { const cs = W(74);
      const o = cs && ((src && src.spentAs ? src : null) || eo || src);
      if (cs && o) {
        const units = o.spentAs || [], has = (c, k) => units.filter(u => u.includes(c)).length >= k;
        if (cs[4]) { const k = num(cs[4]); if (k != null) return 'WUBRG'.split('').some(c => has(c, k)); }
        else if (cs[2]) { const k = num(cs[2]); if (k != null) return has({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C' }[cs[3]], k); }
        else { // "{B}{R}": each colour from a different unit
          const want = cs[1].match(/[wubrgc]/g).map(c => c.toUpperCase()), used = new Set();
          return want.every(c => { const i = units.findIndex((u, j) => !used.has(j) && u.includes(c)); if (i < 0) return false; used.add(i); return true; });
        } } }
    if (!!W(75)) { const o = eo || src; return !!(o && (o.paidWith || []).some(p => p.def.subLc.includes('treasure'))); }
    // Connive: "If you discarded a nonland card, put a +1/+1 counter on this creature" — the card the discard just before took.
    // Brush Off: "…costs {1}{U} less to cast if it targets an instant or sorcery spell": the spell it would answer, the
    // topmost one of another player's on the stack.
    { const tm = W(76);
      if (tm && T) { const top = [...T.stack].reverse().find(x => x.kind === 'spell' && x.g !== g && x.obj); return !!top && [tm[1], tm[2]].filter(Boolean).some(w => top.obj.def.types.has(w)); }
      if (tm) return false; }
    // A Class's "Level 2" section, filed as a condition: the Class is at that level or higher.
    { const bl = W(77); if (bl && ctx && ctx.evt && ctx.evt.level != null) return ctx.evt.level === +bl[1]; }   // Caretaker's Talent: Game#activate emits level_up
    { const lv = W(78); if (lv) { const o = ctx && (ctx.staticSrc || ctx.src); return !!o && (o.level || 1) >= +lv[1]; } }
    // Blackbloom Rogue: "as long as an opponent has eight or more cards in their graveyard"
    // Grenzo: "Whenever a creature you control deals combat damage to a player" filed with its tail as the condition: the
    // combat damage event is to a player (an opponent) here.
    if (!!W(79) && ev.event === 'deal_combat_damage') return !!ev.opp;
    // Baral: "Whenever a spell or ability you control counters a spell" — the countered_spell event (Table#counter) is it.
    if (!!W(80)) return ev.event === 'countered_spell';
    // Goldspan Dragon: "…or becomes the target of a spell" — Game#cast emits becomes_target for each permanent a spell aims at.
    if (!!W(81)) return ev.event === 'becomes_target' ? !!ev.spell : null;
    if (!!W(82)) return ev.event === 'becomes_target' ? true : null;
    if (!!W(83)) return T ? T.discardedThisTurn(g, true) : false;
    if (!!W(84)) return T ? T.discardedThisTurn(g, false) : g.discardKey === g.turnKey;
    if (!!W(85)) return (T ? T.active !== g : g.phase === 'opp') && ev.index === 1;
    if (!!W(86)) return ev.index === 1;
    if (!!W(87)) return ev.index === 2;
    { const sm = W(88); if (sm && ev.index != null) return ev.index === (sm[2] === 'second' ? 2 : 3) && (sm[1] === 'your' ? ev.controller !== 'opp' : true); }   // "their": whose is the trigger's subject
    // Mangara: "Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or
    // planeswalkers you control": that player's attackers sent at you, counted once (on the first of them).
    if (!!W(89)) {
      const ag = ev.opp && ev.opp.game, cb = ag && ag.combat, plan = ag && ag.attackPlan;
      if (!cb || !plan) return false;
      const mine = cb.attackers.filter(a => { const p = plan.get(a); return p && p.game === g; });
      return mine.length >= 2 && mine[0] === ev.obj;
    }
    if (!!W(90)) return T ? (ev.controller === 'opp' ? !!ev.opp && T.active !== ev.opp.game : T.active !== g) : ev.controller === 'opp';
    if (!!W(91)) return g.toHandKey === g.turnKey;
    { const gm = W(92); if (gm && num(gm[1]) != null) return g.you.graveyard.filter(o => !gm[2] || o.def.isPermanent).length >= num(gm[1]); }
    // Kari Zev's Expertise: the free cast's "mana value 2 or less" filed as a condition — the cap is the effect's own (effects cost_reduction).
    if (!!W(93) && src && RB.freeCastCap(src.def.text || '')) return true;
    if (!!W(94)) return !g.combat || g.combat.index === 0;
    if (!!W(95)) return !!g.combat && g.combat.attackers.length === 1;
    if (!!W(96)) { const p = (src && g.attackPlan && g.attackPlan.get(src)) || ev.opp; const mine = g.bf.filter(o => o.def.isLand).length; return p ? (p.game ? p.game.bf.filter(o => o.def.isLand).length : p.lands || 0) > mine : null; }
    // River Kelpie ("a graveyard": anyone's), Flayer of the Hatebound ("your graveyard": a card you own), Triarch Praetorian.
    { const eg = W(97);
      if (eg) { if (ev.from !== 'graveyard') return false; if (eg[1] === 'a') return true; return !!eo && (eo.ownerCard ? eo.ownerCard.h === g : (eo.home || g) === g && !eo.stolen); } }
    if (!!W(98)) return ev.from === 'graveyard' || !!(eo && eo.castFrom === 'graveyard');
    if (!!W(99)) return g.loyaltyKey !== g.turnKey;
    if (!!W(100) && eo) return !g.bf.some(o => o !== eo && g.isCreature(o) && o.def.name === eo.def.name) && !g.you.graveyard.some(o => o.def.isCreature && o.def.name === eo.def.name);
    if (!!W(101)) return !(eo && src && eo.putBy === src);
    if (!!W(102)) return !!(eo && eo.stolen);
    if (!!W(103)) return ev.controller === 'you' || (!!ev.victim && ev.victim !== g);
    if (!!W(104) || !!W(105)) return true;   // matched when the event fires
    if (!!W(106)) return g.livingOpps().some(p => (p.game ? p.game.you.hand.length : p.hand) === 0);   // each opponent's own check: effects.lose_life
    if (!!W(107) && ctx && ctx.damaged) { const w = W(108)[1]; return ctx.damaged.some(o => o.def.subLc.includes(w) || o.def.types.has(w)); }
    if (!!W(109)) return false;     // done by the free cast itself (exileAfter)
    if (!!W(110)) return !!(eo && eo.castFrom && eo.castFrom !== 'hand');
  }
  // "if there are cards exiled with this enchantment" (Valakut Exploration): cards its own exile marked, still in exile
  if (!!W(111)) { const seats = g.table ? g.table.games : [g]; return seats.some(s => s.you.exile.some(o => o.exiledWith && o.exiledWith === src)); }
  if (!!W(112)) return true;   // timing, matched when the event fires
  {
    const about = (ctx && ctx.obj) || (ctx && ctx.evt && ctx.evt.obj) || src;
    const cl = W(113);
    // T167: "Destroy target permanent if it's blue" (Pyroblast), "Destroy target creature if it's white" (Soul Rend), "put a
    // +1/+1 counter on equipped creature if it's red" (Ring of Valkas): with no event object, "it" is the card the effect just
    // handled, the one object it targets, or the permanent the source is attached to, never the spell or Equipment itself
    const pk = ctx && ctx.picked ? [...new Set([...ctx.picked.values()].flat().map(o => (o && o.def ? o : o && o.obj && o.obj.def ? o.obj : null)).filter(Boolean))] : [];
    const cAbout = (ctx && ctx.obj) || (ctx && ctx.evt && ctx.evt.obj) || (ctx && ctx.last && ctx.last[0] && ctx.last[0].def ? ctx.last[0] : null) || (pk.length === 1 ? pk[0] : null) || (src && src.attachedTo && src.attachedTo.def ? src.attachedTo : null) || src;
    if (cl && cAbout) return (cAbout.def.colors || []).includes({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cl[1]]);
    if (!!W(114)) return !!(about && about.attacking);
    // "If it's a creature card" / "if it was a permanent card": the card this effect just handled.
    const it = (ctx && ctx.last && ctx.last[0]) || about;
    const ty = W(115);
    if (ty && it && !(ctx && ctx.revealed && ctx.revealed.length)) { const has = ty[2] === 'permanent' ? it.def.isPermanent : it.def.types.has(ty[2]); return ty[1] ? !has : has; }
    if (!!W(116) && about) return !about.isToken;
    if (!!W(117) && about) return !!about.isToken;
    if (!!W(118) && about) return Object.values(about.counters || {}).some(v => v > 0) || g.bf.some(o => o.attachedTo === about);
    // P27: "if it had …": a permanent that left is read as it last existed (its last known counters, 603.10a)
    const lastCs = o => (o.zone === 'battlefield' ? o.counters : (o.lastCounters || o.counters)) || {};
    if (!!W(119) && about) return !Object.values(lastCs(about)).some(v => v > 0);
    // (T326, Reyhan, Last of the Abzan: "if it had one or more +1/+1 counters on it, you may put that many …": the count it had is
    // the "that many" of the steps under it, ctx.amount, carried)
    { const hk = W(192); if (hk && about) { const n = lastCs(about)[hk[2]] || 0, need = { no: 0, a: 1, an: 1, 'one or more': 1, 'two or more': 2, 'three or more': 3 }[hk[1]]; const ok = hk[1] === 'no' ? n === 0 : n >= need; if (ok && hk[1] !== 'no' && ctx) ctx.amount = n; return ok; } }
    // "If it had counters on it" (The Ozolith, Scolding Administrator, Host of the Hereafter): the permanent that left, as it
    // last existed on the battlefield (its last known counters).
    if (!!W(120) && about) return Object.values((about.zone === 'battlefield' ? about.counters : about.lastCounters || about.counters) || {}).some(v => v > 0);
    // "If it's not a Kree" (Captain Marvel): the permanent the trigger is about, a subtype it does not have.
    { const ns = W(121);
      if (ns && about && !/^(?:token|creature|land|artifact|enchantment|planeswalker|permanent|battle)$/.test(ns[1])) return !hasSub(g, about, ns[1]); }
    // "Put a counter of that kind on target permanent you control if it doesn't have a counter of that kind on it" (Aven
    // Courier): the effect itself puts one only of a kind it lacks (effects.js anotherKind, scope 'courier').
    if (!!W(122)) return true;
    const pt = W(123) || W(124);
    if (pt && about) { const v = g.chars(about)[pt[1]]; return pt[3] === 'greater' ? v >= +pt[2] : v <= +pt[2]; }
    if (!!W(125) && ctx && ctx.evt && ctx.evt.obj) return ctx.evt.obj.def.isCreature && !ctx.evt.obj.wasNonCreature;   // (T326: not when it left as the noncreature it came back as)
  }
  if (src) {
    if (!!W(126)) return !!src.tapped;
    if (!!W(127)) return !src.tapped;
    if (!!W(128)) return g.bf.some(o => o.attachedTo === src && o.def.isEquipment);
    if (!!W(129)) return g.bf.some(o => o.attachedTo === src && o.def.isAura);
    if (!!W(130)) return src.zone === 'battlefield';
    if (!!W(131)) return src.zone === 'command' || src.zone === 'battlefield';
    let em = W(132);
    if (em && num(em[1]) != null) return g.bf.filter(o => o.attachedTo === src && (em[2] === 'equipment' ? o.def.isEquipment : o.def.isAura)).length >= num(em[1]);
    em = W(133) || W(134);
    if (em) return em[1] === 'a' || em[1] === 'any' ? Object.values(src.counters || {}).some(v => v > 0) : ((src.counters || {})[em[1]] || 0) > 0;   // P54f: 'has a counter on it' is any kind (Demon Wall)
    em = W(135);
    if (em && num(em[1]) != null) return ((src.counters || {})[em[2]] || 0) >= num(em[1]);
  }
  {
    let hm;
    // "as long as an opponent has 10 or less life" (Bloodghast, Ruthless Cullblade, Guul Draz Vampire): any living opponent now
    if (!!W(136)) { const ev = (ctx && ctx.evt) || {}; return ev.event === 'combat_damage_to_you' && ev.victim === g; }   // Risona: the alias already chose the event
    if (!!W(137)) { const ev = (ctx && ctx.evt) || {}; return ev.opp ? (ev.opp.game ? ev.opp.game.you.hand.length : ev.opp.hand) === 0 : g.you.hand.length === 0; }
    if (!!W(138)) { const ev = (ctx && ctx.evt) || {}; if (!ev.opp) return false; const mine = g.landCount(); return (ev.opp.game ? ev.opp.game.landCount() : ev.opp.lands) > mine; }
    if (!!W(139)) { const ps = g.attackPlan ? [...new Set(g.attackPlan.values())] : g.livingOpps(); return ps.some(p => p && (p.poison || 0) > 0); }
    if (!!W(140)) { const o = ctx && ctx.src; return !(o && o.exertedKey === g.turnKey); }
    if (!!W(141)) return g.you.library.length === 0;
    if (!!W(142)) return g.phase === 'main1' || g.phase === 'main2';
    // Addendum: "If you cast this spell during your main phase" — recorded as it was cast (Game#cast).
    if (!!W(143)) return !!g.combat && g.combat.index === 0;
    // life lost from any source (Game#markLoss, kept per player at a table); without a table, what this seat dealt
    if (!!W(144)) return (g.speed || 0) >= 4;
    // "if you control three or more Wolves and/or Werewolves"
    // "As long as there are four or more lore counters among Sagas you control" (Tom Bombadil)
    hm = W(145);
    if (hm && num(hm[1]) != null) { const k = hm[2], what = hm[3]; return g.bf.filter(o => o.def.subLc.includes(what) || o.def.types.has(what)).reduce((n, o) => n + ((o.counters || {})[k] || 0), 0) >= num(hm[1]); }
    if (!!W(146)) return !!g.table && g.table.dayNight === 'night';
    if (!!W(147)) return !(g.table && g.table.dayNight);
    if (!!W(148)) return !!g.table && g.table.lastTurnSpells === 0;
    if (!!W(149)) return !!g.table && (g.table.lastTurnMax || 0) >= 2;        // "a player cast two or more": one player's (Table#dayNightStep)
    // Offspring is filed as a kicker: "if you paid the offspring cost", "if it was cast with its offspring cost paid".
    // "attacks you or a planeswalker you control" (Sarkhan the Masterless): the attack is aimed at you.
    if (!!W(150)) return !!(ctx && ctx.evt && ctx.evt.victim === g);
    // Milled this way: "two cards that share all their card types", "two nonland cards that share a color".
    if (!!W(151)) {
      const ms = ((ctx && ctx.milled) || []).filter(o => !!!W(152) || !o.def.isLand);
      const key = !!W(153) ? null : o => [...o.def.types].sort().join(',');
      for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
        if (key ? key(ms[i]) === key(ms[j]) : (ms[i].def.colors || []).some(c => (ms[j].def.colors || []).includes(c))) return true;
      }
      return false;
    }
    // Selvala: "if its power is greater than each other creature's power".
    if (!!W(154)) {
      const it = ctx && ctx.evt && ctx.evt.obj; if (!it) return false;   // (T5: asked only by its enters trigger, which always has the creature; no creature, no draw)
      const home = it.home || g, p = home.chars(it).power;
      const all = g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => o !== it && (o.home || g).isCreature(o));
      return all.every(o => (o.home || g).chars(o).power < p);
    }
    if (!!W(155)) return !!g.table && g.table.dayNight === 'day';
    // "a player": any player, you included, from any source (Game#markLoss)
    // Threshold, "Activate only if there are seven or more cards in your graveyard" (Cabal Inquisitor).
    hm = W(156);
    if (hm && num(hm[1]) != null) return g.you.graveyard.length >= num(hm[1]);
    hm = W(157);
    if (hm && num(hm[1]) != null) { const ws = hm[2].split(/ and\/or /); return g.you.graveyard.filter(o => ws.some(w => o.def.types.has(w))).length >= num(hm[1]); }
    // "Activate only … if there are at least three Zombie creature cards in your graveyard" (Tomb Tyrant).
    // "If you control six or more lands", "Activate only if you control a Swamp or a Mountain."
  }
  if (lc(cond.metric) === 'is_monarch') return !!g.you.monarch;
  // Anger: "As long as this card is in your graveyard and you control a Mountain".
  { const gy = W(158); if (gy) { if (!src || src.zone !== 'graveyard') return false; return gy[1] ? condition(g, { text: 'as long as ' + gy[1] }, ctx) : true; } }
  { const yt = W(159); if (yt) { if (!myTurn(g)) return false; return condition(g, { text: 'as long as ' + yt[1] }, ctx); } }
  // "Whenever an Aura you control enters, if you cast it" (Light-Paws): "it" is what entered, not the source.
  if (!!W(160)) { const it = ctx && ctx.evt && ctx.evt.obj && ctx.evt.event === 'etb' ? ctx.evt.obj : src; return !!(it && it.wasCast && (!!!W(161) || it.castFrom === 'hand') && (!it.def || (it.home || g) === g)); }   // (tw a2234 g31: Wild Pair, "Whenever a creature enters, if you cast it from your hand": a creature an opponent cast is not one you cast)
  { const pa = W(162); if (pa) return !!(ctx && ctx.evt && (ctx.evt.amount || 0) >= (WORD_NUM[pa[1]] || +pa[1] || 99)); }
  if (!!W(163)) return !(ctx && ctx.evt && ctx.evt.obj && ((ctx.evt.obj.lastKw && ctx.evt.obj.lastKw.has('decayed')) || ctx.evt.obj.def.keywords.has('decayed')));
  if (!!W(164)) return !!(ctx && ctx.src && ctx.src.enchantsPlayer);   // the trigger already waits for that player's upkeep, once a turn
  { const vs = W(165); if (vs) { const sp = ctx && ctx.evt && ctx.evt.obj; return sp ? !sharesType(g, sp, !!vs[1]) : null; } }
  {
    // Dice: "whenever you roll a 4 or higher", "if you rolled 6 or higher", "if you rolled 6 exactly seven times".
    const rh = W(166);
    if (rh) { const r = ctx && ctx.evt && ctx.evt.event === 'die_roll' ? ctx.evt.amount : ctx && ctx.dice ? Math.max(0, ...ctx.dice) : null; return r == null ? null : r >= +rh[1]; }
    const rx = W(167);
    if (rx) return !!(ctx && ctx.dice) && ctx.dice.filter(r => r === +rx[1]).length === (WORD_NUM[rx[2]] || +rx[2]);
    if (!!W(168)) return true;
  }
  {
    // "if another Human entered the battlefield under your control this turn" (Éowyn), "if a Phyrexian died under your control this turn" (Brimaz).
    const et = W(169);
    if (et && g.turnLog) {
      const kind = /died/.test(et[4]) ? 'died' : 'entered', sub = et[3] && !/^(creature|permanent)$/.test(et[3]) ? et[3] : null;
      // P33b: "if an artifact / a planeswalker entered …" (Akal Pakal, Oath of Chandra) is a card type, not a creature's subtype:
      // every permanent that entered (Game#move turnLog('perm'))
      if (kind === 'entered' && sub && /^(artifact|enchantment|land|planeswalker|battle)$/.test(sub)) return g.turnLog('perm').some(x => x.def.types.has(sub) && (!et[2] || !(x.obj && x.obj.isToken)) && !(et[1] === 'another ' && src && x.obj === src));
      const hits = g.turnLog(kind).filter(x => (!et[2] || !x.token) && (!sub || x.def.subLc.includes(sub) || x.sub === sub) && !(et[1] === 'another ' && src && x.obj === src));
      return hits.length > 0;
    }
  }
  if (!!W(170)) return !!(ctx && ctx.evt && ctx.evt.index === 2);
  {
    // "a player draws their second card / casts their second spell during their turn": you on your turn, an opponent on theirs.
    const pm = W(171);
    if (pm && ctx && ctx.evt) {
      const want = { first: 1, second: 2, third: 3 }[pm[1]];
      const theirTurn = ctx.evt.controller === 'opp' ? g.actingOpp === ctx.evt.opp : g.phase !== 'opp';
      return theirTurn && ctx.evt.index === want;
    }
    { const fk = W(172); if (fk) { const k = fk[1];   // "the first <kind> spell you cast each turn": none of that kind cast yet this turn (the table resets castLog each turn)
      if (k === 'creature') return !(g.you.creatureSpellsThisTurn > 0);
      if (k === 'legendary creature') return !(g.you.castLog || []).some(c => c.legendary && (c.types || []).includes('creature'));   // T215 (Serah Farron)
      if (k === 'instant or sorcery') return !(g.you.castLog || []).some(c => (c.types || []).includes('instant') || (c.types || []).includes('sorcery'));   // T326 (Eluge)
      return !(g.you.castLog || []).some(c => (k === 'noncreature' ? !(c.types || []).includes('creature') : (c.types || []).includes(k))); } }
    // Primal Empathy: a creature of yours has the greatest power on the battlefield (a tie for it counts). At a table every
    // seat's creatures are real; alone, opponents' creatures are stand-ins of unknown size: count them as 2/2s.
    if (!!W(173)) {
      const mine = g.bf.filter(o => g.isCreature(o));
      if (!mine.length) return false;
      const best = Math.max(...mine.map(o => g.chars(o).power));
      if (g.table) return g.table.games.every(h => h === g || h.eliminated || h.bf.every(o => !h.isCreature(o) || h.chars(o).power <= best));
      return best >= (g.livingOpps().some(o => o.creatures > 0) ? 2 : 0);
    }
    if (!!W(174)) return !!(ctx && ctx.src && enteredNow(g, ctx.src)) || g.bf.some(o => o.def.isLand && o.def.supertypes.has('basic'));
    const st = W(175);                                  // Station: "12+ | …" needs that many charge counters
    if (st && ctx && ctx.src) return ((ctx.src.counters || {}).charge || 0) >= +st[1];
  }
  {
    // "their second card / spell each turn", "except the first one they draw in each of their draw steps"
    const om = W(176);
    if (om && ctx && ctx.evt && ctx.evt.index != null) return ctx.evt.index === { first: 1, second: 2, third: 3 }[om[1]];
    if (!!W(177) && ctx && ctx.evt) return !ctx.evt.drawStep;
    // "Whenever a player casts their first multicolored spell each turn" (Zenith Chronicler); "if it's the first instant spell, the
    // first sorcery spell, or the first Otter spell other than Alania you've cast this turn" (Alania): the cast's own place in its
    // caster's spells this turn (Game#cast evt.castLog: the last entry is this spell)
    const fk = W(190) || W(191);
    if (fk && ctx && ctx.evt && Array.isArray(ctx.evt.castLog) && ctx.evt.castLog.length) {
      const log = ctx.evt.castLog, me = log[log.length - 1], before = log.slice(0, -1), except = fk[4] ? fk[4].trim() : null;
      const is = (x, k) => (k === 'multicolored' ? x.colors > 1 : x.types.includes(k) || x.subs.includes(k));
      const notEx = x => !except || !String(x.name).toLowerCase().startsWith(except);
      return [fk[1], fk[2], fk[3]].filter(Boolean).some(k => is(me, k) && notEx(me) && !before.some(x => is(x, k) && notEx(x)));
    }
  }
  // Boast: "Activate only if this creature attacked this turn" (Game#activatable checks it too).
  if (!!W(178) && src) return src.attackedKey === g.turnKey;
  // Greenhilt Trainee: "Activate only if this creature's power is 4 or greater" (its power now, after every effect).
  { const pm = W(179);
    if (pm && src && src.zone === 'battlefield') { const n = WORD_NUM[pm[2]] != null ? WORD_NUM[pm[2]] : parseInt(pm[2], 10); if (Number.isFinite(n)) { const ch = (src.home || g).chars(src), v = pm[1] === 'power' ? ch.power : ch.toughness; return pm[3] === 'greater' ? v >= n : v <= n; } } }
  // T326 (The Biblioplex): "Activate only if you have exactly zero or seven cards in hand"
  if (W(195)) return !!(src && src.harnessed);   // b25 (The Mind Stone): its ∞ ability, once harnessed
  if (W(194)) return g.loyaltyKey === g.turnKey;   // b23 (Kiora of Salt and Sand): a loyalty ability of yours activated this turn
  { const em = W(193); if (em) { const N = x => ({ zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 })[x] != null ? ({ zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 })[x] : parseInt(x, 10); const k = g.you.hand.length; return k === N(em[1]) || k === N(em[2]); } }
  // Temple of the Dead: "Activate only if a player has one or fewer cards in hand" (any player in the game).
  if (!!W(180)) return (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).some(h => h.you.hand.length <= 1);
  // Temple of Power: "Activate only if red sources you controlled dealt 4 or more noncombat damage this turn" (Game#noteDealt counts it).
  { const rm = W(181);
    if (rm) { const need = WORD_NUM[rm[1]] != null ? WORD_NUM[rm[1]] : parseInt(rm[1], 10); const k = g.table ? g.table.turnId() : g.turnKey; return (g.redNcKey === k ? g.redNc : 0) >= need; } }
  // "if this is the first or second time this ability has resolved this turn" (Rose Room Treasurer): either count.
  { const two = W(182);
    if (two && ctx && ctx.resolveCount != null) { const N = { first: 1, second: 2, third: 3 }; return ctx.resolveCount === N[two[1]] || ctx.resolveCount === N[two[2]]; } }
  let nth = W(183);
  if (nth && ctx && ctx.resolveCount != null) return ctx.resolveCount === { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }[nth[1] || nth[2]];
  if (!!W(184)) return !!src && !src.tapped;
  const last = (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.revealed && ctx.revealed.length === 1 && ctx.revealed[0]) || null;
  // "If it's a creature or planeswalker card" about the card just revealed.
  let m = W(185);
  if (m && last) return m[1].split(/,? or |, /).map(w => w.trim()).filter(Boolean).some(w => (w === 'permanent' ? last.def.isPermanent : last.def.types.has(w) || last.def.subLc.includes(w)));
  m = W(186);
  if (m && last) {
    if (m[1] === 'permanent') return last.def.isPermanent;
    if (m[1] === 'land' || m[1] === 'creature' || m[1] === 'artifact' || m[1] === 'instant' || m[1] === 'sorcery' || m[1] === 'enchantment') return last.def.types.has(m[1]) && (!m[2] || last.def.types.has(m[2]) || m[2] === 'permanent');
    return last.def.subLc.includes(m[1]) && (!m[2] || m[2] === 'permanent' || last.def.types.has(m[2]));
  }
  m = W(187);
  if (m && src) { const need = WORD_NUM[m[1]] != null ? WORD_NUM[m[1]] : parseInt(m[1], 10); if (Number.isFinite(need)) return ((src.counters || {})[m[2]] || 0) >= need; }
  m = W(188);
  if (m) return g.bf.some(o => o !== src && (o.def.subLc.includes(m[1]) || o.def.types.has(m[1])));
  if (!!W(189)) return !!g.commander && g.commander.zone === 'battlefield';
  return null;
}

/**
 * Can `quantity` work this amount out at all? Asked by a reader (read/set_pt.js) for a size that is counted, so that an
 * amount with no reading marks its effect unread. The amount is tried on a stand-in game where every list is empty and
 * every question answers: an amount `quantity` knows comes back as some value; one it does not comes back as nothing.
 * An error while trying counts as known (the stand-in, not the amount, fell short).
 */
function countable(q) {
  if (!q) return false;
  const arr = []; const any = () => new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.iterator ? arr[Symbol.iterator].bind(arr) : k === Symbol.toPrimitive ? () => 0 : k === 'length' || k === 'size' ? 0 : typeof arr[k] === 'function' ? arr[k].bind(arr) : any()),
    apply: () => any(), has: () => false,
  });
  try { const v = quantity(any(), q, { src: any(), obj: any() }, null); return v != null; } catch (_) { return true; }
}
/** T326 (Spikeshell Harrier): "that opponent" after a step on an opponent's permanent the ability targeted: the player whose hand,
 *  graveyard or battlefield holds that permanent's card now (its owner, after a bounce), else its controller. */
function thatOppOfPick(g, ctx) {
  const o = ctx && ctx.picked ? [...ctx.picked.values()].flat().find(x => x && x.def && !x.kind) : null; if (!o) return null;
  const T = g.table, gs = T ? T.games : [g];
  return gs.find(h => h !== g && (h.you.hand.includes(o) || h.you.graveyard.includes(o) || h.bf.includes(o))) || (o.home && o.home !== g ? o.home : null);
}
/** t326 (Spy Kit, 201.2b): is `nm` the name of a nonlegendary creature card, as far as the cards at the table show it */
function creatureCardName(g, nm) {
  const n = lc(nm), gs = g && g.table ? g.table.games : [g];
  for (const h of gs) { if (!h || !h.you) continue; for (const o of h.bf.concat(h.you.hand, h.you.library, h.you.graveyard, h.you.exile || [], h.you.command || [])) { const d = o && o.def && (o.shape ? o.shape.def0 : o.def); if (d && !o.isToken && lc(d.name) === n) return !!d.isCreature && !d.isLegendary; } }
  return false;
}
/** t326 (Spy Kit): does `o` (on the battlefield) have the name `nm`: its own, or all names of nonlegendary creature cards */
function hasName(g, o, nm) { return !!(o && o.def && nm) && (o.def.name === nm || (!!o.def.allNames && creatureCardName(g, nm))); }
/** Is `o` goaded now (701.15): its own goad, an Equipment's "equipped creature is goaded", or a static goad (Game#sameNameGoader). */
function isGoaded(g, o) { return (!!o.goad && (o.goad.whileCtr ? ((o.counters || {})[o.goad.whileCtr] || 0) > 0 : o.goad.whileCtl ? o.goad.whileCtl === (o.home || g) : (o.goad.forever || !o.goad.aura || o.goad.aura.zone === 'battlefield' && (!o.goad.auraCtl || o.goad.auraCtl.bf.includes(o.goad.aura))))) || ((o.home || g).table ? (o.home || g).table.games : [g]).some(h => h.bf.some(x => x.attachedTo === o && x.def.goadsHost === 'equipped')) || !!((o.home || g).sameNameGoader && (o.home || g).sameNameGoader(o)); }
/** Are an object's words in the data only the source's own name for itself ("this creature", "~")? (a4 mix242 Necrosynthesis) */
function selfWords(f) { return !!f && f.text != null && /^(?:this (?:creature|permanent|artifact|enchantment|land|planeswalker)|~)$/i.test(String(f.text).trim()); }
// (u mix418 g3, Abigale: effects.js ownTargets) an object named only "that <noun>": a pointer back at an earlier step's object
function thatWords(f) { return !!f && f.text != null && /^that (?:creature|permanent|artifact|land|planeswalker)$/i.test(String(f.text).trim()); }
module.exports = { selfWords, thatWords, enteredNow, origSet, thatOppOfPick, meldPair, colsOf, isGoaded, spellOwnTargets, hasAbilities, ppFits, kwFamily, whileFn, countable, controlsCommander, defendingGame, matches, select, quantity, condition, interpretText, subWord, WORD_NUM, partySize, flipCoins, yourTurnCreature, offBfCreature, extraSubs, subsOf, hasSub, offBfTypes, legendNow, protColors, hasName };
