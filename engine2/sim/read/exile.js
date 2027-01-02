'use strict';
const MN = require('./mode_name');   // a mode's or ability word's name before its " — " (u: names with a comma)
const PORTENT = /\breveal the top x cards of your library\. for each card type, you may exile a card of that type from among them\. put the rest into your graveyard\. you may cast a spell from among the exiled cards without paying its mana cost if you exiled four or more cards this way\. then put the rest of the exiled cards into your hand\.?$/;   // c5c34c
const ALLURE = /\ban opponent exiles a nonland card from among them, then you put the rest into your hand\. that opponent may cast the exiled card without paying its mana cost\.?$/;
// Reader for the part exile (P10, 9 Dec): every wording decision about an exile effect is made here, once, when the card is
// loaded. The handler (effects.js OPS.exile, its wrapper, removal() for an exile, and the exile cases of runList) reads only
// the fields written under `e.rd`:
//
//   key      the words it was read from (an effect copied with other words is read again)
//   words    the clause it was read from (its own text, or the ability's clause when the data gave it none)
//   form     'permanent'   permanents on the battlefield (a target, "each" / "all" of a kind, this permanent, the event's
//                          object): removal() picks them; `blink` true when the same ability returns the card to the
//                          battlefield at once ("exile …, then return it to the battlefield": 400.7, a new object)
//            'later'       a delayed exile (603.7) of what the ability just made or brought back: `what` 'made_tokens' |
//                          'last', `when` 'end' (the beginning of the next end step) | 'combat' (end of combat)
//            'it'          "exile it / that card": the card the trigger is about, from its graveyard (`it` 'event'), or this
//                          card from its graveyard (`it` 'self')
//            'gy_target'   target card(s) in a graveyard (115.1, chosen as it goes on the stack): `gy` 'any' | 'you' | 'opp'
//                          | 'single' ("from a single graveyard"), `n` the most (`upTo`), `nX` true for "up to X"
//            'graveyard'   cards from graveyards that are not targets (`random`: "at random", T26): `whose` 'you' | 'opp' | 'any' (any player's) | 'target' (the target player's) |
//                          'each_player' | 'each_opponent' | 'that'; with no player named the controller chooses among them all; `whole` the whole
//                          graveyard (or all cards of the filter)
//            'hand'        cards from a hand: `whose` 'you' | 'target' | 'that' | 'each_opponent'; `chooser` 'you' (you
//                          choose from a revealed hand) | 'owner' (its owner chooses: "exile a card from your hand");
//                          `imprint` an imprint (the card is remembered as src.imprinted); `n`; `anyNumber`; `all` ("exile all
//                          cards from that player's hand", T6: every one of them, not one)
//            'library'     cards from the top of a library: `whose` 'you' | 'target' | 'that' | 'each_player' |
//                          'each_opponent'; the amount is e.n; `untilNonland` "until you/they exile a nonland card", `untilMv`
//                          (T6) "until that player has exiled cards with total mana value N or greater", `look`
//                          K with `pick` 1 ("look at the top K, exile one of them": the rest to the bottom)
//            'self_spell'  this instant or sorcery, from the stack, as it resolves ("Exile Mizzix's Mastery.")
//            'spell'       target spell(s) on the stack (counter_spell exiles them)
//            'stack_instead' "exile it instead of putting it into … graveyard as it resolves" (Feather)
//            'imprint'     imprint a land from the battlefield (Extraplanar Lens)
//            'hideaway'    hideaway's "exile one face down" (the keyword's own code)
//            'airbend'     airbend (exile; its owner may cast it for {2}); `spare` "choose up to one target creature, then
//                          airbend all other creatures"
//            'x_creatures' "exile X target creatures" / the exile its controller then manifests for (Mass Manipulation-likes)
//            'edict'       "<player> exiles a <permanent> they control": that player chooses (`whose`, `n`)
//            'found'       the cards the step before looked at / revealed / searched for and picked (ctx.last), wherever they
//                          are; `shuffle` "then that player shuffles"
//            'replace'     an "instead" of a replacement (rules.js reads it; the op never runs on its own)
//            'turn_instead' a spell's "if a permanent you control would be put into a graveyard … this turn, exile it instead"
//                          (what, yours; back: the "return it … at the next end step" effect it takes over)
//            'by'          another part's reader does it with its own effect (`by` the part: e.rdBy)
//   may      the controller chooses on resolution whether to exile ("you may exile")
//   upTo     "up to N" / "any number of": the chooser may pick fewer, none at all
//   faceDown the card is exiled face down (406.3: only the player allowed may look at it)
//   until    'leaves': "until <this permanent> leaves the battlefield" (610.3: it comes back when the source leaves)
//   marks    the card's other abilities refer to "cards exiled with this <permanent>" (607): what it exiles is linked to it
//   link     'return' | 'owner_creates': the card's own "when this leaves the battlefield, return the exiled card" /
//            "the exiled card's owner creates" (607.2a: the card the first ability exiled)
//   youOwn   "… you own" (Meneldor): your cards, wherever they are
//   anaphor  'that' | 'it': the effect names the trigger's object ("exile that creature", "exile it") rather than a filter
//   theirs   only what an opponent controls ("you don't control", "an opponent controls")
//   unread   the words when they are not understood: the handler records a gap and does nothing

const lc = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const num = w => (w == null ? null : /^\d+$/.test(w) ? +w : NUM[w] != null ? NUM[w] : null);

// The clauses of an ability's text that exile something (an effect with no words of its own takes the next unused one).
function clausesOf(at) {
  const body = lc(at).replace(/\([^)]*\)/g, '');
  return body.split(/(?<=\.)\s+|\s*•\s*|\n|:\s+/).map(s => s.trim()).filter(s => /\bexiles?\b|\bairbend\b/.test(s))
    .map(s => s.replace(MN.HEAD, MN.cut).replace(/^(?:when|whenever|at the beginning of|at end of)\b[^,]*, (?:if [^,]*, )?(?=(?:you may |then )?(?:exile|each|target|that|its|search|look|choose|you choose|airbend)\b)/, '').trim());
}

function listOf(effs, out) {
  for (const e of effs || []) {
    if (!e || typeof e !== 'object') continue;
    out.push(e);
    listOf(e.sub, out); listOf([].concat(e.then || []), out); listOf([].concat(e.else || []), out);
    if (e.modes && e.modes.options) for (const o of e.modes.options) listOf([].concat(o), out);
  }
  return out;
}

// what the whole card says about the cards its exile effects put there
function cardFacts(def) {
  if (!def) return {};
  if (def._exileFacts) return def._exileFacts;
  // (T93: the card's own name stands for "this permanent": "cards exiled with The Temporal Anchor", "exiled with Valgavoth")
  const nm = lc(String(def.frontName || def.name || '').split(' // ')[0]), short = nm.split(',')[0].trim();
  let dt = lc(def.text);
  // c5c34c (Jacob Hauken, Inspector // Hauken's Insight): a transforming card's back face plays "the cards exiled with this permanent" its front exiled (the same object)
  if (def.backDef && def.backDef !== def && /\bexiled with this permanent\b/i.test(String(def.backDef.text || '')) && !/\bexiled with\b/.test(dt)) dt += '\n' + lc(def.backDef.text);
  for (const x of [nm, short]) if (x && x.length > 2) dt = dt.split('exiled with ' + x).join('exiled with ~');
  const f = {
    // P53d: an Imprint card's exile is linked to it (607.2a) whatever its other lines call the card ("exiled with it", "the
    // exiled card's card types": Myr Welder, Mirror Golem)
    // (T215: "return all / each card(s) exiled with it": Helvault, Admonition Angel, Prowling Geistcatcher)
    // (T6: "Add one mana of any of the exiled cards' colors" (Pit of Offerings): the cards its enters ability exiled, 607.2a)
    // (T326: "put a card exiled with it into its owner's graveyard", Foreboding Steamboat: 'linked_to_gy')
    // (T257: "if a card is exiled with it" / "if there are cards exiled with it" (Smirking Spelljacker): its own exiles, 607.2a)
    // (e2 The Aesir Escape Valhalla: a later chapter's "the exiled card" is the one chapter I exiled, linked to the Saga, 607.2a)
    marks: /\b(?:all|each) (?:[a-z]+ )?cards? you own exiled with it\b/.test(dt) /* T326 (S.S. Botany Bay) */ || /\bexile that card\.[^]*\bas long as [^,]+, you may cast the exiled card, and mana of any type can be spent to cast that spell\b/.test(dt) /* tw a35 (Null Summoner) */ || /\bpower and toughness are each equal to the exiled card'?s mana value\b/.test(dt) || /'s power is equal to the total power of the exiled cards and its toughness is equal to their total toughness\b/.test(dt) /* c5c34c (Sutured Ghoul) */ || (/\bthis saga\b/.test(dt) && /\bii — [^\n]*\bthe exiled card\b|\biii — [^\n]*\bthe exiled card\b/.test(dt)) || /\bexiled with (?:this (?:artifact|creature|enchantment|permanent|land|planeswalker|vehicle|saga|equipment|battle)|~)(?!\w)|\bassimilate an? (?:[a-z]+ )?card exiled with it\b|\bbecomes? a copy of (?:an?|target) (?:[a-z]+ )?card exiled with (?:it|~)(?!\w)|\bleaves the battlefield, each player returns to (?:the battlefield|their hand) all cards they own exiled with it\b|\b(?:all|each) (?:(?:permanent|creature|artifact|enchantment|land|instant|sorcery) )?cards? exiled with it\b|\bof any of the exiled cards' colou?rs\b|\bshares a card type with the exiled card\b|\bwith the same name as the exiled card\b|\bif (?:a card is|there are (?:[a-z0-9]+ or more )?cards) exiled with it\b|\bput an? (?:[a-z]+ )?card exiled with it into its owner'?s graveyard\b|\bas long as a card exiled with it has [a-z ]+\b|\bleaves the battlefield, the exiled card'?s owner may cast that card\b|\b(?:dies|leaves the battlefield), put the cards exiled with it into their owners?'?s?'? hands?\b|\bfor as long as you control [^,]+, you may play one of the exiled cards\b/.test(dt) ||!!(def.keywords && def.keywords.has && def.keywords.has('imprint')),
    // (T291: "…return the exiled card to its owner's hand" (Mesmeric Fiend, Angel of Serenity): the same link, to the hand)
    link: /\bwhen this [a-z]+ leaves the battlefield, return the exiled cards? to (?:the battlefield under (?:its|their) owner'?s'? control|(?:its|their) owners?'?s?'? (?:hands?|graveyards?))\b/.test(dt)   // (c5 Gravegouger: graveyard)
      || /\bwhen this [a-z]+ leaves the battlefield, put the exiled cards? onto the battlefield under (?:its|their) owner'?s'? control\b/.test(dt)   // (T326, Savior of Ollenbock)
      || /\breturn that card to the battlefield under its owner'?s control when this [a-z]+ leaves the battlefield\b/.test(dt) ? 'return'   // (T326 batch 11: Portcullis, the head after the words)
      : /\bwhen this [a-z]+ leaves the battlefield, the exiled card'?s owner (?:creates|manifests dread)\b/.test(dt) ? 'owner_creates' : null,   // (T202: "manifests dread", Unidentified Hovership)
  };
  try { Object.defineProperty(def, '_exileFacts', { value: f, enumerable: false, configurable: true }); } catch (_) {}
  return f;
}

