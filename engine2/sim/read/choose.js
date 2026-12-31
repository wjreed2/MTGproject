'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
// The choose part (P48): what "choose a color / a creature type / a card name / a number / an opponent / a card type" says,
// read ONCE from the card's words into plain fields. Two places hold a choice:
//
// def.rdChoose = [ { kind, ... } ]   the choices made AS THE PERMANENT ENTERS (614.12, "As this enters, choose …"): made by
//                                    Game#_entered and kept on the object (obj.chosenColor / chosenType / chosenName /
//                                    chosenNumber / chosenPlayer / chosenCardType / chosenMode) while it stays; a new object
//                                    (400.7) chooses again. Read from the printed lines (the data often folds the line into
//                                    another ability: Patchwork Banner, Vanquisher's Banner).
// e.rd (a choose effect)             { form, kind, ... }:
//   form 'enters'    the effect IS that replacement: nothing to do on resolution (Game#_entered made the choice)
//   form 'value'     a choice made as the spell or ability resolves (608.2d), kept on ctx (chosenColor, chosenType,
//                    chosenName, chosenNumber, chosenCardType, chosenLandType) and on the source for its filters
//   form 'player'    "choose [target] opponent / player" (read by the later effects: effects.js chosenOppEffect / chosenPlayer)
//   form 'ring'      "the Ring tempts you" (ringTempts)
//   form 'retarget'  "[you may] change the target of / choose new targets for target spell [or ability] [with a single target]"
//                    { kind: 'spell' | 'spell or ability' | 'instant or sorcery spell', single, may }
//   form 'to_self'   "you may change the target of target instant or sorcery spell with a single target to this creature"
//   form 'spared'    "for each player, choose a creature with power N or less that player controls" { power }
//   form 'spared_may' "you may choose a creature" before "... each creature not chosen this way" (src.sparedNow)
//   form 'named'     "choose khans or dragons" (the Sieges: Game#_entered, def._named)
//   unread           the words when they are not understood: the handler records a gap and does nothing
//
// A kind's qualifiers:
//   color          { not: 'W'|'U'|'B'|'R'|'G' }                       "a color other than blue"
//   creature_type  { not: 'wall' }                                     "a creature type other than Wall"
//   card_name      { nonland, noncreature, nonartifact, creature, land, nonbasic, notBasicLand }   "a nonland card name"
//   number         { lo, hi }                                          "a number between 0 and 10" (hi null: any number)
//   card_type      { opts: [...] }                                     "a card type" / "artifact, creature, or land"
//   opponent       { random, secret }
//   parity         { own }                                             "odd or even" (own: the quality helps its controller's cards)
const COLOUR = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const CARD_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'kindred', 'land', 'planeswalker', 'sorcery'];
const lc = s => String(s || '').toLowerCase();
const HARM = new Set(['damage', 'destroy', 'exile', 'bounce', 'tuck', 'sacrifice_forced', 'tap', 'restriction', 'pump_minus']);

/** T344: a self "enters" trigger whose choice of a player the card's OTHER abilities read ("the chosen player", "the player you chose"). */
function keepsPlayer(a, def) {
  if (!a || a.kind !== 'triggered' || !a.trigger || a.trigger.event !== 'etb' || !(a.trigger.subject && a.trigger.subject.or_self)) return false;
  return ((def && def.abilities) || []).some(b => b && b !== a && /\b(?:the chosen (?:player|opponent)|the player you chose)\b/i.test(String(b.text || '')));
}
/** One choice phrase ("a color other than blue", "a nonland card name"): { kind, ... } or null. */
function phrase(p) {
  p = lc(p).trim().replace(/\.$/, '').replace(/^(?:you )?(?:secretly )?/, '');
  let m;
  if (/^a colou?r$/.test(p)) return { kind: 'color' };
  if (/^a colou?r word$/.test(p)) return { kind: 'color', word: true };   // e3e415 (Swirl the Mists): the colour word kept as obj.chosenColor (text-fx.js mistsSync)
  if (/^left or right$/.test(p)) return { kind: 'direction' };
  if ((m = /^(white|blue|black|red|green) or (white|blue|black|red|green)$/.exec(p))) return { kind: 'color', only: [COLOUR[m[1]], COLOUR[m[2]]] };   // e3 (Mangara's Equity): one of two colours (Game#_entered c.only)   // e2 (Pramikon, Sky Rampart): obj.chosenDir (Game#attackBansOf)
  if ((m = /^a colou?r other than (white|blue|black|red|green)$/.exec(p))) return { kind: 'color', not: COLOUR[m[1]] };
  if (/^a creature type$/.test(p)) return { kind: 'creature_type' };
  if (/^a planeswalker type$/.test(p)) return { kind: 'pw_type' };   // c5c34c (Deification: obj.chosenType, a planeswalker subtype; Game#_entered)
  if ((m = /^a creature type other than ([a-z-]+)$/.exec(p))) return { kind: 'creature_type', not: m[1] };
  if (/^(?:a|any) card name$/.test(p)) return { kind: 'card_name' };
  if (/^a nonland card name$/.test(p)) return { kind: 'card_name', nonland: true };
  if (/^a noncreature, nonland card name$/.test(p)) return { kind: 'card_name', nonland: true, noncreature: true };
  if (/^a nonartifact, nonland card name$/.test(p)) return { kind: 'card_name', nonland: true, nonartifact: true };   // T326 (Lost Legacy)
  if (/^a creature card name$/.test(p)) return { kind: 'card_name', creature: true };
  if (/^a land card name$/.test(p)) return { kind: 'card_name', land: true };
  { const m = /^an? (artifact|enchantment|instant|sorcery|planeswalker) card name$/.exec(p); if (m) return { kind: 'card_name', type: m[1] }; }   // Dispossess
  if (/^a nonbasic land card name$/.test(p)) return { kind: 'card_name', land: true, nonbasic: true };
  if (/^a card name other than a basic land card name$/.test(p)) return { kind: 'card_name', notBasicLand: true };
  if (/^another creature you control$/.test(p)) return { kind: 'own_creature' };
  if (/^a nonland permanent$/.test(p)) return { kind: 'nonland_perm' };   // T326 (Scheming Fence): Game#_entered obj.chosenPerm (enterChoices keeps it only with the lock and inherit lines)
  if (/^a creature$/.test(p)) return { kind: 'any_creature' };   // T326 (Metamorphic Alteration): Game#_entered obj.chosenPerm, obj.chosenCopyBase (enterChoices keeps it only for a copy of the chosen creature)   // T326 day C (Dauntless Bodyguard): Game#_entered obj.chosenPerm
  if (/^an opponent$/.test(p)) return { kind: 'opponent' };
  if (/^a player$/.test(p)) return { kind: 'player' };
  if (/^two players$/.test(p)) return { kind: 'player', two: true };   // T326 (Bitter Feud: Game#_entered, def.choosePlayer 'two')
  if (/^a number$/.test(p)) return { kind: 'number', lo: 0, hi: null };
  if (/^a number greater than 0$/.test(p)) return { kind: 'number', lo: 1, hi: null };   // e3e415 (Mindblaze)
  if ((m = /^(\d+), (\d+),? or (\d+) at random$/.exec(p))) return { kind: 'number', lo: Math.min(+m[1], +m[2], +m[3]), hi: Math.max(+m[1], +m[2], +m[3]), opts: [+m[1], +m[2], +m[3]], random: true };   // T326 (Haktos the Unscarred: Game#_entered picks at random)
  if ((m = /^a number between (\d+) and (\d+)$/.exec(p))) return { kind: 'number', lo: +m[1], hi: +m[2] };
  if (/^a card type$/.test(p)) return { kind: 'card_type', opts: CARD_TYPES.slice() };
  if (/^a card type shared among two exiled cards used to craft it$/.test(p)) return { kind: 'card_type', opts: CARD_TYPES.slice(), crafted: true };   // T326 (Apex Observatory): one the craft materials share (Game#_entered: obj.craftedWith)
  // e3 (Sarpadian Empires, Vol. VII): "choose white Citizen, blue Camarid, black Thrull, red Goblin, or green Saproling": one colour and
  // creature type pair from the list (Game#_entered obj.chosenColor / chosenType; effects.js "of the chosen color and type")
  { const COLW = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }, ws = p.split(/,? or |, /);
    if (ws.length >= 2 && ws.every(w => /^(white|blue|black|red|green) [a-z]+$/.test(w))) return { kind: 'colour_type_pair', opts: ws.map(w => { const [c, t] = w.split(' '); return { color: COLW[c], type: t }; }) }; }
  if (/^a basic land type$/.test(p)) return { kind: 'basic_land_type' };
  // e3 (Roots of Life): "choose Island or Swamp": a basic land type from that list (Game#_entered obj.chosenLandType)
  if ((m = /^(plains|island|swamp|mountain|forest) or (plains|island|swamp|mountain|forest)$/.exec(p))) return { kind: 'basic_land_type', opts: [m[1], m[2]] };
  if (/^odd or even$/.test(p)) return { kind: 'parity' };   // P48c: "choose odd or even. (Zero is even.)" (obj.chosenParity / ctx.chosenParity; filter.js 'of the chosen quality')
  // "choose artifact, creature, enchantment, instant, or sorcery" (Cloud Key, Archon of Valor's Reach): a card type from a list
  if ((m = /^([a-z]+(?:, [a-z]+)+,? or [a-z]+)$/.exec(p))) { const ws = m[1].split(/,? or |, /); if (ws.every(w => CARD_TYPES.includes(w))) return { kind: 'card_type', opts: ws }; }
  // "a card type other than creature or land" (Stenn), "a card type other than creature" (Arachne)
  if ((m = /^a card type other than ([a-z]+)(?: or ([a-z]+))?$/.exec(p)) && CARD_TYPES.includes(m[1]) && (!m[2] || CARD_TYPES.includes(m[2]))) return { kind: 'card_type', opts: CARD_TYPES.filter(x => x !== m[1] && x !== m[2]) };
  // "choose Elemental, Elf, Faerie, Giant, Goblin, Kithkin, Merfolk, or Treefolk" (Eclipsed Realms): a creature type from a list
  if ((m = /^([a-z-]+(?:, [a-z-]+)+,? or [a-z-]+)$/.exec(p))) { const ws = m[1].split(/,? or |, /); const T = require('../data/creature-types.json'); if (ws.every(w => T.includes(w))) return { kind: 'creature_type', opts: ws }; }
  return null;
}

