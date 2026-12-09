'use strict';
// Whose turn it is: at a table the active player; a lone goldfish game marks the other turns with phase 'opp'.
const myTurn = g => (g.table ? g.table.active === g : g.phase !== 'opp');
// Creatures that died this turn, any player's (each seat counts its own; every seat resets at the start of each turn).
const diedAll = g => (g.table ? g.table.games.reduce((k, x) => k + (x.eliminated ? 0 : x.diedThisTurn || 0), 0) : g.diedThisTurn);
// engine2/sim — ObjectFilter matching, quantities and conditions against live game state.
// Free-text residue is interpreted through a small phrase table; anything left over is
// treated as NOT matching and logged, so an unreadable filter can never speed a deck up.

const lc = s => String(s || '').toLowerCase();

const NEUTRAL = /\b(a|an|the|target|targets|card|cards|spell|spells|permanent|permanents|creature|creatures|you control|you own|your|up to (one|two|three|four|five|x|\d+)|one|two|three|another|each|all|any|number of|of|that|this|it|its|on the battlefield|from your graveyard|in your graveyard|from your hand|in your library|land|lands|artifact|artifacts|enchantment|enchantments|token|tokens|player|players|planeswalker|planeswalkers|or|and|with|other|you cast|and\/or|each|among)\b/g;