const CONVOKE_SHARE_TEXT = 'except those that share a creature type with a creature that convoked this spell';
function convokeShare(e) {
  const o = e && e.op === 'exile' && e.target && e.target.object;
  return !!o && !!o.all && JSON.stringify(o.types || []) === '["creature"]' && (!o.text || o.text === CONVOKE_SHARE_TEXT) && /^exile all creatures except those that share a creature type with a creature that convoked this spell\.?$/i.test(String(e.text || '').trim());
}
const DOG = /^separate all creature cards in your graveyard into two piles\. exile the pile of an opponent'?s choice and return the other to the battlefield\.?$/;
const STORM_RUN = /^whenever a player casts a spell from their hand, that player exiles it, then exiles cards from the top of their library until they exile a card that shares a card type with it\. that player may cast that card without paying its mana cost\. then they put all cards exiled with (?:this enchantment|~) on the bottom of their library in a random order\.?$/;
function read(e, a, def, cl) {
  if (!e || e.op !== 'exile') return null;
  { const ga = require('./clauses').grantedAbility(e, a); if (ga) { a = ga; cl = undefined; } }   // T326 (Duelist's Flame): a granted quoted ability's own
  if (require('./draft').isRule(a)) { e.rd = { key: 'by:draft', form: 'by', by: 'draft' }; return e.rd; }   // e3e415 (Volatile Chimera, Arcane Savant: "Before you shuffle your deck to start the game, … exile … you drafted …"): a draft paragraph (read/draft.js)
  // T195 (Everything Comes to Dust): "Exile all creatures except those that share a creature type with a creature that convoked
  // this spell": the exception the data left in the words only goes on the filter (filter.js reads it with the spell's
  // convokedWith; read/keyword.js convoke counts the line read)
  if (convokeShare(e) && !e.target.object.text) e.target = Object.assign({}, e.target, { object: Object.assign({}, e.target.object, { text: CONVOKE_SHARE_TEXT }) });
  const own = lc(e.text).replace(/\.$/, '');
  const at = lc(a && a.text);
  const key = own + '|' + at.length + '|' + ((e.target && e.target.who) || '') + '|' + (e.zone_from || '') + '|' + String((e.condition && e.condition.text) || '').length;
  // (T326: not an unread reading of an effect with no words of its own: a granted ability's effects are read again with the
  // quoted words, read/grant_ability.js readGranted; Blue Mage's Cane)
  if (e.rd && (e.rd.key === key || (e.rd.form && (!own ? e.rd.form !== 'unread' : e.rd.words === own)))) return e.rd;   // a copy of a read effect keeps its reading
  /* c5c34c (Sword of the Ages): "… then exile this artifact and those creature cards": the artifact sacrificed for it and the creature cards
     sacrificed with it, from the graveyards they went to (effects.js exile 'sac_cards': ctx.src, ctx.sacrificedAll) */
  if (/^\{t\}, sacrifice this artifact and any number of creatures you control: this artifact deals x damage to any target, where x is the total power of the creatures sacrificed this way, then exile this artifact and those creature cards\.?$/.test(at.trim()) && e.zone_from === 'graveyard' && a && a.kind === 'activated') { e.rd = { key, form: 'sac_cards', words: own }; return e.rd; }
  /* c5c34c (Legion's End): "Exile target creature an opponent controls with mana value 2 or less and all other creatures that player controls
     with the same name as that creature. Then that player reveals their hand and exiles all cards with that name from their hand and
     graveyard.": the first exile is the target's; the second does the rest (effects.js exile 'legion_rest'), the steps after it its words */
  if (/^exile target creature an opponent controls with mana value 2 or less and all other creatures that player controls with the same name as that creature\. then that player reveals their hand and exiles all cards with that name from their hand and graveyard\.?$/.test(at.trim()) && a && Array.isArray(a.effects) && a.effects.indexOf(e) === 0) return read(e, null, def, 'exile target creature an opponent controls with mana value 2 or less');
  if (/^exile target creature an opponent controls with mana value 2 or less and all other creatures that player controls with the same name as that creature\. then that player reveals their hand and exiles all cards with that name from their hand and graveyard\.?$/.test(at.trim()) && a && Array.isArray(a.effects) && a.effects.indexOf(e) === 1) {
    for (const x of a.effects.slice(2)) { try { Object.defineProperty(x, 'rdBy', { value: 'exile', enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
    e.rd = { key, form: 'legion_rest', words: own }; return e.rd; }
  if (cl === undefined && a && Array.isArray(a.effects) && listOf(a.effects, []).includes(e)) {   // read lazily: the ability's other exiles decide the clause
    walkAbility(a, def);
    if (e.rd && e.rd.key === key) return e.rd;
  }
  // T326 (Meticulous Excavation): "If it has unearth, instead exile it, then return that card to its owner's hand.": the branch's
  // exile has no words of its own (the walk gave the clause to the return after it): "exile it", the target of the return before
  const ux = !own && (!cl || /^if it has unearth, instead exile it, then return that card\b/.test(lc(cl))) && /\bif it has unearth, instead exile it, then return that card to its owner'?s hand\b/.test(at);
  const words = ux ? 'exile it' : own || lc(cl || '').replace(/\.$/, '');
  const rd = { key, words, form: null };
  e.rd = rd;
  // e2 (Lich's Mastery): "exile a permanent you control or a card from your hand or graveyard": one of yours from any of those
  // zones, your choice (effects.js 'own_any')
  if (/^exile a permanent you control or a card from your hand or graveyard$/.test(words)) { rd.form = 'own_any'; return rd; }
  // t326 (Wormfang Drake): "sacrifice it unless you exile a creature you control other than this creature" filed twice, as this "you may
  // exile …" and as the sacrifice's "unless" condition: the condition alone pays it (read/branch.js unlessPick 'exile_bf'), this one is its (rdBy)
  { const um = /^you may exile (an? (?:creature|artifact|enchantment|land|permanent) you control other than (?:this [a-z]+|~))$/.exec(words);
    if (um && a && listOf(a.effects, []).some(x => x && x !== e && x.op === 'sacrifice_forced' && x.condition && lc(x.condition.text).trim().replace(/[.,]$/, '') === 'unless you exile ' + um[1])) {
      try { Object.defineProperty(e, 'rdBy', { value: 'branch', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      rd.form = 'by'; rd.by = 'branch'; return rd; } }
  // t326 (Evidence Examiner, Surveillance Monitor): "you may collect evidence 4" as a lone exile: the keyword action (effects.js
  // kwaction.js perform, which emits collects_evidence)
  { const ev = /^(you may )?collect evidence (\d+)$/.exec(words); if (ev && +ev[2] > 0) { rd.form = 'evidence'; rd.n = +ev[2]; rd.mayEv = !!ev[1]; rd.ownQual = true; return rd;   /* (the data's "cards with total mana value N or greater" is the keyword's own: kwaction.js can/evidencePick) */ } }
  // c5c34c (Phyrexian Grimoire): "Target opponent chooses one of the top two cards of your graveyard. Exile that card and put the other one
  // into your hand.": that opponent picks, the pick is exiled and the other card goes to your hand (effects.js exile 'opp_top2'; the
  // return beside it is this reading's, rdBy)
  if (/^target opponent chooses one of the top two cards of your graveyard\. exile that card$/.test(words) && /\. exile that card and put the other one into your hand\.?$/.test(at)) {
    for (const x of listOf(a.effects, [])) if (x && x !== e && x.op === 'return_from_gy') try { Object.defineProperty(x, 'rdBy', { value: 'exile', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    rd.form = 'opp_top2'; return rd; }
  // e3e415 (Cannibalize): "Choose two target creatures controlled by the same player. Exile one of those creatures and put two +1/+1
  // counters on the other.": two targets of one controller; the caster picks which is exiled as it resolves (effects.js 'cannibalize';
  // the counters' "the other of those creatures" is ctx.otherOfTwo)
  if (words === 'exile one of those creatures' && /^choose two target creatures controlled by the same player\. exile one of those creatures and put two \+1\/\+1 counters on the other\.?$/.test(at)) { rd.form = 'cannibalize'; return rd; }
  // c5c34c (Ertai's Meddling): "Target spell's controller exiles it with X delay counters on it. At the beginning of each of that
  // player's upkeeps, if that card is exiled, remove a delay counter from it. If the card has no delay counters on it, the player
  // puts it onto the stack as a copy of the original spell.": the spell off the stack into exile with X delay counters (effects.js
  // exile 'meddle'), its upkeep countdown Game#suspendUpkeep's, the card put back on the stack with the spell's targets, X and
  // modes (not cast); the counters, the upkeep branch and its copy are this reading's (rdBy)
  if (/^target spell'?s controller exiles it with x delay counters on it$/.test(words) && /\bat the beginning of each of that player'?s upkeeps, if that card is exiled, remove a delay counter from it\. if the card has no delay counters on it, the player puts it onto the stack as a copy of the original spell\b/.test(at)) {
    rd.form = 'meddle';
    const mark = xs => { for (const x of xs || []) if (x && x !== e) { try { Object.defineProperty(x, 'rdBy', { value: 'exile', enumerable: false, configurable: true, writable: true }); } catch (_) {} mark(x.sub); } };
    mark((a && a.effects) || []);
    return rd;
  }
  // trip3 (Share the Spoils): "… When they do, exile the top card of their library.": the permission's own rider (read/play_from_zone.js
  // thenTop; Game#cast / playLand)
  if (/^exile the top card of their library$/.test(words) && /^during each player'?s turn, that player may play a land or cast a spell from among cards exiled with (?:~|this enchantment), and they may spend mana as though it were mana of any colou?r to cast that spell\. when they do, exile the top card of their library\.?$/.test(lc(a && a.text).trim())) { rd.form = 'by'; rd.by = 'play_from_zone'; return rd; }
  // trip3 (Expose the Culprit): "Exile any number of face-up creatures you control with disguise in a face-down pile, shuffle that pile,
  // then cloak them.": the creatures chosen, exiled and cloaked again in a random order (effects.js exile 'disguise_pile'); the
  // data's "then cloak them" after it is this reading's (rdBy)
  if (/^exile any number of face-up creatures you control with disguise in a face-down pile, shuffle that pile,?(?: then cloak them)?$/.test(words)) {
    rd.form = 'disguise_pile'; rd.ownQual = true;
    const lists = [(a && Array.isArray(a.effects)) ? a.effects : []].concat(...((a && a.effects) || []).filter(x => x && x.op === 'modal' && x.modes && Array.isArray(x.modes.options)).map(x => x.modes.options));
    const sibs = lists.find(l => Array.isArray(l) && l.includes(e)) || [], nx = sibs[sibs.indexOf(e) + 1] || null;
    if (nx && nx.op === 'reanimate' && /^then cloak them\.?$/i.test(String(nx.text || '').trim())) try { Object.defineProperty(nx, 'rdBy', { value: 'exile', enumerable: false, configurable: true, writable: true }); Object.defineProperty(nx, 'rd', { value: { key: 'by:exile', form: 'by', by: 'exile' }, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    return rd;
  }
  // (mix-hold, Suspend Aggression / Become Anonymous: "Exile target nonland permanent and the top card of your library.", filed as two
  // effects with the sentence each, both read as the library's top card, the target never exiled): the targeted one exiles its
  // target, the one from the library the top card(s)
  { const tl = /^exile (target [a-z ,'-]+?) and the top ((?:card|(?:a|one|two|three|four|five|\d+) cards?)) of your library$/.exec(words);
    if (tl) { const lib = e.zone_from === 'library' || !(e.target && e.target.n_targets);
      classify(e, rd, lib ? 'exile the top ' + tl[2] + ' of your library' : 'exile ' + tl[1], at, def, a); if (rd.form) return rd; rd.form = null; } }
  classify(e, rd, words, at, def, a);
  /* c5c34c (Scalpelexis): "that player exiles the top four cards of their library. If two or more of those cards have the same name, repeat
     this process.": the repeat is this exile's (effects.js exile rd.repeatDupName); the branch after it is its words (rdBy) */
  if (rd.form === 'library' && /^that player exiles the top (?:two|three|four|five|\d+) cards of their library$/.test(words) && /\bif two or more of those cards have the same name, repeat this process\.?$/.test(lc(at || '').trim())) {
    const L = (a && Array.isArray(a.effects)) ? a.effects : [], br = L[L.indexOf(e) + 1];
    if (br && br.op === 'branch' && br.condition && /^if two or more of those cards have the same name$/i.test(String(br.condition.text || '').trim()) && (br.sub || []).length === 1 && /^repeat this process\.?$/i.test(String(br.sub[0].text || '').trim())) {
      rd.repeatDupName = true;
      for (const x of [br, br.sub[0]]) try { Object.defineProperty(x, 'rdBy', { value: 'exile', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    }
  }
  if (ux && rd.form === 'it') { rd.it = 'aim_prev'; delete rd.anaphor; }   // (T326 Meticulous Excavation: the return's target, effects.js)
  // T326 (Disorienting Choice): "For each opponent, choose up to one target … that player controls. For each permanent chosen this
  // way, its controller may exile it": each target's controller decides (effects.js exile rd.ctlMay)
  if (rd.form === 'permanent' && /^for each opponent, choose up to one target [a-z ]+ that player controls\. for each permanent chosen this way, its controller may exile it$/.test(words)) rd.ctlMay = true;
  return rd;
}

function classify(e, rd, w, at, def, a) {
  // T326 day B (Etrata, Deadly Fugitive's granted "Turn this creature face up. If you can't, exile it, then you may cast the exiled
  // card …"): the branch's condition the data left on the words; "it" is this creature
  if (/^if you can'?t, exile it, then you may cast the exiled card\b/.test(w) && e.condition == null) w = w.replace(/^if you can'?t, /, '').replace(/, then you may cast the exiled card\b.*$/, '');
  // c5c34c (Alchemist's Gambit): "[At the beginning of that turn's end step, you lose the game.] Exile Alchemist's Gambit.": a cleave card's
  // square-bracketed sentence before it is another effect's (read/lose_game.js), not this exile's words
  if (def && (def.alternative || []).some(x => x && x.name === 'cleave') && /^\[[^\]]*\]\s*exile /.test(w)) w = w.replace(/^\[[^\]]*\]\s*/, '');
  // T326 (Abstract Performance): "Exile the top four cards of your library in a face-down pile, then exile the top four cards of your
  // library in a face-up pile. An opponent chooses one of those piles. Put that pile into your graveyard. Look at the cards in the
  // other pile. You may cast a spell from among them without paying its mana cost. Put the rest into your hand.": the whole ability
  // (effects.js exile 'perf_piles'); the steps after it are its words (rdBy 'exile', runList passes over them)
  { const m = /^exile the top (two|three|four|five|\d+) cards of your library in a face-down pile,?$/.exec(w);
    if (m && /\bthen exile the top \w+ cards of your library in a face-up pile\. an opponent chooses one of those piles\. put that pile into your graveyard\. look at the cards in the other pile\. you may cast a spell from among them without paying its mana cost\. put the rest into your hand\.?$/.test(at || '')) {
      const L = listOf(a && a.effects, []), i = L.indexOf(e);
      if (i >= 0) for (const x of L.slice(i + 1)) { try { Object.defineProperty(x, 'rdBy', { value: 'exile', configurable: true, enumerable: false, writable: true }); Object.defineProperty(x, 'rd', { value: { key: 'by:exile', form: 'by', by: 'exile' }, enumerable: false, writable: true, configurable: true }); } catch (_) { /* frozen */ } }
      const n = num(m[1]) || 4; const up = /\bthen exile the top (\w+) cards of your library in a face-up pile\b/.exec(at);
      rd.form = 'perf_piles'; rd.nDown = n; rd.nUp = (up && num(up[1])) || n; return rd;
    } }
  // T189: "exile it and you gain 2 life" as one clause for an exile with no words of its own (Serra Paragon's granted trigger):
  // the exile is "exile it"; the life gain is the gain_life effect right after it in the same ability
  { const m = /^((?:you may )?exile (?:it|that card)) and you gain (?:\d+|x) life$/.exec(w), L = m && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m && !lc(e.text) && nx && nx.op === 'gain_life') w = m[1]; }
  // T326 (Selective Obliteration): "Each player chooses a color. Then exile each permanent unless it's colorless or it's only the
  // color its controller chose." (effects.js: each player's choice, then the permanents that are some other colour)
  if (/^each player chooses a colou?r\. then exile each permanent unless it'?s colou?rless or it'?s only the colou?r its controller chose$/.test(w)) { rd.form = 'colour_keep'; rd.ownQual = true; return; }
  // e2 (Mistcaller): an ability's "Until end of turn, if a nontoken creature would enter and it wasn't cast, exile it instead":
  // the replacement for the rest of the turn (effects.js: Table#enterExileTurn, as a spell's is: Game#move), its condition and all
  { const m = /^until end of turn, if a (nontoken )?creature would enter(?: the battlefield)? and it wasn'?t cast, exile it instead$/.exec(w);
    if (m && a && a.kind !== 'replacement' && def && def.isPermanent !== false) { rd.form = 'enter_exile_turn'; rd.nontoken = !!m[1]; rd.condRead = true; return; } }
  const f = (e.target && e.target.object) || {}, who = (e.target && e.target.who) || null;
  // T167: "exile target player's graveyard" filed with no zone (Grey Host Reinforcements): the whole graveyard, not a permanent
  const from = e.zone_from || f.zone || (/^exile (?:target (?:player|opponent)|that player|each opponent)'?s? graveyards?$/.test(w) ? 'graveyard' : null);
  const facts = cardFacts(def);
  const cond = lc(e.condition && e.condition.text);
  // a2403 game 6 (Excise, "Exile target attacking creature unless its controller pays {X}": a gap, nothing exiled): as read/destroy.js,
  // each object's controller may pay as it resolves (effects.js removal unlessCtl; {X}: the spell's X)
  { const um = / unless its controller pays (\{(?:\d+|x)\})$/.exec(w), cm = /^unless its controller pays (\{(?:\d+|x)\})$/.exec(cond);
    if ((um || cm) && /^exile target\b/.test(w)) { if (um) w = w.slice(0, um.index); rd.unlessCtl = (um || cm)[1]; rd.condRead = true; } }
  const isSpellCard = !!(def && def.types && def.types.has && (def.types.has('instant') || def.types.has('sorcery')));
  rd.may = /^(?:then )?you may (?:\w+ )?exile\b/.test(w);
  // "its controller may exile that many cards from the top of their library" (Expedited Inheritance): that player's choice, asked
  // of them as the library case exiles (effects.js)
  rd.mayThat = /^(?:its controller|its owner|they|that player) may exile\b/.test(w) || undefined;
  rd.upTo = !!(e.target && e.target.up_to) || /\bup to (?:\w+|x) (?:other )?target\b|\bany number of (?:other )?target\b/.test(w);
  rd.faceDown = /\bface[- ]down\b/.test(w);
  // P26r: "until Haytham Kenway leaves the battlefield": the card's own name (or its short name) is the card itself
  const nm = lc(def && def.name).split(' // ')[0], nm1 = nm.split(',')[0];
  const wn = nm.length > 2 ? w.split(nm).join('this').split(nm1.length > 2 ? nm1 : '\u0000').join('this') : w;
  let cn = nm.length > 2 ? cond.split(nm).join('this').split(nm1.length > 2 ? nm1 : '\u0000').join('this') : cond;   // (T5: the condition names the card too: Abdel Adrian)
  // e3 (Cloak and Dagger, Entwined): a name of two ("Cloak and Dagger") takes the plural "leave"
  if (/ and /.test(nm1)) cn = cn.replace(/^until this leave the battlefield$/, 'until this leaves the battlefield');
  rd.until = /\buntil (?:this|~|that|the|enchanted|equipped)(?!\w)[a-z' ,]*? leaves the battlefield\b/.test(wn) || /^until (?:this|~|it)(?!\w)[a-z ]*? leaves the battlefield$/.test(cn) ? 'leaves' : null;
  if (/^until (?:this|~|it)(?!\w)[a-z ]*? leaves the battlefield$/.test(cn)) rd.condRead = true;     // the data filed the duration as a condition
  // T123 (724): "exile target creature an opponent controls until an opponent becomes the monarch" (Palace Jailer): back when
  // any opponent of the exiling player becomes the monarch (Game#becomeMonarch, table.monarchReturns)
  if (!rd.until && [wn, cn].some(x => /\buntil an opponent becomes the monarch$/.test(x))) { rd.until = 'monarch_opp'; if (/^until an opponent becomes the monarch$/.test(cn)) rd.condRead = true; }
  // T326: "exile target creature or enchantment you don't control until target enchantment you control leaves the battlefield"
  // (Calix, Destiny's Hand): a second target that holds the exiled card (610.3): `holder` its kind (one card type, you control)
  { const hm = [wn, cn].map(x => /\buntil target (artifact|creature|enchantment|land|planeswalker|permanent) you control leaves the battlefield$/.exec(x)).find(Boolean);
    if (!rd.until && hm) { rd.until = 'target_leaves'; rd.holder = hm[1]; if (/^until target [a-z]+ you control leaves the battlefield$/.test(cn)) rd.condRead = true; } }
  rd.marks = !!facts.marks;
  rd.link = facts.link || null;
  rd.youOwn = /\b(?:creatures?|permanents?|artifacts?|enchantments?|lands?|planeswalkers?) you own\b(?! and control)/.test(w);   // (T181: 'you own and control' is the filter's, filter.js)
  if (e.target && e.target.n_targets) rd.n = e.target.n_targets;
  // T326 (Vizier of Deferment): "exile target creature if it attacked or blocked this turn": any creature may be targeted; it is exiled
  // only if it did, checked as the ability resolves (608.2b; effects.js exilePermanents ifFought), as read/destroy.js's ifMv
  if (/^if it attacked or blocked this turn$/.test(lc(f.text || '')) && e.target && e.target.n_targets !== undefined && /^(?:you may )?exile target creature if it attacked or blocked this turn$/.test(w)) {
    if (!e.rdFought) { Object.defineProperty(e, 'rdFought', { value: true, enumerable: false }); const o2 = Object.assign({}, f); delete o2.text; e.target = Object.assign({}, e.target, { object: o2 }); }
    rd.ifFought = true; }
  if (e.rdFought) { rd.ifFought = true; rd.ownQual = true; }
  const set = (form, extra) => { rd.form = form; Object.assign(rd, extra || {});
    // P35f (detector, wrong WHO): "from defending player's graveyard" read as your own graveyard (Rysorian Badger): a gap
    if (form === 'graveyard' && rd.whose === 'you' && /\bdefending player'?s graveyard\b/.test(w)) { rd.form = 'unread'; rd.unread = w; }
    return rd; };

  // c5c34c (Struggle for Sanity): "That player exiles a card from it, then you exile a card from it. Repeat this process until all cards
  // in that hand have been exiled.": the alternating picks, and the returns after (the bounce and the discard beside it), as one
  // (effects.js exile 'struggle')
  if (/^that player exiles a card from it, then you exile a card from it\. repeat this process until all cards in that hand have been exiled\.?$/.test(lc(e.text || '').trim()) && /\bthat player exiles a card from it, then you exile a card from it\. repeat this process until all cards in that hand have been exiled\. that player returns the cards they exiled this way to their hand and puts the rest into their graveyard\b/.test(lc(a && a.text))) return set('struggle');
  // e3e415 (Quash): the exile filed with the whole sentence "Search its controller's graveyard, hand, and library for all cards with the same
  // name as that spell and exile them. Then that player shuffles.": the search beside it exiles them (as Counterbore's)
  if (/^search its controller'?s graveyard, hand, and library for all cards with the same name as that spell and exile them\. then that player shuffles$/.test(w) && a && (a.effects || []).some(x => x && x !== e && x.op === 'search_library' && (r => r && !r.unread)(require('./search_library').read(x, a, def)))) return set('by', { by: 'search_library' });
  // another part's reader does this clause with its own effect (Suplex's "if that creature would die this turn, exile it
  // instead": read/damage.js dieExile)
  if (e.rdBy) return set('by', { by: e.rdBy });
  // c5c34c (Rally the Horde): "Exile the top card of your library. [×3] If the last card exiled isn't a land card, repeat this process.":
  // three at a time until the third of a round is a land (or the library runs out) (effects.js exile 'library' rally); the branch
  // holding "repeat this process" is this reading's
  if (/^exile the top card of your library\. exile the top card of your library\. exile the top card of your library$/.test(w) && /\bexile the top card of your library\. if the last card exiled isn'?t a land card, repeat this process\./.test(lc(a && a.text))) {
    for (const x of (a && a.effects) || []) if (x && x !== e && x.op === 'branch' && x.condition && /^if the last card exiled isn'?t a land card$/i.test(String(x.condition.text || '').trim())) try { Object.defineProperty(x, 'rdBy', { value: 'exile', enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ }
    return set('library', { whose: 'you', rally: true, untilNonland: false }); }
  // trip3 (Rona, Tolarian Obliterator): "Whenever a source deals damage to Rona, that source's controller exiles a card from their
  // hand at random.": the damage's source's controller (effects.js exile 'src_hand_random'; another player's card is borrowed, ctx.last)
  if (/^that source'?s controller exiles a card from their hand at random$/.test(w) && a && a.trigger && a.trigger.event === 'dealt_damage') return set('src_hand_random');
  // trip3 (The Day of the Doctor): "Choose up to three Doctors. You may exile all other creatures.": the chosen creatures of that
  // subtype stay, every other creature is exiled if you choose to (effects.js exile 'keep_chosen'); the data files the words as the
  // effect's own condition too (condRead)
  { const m = /^choose up to (one|two|three) ([a-z]+?)s\. you may exile all other creatures$/.exec(w);
    if (m) return set('keep_chosen', { n: { one: 1, two: 2, three: 3 }[m[1]], sub: m[2], may: true, condRead: !!(e.condition && lc(e.condition.text).replace(/\.$/, '') === w) }); }
  // T326 (Mairsil, the Pretender): "you may exile an artifact or creature card from your hand or graveyard and put a cage counter on it":
  // one card of those types from either zone, chosen as it resolves (effects.js exile 'hand_gy_pick'); the counter is the data's
  // put_counter after it ("the exiled card": ctx.last)
  { const m = /^(you may )?exile an? ((?:[a-z]+ or )?[a-z]+) card from your hand or graveyard and put an? ([a-z+\/-]+) counter on it$/.exec(w);
    const L = m && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m && nx && nx.op === 'put_counter' && lc(nx.counter_kind || '') === m[3]) return set('hand_gy_pick', { may: !!m[1], types: m[2].split(' or ') }); }
  // T326: "each player chooses two nontoken, non-Vehicle creatures they control. Exile them until this Vehicle leaves the
  // battlefield" (Foreboding Steamboat): no targets; each player in turn order chooses that many of their own (effects.js
  // exileBy 'each_chooses'); was read as two targets the controller picked among everyone's
  { const NW = { a: 1, an: 1, one: 1, two: 2, three: 3 };
    const m = /^each (player|opponent) chooses (a|an|one|two|three) ([a-z ,-]+?) they control\. exile (?:them|those (?:creatures|permanents)|it|that (?:creature|permanent))(?: until [^.]+)?$/.exec(w);
    if (m && e.target && /^(?:each_player|each_opponent)$/.test(e.target.who || '') && !require('./filter').qualifierUnread(Object.assign({}, f, { controller: null }))) return set('each_chooses', { scope: m[1] === 'player' ? 'all' : 'opps', n: NW[m[2]], targets: false }); }
  // e3 (Grinning Totem, Elkin Lair): "if you haven't played it, put it into its owner's graveyard" / "if the player hasn't played the
  // card, they put it into their graveyard": the card the play permission was for, still in exile (read/branch.js 'unplayed'), to
  // its owner's graveyard (effects.js 'unplayed_to_gy')
  if (/^(?:they )?put it into (?:its owner'?s|their) graveyard$/.test(w) && e.zone_from === 'exile' && /\bif (?:you haven'?t|the player hasn'?t|that player hasn'?t) played (?:it|the card|that card), (?:they )?put it into (?:its owner'?s|their) graveyard\b/.test(at)) return set('unplayed_to_gy', {});
  // T326: "put a card exiled with it into its owner's graveyard" (Foreboding Steamboat): one card this permanent exiled (607.2a,
  // o.exiledWith), its controller's choice, to its owner's graveyard; "If you do" after it is whether one went (effects.js)
  { const m = /^put an? (?:(creature|artifact|land|enchantment|instant|sorcery|planeswalker) )?card exiled with (?:it|this (?:permanent|creature|artifact|enchantment|vehicle)|~) into its owner'?s graveyard$/.exec(w);
    if (m) return set('linked_to_gy', { kind: m[1] || '' }); }
  // T326 (Death or Glory): "Separate all creature cards in your graveyard into two piles. Exile the pile of an opponent's choice and
  // return the other to the battlefield.": both halves are the return's (read/reanimate.js 'gy_piles')
  if (/^exile the pile of an opponent'?s choice$/.test(w) && DOG.test(at)) return set('by', { by: 'reanimate' });
  // T344 (Opposition Agent): "While an opponent is searching their library, they exile each card they find": the card's search rule
  // (read/gain_control.js searchAgent, effects.js search_library)
  // T326 (Lost Legacy): the search's own words given to the data's exile ("Search target player's graveyard, hand, and library for any number
  // of cards with that name and exile them"): read/search_library.js exiles them (rd.to 'exile')
  // c5 (Ancient Vendetta; Cranial Extraction "for all cards"): "Search target opponent's graveyard, hand, and library for up to four cards with that name and exile them"
  if (/^search target (?:player|opponent)'?s graveyard, hand, and library for (?:any number of|all|up to (?:one|two|three|four)) cards with that name and exile them$/.test(w)) return set('by', { by: 'search_library' });
  if (/^while an opponent is searching their library, they exile each card they find$/.test(w) && require('./gain_control').searchAgent(def)) return set('by', { by: 'search_agent' });
  // T134: "Target opponent reveals their hand. You choose a nonland card from that player's graveyard or hand and exile it"
  // (Never Happened, Psychic Intrusion, Covetous Urge), "… You choose a nonland card from it or a card from their graveyard.
  // Exile that card" (Agonizing Remorse): one card, chosen by this ability's controller among that player's hand (nonland)
  // and graveyard (`gy` 'nonland' | 'any'), no target (form 'hand_gy'; "that card" after it is the card: ctx.last)
  // T326 (Shadows' Verdict): "Exile all creatures and planeswalkers with mana value 3 or less from the battlefield and all creature and
  // planeswalker cards with mana value 3 or less from all graveyards." (effects.js 'bf_gy_all': every player's, at once)
  { const m = /^exile all ([a-z]+)s and ([a-z]+)s with mana value (\d+) or (less|greater) from the battlefield and all \1 and \2 cards with mana value \3 or \4 from all graveyards$/.exec(w);
    if (m && ['creature', 'planeswalker', 'artifact', 'enchantment', 'land'].includes(m[1]) && ['creature', 'planeswalker', 'artifact', 'enchantment', 'land'].includes(m[2])) return set('bf_gy_all', { kinds: [m[1], m[2]], mv: +m[3], mvOp: m[4] === 'less' ? '<=' : '>=' }); }
  // T326 (Wormfang Crab): "When this creature enters, an opponent chooses a permanent you control other than this creature and exiles
  // it": one of this player's other permanents, an opponent choosing (effects.js 'opp_picks_mine'; the leaves ability's return is the link)
  { const m = /^(?:when (?:this creature|~) enters, )?an opponent chooses an? (permanent|creature|artifact|enchantment|land) you control other than (?:this creature|~) and exiles it$/.exec(w);
    if (m) return set('opp_picks_mine', { kind: m[1], theirs: false, targets: false }); }
  if (/^target opponent reveals their hand\b/.test(at)) {
    if (/^you choose a nonland card from that player'?s graveyard or hand and exile it$/.test(w)) return set('hand_gy', { whose: 'target', gy: 'nonland', dropText: true });
    if (/^you choose a nonland card from it or a card from their graveyard\. exile that card$/.test(w)) return set('hand_gy', { whose: 'target', gy: 'any', dropText: true });
    // T326 (Thought Distortion): "Exile all noncreature, nonland cards from that player's hand and graveyard." (the data's words empty): every such card
    // of both zones (effects.js 'hand_gy_all'; `not`: the card types excluded)
    { const m = /^target opponent reveals their hand\. exile all ((?:non[a-z]+(?:, | and )?)+) cards from that player'?s hand and graveyard\.?$/.exec(at.replace(/^this spell can'?t be countered\.\s*/, '').replace(/\n/g, ' ').trim());
      const not = m ? m[1].split(/, | and /).map(x => x.replace(/^non/, '')).filter(Boolean) : null;
      if (m && (!w || /^exile all /.test(w)) && not.every(t => ['creature', 'land', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker'].includes(t))) return set('hand_gy_all', { whose: 'target', not, dropText: true }); }
  }
  if (/^exile (?:one|it) face down/.test(w) && def && def.keywords && def.keywords.has && def.keywords.has('hideaway')) return set('hideaway');
  // a replacement's "instead" (rules.js reads the replacement; Dauthi Voidwalker, Rest in Peace)
  // (trip3 Dermotaxi: "Imprint — As this Vehicle enters, exile a creature card from a graveyard": not an "instead", the exile run as it
  // enters (read/replacement.js enters_exile): read below as a graveyard exile)
  // (trip3 Mimeoplasm, Revered One: "As ~ enters, exile up to X creature cards from your graveyard. It enters with …": the same)
  // (c5c34c Living Lore: the data gave the exile no words; the ability's sentence keeps its "As this creature enters, " lead)
  if (a && a.kind === 'replacement' && !lc(e.text) && /^as (?:~|this [a-z]+) enters, exile an instant or sorcery card from your graveyard$/.test(w)) w = w.replace(/^as (?:~|this [a-z]+) enters, /, '');
  // c5c34c (Sutured Ghoul: "As this creature enters, exile any number of creature cards from your graveyard."): the same lead, dropped
  if (a && a.kind === 'replacement' && !lc(e.text) && /^as (?:~|this creature) enters, exile any number of creature cards from your graveyard$/.test(w)) w = w.replace(/^as (?:~|this creature) enters, /, '');
  if (a && a.kind === 'replacement' && !(/^exile an? (?:[a-z]+ |instant or sorcery )?card from (?:a|your|an opponent's) graveyard$/.test(w) && /^(?:imprint — )?as (?:~|this [a-z]+) enters, exile an? /.test(lc(a.text || '').trim()))
    && !(/^exile up to x creature cards from your graveyard$/.test(w) && /^as [a-z ,'-]+ enters, exile up to x creature cards from your graveyard\. it enters with /.test(lc(a.text || '').trim()))
    && !(/^exile any number of creature cards from your graveyard$/.test(w) && /^as (?:~|this creature) enters, exile any number of creature cards from your graveyard\.?$/.test(lc(a.text || '').trim()))) return set('replace');
  // (T288: "back" only when the ability says "return it to your hand at the beginning of the next end step" (Feather); "exile that
  // card with a dream counter on it instead …" (Goliath Daydreamer) puts that counter on it and leaves it in exile)
  // T326 (Gandalf of the Secret Fire): a cast trigger's "exile that card with three time counters on it instead of …" (no zone
  // filed: the spell the trigger is about), that many counters (ctrN); "Then if the exiled card doesn't have suspend, it gains
  // suspend" (suspend: Game#cast as it is exiled); "If you do, it becomes plotted" (Lilah, Undefeated Slickshot): plot (Game#plot)
  if ((from === 'stack' || (a && a.trigger && a.trigger.event === 'cast_spell' && /^exile (?:that card|it) /.test(w))) && /\binstead of putting it into (?:your|its owner's) graveyard as it resolves\b/.test(w)) {
    const ct = /\bwith (an?|one|two|three|four|five|\d+) ([a-z+\/-]+) counters? on it instead\b/.exec(w);
    return set('stack_instead', { back: /\breturn (?:it|that card) to (?:your|its owner'?s) hand\b/.test(at), ctr: ct ? ct[2] : null, ctrN: ct ? (num(ct[1] === 'an' ? 'a' : ct[1]) || 1) : 1, suspend: /\bif the exiled card doesn'?t have suspend, it gains suspend\b/.test(at), plot: /\bas it resolves\. if you do, it becomes plotted\b/.test(at) }); }
  // a spell's replacement for the rest of the turn (Cosmic Intervention, 614.1 + 611.2): nothing applies one yet
  // a replacement for the rest of the turn, made by a spell (Cosmic Intervention, 614.1a + 611.2a): what it catches is read
  // here; the effect runs once, as the spell resolves, and the move (Game#move) applies it. `back`: "return it … at the
  // beginning of the next end step" follows (walkAbility gives that clause to this one).
  // T300 (Magus of the Will, Forgotten Cellar): an ability's "If a card would be put into your graveyard from anywhere this turn,
  // exile that card instead": the same rest-of-turn replacement a spell makes (Yawgmoth's Will, read/replacement.js gy_turn), set as
  // this effect resolves (effects.js exileBy 'gy_turn': Game#gyReplace gyTurnKey). The data's condition is these words.
  if (/^if a card would be put into your graveyard from anywhere this turn, exile (?:that card|it) instead$/.test(w) && (!cond || /^if a card would be put into your graveyard from anywhere this turn$/.test(cond))) return set('gy_turn', { condRead: true });
  { const m = /\binstead\b/.test(w) && /^if an? (permanent|creature) (you control )?would (?:die|be put into a graveyard from the battlefield) this turn, exile it instead$/.exec(w);
    if (m) return set('turn_instead', { what: m[1], yours: !!m[2] }); }
  // c5 (Eelectrocute): "You may cast this card from your graveyard as long as …. If you cast it this way and it would be put into your
  // graveyard, exile it instead.": that cast's (read/cost.js castSelf gyExile; Game#cast stackGyExile)
  if (/^if you cast (?:this card|it) this way and it would be put into your graveyard, exile it instead$/.test(w) && def && a && a.kind !== 'replacement' && (require('./cost').castSelf(def) || {}).gyExile) return set('by', { by: 'cast_self', condRead: true });
  // e3 (Runesword): "If a creature dealt damage by the targeted creature would die this turn, exile that creature instead.": the mark
  // the restriction before it puts on the target (read/restriction.js 'rune_mark'; Game#noteDamage sets exileIfDies on what it hurts)
  if (w === 'exile that creature instead' && cond === 'if a creature dealt damage by the targeted creature would die this turn' && /\btarget attacking creature gets \+\d+\/\+0 until end of turn\b/.test(lc(a && a.text))) return set('replace', { condRead: true, by: 'restriction' });
  if (/\binstead\b/.test(w) && /\bwould (?:die|be put into|leave)\b/.test(w + ' ' + cond) && !/^exile those auras at the beginning of\b/.test(w)) return set('replace');
  // t326 (Anoint with Affliction): "Corrupted — Exile that creature instead if its controller has three or more poison counters": the
  // spell's own target (the same one, chosen once), with the first sentence's mana value check passed over; not a replacement
  if (/^exile that creature instead if its controller has \w+ or more poison counters$/.test(w)) return set('permanent', { anaphor: 'that', targets: false, n: 1 });
  if (/^(?:if [^,]+, )?(?:instead )?exile (?:it|them|that card|that creature|that spell|those cards)\b[^.]* instead\b/.test(w)) return set('replace');

  // delayed: what the ability just made / brought back, at the next end step or end of combat
  // (T326 Storm Herald: "Exile those Auras at the beginning of your next end step. If those Auras would leave the battlefield, exile
  // them instead …" in one effect: the second sentence is the return's (read/reanimate.js leaveExile))
  // e2 (Tilonalli's Summoner): "… exile those tokens unless you have the city's blessing": checked as the delayed trigger resolves
  if (/ unless you have the city'?s blessing$/.test(w) && /^unless you have the city'?s blessing$/.test(cond)) { const w0 = w.replace(/ unless you have the city'?s blessing$/, ''), mm = /^at the beginning of the next end step, exile (?:those|the) tokens$/.exec(w0); if (mm) return set('later', { what: 'made_tokens', when: 'end', condRead: true, unlessBlessing: true }); }
  // trip3 (Arcane Artisan): "When this creature leaves the battlefield, exile all tokens created with it at the beginning of the next end
  // step": a delayed exile of the tokens it made during the stint that just ended (effects.js later 'src_tokens')
  if (/^exile all tokens created with (?:it|this creature|~) at the beginning of the next end step$/.test(w)) return set('later', { what: 'src_tokens', when: 'end' });
  { const m = /^(?:at the beginning of (?:the|your) next end step, )?exile (that token|those tokens|the token|the tokens|it|them|that creature|those creatures|that card|those cards|those auras)(?: at (the beginning of the next end step|end of combat|the beginning of your next end step))?(?: or if it would leave the battlefield)?$/.exec(w.replace(/\. if those auras would leave the battlefield, exile them instead of putting them anywhere else$/, ''));
    if (m && (m[2] || /^at the beginning of/.test(w))) return set('later', { what: /token/.test(m[1]) ? 'made_tokens' : 'last', when: m[2] === 'end of combat' ? 'combat' : /\byour next end step\b/.test(w) ? 'yourEnd' : 'end', condRead: /^at (?:the beginning of (?:the|your) next end step|end of combat)$/.test(cond) || undefined });   // T80 (and the data's condition restating the timing: Coalstoke Gearhulk): "your next end step" is the controller's own
    // the timing filed as the effect's condition ("Sacrifice / exile them at the beginning of the next end step")
    const c = /^at the beginning of (the|your) next (end step|upkeep)$/.exec(cond);
    if (m && c) return set('later', { what: /token/.test(m[1]) ? 'made_tokens' : 'last', when: c[1] === 'your' ? (c[2] === 'upkeep' ? 'yourUpkeep' : 'yourEnd') : (c[2] === 'upkeep' ? 'upkeep' : 'end'), condRead: true }); }

  if (/^imprint\b[^.]*exile target land you control/.test(at)) return set('imprint', { from: 'battlefield' });
  // (b95 Appa, Loyal Sky Bison: "airbend another target nonland permanent you control": the data's object lost "nonland"; rd.nonland narrows it)
  if (/\bairbend\b/.test(w) || e.keyword === 'airbend') return set('airbend', { spare: /choose up to one target creature, then/.test(w), nonland: /\btarget nonland permanents?\b/.test(w) && !!(e.target && e.target.object) && !(e.target.object.types || []).includes('nonland') && !/\bnonland\b/i.test(String(e.target.object.text || '')) });
  if (/^exile x target creatures$/.test(w) || /(?:^|\.\s+)its controller manifests the top card of their library(?:\.|$)/m.test(at)) return set('x_creatures');

  // the trigger's card in a graveyard / this card in its graveyard ("exile it")
  // T97: "exile it with a hit counter on it" (Mari, the Killing Quill): the counter is the data's put_counter after this effect
  { const ct = / with an? ([a-z+\/-]+) counter on it$/.exec(w), L = ct && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (ct && nx && nx.op === 'put_counter' && lc(nx.counter_kind || (nx.rd && nx.rd.kind) || '') === ct[1]) w = w.slice(0, ct.index);
    // T288: no put_counter of its own follows (Karn, Scion of Urza's "exile the other with a silver counter on it"): the exile
    // op puts the counter on the cards it exiled (effects.js exile, rd.withCtr)
    else if (ct && !(nx && nx.op === 'put_counter')) rd.withCtr = ct[1]; }
  // e2 (Rex, Cyber-Hound): "Choose target creature card in a graveyard. Exile it [with a brain counter on it].": "it" is that target,
  // read as the targeted exile it is
  { const cm = /(?:^|: )choose target ([a-z]+) card in a graveyard\. exile it\b/.exec(lc(at));
    if (cm && w === 'exile it' && e.target && e.target.n_targets === 1 && e.target.object && e.target.object.zone === 'graveyard') w = 'exile target ' + cm[1] + ' card from a graveyard'; }
  // T291 detector, narrowed (T298): T288's rd.withCtr reads "exile it with an? X counter on it", but not (a) "on them" and
  // (b) "Its controller may exile it with …" (Livio): the target's CONTROLLER chooses, and the exile op would exile it with no
  // choice (an opponent's creature too). Both stay a gap, never a plain/forced exile.
  { const ct = / with an? ([a-z+\/-]+) counter on (it|them)$/.exec(w), L = ct && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    // T323: "Choose another target creature. Its controller may exile it with an aegis counter on it" (Livio): the target's
    // controller decides as it resolves (effects.js exile rd.ctlMay), the counter on it when exiled
    if (ct && ct[1] !== 'time' && ct[2] === 'it' && !(nx && nx.op === 'put_counter') && /^choose (?:another |other )?target [a-z ]+\. its controller may exile it with an? [a-z+\/-]+ counter on it$/.test(w)) {
      rd.withCtr = ct[1]; return set('permanent', { blinkWords: false, anaphor: null, targets: true, theirs: false, thatPlayer: false, xTargets: false, ctlMay: true }); }
    if (ct && ct[1] !== 'time' && !(nx && nx.op === 'put_counter') && (ct[2] === 'them' || /\bits controller may exile\b/.test(w))) {
      rd.unread = 'exiled with a counter: ' + w; return set('unread'); } }
  // trip3 (Lukka, Coppercoat Outcast): "exile target creature you control, then reveal cards from the top of your library until …" with
  // no words of its own: the reveal-until is the next effect's (read/reveal.js ref 'exiled')
  { const m5 = /, then reveal cards from the top of your library until [^.]*$/.exec(w), L = m5 && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m5 && !lc(e.text) && nx && nx.op === 'reveal' && /^exile target [a-z ]+$/.test(w.slice(0, m5.index))) w = w.slice(0, m5.index); }
  // T218: "exile it and you create a <token>" (Curse of Clinging Webs) with no words of its own: the token is the next effect's
  { const m2 = / and (?:you )?create an? [^.]*\btoken\b[^.]*$/.exec(w), L = m2 && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m2 && nx && nx.op === 'create_token') w = w.slice(0, m2.index); }
  // T313: "exile it and return target creature card from your graveyard to the battlefield" (Body Snatcher) with no words of its own:
  // the return is the next effect's (read/reanimate.js); this is "exile it"
  { const m3 = / and return [^.]*$/.exec(w), L = m3 && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m3 && nx && (nx.op === 'reanimate' || nx.op === 'return_from_gy') && /^exile (?:it|this creature) and return\b/.test(w)) w = w.slice(0, m3.index); }
  // c5c34c (Underworld Cerberus): "exile it and each player returns all creature cards from their graveyard to their hand": the return
  // is the next effect's (read/reanimate.js); this is "exile it"
  { const L = a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (/^exile it and each player returns all creature cards from their graveyard to their hand$/.test(w) && nx && nx.op === 'return_from_gy') w = 'exile it'; }
  // T326 (Lucius the Eternal): "exile it and choose target creature an opponent controls": the choice is the next effect's (read/choose.js)
  { const L = a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (/^exile it and choose target creature an opponent controls$/.test(w) && nx && nx.op === 'choose') w = 'exile it'; }
  // T326: "exile all creatures and graveyards" (Ultimate Nullification) with no words of its own: the graveyards are the next
  // exile's (whose each_player, whole); this one is "exile all creatures"
  { const m4 = /^(exile all [a-z ]+?) and (?:all )?graveyards$/.exec(w), L = m4 && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m4 && !lc(e.text) && nx && nx.op === 'exile' && nx.target && nx.target.who === 'each_player' && nx.target.object && nx.target.object.all && nx.target.object.zone === 'graveyard') w = m4[1]; }
  // T326: "Exile this artifact and all cards from all graveyards" (Silent Gravestone) with no words of its own: the graveyards
  // are the next exile's (whose each_player, whole); this one is the permanent itself
  { const m5 = /^exile this (?:artifact|creature|enchantment|permanent) and all cards from all graveyards$/.exec(w), L = m5 && a ? listOf(a.effects, []) : null, nx = L ? L[L.indexOf(e) + 1] : null;
    if (m5 && !lc(e.text) && f.or_self && nx && nx.op === 'exile' && nx.target && nx.target.who === 'each_player' && nx.target.object && nx.target.object.all && nx.target.object.zone === 'graveyard') return set('it', { it: 'self', alsoBattlefield: true }); }
  // T326 (Diabolic Servitude: "When this enchantment leaves the battlefield, exile the creature put onto the battlefield with this
  // enchantment."): the one its own return put there this time on the battlefield (effects.js reanimate putWith; read/trigger_leave.js linked)
  // T326 (Coffin Queen): "When this creature becomes untapped or you lose control of this creature, exile that creature.": the creature its
  // own activated return put onto the battlefield (the data's "that creature (put onto the battlefield with this ability)")
  if (/^exile that creature$/.test(w) && f && /^that creature \(put onto the battlefield with this ability\)$/.test(lc(f.text || '')) && a && a.trigger && /^(?:becomes_untapped|state_trigger)$/.test(String(a.trigger.event || ''))) return set('put_with', {});
  if (/^exile the creature put onto the battlefield with (?:this (?:enchantment|artifact|creature|permanent)|~)$/.test(w) && a && a.trigger && /^(?:leaves_battlefield|ltb|leave_battlefield)$/.test(String(a.trigger.event || ''))) return set('put_with', {});
  // T326 (Diabolic Servitude: "… dies, exile it and return this enchantment to its owner's hand"): the return is the bounce filed
  // beside this exile (read/bounce.js self); this step is the exile of the card that died
  { const L = a ? listOf(a.effects, []) : [];
    if (/^exile it and return this (?:enchantment|artifact|creature|permanent) to its owner'?s hand$/.test(w) && a && a.trigger && /^(?:dies|leaves_battlefield|ltb)$/.test(String(a.trigger.event || '')) && L.some(x => x !== e && x.op === 'bounce')) w = 'exile it'; }
  // T326 (Bogardan Phoenix): "exile it if it had a death counter on it" filed under the branch of that condition (read/branch.js counters
  // had): the branch decides it; this step is "exile it"
  if (/^exile it if it had an? [a-z+\/0-9-]+ counter on it$/.test(w) && f.or_self && from === 'graveyard') w = 'exile it';
  // mix131 (Cryptic Pursuit: "Whenever a face-down creature you control dies, exile it if it's an instant or sorcery card") filed under the
  // branch of that condition (read/branch.js card_type): the branch decides it; this step is "exile it"
  if (/^exile it if it'?s an? [a-z]+(?: or (?:an? )?[a-z]+)? card$/.test(w) && from === 'graveyard' && a && (a.effects || []).some(x => x && x.op === 'branch' && x.condition && /^if it'?s an? /i.test(String(x.condition.text || '').trim()) && (x.sub || []).includes(e))) w = 'exile it';
  // T326 (Whippoorwill): "When the creature dies this turn, exile the creature.": the delayed trigger's dead creature (effects.js runList FLOW 27)
  if (w === 'exile the creature' && from === 'graveyard' && e.condition && /^when the creature dies this turn$/i.test(String(e.condition.text || '').trim())) w = 'exile it';
  // tw a15 (Timothar, Baron of Bats: "… dies, you may pay {1} and exile it"): the payment is the effect's condition ("you may pay {1}",
  // filed on it); this step is "exile it" (the data's filter "the creature that died" is the event's card)
  if (/^you may pay (?:\{[^}]+\})+ and exile it$/.test(w) && e.condition && /^you may pay (?:\{[^}]+\})+$/i.test(String(e.condition.text || '').trim())) w = 'exile it';
  if (/^(?:you may )?exile (?:it|that card|that creature)(?: from (?:your|its owner'?s|their) graveyard)?$/.test(w) && from !== 'library' && from !== 'hand' && from !== 'stack') {
    if (f.or_self) return set('it', { it: 'self', alsoBattlefield: true });
    // T189: a trigger about this permanent alone ("When this permanent is put into a graveyard from the battlefield, exile it"):
    // "it" is this card (the event's object is the source itself, which form 'event' leaves alone)
    { const sj = a && a.trigger && a.trigger.subject; if (sj && sj.or_self && Object.keys(sj).every(k => k === 'or_self') && /^(?:dies|put_into_graveyard|to_graveyard)$/.test(String(a.trigger.event || ''))) return set('it', { it: 'self', alsoBattlefield: true }); }
    return set('it', { it: 'event', anaphor: 'it' });
  }
  if (/^(?:you may )?exile (?:this card|this creature)(?: from (?:your|its owner'?s) graveyard)?$/.test(w) && f.or_self) return set('it', { it: 'self', alsoBattlefield: true });

  // the cards a look / reveal / search just before found ("exile one of them", "then exile it face down", "exile those cards")
  if (/^(?:then )?exile (?:one of them|it|those cards|them)(?: face down)?(?:, then that player shuffles)?$/.test(w) && (from === 'library' || /\b(?:look at|reveal|search)\b/.test(at)) && !/\bexile one of them\b/.test(w))
    return set('found', { shuffle: /then that player shuffles/.test(w) });
  // T326: "… look at that many cards from the top of your library. Put one of those cards into your hand and exile the rest."
  // (Plunge into Darkness): the looked-at cards not put into the hand (effects.js 'looked_rest': ctx.revealedWay still in the
  // library); read before as one card off the top
  if (/^(?:and |then )?exile the rest$/.test(w) && /\blook at (?:the top \w+|that many) cards? (?:from the top )?of your library\. put (?:one|two) of (?:those|them|the) cards? into your hand and exile the rest\b/.test(at)) return set('looked_rest', { whose: 'you' });
  if (/^(?:and |then )?exile the rest$/.test(w) && /\breveal the top \w+ cards of your library and put all of them with that name into your hand\. exile the rest\b/.test(at)) return set('looked_rest', { whose: 'you' });   // e3e415 (Desperate Research): the revealed cards not named
  if (/^(?:and |then )?exile the rest$/.test(w) && /\breveal the top \w+ cards of your library\. for each of those cards, put that card into your hand unless any opponent pays \w+ life\. then exile the rest\b/.test(at)) return set('looked_rest', { whose: 'you' });   // c5 (Sword-Point Diplomacy): the revealed cards no one let into the hand
  if (/^(?:and |then )?exile the rest$/.test(w) && /\blook at the top \w+ cards of your library\. you may put one of those cards back on top of your library\. exile the rest\b/.test(at)) return set('looked_rest', { whose: 'you' });   // e2 (Devourer of Destiny: read/reveal.js 'keep_one_top' took one out of ctx.revealedWay)
  // T326 (Psychic Surgery: "Whenever an opponent shuffles their library, you may look at the top two cards of that library. You may
  // exile one of those cards. Then put the rest on top of that library in any order."): one of the looked-at cards of the shuffler's
  // library; the rest stay on top (restTop: the tuck after it orders them)
  if (/^(?:you may )?exile one of those cards$/.test(w) && /^whenever an opponent shuffles their library, you may look at the top (\w+) cards of that library\. you may exile one of those cards\. then put the rest on top of that library in any order\.?$/.test(at)) {
    const m = /look at the top (\w+) cards/.exec(at);
    return set('library', { whose: 'that', look: num(m[1]) || 2, pick: 1, untilNonland: false, restTop: true });
  }
  // (T326: "exile two of them face down", Black Cat, Cunning Thief: pick 2)
  if (/^exile (?:one|two|three) of them(?: face down)?$/.test(w) && /\blook at the top (\w+) cards? of (?:your|target opponent's|target player's|that player's|each opponent's) library\b/.test(at)) {
    const m = /\blook at the top (\w+) cards? of (your|target opponent's|target player's|that player's|each opponent's) library\b/.exec(at);
    return set('library', { whose: m[2] === 'your' ? 'you' : /each/.test(m[2]) ? 'each_opponent' : /target/.test(m[2]) ? 'target' : 'that', look: num(m[1]) || 1, pick: num(/^exile (\w+)/.exec(w)[1]) || 1, untilNonland: false });
  }
  // T326 (Grime Gorger): "exile up to one card of each card type from defending player's graveyard": a set of that graveyard's
  // cards, each counted for a card type no other one is (205.2a; effects.js exile 'gy_each_type')
  // (a306 g49, Uldaros Theorix: "exile up to one target nonland card of each card type from your graveyard": the same, lands left
  // out; the cards are chosen as it resolves, the targets' choice made then)
  { const m = /^exile up to one (target )?(nonland )?card of each card type from (defending player's|your) graveyard$/.exec(w);
    if (m) return set('gy_each_type', Object.assign({ whose: m[3] === 'your' ? 'you' : 'defending', ownQual: true }, m[2] ? { nonland: true } : {})); }   // (c5: the filter's words are this reading's)
  // b23 (Grave Consequences): "each player may exile any number of cards from their graveyard": each player's own choice of their
  // own cards (effects.js exile 'graveyard' eachChooses: a person picks; the AI exiles them all, as each player loses life for the rest)
  if (/^each player may exile any number of cards from their graveyard$/.test(w)) return set('graveyard', { whose: 'each_player', whole: true, eachChooses: true, ownQual: true, qual: null });
  // a whole kind of card from a graveyard
  { const m = /^exile all ([a-z ,]+ )?cards from (target player's|target opponent's|that player's|your|each opponent's|all) graveyards?$/.exec(w);
    if (m) return set('graveyard', { whose: /^target/.test(m[2]) ? 'target' : m[2] === "that player's" ? 'that' : m[2] === 'your' ? 'you' : m[2] === 'all' ? 'each_player' : 'each_opponent', whole: true }); }
  // T178: "copy it, then exile the spell you cast [with four time counters on it]" (Taigam, Master Opportunist): the cast
  // trigger's own spell, from the stack (form 'evt_spell'); the counters are the data's put_counter after this effect
  if (/^(?:then )?exile the spell you cast$/.test(w) && a && a.trigger && a.trigger.event === 'cast_spell') return set('evt_spell');
  // "Whenever you cast your first instant, sorcery, or Villain spell each turn, exile it, then …" (Lady Loki): "it" is the spell
  // the trigger is about, still on the stack (not this permanent: from 'stack' read it as the source's own spell, which it is not);
  // T326 (Eye of the Storm): "Whenever a player casts an instant or sorcery card, exile it.", any player's spell
  if (w === 'exile it' && a && a.trigger && a.trigger.event === 'cast_spell' && !isSpellCard && /^whenever (?:you cast [^.]*?\bspells?\b|a player casts an? [^.]*?\b(?:spell|card)\b)[^.]*?, exile it(?:, then\b|\.)/.test(lc(a.text || '').replace(/^[^—]*—\s*/, ''))) return set('evt_spell');
  if (!isSpellCard && a && a.trigger && a.trigger.event === 'cast_spell' && /^whenever a player casts an? [^,.]*?\b(?:spell|card), exile it$/.test(w)) return set('evt_spell');
  // trip3 (Knowledge Pool, Possibility Storm): "Whenever a player casts a spell from their hand, that player exiles it": the cast spell,
  // any player's, from the stack (marked as exiled with this permanent when its other words name such cards: Game rd.marks)
  if (!isSpellCard && a && a.trigger && a.trigger.event === 'cast_spell' && /^(?:then )?that player exiles it$/.test(w) && /^whenever a player casts a spell from their hand, that player exiles it\b/.test(lc(a.text || ''))) {
    // (Possibility Storm: the rest of the sentence is this exile's run: exile from the top until a card that shares a card type with it,
    // that player may cast it free, then every card exiled with this enchantment to the bottom of its owner's library, at random; the
    // reveal, play_from_zone and tuck after it are its words: rdBy)
    if (STORM_RUN.test(lc(a.text || '').replace(/\s+/g, ' ').trim())) { const i = (a.effects || []).indexOf(e);
      for (const x of (a.effects || []).slice(i + 1)) if (x && ['reveal', 'play_from_zone', 'tuck'].includes(x.op)) try { Object.defineProperty(x, 'rdBy', { value: 'exile', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      return set('evt_spell', { storm: true, marks: true }); }
    return set('evt_spell'); }   // (T326 Eye of the Storm: the words carry the head)
  // T326: "When you cast this spell from anywhere other than exile, exile it with three time counters on it. It gains suspend."
  // (Rory Williams): its own cast trigger exiles the spell from the stack with that many time counters (evt_spell, rd.time)
  { const tm = a && a.trigger && a.trigger.event === 'cast_spell' && /^when you cast this spell\b/.test(lc(a.text || '').replace(/^[^—]*—\s*/, '')) && /^exile it with (an?|one|two|three|four|five|six|\d+) time counters? on it$/.exec(w);
    if (tm && num(tm[1] === 'an' ? 'a' : tm[1]) > 0) return set('evt_spell', { time: num(tm[1] === 'an' ? 'a' : tm[1]) }); }
  // e3 (All Hallow's Eve): "Exile All Hallow's Eve with two scream counters on it." (its static words, run as the spell resolves): the
  // spell exiles itself with that many counters of that kind (rd.counters; Game#resolve puts them on), the put_counter beside it is this one's
  { const km = isSpellCard && /^exile (.+) with (an?|one|two|three|four|five|six|\d+) ([a-z]+) counters? on it$/.exec(w);
    if (km && km[3] !== 'time' && (km[1] === 'this spell' || km[1] === lc(def.name)) && num(km[2] === 'an' ? 'a' : km[2]) > 0) {
      for (const x of (a && a.effects) || []) if (x && x.op === 'put_counter' && x !== e && lc(String(x.counter || x.counter_kind || x.kind || '')) === km[3]) x.rdBy = 'exile';
      return set('self_spell', { counters: { kind: km[3], n: num(km[2] === 'an' ? 'a' : km[2]) } });
    } }
  // T196: "Exile Inspiring Refrain / Venture Forth with three time counters on it" (an instant or sorcery with suspend): this
  // spell goes to exile as it resolves (not to the graveyard) with that many time counters (rd.time; game.js puts them on as
  // it moves). The data's put_counter after it is this one's (rdBy): before, it put the counters on the cards just exiled
  // and the spell went to the graveyard, silently
  { const tm = isSpellCard && /^(?:then )?exile (.+) with (an?|one|two|three|four|five|six|\d+) time counters? on it$/.exec(w);
    if (tm && (tm[1] === 'this spell' || tm[1] === lc(def.name) || tm[1] === lc(String(def.name).split(' // ')[0])) && num(tm[2] === 'an' ? 'a' : tm[2]) > 0) {
      for (const x of (a && a.effects) || []) if (x && x.op === 'put_counter' && x !== e && /^time$/i.test(String(x.counter || x.counter_kind || x.kind || 'time')) && x.target && x.target.object && x.target.object.or_self && (!x.text || lc(x.text).replace(/\.$/, '').trim() === w)) x.rdBy = 'exile';
      return set('self_spell', { time: num(tm[2] === 'an' ? 'a' : tm[2]) });
    } }
  // e2 (Esper Origins): "If this spell was cast from a graveyard, exile it, then put it onto the battlefield transformed …": this
  // spell, from the stack to exile now, as it resolves (the next step returns that card; effects.js exile 'self_spell_now')
  if (isSpellCard && e.target && e.target.object && e.target.object.or_self && /^(?:if this spell was cast from a graveyard, )?exile it, then put it onto the battlefield transformed under (?:its owner's|your) control\b/.test(w)) { delete rd.withCtr; return set('self_spell_now'); }   // (the counter is the put_counter after the return)
  // a spell on the stack
  // T190: "Exile target spell. It becomes plotted." (Aven Interrupter): its owner may cast it as a sorcery on a later turn without
  // paying its mana cost (702.170d; effects.js exile 'spell' rd.plot -> Game#plot)
  // T214: "Exile all other spells" (Summary Dismissal): every spell on the stack but this one, not targeted (effects.js exile 'spell' rd.all)
  if (/^(?:then )?exile all (?:other )?spells$/.test(w)) return set('spell', { all: true });
  if ((f.types || []).length && f.types.every(t => t === 'spell')) return set('spell', /^exile target [a-z ]*spell\. it becomes plotted$/.test(w) ? { plot: true } : {});
  // a204 game 14 (Sphinx's Approach: "Then you may exile this spell and four cards named Sphinx's Approach from your graveyard. If you
  // do, search …"): the spell and that many cards of that name, all or none (it exiled only itself and found a Sphinx with none there)
  // (tw a3684 game 41, Dragon's Approach: "You may exile Dragon's Approach and four cards named Dragon's Approach from your graveyard",
  // the spell by its name: it exiled only itself and searched with none there)
  { const nm = def && def.name ? lc(String(def.name).split(' // ')[0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : null;
    const sm = isSpellCard && new RegExp('^(?:then )?(?:you may )?exile (?:this spell' + (nm ? '|' + nm : '') + ') and (two|three|four|five|six|seven|\\d+) cards named (.+) from your graveyard$').exec(w);
    if (sm && num(sm[1]) > 0) return set('graveyard', { whose: 'self_and_named', need: num(sm[1]), named: sm[2] }); }
  // (T288: also "then you exile Sail into the West", the spell's own name after "then you")
  { const w1 = w.replace(/^then (?:you )?(?=exile )/, '');
    if (from === 'stack' || (f.named && isSpellCard && lc(f.named) === lc(def.name)) || (isSpellCard && (w1 === 'exile ' + lc(def.name) || w1 === 'exile ' + lc(String(def.name).split(' // ')[0]) || /^(?:then )?exile this spell$/.test(w))))
      return set('self_spell'); }

  // target card(s) in a graveyard
  // (T326, The Tale of Tamiyo: "target instant, sorcery, and/or Tamiyo planeswalker cards": the data's one subtype is the last
  // card type's only, rd.lastSub; filter.js matches the other types without it)
  const lastSubOf = (w, f) => { const lm = /\b(?:and\/or|or) ([a-z][a-z'-]*) (creature|artifact|enchantment|planeswalker|land|instant|sorcery) cards?\b/.exec(w); const ts = ((f && f.types) || []).map(t => String(t).toLowerCase());
    return lm && ts.length > 1 && ts.includes(lm[2]) && f.sub && f.sub.length === 1 && String(f.sub[0]).toLowerCase() === lm[1] ? { lastSub: { sub: lm[1], type: lm[2] } } : {}; };
  { const m = /\btarget\b[^.]*?\bcards?\b[^.]*?\b(?:from|in) (a single|a|any|your|an opponent's|target player's|that player's|graveyards|one graveyard)\b/.exec(w);   // "in a graveyard": Surgical Extraction (P17b)
    if (m && !f.all && (from === 'graveyard' || from == null || from === 'battlefield')) {
      const gy = /your/.test(m[1]) ? 'you' : /opponent|player/.test(m[1]) ? 'opp' : /single|one graveyard/.test(m[1]) ? 'single' : 'any';
      const nm = /\bup to (\w+) (?:other )?target\b/.exec(w), nn = /\b(\w+) target (?:[a-z]+ )?cards?\b/.exec(w);   // P35f: "x target creature cards" (Midnight Ritual: X, not one)
      const n = rd.n || (nm ? num(nm[1]) : nn ? num(nn[1]) : 1);
      // T323: "target creatures from the battlefield and/or creature cards from graveyards" (Angel of Serenity): each target is
      // a creature on the battlefield or a creature card in a graveyard (rd.bfToo; before, only graveyards were looked at)
      // (T326 Mirror Golem: "Imprint — When this creature enters, you may exile target card from a graveyard": the card is remembered, src.imprinted)
      if (/^imprint \u2014 when (?:~|this [a-z]+) enters, you may exile target card from a graveyard\b/.test(lc(String((a && a.text) || '')).trim())) rd.imprint = true;
      return set('gy_target', Object.assign({ gy, n: n || 1, nX: !!(nm && nm[1] === 'x') || !!(nn && nn[1] === 'x'), anyNumber: /\bany number of target\b/.test(w) }, /\bup to that many target\b/.test(w) ? { thatMany: true } : {}, lastSubOf(w, f), /\btarget [a-z ]*cards? with mana value x from\b/.test(w) && !/\bmana value x\b/.test(lc((f && f.text) || '')) ? { mvX: true } : {}, (/\btarget [a-z ]*creatures? from the battlefield and\/or creature cards? from graveyards\b/.test(w) || /\btarget creature from the battlefield or creature card from a graveyard\b/.test(w)) ? { bfToo: true } : {}));
    } }

  // cascade's and discover's own reminder text (702.85a, 701.57a): the keyword does the exiling and the casting itself
  // K4: discover spelled out by the data as three steps (Chimil, Daring Discovery: this exile, "cast it without paying its mana
  // cost or put it into your hand", "put the rest on the bottom in a random order"), with no discover effect of its own: this
  // exile runs the discover (effects.js, rd.runs, rd.n), and the two steps after it are claimed (rdBy 'discover').
  // (c5c34c Ashaya's Enduring Bond: "Discover X, where X is the amount of mana spent to cast this spell" spelled out "… with that mana value
  // or less", the X the exile's own amount: n 'x', effects.js reads e.n)
  { const dm = /^exile cards from the top of your library until you exile a nonland card with mana value (\d+) or less$/.exec(w.trim()) || (e.n && e.n.kind === 'x' && /^exile cards from the top of your library until you exile a nonland card with that mana value or less$/.test(w.trim()) ? [w, 'x'] : null);
    if (dm && a && Array.isArray(a.effects)) {
      const es = a.effects, i = es.indexOf(e), PZ = require('./play_from_zone');
      const own = es.some(x => x && x !== e && ((x.op === 'play_from_zone' && /\bdiscover\b/i.test(String(x.text || ''))) || (x.op === 'search_library' && /^discover\b/i.test(String(x.text || '')))));
      const pz = es[i + 1], tk = es[i + 2];
      if (!own && i >= 0 && pz && pz.op === 'play_from_zone' && /^cast it without paying its mana cost or put it into your hand\.?$/i.test(String(pz.text || '').trim()) && tk && tk.op === 'tuck' && /^(?:then )?put the rest on the bottom (?:of your library )?in a random order\.?$/i.test(String(tk.text || '').trim())) {
        pz.rdBy = 'discover'; tk.rdBy = 'discover'; void PZ;
        return set('by', { by: 'discover', runs: true, n: dm[1] === 'x' ? 'x' : +dm[1] });
      }
    } }
  // T326 (Hurl into History: "Counter target artifact or creature spell. Discover X, where X is that spell's mana value."): the
  // keyword filed as an exile from the library; this exile runs the discover (effects.js rd.runs) with X the countered spell's
  if (/^discover x, where x is that spell'?s mana value$/.test(w.trim()) && a && Array.isArray(a.effects) && a.effects.indexOf(e) > 0 && a.effects[a.effects.indexOf(e) - 1].op === 'counter_spell' && e.n && e.n.kind === 'variable') return set('by', { by: 'discover', runs: true, n: 'x' });
  if (/\buntil you exile a nonland card (?:that costs less|with (?:lesser )?mana value)\b/.test(w)) return set('by', { by: /costs less/.test(w) ? 'cascade' : 'discover' });

  // T322 (silent-fault class): "Exile that card [with three time counters on it] [and put the rest on the bottom of your library in
  // a random order]" right after "reveal cards from the top of your library until you reveal ..." (Sibylline Soothsayer, Creative
  // Technique): the card the reveal stopped on (ctx.revealHit), never the top card of the library, which is what the 'library'
  // form below exiled (a land Creative Technique skipped over, the first revealed card for Sibylline Soothsayer)
  { const L = a ? listOf(a.effects, []) : [], i = L.indexOf(e), pv = i > 0 ? L.slice(0, i).reverse().find(x => x.op !== 'branch') : null;
    const m = /^exile that card(?: with (?:a|an|one|two|three|four|five|six|\d+) [a-z]+ counters? on it)?( and put the rest on the bottom of your library in a random order)?$/.exec(w);
    if (m && pv && pv.op === 'reveal' && /\buntil you reveal\b/.test(lc(pv.text)) && !/\buntil you reveal (?:two|three|four|five|x|\d+) /.test(lc(pv.text))) return set('reveal_hit', { restBottom: !!m[1] }); }
  // T326 (Durnan of the Yawning Portal, Djeru and Hazoret, The Key to the Vault, Keldon Flamesage): "look at the top four cards of
  // your library. You may exile a creature card from among them": one of the cards the look before it saw (effects.js
  // ctx.revealed) that fits the target's filter, chosen (none with "may" / "up to"); the rest stay for the next clause. "with
  // mana value X or less" is the look's own X (rd.xLook: Keldon's "the top X cards …, where X is this creature's power").
  // Before, the 'library' form below exiled the top card of the library whatever it was. Any other "… from among them" left
  // to that form is unread (the lock counts the card words:exile)
  { const L = a ? listOf(a.effects, []) : [], i = L.indexOf(e), pv = i > 0 ? L.slice(0, i).reverse().find(x => x.op !== 'branch') : null;
    // (T326, Duelist's Flame: "… from among them and put the rest on the bottom of your library in a random order": the rest is the
    // tuck after it, read/tuck.js)
    const wA = L.some(x => x && x.op === 'tuck' && L.indexOf(x) > i) ? w.replace(/ and put the rest on the bottom of your library in a random order$/, '') : w;
    const m = /^(you may )?exile (a|an|one|up to one|up to two|two) ([a-z ]+?) cards?(?: with mana value x or less)? from among them$/.exec(wA);
    const ot = lc((e.target && e.target.object && e.target.object.text) || '').trim();
    const xLook = /\bwith mana value x or less\b/.test(w);
    const pvTop = pv && (pv.op === 'look_at' || pv.op === 'reveal') && /\b(?:the top (?:\w+ )?cards?|(?:\w+ |that many )?cards? from the top) of your library\b/.test(lc(pv.text || ((pv.rd || (!pv.text && (pv.op === 'look_at' || pv.op === 'reveal') ? require('./reveal').read(pv, a, def) : null) || {}).words) || ''));   // (T326: a granted ability's look has no words of its own: its reading's)
    // (the target's own words, when the filter reads them whole once "a …" and "… from among them" are off: rd.ffText)
    const ffText = ot.replace(/^(?:a|an|one|up to one) /, '').replace(/ from among them$/, '').trim();
    const ffOk = !ot || (xLook && /^with mana value x or less$/.test(ot)) || (!xLook && !require('./filter').qualifierUnread(Object.assign({}, e.target.object, { text: ffText, zone: null })));
    // e2 (Clone Shell): "look at the top four cards of your library, exile one face down, then put the rest on the bottom": one of
    // the cards looked at (any), face down (the imprint's: marks)
    // t326 (Dimir Machinations): "Look at the top three cards of target player's library. Exile any number of those cards, then put the
    // rest back in any order": any of the cards looked at, in that player's library (anyLib), none to all of them
    if (pv && pv.op === 'look_at' && /^look at the top (?:\w+ )?cards? of target player'?s library\.?$/.test(lc(pv.text || '').trim()) && /^exile any number of those cards, then put the rest back in any order$/.test(w)) return set('among', { n: 99, pickMay: true, whose: 'you', ffText: null, anyLib: true });
    if (pvTop && /^exile one(?: of them)? face down$/.test(w)) return set('among', { n: 1, pickMay: false, whose: 'you', ffText: null, faceDown: true });
    if (m && pvTop && e.target && e.target.object && ffOk && (!xLook || (pv.n && pv.n.kind !== 'fixed'))) {
      const n = /two/.test(m[2]) ? 2 : 1;
      const out = set('among', { n, pickMay: !!m[1] || /up to/.test(m[2]), whose: 'you', ffText: xLook ? ot : ffText || null });   // (rd.may stays the may-gate's own record)
      if (xLook) Object.defineProperty(out, 'xLook', { value: pv.n, enumerable: false, configurable: true });
      return out;
    }
    // T326 (Allure of the Unknown): "Reveal the top six cards of your library. An opponent exiles a nonland card from among them, then
    // you put the rest into your hand. That opponent may cast the exiled card without paying its mana cost.": the opponent's pick
    // (effects.js 'allure'; read/play_from_zone.js 'allure_cast' is the cast)
    if (/^an opponent exiles a nonland card from among them$/.test(w) && pvTop && ALLURE.test(at)) return set('allure', { dropText: true });
    // c5c34c (Portent of Calamity): "For each card type, you may exile a card of that type from among them.": as many of the
    // revealed cards as have card types apart (one type each; effects.js exile 'per_type', ctx.exiledWayN for the "four or more")
    if (/^for each card type, you may exile a card of that type from among them$/.test(w) && pvTop && PORTENT.test(at)) return set('per_type', { dropText: true });
    if (/\bfrom among them$/.test(w) && !/^exile the top\b/.test(w)) { rd.unread = 'exile from among the cards looked at: ' + w; return set('unread'); } }
  // the top of a library
  if (from === 'library' || /\b(?:the )?top (?:\w+ )?(?:cards?|half) of (?:your|their|his or her|its owner's|that player's|target player's|target opponent's|each player's|each opponent's|an opponent's) library\b|\bcards from the top of (?:your|their|each player's) library\b/.test(w)) {
    let whose = who === 'each_player' || /\beach player'?s library\b|^each player exiles\b/.test(w) ? 'each_player'
      : who === 'each_opponent' || /\beach opponent'?s library\b|^each opponent exiles\b/.test(w) ? 'each_opponent'
      : who === 'target_player' || who === 'target_opponent' || /\btarget (?:player|opponent)'?s library\b|^target (?:player|opponent) exiles\b/.test(w) ? 'target'
      : /\b(?:that player|defending player|an opponent)'?s? library\b|^(?:that player|defending player) exiles\b|\btheir library\b/.test(w) || (/exile one of them/.test(w) && /target opponent'?s library/.test(at)) ? 'that'
      : 'you';
    if (whose === 'that' && /\btarget (?:opponent|player)'?s library\b/.test(at)) whose = 'target';
    // mix25 (Mohiam, Imperial Truthsayer): "exile the top card of two target players' libraries": each of them (effects.js exilePlayers 'target_players')
    { const tp = /^exile the top card of (two|three) target players'? libraries$/.exec(w); if (tp) { whose = 'target_players'; rd.count = { n: tp[1] === 'two' ? 2 : 3 }; } }
    // b81 (Petty Larceny): "… exile those cards face down. You may play those cards for as long as they remain exiled, and mana of any
    // type can be spent to cast them": the cards exiled are playable by this player (effects.js exileBy: grant, rd.playThem)
    { const pm = /\. you may play those cards for as long as they remain exiled(, and mana of any type can be spent to cast them)?$/.exec(w);
      if (pm && /^exile those cards\b/.test(w)) rd.playThem = { dur: 'exiled', anyMana: !!pm[1], verb: 'play' }; }
    // T326 (Breeches, Brazen Plunderer): "Whenever one or more Pirates you control deal damage to your opponents, exile the top card of
    // each of those opponents' libraries": only the opponents that damage was dealt to (effects.js exilePlayers 'damaged')
    if (/\beach of those opponents'? libraries\b/.test(w) && /\bdeals? (?:combat )?damage to (?:your opponents|one or more (?:of your )?opponents)\b/.test(at)) whose = 'damaged';
    // trip3 (The Ruinous Powers): "choose an opponent at random. Exile the top card of that player's library": that opponent chosen at
    // random as it resolves, no target (effects.js exile 'library' whose 'random_opp': randomPick, the game's rng)
    if ((whose === 'that' || whose === 'target') && /^(?:[^.]*, )?choose an opponent at random\. exile the top card of that player'?s library$/.test(w)) whose = 'random_opp';
    // (t, mix922 g21: Gonti, Night Minister's "its controller looks at the top card of that opponent's library and exiles it face down"
    // exiled the top of its own library): "it" after a look at another player's library is that card, from that player's library
    if (whose === 'you' && /^(?:and |then )?(?:you )?exiles? it\b/.test(w) && a) { const L = listOf(a.effects, []), i = L.indexOf(e), pv = i > 0 ? L[i - 1] : null;
      if (pv && pv.op === 'look_at' && /\bthe top (?:\w+ )?cards? of (?:that (?:player|opponent)|target (?:player|opponent)|defending player|an opponent)'?s library\b/.test(lc(pv.text || ''))) whose = /\btarget (?:player|opponent)'?s library\b/.test(lc(pv.text || '')) ? 'target' : 'that'; }
    const look = /exile one of them/.test(w) ? (num((/\bthe top (\w+) cards\b/.exec(at) || [])[1]) || 4) : null;
    // (T2: "Exile all cards from target player's library", Jace, the Mind Sculptor's -12: every card, not one)
    const all = /^(?:then )?(?:you may )?exile all (?:the )?cards from (?:your|their|target (?:player|opponent)'?s|that player'?s|each (?:player|opponent)'?s) library$/.test(w) || /^that player exiles all cards from their library$/.test(w) || undefined;   // (T326, Thought Lash)
    // T6: "… until that player has exiled cards with total mana value 20 or greater" (Tasha's Hideous Laughter): `untilMv`, per player
    // (T23: "until you exile cards with total mana value 4 or greater", Improvisation Capstone: the same, the data files it as the condition)
    // (T56: "until they have exiled cards with total mana value 5 or greater this way", Dream Harvest: the same, said of each opponent)
    const um = /\buntil (?:that player has exiled|they have exiled|you exile) cards with total mana value (\d+) or greater\b/.exec(w + ' ' + lc(e.n && e.n.formula));
    if (um && e.condition && /^until (?:that player has exiled|they have exiled|you exile) cards with total mana value \d+ or greater(?: this way)?$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
    // T211: "each opponent who has three or more poison counters exiles the top card of their library" (Ixhel, corrupted): only
    // those opponents (rd.poisonMin); the data files the player qualifier as the effect's condition, which this reading owns
    const pm = whose === 'each_opponent' && /^each opponent who has (\w+) or more poison counters exiles\b/.exec(w);
    if (pm && num(pm[1]) != null) { rd.poisonMin = num(pm[1]); if (e.condition && /^each opponent who has \w+ or more poison counters$/i.test(String(e.condition.text || '').trim())) rd.condRead = true; }
    // T20: "exile the bottom card of each opponent's library" (Arvinox): from the bottom (rd.bottom)
    const bottom = /\bthe bottom card of\b|\bcards? from the bottom of\b/.test(w) || undefined;   // (T93: "exile that many cards from the bottom of your library", The Temporal Anchor)
    // T53: "… until they exile an instant or sorcery card" (Chaos Wand, Dazzling Sphinx, The Borg Queen, Venture Forth): exile
    // until a card of one of those types (`untilType`: { any: [types], legendary, nonland }); before, the data's amount (1) was
    // used and one card was exiled whatever it was
    // T56: "…until they exile an instant or sorcery card, then shuffles the rest into their library" (Wand of Wonder): only the
    // card it stopped on stays in exile, the rest go back and that library is shuffled (`shuffleRest`)
    const shuffleRest = /, then shuffles the rest into their library$/.test(w) || undefined;
    const untilType = untilTypeOf(shuffleRest ? w.replace(/, then shuffles the rest into their library$/, '') : w);
    // (held back, T56: reading it changes Wand of Wonder, whose "up to X" from its d20 table is not read either (play_from_zone
    // max 99), and the card lock refuses the change on edhrec-mrhouse-dice; it keeps its old reading until that X is read)
    if (shuffleRest && HOLD_SHUFFLE_REST) return set('library', { all, bottom, whose, untilNonland: false, look, pick: look ? 1 : null, heldBack: 'shuffle_rest' });
    if (shuffleRest && !untilType) { rd.unread = 'until: ' + w; return set('unread'); }
    if (shuffleRest) return set('library', { all, bottom, whose, untilNonland: false, untilType, shuffleRest, look: null, pick: null });
    // T56: the condition the data filed is the until clause itself (Codie): read here, not a gate
    if (untilType && e.condition && /^until\b/i.test(String(e.condition.text || '').trim()) && w.endsWith(lc(e.condition.text).trim().replace(/\.$/, ''))) rd.condRead = true;
    if (untilType) return set('library', { all, bottom, whose, untilNonland: false, untilType, look, pick: look ? 1 : null });
    // T326: "When this creature is put into your graveyard from the battlefield, exile it and the top six cards of your library in a
    // face-down pile" (Triumph of Saint Katherine): the card too (effects.js rd.withSelf)
    if (/^exile it and the top (?:\w+) cards of your library\b/.test(w) && a && a.trigger && /^(?:dies|to_graveyard|put_into_graveyard)$/.test(String(a.trigger.event || ''))) rd.withSelf = true;
    // T326 (Dance with Calamity): "Shuffle your library. As many times as you choose, you may exile the top card of your library.
    // If the total mana value of the cards exiled this way is N or less, …": one at a time, as many as chosen (pushLuck: the cap the
    // next branch names, what the AI stops short of; effects.js exile 'library')
    { const pl = /^shuffle your library\. as many times as you choose, you may exile the top card of your library$/.test(w) && whose === 'you';
      const nb = pl && a && Array.isArray(a.effects) ? a.effects[a.effects.indexOf(e) + 1] : null;
      const cm = nb && nb.condition && /^if the total mana value of the cards exiled this way is (\d+) or less$/i.exec(String(nb.condition.text || '').trim());
      if (pl) return set('library', { all: undefined, bottom: undefined, whose, untilNonland: false, look: null, pick: null, pushLuck: { cap: cm ? +cm[1] : null } }); }
    // e2 (Vault 112): "shuffle your library, then exile that many cards from the top": the shuffle first (effects.js rd.shuffleFirst)
    if (/^shuffle your library, then exile\b/.test(w) && whose === 'you') rd.shuffleFirst = true;
    const out = set('library', Object.assign({ all, bottom, whose, untilNonland: /\buntil (?:you|they) exile a nonland card\b/.test(w) || /until they exile a nonland card/i.test(String((e.n && e.n.formula) || '')), look, pick: look ? 1 : null }, um ? { untilMv: +um[1] } : {}));
    // T56 (silent-fault detector): words that exile or reveal "until <something>" with no until reading, or "the top X cards" with
    // no amount, would exile ONE card whatever it is and say nothing: a gap instead (the lock counts the card words:exile)
    // T56: "Exile the top six cards of your library, then reveal cards … until …" (Demonic Consultation): this exile is the six
    // (the data's amount), the reveal-until is the reveal effect after it (read/reveal.js): not this exile's gap
    { const tm = /^exile the top (\w+) cards of your library, then reveal cards from the top of your library until\b/.exec(w);
      if (tm && e.n && e.n.kind === 'fixed' && e.n.value === num(tm[1]) && a && (a.effects || []).some(x => x && x !== e && x.op === 'reveal')) return out; }
    const gap = untilUnread(w, rd, e);
    if (gap) { rd.unread = gap; return set('unread'); }
    // T211 (Nicol Bolas, God-Pharaoh): the data also files "until they exile a nonland card" as the condition: rd.untilNonland is it
    if (rd.untilNonland && e.condition && /^until (?:you|they) exile a nonland card$/i.test(String(e.condition.text || '').trim())) rd.condRead = true;
    return out;
  }

  // a hand
  if (from === 'hand') {
    const imprint = /^imprint\b/.test(at);
    // T326 (Isildur's Fateful Strike): "If its controller has more than four cards in hand, they exile cards from their hand
    // equal to the difference": the player who controlled what the step before acted on, down to that many cards (effects.js)
    { const dm = /^if its controller has more than (\w+) cards? in (?:their )?hand, (?:they|that player) exiles? cards from their hand equal to the difference$/.exec(w);
      if (dm && num(dm[1]) != null) return set('hand', { dropText: true, whose: 'about', chooser: 'owner', downTo: num(dm[1]), n: 1 }); }
    const theirsAt = /\btarget (?:opponent|player)\b/.test(at) && /\b(?:from it|their hand|that player's hand|target opponent's hand|target player's hand)\b/.test(w + ' ' + at);
    const whose = who === 'each_player' && /^each player exiles? (?:a|one|two|three) cards? from their hand$/.test(w) ? 'each_player'   // c5 (Mind Swords): each player, from their own hand, their choice (effects.js exilePlayers)
      : who === 'you' && /^(?:if [^,]+, )?exile (?:a|one) cards? from your hand$/.test(w) ? 'you'   // t326 (Specter's Shriek): "exile a card from your hand" after the target opponent's
      : who === 'target_opponent' || who === 'target_player' || theirsAt ? 'target'
      : who === 'each_opponent' ? 'each_opponent' : /\bthat player'?s hand\b|\bfrom it\b|^(?:then )?that player exiles?\b[^.]*\btheir hand\b/.test(w) ? 'that' : 'you';   // (e2 Ashiok, Nightmare Muse: "then that player …")
    // T82: another player named as the one who exiles from "their hand" ("that source's controller exiles a card from their
    // hand", Rona, Tolarian Obliterator) is not this player's hand: not read, never your own; "at random" is not read either
    // T326 (Wheel of Potential): "Each player may exile their hand and draw a number of cards equal to the amount of {E} paid this
    // way.": each player in turn order decides (effects.js 'wheel_e': the energy is paid first, ctx.energyPaid); the data's draw is this
    // one's (rdBy)
    if (/^each player may exile their hand and draw a number of cards equal to the amount of \{e\} paid this way$/.test(w) && /\bthen you may pay any amount of \{e\}\./.test(at)) {
      const by = y => Object.defineProperty(y, 'rdBy', { value: 'exile', configurable: true, writable: true, enumerable: false });
      const fl = ys => { for (const y of ys || []) if (y) { if (y.op === 'draw') by(y); fl(y.sub); } }; fl(a && a.effects);
      // "If seven or more {E} was paid this way, you may play cards you own exiled this way until the end of your next turn.": the
      // branch is this one's too (the handler gives the permission with the energy it took: rd.permit)
      const br = ((a && a.effects) || []).find(y => y && y.op === 'branch' && /^if (\w+) or more \{e\} (?:was|were) paid this way\.?$/i.test(String((y.condition && y.condition.text) || '').trim()) && (y.sub || []).length === 1 && y.sub[0].op === 'play_from_zone');
      if (br) { by(br); by(br.sub[0]); }
      const r = set('wheel_e', { dropText: true, permitAt: br ? num(/^if (\w+)/i.exec(br.condition.text.trim())[1].toLowerCase()) : null });
      if (br && r) Object.defineProperty(r, 'permitBr', { value: br, configurable: true, writable: true, enumerable: false });
      return r;
      }
    // T326 (Suppress): "Target player exiles all cards from their hand face down." with only "face down" as the data's words and the
    // object's all: every card of that hand, face down (rd.all, T6's)
    if (w === 'face down' && f.all && whose === 'target' && /^target player exiles all cards from their hand face down\./.test(at)) return set('hand', { dropText: true, whose, chooser: 'owner', all: true, faceDown: true, n: 1 });
    // T326 (Magus of the Jar): "Each player exiles all cards from their hand face down and draws seven cards. At the beginning of the
    // next end step, each player discards their hand and returns to their hand each card they exiled this way.": the whole ability
    // (effects.js 'jar'); the data's draw, discard and return are this one's (rdBy)
    if (/^each player exiles all cards from their hand face down$/.test(w) && /\beach player exiles all cards from their hand face down and draws seven cards\. at the beginning of the next end step, each player discards their hand and returns to their hand each card they exiled this way\.?$/.test(at)) {
      const L = ((a && a.effects) || []).filter(y => y && y !== e), dr = L.find(y => y.op === 'draw'), dc = L.find(y => y.op === 'discard'), rt = L.find(y => y.op === 'return_from_gy' || (y.op === 'play_from_zone' && y.zone_from === 'exile' && y.zone_to === 'hand'));   // (e2 Memory Jar: the return filed as a play_from_zone)
      if (dr && dc && rt && L.length === 3) { for (const y of L) Object.defineProperty(y, 'rdBy', { value: 'exile', configurable: true, writable: true, enumerable: false });
        return set('jar', { dropText: true, faceDown: true, n: 7 }); } }
    // T326 (Rona, Tolarian Obliterator: "Whenever a source deals damage to Rona, that source's controller exiles a card from their hand
    // at random."): on a damage trigger, the player who controls the source that dealt it (effects.js exilePlayers 'source_ctl': the
    // event's damage records)
    if (/^that source'?s controller exiles a card from their hand at random$/.test(w) && a && a.kind === 'triggered' && a.trigger && a.trigger.event === 'dealt_damage') return set('hand', { dropText: true, whose: 'source_ctl', chooser: 'owner', n: 1, random: true });
    if (whose === 'you' && /^(?!you\b)[a-z' ]+? exiles?\b[^.]*\btheir hand\b/.test(w)) { rd.form = 'unread'; rd.unread = 'who exiles from their hand: ' + w; return rd; }
    // e2 (Crabomination): "target opponent exiles …, and a card at random from their hand": one card of that hand at random (effects.js exile 'hand' rd.random)
    if (whose !== 'you' && /^(?:(?:target opponent|that player|each opponent) exiles? )?(?:and )?a card at random from their hand$/.test(w)) return set('hand', { dropText: true, whose, chooser: 'owner', n: 1, random: true });
    if (/\bat random\b/.test(w)) { rd.form = 'unread'; rd.unread = 'exile from a hand at random: ' + w; return rd; }
    // T326 (Taster of Wares): "target opponent reveals X cards from their hand … You choose one of those cards. That player exiles
    // it.": that player reveals (they pick which when they have more), you choose one of the revealed (effects.js rd.revealN,
    // as the discard's Blackmail wording); the reveal before it is this one's (read/reveal.js by 'exile')
    { const rv = /^you choose one of those cards\. that player exiles it$/.test(w) && whose !== 'you' && /\breveals (a|one|two|three|four|x|a number of) cards? from their hand\b/.exec(at);
      if (rv) return set('hand', { dropText: true, whose, chooser: 'you', n: 1, revealN: rv[1] === 'x' || rv[1] === 'a number of' ? null : num(rv[1]) }); }
    // c5 (Vizkopa Confessor): "pay any amount of life. Target opponent reveals that many cards from their hand. You choose one of them
    // and exile it.": that player reveals that many (their pick), you choose among those (as Taster of Wares; the amount is the reveal's
    // "that many", the life paid: effects.js rd.revealN null)
    if (/^you choose one of them and exile it$/.test(w) && whose !== 'you' && /\bpay any amount of life\. target opponent reveals that many cards from their hand\. you choose one of them and exile it\b/.test(at)) return set('hand', { dropText: true, whose, chooser: 'you', n: 1, revealN: null });
    const chooser = whose === 'you' ? 'owner' : /\byou choose\b|^you may exile a\b|^(?:if you do, )?choose an? [a-z ,]+ card from it and exile that card$|^for each opponent, exile an? [a-z ]+ card they revealed this way\b/.test(w) || /\byou choose\b|\blook at target opponent's hand\b/.test(at) ? 'you' : 'owner';
    const nm = /\bexiles? (\w+) cards?\b/.exec(w);
    const until = rd.until || (/\buntil (?:this|~)(?!\w)[a-z ]*? leaves the battlefield\b/.test(at) && /\bexile\b[^.]*\buntil\b/.test(at) ? 'leaves' : null);
    return set('hand', { dropText: /^(?:(?:a|an|one|two|three|that) )?(?:nonland |nonartifact, nonland |instant or sorcery |creature )?cards? (?:you choose|of their choice|from it)?$|^(?:a|an) nonland card$/.test(lc(f.text)) || !f.text || /^that player exiles (?:a|one) card from their hand\.?$/.test(lc(f.text)), whose, chooser, imprint, n: rd.n || (nm ? num(nm[1]) : null) || 1, anyNumber: /\bany number of cards\b/.test(w), all: /\bexile all (?:the )?cards from\b/.test(w), until, nonland: /\bnonland\b/.test(w + ' ' + lc(f.text)) });
  }

  // a graveyard (not a target card)
  if (from === 'graveyard') {
    // T71: "exile any number of target players' graveyards" (Thraben Charm, Stonespeaker Crystal, The Death of Gwen Stacy):
    // several players chosen as it goes on the stack (effects.js announceTargetPlayers), each whole graveyard; it was one
    // target player's (or, with the data's 'any', your own)
    const tpm = /\b(any number of|(?:each of )?up to (two|three|four|\d+)|two|three) target (players|opponents)'? graveyards\b/.exec(w);
    if (tpm) { const k = tpm[2] || (/^(two|three)$/.test(tpm[1]) ? tpm[1] : null); return set('graveyard', { whose: 'target_players', whole: true, count: { n: tpm[1] === 'any number of' ? null : ({ two: 2, three: 3, four: 4 })[k] || +k, upTo: !!tpm[2], any: tpm[1] === 'any number of', opps: tpm[3] === 'opponents', other: null } }); }
    const whose = who === 'each_player' || /\beach player\b|\ball graveyards\b/.test(w) ? 'each_player'
      : who === 'each_opponent' || /\beach opponent'?s graveyard\b/.test(w) ? 'each_opponent'
      : who === 'target_player' || who === 'target_opponent' || /\btarget (?:player|opponent)'?s graveyard\b/.test(w) ? 'target'
      : /\bthat player'?s graveyard\b/.test(w) ? 'that'
      // c5c34c (Soundwave, Sonic Spy): "whenever … deal combat damage to a player, exile target … from their graveyard": the damaged player's
      : /\bfrom their graveyard\b/.test(w) && /^whenever [^,]*\bdeals? combat damage to a player\b/.test(at) ? 'that'
      : /\bdefending player'?s graveyard\b/.test(w) ? 'defending'          // T326 (Blue Mage's Cane): filter.js defendingGame (effects.js exilePlayers0)
      : f.controller === 'opp' || /\ban opponent'?s graveyard\b/.test(w) ? 'opp'
      : /\bfrom a graveyard\b/.test(w) ? 'any' : 'you';                       // "a card from a graveyard": any player's, yours too
    // T240: "you may exile a creature card from among the cards milled this way" (Shadow Kin, after "each player mills three
    // cards"): one of the cards the mill before it put into any player's graveyard (ctx.milled), still there
    // (T308: "exile up to two creature cards put into graveyards this way", Stitcher Geralf: the same cards)
    if (/\bfrom among (?:the )?cards milled this way$|\bcards? put into graveyards this way$/.test(w)) return set('graveyard', { whose: 'milled', whole: false });
    // a204 g33 (Goramou the Coral-Taken: "Whenever you discard one or more land cards, you may exile one of them from your graveyard"):
    // one of the cards that discard put there (evt.dBatch), not any land card in the graveyard (it took a milled Stomping Ground)
    if (/^(?:you may )?exile one of them from your graveyard$/.test(w) && a && a.trigger && a.trigger.event === 'discard') return set('graveyard', { whose: 'discarded', whole: false });
    // T202: "choose a player at random. That player exiles an instant or sorcery card from their graveyard." (Wildfire Devils): a
    // player (you included) chosen at random as it resolves (effects.js exilePlayers0 'random_player'), who chooses the card
    { const rm = /^choose a player at random\. that player exiles (?:a|an|one) ([^.]*?)\bfrom their graveyard$/.exec(w);
      // (house playtest A37: the kind of card the words name, "an instant or sorcery card": the data has no object and any card was exiled)
      if (rm) { const km = /^((?:instant|sorcery|creature|artifact|enchantment|land|planeswalker)(?: or (?:instant|sorcery|creature|artifact|enchantment|land|planeswalker))*) card $/.exec(rm[1]);
        if (!km && rm[1].trim() !== 'card') return { form: 'unread', unread: 'exile from a random player\'s graveyard: ' + rm[1].trim() };
        return set('graveyard', Object.assign({ whose: 'random_player', whole: false, chooser: 'owner' }, km ? { kinds: km[1].split(' or ') } : {})); } }
    // P35f (detector): "up to one card of each card type" (Grime Gorger): the per-type choice is not read: a gap, not one card
    if (/\bcards? of each (?:card )?type\b/.test(w)) { rd.unread = w; return set('unread'); }
    const whole = !!f.all || /^exile (?:target player'?s|target opponent'?s|that player'?s|their|each opponent'?s|all|your) graveyards?$/.test(w) || /^each player exiles all\b/.test(w) || /^exile all\b/.test(w);
    // RF3 (who chooses, 109.4): "Target player exiles a card from their graveyard" (Relic of Progenitus, Scrabbling Claws,
    // Graveyard Shovel): that player is the one who exiles, so that player chooses the card (it is not targeted)
    const chooser = !whole && /^(?:then )?(?:target player|target opponent|that player) exiles (?:a|an|one|two|three|x|up to (?:one|two|three|x)) [^.]*?\bfrom (?:their|his or her) graveyard\b/.test(w) ? 'owner' : undefined;
    // T26: "exile a card at random from your graveyard" (Arcane Bombardment, Kefka, Tersa): chosen at random, by nobody
    const random = !whole && (/\bexile (?:an? |one |two |three )?[^.]*?\bat random from\b[^.]*\bgraveyards?\b/.test(w) || /\bexile (?:an? |one |two |three )?(?:[a-z]+ )?cards? from your graveyard at random$/.test(w)) || undefined;   // (T217: "… from your graveyard at random", Advanced Reconstruction)
    // T70: "exile a nonland card at random from your graveyard" (Wondrous Crucible): the filter's words keep "at random"; the
    // qualifier is the rest ("nonland card"), read here (rd.qual: the handler matches with these words, rd.ownQual)
    if (random && /\bat random$/.test(lc(f.text))) {
      const qt = lc(f.text).replace(/\s*\bat random$/, '').trim(), q = qt ? require('./filter').qualifierUnread(Object.assign({}, f, { text: qt })) : null;
      if (q) { rd.unread = 'qualifier: ' + q; return set('unread'); }
      rd.qual = qt || null; rd.ownQual = true;
    }
    // T326: "target instant or sorcery card from defending player's graveyard" (Blue Mage's Cane): the filter's words end with
    // the graveyard this reading names (whose); the qualifier is the rest (rd.qual, as "at random" above)
    // (T326 Hama, the Bloodbender: "up to one noncreature, nonland card from that player's graveyard", whose 'that', the same)
    if (!rd.ownQual && ((whose === 'defending' && /\s*\bfrom defending player'?s graveyard$/.test(lc(f.text))) || (whose === 'that' && /\s*\bfrom (?:that player'?s|their) graveyard$/.test(lc(f.text))))) {
      const qt = lc(f.text).replace(/\s*\bfrom (?:(?:defending|that) player'?s|their) graveyard$/, '').replace(/^(?:an? |one )?(?:card|cards)$/, '').trim(), q = qt ? require('./filter').qualifierUnread(Object.assign({}, f, { text: qt })) : null;
      if (q) { rd.unread = 'qualifier: ' + q; return set('unread'); }
      rd.qual = qt || null; rd.ownQual = true;
    }
    // e2 (Web of Inertia): "that player may exile a card from their graveyard" with the whole sentence as the filter's words: any
    // card, that player's choice and that player's yes or no (rd.mayThat; effects.js asks them; declined, nothing is exiled and
    // "if the player doesn't" goes on)
    if (rd.mayThat && !rd.ownQual && !whole && /^(?:that player|they) may exile (?:a|an|one) card from their graveyard$/.test(lc(f.text)) && /^(?:that player|they) may exile (?:a|an|one) card from their graveyard$/.test(w)) {
      rd.qual = null; rd.ownQual = true; return set('graveyard', { whose, whole, chooser: 'owner' }); }
    return set('graveyard', Object.assign(chooser ? { whose, whole, chooser } : { whose, whole }, random ? { random } : {}));
  }

  // several zones at once ("search … graveyard, hand, and library", "from their graveyard or hand", "a permanent or a card from
  // your hand"): not one zone's exile
  // trip3 (Nicol Bolas, Dragon-God): "Each opponent exiles a card from their hand or a permanent they control.": each opponent's own pick
  // of either (effects.js exile 'hand_or_perm')
  if (/^each opponent exiles a card from their hand or a permanent they control$/.test(w)) return set('hand_or_perm', { whose: 'each_opponent', ownQual: true });
  if (/\b(?:graveyard|hand|library),? (?:hand,? )?(?:and|or) (?:library|hand|graveyard)\b|\bor a (?:card|permanent)\b[^.]*\b(?:hand|graveyard|control)\b|\bfrom (?:the battlefield|exile) and\b|\band (?:all )?(?:cards from )?(?:all )?graveyards\b/.test(w)) { rd.unread = w; return set('unread'); }
  if (/^(?:you may )?exile (?:all |each |target |up to \w+ target |\w+ )?[^.]*\bcards?\b[^.]*\bfrom\b[^.]*\b(?:graveyards?|hand|library)\b/.test(w)) { rd.unread = w; return set('unread'); }
  // T326: "Target opponent exiles a creature or planeswalker they control with the greatest mana value among creatures and
  // planeswalkers they control" (End of the Hunt): an edict among their creatures and planeswalkers of greatest mana value
  // (u mix414-416 census, Blot Out: the data files "Target opponent" as the target's who and keeps only "exiles a creature or
  // planeswalker they control …" as the effect's words, read as a target permanent picked by the caster): the subject the who names
  const SUBJ = { target_opponent: 'target opponent', target_player: 'target player', each_opponent: 'each opponent', each_player: 'each player' };
  const we = /^exiles /.test(w) && SUBJ[who] ? SUBJ[who] + ' ' + w : w;
  { const m = /^(target opponent|target player|each opponent|each player) exiles a creature or planeswalker they control with the greatest mana value among creatures and planeswalkers they control$/.exec(we);
    if (m && (f.types || []).slice().sort().join() === 'creature,planeswalker') return set('edict', { whose: /^each opponent/.test(m[1]) ? 'each_opponent' : /^each player/.test(m[1]) ? 'each_player' : 'target', n: 1, greatest: 'mv', ownQual: true }); }
  // "Target opponent exiles a creature they control" / "each opponent exiles …": that player chooses which (an edict)
  { const m = /^(target opponent|target player|each opponent|each player|that player|defending player) exiles (a|an|one|two|three) ([a-z ,]+?)(?: they control| of their choice)+$/.exec(we);
    if (m) return set('edict', { whose: /^each opponent/.test(m[1]) ? 'each_opponent' : /^each player/.test(m[1]) ? 'each_player' : /^target/.test(m[1]) ? 'target' : 'that', n: num(m[2]) || 1 }); }
  // T6: "Each opponent exiles a creature with the greatest power among creatures that player controls" (Olórin's Searing Light):
  // the same edict, each opponent choosing among their own creatures of greatest power (filed before as one target permanent)
  // (the data keeps only the qualifier as the effect's text, the sentence on the card)
  if (who === 'each_opponent' && (f.types || []).join() === 'creature' && /^(?:each opponent exiles a creature )?with the greatest power among creatures that player controls$/.test(w)
    && /\beach opponent exiles a creature with the greatest power among creatures that player controls\b/.test(lc(def && def.text))) return set('edict', { whose: 'each_opponent', n: 1, greatest: 'power' });
  // T38: "Exile all attacking creatures target player controls" (Settle the Wreckage): only the chosen player's (runList
  // ctx.tpNow, read/destroy.js tpWhose); the filter's other words ("attacking creatures") stay the filter's (keepText)
  if (f.all && (who === 'target_player' || who === 'target_opponent')) {
    const m = /^(.*?)\s*\btarget (?:player|opponent) controls$/.exec(lc(f.text));
    if (m) { rd.tpWhose = true; rd.keepText = m[1] || null;
      const q = rd.keepText ? require('./filter').qualifierUnread(Object.assign({}, f, { text: rd.keepText })) : null;
      if (q) { rd.unread = 'qualifier: ' + q; return set('unread'); }
      rd.ownQual = true; } }
  // T309: "Exile target creature and all other creatures its controller controls with the same name as that creature"
  // (Declaration in Stone) / "… and all other creatures with the same name as that creature" (Sever the Bloodline): the
  // target, then every other permanent of that kind with its name as it last existed (608.2h), that controller's or anyone's
  // (effects.js exile rd.sameName 'ctl' | 'all'). Any other "and all other …" tail is not read (it used to be dropped).
  { const m = /^exile target ([a-z]+) and all other ([a-z]+?)s? (its controller controls )?with the same name as that ([a-z]+)$/.exec(w);
    if (m && m[1] === m[2] && m[1] === m[4] && !f.all) return set('permanent', { blinkWords: false, anaphor: null, targets: true, theirs: false, thatPlayer: false, xTargets: false, sameName: m[3] ? 'ctl' : 'all', sameKind: m[1] });
    // T326: "you may exile target nonland permanent not named Detention Sphere and all other permanents with the same name as
    // that permanent" (Detention Sphere): optional, the target's own words ("nonland", "not named <this card>") its filter's
    const d = /^(you may )?exile target (nonland )?([a-z]+) not named ([a-z0-9' ,-]+?) and all other ([a-z]+?)s? with the same name as that ([a-z]+)$/.exec(w);
    if (d && d[3] === d[5] && d[3] === d[6] && !f.all && def && d[4] === lc(def.name)) return set('permanent', { blinkWords: false, anaphor: null, targets: true, theirs: false, thatPlayer: false, xTargets: false, sameName: 'all', sameKind: d[3], may: !!d[1] || undefined });
    // T326 (Banishment): "exile target nonland permanent an opponent controls and all other nonland permanents your opponents control
    // with the same name as that permanent until this enchantment leaves the battlefield": the same, the opponents' only, every one
    // back when it leaves (effects.js exile: the until path exiles the others too, so they are its exileUntil)
    if (/^exile target nonland permanent an opponent controls and all other nonland permanents your opponents control with the same name as that permanent until (?:this enchantment|~) leaves the battlefield$/.test(w) && rd.until === 'leaves' && !f.all) return set('permanent', { blinkWords: false, anaphor: null, targets: true, theirs: true, thatPlayer: false, xTargets: false, sameName: 'opps', sameKind: 'nonland' });
    // trip3 (Deputy of Detention): "exile target nonland permanent an opponent controls and all other nonland permanents that player
    // controls with the same name as that permanent until this creature leaves the battlefield", filed as two effects: the first
    // does it all (that player's only, every one back when it leaves); the tail is its
    { const DEP = /\bexile target nonland permanent an opponent controls and all other nonland permanents that player controls with the same name as that permanent until (?:this creature|~) leaves the battlefield\b/;
      if (w === 'exile target nonland permanent an opponent controls' && DEP.test(at) && !f.all) { rd.until = 'leaves'; return set('permanent', { blinkWords: false, anaphor: null, targets: true, theirs: true, thatPlayer: false, xTargets: false, sameName: 'that_ctl', sameKind: 'nonland' }); }
      if (/^and all other nonland permanents that player controls with the same name as that permanent until (?:this creature|~) leaves the battlefield$/.test(w) && DEP.test(at)) return set('by', { by: 'exile' }); }
    // house B5 (Legions to Ashes): "Exile target nonland permanent an opponent controls and all tokens that player controls with the
    // same name as that permanent", filed as two effects: the first does it all (that player's tokens of its name); the tail is its
    { const LTA = /\bexile target nonland permanent an opponent controls and all tokens that player controls with the same name as that permanent\b/;
      if (w === 'exile target nonland permanent an opponent controls' && LTA.test(at) && !f.all) return set('permanent', { blinkWords: false, anaphor: null, targets: true, theirs: true, thatPlayer: false, xTargets: false, sameName: 'ctl', sameKind: 'token' });
      if (/^and all tokens that player controls with the same name as that permanent$/.test(w) && LTA.test(at)) return set('by', { by: 'exile' }); }
    if (/^(?:you may )?exile target [^.]* and all other\b/.test(w)) { rd.unread = w; return set('unread'); } }
  // T323: "Exile enchanted creature and all Auras attached to it" (Flickerform): the host of this Aura and every Aura on it,
  // this one too (effects.js exile 'host_auras'); ctx.last = the host ("that card"), ctx.exiled = every card exiled this way
  if (/^exile (?:enchanted|equipped) (?:creature|permanent) and all auras attached to it$/.test(w)) return set('host_auras');
  // T326 day D (Mysterio, Master of Illusion: "When Mysterio enters, create … tokens … Exile those tokens when Mysterio leaves the
  // battlefield."): the tokens this permanent's own abilities made while it was on the battlefield (Game#createToken madeBySrc;
  // effects.js exile 'src_tokens'), only in a leaves-the-battlefield trigger of a card that makes tokens
  // (T326, Dance of Many: "create a token that's a copy of target nontoken creature" … "exile the token": one token, a copy)
  // T326 (Tetravus): "you may exile any number of tokens created with this creature": the tokens this source made in its stint on the
  // battlefield (effects.js exile 'src_tokens_any', o.madeBySrc), as many as its controller chooses (ctx.amount for "that many")
  if (/^you may exile any number of tokens created with (?:this creature|~)$/.test(w)) return set('src_tokens_any', { may: true });
  if (/^exile (?:those|the|that) tokens?(?: when .+ leaves the battlefield)?$/.test(w) && a && a.trigger && a.trigger.event === 'ltb' && def && (def.abilities || []).some(x => x && x.trigger && x.trigger.event === 'etb' && (x.effects || []).some(y => y && (y.op === 'create_token' || (y.op === 'copy_permanent' && /\bcreate an? token\b/i.test((y.text || '') + ' ' + (x.text || ''))))))) return set('src_tokens');
  // T326 (Zuko, Conflicted): "Exile Zuko, then return him to the battlefield under an opponent's control": this permanent, back on an
  // opponent's battlefield (effects.js exile 'self_to_opp'; its gain_control is this reading's, read/gain_control.js)
  { const nm = lc((def && def.name) || '').split(' // ')[0], sh = nm.split(',')[0], esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp("^exile (?:~|this (?:creature|permanent)" + (nm ? '|' + esc(nm) + '|' + esc(sh) : '') + "), then return (?:him|her|it|them) to the battlefield under an opponent'?s control$");
    if (re.test(w) && def && def.isPermanent !== false) return set('self_to_opp'); }
  // permanents on the battlefield
  const blinkWords = /\breturn (?:it|that card|those cards|them|the exiled cards?)\b[^.]*\bto the battlefield\b/.test(w);
  // e3 (Tawnos's Coffin): "Exile target creature and all Auras attached to it. Note the number and kind of counters that were on that
  // creature. When this artifact leaves the battlefield or becomes untapped, return that exiled card …": the creature (its target) with
  // its Auras, its counters noted (effects.js exilePermanents rd.coffin: src.coffinRec); the Aura sentence is that one's
  { const cof = /\bexile target creature and all auras attached to it\. note the number and kind of counters that were on that creature\. when this artifact leaves the battlefield or becomes untapped, return that exiled card to the battlefield under its owner'?s control tapped with the noted number and kind of counters on it\. if you do, return the other exiled cards to the battlefield under their owner'?s control attached to that permanent\b/.test(lc((def && def.text) || ''));
    if (cof && /^and all auras attached to it\. note the number and kind of counters that were on that creature$/.test(w)) { rd.by = 'exile'; return set('by'); }
    if (cof && !w && a && a.kind === 'activated' && e.target && e.target.object) rd.coffin = true; }
  // e3 (The Best of Both Worlds): "Exile the Borg assimilated with this Saga, then return it …": the permanent this source assimilated
  // (o.assimWith, effects.js gain_control rd.borg)
  if (/^exile the borg assimilated with (?:this saga|~), then return it to the battlefield under its owner'?s control$/.test(w)) return set('permanent', { blinkWords, anaphor: 'assimWith', targets: false, theirs: false, thatPlayer: false, xTargets: false });
  const anaphor = /^(?:you may )?exile (?:that creature|that land|that artifact|that enchantment|that permanent)\b/.test(w) ? 'that' : /^(?:you may )?exile (?:it|them)\b/.test(w) || /^then exile them again$/.test(w) ? 'it' : null;   // (e2: "then exile them again", Lae'zel's Acrobatics: what the return before it put back)
  if (f.types || f.or_self || f.all || f.sub || f.controller || f.text || who === 'any' || from === 'battlefield' || anaphor || /^(?:you may )?exile (?:target|another target|other target|up to|all|each|any number|two target|three target|x target)\b/.test(w))
    // e2 (Fortune, Velvet Repo Man): "exile it and up to one creature that saddled it this turn": this permanent and, at your
    // choice, one of the creatures that saddled it this turn (702.171b), the two exiled together (effects.js exilePermanents)
    // T326 (Lagrella, the Magpie): "exile any number of other target creatures …": as many as the chooser likes (effects.js nT; set only so)
    if (/^(?:you may )?exile any number of (?:other )?target\b/.test(w) && !e.target.n_targets) rd.anyNumber = true;
    return set('permanent', { blinkWords, anaphor, withSaddler: anaphor === 'it' && /^(?:you may )?exile it and up to one creature that saddled (?:it|this creature|~) this turn\b/.test(w) || undefined, targets: /\btarget\b/.test(at), theirs: f.controller === 'opp' || /\bopponent|you don'?t control\b/.test(lc(f.text)), thatPlayer: /\bthat player exiles\b/.test(w), xTargets: /\bx target\b/.test(w),
      // T326 (King Solomon's Frogs): "for each opponent, exile up to one target permanent that player controls …": one target
      // among each opponent's permanents, each its own choice (115.1; effects.js removeTargets)
      // (Bronzebeak Foragers: the data's target is each_opponent with only the kind as its text: the words say it)
      eachOpp: (/^for each opponent, up to one target [a-z ,-]+? that player controls$/.test(lc(f.text)) || (e.target && e.target.who === 'each_opponent' && /\bfor each opponent, (?:you may )?exile up to one target [a-z ,-]+? that player controls\b/.test(w))) && /\bfor each opponent, (?:you may )?exile up to one target\b/.test(w) && e.target && e.target.n_targets === 1
        // e2 (Unexplained Absence): "for each player, exile up to one target … that player controls": the same, yours being "up to
        // one" too (the AI takes none of its own)
        || (e.target && e.target.who === 'each_player' && e.target.up_to && e.target.n_targets === 1 && /^for each player, exile up to one target [a-z ,-]+? that player controls$/.test(w)) || undefined });
  rd.unread = w || '(no words)';
  return set('unread');
}

// The next effect of the same list returns the card at once ("exile …, then return it to the battlefield"): a blink.
function blinkAfter(e, list) {
  const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null;
  if (nx && nx.op === 'gain_control' && !nx.condition && /^(?:then )?return (?:it|that card|them|those cards) to the battlefield under your control\.?$/i.test(String(nx.text || '').trim())) return true;   // T41: read/gain_control.js 'blink'
  return !!(nx && nx.op === 'reanimate' && nx.zone_from === 'exile' && !nx.condition && !/\bat the beginning of\b/i.test(nx.text || ''));
}

function backLater(e, list) {
  const i = list.indexOf(e), nx = i >= 0 ? list[i + 1] : null;
  // (a4 mix192 g2: Hikari, Twilight Guardian's "you may exile Hikari. If you do, return it … at the beginning of the next end step" and
  // Glimmerpoint Stag's return, filed with the condition "If you do" / "at the beginning of the next end step": the same return later)
  // (t, mix871-911: Charming Prince's "Return it to the battlefield under your control at the beginning of the next end step" blinked
  // its commander into the command zone 9 times; Otherworldly Journey, Semester's End, Phelia, Flickerform: "At the beginning of the
  // next end step, return that card to the battlefield under its owner's control"; Astral Drift's "If you do, return …"): whoever
  // controls it, in either order, tapped or with a counter; not a return its controller may pay to stop (Koya) or a gift may cancel
  if (!nx || !['reanimate', 'return_from_gy', 'gain_control', 'play_from_zone', 'branch'].includes(nx.op)) return false;
  const ct = nx.condition ? String(nx.condition.text || '').trim() : '', w = (String(nx.text || '').trim() + ' ' + (ct && !String(nx.text || '').includes(ct) ? ct : '')).toLowerCase();
  const cond = !ct || /^(?:if you do|at the beginning of (?:the|your) next end step)[.,]?$/i.test(ct);
  return cond && !/\b(?:if you don'?t|unless|gift|pay)\b/.test(w) && /\bat the beginning of (?:the|your) next end step\b/.test(w)
    && /^(?:(?:then |if you do, )?return|at the beginning of (?:the|your) next end step, return) (?:it|that card|them|those cards|that creature|those creatures|the exiled cards?|each of them)\b(?: tapped)? to the battlefield\b/.test(w);
}

function walkAbility(a, def) {
  const list = listOf(a.effects, []);
  const exiles = list.filter(e => e.op === 'exile');
  if (!exiles.length) return;
  const cl = clausesOf(a.text), used = new Set();
  for (const e of exiles) { const own = lc(e.text).replace(/\.$/, ''); if (!own) continue; const i = cl.findIndex((c, k) => !used.has(k) && c.includes(own.slice(0, 16))); if (i >= 0) used.add(i); cl.forEach((c, k) => { const t = (c || '').replace(/\.$/, ''); if (t && own.length > t.length && own.includes(t)) used.add(k); }); }   // t326 (Specter's Shriek): every sentence of an exile's own two-sentence words is its own, not the next wordless exile's
  let k = 0;
  for (const e of exiles) {
    let c = null;
    if (!lc(e.text)) { while (k < cl.length && used.has(k)) k++; if (k < cl.length) { used.add(k); c = cl[k++]; } }
    const rd = read(e, a, def, c);
    if (rd && rd.form === 'permanent') rd.blink = !!(rd.blinkWords || blinkAfter(e, list));
    // (mix65, Test of Priorities: "Exile target creature you control. Return that card to the battlefield under its owner's control at
    // the beginning of the next end step." cast on its commander, which went to the command zone): the step after brings it back later
    if (rd && rd.form === 'permanent' && !rd.blink) rd.backLater = backLater(e, list);
    if (rd && rd.form === 'turn_instead') { const nx = list[list.indexOf(e) + 1];
      if (nx && nx.op === 'reanimate' && /^return (?:it|them) to the battlefield under (?:its|their) owner'?s'? control at the beginning of the next end step\.?$/.test(lc(nx.text))) { rd.back = nx; nx.rdBy = 'exile'; } }
  }
}

function parse(def) {
  for (const k of ['activated', 'triggers', 'statics', 'replacements', 'gyAbilities', 'handAbilities', 'loyaltyAbilities', 'manaAbilities']) for (const r of def[k] || []) { const a = r && (r.a || r); if (a && a.effects) walkAbility(a, def); }
}

/** T56: the silent-fault detector of the library form (exported for the catalogue scan): the words, if an "until" exile / reveal
 * or a "top X cards" exile is not read; else null */
function untilUnread(w, rd, e) {
  if (rd.untilNonland || rd.untilType || rd.untilMv || rd.all) return null;
  if (/\buntil (?:you|they|that player|each player|each opponent|he or she)\b[^.]*?\b(?:exiles?|reveals?|ha(?:s|ve) exiled|mills?)\b|\b(?:exile|reveal)s? cards from the top of [a-z' ]+ library until\b/.test(w)) return 'until: ' + w;
  if (/\btop x cards\b/.test(w) && !(e && e.n && typeof e.n === 'object' && (e.n.formula || e.n.kind === 'x' || e.n.of))) return 'top x: ' + w;
  return null;
}
const HOLD_SHUFFLE_REST = false;   // T56: see 'held back' above (T59: off, the d20's X is read: play_from_zone rd.max 'x')
const UNTIL_TYPES = ['instant', 'sorcery', 'creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'battle', 'permanent'];
/** "until you / they exile a legendary card / an instant, sorcery, or creature card / a nonland permanent card" (the end of the
 * words): { any: [types] | null, legendary, nonland }, or null when the words hold anything else */
// T56: also a count ("two nonland cards", "x permanent cards": `count`, 'x' = the effect's amount) and a mana value bound
// ("with mana value 4 or less": `mvMax`; "with lesser mana value": `lessMv`, below the spell the trigger is about)
function untilTypeOf(w) {
  const m = /\buntil (?:you|they|that player) exiles? (an?|two|three|four|five|x) ([a-z, ]+?) cards?( with mana value (\d+) or less| with lesser mana value)?$/.exec(w);
  if (!m) return null;
  const count = m[1] === 'x' ? 'x' : num(m[1]) || 1;
  let t = m[2]; const legendary = /^legendary\b/.test(t); t = t.replace(/^legendary ?/, ''); const nonland = /^nonland\b/.test(t); t = t.replace(/^nonland ?/, '');
  const any = t ? t.split(/,? or |, /).map(x => x.trim()) : [];
  if (any.some(x => !UNTIL_TYPES.includes(x))) return null;
  const mvMax = m[4] != null ? +m[4] : undefined, lessMv = /lesser/.test(m[3] || '') || undefined;
  if (!any.length && !legendary && count === 1 && mvMax == null && !lessMv) return null;   // ("a nonland card": untilNonland)
  return Object.assign({ any: any.length ? any : null, legendary, nonland }, count !== 1 ? { count } : {}, mvMax != null ? { mvMax } : {}, lessMv ? { lessMv } : {});
}
module.exports = { ALLURE, convokeShare, parse, read, cardFacts, clausesOf, untilUnread };
