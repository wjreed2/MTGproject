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
//   colour_spent want: the colours (one unit each) that were spent to cast it; neg: "unless"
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
//   turn         this turn's history: what = attacked | died | left_yours (revolt) | gained | opp_lost | player_lost | lost_none | no_spell |
//                token | land_entered | sacrificed (word); n (at least); neg ("unless you attacked this turn")
//   your_turn    it's your turn (neg: "unless it's your turn")
//   your_step    it's your turn and that step of it (step 'end': "during your end step")
//   opp_tax      "that player may pay {1} for each <type> they control / {X}, where X is the number of cards in their hand. If they
//                don't": per (type | hand); holds when not paid (effects.js runList asks)
//   attacked_you a creature is attacking you (an opponent's attacker whose plan names you)
//   monarch      who = you | not_you | opp
//   blessing     you have the city's blessing (neg: "unless")
//   party        you have a full party
//   dungeon      you've completed a dungeon
//   x            X: cmp, n ("if X is 5 or more")
//   flip         a coin flip: win (or lose); n: at least that many wins
//   discarded    the card just discarded (ctx.discarded) is a <type> card (neg: a non<type> card); type null: any card
//   card_type    the card this ability just handled is (neg: is not) a <type> card: type
//   pt           its / this creature's / that creature's power or toughness: who (its | this | that), stat, cmp, n
//   inner        "Activate only if <condition>": the condition's own words (text), read and evaluated as that condition (P33b)
//   text         not one of the above: still read by the older text path in filter.js condition (NOT this part's fields)
// and on every rd: instead (the condition's own words say "instead").
// The flow words of an effect (insteadOf: its words or its lone sub's say "instead") are read here too.

const lc = s => String(s == null ? '' : s).toLowerCase();
const WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30 };
const num = w => (WORD[w] != null ? WORD[w] : /^\d+$/.test(w || '') ? +w : null);
// (an ability word before the condition is only a name: "Metalcraft — If you control three or more artifacts", 207.2c)
const norm = t => lc(t).trim().replace(/[.,]$/, '').replace(/^(?!addendum\b)[a-z][a-z' -]*? — (?=if |as long as |unless |there |you )/, '');

/** T16: the event of a "whenever <h> this turn" delayed trigger, or null (not read: the condition stays words). */
function turnWhen(once, h, raw) {
  // "Choose target opponent. Whenever a creature you control deals combat damage to that player this turn, …" (Great Train
  // Heist): about the opponent the effect targets (effects.js announce picks it; the trigger hears only that player)
  const tp = /^(a creature you control deals|one or more creatures you control deal) combat damage to that player$/.exec(h);
  if (tp) { const rm = /^whenever (.+?) to that player this turn[.,]?$/i.exec(String(raw || '').trim()); return rm ? { k: 'turn_when', event: 'deal_combat_damage', head: 'Whenever ' + rm[1] + ' to a player', once: false, thatPlayer: true } : null; }
  // T265: "Until your next turn, whenever any of those creatures deals combat damage to a player, draw a card" (Kang Dynasty):
  // the creatures the effect before it chose (effects.js turnWhen binds them: rec.bound); only their damage
  if (!once && /^(?:any of those creatures deals|either of those creatures deals) combat damage to a player$/.test(h)) return { k: 'turn_when', event: 'deal_combat_damage', head: 'Whenever a creature deals combat damage to a player', once: false, those: true };
  // T326: "If you do, until end of turn, whenever he deals combat damage to an opponent, he deals that much damage to each other
  // opponent" (Human Torch): the creature that made it, bound like "those creatures" (effects.js turnWhen rd.self: rec.bound, maker)
  // T326 (The Clone Saga III): "Choose a card name. Whenever a creature with the chosen name deals combat damage to a player this
  // turn, draw a card.": the name the source chose (src.chosenName, filter.js "with the chosen name"; effects.js runList choose_name_then)
  if (!once && /^a creature with the chosen name deals combat damage to a player$/.test(h)) return { k: 'turn_when', event: 'deal_combat_damage', head: 'Whenever a creature with the chosen name deals combat damage to a player', once: false };
  { const sm = !once && /^(?:it|he|she|this creature) deals combat damage to (an opponent|a player)$/.exec(h); if (sm) return { k: 'turn_when', event: 'deal_combat_damage', head: 'Whenever a creature deals combat damage to ' + sm[1], once: false, those: true, self: true, lead: true }; }
  if (/\b(?:that|target|it|its|this|those|chosen|the)\b/.test(once ? h.replace(/ with \{x\} in its mana cost$/, '') : h)) return null;
  let event = null;
  // T259: "When you next cast <a spell with qualifiers> this turn" (Dual Strike, Gadwick's First Duel, a Saga chapter's or a
  // mana ability's rider): the same once-only delayed trigger on cast_spell; its head ("Whenever you cast …") is read by
  // read/trigger_cast_spell.js. The plain "<type> [or <type>] spell" form stays with FLOWS 24 (effects.js delayedCast).
  if (once) { if (h === 'attack') event = 'you_attack'; else if (/^cast (?:an? )?[a-z{}' -]*spell\b/.test(h) && !/^cast an? [a-z]+(?: or [a-z]+)? spell$/.test(h) && !/\bor activate\b|\bcast an? [a-z]+ spell, cast\b/.test(h)) event = 'cast_spell'; }
  else if (/^(?:a|an|another|one or more) [a-z ]+? (?:you control )?enters?$/.test(h)) event = 'etb';
  else if (/^you cast (?:a|an) (?:[a-z]+ )?spell$/.test(h)) event = 'cast_spell';
  // T326: "Whenever you cast a spell with mana value 5 or greater this turn" (Battle of Frost and Fire III), "Whenever a creature you
  // control attacks alone this turn" (The Last Ronin III): heads read by read/trigger_cast_spell.js / trigger_attack.js
  else if (/^you cast (?:a|an) (?:[a-z]+ )?spell with mana value \d+ or (?:greater|less)$/.test(h)) event = 'cast_spell';
  else if (/^a creature you control attacks alone$/.test(h)) event = 'attack';
  else if (/^(?:a|an) (?:[a-z]+ )?(?:creature|[a-z]+ you control) attacks$/.test(h)) event = 'attack';
  else if (/^(?:a|an|another) (?:[a-z]+ )?creature (?:you control )?dies$/.test(h)) event = 'dies';   // (T211: "a creature you control dies", Waltz of Rage)
  // T265: "until your next turn / until end of turn, whenever a creature becomes tapped / is dealt damage, destroy it" (Don't
  // Move, Green Dragon, Shriveling Rot): the event's creature, of any controller or an opponent's (read/trigger_tap.js,
  // read/trigger_damage.js read the head); "a creature attacks you or a planeswalker you control" (Tamiyo Meets the Story Circle)
  else if (/^(?:a|an|another) (?:[a-z]+ )?creature (?:an opponent controls |you control )?becomes tapped$/.test(h)) event = 'becomes_tapped';
  else if (/^(?:a|an|another) (?:[a-z]+ )?creature (?:an opponent controls |you control )?is dealt damage$/.test(h)) event = 'dealt_damage';
  else if (/^a creature attacks you(?: or a planeswalker you control)?$/.test(h)) event = 'attack';
  // T269: heads of delayed triggers filed as granted abilities (cards.js delayedGrant): "a creature an opponent controls blocks"
  // (Benefactor's Draught), "you cast an instant or sorcery spell" (Nightmares and Daydreams), "a creature deals combat damage
  // to you" (Right of Vengeance), "a <Subtype> deals combat damage to a player" (The Sea Devils), "one or more <Subtype>s and/or
  // <Subtype>s you control deal combat damage to a player" (Aphelia); each read by the trigger reader of its event
  else if (/^(?:a|an) (?:[a-z]+ )?creature (?:an opponent controls )?blocks$/.test(h)) event = 'block';   // (T272: "a creature blocks this turn, its controller gets a poison counter": Noxious Assault)
  else if (/^you cast (?:a|an) [a-z]+ or [a-z]+ spell$/.test(h)) event = 'cast_spell';
  else if (/^(?:a|an) (?:[a-z]+ )?creature deals combat damage to you$/.test(h)) event = 'deal_combat_damage';
  else if (/^(?:a|an) [a-z]+ deals combat damage to a player$/.test(h) || /^one or more [a-z]+s(?: and\/or [a-z]+s)? you control deal combat damage to a player$/.test(h)) event = 'deal_combat_damage';
  else if (h === 'you gain life') event = 'lifegain';
  else if (/^(?:a creature you control deals|one or more creatures you control deal) combat damage to (?:a player|one or more players)$/.test(h)) event = 'deal_combat_damage';
  else if (/^one or more creatures you control with flying deal combat damage to a player$/.test(h)) event = 'deal_combat_damage';   // T326 (The Raven's Warning II)
  const rm = /^(?:whenever|when you next) (.+?) this turn[.,]?$/i.exec(String(raw || '').trim());   // (the printed words: subtypes keep their capital)
  if (!event || !rm) return null;
  let head = 'Whenever ' + (once ? 'you ' : '') + rm[1];
  // T326 (Loki Laufeyson): "… with mana value less than or equal to Loki's power": the card that made the delayed trigger, by its
  // name (capitalised in the printed words) or "this creature": its power as the spell is cast (effects.js turnWhen powerSrc;
  // read/trigger_cast_spell.js mvVsPower '<=')
  let powerSrc = false;
  if (once) { const pm = / with mana value less than or equal to (this creature|[A-Z][A-Za-z-]*(?: [A-Z][A-Za-z-]*){0,3})'s power$/.exec(head); if (pm) { head = head.slice(0, pm.index) + " with mana value less than or equal to this creature's power"; powerSrc = true; } }
  // T259: a "when you next cast …" head the cast trigger reader cannot read (a source's own power or name: the delayed trigger's
  // source is not the card) stays words: the delayed trigger would only record a gap as it is made
  if (once && event === 'cast_spell') { const h2 = require('./trigger_cast_spell').readHead(head + ', x.', null); if (!h2 || h2.unread || (h2.mvVsPower && !(powerSrc && h2.mvVsPower === '<=')) || h2.srcAttacking || (h2.adj && h2.adj.sharesSrc)) return null; }
  // (m / u mix326 g21, Rite of Harmony: "Whenever a creature or enchantment you control enters this turn" made with the placeholder
  // subject {or_self}: the kinds in its head are the subject's, for what reads the trigger's subject (effects.js turnWhen))
  let subject = null;
  if (event === 'etb') { const sm = /^(?:a|an|another|one or more) ([a-z ]+?) (?:(you control) )?enters?$/.exec(h);
    const ws = sm ? sm[1].replace(/s$/, '').split(/,? or |, /).map(w => w.trim().replace(/s$/, '')) : [];
    if (ws.length && ws.every(w => TURN_ETB_TYPES.has(w))) subject = Object.assign({ types: ws }, sm[2] ? { controller: 'you' } : {}, /^another /.test(h) ? { other: true } : {}); }
  return Object.assign({ k: 'turn_when', event, head, once }, powerSrc ? { powerSrc: true } : {}, subject ? { subject } : {});
}
const TURN_ETB_TYPES = new Set(['creature', 'enchantment', 'artifact', 'land', 'planeswalker', 'permanent', 'battle']);
// [pattern, builder(match, text) -> rd | null]. First match wins; a builder returning null passes on to the next.
// T46: a text a WORDS pattern already reads (filter.js answers it by the pattern's index): a new READ entry leaves it alone
const oldWords = raw => WORDS.some(re => re.test(legacyNorm(raw)));
const DIG_WORDS = 'the next time you would draw a card this turn, instead look at the top x cards of your library, put all but one of them on the bottom of your library in a random order, then draw a card';   // T326 (Aladdin's Lamp)
const NEXT_DRAW_OPS = new Set(['gain_life', 'create_token', 'damage', 'bounce', 'discard']);   // T55
const READ = [
  // c5c34c (Escaped Shapeshifter: "... a creature with protection from that color not named ~", the color of "protection from any color"):
  // one with protection from some color (the grant gives each such color: game.js grantStatic protMirrorOpp)
  [/^as long as an opponent controls a creature with protection from that colou?r( not named [a-z0-9' ,-]+)$/, m => ({ k: 'opp_control', clause: 'a creature with protection from a color' + m[1] })],
  // e3 (Noble Banneret: "As long as you control one or more creatures with a name you noted for cards named ~"): the sim drafts
  // nothing, so nothing was noted (read/draft.js): never true (filter.js 'draft_noted')
  [/^(?:as long as|if|while) .*\b(?:you noted for cards named|noted as you drafted cards named|chosen as you drafted cards named)\b/, () => ({ k: 'draft_noted' })],
  // c5c34c (Jared Carthalion −6): "if that card was all
  // colors" (the card the step before returned); (Modify Memory) "if you control neither creature" (its two targets, after the exchange);
  // (Auntie Ool) "if you don't control it" (the creature the counters were put on: the trigger's object)
  [/^if that card was all colou?rs$/, () => ({ k: 'that_all_colors' })],
  // c5c34c (Eshki, Temur's Roar "if that spell's power is 4 or greater"): the cast spell's power; (Wakka, Devoted Guardian) "if a counter
  // was put on Wakka this turn" (Game#putCounters obj.ctrPutKey)
  // online b10 (Éowyn, Lady of Rohan: "If that creature is equipped, it gains double strike instead"): the creature the ability aimed at
  // has an Equipment (or an Aura: "enchanted") attached
  [/^if that creature is (equipped|enchanted)$/, m => ({ k: 'it_attached', kind: m[1] })],
  // online 24 Dec (Jenson Carthalion, Druid Exile): "If that spell was all colors": the cast spell is white, blue, black, red and green (in READ, not
  // READ_TAIL: WORDS /colou?r/ keeps the tail from reading it)
  [/^if that spell (?:was|is) all colors$/, () => ({ k: 'evt_all_colors' })],
  [/^if that spell'?s power is (\d+) or (greater|less)$/, m => ({ k: 'evt_spell_pow', cmp: m[2] === 'greater' ? '>=' : '<=', n: +m[1] })],
  [/^if (?:a|one or more) counters? (?:was|were) put on (~|this creature|it|[a-z][a-z ,'-]*?) this turn$/, (m, t, raw) => (/^(?:~|this creature|it)$/.test(m[1]) || nameWord(m[1].split(' ')[0], raw) ? { k: 'ctr_put_self' } : null)],
  [/^if you control neither creature$/, () => ({ k: 'ctl_neither_tgt' })],
  [/^if you don'?t control it$/, () => ({ k: 'ctl_evt_obj', neg: true })],
  // c5c34c (Hour of Revelation): "if there are ten or more nonland permanents on the battlefield"; (Ghostfire Slice) "if an opponent
  // controls a multicolored permanent"
  [/^if there are (\w+) or more (nonland )?permanents on the battlefield$/, m => (num(m[1]) == null ? null : { k: 'bf_count', what: m[2] ? 'nonland' : 'permanent', cmp: '>=', n: num(m[1]) })],
  [/^if an opponent controls an? multicolou?red permanent$/, () => ({ k: 'opp_multi' })],
  // c5c34c (Security Bypass): "as long as enchanted creature is attacking alone" (filter.js atk_alone: the creature it is attached to)
  [/^as long as (?:enchanted|equipped) creature is attacking alone$/, () => ({ k: 'atk_alone' })],
  [/^if it'?s (not )?attacking$/, m => ({ k: 'state', what: 'attacking', neg: !!m[1] })],   // c5c34c (Sewers of Estark: the target, ahead of the FLOW words)
  [/^if it has the same name as a card in your graveyard$/, () => ({ k: 'revealed_name_gy' })],   // c5c34c (Candles of Leng: the card just revealed, filter.js)
  // c5c34c (Nightkin Ambusher): "as long as defending player has a rad counter" (filter.js def_pcounter: the player this creature attacks)
  [/^as long as defending player has an? (rad|poison) counters?$/, m => ({ k: 'def_pcounter', kind: m[1] })],
  // t326 (Anoint with Affliction): "Corrupted — Exile that creature instead if its controller has three or more poison counters": the
  // ability word makes the dash that keeps READ_TAIL's copy of this rule from being reached
  [/^if its controller has (\w+) or more poison counters$/, m => (num(m[1]) == null ? null : { k: 'poison', n: num(m[1]) })],
  // c5c34c (Game Over): "if a player's life total is less than or equal to half their starting life total" (any living player)
  // t326 (Fearless Swashbuckler): "if a Pirate and a Vehicle attacked this combat": an attacker of each subtype (one that is both counts for both; here, not in READ_TAIL: a WORDS pattern takes it first)
  [/^if an? ([a-z]+) and an? ([a-z]+) attacked this combat$/, m => (require('./filter').isSub(m[1]) && require('./filter').isSub(m[2]) ? { k: 'atk_subs', subs: [m[1], m[2]] } : null)],
  // t326 (Aegar, the Freezing Flame): "if a Giant, Wizard, or spell you controlled dealt damage to it this turn": the damaged object's sources this turn
  [/^if an? ([a-z]+)(?:, ([a-z]+))?,? or spell you controlled dealt damage to it this turn$/, m => { const RF = require('./filter'), subs = [m[1], m[2]].filter(Boolean); return subs.every(x => RF.isSub(x)) ? { k: 'dmg_by_kinds', subs, spell: true } : null; }],
  [/^if a player'?s life total is less than or equal to half their starting life total$/, () => ({ k: 'any_half_life' })],
  [/^(?:(?:if|as long as) )?your life total is less than or equal to half your starting life total$/, () => ({ k: 'half_life' })],   // t326 (Bane, Lord of Darkness)
  // c5c34c (Shilgengar): "If you sacrificed an Angel this way": the creature sacrificed to pay the cost (filter.js sac_sub, as it last existed)
  [/^if you sacrificed an? ([a-z]+) this way$/, m => ({ k: 'sac_sub', word: m[1] })],
  // c5c34c (Gargantuan Gorilla): "If you sacrifice a snow Forest this way": the permanent the sacrifice before it took (filter.js sac_super_sub)
  [/^if you sacrifice an? (snow|legendary|basic) ([a-z]+) this way$/, m => ({ k: 'sac_super_sub', sup: m[1], word: m[2] })],
  [/^if you don'?t sacrifice an? (forest|island|swamp|mountain|plains)$/, m => ({ k: 'not_sac_sub', word: m[1] })],   // c5c34c (Gargantuan Gorilla): the sacrifice before it took no such land (filter.js)
  // c5c34c (Ox of Agonas): the data's bare condition "escapes" for "This creature escapes with a +1/+1 counter on it": it escaped (as "if it escaped")
  [/^(?:when it )?escapes$/, () => ({ k: 'paid', what: 'escaped', neg: false })],   // (trip3 Phoenix of Ash: "when it escapes")
  // c5c34c (Visions of Ruin): "when cast via flashback" (a cost cut "to cast this way"): cast from the graveyard (filter.js via_gy)
  [/^when cast via flashback$/, () => ({ k: 'via_gy' })],
  // c5c34c (Carnage, Crimson Chaos: mayhem's "if you discarded this card this turn", Game#discard obj.discardKey)
  [/^if you discarded this card this turn$/, () => ({ k: 'discarded_self' })],
  // c5c34c (Frodo Baggins): "as long as Frodo Baggins is your Ring-bearer" (g.ringBearer, filter.js ring_bearer)
  [/^as long as (?:this creature|~|[a-z][a-z' ,-]*?) is your ring-bearer$/, () => ({ k: 'ring_bearer' })],
  [/^if you (don'?t )?control a ring-bearer$/, m => ({ k: 'have_bearer', neg: !!m[1] })],   // tw (Dúnedain Rangers): Game#ringBearer on the battlefield
  // c5c34c (Lost Monarch of Ifnir): "if a player was dealt combat damage by a Zombie this turn" (Game#damage cdmgTo on the creatures
  // still on the battlefield: one that left since is not counted)
  [/^if a player was dealt combat damage by an? ([a-z]+) this turn$/, m => ({ k: 'cdmg_by_sub', sub: m[1] })],
  [/^if a creature or planeswalker an opponent controlled was dealt excess damage this turn$/, () => ({ k: 'opp_excess_turn' })],   // c5c34c (Rith: Game#damage excessSeats)
  // c5c34c (Deathbringer Regent): "if you cast it from your hand and there are five or more other creatures on the battlefield"
  [/^if you cast it from your hand and there are (\w+) or more other creatures on the battlefield$/, m => (num(m[1]) == null ? null : { k: 'cast_hand_bf', n: num(m[1]) })],
  // e3 (Evil's Thrall): "if you control a Villain with greater mana value than that creature": a permanent of that subtype you control
  // whose mana value is greater than the creature the spell acts on (filter.js ctl_sub_mv_gt)
  [/^if you control an? ([a-z]+) with greater mana value than that creature$/, m => ({ k: 'ctl_sub_mv_gt', sub: m[1] })],
  // e3 (Soulflayer): a card the delve paid with (Game obj.delved) had that keyword (filter.js delved_kw)
  [/^if a creature card with ([a-z ]+) was exiled with (?:this creature|~)'s delve ability$/, m => ({ k: 'delved_kw', kw: m[1] })],
  [/^if it shares a colou?r with that permanent$/, () => ({ k: 'shares_colour_chosen' })],
  [/^if it targets a creature with power \d+ or less$/, () => ({ k: 'by_sub' })],
  [/^if you are one of those players$/, () => ({ k: 'bid_high_me' })],   // t326 (Menacing Ogre: filter.js, the highest bidders of the secret bid before (ctx.bids))   // t326 (Raft Security Officer: the cost's condition, read/activated.js aimPowLe; the tap always happens)
  [/^if the top card of target player'?s graveyard is an? (artifact|creature|land|instant|sorcery|enchantment) card$/, m => ({ k: 'tp_gy_top', kind: m[1], target: true })],   // t326 (Guiding Spirit: filter.js, the target player's graveyard; read/tuck.js 'gy_top_tp')   // t326 (Guard Dogs: filter.js, the target and ctx.chosenPerm)
  [/^if that creature shares a colou?r with the mana that land produced$/, () => ({ k: 'shares_mana_colour' })],   // c5c34c (C.A.M.P.: filter.js; the tapped_for_mana event's colour, Game#manaTapped)
  [/^if it has the same name as one of the cards exiled with this artifact$/, () => ({ k: 'helix_name' })],   // c5c34c (Spellweaver Helix: filter.js; ctx.helixOther)
  // (u mix481 g5, Garruk, Veiled Butcher's -3: "Each opponent discards two cards. For each opponent who didn't discard two nonland cards
  // this way, you draw a card." drew none, its condition unread): the effect under it once for each opponent the discard before it
  // recorded (ctx.discardedBy, an empty hand too) with fewer than N cards of that kind among theirs (effects.js runList)
  [/^for each (?:of those )?opponents? who didn'?t discard (an?|one|two|three|four|\d+) (nonland |creature |land )?cards? this way$/, m => ({ k: 'disc_not_each', n: ({ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 })[m[1]] || +m[1], kind: m[2] ? m[2].trim() : null })],
  [/^for each nonland card exiled this way$/, () => ({ k: 'per_exiled_rider' })],   // c5c34c (The Parting of the Ways: read/put_counter.js per_exiled_mv does the each; true as it runs)
  // c5c34c (The Seventh Doctor): the controller chooses a card in hand, the defending player guesses whether its mana value is
  // greater than the artifacts its controller controls (filter.js guess_mv: ctx.guessCard; effects.js play_from_zone pool 'guess')
  [/^choose a card in your hand\. defending player guesses whether that card'?s mana value is greater than the number of artifacts you control\. if they guessed wrong$/, () => ({ k: 'guess_mv', vs: 'artifacts' })],
  [/^if that spell doesn'?t target a creature you control$/, () => ({ k: 'gy_tax_rider' })],
  [/^if target spell has only one target and that target is a creature$/, () => ({ k: 'retarget_cr' })],
  [/^if it doesn'?t have this ability$/, () => ({ k: 'grant_new' })],   // e3 (Musician: effects.js grant_ability 'trigger' onlyNew skips a host that has it)   // e3 (Meddle: read/choose.js retarget crOnly checks it, the step's own target)   // c5c34c (Mavinda, Students' Advocate: read/play_from_zone.js taxUnlessOwn; never true as the ability resolves)
  // (here, not in READ_TAIL: WORDS 49 "if you exiled a … card this way" matches it and would keep it from the tail)
  [/^if you draw (\w+) or more cards this way$/, m => (num(m[1]) == null ? null : { k: 'drawn_way_n', n: num(m[1]) })],   // c5c34c (Sarek, Federation Ambassador: ctx.drawnWay, effects.js drawOp)
  [/^if you exiled (\w+) or more cards this way$/, m => (num(m[1]) == null ? null : { k: 'exiled_way_n', n: num(m[1]) })],   // c5c34c (Portent of Calamity: ctx.exiledWayN, effects.js exile 'per_type')
  // trip3 (Path of the Enigma): "Starting with you, each player votes for planeswalk or chaos. If planeswalk gets more votes, planeswalk. If
  // chaos gets more votes or the vote is tied, chaos ensues." filed as one branch with no steps: the votes are cast (effects.js voteAt), and
  // with no planar deck in these games neither outcome does anything (701.31, 901: Planechase only)
  [/^starting with you, each player votes for planeswalk or chaos\. if planeswalk gets more votes, planeswalk\. if chaos gets more votes or the vote is tied, chaos ensues\.?$/, () => ({ k: 'planechase_vote' })],
  // T326 (Ashiok, Wicked Manipulator's Nightmares): "if a card was put into exile this turn", the same turn memory as "if one or
  // more cards were put into exile this turn" (READ_TAIL; Game#move exiledN). Here: a WORDS pattern names "a card … put into".
  [/^if a card was put into exile this turn$/, () => ({ k: 'turn', what: 'exiled', n: 1 })],
  // e2 (the Cases, 719.3c): "Solved — …": works only while the Case is solved (Game#caseSolve, filter.js case_solved)
  [/^(?:if (?:this case is )?)?solved$/, () => ({ k: 'case_solved' })],
  // T326 (Clara Oswald): "If ~ is your commander": this card is its owner's commander (its object: Game#commander / commander2)
  [/^if (?:this creature|[a-z][a-z0-9' .-]*?) is your commander$/, () => ({ k: 'self_commander' })],
  // T326 (Drizzt Do'Urden: "Whenever a creature dies, if it had power greater than Drizzt's power, …"): the dying creature's last power over this one's
  [/^if it had power greater than (?:this creature|[a-z][a-z0-9' .-]*?)'s power$/, () => ({ k: 'evt_pow_gt_self' })],
  // e2 (ED-E, Lonesome Eyebot): "if the number of attacking creatures is greater than the number of quest counters on this creature"
  [/^(?:if )?the number of attacking creatures is greater than the number of ([a-z+/0-9-]+) counters on (?:this creature|~|it|[a-z][a-z0-9' .-]*)$/, m => ({ k: 'attackers_gt_ctr', kind: m[1] })],
  // e2 (the Cases' solve conditions): "creatures you control have total power 8 or greater" (formidable's words too), "there are
  // five colors among permanents you control", "three or more creatures attacked this turn" (every player's, declared: turnLog)
  // (T326 Puca's Eye: "Activate only if there are five colors …": the generic colour WORDS would stop the inner reading)
  [/^(?:if|as long as) creatures you control have total power (\d+) or greater$/, m => ({ k: 'total_power', n: +m[1] })],
  // c5 (Ultra Magnus, Armored Carrier): "Whenever ~ attacks, attacking creatures you control gain indestructible … If those creatures have total
  // power 8 or greater, …": the attacking creatures you control now (filter.js total_power atk)
  // c5 (Blitzwing, Cruel Tormentor): "target opponent loses life equal to … If no life is lost this way, …": the lose_life before it (effects.js ctx.lifeLost)
  [/^if no life is lost this way$/, () => ({ k: 'no_life_way' })],
  [/^if attacking creatures you control have total power (\d+) or greater$/, m => ({ k: 'total_power', n: +m[1], atk: true })],   // (c5c34c: cards.js says "those creatures" in these words, Ultra Magnus only)
  [/^(?:activate only )?(?:if|as long as) there are (\w+) colou?rs among permanents you control\.?$/, m => (num(m[1]) ? { k: 'colors_among', n: num(m[1]) } : null)],
  [/^if that opponent'?s speed is greater than each other player'?s speed$/, () => ({ k: 'that_opp_speed_max' })],   // T326 (Spikeshell Harrier: filter.js thatOppOfPick)
  [/^if (\w+) or more creatures attacked this turn$/, m => (num(m[1]) ? { k: 'n_attacked', n: num(m[1]) } : null)],
  // e2 (Springheart Nantuko): "If you didn't create a token this way" after "you may pay …. If you do, create a token …": the
  // effect before it made none (ctx.prevDid false: not paid, or nothing copied)
  [/^if you didn'?t create a token this way$/, () => ({ k: 'no_token_way' })],
  // T211: "if that player attacked you during their last turn" (O-Kagachi): the player the event is about (dealt the damage),
  // Game#attackedMeLast; "if they attacked you and/or a planeswalker you control" (Ever-Watching Threshold): the attacking
  // opponent's attackers at you or a planeswalker of yours
  [/^if that player attacked you during their last turn$/, () => ({ k: 'that_attacked_last' })],
  // trip3 (Avenge): "if a player attacked you during their last turn": any living opponent (Game#attackedMeLast)
  [/^if a player attacked you during their last turn$/, () => ({ k: 'any_attacked_last' })],
  [/^if they attacked you and\/or a planeswalker you control$/, () => ({ k: 'attacked_you', walkers: true })],
  // T211: "During each opponent's end step, you may cast spells as though they had flash" (Final-Word Phantom): an opponent's turn, its end step
  [/^during (?:each|an) opponent'?s end step$/, () => ({ k: 'opp_step', step: 'end' })],
  // T211: "if this creature isn't saddled" (Caustic Bronco): the source is saddled this turn (Game#isSaddled, 702.171b)
  [/^(?:if|as long as) (?:this creature|it) (is|isn'?t) saddled$/, m => ({ k: 'saddled', neg: m[1] !== 'is' })],
  // T211: "if that creature's power is greater than Yorvo's power", "if its power is less than Shelinda's power": the trigger's
  // object against the source, the source named by its own name (raw words, capitalised; checked against the source's name)
  [/^(?:then )?if (?:that creature'?s|its) power is (greater|less) than ([a-z][a-z' ,-]*?)'s power$/, (m, t, raw) => { const nm = (/than ([A-Z][^']*?)'s power$/.exec(String(raw).trim()) || [])[1]; return nm ? { k: 'pow_vs_self', cmp: m[1] === 'greater' ? '>' : '<', name: nm.toLowerCase() } : null; }],
  // T211: "Activate only as a sorcery and only once each turn." filed as the effect's condition (Gaea's Touch): timing words
  // read/activated.js reads into rd.t (sorcery / onceTurn) and Game#activatable enforces; as a condition it holds (act_timing)
  // T211: the crew bonus's own words filed as the condition of its +N/+0 pump (Hotshot Mechanic): read/pump.js crewBonus is it
  [/^crews vehicles(?: and saddles mounts)? as though its power were \d+ greater$/, () => ({ k: 'act_timing' })],
  [/^activate only (?:as a sorcery|as an instant|once each turn)(?: and only (?:as a sorcery|once each turn))*\.?$/, () => ({ k: 'act_timing' })],
  // T174: "If the {1}{B} cost was paid" (the Masteries): the spell was cast for that alternative cost (Game#cast obj.altPaid)
  [/^if the ((?:\{[^}]+\})+) cost was paid$/, m => ({ k: 'alt_paid', cost: m[1] })],
  [/^if that cost wasn'?t paid$/, () => ({ k: 'alt_paid', cost: null, neg: true })],   // T326 Ingenious Mastery: the other arm of "If the {2}{U} cost was paid" (its mana cost was paid: no alternative cost)
  // T174: "If it's a creature card that shares a creature type with a creature you control" (Descendants' Path: the card revealed;
  // its type, and any creature you control, changeling sharing every type)
  [/^if it'?s an? (creature|[a-z]+ creature) card that shares a creature type with a creature you control$/, m => ({ k: 'shares_ctype', yours: true, type: m[1].split(' ')[0] })],
  // T152: "If it's a creature card of the chosen type" (Herald's Horn): READ_TAIL's last_chosen and a creature card. Here: WORDS 186
  // ("if it's a creature card") matches its first half and kept it from the tail, so "of the chosen type" was never asked.
  [/^if (?:it'?s|that card is) a creature card of the chosen (?:creature )?type$/, () => ({ k: 'last_chosen', creature: true })],   // (c5c34c Bloodline Shaman: "if that card is")
  // T113: "if a permanent was put into a graveyard from the battlefield this turn" (Ashen Reaper): the gy_bf reading of READ_TAIL
  // for any permanent. Here, not in READ_TAIL: WORDS 108 ("if a <word>", a capture for 107) matches it and would keep it from the tail.
  [/^if a permanent was put into (your|a) graveyard from the battlefield this turn$/, m => ({ k: 'turn', what: 'gy_bf', kinds: ['permanent'], any: m[1] === 'a' })],
  // T96: "if Frodo is your Ring-bearer and the Ring has tempted you two or more times this game" (effects.js ringTempts keeps
  // g.ringTempted, uncapped; g.ringBearer); "if the Ring has tempted you N or more times this game" alone
  [/^if (?:this creature|[a-z][a-z' ,-]*?) is your ring-bearer and the ring has tempted you (\w+) or more times this game$/, m => (num(m[1]) == null ? null : { k: 'ring_tempted', bearer: 'self', n: num(m[1]) })],
  [/^if the ring has tempted you (\w+) or more times this game$/, m => (num(m[1]) == null ? null : { k: 'ring_tempted', n: num(m[1]) })],
  // T16: "Whenever a creature or enchantment you control enters this turn, draw a card" (Rite of Harmony), "When you next attack
  // this turn, untap each creature you control" (All-Out Assault): a delayed triggered ability the effect makes (603.7c), for
  // the rest of the turn (once, for "when you next"). runList makes it (effects.js turnWhen); its head is read by the trigger
  // reader of its event, like any trigger. Not about one object ("that creature", "target creature"): those are bound.
  // c5c34c (Optimus Prime, Autobot Leader): "bolster 2. The chosen creature gains trample … When that creature deals combat damage to a
  // player this turn, convert ~": once (603.7c), about the creature the effect before it acted on (effects.js turnWhen rd.lastObj)
  [/^when that creature deals combat damage to a player this turn$/, () => ({ k: 'turn_when', event: 'deal_combat_damage', head: 'Whenever a creature deals combat damage to a player', once: true, those: true, lastObj: true })],
  [/^(whenever|when you next) (.+?) this turn$/, (m, t, raw) => turnWhen(m[1] !== 'whenever', m[2], raw)],
  // T265: "Until your next turn, whenever <event>, <effect>" (Tamiyo Meets the Story Circle), "until end of turn, whenever …"
  // (Electric Seaweed) where the data keeps the duration in the condition: the same delayed trigger, lasting until its
  // controller's next turn begins (Game#emblemLive) or for this turn
  [/^until (end of turn|your next turn), whenever (.+)$/, (m, t, raw) => { const r = turnWhen(false, m[2], String(raw || '').trim().replace(/^until (?:end of turn|your next turn), /i, '') + ' this turn'); if (r && m[1] === 'your next turn') r.until = 'next_turn'; if (r) r.lead = true; return r; }],
  // T55: "{1}: The next time you would draw a card this turn, <effect> instead" (the Words of … cycle): a one-shot replacement
  // of its controller's next draw this turn (614.1a); runList makes it (effects.js nextDraw), Game#draw applies it once
  [/^the next time you would draw a card this turn$/, () => ({ k: 'next_draw' })],
  // T326 (Urabrask, Heretic Praetor): "At the beginning of each opponent's upkeep, the next time they would draw a card this turn, instead
  // they exile the top card of their library. They may play it this turn.": that player's next draw (effects.js nextDrawThey)
  [/^the next time they would draw a card this turn, instead$/, () => ({ k: 'next_draw_they' })],
  // T326 (Aladdin's Lamp): "The next time you would draw a card this turn, instead look at the top X cards of your library, put all but
  // one of them on the bottom of your library in a random order, then draw a card.": the look, the tuck and the draw are the
  // replacement (effects.js next_draw_dig: Game#draw keeps one of the top X on top, then draws it)
  [/^the next time you would draw a card this turn, instead$/, () => ({ k: 'next_draw_dig' })],
  // T10: "you may forage. If you do" / "you may collect evidence 4. If you do" / "… When you do": the keyword action is the
  // choice (701.61a, 701.59a); runList asks, performs it (engine2/sim/kwaction.js) and runs the rest only if it was done
  // T202: "When this Siege enters, you may sacrifice an artifact or creature. When you do, exile target …" (Invasion of New
  // Capenna) with the sacrifice only in the branch's condition: asked, the permanent chosen and sacrificed (kwaction.js 'sac'),
  // then the reflexive trigger (603.12); nothing when declined or there is nothing to sacrifice
  [/^you may sacrifice (an?|another) ((?:artifact|creature|enchantment|land|planeswalker)(?:(?:,| or|, or) (?:an? )?(?:artifact|creature|enchantment|land|planeswalker))*)\. (when) you do$/, m => ({ k: 'kwact', act: 'sac', types: m[2].split(/,? or |, /).map(x => x.replace(/^an? /, '').trim()), other: m[1] === 'another', when: m[3] === 'when', words: 'you may sacrifice ' + m[1] + ' ' + m[2] })],
  // c5c34c (Iron Man, Titan of Innovation): "then you may sacrifice a noncreature artifact. If you do": the same, not a creature
  [/^(?:then )?you may sacrifice an? noncreature (artifact|enchantment|permanent)\. (if|when) you do$/, m => ({ k: 'kwact', act: 'sac', types: [m[1]], nonCreature: true, other: false, when: m[2] === 'when', words: 'you may sacrifice a noncreature ' + m[1] })],
  // T326 (Lamplight Phoenix): "you may exile it and collect evidence 4. If you do": the dead card exiled with the evidence (kwaction.js exileIt)
  [/^you may exile it and collect evidence (\d+)\. if you do$/, m => ({ k: 'kwact', act: 'evidence', n: +m[1], exileIt: true, when: false, words: 'you may exile it and collect evidence ' + m[1] })],
  [/^you may (forage|collect evidence (\d+))(?:\. (if|when) you do)?$/, m => ({ k: 'kwact', act: m[1] === 'forage' ? 'forage' : 'evidence', n: m[2] ? +m[2] : null, when: m[3] === 'when', words: 'you may ' + m[1] })],
  // tw a48 (Incinerator of the Guilty): "you may collect evidence X. When you do, … deals X damage to …": X chosen as it resolves
  // (effects.js runList: the reflexive trigger's X)
  [/^you may collect evidence x\. (if|when) you do$/, m => ({ k: 'kwact', act: 'evidence', n: 'x', when: m[1] === 'when', words: 'you may collect evidence X' })],
  // T69: "If time gets more votes", "If knowledge gets more votes or the vote is tied" (701.38: the ability's own vote, ctx.votes)
  [/^if ([a-z][a-z' -]*?) gets more votes( or the vote is tied)?$/, m => ({ k: 'votes', opt: m[1], tie: !!m[2] })],
  // T326 (Rogue Skycaptain): "You may pay {2} for each wage counter on it. If you don't": the cost once per counter of that kind
  // on the source, asked as it resolves; true (the subs run) when not paid (filter.js pay_per_ctr_not)
  [/^you may pay ((?:\{[^}]+\})+) for each ([a-z]+) counter on (?:it|this creature|~)\. if you don'?t$/, m => ({ k: 'pay_per_ctr_not', cost: m[1], kind: m[2] })],
  [/^you may discard a card or pay ((?:\{[^}]+\})+)\. when you do$/, m => ({ k: 'sac_or_pay', discard: true, cost: m[1] })],   // T326 (Anthropede: "you may discard a card or pay {2}. When you do, …": effects.js runList asks and pays it, then the effect)
  [/^then you may pay an amount of \{e\} equal to that card'?s mana value\. if you do,?$/, () => ({ k: 'pay_energy_mv' })],   // house A34 (Jolted Awake: effects.js put_counter 'gy_energy' ctx.energyCard)
  [/^(?:you may|may |then you may pay )|^may$/, () => ({ k: 'may' })],
  // P33g: "if you control the creature with the greatest power or tied for the greatest power" (Thickest in the Thicket, Triumph
  // of Cruelty): ahead of the generic "if you control <clause>" reading, which cannot count it
  [/^if you control the creature with the greatest power or tied for the greatest power$/, () => ({ k: 'greatest_power' })],
  [/^if (two|three|four|five) or more players have lost the game$/, m => ({ k: 'players_lost', n: { two: 2, three: 3, four: 4, five: 5 }[m[1]] })],   // T326 (Hot Pursuit)
  [/^if a creature is attacking and a creature is blocking$/, () => ({ k: 'combat_att_blk' })],   // e2 (Fated Clash's flash: filter.js, any player's)
  // P41: "If it doesn't have suspend, it gains suspend" — the card this ability just exiled (Game#hasSuspend)
  [/^if (?:it|that card) doesn'?t have suspend$/, () => ({ k: 'no_suspend' })],
  // T326 (Gandalf of the Secret Fire): "Then if the exiled card doesn't have suspend, it gains suspend" after a cast trigger's
  // stack_instead exile: done as the spell is exiled (read/exile.js suspend, Game#cast); the branch itself does nothing now
  [/^if the exiled card doesn'?t have suspend$/, () => ({ k: 'by_stack_exile' })],
  // P19 (was E5): "if this card is in your graveyard [with three or more creature cards above it]" — the ability's own card,
  // where it is now (Nether Shadow, Ichorid, Loathsome Troll)
  // (T326 day C: "whenever a Dragon you control dies while this card is in your graveyard", Boneyard Scourge: the head's "while")
  [/^(?:if|as long as|while) (?!(?:a|an|no|one|that|another|each|target|any)\b)(?:this card|this creature|[a-z0-9 ,'-]+?) is in your graveyard(?: with (\w+) or more (creature )?cards above it)?$/, m => ({ k: 'self_in_gy', above: m[1] ? num(m[1]) : null, aboveKind: m[2] ? 'creature' : null })],
  // ---- did / didn't
  [/^if this card is the only creature card in your graveyard$/, () => ({ k: 'self_in_gy', onlyCreature: true })],
  // T326 (Fear of Infinity: the data's trigger condition "this card is in your graveyard" with no "if": where its eerie trigger works from)
  [/^this card is in your graveyard$/, () => ({ k: 'self_in_gy', above: null })],
  [/^functions while this card is in your graveyard$/, () => ({ k: 'self_in_gy', above: null })],   // t326 (Lingering Phantom: the data's words for a graveyard trigger)
  // T326: "This ability triggers only if Quakebringer is on the battlefield or if Quakebringer is in your graveyard and you control
  // a Giant." (Quakebringer): on the battlefield, or in your graveyard while you control a permanent of that subtype (cards.js
  // marks the trigger as heard from the graveyard too)
  [/^this ability triggers only if (?:this creature|~|[a-z0-9 ,'-]+?) is on the battlefield or if (?:it|this card|~|[a-z0-9 ,'-]+?) is in your graveyard and you control an? ([a-z]+)\.?$/, m => ({ k: 'bf_or_gy_ctl', sub: m[1] })],   // Nether Spirit
  [/^if this card is (?:exiled|in exile)$/, () => ({ k: 'self_in_exile' })],   // T178: the ability's own card, in exile (Senu: a trigger that works from exile, cards.js rec.ex)
  [/^(if|when) the first player does\b/, m => ({ k: 'did', when: m[1] === 'when', who: 'that' })],   // T326 (Oath of Druids: the upkeep's player, read/branch.js oath)
  // T326 (Dragon's Disciple): "As this creature enters, you may reveal a Dragon card from your hand. If you do or if you control a
  // Dragon, …": either (the reveal costs nothing, so the pilot always shows one it has: filter.js reveal_or_ctl)
  [/^if you do or if you control an? ([a-z]+)$/, m => ({ k: 'reveal_or_ctl', sub: m[1] })],
  [/^(if|when) (you do|a player does|they do|that player does|an opponent does)\b/, m => ({ k: 'did', when: m[1] === 'when', who: m[2].split(' ')[0] })],
  // K5: "If the player does / doesn't / can't" (Apathy, Web of Inertia, Woebringer Demon): the player the step before named
  [/^if the player does$/, () => ({ k: 'did', when: false, who: 'that' })],
  [/^if you pay$/, () => ({ k: 'did', when: false, who: 'pay' })],   // c5c34c (Cyclone): the "unless you pay" before it was paid (effects.js runList ctx.unlessPaid)
  [/^if (?:this creature|~) deals damage to you this way$/, () => ({ k: 'did', when: false, who: 'you' })],   // c5c34c (Minion of Leshrac: the damage step before it, not paid off by its "unless")
  // T326: "When it connives this way" (Obscura Interceptor): the reflexive trigger of the connive before it (603.12), as "when you do"
  [/^when (?:it|~|this creature|that creature) connives this way$/, () => ({ k: 'did', when: true, who: 'you' })],
  // T326 (Saruman of Many Colors): "When one or more cards are milled this way": the reflexive trigger of the mill before it (603.12)
  [/^when one or more cards are milled this way$/, () => ({ k: 'did', when: true, who: 'you' })],
  // house33 (Glacial Dragonhunt): "When you discard a nonland card this way": the reflexive trigger of the discard before it (603.12),
  // its target chosen once the card is discarded; only a card of that kind (effects.js runList, ctx.discarded)
  [/^when you discard an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card this way$/, m => ({ k: 'did', when: true, who: 'you', discWay: { neg: !!m[1], type: m[2] || null } })],
  [/^if (they|that player|he or she|the player) (?:don'?t|doesn'?t)\b/, m => ({ k: 'did', neg: true, who: m[1] === 'the player' ? 'that' : m[1] })],
  [/^if you can'?t$/, () => ({ k: 'did', neg: true, who: 'you', cant: true })],
  // e2 (Territorial Hellkite): "If you can't choose an opponent this way": the random pick before it found none (effects.js attack_at notLast)
  [/^if you can'?t choose an opponent this way$/, () => ({ k: 'did', neg: true, who: 'you', cant: true })],
  // T326: "If you can't sacrifice a creature, tap this creature and you lose 7 life" (Xathrid Demon): the sacrifice earlier in the
  // ability took nothing (ctx.sacrificedAll), whatever the steps between did
  [/^if you can'?t sacrifice an? ([a-z]+)$/, m => ({ k: 'cant_sac', noun: m[1] })],
  // T326: "Exile target card from an opponent's graveyard. If no cards are in that graveyard, flip this creature." (Nezumi
  // Graverobber): the graveyard the card just exiled came from (its owner's), now empty
  [/^if no cards are in that graveyard$/, () => ({ k: 'that_gy_empty' })],
  [/^if (?:they|that player|the player) can'?t$/, () => ({ k: 'did', neg: true, who: 'that', cant: true })],
  // a die's result as changed (Deck of Many Things: "If the result is 0 or less"); Chaos Dragon's "if one or more opponents had the highest result"
  // t326 (Clowning Around): "roll a six-sided die. If the result is equal to or less than the number of Robots you control": the roll
  // (effects.js runList die_result, from the branch's words) against that count now (filter.js die_result leSub)
  [/^(?:then )?(?:roll an? (?:four|six|eight|ten|twelve|twenty)-sided die\. )?if the result is (?:equal to or less than|less than or equal to) the number of ([a-z]+?)s? you control$/, m => (require('./filter').isSub(m[1]) ? { k: 'die_result', leSub: m[1] } : null)],
  [/^if the result is (\d+) or (less|greater|more)$/, m => ({ k: 'die_result', n: +m[1], op: m[2] === 'less' ? '<=' : '>=' })],
  [/^an opponent separates those cards into two piles$/, () => ({ k: 'opp_piles' })],   // T326 (Boneyard Parley: effects.js runList makes the piles, ctx.pileTake / pileRest)
  [/^if you searched for an? (creature|artifact|land|enchantment) card that doesn'?t have that name$/, m => ({ k: 'searched_not_named', type: m[1] })],   // T326 (Sphinx Ambassador: read/reveal.js tp_names)
  [/^choose a card in your hand\. that player guesses whether the card'?s mana value is greater than (\d+)\. if the player guessed wrong$/, m => ({ k: 'mv_guess', n: +m[1] })],   // T326 (Master of Predicaments: effects.js runList plays it whole)
  // e3 (Grinning Totem, Elkin Lair): "if you haven't played it" / "if the player hasn't played the card", the card a play permission
  // was given for from exile: still there (filter.js 'unplayed')
  [/^if (?:you haven'?t|the player hasn'?t|that player hasn'?t) played (?:it|the card|that card)$/, () => ({ k: 'unplayed' })],
  [/^if you win the bidding$/, () => ({ k: 'bid_won' })],   // T326 (Mages' Contest: effects.js lifeOp 'bid_life', ctx.bidWon)
  [/^if they match$/, () => ({ k: 'secret_match' })],   // T326 (Expert-Level Safe: effects.js reveal 'secret_num', ctx.secretMatch)
  [/^if they guessed right$/, () => ({ k: 'guessed_right' })],
  // T326 (Chandra, Fire of Kaladesh): "If Chandra has dealt 3 or more damage this turn": this object, its name or "this creature" (Game#noteDealt obj.dealtAmt)
  // trip3 (Vessel of the All-Consuming): "Whenever this creature deals damage to a player, if it has dealt 10 or more damage to that
  // player this turn": what this object dealt the damaged player this turn (Game#noteDealt obj.dealtPl; filter.js the event's victim)
  [/^if it has dealt (\w+) or more damage to that player this turn$/, (m, t, raw) => (num(m[1]) == null ? null : { k: 'self_dealt_pl', n: num(m[1]) })],
  // mix180 g30 (Dragon Cultist's granted end step: "if a source you controlled dealt 5 or more damage this turn"): the most any one source
  // of this player's dealt this turn (Game#noteDealt srcMax)
  [/^if a source you controlled dealt (\w+) or more damage this turn$/, m => (num(m[1]) == null ? null : { k: 'src_dealt_you', n: num(m[1]) })],
  [/^if (?!(?:a|an|another|that|target|each|any|one|it)\b)(?:this [a-z]+|~|[a-z][a-z'-]*) has dealt (\w+) or more damage this turn$/, m => (num(m[1]) == null ? null : { k: 'self_dealt', n: num(m[1]) })],
  // T326 (Rashmi, Eternities Crafter): "if it's a spell with lesser mana value": the card revealed, a nonland card whose mana value is
  // less than the spell that set off the trigger's
  [/^if it'?s a spell with lesser mana value$/, () => ({ k: 'top_lesser_mv' })],
  // T326 (Commander Spock): "If that card is still on top of your library": the card the reveal before it showed (filter.js still_top)
  [/^if (?:that card|it) is still on top of your library$/, () => ({ k: 'still_top' })],
  // T326 (Whtz, the Bibliophile): "if you had 200 or more cards in your starting deck" (filter.js start_deck: Game#startDeckSize)
  [/^if you had (\d+) or more cards in your starting deck$/, m => ({ k: 'start_deck', n: +m[1] })],
  // T326 (Chandra, Chill of Compliance): "If you put a noncreature, nonland card into your graveyard this way" after a surveil: a card
  // it put there (effects.js scryLike ctx.wentToGy) of every kind named (filter.js gy_way)
  [/^if you put an? ((?:non)?[a-z]+(?:, (?:non)?[a-z]+)+) card into your graveyard this way$/, m => (m[1].split(', ').every(k => /^(?:non)?(?:creature|land|artifact|enchantment|instant|sorcery|planeswalker|battle)$/.test(k)) ? { k: 'gy_way', kinds: m[1].split(', ') } : null)],
  // T326 (Shiko and Narset, Unified): "copy that spell if it targets a permanent or player": the cast spell's own targets
  [/^if it targets a permanent or player$/, () => ({ k: 'evt_targets' })],
  // T326 (Virtus's Maneuver): "For each player, choose friend or foe.": you a friend, each opponent a foe (the readers of the effects
  // under it read "each friend" as you and "each foe" as each opponent: read/reanimate.js, read/sacrifice_forced.js)
  [/^for each player, choose friend or foe\.?$/, () => ({ k: 'friend_foe' })],
  [/^if an opponent created a token this way$/, () => ({ k: 'opp_made_way' })],   // T326 (Lucy MacLean: effects.js tokenCopies ctx.copyMakers)
  // T326 (Gandalf, Westward Voyager): "If any of those cards shares a card type with that spell": the cards each opponent revealed
  [/^if any of those cards shares a card type with that spell$/, () => ({ k: 'revealed_shares_type' })],
  // c5c34c (Swindler's Scheme): "you may reveal the top card of your library. If it shares a card type with that spell": the card revealed
  [/^if it shares a card type with that spell$/, () => ({ k: 'revealed_shares_type' })],
  // c5c34c (The Caretaker): "if you faced a dilemma this turn" (Game#faceDilemma, turnLog 'dilemma')
  [/^if you faced a dilemma this turn$/, () => ({ k: 'faced_dilemma' })],
  // c5c34c (Chaos Moon): "count the number of permanents. If the number is odd / even": Chaos Lord's count (filter.js perm_parity)
  [/^if the number is (odd|even)$/, m => ({ k: 'perm_parity', parity: m[1], counted: true })],
  [/^if one or more (?:[+\-\/\w]+ )?counters are moved this way$/, () => ({ k: 'moved_way' })],   // T326 (Black Panther, Wakandan King: effects.js put_counter move_to, ctx.movedWay)
  [/^if they guessed wrong$/, () => ({ k: 'guessed_right', neg: true })],   // T326 (The Toymaker's Trap: effects.js choose 'guess_num')   // T326 (Gollum, Scheming Guide: effects.js choose 'guess_kind', ctx.guessedRight)
  [/^for each flip you lose$/, () => ({ k: 'die_parity' })],   // T326 (Mutalith Vortex Beast: read/repeat_for_each.js 'flip_per_opp' runs the steps)
  [/^for each (even|odd) result$/, m => ({ k: 'die_parity', even: m[1] === 'even' })],   // T326 (Attempted Murder: read/repeat_for_each.js 'dice_parity' runs the steps)
  // T326 (Azor's Gateway): "If cards with five or more different mana values are exiled with Azor's Gateway": the cards this
  // permanent exiled (exiledWith), their mana values (filter.js)
  [/^if cards with (\w+) or more different mana values are exiled with (.+)$/, (m, t, raw) => (num(m[1]) == null || !(/^(?:~|this [a-z]+)$/.test(m[2]) || nameWord(m[2].split(/[ ,']/)[0], raw)) ? null : { k: 'exiled_with_mvs', n: num(m[1]) })],
  [/^if you paid (\w+) or more \{e\} this way$/, m => (num(m[1]) == null ? null : { k: 'energy_paid', n: num(m[1]) })],   // e2 (Vault 112: read/remove_counter.js energy_any)
  [/^if (\w+) or more \{e\} (?:was|were) paid this way$/, m => (num(m[1]) == null ? null : { k: 'energy_paid', n: num(m[1]) })],   // T326 (Wheel of Potential: ctx.energyPaid, filter.js)
  [/^if no (?:creature|permanent) got votes$/, () => ({ k: 'no_votes' })],   // T326 (Vault 11: Voter's Dilemma: the ability's vote, ctx.votes; filter.js)
  [/^(?:if|as long as) there are (\w+) or more unlocked doors among rooms you control$/, m => (num(m[1]) == null ? null : { k: 'room_doors', n: num(m[1]) })],   // c5 (Rampaging Soulrager: filter.js, 709.5)
  [/^if there are (\w+) or more different names among unlocked doors of rooms you control$/, m => (num(m[1]) == null ? null : { k: 'room_door_names', n: num(m[1]) })],   // T326 (Promising Stairs: filter.js)
  [/^whenever you roll an? (\d+)$/, m => ({ k: 'die_result', n: +m[1], op: '=' })],
  [/^if you roll an? (\d+)$/, m => ({ k: 'die_result', n: +m[1], op: '=' })],   // trip3 ("Lifetime" Pass Holder: the roll to visit that triggered it, ctx.evt)   // T326 (Night Shift of the Living Dead: that roll exactly)
  [/^if the roll was (\d+) or (higher|greater|more|less|lower)$/, m => ({ k: 'die_result', n: +m[1], op: /less|lower/.test(m[2]) ? '<=' : '>=' })],   // T326 (Monoxa, Midway Manager: the die_roll event's result, filter.js)
  [/^if the result is (\d+)$/, m => ({ k: 'die_result', n: +m[1], op: '=' })],
  // T326 (Farideh, Devil's Chosen): "If any of those results was 10 or higher" in a "whenever you roll one or more dice" trigger: any die of that roll
  [/^if any of those results was (\d+) or (higher|greater|more)$/, m => ({ k: 'die_result', n: +m[1], op: '>=', any: true })],   // T326 (Arden Angel: the roll is the branch's own words, effects.js runList)
  // T326 (Sword of Hours): "If the result is greater than the damage dealt or the result is 12": the event's damage; (Captain Rex
  // Nebula's Crash Land) "If the result is equal to this Vehicle's mana value": the source's mana value
  [/^if the result is greater than the damage dealt or the result is (\d+)$/, m => ({ k: 'die_result', gtDmg: true, orIs: +m[1] })],
  [/^if the result is equal to this (?:vehicle|creature|permanent|artifact)'?s mana value$/, () => ({ k: 'die_result', eqMv: true })],
  [/^if one or more opponents had the highest result$/, () => ({ k: 'opp_highest' })],
  // P25c: "if a player has more life than each other player" (Wild Dogs), "if a player controls more creatures / Wizards than
  // each other player" (Wild Mammoth, Thoughtbound Primoc): one player alone at the top
  [/^if a player (has more life|controls more ([a-z]+)) than each other player$/, m => (m[2] && m[2] !== 'creatures' && !require('./filter').isSub(m[2].replace(/s$/, '')) ? null : { k: 'unique_most', by: m[2] ? (m[2] === 'creatures' ? { type: 'creature' } : { sub: m[2].replace(/s$/, '') }) : 'life' })],
  [/^if a player has more cards in hand than each other player$/, () => ({ k: 'unique_most', by: 'hand' })],
  [/^if a creature dealt damage by this creature this turn died$/, () => ({ k: 'src_victims_died' })],   // c5c34c (Krovikan Vampire: Game#victimsDied)   // c5c34c (Sokenzan Renegade: filter.js unique_most)
  [/^if it'?s the first combat phase of your turn$/, () => ({ k: 'first_combat_yours' })],   // Tifa, Martial Artist
  [/^if an opponent protects it$/, () => ({ k: 'opp_protects' })],
  [/^if it was dealt noncombat damage this turn$/, () => ({ k: 'nc_hurt' })],   // e3e415 (Grisly Sigil): the one target (filter.js nc_hurt)
  // trip3 (Slight Malfunction): "Roll a six-sided die. When you do, …": the roll, then its reflexive trigger (603.12; effects.js rolls
  // as the step comes up, ctx.dieResult; "X is the result" is that roll); its targets are chosen after the roll
  [/^roll an? (four|six|eight|ten|twelve|twenty)-sided die\. when you do$/, m => ({ k: 'roll_reflex', sides: ({ four: 4, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 })[m[1]] })],   // trip3 (Portent Tracker): the target battle's protector (310.8) is one of your opponents
  [/^if it'?s suspected$/, () => ({ k: 'target_suspected' })],             // Agrus Kos: the creature the branch's own effect targets
  [/^if this creature is suspected$/, () => ({ k: 'self_suspected' })],    // Frantic Scapegoat
  // T291: "If you don't control a Human, you lose life equal to that creature's toughness" (Dire Tactics) is a control check, not
  // "if you don't [do it]" (it was read as an unanswered "you may" and never lost the life): "unless you control", below
  // e3e415 (Big Winner, Scared Stiff, Sanguine Sipper): "as long as you control a stickered permanent": no player brings a sticker
  // sheet here (filter.js stickerVowels), so no permanent has a sticker (obj.stickers, should one ever be put)
  [/^(?:if|as long as) you control a stickered permanent$/, () => ({ k: 'stickered' })],
  // e3e415 (Rampaging Cyclops): "as long as two or more creatures are blocking it": that many blockers on it now
  [/^(?:if|as long as) (two|three|four) or more creatures are blocking (?:it|this creature)$/, m => ({ k: 'state', who: 'self', what: 'blockers_n', n: num(m[1]) })],
  // e3e415 (Necra Sanctuary): "if you don't control both a green permanent and a white permanent": either one missing
  // c5c34c (Croakid Amphibonaut): "as long as you control a stickered permanent": no player brings a sticker sheet (read/attach.js
  // sticker), no sticker is ever put: never true (filter.js 'stickered')
  [/^(?:if|as long as) you control an? stickered permanent$/, () => ({ k: 'stickered' })],
  [/^if you control all three$/, () => ({ k: 'ctl_all_three' })],   // t326 (Done for the Day: "if you control an Employee, a Performer, or a Robot … If you control all three": filter.js, the three of the ability's words)
  [/^if you control (an? [a-z]+) and haven'?t begun an extra turn this game$/, m => ({ k: 'and', parts: [{ k: 'control', clause: m[1] }, { k: 'no_extra_begun' }] })],   // c5c34c (H.M.S. Bounty, Unlikely Timeship: filter.js, Game extraBegun)
  // e3e415 (Goblin Airbrusher): "If it's [not] an art sticker" of the sticker just placed: no sticker is ever placed here (its trigger
  // never fires, read/trigger_state_trigger.js 'sticker'); asked anyway, no art sticker (filter.js 'sticker_art')
  [/^if it'?s (not )?an art sticker(, instead)?$/, m => ({ k: 'sticker_art', neg: !!m[1], instead: !!m[2] })],   // (e3e415 Wee Champion: ", instead")
  [/^if you (?:don'?t|do not) control both (an? [a-z]+ permanent) and (an? [a-z]+ permanent)$/, m => ({ k: 'either', parts: [{ k: 'control', clause: m[1], neg: true }, { k: 'control', clause: m[2], neg: true }] })],
  [/^if you (?:don'?t|do not) control (.+)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1], neg: true })],
  [/^if you don'?t(?! control\b| have a full party$)\b/, () => ({ k: 'did', neg: true, who: 'you' })],   // (mix211 g40: not "if you don't have a full party", the party rule below)
  [/^if no one does\b/, () => ({ k: 'did', neg: true, who: 'no' })],
  // e3 (Distant Memories): "Any opponent may have you put that card into your hand. If no player does, you draw three cards.": each
  // opponent in turn order is asked (filter.js opp_vol_hand, ctx.prevDid); "if no player does" reads it
  [/^any opponent may have you put that card into your hand$/, () => ({ k: 'opp_vol_hand' })],
  [/^if no player does$/, () => ({ k: 'did', neg: true, who: 'no' })],   // Browbeat, Book Burning (P6): no player had it deal damage to them
  [/^otherwise\b/, () => ({ k: 'otherwise' })],
  // P13: "If that creature dies this way" (Saw in Half), "If a creature is destroyed this way" (Noxious Gearhulk): what the
  // destroy before it actually put into a graveyard (not a target that was indestructible, regenerated or shielded)
  [/^(?:then )?if (?:that creature|it|that permanent|that land|that artifact|that enchantment|a creature|a permanent|an? (?:creature|permanent|artifact|enchantment|land)) (?:dies|is destroyed|is put into a graveyard) this way$/, () => ({ k: 'died_way' })],
  // P33f (DET4 D1c-b): "If a creature card is put into a graveyard this way" (Come Back Wrong), "If a creature card is exiled
  // this way" (Raven Eagle, Deathgorge Scavenger), "If a creature card is revealed this way" (Doors of Durin), "If a Goblin is
  // sacrificed this way", "If a player / a Dinosaur is dealt damage this way" (Play with Fire, Screaming Nemesis, Marauding
  // Raptor): what the step before recorded (ctx.wentToGy / died, exiled / removedAll, revealed, sacrificedAll, dealtTo), of
  // the kind named (read/discard.js cardKind; "card": not a token). filter.js evalRd 'way'.
  // T211: "If an enchantment was destroyed this way" (Shredder's Technique): what the destroy before it put into a graveyard, of
  // that kind (ctx.died; filter.js evalRd 'way' v 'died')
  [/^if (?:this creature|~) is destroyed this way$/, () => ({ k: 'way', v: 'died', self: true })],   // t326 (Cosmic Horror: the source itself, destroyed by the step before)
  [/^(?:then )?if an? (non)?([a-z]+)( card)? was destroyed this way$/, m => { const kind = require('./discard').cardKind((m[1] || '') + m[2]); return kind ? { k: 'way', v: 'died', kind, card: !!m[3] } : null; }],
  [/^if no ([a-z]+) cards (?:were|are) revealed this way$/, m => { const r = wayOf(m[1] + ' card', 'revealed'); return r && r.k === 'way' ? Object.assign(r, { none: true }) : null; }],   // T326 (Haunting Imitation)
  [/^(?:then )?(?:if|when) (?:at least one |one or more |an? )?([a-z0-9 ,-]+?) (?:is|was|are|were) (put into (?:a|your|their) graveyard|put into exile|exiled|revealed|sacrificed|dealt damage) this way$/, m => wayOf(m[1], m[2])],
  [/^if an? ([a-z ,-]+?) dies this way$/, m => wayOf(m[1], 'died')],
  [/^if (?:it|this creature|~) deals damage to you this way$/, () => ({ k: 'way', v: 'damaged', player: true })],   // c5c34c (Mishra's War Machine: the damage before it, ctx.dealtTo)
  // T326 (Check for Traps): "If an instant card or a card with flash is exiled this way": either (filter.js way orFlash)
  [/^if an instant card or a card with flash is exiled this way$/, () => Object.assign(wayOf('instant card', 'exiled'), { orFlash: true })],
  [/^if you revealed (?:it|that card) this way$/, () => ({ k: 'revealed_you' })],
  [/^if you revealed an? ([a-z]+) card or chose an? \1 as you cast this spell$/, () => ({ k: 'beheld' })],
  [/^if you revealed an? ([a-z]+) card or controlled an? \1 as you cast this spell$/, () => ({ k: 'beheld', ctl: true })],   // T326 (Silumgar's Scorn, Draconic Roar: Game#cast obj.ctlAtCast)   // T326 (Dragon's Fire: the spell's optional behold, Game#cast obj.revealed)   // T226 (Fisher's Talent): read/reveal.js 'shown' ifKind
  // T171: "If another Desert was returned this way" (Arid Archway): what the return to hand before it returned (ctx.removedAll
  // / ctx.last in a hand); "another" = not the ability's source
  [/^if (another|an?) ([a-z ,-]+?) (?:is|was) returned(?: to (?:its owner'?s|your) hand)? this way$/, m => { const w = wayOf(m[2], 'returned'); return w ? Object.assign(w, m[1] === 'another' ? { other: true } : {}) : null; }],
  // "If a creature / Hero enters this way, it enters with N additional +1/+1 counters on it" (Recommission, Heroic Return): the
  // return before it put them on as it entered, on the ones of that kind (effects.js withCountersOf; filter.js 'way' 'entered')
  // T326 (Long Rest): "If eight or more cards were returned to your hand this way": how many the return before it returned
  [/^if (\w+) or more ([a-z ,-]+?) (?:are|were) exiled this way$/, m => { const w = num(m[1]) != null && wayOf(m[2], 'exiled'); return w ? Object.assign(w, { min: num(m[1]) }) : null; }],   // T326 (Mysterious Stranger)
  [/^if (\w+) or more ([a-z ,-]+?) were returned(?: to (?:its owner'?s|your) hand)? this way$/, m => { const w = num(m[1]) != null && wayOf(m[2], 'returned'); return w ? Object.assign(w, { min: num(m[1]) }) : null; }],
  [/^if an? ([a-z ,-]+?) enters this way$/, m => wayOf(m[1], 'entered')],
  // T97: "If an Equipment is put onto the battlefield this way" (Armored Skyhunter): what the put before it put onto the
  // battlefield (filter.js 'way' 'put': ctx.enteredWay / ctx.putWay / ctx.last, on the battlefield now)
  [/^if an? ([a-z ,-]+?) (?:is|was) put onto the battlefield this way$/, m => wayOf(m[1], 'put')],
  [/^if you put an? ([a-z ,-]+?) onto the battlefield this way$/, m => wayOf(m[1], 'put')],
  // house playtest A80 (Town Greeter: "If you put a Town card into your hand this way"): the card the step before put into the hand, of that kind
  [/^if you put an? ([a-z ,-]+? card) into your hand this way$/, m => wayOf(m[1], 'tohand')],
  // D4f (Rosecot Knight: "If you didn't put a card into your hand this way"): none the step before put into the hand
  [/^if you didn'?t put a card into your hand this way$/, () => { const r = wayOf('card', 'tohand'); return r && r.k === 'way' ? Object.assign(r, { none: true }) : null; }],   // house playtest A21 (Spelunking: "If you put a Cave onto the battlefield this way")
  // trip3 (Break Out): "If you didn't put the revealed card onto the battlefield this way": the card read/reveal.js 'pick_show' showed (filter.js shown_kept)
  [/^if you didn'?t put the revealed card onto the battlefield this way$/, () => ({ k: 'shown_kept' })],
  // ---- facts of how the spell was cast
  [/^if (?:this (?:spell|creature)'?s|its) (freerunning|harmonize|impending|spectacle|surge|prowl|mayhem) cost was paid$/, m => ({ k: 'paid', what: m[1] })],   // (K8b: spectacle, Rix Maadi Reveler: the permanent cast for it; POOLB: prowl, Morsel Theft)
  [/^(?:then )?if (?:this spell|it|this creature|[a-z][a-z' ,-]*?) (?:was|is) bargained$|^if it'?s bargained$/, () => ({ k: 'paid', what: 'bargained' })],
  [/^(?:you may promise an opponent a gift as you cast this spell\. if you do|if the gift was promised|if the gift wasn'?t promised|if you promised a gift)$/, (m, t) => ({ k: 'paid', what: 'gift', neg: /wasn'?t/.test(t) })],
  [/^if (?:it|they|he|she|this (?:spell|creature)|[a-z][a-z' ,-]*?) (?:was|were) cast using web-slinging$/, () => ({ k: 'paid', what: 'web-slinging' })],   // POOLA (Spiders-Man, Heroic Horde)
  [/^([a-z]+) (?:was |is )?chosen$/, m => ({ k: 'named_mode', mode: m[1] })],   // POOLA: a Siege's "Sultai chosen" (the data's condition on its mode's record)
  [/^if (this spell'?s|its) madness cost was paid$/, () => ({ k: 'paid', what: 'madness' })],
  [/^if (?:you paid the offspring cost|it was cast with its offspring cost paid)$/, () => ({ k: 'paid', what: 'offspring' })],
  // e3e415 (Mindblaze): the library revealed just before (effects.js reveal 'library_all': ctx.revealedLib), the chosen name and number
  [/^if that library contains exactly the chosen number of cards with the chosen name$/, () => ({ k: 'lib_named_n' })],
  // e3e415 (Case of the Burning Masks): "if three or more sources you controlled dealt damage this turn" (Game#noteDealt srcDealt)
  [/^if (two|three|four|five|\d+) or more sources you controlled dealt damage this turn$/, m => ({ k: 'srcs_dealt', n: ({ two: 2, three: 3, four: 4, five: 5 })[m[1]] || +m[1] })],
  [/^if (?:this spell'?s additional cost was paid|evidence was collected|this spell was cast using teamwork|it'?s cast using teamwork)$/, () => ({ k: 'paid', what: 'additional' })],   // (e3e415 Quantum Reduction: "if it's cast using teamwork")
  [/^unless this spell was cast using teamwork$/, () => ({ k: 'paid', what: 'additional', neg: true })],   // c5c34c (Timeline Inquiry: teamwork, obj.addPaid)
  [/^unless (?:her|his|its|this spell'?s) additional cost was paid$/, () => ({ k: 'paid', what: 'additional', neg: true })],   // T326 (Katara, Seeking Revenge: the permanent's spell, obj.addPaid)   // T246: an optional additional cost (Game#cast obj.addPaid; waterbend's own path in effects.js runList)
  [/^pay ((?:\{[^}]+\})+)\. if you don'?t$/, m => readText("if you don't pay " + m[1])],   // T326 Intervention Pact: a pact's upkeep line with its payment first (as Pact of Negation's "If you don't pay {3}{U}{U}")
  [/^if (?:this (?:creature|spell)'?s|its) emerge cost was paid$/, () => ({ k: 'paid', what: 'emerge' })],   // T326 Adipose Offspring (Game#cast obj.emerged)
  // T326: a modal's "If <condition>, choose both instead." filed whole as a branch's condition (Pyrrhic Strike; read/modal.js moreBranch:
  // the modal widens its choice, effects.js): the condition is its own words
  // (T326 Wail of the Forgotten: descend's "if there are eight or more permanent cards in your graveyard as you cast this spell":
  // the count of the graveyard; a modal's "choose … instead" is checked as the modes are chosen, as it is cast)
  [/^(if there are \w+ or more [a-z ]*cards in your graveyard) as you cast this spell$/, m => { const r = readText(m[1]); return r.k !== 'text' ? r : null; }],
  [/^(if .+?), (?:you may )?choose (?:two|both|any number|one or more) instead$/, m => { const r = readText(m[1].replace(/ as you cast this spell$/, '')); return r.k !== 'text' ? r : null; }],   // (T326 Wail of the Forgotten: the modes are chosen as it is cast)
  [/^if the buyback cost was paid$/, () => ({ k: 'paid', what: 'buyback' })],   // T326 (Fanning the Flames: the keyword line filed as a branch; Game#cast obj.buyback)
  [/^if this spell was foretold$/, () => ({ k: 'paid', what: 'foretold' })],
  [/^if an? [a-z]+ was beheld$/, () => ({ k: 'paid', what: 'beheld' })],   // e2 (Dispelling Exhale): the optional behold paid as it was cast (Game obj.beheldPick)
  [/^if tribute (wasn'?t|was) paid$/, m => ({ k: 'paid', what: 'tribute', neg: /n/.test(m[1]) })],   // K5 tribute (702.104b): Game#_entered records obj.tributePaid
  [/^(unless|if) it escaped$/, m => ({ k: 'paid', what: 'escaped', neg: m[1] === 'unless' })],
  [/^this [a-z]+ escapes with (?:an?|\w+) [^.]*counters? on it\.?$/, () => ({ k: 'paid', what: 'escaped' })],
  // T326 (Pharika's Spawn): "This creature escapes with two +1/+1 counters on it. When it enters this way, …": the trigger's own
  // condition after the escape sentence (the only printed use): it escaped
  [/^when it enters this way$/, () => ({ k: 'paid', what: 'escaped' })],
  [/^(?:it|this (?:creature|permanent|artifact|enchantment)) escapes$/, () => ({ k: 'paid', what: 'escaped' })],   // (T326 Pharika's Spawn: "This creature escapes" filed as the replacement's condition)   // T326 (Polukranos, Unchained: "It escapes with twelve +1/+1 counters on it instead")   // T100: Woe Strider's static filed with its own words as the condition (702.138c)
  [/^if (?:it|this spell|this creature) was kicked twice$/, () => ({ k: 'paid', what: 'kicked', min: 2 })],   // Archangel of Wrath: both of two kicker costs (702.33b)
  [/^if (?:it|this spell|this creature) was kicked with its ((?:\{[^}]+\})+) kicker$/, m => ({ k: 'paid', what: 'kicked', with: m[1].toUpperCase() })],   // two kicker costs (702.33b): read/keyword.js costs
  // (a837 game 19: Hallar, the Firefletcher's "Whenever you cast a spell, if that spell was kicked": read as Hallar's own kick, it never
  // fired): the spell the trigger is about (ctx.evt.obj)
  [/^if that spell was kicked$/, () => ({ k: 'paid', what: 'kicked', evt: true })],
  [/\bkicked\b/, (m, t) => ({ k: 'paid', what: 'kicked', neg: /\b(?:wasn'?t|was not|not) kicked\b|\bunkicked\b/.test(t) })],
  [/^if (?:this spell|it) was cast from (?:a |your )?(graveyard|exile)$/, m => ({ k: 'cast_from', zone: m[1] })],   // (Rocket-Powered Goblin Glider: "it", the permanent the spell became)
  // c5 (Piercing Rays): forecast's reminder filed as the effect's condition ("Activate this ability only during your upkeep"): the
  // activation's own timing (read/activated.js forecast: upkeep, once each turn), so it always holds as the ability resolves
  [/^activate this ability only during your upkeep$/, () => ({ k: 'act_timing' })],
  [/^if this spell was cast from your hand$/, () => ({ k: 'cast_from', zone: 'hand' })],
  [/^(?:then )?if a creature named ([a-z0-9 ,'-]+) is on the battlefield$/, m => ({ k: 'named_bf', name: m[1].trim() })],   // c5 (Pious Kitsune: Eight-and-a-Half-Tails, anyone's; filter.js)
  [/^if this spell was cast from your hand and you'?ve cast another spell named ([a-z0-9 ,'-]+) this game$/, m => ({ k: 'cast_from', zone: 'hand', named: m[1] })],   // T2: Approach of the Second Sun (Game#cast keeps castNames for the game)
  [/^if this spell was cast from anywhere other than your hand$|^if (?:this spell|it) (?:wasn'?t|was not) cast from your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true })],   // (b26 Twinned Vision: "wasn't")
  // T16: "if the gift was promised and that creature isn't legendary" (Coiling Rebirth): a fact of how the spell was cast and a
  // condition of its own, both read (an unread second half leaves the whole unread)
  // t326 (Happily Ever After): "if A, B, and C" where each part reads on its own: all three
  [/^if ([^,]+), ([^,]+),? and ([^,]+)$/, m => { const ps = [m[1], m[2], m[3]].map(x => readText('if ' + x.replace(/^if /, ''))); return ps.every(p => p && p.k && p.k !== 'text') ? { k: 'and', parts: ps } : null; }],
  // b94 (Inventive Wingsmith): "if you haven't cast a spell from your hand this turn and this creature doesn't have a flying counter on it": both
  [/^if (.+?) and this creature (?:doesn'?t|does not) have an? ([a-z+\/0-9-]+) counter on it$/, m => { const a = readText('if ' + m[1]); return a.k !== 'text' ? { k: 'and', parts: [a, { k: 'counters', who: 'self', kind: m[2], cmp: '=', n: 0 }] } : null; }],
  // trip3 (Creakwood Safewright): "if there is an Elf card in your graveyard and this creature has a -1/-1 counter on it": both
  [/^if (there (?:is|are) .+ in your graveyard) and this creature has an? ([a-z+\/0-9-]+) counter on it$/, m => { const a = readText('if ' + m[1]); return a.k !== 'text' ? { k: 'and', parts: [a, { k: 'counters', who: 'self', kind: m[2], cmp: '>=', n: 1 }] } : null; }],
  [/^if (the gift was promised|the gift wasn'?t promised) and (.+)$/, m => { const a = readText('if ' + m[1]), b = readText('if ' + m[2]); return a.k === 'paid' && b.k !== 'text' ? { k: 'and', parts: [a, b] } : null; }],
  [/^if you didn'?t cast it from your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true, own: true })],
  [/^if you cast it from anywhere other than your hand$/, () => ({ k: 'cast_from', zone: 'hand', neg: true, own: true, cast: true })],   // c5 (Alex Wilder, Runaway): cast, and not from hand
  [/^(?:addendum — )?if you cast (?:this spell|it) during your main phase$/, () => ({ k: 'cast_main' })],   // (K8b: "if you cast it", Sentinel's Mark's enters trigger)
  [/^if you controlled (an? [a-z]+|a modified creature) as you cast this spell$/, m => ({ k: 'control', clause: m[1] })],   // (e3e415 Flame Discharge: "a modified creature", 700.9)   // Faerie Fencing: read on resolution, as the commander case is
  [/^if you control a commander(?: as you cast this spell)?$/, () => ({ k: 'commander' })],
  // "if an opponent has cast a blue or black spell this turn" (Veil of Summer); "if you control a green or blue permanent"
  // (Hungering Yeti); "if you control a permanent with flash" (Mutual Destruction)
  [/^(?:if|as long as) an opponent has cast a spell this turn$/, () => ({ k: 'opp_cast_any' })],   // T326 batch 11 (Captain Mar-Vell, Space-Born: Game#noteFlashCast castKinds)
  [/^if an opponent has cast an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? spell this turn$/, m => ({ k: 'opp_cast_colour', cols: [m[1], m[2]].filter(Boolean).map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]) })],
  [/^if you control an? (white|blue|black|red|green)(?: or (white|blue|black|red|green))? permanent$/, m => ({ k: 'control_colour', cols: [m[1], m[2]].filter(Boolean).map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]) })],
  // t326 (Tenacious Hunter): "as long as a creature has a -1/-1 counter on it": any player's (filter.js 'any_ctr')
  [/^(?:if|as long as) an? (creature|permanent) has an? ([a-z0-9+\/-]+) counter on it$/, m => ({ k: 'any_ctr', what: m[1], kind: m[2] })],
  [/^(?:if|as long as) you control an? (permanent|creature) with (flash|flying|haste|trample|deathtouch|lifelink|vigilance|reach|menace|defender|first strike|double strike|hexproof|indestructible|shroud|fear|intimidate)$/, m => ({ k: 'control_kw', what: m[1], kw: m[2] })],
  // P29: "if {S} of any of that spell's colors was spent to cast it" (Boreal Outrider): a snow source's mana of one of its colours
  [/^if \{s\} of any of (?:that spell'?s|its) colou?rs was spent to cast (?:it|that spell|this spell)$/, () => ({ k: 'snow_spent' })],
  [/^if \{s\} was spent to cast (?:it|that spell|this spell)$/, () => ({ k: 'snow_spent', any: true })],   // Berg Strider: any snow mana
  // "unless you sacrifice two lands / return a land you control to its owner's hand / discard a land card / exile a card from your
  // graveyard" (unlessPick below): effects.js runList pays it or not before any evaluation; as a plain condition it holds (not paid)
  // e3 (Sea Troll: "Activate only if this creature blocked or was blocked by a blue creature this turn"): its block pairs this turn
  // e3e415 (Common Cause: "Nonartifact creatures get +2/+2 as long as they all share a color."): every creature the static names shares one
  // colour (filter.js evalRd all_share_col reads the subject from the ability's own "<kind> creatures get")
  [/^as long as they all share a colou?r$/, () => ({ k: 'all_share_col' })],
  // e3e415 (Fasting: "Then destroy this enchantment if it has five or more hunger counters on it", read/destroy.js names the permanent): its own counters (never one an older WORDS pattern reads: Bloodchief Ascension)
  [/^if this (?:enchantment|artifact|creature|permanent|land) has (\w+) or more ([a-z+\/0-9-]+) counters on it$/, (m, t, raw) => (oldWords(raw) || num(m[1]) == null ? null : { k: 'counters', who: 'self', kind: m[2], cmp: '>=', n: num(m[1]) })],
  // e3e415 (Goblin Rock Sled: "doesn't untap during your untap step if it attacked during your last turn"): the source attacked during its
  // controller's latest turn before this one (filter.js evalRd atk_last; Game#combatPhase o.attackSeqs)
  [/^if (?:it|this creature|~) attacked during your last turn$/, () => ({ k: 'atk_last' })],
  // e3e415 (Suffocation: "Cast this spell only if you were dealt damage this turn by a red instant or sorcery spell"): Game damageYou /
  // damageOpp record the last such spell's hit this turn (you.redSpellHit; filter.js evalRd red_spell_hurt)
  [/^if you were dealt damage this turn by a red instant or sorcery spell$/, () => ({ k: 'red_spell_hurt' })],
  [/^if you won$/, () => ({ k: 'clash_won_evt' })],   // e3e415 (Entangling Trap: after "Whenever you clash", Game#clash evt.clashWon; filter.js evalRd)
  // e3e415 (Wiitigo): its controller's turn count each time it blocked or was blocked (Table#declareBlocks: o.blkSeqs; filter.js evalRd)
  [/^if (?:it|this creature) has blocked or been blocked since your last upkeep$/, () => ({ k: 'blk_since_up' })],
  // e3e415 (Spire Phantasm, Animus of Predation): what a draft paragraph noted (read/draft.js; CR 905): the sim drafts nothing, so never
  [/^if (?:you guessed correctly for a card named|you removed an? [a-z ]+ from the draft with cards named) [a-z ,'~-]+$/, () => ({ k: 'draft_noted' })],
  [/^if (?:this creature|~) blocked or was blocked by an? (white|blue|black|red|green) creature this turn$/, m => ({ k: 'blk_col', colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]] })],
  [/^unless you sacrifice (two|three|four) (island|swamp|forest|mountain|plain)s$/, m => ({ k: 'self_atk_sac', n: num(m[1]), sub: m[2] })],
  [/^as long as you sacrifice (two|three|four) (island|swamp|forest|mountain|plain)s$/, m => ({ k: 'self_atk_sac', n: num(m[1]), sub: m[2], pos: true })],   // (its positive form, as Game#audit asks an "unless" restriction)   // c5c34c (Leviathan "can't attack unless you sacrifice two Islands": holds while they can't be paid; Table#payAttackTax sacrifices them)
  [/^unless you (?:sacrifice|return|discard|exile|remove|put|mill) /, (m, t) => (unlessPick(t) ? { k: 'unless_pick' } : null)],   // (c5c34c: mill, Deep Spawn)   // (c5c34c: put, Gurzigost / Anurid Scavenger: tuck_gy)
  // "sacrifice it unless {G} was spent to cast it" (Plaxmanta, Patagia Viper, the Invasion 'unless' cycle): each colour from a unit
  // of the cast's payment (Game#settleSpent obj.spentAs); neg: "unless"
  // T326 (Sundering Stroke): "if at least seven red mana was spent to cast this spell": N of that colour (filter.js colour_spent)
  [/^(if|unless) at least (\w+) (white|blue|black|red|green) mana was spent to cast (?:it|this spell)$/, m => (num(m[2]) ? { k: 'colour_spent', want: Array(num(m[2])).fill({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[3]]), neg: m[1] === 'unless' } : null)],
  [/^if ((?:\{[wubrgc]\})+) wasn'?t spent to cast (?:it|this spell|this creature)$/, m => ({ k: 'colour_spent', want: m[1].match(/[wubrgc]/g).map(c => c.toUpperCase()), neg: true })],   // e3e415 (Wumpus Aberration: "if {C} wasn't spent to cast it")
  [/^(if|unless) ((?:\{[wubrgc]\})+) was spent to cast (?:it|this spell|this creature)$/, m => ({ k: 'colour_spent', want: m[2].match(/[wubrgc]/g).map(c => c.toUpperCase()), neg: m[1] === 'unless' })],
  // e3 (Sundering Stroke): "if at least seven red mana was spent to cast this spell": that many units of the colour (colour_spent)
  [/^if at least (\w+) (white|blue|black|red|green) mana was spent to cast (?:it|that spell|this spell)$/, m => (num(m[1]) ? { k: 'colour_spent', want: Array(num(m[1])).fill({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[2]]), neg: false } : null)],
  // trip3 (Steel Exemplar): "unless two or more colors of mana were spent to cast it": the colours the payment spent (filter.js 'colours_spent_n')
  [/^(if|unless) (\w+) or more colou?rs of mana were spent to cast (?:it|this spell|this creature)$/, m => (num(m[2]) == null ? null : { k: 'colours_spent_n', n: num(m[2]), neg: m[1] === 'unless' })],
  // trip3 (Freestrider Commando): "if it wasn't cast or no mana was spent to cast it" (filter.js 'free_or_uncast')
  [/^if it wasn'?t cast or no mana was spent to cast it$/, () => ({ k: 'free_or_uncast' })],
  // trip3 (Void Mirror): "if no colored mana was spent to cast it": the spell cast (the event's) paid with no coloured unit (filter.js)
  [/^if no colou?red mana was spent to cast it$/, () => ({ k: 'no_colour_spent' })],
  // trip3 (Turbulent Wetlands): "unless your opponents control eight or more lands": all the opponents' together (filter.js 'opps_count')
  [/^(if|unless) your opponents control (\w+) or more (lands|creatures|artifacts|enchantments)$/, m => (num(m[2]) == null ? null : { k: 'opps_count', n: num(m[2]), what: m[3].replace(/s$/, ''), neg: m[1] === 'unless' })],
  [/^(if|unless) (?:at least )?(\w+)(?: or more)? mana was spent to cast (?:it|that spell|this spell)$/, m => (num(m[2]) == null ? null : { k: 'mana_spent', n: num(m[2]), neg: m[1] === 'unless' })],
  // ---- what the card or creature is
  // "If it's a land card" (Coiling Oracle), "if it was a creature card", "if that card is a nonland card": the card this
  // ability just handled (or revealed). ("If it's a land" with no "card" is a permanent's type: still the text path.)
  [/^if it'?s an? (creature|land|artifact|enchantment|permanent) card, you may put it onto the battlefield\.?$/, m => ({ k: 'card_type', type: m[1], neg: false })],   // c5 (Skyclave Invader: the put's own words carried in its condition)
  [/^(?:if )?it'?s an? (creature|planeswalker)$/, m => ({ k: 'it_now_type', type: m[1] })],   // mix15 (Teyo, Lightshield Expert: "Put a +1/+1 counter on it if it's a creature"): the object the step before acted on, now (filter.js)
  [/^if (it'?s|it was|that card is|it is) an? (non)?(creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent)( card)?$/, m => (!m[4] && m[1] !== 'it was' ? null : { k: 'card_type', type: m[3], neg: !!m[2] })],
  // twin (Scrying Sheets: "If that card is snow"; Instrument of the Bards: "If that card is legendary"): a supertype of the card just handled
  [/^if (?:it'?s|it was|that card is|it is) an? (creature|planeswalker|land|artifact|enchantment|instant|sorcery) or (?:an? )?(creature|planeswalker|land|artifact|enchantment|instant|sorcery) card$/, m => ({ k: 'card_type', types: [m[1], m[2]], neg: false })],   // mix131 (Cryptic Pursuit: "exile it if it's an instant or sorcery card")
  [/^if that card is (snow|legendary|basic)$/, m => ({ k: 'card_type', sup: m[1] })],
  [/^if (?:it'?s|it was|that card is|it is) an? ([a-z]+) card$/, m => ({ k: 'card_type', sub: m[1] })],
  // T326 (Kellan, Daring Traveler: "If it's a creature card with mana value 3 or less"): the card type and its mana value (filter.js card_type mv)
  [/^if (?:it'?s|that card is|it is) an? (creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent) card with mana value (\w+) or (less|greater)$/, m => (num(m[2]) == null ? null : { k: 'card_type', type: m[1], neg: false, mv: { n: num(m[2]), cmp: m[3] === 'less' ? 'le' : 'ge' } })],
  // trip3 (Break Out): "If that card has mana value 2 or less": the card just picked (the 'mv' reading of "if it has mana value …")
  [/^if that card has mana value (\w+) or (less|greater)$/, m => (num(m[1]) == null ? null : { k: 'mv', who: 'it', cmp: m[2] === 'less' ? '<=' : '>=', n: num(m[1]) })],
  // e2 (Grenzo, Dungeon Warden): "If it's a creature card with power less than or equal to Grenzo's power": the card just handled,
  // its power against this creature's (by its name, capitalised in the card's words, or "this creature's"; filter.js card_type powLeSelf)
  [/^if (?:it'?s|that card is|it is) a creature card with power less than or equal to ([a-z][a-z' ,-]*?)'s power$/, (m, t, raw) => { const nm = (/equal to ([A-Z][^']*?)'s power$/.exec(String(raw).trim()) || [])[1]; return nm || m[1] === 'this creature' ? { k: 'card_type', type: 'creature', neg: false, powLeSelf: true } : null; }],
  // T326 (Tune Up: "Return target artifact card … If it's a Vehicle, it becomes an artifact creature."): a non-creature subtype of
  // the card just handled (the artifact / enchantment / land kinds: Vehicle, Equipment, Aura …)
  [/^if (?:it'?s|it is) an? (vehicle|equipment|aura|saga|class|shrine|cartouche|curse|fortification|treasure|clue|food|gate|cave|desert)$/, m => ({ k: 'card_type', sub: m[1] })],
  // T326: "If it's a noncreature, nonland card" (Narset Transcendent): neither card type
  [/^if (?:it'?s|that card is|it is) a non(creature|planeswalker|land|artifact|enchantment|instant|sorcery), non(creature|planeswalker|land|artifact|enchantment|instant|sorcery) card$/, m => ({ k: 'and', parts: [{ k: 'card_type', type: m[1], neg: true }, { k: 'card_type', type: m[2], neg: true }] })],   // Oathkeeper, Takeno's Daisho: "if it's a Samurai card" (a subtype; the card types above)
  // b48 (Princess Yue: "When Princess Yue dies, if she was a nonland creature, return this card …"): as it last existed (filter.js)
  [/^if (?:he|she|it|they) (?:was|were) an? nonland creature$/, () => ({ k: 'lki_nonland_creature' })],
  // twin (Stingerquill Voxmancer: "At the beginning of your upkeep, if this creature isn't prepared, it becomes prepared.")
  [/^if (?:this creature|it) (isn'?t|is not|is) prepared$/, m => ({ k: 'self_prepared', neg: m[1] !== 'is' })],
  [/^if it had (?:a counter|counters|one or more counters) on it$/, () => ({ k: 'lki_ctr' })],   // Leader's Talent: as it last existed
  // e2 (Fang, Roku's Companion: "When Fang dies, if he wasn't a Spirit, …"): a subtype it had, as it last existed (filter.js)
  [/^if (?:he|she|it|they) (?:wasn'?t|was not|weren'?t) an? ([a-z]+)$/, m => (require('./filter').isSub(m[1]) ? { k: 'lki_not_sub', sub: m[1] } : null)],
  [/^level (\d+); (if .+)$/, (m, t, raw) => { const r = readText(String(raw).replace(/^level \d+;\s*/i, '')); return r.k === 'text' ? null : { k: 'and', parts: [{ k: 'class_lvl', n: +m[1] }, r] }; }],   // a Class level's trigger, its level filed with the condition (Leader's Talent)
  // T287: the data's other order, "<if …>; Class level N" (Hunter's Talent level 3): the same Class level filed with the condition
  [/^(if .+); class level (\d+)(?: or higher)?$/, (m, t, raw) => { const r = readText(String(raw).replace(/;\s*class level \d+(?: or higher)?$/i, '')); return r.k === 'text' ? null : { k: 'and', parts: [{ k: 'class_lvl', n: +m[2] }, r] }; }],
  [/^(?:as long as|if) you attacked with (an?|\w+ or more) ([a-z]+) this turn$/, m => { const n = /^an?$/.test(m[1]) ? 1 : num(m[1].split(' ')[0]); if (n == null || /^(?:creatures?|tokens?|nontoken|artifacts?)$/.test(m[2])) return null; return { k: 'atk_sub', n, sub: m[2] === 'merfolk' ? 'merfolk' : m[2].replace(/(?<=o)es$|s$/, '') }; }],   // Avengers Assemble! (a Hero), Deepway Navigator (three or more Merfolk)
  [/^if they aren'?t attacking you$/, () => ({ k: 'not_atk_you' })],
  [/^if that player has another opponent who isn'?t being attacked$/, () => ({ k: 'atk_spare_opp' })],   // e2 (Suppressor Skyguard): the attacking player has an opponent other than you none of whose attackers attack   // Mirkwood Trapper: the attacking player's attackers, none at you
  [/^activate only if the number of other ([a-z]+)s you control plus the number of \1 cards in your graveyard is (\w+) or greater$/, m => (num(m[2]) == null ? null : { k: 'sub_bf_gy', sub: m[1], n: num(m[2]) })],   // Cavernous Maw
  [/^(?:activate only )?if you control a creature that fought this turn$/, () => ({ k: 'ctl_fought' })],   // T326 batch 11 (Boxing Ring: effects.js fight's fightKey)
  [/^activate only if you'?re attacking (\w+) or more opponents$/, m => (num(m[1]) == null ? null : { k: 'atk_opps', n: num(m[1]) })],   // Nemesis Phoenix
  [/^if you'?ve cast a spell from a graveyard or activated an ability of a card in a graveyard this turn$/, () => ({ k: 'either', parts: [{ k: 'played_from', zone: 'graveyard', cast: true }, { k: 'gy_act' }] })],   // Laboratory Drudge
  [/^if you didn'?t play a card from exile this turn$/, () => ({ k: 'played_from', zone: 'exile', neg: true })],   // Visions of Phyrexia
  [/^if you'?ve played a land or cast a spell this turn from anywhere other than your hand$/, () => ({ k: 'played_from', notZone: 'hand' })],   // Spider-Man 2099
  [/^if its power was different from its base power$/, () => ({ k: 'lki_pow_diff' })],   // Jason Bright: as it last existed
  // "if its power is 3 or greater" (Tribute to the World Tree), "if that creature's toughness is 2 or less", "if it has power 4 or greater"
  // t326 (Arachnus Web: "At the beginning of the end step, if enchanted creature's power is 4 or greater, destroy this Aura."): the
  // permanent this Aura / Equipment is attached to (filter.js pt who 'attached')
  [/^(?:if|as long as) (?:enchanted|equipped) creature'?s (power|toughness) is (\w+) or (greater|less)$/, m => (num(m[2]) == null ? null : { k: 'pt', who: 'attached', stat: m[1], cmp: m[3] === 'greater' ? '>=' : '<=', n: num(m[2]) })],
  // e3e415 (Jett Reno, Problem Solver: "unless her power is 4 or greater" / "If her power is 4 or greater, instead"): the card's own, by its pronoun
  [/^(if|unless) (?:her|his) (power|toughness) is (\w+) or (greater|less)(?:, instead)?$/, m => { const n = num(m[3]); if (n == null) return null; const up = m[4] === 'greater'; return m[1] === 'if' ? { k: 'pt', who: 'this', stat: m[2], cmp: up ? '>=' : '<=', n } : { k: 'pt', who: 'this', stat: m[2], cmp: up ? '<=' : '>=', n: up ? n - 1 : n + 1 }; }],
  // e3e415 (Blood Lust: "If target creature has toughness 5 or greater, it gets +4/-4 …"): the spell's own target, as "its" (P33)
  [/^if target creature has (power|toughness) (\w+) or (greater|less)$/, m => (num(m[2]) == null ? null : { k: 'pt', who: 'it', stat: m[1], cmp: m[3] === 'greater' ? '>=' : '<=', n: num(m[2]) })],
  [/^(?:if|as long as) (its|this creature'?s|that creature'?s) (power|toughness) is (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt', who: m[1] === 'its' ? 'its' : /^this/.test(m[1]) ? 'this' : 'that', stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  // T326: "As long as Kianne's power is even" (Kianne, Corrupted Memory): this creature, by its name or "this creature's"
  [/^(?:if|as long as) (this creature|[a-z][a-z'-]*(?: [a-z][a-z'-]*)?)'s (power|toughness) is (even|odd)$/, (m, t, raw) => ((m[1] !== 'this creature' && (/^(it|that|this|a|an|each|target|another)\b/.test(m[1]) || !nameWord(m[1].split(' ')[0], raw))) ? null : { k: 'pt', who: 'this', stat: m[2], parity: m[3] })],
  // house33 (Loot, the Anomaly): "If Loot's power is negative": below 0
  [/^(?:if|as long as) (this creature|[a-z][a-z'-]*(?: [a-z][a-z'-]*)?)'s (power|toughness) is negative$/, (m, t, raw) => ((m[1] !== 'this creature' && (/^(it|that|this|a|an|each|target|another)\b/.test(m[1]) || !nameWord(m[1].split(' ')[0], raw))) ? null : { k: 'pt', who: 'this', stat: m[2], cmp: '<=', n: -1 })],
  // T5: "if Cloud has power 7 or greater" (Cloud, Ex-SOLDIER): this creature, by its name (capitalised in the printed words)
  [/^if (this creature|[a-z][a-z'-]*(?: [a-z][a-z'-]*)?) has power (\w+) or (greater|less)$/, (m, t, raw) => (num(m[2]) == null || (m[1] !== 'this creature' && (/^(it|that|this|a|an|each|target|another)\b/.test(m[1]) || !nameWord(m[1].split(' ')[0], raw))) ? null : { k: 'pt', who: 'this', stat: 'power', cmp: m[3] === 'greater' ? '>=' : '<=', n: num(m[2]) })],
  // T5: "If the sacrificed creature's toughness was 4 or greater" (Witch's Oven): the creature sacrificed to pay the cost, as it last existed
  [/^if the sacrificed creature'?s (power|toughness) was (\w+) or (greater|less)$/, m => (num(m[2]) == null ? null : { k: 'sac_pt', stat: m[1], cmp: m[3] === 'greater' ? '>=' : '<=', n: num(m[2]) })],
  // T5: "If there are four or more chorus counters on Malcolm" (Malcolm, Alluring Scoundrel): this permanent's own counters
  // e3e415 (Homarid): "as long as there is exactly one tide counter on this creature" / "there are exactly three": that many, no more
  [/^(?:if|as long as) there (?:is|are) exactly (\w+) ([a-z+\/0-9-]+) counters? on this (?:creature|permanent|artifact|enchantment)$/, m => (num(m[1]) == null ? null : { k: 'self_ctr', kind: m[2], n: num(m[1]), exact: true })],
  [/^if there are (\w+) or more ([a-z+\/0-9-]+) counters on (this (?:creature|permanent|artifact|enchantment)|[a-z][a-z'-]*(?: [a-z][a-z'-]*)?)$/, (m, t, raw) => (num(m[1]) == null || (!/^this /.test(m[3]) && (/^(it|that|each|target|another|a|an)\b/.test(m[3]) || !nameWord(m[3].split(' ')[0], raw))) ? null : { k: 'self_ctr', kind: m[2], n: num(m[1]) })],
  [/^if (it|that creature) has (power|toughness) (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt', who: 'that', stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  // ---- counts: graveyard, hand, what you control
  // ("card types among" and "mana values among" before the plain count, which would read them as kinds of card)
  [/^delirium$/, () => ({ k: 'gy_types', n: 4 })],
  // T211: "If the creature had power 4 or greater" (Anax: the creature that died, as it last existed: obj.lastPower)
  [/^if (?:the|that) creature had power (\w+) or greater$/, m => (num(m[1]) == null ? null : { k: 'lki_pow', n: num(m[1]) })],
  // T211: "if it has the greatest power or is tied for greatest power among creatures on the battlefield" (Strength-Testing Hammer:
  // the creature the trigger is about)
  [/^(?:then )?if it has the greatest power or is tied for greatest power among creatures on the battlefield$/, () => ({ k: 'greatest_pow' })],
  [/^if enchanted permanent is a creature with the greatest power among creatures on the battlefield$/, () => ({ k: 'greatest_pow', host: true })],   // c5 (Historian's Wisdom): the Aura's host, a creature; tied counts (it has the greatest)
  // T211: "if three or more cards have been exiled with this artifact" (Colfenor's Urn): obj.exiledWith, every exile zone
  [/^if (\w+) or more cards have been exiled with (?:this [a-z]+|~)$/, m => (num(m[1]) == null ? null : { k: 'exw_n', n: num(m[1]) })],
  // c5c34c (Negative Zone Portal): "if there are four or more creature cards exiled with this artifact": the same count, of one card type
  [/^if there are (\w+) or more (creature|artifact|land|instant|sorcery|enchantment) cards exiled with (?:this [a-z]+|~)$/, m => (num(m[1]) == null ? null : { k: 'exw_n', n: num(m[1]), type: m[2] })],
  // T211: "As long as there are four or more card types among cards exiled with this creature" (Keen-Eyed Curator): obj.exiledWith
  [/there are (\w+) or more card types among cards exiled with (?:this [a-z]+|~)$/, m => (num(m[1]) == null ? null : { k: 'exw_types', n: num(m[1]) })],
  // t326 (Happily Ever After): "there are six or more card types among permanents you control and/or cards in your graveyard": both pools together
  [/there are (\w+) or more card types among permanents you control and\/or cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'bfgy_types', n: num(m[1]) })],
  [/there are (\w+) or more card types among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_types', n: num(m[1]) })],
  [/^(?:(?:if|as long as) )?there are (\w+) or more mana values among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_mvs', n: num(m[1]) })],
  // T107: "if you have eight or more instant and/or sorcery cards in your graveyard" (Octavia, Living Thesis) is the same count
  [/^(?:(?:activate )?(?:only )?(?:if|as long as) )?(?:there are|you have) (no|fewer than \w+|\w+)(?: or more)? ((?:[a-z-]+(?: and\/or [a-z-]+)? )*?)cards in your graveyard$/, m => {
    const lt = /^fewer than /.test(m[1]), w = m[1].replace(/^fewer than /, '');   // "fewer than eight cards" (The Warring Triad)
    if (w !== 'no' && num(w) == null) return null;
    const or = / and\/or /.test(m[2]), words = m[2].trim() ? m[2].trim().split(/ and\/or | /) : [];
    return Object.assign({ k: 'gy_count', no: w === 'no', n: w === 'no' ? 0 : num(w), words, or }, lt ? { lt: true } : {});
  }],
  [/^(?:activate )?(?:only )?if there are at least (\w+) ([a-z-]+ )?(creature|land|instant|sorcery|artifact|enchantment) cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_count', n: num(m[1]), words: [m[3]].concat(m[2] ? [m[2].trim()] : []), or: false })],
  // T107: every player's graveyard: "If there are ten or more creature cards total in all graveyards" (Avatar of Woe)
  [/^(?:if|as long as) there are (\w+) or more ([a-z-]+ )?cards (?:total )?in all graveyards$/, m => (num(m[1]) == null ? null : { k: 'gy_count', n: num(m[1]), words: m[2] ? [m[2].trim()] : [], or: false, all: true })],
  [/^(?:as long as|if) an opponent has (\w+) or more cards in (?:their|his or her) graveyard$/, m => (num(m[1]) == null ? null : { k: 'opp_gy', n: num(m[1]) })],
  // T326 (Sasaya, Orochi Ascendant): "If you have seven or more land cards in your hand": cards of that type only
  [/^if you have (\w+) or more (land|creature|artifact|instant|sorcery|enchantment) cards in your hand$/, m => (num(m[1]) == null ? null : { k: 'hand', cmp: '>=', n: num(m[1]), type: m[2] })],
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
  // e2 (Churning Reservoir): "if an oil counter was removed from a permanent you controlled this turn or a permanent with an oil
  // counter on it was put into a graveyard this turn": this player's removals, any player's permanent (filter.js 'ctr_moved')
  [/^if an? ([a-z]+) counter was removed from a permanent you controlled this turn or a permanent with an? \1 counter on it was put into a graveyard this turn$/, m => ({ k: 'ctr_moved', kind: m[1] })],
  // e2 (Monument to Perfection): "if there are nine or more lands with different names among the basic, Sphere, and Locus lands you
  // control": the distinct names among your lands of those kinds (basic a supertype, the rest subtypes; filter.js 'distinct_lands')
  [/^if there are (\w+) or more lands with different names among the ((?:[a-z]+, )+and [a-z]+|[a-z]+ and [a-z]+) lands you control$/, m => {
    if (num(m[1]) == null) return null;
    return { k: 'distinct_lands', n: num(m[1]), kinds: m[2].split(/, (?:and )?| and /).map(x => x.trim()).filter(Boolean) };
  }],
  [/^if you control (\w+) or more ([a-z]+) and\/or ([a-z]+)$/, m => {
    if (num(m[1]) == null) return null;
    const sg = w => w.replace(/ves$/, 'f').replace(/ies$/, 'y').replace(/s$/, '');
    return { k: 'control_or', n: num(m[1]), a: sg(m[2]), b: sg(m[3]) };
  }],
  // "as long as you control a Desert or there is a Desert card in your graveyard" (Solitary Camel, Sidewinder Naga): either half
  [/^(?:if|as long as) you control (an? [a-z ]+?) or an? ([a-z]+) entered the battlefield under your control this turn$/, m => { const a = readText('if you control ' + m[1]), b = m[2] === 'land' ? { k: 'turn', what: 'land_entered' } : readText('if a ' + m[2] + ' entered the battlefield under your control this turn'); return a.k !== 'text' && b.k !== 'text' ? { k: 'either', parts: [a, b] } : null; }],   // Earth Rumble Wrestlers
  [/^if an aura you controlled was attached to it$/, () => ({ k: 'lki_aura_you' })],   // T326 (Dawn Evangel): as it last existed, an Aura of this ability's controller on it (603.10a; TLV.snapshot auraCtl)
  [/^if it was (enchanted|equipped)(?: or (enchanted|equipped))?$/, m => ({ k: 'lki_att', any: [m[1], m[2]].filter(Boolean) })],   // Koll, the Forgemaster: as it last existed (603.10a)
  [/^as long as enchanted (?:artifact|permanent) isn'?t a creature$/, () => ({ k: 'host_noncr' })],
  [/^(?:as long as|if) this spacecraft isn'?t a creature$/, () => ({ k: 'self_noncr' })],   // c5c34c (Romulan Bird-of-Prey: filter.js, station counters (k7d.js) without asking Game#chars)   // c5c34c (Animate Artifact: filter.js, on its printed types)
  [/^activate only if enchanted creature is (white|blue|black|red|green) and (un)?tapped$/, m => ({ k: 'and', parts: [{ k: 'host_col', c: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]] }, { k: 'host_tapped', neg: !!m[2] }] })],   // Nature's Chosen
  [/^(?:activate only )?(?:if|as long as) you control (an? [a-z]+) or there is (an? [a-z]+) card in your graveyard$/, m => { const a = readText('if you control ' + m[1]), b = readText('if there is ' + m[2] + ' card in your graveyard'); return a && b && a.k !== 'text' && b.k !== 'text' ? { k: 'either', parts: [a, b] } : null; }],
  [/^if you control a land of each basic land type and a creature of each colou?r$/, () => ({ k: 'coalition' })],   // Coalition Victory
  // T326 (Quicksilver Fountain): "if all lands on the battlefield are Islands": every player's permanents of that type have the subtype
  [/^if all (lands|creatures|artifacts|enchantments) on the battlefield are ([a-z]+?)s$/, m => ({ k: 'all_bf_sub', type: m[1].replace(/s$/, ''), sub: m[2] })],
  // c5 (Liu Bei, Lord of Shu): "as long as you control a permanent named Guan Yu, Sainted Warrior or a permanent named Zhang Fei, Fierce
  // Warrior": either name on the battlefield under your control (the names from the printed words)
  [/^(?:if|as long as) you control a permanent named (.+?) or a permanent named (.+)$/, m => ({ k: 'named_ctl', names: [m[1].trim(), m[2].trim().replace(/\.$/, '')] })],
  [/^(?:if|as long as) you control (an? [a-z +\/0-9-]+? that attacked this turn)$/, m => ({ k: 'control', clause: m[1] })],   // Warrior's Resolve (filter.js controlClause: "that attacked this turn")
  // T186: "if you control a white permanent other than that creature or Sorin" (Sorin, Ravenous Neonate's -6): neither the creature
  // the ability acted on (filter.js evalRd: ctx.last / the target picked) nor the source counts (controlClause "other than ~")
  [/^if you control (an? [a-z +\/0-9-]+?) other than (?:that creature|it) or (~|this [a-z]+|[a-z][a-z' -]*)$/, m => ({ k: 'control', clause: m[1] + ' other than ' + m[2], notThat: true })],
  [/^(?:activate only )?(?:if|as long as|when|whenever)?\s*you control (.+?)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1] })],
  // T31: "as long as you have six or more unspent mana" (Ozai, the Phoenix King): the mana in your pool now (filter.js: you.pool)
  [/^(?:if|as long as) you have (\w+) or more unspent mana$/, m => (num(m[1]) == null ? null : { k: 'pool', n: num(m[1]) })],
  // T211: "If target opponent controls more lands than you" (Tithe): the opponent this effect targeted (ctx.tpNow)
  [/^if target opponent controls more lands than you$/, () => ({ k: 'opp_more', what: 'lands', target: true })],
  // e3e415 (Psychic Transfer): "If the difference between your life total and target player's life total is 5 or less": that player's
  [/^if the difference between your life total and target player'?s life total is (\w+) or less$/, m => (num(m[1]) == null ? null : { k: 'life_diff', n: num(m[1]), target: true })],
  // T326 (Waking the Trolls): "Choose target opponent. If they control fewer lands than you, … equal to the difference" (the
  // opponent chosen as it went on the stack, ctx.tpNow; the difference: filter.js ctx.condDiff)
  [/^if they control fewer lands than you$/, () => ({ k: 'opp_more', what: 'lands', target: true, fewer: true })],
  [/^(?:if|as long as) an opponent controls more lands than you$/, () => ({ k: 'opp_more', what: 'lands' })],   // T20: "as long as" (Verge Rangers)
  // ---- devotion (700.5): "As long as your devotion to white [and red] is less than five, ~ isn't a creature" (the Gods)
  [/^as long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than (\w+)\b/, m => (num(m[3]) == null ? null : { k: 'devotion', colors: [m[1], m[2]].filter(Boolean).map(c => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' })[c]), cmp: '<', n: num(m[3]) })],
  // ---- life totals
  [/you have (\w+) or (more|less) life$/, m => (num(m[1]) == null ? null : { k: 'life', cmp: m[2] === 'more' ? '>=' : '<=', n: num(m[1]) })],
  [/^as long as an opponent has (\w+) or less life$/, m => (num(m[1]) == null ? null : { k: 'opp_life', n: num(m[1]) })],
  [/^if your life total is less than your starting life total$/, () => ({ k: 'life_start' })],
  [/^(?:as long as|if) your life total is greater than or equal to your starting life total$/, () => ({ k: 'life_start', more: 0 })],   // (t326 Happily Ever After: "if")   // Path of Bravery
  [/^as long as you have at least (\d+) life more than your starting life total$/, m => ({ k: 'life_start', more: +m[1] })],
  // ---- this turn's history
  // T20: "during any turn you attacked with a token" (Neyali, Suns' Vanguard): a token among this turn's declared attackers (Game#declare)
  [/^if you attacked with (?:a|one or more) tokens? this turn$/, () => ({ k: 'turn', what: 'attacked_token' })],
  // T326 batch 12: "during any turn you attacked with three or more creatures" (Boros Strike-Captain): this turn's declared attackers
  // of yours (Game turnLog attackedWith)
  // c5c34c (Creepy Puppeteer): "if you attacked with exactly one other creature this combat": the creatures declared as attackers
  // this combat (Game#declare combat.declared, 506.5) number exactly that many and this one
  // c5c34c (Goblin Researcher): "during any turn you attacked with this creature": the source among this turn's declared attackers of
  // yours (Game turnLog attackedWith)
  // c5c34c (Haphazard Bombardment): "if two or more permanents you don't control have an aim counter on them"
  [/^if (two|three|four) or more permanents you don'?t control have an? ([a-z]+) counters? on them$/, m => ({ k: 'opp_ctr_perms', n: num(m[1]), kind: m[2] })],
  [/^if you attacked with this creature this turn$/, () => ({ k: 'turn', what: 'attacked_src' })],
  [/^if you attacked with exactly (one|two|three) other creatures? this combat$/, m => ({ k: 'turn', what: 'atk_exact_combat', n: num(m[1]) + 1 })],
  [/^if you attacked with (two|three|four|five) or more creatures this turn$/, m => ({ k: 'turn', what: 'attacked_n', n: num(m[1]) })],
  [/^(unless|if) you attacked(?: with (?:a|one or more) creatures?)? this turn$/, m => ({ k: 'turn', what: 'attacked', neg: m[1] === 'unless' })],
  // Insubordination: "unless that creature attacked this turn", on an Aura or Equipment: the permanent it is attached to
  [/^if it didn'?t attack this turn$/, () => ({ k: 'it_attacked', neg: true })],   // c5 (Aggression: an attached Aura's "it" is its host; else the event's / target's creature)
  [/^(unless|if) (?:that|enchanted|equipped) creature attacked this turn$/, m => ({ k: 'turn', what: 'host_attacked', neg: m[1] === 'unless' })],
  [/^(?:activate only )?if a creature died this turn$/, () => ({ k: 'turn', what: 'died', n: 1 })],
  // tw (Ebondeath, Dracolich: "if a creature not named Ebondeath, Dracolich died this turn"): any player's, by name other than its own
  [/^if a creature not named (?:~|[a-z][a-z ,'-]*) died this turn$/, () => ({ k: 'turn', what: 'died', n: 1, notSelfName: true })],
  // a306 seed-66306 g24, g59 (Undead Sprinter: "You may cast this card from your graveyard if a non-Zombie creature died this turn"): any
  // player's creature not of that subtype (filter.js turn died notSub)
  [/^if a non-([a-z]+) creature died this turn$/, m => ({ k: 'turn', what: 'died', n: 1, notSub: m[1] })],
  [/^(?:if|as long as) (\w+) or more creatures died under your control this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'died', n: num(m[1]), mine: true })],   // Gimli, Mournful Avenger
  [/^if (\w+) or more creatures died this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'died', n: num(m[1]) })],
  // K8 celebration: "if / as long as two or more nonland permanents entered the battlefield under your control this turn"
  [/^(?:if|as long as) (\w+) or more nonland permanents entered the battlefield under your control this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'entered', n: num(m[1]), kinds: ['nonland permanent'] })],
  // K8 infusion: "as long as you gained life this turn" (Thornfist Striker), "unless you gained life this turn" (Tragedy Feaster)
  // T326 (Silumgar Scavenger): "if it exploited that creature" (the creature the dies trigger is about was its exploit's sacrifice: Game EXPLOIT_REC exploitedBy)
  [/^if it exploited that creature$/, () => ({ k: 'exploited_that' })],
  // T326 (Rocket Launcher): "Activate only if you've controlled this artifact continuously since the beginning of your most recent turn"
  // (summoning sickness's own test, 302.6, for any permanent: obj.sick, cleared at its controller's untap step)
  [/^(?:activate only )?if you'?ve controlled this (?:artifact|creature|permanent|land|enchantment) continuously since the beginning of your most recent turn$/, () => ({ k: 'ctl_since_turn' })],
  // T326 (Mindstorm Crown): "if you had no cards in hand at the beginning of this turn", then "If you had a card in hand" (the same
  // moment: Table#_beginTurn handAtStart)
  [/^if you had no cards in hand at the beginning of this turn$/, () => ({ k: 'hand_at_start', none: true })],
  [/^if you had a card in hand(?: at the beginning of this turn)?$/, () => ({ k: 'hand_at_start', none: false })],
  // T326 (Needlebite Trap): "if an opponent gained life this turn" (the Trap's alternative cost, Game#castable)
  [/^if an opponent gained life this turn$/, () => ({ k: 'turn', what: 'opp_gained', n: 1 })],
  // T326 (Darkblade Agent, Necromancer's Magemark): "as long as you've surveilled this turn": a surveil of 1 or more this turn
  // (effects.js scryCards' surveilledKey; surveil 0 is no event, 701.25b)
  [/^(?:if|as long as) you'?ve surveilled this turn$/, () => ({ k: 'turn', what: 'surveilled' })],
  [/^(?:activate only )?if you'?ve scried or surveilled this turn$/, () => ({ k: 'turn', what: 'scried_or_surveilled' })],   // tw (Proctor of Potential)
  [/^(if|as long as|unless) (?:you|your team) gained life this turn$/,   /* (Regna: a team of one in a free-for-all pod) */ m => ({ k: 'turn', what: 'gained', n: 1, neg: m[1] === 'unless' })],
  [/^if you(?:'ve)? gained (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'gained', n: num(m[1]) })],
  // T5: "if you've drawn more than one card this turn" (Proft's Eidetic Memory): at least that many plus one
  [/^if you'?ve drawn more than (\w+) cards? this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'drawn', n: num(m[1]) + 1 })],
  // T5: "unless you control three or more artifacts" (Tezzeret, Artifice Master's "draw two instead": the plain draw's other arm)
  [/^unless you control (.+)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1], neg: true })],
  // T5: a Siege's mode record with an intervening "if" of its own ("Mardu was chosen; if a creature died under your control this
  // turn", Barrensteppe Siege): both, each read as it is read alone
  [/^([a-z]+) (?:was |is )?chosen; (.+)$/, m => { const b = readText(m[2]); return b.k === 'text' ? null : { k: 'and', parts: [{ k: 'named_mode', mode: m[1] }, b] }; }],
  // T5: "if the amount of mana spent to cast that spell is greater than <this creature>'s power" (Liberator, Urza's Battlethopter)
  [/^if the amount of mana spent to cast (?:that|the) spell is greater than (?:this creature|[a-z][a-z' ,-]*?)'s power$/, () => ({ k: 'spent_gt_power' })],
  [/^if you lost life this way$/, () => ({ k: 'you_lost_way' })],
  // trip3 (meld, 701.42): "if you both own and control <this> and a creature / an artifact / a land named <Y>" (Gisela, Graf Rats, Urza,
  // Hanweir Battlements, Vanille), "if <this> and a creature named <Y> are attacking, and you both own and control them" (Mishra), with
  // Titania's "there are four or more land cards in your graveyard and …" before it (filter.js 'meld_pair')
  [/^if you both own and control (?!.* named .* named ).+? and an? (creature|artifact|land) named (.+)$/, (m, t, text) => ({ k: 'meld_pair', kind: m[1], partner: (/ named (.+)$/i.exec(String(text).trim().replace(/\.$/, '').replace(/, exile them\b.*$/i, '')) || [])[1] || m[2] })],
  [/^if .+? and a creature named (.+?) are attacking, and you both own and control them$/, (m, t, text) => ({ k: 'meld_pair', kind: 'creature', attacking: true, partner: (/ named (.+?) are attacking/i.exec(String(text)) || [])[1] || m[1] })],
  [/^if (there are (?:\w+) or more land cards in your graveyard) and you both own and control .+? and an? (creature|artifact|land) named (.+)$/, (m, t, text) => { const a = readText('if ' + m[1]); return a && a.k !== 'text' ? { k: 'both', parts: [a, { k: 'meld_pair', kind: m[2], partner: (/ named (.+)$/i.exec(String(text).trim().replace(/\.$/, '')) || [])[1] || m[3] }] } : null; }],   // T212: Mister Negative (effects.js exchange sets ctx.lostWay)
  [/^if an opponent lost life this turn$/, () => ({ k: 'turn', what: 'opp_lost', n: 1 })],
  [/^if an opponent lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'opp_lost', n: num(m[1]) })],
  [/^if a player lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'player_lost', n: num(m[1]) })],
  [/^if you (?:didn'?t|haven'?t) (?:lose|lost) life this turn$/, () => ({ k: 'turn', what: 'lost_none' })],
  [/^if you (?:haven'?t|didn'?t) cast a spell this turn$/, () => ({ k: 'turn', what: 'no_spell' })],
  [/^if you haven'?t added mana with this ability this turn$/, () => ({ k: 'turn', what: 'ability_mana_none' })],   // T115 (Carpet of Flowers)
  // P29: "if you've cast another spell this turn" (Sage of the Skies), "if you've cast two or more other spells this turn",
  // "if you've cast a noncreature spell this turn": the caster's own spells this turn (Game#cast castLog; the spell itself counts as cast)
  // T20: "as long as you've cast a spell this turn" (Fortune Teller's Talent): the caster's own spells this turn, one or more
  [/^(?:if|as long as) you'?ve cast a spell this turn$/, () => ({ k: 'turn', what: 'spells', n: 1 })],
  // T326 (Prairie Dog): "if you haven't cast a spell from your hand this turn": none of this turn's casts came from the hand (castLog from)
  [/^if you haven'?t cast a spell from your hand this turn$/, () => ({ k: 'turn', what: 'cast_hand_none' })],
  // trip3 (Sift Through Sands): "if you've cast a spell named Peer Through Depths and a spell named Reach Through Mists this turn" (castLog)
  [/^if you'?ve cast a spell named ([a-z ,'-]+?) and a spell named ([a-z ,'-]+?) this turn$/, m => ({ k: 'turn', what: 'cast_names', names: [m[1], m[2]] })],
  [/^(?:activate only )?if you'?ve cast another spell this turn$/, () => ({ k: 'turn', what: 'spells_other', n: 1 })],
  [/^(?:activate only )?if you'?ve cast an? ([a-z ]+?) spell this turn$/, m => ({ k: 'turn', what: 'cast_kind', kind: m[1] })],
  // T23: "As long as you've cast two or more noncreature spells this turn" (Lyse Hext): N or more of that kind (castLog)
  [/^(?:activate only )?(?:if|as long as) you'?ve cast (\w+) or more ([a-z]+) spells this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'cast_kind', kind: m[2], n: num(m[1]) })],
  [/^(?:activate only )?if you created a token this turn$/, () => ({ k: 'turn', what: 'token' })],
  [/^(?:if|as long as) you'?ve committed a crime this turn$/, () => ({ k: 'turn', what: 'crime' })],   // Omenport Vigilante, Slickshot Vault-Buster (Game crimeKey)
  [/^if you put a lore counter on (?:this saga|~) this turn$/, () => ({ k: 'lore_this_turn' })],
  [/^if the exiled creature was an? ([a-z]+)$/, m => ({ k: 'cost_exiled_sub', sub: m[1] })],   // T326 (Soul Exchange: read/cost.js exile_bf, Game#cast obj.exiledFor)
  [/^if it has (\w+) or more colou?red mana symbols in its mana cost$/, m => (num(m[1]) == null ? null : { k: 'last_pips', n: num(m[1]) })],   // T326 (Omnath, Locus of All: the looked-at card, ctx.last)
  [/^if they were attacked this turn by an? ([a-z]+) you controlled$/, m => ({ k: 'lost_attacked_by_sub', sub: m[1] })],   // T326 (Ramses; Game#attack turnLog attackedBySub, the player_lost event's player)
  [/^(?:if )?your life total is greater than or equal to the last noted life total for (?:this enchantment|~)$/, () => ({ k: 'noted_life' })],   // T326 (Sigarda's Splendor; obj.notedLife)   // T326 (Summon: Brynhildr; Game#_lore src.loreTid)
  [/^(?:if|as long as) (?:it|this creature|~|ratonhnhak\S+ton) has(?:n'?t| not) dealt damage yet$/, () => ({ k: 'never_dealt' })],   // (T326: Ratonhnhaké꞉ton, a name the ~ swap misses: its U+A789 letter)
     // Karakyk Guardian, Palladia-Mors (Game dealtKey: set by any damage it deals, cleared as it enters)
  [/^(?:if|as long as) enchanted land is an? (basic )?([a-z]+)$/, m => ({ k: 'host_is', basic: !!m[1], sub: m[2] })],   // Goblin Caves, Goblin Shrine: the Aura's land
  [/^if it shares a card type with the exiled card$/, () => ({ k: 'shares_exiled' })],
  // T326 (Holistic Wisdom): "… if it shares a card type with the card exiled this way": the cost's exiled card (ctx.exiledWay; Game#activate exile_card)
  [/^if it shares a card type with the card exiled this way$/, () => ({ k: 'shares_way' })],
  // T326 (Amareth, the Lustrous): "look at the top card of your library. If it shares a card type with that permanent": the top
  // card against the permanent the trigger's event is about
  [/^if it shares a card type with that (?:permanent|creature|card)$/, () => ({ k: 'shares_evt_top' })],   // Cemetery Gatekeeper, Cemetery Protector: the card its enters ability exiled (read/exile.js marks: exiledWith)
  [/^if you had a land enter the battlefield under your control this turn$/, () => ({ k: 'turn', what: 'land_entered' })],
  // online 24 Dec (Zimone, All-Questioning): "if a land entered the battlefield under your control this turn and you control a prime
  // number of lands"
  [/^if a land entered the battlefield under your control this turn and you control a prime number of lands$/, () => ({ k: 'and', parts: [{ k: 'turn', what: 'land_entered' }, { k: 'prime_lands' }] })],
  // T31: "as long as an artifact entered the battlefield under your control this turn" (Sentinel Sarah Lyons), "if you had a creature
  // enter …": Game#move enteredLog ("another creature": the P33 'entered' reading below, Saddled Rimestag)
  [/^(?:if|as long as) you had (an?) (creature|artifact) enter the battlefield under your control this turn$/, m => ({ k: 'turn', what: 'entered_kind', type: m[2], other: false })],
  // online b35 (Nimble Trapfinder): "if you had another Cleric, Rogue, Warrior, or Wizard enter the battlefield under your control this
  // turn": a creature of one of those types, not this one (Game#move enteredLog subs, as it entered)
  [/^(?:if|as long as) you had (another|an?) ((?:[a-z]+, )*[a-z]+,? (?:or|and\/or) [a-z]+|[a-z]+) enter the battlefield under your control this turn$/, m => { const subs = m[2].split(/,? (?:or|and\/or) |, /).map(s => s.trim()).filter(Boolean); const RF = require('./filter'); if (!subs.every(s => RF.isSub(s))) return null; return { k: 'turn', what: 'entered_kind', type: 'creature', subs, other: m[1] === 'another' }; }],
  // trip3 (Summoning Trap): its alternative cost's condition (Table#counter oppCounteredCrKey)
  [/^if a creature spell you cast this turn was countered by a spell or ability an opponent controlled$/, () => ({ k: 'turn', what: 'opp_countered_cr' })],
  // trip3 (Cobra Trap): its alternative cost's condition (Game#destroy oppDestroyedNcKey)
  [/^if a noncreature permanent under your control was destroyed this turn by a spell or ability an opponent controlled$/, () => ({ k: 'turn', what: 'opp_destroyed_nc' })],
  // trip3 (Tunnel Tipster): "if a face-down creature entered the battlefield under your control this turn" (Game#move enteredLog fd)
  [/^(?:if|as long as) a face-down creature entered the battlefield under your control this turn$/, () => ({ k: 'turn', what: 'entered_kind', type: 'creature', faceDown: true, other: false })],
  [/^(?:if|as long as) an? (creature|artifact) entered the battlefield under your control this turn$/, m => ({ k: 'turn', what: 'entered_kind', type: m[1], other: false })],
  [/^(?:if|as long as) another creature with flying entered the battlefield under your control this turn$/, () => ({ k: 'turn', what: 'entered_kind', type: 'creature', other: true, fly: true })],   // t326 (Flying Drone: Game#move enteredLog fly, as it entered)
  [/^if an opponent had an? (creature|artifact) enter the battlefield under their control this turn$/, m => ({ k: 'turn', what: 'entered_kind', type: m[1], other: false, opp: true })],   // T326 (Baloth Cage Trap)
  // e2 (Master's Manufactory): "if this artifact or another artifact entered the battlefield under your control this turn": the same (it is one)
  [/^(?:if|as long as) this (creature|artifact) or another \1 entered the battlefield under your control this turn$/, m => ({ k: 'turn', what: 'entered_kind', type: m[1], other: false })],
  // T82: "as long as you've sacrificed a nontoken permanent this turn" (Evendo Brushrazer): Game#sacrifice's sacTurn (nontoken: its non-token words)
  [/^(?:if|as long as) you(?:'ve| have)? sacrificed an? (nontoken )?([a-z]+) this turn$/, m => (m[1] ? { k: 'turn', what: 'sacrificed', word: m[2], nontoken: true } : { k: 'turn', what: 'sacrificed', word: m[2] })],
  [/^(?:if|as long as) you(?:'ve| have) rolled an? (\d+) this turn$/, m => ({ k: 'turn', what: 'rolled_face', n: +m[1] })],   // c5 (Eelectrocute): a die of yours showed it this turn (effects.js rollDiceN diceTurn.faces)
  [/^if (no|one or more) permanents left the battlefield this turn$/, m => ({ k: 'turn', what: 'left_any', neg: m[1] === 'no' })],   // Sarevok, Deathbringer
  [/^if you sacrificed one or more ([a-z]+?)s this turn$/, m => ({ k: 'turn', what: 'sacrificed', word: m[1] })],   // Sawblade Skinripper
  // ---- coin flips (one flip per resolution, filter.js flipCoins; "flip until you lose" stops at two wins)
  // T211: "that player flips a coin. If they lose the flip, counter that spell" (Planar Chaos): the player the event is about flips
  [/^if they (win|lose) the flip$/, m => ({ k: 'flip', win: m[1] === 'win', who: 'that' })],
  [/^(?:flip a coin\. )?(?:if|when) you (win|lose) (?:the|a|that) (?:coin )?flip$/, m => ({ k: 'flip', win: m[1] === 'win' })],
  // T326 (Goblin Kites): "Flip a coin at the beginning of the next end step. If you lose the flip, …": the flip then (effects.js runList delays the branch)
  [/^flip a coin at the beginning of the next end step\. if you (win|lose) the flip$/, m => ({ k: 'flip', win: m[1] === 'win', lateEnd: true })],   // (e2 Breeches, the Blastmaker: "When you lose the flip", the same as "if")
  [/^(?:flip a coin\. )?if you win (one|two|three) or more (?:coin )?flips$/, m => ({ k: 'flip', win: true, n: num(m[1]) })],
  // T326 (Two-Headed Giant): "flip two coins. If both coins come up heads / tails": two flips, no call (filter.js ctx.coins2)
  [/^while you'?re activating a craft ability$/, () => ({ k: 'crafting' })],   // e2 (Market Gnome): exiled paying your craft cost (Game evt.crafting)
  [/^if you win all the flips$/, () => ({ k: 'flip', win: true })],
  // T326 (Molten Sentry): "flip a coin. If the coin comes up heads, … If it comes up tails, …": an uncalled flip (705.2: nobody wins or
  // loses it), heads or tails (filter.js flip face; flipCoins noCall)
  [/^if (?:the coin|it) comes up (heads|tails)$/, m => ({ k: 'flip', win: m[1] === 'heads', face: m[1] })],   // e2 (Squee's Revenge: flip until a loss or the chosen number)
  [/^(?:flip two coins\. )?if both coins come up (heads|tails)$/, m => ({ k: 'coins2', heads: m[1] === 'heads' })],
  // ---- connive and its kin: the card the discard just before took
  // P46: "if a land card is milled this way", "if at least one Zombie card is milled this way": the cards the mill before it took (ctx.milled)
  // T211: "If it has mana value less than the sacrificed permanent's mana value" (Anchor to Reality): the card the step before
  // handled (ctx.last) against the permanent sacrificed to pay the cost (as sac_was finds it)
  [/^if it has mana value less than the sacrificed permanent'?s mana value$/, () => ({ k: 'mv_lt_sac' })],
  // T211: "If cards with at least six different mana values are revealed this way" (Atemsis): the cards the reveal before it showed
  [/^if cards with at least (\w+) different mana values are revealed this way$/, m => (num(m[1]) == null ? null : { k: 'rev_mvs', n: num(m[1]) })],
  // T211: "If the player mills at least one creature card this way" (Anowon): the same record (ctx.milled)
  [/^if (?:the|that) player mills (?:at least one|an?) ([a-z ,-]+?) card this way$/, m => (require('./discard').cardKind(m[1]) ? { k: 'milled', kind: m[1] } : null)],
  // T326 (Sparring Dummy): "You may put a land card milled this way into your hand": the data files the noun as the condition
  [/^an? ([a-z ,-]+?) card milled this way$/, m => (require('./discard').cardKind(m[1]) ? { k: 'milled', kind: m[1] } : null)],
  [/^if a card with the chosen name (?:is|was) milled this way$/, () => ({ k: 'milled', named: true })],   // T300 (Predict): the name the ability chose (read/choose.js card_name: ctx.chosenName)
  [/^if (?:at least one |an? )([a-z ,-]+?) card (?:is|was) milled this way$/, m => (require('./discard').cardKind(m[1]) ? { k: 'milled', kind: m[1] } : null)],
  // (T326 Aether Rift: "If you discard a creature card this way", the present tense)
  [/^if you discard(?:ed)? an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card(?: this way)?$/, m => ({ k: 'discarded', neg: !!m[1], type: m[2] || null })],
  [/^if (?:that player|they) discards? an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card this way$/, m => ({ k: 'discarded', neg: !!m[1], type: m[2] || null })],   // t326 (Lumengrid Augur: the target player's discard of the step before, ctx.discarded)
  // T326: "If the discarded card was an artifact card" (Leonardo da Vinci), "a Zombie card" (Necromancer's Stockpile): the card the
  // step before (or the cost) discarded, of that kind (read/discard.js cardKind; filter.js 'discarded' rd.kind)
  [/^if the discarded card was an? ([a-z][a-z ]*?) card$/, m => { const kind = require('./discard').cardKind(m[1]); return kind && Object.keys(kind).length ? { k: 'discarded', last: true, kind } : null; }],
  [/^(?:then )?if an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card was discarded this way$/, m => ({ k: 'discarded', neg: !!m[1], type: m[2] || null })],   // T300 (Mog, Moogle Warrior): any player's discard of the step before (ctx.discarded)
  // ---- whose turn, designations
  // T23 (Verity Circle, Rhoda): "if it isn't being declared as an attacker": the becomes_tapped event was not the tap of the
  // attack declaration (Game#declare passes declared to Game#tappedNow)
  [/^if (?:it|that creature) (is|isn'?t) being declared as an attacker$/, m => ({ k: 'tap_declared', neg: m[1] !== 'is' })],
  // T23 (Preacher of the Schism): "while you have the most life or are tied for most life": no living player has more
  [/^(?:if|while|as long as) you have the most life or are tied for (?:the )?most life$/, () => ({ k: 'most_life' })],
  // T23 (Syr Vondam, Sunstar Exemplar): "When ~ dies or is put into exile while its power is 4 or greater": the creature as it
  // last existed on the battlefield (603.10a, Game#move lastPower), or as it is while still there
  [/^while its power is (\w+) or (greater|less)$/, m => (num(m[1]) == null ? null : { k: 'lk_power', n: num(m[1]), op: m[2] === 'less' ? '<=' : '>=' })],
  // T23 (Dowsing Dagger): "while equipped" as the data's condition of "Equipped creature gets +2/+1": this Equipment is attached
  [/^while (?:equipped|attached)$/, () => ({ k: 'src_attached' })],
  // T23 (Izzet Generatorium): "Activate only if you've paid or lost four or more {E} this turn" (Game#energyLostNow)
  [/^(?:activate only )?if you'?ve paid or lost (\w+) or more \{e\} this turn$/, m => (num(m[1]) == null ? null : { k: 'energy_lost', n: num(m[1]) })],
  // T23 (Wild-Magic Sorcerer): "the first spell you cast from exile each turn" as the condition of a spell grant: not a gate but
  // the spells it covers, read by the grant itself (read/grant_keyword.js spell_kw `spell.first`, Game#spellFits); filter.js
  // answers it only for a source whose grant read it that way
  [/^the first spell you cast(?: from (?:exile|your hand|your graveyard))? each turn$/, () => ({ k: 'first_spell_scope' })],
  [/^the first spell you cast each turn that mana from a treasure was spent to cast$/, () => ({ k: 'first_spell_scope', treasure: true })],   // T180 (Rain of Riches: spell.treasureFirst)
  // T23 (Blacksmith's Talent): "During your turn; Class is level 3" — a Class level's static (Game#active gates it by
  // rec.minLevel) with its own condition: the level as well (the permanent's level now), then the condition's own words
  [/^level (\d+) or higher$/, m => ({ k: 'class_level', n: +m[1] })],
  [/^class is level (\d+)(?: or higher)?$/, m => ({ k: 'class_level', n: +m[1] })],   // mix10 (Blacksmith's Talent): a level line's trigger, its whole condition
  // online 24 Dec (Gossip's Talent: "Class is level 2 or higher; whenever you attack", "Class is level 3; deals combat damage to a
  // player"): the level, then words that only restate the trigger's own head (the trigger reader heard that already)
  [/^class is level (\d+)(?: or higher)?; (?:(?:whenever|when) [a-z ,']+|deals? (?:combat )?damage to (?:a player|an opponent|one or more players))$/, m => ({ k: 'class_level', n: +m[1] })],   // T215: a Class level's own line (Bard Class): the source's level
  [/^(.+); class is level (\d+)(?: or higher)?$/, m => (readText(m[1]).k === 'text' ? null : { k: 'with_level', text: m[1], n: +m[2] })],
  [/^(?:during|as long as it'?s|if it'?s) your turn$/, () => ({ k: 'your_turn' })],
  [/^dealt damage by an attacking creature$/, () => ({ k: 'evt_by_attacking' })],   // c5c34c (Glyph of Life: the granted "is dealt damage" trigger's event, filter.js)
  [/^unless they control a commander$/, () => ({ k: 'pl_unless', cmdr: true, neg: true })],
  [/^unless they control (\w+) or more basic lands$/, m => (num(m[1]) == null ? null : { k: 'pl_unless', basics: num(m[1]), neg: true })],   // trip3 (Furnace Punisher: the upkeep's player)   // Crimson Honor Guard (the player the trigger is about)
  [/^unless they have exactly (\w+) or exactly (\w+) cards in hand$/, m => (num(m[1]) == null || num(m[2]) == null ? null : { k: 'pl_unless', hand: [num(m[1]), num(m[2])], neg: true })],   // Skullcage
  [/^unless it'?s your turn$/, () => ({ k: 'your_turn', neg: true })],
  [/^if it'?s an opponent'?s turn$/, () => ({ k: 'your_turn', neg: true })],   // e3e415 (Discordant Spirit): any turn but yours
  // e3e415 (Erg Raiders, on your own end step): "unless it came under your control this turn": the source has not been under your
  // control continuously since your turn began (302.6, obj.sick), read only on your own turn
  [/^unless it came under your control this turn$/, () => ({ k: 'self_new_ctl', neg: true })],
  // T326: "This spell costs {2} less to cast during your end step" (Closing Statement): your turn, its end step (filter.js)
  [/^during your end step$/, () => ({ k: 'your_step', step: 'end' })],
  [/^if (?:a creature|one or more creatures) (?:is|are) attacking you$/, () => ({ k: 'attacked_you' })],   // Heroic Return's cost: an attacker sent at you (planeswalkers aside)
  [/you'?re not the monarch|you aren'?t the monarch/, () => ({ k: 'monarch', who: 'not_you' })],
  [/an opponent is the monarch/, () => ({ k: 'monarch', who: 'opp' })],
  [/you'?re the monarch|you are the monarch/, () => ({ k: 'monarch', who: 'you' })],
  [/city'?s blessing/, (m, t) => ({ k: 'blessing', neg: /^unless\b/.test(t) })],
  [/^(?:if|as long as|unless) you have an enduring story$/, (m, t) => ({ k: 'story', neg: /^unless\b/.test(t) })],   // T10 storied (Game#storyCheck)
  [/^(?:if |as long as )?you (don'?t )?have a full party$/, m => ({ k: 'party', neg: !!m[1] })],   // (mix211 g40, The Destined Thief: "If you don't have a full party", the other arm)
  [/^(?:if|as long as) you'?ve completed a dungeon$/, () => ({ k: 'dungeon' })],
  [/^(?:if|as long as) you'?ve visited an attraction this turn$/, () => ({ k: 'attraction_visited' })],
  [/^for as long as that attraction is on the battlefield, whenever you visit it$/, () => ({ k: 'attraction_visited' })],   // trip3 (Myra the Magnificent): never (read/attraction.js)   // trip3 (Soul Swindler): no player has an Attraction (read/attraction.js): false
  [/^if you haven'?t completed (lost mine of phandelver|tomb of annihilation|dungeon of the mad mage|undercity)$/, m => ({ k: 'dungeon', name: m[1], neg: true })],   // P26f (Acererak)
  [/^if x is (\w+) or (more|less)$/, m => (num(m[1]) == null ? null : { k: 'x', cmp: m[2] === 'more' ? '>=' : '<=', n: num(m[1]) })],
  // P33 for P44d's attack conditions (read/restriction.js condOf hands its words here as "if …"): Lupine Prototype, Bontu the
  // Glorified, Sab-Sunen, Pipsqueak, Slumbering Dragon, Ketramose
  [/^if a player has no cards in hand$/, () => ({ k: 'any_hand_empty' })],
  [/^if each player has no cards in hand$/, () => ({ k: 'any_hand_empty', every: true })],   // e3 (Howltooth Hollow): every living player's hand empty
  [/^if a creature (?:you control died|died under your control) this turn$/, () => ({ k: 'turn', what: 'died_yours' })],
  [/^if a modified creature (?:you control died|died under your control) this turn$/, () => ({ k: 'turn', what: 'died_yours_mod' })],   // T300: modified as it died (700.9; Game#move turnLog died .mod)
  // P53 revolt: "if / as long as a permanent left the battlefield under your control this turn" (Game#move leftKey)
  [/^(?:if|as long as) a permanent (?:you controlled )?left the battlefield under your control this turn$/, () => ({ k: 'turn', what: 'left_yours' })],
  [/^(?:if|as long as) you'?ve rolled (\w+) or more dice this turn$/, m => (num(m[1]) == null ? null : { k: 'dice_turn', n: num(m[1]) })],   // trip3 (The Space Family Goblinson: Game diceTurn, this player's dice this turn)
  // P53c converge: "if its mana value / power is less than or equal to the number of colors of mana spent to cast this spell"
  // (Prismatic Ending, Exert Influence): the one target against the spell's colours spent (filter.js evalRd spent_cmp)
  // T140: the object's power / toughness / mana value against a count or another object's stat: "if its mana value is less than
  // or equal to the number of Allies you control" (Agadeem Occultist), "if its power is less than or equal to the number of
  // Soldiers on the battlefield" (Unified Strike), "if its mana value is equal to 1 plus the number of soul counters on this
  // enchantment" (Obscura Ascendancy), "if its power is less than or equal to the sacrificed creature's power" (Desperate Plea).
  // The amount is read by filter.quantity in play (filter.js evalRd stat_q: an amount it cannot read is null -> unread).
  [/^if (its|that creature'?s|that card'?s) (power|toughness|mana value) is (less than or equal to|greater than or equal to|less than|greater than|equal to) (?!the number of colou?rs of mana spent)((?:\w+ plus )?the number of .+|the sacrificed creature'?s (?:power|toughness))$/, m => ({ k: /^the sacrificed/.test(m[4]) ? 'sac_stat_q' : 'stat_q', who: /^that creature/.test(m[1]) ? 'that' : 'it', stat: m[2] === 'mana value' ? 'mv' : m[2], cmp: { 'less than or equal to': '<=', 'greater than or equal to': '>=', 'less than': '<', 'greater than': '>', 'equal to': '=' }[m[3]], of: m[4] })],
  // T326: "return target artifact card … if its mana value is less than or equal to their total power" (Vulpine Harvester: "whenever
  // one or more Phyrexians you control attack"): the total power of the attacking creatures the trigger is about (amount.js atkSubjPower)
  [/^if its mana value is less than or equal to their total power$/, () => ({ k: 'stat_q', who: 'it', stat: 'mv', cmp: '<=', of: 'their total power' })],
  [/^if its (mana value|power) is less than or equal to the number of colou?rs of mana spent to cast this spell$/, m => ({ k: 'spent_cmp', stat: m[1] === 'power' ? 'power' : 'mv' })],
  // c5c34c (Thijarian Witness: "Whenever another creature dies, if it was attacking or blocking alone, …"): the dead creature's last known
  // attack / block (Game#move lastAttacking / lastBlocking) as the only attacker declared / only blocker declared this combat (506.5)
  [/^if it was attacking or blocking alone$/, () => ({ k: 'was_alone' })],
  // P53c void: "if / unless / as long as a nonland permanent left the battlefield this turn or a spell was warped this turn"
  // (any player's: Game#move table.leftNonland; a warp cast: Game#cast table.warped)
  // T211: "if Void's condition is not met" (Decode Transmissions: the plain half of a Void "instead")
  [/^if void'?s condition is not met$/, () => ({ k: 'turn', what: 'void', neg: true })],
  [/^(if|unless|as long as) a nonland permanent left the battlefield this turn or a spell was warped this turn$/, m => ({ k: 'turn', what: 'void', neg: m[1] === 'unless' })],
  [/^if it has an? (even|odd) number of counters on it$/, m => ({ k: 'counters', who: 'self', kind: null, parity: m[1] })],
  // T242: "draw a card if that creature has a +1/+1 counter on it" (Marcus, Mutant Mayor): the object the ability is about, one
  // or more (FLOW 35 also knows these words, for a mana ability's own counter; READ answers first)
  [/^if that creature has an? ([a-z+\/0-9-]+) counter on it$/, m => ({ k: 'counters', who: 'it', kind: m[1], cmp: '>=', n: 1 })],
  [/^if (?:he|she) has an? ([a-z+\/0-9-]+) counter on (?:him|her)$/, m => ({ k: 'counters', who: 'self', kind: m[1], cmp: '>=', n: 1 })],
  // "if a player was dealt 6 or more combat damage this turn" (Sidequest: Play Blitzball): any player's combat damage taken this
  // turn (Game#noteDealt you.cmbN)
  [/^if a player was dealt (\w+) or more combat damage this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'pl_cmb', n: num(m[1]) })],   // (here, not in READ_TAIL: WORDS 108 "if a …" would hold it)
  // P33b: exact wordings an older catch-all (WORDS 108, "if a …") would otherwise hold: "if a Bird, Frog, Otter, or Rat entered
  // the battlefield under your control this turn" (Lilypad Village), "if a non-Skeleton creature died under your control this
  // turn" (Cult Conscript), "if a card left your graveyard this turn" (Essence Anchor)
  [/^if an? ([a-z]+) entered the battlefield under your control this turn$/, (m, t, raw) => entered(1, m[1], raw)],   // one kind (Avengers Assemble!'s second half)
  [/^(?:activate only )?if an? ([a-z]+(?:, [a-z]+)*,? or [a-z]+) entered the battlefield under your control this turn$/, (m, t, raw) => entered(1, m[1], raw)],
  [/^(?:activate only )?if an? non-?([a-z]+) creature died under your control this turn$/, m => ({ k: 'turn', what: 'died_yours_non', sub: m[1] })],
  [/^(?:activate only )?if (?:a card|(\w+) or more cards) left your graveyard this turn$/, m => (m[1] && num(m[1]) == null ? null : { k: 'turn', what: 'left_gy', n: m[1] ? num(m[1]) : 1 })],
  // T167: "If a graveyard has twenty or more cards in it" (Visions of Beyond): any player's graveyard, not the caster's (the data's metric)
  [/^(if|unless) a graveyard has (\w+) or more cards in it$/, m => (num(m[2]) == null ? null : Object.assign({ k: 'any_gy', n: num(m[2]) }, m[1] === 'unless' ? { neg: true } : {}))],   // (T326 unless: Nightmares and Daydreams' draw)
  // T117: more wordings the WORDS 108 catch-all ("if a …") held as read while filter.js answered null (a gap in play):
  // "if a permanent you controlled left the battlefield this turn" (Lulu, Loyal Hollyphant; Vrock; Minthara), "if a creature
  // left the battlefield under your control this turn" / "if a creature you controlled left …" (Tale of Momo: Game#move turnLog('left'))
  [/^(?:if|as long as) a permanent you controlled left the battlefield this turn$/, () => ({ k: 'turn', what: 'left_yours' })],
  [/^(?:if|as long as) an? (creature|artifact|enchantment|land) (?:you controlled left the battlefield|left the battlefield under your control) this turn$/, m => ({ k: 'turn', what: 'left_yours', kind: m[1] })],
  // "if a graveyard has twenty or more cards in it" (Visions of Beyond, Jace, the Perfected Mind), "if a library has twenty or
  // fewer cards in it" (Shelldock Isle): any player's (zone_any, as "as long as a library has …")
  [/^(?:activate only )?if a (graveyard|library) has (\w+) or (more|fewer) cards in it$/, m => (num(m[2]) == null ? null : { k: 'zone_any', zone: m[1], cmp: m[3] === 'fewer' ? '<=' : '>=', n: num(m[2]) })],
  // "if a player controls no creatures" (Sothera, the Supervoid): any living player, you included
  [/^if a player controls no (creatures|lands|artifacts|enchantments)$/, m => ({ k: 'any_none', what: m[1].slice(0, -1) })],
  // the opponents' turn memory: "if a creature died under an opponent's control this turn" (Sidequest: Hunt the Mark), "if a
  // creature entered the battlefield under an opponent's control this turn" (Lictor), "if a player other than you lost life
  // this turn" (Ludevic, Necro-Alchemist: every other player is an opponent at this table)
  [/^if a creature died under an opponent'?s control this turn$/, () => ({ k: 'turn', what: 'died_opp' })],
  [/^if an? (creature|artifact|enchantment|land|planeswalker|permanent) entered the battlefield under an opponent'?s control this turn$/, m => ({ k: 'turn', what: 'entered_opp', kind: m[1] })],
  // T326: "if an opponent had two or more creatures enter the battlefield under their control this turn" (Whiplash Trap): one
  // opponent's own count this turn (n)
  // c5c34c (Permafrost Trap): "if an opponent had a green creature enter the battlefield under their control this turn": of that colour
  [/^if an opponent had an? (white|blue|black|red|green) creature enter the battlefield under their control this turn$/, m => ({ k: 'turn', what: 'entered_opp', kind: 'creature', colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]] })],
  [/^if an opponent had (\w+) or more (creature|artifact|enchantment|land|planeswalker|permanent)s enter the battlefield under their control this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'entered_opp', kind: m[2], n: num(m[1]) })],
  [/^if a player other than you lost life this turn$/, () => ({ k: 'turn', what: 'opp_lost', n: 1 })],
  // "if a creature card left your graveyard this turn" (Syrix, Carrier of the Flame): leftGy of that card type
  [/^if an? (creature|artifact|enchantment|land|instant|sorcery) card left your graveyard this turn$/, m => ({ k: 'turn', what: 'left_gy', n: 1, kind: m[1] })],
  // "if a land you controlled was put into a graveyard from the battlefield this turn" (The Lady of Otaria): gyBf of this seat
  [/^if an? (artifact|creature|enchantment|land|planeswalker) you controlled was put into a graveyard from the battlefield this turn$/, m => ({ k: 'turn', what: 'gy_bf', kinds: [m[1]] })],
  // "if a creature card in your graveyard has flying" (Bleeding Effect): one keyword per sentence
  [/^if a creature card in your graveyard has (flying|first strike|double strike|deathtouch|haste|hexproof|indestructible|lifelink|menace|reach|trample|vigilance|defender)$/, m => ({ k: 'gy_kw', kw: m[1] })],
  // "If a land card is discarded this way" (Lord Windgrace): the discard just before it, as "if you discarded a land card"
  [/^if an? (non)?(land|creature|artifact|instant|sorcery|enchantment)? ?card is discarded this way$/, m => ({ k: 'discarded', neg: !!m[1], type: m[2] || null })],
  // c5c34c (Rowdy Crew): "If two cards that share a card type are discarded this way": the discard just before it (ctx.discarded)
  [/^if two cards that share a card type are discarded this way$/, () => ({ k: 'discarded', shareType: 2 })],
  // e3 (All Good Things...): "If all cards exiled with this Saga share a card type": the cards this permanent exiled (obj.exiledWith)
  [/^if all cards exiled with (?:this saga|this enchantment|this permanent|~) share a card type$/, () => ({ k: 'xw_share' })],
  [/^(?:then )?if there are no cards exiled with (?:this saga|this enchantment|this permanent|this artifact|~)$/, () => ({ k: 'xw_none' })],   // e3 (Search the City): filter.js
  // T128: "If that creature was green or white" (Gloomlance), "If that creature was blue or black" (Gloomwidow's Feast): the
  // colour of the creature the effect before it was about, as it last existed (filter.js evalRd 'is'). WORDS 10 held these as
  // read while its evaluator compared the words with subtypes / card types only (false for a colour: a silent wrong answer)
  [/^if (?:that creature|it) (?:is|was) ((?:white|blue|black|red|green)(?:(?:,| or|, or) (?:white|blue|black|red|green))*)$/, m => ({ k: 'is', who: 'it', alts: m[1].split(/,? or |, /).map(w => [w.trim()]), neg: false })],
  // T128: "If a card with the chosen name was milled this way" (Foreshadow, Predict, Lammastide Weave), "… is revealed this way"
  // (Isperia the Inscrutable): the cards the step before took (effects.js ctx.milled / ctx.revealed) against the name the
  // choose step just named (ctx.chosenName); no name chosen: no card has it
  [/^if a card with the chosen name (?:is|was) (milled|revealed) this way$/, m => ({ k: 'named_way', rec: m[1] })],
  [/^if there are (\w+) or more cards in exile$/, m => (num(m[1]) == null ? null : { k: 'exile_count', n: num(m[1]) })],  // P33g: "if a creature you control has first strike" (Odric, Lunarch Marshal; Concerted Effort; WORDS 108 holds it); protection / landwalk name
  // a family and stay unread. Odric's "The same is true for flying" is NOT read here: the same words on Animus of Predation,
  // Cairn Wanderer and Soulflayer mean another condition (the cards exiled with it / in graveyards), so the words alone can't say
  [/^if a creature you control has (flying|fear|first strike|double strike|trample|vigilance|deathtouch|haste|hexproof|indestructible|lifelink|menace|reach|skulk|shroud|landwalk|protection)$/, m => ({ k: 'ctl_kw', kw: m[1] })],
  // P33g: "If a Rat is attacking" (Charging Hooligan): an attacking creature of that subtype, any player's (WORDS 108 holds it)
  [/^if an? ([a-z]+) is attacking$/, (m, t, raw) => (nameWord(m[1], raw) ? { k: 'sub_attacking', sub: m[1] } : null)],
  // P33h 'this way' records (WORDS 49 held these words, F.condition answered null): "If a permanent's ability is countered this
  // way, destroy that permanent" (Green Slime, Teferi's Response; effects.js counterItem ctx.counteredAb: the countered
  // ability's source, a permanent on the battlefield; read/destroy.js form 'countered' destroys it)
  [/^if a permanent'?s ability is countered this way$/, () => ({ k: 'way', v: 'countered_ab' })],
  // "If a creature you controlled was destroyed this way" (Demonic Junker), "If a permanent you controlled or a token was
  // destroyed this way" (Break the Spell): who controlled it as it was destroyed (destroy's ctx.diedCtl, 603.10a)
  [/^if an? (creature|permanent|artifact|enchantment|land) you controlled( or a token)? was destroyed this way$/, m => ({ k: 'way', v: 'died', kind: require('./discard').cardKind(m[1]), yours: true, orToken: !!m[2] })],
  // P33h payments by another player: "that player may pay {4}. If the player does, untap the creature" (Paralyze, Dance of the
  // Dead, Unifying Theory): the paying seat is asked and pays (effects.js runList, ctx.otherPaid); "that player may pay {2}. If
  // the player doesn't" (Smothering Tithe, Wandering Archaic): the opponent's tax (effects.js oppTax TAX_MAY) decided it already
  // "that player may pay {1} for each artifact they control. If they don't, …" (Overencumbered), "that opponent may pay {X},
  // where X is the number of cards in their hand. If they don't, …" (Champions of Minas Tirith): a tax counted on the paying
  // player's side (effects.js runList, the opponent tax: per)
  [/^(?:that player|that opponent) may pay \{1\} for each (artifact|creature|land|enchantment) they control\. if they don'?t$/, m => ({ k: 'opp_tax', per: m[1] })],
  [/^(?:that player|that opponent) may pay \{x\}, where x is the number of cards in their hand\. if they don'?t$/, () => ({ k: 'opp_tax', per: 'hand' })],
  [/^that player may pay \{x\}, where x is that creature'?s mana value\. if they don'?t pay$/, () => ({ k: 'opp_tax', per: 'pick_mv' })],   // T326 (Arcum's Whistle: the chosen creature's controller, its mana value; effects.js runList)
  // T326: a chain spell's payment by the player it acted on (Chain Lightning "that player or that permanent's controller may pay {R}{R}",
  // String of Disappearances / Chain Stasis "that creature's controller may pay {U}{U}"): who 'about' (effects.js aboutPayer)
  [/^(?:then )?(?:that player or that permanent'?s controller|that (?:creature|permanent)'?s controller) may pay ((?:\{(?:\d+|[wubrgc])\})+)(?:\. if the player does)?$/, m => ({ k: 'other_pays', mana: m[1].toUpperCase(), life: 0, who: 'about' })],
  [/^(?:that player|they) may pay ((?:\{(?:\d+|[wubrgc])\})+)(?: or (\d+) life)?\. if (?:the player does|they do)$/, m => ({ k: 'other_pays', mana: m[1].toUpperCase(), life: m[2] ? +m[2] : 0 })],   // ("{R}{R} or 2 life": Emberwilde Djinn)
  [/^(?:that player|they|defending player) may pay \{(\d+)\}\. if (?:the player|they|that player) (?:doesn'?t|don'?t)$/, m => ({ k: 'tax_may', n: +m[1] })],
  // e3e415 (Mtenda Lion): "Whenever this creature attacks, defending player may pay {U}. If that player does, …": the player it attacks
  [/^defending player may pay ((?:\{(?:\d+|[wubrgc])\})+)\. if that player does$/, m => ({ k: 'other_pays', mana: m[1].toUpperCase(), life: 0, who: 'defending' })],
  // P33h: "If the sacrificed creature was a Human" (Falkenrath Aristocrat), "was legendary" (Nasty End), "If the sacrificed
  // permanent was an artifact" (Foundry Helix): the permanent sacrificed to pay for this (an activation's cost: ctx.sacrificed;
  // a spell's additional cost: the spell's sacrificedFor), as it last existed on the battlefield (its card's types)
  // T326: "If an outlaw was sacrificed this way" (Boneyard Desecrator; 700.15: Assassins, Mercenaries, Pirates, Rogues, Warlocks)
  // T326: "If there were three or more card types among the sacrificed permanents" (Baba Lysaga: the cost's, ctx.sacrificedAll, as
  // they last existed), "If the modified creature was sacrificed" (Lethal Throwdown: the additional cost's, 700.9: counters, an
  // Equipment, or an Aura its controller controlled): kinds of sac_was (filter.js)
  [/^if there were (\w+) or more card types among the sacrificed permanents$/, m => (num(m[1]) == null ? null : { k: 'sac_was', typesN: num(m[1]) })],
  [/^if the modified creature was sacrificed$/, () => ({ k: 'sac_was', modified: true })],
  [/^if the sacrificed creature was suspected$/, () => ({ k: 'sac_was', suspected: true })],   // c5 (Agency Coroner, 701.60): suspected as it last existed (filter.js)
  // e3 (Urza's Miter: "Whenever an artifact you control is put into a graveyard from the battlefield, if it wasn't sacrificed, …"):
  // the event's permanent did not go there by a sacrifice (Game#sacrifice obj.sacMove)
  [/^if it wasn'?t sacrificed$/, () => ({ k: 'not_sac' })],
  [/^if an outlaw was sacrificed this way$/, () => ({ k: 'sac_was', kind: { subs: ['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'] } })],
  [/^if the sacrificed (creature|permanent|artifact) was (?:an? )?([a-z]+)$/, m => {   // (c5: "artifact", Splitting the Powerstone)
   const kind = require('./discard').cardKind(m[2]); return kind ? { k: 'sac_was', kind } : null; }],
  // T21: "as long as K-9 is untapped" (the card's own name, with a digit or a hyphen: WORDS' dash guard would take the tail's copy)
  [/^as long as ([a-z][a-z0-9' ,-]*?) is (attacking|blocking|tapped|untapped)$/, m => (/^(?:it|this|that|enchanted|equipped)\b/.test(m[1]) ? null : { k: 'state_named', name: m[1], what: m[2] })],
  // T46 (words:condition, static shapes). Counters on this permanent, the "as long as" kept or lost: "As long as this creature
  // has no shell counters on it" (Roc Hatchling), "as long as it has two or fewer oil counters on it" (Evolved Spinoderm: a
  // static's "it" is the permanent itself), "this creature has no +1/+1 counters on it" (adapt: Skitter Eel), "this creature
  // has three or more counters on it" (Warden of the Inner Sky). Never "if it has": a trigger's "it" is the event's object.
  [/^(?:as long as (?:this [a-z]+|it)|this [a-z]+) has (no|an?|one or more|(\w+) or (more|fewer)|exactly (\w+)) (?:([a-z+\/0-9-]+) )?counters? on it$/, (m, t, raw) => {
    if (oldWords(raw)) return null;   // already read by a WORDS pattern (filter.js evaluates it there): left as it was
    let cmp = '>=', n = 1;
    if (m[1] === 'no') { cmp = '='; n = 0; } else if (m[2]) { n = num(m[2]); cmp = m[3] === 'more' ? '>=' : '<='; } else if (m[4]) { n = num(m[4]); cmp = '='; }
    return n == null ? null : { k: 'counters', who: 'self', kind: m[5] || null, cmp, n };
  }],
  // "as long as blue is the most common color among all permanents or is tied for most common" (Zanam / Sulam / Goham / Halam /
  // Ruham Djinn); "unless it shares a color with the most common color among all permanents or a color tied for most common"
  // (Heroic Defiance: "it" is the enchanted creature). Counted over every permanent on the battlefield (colourless ones add none)
  [/^(?:as long as )?(white|blue|black|red|green) is the most common colou?r among all permanents or is tied for most common$/, m => ({ k: 'common_colour', c: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]] })],
  // e3 (Call to Arms): "the chosen color is the most common color among nontoken permanents the chosen player controls but isn't tied
  // for most common" and its trigger's opposite: the source's chosenColor among its chosenPlayer's nontoken permanents (filter.js chosen)
  [/^(?:as long as )?the chosen colou?r is the most common colou?r among nontoken permanents the chosen player controls but isn'?t tied for most common$/, () => ({ k: 'common_colour', chosen: true })],
  [/^(?:when )?the chosen colou?r isn'?t the most common colou?r among nontoken permanents the chosen player controls or is tied for most common$/, () => ({ k: 'common_colour', chosen: true, neg: true })],
  [/^unless (?:it|enchanted creature) shares a colou?r with the most common colou?r among all permanents or a colou?r tied for most common$/, () => ({ k: 'common_colour', host: true, neg: true })],
  // c5c34c (Barrin's Unmaking): "if that permanent shares a color with the most common color ..." : the target (filter.js itOf)
  [/^if that permanent shares a colou?r with the most common colou?r among all permanents or a colou?r tied for most common$/, () => ({ k: 'common_colour', host: true, it: true })],
  // c5c34c (Dead Ringers): "unless either one is a color the other isn't": the two targets' colours differ (filter.js picked)
  [/^unless either one is a colou?r the other isn'?t$/, () => ({ k: 'targets_same_colours' })],
  // "as long as a Warrior card is in your graveyard" (Vengeful Firebrand), "as long as an artifact card is in your graveyard"
  [/^as long as an? ([a-z]+) card is in your graveyard$/, m => ({ k: 'gy_count', n: 1, words: [m[1]], or: true })],
  // graveyards and libraries of any player: "as long as there are ten or more cards in a single graveyard" (Swimmer in
  // Nightmares), "as long as a library has twenty or fewer cards in it" (Isleback Spawn), "as long as its controller has seven
  // or more cards in their graveyard" (So Tiny: an Aura; "its controller" is the enchanted permanent's controller)
  [/^as long as there are (\w+) or more cards in a single graveyard$/, m => (num(m[1]) == null ? null : { k: 'zone_any', zone: 'graveyard', cmp: '>=', n: num(m[1]) })],
  [/^as long as a library has (\w+) or (fewer|more) cards in it$/, m => (num(m[1]) == null ? null : { k: 'zone_any', zone: 'library', cmp: m[2] === 'fewer' ? '<=' : '>=', n: num(m[1]) })],
  [/^as long as its controller has (\w+) or more cards in their graveyard$/, m => (num(m[1]) == null ? null : { k: 'zone_any', zone: 'graveyard', cmp: '>=', n: num(m[1]), host: true })],
  // two conditions together: "during your turn, as long as Cloud is equipped" (Cloud, Planet's Champion)
  [/^during your turn, as long as .+$/, (m, t, raw) => { const b = readText(String(raw).trim().replace(/^during your turn,\s*/i, '')); return b && b.k !== 'text' ? { k: 'both', parts: [{ k: 'your_turn' }, b] } : null; }],
  // T46: what the player controls, more than one word: "if defending player controls no black permanents" (Spectral Force),
  // "no black nontoken permanents" (Spectral Bears), "no Glimmer creatures" (Fear of the Dark): the filter part's controlClause
  [/^if (that|defending) player controls ((?:an?|no) [a-z]+(?:,? [a-z]+)+)$/, (m, t, raw) => (oldWords(raw) || /\bthat\b|same name|for each|more .* than|\byou\b/.test(m[2]) ? null : { k: 'that_pl', who: m[1], clause: m[2] })],
];
// P33: the P7 tail. Read only when nothing above and no WORDS / FLOW pattern knows the words, so a wording any listed part
// reads today keeps its reading. (1) New patterns over state the game already tracks.
function wayOf(subj, verb) {
  const v = /graveyard/.test(verb) ? 'gy' : /exile/.test(verb) ? 'exiled' : verb === 'dealt damage' ? 'damaged' : verb;
  if (subj === 'player') return v === 'damaged' ? { k: 'way', v, player: true } : null;
  { const nm = /^non(white|blue|black|red|green) permanent$/.exec(subj); if (nm) return { k: 'way', v, kind: { types: ['permanent'], notColour: nm[1] }, card: false }; }   // c5c34c (Redcap Melee: read/discard.js fits notColour)
  { const nn = /^card named ([a-z0-9][a-z0-9 ,'-]*)$/.exec(subj); if (nn) return { k: 'way', v, kind: { nameLc: nn[1] }, card: true }; }   // e3e415 (Stomping Slabs: read/discard.js fits nameLc)
  const kind = require('./discard').cardKind(subj);
  if (!kind) return null;
  return { k: 'way', v, kind, card: /\bcards?$/.test(subj) };
}
const READ_TAIL = [
  // T171: "At the beginning of the next end step, if any of those cards remain exiled, return them to their owners' graveyards"
  // (Mnemonic Betrayal) / "put them into your graveyard, then create … for each card put into your graveyard this way" (Glimpse
  // the Impossible): a delayed trigger about the cards this ability exiled (effects.js runList, e.rdRemain)
  [/^at the beginning of the next end step, if any of those cards remain exiled$/, () => ({ k: 'remain_exiled' })],
  // c5c34c (Storm Fleet Aerialist: raid's "enters with a +1/+1 counter on it if you attacked this turn", the data's condition without "if")
  [/^you attacked this turn$/, () => readText('if you attacked this turn')],
  // c5c34c (Gutter Skulker // Gutter Shortcut): "can't be blocked as long as it's attacking alone" (filter.js atk_alone: this creature, or the enchanted one)
  [/^as long as it'?s attacking alone$/, () => ({ k: 'atk_alone' })],
  // c5c34c (Burden of Proof): "Enchanted creature gets +2/+2 as long as it's a Detective you control" (filter.js host_sub_you: the
  // enchanted creature has that subtype and the Aura's controller controls it; its "Otherwise" is the negation, Game#_statics notCond)
  [/^as long as it'?s an? ([a-z]+) you control$/, m => ({ k: 'host_sub_you', sub: m[1] })],
  // c5c34c (Bury in Books: "This spell costs {2} less to cast if it targets an attacking creature"): Game#spellCost targetIf applies
  // the cut as the targets are chosen; as the cost_reduction's condition it holds (act_timing)
  [/^if it targets an? (?:attacking|tapped) creature$/, () => ({ k: 'act_timing' })],
  // c5c34c (Scrapdiver Serpent: "can't be blocked as long as defending player controls an artifact"): the "if" reading (that_pl defending)
  [/^as long as defending player controls (an? [a-z]+)$/, m => { const r = readText('if defending player controls ' + m[1]); return r && r.k === 'that_pl' ? Object.assign({}, r, { asLong: true }) : r; }],   // (asLong: filter.js that_pl, a creature not attacking has no defending player)
  // c5c34c (Koya, Death from Above): "At the beginning of the next end step, you may pay {3}{B}. If you don't, return that card …": a
  // delayed branch (effects.js runList's delay), the payment asked then (filter.js late_pay_not)
  [/^at the beginning of the next end step, you may pay ((?:\{[^}]+\})+)\. if you don'?t(?:, [^.]+\.?)?$/, m => ({ k: 'late_pay_not', cost: m[1] })],
  // P33g: blocks and attacks this turn (Game#dispatchBlocks blockedKey / blockingKey; o.attackedKey): "if it was blocked this
  // turn" (Fyndhorn Druid), "if this creature attacked or blocked this turn" (Inferno Hellion); "if it wasn't blocking" (Guildsworn
  // Prowler: as it last existed, 603.10a)
  [/^if (it|this creature) was blocked this turn$/, m => ({ k: 'turn', what: 'was_blocked', who: m[1] === 'it' ? 'it' : 'self' })],
  [/^if this creature attacked or blocked this turn$/, () => ({ k: 'turn', what: 'fought', who: 'self' })],
  [/^if it (was|wasn'?t) blocking$/, m => ({ k: 'lk_blocking', neg: m[1] !== 'was' })],
  // online b41 (Prophesied End "Destroy target creature. If it wasn't attacking, its controller draws a card."): the creature as it
  // last existed (Game#move lastAttacking)
  [/^if it (was|wasn'?t) attacking$/, m => ({ k: 'lk_attacking', neg: m[1] !== 'was' })],
  // P33g: the spells you cast this turn (castLog): "if you've cast another blue spell this turn" (Dream Thief), "if it was the
  // second spell you cast this turn" (Codespell Cleric)
  [/^if you'?ve cast another (white|blue|black|red|green) spell this turn$/, m => ({ k: 'turn', what: 'colour_spell', colour: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]], other: true })],
  [/^if it was the (first|second|third|fourth|fifth) spell you cast this turn$/, m => ({ k: 'nth_spell', n: { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 }[m[1]] })],
  // P33g kinship: "If it shares a creature type with this creature" (Ink Dissolver, Leaf-Crowned Elder: the card looked at)
  [/^if it shares a creature type with this creature$/, () => ({ k: 'shares_ctype' })],
  // P33g: "If this ability has been activated four or more times this turn" (Dragon Whelp; Game#activate obj.used n<idx>)
  [/^if this ability has been activated (\w+) or more times this turn$/, m => (num(m[1]) == null ? null : { k: 'act_times', n: num(m[1]) })],
  // t326 (Soul Kiss): "Activate no more than three times each turn." filed as the effect's condition: the limit is the activation's (read/activated.js t.maxTurn, Game#actTimingWhy); on resolution it holds
  [/^activate (?:this ability )?no more than (?:once|twice|\w+ times) each turn$/, () => ({ k: 'act_limit' })],
  // t326 (Thirsting Axe): "if equipped creature didn't deal combat damage to a creature this turn" (Game#noteDealt cmbCrKey; no creature attached: false, so it doesn't trigger)
  [/^if (equipped|enchanted) creature (didn'?t deal|dealt) combat damage to a creature this turn$/, m => ({ k: 'host_cmb_cr', neg: /^didn/.test(m[2]) })],
  // P33g new turn memory: "if one or more cards were put into exile this turn" (Ennis, Debate Moderator; Game#move exiledN, any player's)
  [/^if (\w+) or more cards were put into exile this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'exiled', n: num(m[1]) })],
  // P53b corrupted: "if an opponent has three or more poison counters", "as long as …", "unless …" (Ravenous Necrotitan)
  [/^(if|as long as|unless) an opponent has (\w+) or more poison counters$/, m => (num(m[2]) == null ? null : { k: 'opp_poison', n: num(m[2]), neg: m[1] === 'unless' })],
  // "if X is 1" (Multiple Choice), "if X is 4 or greater" (Vision Quest), "If X is 10 or more, instead" (Finale of Revelation)
  [/^if x is (\w+)(?: or (greater|more))?(?:, instead)?$/, m => (num(m[1]) == null ? null : { k: 'x', cmp: m[2] ? '>=' : '=', n: num(m[1]) })],
  // T242: "if it's a creature or if {G}{W} was spent to cast this spell" (Mythos of Nethroi): the object's type (the 'is' reading
  // below) or a second condition read on its own
  [/^if it'?s an? ([a-z]+) or (if .+)$/, (m, t, raw) => {
    if (!KNOWN.has(m[1])) return null; const b = readText(m[2]); if (b.k === 'text' || b.k === 'that_pl') return null; delete b.instead;
    return { k: 'either', parts: [{ k: 'is', who: 'it', alts: [[m[1]]], neg: false, card: false }, b] };
  }],
  // T242: the mana value of the card about to be cast against an amount: "You may cast that card without paying its mana cost if
  // the spell's mana value is less than the number of Mountains you control" (Solstice Revelations), "… less than or equal to the
  // amount of life you gained this turn" (Bre of Clan Stoutarm): the amount is read/amount.js's, counted as the condition is asked
  [/^if the spell'?s mana value is (less than or equal to|less than) (the (?:number|amount) of [a-z0-9+\/' -]+)$/, (m, t, raw) => {
    const f = String(raw).trim().replace(/[.,]$/, '').slice(-m[2].length), A = require('./amount').read({ kind: 'variable', formula: f });
    return A && !A.unread && !/^(?:carry|x|probe)$/.test(A.what) ? { k: 'mv_q', cmp: m[1] === 'less than' ? '<' : '<=', formula: f } : null;
  }],
  // the mana value of the object the ability is about: "If its mana value was 3 or less" (Fading Hope), "if that spell's mana
  // value is 5 or greater" (Prismari Pianist), "if it has mana value 3 or less" (Angrath), "if its mana value is odd" (Yennett)
  [/^(?:then )?if (its|that spell'?s|that permanent'?s|the card'?s|the exiled card'?s|the discovered card'?s|it has|it had|that spell has|that permanent had) mana value (?:is |was )?(?:(\w+) or (less|greater|fewer|more)|less than (\w+)|(odd|even))$/, m => {
    const who = /spell/.test(m[1]) ? 'spell' : /exiled/.test(m[1]) ? 'exiled' : 'it';   // (T83: 'the exiled card' is what this ability exiled, not a token made after it)
    if (m[5]) return { k: 'mv', who, parity: m[5] };
    const n = num(m[2] || m[4]); if (n == null) return null;
    return { k: 'mv', who, cmp: m[4] ? '<' : /less|fewer/.test(m[3]) ? '<=' : '>=', n };
  }],
  // what the object is: "If it's an artifact creature" (Blacksmith's Skill), "If it's legendary" (Gimli's Fury), "If it isn't a
  // land card", "If that land was nonbasic" (Choking Sands), "If this creature is a Warrior" (Figure of Destiny), "If this
  // enchantment isn't a creature" (Answered Prayers), "As long as enchanted permanent is a creature" (Gift of Wrath)
  [/^(?:if|as long as) (it'?s|it is|it was|it isn'?t|it wasn'?t|that (?:land|permanent|creature|artifact|spell|card) (?:is|was|isn'?t|wasn'?t)|that target (?:is|isn'?t)|this (?:creature|land|enchantment|permanent|artifact) (?:is|isn'?t)|the exiled card is|enchanted (?:permanent|creature) is|equipped creature is) (?:an? )?([a-z][a-z ,'/-]*?)(?: (card|spell))?$/, (m, t, raw) => {
    const subj = m[1], words = isWords(m[2], raw); if (!words) return null;
    const who = /^this /.test(subj) ? 'self' : /^(?:enchanted|equipped) /.test(subj) ? 'host' : /^the exiled card/.test(subj) ? 'exiled' : 'it';
    // T165: "If that land is a Plains" (Emeria Shepherd): the object of that type the ability is about (the land that entered),
    // not the card it targeted
    const of = (/^that (land|creature|artifact) /.exec(subj) || [])[1];
    return Object.assign({ k: 'is', who, alts: words, neg: /n'?t$/.test(subj.split(' ').pop()), card: !!m[3] }, of ? { of } : {});
  }],
  // T326 (Wakandan Royal Guard): "If that creature is another Hero": the object the effect before it handled, of that kind and not
  // this permanent itself (filter.js 'is' notSelf)
  [/^if that creature is another ([a-z]+)$/, (m, t, raw) => { const words = isWords(m[1], raw); return words ? { k: 'is', who: 'it', alts: words, neg: false, card: false, notSelf: true } : null; }],
  // comparisons with the other players: "if an opponent has more cards in hand than you" (Beza), "if an opponent controls more
  // creatures than you" (Sunset Revelry), "if you have more life than an opponent" (Feudkiller's Verdict), "if you control more
  // creatures than each other player" (Advice from the Fae), "if an opponent has at least four more cards in hand than you"
  [/^(?:then )?if an opponent (?:has|controls) (?:at least (\w+) )?more (cards in hand|creatures|lands|life) than you$/, m => (m[1] && num(m[1]) == null ? null : { k: 'versus', who: 'opp', stat: STAT[m[2]], by: m[1] ? num(m[1]) : 1 })],
  // T326 (Pulse of the Forge): "Then if that player or that planeswalker's controller has more life than you": the damage's target
  // player, or its target planeswalker's controller (filter.js aim_more_life)
  [/^(?:then )?if that player or that planeswalker'?s controller has more life than you$/, () => ({ k: 'aim_more_life' })],
  [/^if you (?:have|control) (more|less) (cards in hand|creatures|lands|life) than (an opponent|each other player)$/, m => ({ k: 'versus', who: 'you', stat: STAT[m[2]], less: m[1] === 'less', each: /each/.test(m[3]) })],
  // counters on this permanent or on the object: "If there are no depletion counters on this land" (Hickory Woodlot), "if this
  // card has no egg counters on it" (Darigaaz), "if that creature has three or more +1/+1 counters on it" (Hadana's Climb), "if
  // it has exactly four +1/+1 counters on it" (Ayara's Oathsworn), "As long as this Equipment has four or more counters on it"
  // (Gavel of the Righteous), "if it had a death counter on it" (Bogardan Phoenix: as it last existed, 608.2h)
  [/^(?:then )?if there are no (?:more )?([a-z+\/0-9-]+) counters on (this [a-z]+|it)$/, m => ({ k: 'counters', who: 'self', kind: m[1], cmp: '=', n: 0 })],   // (All Hallow's Eve, Soul Echo: "it" is the permanent itself)
  [/^(?:if|as long as) (this [a-z]+|the card) has no ([a-z+\/0-9-]+) counters on it$/, m => ({ k: 'counters', who: m[1] === 'the card' ? 'it' : 'self', kind: m[2], cmp: '=', n: 0 })],
  [/^(?:then )?if (?:there are (\w+) or more ([a-z+\/0-9-]+) counters on (?:it|this [a-z]+)|(that creature|it) (has|had) (exactly )?(\w+)(?: or more)? ([a-z+\/0-9-]+) counters? on it)$/, m => {
    if (m[1]) return num(m[1]) == null ? null : { k: 'counters', who: 'self', kind: m[2], cmp: '>=', n: num(m[1]) };
    const n = /^an?$/.test(m[6]) ? 1 : num(m[6]); if (n == null || m[7] === 'more') return null;   // (T326 Bogardan Phoenix: "a death counter")
    return { k: 'counters', who: 'it', kind: m[7], cmp: m[5] ? '=' : '>=', n, had: m[4] === 'had' };
  }],
  // "as long as Captain America has a shield counter on him": the permanent named by its own name (a capitalised name, so
  // not "enchanted creature" / "target creature")
  [/^as long as (?!(?:enchanted|equipped|target|that|another|each|a|an)\b)([a-z][a-z ,'-]*?) has an? ([a-z+\/0-9-]+) counter on (?:him|her|them)$/, (m, t, raw) => (nameWord(m[1].split(' ')[0], raw) ? { k: 'counters', who: 'self', kind: m[2], cmp: '>=', n: 1 } : null)],
  [/^as long as (?!(?:enchanted|equipped|target|that|another|each|a|an|this|it)\b)([a-z][a-z ,'-]*?) has (\w+) or more (?:([a-z+\/0-9-]+) )?counters on (?:it|him|her)$/, (m, t, raw) => (nameWord(m[1].split(' ')[0], raw) && num(m[2]) != null ? { k: 'counters', who: 'self', kind: m[3] || null, cmp: '>=', n: num(m[2]) } : null)],   // Vadmir, New Blood; Ezio (any counters)
  [/^if (?!(?:enchanted|equipped|target|that|another|each|a|an|it)\b)([a-z][a-z ,'-]*?|this creature) dealt damage to another creature this turn$/, (m, t, raw) => (m[1] === 'this creature' || nameWord(m[1].split(' ')[0], raw) ? { k: 'hit_other' } : null)],   // Wolverine, Best There Is
  [/^if there are (\w+) or more cards exiled with (?:this \w+|~|it)$/, m => (num(m[1]) == null ? null : { k: 'exiled_n', n: num(m[1]) })],   // River Song's Diary
  // T326 (Profane Procession): "Then if there are three or more cards exiled with Profane Procession": the card's own name
  // (the data keeps it, capitalized, where the rules text says ~)
  [/^(?:then )?if there are (\w+) or more cards exiled with [a-z][a-z' ,-]*$/, (m, t, raw) => (num(m[1]) == null || !/ exiled with [A-Z][^ ]*(?: (?:of|the|[A-Z][^ ]*))*$/.test(String(raw || '').trim()) ? null : { k: 'exiled_n', n: num(m[1]) })],
  [/^as long as (?:equipped|enchanted) creature is (un)?tapped$/, m => ({ k: 'host_tapped', neg: !!m[1] })],   // Sword of the Paruns
  [/^(?:as long as )?the top card of your library is (white|blue|black|red|green)$/, m => ({ k: 'top_colour', c: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]] })],   // Vampire Nocturnus (its "as long as" lost)
  [/^if that (?:artifact|creature|permanent) had counters on it$/, () => ({ k: 'counters', who: 'it', kind: null, cmp: '>=', n: 1, had: true })],   // e3e415 (Dismantle: the destroyed artifact, as it last existed)
  [/^(?:as long as )?(?:this creature|it) has (\w+) or more counters on it$/, m => (num(m[1]) == null ? null : { k: 'counters', who: 'self', kind: null, cmp: '>=', n: num(m[1]) })],   // Warden of the Inner Sky (its "as long as" lost)
  [/^(?:as long as|if) (?!(?:enchanted|equipped|target|that|another|each|a|an|this|it)\b)([a-z][a-z ,'-]*?|he|she) is equipped$|^if (?:he|she)'s equipped$/, (m, t, raw) => (!m[1] || /^(?:he|she)$/.test(m[1]) || nameWord(m[1].split(' ')[0], raw) ? { k: 'self_equipped' } : null)],   // Raksha Golden Cub, Whiplash
  [/^as long as any player controls (an? .+)$/, m => ({ k: 'any_control', clause: m[1] })],   // Knight of Grace / Knight of Malice
  [/^(?:as long as )?an opponent has (\w+) or more poison counters$/, m => (num(m[1]) == null ? null : { k: 'opp_poison', n: num(m[1]) })],   // Zealot's Conviction
  [/^as long as an opponent is poisoned$/, () => ({ k: 'opp_poison', n: 1 })],   // Viridian Betrayers
  [/^as long as (?:it|this creature) has (flying|defender|haste|trample|vigilance|reach|deathtouch|lifelink|menace|first strike)$/, m => ({ k: 'self_kw', kw: m[1] })],   // Manor Gargoyle
  [/^(?:activate only )?if this creature doesn'?t have (defender|flying|haste|trample|vigilance|reach|deathtouch|lifelink|menace|first strike)$/, m => ({ k: 'self_kw', kw: m[1], neg: true })],   // T326 batch 11 (Surge Engine)
  [/^(?:as long as |if )?(?:it|this creature) has (\w+) or fewer ([a-z+\/0-9-]+) counters on it$/, m => (num(m[1]) == null ? null : { k: 'counters', who: 'self', kind: m[2], cmp: '<=', n: num(m[1]) })],   // Evolved Spinoderm
  [/^as long as its controller has (\w+) or more cards in their graveyard$/, m => (num(m[1]) == null ? null : { k: 'host_gy', n: num(m[1]) })],   // So Tiny
  [/^as long as another aura is attached to enchanted creature$/, () => ({ k: 'host_auras', cmp: '>=', n: 2 })],   // Face of Divinity (this Aura and another)
  [/^(?:as long as )?this creature is enchanted by (exactly )?(\w+)(?: or more)? auras?$/, (m, t) => (num(m[2]) == null ? null : { k: 'self_auras', cmp: m[1] ? '=' : '>=', n: num(m[2]) })],   // Timber Paladin
  [/^as long as you control a commander that'?s an? ([a-z]+)(?: or (?:an? )?([a-z]+))?$/, m => ({ k: 'ctl_commander', types: [m[1], m[2]].filter(Boolean) })],   // Gray Harbor Merfolk
  [/^as long as there are (\w+) or more different kinds of counters among creatures you control$/, m => (num(m[1]) == null ? null : { k: 'ctr_kinds', n: num(m[1]) })],   // Hundred-Battle Veteran
  [/^if there are (\w+) or more counters among ((?:artifacts|creatures|enchantments|lands|planeswalkers|permanents)(?:,? (?:and|or) (?:artifacts|creatures|enchantments|lands|planeswalkers|permanents))?) you control$/, m => (num(m[1]) == null ? null : { k: 'ctr_total', n: num(m[1]), types: m[2].split(/,? (?:and|or) /).map(w => w.replace(/s$/, '')) })],   // T195: Lux Artillery (every kind of counter, each permanent once)
  [/^as long as you own a card in exile that has an adventure$/, () => ({ k: 'exile_adventure' })],   // Howling Galefang
  [/^as long as an equipment named (.+) is attached to a creature you control$/, m => ({ k: 'eq_named', name: m[1] })],   // Bride's Gown / Groom's Finery
  [/^if that equipment was attached to a creature$/, () => ({ k: 'left_host' })],   // e3e415 (Unforge): the destroyed target's last host (Game#move obj.leftHost; filter.js)
  // c5 (Lure of Prey): "Cast this spell only if an opponent cast a creature spell this turn": a card type (Game castKinds 'creature:<turn>')
  [/^if an opponent cast an? (creature|artifact|enchantment|instant|sorcery|planeswalker) spell this turn$/, m => ({ k: 'opp_cast_kind', kind: m[1] })],
  // c5c34c (Refraction Trap): "if an opponent cast a red instant or sorcery spell this turn": a spell of that colour and one of those types (Game castKinds)
  [/^if an opponent cast an? (white|blue|black|red|green) (instant|sorcery|creature|artifact|enchantment) or (instant|sorcery|creature|artifact|enchantment) spell this turn$/, m => ({ k: 'opp_cast_colour_type', col: { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }[m[1]], types: [m[2], m[3]] })],
  [/^if an opponent cast an? ([a-z]+)(?: (?:and\/or|or) ([a-z]+))? spell this turn$/, m => { const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }; return C[m[1]] && (!m[2] || C[m[2]]) ? { k: 'opp_cast_colour', cols: [C[m[1]], C[m[2]]].filter(Boolean) } : null; }],   // Sandstalker Moloch (the existing kind: Game castKinds)
  [/^if you cycled (\w+) or more cards this turn$/, m => (num(m[1]) == null ? null : { k: 'cycled', n: num(m[1]) })],   // Spellpyre Phoenix (Game dTurn.cycles)
  [/^(?:if|as long as) your devotion to ([a-z]+)(?: and ([a-z]+))? is (\w+) or greater$/, m => { const C = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' }; return C[m[1]] && (!m[2] || C[m[2]]) && num(m[3]) != null ? { k: 'devotion', colors: [C[m[1]], C[m[2]]].filter(Boolean), cmp: '>=', n: num(m[3]) } : null; }],   // March of the Canonized (the same kind as Theros's gods)
  [/^if it'?s the (second|third) creature spell you cast this turn$/, m => ({ k: 'nth_creature_spell', n: m[1] === 'second' ? 2 : 3 })],   // Vengevine
  [/^if you control (\w+) or more creatures that share a creature type$/, m => (num(m[1]) == null ? null : { k: 'share_type', n: num(m[1]) })],   // Littjara Kinseekers
  [/^if you control at least (\w+) creatures that share a creature type$/, m => (num(m[1]) == null ? null : { k: 'share_type', n: num(m[1]) })],   // trip3 (Synchronized Eviction)
  [/^if no other creatures are attacking that player$/, () => ({ k: 'lone_atk' })],
  [/^if that (artifact|creature|permanent) had counters on it$/, () => ({ k: 'died_had_ctrs' })],   // T326 (Dismantle): the permanent the destroy before it removed, as it last existed (filter.js)
  [/^if (?:it'?s|that creature is) attacking a battle$/, () => ({ k: 'atk_battle' })],   // T326 (Rampaging Geoderm): the creature attacks a battle (Game walkerPlan; filter.js)
  [/^if it'?s attacking one of your opponents$/, () => ({ k: 'atk_your_opp' })],   // e2 (Scriv, the Obligator's Contract): the trigger's attacker attacks a player who is your opponent (no planeswalker, 506.3c)   // Jin Sakai, Ghost of Tsushima
  [/^as long as its controller controls (another creature|no other creatures)$/, m => ({ k: 'host_ctl_other', neg: /^no/.test(m[1]) })],   // Favorable Destiny, Predator's Gambit
  [/^as long as an? ([a-z]+) card is in your graveyard$/, m => ({ k: 'gy_count', n: 1, words: [m[1]], or: true })],   // Vengeful Firebrand, Windwright Mage
  [/^as long as (?:it|this creature) isn'?t attacking or blocking$/, () => ({ k: 'self_idle' })],   // Intrepid Ace
  [/^unless (?:it|this creature) entered (?:the battlefield )?this turn$/, () => ({ k: 'turn', what: 'self_entered', who: 'self', neg: true })],   // Chaos Lord
  [/^as long as a library has (\w+) or fewer cards in it$/, m => (num(m[1]) == null ? null : { k: 'lib_any', n: num(m[1]) })],   // Isleback Spawn
  [/^as long as there are (\w+) or more cards in a single graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_any', n: num(m[1]) })],   // Swimmer in Nightmares
  [/^as long as an opponent owns a card in exile$/, () => ({ k: 'opp_exile' })],   // Warden of the Beyond
  [/^as long as this [a-z]+ has (\w+) or more counters on it$/, m => (num(m[1]) == null ? null : { k: 'counters', who: 'self', kind: null, cmp: '>=', n: num(m[1]) })],
  // Thassa's Oracle: "If X is greater than or equal to the number of cards in your library"; Mechanized Production: "if you
  // control eight or more artifacts with the same name as one another" (P26e)
  [/^if x is greater than or equal to the number of cards in your library$/, () => ({ k: 'x_library' })],
  [/^(?:at the beginning of your upkeep, )?if you control (\w+) or more (artifact|creature|land|enchantment)s with the same name as one another$/, m => (num(m[1]) == null ? null : { k: 'same_name', n: num(m[1]), type: m[2] })],
  // life totals
  [/^if you have at least (\d+) life more than your starting life total$/, m => ({ k: 'life_start', more: +m[1] })],
  [/^(?:if|as long as) your life total is greater than your starting life total$/, () => ({ k: 'life_start', more: 1 })],
  // T21 (Elenda, Saint of Dusk): "as long as your life total is at least 10 greater than your starting life total"
  [/^(?:if|as long as) your life total is at least (\w+) greater than your starting life total$/, m => (num(m[1]) == null ? null : { k: 'life_start', more: num(m[1]) })],
  [/^(?:if )?your life total is less than or equal to half your starting life total$/, () => ({ k: 'life_half' })],
  [/^if you have exactly (\w+) life$/, m => (num(m[1]) == null ? null : { k: 'life', cmp: '=', n: num(m[1]) })],
  [/^if your life total is less than (\w+)$/, m => (num(m[1]) == null ? null : { k: 'life', cmp: '<', n: num(m[1]) })],   // T326 batch 11 (Elderscale Wurm)
  [/^if your life total is (\w+) or less$/, m => (num(m[1]) == null ? null : { k: 'life', cmp: '<=', n: num(m[1]) })],
  [/^if an opponent has (\w+) or less life$/, m => (num(m[1]) == null ? null : { k: 'opp_life', n: num(m[1]) })],
  [/^unless an opponent has (\w+) or less life$/, m => (num(m[1]) == null ? null : { k: 'opp_life', n: num(m[1]), neg: true })],   // T326 (Vampire Lacerator)
  // who controls the object: "If you control that creature" (Dreamdew Entrancer), "If an opponent controls that creature"
  // (Fear of Immobility), "If you controlled that permanent" (Boomerang Basics: as it last existed)
  [/^if that opponent controls no other creatures$/, () => ({ k: 'it_alone' })],   // c5 (Skulking Killer: the target creature's controller has no other creature)
  [/^if (you|an opponent) control(?:s|led)? (?:that (?:creature|permanent|artifact)|it)$/, (m, t) => ({ k: 'ctl', who: m[1] === 'you' ? 'you' : 'opp', was: /controlled/.test(t) })],
  // your graveyard: "if there is an Elf card in your graveyard" (Dawnhand Eulogist), "if there's a creature or Lesson card in
  // your graveyard", "if seven or more land cards are in your graveyard", "if you have seven or more cards in your graveyard",
  // "unless there are seven or more cards in your graveyard" (Shoreline Looter)
  [/^if there(?: is|'s) an? ([a-z]+)(?: or ([a-z]+))? card in your graveyard$/, m => ({ k: 'gy_count', n: 1, words: [m[1], m[2]].filter(Boolean), or: true })],
  [/^as long as an? ([a-z]+) card and an? ([a-z]+) card are in your graveyard$/, m => ({ k: 'gy_count', n: 1, words: [m[1], m[2]], each: true })],   // Bloodfire Enforcers
  // "as long as you have 30 or more life and an opponent has 10 or less life" (Blood Baron of Vizkopa): both halves
  [/^(?:if|as long as) (you have \w+ or more life) and (an opponent has \w+ or less life)$/, m => { const a = readText('if ' + m[1]), b = readText('if ' + m[2]); return a.k !== 'text' && b.k !== 'text' ? { k: 'and', parts: [a, b] } : null; }],
  // "as long as an opponent's life total is less than half their starting life total" (Anya, Merciless Angel)
  [/^(?:if|as long as) an opponent'?s life total is less than half their starting life total$/, () => ({ k: 'opp_half' })],
  [/^if there is an? ([a-z]+) card and an? ([a-z]+) card in your graveyard$/, m => ({ k: 'gy_count', n: 1, words: [m[1], m[2]], each: true })],
  [/^(if|unless) (?:there are |you have )?(\w+) or more (?:([a-z]+) )?cards (?:are )?in your graveyard$/, m => (num(m[2]) == null ? null : { k: 'gy_count', n: num(m[2]), words: m[3] ? [m[3]] : [], or: false, neg: m[1] === 'unless' })],
  [/^unless there are (\w+) or more mana values among cards in your graveyard$/, m => (num(m[1]) == null ? null : { k: 'gy_mvs', n: num(m[1]), neg: true })],
  // the turn and the step
  [/^(?:if it'?s not your turn|during turns other than yours)$/, () => ({ k: 'your_turn', neg: true })],
  [/^if it isn'?t your main phase$/, () => ({ k: 'main_phase', neg: true })],
  [/^if it'?s a combat phase$/, () => ({ k: 'combat_phase' })],
  [/^if you have the initiative$/, () => ({ k: 'initiative' })],
  [/^if (?:his|her|its|their|this (?:creature|spell)'?s) sneak cost was paid( this turn)?$/, m => ({ k: 'sneak_paid', turn: !!m[1] || undefined })],   // Leonardo, Leader in Blue; T326: The Last Ronin's Technique (the spell), Karai (this turn: the turn it entered)
  [/^if (?:that creature|it) was cast for its warp cost$/, () => ({ k: 'warp_cast' })],   // T326 Full Bore: the creature this effect acts on (Game#_resolveSpell obj.warpedIn)
  [/^if it enlisted a creature this combat$/, () => ({ k: 'enlisted' })],   // Aradesh, the Founder (Game#enlist)
  [/^if it (?:didn'?t|did not) die$/, () => ({ k: 'ltb_died', neg: true })],   // Taeko, the Patient Avalanche: the leaving was (not) a death
  [/^if you or a player you'?re attacking has the initiative$/, () => ({ k: 'initiative', orAttacked: true })],   // Undercellar Sweep
  [/^then if you control (.+)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1] })],
  [/^then if an opponent controls more lands than you$/, () => ({ k: 'opp_more', what: 'lands' })],
  [/^if there are (\w+) (?:or more )?basic land types among lands you control$/, m => (num(m[1]) == null ? null : { k: 'land_types', n: num(m[1]) })],
  // e3e415 (Mask of Intolerance): "… among lands that player controls": the player whose step it is (the event's; on your own, you)
  [/^if there are (\w+) or more basic land types among lands that player controls$/, m => (num(m[1]) == null ? null : { k: 'land_types', n: num(m[1]), who: 'that' })],
  [/^(?:if )?creatures you control have total (power|toughness) (\w+) or greater$/, m => (num(m[2]) == null ? null : { k: 'total', stat: m[1], n: num(m[2]) })],
  [/^if (its|this creature'?s) power is (?:exactly )?(\w+)$/, m => (num(m[2]) == null ? null : { k: 'pt', who: m[1] === 'its' ? 'it' : 'this', stat: 'power', cmp: '=', n: num(m[2]) })],
  [/^if this creature'?s power is (\w+) or more$/, m => (num(m[1]) == null ? null : { k: 'pt', who: 'this', stat: 'power', cmp: '>=', n: num(m[1]) })],
  // T180: "If target player has fewer than nine poison counters, they get … equal to the difference" (Vraska, Betrayal's Sting):
  // the targeted player's count of that kind (filter.js tp_counters_lt; the amount is read/amount.js 'tpCounters')
  [/^if target player has fewer than (\w+) ([a-z]+) counters$/, m => (num(m[1]) == null ? null : { k: 'tp_counters_lt', n: num(m[1]), kind: m[2] })],
  [/^if its controller has (\w+) or more poison counters$/, m => (num(m[1]) == null ? null : { k: 'poison', n: num(m[1]) })],
  // the object's state: "If that creature has flying" (Cut Propulsion), "If that creature has toxic", "If it's tapped"
  // (Shackle Slinger), "If it's blocking", "If it's equipped" (Awaken the Sleeper), "as long as it's attacking", "If it's
  // suspected" (Agrus Kos), "if this creature is suspected" (Frantic Scapegoat), "As long as equipped creature is attacking"
  // T128: "If it doesn't have suspend, it gains suspend" (Kang Prime, The Eleventh Doctor), "If it doesn't have rampage" (Rapid Fire)
  [/^if (?:that creature|it) doesn'?t have (suspend|rampage|flying|first strike|trample|haste|vigilance|reach|deathtouch|lifelink|menace|indestructible)$/, m => ({ k: 'has_kw', who: 'it', kw: m[1], neg: true })],
  [/^if (that creature|it) has (flying|infect|wither|toxic|trample|deathtouch|lifelink|haste|vigilance|reach|menace|first strike|double strike|indestructible|hexproof|unearth)$/, m => ({ k: 'has_kw', who: 'it', kw: m[2] })],
  // T220: "If that creature is attacking" (Battlefield Improvisation): the object the effect before it handled ('it')
  // (T326 The Incredible Hulk: "If he's attacking": the card itself, by its pronoun)
  // T326 (Warchanter Skald): "if it's enchanted or equipped": an Aura or an Equipment is attached to it
  [/^(?:if|as long as) (it'?s|it is|this creature is) enchanted or equipped$/, m => ({ k: 'state', who: /^it/.test(m[1]) ? 'it' : 'self', what: 'ench_or_equip' })],
  [/^(?:if|as long as) this creature isn'?t (tapped|blocking|attacking|equipped|enchanted)$/, m => ({ k: 'state', who: 'self', what: m[1], neg: true })],   // c5c34c (Hakim, Loreweaver: read/activated.js names it this creature)
  [/^(?:if|as long as) (it'?s|it is|this creature is|equipped creature is|that creature is|he'?s|she'?s|[a-z]+ is) (tapped|blocking|attacking|equipped|enchanted|suspected)$/, (m, t, raw) => {
    const s = m[1]; if (/^(?:he|she)'?s$/.test(s)) return { k: 'state', who: 'self', what: m[2] }; if (/^[a-z]+ is$/.test(s) && !/^(it|this|equipped)\b/.test(s) && !nameWord(s.split(' ')[0], raw)) return null;   // "if Rayne is enchanted": the card's own name
    return { k: 'state', who: /^(?:it|that)/.test(s) ? 'it' : /^equipped/.test(s) ? 'host' : 'self', what: m[2] };
  }],
  // (2) Facts of this turn the game keeps: "if an opponent was dealt damage this turn" (Skarrgan Firebird; bloodthirst's own
  // record, Game#oppDamagedThisTurn), "unless an opponent was dealt damage this turn" (War Elemental), "If it was dealt damage
  // this turn" (Sold Out), "If that creature wasn't dealt damage this turn" (Faller's Faithful), "If you played a land this
  // turn" (River of Tears), "if you've drawn three or more cards this turn", "As long as you've drawn two or more cards this
  // turn" (Gwaihir), "If you've discarded a card this turn" (Recalibrate), "If another creature died this turn" (Chain
  // Assassination), "if you've cast another instant or sorcery spell this turn" (Burrog Barrage), "You've cast four or more
  // instant and sorcery spells this turn" (Case of the Ransacked Lab)
  [/^(if|unless) an opponent was dealt damage this turn$/, m => ({ k: 'turn', what: 'opp_dealt', neg: m[1] === 'unless' })],
  [/^(if|unless) one of their opponents was dealt damage this turn$/, m => ({ k: 'turn', what: 'opp_dealt', neg: m[1] === 'unless', their: true })],   // c5 (Antagonism: the end step's player, "that player")
  [/^(?:if|as long as) (?:it|this creature) devoured an? (creature|artifact|land|[a-z]+)$/, m => ({ k: 'turn', what: 'devoured', kind: m[1] })],   // c5 (Hellkite Hatchling): what it devoured as it entered (Game obj.devoured, 702.82b)
  [/^unless this spell was cast for its cleave cost$/, () => ({ k: 'turn', what: 'not_cleaved' })],   // c5 (Inspired Idea): the cleaved spell (cards.js cleaveDef) drops the effect; true on the uncleaved one
  [/^if (it|that creature) (was|wasn'?t) dealt damage this turn$/, m => ({ k: 'turn', what: 'hurt', neg: m[2] !== 'was' })],
  [/^if you(?:'ve| have)? played a land this turn$/, () => ({ k: 'turn', what: 'land_played' })],   // (e3e415 Rock Jockey: "if you've played")
  // T107: another player's tally this turn (each seat's own counters, reset at every turn): "if an opponent has drawn four or more
  // cards this turn" (Even the Score, Runeflare Trap), "if an opponent cast two or more spells this turn" (Ertai's Scorn)
  [/^if an opponent (?:has drawn|drew) (\w+) or more cards this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'opp_drawn', n: num(m[1]) })],
  [/^if an opponent (?:has )?cast (\w+) or more spells this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'opp_spells', n: num(m[1]) })],
  [/^(?:if|as long as) you(?:'?ve drawn| have drawn| drew) (\w+) or more cards this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'drawn', n: num(m[1]) })],   // (T223: "if you drew two or more cards this turn", Archmage Ascension)
  // T223: "if it's the first time that creature has become tapped this turn" (Captain America, Living Legend: Game#tappedNow keeps
  // each permanent's taps this turn, o.tapN / o.tapT); "if you sacrificed three or more Clues this turn" (Havengul Laboratory:
  // turnLog 'sac', a subtype or card type)
  // mix18 (Tale of Katara and Toph: "Whenever this creature becomes tapped for the first time during each of your turns"): the
  // data's condition; on a becomes-tapped trigger only (filter.js first_tap_yours: no answer on any other event)
  [/^for the first time during each of your turns$/, () => ({ k: 'first_tap_yours' })],
  [/^if it'?s the first time (?:that creature|that permanent|it) has become tapped this turn$/, () => ({ k: 'turn', what: 'first_tap' })],
  [/^if you(?:'ve)? sacrificed (\w+) or more ([a-z]+?)s? this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'sac_n', n: num(m[1]), noun: m[2] })],
  [/^if you'?ve discarded a card this turn$/, () => ({ k: 'turn', what: 'you_discarded' })],
  [/^if another creature died this turn$/, () => ({ k: 'turn', what: 'died', n: 1 })],
  [/^if you'?ve cast another instant or sorcery spell this turn$/, () => ({ k: 'turn', what: 'inst_sorc', n: 1, other: true })],
  [/^you'?ve cast (\w+) or more instant and sorcery spells this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'inst_sorc', n: num(m[1]) })],
  // P33b: the wordings of "Activate only if …" (read as the inner condition, k 'inner') and their twins elsewhere.
  // "if you've cast three or more instant and/or sorcery spells this turn" (Urabrask), "two or more spells" (Xerex Strobe-Knight)
  [/^if you'?ve cast (\w+) or more instant and\/or sorcery spells this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'inst_sorc', n: num(m[1]) })],
  [/^if you'?ve sacrificed an? ([a-z]+) this turn$/, m => ({ k: 'turn', what: 'sacrificed', word: m[1] })],   // Detective's Satchel
  [/^if you'?ve cast (\w+) or more spells this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'spells', n: num(m[1]) })],
  // what entered under your control this turn (Game#move turnLog('perm')): "if two or more creatures entered the battlefield under
  // your control this turn" (Diamond City), "if a Bird, Frog, Otter, or Rat entered …" (Lilypad Village), "if you had a creature
  // enter …" (Zhalfirin Decoy), "if you had an Angel or Berserker enter …" (Cleaving Reaper), "if an artifact entered …" (Fixer)
  // "as long as you had another creature enter the battlefield under your control this turn" (Saddled Rimestag, Bellowing Elk),
  // "as long as another creature entered the battlefield under your control this turn" (Bristlebane Outrider): not this one
  [/^(?:if|as long as) (?:you had another ([a-z]+) enter|another ([a-z]+) entered) the battlefield under your control this turn$/, m => ({ k: 'turn', what: 'entered', n: 1, kinds: [m[1] || m[2]], other: true })],   // (Swordsworn Cavalier: another Knight)
  [/^if (?:(\w+) or more ([a-z ,]+?)s|an? ([a-z ,]+?)) entered the battlefield under your control this turn$/, (m, t, raw) => entered(m[1] ? num(m[1]) : 1, m[2] || m[3], raw)],
  [/^if you had (?:(\w+) or more ([a-z ,]+?)s|an? ([a-z ,]+?)) enter the battlefield under your control this turn$/, (m, t, raw) => entered(m[1] ? num(m[1]) : 1, m[2] || m[3], raw)],
  // "if an opponent controls four or more lands" (Tectonic Edge), "if an opponent controls a creature with flying" (Groundling
  // Pouncer): some opponent's permanents, counted as "you control …" is for yours
  // T22: "If an opponent controls a Forest and you control an Island" (Submerge): both halves, each read on its own
  [/^if (an opponent controls [a-z ]+?) and (you control [a-z ]+)$/, m => { const a = readText('if ' + m[1]), b = readText('if ' + m[2]); return a.k === 'text' || b.k === 'text' ? null : { k: 'and', parts: [a, b] }; }],
  [/^if an opponent searched their library this turn$/, () => ({ k: 'opp_searched' })],
  [/^if this spell is the first spell you'?ve cast this game$/, () => ({ k: 'first_spell_game' })],   // T225 (Once Upon a Time): asked as it is cast (Game#castable free_condition), before Game#cast counts it   // T214 (Archive Trap): Game searchedTurn, set as a player searches their own library
  [/^(?:if|as long as) an opponent controls (.+)$/, m => (/\bthat\b|same name|for each|more .* than|\byou\b/.test(m[1]) ? null : { k: 'opp_control', clause: m[1] })],   // ("as long as": Black Scarab)
  [/^(?:if|as long as) no opponent controls (.+)$/, m => (/\bthat\b|same name|for each|more .* than|\byou\b/.test(m[1]) ? null : { k: 'opp_control', clause: m[1], neg: true })],   // Kavu Runner, Skittish Kavu
  [/^(?:if|as long as) you have more cards in (?:your )?hand than each opponent$/, () => ({ k: 'hand_most' })],   // Descendant of Kiyomaro, Secretkeeper
  // the source named by its own name, as the activated reader lower-cases it: "if kitsa's power is 3 or greater", "if gerrard
  // capashen is attacking": the ability's own permanent (filter.js checks the name is the source's)
  [/^if ([a-z][a-z' ,-]*?)'s (power|toughness) is (\w+) or (greater|less)$/, m => (num(m[3]) == null ? null : { k: 'pt_named', name: m[1], stat: m[2], cmp: m[4] === 'greater' ? '>=' : '<=', n: num(m[3]) })],
  // (T21: "as long as K-9 is untapped": a static's own condition; a name with digits)
  // T326 (Rasputin Dreamweaver): "if Rasputin started the turn untapped" (filter.js started_untapped; Game#_turnSteps untappedAtTurn)
  // trip3 (Hydro-Man, Fluid Felon): "if Hydro-Man is a creature": the source by its name, a creature now (filter.js self_named_cr)
  [/^if (?!(?:it|that|this|enchanted|equipped|target|the|a|an)\b)([a-z][a-z0-9' -]*?) is a creature$/, m => ({ k: 'self_named_cr', name: m[1] })],
  [/^if (~|it|this [a-z]+|[a-z][a-z0-9' ,-]*?) started the turn untapped$/, m => ({ k: 'started_untapped', name: /^(?:~|it|this )/.test(m[1]) ? '~' : m[1] })],
  [/^(?:if|as long as) ([a-z][a-z0-9' ,-]*?) is (attacking|blocking|tapped|untapped)$/, m => (/^(?:it|this|that|enchanted|equipped)\b/.test(m[1]) ? null : { k: 'state_named', name: m[1], what: m[2] })],
  // "if this creature is attacking or blocking" (Sawback Manticore), "if this creature is blocked" (Cinder Crawler)
  [/^if this creature is attacking or blocking$/, () => ({ k: 'state', who: 'self', what: 'in_combat' })],
  [/^as long as (?:it'?s|they'?re) (not )?attacking or blocking$/, m => ({ k: 'state', what: 'in_combat', neg: !!m[1] })],   // b56 (The Muckslinger Gang: each other creature it covers, filter.js itOf ctx.obj)
  [/^if it'?s (not )?blocking(?:, instead)?$/, m => ({ k: 'state', what: 'blocking', neg: !!m[1] })],   // c5 (Will of the All-Hunter: the target)
  // T23: "Tromokratis has hexproof unless it's attacking or blocking": the permanent itself, negated
  [/^unless (?:it'?s|it is|this creature is) (attacking or blocking|attacking|blocking)$/, m => ({ k: 'state', who: 'self', what: m[1] === 'attacking or blocking' ? 'in_combat' : m[1], neg: true })],
  [/^if this creature is blocked$/, () => ({ k: 'state', who: 'self', what: 'blocked' })],
  [/^if at least one creature is blocking this creature$/, () => ({ k: 'state', who: 'self', what: 'has_blockers' })],   // e3e415 (Grizzled Wolverine): a blocker still there
  // "if this card is suspended" (Greater Gargadon, 702.62b), "if you own a card in exile" (Dreadlight Monstrosity)
  [/^if this card is suspended$/, () => ({ k: 'self_suspended' })],
  [/^if you own a card in exile$/, () => ({ k: 'own_exile' })],
  // "if you have more cards in hand than each opponent" (Kitsune Bonesetter)
  [/^if you have (more|fewer) (cards in hand|life) than each opponent$/, m => ({ k: 'versus', who: 'you', stat: STAT[m[2]], less: m[1] === 'fewer', each: true })],
  // "if ~ is on the battlefield or in your graveyard" (Skyblade's Boon): the ability's own card, where it is now
  [/^if ([a-z][a-z' ,-]*?) is on the battlefield or in your graveyard$/, m => ({ k: 'self_zone', name: m[1], zones: ['battlefield', 'graveyard'] })],
  // P33c (the trigger conditions D1b asks). The player the trigger is about ("that player": the event's player; "defending
  // player": the one the source attacks): "if that player has one or fewer cards in hand" (Bandit's Talent), "if defending
  // player has two or fewer cards in hand" (Reaper of Night), "if that player has 5 or less life" (Razor Pendulum), "if that
  // player controls more lands than each other player" (Rivalry), "if that player controls more creatures than you" (Keeper
  // of the Accord), "if that player controls a Plains" (Spiritual Sanctuary), "if that player is the monarch" (M'Baku),
  // "if defending player is poisoned" (Septic Rats), "if defending player controls no Walls" (Siege Dragon)
  [/^if (that|defending) player has (\w+) or (fewer|less|more) (cards in hand|life)$/, m => (num(m[2]) == null ? null : { k: 'that_pl', who: m[1], stat: STAT[m[4]], cmp: m[3] === 'more' ? '>=' : '<=', n: num(m[2]) })],   // (T79: 'or more' too: Misers' Cage, Ebony Owl Netsuke)
  // T326: "choose target opponent. If they lost life this turn" (Thought-Stalker Warlock), "If target player has exactly 10 life"
  // (Hidetsugu's Second Rite: the target of the damage under it), "If its controller has more than four cards in hand" (Isildur's
  // Fateful Strike: the controller of the permanent the step before acted on, as it last existed)
  [/^if (?:they|that player) lost life this turn$/, () => ({ k: 'that_pl', who: 'that', lostAny: true })],
  [/^if target player has exactly (\w+) life$/, m => (num(m[1]) == null ? null : { k: 'that_pl', who: 'that', stat: 'life', cmp: '=', n: num(m[1]) })],
  [/^if its controller has more than (\w+) cards in hand$/, m => (num(m[1]) == null ? null : { k: 'that_pl', who: 'ctl', stat: 'hand', cmp: '>', n: num(m[1]) })],
  // T326: "Choose target creature you control and target creature you don't control. If the creature you control entered this turn"
  // (Malamet Battle Glyph): the one of its targets you control
  [/^if the creature you control entered this turn$/, () => ({ k: 'aim_entered' })],
  [/^if that player is you$/, () => ({ k: 'that_pl', who: 'that', isYou: true })],
  // e3e415 (Wretched Banquet): "Destroy target creature if it has the least power or is tied for least power among creatures on the
  // battlefield": its target's power against every creature's on the battlefield, as it resolves
  [/^if it has the least power or is tied for least power among creatures on the battlefield$/, () => ({ k: 'aim_least_power' })],
  // e3e415 (Winnow): "Destroy target nonland permanent if another permanent with the same name is on the battlefield": its target's name
  [/^if another permanent with the same name is on the battlefield$/, () => ({ k: 'aim_same_name' })],
  // e3e415 (Kongming's Contraptions): "Activate only during the declare attackers step and only if you've been attacked this step"
  [/^if you'?ve been attacked this step$/, () => ({ k: 'attacked_now' })],
  // e3e415 (Keeper of the Flame / Light / Beasts): "Choose target opponent who has more life than you do as you activate this
  // ability.": a target opponent the stat compares (Game#oppsMore; chosen at announce as ctx.chooseOpp, rechecked on resolution)
  [/^choose target opponent who (has more life|controls more creatures|has at least two more cards in hand|has at least two fewer creature cards in their graveyard) than you do as you activate this ability$/, m => ({ k: 'choose_opp', stat: /life/.test(m[1]) ? 'life' : /hand/.test(m[1]) ? 'hand2' : /graveyard/.test(m[1]) ? 'gy_cr_fewer2' : 'creatures' })],   // (t326 Keeper of the Dead: 'gy_cr_fewer2')   // (t326 Keeper of the Mind: 'hand2')
  // e3 (Turf War): "if that player controls one or more lands with contested counters on them" (filter.js that_pl landCtr)
  // c5c34c (Sheltering Prayers): "as long as that player controls three or fewer lands" in a static about each player's lands: asked of
  // each land (Game#continuous holder), so "that player" is the land's controller: read as "you control"
  [/^as long as that player controls ((?:\w+) or (?:fewer|more) lands)$/, m => ({ k: 'control', clause: m[1] })],
  [/^if that player controls one or more lands with ([a-z]+) counters on them$/, m => ({ k: 'that_pl', who: 'that', landCtr: m[1] })],   // T326: the target player the ability chose (The Ghoul, Gunslinger; filter.js ctx.tpLast)
  [/^if (that|defending) player controls more (lands|creatures) than (you|each other player)$/, m => ({ k: 'that_pl', who: m[1], stat: STAT[m[2]], more: m[3] === 'you' ? 'you' : 'each' })],
  [/^if defending player has more (cards in hand|life) than you$/, m => ({ k: 'that_pl', who: 'defending', stat: STAT[m[1]], more: 'you' })],   // e2 (Robber of the Rich)
  // T5: "if that player has more cards in hand / more life than each other player" (Battle Angels of Tyr)
  // T5: "Mogis deals 2 damage to that player unless they sacrifice a creature of their choice" (Mogis, God of Slaughter): the
  // player the trigger is about may sacrifice instead (effects.js runList asks them: Table#sacInstead); never a true / false
  // T31: "Unless any player pays {2}" (Rhystic Tutor, Rhystic Cave, Icy Prison, Wild Might): effects.js runList asks each opponent
  // in turn order; as a condition it holds (nobody paid)
  [/^unless any player pays ((?:\{[^}]+\})+)$/, m => ({ k: 'any_pay', mana: m[1] })],
  [/^any player may pay ((?:\{[^}]+\})+)\. if no one does$/, m => ({ k: 'any_pay', mana: m[1] })],   // t326 (Rhystic Circle): the same ask, the effect when nobody paid
  // t326 (Rhystic Scrying: "Then if any player pays {2}, discard three cards"): the same ask, the effect only when someone paid (pos)
  [/^(?:then )?if any player pays ((?:\{[^}]+\})+)$/, m => ({ k: 'any_pay', mana: m[1], pos: true })],
  [/^unless (they|that player|that opponent|defending player) sacrifices? (a|an|one|two|three) ((?:nontoken )?[a-z]+) of their choice$/, m => ({ k: 'other_sac', who: m[1], n: num(m[2]), what: m[3] })],
  // c5 (Unnatural Hunger: "… unless they sacrifice another creature of their choice"): one, other than the source and the creature it enchants
  [/^unless (they|that player|that opponent) sacrifices? another ((?:nontoken )?[a-z]+) of their choice$/, m => ({ k: 'other_sac', who: m[1], n: 1, what: m[2], other: true })],
  // T5: "draw a card unless target opponent sacrifices a creature of their choice or pays 3 life" (Indulgent Tormentor): you
  // pick the opponent as it resolves; they choose sacrifice, life, or neither (effects.js runList, same block)
  // T101: "return it to your hand unless target opponent pays 3 life" (Athreos): the same, with no sacrifice to offer (n 0)
  // t326 (Curse Artifact): "unless they sacrifice that artifact": the Aura's host, by its controller (effects.js runList host_sac)
  [/^unless (?:they|that player) sacrifices? that (artifact|creature|permanent|land)$/, m => ({ k: 'host_sac', what: m[1] })],
  [/^unless (target opponent) pays (\w+) life$/, m => (num(m[2]) == null ? null : { k: 'other_sac', who: m[1], n: 0, what: null, life: num(m[2]) })],
  [/^unless (target opponent) sacrifices? (a|an|one|two|three) ([a-z]+) of their choice or pays (\w+) life$/, m => (num(m[4]) == null ? null : { k: 'other_sac', who: m[1], n: num(m[2]), what: m[3], life: num(m[4]) })],
  // T5: "Whenever a creature an opponent controls attacks, if you're the defending player" (Kazuul, Tyrant of the Cliffs)
  [/^if you'?re the defending player$/, () => ({ k: 'you_defending' })],
  // T5: "If excess damage was dealt to a permanent this way, create that many …" (Bottle-Cap Blast): the damage step before
  // recorded it (effects.js dealOne: ctx.excessDealt); "that many" is that excess
  [/^if (no|one or more) counters were removed this way$/, m => ({ k: 'ctr_removed_way', none: m[1] === 'no' })],   // T300 (Bounty of the Luxa): the remove step before (effects.js remove_counter ctx.removedCounters)
  // T128: "If excess damage was dealt this way" (Orbital Plunge), "… to that creature / to a creature this way" (Torch the Witness,
  // Vikya, Scorching Stalwart: a planeswalker's excess does not count)
  [/^if excess damage was dealt to (?:that|a) creature this way$/, () => ({ k: 'excess_way', cr: true })],
  [/^if excess damage would be dealt to that creature this way$/, () => ({ k: 'excess_way', would: true })],   // c5 (Megatron): the damage before it sent it to the controller (effects.js ctx.excessWould)
  [/^if excess damage was dealt to that permanent this way$/, () => ({ k: 'excess_way' })],   // twin a5 (Violent Echoes: the creature or planeswalker it targeted)
  [/^if excess damage was dealt(?: to a permanent)? this way$/, () => ({ k: 'excess_way' })],   // (T300: Orbital Plunge, one creature dealt damage: "to a permanent" left out)
  // T16: "if three or more mana from creatures was spent to cast it" (Inga and Esika): the units the spell was paid with, by
  // what made each (Game#settleSpent obj.spentKinds)
  [/^if (\w+) or more mana from (creatures|artifacts) was spent to cast (?:it|that spell|this spell)$/, m => (num(m[1]) ? { k: 'spent_from', n: num(m[1]), kind: m[2] === 'creatures' ? 'creature' : 'artifact' } : null)],
  // T16: "if that opponent has more life than another of your opponents" (Breena, the Demagogue): the opponent the attack is
  // about (the attacked player) against the others
  [/^if that opponent has more life than another of your opponents$/, () => ({ k: 'attacked_more_life' })],
  // online 24 Dec (Guild Artisan's granted "Whenever this creature attacks a player, if no opponent has more life than that player"):
  // the attacked player has the most life among your opponents, or is tied for it
  [/^if no opponent has more life than that player$/, () => ({ k: 'attacked_most_life' })],
  // e2 (Squall, Gunblade Duelist): "if any of those creatures have power or toughness equal to the chosen number": the attackers at
  // that opponent, against the source's number chosen as it entered (filter.js 'those_pt_chosen')
  [/^if any of those creatures have power or toughness equal to the chosen number$/, () => ({ k: 'those_pt_chosen' })],
  // "Whenever you cast an instant or sorcery spell or activate an ability, if that spell's mana cost or that ability's activation
  // cost contains {X}" (Unbound Flourishing): the event's spell's printed cost, or the activated ability's cost (Game#actEvent xCost)
  [/^if that spell'?s mana cost or that ability'?s activation cost contains \{x\}$/, () => ({ k: 'evt_x_cost' })],
  // T16: "if none of those creatures attacked you" (Firemane Commando): the attacking player's declared attackers
  [/^if none of those creatures attacked you$/, () => ({ k: 'none_attacked_you' })],
  // T16: "you draw a card if they didn't attack you that turn" (Faramir): the opponent chosen before (ctx.chosenOpp), in the
  // turn whose end step it is (Game#attackedMeLast)
  [/^if they didn'?t attack you that turn$/, () => ({ k: 'chosen_didnt_attack' })],
  // T344: "For each player who chose fame" (Seize the Spotlight): the branch op runs once per such player (read/vote.js parse); as
  // a gate it holds (filter.js evalRd), the loop is the branch's
  [/^for each (?:player|opponent) who chose ([a-z][a-z' -]*?)$/, m => ({ k: 'chose_each', opt: m[1] })],
  // T344 (Tevesh Szat, Doom of Fools +1): "draw another card if the sacrificed permanent was a commander" (filter.js sac_commander)
  [/^if the sacrificed permanent was a commander$/, () => ({ k: 'sac_commander' })],
  // T344 (Expropriate): "For each time vote": the branch op runs once per such vote of the ability's vote (read/vote.js parse)
  [/^for each ([a-z][a-z' -]*?) vote$/, m => ({ k: 'vote_each', opt: m[1] })],
  // T344 (Prisoner's Dilemma): every player of this ability's choice round chose it (filter.js evalRd chose_all: ctx.votes)
  [/^if each (?:player|opponent) chose ([a-z][a-z' -]*?)$/, m => ({ k: 'chose_all', opt: m[1] })],
  // T344: "if it's controlled by the chosen player" (Stalking Leonin, Emissary of Grudges): the object the effect is about (its
  // one target) is controlled by the player its source chose (obj.chosenPlayer), checked as it resolves (608.2c)
  [/^if it'?s controlled by the chosen (?:player|opponent)$/, () => ({ k: 'it_chosen_ctl' })],
  // T344: "… and if it targets you or a permanent you control" (Emissary of Grudges): the target spell or ability names you or one of yours
  [/^if it'?s controlled by the chosen (?:player|opponent) and if it targets you or a permanent you control$/, () => ({ k: 'and', parts: [{ k: 'it_chosen_ctl' }, { k: 'it_targets_you' }] })],
  // T344: "If target attacking creature token is the chosen type" (A Killer Among Us): the target has the creature type its source chose
  [/^if target (?:attacking )?creature (?:token )?is the chosen (?:creature )?type$/, () => ({ k: 'it_chosen_type' })],
  // T16: after a fight, the other creature's excess (effects.js fight records it: The Last Agni Kai)
  [/^if the creature (?:the|an) opponent controls is dealt excess damage this way$/, () => ({ k: 'excess_way' })],
  [/^when excess damage is dealt to the creature (?:the|an) opponent controls this way$/, () => ({ k: 'excess_way' })],   // T326 (Rhino's Rampage: the fight's, as The Last Agni Kai's)
  // T5: "If it's a card of the chosen type" (Gathering Stone): the card just looked at / revealed, of the creature type its source chose
  [/^if it'?s a card of the chosen (?:creature )?type$/, () => ({ k: 'last_chosen' })],
  // T5: "If the player is your opponent and has four or more cards in hand" (Fevered Visions: each player's end step)
  [/^if the player is your opponent and has (\w+) or more cards in hand$/, m => (num(m[1]) == null ? null : { k: 'that_opp_hand', n: num(m[1]) })],
  // T128: "Then if that player has more cards in hand than you" (Pulse of the Dross): on a spell, the player it targets
  // (filter.js that_pl reads effects.js ctx.tpLast when no event names one)
  [/^(?:then )?if that player has more (cards in hand|life) than you$/, m => ({ k: 'that_pl', who: 'that', stat: STAT[m[1]], more: 'you' })],
  [/^if (that|defending) player has more (cards in hand|life) than each other player$/, m => ({ k: 'that_pl', who: m[1], stat: STAT[m[2]], more: 'each' })],   // (not "than you": on a spell (Pulse of the Dross) "that player" is its target, which that_pl does not read)
  [/^if (that|defending) player controls (an?|no) ([a-z]+)$/, (m, t, raw) => { const w = m[2] === 'no' ? m[3].replace(/s$/, '') : m[3]; return KNOWN.has(w) || nameWord(w, raw) || nameWord(w + 's', raw) ? { k: 'that_pl', who: m[1], has: w, neg: m[2] === 'no' } : null; }],
  [/^if (that|defending) player (is the monarch|is poisoned)$/, m => ({ k: 'that_pl', who: m[1], is: /monarch/.test(m[2]) ? 'monarch' : 'poisoned' })],
  // every player / the battlefield: "if each player has 10 or less life" (Cryptolith Fragment), "if there is no monarch"
  // (Crown of Gondor), "if no creatures are on the battlefield" (Pestilence), "if there are fifteen or more lands on the
  // battlefield" (Impending Disaster), "if there are no Zombies on the battlefield" (Sarcomancy), "if your opponents control
  // no creatures" (Kezzerdrix), "if an opponent has no cards in hand" (Rekindled Flame), "if you have a card in hand"
  [/^if each player has (\w+) or less life$/, m => (num(m[1]) == null ? null : { k: 'all_life', n: num(m[1]) })],
  [/^if there is no monarch$/, () => ({ k: 'monarch', who: 'none' })],
  [/^if no (creatures|lands) are on the battlefield$/, m => ({ k: 'bf_count', what: m[1].slice(0, -1), cmp: '=', n: 0 })],
  // T326 batch 11: "if there are two or more other creatures on the battlefield" (Portcullis), "if another creature is on the
  // battlefield" (Lifeline): other than the event's creature
  [/^if there are (\w+) or more other creatures on the battlefield$/, m => (num(m[1]) == null ? null : { k: 'bf_count', what: 'creature', cmp: '>=', n: num(m[1]), otherEvt: true })],
  [/^if another creature is on the battlefield$/, () => ({ k: 'bf_count', what: 'creature', cmp: '>=', n: 1, otherEvt: true })],
  [/^if there are (\w+) or more (creatures|lands) on the battlefield$/, m => (num(m[1]) == null ? null : { k: 'bf_count', what: m[2].slice(0, -1), cmp: '>=', n: num(m[1]) })],
  [/^if there are no ([a-z]+) tokens on the battlefield$/, m => ({ k: 'bf_count', sub: m[1], tok: true, cmp: '=', n: 0 })],   // c5 (Spirit Mirror: "if there are no Reflection tokens on the battlefield")
  [/^if there are no ([a-z]+?)s on the battlefield$/, (m, t, raw) => (nameWord(m[1] + 's', raw) ? { k: 'bf_count', sub: m[1], cmp: '=', n: 0 } : null)],
  [/^if your opponents control no (creatures|lands|artifacts|enchantments)$/, m => ({ k: 'opp_none', what: m[1].slice(0, -1) })],
  // T312: "if your opponents control three or more creatures" (Lashwhip Predator, the Turbulent lands): all opponents' together
  [/^if your opponents control (\w+) or more (creatures|lands|artifacts|enchantments|permanents)$/, m => (num(m[1]) == null ? null : { k: 'opps_count', what: m[2].slice(0, -1), n: num(m[1]) })],
  [/^if an opponent has no cards in hand$/, () => ({ k: 'opp_hand0' })],
  [/^if you have (?:a|one or more) cards? in hand$/, () => ({ k: 'hand', cmp: '>=', n: 1 })],
  [/^if you have (\w+) or more cards in your library$/, m => (num(m[1]) == null ? null : { k: 'library', n: num(m[1]) })],
  // the source itself: "if this creature has defender" (Guardian of the Ages), "if it doesn't have first strike" (Momentum
  // Rumbler: the source), "if it's not suspected" (Rubblebelt Braggart), "if this creature is on the battlefield" (Myr Servitor)
  [/^if this creature has (defender|flying|trample|haste|vigilance|reach|menace|first strike|double strike|deathtouch|lifelink)$/, m => ({ k: 'has_kw', who: 'self', kw: m[1] })],
  [/^if it doesn'?t have (defender|flying|trample|haste|vigilance|reach|menace|first strike|double strike|deathtouch|lifelink)$/, m => ({ k: 'has_kw', who: 'it', kw: m[1], neg: true })],
  [/^if it'?s not suspected$/, () => ({ k: 'state', who: 'it', what: 'suspected', neg: true })],
  [/^if this (?:creature|enchantment|artifact|permanent) is on the battlefield$/, () => ({ k: 'on_bf' })],   // (c5c34c: Tombstone Stairwell's enchantment)
  // P/T of the event's creature against this creature's: "if that creature's power is greater than this creature's" (Pelt
  // Collector), "if that creature has greater power or toughness than this creature" (Evolving Adaptive), "if it has greater
  // power or toughness than Hulkling", "if its power is greater than this creature's power or its toughness is greater than
  // this creature's toughness" (Sharp-Eyed Rookie)
  [/^if that creature'?s power is greater than this creature'?s$/, () => ({ k: 'pt_vs', stats: ['power'] })],
  // T140: the same against this creature named by its own name, either way: "if its power is less than Shelinda's power"
  // (Shelinda, Yevon Acolyte), "if that creature's power is greater than Yorvo's power" (Yorvo), "if it has greater power than
  // Ensign Kim" (Ensign Harry Kim): the object the ability is about against the source (filter.js pt_self)
  [/^if (?:(?:its|that creature'?s) power is (greater|less) than ([a-z][a-z'-]*(?: [a-z][a-z'-]*)?)'?s power|it has (greater|less) power than ([a-z][a-z'-]*(?: [a-z][a-z'-]*)?))$/, (m, t, raw) => { const who = m[2] || m[4]; return (who === 'this creature' || nameWord(who.split(' ')[0], raw)) && !/^(it|that|this|a|an|each|target|another|the)\b/.test(who === 'this creature' ? 'x' : who) ? { k: 'pt_self', cmp: (m[1] || m[3]) === 'greater' ? '>' : '<' } : null; }],
  [/^if (?:that creature|it) has greater power or toughness than (?:this creature|[a-z][a-z' ,-]*)$/, () => ({ k: 'pt_vs', stats: ['power', 'toughness'] })],
  [/^if no other creature has greater power$/, () => ({ k: 'top_power' })],   // Getaway Glamer (the target)
  [/^if that creature has greater power than this creature$/, () => ({ k: 'pt_vs', stats: ['power'] })],   // T6: Conformer Shuriken (that creature: the tap's target)
  [/^if its power is greater than this creature'?s power or its toughness is greater than this creature'?s toughness$/, () => ({ k: 'pt_vs', stats: ['power', 'toughness'] })],
  // the object's P/T as it last existed: "if its power was 2 or greater" (Deathknell Berserker), "if its toughness was less
  // than 1" (Massacre Girl), "if that creature had power 2 or less" (Driftgloom Coyote), "if that creature is 1/1" (Sigil Captain)
  [/^if its (power|toughness) was (?:(\w+) or (greater|less)|less than (\w+))$/, m => { const n = num(m[2] || m[4]); return n == null ? null : { k: 'pt', who: 'it', was: true, stat: m[1], cmp: m[4] ? '<' : m[3] === 'greater' ? '>=' : '<=', n }; }],
  [/^if that creature had (power|toughness) (\w+) or (greater|less)$/, m => (num(m[2]) == null ? null : { k: 'pt', who: 'it', was: true, stat: m[1], cmp: m[3] === 'greater' ? '>=' : '<=', n: num(m[2]) })],
  [/^if that creature is (\d+)\/(\d+)$/, m => ({ k: 'pt_is', p: +m[1], t: +m[2] })],
  // this turn, from the records the game keeps: "if you didn't attack with a creature this turn" (Curious Obsession), "if no
  // creatures attacked this turn" (Charging Cinderhorn), "if this creature didn't attack this turn" (Erg Raiders), "if you
  // discarded a card this turn" (Mysterio's Mirage), "if you didn't play a land this turn" (Mercadian Atlas), "if this
  // creature was dealt damage this turn" (Wall of Resistance), "if no creatures died this turn" (Titan Hunter), "if you were
  // dealt 4 or more damage this turn" (Boarded Window), "if you gained or lost life this turn" (Starseer Mentor), "if you
  // gained and lost life this turn" (Lunar Convocation), "if you've cast three or more instant and sorcery spells this turn"
  // (Arclight Phoenix), "if Hixus entered this turn" / "if this creature didn't enter the battlefield this turn" (Cactuar)
  [/^if you didn'?t attack with a creature this turn$/, () => ({ k: 'turn', what: 'attacked', neg: true })],
  [/^if no creatures attacked this turn$/, () => ({ k: 'turn', what: 'any_attacked', neg: true })],
  [/^if this creature (did|didn'?t) attack this turn$/, m => ({ k: 'turn', what: 'self_attacked', neg: m[1] !== 'did' })],
  // twin (Instill Furor's granted "sacrifice this creature unless it attacked this turn"): the creature that has the ability
  [/^unless (?:it|this creature) attacked this turn$/, () => ({ k: 'turn', what: 'self_attacked', neg: true })],
  [/^if this creature didn'?t attack or come under your control this turn$/, () => ({ k: 'turn', what: 'self_att_or_new', neg: true })],   // t326 (Mad Dog: filter.js, entered or taken this turn too)
  // T21: "as long as it attacked this turn" (Agent Frank Horrigan: a static of its own), "if you've lost life this turn" /
  // "as long as you've lost life this turn" (Essence Channeler): the controller lost any life this turn (Game#lostThisTurn)
  [/^as long as (?:it|this creature) attacked this turn$/, () => ({ k: 'turn', what: 'self_attacked', neg: false })],
  [/^as long as (?:it|they|this creature|~) (?:hasn'?t|haven'?t) dealt combat damage yet$/, () => ({ k: 'turn', what: 'self_cmb_ever', neg: true })],   // twin a5 (Ruric Thar, Magecrusher)
  [/^if it attacked or blocked since your last upkeep$/, () => ({ k: 'turn', what: 'fought_since_upkeep' })],   // c5c34c (Shape of the Wiitigo: filter.js, Game upkeepTick / foughtTick)
  [/^as long as (?:it|this creature) attacked a battle this turn$/, () => ({ k: 'turn', what: 'self_attacked_battle' })],   // c5c34c (War Historian: filter.js, Game attackedBattleAt)
  // T326 (Kytheon, Hero of Akros): "At end of combat, if Kytheon and at least two other creatures attacked this combat" (the data's
  // trigger condition holds the head): it attacked, and N others did (filter.js self_and_attacked: this combat's attackers)
  [/^(?:at end of combat, )?if (?!(?:a|an|that|target|another|no)\b)([a-z][a-z ,'-]*?) and at least (two|three|four|\d+) other creatures attacked this combat$/, (m, t, raw) => (/^(?:it|this creature)$/.test(m[1]) || nameWord(m[1].split(' ')[0], raw) ? { k: 'turn', what: 'self_and_attacked', n: num(m[2]), neg: false } : null)],
  [/^if (?!(?:a|an|that|target|another|no)\b)([a-z][a-z ,'-]*?) attacked this combat$/, (m, t, raw) => (/^(?:it|this creature)$/.test(m[1]) || nameWord(m[1].split(' ')[0], raw) ? { k: 'turn', what: 'self_attacked', neg: false } : null)],   // Tolsimir (one combat a turn, as a rule)
  [/^if this (creature|permanent|artifact|enchantment) is still on the battlefield$/, m => ({ k: 'self_zone', name: 'this ' + m[1], zones: ['battlefield'] })],   // T326 (Auratouched Mage)
  [/^if (?!(?:a|an|that|target|another|no|it)\b)([a-z][a-z ,'-]*?) is still on the battlefield$/, (m, t, raw) => (nameWord(m[1].split(' ')[0], raw) ? { k: 'self_zone', name: m[1], zones: ['battlefield'] } : null)],   // Shirei
  [/^if (?!(?:a|an|that|target|another|no)\b)([a-z][a-z ,'-]*?) is in the command zone$/, (m, t, raw) => (nameWord(m[1].split(' ')[0], raw) ? { k: 'self_zone', name: m[1], zones: ['command'] } : null)],   // Oloro
  [/^if (?:it|this creature) dealt combat damage to a player this turn$/, () => ({ k: 'self_cdmg' })],
  [/^if (?:it|this creature) regenerated this turn$/, () => ({ k: 'self_regen' })],   // T326 (Spiny Starfish: Game#regenerate obj.regenLog)
  // e2 (Marchesa, Resolute Monarch): at your upkeep, no combat damage to you since your last turn (Game#noteDealt cdmgSeq)
  [/^if you haven'?t been dealt combat damage since your last turn$/, () => ({ k: 'no_cdmg_since_turn' })],   // Wave of Rats (Game cdmgTo)
  [/^if you'?ve cast a spell with mana value (\w+) or greater this turn$/, m => (num(m[1]) == null ? null : { k: 'mv_cast', n: num(m[1]) })],   // Rhino, Barreling Brute
  [/^if enchanted creature has (flying|toxic|trample|deathtouch|lifelink|haste|vigilance|menace|reach|first strike|double strike|infect)$/, m => ({ k: 'host_kw', kw: m[1] })],   // Maze's Mantle
  [/^if enchanted equipment is attached to a creature$/, () => ({ k: 'host_eq_on' })],
  [/^(?:as long as|if) (?:this (?:equipment|aura|artifact|permanent)|~) is attached to a creature$/, () => ({ k: 'self_on_creature' })],   // T224: Pact Weapon; (T243: also "this artifact" / "~": Summoning Materia, Mirrormind Crown)   // Artificer's Hex
  [/^(?:if|as long as) you(?:'ve| have)? lost life this turn$/, () => ({ k: 'turn', what: 'you_lost', n: 1 })],
  [/^if you(?:'ve| have)? lost (\w+) or more life this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'you_lost', n: num(m[1]) })],   // trip3 (The Book of Vile Darkness)
  [/^if you discarded a card this turn$/, () => ({ k: 'turn', what: 'you_discarded' })],
  [/^if you didn'?t play a land this turn$/, () => ({ k: 'turn', what: 'land_played', neg: true })],
  [/^if this creature was dealt damage this turn$/, () => ({ k: 'turn', what: 'hurt', who: 'self' })],
  // T300 (Hawkeye, Avenging Archer): "if <this creature / its name> dealt damage to it this turn" about the event's creature (Game hurtBy;
  // filter.js checks the name is the source's own, else a gap)
  [/^if (this creature|~|[a-z][a-z' ,-]*?) dealt damage to (?:it|that creature) this turn$/, m => ({ k: 'turn', what: 'hurt_by', who: m[1] })],
  [/^if no creatures died this turn$/, () => ({ k: 'turn', what: 'died', n: 1, neg: true })],
  // c5c34c (Inferno Trap): "if you've been dealt damage by two or more creatures this turn" (Game hurt: hurtByCr)
  [/^if you'?ve been dealt damage by (\w+) or more creatures this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'you_hurt_cr', n: num(m[1]) })],
  [/^if you were dealt (\w+) or more damage this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'you_hurt', n: num(m[1]) })],
  [/^if you gained (or|and) lost life this turn$/, m => ({ k: 'turn', what: 'gain_loss', both: m[1] === 'and' })],
  [/^if you'?ve cast (\w+) or more instant and sorcery spells this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'inst_sorc', n: num(m[1]) })],
  [/^as long as (?:it|this [a-z]+) entered (?:the battlefield )?this turn$/, () => ({ k: 'turn', what: 'self_entered', who: 'self' })],   // a static of its own (Zurgo and Ojutai, Thrasta)
  [/^if (this (?:creature|land|artifact|permanent)|that creature|[a-z][a-z'-]*) (entered|didn'?t enter the battlefield) this turn$/, (m, t, raw) => {
    const plain = /^(this|that) creature$|^this (?:land|artifact|permanent)$/.test(m[1]);   // (T5: "this land", Mirrex)
    if (!plain && (/^(it|that|this|a|an)$/.test(m[1]) || !nameWord(m[1], raw))) return null;   // a name: capitalised in the printed words
    return { k: 'turn', what: 'self_entered', who: m[1] === 'that creature' ? 'it' : 'self', neg: /didn/.test(m[2]) };
  }],
  // P33d. New turn memory: "if you descended this turn" (a permanent card put into your graveyard: Game#move turnLog('gyPerm');
  // Brass's Tunnel-Grinder, Enterprising Scallywag, Molten Collapse), "if 4 or more damage was dealt to it this turn" (the
  // Zuberas: o.dmgAmt), "if that creature was dealt excess damage this turn" (Maarika), "if you lost life last turn" (Paladin
  // of Atonement: Table#_beginTurn lostLastTurn), "if you've cast both a creature spell and a noncreature spell this turn"
  // (Fae Offering), "if that player had another land enter the battlefield under their control this turn" (Confounding
  // Conundrum), "if this creature dealt damage to an opponent this turn" (Dunerider Outlaw: o.dmgTo), "if you put a counter on a
  // creature this turn" (Lasting Tarfire: Game#putCounters)
  [/^if you descended this turn$/, () => ({ k: 'turn', what: 'descended' })],
  [/^if (\w+) or more damage was dealt to (it|this creature) this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'dmg_amt', who: m[2] === 'it' ? 'it' : 'self', n: num(m[1]) })],
  [/^if (that creature|it) was dealt excess damage this turn$/, () => ({ k: 'turn', what: 'excess' })],
  [/^if you had (another )?creatures? enter the battlefield under your control last turn$/, m => ({ k: 'cr_entered_last', other: !!m[1] })],   // Ephara, God of the Polis
  [/^if that creature had to attack this combat$/, () => ({ k: 'had_to_atk' })],   // Firkraag, Cunning Instigator (goad: Game#mustAttackNow)
  [/^if you lost life last turn$/, () => ({ k: 'lost_last_turn' })],
  [/^if you'?ve cast both a creature spell and a noncreature spell this turn$/, () => ({ k: 'turn', what: 'crea_noncrea' })],
  [/^if that player had another land enter the battlefield under their control this turn$/, () => ({ k: 'turn', what: 'that_pl_land2' })],
  [/^if this creature dealt damage to an opponent this turn$/, () => ({ k: 'turn', what: 'self_hit_opp' })],
  [/^if you put a counter on a creature this turn$/, () => ({ k: 'turn', what: 'ctr_creature' })],
  [/^(?:as long as )?you'?ve put one or more \+1\/\+1 counters on a creature this turn$/, () => ({ k: 'p11_by' })],   // Sigardian Paladin
  [/^(?:if|as long as) you(?:'ve)? put (a counter|one or more \+1\/\+1 counters) on (?!(?:a|an|target|another|each)\b)([a-z][a-z ,'-]*?) this turn$/, (m, t, raw) => (/^(?:this creature|it)$/.test(m[2]) || nameWord(m[2].split(' ')[0], raw) ? { k: 'ctr_put_self', p11: /\+1/.test(m[1]) } : null)],   // Fractal Tender, Beast
  // how the object came: "if it entered from your graveyard or you cast it from your graveyard" (Prized Amalgam, Grist), "if
  // that creature entered from a graveyard or you cast it from a graveyard" (Breathless Knight), "if it wasn't cast" (Preston,
  // the Vanisher), "if he was cast" (Anti-Venom: the creature itself)
  // T5: "Whenever one or more other creatures you control enter, if one or more of them entered from a graveyard or was cast from
  // a graveyard" (Celes, Rune Knight): any creature of the group that entered together (Game: etbGroup), other than this one
  [/^if one or more of them entered from (your|a) graveyard or (?:was|were) cast from (?:your|a) graveyard$/, m => ({ k: 'from_gy_group', yours: m[1] === 'your' })],
  [/^if one or more of them entered from exile or (?:was|were) cast from exile$/, () => ({ k: 'from_ex_group' })],   // T326 (Extraordinary Journey): any player's creatures, entered together
  [/^if (it|that creature) entered from (your|a) graveyard or you cast it from (?:your|a) graveyard$/, m => ({ k: 'from_gy', yours: m[2] === 'your' })],
  [/^if an opponent was dealt combat damage by a legendary creature this turn$/, () => ({ k: 'opp_cdmg_legend' })],   // T228 (Blitzball; Game#damage legCdmgKey)
  [/^if you cast them and (there (?:is|are) .+)$/, m => { const b = readText('if ' + m[1]); return b.k === 'text' ? null : { k: 'and', parts: [{ k: 'was_cast', who: 'self', neg: false }, b] }; }],   // T228 (Ran and Shaw: the second half has an "and/or" the generic and-split leaves alone)
  [/^if you cast them$/, () => ({ k: 'was_cast', who: 'self', neg: false })],   // T228: a plural-named creature's own enters trigger (Ran and Shaw)
  // T228: "if an Assassin crewed it this turn" (Adrestia): a creature of that subtype among those that crewed it this turn (Game#crew crewersTurn)
  [/^if an? ([a-z]+) crewed it this turn$/, m => ({ k: 'crewed_by', sub: m[1] === 'creature' ? null : m[1] })],
  // e2 (Mighty Servant of Leuk-o): "if it was crewed by exactly two creatures": the crew that just made it crewed (evt.crewers of becomes_crewed)
  [/^if it was crewed by exactly (one|two|three|four|five) creatures?$/, m => ({ k: 'crewed_n', n: { one: 1, two: 2, three: 3, four: 4, five: 5 }[m[1]] })],
  [/^if (it|he|she|they) (was|wasn'?t) cast$/, m => ({ k: 'was_cast', who: m[1] === 'it' ? 'it' : 'self', neg: m[2] !== 'was' })],
  // "if your team controls another Warrior" (Bull-Rush Bruiser): no teams at a Commander table, so your team is you (810 is
  // Two-Headed Giant only); "if this card is in your graveyard with a creature card directly above it" (Death Spark)
  [/^if your team controls (.+)$/, m => (/\bthat\b|same name|for each|more .* than/.test(m[1]) ? null : { k: 'control', clause: m[1] })],
  [/^if (\w+) or more (creature )?cards are above this card$/, m => (num(m[1]) == null ? null : { k: 'self_in_gy', above: num(m[1]), aboveKind: m[2] ? 'creature' : null })],   // c5c34c (Ashen Ghoul: its graveyard activation)
  [/^if this card is in your graveyard with a creature card directly above it$/, () => ({ k: 'self_in_gy', directly: true })],
  // "if the amount of mana spent to cast it was less than its mana value" (Ancient Cellarspawn: the spell cast)
  [/^if the amount of mana spent to cast it was less than its mana value$/, () => ({ k: 'spent_lt_mv' })],
  // T326 (The First Tyrannic War): "You may put a creature card … onto the battlefield. If its mana cost contains {X}": the card put (107.3)
  [/^if its mana cost contains \{x\}$/, () => ({ k: 'cost_x' })],
  // T326 (Creeping Renaissance): "Choose a permanent type. Return all cards of the chosen type …" filed as the branch's condition:
  // the choice, made as the branch runs (filter.js), and always true
  [/^choose a permanent type\.?$/, () => ({ k: 'choose_ptype' })],
  // T326: "Note a creature type that hasn't been noted for this Saga. When you next cast a creature spell of that type this turn, that
  // creature enters with an additional +1/+1 counter on it" (Long List of the Ents): the noted type's next creature spell (effects.js runList)
  [/^when you next cast a creature spell of that type this turn$/, () => ({ k: 'note_next' })],
  // T326 (Rashmi and Ragavan): "if it's a spell with mana value less than the number of artifacts you control": the card the
  // exile before it took (a nonland card: a spell when cast), against your permanents of that type now
  // T326 (Discover the Impossible): "if it's an instant spell with mana value 2 or less": the card the exile before it took
  [/^if it'?s an? (instant|sorcery|creature|artifact|enchantment|instant or sorcery) spell with mana value (\d+) or less$/, m => ({ k: 'it_spell_mv', types: m[1].split(' or '), n: +m[2] })],
  [/^if it'?s a spell with mana value less than the number of (artifact|creature|enchantment|land)s you control$/, m => ({ k: 'spell_mv_lt', kind: m[1] })],
  // T326 (Danse Macabre, Revivify): a d20 table's "Roll a d20 and add …" the data filed as a branch (empty, or with the first row's
  // "On a result of 14 or less"); "On a result of 15 or greater" (filter.js d20Roll: one roll, changed by d20Mod)
  [/^roll a d20 and (?:add|subtract) [^.]+\.?$/, (m, t, raw) => (d20Mod(raw) ? { k: 'd20_roll' } : null)],
  [/^roll a d20 and (?:add|subtract) [^.]+\. on a result of (\d+) or (less|greater|more)$/, (m, t, raw) => (d20Mod(raw) ? { k: 'd20_row', n: +m[1], le: m[2] === 'less' } : null)],
  [/^on a result of (\d+) or (less|greater|more)$/, m => ({ k: 'd20_row', n: +m[1], le: m[2] === 'less' })],
  // T326 (Disorienting Choice): "Then if one or more of the chosen permanents are still on the battlefield, you search … up to that
  // many": the targets of the step before still there (filter.js: their count is "that many", ctx.amount)
  [/^(?:then )?if one or more of the chosen permanents are still on the battlefield$/, () => ({ k: 'chosen_still' })],
  // T326 (Inferno of the Star Mounts): "{R}: … gets +1/+0 until end of turn. When its power becomes 20 this way, it deals 20 damage to
  // any target": a reflexive trigger (603.12) when the pump just made its power that number (effects.js runList queues it)
  [/^when its power becomes (\d+) this way$/, m => ({ k: 'power_becomes', n: +m[1] })],
  [/^when one or more (?:equipment|auras) become attached to that creature this way$/, () => ({ k: 'attached_way' })],   // T326 (Thorin, Mountain-king)
  [/^when you pay this cost one or more times$/, () => ({ k: 'paid_times' })],
  [/^you sacrifice an? ([a-z]+) or pay ((?:\{[^}]+\})+)$/, m => ({ k: 'sac_or_pay', sub: m[1], cost: m[2] })],   // T326 (Nimble Hobbit: "you may sacrifice a Food or pay {2}{W}. When you do, …": effects.js runList pays it, then the effect)   // T326 (Primal Adversary: a branch; effects.js PAID_TIMES pays and queues it)
  // T326 (Oblivious Bookworm): "unless a permanent entered the battlefield face down under your control this turn or you turned a
  // permanent face up this turn" (Game#putFaceDown faceDownKey, Game#turnFaceUp turnedUpKey)
  [/^unless a permanent entered the battlefield face down under your control this turn or you turned a permanent face up this turn$/, () => ({ k: 'face_turn', neg: true })],
  // T326 (Cait, Cage Brawler): "if you discarded the card with the greatest mana value among those cards or tied for greatest":
  // the cards this ability's discards took, every player's (effects.js ctx.discardsAll)
  [/^if you discarded the card with the greatest mana value among those cards(?: or tied for greatest)?$/, () => ({ k: 'disc_top_mv' })],
  // T326 (Vexing Devil): "any opponent may have it deal 4 damage to them" as a branch's condition: the damage under it asks each
  // player (read/damage.js volunteer, rdCond on the branch); the branch itself always runs
  [/^(?:any|an) (?:opponent|player) may have (?:it|~|this creature|[a-z][a-z' ,-]*?) deal (?:\d+|x) damage to them$/, () => ({ k: 'volunteer' })],
  // T326 (Unravel): "Counter target spell. If the amount of mana spent to cast that spell was less than its mana value": the spell countered
  [/^if the amount of mana spent to cast that spell was less than its mana value$/, () => ({ k: 'spent_lt_mv', of: 'countered' })],
  // T326 (Bane's Contingency): "Counter target spell. If that spell targets a commander you control": what the countered spell targets
  // T326 (Legion's Initiative): "At the beginning of the next combat, return those cards …": a delayed trigger at the next
  // combat of any turn (effects.js runList; Game#combatPhase nextCombat)
  [/^at the beginning of the next combat( this turn)?$/, m => (m[1] ? { k: 'next_combat', thisTurn: true } : { k: 'next_combat' })],   // (c5c34c The Wrath of Khan: "this turn", effects.js)
  // T326 (Celestial Reunion): "If this spell's additional cost was paid and the revealed card is the chosen type" (Game#cast
  // behold typeChoice: obj.addlPaid, obj.chosenType; the card the search before it found)
  [/^if this spell'?s additional cost was paid and the revealed card is the chosen type$/, () => ({ k: 'addl_type' })],
  // T326 (Turtles in Time): "Each player may shuffle their hand and graveyard into their library, then each player who does draws
  // seven cards": the draw under it asks each player (read/draw.js rd.wheel sets the branch's rdCond); read here for the lock
  [/^each player may shuffle their hand and graveyard into their library$/, () => ({ k: 'each_may_wheel' })],
  // T326 (Celestial Judgment): "For each different power among creatures on the battlefield, choose a creature with that power.":
  // one creature of each power, chosen by this ability's controller; "not chosen this way" spares them (effects.js runList)
  [/^for each different (power|toughness|mana value) among creatures on the battlefield$/, m => ({ k: 'each_stat_choose', stat: m[1] })],
  // e2 (Krenko's Buzzcrusher): "For each land destroyed this way, its controller may search …": the effect under it once for each
  // permanent of that kind the destroy before it put into a graveyard, "its controller" the player who controlled it (ctx.diedCtl;
  // effects.js runList each_died)
  [/^for each (land|creature|artifact|enchantment|permanent) destroyed this way$/, m => ({ k: 'each_died', kind: m[1] })],
  // T326 (Call to the Void): the secret choice is the destroy's own reading (read/destroy.js each_chooses pair): the branch runs it
  [/^each player secretly chooses (?:a|an) [a-z ]+ they control and (?:a|an) [a-z ]+ they don'?t control\. then those choices are revealed\.?$/, () => ({ k: 'by_sub' })],
  // T326 (Vivien's Stampede): "At the beginning of the next main phase this turn, draw …": a delayed trigger made as it resolves, the
  // effect then (effects.js runList next_main_turn: Game#atMain, run at this turn's postcombat main)
  [/^at the beginning of the next main phase this turn$/, () => ({ k: 'next_main_turn' })],
  // T326 (Pia's Revolution): "return that card to your hand unless target opponent has this enchantment deal 3 damage to them":
  // the branch (its sub the damage) before the return it stops (effects.js runList unless_tp_dmg)
  [/^unless target opponent has this (?:enchantment|creature|artifact|permanent) deal (\d+|one|two|three|four|five|six|seven) damage to them$/, m => (num(m[1]) ? { k: 'unless_tp_dmg', n: num(m[1]) } : null)],
  // T326 (Mana Clash): its coin loop's own words (read/flip_coin.js clash: the flip_coin op runs the loop; these effects are rdBy)
  // e2 (Craig Boone, Novac Guard): "… deals damage … to up to one target creature unless that creature's controller has ~ deal that
  // much damage to them": that controller chooses: the same amount to them instead (effects.js runList unless_ctl_much)
  [/^unless that creature'?s controller has (?:this creature|~|[a-z][a-z0-9' ,-]*?) deal that much damage to them$/, () => ({ k: 'unless_ctl_much' })],
  [/^each player who discarded a card this way$/, () => ({ k: 'disc_each' })],
  [/^if damage is prevented this way$/, () => ({ k: 'by_prevent' })],
  [/^whenever damage from a creature is prevented this way$/, () => ({ k: 'by_prevent' })],
  [/^if damage from an? (?:white|blue|black|red|green) source is prevented this way$/, () => ({ k: 'by_prevent' })],   // T326 (Honorable Passage: read/prevent_damage.js then srcColour)
  [/^if this card is exiled with an? [a-z]+ counter on it$/, () => ({ k: 'by_self_tick' })],   // T326 (Darigaaz Reincarnated: Game#suspendUpkeep, from exile)
  [/^if that creature has the keyword and (?:~|[a-z][a-z0-9' ,-]*?) doesn'?t$/, () => ({ k: 'by_kw_mirror' })],   // T326 (Super-Adaptoid: read/repeat_for_each.js kw_mirror checks each keyword)   // T326 (Judgment of Alexander: the prevention's rider, prevent.js cmd_strike)
  [/^when it deals excess damage this way$/, () => ({ k: 'excess_reflex' })],   // T326 (Unleash the Inferno): a reflexive trigger on the damage before it (effects.js REFLEX_IF, ctx.excessDealt)
  [/^if it has the same name as a permanent$/, () => ({ k: 'same_name_perm' })],   // T326 (Retraced Image: the card the reveal before it showed)
  // T326 (Oath of Lieges, Oath of Druids): "that player chooses target player who controls more lands than they do and is their
  // opponent": the upkeep's player has such an opponent (filter.js oath); "the first player" of the sub is that player
  [/^that player chooses target player who controls more (lands|creatures) than they do and is their opponent$/, m => ({ k: 'oath', kind: m[1] })],
  // c5 (Oath of Ghouls): "… whose graveyard has fewer creature cards in it than their graveyard does and is their opponent"
  [/^that player chooses target player whose graveyard has fewer creature cards in it than their graveyard does and is their opponent$/, () => ({ k: 'oath', kind: 'gy_fewer' })],
  // c5 (Oath of Scholars): "… who has more cards in hand than they do and is their opponent"
  [/^that player chooses target player who has more cards in hand than they do and is their opponent$/, () => ({ k: 'oath', kind: 'hand' })],
  [/^if (?:this creature|this vehicle|~) attacked or blocked this combat$/, () => ({ k: 'eoc_fought' })],   // T326 (Daredevil Dragster: the end-of-combat event's fighters, read/trigger_turn_ends.js)
  [/^if one or more ([a-z]+) cards were put into that graveyard this way$/, m => ({ k: 'milled_type', type: m[1] })],   // T326 (Helm of Obedience: the mill before it, ctx.milled)
  [/^if the revealed land card was an? [a-z]+$/, () => ({ k: 'by_dmg_double' })],   // T326 (Goblin Charbelcher: read/damage.js doubleIfHit on the damage before it)
  [/^if mana from a treasure was spent to activate this ability$/, () => ({ k: 'treasure_act' })],
  [/^if mana from a treasure was spent to cast it or activate it(?: \(also covers activating an ability\))?$/, () => ({ k: 'treasure_evt' })],   // T326 (Vazi, Keen Negotiator): the event's spell or activation
  [/^if life was paid to activate it$/, () => ({ k: 'life_paid_act' })],   // c5c34c (Verrak, Warped Sengir: the activation's life, Game#actEvent evt.lifePaid)   // T326 (Forsworn Paladin: Game#activate ctx.treasureMana)
  // T326 (Brass Herald): "As this creature enters, choose a creature type." filed as a branch with no sub: the choice is made as it
  // enters (game.js enterChoices, read/choose.js); the branch itself does nothing
  // ("Choose a card name." is not here: The Clone Saga III heads a delayed trigger with it, READ_TAIL choose_name_then)
  [/^choose a (?:creature type|colou?r|card type|number)$/, () => ({ k: 'enter_choice' })],
  // T326 (Bitter Feud): Game#_entered keeps them in obj.chosenPlayers; the replacement is read/damage.js modOf
  [/^as (?:this [a-z]+|~) enters(?: the battlefield)?, choose two players\.?$/, () => ({ k: 'enter_choice' })],
  [/^each player whose coin comes up tails$/, () => ({ k: 'by_flip' })],
  [/^until both players'? coins come up heads on the same flip$/, () => ({ k: 'by_flip' })],
  // T326 (Y'shtola Rhul): "if it's the first end step of the turn" (Game#yourTurn endNth)
  [/^(?:then )?if it'?s the first end step of the turn$/, () => ({ k: 'first_end_step' })],
  // T326 (Etrata, the Silencer): "That player loses the game if they own three or more exiled cards with hit counters on them."
  [/^that player loses the game if they own (\w+) or more exiled cards with ([a-z]+) counters on them\.?$/, m => (num(m[1]) ? { k: 'owns_exiled_ctr', n: num(m[1]), kind: m[2] } : null)],
  // T326 (Dance with Calamity): "If the total mana value of the cards exiled this way is 13 or less" (ctx.exiled; read/exile.js pushLuck)
  [/^if the total mana value of the cards exiled this way is (\d+) or (less|greater)$/, m => ({ k: 'exiled_mv_total', n: +m[1], less: m[2] === 'less' })],
  // T326 (The Clone Saga III): "Choose a card name." heading its delayed trigger (effects.js runList choose_name_then)
  [/^choose a card name\.?$/, () => ({ k: 'choose_name_then' })],
  // T326 (Fblthp, the Lost): "If it entered from your library or was cast from your library" (Game: obj.enteredFrom, obj.castFrom)
  [/^if it entered from your library or was cast from your library$/, () => ({ k: 'from_library' })],
  // T326 (Peer Pressure): "If you control more creatures of that type than each other player" (the type chosen before it: src.chosenType)
  [/^if you control more creatures of (?:that|the chosen) type than each other player$/, () => ({ k: 'most_of_type' })],
  // T326 (Yidaro, Wandering Monster): "if you've cycled a card named <name> four or more times this game" (Game#discard cycledNames)
  [/^if you'?ve cycled a card named (.+?) (\w+) or more times this game$/, m => (num(m[2]) ? { k: 'cycled_named', name: m[1], n: num(m[2]) } : null)],
  // T326 (Dash Hopes): "any player may pay 5 life. If a player does, …": each player in turn order may pay (filter.js any_pay_life)
  [/^any player may pay (\d+|one|two|three|four|five|six|seven|eight|nine|ten) life$/, m => (num(m[1]) ? { k: 'any_pay_life', n: num(m[1]) } : null)],
  [/^if that spell targets an? (creature|permanent|commander)( you control)?$/, m => ({ k: 'spell_aims', noun: m[1], mine: !!m[2] })],
  // P33d, more single-card wordings that complete a card: "if an opponent lost life last turn" (Feast on the Fallen), "If you
  // didn't gain life this turn" (Doctor Jane Foster), "if that player didn't cast a spell this turn" (Impatience), "if an
  // enchantment was put into your graveyard from the battlefield this turn" (Kami of Transience), "if an artifact or creature
  // was put into a graveyard from the battlefield this turn" (Ichor Shade), "three or more cards were put into your graveyard
  // from anywhere other than the battlefield this turn" (Dimir Strandcatcher), "if Firemane Angel is in your graveyard or on
  // the battlefield", "if the number of permanents is even" (Chaos Lord), "if your opponents control no permanents with bounty
  // counters on them" (Chevill), "if you control three or more creatures that each have toughness greater than their power"
  // (Catapult Fodder), "if this creature is enchanted by two or more Auras" (Kitsune Mystic), "if she has nine or more time
  // counters on her" (Kes), "if a +1/+1 counter was put on a permanent under your control this turn" (Fairgrounds Trumpeter)
  [/^if an opponent lost life last turn$/, () => ({ k: 'lost_last_turn', opp: true })],
  [/^if an opponent was dealt noncombat damage last turn$/, () => ({ k: 'nc_hurt_last', opp: true })],
  [/^(?:activate only )?if an opponent (?:has been|was) dealt noncombat damage this turn$/, () => ({ k: 'nc_hurt_now', opp: true })],   // twin a122 (Grim Repriser: Game#noteDealt ncHurtKey, this turn)   // tw a19 (Command the Stage: Game#noteDealt ncHurtKey, Table#_beginTurn ncHurtLast)
  [/^if you didn'?t gain life this turn$/, () => ({ k: 'turn', what: 'gained', n: 1, neg: true })],
  [/^if that player didn'?t cast a spell this turn$/, () => ({ k: 'that_pl', who: 'that', spells0: true })],
  [/^if that player didn'?t cast a creature spell this turn$/, () => ({ k: 'that_pl', who: 'that', spells0: true, creature: true })],   // c5 (Predatory Advantage: creatureSpellsThisTurn)
  [/^if that player lost less than (\w+) life this turn$/, m => (num(m[1]) == null ? null : { k: 'that_pl', who: 'that', lostLt: num(m[1]) })],   // T191 (Lolth's emblem; filter.js that_pl)
  [/^if an? (artifact|creature|enchantment|land|planeswalker)(?: or (artifact|creature|enchantment|land|planeswalker))? was put into (your|a) graveyard from the battlefield this turn$/, m => ({ k: 'turn', what: 'gy_bf', kinds: [m[1], m[2]].filter(Boolean), any: m[3] === 'a' })],
  // e3 (Case of the Gorgon's Kiss): every player's graveyard counts, creature cards only (Game#move turnLog gyBf / gyNotBf; filter.js)
  [/^if (\w+) or more creature cards were put into graveyards from anywhere this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'all_gy_creature_cards', n: num(m[1]) })],
  [/^if an opponent had (\w+) or more cards put into their graveyard from anywhere this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'opp_gy_cards', n: num(m[1]) })],   // T326 (Ravenous Trap; Game#move turnLog gyBf / gyNotBf)
  [/^(?:if )?(\w+) or more cards were put into your graveyard from anywhere other than the battlefield this turn$/, m => (num(m[1]) == null ? null : { k: 'turn', what: 'gy_not_bf', n: num(m[1]) })],
  [/^if ([a-z][a-z' ,-]*?) is in your graveyard or on the battlefield$/, m => ({ k: 'self_zone', name: m[1], zones: ['battlefield', 'graveyard'] })],
  [/^if the number of permanents is (even|odd)$/, m => ({ k: 'perm_parity', parity: m[1] })],
  [/^if your opponents control no permanents with ([a-z+\/0-9-]+) counters on them$/, m => ({ k: 'opp_ctr_none', kind: m[1] })],
  [/^if you control (\w+) or more creatures that each have toughness greater than their power$/, m => (num(m[1]) == null ? null : { k: 'tough_gt', n: num(m[1]) })],
  [/^if this creature is enchanted by (\w+) or more auras$/, m => (num(m[1]) == null ? null : { k: 'auras_on', n: num(m[1]) })],
  [/^if (?:she|he) has (\w+) or more ([a-z+\/0-9-]+) counters on (?:her|him)$/, m => (num(m[1]) == null ? null : { k: 'counters', who: 'self', kind: m[2], cmp: '>=', n: num(m[1]) })],
  [/^if an? \+1\/\+1 counter was put on a permanent under your control this turn$/, () => ({ k: 'turn', what: 'p11_yours' })],
  // "Activate only if you control three or more lands with the same name" (Sceptre of Eternal Glory: the D1c acceptance card)
  [/^(?:activate only )?if you control (\w+) or more (artifact|creature|land|enchantment)s with the same name\.?$/, m => (num(m[1]) == null ? null : { k: 'same_name', n: num(m[1]), type: m[2] })],
  // T46: this card by its own name, any condition its "this creature" form reads: "if Taigam attacked this turn" (Taigam, Ojutai
  // Master) is "if this creature attacked this turn". The subject is the whole run of words capitalised in the printed words
  // ("Cyclonus's" -> "this creature's"); only here at the tail (nothing else read it); filter.js evalRd 'self_alias' answers
  // only when the source's own name starts with it (anything else stays a gap at use)
  [/^(if|as long as|unless) (.+)$/, (m, t, raw) => {
    const ws = m[2].split(' '), sub = [];
    for (const w of ws) { const b = w.replace(/'s$/, ''); if (sub.length < 4 && /^[a-z][a-z-]*$/.test(b) && nameWord(b, raw)) { sub.push(w); if (b !== w) break; } else break; }
    if (!sub.length || sub.length === ws.length || /^(?:it|he|she|they|this|that|you|your|an?|the|each|any|no|another|target|enchanted|equipped|there)$/.test(sub[0]) && !(sub[0] === 'the' && sub.length > 1)) return null;   // T326: a name that begins "The" (The Lunar Whale), capitalised in the printed words
    const poss = /'s$/.test(sub[sub.length - 1]), name = sub.join(' ').replace(/'s$/, '');
    const text = m[1] + (poss ? " this creature's " : ' this creature ') + ws.slice(sub.length).join(' ');
    let r; try { r = readText(text); } catch (_) { return null; }
    if (!r || (r.k === 'text' && !WORDS.some(re => re.test(legacyNorm(text))))) return null;
    return { k: 'self_alias', name, cond: { text } };
  }],
];
// "a Bird, Frog, Otter, or Rat" / "creature" / "Angel or Berserker" -> { k: 'turn', what: 'entered', n, kinds } (null: a word not read)
function entered(n, phrase, raw) {
  if (n == null) return null;
  const kinds = phrase.split(/,? or |, /).map(w => w.trim()).filter(Boolean);
  for (const w of kinds) if (!(KNOWN.has(w) || (/^[a-z]+$/.test(w) && nameWord(w, raw)) || /^[a-z]+$/.test(w) && raw === lc(raw))) return null;
  return { k: 'turn', what: 'entered', n, kinds };
}
const STAT = { 'cards in hand': 'hand', creatures: 'creatures', lands: 'lands', life: 'life' };
// The words of "it's a(n) …": colours, supertypes, card types, "non…", and subtypes (capitalised in the printed words).
const KNOWN = new Set(['double-faced', 'white', 'blue', 'black', 'red', 'green', 'colorless', 'multicolored', 'monocolored', 'legendary', 'basic', 'nonbasic', 'snow', 'token',
  'artifact', 'creature', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle', 'kindred', 'permanent']);
const ATT = new Set(['enchanted', 'equipped']);
const nameWord = (w, raw) => new RegExp('\\b' + w.charAt(0).toUpperCase() + w.slice(1) + '\\b').test(String(raw || ''));
/** "artifact creature" -> [['artifact','creature']]; "Kraken, Leviathan, Octopus, or Serpent creature" -> each with creature. */
function isWords(phrase, raw) {
  // (T326: "white and/or blue", Lithomantic Barrage: either, or both)
  const alts = phrase.split(/,? or |, | and\/or /).map(a => a.trim().replace(/^an? /, '').split(' ').filter(Boolean));
  if (!alts.length || alts.some(a => !a.length)) return null;
  for (const a of alts) for (const w of a) {
    const base = w.replace(/^non-?/, '');
    // T242: "an enchanted creature" (Karametra's Blessing): a state word beside a type, never alone (filter.js isWord)
    if (!(KNOWN.has(w) || KNOWN.has(base) || (/^[a-z]+$/.test(w) && nameWord(w, raw)) || (ATT.has(w) && a.length > 1))) return null;
  }
  // a trailing card type on the last alternative covers the others too (Kenessos: "a Kraken, …, or Serpent creature card")
  const last = alts[alts.length - 1], tail = last.slice(1).filter(w => KNOWN.has(w));
  if (alts.length > 1 && tail.length) for (const a of alts.slice(0, -1)) if (a.length === 1 && !KNOWN.has(a[0])) a.push(...tail);
  return alts;
}

// The other wordings the evaluator knows (filter.js condition): one pattern each, matched ONCE per condition text
// (words(cond)); the evaluator reads match i as W(i). Numbered: the evaluator refers to them by position.
const WORDS = [
  /^(?:as long as )?(?:equipped|enchanted) creature is legendary$/,   // 0
  /^each player chooses any number of creatures they control with total power \d+ or less$/,   // 1
  /^if the exploited creature had (power|toughness) (\d+) or (greater|less)$/,   // 2
  /^(?:if |as long as )?([a-z]+) (?:was|is) chosen(?: as (?:this|~) [a-z]+ entered)?$/,   // 3 (Citadel Siege: "As long as Dragons was chosen as this enchantment entered")
  /^if (.+?) and a creature named (.+?) are attacking, and you both own and control them$/,   // 4
  /^during your turn, as long as [a-z ,'-]+ has one or more loyalty counters on (?:him|her|it|them)$/,   // 5
  /^during their turn$/,   // 6
  /^(?:clash with an opponent\. )?if you win(?: the clash)?$/,   // 7
  /^whenever (a player casts their|you cast your|an opponent casts their) (second|third) spell each turn$/,   // 8
  /^if (?:that creature|it) (?:is|was) kicked$/,   // 9
  /^if (?:that creature|it) (?:is|was) (?!cast$)(?:an? )?((?:[a-z-]+, )*[a-z-]+,? (?:or|and) (?:an? )?[a-z-]+|[a-z-]+)$/,   // 10 (T99: not "if it was cast": READ_TAIL was_cast; read as a type "cast" it was never true)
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
  /^(?:if|as long as) this (?:permanent|equipment|artifact) (is|isn'?t|is not) a creature$/,   // 40 (e2, Iron Man Armor: "if this Equipment isn't a creature")
  /^(?:if|as long as) this permanent is an aura$/,   // 41
  /^if ([a-z' ,-]+) is (un)?tapped$/,   // 42
  /^a card with two or more card types$/,   // 43
  /^if that card'?s mana value is (less than or equal to|less than|greater than or equal to|greater than|equal to) the number of (\w+) counters you have$/,   // 44
  /^(?:roll a d20\.?\s*)?(\d+)\s*[—–-]\s*(\d+)$/,   // 45   (c5c34c, Recruitment Drive / Farideh's Fireball: the first row filed with the "Roll a d20." before it)
  /^(\d+)(?:\s*\|\s*[a-z][a-z' ,!-]*)?$/,   // 46   (T5: a d20 row with a name of its own, "1 | Trapped!", Treasure Chest)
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
  /^(?:as long as|if) (this creature is|it is|it'?s) (monstrous|renowned|prepared)$/,   // 61 (renowned: P39; prepared: trip3, o.prepared 722.3a)
  /^if (this creature|it) (isn'?t|is not) (monstrous|renowned|prepared)$/,   // 62 (trip3 Woodwork Prodigy: prepared)
  /^as long as an opponent controls an? ([a-z]+)$/,   // 63
  /^during each of your turns$/,   // 64
  /^during your turn, as long as [a-z' ,-]+ has one or more ([a-z]+) counters on (him|her|it|them)$/,   // 65
  /^during each other player'?s untap step$/,   // 66
  /^as long as (this creature|it) is paired with another creature$/,   // 67
  /^(?:activate only )?if creatures you control have total power (\d+) or greater\.?$/,   // 68 (P53d formidable: "Activate only if …")
  /^as long as (it'?s|this creature is) (blocking or blocked by|paired with)\b/,   // 69
  /^without dying$/,   // 70
  /^is put into a graveyard from the battlefield$/,   // 71
  /^when that mana is spent to cast a creature spell that shares a creature type with your commander$/,   // 72
  /^when you spend this mana to cast an? [a-z ]+ spell$/,   // 73
  /^(?:adamant — )?if (?:((?:\{[wubrgc]\})+)|at least (\w+) (white|blue|black|red|green|colorless) mana|at least (\w+) mana of the same colou?r) was spent to cast (?:it|this spell|that spell)$/,   // 74
  /^if mana from a treasure was spent to cast (it|that spell|this spell)$/,   // 75
  /^if it targets an? ([a-z]+)(?: or ([a-z]+))? spell$/,   // 76
  /^(?:this class )?becomes level (\d+)$/,   // 77 (c5c34c, Builder's Talent: "this Class becomes level 3": the trigger's own level, rec.minLevel)
  /^(?:this class is )?level (\d+)(?: or higher)?$/,   // 78 (c5c34c, Builder's Talent: "this Class is level 2 or higher": rec.minLevel, cards.js)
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
  /^if a permanent was (?:put into|returned to) your hand from the battlefield this turn$/,   // 91 (mix18 Miles O'Brien, Transporter Ops: "returned to")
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
  /^if a (?![a-z]+ spell is countered this way$)([a-z]+)/,   // 108 (T326: not "if a permanent spell is countered this way", flow 28)
  /^if (?:that spell|a spell cast from your graveyard this way) would be put into (your|a|their) graveyard(, exile it instead)?$/,   // 109 (T326: Arcane Heist "their", Gale "a spell cast from your graveyard this way")
  /^from anywhere other than their hand$/,   // 110
  /^if (?:there are (?:one or more )?cards|a card is) exiled with (?:this \w+|~|it)$/,   // 111 (Evercoat Ursine: "with it")
  /postcombat main phase|(first|precombat) main phase|^whenever you proliferate$|^when you proliferate$|^whenever you attack\b/,   // 112
  /^if it'?s (white|blue|black|red|green)$/,   // 113
  /^if it'?s attacking$/,   // 114
  /^if (?:it'?s|it was|that card is|it is) an? (non)?(creature|planeswalker|land|artifact|enchantment|instant|sorcery|permanent)(?: card)?$/,   // 115
  /^if (?:it'?s|they'?re) not a token$/,   // 116 (T326: a plural-named permanent, The Notary Hobbits: "if they're not a token")
  /^if it'?s a token$/,   // 117
  /^(?:if|as long as) (?:it'?s|this creature is|~ is) modified$/,   // 118 (Obstinate Gargoyle, Skyward Spider: "has flying as long as it's modified")
  /^if it had no counters on it$/,   // 119
  /^if it had (?:one or more )?counters on it$/,   // 120
  /^if it'?s not an? ([a-z]+)$/,   // 121
  /^if it doesn'?t have a counter of that kind on it$/,   // 122
  /^if (?:its|that creature'?s) (power|toughness) is (\d+) or (greater|less)$/,   // 123
  /^if (?:it|that creature) has (power|toughness) (\d+) or (greater|less)$/,   // 124
  /^if (?:it was|they were) a creature$/,   // 125 (T326: a plural-named card, Tom, Bert, and William)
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
  /^(?:if|as long as|while) (?:your library has no cards in it|there are no cards in your library)$/,   // 141 (T326 Living Conundrum: "as long as there are no cards in your library", "while your library has no cards in it")
  /^if it'?s your main phase$/,   // 142
  /^if it'?s the first combat phase of the turn$/,   // 143
  /^(?:(?:as long as|if) you have )?max speed$/,   // 144 (T326 batch 11: Hazoret, Godseeker's "unless you have max speed")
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
  /^if you cast (?:it|him|her)( from your hand)?$/,   // 160 (tw: "him", Uldaros Theorix)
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
  /^the first (legendary creature|creature|artifact|enchantment|instant or sorcery|instant|sorcery|planeswalker|noncreature) spell you cast each turn$/,   // 172 (T215: legendary creature, Serah Farron)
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
  /\b(first|second|third|fourth|fifth) time (?:this ability has resolved )?this turn\b|^if it'?s the (first|second|third|fourth|fifth) time$/,   // 183   (T5: fourth, Sephiroth)
  /enters untapped/,   // 184
  /^if (?:it'?s|that card is) an? ([a-z]+(?:(?:,| or|, or) [a-z]+)+) card$/,   // 185
  /if it'?s an? ([a-z]+)(?: (creature|permanent))? card/,   // 186
  /(?:it|this [a-z]+|~) has (\w+) or more ([a-z0-9+\/-]+) counters? on it/,   // 187
  /^(?:if|as long as) you control (?:a|an|another) ([a-z]+)$/,   // 188
  /^(?:if|as long as) you control your commander$/,   // 189
  /^(?:their |your )?first (multicolored|instant|sorcery|creature) spell each turn$/,   // 190 (filter: first spell of a kind this turn)
  /^if it'?s the first ([a-z]+) spell(?:, the first ([a-z]+) spell)?,? or the first ([a-z]+) spell(?: other than ([a-z ,'-]+?))? you'?ve cast this turn$/,   // 191
  /^if (?:it|that creature) had (no|a|an|one or more|two or more|three or more) ([a-z0-9+\/-]+) counters? on it$/,   // 192 (P27: the counters it had as it last existed, 603.10a)
  /^(?:activate only )?if you have exactly (zero|one|two|three|four|five|six|seven|eight|\d+) or (zero|one|two|three|four|five|six|seven|eight|\d+) cards in hand$/,   // 193 (T326 The Biblioplex)
  /^if you'?ve activated a loyalty ability (?:of a planeswalker )?this turn$/,   // 194 (b23 Kiora of Salt and Sand; 99's opposite)
  /^∞ — (?:active only once|only while) (?:~|this [a-z]+|the [a-z' -]+?) is harnessed$/,   // 195 (b25 The Mind Stone, The Soul Stone: read/change_type.js harness)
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
/** T326 (Diviner's Portent): "Roll a d20 and add the number of cards in your hand." — the change to a d20 table's roll that the
 *  condition evaluator makes when no roll effect of the ability rolled it (filter.js): { sign, what } or null. */
const D20MOD = { 'the number of cards in your hand': 'hand', 'the greatest power among creatures you control': 'max_power',
  'the toughness of the creature you sacrificed this way': 'sac_tough', 'the number of creature cards in your graveyard that were put there from the battlefield this turn': 'gy_bf_turn',
  'the total mana value of those cards': 'aimed_mv' };   // (trip3: Song of Inspiration, the cards it targeted)   // (T326: Danse Macabre, Revivify)
const d20Mod = text => { const m = /\broll a d20 and (add|subtract) ([^.]+)\./i.exec(String(text || '')); const what = m && D20MOD[m[2].toLowerCase().trim()]; return what ? { sign: m[1].toLowerCase() === 'add' ? 1 : -1, what } : null; };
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
  [/^whenever (a player|you) taps? an? (forest|plains|island|swamp|mountain|land) for mana(?:, (?:that player|you) adds? an additional \{[wubrgc]\})?$/i, true],   // 8 (effects.js)   (T5: the data's condition can hold the whole sentence: Bubbling Muck)
  [/^you may pay any amount of \{([wubrgc])\}\. when you do$/i, true],   // 9 (effects.js)
  [/^otherwise$/i, true],   // 10 (effects.js)
  [/^at the beginning of (?:each combat|the next combat phase) this turn$/i, true],   // 11 (effects.js; T326: "the next combat phase" once, Feral Encounter)
  [/^until (this|~)[a-z ]* leaves the battlefield$/i, true],   // 12 (effects.js)
  [/^you may sacrifice (this \w+|it)\b/i, true],   // 13 (effects.js)
  [/^any opponent may sacrifice (?:a|an) ([a-z ]+?) of their choice[;.,]? ?if (?:a player|one|they|an opponent) does$/i, true],   // 14 (effects.js)
  [/^you may pay \{x\}(?:\{[wubrgc]\})*\. if you do,?$/i, true],   // 15 (effects.js; e2 Tilonalli's Summoner: "{X}{R}", the coloured part paid with X)
  [/^you may pay \{x\}\. if you do,?$/i, true],   // 16 (effects.js)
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
  [/^when(?:ever)? (?:that creature|the creature|it|this creature|a creature dealt damage this way) dies(?: under your control)? this turn$|^whenever a creature dealt damage by that creature dies this turn$|^when that creature dies, if it has an? [a-z0-9+\/-]+ counter on it$|^when that token dies$|^when that creature dies$|^when it'?s put into a graveyard this turn$|^when (?:this creature|this artifact|the creature|the targeted creature|that creature) leaves the battlefield this turn$|^when that creature becomes blocked this turn$/i, true],   // 27 (t326 Phantasmal Mount: "leaves the battlefield this turn", effects.js leaveW: o.whenLeaves) (c5c34c Melira: "when it's put into a graveyard this turn", a creature or artifact it chose) (T326 The Deck of Many Things: "when that creature dies", no "this turn": whenever it dies) (T326 Tatsumasa: "when that token dies", the token it made, whenever that is) (T326 Xira: no "this turn", an intervening counter check) (effects.js; T326: "it … under your control" Desperate Measures, "this creature" Golden Guardian, "whenever a creature dealt damage this way" Ghired's Belligerence)
  [/^if (?:that|the|an? (?:permanent|artifact|creature|enchantment|planeswalker|battle|land|instant|sorcery)(?:(?:,|,? or) (?:artifact|creature|enchantment|planeswalker|battle|land|instant|sorcery))*) spell is countered this way$/i, true],   // 28 (effects.js; T171: "the spell", Delay)
  [/^at end of combat$/i, true],   // 29 (effects.js)
  [/^at the beginning of (the|your) next (end step|turn'?s upkeep|upkeep)$/i, true],   // 30 (effects.js)
  [/^(?:activate )?only (?:if|during)\b/i, true],   // 31 (effects.js)
  [/\barmy\b/i, false],   // 32 (effects.js)
  [/\barmy\b/i, false],   // 33 (effects.js)
  [/^if you put \+1\/\+1 counters on five \w+ this way$/i, true],   // 34 (effects.js)
  [/^if (?:it|this (?:land|artifact|permanent)|~|(.+?)) has an? ([a-z+\/0-9-]+) counters? on it$/i, true],   // 35 (game.js)
  [/^as long as this card is in your graveyard\b/i, true],   // 36 (game.js)
  [/^unless you tap an untapped ((?:permanent|creature|land|artifact)(?: or (?:creature|land|artifact))?) you control$/i, true],   // 37 (effects.js: Command Bridge; T249 "artifact or land": Public Thoroughfare)
  [/^unless you waterbend \{\d+\}$/i, true],   // 38 (effects.js runList: Game#payWaterbend; T5, Waterbending Lesson)
  [/^you may pay (?:one or more|any amount of) \{e\}(?:\. if you do)?$/i, true],   // (c5c34c: Rampaging Aetherhood's data stops before "If you do"; Suppression Ray: "any amount of {E}")   // 39 (effects.js runList: T326, Pia Nalaar, Chief Mechanic; ctx.energyPaid)
  [/^when the (?:creature|permanent) (?:an opponent controls|you don'?t control) dies this turn(?:, (if you control your commander))?$/i, true],   // 40 (effects.js runList, as 27: T326, Fight for the Throne)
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
  for (const [re, mk] of READ) { const m = re.exec(t); if (!m) continue; rd = mk(m, t, text); if (rd) break; }
  if (!rd) {
    const lt = legacyNorm(text), raw = String(text == null ? '' : text);
    // (T326: WORDS 47, a die row's dash, is not the hyphen inside a word: "If it's a double-faced card", Nick Fury)
    const inWordOnly = !/—|–|(?<![a-z])-|-(?![a-z])/.test(lt);
    if (!WORDS.some((re, i) => !(i === 47 && inWordOnly) && re.test(lt)) && !FLOW.some(([re, trim]) => re.test(trim ? raw.trim() : raw)))
      for (const [re, mk] of READ_TAIL) { const m = re.exec(t); if (!m) continue; rd = mk(m, t, text); if (rd) break; }
    // P33b: "Activate only if <condition>" (602.5b): the condition's own words, read as they are read anywhere else, when no
    // pattern above (and no WORDS / FLOW pattern but the generic "activate only" one, FLOW 31) knows the whole sentence
    // e3e415 (Goblin Ski Patrol): "Activate only once and only if you control a snow Mountain." (the once: read/activated.js onceOnly)
    if (!rd && /^activate only once and only if /.test(t)) { const r1 = readText('if ' + String(text).trim().replace(/^activate only once and only if /i, '').replace(/\.$/, '')); if (r1.k !== 'text') rd = r1; }
    if (!rd && /^activate only (?:if|as long as) /.test(t) && !WORDS.some(re => re.test(lt)) && !FLOW.some(([re, trim], i) => i !== 31 && re.test(trim ? raw.trim() : raw))) {
      const it = String(text).trim().replace(/^activate only /i, ''), inner = readText(it);
      if (inner.k !== 'text' || words({ text: it }).some(Boolean)) rd = { k: 'inner', text: it };
    }
    // a static's condition with its "as long as" lost (Butcher's Cleaver: "equipped creature is a Human"): read with it
    if (!rd && /^(?:equipped|enchanted) (?:creature|permanent) is /.test(t)) { const r3 = readText('as long as ' + String(text).trim()); if (r3.k !== 'text') rd = r3; }
    // a static's "as long as <state>" no pattern knows as such: the same state as "if <state>" asks (Brightspear Zealot "as long as
    // you've cast two or more spells this turn", First-Time Flyer "as long as there's a Lesson card in your graveyard")
    if (!rd && /^as long as /.test(t) && !WORDS.some(re => re.test(lt)) && !FLOW.some(([re, trim]) => re.test(trim ? raw.trim() : raw))) {
      const r2 = readText('if ' + String(text).trim().replace(/^as long as /i, ''));
      if (r2.k !== 'text' && r2.k !== 'that_pl') { rd = Object.assign({}, r2); delete rd.instead; }   // (not "defending player is …": an attack's, read by read/restriction.js condOf)
    }
    // "During your turn, as long as Cloud is equipped" (Cloud, Planet's Champion): both
    if (!rd && /^during your turn, (?:as long as|if) /.test(t)) { const r4 = readText(String(text).trim().replace(/^during your turn,\s*/i, '')); if (r4.k !== 'text' && r4.k !== 'that_pl') rd = { k: 'and', parts: [{ k: 'your_turn' }, r4] }; }
    // "as long as it's blocking and you control a snow land" (Snow Devil): two states, each read on its own (t is norm(text),
    // which drops an ability word: s0 drops it too, "Corrupted — if its controller has …" Anoint with Affliction)
    if (!rd && /^(?:as long as|if) .+ (?:and|or) /.test(t) && !/\b(?:and\/or|either)\b/.test(t)) {
      const s0 = String(text).trim().replace(/^(?!addendum\b)[a-z][a-z' -]*? — (?=if |as long as )/i, ''), pre = /^(as long as|if) /i.exec(s0)[0], body = s0.slice(pre.length), re = / (and|or) /gi;
      let m;
      while (!rd && (m = re.exec(body))) {
        const a = readText(pre + body.slice(0, m.index)), b = readText(pre + body.slice(m.index + m[0].length).replace(/^(?:if|as long as) /i, ''));   /* "… or if you've sacrificed a Food" (Bonecache Overseer) */
        if (a.k !== 'text' && b.k !== 'text' && a.k !== 'that_pl' && b.k !== 'that_pl') rd = { k: m[1].toLowerCase() === 'and' ? 'and' : 'either', parts: [a, b] };
      }
    }
  }
  rd = rd || { k: 'text' };
  rd.instead = /\binstead\b/.test(t);
  return rd;
}
/** A condition's fields: read once and kept on it (cond.rd). A metric-only condition is read as text. */
function read(cond) {
  if (!cond) return null;
  const key = String(cond.text == null ? '' : cond.text);
  if (cond.rd && cond.rd._key === key) return cond.rd;
  let rd = readText(key);
  // T326 (Chaos Moon): "count the number of permanents. If the number is odd / even": the data's metric names the count: "if the number of permanents is odd" (filter.js perm_parity)
  { const pm = rd.k === 'text' && /^if the number is (odd|even)$/i.exec(key.trim()); if (pm && cond.metric === 'permanent_count_' + pm[1].toLowerCase()) rd = { k: 'perm_parity', parity: pm[1].toLowerCase(), instead: false }; }
  // b63 (Kathril, Aspect Warper): "put a flying counter on any creature you control if a creature card in your graveyard has flying.
  // Repeat this process for first strike, double strike, …, and vigilance": once per keyword, each when a creature card in its
  // controller's graveyard has it (effects.js branch kw_repeat; "counters put on a creature this way": ctx.kwPutWay)
  { const km = rd.k === 'text' && /^if a creature card in your graveyard has ([a-z ]+)\. repeat this process for ((?:[a-z ]+, )+(?:and )?[a-z ]+)$/i.exec(key.trim());
    if (km) rd = { k: 'kw_repeat', kws: [km[1]].concat(km[2].split(/, (?:and )?/)).map(w => w.trim().toLowerCase()).filter(Boolean), instead: false }; }
  // mix22 (Way of the Mind Sculptor: "Whenever you activate a loyalty ability, if you removed two or more loyalty counters to activate
  // it, draw a card"): the loyalty the activation's cost removed (Game#activateLoyalty evt.loyRemoved; filter.js loy_removed)
  { const lm = rd.k === 'text' && /^if you removed (one|two|three|four|five|\d+) or more loyalty counters to activate it$/i.exec(key.trim());
    if (lm) rd = { k: 'loy_removed', n: { one: 1, two: 2, three: 3, four: 4, five: 5 }[lm[1].toLowerCase()] || +lm[1], instead: false }; }
  try { Object.defineProperty(rd, '_key', { value: key, enumerable: false }); cond.rd = rd; } catch (_) { /* frozen: read again next time */ }
  return rd;
}
// c5 (Scorching Lava): a branch whose only "instead" is its die-exile sub's own ("… and if it would die this turn, exile it instead")
const dieExileOnly = e => e.op === 'branch' && [].concat(e.sub || []).some(x => x && x.op === 'exile' && x.condition && /^if (?:it|that creature) would die this turn$/i.test(String(x.condition.text || '').trim())) && !/\binstead\b/i.test(String(e.text || '').replace(/\bif (?:it|that creature) would die this turn,? exile it instead\b/gi, '')) && !/\binstead\b/i.test((e.condition && e.condition.text) || '');
/** The effect's flow word "instead": its own words, its condition's, or its lone sub-effect's. */
const INSTEAD = new WeakMap();
function insteadOf(e) {
  if (!e || typeof e !== 'object') return false;
  if (INSTEAD.has(e)) return INSTEAD.get(e);
  const one = e.op === 'branch' && e.sub && e.sub.length === 1 ? e.sub[0].text || '' : '';
  // T326: "If …, instead counter that spell, scry 2, then draw a card" (Bane's Contingency): the replacement repeats the counter
  // before it word for word, so nothing is replaced: the rest is added
  if (/\binstead counter that spell, /i.test(e.text || '') && !/\binstead\b[^.]*\binstead\b/i.test(e.text || '')) { INSTEAD.set(e, false); return false; }
  // T326 (Mr. House, President and CEO): "If you rolled 6 or higher, instead create that token and a Treasure token": the token before it
  // is made again, so nothing is replaced: the data's sub (the Treasure alone) is added
  if (e.op === 'branch' && /\binstead create that token and an? [^.]*\btoken\.?$/i.test(e.text || '') && [].concat(e.sub || []).length === 1 && e.sub[0].op === 'create_token') { INSTEAD.set(e, false); return false; }
  // T326 (Cleansing Meditation: "Destroy all enchantments. Threshold — If …, instead destroy all enchantments, then return all cards in
  // your graveyard destroyed this way to the battlefield"): the data's branch holds only the step after "then"; the step before it
  // repeats the mass effect the ability already did, so nothing is replaced: the rest is added
  { const m = /\binstead (destroy|exile) all ([a-z ]+?), then\b/i.exec(e.text || '');
    if (m && e.op === 'branch' && !/\binstead\b[^.]*\binstead\b/i.test(e.text || '') && ![].concat(e.sub || []).some(x => x && x.op === m[1].toLowerCase())) { INSTEAD.set(e, false); return false; } }
  // c5 (Scorching Lava): "If this spell was kicked, that creature can't be regenerated this turn and if it would die this turn, exile it
  // instead": the only "instead" is the die-exile replacement's own (read/damage.js dieExileKicked), nothing before the branch is replaced
  if (dieExileOnly(e)) { INSTEAD.set(e, false); return false; }
  const v = /\binstead\b/i.test((e.text || '') + ' ' + ((e.condition && e.condition.text) || '') + ' ' + one);
  INSTEAD.set(e, v);
  return v;
}
const kindOf = cond => { const rd = read(cond); return rd ? rd.k : null; };
const isOtherwise = cond => kindOf(cond) === 'otherwise';
/** "if you do" / "when you do" / "if they do" (not the negative); who: only these subjects ("you", "they", …). */
const isDid = (cond, who) => { const rd = read(cond); return !!rd && rd.k === 'did' && !rd.neg && (!who || who.includes(rd.who)); };
/** A reflexive trigger (603.12): "when you do" / "when they do" / "when that player does", alone. */
/** RF3: "you may pay {2}. When you do" as one condition (Halana, Kessig Ranger; Snaremaster Sprite): the payment, then a
 *  reflexive trigger (603.12). Mana (no X, no energy) and life only: { mana, life }; any other action: null. */
const reflexPay = cond => { { const a = cond && /^you may pay any amount of \{([wubrgc])\}\. when you do,?$/i.exec(norm(cond.text)); if (a) return { any: a[1].toUpperCase() }; }   // T25: Leyline Tyrant (effects.js flow 9)
  // tw a145 (Ezio Auditore da Firenze: "you may pay {W}{U}{B}{R}{G} if that player has 10 or less life. When you do, that player loses
  // the game", read as a bare "may": players at 37 life lost unpaid): the payment only while that player has that little life (lifeMax)
  const m = cond && /^you may pay ((?:\{[^}]+\})+)(?: and (\d+) life)?(?: if that player has (\d+) or less life)?\. when you do,?$/i.exec(norm(cond.text)); if (!m) return null;
  if (m[3] != null) return !/\{(?:x|e)\}/i.test(m[1]) ? { mana: m[1].toUpperCase(), life: +m[2] || 0, lifeMax: +m[3] } : null;
  if (/^(?:\{e\})+$/i.test(m[1]) && !m[2]) return { energy: m[1].length / 3 };            // energy (107.14): the player's counters
  if (/^\{x\}$/i.test(m[1]) && !m[2]) return { x: true };                                  // X chosen and paid as it resolves; X is the trigger's
  return !/\{(?:x|e)\}/i.test(m[1]) ? { mana: m[1].toUpperCase(), life: +m[2] || 0 } : null; };
/** RF3: reflexPay of an effect: its condition, or a branch "you may pay {E}{E}" whose first effect's words begin "When you do" (Riddle Gate Gargoyle). */
const reflexPayEff = (e, a) => { if (!e || !e.condition) return null; const r = reflexPay(e.condition); if (r) return r;
  { const w = payWhen(e, a); if (w) return w; }
  // trip3 (Tester of the Tangential): the whole sentence filed as the branch's condition ("you may pay {X}. When you do, move X +1/+1
  // counters from this creature onto another target creature."), its effects the branch's subs with no words of their own
  { const m = e.op === 'branch' && Array.isArray(e.sub) && e.sub.length && e.sub.every(x => x && !String(x.text || '').trim()) ? /^(you may pay (?:\{[^}]+\})+)\. when you do, \S.*$/i.exec(norm(e.condition.text)) : null; if (m) { const r = reflexPay({ text: m[1] + '. When you do' }); if (r) return r; } }
  return e.op === 'branch' && Array.isArray(e.sub) && e.sub[0] && /^when (?:you|they|that player) do/i.test(String(e.sub[0].text || '').trim()) ? reflexPay({ text: String(e.condition.text || '').replace(/[.,\s]+$/, '') + '. When you do' }) : null; };
/** T126: a branch whose condition is only the payment ("you may pay {2}{R}") while the ability's own words go on ". When you do,"
 *  (Sparktongue Dragon, Go-Shintai of Boundless Vigor, Spellbook Vendor): the same reflexive trigger (603.12) as reflexPay's one
 *  condition. Read from the ability (a) or the mark parse(def) leaves on the branch (rdPayWhen); only when the payment sentence
 *  appears once and is followed directly by "When you do," in the ability's words. */
function payWhen(e, a) {
  if (!e || e.op !== 'branch' || !e.condition || !Array.isArray(e.sub) || !e.sub.length) return null;
  if (e.rdPayWhen) return e.rdPayWhen;
  if (!a || !a.text) return null;
  const c = norm(e.condition.text); if (!/^you may pay (?:\{[^}]+\})+(?: and \d+ life)?$/.test(c)) return null;
  const t = lc(String(a.text).replace(/\([^)]*\)/g, ' ')).replace(/\s+/g, ' ');
  const i = t.indexOf(c + '. when you do,'); if (i < 0 || t.indexOf(c, i + 1) >= 0) return null;
  return reflexPay({ text: c + '. When you do' });
}
/** RF3: "you may sacrifice it. When you do, …" filed as a branch whose FIRST effect is that action (The Falcon, Airship
 *  Restored: sacrifice_forced, reanimate): the action is the branch's first effect (its verb is the condition's), the reflexive
 *  trigger the rest. Returns the action's words, or null. */
const reflexAct = e => { if (!e || e.op !== 'branch' || !e.condition || !Array.isArray(e.sub) || e.sub.length < 2) return null;
  // (trip3, Lithobraking: "Then you may sacrifice an artifact. When you do")
  const m = /^(?:then )?you may (.+?)\. when you do,?$/i.exec(norm(e.condition.text)); if (!m || /\bpay\b|\bor\b/.test(m[1])) return null;
  const v = REFLEX_VERB[e.sub[0] && e.sub[0].op]; return v && v.test(m[1]) && !e.sub[0].condition ? m[1] : null; };
function actWhen(e, a) {
  if (!e || e.op !== 'branch' || !e.condition || !Array.isArray(e.sub) || e.sub.length < 2 || !a || !a.text) return false;
  const c = norm(e.condition.text); if (!/^you may [^.]+$/.test(c) || /\bpay\b|\bor\b/.test(c)) return false;
  const t = lc(String(a.text).replace(/\([^)]*\)/g, ' ')).replace(/\s+/g, ' ');
  const i = t.indexOf(c + '. when you do,'); if (i < 0 || t.indexOf(c, i + 1) >= 0) return false;
  const v = REFLEX_VERB[e.sub[0] && e.sub[0].op]; if (!v || !v.test(c.slice(8)) || e.sub[0].condition) return false;
  e.condition = Object.assign({}, e.condition, { text: String(e.condition.text).replace(/[.,\s]+$/, '') + '. When you do' }); if (e.condition.rd) delete e.condition.rd;
  return true;
}
const isReflexive = cond => { const rd = read(cond); return !!rd && rd.k === 'did' && rd.when && !rd.neg && ['you', 'they', 'that'].includes(rd.who) && (/^when (?:you do|they do|that player does)(?:$|, )/.test(norm(cond.text)) || /^when one or more cards are milled this way(?:$|, )/.test(norm(cond.text)) || !!rd.discWay); };   // (T326 Saruman of Many Colors: the mill's reflexive trigger, its target chosen once the cards are there)   // (T326: the data may keep the whole sentence, "When you do, destroy …" (Dimension X Pizzasaur))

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
// P33b: a duration the data filed as an effect's condition (611.2b): "for as long as you control this creature / this Saga /
// ~", "for as long as this artifact remains tapped", "for as long as this Equipment remains on the battlefield". Not a
// true/false: the effect of pump / grant_keyword / restriction lasts while it holds (filter.js whileFn, effects.js DUR_OPS,
// Game#controlEnds, Game#_untapLocks). On any other op it stays unread (grant_ability: its hosts are creatures only, a TAIL).
const DUR_RE = [
  [/^for as long as you control (?:this (?:creature|artifact|enchantment|permanent|saga|land|equipment|vehicle)|~|[a-z][a-z' ,-]*)$/, 'control_src'],
  [/^for as long as (?:this (?:creature|artifact|enchantment|permanent|land)|~|[a-z][a-z' ,-]*?) remains tapped$/, 'src_tapped'],
  [/^for as long as (?:this (?:creature|artifact|enchantment|permanent|land|equipment|saga)|~|[a-z][a-z' ,-]*?) remains on the battlefield$/, 'src_bf'],   // (T326: a Saga, Old Fat Spider Can't See Me)
];
const durOf = cond => { const t = norm(cond && cond.text); for (const [re, k] of DUR_RE) if (re.test(t)) return k; return null; };
const DUR_OPS = new Set(['pump', 'grant_keyword', 'restriction', 'grant_ability']);   // grant_ability: a granted activated ability only (effects.js case 'activated', Game#grantedAbilities)
/** Mark each duration condition on a DUR_OPS effect: e.rdDur (the kind), e.rdCond (the op owns its condition). */
function durations(def) {
  const walk = effs => { for (const e of effs || []) { if (!e || typeof e !== 'object') continue;
    // T326 (Vivien's Stampede): "At the beginning of the next main phase this turn, <effect>": runList delays the effect (next_main_turn)
    if (e.condition && e.op !== 'branch' && /^at the beginning of the next main phase this turn$/i.test(String(e.condition.text || '').trim())) { try { Object.defineProperty(e, 'rdCond', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) { /* frozen */ } }
    if (e.condition && DUR_OPS.has(e.op) && e.duration === 'while_condition' && (e.op !== 'grant_ability' || (e.granted && e.granted.kind === 'activated'))) { const k = durOf(e.condition); if (k) { try { Object.defineProperty(e, 'rdDur', { value: k, enumerable: false, configurable: true, writable: true }); Object.defineProperty(e, 'rdCond', { value: true, enumerable: false, configurable: true, writable: true }); } catch (_) {} } }
    if (e.modes && Array.isArray(e.modes.options)) for (const o of e.modes.options) walk(Array.isArray(o) ? o : [o]);
    for (const k of ['sub', 'subs', 'then', 'else']) if (Array.isArray(e[k])) walk(e[k]); } };
  for (const a of (def && def.abilities) || []) if (a) walk(a.effects);
}
/** Read every condition on the card once (trigger conditions, effect conditions, nested branches and modes). */
// RF3: "<action>. When you do, <effect>" with no condition in the data at all (Ancient Bronze Dragon: roll_die, put_counter;
// Ziatora: sacrifice_forced, damage, create_token). The reflexive trigger (603.12) begins at the first effect of the ability
// whose verb is in the words after "when you do" while the effect before it does what the sentence before says. Read from
// the verbs only where both sides agree; anything else is left as it is (the reading check keeps the card flagged).
const REFLEX_VERB = {
  roll_die: /\broll/, sacrifice_forced: /\bsacrific/, exile: /\bexile/, mill: /\bmill/, put_counter: /\bput\b[^.]*\bcounters?\b|\bdistribute\b|\bblight \d+\b/,
  draw: /\bdraws?\b/, create_token: /\bcreates?\b/, tap: /\btap\b/, discard: /\bdiscard/, surveil: /\bsurveil/, destroy: /\bdestroy/,
  damage: /\bdeals?\b[^.]*\bdamage\b/, reanimate: /\breturn\b|\bput\b[^.]*\bonto the battlefield\b/, play_from_zone: /\bcast\b|\bplay\b/, return_from_gy: /\breturn\b/, bounce: /\breturn\b/, pump: /\bgets?\b/,
  restriction: /\bcan(?:'|no)t (?:be blocked|block)\b/, grant_keyword: /\bgains?\b/, lose_life: /\bloses?\b/, gain_life: /\bgains?\b[^.]*\blife\b/, remove_counter: /\bremove/, search_library: /\bsearch/,
  reveal: /\breveals?\b/, gain_control: /\bcontrol\b/,   // e2 (Construct a Cosmic Cube: "sacrifice it. When you do, you control target opponent during their next turn")
  tuck: /\bshuffle\b[^.]*\binto\b[^.]*\blibrar/,   // e2 (Teferi Akosa of Zhalfir: "Tap … When you do, shuffle target … into its owner's library")
  grant_ability: /\bearthbend (?:\d+|x)\b|\bgains? flashback\b/, fight: /\bfights?\b/,   // T326 day A (Earth Rumble): "Earthbend 2. When you do, … fights …"   // T202: "When you do, that player reveals their hand and you choose …" (Biting-Palm Ninja)
};
const WHEN_DO = /\bwhen (?:you|they|that player) do(?:es)?,/;
const hasReflexMark = effs => (effs || []).some(function m(x) { return !!x && ((x.condition && (isReflexive(x.condition) || reflexPay(x.condition) || /\bwhen (?:you|they|that player) do/i.test(x.condition.text || ''))) || (x.op === 'branch' && /\bwhen (?:you|they|that player) do/i.test(x.text || '')) || (Array.isArray(x.sub) && x.sub.some(m))); });
/** T34: "Sacrifice a creature. When you do, …" with the sacrifice filed as the ability's cost: true when effects[0] begins the reflexive trigger. */
function reflexCost(a) {
  const e0 = a && a.effects && a.effects[0];
  return !!(e0 && e0.op !== 'branch' && !e0.condition && a.cost && a.cost.sacrifice && /^when you do,/.test(lc(e0.text).trim()) && /^[^:]*:\s*sacrifice [^.:]+\. when you do,/.test(lc(a.text)) && !/\bsacrifice\b/.test(lc(String(a.text).split(':')[0])));
}
function reflexSplit(a) {
  if (!a || !Array.isArray(a.effects) || a.effects.length < 2) return -1;
  const al = lc(String(a.text || '').replace(/\([^)]*\)/g, ' '));
  const i = al.search(WHEN_DO);
  if (i < 0 || al.slice(i + 5).search(WHEN_DO) >= 0 || hasReflexMark(a.effects) || (a.trigger && a.trigger.condition && isReflexive(a.trigger.condition))) return -1;
  const pre = al.slice(0, i).replace(/[.\s]+$/, ''), S = pre.slice(pre.lastIndexOf('. ') + 1), post = al.slice(i).split(/\.\s/)[0];
  const es = a.effects;
  for (let j = 1; j < es.length; j++) {
    const v0 = REFLEX_VERB[es[j - 1] && es[j - 1].op], v1 = REFLEX_VERB[es[j] && es[j].op];
    if (es.slice(0, j).some(x => x.op === 'branch' || x.condition)) return -1;
    if (v0 && v1 && v0.test(S) && v1.test(post.replace(WHEN_DO, ' '))) return j;
  }
  return -1;
}
/** T126: "When this creature enters, you may sacrifice an artifact." and "When you do, put a +1/+1 counter on target creature …"
 *  filed as TWO triggered abilities, the second on its own event (any sacrifice: Selfcraft Mechan, Shrapnel Slinger): one ability
 *  whose "When you do" part is its reflexive trigger (603.12). Joined only when reflexSplit reads the joined ability (the verb of
 *  the "you may" sentence is the first ability's last effect, the words after "When you do" the second's first effect).
 *  Returns the joined ability for abilities[i] (the "When you do" one), else null. */
function joinWhenYouDoAt(abilities, i) {
  const b = abilities && abilities[i], a = i > 0 ? abilities[i - 1] : null;
  if (!a || !b || b.kind !== 'triggered' || a.kind !== 'triggered' || !/^when (?:you|they) do,/i.test(String(b.text || '').trim())) return null;
  // t326 (Tiger-Tribe Hunter: "… you may sacrifice another creature. When you do, this creature deals damage equal to the sacrificed
  // creature's power to target creature."): the first ability already holds the step as its "When you do" branch, and the data
  // filed it again as a sacrifice trigger of its own (read/trigger_leave.js reads that head as the source's own sacrifice, so
  // sacrificing the Hunter itself dealt damage): the first ability alone, the one reflexive trigger (603.12)
  { const strip = x => JSON.stringify(x, (k, v) => (k === 'text' || k === 'condition' || k === 'rd' ? undefined : v));
    const bt = String(b.text || '').trim().toLowerCase(), at = String(a.text || '').trim().toLowerCase();
    const br = Array.isArray(a.effects) ? a.effects.find(x => x && x.op === 'branch' && x.condition && isReflexive(x.condition) && Array.isArray(x.sub)) : null;
    if (br && Array.isArray(b.effects) && at.endsWith(bt) && br.sub.length === b.effects.length && br.sub.every((x, k) => strip(x) === strip(b.effects[k])) && b.trigger && b.trigger.event === 'sacrifice')
      return a; }
  // (e2: a mandatory sentence too — Diregraf Horde's "create two … tokens with decayed." then "When you do, exile …": the
  // reflexive trigger of a thing done, 603.12; reflexSplit still pairs the verbs)
  if (!/\.$/.test(String(a.text || '').trim()) || /\bwhen (?:you|they) do\b/i.test(String(a.text || ''))) return null;
  if (!Array.isArray(a.effects) || !a.effects.length || !Array.isArray(b.effects) || !b.effects.length) return null;
  // trip3 (Nevinyrral, Urborg Tyrant: "When Nevinyrral dies, you may pay {1}. When you do, destroy all artifacts, creatures, and
  // enchantments."): the data filed the reflexive step twice, inside the "you may pay" branch (its sub) and as a trigger of its own:
  // the branch alone, the cost paid then the step done (the one trigger)
  { const br = a.effects.length === 1 && a.effects[0] && a.effects[0].op === 'branch' && a.effects[0].condition && /^you may pay (?:\{[^}]+\})+$/i.test(String(a.effects[0].condition.text || '').trim()) ? a.effects[0] : null;
    const strip = x => JSON.stringify(x, (k, v) => (k === 'text' || k === 'condition' || k === 'rd' ? undefined : v));   // (rd: a reading a reader left on the data)
    if (br && Array.isArray(br.sub) && br.sub.length === b.effects.length && br.sub.every((x, k) => strip(x) === strip(b.effects[k])) && b.trigger && a.trigger && b.trigger.event === a.trigger.event)
      return Object.assign({}, a, { text: String(a.text).trim() + ' ' + String(b.text).trim() }); }
  const j = Object.assign({}, a, { text: String(a.text).trim() + ' ' + String(b.text).trim(), effects: a.effects.concat(b.effects) });
  return reflexSplit(j) === a.effects.length ? j : null;
}
/** T326 (Blood Spatter Analysis: "Then sacrifice it if it has five or more bloodstain counters on it. When you do, return target
 *  creature card …"): a branch's step whose own words begin "When you do," after the action it names (REFLEX_VERB) is that
 *  action's reflexive trigger (603.12): marked rdReflex (effects.js announce stops before it, runList queues it once the action was
 *  done, its target chosen then). Returns how many were marked (the reading check reads it on a copy). */
function subReflex(effs) {
  let n = 0;
  for (const x of effs || []) { if (!x || x.op !== 'branch' || !Array.isArray(x.sub)) continue;
    for (let j = 1; j < x.sub.length; j++) { const y = x.sub[j], p = x.sub[j - 1], v = p && REFLEX_VERB[p.op];
      if (y && !y.condition && y.op !== 'branch' && /^when (?:you|they) do,/i.test(String(y.text || '').trim()) && v && !p.condition && v.test(lc(String(x.text || '')).split(WHEN_DO)[0])) {
        n++; if (!y.rdReflex) { try { Object.defineProperty(y, 'rdReflex', { value: true, enumerable: false, configurable: true }); } catch (_) {} } } }
    n += subReflex(x.sub); }
  return n;
}
function joinWhenYouDo(abilities) {
  const out = [];
  for (let i = 0; i < (abilities || []).length; i++) { const j = joinWhenYouDoAt(abilities, i); if (j && out.length && out[out.length - 1] === abilities[i - 1]) out[out.length - 1] = j; else out.push(abilities[i]); }
  return out;
}
function parse(def) {
  let ab = null;
  // K8 (Deluge Virtuoso): a branch the data gave no words of its own ("If five or more mana was spent …, this creature gets +2/+2
  // until end of turn instead."): its "instead" is in the ability's sentence that starts with the condition
  const insteadInSentence = e => {
    const t = lc(ab && ab.text), c = lc(e.condition.text).trim().replace(/[.,]$/, '');
    const i = c ? t.indexOf(c) : -1; if (i < 0) return false;
    const end = t.indexOf('.', i + c.length); return /\binstead\b/.test(t.slice(i, end < 0 ? undefined : end));
  };
  for (const a of (def && def.abilities) || []) {
    const j = reflexSplit(a);
    if (j > 0 && !a.effects[j].rdReflex) { try { Object.defineProperty(a.effects[j], 'rdReflex', { value: true, enumerable: false, configurable: true }); } catch (_) {} }
    // (u mix452: Talion's Messenger's "draw a card, then discard a card. When you discard a card this way, put a +1/+1 counter on target
    // Faerie you control", the data keeping "When you discard a card this way," in the counter's own words with no condition: with every
    // Faerie under shroud the whole trigger was removed from the stack, its loot lost; Cait Sith, Fortune Teller's "When you exile a card
    // this way" the same): such a step after the action it names (REFLEX_VERB) is that action's reflexive trigger (603.12), its target
    // chosen once the action was done (not "When you play / cast a card this way", Fires of Mount Doom: later, if it is played)
    for (let k = 1; k < (a.effects || []).length; k++) { const y = a.effects[k], p = a.effects[k - 1];
      const m = y && !y.condition && y.op !== 'branch' && !y.rdReflex && /^when you (discard|exile|sacrifice|mill|reveal) (?:a card|one or more cards) this way,/.exec(lc(String(y.text || '')).trim());
      const v = m && p && !p.condition && p.op !== 'branch' && REFLEX_VERB[p.op];
      if (v && v.test(m[1]) && !a.effects.slice(0, k).some(x => x && x.rdReflex)) { try { Object.defineProperty(y, 'rdReflex', { value: true, enumerable: false, configurable: true }); } catch (_) {} } }
    // T34: "−2: Sacrifice a creature. When you do, <… any target …>" (Minsc & Boo) with the sacrifice filed as the ability's
    // cost: the effects from "When you do" on are the reflexive trigger (603.12), done once the creature was sacrificed
    // (rdReflex 'cost': effects.js runList reads ctx.sacrificed), their targets chosen then
    // e2 (Warren Torchmaster, Weapons Vendor): a branch whose condition is only the action ("you may blight 1") while the ability's
    // words go on ". When you do," (once): the same reflexive trigger as reflexAct's one condition; the condition gets its words
    for (const x of a.effects || []) actWhen(x, a);
    for (const x of a.effects || []) { const w = !(x && x.rdPayWhen) && payWhen(x, a); if (w) { try { Object.defineProperty(x, 'rdPayWhen', { value: w, enumerable: false, configurable: true }); } catch (_) {} } }
    // T326 (Blood Spatter Analysis: "Then sacrifice it if it has five or more bloodstain counters on it. When you do, return target
    // creature card …"): a branch's step whose own words begin "When you do," after the action it names (REFLEX_VERB) is that
    // action's reflexive trigger (603.12): effects.js announce stops before it, runList queues it once the action was done
    subReflex(a.effects);
    if (reflexCost(a) && !a.effects[0].rdReflex) { try { Object.defineProperty(a.effects[0], 'rdReflex', { value: 'cost', enumerable: false, configurable: true }); } catch (_) {} }
  }
  const walk = effs => {
    for (let i = 0; i < (effs || []).length; i++) {
      const e = effs[i];
      if (!e || typeof e !== 'object') continue;
      thoseTargets(e, i ? effs[i - 1] : null);
      // T211: "You lose life equal to that card's mana value if … . Otherwise, each opponent loses that much life." (Caustic Bronco):
      // the "Otherwise" branch's "that much" is the other branch's amount (that one never ran, so no earlier step's number exists)
      if (i && e.op === 'branch' && e.condition && /^otherwise$/i.test(String(e.condition.text || '').trim()) && effs[i - 1] && effs[i - 1].op === 'branch' && Array.isArray(e.sub) && Array.isArray(effs[i - 1].sub)) {
        for (const x of e.sub) { const y = x && x.n && /^that (?:much|many)$/i.test(String(x.n.formula || '').trim()) && effs[i - 1].sub.find(z => z && z.op === x.op && z.n && z.n.formula && !/^that (?:much|many)$/i.test(String(z.n.formula).trim()));
          if (y) x.n = Object.assign({}, y.n); }
      }
      // K5: "<one effect> unless you pay {E}{E} / {2} / N life / discard a card / sacrifice a land" filed as a branch holding the
      // effect (Liberty Prime, Rush of Inspiration): the effect itself with that condition, as the data files the same words on
      // other cards (effects.js asks the payer: energy, mana, life, discard, sacrifice)
      if (e.op === 'branch' && e.condition && UNLESS_COST.test(String(e.condition.text || '').trim().replace(/\s*\((?:one|two|three|four|five|\w+) energy counters?\)/i, '')) && Array.isArray(e.sub) && e.sub.length === 1 && e.sub[0] && e.sub[0].op && e.sub[0].op !== 'branch' && !e.sub[0].condition && !e.else && !e.then) {
        effs[i] = Object.assign(e.sub[0], { condition: e.condition });
        i--; continue;
      }
      // K5: "If that player has more cards in hand than you, draw cards equal to the difference" (Sandstone Oracle, Slithermuse):
      // the draw of the difference (read/draw.js rd.diff, never below 0) is the whole of it: the condition only says when it is
      // more than 0, so the draw stands alone (T242: the data may keep "choose an opponent." in the condition: read/draw.js diff.chosen)
      if (e.op === 'branch' && e.condition && /^(?:choose an opponent\. )?if that player has more cards in hand than you$/i.test(String(e.condition.text || '').trim()) && Array.isArray(e.sub) && e.sub.length === 1 && e.sub[0] && e.sub[0].op === 'draw' && e.sub[0].n && /^the difference$/i.test(String(e.sub[0].n.formula || '')) && !e.else) {
        effs[i] = e.sub[0];
        i--; continue;
      }
      // T300 (Eagle of Deliverance): the data's condition is the whole sentence "<the effect> if <condition>." of a branch with one
      // effect and those same words: the condition is the "if" clause, when that reads
      if (e.op === 'branch' && e.condition && Array.isArray(e.sub) && e.sub.length === 1 && e.sub[0] && e.sub[0].op) {
        const ct = String(e.condition.text || '').trim(), m = ct === String(e.text || '').trim() && /^(?!(?:if|unless|as long as|when|whenever|activate|only|during|while)\b)([a-z][^.,;]*?) (if [^.;]+?)\.?$/i.exec(ct);
        if (m && readText(m[2]).k !== 'text') { e.condition = Object.assign({}, e.condition, { text: m[2] }); delete e.condition.rd; }
      }
      // K8 kinship: the data's condition "If it shares a creature type with this creature, you may reveal it. If you do" (the
      // reveal and its "if you do" folded into it: never read, a gap at play) is split back into the condition and a "you may
      // reveal it" reveal, the shape the other kinship cards have (Ink Dissolver)
      // (no reveal in the data at all: one is put first)
      if (e.op === 'branch' && e.condition && Array.isArray(e.sub) && e.sub.length && !(e.sub[0].op === 'reveal' && e.sub[0].text)) {
        const km = /^(if it shares a creature type with this creature), you may reveal it(?:\. if you do)?\.?$/i.exec(String(e.condition.text || '').trim());
        if (km) {
          e.condition.text = String(e.condition.text).trim().slice(0, km[1].length); delete e.condition.rd;
          if (e.sub[0].op === 'reveal') e.sub[0].text = 'you may reveal it'; else e.sub.unshift({ op: 'reveal', target: { who: 'you' }, text: 'you may reveal it' });
        }
      }
      // T5: "creatures you control gain first strike until end of turn if a creature you control has first strike. The same is
      // true for flying, …" (Odric, Lunarch Marshal): each later grant of keyword X filed with "The same is true for X" is that
      // condition for X, when an earlier effect of the same list has the ctl_kw condition (the same words mean another thing on
      // cards whose first condition is not that one: Animus of Predation)
      if (e.op === 'grant_keyword' && e.condition && i > 0) {
        // e3e415 (Animus of Predation): after "If you removed a creature card with flying from the draft with cards named ~, this creature
        // has flying.", each "The same is true for X" is that draft condition again (never true in a game)
        if (/^the same is true for [a-z ]+\.?$/i.test(String(e.condition.text || '').trim()) && (x => x && x.condition && read(x.condition).k === 'draft_noted')(effs.slice(0, i).find(x => x && x.op === 'grant_keyword' && x.condition))) { e.condition = Object.assign({}, e.condition, { text: effs.slice(0, i).find(x => x && x.op === 'grant_keyword' && x.condition).condition.text }); delete e.condition.rd; }
        const sm = /^the same is true for ([a-z ]+?)\.?$/i.exec(String(e.condition.text || '').trim()), kw = lc(e.keyword || '').trim();
        if (sm && lc(sm[1]) === kw && effs.slice(0, i).some(x => x && x.op === 'grant_keyword' && x.condition && read(x.condition).k === 'ctl_kw') && readText('if a creature you control has ' + kw).k === 'ctl_kw') {
          e.condition = Object.assign({}, e.condition, { text: 'if a creature you control has ' + kw }); delete e.condition.rd;
        }
      }
      // T171: "If you cast it any time a sorcery couldn't have been cast, the controller of the permanent it becomes sacrifices it
      // at the beginning of the next cleanup step" beside "You may cast this spell as though it had flash" (Necromancy): the
      // grant's own record (read/grant_keyword.js sacLate, Game#noteFlashCast / sacLateFlash) plays it
      if (e.op === 'branch' && !e.rdBy && e.condition && /^if you cast it any time a sorcery couldn.?t have been cast$/i.test(String(e.condition.text || '').trim()) && Array.isArray(e.sub) && e.sub.length === 1 && e.sub[0] && e.sub[0].op === 'sacrifice_forced' && /at the beginning of the next cleanup step$/i.test(String(e.sub[0].text || '').trim()) && effs.some(x => x && x.op === 'grant_keyword' && /\bas though it had flash\b/i.test(String(x.text || '')))) {
        try { Object.defineProperty(e, 'rdBy', { value: 'grant_keyword', enumerable: false, configurable: true, writable: true }); } catch (_) {}
        continue;
      }
      // e3e415 (Ogre Geargrabber): "When you lose control of that Equipment, unattach it." filed as a branch around the unattach: the
      // control change's own (read/gain_control.js LOSE_UNATTACH, unattachOnLose)
      if (e.op === 'branch' && !e.rdBy && e.condition && /^when you lose control of that equipment$/i.test(String(e.condition.text || '').trim()) && Array.isArray(e.sub) && e.sub.length === 1 && e.sub[0] && e.sub[0].op === 'attach' && /^unattach it\.?$/i.test(String(e.sub[0].text || '').trim())
        && effs.some(x => x && x.op === 'gain_control') && require('./gain_control').LOSE_UNATTACH.test(String((def && def.text) || '').toLowerCase().trim())) {
        try { Object.defineProperty(e, 'rdBy', { value: 'gain_control', enumerable: false, configurable: true, writable: true }); Object.defineProperty(e.sub[0], 'rdBy', { value: 'gain_control', enumerable: false, configurable: true, writable: true }); } catch (_) {}
        continue;
      }
      if (e.op === 'branch' && !e.rdRemain && e.condition && /^at the beginning of the next end step, if any of those cards remain exiled$/i.test(String(e.condition.text || '').trim()) && Array.isArray(e.sub) && e.sub.length && REMAIN_MOVE.test(String(e.sub[0].text || '').trim())
        && e.sub.slice(1).every(x => x && x.op === 'create_token' && /\bfor each card put into (?:your|a|their) graveyards? this way$/i.test(String(x.text || '').trim()))) {
        try { Object.defineProperty(e, 'rdRemain', { value: true, enumerable: false, configurable: true }); Object.defineProperty(e.sub[0], 'rdBy', { value: 'remain_exiled', enumerable: false, configurable: true, writable: true }); } catch (_) {}
      }
      if (e.condition) {
        // T211: "Then draw a card if it has seven or more phyresis counters on it. If it doesn't, scry 1." (Weatherlight Compleated):
        // "If it doesn't" is the sibling before it's "if it has …" state, negated (filter.js evalRd 'not')
        if (i && /^if it doesn'?t$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, '')) && effs[i - 1] && effs[i - 1].condition && /^if (?:it|that creature) has\b/i.test(String(effs[i - 1].condition.text || '').trim()) && readText(e.condition.text).k === 'text') {
          const r = { k: 'not', of: effs[i - 1].condition }; try { Object.defineProperty(r, '_key', { value: String(e.condition.text), enumerable: false }); e.condition.rd = r; } catch (_) {} }
        // T211: "Until end of turn, whenever a creature you control dies, …" (Waltz of Rage): the data files the trigger head without
        // "this turn"; the ability's words put it under "until end of turn", so it is the same delayed trigger (turn_when)
        { const ct = String(e.condition.text || '').trim().replace(/[.,]$/, ''), lct = lc(ct);
          const nxt = ab && /^whenever /.test(lct) && lc(ab.text).includes('until your next turn, ' + lct);   // (T265: Don't Move)
          if (ab && /^whenever /.test(lct) && (nxt || lc(ab.text).includes('until end of turn, ' + lct)) && readText(ct).k === 'text') {
            const r = turnWhen(false, lct.replace(/^whenever /, ''), ct + ' this turn'); if (r && nxt) r.until = 'next_turn';
            if (r) { try { Object.defineProperty(r, '_key', { value: String(e.condition.text), enumerable: false }); e.condition.rd = r; } catch (_) {} } } }
        words(e.condition);
        // T16: a "whenever … this turn" delayed trigger is the effect's own flow (effects.js turnWhen), not a true/false
        // (only effects whose play in Game#draw's place is table-tested: Words of Wind's each-player bounce returned one permanent)
        if (read(e.condition).k === 'next_draw_they' && !e.rdCond && e.op === 'exile') { try { Object.defineProperty(e, 'rdCond', { value: 'next_draw_they', enumerable: false, configurable: true, writable: true }); } catch (_) {} }   // T326 (Urabrask)
        if (read(e.condition).k === 'next_draw_dig' && !e.rdCond && e.op === 'look_at' && effs[i + 1] && effs[i + 1].op === 'tuck' && effs[i + 2] && effs[i + 2].op === 'draw' && ab && lc(ab.text).includes(DIG_WORDS)) {
          try { for (const [x, k] of [[e, 'next_draw_dig'], [effs[i + 1], 'next_draw_dig_part'], [effs[i + 2], 'next_draw_dig_part']]) Object.defineProperty(x, 'rdCond', { value: k, enumerable: false, configurable: true, writable: true }); } catch (_) {} }
        // e3 (Mangara's Tome): "… instead put the top card of the exiled pile into its owner's hand": the pile's top card (effects.js next_draw_pile)
        if (read(e.condition).k === 'next_draw_dig' && !e.rdCond && e.op === 'bounce' && /\bput the top card of the exiled pile into its owner'?s hand\b/i.test(String(e.text || (ab && ab.text) || ''))) { try { Object.defineProperty(e, 'rdCond', { value: 'next_draw_pile', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
        if (read(e.condition).k === 'next_draw' && !e.rdCond && (NEXT_DRAW_OPS.has(e.op) || (e.op === 'search_library' && /\bcard you own from outside the game\b/i.test(String(e.text || ''))))) {   /* (e3, Ring of Ma'rûf: the draw replaced by a card from outside the game: none, read/search_library.js 'outside') */ try { Object.defineProperty(e, 'rdCond', { value: 'next_draw', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
        // T158: "Any player may activate this ability [but only during …]" filed as the effect's condition (Armageddon Clock): who
        // may activate it and when (read/any_activate.js, Game#activatable), read when that reader finds the ability it is about
        if (!e.rdCond && /^any player may activate this ability\b/i.test(String(e.condition.text || '').trim()) && ab && ab.kind === 'activated') { const r = require('./any_activate').of(ab, def); if (r && !r.oppsOnly) { try { Object.defineProperty(e, 'rdCond', { value: 'any_activate', enumerable: false, configurable: true, writable: true }); } catch (_) {} } }
        // e2: "Create … token … . When that token leaves the battlefield, …" with the delayed trigger's effects filed under that
        // condition (Mechtitan Core): the token's delayed trigger (effects.js create_token wrapper), not a test now
        if (!e.rdCond && /^when that token leaves the battlefield$/i.test(String(e.condition.text || '').trim().replace(/[.,]$/, '')) && effs.slice(0, i).some(x => x && x.op === 'create_token')) { try { Object.defineProperty(e, 'rdCond', { value: 'token_leaves', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
        if (read(e.condition).k === 'turn_when' && !e.rdCond) { try { Object.defineProperty(e, 'rdCond', { value: 'turn_when', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
        if (e.op === 'branch' && e.condition.text && !e.text && !insteadOf(e) && !dieExileOnly(e) && insteadInSentence(e)) INSTEAD.set(e, true);
        // A branch whose condition no reader understands: e.rd.unread, so the card lock keeps the card out of "verified"
        // (part words:branch). Non-enumerable, so effect matching / JSON never see it.
        // e3e415 (Goblin Flotilla: "At the beginning of each combat, unless you pay {R}, whenever this creature blocks or becomes blocked …,
        // that creature gains first strike …" filed as a branch of two grants, one per event): a mana "unless" over plain effects is
        // asked once for the whole branch (effects.js runList: paid, the branch is skipped; else its effects run)
        if (e.op === 'branch' && !e.rdCond && /^unless you pay (?:\{[^}]+\})+$/i.test(String(e.condition.text || '').trim()) && Array.isArray(e.sub) && e.sub.length > 1 && e.sub.every(x => x && x.op && x.op !== 'branch' && !x.condition)) { try { Object.defineProperty(e, 'rdCond', { value: 'unless_pay_all', enumerable: false, configurable: true, writable: true }); } catch (_) {} }
        if (e.op === 'branch' && e.condition.text && !isRead(e.condition) && !(e.rd && e.rd.unread) && e.rdCond !== 'unless_pay_all') {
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
    ab = a; walk(a.effects);
  }
}

/** T171: the move of a "remain exiled" delayed trigger: "return them to their owners' graveyards" / "put them into your graveyard". */
const REMAIN_MOVE = /^(?:return|put) them (?:in)?to (?:their owners'|its owner'?s|your) graveyards?\.?$/i;
const UNLESS_COST = /^unless you (?:discard (?:a|an|one|two|three) cards?|pay (?:\{[^}]+\})+|pay \d+ life|sacrifice an? (?:land|creature|artifact|enchantment|permanent))$/i;
/**
 * "unless you sacrifice two lands / another creature / a Forest", "unless you return a land / an untapped Island / a non-Lair
 * land / another creature you control to its owner's hand", "unless you discard a land card", "unless you exile a card from
 * your graveyard / the top creature card of your graveyard" (Cosmic Larva, Rogue Elephant, Apocalypse Demon, Tragic Lesson,
 * Coral Atoll, Crosis's Catacombs, Quickling, Fallow Wurm, Rotting Giant, Barrow Ghoul): a cost of picked objects. null when the
 * words are not one of these. { act: sacrifice | return | discard | exile_gy | tuck_gy, n, type, sub, other, untapped, notSub, top }
 * (effects.js runList pays it; the person picks: human.js chooseUnless w.pick)
 */
function unlessPick(text) {
  const t = lc(text).trim().replace(/[.,]$/, '');
  const NUM = w => (w === 'a' || w === 'an' || w === 'another' ? 1 : num(w));
  const kind = w => { const x = w === 'plains' ? w : w.replace(/s$/, '');   // (T27: Karoo's "untapped Plains")
  if (['land', 'creature', 'artifact', 'enchantment', 'permanent'].includes(x)) return { type: x }; if (x !== w && require('./filter').isSub(w) && !require('./filter').isSub(x)) return { sub: w }; if (require('./filter').isSub(x)) return { sub: x }; return null; };   // (T300: a subtype that ends in s, "a Pegasus": Sacred Mesa)
  let m;
  if ((m = /^unless you sacrifice (a|an|another|one|two|three|four|five|\d+) (untapped )?([a-z]+)$/.exec(t))) {   // (c5: Jokulmorder's five lands
    const k = kind(m[3]), n = NUM(m[1]); if (!k || !n) return null;
    return Object.assign({ act: 'sacrifice', n, other: m[1] === 'another', untapped: !!m[2] }, k);
  }
  // (T326: "sacrifice it unless you sacrifice any number of creatures with total power 12 or greater" (Phyrexian Dreadnought):
  // any number of them, together power N or more (powerSum; at least one))
  if ((m = /^unless you sacrifice any number of creatures with total power (\d+) or greater$/.exec(t))) return { act: 'sacrifice', n: 1, type: 'creature', other: false, untapped: false, powerSum: +m[1] };
  if ((m = /^unless you return (a|an|another) (untapped )?(non-([a-z]+) )?([a-z]+) you control to its owner'?s hand$/.exec(t))) {
    const k = kind(m[5]); if (!k) return null;
    if (m[4] && !require('./filter').isSub(m[4])) return null;
    return Object.assign({ act: 'return', n: 1, other: m[1] === 'another', untapped: !!m[2], notSub: m[4] || null }, k);
  }
  // c5c34c (Drake Familiar): "unless you return an enchantment to its owner's hand": any player's (effects.js runList up.anyCtl)
  if ((m = /^unless you return (a|an) (enchantment|artifact|creature|land) to its owner'?s hand$/.exec(t))) return { act: 'return', n: 1, other: false, untapped: false, notSub: null, type: m[2], anyCtl: true };
  // c5 (Ovinomancer): "sacrifice it unless you return three basic lands you control to their owner's hand": that many (basic: up.basic)
  if ((m = /^unless you return (two|three|four|five) (basic )?([a-z]+) you control to their owner'?s hand$/.exec(t))) {
    const k = kind(m[3]), n = NUM(m[1]); if (!k || !n || !(k.type || k.sub)) return null;
    return Object.assign({ act: 'return', n, other: false, untapped: false, notSub: null, basic: !!m[2] }, k);
  }
  if ((m = /^unless you discard (a|an) (land|creature|artifact|instant|sorcery|enchantment) card$/.exec(t))) return { act: 'discard', n: 1, type: m[2] };
  if ((m = /^unless you discard a non(land|creature|artifact|instant|sorcery|enchantment) card$/.exec(t))) return { act: 'discard', n: 1, notType: m[1] };   // e3e415 (Drekavac)
  if (/^unless you exile a card from your graveyard$/.test(t)) return { act: 'exile_gy', n: 1 };
  // t326 (Wormfang Drake): "sacrifice it unless you exile a creature you control other than this creature": exiled with the permanent
  // that asks (effects.js runList, o.exiledWith: its "return the exiled card" when it leaves)
  if ((m = /^unless you exile an? (creature|artifact|enchantment|land|permanent) you control other than (?:this [a-z]+|~)$/.exec(t))) return { act: 'exile_bf', n: 1, type: m[1], other: true };
  // c5c34c (Balduvian Horde): "sacrifice it unless you discard a card at random": one card of the hand, at random (effects.js runList up.random)
  if (/^unless you discard a card at random$/.test(t)) return { act: 'discard', n: 1, random: true };
  // c5c34c (Gurzigost): "unless you put two cards from your graveyard on the bottom of your library": that many of yours, to the bottom
  if ((m = /^unless you put (two|three|four|five) cards from your graveyard on the bottom of your library$/.exec(t)) && NUM(m[1])) return { act: 'tuck_gy', n: NUM(m[1]) };
  // t326 (Harvest Wurm): "sacrifice it unless you return a basic land card from your graveyard to your hand": one of yours, to your hand
  if ((m = /^unless you return an? (basic )?(land|creature|artifact|enchantment) card from your graveyard to your hand$/.exec(t))) return { act: 'gy_hand', n: 1, type: m[2], basic: !!m[1] };
  // c5 (Anurid Scavenger): "unless you put a card from your graveyard on the bottom of your library": one of yours, to the bottom
  if (/^unless you put a card from your graveyard on the bottom of your library$/.test(t)) return { act: 'tuck_gy', n: 1 };
  // c5c34c (Deep Spawn): "sacrifice this creature unless you mill two cards": that many from the top (not more than the library holds, 701.13b)
  if ((m = /^unless you mill (a card|two cards|three cards|four cards)$/.exec(t))) return { act: 'mill', n: ({ 'a card': 1, 'two cards': 2, 'three cards': 3, 'four cards': 4 })[m[1]] };
  if (/^unless you exile a historic card from your graveyard$/.test(t)) return { act: 'exile_gy', n: 1, historic: true };   // T326 (Urza's Tome: artifacts, legendaries and Sagas, 700.6)
  // (T326: "sacrifice ~ unless you remove a counter from a permanent you control" (Chisei, Heart of Oceans): one counter of any
  // kind from one of your permanents, this one too)
  if (/^unless you remove a counter from a permanent you control$/.test(t)) return { act: 'remove_counter', n: 1 };
  // trip3 (Magmatic Sprinter): "return this creature to its owner's hand unless you remove two oil counters from it": that many of that
  // kind from the permanent that asks (effects.js runList remove_self)
  if ((m = /^unless you remove (a|an|one|two|three|four|five|\d+) ([a-z+\/0-9-]+) counters? from (?:it|this creature|this artifact|this permanent|~)$/.exec(t)) && NUM(m[1])) return { act: 'remove_self', n: NUM(m[1]), kind: m[2] };
  if ((m = /^unless you exile the top (creature )?card of your graveyard$/.exec(t))) return { act: 'exile_gy', n: 1, top: true, type: m[1] ? 'creature' : null };
  return null;
}
module.exports = { DIG_WORDS, actWhen, d20Mod, joinWhenYouDo, joinWhenYouDoAt, reflexCost, unlessPick, UNLESS_COST, durOf, durations, DUR_OPS, read, readText, parse, insteadOf, isOtherwise, isDid, isReflexive, reflexPay, reflexPayEff, reflexAct, reflexSplit, subReflex, kindOf, READ, READ_TAIL, WORDS, words, FLOW, flow, isRead, mentionsD20, freeCastCap };