const SUPERTYPES = new Set(['basic', 'legendary', 'snow', 'world']);
const KW_SUB = new Set(['flying', 'shadow', 'trample', 'haste', 'reach', 'vigilance', 'defender', 'lifelink', 'deathtouch', 'menace', 'first strike', 'double strike', 'infect', 'wither', 'toxic', 'horsemanship', 'flanking', 'fear', 'intimidate', 'skulk', 'hexproof', 'indestructible', 'flash', 'exalted', 'persist', 'undying']);
const textCache = new Map();
function interpretText(text) {
  const key = lc(text).trim();
  if (textCache.has(key)) return textCache.get(key);
  let rest = key;
  const preds = [];
  const eat = (re, fn) => { if (re.test(rest)) { rest = rest.replace(re, ' '); if (fn) preds.push(fn); return true; } return false; };
  // Winds of Rath: "creatures that aren't enchanted" — no Aura on it, whoever's (ahead of the plain 'enchanted' below, which would eat the word)
  { const ench = (g, o) => (g.table ? g.table.games.flatMap(h => h.bf) : g.bf).some(x => x.attachedTo === o && x.def.isAura);
    eat(/\b(?:that|which) (?:aren'?t|isn'?t|are not|is not) enchanted\b/g, (g, o) => !ench(g, o));
    eat(/\b(?:that|which) (?:are|is) enchanted\b/g, (g, o) => ench(g, o));
    // "Whenever an enchanted creature or enchantment creature you control attacks" (Kestia): any creature wearing an Aura,
    // whatever the source is (on an Aura, plain "enchanted creature" is its own host: below).
    if (/^an enchanted creature or enchantment creature\b/.test(rest)) eat(/^an enchanted creature or enchantment creature\b/g, (g, o) => ench(g, o) || (o.def.types.has('enchantment') && (o.home || g).isCreature(o))); }
  // "Equipped creature" on an Equipment/Aura is the thing it is attached to; anywhere else it is any creature wearing one.
  eat(/\b(equipped|enchanted|fortified)(?: (creature|permanent|land|artifact|planeswalker))?\b/g, (g, o, src) => {
    // (a bestow card as a creature enchants nothing: its "enchanted creature" is no creature at all)
    if (src && (src.def.isEquipment || src.def.isAura || src.attachedTo || src.def.bestowDef || src.def.bestowed)) return src.attachedTo === o || (o.zone !== 'battlefield' && src.lastHost === o && src.lastHostKey === g.turnKey && src.lastHostEntry === (o.bfEntries || 0));   // "whenever equipped creature dies"
    const eq = /equipped/.test(key);
    return g.bf.some(x => x.attachedTo === o && (eq ? x.def.isEquipment : x.def.isAura));
  });
  eat(/\battached to (a|an|that) (creature|permanent)\b/g, (g, o) => !!o.attachedTo);
  // Hearthborn Battler: "a player's second spell each turn" — the spell is its caster's second (third) this turn.
  { const m = /\ba player'?s (second|third) spell each turn\b/.exec(rest); if (m) { const k = m[1] === 'second' ? 2 : 3; eat(/\ba player'?s (second|third) spell each turn\b/g, (g, o) => ((o.home || g).you.spellsThisTurn || 0) === k); } }
  // Sonic: "each creature you control with flash or haste".
  { const KW = '(flash|haste|flying|trample|vigilance|lifelink|deathtouch|menace|reach|first strike|double strike)';
    const m = new RegExp('\\bwith ' + KW + ' or ' + KW + '\\b').exec(rest);
    if (m) eat(new RegExp('\\bwith ' + KW + ' or ' + KW + '\\b', 'g'), (g, o, src, ref) => kwOf(g, o, m[1], ref) || kwOf(g, o, m[2], ref)); }
  // "creature with toxic / shadow / …": it has that keyword (layers, counters and granted abilities included); each "with"
  // its own keyword. The event's object that has left the battlefield is read as it last was there (603.10: "whenever a
  // creature with flying dies" sees flying it had been granted).
  { const KW2 = '(flying|haste|trample|menace|reach|vigilance|defender|lifelink|deathtouch|first strike|double strike|flash|infect|wither|toxic|shadow|hexproof|indestructible|skulk|fear|intimidate|horsemanship|flanking|ward|prowess|persist|undying|unleash|exalted|modular)';
    const re = new RegExp('\\bwith ' + KW2 + '\\b', 'g');
    let m;
    while ((m = re.exec(rest))) { const k = m[1]; preds.push((g, o, src, ref) => kwOf(g, o, k, ref)); }
    rest = rest.replace(re, ' '); }
  // Tameshi: "noncreature permanents returned to hand" (an ltb event; the permanent is in a hand now).
  eat(/\b(?:are |is )?returned to (?:their owners?'? |its owner'?s |your |a )?hands?\b/g, (g, o) => o.zone === 'hand');
  eat(/\b(?:a player )?casts? their second spell each turn\b/g, (g, o) => ((o.home || g).you.spellsThisTurn || 0) === 2);   // Lotho: the spell is its caster's second this turn
  // Radagast, Volo: "that doesn't share a creature type with a creature you control [or a creature card in your graveyard]".
  eat(/\b(?:that )?doesn'?t share a creature type with a creature you control(?: or a creature card in your graveyard)?\b/g, (g, o) => !sharesType(g, o, /graveyard/.test(key)));
  eat(/\bwith the same name as that creature\b/g, (g, o, src) => !!src && o.def.name === src.def.name);   // Mirror Box: src is the creature pumped
  eat(/\bdealing combat damage to a player\b/g, null);   // Wand of Orcus: the subject of a deal_combat_damage trigger restating its event
  eat(/\b(?:from )?among the cards milled this way\b/g, null);
  eat(/\bput into a graveyard this way\b/g, null);
  eat(/\bwith power greater than or equal to the chosen number\b/g, (g, o, src) => !!src && src.chosenNumber != null && (o.home || g).chars(o).power >= src.chosenNumber);   // Expel the Interlopers
  // Flourishing Defenses: "-1/-1 counter placed on a creature" — the counter's kind is the trigger's own check (Game#_emit)
  eat(/(?:-1\/-1|\+1\/\+1|\b[a-z]+) counters? (?:is |are )?(?:placed|put) on (?:a|an|one or more) creatures?\b/g, (g, o) => o.zone !== 'battlefield' || (o.home || g).isCreature(o));
  // Tribute to the World Tree: "put two +1/+1 counters on the creature that entered" — the trigger's own creature
  eat(/\bthe (?:creature|permanent|artifact|land) that entered\b/g, (g, o, src, ref) => !ref || o === ref);
  eat(/\bexcept for tokens you control\b/g, (g, o) => !(o.isToken && !(g.isForeign ? g.isForeign(o) : o.oppOwned)));   // Ajani Unrelenting −3
  eat(/\bone or more tokens you control\b/g, (g, o) => !!o.isToken && !(g.isForeign ? g.isForeign(o) : o.oppOwned));   // Caretaker's Talent (the trigger batches "one or more")                       // the cards the destroy just before sent there (effects fromGraveyard: ctx.wentToGy)
  eat(/\b(?:any number of )?(?:target )?creature cards with total mana value x or less\b/g, (g, o) => !!o.def.isCreature);   // the total: effects fromGraveyard              // the candidates are the milled cards (effects: ctx.milled)
  eat(/\bartifact creature card or vehicle card\b/g, (g, o) => (o.def.types.has('artifact') && o.def.isCreature) || o.def.subLc.includes('vehicle'));
  eat(/\b(milled|revealed) this way\b/g);
  // Face-down permanents (morph, manifest, cloak): "that was turned face up this turn" (Kaust), "face-down", "face-up".
  eat(/\b(?:that was |that were )?turned face up this turn\b/g, (g, o) => o.turnedUpKey === g.turnKey);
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
    eat(/\b(?:that|which) dealt damage this turn\b/g, (g, o) => o.dealtKey === turnOf(g));                       // "creature that dealt damage this turn"
    eat(/\b(?:(?:that|which) )?(?:was |were )?dealt damage this turn\b/g, (g, o) => o.hurtKey === turnOf(g)); }   // "creature that was dealt damage this turn"
  // Combat (506): "defending player controls" is whoever the attacking creature (or the creature the Equipment is on) is attacking.
  // The player is fixed as the ability goes on the stack (effects.js pinDefending → g._runDef), else worked out now.
  eat(/\bdefending player controls\b/g, (g, o, src, ref) => {
    const d = g._runDef !== undefined ? g._runDef : defendingGame(g, src, ref);
    if (d === 'many') { if (src) g.skip(src.def.frontName || src.def.name, 'filter: defending player controls (several defending players: the choice of one is not modelled)'); return false; }
    return !!d && !d.eliminated && (o.home || g) === d;
  });
  // Jackdaw Savior: "…another target creature card with lesser mana value [than the creature that died]": the event's creature.
  eat(/\b(?:with )?(?:a )?lesser mana value(?: than (?:the creature that died|that creature|it))?\b/g, (g, o, src, ref) => !!ref && o !== ref && o.def.mv < ref.def.mv);
  // 506.5: a creature attacks alone if it is the only creature declared as an attacker.
  eat(/\battacks alone\b/g, (g, o) => { const h = o.home || g, c = h.combat; return !!c && !!o.attacking && (c.declared || c.attackers).length === 1 && (c.declared || c.attackers)[0] === o; });
  // Cards put into a graveyard from the battlefield this turn (Game#move records it).
  eat(/\b(?:(?:that|which) )?(?:was |were )?put there from the battlefield this turn\b/g, (g, o) => o.zone === 'graveyard' && o.gyFromBf === (g.table ? g.table.turnId() : g.turnKey));
  // Bolster (701.39): the creature with the least toughness among the creatures you control (ties: all of them qualify, the effect picks one).
  eat(/\b(?:an? )?(?:creature )?(?:with )?(?:the )?(?:least|lowest) toughness among creatures you control(?: \(chosen, not targeted\))?/g, (g, o) => { const t = g.chars(o).toughness; return g.bf.every(x => !g.isCreature(x) || g.chars(x).toughness >= t); });
  // "Whenever you cast a kicked spell": it was cast with its kicker paid (Game#cast records the times on obj.kicked).
  eat(/\bkicked\b/g, (g, o) => (o.kicked || 0) > 0);
  eat(/\b(?:up to )?x target\b/g, null);   // "Tap X target creatures": the count is the effect's
  eat(/\bface[- ]down\b/g, (g, o) => !!o.faceDown);
  eat(/\bface[- ]up\b/g, (g, o) => !o.faceDown);
  eat(/\b(?:a spell )?with cascade\b/g, (g, o) => o.def.keywords.has('cascade') || /(^|\n)cascade\b/i.test(o.def.text || ''));                                   // which cards: the caller narrows to ctx.milled / ctx.revealed
  eat(/\b(?:(?:if it |that )?has|with) mutate\b/g, (g, o) => o.def.keywords.has('mutate') || o.def.alternative.some(x => x.name === 'mutate') || !!(o.merged && o.merged.length));
  eat(/\byour first instant spell each turn\b/g, (g, o) => o.def.types.has('instant') && g._instKey === g.turnKey && g._instN === 1);   // Kalamax
  eat(/\battached to (it|this creature|this permanent)\b/g, (g, o, src) => !!src && o.attachedTo === src);
  eat(/\bfrom anywhere other than (their|your) hand\b/g, (g, o) => !!o.castFrom && o.castFrom !== 'hand');   // Ghostly Pilferer
  eat(/\b(destroyed|exiled|sacrificed) this way\b/g, null);
  eat(/\bother than [a-z' ,-]+$/g, (g, o, src) => o !== src);
  { const nm = /\bnot named ([a-z' -]+?)(?= that\b|$)/.exec(rest); if (nm) { const name = nm[1].trim(); preds.push((g, o) => lc(o.def.name).split(',')[0] !== name && lc(o.def.name) !== name); rest = rest.replace(nm[0], ' '); } }
  eat(/\bthat (each )?have different names\b/g, null);
  eat(/\bthat (doesn'?t|don'?t) have the same name as another (permanent|creature) you control\b/g, (g, o) => !g.bf.some(x => x !== o && x.def.name === o.def.name));
  eat(/\bthat (aren'?t|isn'?t) legendary\b/g, (g, o) => !o.def.isLegendary);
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
  eat(/\bcast or copy\b/g, null);
  eat(/,? or (?:a )?cop(?:y|ies) (?:thereof|of (?:it|one|that spell))\b/g, null);
  eat(/\binstant or sorcery\b/g, (g, o) => o.def.types.has('instant') || o.def.types.has('sorcery'));
  eat(/\bthat entered (the battlefield )?this turn\b/g, (g, o) => o.enteredTurn === g.turn);
  eat(/\b(a card )?played from exile\b/g, (g, o) => o.castFrom === 'exile' || o.zone === 'exile');           // Prosper (lands: the play_from_exile event)
  eat(/\bfrom anywhere other than (their|your) hand\b/g, (g, o) => !!o.castFrom && o.castFrom !== 'hand');   // Ghostly Pilferer
  eat(/\b(has|with) an adventure\b/g, (g, o) => o.def.layout === 'adventure');
  eat(/\bthat share a land type\b/g, null);
  // "creatures attacking your opponents and/or planeswalkers they control" (Roar of Resistance): any player's attacker whose
  // defending player (or the controller of the planeswalker it attacks) is an opponent of this player, this turn — not one
  // attacking you.
  eat(/\b(attacking|attacks?) (one of )?your opponents (and\/or|or) (a )?planeswalkers? they control\b/g, (g, o) => { const T = g.table; if (!T || !o.defending) return !!o.attacking; return !!o.attacking && o.defending.turn === T.turnId() && !!o.defending.game && o.defending.game !== g; });
  for (const w of ['enchantment', 'planeswalker', 'instant', 'sorcery']) eat(new RegExp('\\bnon-?' + w + '\\b', 'g'), (g, o) => !o.def.types.has(w));
  { const xm = /\bwith (power|toughness) x or less,? where x is the number of ([a-z]+?)s? you control\b/.exec(rest);
    if (xm) { preds.push((g, o) => g.chars(o)[xm[1]] <= g.bf.filter(x => x.def.subLc.includes(xm[2]) || x.def.types.has(xm[2])).length); rest = rest.replace(xm[0], ' '); } }
  eat(/\b(an opponent controls|you don'?t control|that player controls|your opponents control|they control)\b/g, (g, o) => (g.isForeign ? g.isForeign(o) : !!o.oppOwned));
  eat(/\bnon-?legendary\b/g, (g, o) => !o.def.isLegendary);
  eat(/\blegendary\b/g, (g, o) => o.def.isLegendary);
  eat(/\bnon-?land\b/g, (g, o) => !o.def.isLand);
  eat(/\bnon-?creature\b/g, (g, o) => !o.def.isCreature);
  eat(/\bnon-?artifact\b/g, (g, o) => !o.def.types.has('artifact'));
  eat(/\bnon-?basic\b/g, (g, o) => !o.def.supertypes.has('basic'));
  eat(/\bbasic\b/g, (g, o) => o.def.supertypes.has('basic'));
  eat(/\bnon-?token\b/g, (g, o) => !o.isToken);
  for (const [w, c] of [['white', 'W'], ['blue', 'U'], ['black', 'B'], ['red', 'R'], ['green', 'G']]) eat(new RegExp('\\bnon-?' + w + '\\b', 'g'), (g, o) => !(o.def.colors || []).includes(c));
  eat(/\bcolou?rless\b/g, (g, o) => !(o.def.colors || []).length);
  eat(/\bmulticolou?red\b/g, (g, o) => (o.def.colors || []).length > 1);
  for (const [w, c] of [['white', 'W'], ['blue', 'U'], ['black', 'B'], ['red', 'R'], ['green', 'G']]) eat(new RegExp('\\b' + w + '\\b', 'g'), (g, o) => (o.def.colors || []).includes(c));
  eat(/\bcommanders?\b/g, (g, o) => !!o.isCommander);
  eat(/^\s*one or more\b(?=[a-z\s-]*\bcards?\s*$)/g, null);                     // "whenever one or more nonland cards are milled": each card's event
  // "Each creature you control with a counter on it" (Cathedral Acolyte): a counter of any kind ("a" is not a kind).
  eat(/\bwith (?:a|one or more) counters? on (?:it|them)\b/g, (g, o) => !!o.counters && Object.values(o.counters).some(v => v > 0));
  eat(/\bwith (a |an |one or more )?(?!no )([a-z0-9+\/-]+) counters? on (it|them)\b/g, null);
  { const cm = !/\bwith (?:a|one or more) counters? on (?:it|them)\b/.test(key) && /\bwith (?:a |an |one or more )?(?!no )([a-z0-9+\/-]+) counters? on (?:it|them)\b/.exec(key); if (cm) preds.push((g, o) => ((o.counters || {})[cm[1]] || 0) > 0); }
  eat(/\bwith counters on (it|them)\b/g, (g, o) => !!o.counters && Object.values(o.counters).some(v => v > 0));
  eat(/\bthat attacked(?: this turn)?\b/g, (g, o) => o.attackedKey === g.turnKey);
  eat(/\bhistoric\b/g, (g, o) => o.def.isLegendary || o.def.types.has('artifact') || o.def.subtypes.includes('Saga'));
  eat(/\bthat attacked this turn\b/g, (g, o) => o.attackedKey === g.turnKey);
  eat(/\bother attacking\b/g, (g, o, src, ref) => !!o.attacking && o !== (ref || src));
  // "attacking you or a planeswalker you control" (Soul Snare): an attacker whose controller sent it at this player.
  eat(/\b(?:that'?s )?attacking you(?: or a planeswalker you control)?\b/g, (g, o) => { const h = o.home || g; const p = o.attacking && h.attackPlan && h.attackPlan.get(o); return !!p && (p.game === g); });
  // "target attacking or blocking creature" (Enduring Victory): either one (eaten whole, before the two words alone).
  eat(/\battacking or blocking\b/g, (g, o) => !!o.attacking || (!!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat));
  eat(/\battacking\b/g, (g, o) => !!o.attacking);
  // "each blocked creature" (509.1h: an attacking creature that became blocked this combat stays blocked)
  eat(/(?<!un)\bblocked\b(?! by)/g, (g, o) => { const h = o.home || g; return !!o.attacking && !!h.combat && !!h.combat.blocked && h.combat.blocked.has(o); });
  eat(/\bblocking\b/g, (g, o) => !!o.blocking && !!g.table && !!g.table.active && o.blocking === g.table.active.turnKey && !!g.table.active.combat);
  eat(/\buntapped\b/g, (g, o) => !o.tapped);
  eat(/\btapped\b/g, (g, o) => !!o.tapped);
  eat(/\b(shares?|sharing) (a|at least one) creature type with (it|that creature|your commander)\b/g, (g, o, src, ref) => {
    const r = /commander/.test(key) ? g.commander : (ref || src);
    return !!r && r.def.subLc.some(s => o.def.subLc.includes(s)); });
  // "Destroy all creatures that aren't of the chosen type" (Kindred Judgment, Crippling Fear): the rest.
  eat(/\b(?:that|which) (?:aren'?t|isn'?t|are not|is not) of the chosen type\b|\bnot of the chosen type\b/g, (g, o, src) => { const t = (src && src.chosenType) || g.chosenType; return !t || !o.def.subLc.includes(t); });
  eat(/\bof that (?:creature )?type\b/g, (g, o, src) => { const t = (src && src.chosenType) || g.chosenType; return !!t && o.def.subLc.includes(t); });   // "choose a creature type. Other permanents … of that type" (Selfless Safewright)
  eat(/\bof the chosen type\b|\bchosen type\b/g, (g, o, src) => { const t = (src && src.chosenType) || g.chosenType; return !!t && o.def.subLc.includes(t); });
  eat(/\bof the chosen colou?r\b|\bchosen colou?r\b/g, (g, o, src) => (src && src.chosenColor ? o.def.colors.includes(src.chosenColor) : o.def.colors.some(c => g.identity.includes(c))));
  let m;
  // (X still to be paid — effects announce, "you may pay {X}. If you do, … with mana value X": g._xOpen, any card X could be)
  // "with mana value X or less" / "with mana value X": X of the spell or ability resolving (or the kicker X its source was cast with).
  eat(/\b(?:with )?(power|toughness) x or less\b(?!,? where)/g, (g, o, src) => { const x = g._runX != null ? g._runX : (src && src.xPaid != null ? src.xPaid : src && src.paidX != null ? src.paidX : null); if (x == null) return false; const w = /toughness x or less/.test(key) ? 'toughness' : 'power'; return (g.chars ? g.chars(o)[w] : o.def[w]) <= x; });   // Zero Point Ballad
  eat(/\b(?:each )?with mana value x( or less)?\b|\bmana value x( or less)?\b/g, (g, o, src) => { if (g._xOpen != null) return o.def.mv <= g._xOpen; const x = g._runX != null ? g._runX : (src && src.xPaid != null ? src.xPaid : null); if (x == null) return false; return /or less/.test(key) ? o.def.mv <= x : o.def.mv === x; });
  { // "with power or toughness 4 or greater", "with power 2 or less"
    const m = /\bwith (power or toughness|power|toughness) (\d+) or (greater|less)\b/.exec(rest);
    if (m) {
      const n = +m[2], ok = v => (m[3] === 'greater' ? v >= n : v <= n), which = m[1];
      preds.push((g, o) => { const ch = g.chars(o); return which === 'power' ? ok(ch.power) : which === 'toughness' ? ok(ch.toughness) : ok(ch.power) || ok(ch.toughness); });
      rest = rest.replace(m[0], ' ');
    }
  }
  // Sisay: "with mana value less than Sisay's power" — the source's power now.
  // "with mana cost {0} or {1}" (Urza's Saga): the printed cost exactly, so no colored or X costs, and no card without one.
  { const mc = /\bwith mana cost ((?:\{[^}]+\})+)(?: or ((?:\{[^}]+\})+))?/.exec(rest);
    if (mc) { const ok = [mc[1], mc[2]].filter(Boolean).map(x => x.toUpperCase()); eat(/\bwith mana cost ((?:\{[^}]+\})+)(?: or ((?:\{[^}]+\})+))?/g, (g, o) => ok.includes(String((o.def.cost && o.def.cost.raw) || '').toUpperCase())); } }
  // Kutzil: "one or more creatures you control each with power greater than its base power deals combat damage to a player"
  eat(/\b(?:one or more creatures you control )?each with power greater than its base power\b/g, (g, o) => o.def.basePower != null && g.chars(o).power > o.def.basePower);
  eat(/\bdeals? combat damage to a player\b/g, null);
  // "exile target creature an opponent controls with greater power" (Éowyn, Fearless Knight): greater than the source's, now
  eat(/\bwith greater power\b/g, (g, o, src) => !!src && (o.home || g).chars(o).power > (src.home || g).chars(src).power);
  eat(/\bwith lesser power\b/g, (g, o, src) => !!src && (o.home || g).chars(o).power < (src.home || g).chars(src).power);
  // a grant's subject repeated as its filter ("You and permanents you control gain hexproof from …": Veil of Summer): the player half is read with the grant
  eat(/^you and permanents you control$/g, null);
  // Yasova Dragonclaw: "…with power less than Yasova Dragonclaw's power" — the creature's power against the source's, now.
  eat(/\b(?:with )?power less than [a-z' ,-]+?'s power\b/g, (g, o, src) => !!src && src.zone === 'battlefield' && (o.home || g).chars(o).power < g.chars(src).power);
  eat(/\bwith mana value less than [a-z' ,-]+?'s power\b/g, (g, o, src) => !!src && src.zone === 'battlefield' && o.def.mv < g.chars(src).power);
  // Loot, Exuberant Explorer: "…with mana value less than or equal to the number of lands you control"
  eat(/\b(?:with )?mana value less than or equal to the number of lands you control\b/g, (g, o) => o.def.mv <= (g.landCount ? g.landCount() : g.bf.filter(x => x.def.isLand).length));
  // Alesha: "…with mana value less than or equal to Alesha's power"
  eat(/\b(?:with )?mana value less than or equal to [a-z' ,-]+?'s power\b/g, (g, o, src) => !!src && src.zone === 'battlefield' && o.def.mv <= g.chars(src).power);
  eat(/\bof (their|your|his or her|its controller'?s) choice\b/g, null);
  eat(/\bthe rest\b/g, null);
  eat(/\b(this creature and the creature it'?s paired with|both creatures)\b/g, (g, o, src) => !!src && (o === src || (o === src.pairedWith && !!src.pairedWith && src.pairedWith.zone === 'battlefield')));   // soulbond
  eat(/,?\s*\boptional\b/g, null);                                          // "you may put…": the choice is the pilot's
  // "a spell that targets only Zada": the spell on the stack has exactly one target, and it is this permanent.
  eat(/\bthat targets only (a single creature you control|[a-z' ,-]+)$/, (g, o, src) => {
    const it = (g.casting && g.casting.obj === o && g.casting) || (g.table && g.table.stack.find(x => x.obj === o));
    if (!it || !it.ctx || !it.ctx.picked) return false;
    const all = [...it.ctx.picked.values()].flat();
    return all.length === 1 && (src && /single creature you control/.test(key) ? all[0].home === g && g.isCreature(all[0]) : all[0] === src);
  });                                                     // what is left of the cards just looked at          // who chooses, not what qualifies
  if (/\bwith toughness greater than its power\b/.test(key)) { preds.push((g, o) => { const ch = g.chars(o); return ch.toughness > ch.power; }); rest = rest.replace(/\bwith toughness greater than its power\b/, ' '); }
  if (/\bwith power greater than its toughness\b/.test(key)) { preds.push((g, o) => { const ch = g.chars(o); return ch.power > ch.toughness; }); rest = rest.replace(/\bwith power greater than its toughness\b/, ' '); }
  const kwNo = /\bwithout (flying|haste|defender)\b/g;
  while ((m = kwNo.exec(key))) { const k = m[1]; preds.push((g, o, src, ref) => !kwOf(g, o, k, ref)); }
  rest = rest.replace(kwNo, ' ');
  // "non-Vampire", "non-Human": not that subtype.
  const nonSub = [];
  rest = rest.replace(/\bnon-([a-z]+)\b/g, (m0, w) => { nonSub.push(w); return ' '; });
  if (nonSub.length) preds.push((g, o) => !nonSub.some(w => o.def.subLc.includes(w) || o.def.types.has(w)));
  rest = rest.replace(NEUTRAL, ' ').replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim();
  // What is left may be creature / land subtypes ("Forest card", "Halfling or Treefolk"): matched as
  // "any of these" when every word is a subtype this game knows; otherwise the filter is unreadable.
  const words = rest ? rest.split(' ').map(w => w.replace(/'s$/, '')) : [];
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
function flipCoins(g, ctx, src) {
  const p = g.bf.some(o => /instead flip two coins and ignore one/i.test(o.def.text || '')) ? 0.75 : 0.5;
  const until = /flip a coin until you lose a flip/i.test(ctx.abilityText || (src && src.def.text) || '');
  let w = 0, lost = false;
  do { if (g.rng() < p) w++; else { lost = true; break; } } while (until && w < 2);
  ctx.coin = { w, lost };
  g.note(`    coin flip: ${lost ? (w ? w + ' won, then lost' : 'lost') : 'won' + (w > 1 ? ' ' + w : '')}`);
  return ctx.coin;
}
function matches(g, f, obj, src, ref, opts) {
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
  const d = obj.def;
  const types = (f.types || []).map(lc).filter(t => t !== 'spell' && t !== 'card');
  if (types.length) {
    let ok = false;
    if (f.typesAll && !types.every(t => (t === 'creature' ? (obj.zone === 'battlefield' ? g.isCreature(obj) : d.isCreature || !!offBfCreature(d)) : d.types.has(t)))) return false;
    for (const t of types) {
      if (t === 'permanent') ok = ok || d.isPermanent;
      else if (t === 'token') ok = ok || !!obj.isToken;
      else if (t.startsWith('non')) { if (d.types.has(t.replace(/^non-?/, ''))) return false; ok = true; }
      else if (t === 'creature') ok = ok || (obj.zone === 'battlefield' ? g.isCreature(obj) : d.isCreature || !!offBfCreature(d));
      else if (t === 'land') ok = ok || d.isLand || (obj.zone === 'battlefield' && !!g.isLandObj && g.isLandObj(obj));
      else ok = ok || d.types.has(t);
    }
    if (!ok) return false;
  }
  if (f.sub && f.sub.length) {
    // Supertypes sometimes arrive in the subtype list ("basic land" as sub: ["Basic"]): each one is required,
    // and the real subtypes are any-of.
    // A keyword there ("a creature with flying" as sub: ["Flying"], Soulcatcher) is a keyword it must have.
    const all = f.sub.map(lc), sup = all.filter(s => SUPERTYPES.has(s)), kws = all.filter(s => KW_SUB.has(s)), want = all.filter(s => !SUPERTYPES.has(s) && !KW_SUB.has(s));
    if (sup.some(s => !(d.supertypes && d.supertypes.has(s)))) return false;
    if (kws.some(k => !kwOf(g, obj, k, ref))) return false;
    if (want.length && !want.some(s => (d.subLc.includes(s) && !(obj.subSwap && obj.subSwap.from === s)) || d.types.has(s) || (s === 'coward' && obj.coward)) && !(extraSubs(g, obj).some(s => want.includes(s)))) return false;
  }
  if (f.tapped != null && !!obj.tapped !== !!f.tapped) return false;
  if (f.token != null && !!obj.isToken !== !!f.token) return false;
  if (f.named && lc(f.named) !== lc(d.name)) return false;
  if (f.colors && f.colors.length) {
    const cols = d.colors || [];
    if (!f.colors.some(c => (c === 'C' ? cols.length === 0 : cols.includes(c)))) return false;
  }
  if (f.mv_cmp && !cmp(d.mv + (obj.zone === 'stack' ? obj.castX || 0 : 0), f.mv_cmp)) return false;
  if (f.power_cmp || f.toughness_cmp) {
    if (!d.isCreature) return false;
    const ch = opts && opts.basePT ? { power: (d.basePower || 0) + ((obj.counters && obj.counters['+1/+1']) || 0), toughness: (d.baseToughness || 0) + ((obj.counters && obj.counters['+1/+1']) || 0) } : g.chars(obj);
    if (f.power_cmp && !cmp(ch.power, f.power_cmp)) return false;
    if (f.toughness_cmp && !cmp(ch.toughness, f.toughness_cmp)) return false;
  }
  if (f.text) {
    // The card's own name as the whole filter ("Korvold"): this permanent.
    if (src && (lc(f.text) === lc(src.def.name) || lc(f.text) === lc(src.def.name).split(',')[0])) return obj === src;
    const t = interpretText(f.text);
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
  return has(v) ? v : null;
}

// "six or more lands", "a creature with power 4 or greater", "an Urza's Mine and an Urza's Tower",
// "a Swamp or a Mountain" → true/false, or null when a word in it is not understood.
const CARD_TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'token']);
function controlClause(g, clause, src) {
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
    let other = false, distinct = false, pw = null, kw = null;
    if (/^other /.test(t)) { other = true; t = t.slice(6); }
    if ((m = / with different names$/.exec(t))) { distinct = true; t = t.slice(0, m.index); }
    if ((m = / with power (\d+) or (greater|less)$/.exec(t))) { pw = { op: m[2] === 'greater' ? '>=' : '<=', n: +m[1] }; t = t.slice(0, m.index); }
    if ((m = / with (flying|haste|trample|deathtouch|lifelink|defender|vigilance|menace|reach)$/.exec(t))) { kw = m[1]; t = t.slice(0, m.index); }
    // Alternatives: "a Swamp or a Mountain", "a Demon or Devil".
    const alts = t.split(/\s+or\s+(?:an? )?|,\s*(?:or\s+)?(?:an? )?/).map(w => w.trim()).filter(Boolean);
    const tests = [];
    for (const a of alts) {
      const words = a.split(/\s+/);
      const preds = [];
      let ok = true;
      for (let i = 0; i < words.length && ok; i++) {
        const w = words[i], sing = w.replace(/s$/, '');
        if (w === 'basic') preds.push(o => o.def.supertypes.has('basic'));
        else if (w === 'legendary') preds.push(o => o.def.isLegendary);
        else if (w === 'nontoken') preds.push(o => !o.isToken);
        else if (w === 'attacking') preds.push(o => !!o.attacking);
        else if (w === 'untapped') preds.push(o => !o.tapped);
        else if (CARD_TYPES.has(sing)) preds.push(sing === 'permanent' ? () => true : sing === 'token' ? o => !!o.isToken : sing === 'creature' ? o => g.isCreature(o) : o => o.def.types.has(sing));
        else if (subWord(g, w)) { const sw = subWord(g, w); preds.push(o => o.def.subLc.includes(sw)); }
        else ok = false;
      }
      // Not types or subtypes: a card name ("Urza's Mine").
      if (!ok) { const nm = a.replace(/^an? /, ''); if (!g.knownNames || !g.knownNames.has(nm)) return null; tests.push(o => lc(o.def.name) === nm); }
      else tests.push(o => preds.every(p => p(o)));
    }
    let objs = g.bf.filter(o => (!other || o !== src) && tests.some(tf => tf(o)));
    if (pw) objs = objs.filter(o => g.isCreature(o) && cmp(g.chars(o).power, pw));
    if (kw) objs = objs.filter(o => g.hasKw(o, kw));
    const count = distinct ? new Set(objs.map(o => o.def.name)).size : objs.length;
    if (!cmp(count, { op, n })) return false;
  }
  return true;
}
function num(w) { return WORD_NUM[w] != null ? WORD_NUM[w] : (/^\d+$/.test(w) ? +w : null); }

// "+1/+1 for each artifact and/or enchantment you control" → how many.
function countPhrase(g, phrase, src) {
  const alts = phrase.split(/\s+and\/or\s+|\s+and\s+|\s+or\s+|,\s*/).map(w => w.trim().replace(/^(an?|other|each) /, '')).filter(Boolean);
  const tests = [];
  for (const a of alts) {
    const preds = [];
    for (const w of a.split(/\s+/)) {
      const sing = w.replace(/s$/, '');
      if (w === 'basic') preds.push(o => o.def.supertypes.has('basic'));
      else if (w === 'legendary') preds.push(o => o.def.isLegendary);
      else if (w === 'nontoken') preds.push(o => !o.isToken);
      else if (w === 'tapped') preds.push(o => !!o.tapped);
      else if (w === 'untapped') preds.push(o => !o.tapped);
      else if (w === 'attacking') preds.push(o => !!o.attacking);
      else if (w === 'other' || w === 'another') preds.push(o => o !== src);
      else if (CARD_TYPES.has(sing)) preds.push(sing === 'permanent' ? () => true : sing === 'token' ? o => !!o.isToken : sing === 'creature' ? o => o.def.isCreature : o => o.def.types.has(sing));
      else { const sw = subWord(g, w); if (!sw) return null; preds.push(o => o.def.subLc.includes(sw)); }
    }
    tests.push(o => preds.every(p => p(o)));
  }
  return tests.length ? g.bf.filter(o => tests.some(tf => tf(o))).length : null;
}

// Objects a filter ranges over (by its zone; battlefield by default).
function zoneOf(g, f, dflt) {
  const z = (f && f.zone) || dflt || 'battlefield';
  return g.you[z === 'stack' || z === 'command' ? 'battlefield' : z] || g.you.battlefield;
}
function select(g, f, src, ref, dfltZone) { return zoneOf(g, f, dfltZone).filter(o => matches(g, f, o, src, ref)); }

function sharesType(g, o, gy) {
  const mine = o.def.subLc; if (!mine.length) return false;
  const hit = x => x !== o && x.def.subLc.some(t => mine.includes(t));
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
const WORD_NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 };

/** Resolve an IR quantity to a number, or null when it cannot be read (caller skips + logs). */
function quantity(g, n, ctx, dflt) {
  if (!n) return dflt === undefined ? 1 : dflt;
  // Join forces: "starting with you, each player may pay any amount of mana … X is the total amount of mana paid this way"
  // (Minds Aglow): the payments are made once, as it resolves (Game#joinForces), before anything uses X.
  if (/\btotal amount of mana paid this way\b/i.test(String(n.formula || '')) || (n.kind === 'x' && !n.formula && ctx && /\bwhere x is the total amount of mana paid this way\b/i.test(ctx.abilityText || ''))) return ctx && g.joinForces ? g.joinForces(ctx) : null;
  if (n.kind === 'fixed') return n.value == null ? (dflt === undefined ? 1 : dflt) : n.value;
  // "For each opponent who does, …" written as a formula (Tempt with Reflections): the tempting offer's count (effects runList)
  if (/^for each opponents? who (?:does|do)$/i.test(String(n.formula || '').trim()) && ctx) return ctx.tempted || 0;
  // "X, where X is the number of creatures exiled this way" (Sunfall): what the effect before it removed (ctx.removedAll)
  if (/^(?:x,? (?:where x is )?)?the number of [a-z ]+ (?:destroyed|exiled|sacrificed) this way$/i.test(String(n.formula || '').trim()) && ctx && ctx.removedAll) return ctx.removedAll.length;
  // X on a permanent that was cast with X ("When this enters, create X tokens"): what was paid.
  if (n.kind === 'x' && !(ctx && ctx.x != null) && !n.formula && ctx && ctx.src && ctx.src.paidX != null) return ctx.src.paidX;
  // "Bolster X, where X is the number of cards in your hand" (Sunbringer's Touch): with no {X} to pay, X is the formula.
  // Likewise an activated ability with no {X} in its cost ("Sacrifice another creature: Draw X cards, where X is that creature's power").
  const noXCost = !!(n.formula && ctx && ((ctx.spell && ctx.src && ctx.src.def && ctx.src.def.cost && !ctx.src.def.cost.x)
    || (ctx.activated && ctx.abilityText && /:/.test(ctx.abilityText) && !/\{x\}/i.test(String(ctx.abilityText).split(':')[0]))));
  if (n.kind === 'x' && !noXCost && !(n.formula && !(ctx && ctx.x != null))) return ctx && ctx.x != null ? ctx.x : null;   // "X, where X is …" falls through to the formula
  if (n.kind === 'count') {
    const of = n.of || {};
    // "…for each card in target opponent's hand" (Jeska's Will): the hand of the player chosen as its target (effects
    // handCountKey); none chosen, or no longer a legal target, counts nothing.
    if (n.target && /^target_(opponent|player)$/.test(n.target.who || '') && of.zone === 'hand' && ctx && ctx.tpPick && ctx.tpPick.has(n)) {
      const p = ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
      if (!h || (p.opp && h.playerHexproof && h.playerHexproof())) return 0;
      return h.you.hand.filter(o => !of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase()))).length;
    }
    // Volo: "a card for each creature type noted for target permanent you control named Volo's Journal" — the types the
    // Journal noted (Game#cast), the fullest one of that name.
    { const vm = /^creature types? noted for (?:target )?permanent you control named (.+)$/i.exec(String(of.text || '').trim());
      if (vm && ctx && ctx.picked && ctx.picked.has(n)) { const j = ctx.picked.get(n).find(o => o.zone === 'battlefield'); return j ? (j.noted || []).length : 0; }   // the Journal it targeted
      if (vm) return g.bf.filter(o => lc(o.def.name) === lc(vm[1])).reduce((k, o) => Math.max(k, (o.noted || []).length), 0); }
    // "…for each permanent destroyed this way": what the effect before it removed.
    if (/\b(destroyed|exiled|sacrificed) this way\b/i.test(of.text || '') && ctx && ctx.removedAll) return ctx.removedAll.length;
    if (/^each opponent who can'?t discard a card$/i.test(of.text || '')) return (ctx && ctx.couldntDiscard) || 0;
    { const cm = /^([a-z+/0-9-]+) counters? on (?:this|it) ?([a-z]*)$/i.exec(String(of.text || '').trim()); if (cm && ctx && ctx.src) { const on = ctx.staticSrc && cm[2] && !/creature/i.test(cm[2]) ? ctx.staticSrc : ctx.src; return ((on.counters || {})[cm[1].toLowerCase()]) || 0; } }
    // "…the number of cards in your opponents' graveyards" (Consuming Aberration): the real graveyards at a table.
    if (g.table && of.zone === 'graveyard' && of.controller === 'opp') return g.livingOpps().reduce((a, p) => a + (p.game ? p.game.you.graveyard.filter(o => !of.types || !of.types.length || of.types.some(t => o.def.types.has(String(t).toLowerCase()))).length : 0), 0);
    // Sisay: "for each color among other legendary permanents you control".
    if (/^differently named lands you control$/i.test(String(of.text || '').trim())) return new Set(g.bf.filter(o => o.def.isLand || (g.isLandObj && g.isLandObj(o))).map(o => o.def.name)).size;   // All-Fates Scroll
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
    let k = select(g, of, ctx && ctx.src, ctx && ctx.evt && ctx.evt.obj).length;
    // "…for each creature on the battlefield": everyone's, at a table.
    if (g.table && of.all && !of.controller && (!of.zone || of.zone === 'battlefield')) k += g.foreignBf().filter(o => matches(g, of, o, ctx && ctx.src)).length;
    return k;
  }
  // "Add {R} for each card in target opponent's hand" filed as a formula (Rousing Refrain): the chosen player's hand (effects handCountKey)
  if (n.kind === 'variable' && n.target && /^for each card in target (opponent|player)'s hand$/i.test(String(n.formula || '').trim())) {
    const p = ctx && ctx.tpPick && ctx.tpPick.get(n), h = p && (p.self ? g : p.opp && !p.opp.dead && p.opp.game);
    return !h || (p.opp && h.playerHexproof && h.playerHexproof()) ? 0 : h.you.hand.length;
  }
  const f = lc(n.formula);
  const src = ctx && ctx.src;
  if (/^(?:for each time |the number of times )you'?ve cast your commander from the command zone this game$/.test(f.trim())) return g.you.commanderCasts || 0;
  if (/^(?:x, where x is )?the number of creatures in your party$|^for each creature in your party$/.test(f.trim())) return partySize(g);
  { const cc = /^(\w+) \+1\/\+1 counters? for each time you'?ve cast your commander from the command zone this game$/.exec(f.trim()); if (cc) return (WORD_NUM[cc[1]] || +cc[1] || 1) * (g.you.commanderCasts || 0); }   // The Swarmlord
  { const hx = /^half x, rounded (down|up)$/.exec(f.trim()); if (hx) { const x = ctx && ctx.x != null ? ctx.x : src && src.paidX != null ? src.paidX : null; if (x == null) return null; return hx[1] === 'down' ? Math.floor(x / 2) : Math.ceil(x / 2); } }
  // "+1/+1 for each +1/+1 counter on this Aura" (Nyxborn Hydra): the static's own source, an Aura or permanent.
  // "…for each corpse counter on this artifact" (Crowded Crypt, sacrificed as the cost): the last known counters (608.2h).
  { const fc = /^(?:[+-]\d+\/[+-]\d+ )?for each ([a-z+/0-9-]+) counter on this (aura|permanent|artifact|creature|enchantment|land|vehicle|equipment)$/.exec(f.trim()); if (fc && src) { const on = (ctx && ctx.staticSrc) || src; const cs = on.zone === 'battlefield' ? on.counters : (on.counters || on.lastCounters); return ((cs || {})[fc[1]]) || 0; } }
  if (/cards? in your hand/.test(f)) return g.you.hand.length;
  { const hm = /^half the number of ([a-z]+?)s? you control, rounded (down|up)$/.exec(f.trim()); if (hm) { const w = hm[1], k = g.bf.filter(o => o.def.subLc.includes(w) || (w === 'creature' && g.isCreature(o)) || o.def.types.has(w)).length; return hm[2] === 'down' ? Math.floor(k / 2) : Math.ceil(k / 2); } }
  if (/^(?:draw a card )?for each opponent who controls fewer creatures than you$/.test(f.trim())) { const mine = g.bf.filter(o => g.isCreature(o)).length; return g.table ? g.livingOpps().filter(p => p.game && p.game.bf.filter(o => p.game.isCreature(o)).length < mine).length : 0; }
  // Moraug: "+1/+0 for each time it has attacked this turn" — the creature being pumped.
  if (/for each time it has attacked this turn$/.test(f.trim())) { const o = (ctx && ctx.obj) || null; return o ? (o.attackedKey === g.turnKey ? o.attacksTurn || 0 : 0) : 0; }
  if (/card types among cards in your graveyard/.test(f)) return new Set(g.you.graveyard.flatMap(o => [...o.def.types])).size;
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
  { // "the greatest power among non-Human creatures you control"
    const gp = /^the greatest power among (?:non-([a-z]+) )?creatures you control$/.exec(f.trim());
    if (gp) return Math.max(0, ...g.bf.filter(o => g.isCreature(o) && !(gp[1] && o.def.subLc.includes(gp[1]))).map(o => g.chars(o).power));
  }
  if (/^(x, )?where x is the difference$/.test(f.trim()) && ctx && ctx.src && /starting life total/i.test(ctx.src.def.text || '')) return Math.max(0, 40 - g.you.life);   // Shadow of Mortality
  // "the number of Zombies sacrificed this way" (Empty the Laboratory): what the sacrifice before it took (effects sacrifice_forced).
  if (/^the number of [a-z ]+ sacrificed this way$/.test(f.trim()) && ctx && ctx.sacrificedAll) return ctx.sacrificedAll.length;
  if (/your life total/.test(f)) return g.you.life;
  if (/^(x, where x is )?the total power of (other )?creatures you control$/.test(f.trim())) return g.bf.filter(o => g.isCreature(o) && !(/other/.test(f) && o === src)).reduce((k, o) => k + Math.max(0, g.chars(o).power), 0);
  if (/^(x, where x is )?the total toughness of (other )?creatures you control$/.test(f.trim())) return g.bf.filter(o => g.isCreature(o) && !(/other/.test(f) && o === src)).reduce((k, o) => k + Math.max(0, g.chars(o).toughness), 0);
  if (/any number/.test(f)) return Infinity;
  if (/^one mana\b/.test(f.trim())) return 1;
  if (/\bthat (many|much)\b|damage dealt this way|the damage dealt/.test(f) && ctx && ctx.evt && ctx.evt.amount != null) return ctx.evt.amount;
  if (/^that spell'?s mana value$/.test(f.trim()) && ctx && ctx.evt && ctx.evt.obj) return ctx.evt.obj.def.mv || 0;
  // "the number of counters among creatures target player controls": you are the player with the counters.
  if (/^the number of counters among creatures (target player|you) controls?$/.test(f.trim())) return g.bf.filter(o => g.isCreature(o)).reduce((n, o) => n + Object.values(o.counters || {}).reduce((a, b) => a + b, 0), 0);
  // "equal to its power", read after it died: as it last was on the battlefield.
  if (/^(equal to )?(its|this creature'?s) power$/.test(f.trim()) && src && src.zone !== 'battlefield' && src.lastPower != null) return Math.max(0, src.lastPower);
  // "Discard your hand, then draw that many" — the count from the step before. Opponents' hands are unknown,
  // so "the greatest number a player discarded" is read as your own count (a lower bound).
  if (/\bthat many\b|greatest number of cards a player discarded/.test(f) && ctx && ctx.amount != null) return ctx.amount;
  if (/basic land types? among lands you control/.test(f)) return new Set(g.bf.filter(o => o.def.isLand).flatMap(o => o.def.subLc.filter(s => BASIC_TYPES.has(s)))).size;
  { const pcm = /^(?:for each|the number of) (experience|energy) counters? you have$/.exec(f.trim()); if (pcm) return ((g.you.pcounters || {})[pcm[1]]) || 0; }
  if (/^for each time (it|this spell|this creature|this artifact) was kicked$/.test(f.trim())) return (src && src.kicked) || 0;
  // Rumbling Aftershocks: "…equal to the number of times that spell was kicked" — the spell the trigger is about.
  if (/^(?:equal to )?the number of times that spell was kicked$/.test(f.trim())) { const sp = ctx && ctx.evt && ctx.evt.obj; return sp ? (sp.kicked || 0) : null; }
  let cm = /^(?:a card |1 |one )?for each ([a-z0-9+\/-]+) counter on (?:it|this [a-z]+|~|[a-z' ,]+)$/.exec(f.trim());
  if (cm && src) return (src.counters || {})[cm[1]] || 0;
  cm = /^twice x$/.exec(f.trim());
  if (cm) return ctx && ctx.x != null ? 2 * ctx.x : null;
  if (/(that card'?s|its|the revealed card'?s|the exiled card'?s) mana value/.test(f) && ctx && ctx.last && ctx.last[0]) return ctx.last[0].def.mv;
  // Mutate: "the number of times this creature has mutated".
  if (/^(?:x is )?the number of times (?:this creature|it|~) has mutated$/.test(f.trim())) { const o = ctx && ctx.src; return o && o.merged ? o.merged.length : 0; }
  // "the number of nonland cards milled this way" on a mill trigger: each card is its own event.
  if (/^(?:x is )?the number of (non-?land )?cards milled this way$/.test(f.trim()) && ctx && ctx.evt && ctx.evt.event === 'mill' && ctx.evt.obj) return /non-?land/.test(f) && ctx.evt.obj.def.isLand ? 0 : 1;
  if (/^all( of them)?$/.test(f.trim())) return Infinity;
  if (ctx && ctx.itsPower != null && /^its power$/.test(f.trim())) return ctx.itsPower;   // each of several creatures' own power, summed (repeat_for_each)
  // Station: "Tap another creature you control: put charge counters equal to its power on this Planet": "its" is the
  // creature tapped to pay (as it is now, else as it was tapped), not the land or artifact with the ability.
  if (/^(equal to )?its power$/.test(f.trim()) && ctx && ctx.costTapped && ctx.costTapped.length && !(src && g.isCreature(src))) {
    return ctx.costTapped.reduce((n, t) => n + (t.obj.zone === 'battlefield' && g.isCreature(t.obj) ? Math.max(0, g.chars(t.obj).power) : t.power), 0);
  }
  if (src && /(\bits|'s|this creature'?s?|~'s) power\b/.test(f) && !/greatest|total|equipped|enchanted|sacrificed|target/.test(f) && !(/\bthat creature'?s\b/.test(f) && ctx && ctx.sacrificed && ctx.sacrificed.zone !== 'battlefield')) return Math.max(0, g.chars(src).power);
  if (/number of creatures you control/.test(f)) return g.bf.filter(o => o.def.isCreature).length;
  if (/number of lands you control/.test(f)) return g.landCount();
  if (/number of artifacts you control/.test(f)) return g.bf.filter(o => o.def.types.has('artifact')).length;
  if (/number of opponents/.test(f)) return g.opps.filter(o => !o.dead).length;
  if (src && /^(this creature'?s?|its|~'s) toughness$/.test(f.trim())) return Math.max(0, g.chars(src).toughness);
  if (/creatures? that died this turn/.test(f)) return diedAll(g);   // any player's creatures (Mahadi, Emporium Master)
  if (/life (your opponents have|an opponent has|opponents have) lost this turn/.test(f)) return g.oppLossTurn || 0;
  if (/^(the )?damage dealt this way$|^that much$/.test(f.trim()) && ctx && ctx.amount != null) return ctx.amount;
  {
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
    // Devotion: mana symbols of that colour among the costs of your permanents ("that color": your best one).
    if ((q = /your devotion to (white|blue|black|red|green|that colou?r)/.exec(ft))) {
      const dev = c => g.bf.reduce((k, o) => k + ((o.def.cost && o.def.cost.pips) || []).filter(p => p.includes(c)).length, 0);
      return /that/.test(q[1]) ? Math.max(0, ...['W', 'U', 'B', 'R', 'G'].map(dev)) : dev(DEVOTION[q[1]]);
    }
    if ((q = /^(?:x, where x is )?(?:the number of |for each )?([a-z0-9+\/-]+) counters? on (?:this [a-z]+|it|~|[a-z' ,-]+)$/.exec(ft)) && src && !/^(a|an|the|one)$/.test(q[1])) return ((src.zone !== 'battlefield' && src.lastCounters ? src.lastCounters : src.counters) || {})[q[1]] || 0;   // left the battlefield ("When this creature dies, create X …", Chasm Skulker): as it last existed (608.2h)
    if (/^(the amount of )?mana spent to cast (it|this spell|this creature|that spell)$/.test(ft)) { const o = /that spell/.test(ft) && evt && evt.obj ? evt.obj : src; return o && o.manaSpent != null ? o.manaSpent : null; }
    if (/^the number of attacking creatures(?: you control)?$/.test(ft)) return g.bf.filter(o => o.attacking && g.isCreature(o)).length;   // Mishra, Claimed by Gix ("whenever you attack")
    if (/^the total power of attacking creatures$/.test(ft)) return ((g.combat && g.combat.attackers) || []).reduce((k, o) => k + Math.max(0, g.chars(o).power), 0);
    if (/^(?:for each |the number of )colou?rs? among permanents you control$/.test(ft)) return new Set(g.bf.flatMap(o => o.def.colors || [])).size;
    if (/^twice that (much|many)$/.test(ft)) { const v = ctx && ctx.amount != null ? ctx.amount : evt && evt.amount != null ? evt.amount : null; return v == null ? null : 2 * v; }
    if ((q = /^the sacrificed (?:creature|permanent)'?s (power|toughness|mana value)$/.exec(ft))) { const o = ctx && ctx.sacrificed; if (!o) return null; return q[1] === 'mana value' ? o.def.mv : q[1] === 'power' ? Math.max(0, o.lastPower != null ? o.lastPower : o.def.basePower || 0) : Math.max(0, o.def.baseToughness || 0); }
    // "…equal to the mana value of the discarded card" (Pyromancy): the card the cost discarded at random (Game#activate ctx.discarded).
    if (/^(equal to )?the mana value of the discarded card$/.test(ft)) { const d = ctx && ctx.discarded && ctx.discarded[0]; return d ? d.def.mv || 0 : null; }
    if (/^(equal to )?(that (permanent|creature|card|spell)'?s|its) mana value$/.test(ft)) { const o = (ctx && ctx.removed) || (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.discarded) || (evt && evt.obj) || null; if (o) return o.def.mv || 0; }
    if (/^the power of target creature you control$/.test(ft)) return Math.max(0, ...g.bf.filter(o => g.isCreature(o)).map(o => g.chars(o).power));
    if (/^the life that player lost this turn$/.test(ft)) { const os = evt && evt.opp ? [evt.opp] : g.livingOpps(); return Math.max(0, ...os.map(o => (o.lostKey === g.turnKey ? o.lostTurn : 0))); }
    if (/^(?:for each |the number of )cards? you'?ve drawn this turn$/.test(ft)) return g.you.drawnThisTurn || 0;
    // "life equal to that creature's toughness" (Righteous Valkyrie): the creature the trigger is about.
    // "Sacrifice another creature: Draw X cards, where X is that creature's power" (Shadowheart), "you may sacrifice another
    // creature. If you do, … X is that creature's power" (Disciple of Freyalise): the one sacrificed, as it last existed.
    if ((q = /^(?:equal to )?that creature'?s (power|toughness)$/.exec(ft)) && ctx && ctx.sacrificed && ctx.sacrificed.zone !== 'battlefield') { const o = ctx.sacrificed; return Math.max(0, q[1] === 'power' ? (o.lastPower != null ? o.lastPower : o.def.basePower || 0) : (o.lastToughness != null ? o.lastToughness : o.def.baseToughness || 0)); }
    if ((q = /^(?:equal to )?that creature'?s (power|toughness)$/.exec(ft)) && evt && evt.obj) { const o = evt.obj, h = o.home || (o.oppOwned ? null : g); const ch = h && o.zone === 'battlefield' ? h.chars(o) : { power: o.def.basePower || 0, toughness: o.def.baseToughness || 0 }; return Math.max(0, ch[q[1]]); }
    if (/^the number of cards put into (their|your) graveyard from anywhere this turn$/.test(ft)) { const h = /their/.test(ft) && g.thatOpp && g.thatOpp.game ? g.thatOpp.game : g; return h.gyInKey === h.turnKey ? h.gyInTurn || 0 : 0; }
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
    if (/^the result of a d20 roll$/.test(ft)) return 1 + Math.floor(g.rng() * 20);
    // "Roll a d20. You create a number of … equal to the result" (Ancient Gold Dragon): the roll just made (rollDiceN keeps it).
    if (/^(?:a number of [^,]*?)?(?:equal to )?the result(?: of (?:that|the) roll)?$/.test(ft) && ctx && ctx.dice && ctx.dice.length) return ctx.dice.reduce((a, b) => Math.max(a, b), 0);
    { const eo = /^for each (even|odd) result$/.exec(ft); if (eo) return ctx && ctx.dice ? ctx.dice.filter(r => (r % 2 === 0) === (eo[1] === 'even')).length : 0; }
    if (/^x, where x is less than or equal to the amount of life you gained$/.test(ft) && evt && evt.amount != null) return evt.amount;
    if (/^(x, where x is )?the amount of life you gained$/.test(ft) && evt && evt.amount != null) return evt.amount;
    if (/^(for each |the number of )(other )?(enchantment|artifact|creature|land)s? on the battlefield$/.test(ft)) {
      const w = /(enchantment|artifact|creature|land)/.exec(ft)[1], other = /other/.test(ft);
      return g.bf.concat(g.foreignBf()).filter(o => (w === 'creature' ? g.isCreature(o) : o.def.types.has(w)) && !(other && o === src)).length;
    }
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
  let m = /^devotion_(?:to_)?([a-z]+)$/.exec(name);
  if (m && DEVOTION[m[1]]) { const c = DEVOTION[m[1]]; return bf.reduce((s, o) => s + o.def.cost.pips.filter(p => p.includes(c)).length, 0); }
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
function extraSubs(g, obj) {
  const d = obj.def, out = [];
  if (d._selfSubs === undefined) {
    d._selfSubs = [];
    for (const rec of d.statics || []) for (const e of rec.a.effects || []) if (e.op === 'change_type' && e.condition && e.becomes && e.becomes.in_addition && !(e.becomes.types || []).length && (e.becomes.sub || []).length && /^as long as this creature\b/i.test(e.condition.text || '')) d._selfSubs.push({ cond: e.condition, subs: e.becomes.sub.map(lc) });
  }
  if (obj.zone === 'battlefield') for (const x of d._selfSubs) if (condition(obj.home || g, x.cond, { src: obj, obj }) === true) out.push(...x.subs);
  if (obj.zone !== 'battlefield' && offBfCreature(d)) out.push(offBfCreature(d).sub);
  // "…becomes a Demon in addition to its other types" (Clavileño): effects change_type, on this object while it stays.
  if (obj.addedSubs && obj.zone === 'battlefield') { const T = (obj.home || g).table, now = T ? T.turnId() : (obj.home || g).turnKey;
    for (const x of obj.addedSubs) if (x.entry === (obj.bfEntries || 0) && (x.until == null || x.until === now)) out.push(x.sub); }
  // "… loses all abilities, becomes a Coward in addition to its other types …" (Curious Colossus): effects.js change_type sets obj.neutered.sub.
  if (obj.neutered && obj.neutered.sub && obj.zone === 'battlefield') out.push(...obj.neutered.sub);
  { const yc = yourTurnCreature(d); if (yc && obj.zone === 'battlefield' && condition(obj.home || g, yc.cond, { src: obj }) === true) out.push(yc.sub); }
  if (d.isLand) { const h = obj.home || g; const r = h.rules && h.rules(); if (r && r.landSubs && r.landSubs.length) out.push(...r.landSubs); }
  return out;
}
/** A permanent's creature/land subtypes as they are now: printed, less one a text change replaced (New Blood), plus the added ones. */
function subsOf(g, obj) {
  const lt = obj.mods && obj.zone === 'battlefield' ? obj.mods.find(m => m.landType) : null;
  if (lt && obj.def.isLand) return [lt.landType];                 // 305.7: it is the chosen basic land type and no other land type
  const d = obj.def, sw = obj.subSwap, base = sw ? d.subLc.filter(s => s !== sw.from) : d.subLc, ex = extraSubs(g, obj);
  return ex.length ? base.concat(ex) : base;
}
function hasSub(g, obj, s) { return subsOf(g, obj).includes(s); }
/** "You control a commander" (903.3): any player's commander on the battlefield under your control (a borrowed one too). */
function controlsCommander(g) {
  return g.bf.some(o => o.zone === 'battlefield' && !o.phasedOut && (o.isCommander || !!(o.stolen && o.stolen.card && o.stolen.card.isCommander)));
}
function condition(g, cond, ctx) {
  if (!cond) return true;
  const src = ctx && ctx.src;
  const metric = lc(cond.metric).replace(/\s+/g, '');
  const mm = /^([a-z0-9_+\/]+)(>=|<=|==|=|>|<)(\d+)$/.exec(metric);
  if (mm) { const v = metricValue(g, mm[1], src, ctx); if (v != null) return cmp(v, { op: mm[2] === '==' ? '=' : mm[2], n: +mm[3] }); }
  const t = lc(cond.text).trim().replace(/[.,]$/, '');
  if (/^(you may|may )/.test(t) || t === 'may') return true;
  // "As long as equipped/enchanted creature is legendary, it has hexproof" (Champion's Helm, Gimli's Axe, Combat Research): the host now
  if (/^(?:as long as )?(?:equipped|enchanted) creature is legendary$/.test(t)) { const h = src && src.attachedTo; return !!(h && h.zone === 'battlefield' && h.def.supertypes && h.def.supertypes.has('legendary')); }
  // Slaughter the Strong: the choice itself (effects.js sacrifice_forced makes it), not a condition
  if (/^each player chooses any number of creatures they control with total power \d+ or less$/.test(t)) return true;
  if (/^if this spell'?s (freerunning|harmonize|impending) cost was paid$/.test(t)) return !!(src && src.castMode === /^if this spell'?s (\w+)/.exec(t)[1]);   // K7b (Game#cast: obj.castMode)
  if (/^(?:then )?if (?:this spell|it|this creature|[a-z][a-z' ,-]*?) (?:was|is) bargained$/.test(t) || /^if it'?s bargained$/.test(t)) return !!(src && src.bargained);   // 702.166b
  // Threshold and its kin: "as long as there are seven or more cards in your graveyard" (Werebear), "… four or more
  // permanent cards" / "… three or more Lesson cards" / "… four or more historic cards", "… no cards in your graveyard",
  // "… five or more mana values among cards in your graveyard" (Hedge Whisperer).
  { const gy = /^(?:(?:activate )?(?:only )?(?:if|as long as) )?there are (no|\w+)(?: or more)? ((?:[a-z-]+(?: and\/or [a-z-]+)? )*?)cards in your graveyard$/.exec(t);
    if (gy && (gy[1] === 'no' || num(gy[1]) != null)) {
      const ws = gy[2].trim() ? gy[2].trim().split(/ and\/or | /) : [];
      const one = (o, w) => w === 'permanent' ? o.def.isPermanent : w === 'historic' ? (o.def.isLegendary || o.def.types.has('artifact') || o.def.subtypes.includes('Saga'))
        : w === 'nonland' ? !o.def.isLand : o.def.types.has(w) || o.def.subLc.includes(w) || o.def.subLc.includes(w.replace(/s$/, ''));
      const n = g.you.graveyard.filter(o => !ws.length || (/ and\/or /.test(gy[2]) ? ws.some(w => one(o, w)) : ws.every(w => one(o, w)))).length;
      return gy[1] === 'no' ? n === 0 : n >= num(gy[1]);
    } }
  { const mv = /^(?:(?:if|as long as) )?there are (\w+) or more mana values among cards in your graveyard$/.exec(t);
    if (mv && num(mv[1]) != null) return new Set(g.you.graveyard.map(o => o.def.mv || 0)).size >= num(mv[1]); }
  // Henry Wu: "If the exploited creature had power 3 or greater" — its last known power, kept on the 'exploits' event (EXPLOIT_REC).
  { const ex = /^if the exploited creature had (power|toughness) (\d+) or (greater|less)$/.exec(t);
    if (ex && ctx && ctx.evt && ctx.evt.event === 'exploits') { const v = ctx.evt[ex[1] === 'power' ? 'otherPower' : 'otherToughness']; return v != null && (ex[3] === 'greater' ? v >= +ex[2] : v <= +ex[2]); } }
  { const nm = /^(?:if )?([a-z]+) (?:was|is) chosen$/.exec(t); if (nm && src && src.def._named && src.def._named.includes(nm[1])) return src.chosenMode === nm[1]; }   // the Sieges: Game#active
  // Meld (Mishra, Claimed by Gix): never without the other half attacking; with it, not modelled (null: logged).
  { const md = /^if (.+?) and a creature named (.+?) are attacking, and you both own and control them$/.exec(t); if (md) return g.bf.some(o => lc(o.def.name) === md[2] && o.attacking) ? null : false; }
  // Kaito, Bane of Nightmares: "During your turn, as long as Kaito has one or more loyalty counters on him".
  if (/^during your turn, as long as [a-z ,'-]+ has one or more loyalty counters on (?:him|her|it|them)$/.test(t)) { const o = src; const mine = g.table ? g.table.active === g : g.phase !== 'opp'; return !!o && mine && ((o.counters || {}).loyalty || 0) > 0; }
  if (/^during their turn$/.test(t) && ctx && ctx.evt && ctx.evt.opp) return !!(g.table && ctx.evt.opp.game && g.table.active === ctx.evt.opp.game);   // "whenever an opponent casts a spell during their turn"
  if (/^(unless|if) it escaped$/.test(t)) { const o = (ctx && ctx.obj) || src; return /^unless/.test(t) ? !(o && o.escaped) : !!(o && o.escaped); }   // Uro
  if (/^(?:clash with an opponent\. )?if you win(?: the clash)?$/.test(t) && src && src.def.keywords.has('clash')) return g.clash(ctx || {});   // Game#clash
  // "Then discard a card unless you attacked this turn" (Chart a Course): did this player attack this turn?
  { const am = /^(unless|if) you attacked(?: with (?:a|one or more) creatures?)? this turn$/.exec(t); if (am) { const did = !!g.attackedThisTurn; return am[1] === 'unless' ? !did : did; } }
  // "Whenever a player casts their second spell each turn" (Ledger Shredder, Hearthborn Battler) / "whenever you cast your
  // second spell each turn" (Cosmogrand Zenith): the cast_spell event's own count for its caster.
  { const sm = /^whenever (a player casts their|you cast your|an opponent casts their) (second|third) spell each turn$/.exec(t);
    if (sm && ctx && ctx.evt && ctx.evt.index != null) { const want = sm[2] === 'second' ? 2 : 3; if (sm[1].startsWith('you') && ctx.evt.controller !== 'you') return false; if (sm[1].startsWith('an opponent') && ctx.evt.controller === 'you') return false; return ctx.evt.index === want; } }
  // "If that creature is a Bird, Frog, Otter, or Rat" (Splash Portal): the creature the effect before it was about.
  // ("if it was kicked" is the spell's kicker, read below: Roost of Drakes)
  { const tm = !/^if (?:that creature|it) (?:is|was) kicked$/.test(t) && /^if (?:that creature|it) (?:is|was) (?:an? )?((?:[a-z-]+, )*[a-z-]+,? (?:or|and) (?:an? )?[a-z-]+|[a-z-]+)$/.exec(t);
    // (after a blink — Splash Portal — it is the permanent that came back, as it is now; nothing came back: it is none of them)
    if (tm && ctx && ctx.blinked) { const o = ctx.blinked.find(x => x.zone === 'battlefield'); if (!o) return false; const ws = tm[1].split(/,? (?:or|and) |, /).map(w => w.replace(/^an? /, '').trim()); return ws.some(w => hasSub(o.home || g, o, w) || o.def.types.has(w)); }
    if (tm && ctx) { const o = (ctx.last && ctx.last[0]) || (ctx.aimed && ctx.aimed[0]) || (ctx.evt && ctx.evt.obj) || null; if (o && o.def) { const ws = tm[1].split(/,? (?:or|and) |, /).map(w => w.replace(/^an? /, '').trim()); return ws.some(w => o.def.subLc.includes(w) || o.def.types.has(w)); } } }
  // "As long as it's equipped" (Merry, Esquire of Rohan): the source wears an Equipment.
  if (src && /^as long as (?:it'?s|this creature is|~ is) equipped$/.test(t)) return src.zone === 'battlefield' && (src.home || g).bf.some(o => o.attachedTo === src && o.def.isEquipment);
  // "If Jor Kadeen's power is 4 or greater" / "if its power is …": the source's own power.
  { const pm = src && /^(?:if|as long as) (.+?)(?:'s|’s)? power is (\w+) or (greater|less)$/.exec(t);
    // (a non-creature's "its" — Tribute to the World Tree — is the creature its trigger is about: that one's power, below)
    const evo = ctx && (ctx.obj || (ctx.evt && ctx.evt.obj)), itsOther = pm && pm[1] === 'its' && !src.def.isCreature && evo && evo !== src;
    if (pm && num(pm[2]) != null && !itsOther) { const who = pm[1], nm = lc(src.def.name); if (who === 'its' || who === 'this creature' || who === '~' || nm === who || nm.split(',')[0] === who) { const p = (src.home || g).chars(src).power; return pm[3] === 'greater' ? p >= num(pm[2]) : p <= num(pm[2]); } } }
  {
    const about0 = (ctx && ctx.obj) || (ctx && ctx.evt && ctx.evt.obj) || null;
    const last0 = (ctx && ctx.last && ctx.last[0]) || null;
    if (/^(if|as long as) you'?ve completed a dungeon$/.test(t)) return (g.dungeonsDone || 0) > 0;
    if (/^the first card you foretell each turn$/.test(t)) return g.foretellKey !== g.turnKey;
    // Madness: "if it has madness" (Anje), "if this spell's / its madness cost was paid".
    if (/^if it has madness$/.test(t)) { const o = about0; return !!(o && o.def.alternative.some(a => a.name === 'madness')); }
    if (/^if (this spell'?s|its) madness cost was paid$/.test(t)) { const o = (ctx && ctx.src) || about0; return !!(o && o.castMode === 'madness'); }
    if (/^one or more cards are put into exile from your hand\b/.test(t)) return true;
    if (/^whenever the ring tempts you$/.test(t)) return true;   // the trigger's alias (ring_tempts) is the condition
    if (/^(?:whenever this creature )?mutates$/.test(t)) return true;   // the trigger's alias (mutates) is the condition
    if (/^if it has mutate$/.test(t)) { const o = about0; return !!(o && (o.def.alternative.some(a => a.name === 'mutate') || o.def.keywords.has('mutate'))); }   // read by the trigger's alias (exiled_from_hand)
    // Gift: promised (or not) as the spell was cast (Game#cast, pilot.chooseGift).
    if (/^(?:you may promise an opponent a gift as you cast this spell\. if you do|if the gift was promised|if the gift wasn'?t promised)$/.test(t)) { const s = ctx && ctx.src; const p = !!(s && s.gift); return /wasn'?t/.test(t) ? !p : p; }
    if (/^for each target beyond the first$/.test(t)) return false;
    // Stormscale Anarch: "If the discarded card was multicolored" (the card its cost discarded at random).
    { const dm = /^if the discarded card was (multicolou?red|monocolou?red|colou?rless)$/.exec(t);
      if (dm) { const d = ctx && ctx.discarded && ctx.discarded[0]; if (!d) return false; const n = g.colorCount(d); return /^multi/.test(dm[1]) ? n > 1 : /^mono/.test(dm[1]) ? n === 1 : n === 0; } }
    // Wonderscape Sage: "Then discard a card unless that land had a nonbasic land type" (the land its cost returned, as it was on the battlefield).
    if (/^unless that land had a nonbasic land type$/.test(t)) { const r = ctx && ctx.returnedLand; if (!r) return null; return !r.nonbasic; }
    // Grab the Prize: "If the discarded card wasn't a land card" — the card discarded to cast it (or by the clause before).
    { const dc = /^if the discarded card (was|wasn'?t) an? (land|creature|nonland) card$/.exec(t);
      if (dc) { const xs = (ctx && ctx.discarded && ctx.discarded.length ? ctx.discarded : (src && src.discardedFor)) || []; if (!xs.length) return false;
        const is = o => dc[2] === 'nonland' ? !o.def.isLand : o.def.types.has(dc[2]); return dc[1] === 'was' ? xs.some(is) : !xs.some(is); } }
    // Goro-Goro: "Activate only if you control an attacking modified creature" (counters, Equipment, or your Auras on it).
    if (/^(?:activate only )?if you control an attacking modified creature$/.test(t)) return g.bf.some(o => o.attacking && g.isCreature(o) && g.isModified(o));
    if (/^(attacking|blocking)$/.test(t) && ctx && ctx.obj) return t === 'attacking' ? !!ctx.obj.attacking : !!ctx.obj.blocking;   // "Attacking Elves you control have …": the creature it covers
    if (/^unless you control a legendary creature$/.test(t)) return !g.bf.some(o => o !== (src || null) && g.isCreature(o) && o.def.isLegendary);   // Mines of Moria: the tap applies unless one is there
    if (/^unless it'?s your turn$/.test(t)) return g.table ? g.table.active !== g : g.phase === 'opp';   // "enters tapped unless it's your turn"
    // Phelia: "If it entered under your control" — the card just returned is on your battlefield.
    if (/^if it entered under your control$/.test(t)) { const o = ctx && ctx.last && ctx.last[0]; return !!o && o.zone === 'battlefield' && (o.home || g) === g && g.bf.includes(o); }
    // Adapt N (701.46a): "If this creature has no +1/+1 counters on it, put N +1/+1 counters on it."
    { const hn = src && /^if (?:this creature|it) has no ([+-]\d\/[+-]\d|[a-z]+) counters on it$/.exec(t); if (hn) return !(((src.counters || {})[hn[1]] || 0) > 0); }
    // "If Denry Klin has counters on it" / "if The Ozolith has counters on it": this permanent, a counter of any kind.
    { const hn = src && /^if (.+?) has (?:one or more )?counters on it$/.exec(t); const nm = String((src && src.def && src.def.name) || '').toLowerCase();
      if (hn && (hn[1] === nm || hn[1] === nm.split(',')[0] || /^(?:it|this [a-z]+)$/.test(hn[1]))) return Object.values(src.counters || {}).some(v => v > 0); }
    { const hc = /^if (it|this creature) (has|doesn'?t have) an? ([a-z+\/0-9-]+) counter on it$/.exec(t);
      if (hc && src) { const n = ((src.counters || {})[hc[3]] || 0) > 0; return hc[2] === 'has' ? n : !n; } }
    if (/^if an ability of an artifact, creature, or planeswalker is countered this way$/.test(t)) return !!(ctx && ctx.counteredFrom);   // effects counter_spell
    if (/^each player who drew a card this way$/.test(t)) return true;   // effects gain_life: the players ctx.drewWho names
    if (/^for as long as it has an? [a-z]+ counter on it$/.test(t) && ctx && ctx.vowed) return true;
    { const nc = /^as long as (?:this creature|it) has ([a-z]+|\d+) or more counters on it$/.exec(t); if (nc && num(nc[1]) != null) { const o = (ctx && ctx.obj) || src; return !!o && Object.values(o.counters || {}).reduce((k, v) => k + (v > 0 ? v : 0), 0) >= num(nc[1]); } }   // Hero of Bretagard: counters of every kind   // effects restriction: Game#mayAttackAt   // effects gain_life: the players ctx.drewWho names
    if (/^if both targets are still legal as this ability resolves$/.test(t)) return true;
    if (/^if an? (creature|permanent|artifact|enchantment) is destroyed this way$/.test(t)) return !!(ctx && ctx.removed);
    if (/^each (?:player|opponent) who can'?t$/.test(t)) return !!(ctx && ctx.couldntWho && ctx.couldntWho.length);   // effects discard: the players ctx.couldntWho names
    if (/^if your life total is less than your starting life total$/.test(t)) return g.you.life < 40;
    if (/^whenever you (water|earth|fire|air)bend\b/.test(t)) return true;
    if (/^if you'?ve done all four this turn$/.test(t)) return g.bentAll();
    if (/^delirium$/.test(t)) return new Set(g.you.graveyard.flatMap(o => [...o.def.types])).size >= 4;
    if (/^whenever you copy an? (instant |instant or sorcery )?spell$/.test(t)) return false;      // fired by the copy itself (effects.copy_spell)
    // Bestow cards: "as long as this permanent is a creature" (Triton Wavebreaker), "if this permanent is an Aura" (Erebos's Emissary).
    if (/^(?:if|as long as) this permanent is a creature$/.test(t) && src) return src.zone === 'battlefield' && (src.home || g).isCreature(src);
    if (/^(?:if|as long as) this permanent is an aura$/.test(t) && src) return src.zone === 'battlefield' && !!src.def.isAura;
    { const m = /^if ([a-z' ,-]+) is (un)?tapped$/.exec(t); if (m && src && (/^(this creature|this permanent|it)$/.test(m[1]) || lc(src.def.name).startsWith(m[1]))) return !!src.tapped === !m[2]; }
    // Rendmaw: "whenever you play or cast a card with two or more card types".
    if (/^a card with two or more card types$/.test(t)) return !!(about0 && about0.def && about0.def.types && [...about0.def.types].filter(x => /^(artifact|creature|enchantment|land|instant|sorcery|planeswalker|battle|kindred)$/.test(x)).length >= 2);
    { // Kozilek: "if you have fewer than seven cards in hand"
      const m = /^if you have (fewer|more) than (\w+) cards in (?:your )?hand$/.exec(t);
      if (m && num(m[2]) != null) return m[1] === 'fewer' ? g.you.hand.length < num(m[2]) : g.you.hand.length > num(m[2]);
    }
    { // "if that card's mana value is less than or equal to the number of experience counters you have"
      const m = /^if that card'?s mana value is (less than or equal to|less than|greater than or equal to|greater than|equal to) the number of (\w+) counters you have$/.exec(t);
      if (m) {
        const c = ctx && (ctx.chosen || (ctx.last && ctx.last[0])); if (!c) return null;
        const n = ((g.you.pcounters || {})[m[2]]) || 0, v = c.def.mv;
        return m[1] === 'less than or equal to' ? v <= n : m[1] === 'less than' ? v < n : m[1] === 'greater than or equal to' ? v >= n : m[1] === 'greater than' ? v > n : v === n;
      }
    }
    { // Coin flips: one flip (or "flip until you lose a flip", stopping at two wins) per resolution; Krark's Thumb makes a win 3 in 4.
      const t1 = t.replace(/^flip a coin\.\s*/, '');      // Tide of War: the flip and the first branch's "if" in one condition
      const m = /^if you (win|lose) (?:the|a|that) (?:coin )?flip$/.exec(t1) || /^if you win (one|two|three) or more (?:coin )?flips$/.exec(t1);
      if (m && ctx) {
        if (!ctx.coin) flipCoins(g, ctx, src);
        if (m[1] === 'lose') return ctx.coin.lost;
        if (m[1] === 'win') return !ctx.coin.lost;
        return !ctx.coin.lost && ctx.coin.w >= num(m[1]);
      }
    }
    if (t === 'otherwise') return !(ctx && ctx.prevDid);
    // A d20 result table: "1—14 | …", "15—20 | …". One roll for the whole ability.
    const dm = /^(\d+)\s*[—–-]\s*(\d+)$/.exec(t) || /^(\d+)$/.exec(t);
    if (dm && ctx && (/—|–|-/.test(t) || (ctx.d20 != null && !dm[2]) || /\bd20\b/i.test(ctx.abilityText || (ctx.src && ctx.src.def.text) || ''))) { if (!dm[2]) dm[2] = dm[1]; if (ctx.d20 == null) { ctx.d20 = 1 + Math.floor(g.rng() * 20); g.note('    rolled ' + ctx.d20); if (g.emit) g.emit('die_roll', { amount: ctx.d20, controller: 'you' }); } return ctx.d20 >= +dm[1] && ctx.d20 <= +dm[2]; }
    // "If it's a Mount", "if that enchantment is an Aura", "if the token is an Aura", "if equipped creature is a Vampire".
    let sm = /^if (it'?s|it is|that (?:creature|card|enchantment|permanent|artifact|token|spell) is|the token is|equipped creature is|enchanted creature is) an? ([a-z]+)$/.exec(t);
    // (after a blink — Essence Flux's "If it's a Spirit" — it is the permanent that came back, as it is now)
    if (sm && ctx && ctx.blinked && /^it/.test(sm[1])) { const o = ctx.blinked.find(x => x.zone === 'battlefield'); return !!o && (hasSub(o.home || g, o, sm[2]) || o.def.types.has(sm[2])); }
    if (sm) {
      // "Target creature you control gains deathtouch … If it's a Vampire, put a +1/+1 counter on it" (Sorin, Imperious
      // Bloodlord): with no event object and nothing just handled, "it" is the one object this ability targeted.
      const aimed0 = (() => { if (!ctx || !ctx.picked) return null; const os = [...new Set([...ctx.picked.values()].flat().filter(o => o && o.def))]; return os.length === 1 ? os[0] : null; })();
      const who = /equipped|enchanted/.test(sm[1]) ? (src && src.attachedTo) : (/token/.test(sm[1]) ? last0 : about0 || last0 || (/^it/.test(sm[1]) ? aimed0 : null) || src);
      // a permanent's current subtypes (hasSub: types it gained or swapped count), a card's printed ones
      if (who) return (who.zone === 'battlefield' ? hasSub(who.home || g, who, sm[2]) : who.def.subLc.includes(sm[2])) || who.def.types.has(sm[2]);
      if (/equipped|enchanted/.test(sm[1])) return false;
      // "If the token is an Aura" (Yenna) when no token was created: there is no token, so it is not one.
      if (/token/.test(sm[1]) && ctx && !ctx.announcing) return false;
    }
    // "If you sacrificed a creature this way", "if you exiled a land card this way", "when you discard a nonland card this way".
    sm = /^(?:if|when) (?:you|an? [a-z]+ card was|a [a-z]+ was) ?(?:sacrificed|exiled|discard(?:ed)?|put|cast|milled|destroyed)? ?(?:an?|one or more)? ?(non)?([a-z]+)?(?: card| spell| cards)? .*this way$/.exec(t);
    if (sm && ctx) {
      if (!ctx.prevDid) return false;
      const w = sm[2];
      if (!w || !last0 || !/^(creature|land|artifact|enchantment|instant|sorcery|planeswalker|permanent)$/.test(w)) return !!ctx.prevDid;
      const has = w === 'permanent' ? last0.def.isPermanent : last0.def.types.has(w);
      return sm[1] ? !has : has;
    }
    if (/^if (they|that player|he or she) (don'?t|doesn'?t)\b/.test(t)) return !(ctx && ctx.prevDid);
    if (/^if you control a commander as you cast this spell$/.test(t)) return controlsCommander(g);
    // "If you control a commander, you may cast this spell without paying its mana cost" (Deflecting Swat; 903.3d: a commander on your battlefield)
    if (/^if you control a commander$/.test(t)) return controlsCommander(g);
    // "if an opponent has cast a blue or black spell this turn" (Veil of Summer): Game#noteFlashCast keeps each player's casts by colour
    { const m = /^if an opponent has cast an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spell this turn$/.exec(t);
      if (m) { if (!g.table) return false; const L = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, now = g.table.turnId(); return g.table.games.some(h => h !== g && [m[1], m[2]].filter(Boolean).some(c => (h.castKinds || {})['colour:' + L[c] + ':' + now])); } }
    // "if you control a green or blue permanent" (Hungering Yeti), "if you control a permanent with flash" (Mutual Destruction)
    { const m = /^if you control an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? permanent$/.exec(t);
      if (m) { const L = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, cs = [m[1], m[2]].filter(Boolean).map(c => L[c]); return g.bf.some(o => cs.some(c => (g.colorsOf ? g.colorsOf(o) : o.def.colors || []).includes(c))); } }
    { const m = /^if you control an? (permanent|creature) with (flash|flying|haste|trample|deathtouch|lifelink|vigilance|reach|menace|defender)$/.exec(t);
      if (m) return g.bf.some(o => (m[1] === 'permanent' || g.isCreature(o)) && (m[2] === 'flash' ? o.def.keywords.has('flash') : g.hasKw(o, m[2]))); }
    sm = /^if an opponent was dealt (\d+) or more damage this turn$/.exec(t);
    if (sm) return g.opps.some(o => (o.lostKey === g.turnKey ? o.lostTurn : 0) >= +sm[1]);
    if (/^if it entered untapped$/.test(t) && about0) return !about0.tapped;
    // "if no mana was spent to cast it" (Boromir): the spell's mana paid as it was cast (Game#cast sets obj.manaSpent: mana only,
    // Phyrexian pips paid with life excluded); a {0} spell, one cast without paying its mana cost, or one paid with life alone.
    if (/^if no mana was spent to cast (it|that spell)$/.test(t)) return !!(about0 && (about0.castFree || (about0.manaSpent != null && about0.manaSpent === 0 && (about0.zone === 'stack' || about0.wasCast))));
    if (/^if none of them were cast or no mana was spent to cast them$/.test(t) && about0) return !about0.wasCast || !!about0.castFree;
    sm = /^(?:whenever )?you draw your (first|second|third|fourth|fifth|sixth) card each turn$/.exec(t);
    if (sm && ctx && ctx.evt) return ctx.evt.index === { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }[sm[1]];
    if (/^if a creature card was put into your graveyard from anywhere this turn$/.test(t)) return g.gyCreatureKey === g.turnKey;
    sm = /^if you sacrificed an? ([a-z]+) this turn$/.exec(t);
    if (sm) return !!(g.sacTurn && g.sacTurn.key === g.turnKey && (g.sacTurn.words.has(sm[1]) || sm[1] === 'permanent'));
    sm = /^if you attacked with creatures with total power (\d+) or greater this combat$/.exec(t);
    if (sm) return !!g.combat && (g.combat.attackers || []).reduce((n, o) => n + Math.max(0, g.chars(o).power), 0) >= +sm[1];
    sm = /^(?:activate only )?if you attacked with (\w+) or more creatures this turn\.?$/.exec(t);
    if (sm && num(sm[1]) != null) return (g.attackersKey === g.turnKey ? g.attackersTurn : 0) >= num(sm[1]);
    if (/^if it'?s attacking the player with the most life or tied for most life$/.test(t)) {
      const p = src && g.attackPlan && g.attackPlan.get(src);
      return !!p && p.life >= Math.max(g.you.life, ...g.livingOpps().map(x => x.life));
    }
    sm = /^(?:if|as long as) (?:this [a-z]+|it|~) has (fewer|less|more) than (\w+) ([a-z0-9+\/-]+) counters? on it$/.exec(t);
    if (sm && src && num(sm[2]) != null) { const v = (src.counters || {})[sm[3]] || 0; return sm[1] === 'more' ? v > num(sm[2]) : v < num(sm[2]); }
    sm = /^as long as the top card of your library is an? ([a-z]+) card$/.exec(t);
    if (sm) { const c = g.you.library[0]; return !!c && (c.def.subLc.includes(sm[1]) || c.def.types.has(sm[1])); }
    if (/^(?:as long as|if) (this creature|it) is monstrous$/.test(t)) return !!(src && src.monstrous);
    if (/^if (this creature|it) (isn'?t|is not) monstrous$/.test(t)) return !(src && src.monstrous);
    sm = /^as long as an opponent controls an? ([a-z]+)$/.exec(t);
    if (sm) return g.foreignBf().some(o => o.def.types.has(sm[1]) || o.def.subLc.includes(sm[1]));
    if (/^during each of your turns$/.test(t)) return myTurn(g);
    sm = /^during your turn, as long as [a-z' ,-]+ has one or more ([a-z]+) counters on (him|her|it|them)$/.exec(t);
    if (sm && src) return g.phase !== 'opp' && ((src.counters || {})[sm[1]] || 0) > 0;
    if (/^during each other player'?s untap step$/.test(t)) return false;                    // done by the untap step itself (Game._othersUntap)
    if (/^as long as (this creature|it) is paired with another creature$/.test(t)) return !!(src && src.pairedWith && src.pairedWith.zone === 'battlefield' && src.zone === 'battlefield');
    { const tp = /^if creatures you control have total power (\d+) or greater$/.exec(t); if (tp) return g.bf.filter(o => g.isCreature(o)).reduce((k, o) => k + Math.max(0, g.chars(o).power), 0) >= +tp[1]; }
    if (/^as long as (it'?s|this creature is) (blocking or blocked by|paired with)\b/.test(t)) return false;
  }
  {
    const ev = (ctx && ctx.evt) || {}, eo = ev.obj || null, T = g.table;
    // Leaving the battlefield "without dying": anywhere but a graveyard (Dour Port-Mage).
    if (/^without dying$/.test(t)) return ev.to ? ev.to !== 'graveyard' : null;
    if (/^is put into a graveyard from the battlefield$/.test(t)) return ev.to ? ev.to === 'graveyard' : null;
    // Path of Ancestry: its own mana paid for a creature spell sharing a type with the commander.
    if (/^when that mana is spent to cast a creature spell that shares a creature type with your commander$/.test(t))
      return !!(eo && src && (eo.paidWith || []).includes(src) && eo.def.isCreature && g.commander && g.commander.def.subLc.some(s => eo.def.subLc.includes(s)));
    // Lapis Orb of Dragonkind: "When you spend this mana to cast a Dragon creature spell" — its own mana paid for the spell (the subject filter says which).
    if (/^when you spend this mana to cast an? [a-z ]+ spell$/.test(t)) return !!(eo && src && (eo.paidWith || []).includes(src));
    // "If five or more mana was spent to cast that spell" / "unless …" (Molten-Core Maestro): what its cast cost (Game#cast).
    { const ms = /^(if|unless) (?:at least )?(\w+)(?: or more)? mana was spent to cast (?:it|that spell|this spell)$/.exec(t);
      if (ms && num(ms[2]) != null) { const o = eo || src; if (o) { const ok = (o.manaSpent || 0) >= num(ms[2]); return ms[1] === 'if' ? ok : !ok; } } }
    // "If {G} was spent to cast this spell" / "If at least three red mana was spent to cast this spell": the units the
    // payment spent as that colour (Game#settleSpent: one colour per unit, chosen as it was paid).
    { const cs = /^(?:adamant — )?if (?:((?:\{[wubrgc]\})+)|at least (\w+) (white|blue|black|red|green|colorless) mana|at least (\w+) mana of the same colou?r) was spent to cast (?:it|this spell|that spell)$/.exec(t);
      const o = cs && ((src && src.spentAs ? src : null) || eo || src);
      if (cs && o) {
        const units = o.spentAs || [], has = (c, k) => units.filter(u => u.includes(c)).length >= k;
        if (cs[4]) { const k = num(cs[4]); if (k != null) return 'WUBRG'.split('').some(c => has(c, k)); }
        else if (cs[2]) { const k = num(cs[2]); if (k != null) return has({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G', colorless: 'C' }[cs[3]], k); }
        else { // "{B}{R}": each colour from a different unit
          const want = cs[1].match(/[wubrgc]/g).map(c => c.toUpperCase()), used = new Set();
          return want.every(c => { const i = units.findIndex((u, j) => !used.has(j) && u.includes(c)); if (i < 0) return false; used.add(i); return true; });
        } } }
    if (/^if mana from a treasure was spent to cast (it|that spell|this spell)$/.test(t)) { const o = eo || src; return !!(o && (o.paidWith || []).some(p => p.def.subLc.includes('treasure'))); }
    // Connive: "If you discarded a nonland card, put a +1/+1 counter on this creature" — the card the discard just before took.
    { const dm = /^if you discarded an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card(?: this way)?$/.exec(t); if (dm && ctx && ctx.discarded) return ctx.discarded.some(o => !dm[2] || (dm[1] ? !o.def.types.has(dm[2]) : o.def.types.has(dm[2]))); }
    // Brush Off: "…costs {1}{U} less to cast if it targets an instant or sorcery spell": the spell it would answer, the
    // topmost one of another player's on the stack.
    { const tm = /^if it targets an? ([a-z]+)(?: or ([a-z]+))? spell$/.exec(t);
      if (tm && T) { const top = [...T.stack].reverse().find(x => x.kind === 'spell' && x.g !== g && x.obj); return !!top && [tm[1], tm[2]].filter(Boolean).some(w => top.obj.def.types.has(w)); }
      if (tm) return false; }
    // A Class's "Level 2" section, filed as a condition: the Class is at that level or higher.
    { const bl = /^becomes level (\d+)$/.exec(t); if (bl && ctx && ctx.evt && ctx.evt.level != null) return ctx.evt.level === +bl[1]; }   // Caretaker's Talent: Game#activate emits level_up
    { const lv = /^(?:this class is )?level (\d+)$/.exec(t); if (lv) { const o = ctx && (ctx.staticSrc || ctx.src); return !!o && (o.level || 1) >= +lv[1]; } }
    // Blackbloom Rogue: "as long as an opponent has eight or more cards in their graveyard"
    { const gm = /^(?:as long as|if) an opponent has (\w+) or more cards in (?:their|his or her) graveyard$/.exec(t); if (gm) { const n = num(gm[1]); return T ? g.livingOpps().some(p => p.game && p.game.you.graveyard.length >= n) : false; } }
    // Grenzo: "Whenever a creature you control deals combat damage to a player" filed with its tail as the condition: the
    // combat damage event is to a player (an opponent) here.
    if (/^deals combat damage to a player$/.test(t) && ev.event === 'deal_combat_damage') return !!ev.opp;
    // Baral: "Whenever a spell or ability you control counters a spell" — the countered_spell event (Table#counter) is it.
    if (/^a spell or ability you control counters a spell$/.test(t)) return ev.event === 'countered_spell';
    // Goldspan Dragon: "…or becomes the target of a spell" — Game#cast emits becomes_target for each permanent a spell aims at.
    if (/^becomes the target of a spell$/.test(t)) return ev.event === 'becomes_target' ? !!ev.spell : null;
    if (/^becomes the target of a spell or ability$/.test(t)) return ev.event === 'becomes_target' ? true : null;
    if (/^if an opponent discarded a card this turn$/.test(t)) return T ? T.discardedThisTurn(g, true) : false;
    if (/^if a player discarded a card this turn$/.test(t)) return T ? T.discardedThisTurn(g, false) : g.discardKey === g.turnKey;
    if (/^your first spell during each opponent'?s turn$/.test(t)) return (T ? T.active !== g : g.phase === 'opp') && ev.index === 1;
    if (/^your first spell each turn$/.test(t)) return ev.index === 1;
    if (/^a player casts their second spell each turn$/.test(t)) return ev.index === 2;
    { const sm = /^(your|their) (second|third) spell each turn$/.exec(t); if (sm && ev.index != null) return ev.index === (sm[2] === 'second' ? 2 : 3) && (sm[1] === 'your' ? ev.controller !== 'opp' : true); }   // "their": whose is the trigger's subject
    // Mangara: "Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you and/or
    // planeswalkers you control": that player's attackers sent at you, counted once (on the first of them).
    if (/^if two or more of those creatures are attacking you(?: and\/or planeswalkers you control)?$/.test(t)) {
      const ag = ev.opp && ev.opp.game, cb = ag && ag.combat, plan = ag && ag.attackPlan;
      if (!cb || !plan) return false;
      const mine = cb.attackers.filter(a => { const p = plan.get(a); return p && p.game === g; });
      return mine.length >= 2 && mine[0] === ev.obj;
    }
    if (/^if it(?:'?s not| isn'?t) (?:their|that player'?s) turn$/.test(t)) return T ? (ev.controller === 'opp' ? !!ev.opp && T.active !== ev.opp.game : T.active !== g) : ev.controller === 'opp';
    if (/^if a permanent was put into your hand from the battlefield this turn$/.test(t)) return g.toHandKey === g.turnKey;
    { const dm = /^if (\w+) or more creatures died this turn$/.exec(t); if (dm && num(dm[1]) != null) return (T ? T.games.reduce((k, x) => k + (x.eliminated ? 0 : x.diedThisTurn || 0), 0) : g.diedThisTurn) >= num(dm[1]); }
    { const gm = /^(?:if )?there are (\w+) or more (permanent )?cards in your graveyard$/.exec(t); if (gm && num(gm[1]) != null) return g.you.graveyard.filter(o => !gm[2] || o.def.isPermanent).length >= num(gm[1]); }
    { const cf = /^if this spell was cast from (?:a |your )?(graveyard|exile)$/.exec(t); if (cf && src) return src.castFrom === cf[1]; }
    // Kari Zev's Expertise: the free cast's "mana value 2 or less" filed as a condition — the cap is the effect's own (effects cost_reduction).
    if (/^mana value \d+ or less$/.test(t) && src && /cast a spell with mana value \d+ or less from your hand without paying its mana cost/i.test(src.def.text || '')) return true;
    if (/^if this spell was foretold$/.test(t)) return !!src && src.castMode === 'foretell';   // Poison the Cup
    if (/^attacks for the first time each turn$/.test(t)) return !g.combat || g.combat.index === 0;
    if (/^attacks alone$/.test(t)) return !!g.combat && g.combat.attackers.length === 1;
    if (/^if defending player controls more lands than you$/.test(t)) { const p = (src && g.attackPlan && g.attackPlan.get(src)) || ev.opp; const mine = g.bf.filter(o => o.def.isLand).length; return p ? (p.game ? p.game.bf.filter(o => o.def.isLand).length : p.lands || 0) > mine : null; }
    // River Kelpie ("a graveyard": anyone's), Flayer of the Hatebound ("your graveyard": a card you own), Triarch Praetorian.
    { const eg = /^(?:when(?:ever)? )?(?:(?:this creature or another (?:creature|permanent)|this (?:creature|permanent)|another (?:creature|permanent)|a (?:creature|permanent)) enters? )?from (a|your) graveyard$/.exec(t);
      if (eg) { if (ev.from !== 'graveyard') return false; if (eg[1] === 'a') return true; return !!eo && (eo.ownerCard ? eo.ownerCard.h === g : (eo.home || g) === g && !eo.stolen); } }
    if (/^if they entered or were cast from a graveyard$/.test(t)) return ev.from === 'graveyard' || !!(eo && eo.castFrom === 'graveyard');
    if (/^if you didn'?t activate a loyalty ability of a planeswalker this turn$/.test(t)) return g.loyaltyKey !== g.turnKey;
    if (/^if it doesn'?t have the same name as another creature you control or a creature card in your graveyard$/.test(t) && eo) return !g.bf.some(o => o !== eo && g.isCreature(o) && o.def.name === eo.def.name) && !g.you.graveyard.some(o => o.def.isCreature && o.def.name === eo.def.name);
    if (/^if it wasn'?t put onto the battlefield with this ability$/.test(t)) return !(eo && src && eo.putBy === src);
    if (/^a player casts a spell they don'?t own$/.test(t)) return !!(eo && eo.stolen);
    if (/^a creature deals combat damage to one of your opponents$/.test(t)) return ev.controller === 'you' || (!!ev.victim && ev.victim !== g);
    if (/^one or more cards leave your graveyard$/.test(t) || /^one or more land cards are put into your graveyard from anywhere$/.test(t)) return true;   // matched when the event fires
    if (/^with no cards in hand$/.test(t)) return g.livingOpps().some(p => (p.game ? p.game.you.hand.length : p.hand) === 0);   // each opponent's own check: effects.lose_life
    if (/^if a ([a-z]+) is dealt damage this way$/.test(t) && ctx && ctx.damaged) { const w = /^if a ([a-z]+)/.exec(t)[1]; return ctx.damaged.some(o => o.def.subLc.includes(w) || o.def.types.has(w)); }
    if (/^if that spell would be put into (your|a) graveyard(, exile it instead)?$/.test(t)) return false;     // done by the free cast itself (exileAfter)
    if (/^from anywhere other than their hand$/.test(t)) return !!(eo && eo.castFrom && eo.castFrom !== 'hand');
  }
  if (/^(if|when) (you do|a player does|they do|that player does|an opponent does)\b/.test(t)) return !!(ctx && ctx.prevDid);
  // "if there are cards exiled with this enchantment" (Valakut Exploration): cards its own exile marked, still in exile
  if (/^if there are (?:one or more )?cards exiled with (?:this \w+|~)$/.test(t)) { const seats = g.table ? g.table.games : [g]; return seats.some(s => s.you.exile.some(o => o.exiledWith && o.exiledWith === src)); }
  if (/^if you can'?t\.?$/.test(t)) return !(ctx && ctx.prevDid);                 // "Sacrifice a creature. If you can't, sacrifice this artifact."
  if (/^if you don'?t\b/.test(t)) return !(ctx && ctx.prevDid);
  if (/postcombat main phase|(first|precombat) main phase|^whenever you proliferate$|^when you proliferate$|^whenever you attack\b/.test(t)) return true;   // timing, matched when the event fires
  {
    const about = (ctx && ctx.obj) || (ctx && ctx.evt && ctx.evt.obj) || src;
    const cl = /^if it'?s (white|blue|black|red|green)$/.exec(t);
    if (cl && about) return (about.def.colors || []).includes({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[cl[1]]);
    if (/^if it'?s attacking$/.test(t)) return !!(about && about.attacking);
    // "If it's a creature card" / "if it was a permanent card": the card this effect just handled.
    const it = (ctx && ctx.last && ctx.last[0]) || about;
    const ty = /^if (?:it'?s|it was|that card is|it is) an? (non)?(creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent)(?: card)?$/.exec(t);
    if (ty && it && !(ctx && ctx.revealed && ctx.revealed.length)) { const has = ty[2] === 'permanent' ? it.def.isPermanent : it.def.types.has(ty[2]); return ty[1] ? !has : has; }
    if (/^if it'?s not a token$/.test(t) && about) return !about.isToken;
    if (/^if it'?s a token$/.test(t) && about) return !!about.isToken;
    if (/^if it'?s modified$/.test(t) && about) return Object.values(about.counters || {}).some(v => v > 0) || g.bf.some(o => o.attachedTo === about);
    if (/^if it had no counters on it$/.test(t) && about) return !Object.values(about.counters || {}).some(v => v > 0);
    // "If it had counters on it" (The Ozolith, Scolding Administrator, Host of the Hereafter): the permanent that left, as it
    // last existed on the battlefield (its last known counters).
    if (/^if it had (?:one or more )?counters on it$/.test(t) && about) return Object.values((about.zone === 'battlefield' ? about.counters : about.lastCounters || about.counters) || {}).some(v => v > 0);
    // "If it's not a Kree" (Captain Marvel): the permanent the trigger is about, a subtype it does not have.
    { const ns = /^if it'?s not an? ([a-z]+)$/.exec(t);
      if (ns && about && !/^(?:token|creature|land|artifact|enchantment|planeswalker|permanent|battle)$/.test(ns[1])) return !hasSub(g, about, ns[1]); }
    // "Put a counter of that kind on target permanent you control if it doesn't have a counter of that kind on it" (Aven
    // Courier): the effect itself puts one only of a kind it lacks (effects.js anotherKind, scope 'courier').
    if (/^if it doesn'?t have a counter of that kind on it$/.test(t)) return true;
    const pt = /^if (?:its|that creature'?s) (power|toughness) is (\d+) or (greater|less)$/.exec(t) || /^if (?:it|that creature) has (power|toughness) (\d+) or (greater|less)$/.exec(t);
    if (pt && about) { const v = g.chars(about)[pt[1]]; return pt[3] === 'greater' ? v >= +pt[2] : v <= +pt[2]; }
    if (/^if an opponent controls more lands than you$/.test(t)) { const mine = g.bf.filter(o => o.def.isLand).length; return g.livingOpps().some(p => p.lands > mine); }
    if (/^if (they|that player|he or she) (don'?t|doesn'?t)$/.test(t)) return !(ctx && ctx.prevDid);
    if (/^if it was a creature$/.test(t) && ctx && ctx.evt && ctx.evt.obj) return ctx.evt.obj.def.isCreature;
  }
  if (src) {
    if (/^(if|as long as) (this [a-z]+|it|~) is tapped$/.test(t)) return !!src.tapped;
    if (/^(if|as long as) (this [a-z]+|it|~)(?: i|')s untapped$/.test(t)) return !src.tapped;
    if (/^(if|as long as) (this creature|it|~) is equipped$/.test(t)) return g.bf.some(o => o.attachedTo === src && o.def.isEquipment);
    if (/^(if|as long as) (this creature|it|~) is enchanted$/.test(t)) return g.bf.some(o => o.attachedTo === src && o.def.isAura);
    if (/^if it'?s on the battlefield$/.test(t)) return src.zone === 'battlefield';
    if (/is in the command zone or on the battlefield$/.test(t)) return src.zone === 'command' || src.zone === 'battlefield';
    let em = /^as long as (\w+) or more (equipment|auras?) are attached to (it|this creature)$/.exec(t);
    if (em && num(em[1]) != null) return g.bf.filter(o => o.attachedTo === src && (em[2] === 'equipment' ? o.def.isEquipment : o.def.isAura)).length >= num(em[1]);
    em = /^(?:if|as long as) (?:this [a-z]+|it|~) has (?:an? |one or more )?([a-z0-9+\/-]+) counters? on it$/.exec(t) || /^if there are (?:one|1) or more ([a-z0-9+\/-]+) counters? on (?:it|this [a-z]+)$/.exec(t);
    if (em) return ((src.counters || {})[em[1]] || 0) > 0;
    em = /^if there are (\w+) or more ([a-z0-9+\/-]+) counters? on (?:it|this [a-z]+)$/.exec(t);
    if (em && num(em[1]) != null) return ((src.counters || {})[em[2]] || 0) >= num(em[1]);
  }
  {
    let hm = /you have (no|exactly \w+|\w+ or more|\w+ or fewer|fewer than \w+|more than \w+) cards? in (?:your )?hand\.?$/.exec(t);
    if (hm) {
      const h = g.you.hand.length, w = hm[1].split(' ');
      if (hm[1] === 'no') return h === 0;
      if (w[0] === 'exactly' && num(w[1]) != null) return h === num(w[1]);
      if (w[0] === 'fewer' && num(w[2]) != null) return h < num(w[2]);
      if (w[0] === 'more' && num(w[2]) != null) return h > num(w[2]);
      if (w[2] === 'more' && num(w[0]) != null) return h >= num(w[0]);
      if (w[2] === 'fewer' && num(w[0]) != null) return h <= num(w[0]);
    }
    hm = /you have (\d+) or (more|less) life$/.exec(t);
    if (hm) return hm[2] === 'more' ? g.you.life >= +hm[1] : g.you.life <= +hm[1];
    hm = /^if x is (\d+) or (more|less)$/.exec(t);
    if (hm && ctx && ctx.x != null) return hm[2] === 'more' ? ctx.x >= +hm[1] : ctx.x <= +hm[1];
    if (/^if you (haven'?t|didn'?t) cast a spell this turn$/.test(t)) return g.you.spellsThisTurn === 0;
    { const sl = /^as long as you have at least (\d+) life more than your starting life total$/.exec(t); if (sl) return g.you.life >= 40 + +sl[1]; }
    // "as long as an opponent has 10 or less life" (Bloodghast, Ruthless Cullblade, Guul Draz Vampire): any living opponent now
    { const ol = /^as long as an opponent has (\d+|one|two|three|four|five|ten) or less life$/.exec(t); if (ol) { const n = num(ol[1]); return g.livingOpps().some(p => (p.game ? p.game.you.life : p.life) <= n); } }
    { const lm = /^if an opponent lost (\d+|two|three|four|five) or more life this turn$/.exec(t);
      if (lm) { const n = num(lm[1]); return g.livingOpps().some(p => (p.game ? p.game.lostThisTurn() : (p.lostKey === g.turnKey ? p.lostTurn : 0)) >= n); } }
    if (/^if you (didn'?t|haven'?t) (?:lose|lost) life this turn$/.test(t)) return g.lostThisTurn() === 0;
    if (/^combat damage is dealt to you$/.test(t)) { const ev = (ctx && ctx.evt) || {}; return ev.event === 'combat_damage_to_you' && ev.victim === g; }   // Risona: the alias already chose the event
    if (/^if that player has no cards in hand$/.test(t)) { const ev = (ctx && ctx.evt) || {}; return ev.opp ? (ev.opp.game ? ev.opp.game.you.hand.length : ev.opp.hand) === 0 : g.you.hand.length === 0; }
    if (/^if that player controls more lands than you$/.test(t)) { const ev = (ctx && ctx.evt) || {}; if (!ev.opp) return false; const mine = g.landCount(); return (ev.opp.game ? ev.opp.game.landCount() : ev.opp.lands) > mine; }
    if (/^if (?:one or more )?(?:of the )?players? being attacked (?:are|is) poisoned$/.test(t)) { const ps = g.attackPlan ? [...new Set(g.attackPlan.values())] : g.livingOpps(); return ps.some(p => p && (p.poison || 0) > 0); }
    if (/^if this spell was cast from your hand$/.test(t)) { const o = ctx && ctx.src; return !!o && o.castFrom === 'hand'; }
    if (/^if this creature hasn'?t been exerted this turn$/.test(t)) { const o = ctx && ctx.src; return !(o && o.exertedKey === g.turnKey); }
    if (/^if your library has no cards in it$/.test(t)) return g.you.library.length === 0;
    if (/^if it'?s your main phase$/.test(t)) return g.phase === 'main1' || g.phase === 'main2';
    // Addendum: "If you cast this spell during your main phase" — recorded as it was cast (Game#cast).
    if (/^(?:addendum — )?if you cast this spell during your main phase$/.test(t) && src) return !!src.castInMain;
    if (/^if it'?s the first combat phase of the turn$/.test(t)) return !!g.combat && g.combat.index === 0;
    // life lost from any source (Game#markLoss, kept per player at a table); without a table, what this seat dealt
    if (/^if an opponent lost life this turn$/.test(t)) return g.table ? g.livingOpps().some(p => p.game && p.game.lostThisTurn() > 0) : (g.oppLossTurn || 0) > 0;
    if (/^max speed$/.test(t)) return (g.speed || 0) >= 4;
    // "if you control three or more Wolves and/or Werewolves"
    hm = /^if you control (\w+) or more ([a-z]+) and\/or ([a-z]+)$/.exec(t);
    if (hm && num(hm[1]) != null) { const sg = w => w.replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, ''); const a = sg(hm[2]), b = sg(hm[3]); return g.bf.filter(o => o.def.subLc.includes(a) || o.def.subLc.includes(b)).length >= num(hm[1]); }
    // "As long as there are four or more lore counters among Sagas you control" (Tom Bombadil)
    hm = /^(?:as long as )?there are (\w+) or more ([a-z+/0-9-]+) counters among ([a-z]+?)s? you control$/.exec(t);
    if (hm && num(hm[1]) != null) { const k = hm[2], what = hm[3]; return g.bf.filter(o => o.def.subLc.includes(what) || o.def.types.has(what)).reduce((n, o) => n + ((o.counters || {})[k] || 0), 0) >= num(hm[1]); }
    if (/^if it'?s night$/.test(t)) return !!g.table && g.table.dayNight === 'night';
    if (/^if it'?s neither day nor night$/.test(t)) return !(g.table && g.table.dayNight);
    if (/^if no spells were cast last turn$/.test(t)) return !!g.table && g.table.lastTurnSpells === 0;
    if (/^if two or more spells were cast last turn$/.test(t)) return !!g.table && (g.table.lastTurnSpells || 0) >= 2;
    // Offspring is filed as a kicker: "if you paid the offspring cost", "if it was cast with its offspring cost paid".
    if (/^if (?:you paid the offspring cost|it was cast with its offspring cost paid)$/.test(t)) return !!(src && src.kicked > 0);
    // "attacks you or a planeswalker you control" (Sarkhan the Masterless): the attack is aimed at you.
    if (/^(?:whenever a creature )?attacks you or a planeswalker you control$/.test(t)) return !!(ctx && ctx.evt && ctx.evt.victim === g);
    // Milled this way: "two cards that share all their card types", "two nonland cards that share a color".
    if (/^if two (nonland )?cards that share (all their card types|a colou?r) were milled this way$/.test(t)) {
      const ms = ((ctx && ctx.milled) || []).filter(o => !/nonland/.test(t) || !o.def.isLand);
      const key = /colou?r/.test(t) ? null : o => [...o.def.types].sort().join(',');
      for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) {
        if (key ? key(ms[i]) === key(ms[j]) : (ms[i].def.colors || []).some(c => (ms[j].def.colors || []).includes(c))) return true;
      }
      return false;
    }
    // Selvala: "if its power is greater than each other creature's power".
    if (/^if its power is greater than each other creature'?s power$/.test(t)) {
      const it = ctx && ctx.evt && ctx.evt.obj; if (!it) return null;
      const home = it.home || g, p = home.chars(it).power;
      const all = g.bf.concat(g.foreignBf ? g.foreignBf() : []).filter(o => o !== it && (o.home || g).isCreature(o));
      return all.every(o => (o.home || g).chars(o).power < p);
    }
    if (/^if it'?s day$/.test(t)) return !!g.table && g.table.dayNight === 'day';
    hm = /^if a player lost (\d+|two|three|four|five|six|seven|eight|nine|ten) or more life this turn$/.exec(t);
    // "a player": any player, you included, from any source (Game#markLoss)
    if (hm) return g.table ? [g].concat(g.livingOpps().map(p => p.game).filter(Boolean)).some(x => x.lostThisTurn() >= num(hm[1])) : (g.lostThisTurn() >= num(hm[1]) || g.opps.some(o => (o.lostKey === g.turnKey ? o.lostTurn : 0) >= num(hm[1])));
    if (/^(activate only )?if you have no cards in hand\.?$/.test(t)) return g.you.hand.length === 0;
    if (/^(activate only )?if you created a token this turn\.?$/.test(t)) return (g.tokensThisTurn || 0) > 0;
    hm = /^if you gained (\d+) or more life this turn$/.exec(t);
    if (hm) return (g.lifeGainTurn || 0) >= +hm[1];
    if (/^if you gained life this turn$/.test(t)) return (g.lifeGainTurn || 0) > 0;
    // Threshold, "Activate only if there are seven or more cards in your graveyard" (Cabal Inquisitor).
    hm = /^(?:activate )?(?:only )?if there are (\w+) or more cards in your graveyard$/.exec(t);
    if (hm && num(hm[1]) != null) return g.you.graveyard.length >= num(hm[1]);
    hm = /there are (\w+) or more (instant and\/or sorcery|creature|land|instant|sorcery|artifact|enchantment) cards in your graveyard$/.exec(t);
    if (hm && num(hm[1]) != null) { const ws = hm[2].split(/ and\/or /); return g.you.graveyard.filter(o => ws.some(w => o.def.types.has(w))).length >= num(hm[1]); }
    // "Activate only … if there are at least three Zombie creature cards in your graveyard" (Tomb Tyrant).
    hm = /^(?:activate )?(?:only )?if there are at least (\w+) ([a-z-]+ )?(creature|land|instant|sorcery|artifact|enchantment) cards in your graveyard$/.exec(t);
    if (hm && num(hm[1]) != null) { const sub = hm[2] ? hm[2].trim() : null; return g.you.graveyard.filter(o => o.def.types.has(hm[3]) && (!sub || o.def.subLc.includes(sub))).length >= num(hm[1]); }
    hm = /there are (\w+) or more card types among cards in your graveyard$/.exec(t);
    if (hm && num(hm[1]) != null) return new Set(g.you.graveyard.flatMap(o => [...o.def.types])).size >= num(hm[1]);
    // "If you control six or more lands", "Activate only if you control a Swamp or a Mountain."
    hm = /^(?:activate only )?(?:if|as long as|when|whenever)?\s*you control (.+?)\.?$/.exec(t);
    if (hm && !/\bthat\b|same name|for each|more .* than/.test(hm[1])) { const r = controlClause(g, hm[1], src); if (r != null) return r; }
  }
  if (/you'?re not the monarch|you aren'?t the monarch/.test(t)) return !g.you.monarch;
  // "If an opponent is the monarch" (Queen Marchesa).
  if (/an opponent is the monarch/.test(t)) return (g.opps || []).some(p => p.game && !p.dead && p.game.you.monarch);
  if (/you'?re the monarch|you are the monarch/.test(t) || lc(cond.metric) === 'is_monarch') return !!g.you.monarch;
  // Ascend on an instant or sorcery (702.131a): the blessing comes as that spell resolves, with ten or more permanents.
  if (/city'?s blessing/.test(t) && src && !src.def.isPermanent && src.def.keywords && src.def.keywords.has('ascend') && g.bf.length >= 10 && !g.you.blessing) { g.you.blessing = true; g.note(`    ${g.name} gets the city's blessing`); }
  if (/city'?s blessing/.test(t)) { const b = g.ascendCheck ? g.ascendCheck() : !!g.you.blessing; return /^unless\b/.test(t) ? !b : b; }   // "can't attack or block unless you have the city's blessing" (Wayward Swordtooth)
  // Anger: "As long as this card is in your graveyard and you control a Mountain".
  { const gy = /^as long as this card is in your graveyard(?: and (.+))?$/.exec(t); if (gy) { if (!src || src.zone !== 'graveyard') return false; return gy[1] ? condition(g, { text: 'as long as ' + gy[1] }, ctx) : true; } }
  if (/^(during|as long as it'?s|if it'?s) your turn$/.test(t)) return myTurn(g);   // at a table: the active player (Kheru Goldkeeper)
  { const yt = /^(?:as long as|if) it'?s your turn and (.+)$/.exec(t); if (yt) { if (!myTurn(g)) return false; return condition(g, { text: 'as long as ' + yt[1] }, ctx); } }
  // "Whenever an Aura you control enters, if you cast it" (Light-Paws): "it" is what entered, not the source.
  if (/^if you cast it( from your hand)?$/.test(t)) { const it = ctx && ctx.evt && ctx.evt.obj && ctx.evt.event === 'etb' ? ctx.evt.obj : src; return !!(it && it.wasCast && (!/from your hand/.test(t) || it.castFrom === 'hand')); }
  { const pa = /^(?:whenever )?a player attacks with (\w+) or more creatures$/.exec(t); if (pa) return !!(ctx && ctx.evt && (ctx.evt.amount || 0) >= (WORD_NUM[pa[1]] || +pa[1] || 99)); }
  if (/^if it didn'?t have decayed$/.test(t)) return !(ctx && ctx.evt && ctx.evt.obj && ((ctx.evt.obj.lastKw && ctx.evt.obj.lastKw.has('decayed')) || ctx.evt.obj.def.keywords.has('decayed')));
  if (/^if you didn'?t cast it from your hand$/.test(t)) return !(src && src.castFromHand);
  if (/^if you attacked this turn$/.test(t)) return !!g.attackedThisTurn;
  if (/^(at the beginning of )?enchanted player'?s first upkeep each turn$/.test(t)) return !!(ctx && ctx.src && ctx.src.enchantsPlayer);   // the trigger already waits for that player's upkeep, once a turn
  if (/^if a creature died this turn$/.test(t)) return diedAll(g) > 0;
  if (/^(?:if |as long as )?you have a full party$/.test(t)) return partySize(g) === 4;
  { const vs = /^(?:if )?(?:that spell |it |that )?doesn'?t share a creature type with a creature you control( or a creature card in your graveyard)?$/.exec(t); if (vs) { const sp = ctx && ctx.evt && ctx.evt.obj; return sp ? !sharesType(g, sp, !!vs[1]) : null; } }
  {
    // Dice: "whenever you roll a 4 or higher", "if you rolled 6 or higher", "if you rolled 6 exactly seven times".
    const rh = /^(?:whenever you roll|if you rolled) (?:a )?(\d+) or higher$/.exec(t);
    if (rh) { const r = ctx && ctx.evt && ctx.evt.event === 'die_roll' ? ctx.evt.amount : ctx && ctx.dice ? Math.max(0, ...ctx.dice) : null; return r == null ? null : r >= +rh[1]; }
    const rx = /^if you rolled (\d+) exactly (\w+) times$/.exec(t);
    if (rx) return !!(ctx && ctx.dice) && ctx.dice.filter(r => r === +rx[1]).length === (WORD_NUM[rx[2]] || +rx[2]);
    if (/^whenever you roll (one or more dice|a die)$/.test(t)) return true;
  }
  {
    // "if another Human entered the battlefield under your control this turn" (Éowyn), "if a Phyrexian died under your control this turn" (Brimaz).
    const et = /^if (another |an? |one or more )?(nontoken )?(?:([a-z]+?)s? )?(?:creatures? )?(entered the battlefield|entered|died) under your control this turn$/.exec(t);
    if (et && g.turnLog) {
      const kind = /died/.test(et[4]) ? 'died' : 'entered', sub = et[3] && !/^(creature|permanent)$/.test(et[3]) ? et[3] : null;
      const hits = g.turnLog(kind).filter(x => (!et[2] || !x.token) && (!sub || x.def.subLc.includes(sub) || x.sub === sub) && !(et[1] === 'another ' && src && x.obj === src));
      return hits.length > 0;
    }
  }
  if (/you draw your second card each turn|^your second card each turn$/.test(t)) return !!(ctx && ctx.evt && ctx.evt.index === 2);
  {
    // "a player draws their second card / casts their second spell during their turn": you on your turn, an opponent on theirs.
    const pm = /^(?:whenever )?a player (?:draws|casts) their (first|second|third) (?:card|spell) during their turn$/.exec(t);
    if (pm && ctx && ctx.evt) {
      const want = { first: 1, second: 2, third: 3 }[pm[1]];
      const theirTurn = ctx.evt.controller === 'opp' ? g.actingOpp === ctx.evt.opp : g.phase !== 'opp';
      return theirTurn && ctx.evt.index === want;
    }
    if (/^the first creature spell you cast each turn$/.test(t)) return !(g.you.creatureSpellsThisTurn > 0);
    // Primal Empathy: a creature of yours has the greatest power on the battlefield (a tie for it counts). At a table every
    // seat's creatures are real; alone, opponents' creatures are stand-ins of unknown size: count them as 2/2s.
    if (/^(?:if )?you control a creature with the greatest power among creatures on the battlefield$/.test(t)) {
      const mine = g.bf.filter(o => g.isCreature(o));
      if (!mine.length) return false;
      const best = Math.max(...mine.map(o => g.chars(o).power));
      if (g.table) return g.table.games.every(h => h === g || h.eliminated || h.bf.every(o => !h.isCreature(o) || h.chars(o).power <= best));
      return best >= (g.livingOpps().some(o => o.creatures > 0) ? 2 : 0);
    }
    if (/^activate only if this land entered this turn or if you control a basic land\.?$/.test(t)) return !!(ctx && ctx.src && ctx.src.enteredTurn === g.turn) || g.bf.some(o => o.def.isLand && o.def.supertypes.has('basic'));
    const st = /^(\d+)\+$/.exec(t);                                  // Station: "12+ | …" needs that many charge counters
    if (st && ctx && ctx.src) return ((ctx.src.counters || {}).charge || 0) >= +st[1];
  }
  {
    // "their second card / spell each turn", "except the first one they draw in each of their draw steps"
    const om = /^(?:whenever an opponent (?:draws|casts) )?their (first|second|third) (card|spell) each turn$/.exec(t);
    if (om && ctx && ctx.evt && ctx.evt.index != null) return ctx.evt.index === { first: 1, second: 2, third: 3 }[om[1]];
    if (/except the first (one|card) (they|he or she) draws? in each of (their|his or her) draw steps?/.test(t) && ctx && ctx.evt) return !ctx.evt.drawStep;
  }
  // Boast: "Activate only if this creature attacked this turn" (Game#activatable checks it too).
  if (/^(?:activate only )?if (?:this creature|it) attacked this turn$/.test(t) && src) return src.attackedKey === g.turnKey;
  // Greenhilt Trainee: "Activate only if this creature's power is 4 or greater" (its power now, after every effect).
  { const pm = /^(?:activate only )?if this creature'?s (power|toughness) is (\w+) or (greater|less)$/.exec(t);
    if (pm && src && src.zone === 'battlefield') { const n = WORD_NUM[pm[2]] != null ? WORD_NUM[pm[2]] : parseInt(pm[2], 10); if (Number.isFinite(n)) { const ch = (src.home || g).chars(src), v = pm[1] === 'power' ? ch.power : ch.toughness; return pm[3] === 'greater' ? v >= n : v <= n; } } }
  // Temple of the Dead: "Activate only if a player has one or fewer cards in hand" (any player in the game).
  if (/^(?:activate only )?if a player has one or fewer cards in hand$/.test(t)) return (g.table ? g.table.games.filter(h => !h.eliminated) : [g]).some(h => h.you.hand.length <= 1);
  // Temple of Power: "Activate only if red sources you controlled dealt 4 or more noncombat damage this turn" (Game#noteDealt counts it).
  { const rm = /^(?:activate only )?if red sources you controlled dealt (\w+) or more noncombat damage this turn$/.exec(t);
    if (rm) { const need = WORD_NUM[rm[1]] != null ? WORD_NUM[rm[1]] : parseInt(rm[1], 10); const k = g.table ? g.table.turnId() : g.turnKey; return (g.redNcKey === k ? g.redNc : 0) >= need; } }
  // "if this is the first or second time this ability has resolved this turn" (Rose Room Treasurer): either count.
  { const two = /\b(first|second|third) or (first|second|third) time this ability has resolved this turn\b/.exec(t);
    if (two && ctx && ctx.resolveCount != null) { const N = { first: 1, second: 2, third: 3 }; return ctx.resolveCount === N[two[1]] || ctx.resolveCount === N[two[2]]; } }
  let nth = /\b(first|second|third) time (?:this ability has resolved )?this turn\b|^if it'?s the (first|second|third) time$/.exec(t);
  if (nth && ctx && ctx.resolveCount != null) return ctx.resolveCount === { first: 1, second: 2, third: 3 }[nth[1] || nth[2]];
  if (/\bkicked\b/.test(t)) {
    // kicker paid by the sim (src.kicked) or chosen in live play (engine2/live: src.liveKicked)
    const k = !!(src && (src.kicked > 0 || src.liveKicked));
    return /\b(wasn'?t|was not|not) kicked\b|\bunkicked\b/.test(t) ? !k : k;
  }
  if (/enters untapped/.test(t)) return !!src && !src.tapped;
  const last = (ctx && ctx.last && ctx.last[0]) || (ctx && ctx.revealed && ctx.revealed.length === 1 && ctx.revealed[0]) || null;
  // "If it's a creature or planeswalker card" about the card just revealed.
  let m = /^if (?:it'?s|that card is) an? ([a-z]+(?:(?:,| or|, or) [a-z]+)+) card$/.exec(t);
  if (m && last) return m[1].split(/,? or |, /).map(w => w.trim()).filter(Boolean).some(w => (w === 'permanent' ? last.def.isPermanent : last.def.types.has(w) || last.def.subLc.includes(w)));
  m = /if it'?s an? ([a-z]+)(?: (creature|permanent))? card/.exec(t);
  if (m && last) {
    if (m[1] === 'permanent') return last.def.isPermanent;
    if (m[1] === 'land' || m[1] === 'creature' || m[1] === 'artifact' || m[1] === 'instant' || m[1] === 'sorcery' || m[1] === 'enchantment') return last.def.types.has(m[1]) && (!m[2] || last.def.types.has(m[2]) || m[2] === 'permanent');
    return last.def.subLc.includes(m[1]) && (!m[2] || m[2] === 'permanent' || last.def.types.has(m[2]));
  }
  m = /(?:it|this [a-z]+|~) has (\w+) or more ([a-z0-9+\/-]+) counters? on it/.exec(t);
  if (m && src) { const need = WORD_NUM[m[1]] != null ? WORD_NUM[m[1]] : parseInt(m[1], 10); if (Number.isFinite(need)) return ((src.counters || {})[m[2]] || 0) >= need; }
  m = /^(?:if|as long as) you control (?:a|an|another) ([a-z]+)$/.exec(t);
  if (m) return g.bf.some(o => o !== src && (o.def.subLc.includes(m[1]) || o.def.types.has(m[1])));
  if (/^(?:if|as long as) you control your commander$/.test(t)) return !!g.commander && g.commander.zone === 'battlefield';
  return null;
}

module.exports = { controlsCommander, defendingGame, matches, select, quantity, condition, interpretText, WORD_NUM, partySize, flipCoins, yourTurnCreature, extraSubs, subsOf, hasSub };