// "As this enters, [look at …, then] choose …" on a printed line: the choice words.
const ENTERS = /^as (?:this|it|~|[a-z0-9 ,'-]+?) enters(?: the battlefield)?(?: or is turned face up)?, (?:[^.]*?, then )?(?:you )?(?:may )?(?:secretly )?choose (.+?)\.?$/;
function enterLines(def) {
  const nm = lc(def && def.name), out = [];
  for (const line of String((def && def.text) || '').split('\n')) {
    const l = lc(line).trim().split(nm).join('~');
    { const k = l.search(/(?:^|\. |— )as (?:this|it|~|[a-z0-9 ,'-]+?) enters\b[^.]*\bchoose\b/); if (k >= 0) out.push(l.slice(k).replace(/^(?:\. |— )/, '')); }   // (T326: after an ability word, "Hailing Frequencies — As ~ enters, …", Nyota Uhura, Communications)
  }
  return out;
}
/** The choices a permanent makes as it enters (def.rdChoose), read from its printed lines. */
function enterChoices(def) {
  if (!def) return [];
  if (def.rdChoose !== undefined) return def.rdChoose || [];
  const out = [];
  // T326 (Callous Oppressor: "As this creature enters, an opponent chooses a creature type."): an opponent of its controller's choice
  // picks (Game#_entered byOpp)
  { const nm0 = lc(def.name || '');
    for (const line of String(def.text || '').split('\n')) { const l = lc(line).trim().split(nm0).join('~'); if (/^as (?:this creature|~) enters, an opponent chooses a creature type\.?$/.test(l)) out.push({ kind: 'creature_type', byOpp: true }); } }
  // T326 (Archangel of Strife): "As this creature enters, each player chooses war or peace." with "… controlled by players who chose
  // war / peace" lines: each player's own word, kept on the object (Game#_entered obj.chosenEach; filter.js "players who chose X")
  { const nm0 = lc(def.name || '');
    for (const line of String(def.text || '').split('\n')) { const l = lc(line).trim().split(nm0).join('~'); const em = /^as (?:this creature|~) enters, each player chooses ([a-z]+) or ([a-z]+)\.?$/.exec(l);
      if (em && [em[1], em[2]].every(w => new RegExp('\\bplayers who chose ' + w + '\\b').test(lc(def.text)))) out.push({ kind: 'each_word', opts: [em[1], em[2]] }); } }
  // T326 (Alhammarret, High Arbiter): "As ~ enters, each opponent reveals their hand. You choose the name of a nonland card revealed
  // this way.": a nonland name among the cards those hands showed (Game#_entered revealOpps)
  for (const line of String(def.text || '').split('\n')) if (/^as [a-z0-9 ,'~-]+? enters, each opponent reveals their hand\. you choose the name of a nonland card revealed this way\.?$/.test(lc(line).trim())) out.push({ kind: 'card_name', nonland: true, revealOpps: true });
  // e3 (Null Chamber): "As ~ enters, you and an opponent each choose a card name other than a basic land card name.": two names,
  // one each (Game#_entered pair: obj.chosenNames; the opponent's pilot names one of ours)
  for (const line of String(def.text || '').split('\n')) if (/^as [a-z0-9 ,'~-]+? enters, you and an opponent each choose a card name other than a basic land card name\.?$/.test(lc(line).trim())) out.push({ kind: 'card_name', notBasicLand: true, pair: true });
  // T326 (Grifter's Blade): "As this Equipment enters, choose a creature you control it could be attached to. If you do, it enters attached
  // to that creature.": one of its controller's creatures, attached as it enters (Game#_entered attach_host)
  for (const line of String(def.text || '').split('\n')) if (/^as this equipment enters, choose a creature you control it could be attached to\. if you do, it enters attached to that creature\.?$/.test(lc(line).trim())) { out.push({ kind: 'attach_host' }); Object.defineProperty(def, 'rdChoose', { value: out, writable: true, configurable: true, enumerable: false }); return out; }
  for (const l of enterLines(def)) {
    if (/\byou and an opponent each choose a card name other than a basic land card name\b/.test(lc(l))) continue;   // (e3 Null Chamber: above)
    const m = ENTERS.exec(l);
    const w = m ? m[1].split(/\. /)[0] : null;   // the choice ends its sentence ("… choose a creature type. This artifact enters with …": the rest is another effect's)
    let r = w ? phrase(w) : null;
    if (!r && w && /^a colou?r and a creature type$/.test(w)) { out.push({ kind: 'color' }, { kind: 'creature_type' }); continue; }
    // T326 (Booby Trap): "choose an opponent and a card name other than a basic land card name": the player (read/damage.js def.choosePlayer,
    // Game#_entered obj.chosenPlayer) and the name (obj.chosenName)
    if (!r && w && /^an opponent and a card name other than a basic land card name$/.test(w)) { out.push({ kind: 'opponent' }, { kind: 'card_name', notBasicLand: true }); continue; }
    // e3 (Call to Arms): "choose a color and an opponent": the colour (obj.chosenColor; the AI: the one most common, untied, among that
    // opponent's nontoken permanents, Game#_entered commonColour) and the player (def.choosePlayer, obj.chosenPlayer)
    if (!r && w && /^a colou?r and an opponent$/.test(w)) { out.push({ kind: 'color', ofChosenOpp: true }, { kind: 'opponent', commonColour: true }); continue; }
    // e3 (Illusionary Terrain): "choose two basic land types" for "Basic lands of the first chosen type are the second chosen type":
    // obj.chosenLandTypes [first, second] (Game#_entered; obj.chosenLandType is the second, read/change_type.js terrain)
    if (!r && w && /^two basic land types$/.test(w) && /\bbasic lands of the first chosen type are the second chosen type\b/.test(lc(def.text))) { out.push({ kind: 'basic_land_type', n: 2, whose: 'terrain' }); continue; }
    if (!r && w && /^two colou?rs$/.test(w)) { out.push({ kind: 'color', n: 2 }); continue; }   // T326 day B (Tablet of the Guilds): obj.chosenColors
    if (!r && w && namedModes(def)) r = { kind: 'named', opts: namedModes(def) };
    // e2 (Greymond, Avacyn's Stalwart): "choose two abilities from among first strike, vigilance, and lifelink" (cards.js keeps
    // one grant per ability, each only while it is among obj.chosenKws)
    if (!r && w) { const km = /^(one|two|three|an?) abilit(?:y|ies) from among ([a-z ,]+?)$/.exec(w); if (km) { const opts = km[2].split(/,? and |, /).map(x => x.trim()).filter(Boolean); const n = { a: 1, an: 1, one: 1, two: 2, three: 3 }[km[1]]; if (opts.length > n) r = { kind: 'keywords', n, opts }; } }
    if (!r && w && def.chooseCardType && /^a card type\b/.test(w)) r = { kind: 'card_type', opts: CARD_TYPES.slice() };
    // T326 (Traveler's Cloak): "choose a land type" for "has landwalk of the chosen type": one of the basic land types (the walk
    // that matters against the opponents' lands; Game#_entered asks with walk, the pilot names the opponents' most common one)
    if (!r && w && /^a land type$/.test(w) && /\bhas landwalk of the chosen type\b/.test(lc(def.text))) r = { kind: 'basic_land_type', whose: 'walk' };
    // T326 (Shimmer): "choose a land type" for "Each land of the chosen type has phasing": a basic land type (Game#_entered asks with
    // phase; the pilot names the type the opponents' lands have most, net of ours); filter.js "of the chosen type" on lands reads it
    if (!r && w && /^a land type$/.test(w) && /\beach land of the chosen type has phasing\b/.test(lc(def.text))) r = { kind: 'basic_land_type', whose: 'phase' };
    // (e3, Roots of Life: "whenever a land of the chosen type an opponent controls becomes tapped": the type the opponents' lands have most)
    if (r && r.kind === 'basic_land_type' && r.opts && /\ba land of the chosen type an opponent controls\b/.test(lc(def.text))) r.whose = 'walk';
    // the land type chosen as it enters: whose land takes it ("this land is / lands you control are the chosen type": ours; an Aura: the enchanted land's)
    if (r && r.kind === 'basic_land_type' && r.whose !== 'walk' && r.whose !== 'phase') r = /\benchanted land is the chosen type\b/.test(lc(def.text)) ? Object.assign(r, { whose: 'enchanted' }) : /\b(?:this land is|lands you control are) the chosen type\b/.test(lc(def.text)) ? Object.assign(r, { whose: 'yours' }) : { unread: l };
    if (r && r.kind === 'card_type' && /\bspells you cast of the chosen type\b/.test(lc(def.text))) r.own = true;   // the choice is for our own spells (the AI names our most common type)
    // P48c: what the choice counts as it enters (the AI's purpose). "enters with a -1/-1 counter on it for each creature that
    // player controls" (Canker Abomination): the opponent with the fewest creatures; "… for each creature you control of the
    // chosen type" (Banner of Kinship): the type with the most creatures on our battlefield now.
    if (r && (r.kind === 'opponent' || r.kind === 'player')) { const cm = /\benters with an? ([+-]1\/[+-]1|[a-z]+) counters? on it for each creature (?:that player|the chosen (?:player|opponent)) controls\b/.exec(lc(def.text)); if (cm) r.prefer = cm[1] === '-1/-1' ? 'fewest_creatures' : 'most_creatures'; }
    if (r && r.kind === 'any_creature' && !/\benchanted creature is a copy of the chosen creature\b/.test(lc(def.text))) r = null;   // (T326: only the Aura's copy reads it)
    if (r && r.kind === 'parity') r.own = /\bwith mana value of the chosen quality ha(?:s|ve)\b/.test(lc(def.text));   // P48c: a benefit to that quality (Ashling's Prerogative's haste): our own creatures' parity; else the opponents'
    if (r && r.kind === 'creature_type' && /\benters with an? [a-z+\/1-]+ counters? on it for each creature you control of the chosen type\b/.test(lc(def.text))) r.count = 'battlefield';
    // T344: "secretly choose an opponent" (Guardian Archon, Emissary of Grudges): the same choice, kept hidden from the other
    // players until a "Reveal the player you chose" cost shows it (Game#_entered obj.secret; read/activated.js reveal_choice)
    if (r && /\bsecretly choose\b/.test(l)) r.secret = true;
    // "you may choose": none is a choice too; read only where the card says so (T326 Scheming Fence), else the line stays unread
    if (r && r.kind === 'nonland_perm' && !(/\bactivated abilities of the chosen permanent can'?t be activated\b/.test(lc(def.text)) && /\bhas all activated abilities of the chosen permanent except for loyalty abilities\b/.test(lc(def.text)))) r = null;
    if (/\byou may (?:secretly )?choose\b/.test(l)) { if (!r || r.kind !== 'nonland_perm') continue; r.may = true; }   // (other "you may choose" lines: not this reader's, as before)
    // T326 (Anointed Peacekeeper): "As this creature enters, look at an opponent's hand, then choose any card name": the name is chosen
    // having seen that hand (Game#_entered lookOpp; pilot.chooseCardName ctx.seenHand)
    if (r && r.kind === 'card_name' && /, look at an opponent'?s hand, then choose\b/.test(l)) r.lookOpp = true;
    if (r && r.kind === 'card_type' && /, look at an opponent'?s hand, then choose\b/.test(l)) r.lookOpp = true;   // c5c34c (Arachne, Psionic Weaver: Game#_entered; pilot.chooseCardType seenHand)
    // tw a27 (Iona, Shield of Emeria): "choose a color" for "Your opponents can't cast spells of the chosen color": a choice that harms
    // what has the colour (pilot.chooseColor harm: the opponents' most common colour)
    if (r && r.kind === 'color' && !r.only && /\byour opponents can'?t cast spells of the chosen colou?r\b/.test(lc(def.text))) r = Object.assign({}, r, { harm: true });
    // mix186 g18 (Riders of Gavony: "Human creatures you control have protection from creatures of the chosen type"): a type to be
    // protected from harms that type (pilot.chooseCreatureType harm: the opponents' most common, not our own Humans)
    if (r && r.kind === 'creature_type' && /\bprotection from (?:creatures of )?the chosen (?:creature )?type\b/.test(lc(def.text))) r = Object.assign({}, r, { harm: true });
    out.push(r || { unread: l });
  }
  def.rdChoose = out.length ? out : null;
  return out;
}

/** "As this enchantment enters, choose Mardu or Jeskai." with "• Mardu — …" abilities (the Sieges): the names, lower case, or null. */
function namedModes(d) {
  const m = /\bas this [a-z]+ enters(?: the battlefield)?, choose ([a-z]+) or ([a-z]+)\.(?:\n|$)/i.exec((d && d.text) || ''); if (!m) return null;
  const ns = [m[1].toLowerCase(), m[2].toLowerCase()];
  return ns.every(n => new RegExp('•\\s*' + n + ' —', 'i').test(d.text || '')) ? ns : null;
}

// The words of one choose effect: its own text, else the ability's first "choose …" sentence that is not a target or mode.
function words(e, a) {
  // (e2 The Rise of Sozin: a Saga chapter's "II — " before the choice is the chapter's number, not its words)
  const own = lc(e.text).trim().replace(/^[ivx]+(?:,\s*[ivx]+)*\s*[—–-]\s*/u, '');
  if (own) return own.replace(/\.$/, '');
  const at = lc(a && a.text);
  const s = at.split(/(?<=\.)\s+|\n/).map(x => x.replace(/^[^:]*:\s*/, '').replace(/^(?:when|whenever|at)\b[^,]*, /, '').replace(/^[ivx]+(?:,\s*[ivx]+)*\s*[—–-]\s*/u, '').trim()).find(x => /\bchoose\b|of your choice/.test(x) && !/\bchoose (?:one|two|three|up to|any number)\b/.test(x));
  return s ? s.replace(/\.$/, '') : '';
}

function readWords(w, e, a, def) {
  // T326 (Stiltstrider, Bioluminary): "then you may put a sticker on a nonland permanent you own" filed as a choice: as read/put_counter.js's
  // 'sticker', no player here brings a sticker sheet (103.2d), so none is put (effects.js choose 'sticker')
  if (/^(?:then )?(?:you may )?put an? (?:name |art |ability )?sticker on (?:(?:a|target|another) [a-z ,-]+?|it)$/.test(w)) return { form: 'sticker' };   // ("on it": _____-o-saurus)
  // T326 (Disciple of Caelus Nin): "starting with you, each player chooses up to five permanents they control": each keeps that many (effects.js
  // choose 'keep_n': ctx.keptChosen, the phase_out after it)
  { const km = /^starting with you, each player chooses up to (one|two|three|four|five) permanents they control$/.exec(w); if (km) return { form: 'keep_n', n: { one: 1, two: 2, three: 3, four: 4, five: 5 }[km[1]] }; }   // ("on it": _____-o-saurus)
  // T326 (Puca's Eye): "draw a card, then choose a color" filed as the choice's words: the draw is its own step
  if (/^draw (?:a|one|two|three) cards?, then choose /.test(w) && ((a && a.effects) || []).some(x => x && x.op === 'draw')) return readWords(w.replace(/^draw [^,]+, then /, ''), e, a, def);
  // T326 (Spellbook Seeker): "This creature enters prepared." filed as a choice holding its reminder ("…: while it's prepared, you may
  // cast a copy of its spell"): cards.js def.entersPrepared, Game#move prepares it (722.3a); nothing resolves
  // c5 (Brimstone Vandal): "If it's neither day nor night, it becomes day as this creature enters.": Game#_entered (d.rdReps.day,
  // read/replacement.js day) makes it day; the data's choose is that
  // t326 (Jace, Multiverse Architect): "<name> can be your commander." filed as a choice: a deck-building rule, nothing in play (as
  // read/restriction.js DECK_RULE)
  if (a && (!a.kind || a.kind === 'static') && def && def.name && (w === lc(def.name).split(' // ')[0] + ' can be your commander' || (w === 'can be your commander' && lc(String(a.text || '')).replace(/\.$/, '').trim() === lc(def.name).split(' // ')[0] + ' can be your commander'))) return { form: 'by', by: 'deck_rule' };   // (a403 Sifa Grent: the data's words without the name)
  // online b44 / mix17 (Graham O'Brien, Nyssa of Traken): the data's words for Doctor's companion (702.124m: a deck-building rule; run.js pairs them)
  if (a && (!a.kind || a.kind === 'static') && def && def.keywords && def.keywords.has && def.keywords.has("doctor's companion") && /^(?:you can have two commanders if the other is the doctor|doctor'?s companion: may be a second commander alongside a time lord doctor)\.?$/.test(w)) return { form: 'by', by: 'deck_rule' };
  if (/^it becomes day(?: as (?:this [a-z]+|~) enters)?$/.test(w) && a && a.kind === 'replacement' && /^if it'?s neither day nor night, it becomes day as (?:this [a-z]+|~) enters\.?$/.test(String(a.text || '').toLowerCase().trim())) return { form: 'by', by: 'replacement' };
  if (def && def.prepDef && def.entersPrepared && /^(?:(?:~|this creature) )?enters prepared(?:$|:)/.test(w)) return { form: 'by', by: 'prepared' };
  // e3e415 (Urza, Planeswalker): "You may activate the loyalty abilities of Urza twice each turn rather than only once." filed as a choice:
  // read/restriction.js rdr pwTwiceSelf, Game#loyaltyOptions allows a second activation of this planeswalker's own each turn
  if (a && (!a.kind || a.kind === 'static') && def && /^you may activate the loyalty abilities of .+ twice each turn rather than only once$/.test(w) && require('./restriction').rdr(def).pwTwiceSelf) return { form: 'by', by: 'restriction' };
  // T326 (Gollum, Scheming Guide): "choose land or nonland. An opponent guesses whether the top card of your library is the chosen kind.":
  // the choice and the guess (effects.js choose 'guess_kind': ctx.guessedRight; read/branch.js 'guessed_right')
  if (/^choose land or nonland\. an opponent guesses whether the top card of your library is the chosen kind\.?$/.test(w)) return { form: 'guess_kind' };
  // T326 (The Toymaker's Trap): "secretly choose a number between 1 and 5 that hasn't been chosen. If you do, an opponent guesses
  // which number you chose, then you reveal the number you chose." (effects.js choose 'guess_num': ctx.guessedRight, ctx.guessedNum)
  { const m = /^secretly choose a number between (\d+) and (\d+) that hasn'?t been chosen\. if you do, an opponent guesses which number you chose, then you reveal the number you chose\.?$/.exec(w);
    if (m) return { form: 'guess_num', lo: +m[1], hi: +m[2] }; }
  // "As you create your deck, circle two of the colors below." (Cryptic Spires): made before the game; the circled colours are
  // the deck's (read/add_mana.js 'circled', Game#manaEnv)
  if (/^circle two of the colou?rs below$/.test(w) && /^as you create your deck, circle two of the colou?rs below\.?$/.test(lc(a && a.text))) return { form: 'deck_circle' };
  const at = lc(a && a.text), t = w;
  let m;
  // "Whenever you cast a permanent spell with a mana cost that contains {X}, double the value of X" (Unbound Flourishing): the
  // spell's X, chosen as it was cast (107.3), doubled while it is on the stack (effects.js form 'double_x')
  if (/^double the value of x$/.test(t) && a && a.trigger && a.trigger.event === 'cast_spell') return { form: 'double_x' };
  // T20: "Each player chooses a creature type." of a spell (Harsh Mercy): the spell's choice, made by runList as it resolves
  // (spellChoice each: src.chosenTypes); this data step is that choice
  if (/^each player chooses a creature type\b/.test(t || at) && def && spellChoice(def) && spellChoice(def).each) return { form: 'spell_each' };
  // the effect is the "As this enters, choose …" replacement itself
  if (a && a.kind === 'replacement' && /^as (?:this|~|[a-z0-9 ,'-]+?) enters\b/.test(at.split(lc(def && def.name)).join('~'))) {
    const ch = enterChoices(def);
    return ch.length && !ch.some(c => c.unread) ? { form: 'enters' } : { unread: (ch.find(c => c.unread) || {}).unread || at || '(no words)' };
  }
  if (e.choice === 'basic_land_type' && /\bbasic land type of your choice\b/.test(at)) return { form: 'value', kind: 'basic_land_type' };
  if (e.choice === 'color' && /^\{x\}: put an? [a-z]+ counter on this aura and choose a colou?r\. x is the number of [a-z]+ counters on this aura\.?$/.test(at)) return { form: 'value', kind: 'color', last: true };   // t326 (Chromatic Armor): a new colour, the last chosen
  if (e.choice === 'creature_type' && /(?:^|: )creatures of the creature type of your choice attack this turn if able\.?$/.test(at)) return { form: 'value', kind: 'creature_type', harm: true };   // t326 (Walking Desecration)
  // T11: "You can have a Background as a second commander." (choose a background's reminder, 702.124k): deck building, nothing in play
  if (/^you can have a background as a second commander$/.test(t)) return { form: 'deck' };
  if (/^(?:(?:~|[a-z0-9][a-z0-9 ,'-]*) )?can be your commander$/.test(t) && /\bcan be your commander\.?$/.test(at)) return { form: 'deck' };   // c5c34c (Ashaya's Enduring Bond: "~ can be your commander", a deck-building rule filed as a choice)
  // the same reminder with its head cut off by the data ("a Background as a second commander" under "Choose a Background")
  if (/^a background as a second commander$/.test(t) && /^choose a background\b/.test(at)) return { form: 'deck' };
  // T69: the vote sentence of a voting ability (effects.js runVote casts the votes as the ability resolves, read/vote.js), and
  // "While voting, you may vote an additional time" (701.38d, read/vote.js extraOf): nothing of their own to do
  if (/\beach (?:player|opponent) (?:secretly )?votes for\b/.test(t) && a && require('./vote').of(a.text) && !require('./vote').of(a.text).unread) return { form: 'vote' };
  if (/^you (?:may vote an additional time|get an additional vote)$/.test(t)) return { form: 'vote_extra' };
  // T138: "Target opponent reveals their hand. You choose a [nonland] card from it. That player discards that card." (Coercion,
  // Unmask): the choice is the discard's after it (read/discard.js rd.caster: you choose, from that player's revealed hand;
  // rd.cf the kind), filed here as its own sentence
  { const cm = /^you choose (a|an) (nonland )?card from it$/.exec(t);
    if (cm && a && Array.isArray(a.effects)) {
      const i = a.effects.indexOf(e), nx = i >= 0 ? a.effects[i + 1] : null, pv = i > 0 ? a.effects[i - 1] : null;
      let dr = null; try { dr = nx && nx.op === 'discard' ? require('./discard').read(nx, a, def) : null; } catch (_) { dr = null; }
      const nonland = !!(dr && dr.cf && (dr.cf.notTypes || []).includes('land'));
      if (pv && pv.op === 'reveal' && dr && !dr.unread && dr.caster && dr.n === 1 && nonland === !!cm[2] && (!dr.cf || nonland && Object.keys(dr.cf).length === 1)) return { form: 'by', by: 'discard' };
    } }
  // e2 (Ichormoon Gauntlet): "Choose a counter on target permanent. Put an additional counter of that kind on that permanent.": the
  // put_counter step after it (read/put_counter.js another_kind) chooses the permanent and the kind
  if (/^choose a counter on target permanent$/.test(t) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), nx = i >= 0 ? a.effects[i + 1] : null; let pr = null;
    try { pr = nx && nx.op === 'put_counter' ? require('./put_counter').read(nx, a, def) : null; } catch (_) { pr = null; }
    if (pr && !pr.unread && pr.form === 'another_kind' && pr.scope === 'one') return { form: 'by', by: 'put_counter' };
  }
  // c5 (Blitzwing): "choose flying or indestructible at random. ~ gains that ability …": the grant after it chooses (read/grant_keyword.js rd.random)
  if (/^choose [a-z ]+ or [a-z ]+ at random$/.test(t) && a && Array.isArray(a.effects)) {
    const nx = a.effects[a.effects.indexOf(e) + 1];
    if (nx && nx.op === 'grant_keyword') { let r = null; try { r = require('./grant_keyword').read(nx, a, def); } catch (_) { r = null; } if (r && r.form === 'choice' && r.random) return { form: 'by', by: 'grant_keyword' }; }
  }
  // T138: "At the beginning of combat on your turn, choose an opponent at random. <This creature> attacks that player this
  // combat if able" (Raving Dead, Ruhan of the Fomori, Knight Rampager): the random pick is the next effect's, the must_attack
  // restriction read as attack_at 'random_opp' (effects.js picks among its controller's living opponents with the game's rng)
  if (/^choose an opponent at random(?: that (?:this creature|~) didn'?t attack during your last combat)?$/.test(t) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), nx = i >= 0 ? a.effects[i + 1] : null;
    const r = nx && nx.op === 'restriction' ? require('./restriction').of(nx, a) : null;
    if (r && r.form === 'attack_at' && r.attackAt === 'random_opp') return { form: 'by', by: 'attack_at' };
  }
  // T326 (Abby, Merciless Soldier): "Abby enters under the control of an opponent of your choice." filed as a choose in the
  // replacement: read/replacement.js enter_under_opp (rdReps.enterUnderOpp, Game#move) does it
  if (a && a.kind === 'replacement' && /^(?:~|this (?:creature|permanent)|[a-z][a-z0-9,' -]*?) enters(?: the battlefield)? under the control of an opponent of your choice$/.test(t) && (() => { try { const R = require('./replacement'); const r = R.read({ a: JSON.parse(JSON.stringify(a)) }, def); return !!r && r.form === 'enter_under_opp'; } catch (_) { return false; } })()) return { form: 'by', by: 'replacement' };
  // e2 (O-Kagachi Made Manifest): "defending player chooses a nonland card in your graveyard" is the return's after it (reanimate 'opp_choice')
  if (/^defending player chooses an? (?:nonland )?card in your graveyard$/.test(t) && a && Array.isArray(a.effects)) {
    const nx = a.effects[a.effects.indexOf(e) + 1];
    let r = null; try { r = nx && nx.op === 'return_from_gy' ? require('./reanimate').read(nx, a, def) : null; } catch (_) { r = null; }
    if (r && r.form === 'opp_choice') return { form: 'by', by: 'return_from_gy' };
  }
  // T11: "Each player chooses a creature or planeswalker they control, then sacrifices the rest" (Single Combat): the choice is
  // the next effect's, sacrifice_forced form 'rest' (it keeps one of each player's, chosen by that player)
  if (/^each player chooses an? [a-z]+(?: or [a-z]+)? they control$/.test(t) && a && Array.isArray(a.effects)) {
    const nx = a.effects[a.effects.indexOf(e) + 1];
    if (nx && nx.op === 'sacrifice_forced' && /^then sacrifices the rest$/.test(lc(nx.text))) return { form: 'by', by: 'sacrifice_forced' };
  }
  // T11: a die result "1—9 | X is one." (Wand of Wonder): X for the rest of the ability
  if ((m = /^(?:\d+(?:—\d+|\+)? \| )?x is (one|two|three|four|five|\d+)$/.exec(t)))   // (T326: the row range may be the roll's, read/roll_die.js)
  return { form: 'set_x', n: { one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]] || +m[1] };
  // T326 day C (Alacrian Armory): "Choose up to one target Mount or Vehicle you control. Until end of turn, that permanent becomes
  // saddled if it's a Mount and becomes an artifact creature if it's a Vehicle." (702.171b saddled; a Vehicle a creature as if crewed:
  // effects.js; the two branches after it are this form's, cards.js rdBy)
  if (/^choose up to one target mount or vehicle you control$/.test(t) && /\bchoose up to one target mount or vehicle you control\. until end of turn, that permanent becomes saddled if it'?s a mount and becomes an artifact creature if it'?s a vehicle\b/.test(at) && e.target && e.target.up_to) return { form: 'mount_vehicle' };
  // T11: "Choose up to one target creature, then airbend all other creatures." (Avatar's Wrath): the target is the one the
  // airbend spares (exile rd.spare reads ctx.chosenSpare)
  if (/^choose up to one target creature, then airbend all other creatures\.?$/.test(t || (at.split(/\n/)[0] || '').trim()) && e.target && e.target.n_targets && e.target.up_to) return { form: 'spare_pick' };
  // T50: "<X> becomes the color / creature type of your choice [until end of turn]" (Kavu Chameleon, Mistform Wall, Distorting
  // Lens): the change_type beside it makes the choice as it resolves (sp.chosenC / sp.chosen 'pick', effects.js shapeOp asks the
  // pilot or the person). Only when that change is read whole: a scope with words of its own ("any number of target creatures")
  // stays unread here.
  // (e3 Shyft: "you may have this creature become the color or colors of your choice": one colour, as Prismatic Lace, read/change_type.js)
  if ((/\bbecomes? the (?:colou?r|creature type) of your choice\b/.test(t || at) || (/^the colou?r or colou?rs of your choice$/.test(t) && /\bbecomes? the colou?r or colou?rs of your choice\b/.test(at))) && a && Array.isArray(a.effects)) {
    const sib = a.effects.find(x => x && x.op === 'change_type' && x.rd && !x.rd.unread && x.rd.sp && (x.rd.sp.chosenC === 'pick' || x.rd.sp.chosen === 'pick'));
    const kindOk = sib && (/creature type/.test(t || at) ? sib.rd.sp.chosen === 'pick' : sib.rd.sp.chosenC === 'pick');
    if (kindOk && !(sib.rd.scope && sib.rd.scope.filter && sib.rd.scope.filter.text)) return { form: 'by', by: 'change_type' };
  }
  // T215: "… gains your choice of vigilance, lifelink, or indestructible …" (Gideon Blackblade): the grant_keyword beside it reads
  // the choice (read/grant_keyword.js form 'choice': effects.js asks the pilot or the person); this restates it
  if ((m0 => m0 && a && Array.isArray(a.effects) && a.effects.some(x => x && x.op === 'grant_keyword' && (x.rd || require('./grant_keyword').read(x, a, def)) && x.rd.form === 'choice' && !x.rd.unread && x.rd.choice.length === m0[1].split(/,? or |, /).length && m0[1].split(/,? or |, /).every(k => x.rd.choice.some(c => c.kw === k.trim()))))(/^your choice of ([a-z, ]+?)\.?$/.exec(t))) return { form: 'by', by: 'grant_keyword' };
  // T326 (Coin of Fate): "An opponent chooses one of the exiled cards." the reanimate's choice (read/reanimate.js coin_split)
  // c5c34c (Dr. Leonard "Bones" McCoy): "Choose up to one other target creature. When it dies this turn, return that card to the battlefield
  // under its owner's control with a +1/+1 counter on it at the beginning of the next end step.": Melira's pick, creatures only (the
  // reanimate after it is runList FLOW 27's delayed return)
  if (/^choose up to one other target creature$/.test(t) && /• choose up to one other target creature\. when it dies this turn, return that card to the battlefield under its owner'?s control with a \+1\/\+1 counter on it at the beginning of the next end step\.?$/.test(at)) return { form: 'save_target', creatureOnly: true, upTo: true };
  // T326 (Arcum's Whistle): "Choose target non-Wall creature the active player has controlled continuously since the beginning of the turn.": the
  // target the rest acts on (effects.js choose 'active_pick'; the pay-or branch, read/branch.js opp_tax per 'pick_mv')
  if (/^choose target non-wall creature the active player has controlled continuously since the beginning of the turn$/.test(t) && /\{3\}, \{t\}: choose target non-wall creature the active player has controlled continuously since the beginning of the turn\. that player may pay \{x\}, where x is that creature'?s mana value\. if they don'?t pay, the creature attacks this turn if able, and at the beginning of the next end step, destroy it if it didn'?t attack this turn\./.test(at)) return { form: 'active_pick' };
  if (/^choose another target creature or artifact$/.test(t) && /^exile [^:]+: choose another target creature or artifact\. when it'?s put into a graveyard this turn, return that card to the battlefield under its owner'?s control\.?$/.test(at)) return { form: 'save_target' };   // c5c34c (Melira, the Living Cure): the delayed return after it watches it (effects.js choose; runList FLOW 27)
  if (/^choose target creature an opponent controls$/.test(t) && /\bwhen [^.]* dies, exile it and choose target creature an opponent controls\. when that creature leaves the battlefield, return this card from exile to the battlefield under its owner'?s control\b/.test(at)) return { form: 'link_target' };   // T326 (Lucius the Eternal: its target is the delayed trigger's link, effects.js choose)
  // T326 (Clara Oswald): "If ~ is your commander, choose a color before the game begins. ~ is the chosen color.": the commander's colour,
  // chosen as the game begins (Game#openingHandActions, obj.chosenColor; the change_type beside it reads it)
  if (/^choose a colou?r before the game begins$/.test(t) && a && a.kind === 'static' && e.condition && /^if [^,]+ is your commander$/i.test(String(e.condition.text || '').trim())
      && def && (() => { const nm = lc(def.name).split(' // ')[0]; return lc(at).split(nm).join('~') === "if ~ is your commander, choose a color before the game begins. ~ is the chosen color."
        || / — if ~ is your commander, choose a color before the game begins\. ~ is the chosen color\.$/.test(lc(at).split(nm).join('~')); })()) return { form: 'pregame_colour', condRead: true };
  /* c5c34c (The Prismatic Piper): the same, filed as a game_begins replacement of its own and the static "~ is the chosen color." beside it */
  if (/^choose a colou?r before the game begins$/.test(t) && a && a.kind === 'replacement' && a.replaces && a.replaces.event === 'game_begins' && e.condition && /^if [^,]+ is your commander$/i.test(String(e.condition.text || '').trim())
      && def && (() => { const nm = lc(def.name).split(' // ')[0]; return lc(at).split(nm).join('~') === 'if ~ is your commander, choose a color before the game begins.'
        && (def.statics || []).some(r => r && r.a && lc(r.a.text).split(nm).join('~') === '~ is the chosen color.'); })()) return { form: 'pregame_colour', condRead: true };
  // T326 (Abuna's Chant): entwine's reminder filed as its own line, "Choose both if you pay the entwine cost" (702.42a): the keyword's (read/modal.js cost 'entwine')
  if (/^choose (?:both|all) if you pay the entwine cost$/.test(t) && def && def.keywords && def.keywords.has && def.keywords.has('entwine')) return { form: 'by', by: 'entwine' };
  // T326 (Wormfang Crab): "an opponent chooses a permanent you control other than this creature and exiles it": the exile's choice (read/exile.js opp_picks_mine)
  if (/^an opponent chooses an? (?:permanent|creature|artifact|enchantment|land) you control other than (?:this creature|~)$/.test(t) && /\bchooses an? [a-z]+ you control other than (?:this creature|~) and exiles it\b/.test(at)) return { form: 'by', by: 'exile' };
  if (/^an opponent chooses one of the exiled cards$/.test(t) && /\ban opponent chooses one of the exiled cards\. you put that card on the bottom of your library and return the other to the battlefield tapped\b/.test(at)) return { form: 'by', by: 'reanimate' };
  // T326 (Fell Beast's Shriek): "Each opponent chooses a creature they control. Tap and goad the chosen creatures.": the tap's
  // own reading makes the choices (read/tap.js 'opp_choice'; the goad acts on what it tapped)
  if (/^each opponent chooses a creature they control$/.test(t) && /\beach opponent chooses a creature they control\. tap and goad the chosen creatures\b/.test(at)) return { form: 'by', by: 'tap' };
  if (/^target opponent chooses a creature they control$/.test(t) && /^target opponent chooses a creature they control\. other creatures they control can'?t block this turn\.?$/.test(at.trim())) return { form: 'by', by: 'restriction' };   // e3e415 (Eunuchs' Intrigues: read/restriction.js keepChosen)
  // T72: "You may choose new targets for it." after "Gain control of target … spell." (Commandeer): the gain_control's own
  // reading asks it (read/gain_control.js form 'spell', newTargets 'may'; effects.js stealSpell)
  if (/^you may choose new targets for it$/.test(t) && a && Array.isArray(a.effects) && /\bgain control of target (?:[a-z]+ )?spell\b/.test(at)) {
    const sib = a.effects.find(x => x && x.op === 'gain_control');
    if (sib && require('./gain_control').read(sib, a, def, null) && sib.rd.form === 'spell' && sib.rd.newTargets === 'may') return { form: 'by', by: 'gain_control' };
  }
  // T315: "planeswalk" / "chaos ensues" (Will of the Planeswalkers: Path of the Pyromancer & co.; Missy): Planechase actions
  // (701.31, 309.7, 901). These games have no planar deck and no plane, so neither does anything: form 'planechase'.
  if (/^(?:then )?planeswalk$|^(?:then )?chaos ensues$/.test(t)) return { form: 'planechase' };
  // T315: "target opponent" filed on its own beside "Target creature attacks target opponent this turn if able" (Dulcet
  // Sirens, Ravener): the restriction's own reading (attack_at 'tgt_opp') chooses that player as its second target
  // T326 (The Brothers' War II): "Choose two target players." the restriction after it chooses them (read/restriction.js attack_pair)
  if (/^choose two target players\.?$/.test(t) && a && Array.isArray(a.effects) && a.effects.some(x => x && x !== e && x.op === 'restriction' && (() => { const r = require('./restriction').of(x, a); return r && !r.unread && r.form === 'attack_pair'; })())) return { form: 'by', by: 'restriction' };
  if (/^target opponent$/.test(t) && a && Array.isArray(a.effects) && a.effects.some(x => x && x !== e && x.op === 'restriction' && (() => { const r = require('./restriction').of(x, a); return r && !r.unread && r.form === 'attack_at' && r.attackAt === 'tgt_opp'; })())) return { form: 'by', by: 'restriction' };
  // trip3 (Capricopian): "then you may reselect which player this creature is attacking": the source itself, players only (506.4)
  if (/^(?:then )?you may reselect which player this creature is attacking$/.test(t)) return { form: 'reattack', who: 'self', playersOnly: true };
  // T315: "you may reselect which player or permanent <an attacking creature> is attacking" (Portal Mage, Misleading Signpost,
  // Tuvok, Windshaper Planetar; 506.4, the attack is not declared again): who 'target' (n targets, upTo) or 'each' attacking creature
  if ((m = /^(?:choose (up to )?(one|two|three) target attacking creatures?\. for each of them, |(for each attacking creature, ))?you may reselect which player or permanent (target attacking creature|that creature) is attacking$/.exec(t))) {
    if (m[4] === 'target attacking creature' && !m[2] && !m[3]) return { form: 'reattack', who: 'target', n: 1, upTo: false };
    if (m[4] === 'that creature' && m[2]) return { form: 'reattack', who: 'target', n: { one: 1, two: 2, three: 3 }[m[2]], upTo: !!m[1] };
    if (m[4] === 'that creature' && m[3]) return { form: 'reattack', who: 'each' };
  }
  // T315: "Then choose another attacking creature with lesser power." before "That creature gains …" (Kamiz): one attacking
  // creature other than the ability's target, with less power than it, chosen as it resolves (not a target); the next effect
  // acts on it (ctx.those). With no such creature nothing is chosen and the next effect does nothing.
  if (/^(?:then )?choose another attacking creature with lesser power$/.test(t) && a && Array.isArray(a.effects)) {
    const i = a.effects.indexOf(e), nx = a.effects[i + 1];
    if (nx && nx.target && nx.target.object && (/^that creature\b/.test(lc(nx.text)) || /^chosen attacking creature with lesser power$/.test(lc(nx.target.object.text)))) { Object.defineProperty(nx, 'rdThose', { value: true, configurable: true, writable: true }); return { form: 'lesser_pick', among: 'attacking', other: true, lesser: 'power' }; }
  }
  // T326: "Choose target creature you control. Until end of turn, all damage that would be dealt to you and creatures you control is
  // dealt to the chosen creature instead" (Heroic Sacrifice), "I, II — Choose a creature you control. Until your next turn, all damage
  // that would be dealt to creatures you control is dealt to that creature instead." (Ascent of the Worthy): one creature of yours,
  // the damage redirect's (read/prevent_damage.js redirect 'chosen': ctx.last / ctx.aimed)
  if ((m = /^(?:(?:i|ii|iii|iv|i, ii|ii, iii) — )?choose (target|a) creature you control$/.exec(t)) && a && Array.isArray(a.effects)) {
    const nx = a.effects[a.effects.indexOf(e) + 1];
    if (nx && nx.op === 'prevent_damage' && /\bis dealt to (?:the chosen creature|that creature) instead\b/.test(lc(nx.text))) return { form: 'own_pick', targeted: m[1] === 'target' };
  }
  // e2 (Armed and Armored): "Choose a Dwarf you control. Attach any number of Equipment you control to it.": one creature of yours of
  // that subtype, chosen as it resolves (not a target); the attach after it is to that one (read/attach.js any_to, ctx.last)
  if ((m = /^choose an? ([a-z]+) you control$/.exec(t)) && m[1] !== 'creature' && a && Array.isArray(a.effects)) {
    const nx = a.effects[a.effects.indexOf(e) + 1];
    if (nx && nx.op === 'attach' && new RegExp('\\bchoose an? ' + m[1] + ' you control\\. attach any number of equipment you control to it\\b').test(lc(a.text || ''))) return { form: 'own_pick', targeted: false, sub: m[1], forEquip: true };
  }
  /* c5c34c (Reflecting Mirror): "Change the target of target spell with a single target if that target is you. The new target must be a
     player. X is twice the mana value of that spell.": a spell whose one target is you, to another player; X set by it (effects.js
     mirrorPick: Game#activatable pays it; retarget onlyYou / toPlayer / xTwiceMv) */
  if (/^change the target of target spell with a single target if that target is you\. the new target must be a player\. x is twice the mana value of that spell$/.test(t) && a && a.kind === 'activated') return { form: 'retarget', kind: 'spell', single: true, may: false, onlyYou: true, toPlayer: true, xTwiceMv: true };
  // T315: "you may choose new targets for any number of other spells and/or abilities" (Boltbender): every other item on the stack
  if (/^you may choose new targets for any number of other spells and\/or abilities$/.test(t)) return { form: 'retarget_all', may: true };
  // e3e415 (Captured by the Consulate): "Whenever an opponent casts a spell, if it has a single target, change the target to enchanted creature if
  // able.": the spell cast (the event's), its one target moved to the Aura's creature when that is a legal target for it (effects.js to_host_evt)
  if (/^change the target to enchanted creature if able$/.test(t) && a && a.trigger && a.trigger.event === 'cast_spell') return { form: 'to_host_evt' };
  if (/change the target of target instant or sorcery spell with a single target to this creature/.test(t)) return { form: 'to_self' };
  // trip3 (Torchling): "Change the target of target spell that targets only this creature": a spell whose one target is this; its new target chosen as this resolves (effects.js retarget onlySelf)
  if (/^change the target of target spell that targets only (?:this creature|~)$/.test(t.split(lc(def && def.name)).join('~'))) return { form: 'retarget', kind: 'spell', single: true, may: false, onlySelf: true };
  // e3e415 (Silver Wyvern): "Change the target of target spell or ability that targets only this creature. The new target must be a
  // creature.": Torchling's, a spell or an ability, the new target a creature (effects.js retarget onlySelf, toCreature)
  if (/^change the target of target spell or ability that targets only (?:this creature|~)\. the new target must be a creature$/.test(t.split(lc(def && def.name)).join('~'))) return { form: 'retarget', kind: 'spell or ability', single: true, may: false, onlySelf: true, toCreature: true };
  // T326 (Quicksilver Dragon, cards.js onlySelfRetargetBranch): "if target spell has only one target and that target is this creature,
  // change that spell's target to another creature": any spell is the target; the change only if its one target is this (effects.js retarget ifOnlySelf)
  if (/^if target spell has only one target and that target is (?:this creature|~), change that spell's target to another creature$/.test(t.split(lc(def && def.name)).join('~'))) return { form: 'retarget', kind: 'spell', single: true, may: false, ifOnlySelf: true, toCreature: true };
  // T50: "change the target of target spell that targets only a single creature to this creature" (Muck Drubb): any spell (an
  // Aura spell too), not optional (must)
  // t326 (Rebound): "change the target of target spell that targets only a player. the new target must be a player" (effects.js retarget plOnly)
  if (/^change the target of target spell that targets only a player\. the new target must be a player$/.test(t)) return { form: 'retarget', kind: 'spell', single: true, may: false, plOnly: true };
  if (/^change the target of target spell that targets only a single creature to (?:this creature|~)$/.test(t.split(lc(def && def.name)).join('~'))) return { form: 'to_self', anySpell: true, must: true };
  // (e3e415, Sideswipe: "you may change any targets of target Arcane spell": kind 'arcane spell', effects.js retarget)
  if ((m = /^(?:\+ ?\{[^}]+\}(?:\{[^}]+\})* — )?(you may )?(?:change (?:the targets?|any targets) of|choose new targets for) target (spell or ability|spell|instant or sorcery spell|activated ability|arcane spell)( with a single target)?$/.exec(t))) return { form: 'retarget', kind: m[2], single: !!m[3], may: !!m[1] };   // (T11: a spree mode's "+ {1} —", Return the Favor)
  // e2 (Wyll's Reversal): "Choose target spell or ability with one or more targets." holds that item for the rows after it (hold);
  // "You may choose new targets for that spell or ability." retargets the held one (held)
  if (/^choose target spell or ability with one or more targets$/.test(t)) return { form: 'retarget', kind: 'spell or ability', single: false, may: true, hold: true };
  if (/^you may choose new targets for that spell or ability$/.test(t) && a && /^choose target spell or ability with one or more targets\./.test(lc(a.text || ''))) return { form: 'retarget', kind: 'spell or ability', single: false, may: true, held: true };
  // T11: "Change a target of target spell or ability to this creature." (Spellskite): one of its targets becomes this, if this
  // is a legal target for it (115.7d); otherwise nothing changes
  if ((m = /^change a target of target (spell or ability|spell|instant or sorcery spell) to (?:this creature|~)$/.exec(t.split(lc(def && def.name)).join('~')))) return { form: 'retarget', kind: m[1], single: false, may: false, toSelf: true };
  // e3 (Meddle): "If target spell has only one target and that target is a creature, change that spell's target to another creature.":
  // a spell with a single target that is a creature; it moves to another creature (effects.js retarget crOnly; the branch is this)
  if (/^change that spell'?s target to another creature$/.test(t) && a && /^if target spell has only one target and that target is a creature, change that spell'?s target to another creature\.?$/.test(lc(a.text || '').trim())) return { form: 'retarget', kind: 'spell', single: true, may: false, crOnly: true };
  // T175: "Choose a player with the most life or tied for most life." (The Black Gate): chosen as it resolves (not a target)
  if (/^choose a player with the most life or tied for most life$/.test(t)) return { form: 'player_most_life' };
  if ((m = /^for each player, choose a creature with power (\d+) or less that player controls$/.exec(t))) return { form: 'spared', power: +m[1] };
  // mix118 (Sculpted Sunburst): one creature of ours, then each opponent one of theirs with power no greater (src.sparedNow; the
  // exile after it reads "not chosen by any player this way")
  if (/^choose a creature you control, then each opponent chooses a creature they control with equal or lesser power$/.test(t)) return { form: 'spared_le' };
  // "You may choose a creature. ~ deals 3 damage to each creature not chosen this way." (Thunderwave's 10-19 row): any one
  // creature, or none, chosen as it resolves; the effect after it reads "not chosen this way" (filter.js, src.sparedNow)
  if (/^(?:\d+[—–-]\d+ \| )?you may choose a creature$/.test(t) && /\beach creature not chosen this way\b/.test(at)) return { form: 'spared_may' };
  // T179: "For each player, choose a creature that player controls" (The Eternal Wanderer) / "For each player, you choose from
  // among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker" (Tragic Arrogance):
  // the caster chooses for every player, one permanent of each kind (ctx.spared; the sacrifice after it reads it: form 'spared_rest')
  if (/^for each player, choose a creature that player controls$/.test(t)) return { form: 'spared', power: null, kinds: ['creature'] };
  if ((m = /^for each player, you choose from among the permanents that player controls (an? [a-z, ]+)$/.exec(t))) {
    const kinds = m[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.replace(/^an?\s+/, '').trim()).filter(Boolean);
    if (kinds.length && kinds.every(k => ['artifact', 'creature', 'enchantment', 'planeswalker', 'battle', 'land'].includes(k))) return { form: 'spared', power: null, kinds };
  }
  if (/\bthe ring tempts you\b/.test(t + ' ' + at) && /ring-bearer|ring tempts you/.test(t)) return { form: 'ring' };
  // "Choose a color. …" / "you may choose a color" / "Choose a creature type other than Wall." (resolution)
  // T326 (Triarch Stalker): "Targeting Relay — At the beginning of combat on your turn, choose an opponent." with "… attacking the last
  // chosen player …": kept on the permanent, each choice replacing the last (obj.chosenPlayer, filter.js)
  if (MN.head(/at the beginning of combat on your turn, choose an opponent$/).test(t) && a && a.kind === 'triggered' && ((def && def.abilities) || []).some(b => b && b !== a && /\bthe last chosen player\b/i.test(String(b.text || '')))) return { form: 'player', kind: 'opponent', keep: true, secret: false };
  { const s = /^(?:then )?(?:you may )?(secretly )?choose (.+)$/.exec(t); const r = s ? phrase(s[2]) : null;
    // T344: "When this creature enters, secretly choose an opponent." (Stalking Leonin): the permanent keeps the player for its
    // other abilities ("the chosen player", "Reveal the player you chose"), chosen as the trigger resolves (608.2d, not a target)
    if (r && (r.kind === 'opponent' || r.kind === 'player') && keepsPlayer(a, def)) return { form: 'player', kind: r.kind, keep: true, secret: !!(s && s[1]) };
    if (r && (r.kind === 'opponent' || r.kind === 'player')) return s && s[1] ? { unread: t } : { form: 'player', kind: r.kind };
    if (r && r.kind !== 'basic_land_type') return Object.assign({ form: 'value' }, r, s && s[1] ? { secret: true } : {});
    // T326 (Elsewhere Flask: "Choose a basic land type. Each land you control becomes that type until end of turn."): the type,
    // chosen as it resolves, for the change_type after it (read/change_type.js chosen 'that')
    if (r && r.kind === 'basic_land_type' && !(s && s[1]) && /^choose a basic land type$/.test(t) && /\bchoose a basic land type\. each land you control becomes that type until end of turn\b/.test(at)) return { form: 'value', kind: 'basic_land_type' }; }
  // e3e415 (Mindblaze): "Choose a nonland card name and a number greater than 0.": the number's own effect, its words the tail
  if (e.choice === 'number' && /^a number greater than 0$/.test(t) && /\bchoose a (?:nonland )?card name and a number greater than 0\b/.test(at)) return { form: 'value', kind: 'number', lo: 1, hi: null };
  if ((m = /^(?:you may )?choose (target opponent|target player)$/.exec(t))) return { form: 'player', kind: m[1] === 'target player' ? 'player' : 'opponent', target: true };
  // T41: "Whenever a player casts …, choose another target player." (The Lord of Pain): a target player other than the event's
  // player (the caster); only where the trigger's event names one
  if (/^choose another target player$/.test(t) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'cast_spell' && e.target && e.target.who === 'target_player') return { form: 'player', kind: 'player', target: true, another: 'evt_player' };
  // no words of its own: the ability's "Choose a color. …" sentence (the data gave the effect only e.choice)
  if (!lc(e.text).trim()) {
    // T326 (Goblin Festival: "If you lose the flip, choose one of your opponents. That player gains control of this enchantment."):
    // an opponent chosen as it resolves (not a target), for the gain_control after it ("that player")
    if (e.choice === 'opponent' && /\bchoose one of your opponents\. that player gains control of (?:this [a-z]+|~)\b/.test(at)) return { form: 'player', kind: 'opponent' };
    const lead = /(?:^|[.:,]\s*|\n)(?:you may )?choose (a colou?r|a creature type(?: other than [a-z-]+)?|a (?:nonland |creature |land |nonbasic land )?card name|a card type|a number between \d+ and \d+)(?:\.|,| and\b)/.exec(at);
    const r = lead ? phrase(lead[1]) : null;
    if (r && (r.kind === e.choice || (e.choice === 'card_name' && r.kind === 'card_name'))) return Object.assign({ form: 'value' }, r);
  }
  return { unread: t || at || '(no words)' };
}

/** e.rd for one choose effect. */
// T326 (Oracle en-Vec): "{T}: Target opponent chooses any number of creatures they control. During that player's next turn, the chosen
// creatures attack if able, and other creatures can't attack. At the beginning of that turn's end step, destroy each of the chosen
// creatures that didn't attack this turn. Activate only during your turn.": all of it the choice's (effects.js choose 'attack_pledge';
// Game#mustAttackNow / #cantAttackWhy hold the turn; the restrictions and the destroy are its, read/restriction.js, read/destroy.js)
const PLEDGE = /^\{t\}: target opponent chooses any number of creatures they control\. during that player'?s next turn, the chosen creatures attack if able, and other creatures can'?t attack\. at the beginning of that turn'?s end step, destroy each of the chosen creatures that didn'?t attack this turn\. activate only during your turn\.?$/;
const PILE_ATTACK = /^at the beginning of combat on each opponent'?s turn, separate all creatures that player controls into two piles\. only creatures in the pile of their choice can attack this turn\.?$/;
// T326 (Stand or Fall): the same piles for blocking, at the beginning of combat on your turn, one split per defending player
const PILE_BLOCK = /^at the beginning of combat on your turn, for each defending player, separate all creatures that player controls into two piles and that player chooses one\. only creatures in the chosen piles can block this turn\.?$/;
const RIVER = /^whenever one or more creatures you control attack, each defending player divides all creatures without flying they control into a \"left\" pile and a \"right\" pile\. then, for each attacking creature you control, choose \"left\" or \"right\.?\"\.? that creature can'?t be blocked this combat except by creatures with flying and creatures in a pile with the chosen label\.?$/i;   // e3e415 (Raging River)
const STACK_ACT = /^discard a land card: put two charge counters on (?:~|[a-z0-9' ,-]+?)\. you may choose a new target for it\. any player may activate this ability but only if (?:~|[a-z0-9' ,-]+?) is on the stack\.?$/i;   // e3e415 (Lightning Storm)
function read(e, a, def) {
  if (!e || e.op !== 'choose') return null;
  const w = words(e, a), key = w + '|' + lc(a && a.text) + '|' + (e.choice || '') + '|' + ((a && a.kind) || '');
  if (w === 'for each creature tapped this way, that player chooses up to two plains' && lc(a && a.text).includes("each player may tap any number of untapped white creatures they control. for each creature tapped this way, that player chooses up to two plains. then destroy all plains that weren't chosen this way by any player")) { e.rd = { key, form: 'by', by: 'tap' }; return e.rd; }   // e3 (Raiding Party): read/tap.js 'tap_keep'
  // c5c34c (Illusionary Mask): the card chosen is the face-down cast's (read/play_from_zone.js mask_fd: mana spent on {X} pays its cost)
  if (/^\{x\}: you may choose a creature card in your hand whose mana cost could be paid by some amount of, or all of, the mana you spent on \{x\}\. if you do, you may cast that card face down as a 2\/2 creature spell without paying its mana cost\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, form: 'by', by: 'play_from_zone' }; return e.rd; }
  // e3e415 (Raging River): the piles and the labels, one choice (effects.js choose 'river'; table.js canBlock obj.river); the second its part
  if (RIVER.test(lc(a && a.text).trim())) { e.rd = /^each defending player divides\b/.test(w) ? { key, form: 'river' } : { key, form: 'by', by: 'river' }; return e.rd; }
  // e3e415 (Lightning Storm): the retarget of its on-the-stack ability, which Table#run offers (effects.js stackActs)
  if (w === 'you may choose a new target for it' && STACK_ACT.test(lc(a && a.text).trim())) { e.rd = { key, form: 'by', by: 'stack_act' }; return e.rd; }
  if (require('./draft').isRule(a)) { e.rd = { key, form: 'by', by: 'draft' }; return e.rd; }   // e3e415 (Lore Seeker, Cogwork Librarian): a draft paragraph (read/draft.js)
  // T326 (Extirpate): "Choose target card in a graveyard other than a basic land card. Search its owner's graveyard, hand, and library
  // for all cards with the same name as that card and exile them.": Surgical Extraction's line, filed as a choice (effects.js choose
  // 'as_exile': exile's gy_target reading; read/search_library.js sameRef 'done')
  if (/^choose target card in a graveyard other than a basic land card$/.test(w) && /\bsearch its owner'?s graveyard, hand, and library for (?:all|any number of) cards with the same name as that card and exile them\b/.test(lc(a && a.text))) { e.rd = { key, form: 'as_exile' }; return e.rd; }
  /* c5c34c (Search for Survivors): "Reorder your graveyard at random. An opponent chooses a card at random in your graveyard. If it's a creature
     card, put it onto the battlefield. Otherwise, exile it.": one card of your graveyard at random (the order is hidden information the sim
     does not keep, so the opponent's pick is uniform); all of it (effects.js choose 'survivors'), the branches after it are its words */
  if (/^reorder your graveyard at random\. an opponent chooses a card at random in your graveyard$/.test(w) && /\bif it'?s a creature card, put it onto the battlefield\. otherwise, exile it\.?$/.test(lc(a && a.text).trim())) {
    const mk = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
    for (const x of (a.effects || []).slice((a.effects || []).indexOf(e) + 1)) { mk(x); for (const y of x.sub || []) mk(y); }
    e.rd = { key, form: 'survivors' }; return e.rd; }
  /* c5c34c (Scrying Glass): "Choose a number greater than 0 and a color. Target opponent reveals their hand. If that opponent reveals exactly
     the chosen number of cards of the chosen color, you draw a card.": all of it (effects.js choose 'glass'); the steps after it are its words */
  if (/^choose a number greater than 0$/.test(w) && /^(?:\{[^}]+\}(?:, ?)?)*(?:\{t\})?: ?choose a number greater than 0 and a colou?r\. target opponent reveals their hand\. if that opponent reveals exactly the chosen number of cards of the chosen colou?r, you draw a card\.?$/.test(lc(a && a.text).trim())) {
    const mk = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
    for (const x of (a.effects || []).slice(1)) { mk(x); for (const y of x.sub || []) mk(y); }
    e.rd = { key, form: 'glass' }; return e.rd; }
  // c5c34c (Petra Sphinx): "Target player chooses a card name, then reveals the top card of their library. If that card has the chosen
  // name, that player puts it into their hand. If it doesn't, the player puts it into their graveyard.": all of it (effects.js nameGuess);
  // the branches and the steps under them are its words
  if (/^(?:\{t\}: )?target player chooses a card name, then reveals the top card of their library\. if that card has the chosen name, that player puts it into their hand\. if it doesn'?t, the player puts it into their graveyard\.?$/.test(lc(a && a.text).trim()) && (a.effects || [])[0] === e) {
    const mk = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
    for (const x of (a.effects || []).slice(1)) { mk(x); for (const y of x.sub || []) mk(y); }
    e.rd = { key, form: 'name_guess', dmg: 0 }; return e.rd; }
  // c5 (space sculptor, Space Beleren): "divides the battlefield into alpha, beta, and gamma sectors. If a creature isn't assigned
  // to a sector, its controller assigns it to one": Game#sba assignSectors (Game#sectorOf)
  if (/^space sculptor\b/i.test(String((a && a.text) || '').trim()) && /^divides the battlefield into alpha, beta, and gamma sectors\b/.test(w)) { e.rd = { key, form: 'by', by: 'space_sculptor' }; e.rdBy = 'space_sculptor'; return e.rd; }
  // c5 (Garth One-Eye): "Choose a card name that hasn't been chosen from among Disenchant, Braingeyser, …": one of the names its
  // own ability hasn't chosen yet (obj.namesChosen, per object: 400.7), effects.js choose 'named_unchosen'; the card itself comes
  // with the snapshot (cards.js def.namedEntries)
  { const gm = /^choose a card name that hasn'?t been chosen from among (.+)$/.exec(w);
    if (gm && a && a.kind === 'activated') { const gm2 = /choose a card name that hasn'?t been chosen from among ([^.]+)\./i.exec(String(a.text || '')) || gm; e.rd = { key, form: 'named_unchosen', names: gm2[1].split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean) }; return e.rd; } }
  // c5c34c (Takklemaggot): "When enchanted creature dies, that creature's controller chooses a creature that this card could enchant. If the
  // player does, return this card … attached to that creature. If they don't, return this card … as a non-Aura enchantment. It loses
  // "enchant creature" and gains "At the beginning of that player's upkeep, this enchantment deals 1 damage to that player."": the whole
  // line (effects.js choose 'takkle'); the returns, the branch and its steps are this reading's
  if (a && a.kind === 'triggered' && /^when enchanted creature dies, that creature'?s controller chooses a creature that this card could enchant\. if the player does, return this card to the battlefield under your control attached to that creature\. if they don'?t, return this card to the battlefield under your control as a non-aura enchantment\. it loses "enchant creature" and gains "at the beginning of that player'?s upkeep, this enchantment deals 1 damage to that player\."$/.test(lc(a.text).trim())) {
    const effs = a.effects || [], i = effs.indexOf(e);
    if (i === 0 && effs.length === 3) {
      const by = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:choose', form: 'by', by: 'choose' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
      const all = x => { by(x); for (const y of [].concat(x.sub || [])) if (y && typeof y === 'object') all(y); };
      for (const x of effs.slice(1)) all(x);
      e.rd = { key, form: 'takkle' }; return e.rd; } }
  // c5c34c (Sorrow's Path): "Choose two target blocking creatures controlled by the same opponent. If each of those creatures could block
  // all creatures that the other is blocking, remove both of them from combat. Each one then blocks all creatures the other was
  // blocking.": the two blockers swap what they block (effects.js choose 'swap_blockers'); the branch and its step are this reading's
  if ((!w || /^choose two target blocking creatures controlled by the same opponent\b/.test(w)) && a && a.kind === 'activated' && /^\{t\}: choose two target blocking creatures controlled by the same opponent\. if each of those creatures could block all creatures that the other is blocking, remove both of them from combat\. each one then blocks all creatures the other was blocking\.?$/.test(lc(a && a.text).trim())) {
    const effs = (a && a.effects) || [], i = effs.indexOf(e), b = effs[i + 1];
    if (b && b.op === 'branch' && effs.length === i + 2) {
      const by = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:choose', form: 'by', by: 'choose' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
      by(b); for (const x of b.sub || []) by(x);
      e.rd = { key, form: 'swap_blockers' }; return e.rd; } }
  /* c5c34c (General Jarkeld): "{T}: Choose two target blocked attacking creatures. If each of those creatures could be blocked by all
     creatures that the other is blocked by, each creature that's blocking exactly one of those attacking creatures stops blocking it and is
     blocking the other attacking creature. Activate only during the declare blockers step.": Sorrow's Path's swap, from the attackers' side
     (effects.js choose 'swap_blocked'); the branch and its step are this reading's */
  if ((!w || /^choose two target blocked attacking creatures\b/.test(w)) && a && a.kind === 'activated' && /^\{t\}: choose two target blocked attacking creatures\. if each of those creatures could be blocked by all creatures that the other is blocked by, each creature that'?s blocking exactly one of those attacking creatures stops blocking it and is blocking the other attacking creature\. activate only during the declare blockers step\.?$/.test(lc(a && a.text).trim())) {
    const effs = (a && a.effects) || [], i = effs.indexOf(e), b = effs[i + 1];
    if (b && b.op === 'branch' && effs.length === i + 2) {
      const by = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:choose', form: 'by', by: 'choose' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
      by(b); for (const x of b.sub || []) by(x);
      e.rd = { key, form: 'swap_blocked' }; return e.rd; } }
  // c5c34c (Koh, the Face Stealer): "Pay 1 life: Choose a creature card exiled with ~.": the pick (obj.chosenCard; effects.js choose
  // 'exiled_with_pick'), which read/grant_ability.js inheritOf 'chosenCard' then gives ~ the abilities of
  { const nm = lc(def && (def.frontName || def.name)).split(',')[0].trim();
    if (a && a.kind === 'activated' && nm && (w === 'choose a creature card exiled with ' + nm || w === 'choose a creature card exiled with this creature')) { e.rd = { key, form: 'exiled_with_pick', kind: 'creature' }; return e.rd; } }
  // c5c34c (Winter's Chill): "Choose X target attacking creatures. For each of those creatures, its controller may pay {1} or {2}. If that
  // player doesn't, destroy that creature at end of combat. If that player pays only {1}, prevent all combat damage that would be dealt
  // to and dealt by that creature this combat.": X targets (announced: effects.js choose 'winters_chill'); each controller's payment
  // (Table#payTax: {2}, else {1}); the two branches and their steps are this reading's
  if (/^choose x target attacking creatures\.?$/.test(w) && /^choose x target attacking creatures\. for each of those creatures, its controller may pay \{1\} or \{2\}\. if that player doesn'?t, destroy that creature at end of combat\. if that player pays only \{1\}, prevent all combat damage that would be dealt to and dealt by that creature this combat\.?$/.test(lc(a && a.text).trim())) {
    const effs = (a && a.effects) || [], i = effs.indexOf(e), bs = effs.slice(i + 1, i + 3);
    if (bs.length === 2 && bs.every(x => x && x.op === 'branch')) {
      const by = x => { try { Object.defineProperty(x, 'rdBy', { value: 'choose', enumerable: false, configurable: true, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:choose', form: 'by', by: 'choose' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } };
      for (const b of bs) { by(b); for (const x of b.sub || []) by(x); }
      e.rd = { key, form: 'winters_chill' }; return e.rd; } }
  if (e.rdBy === 'search_library') { if (!(e.rd && e.rd.key === key && e.rd.form === 'by')) e.rd = { key, form: 'by', by: 'search_library' }; return e.rd; }   // T172: the search's oppSplit makes this choice (read after an earlier unread pass)
  if (e.rd && e.rd.key === key) return e.rd;
  if (e.rdBy === 'reveal') { e.rd = { key, form: 'by', by: 'reveal' }; return e.rd; }
  // T326 (Sudden Substitution): "Then the spell's controller may choose new targets for it": the exchange's own (read/gain_control.js SUBST)
  if (/^then the spell'?s controller may choose new targets for it$/.test(w) && require('./gain_control').SUBST.test(lc(a && a.text).replace(/\s*\([^)]*\)/g, '').trim())) { e.rd = { key, form: 'by', by: 'gain_control' }; return e.rd; }
  // T326 (Grip of Chaos): "reselect its target at random. (Select from among all legal targets.)" on a stack_put trigger (read/trigger_stack_put.js):
  // the spell or ability the trigger heard (evt.item), its one target chosen again at random among every legal target, the old one included (effects.js)
  if (/^reselect its target at random$/.test(w) && a && a.trigger && a.trigger.event === 'stack_put') { e.rd = { key, form: 'reselect_random' }; return e.rd; }
  // T326 (Valki, God of Lies): "Choose a creature card exiled with ~ with mana value X. ~ becomes a copy of that card.": the copy's own choice (read/copy_permanent.js exiledWith mvX)
  if (/^choose an? [a-z]+ card exiled with [^.]+ with mana value x$/.test(w) && /^(?:\{x\}: )?choose an? [a-z]+ card exiled with [^.]+ with mana value x\. [^.]+ becomes a copy of that card\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, form: 'by', by: 'clone' }; return e.rd; }
  // T326 (Tahngarth, First Mate): the defender the lent creature attacks: the control change's own choice (effects.js gain_control 'lend_attack')
  if (/^choose a player or planeswalker that opponent is attacking$/.test(w) && /\bhave that opponent gain control of ([^.]+?) until end of combat\. if you do, choose a player or planeswalker that opponent is attacking\. \1 is attacking that player or planeswalker\b/.test(lc(a && a.text))) { e.rd = { key, form: 'by', by: 'gain_control' }; return e.rd; }
  // trip3 (Master Warcraft): "You choose which creatures attack this turn." / "You choose which creatures block this turn and how those
  // creatures block.": this player declares every player's attackers / blockers this turn (effects.js choose 'attack_chooser' /
  // 'block_chooser_any'; Game#combat, Table#_declareBlocks)
  if (/^you choose which creatures attack this turn$/.test(w)) { e.rd = { key, form: 'attack_chooser' }; return e.rd; }
  if (/^you choose which creatures block this turn and how those creatures block$/.test(w)) { e.rd = { key, form: 'block_chooser_any' }; return e.rd; }
  // trip3 (Zenos yae Galvus): "When ~ enters, choose a creature an opponent controls. Until end of turn, creatures other than ~ and the
  // chosen creature get -2/-2." with "When the chosen creature leaves the battlefield, …": one creature an opponent controls, chosen as
  // the trigger resolves (not a target), kept on the permanent (obj.chosenPerm; filter.js "other than ~ and the chosen creature",
  // read/trigger_leave.js chosenPerm)
  if (/^choose a creature an opponent controls$/.test(w) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'etb' && /\bwhen the chosen creature leaves the battlefield\b/i.test(String(def && def.text || ''))) { e.rd = { key, form: 'opp_keep_creature' }; return e.rd; }
  // trip3 (Shinryu, Transcendent Rival): "As this creature transforms into Shinryu, choose an opponent." with "the chosen player" in
  // another of its abilities: Game#transform runs it as the face turns up (read/replacement.js as_transform), kept on the permanent
  if (/^as (?:this creature|~) transforms into [^,]+, choose an opponent$/.test(w) && a && a.kind === 'replacement' && ((def && def.abilities) || []).some(b => b && b !== a && /\bthe chosen player\b/i.test(String(b.text || '')))) { e.rd = { key, form: 'player', kind: 'opponent', keep: true, secret: false }; return e.rd; }
  // trip3 (Psychic Paper): both choices of "As this Equipment becomes attached to a creature, choose a creature card name and a creature
  // type." are made as it attaches (read/replacement.js attach_choose name_type, Game#attachCheck)
  if (a && a.kind === 'replacement' && /^as (?:this equipment|~) becomes attached to a creature, choose a creature card name and a creature type\.?$/.test(lc(a.text).trim())) { e.rd = { key, form: 'by', by: 'replacement' }; return e.rd; }
  // trip3 (Desperate Gambit): "Choose a source you control and flip a coin. If you win the flip, the next time that source would deal damage
  // this turn, …": one source of yours, chosen as it resolves (not a target): ctx.chosenSrc (read/damage.js next_mod chosen, prevent from chosenSrc)
  if (/^choose a source you control$/.test(w) && /^choose a source you control and flip a coin\. if you win the flip, the next time that source would deal damage this turn, it deals double that damage instead\. if you lose the flip, the next time it would deal damage this turn, prevent that damage\.?$/.test(lc(a && a.text).trim())) { e.rd = { key, form: 'source_pick' }; return e.rd; }
  // T326 (Eye for an Eye): "a source of your choice", the next-time shield's own source, chosen as the shield is made (read/damage.js
  // 'shield' pv from.chosen; effects.js chooseSource)
  if (w === 'a source of your choice' && a && (a.effects || []).some(x => x && x !== e && x.op === 'damage' && x.condition && /^the next time a source of your choice would deal damage to you this turn$/i.test(String(x.condition.text || '').trim()))) { e.rd = { key, form: 'by', by: 'damage' }; return e.rd; }
  // e3 (Crashing Boars): "defending player chooses an untapped creature they control" before "That creature blocks this creature this
  // turn if able": the block requirement's own pick (read/restriction.js block_req def_pick)
  if (w === 'defending player chooses an untapped creature they control' && a && a.kind === 'triggered' && /\. that creature blocks this creature this turn if able\.?$/.test(lc(a.text || '').trim())) { e.rd = { key, form: 'by', by: 'restriction' }; return e.rd; }
  // e3 (Leovold's Operative): "Draft this card face up." / "As you draft a card, you may draft an additional card from that booster
  // pack. If you do, turn this card face down, then pass the next booster pack without drafting a card from it.": draft rules (CR 905),
  // nothing in a game (statics, never run)
  if (a && a.kind === 'static' && (/^draft this card face up$/.test(w) || /^as you draft a card, you may draft an additional card from that booster pack\. if you do, turn this card face down, then pass the next booster pack without drafting a card from it$/.test(w))) { e.rd = { key, form: 'by', by: 'draft' }; return e.rd; }
  // t326 (Guard Dogs): "Choose a permanent you control. Prevent all combat damage target creature would deal this turn if it shares a color
  // with that permanent.": one of yours, chosen as it resolves (effects.js perm_mine_colour: ctx.chosenPerm; filter.js shares_colour_chosen)
  if (/^choose a permanent you control\.?$/.test(w) && a && (a.effects || []).some(x => x && x !== e && x.op === 'prevent_damage' && x.condition && /^if it shares a colou?r with that permanent$/i.test(String(x.condition.text || '').trim()))) { e.rd = { key, form: 'perm_mine_colour' }; return e.rd; }
  // t326 (Rhystic Circle): "a source of your choice" of the next-time prevention shield beside it (read/prevent_damage.js from.chosen)
  if (w === 'a source of your choice' && a && (a.effects || []).some(x => x && x !== e && x.op === 'prevent_damage' && (/^the next time a source of your choice would deal damage to you this turn, prevent that damage\.?$/i.test(String(x.text || '').trim()) || (a.kind === 'activated' && /^the next time a source of your choice would deal damage to you this turn, that damage is dealt to target creature of an opponent'?s choice instead\.?$/i.test(String(a.text || '').replace(/^[^:]*: /, '').trim()))))) { e.rd = { key, form: 'by', by: 'prevent_damage' }; return e.rd; }
  if (e.rdBy === 'change_type') { e.rd = { key, form: 'by', by: 'change_type' }; return e.rd; }   // trip3 (Artificial Evolution): the text change's own two types (read/change_type.js text_swap)
  // e2 (Storage Matrix): "each player chooses artifact, creature, or land during their untap step": the untap step's own choice
  // (read/restriction.js untapCaps choose, Game#_untapCapHeld)
  if (/^each player chooses [a-z, ]+ during their untap step$/.test(w) && def && (require('./restriction').rdr(def).untapCaps || []).some(c => c.choose)) { e.rd = { key, form: 'by', by: 'untapCaps' }; return e.rd; }   // P45b: read/reveal.js read these words (a clash)
  // e2 (Teyo, Geometric Tactician): "Choose left or right. Until your next turn, each player may attack only the nearest opponent
  // in the last chosen direction …": the direction, kept on the table until this player's next turn (Game#mayAttackAt)
  if (/^choose left or right\.?$/.test(w) && /\bchoose left or right\. until your next turn, each player may attack only the nearest opponent in the last chosen direction and planeswalkers controlled by that opponent\.?$/.test(lc(a && a.text).replace(/^[^:]*:\s*/, ''))) { e.rd = { key, form: 'attack_dir' }; return e.rd; }
  // T326 (Mystic Barrier): "When this enchantment enters and at the beginning of your upkeep, choose left or right." + the static: the direction, for as long as it is on the battlefield
  if (/^choose left or right\.?$/.test(w) && /^when this enchantment enters and at the beginning of your upkeep, choose left or right\.?$/.test(lc(a && a.text).trim()) && require('./restriction').MB_DIR.test(lc(def && def.text))) { e.rd = { key, form: 'attack_dir', static: true }; return e.rd; }
  // T326 (Trial of Agony): "Choose two target creatures controlled by the same opponent. That player chooses one of those
  // creatures. ~ deals N damage to that creature, and the other can't block this turn.": effects.js choose 'one_of_two' does the
  // whole sentence (the damage and the restriction after it are read 'by' it)
  // e2 (Mogg Assassin): "You choose target creature an opponent controls, and that opponent chooses target creature. Flip a coin. If
  // you win the flip, destroy the creature you chose. If you lose the flip, destroy the creature your opponent chose.": the two targets,
  // chosen as it is put on the stack (effects.js choose 'pick_pair'; ctx.pairPick for read/destroy.js 'pair_pick'); the second
  // choose is the first's
  // e2 (Canoptek Wraith): "choose a land you control. Then search your library for … which have the same name as the chosen land":
  // its name is the name the search finds (effects.js choose 'land_name' sets ctx.chosenName)
  if (/^choose a land you control$/.test(w) && /\bchoose a land you control\. then search your library for [^.]* (?:which|that) (?:have|has) the same name as the chosen land\b/.test(lc(a && a.text))) { e.rd = { key, form: 'land_name' }; return e.rd; }
  if (PICK_PAIR.test(lc(a && a.text).replace(/^\{[^:]*: /, ''))) {
    if (/^you choose target creature an opponent controls$/.test(w)) { e.rd = { key, form: 'pick_pair' }; return e.rd; }
    if (/^that opponent chooses target creature$/.test(w)) { e.rd = { key, form: 'by', by: 'pick_pair' }; return e.rd; }
  }
  { const o2 = oneOfTwo(a, def); if (o2) { e.rd = Object.assign({ key, form: 'one_of_two' }, o2); return e.rd; } }
  // T326 (Fight or Flight): "At the beginning of combat on each opponent's turn, separate all creatures that player controls into two
  // piles. Only creatures in the pile of their choice can attack this turn.": effects.js choose 'pile_attack' does both sentences (the
  // restriction after it is read 'by' it)
  if (/^separate all creatures that player controls into two piles\.?$/.test(w) && PILE_ATTACK.test(lc(a && a.text))) { e.rd = { key, form: 'pile_attack' }; return e.rd; }
  if (/^for each defending player, separate all creatures that player controls into two piles and that player chooses one\.?$/.test(w) && PILE_BLOCK.test(lc(a && a.text).trim())) { e.rd = { key, form: 'pile_block' }; return e.rd; }   // T326 (Stand or Fall: effects.js choose 'pile_block')
  if (/^target opponent chooses any number of creatures they control$/.test(w) && PLEDGE.test(lc(a && a.text).trim())) { for (const x of (a.effects || [])) if (x && x !== e && (x.op === 'restriction' || x.op === 'destroy')) Object.defineProperty(x, 'rdBy', { value: 'choose', configurable: true, writable: true, enumerable: false }); e.rd = { key, form: 'attack_pledge' }; return e.rd; }   // T326 (Oracle en-Vec)
  // T326 (Do or Die): the destroy after it does the piles (read/destroy.js 'pile_destroy')
  if (/^separate all creatures target player controls into two piles\.?$/.test(w) && require('./destroy').PILE_DESTROY && require('./destroy').PILE_DESTROY.test(lc(a && a.text))) { e.rd = { key, form: 'by', by: 'destroy' }; return e.rd; }
  // T326 (Prismatic Strands): "Prevent all damage that sources of the color of your choice would deal this turn.": the colour is the
  // prevention's own, chosen as its shield is made (read/prevent_damage.js from colourNow; effects.js sh.colour)
  // (e2: Avacyn, Guardian Angel: "Prevent all damage that would be dealt to another target creature this turn by sources of the color of
  // your choice.": the same colour-now shield, read from "by sources of the color of your choice")
  if (/^prevent all damage that (?:sources of the colou?r of your choice would deal this turn|would be dealt to .+ this turn by sources of the colou?r of your choice)\.?$/.test(w) && a && (a.effects || []).some(x => x && x !== e && x.op === 'prevent_damage')) { e.rd = { key, form: 'by', by: 'prevent_damage' }; return e.rd; }
  // e3e415 (Illusion // Reality): "Target spell or permanent becomes the color of your choice until end of turn.": the change picks the colour (read/change_type.js chosenC 'pick')
  // (t326 Vodalian Mystic: "Target instant or sorcery spell becomes the color of your choice.", no duration: the same)
  if (/^target [a-z ]+? becomes the colou?r of your choice(?: until end of turn)?\.?$/.test(w) && e.choice === 'color' && a && (a.effects || []).some(x => x && x !== e && x.op === 'change_type' && x.becomes && Array.isArray(x.becomes.colors) && x.becomes.colors.includes('chosen color'))) { e.rd = { key, form: 'by', by: 'change_type' }; return e.rd; }
  const rd = Object.assign(readWords(w, e, a, def), { key });
  // what the choice is for: an effect after it that harms what has the chosen quality (Sudden Demise, Kindred Dominance's
  // "aren't of": no) — the AI then names the opponents' colour or type (pilot.chooseColor / chooseCreatureType)
  if (rd.form === 'value' && a && Array.isArray(a.effects)) { const i = a.effects.indexOf(e); rd.spare = a.effects.slice(i + 1).some(x => x && /\b(?:aren'?t|isn'?t|not) of the chosen type\b/.test(lc(x.target && x.target.object && x.target.object.text))); rd.harm = a.effects.slice(i + 1).some(x => x && HARM.has(x.op) && !/\baren'?t of\b|\bnot of\b/.test(lc(x.target && x.target.object && x.target.object.text))); }
  // (T240: "For each creature you control of the chosen type, create a token that's a copy of that creature" (Kindred Charge):
  //  the choice counts our creatures of the type now: the AI names the type most of them share, pilot.chooseCreatureType count)
  if (rd.form === 'value' && rd.kind === 'creature_type' && a && Array.isArray(a.effects) && a.effects.slice(a.effects.indexOf(e) + 1).some(x => x && (/^for each creature you control of the chosen type\b/.test(lc(x.text)) || /\bfor each (?:creature|permanent)s? you control of (?:the chosen|that) type\b/.test(lc((x.n && x.n.formula) || ''))))) rd.count = 'battlefield';   // (T326 Luminescent Rain: the gain's amount)
  if (rd.kind === 'parity') rd.blockers = /\bcan'?t block\b/.test(lc(a && a.text));   // P48c: the choice stops blockers (Twins of Discord): the AI counts their creatures
  e.rd = rd;
  return rd;
}

// A spell or ability whose "Choose a creature type." / "Choose a number between N and M." sentence the data did not file as a
// choose effect (Kindred Dominance's destroy, Expel the Interlopers): def.rdSpellChoose, made by effects.js runList as the
// spell resolves, before its first effect.
function spellChoice(def) {
  const t = lc(def && def.text).trim();
  if (!def || !def.types || !(def.types.has('instant') || def.types.has('sorcery'))) return null;
  let m;
  if ((m = /^choose a number between (\d+) and (\d+)\./.exec(t))) return { kind: 'number', lo: +m[1], hi: +m[2] };
  // T20: "Each player chooses a creature type." (Harsh Mercy, Patriarch's Bidding): each player, in turn order from the caster (each)
  if (/^each player chooses a creature type\./.test(t)) return { kind: 'creature_type', each: true, spare: /\baren'?t of a type chosen this way\b/.test(t), gy: /\bof a type chosen this way from their graveyards?\b/.test(t) };
  // (a891 game 37: Pact of the Serpent, "Target player draws X cards and loses X life, where X is the number of creatures they control of
  // the chosen type", chose the deck's most common type with none of it out): a count of our creatures of the type now (count, as
  // Banner of Kinship's) — the draws are ours
  if (/(?:^|\. |\n)choose a creature type\b/.test(t) && !/\bas [^.]*\benters\b/.test(t)) { const r = { kind: 'creature_type', spare: /\b(?:aren'?t|isn'?t|not) of the chosen type\b/.test(t) };   // spare: a sweeper of the rest (Kindred Judgment, Raise the Palisade)
    if (!r.spare && (/\bthe number of creatures you control of the chosen type\b/.test(t) || (/\bdraws? x cards\b/.test(t) && /\bthe number of creatures they control of the chosen type\b/.test(t)))) r.count = 'battlefield';
    return r; }
  return null;
}

function parse(def) {
  if (!def) return def;
  def.rdChoose = undefined;
  enterChoices(def);
  def.rdSpellChoose = spellChoice(def);
  const seen = new Set();
  for (const k of ['abilities', 'statics', 'replacements', 'triggers', 'activated', 'manaAbilities', 'loyaltyAbilities', 'handAbilities', 'gyAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec);
    if (!a || seen.has(a)) continue; seen.add(a);
    const walk = effs => { for (const e of effs || []) { if (!e || typeof e !== 'object') continue; if (e.op === 'choose') read(e, a, def); for (const x of ['sub', 'then', 'else']) if (e[x]) walk([].concat(e[x])); if (e.modes && e.modes.options) for (const o of e.modes.options) walk([].concat(o)); } };
    walk(a && a.effects);
  }
  return def;
}

// T50: castOptions reads the choices before read/change_type.js has read its sentences; an "of your choice" choice whose
// change_type sibling makes the pick is read again once change_type has (cards.js, right after change_type.parse).
function afterShape(def) {
  if (!def) return def;
  for (const k of ['statics', 'triggers', 'activated', 'replacements', 'loyaltyAbilities', 'manaAbilities', 'gyAbilities', 'handAbilities']) for (const rec of def[k] || []) {
    const a = rec && (rec.a || rec);
    for (const e of (a && a.effects) || []) if (e && e.op === 'choose' && e.rd && e.rd.unread && /\bof your choice\b/.test(String(e.rd.unread))) { e.rd = null; read(e, a, def); }
  }
  return def;
}

/** The lock's parts for a card's enter choices (scripts/playtest-card-lock.js partsOf): 'choose', and 'words:choose' when unread. */
function cardParts(def) {
  const ch = enterChoices(def);
  if (!ch.length) return [];
  return ch.some(c => c.unread) ? ['choose', 'words:choose'] : ['choose'];
}

/** Does a card match the qualifiers of a card-name choice (rd: { nonland, ... })? `d` is a card definition. */
function nameFits(rd, d) {
  if (!d) return false;
  const types = d.types || new Set(), isLand = types.has('land');
  if (rd.nonland && isLand) return false;
  if (rd.noncreature && types.has('creature')) return false;
  if (rd.nonartifact && types.has('artifact')) return false;   // T326 (Lost Legacy)
  if (rd.creature && !types.has('creature')) return false;
  if (rd.land && !isLand) return false;
  if (rd.type && !types.has(rd.type)) return false;
  if ((rd.nonbasic || rd.notBasicLand) && isLand && d.supertypes && d.supertypes.has('basic')) return false;
  return true;
}

/** T326: the Trial of Agony sentence (the whole ability): { dmg: N, opp: bool } or null. */
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const PICK_PAIR = /^you choose target creature an opponent controls, and that opponent chooses target creature\. flip a coin\. if you win the flip, destroy the creature you chose\. if you lose the flip, destroy the creature your opponent chose\.$/;
function oneOfTwo(a, def) {
  let t = lc(a && a.text); const nm = lc(def && def.name); if (nm) t = t.split(nm).join('~');
  const m = /^choose two target creatures controlled by the same (opponent|player)\. that player chooses one of those creatures\. (?:~|this spell) deals (\d+|[a-z]+) damage to that creature, and the other can'?t block this turn\.?$/.exec(t.trim());
  if (!m) return null; const n = /^\d+$/.test(m[2]) ? +m[2] : NUMW[m[2]]; return n ? { dmg: n, opp: m[1] === 'opponent' } : null;
}
module.exports = { PLEDGE, PILE_ATTACK, PILE_BLOCK, PICK_PAIR, oneOfTwo, read, parse, afterShape, phrase, namedModes, enterChoices, cardParts, spellChoice, nameFits, CARD_TYPES, COLOUR };
